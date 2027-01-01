// 太鼓ビートの楽譜。線 1 本の打楽器譜を、いまの段と先の段だけ見せる（口は render/drumLane.js と同じ）
//   ドン = 黒い玉（線の下の間）、カッ = × の玉（線の上の間）、大きい音 = アクセント、連打 = 棒に斜めの線
// 段は、弾き終わったところにだけ、先の段を入れる（弾いている段は動かさない・書き換えない）。
// VexFlow の描画は重いので、音の無いときに 1 小節ずつ先に済ませ、見えないまま置いておく。切り替わりは見せるだけ
// 書き方（音価・休符・段の送り）の計算は core/drumNotation.js
import { BarlineType, Formatter, StaveTie, Voice } from 'vexflow/bravura';
import { h } from '../ui/dom.js';
import { hitLook, hitType } from '../core/drumHit.js';
import { barsPerRow, itemWidth, measureWidth, notate, rowSlots, valueOf } from '../core/drumNotation.js';
import { BEAT } from '../generators/rhythmPattern.js';
import { beamRuns, beatAt, fitSvg, lineNote, lineStave, noteEl, openSvg, tupletOf } from './percussion.js';
import { BIG_FX, makeHitFx } from './drumHitFx.js';
import { colorsOf, fitCanvas, hudPlace, makeHud } from './drumHud.js';

const KEY = { don: 'a/4', ka: 'c/5/X' };
const NO_FLAG = new Set(['q', 'qd', 'h', 'hd', 'w']);
const SIDE = 10; // 段の左右の余白（px）
const GAP_PX = 13.5; // となりの玉の中心の、いちばん狭い間隔（px）
const BEAT_U = 30; // 四分音符 1 つぶんの、ほしい幅（ここから下は、楽譜の中の長さ）
const PAD = 18;
const FIRST = 16; // 小節線から、はじめの玉の中心まで
const CLEF = 40;
const SIG = 36;
const LATE = 0.15; // 段を弾き終わってから、先の段に替えるまで（秒）
const HEAD = 9; // 判定の光のもとの大きさ（楽譜の中の長さ。玉より少し大きい）
const TAG = 14; // 音符の上の、判定の字（px）
const TAG_SEC = 0.6;

const svgEl = (tag, attrs, text) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};

/**
 * @param o.L      場面の寿命
 * @param o.chart  drumChart の譜面（小節と拍の秒を使う。音は draw の game から）
 */
