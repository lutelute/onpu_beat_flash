// 太鼓ビートのレーン（canvas 1 枚）。左の丸に向かって、音が右から流れてくる
//   ドン = 塗った丸、カッ = 太い輪、連打 = 丸い端の帯。色だけでなく形でも見分けられるように
// 描く部分は 1 つずつ関数に分けてある（見た目を変えるときは、その関数だけを直す）。寸法は core/drumFlow.js
import { BIG, flowSpeed, gapsOf, laneLayout } from '../core/drumFlow.js';

const TAU = Math.PI * 2;
const POP = 0.55; // 判定の字の出ている秒
const RING = 0.32; // 輪の広がる秒
const FONT = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
const LABEL = { perfect: 'Perfect', great: 'Great', good: 'Good', miss: 'Miss' };

function colorsOf(el) {
  const cs = getComputedStyle(el);
  const v = (n) => cs.getPropertyValue(n).trim();
  return {
    ink: v('--ink'), sub: v('--sub'), line: v('--line'), paper: v('--paper'), ok: v('--ok'), warn: v('--warn'), ng: v('--ng'), gold: v('--gold'),
    don: v('--don'), donEdge: v('--don-edge'), ka: v('--ka'), kaIn: v('--ka-in'), band: v('--drum-band'), pit: v('--surface-2'),
  };
}

/**
 * 流す音（game の item）には、口で言うリズム word を付けておく（core/drumFlow.js の withWords）
 * @param o.L       場面の寿命
 * @param o.barSec  1 小節の秒（曲のもとの速さ）
 */
