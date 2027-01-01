// 太鼓ビートのレーン（canvas）。左の丸に向かって、音が右から流れてくる
//   ドン = 塗った丸、カッ = 太い輪、連打 = 丸い端の帯。色だけでなく形でも見分けられるように
// 描く部分は 1 つずつ関数に分けてある（見た目を変えるときは、その関数だけを直す）。寸法は core/drumFlow.js
import { h } from '../ui/dom.js';
import { BIG, flowSpeed, gapsOf, laneLayout } from '../core/drumFlow.js';
import { hitLook, hitType } from '../core/drumHit.js';
import { BIG_FX, cross, makeHitFx } from './drumHitFx.js';
import { colorsOf, fitCanvas, makeHud, popEdge } from './drumHud.js';
import { makeStage } from './drumStage.js';

const TAU = Math.PI * 2;

/**
 * 流す音（game の item）には、口で言うリズム word を付けておく（core/drumFlow.js の withWords）
 * @param o.L       場面の寿命
 * @param o.barSec  1 小節の秒（曲のもとの速さ）
 * @param o.phrases 区切りと盛り上がり（drumChart の phrases）
 */
export function makeDrumLane({ L, barSec, phrases = [] }) {
  // 奥から：動かない背景 → 提灯（変わったときだけ）→ 流れる音とお客さん（毎コマ）
  const back = h('canvas', { class: 'dl-back' });
  const lamps = h('canvas', { class: 'dl-lamps' });
  const cv = h('canvas', { class: 'dl-main' });
  const el = h('div', { class: 'drum-lane', role: 'img', 'aria-label': '右から流れてくる音。塗った丸はドン、輪はカッ' }, back, lamps, cv);
  const ctx = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hud = makeHud({ ctx, lamps, still });
  const { text, pill } = hud.pen;
  const stage = makeStage({ ctx, back, still });
  const fx = makeHitFx({ ctx, still });
  let lay = null;
  let top = null; // ゲージと字の置き場（drumHud.js の at）
  let col = null;
  let colAt = -Infinity;
  let gaps = [];
  let pps = 0; // いまの速さ（難しさを途中で変えたら、なめらかに近づける）
  let goal = 0;

  const resize = () => {
    const size = fitCanvas(cv, ctx);
    if (!size) return;
    lay = laneLayout(size.w, size.h, gaps);
    top = { gauge: lay.gauge, y: lay.y - lay.band / 2 - lay.line * 0.42, line: lay.line, popX: lay.hitX, comboX: Math.max(size.w * 0.5, lay.hitX + 105), right: size.w - 14 };
    pps = goal = flowSpeed(lay, barSec, gaps);
    colAt = -Infinity; // 背景も、次のコマで描き直す
  };
  const watch = new ResizeObserver(resize);
  watch.observe(cv);
  L.signal.addEventListener('abort', () => watch.disconnect(), { once: true });

  /** 流す音が決まった・変わった（drumChart の notes の並び） */
  function load(notes) {
    gaps = gapsOf(notes);
    if (lay) goal = flowSpeed(lay, barSec, gaps);
  }

  // ---------------- 部分ごとの絵 ----------------
  function drawBand(xOf, bars, beats, now, t) {
    const { w, y, band, hitX, r } = lay;
    // 帯の下は背景を透かさず、音が見分けやすい地の色に
    ctx.fillStyle = col.paper;
    ctx.fillRect(0, y - band / 2, w, band);
    ctx.fillStyle = col.band;
    ctx.fillRect(0, y - band / 2, w, band);
    stage.drawBand(t, now, phrases, lay, col);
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
    let s = word;
    if (s.length === 2 && hud.pen.width(s, lay.word, 700) > room - 3) s = s[0]; // 字が重ならないように
    text(s, x, lay.y + lay.band / 2 + lay.word * 0.5 + 5, lay.word, col.sub, { weight: 700 });
  }
  /** 通り過ぎる音：薄く。叩かなかった・大きくずれたものには、小さな × */
  function drawGone(x, n) {
    drawNote(x, n.item.kind, n.item.big, true);
    if (hitType(n) !== 'miss') return;
    ctx.globalAlpha = 0.85;
    cross(ctx, x, lay.y, lay.r * 0.3, Math.max(2, lay.r * 0.12), col.hit.miss, col.paper);
    ctx.globalAlpha = 1;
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
      stage.fit(lay, lay, col);
    }
    pps = Math.abs(goal - pps) < 0.5 ? goal : pps + (goal - pps) * 0.04;
    const { w, hitX, r } = lay;
    const xOf = (s) => hitX + (s - now) * pps;
    const reach = r * BIG + 4;
    ctx.clearRect(0, 0, w, lay.h);
    const score = game.score();
    stage.drawPapers(t, lay);
    stage.drawCrowd(t, now, beats, bars, score.gauge, score.cleared);
    hud.drawGauge(top, col, score, t);
    drawBand(xOf, bars, beats, now, t);
    // 見えている音を集めて、遠いほうから描く（手前の音ほど上）
    const seen = [];
    for (const n of game.singles) {
      if (n.judged && (n.old || n.grade !== 'miss')) continue; // old = 一時停止の前に済んだ音
      const x = xOf(n.item.s);
      if (x > -reach && x < w + reach) seen.push({ x, n });
    }
    for (const roll of game.rolls) {
      const from = roll.from ?? roll.item.s; // 途中で止めた連打は、残りだけ
      if (from >= roll.item.end) continue;
      const x = xOf(from);
      const x2 = xOf(roll.item.end);
      if (x2 > -reach && x < w + reach) seen.push({ x, x2, roll });
    }
    seen.sort((a, b) => b.x - a.x);
    // 光 → 通り過ぎた音 → ちがう面の × → これから来る音。来る音がいちばん手前（隠さない）
    fx.behind(t, col);
    for (const { x, n } of seen) if (n?.judged) drawGone(x, n);
    fx.front(t, col);
    for (const { x, x2, n, roll } of seen) {
      if (roll) drawRoll(x, x2, roll, now >= (roll.from ?? roll.item.s) && now <= roll.item.end);
      else if (!n.judged) drawNote(x, n.item.kind, n.item.big, false);
    }
    fx.rolls(t, col);
    if (showWords) {
      let right = Infinity;
      for (const { x, x2, n, roll } of seen) {
        // 連打の字は、帯が通り過ぎるまで左の端にとどまる
        if (roll) {
          const at = Math.max(x + lay.word * 1.5, lay.word * 3);
          if (x2 > lay.word * 4 && right - at > lay.word * 3.6) drawWord(roll.item.word, at, right - x);
        }
        else if (!n.judged) drawWord(n.item.word, x, right - x);
        right = x;
      }
    }
    for (const { x, x2, roll } of seen) {
      if (roll?.hits) text(String(roll.hits), Math.min(x2, Math.max(x, hitX)), lay.y + 1, r * 1.25, '#fff', { edge: '#5a2a08' });
    }
    stage.drawFlyers(t, lay, col, popEdge(top) + r * 0.5, lay.gauge.x + (lay.gauge.w * Math.min(9, Math.floor(score.gauge / 10)) + lay.gauge.w / 2) / 10, lay.gauge.y + lay.gauge.h * 0.5);
    hud.drawPop(top, col, t);
    hud.drawScore(top, col, t, score);
    if (count) text(String(count), hitX, lay.y + 1, r * 1.7, col.ink); // 叩く場所の丸の中（まだ何も重ならない）
    hud.drawProgress(w, lay.h, col, now, length);
  }

  return {
    el,
    draw,
    load,
    /** 判定を見せる。r = drumGame の press・sweep の戻り値、rate = いまの速さ（ずれ dt を、流れる幅に直す） */
    judged(r, rate = 1) {
      const look = hitLook(r);
      hud.judged(look);
      stage.judged(r);
      if (!lay || !look.tapped) return; // 叩かなかった Miss では、丸は光らせない
      const near = look.type === 'great' || look.type === 'good';
      fx.hit(look.type, {
        x: lay.hitX, y: lay.y, r: lay.r * (look.big ? BIG_FX : 1), rim: lay.r + 1, half: lay.band / 2,
        dir: near ? (look.side === 'early' ? 1 : -1) : 0, // 早く叩いた音は、まだ丸の右にいる
        ghost: near ? lay.hitX - r.dt * rate * pps : null, ghostR: lay.r * (look.big ? BIG : 1),
      });
    },
    rolled: () => { if (lay) fx.roll(lay.hitX, lay.y, lay.r); },
    /** 音の無いところを叩いた */
    empty: () => { if (lay) fx.hit('empty', { x: lay.hitX, y: lay.y, r: lay.r, rim: lay.r + 1 }); },
    shown: hud.shown,
    /** いま見えている右端まで、あと何秒か（曲のもとの速さで） */
    ahead: () => (lay ? (lay.w - lay.hitX + lay.r * BIG) / Math.min(pps, goal) : 3),
  };
}