export function makeDrumScore({ L, chart }) {
  const cv = h('canvas', { class: 'ds-hud' });
  const lamps = h('canvas', { class: 'dl-lamps' });
  const line = h('i', { class: 'ds-line' });
  const counter = h('b', { class: 'ds-count' });
  const box = h('div', { class: 'ds-rows' });
  const el = h('div', { class: 'drum-score', role: 'img', 'aria-label': '太鼓の楽譜。黒い玉はドン、ばつの玉はカッ' }, lamps, cv, box);
  const ctx = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hud = makeHud({ ctx, lamps, still });
  const fx = makeHitFx({ ctx, still });
  const tag = { at: -9, look: null, spot: null }; // 音符の上の字（いちばん新しい 1 つだけ）
  let col = null;
  let colAt = -Infinity;
  let size = null; // { w, h }
  let top = null; // ゲージと字の置き場
  let v = null; // 段の寸法
  let rows = []; // { i, list: 小節の書き方, b0, b1, el, at, job, done, first }
  let slots = []; // 置き場 { el, row: 見せている段の番号 }
  let cur = 0;
  let nowSec = 0;
  let stale = true; // 譜面が変わった
  let words = true;
  let hits = 0; // 連打の数を書き直したときの、全部の数
  const els = new Map(); // 音 → 音符の要素
  const spots = new Map(); // 音 → 玉の場所（描いたときに 1 回だけ覚える） { row, x, y, top: 棒の先や連符の数字の上 }
  const rollText = new Map(); // 連打 → 叩いた数の要素

  const resize = () => {
    size = fitCanvas(cv, ctx);
    if (!size) return;
    rows = [];
    stale = true;
    colAt = -Infinity;
  };
  const watch = new ResizeObserver(resize);
  watch.observe(el);
  L.signal.addEventListener('abort', () => watch.disconnect(), { once: true });

  // ---------------- 時刻と拍 ----------------
  const { beats } = chart;
  const secOf = (b) => beats[b] ?? chart.length;
  const beatOf = (s) => {
    if (s <= 0) return s / ((beats[1] ?? 1) - beats[0]);
    let lo = 0;
    let hi = beats.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (beats[m] <= s) lo = m; else hi = m - 1;
    }
    return lo + Math.min(1, (s - beats[lo]) / Math.max(1e-6, secOf(lo + 1) - beats[lo]));
  };

  // ---------------- 段に分ける ----------------
  const fitBars = (list, { width, wide, min }) => barsPerRow(list, { width: width - 2, pad: PAD, head: wide ? CLEF : 0, sig: SIG, min, beat: BEAT_U });
  function build(game) {
    const items = [...game.singles.map((n) => n.item), ...game.rolls.map((r) => r.item)].sort((a, b) => a.b - b.b);
    const list = notate(items, chart.measures);
    const fresh = !rows.length;
    if (fresh) {
      const phone = size.w < 600;
      const tuplets = list.some((m) => m.items.some((it) => it.tuplet));
      top = hudPlace(size.w, size.h);
      const area = size.h - top.bottom - 8;
      const up = tuplets ? 64 : 50;
      const unit = up + (words ? 31 : 20);
      const n = phone ? 2 : Math.max(2, Math.min(4, Math.floor(area / (unit * 0.95))));
      const wide = !phone;
      const full = Math.max(0.55, Math.min(area / n / unit, phone ? 1.15 : 1.35));
      const at = (scale) => ({ n, up, unit, scale, wide, rowH: area / n, width: (size.w - 2 * SIDE) / scale, min: Math.max(12.6, GAP_PX / scale) });
      v = at(full);
      // 1 段に 1 小節しか入らないときは、少し小さくして 2 小節入るなら、そうする（先が見えるように）
      if (phone && full > 0.95 && fitBars(list, v) === 1 && fitBars(list, at(0.95)) > 1) v = at(0.95);
      const { scale } = v;
      els.clear();
      spots.clear();
      tag.at = -9;
      rollText.clear();
      slots = Array.from({ length: n }, () => ({ el: h('div', { class: 'ds-slot' }), row: -1 }));
      box.replaceChildren(...slots.map((s) => s.el), line, counter);
      Object.assign(box.style, { top: `${top.bottom}px`, height: `${area}px` });
      v.lineH = Math.min(v.rowH, unit * scale) * 0.86;
      line.style.height = `${v.lineH}px`;
      counter.style.fontSize = `${Math.round(Math.min(64, v.rowH * 0.5))}px`;
    }
    // 見えている段はそのまま。その先だけを、新しい譜面で並べ直す
    const keep = fresh ? 0 : Math.max(...slots.map((s) => s.row)) + 1;
    for (const r of rows.slice(keep)) r.el.remove();
    rows = rows.slice(0, keep);
    const from = keep ? rows.at(-1).to : 0;
    const rest = list.slice(from);
    v.bars = fitBars(rest, v);
    for (let i = 0; i < rest.length; i += v.bars) {
      const own = rest.slice(i, i + v.bars);
      const row = {
        i: rows.length, list: own, to: from + i + own.length, no: from + i + 1, b0: own[0].b, b1: own.at(-1).b + own.at(-1).len, done: false, first: null,
        el: h('div', { class: 'ds-row wait', dataset: { row: rows.length }, style: { height: `${v.unit * v.scale}px` } }),
      };
      row.job = drawRow(row);
      rows.push(row);
    }
    stale = false;
  }

  // ---------------- 1 段を描く（1 小節ごとに手を離す） ----------------
  function* drawRow(row) {
    const c = openSvg(row.el, v.width, v.unit);
    const svg = row.el.firstChild;
    fitSvg(svg, `0 0 ${v.width} ${v.unit}`);
    const under = svg.insertBefore(svgEl('g', {}), svg.firstChild); // 連打の帯は、線の下に敷く
    const head = v.wide ? CLEF : 0;
    const need = row.list.map((m) => measureWidth(m, v.min, BEAT_U) + PAD + (m.sig ? SIG : 0));
    const sum = (xs) => xs.reduce((a, b) => a + b, 0);
    // 終わりの、小節の足りない段は、伸ばしすぎない
    const width = row.i && row.list.length < v.bars ? Math.max(sum(need) + head, (v.width * row.list.length) / v.bars) : v.width - 2;
    const spare = (width - head - sum(need)) / sum(row.list.map((m) => m.len));
    const spans = [];
    svg.append(svgEl('text', { class: 'ds-no', x: 1, y: v.up - 40 }, row.no));
    let x = 1;
    for (const [k, m] of row.list.entries()) {
      const w = need[k] + spare * m.len + (k ? 0 : head);
      const last = row.i === rows.length - 1 && k === row.list.length - 1;
      const stave = lineStave(x, v.up - 60, w).setBegBarType(BarlineType.NONE);
      if (last) stave.setEndBarType(BarlineType.END);
      if (!k && v.wide) stave.addClef('percussion');
      if (m.sig) stave.addTimeSignature(`${m.meter}/4`);
      stave.setContext(c).draw();
      drawMeasure({ row, svg, under, c, m, stave, x0: x, x1: x + w, spans });
      x += w;
      if (!last) yield;
    }
    row.at = beatAt(spans);
  }

  function drawMeasure({ row, svg, under, c, m, stave, x0, x1, spans }) {
    const { items } = m;
    const sn = items.map((it) => lineNote(valueOf(it), it.rest, KEY[it.notes?.[0].kind] ?? KEY.don).setStave(stave));
    // 横の位置は自分で決める：どの音にも min の幅を配り、残りを長さに比例して配る
    const start = Math.max(x0 + FIRST, stave.getNoteStartX() + (m.sig || (v.wide && m === row.list[0]) ? 15 : 8));
    const room = x1 - start - 2;
    const least = items.map((it) => itemWidth(it, v.min));
    const total = least.reduce((a, b) => a + b, 0);
    const squeeze = Math.min(1, room / total);
    const per = Math.max(0, room - total) / (m.len * BEAT);
    const xs = [];
    let x = start;
    items.forEach((it, i) => {
      xs.push(x);
      x += least[i] * squeeze + it.ticks * per;
    });
    xs.push(x);
    const voice = new Voice({ num_beats: m.len, beat_value: 4 }).setMode(Voice.Mode.SOFT).addTickables(sn);
    new Formatter().joinVoices([voice]).format([voice], room);
    sn.forEach((n, i) => {
      const t = n.getTickContext();
      t.setX(0);
      t.setX(xs[i] - 6 - n.getAbsoluteX());
    });
    const beams = [];
    const tuplets = [];
    for (let i = 0; i < items.length;) {
      let to = i + 1;
      while (to < items.length && items[to].group === items[i].group) to++;
      const own = beamRuns(sn, { from: i, to }, (j) => items[j].rest || NO_FLAG.has(valueOf(items[j])));
      for (const b of own) b.render_options.flat_beams = true;
      beams.push(...own);
      if (items[i].tuplet) {
        const big = items.slice(i, to).some((it) => it.notes?.[0].big);
        tuplets.push(tupletOf(sn.slice(i, to), items[i].tuplet, own, { y_offset: big ? -5 : 3 }));
      }
      i = to;
    }
    voice.draw(c, stave);
    for (const b of beams) b.setContext(c).draw();
    for (const t of tuplets) t.setContext(c).draw();

    const knots = [];
    items.forEach((it, i) => {
      if (it.rest) {
        if (!i) knots.push([m.b, xs[0]]);
        return;
      }
      if (it.tied) {
        new StaveTie({ first_note: sn[i - 1], last_note: sn[i] }).setContext(c).draw();
        return;
      }
      const n = it.notes[0];
      knots.push([Math.max(m.b, n.b), xs[i]]);
      row.first ??= { x: xs[i], item: n };
      const g = noteEl(svg, sn[i]);
      g.classList.add('ds-note', n.kind, ...(n.big ? ['big'] : []), ...(it.roll ? ['roll'] : []));
      const tip = sn[i].hasStem() ? sn[i].getStemExtents().topY : v.up - 8;
      const spot = { row, x: xs[i], y: v.up + (n.kind === 'ka' ? -5 : 5), top: tip - (n.big ? 10 : 0) - (it.tuplet ? 14 : 0) };
      for (const one of it.notes) {
        els.set(one, g);
        spots.set(one, spot);
      }
      if (n.big) g.append(svgEl('path', { class: 'ds-acc', d: `M${xs[i] - 4} ${tip - 9}l10 3.2l-10 3.2` }));
      if (it.roll) {
        let to = i + 1;
        while (items[to]?.tied) to++;
        const end = xs[to] - 8;
        under.append(svgEl('rect', { class: 'ds-rollbar', x: xs[i] - 9, y: v.up - 4, width: end - xs[i] + 9, height: 18, rx: 9 }));
        const sx = sn[i].hasStem() ? sn[i].getStemX() : xs[i];
        g.append(svgEl('path', { class: 'ds-trem', d: [0, 1, 2].map((j) => `M${sx - 5} ${tip + 12 + j * 5}l10 -4`).join('') }));
        svg.append(svgEl('text', { class: 'ds-word don', x: xs[i], y: v.unit - 6 }, '連打'));
        const text = svg.appendChild(svgEl('text', { class: 'ds-hits', x: (xs[i] + 8 + end) / 2, y: v.up + 10 }, ''));
        rollText.set(n, text);
      } else if (words && n.word) {
        const short = n.word.length === 2 && (items[i + 1] ? xs[i + 1] : x1) - xs[i] < 24;
        svg.append(svgEl('text', { class: `ds-word ${n.kind}`, x: xs[i], y: v.unit - 6 }, short ? n.word[0] : n.word));
      }
    });
    const before = spans.at(-1);
    if (before) before.knots.push([before.b1, xs[0]]); // 線は、次の小節のはじめの音まで、なめらかに
    spans.push({ b0: m.b, b1: m.b + m.len, knots });
    if (m === row.list.at(-1)) knots.push([m.b + m.len, x1 - 2]);
  }

  /** 残りの仕事を 1 つ（1 小節）進める。描けた段は、見えないまま置き場に入れておく */
  function step(row) {
    if (row.job.next().done) {
      row.done = true;
      for (const it of row.list) for (const { notes } of it.items) for (const n of notes ?? []) if (graded.has(n)) paint(n, graded.get(n));
      if (row.i <= cur + v.n) slots[row.i % v.n].el.append(row.el);
    }
  }
  const finish = (row) => { while (!row.done) step(row); };

  // ---------------- 判定の色 ----------------
  const graded = new WeakMap(); // 音 → 5 つの見せ方のどれか
  function paint(item, type) {
    const g = els.get(item);
    if (!g || g.classList.contains('judged')) return;
    g.classList.add('judged', `g-${type}`);
    if (type !== 'miss' && type !== 'wrong') return;
    // 残る ×：ちがう面は玉の上に大きく、叩かなかった音は玉の左上に小さく
    const { x, y } = spots.get(item);
    const [cx, cy, s] = type === 'wrong' ? [x, y, 6.5] : [x - 9, y - 9, 3.2];
    const points = `${cx - s},${cy - s} ${cx + s},${cy + s} ${cx},${cy} ${cx + s},${cy - s} ${cx - s},${cy + s}`;
    g.append(svgEl('polyline', { class: 'ds-x edge', points }), svgEl('polyline', { class: 'ds-x', points }));
  }

  // ---------------- 判定の光と字（canvas） ----------------
  /** 音符の段の、いまの上の端（px）。見えていなければ -1 */
  const slotTop = (spot) => {
    const i = slots.findIndex((s) => s.row === spot.row.i);
    return i < 0 || rows[spot.row.i] !== spot.row ? -1 : top.bottom + i * v.rowH;
  };
  const pageY = (y, from) => from + v.rowH / 2 + (y - v.unit / 2) * v.scale;

  function drawTag(t) {
    const k = (t - tag.at) / TAG_SEC;
    if (k >= 1) return;
    const { look, spot } = tag;
    const from = slotTop(spot);
    if (from < 0) return;
    const w = hud.pen.width(look.text, TAG);
    const x = SIDE + spot.x * v.scale;
    const low = SIDE + 16 * v.scale; // 小節の番号をよける
    let left = x - w / 2;
    let y = pageY(spot.top, from) - TAG * 0.75;
    if (y < from + TAG * 0.6) {
      // 棒の先の上が、となりの段にかかる：段の上の端で、棒の左（叩き終わったほう）に置く。左が無ければ右
      y = from + TAG * 0.6;
      left = x - w - 5 * v.scale;
      if (left < low) left = x + 12 * v.scale;
    }
    left = Math.min(Math.max(left, low), size.w - SIDE - w);
    ctx.globalAlpha = Math.min(1, 4 * (1 - k));
    hud.pen.text(look.text, left, y, TAG, col.hit[look.type], { align: 'left', edge: col.paper });
    ctx.globalAlpha = 1;
  }

  function place(slot, r) {
    if (slot.row >= 0) rows[slot.row]?.el.classList.add('wait');
    slot.row = r;
    const row = rows[r];
    finish(row);
    if (row.el.parentNode !== slot.el) slot.el.append(row.el);
    row.el.classList.remove('wait');
    if (!still && nowSec > 0) row.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: 'ease-out' });
  }

  /** 数えの数字の場所。はじめは、はじめの音に重ねる。一時停止のあとは、次に叩く音符 mark の上（見えていなければ、いまの場所の線） */
  function countPlace(again, mark, x, y) {
    if (!again) return [SIDE + Math.max(20, rows[0].first?.x ?? 0) * v.scale, v.rowH * 0.5];
    const spot = spots.get(mark);
    const from = spot ? slotTop(spot) : -1;
    const r = counter.offsetHeight / 2;
    return from < 0 ? [x, y] : [SIDE + spot.x * v.scale, Math.max(r, pageY(spot.top, from) - top.bottom - r)];
  }

  /**
   * 1 コマ描く（引数は drumLane.js の draw と同じ）
   * @param o.again 一時停止のあとの数えか、o.mark 次に叩く音（item）
   */
  function draw({ now, game, length, words: showWords, count, again = false, mark }) {
    if (!size) resize();
    if (!size) return;
    nowSec = now;
    words = showWords;
    if (stale) {
      for (const n of game.singles) if (n.judged) graded.set(n.item, hitType(n));
      build(game);
    }
    const t = performance.now() / 1000;
    if (t - colAt > 1) {
      col = colorsOf(cv);
      colAt = t;
    }
    const b = beatOf(now);
    cur = Math.min(cur, rows.length - 1);
    while (cur > 0 && b < rows[cur].b0) cur--;
    while (cur < rows.length - 1 && b >= rows[cur].b1) cur++;
    // 段の送り（もう先の段が無ければ、終わった段を残す）
    rowSlots(cur, v.n, rows.length).forEach((r, i) => {
      const s = slots[i];
      if (r >= 0 && s.row !== r && !(s.row === cur - 1 && s.row >= 0 && now - secOf(rows[cur].b0) < LATE)) place(s, r);
      s.el.classList.toggle('now', r === cur);
    });
    // 先の段を、音の無いときに描いておく。間に合わなくなりそうなら、音があっても進める
    const next = rows.find((r) => r.i > cur && !r.done);
    if (next) {
      const free = !game.singles.some((n) => !n.judged && n.item.s > now - 0.08 && n.item.s < now + 0.1);
      if (free || (next.i <= cur + v.n && secOf(rows[cur].b1) - now < 1.2)) step(next);
    } else {
      const ready = rows[cur + v.n];
      if (ready && ready.el.parentNode == null) slots[ready.i % v.n].el.append(ready.el);
    }
    for (const s of slots) if (s.el.children.length > 2) s.el.querySelector(':scope > .wait')?.remove(); // 弾き終わった段を外す（見えている段は残す。流し直すと、先の段より前にあることがある）

    // いまの場所の線
    const place0 = slots.findIndex((s) => s.row === cur);
    const row = rows[cur];
    const mid = (r) => (r + 0.5) * v.rowH;
    const lineX = SIDE + row.at(Math.max(0, b)).x * v.scale;
    line.style.transform = `translate(${lineX - 1.5}px, ${mid(place0) - v.lineH / 2}px)`;
    line.classList.toggle('on', (!count || again) && b >= 0);
    el.classList.toggle('again', again && !!count); // 数えのあいだ、済んだ音は薄く
    if (counter.textContent !== String(count || '')) {
      counter.textContent = count || '';
      counter.classList.toggle('small', again);
      const [x, y] = countPlace(again, mark, lineX, mid(place0));
      counter.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
    // 連打の数
    const sum = game.rolls.reduce((a, r) => a + r.hits, 0);
    if (sum !== hits) {
      hits = sum;
      for (const r of game.rolls) {
        const e = rollText.get(r.item);
        if (e && r.hits && e.textContent !== String(r.hits)) e.textContent = r.hits;
      }
    }
    // 判定の光と、ゲージ・判定の字・コンボ・点
    ctx.clearRect(0, 0, size.w, size.h);
    fx.behind(t, col);
    drawTag(t);
    const score = game.score();
    hud.drawGauge(top, col, score, t);
    hud.drawPop(top, col, t);
    hud.drawScore(top, col, t, score);
    hud.drawProgress(size.w, size.h, col, now, length);
  }

  return {
    el,
    draw,
    load: () => { stale = true; },
    judged(r) {
      const look = hitLook(r);
      const { item } = r.note;
      hud.judged(look);
      graded.set(item, look.type);
      paint(item, look.type);
      const spot = spots.get(item);
      const from = spot ? slotTop(spot) : -1;
      if (from < 0) return;
      Object.assign(tag, { at: performance.now() / 1000, look, spot });
      if (!look.tapped) return;
      const radius = HEAD * v.scale * (look.big ? BIG_FX : 1);
      const near = look.type === 'great' || look.type === 'good';
      fx.hit(look.type, {
        x: SIDE + spot.x * v.scale, y: pageY(spot.y, from), r: radius, rim: radius * 1.25, half: radius * 2.4,
        dir: near ? (look.side === 'early' ? -1 : 1) : 0, // 楽譜では、時間が左から右へ進む
      });
    },
    rolled: () => {},
    empty: () => {},
    shown: hud.shown,
    /** いま見えている最後の段の終わりまで、あと何秒か（曲のもとの速さで）。その小節線の音から、新しい譜面にする */
    ahead() {
      const last = Math.max(-1, ...slots.map((s) => s.row));
      return rows[last] ? secOf(rows[last].b1) - nowSec - 0.12 : 3;
    },
  };
}