export function makeDrumLane({ L, barSec }) {
  const cv = h2canvas();
  const ctx = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lay = null;
  let col = null;
  let colAt = -Infinity;
  let gaps = [];
  let pps = 0; // いまの速さ（難しさを途中で変えたら、なめらかに近づける）
  let goal = 0;
  let pops = []; // { at, grade, late }
  let rings = []; // { at, kind, big }
  let bump = -1; // コンボの増えた時刻

  const resize = () => {
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    lay = laneLayout(w, h, gaps);
    pps = goal = flowSpeed(lay, barSec, gaps);
  };
  const watch = new ResizeObserver(resize);
  watch.observe(cv);
  L.signal.addEventListener('abort', () => watch.disconnect(), { once: true });

  /** 流す音が決まった・変わった（drumChart の notes の並び） */
  function load(notes) {
    gaps = gapsOf(notes);
    if (lay) goal = flowSpeed(lay, barSec, gaps);
  }

  const text = (s, x, y, size, color, { align = 'center', weight = 800, edge = null } = {}) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if (edge) {
      ctx.lineWidth = Math.max(3, size * 0.22);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = edge;
      ctx.strokeText(s, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  };
  const pill = (x, y, w, h) => {
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(h, w), h, h / 2);
  };

  // ---------------- 部分ごとの絵 ----------------
  function drawGauge({ gauge: value, clear, cleared }) {
    const { x, y, w, h } = lay.gauge;
    ctx.fillStyle = col.pit;
    pill(x, y, w, h);
    ctx.fill();
    ctx.strokeStyle = col.line;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (value > 0) {
      ctx.save();
      pill(x, y, w, h);
      ctx.clip();
      ctx.fillStyle = cleared ? col.ok : col.don;
      ctx.fillRect(x, y, (w * value) / 100, h);
      ctx.restore();
    }
    // クリアの線
    const cx = x + (w * clear) / 100;
    ctx.fillStyle = col.ink;
    ctx.fillRect(cx - 1, y - 3, 2, h + 6);
    text('クリア', Math.min(cx + 5, x + w - 36), y + h + 9, 10, cleared ? col.ok : col.sub, { align: 'left', weight: 700 });
  }
  function drawBand(xOf, bars, beats, now) {
    const { w, y, band, hitX, r } = lay;
    ctx.fillStyle = col.band;
    ctx.fillRect(0, y - band / 2, w, band);
    const rule = (s, color, width) => {
      const x = xOf(s);
      if (x < -2 || x > w + 2) return;
      ctx.fillStyle = color;
      ctx.fillRect(x - width / 2, y - band / 2, width, band);
    };
    const until = now + (w - hitX) / pps;
    const from = now - hitX / pps;
    for (const s of beats) if (s >= from && s <= until) rule(s, col.line, 1);
    for (const s of bars) if (s >= from && s <= until) rule(s, col.sub, 2);
    // 叩く場所
    ctx.beginPath();
    ctx.arc(hitX, y, r * BIG, 0, TAU);
    ctx.fillStyle = col.paper;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = col.sub;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(hitX, y, r + 1, 0, TAU);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = col.ink;
    ctx.stroke();
  }
  function drawNote(x, kind, big, gone) {
    const { y } = lay;
    const r = lay.r * (big ? BIG : 1);
    ctx.globalAlpha = gone ? 0.28 : 1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    if (kind === 'don') {
      ctx.fillStyle = col.donEdge;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r - Math.max(2, r * 0.11), 0, TAU);
      ctx.fillStyle = col.don;
      ctx.fill();
    } else {
      // 太い輪。中は帯の色で抜く（重なった後ろの音が透けないように塗る）
      ctx.fillStyle = col.kaIn;
      ctx.fill();
      const t = r * 0.36;
      ctx.beginPath();
      ctx.arc(x, y, r - t / 2, 0, TAU);
      ctx.lineWidth = t;
      ctx.strokeStyle = col.ka;
      ctx.stroke();
    }
    // となりの音との境目
    ctx.beginPath();
    ctx.arc(x, y, r + 0.75, 0, TAU);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = col.paper;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function drawRoll(x1, x2, roll, active) {
    const { y } = lay;
    const r = lay.r * (roll.item.big ? BIG : 1);
    ctx.fillStyle = col.donEdge;
    pill(x1 - r, y - r, x2 - x1 + 2 * r, 2 * r);
    ctx.fill();
    ctx.fillStyle = active ? col.gold : col.don;
    const e = Math.max(2, r * 0.11);
    pill(x1 - r + e, y - r + e, x2 - x1 + 2 * r - 2 * e, 2 * r - 2 * e);
    ctx.fill();
    // 続いていることが分かる点
    ctx.fillStyle = col.donEdge;
    ctx.globalAlpha = 0.45;
    for (let x = x1 + r * 1.6; x < x2; x += r * 0.9) {
      ctx.beginPath();
      ctx.arc(x, y, r * 0.13, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    drawNote(x1, 'don', roll.item.big, false);
  }
  function drawWord(word, x, room) {
    if (!word) return;
    ctx.font = `700 ${lay.word}px ${FONT}`;
    let s = word;
    if (s.length === 2 && ctx.measureText(s).width > room - 3) s = s[0]; // 字が重ならないように
    text(s, x, lay.y + lay.band / 2 + lay.word * 0.5 + 5, lay.word, col.sub, { weight: 700 });
  }
  function drawEffects(t) {
    const { y, r, hitX, line, band } = lay;
    rings = rings.filter((e) => t - e.at < RING);
    if (!still) {
      for (const e of rings) {
        const k = (t - e.at) / RING;
        ctx.beginPath();
        ctx.arc(hitX, y, r * (e.big ? BIG : 1) * (1 + 0.7 * k), 0, TAU);
        ctx.globalAlpha = 1 - k;
        ctx.lineWidth = 5 * (1 - k) + 1;
        ctx.strokeStyle = e.kind === 'don' ? col.don : col.ka;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    pops = pops.filter((e) => t - e.at < POP).slice(-1); // いちばん新しいものだけ
    for (const e of pops) {
      const k = (t - e.at) / POP;
      const size = Math.min(24, line * 0.62);
      ctx.globalAlpha = Math.min(1, 3 * (1 - k));
      ctx.font = `800 ${size}px ${FONT}`;
      const s = LABEL[e.grade] + (e.timing ? ` ${e.timing}` : '');
      const x = Math.max(hitX, ctx.measureText(s).width / 2 + 10);
      text(s, x, y - band / 2 - line * 0.42 - (still ? 0 : 4 * k), size, e.grade === 'miss' ? col.ng : e.grade === 'good' ? col.warn : col.ok);
      ctx.globalAlpha = 1;
    }
  }
  function drawScore(t, { points, streak }) {
    const { w, y, band, line } = lay;
    const at = y - band / 2 - line * 0.42;
    text(points.toLocaleString('ja-JP'), w - 14, at, Math.min(22, line * 0.58), col.ink, { align: 'right' });
    if (streak < 5) return;
    const k = still ? 0 : Math.max(0, 1 - (t - bump) / 0.12);
    const size = Math.min(28, line * 0.7) * (1 + 0.14 * k);
    const mid = Math.max(w * 0.5, lay.hitX + 105);
    text(String(streak), mid, at, size, col.ink, { align: 'right' });
    text('コンボ', mid + 5, at + size * 0.12, Math.max(10, size * 0.48), col.sub, { align: 'left', weight: 700 });
  }

  /**
   * 1 コマ描く
   * @param o.now   いま聞こえている、曲の秒
   * @param o.game  makeDrumGame、o.bars・o.beats 小節線と拍（曲の秒）、o.length 曲の長さ
   * @param o.words 口で言うリズムを出すか、o.count 数えの数字（無ければ 0）
   */
  function draw({ now, game, bars, beats, length, words: showWords, count }) {
    if (!lay) resize();
    if (!lay) return;
    const t = performance.now() / 1000;
    if (t - colAt > 1) {
      col = colorsOf(cv);
      colAt = t;
    }
    pps = Math.abs(goal - pps) < 0.5 ? goal : pps + (goal - pps) * 0.04;
    const { w, hitX, r } = lay;
    const xOf = (s) => hitX + (s - now) * pps;
    const reach = r * BIG + 4;
    ctx.clearRect(0, 0, w, lay.h);
    const score = game.score();
    drawGauge(score);
    drawBand(xOf, bars, beats, now);
    // 見えている音を集めて、遠いほうから描く（手前の音ほど上）
    const seen = [];
    for (const n of game.singles) {
      if (n.judged && n.grade !== 'miss') continue;
      const x = xOf(n.item.s);
      if (x > -reach && x < w + reach) seen.push({ x, n });
    }
    for (const roll of game.rolls) {
      const x = xOf(roll.item.s);
      const x2 = xOf(roll.item.end);
      if (x2 > -reach && x < w + reach) seen.push({ x, x2, roll });
    }
    seen.sort((a, b) => b.x - a.x);
    for (const { x, x2, n, roll } of seen) {
      if (roll) drawRoll(x, x2, roll, now >= roll.item.s && now <= roll.item.end);
      else drawNote(x, n.item.kind, n.item.big, n.judged);
    }
    if (showWords) {
      let right = Infinity;
      for (const { x, x2, n, roll } of seen) {
        // 連打の字は、帯が通り過ぎるまで左の端にとどまる
        if (roll) { if (x2 > lay.word * 4) drawWord(roll.item.word, Math.max(x + lay.word * 1.5, lay.word * 3), right - x); }
        else if (!n.judged) drawWord(n.item.word, x, right - x);
        right = x;
      }
    }
    for (const { x, x2, roll } of seen) {
      if (roll?.hits) text(String(roll.hits), Math.min(x2, Math.max(x, hitX)), lay.y + 1, r * 1.25, '#fff', { edge: '#5a2a08' });
    }
    drawEffects(t);
    drawScore(t, score);
    if (count) text(String(count), hitX, lay.y + 1, r * 1.7, col.ink); // 叩く場所の丸の中（まだ何も重ならない）
    // 曲の進み具合（いちばん下の細い線）
    ctx.fillStyle = col.pit;
    ctx.fillRect(0, lay.h - 4, w, 4);
    ctx.fillStyle = col.sub;
    ctx.fillRect(0, lay.h - 4, (w * Math.max(0, Math.min(now, length))) / length, 4);
  }

  return {
    el: cv,
    draw,
    load,
    /** 判定を見せる。r = drumGame の press・sweep の戻り値 */
    judged({ note, grade, dt }) {
      const at = performance.now() / 1000;
      const near = grade === 'great' || grade === 'good';
      pops.push({ at, grade, timing: near ? (dt < 0 ? '早め' : '遅め') : '' });
      if (grade === 'miss') return;
      bump = at;
      rings.push({ at, kind: note.item.kind, big: note.item.big });
    },
    rolled: () => rings.push({ at: performance.now() / 1000, kind: 'don', big: false }),
    /** いま見えている右端まで、あと何秒か（曲のもとの速さで） */
    ahead: () => (lay ? (lay.w - lay.hitX + lay.r * BIG) / Math.min(pps, goal) : 3),
  };
}

function h2canvas() {
  const cv = document.createElement('canvas');
  cv.className = 'drum-lane';
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', '右から流れてくる音。塗った丸はドン、輪はカッ');
  return cv;
}
