// 太鼓ビートの、判定の光（流れる丸 drumLane.js と楽譜 drumScore.js で共通）。何を出すかは core/drumHit.js
//   behind = 音の後ろに描くもの（光・輪・すじ）、front = 前に描くもの（×・連打の輪）。来る音を隠さないように分ける
// 入れ物は決まった数を使い回し、コマごとに配列やオブジェクトは作らない
import { HITS } from '../core/drumHit.js';

const TAU = Math.PI * 2;
const SLOTS = 4;
const LIFE = { perfect: 0.42, great: 0.36, good: 0.32, wrong: 0.35, miss: 0.25, empty: 0.16 }; // 出ている秒
const FILL = 0.11; // 丸の中が満ちて、引くまでの秒
const CUT = 0.07; // 次を叩いたら、前の光がこの秒で引く
const GHOST = 0.35;
const ROLL = 0.18;
export const BIG_FX = 1.3; // 大きい音

// すじの向きと長さ：上下へ多く、音の来る右へは短く
const ray = (deg, len) => ({ x: Math.cos((deg * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180), len });
const RAYS = {
  perfect: [ray(-90, 1), ray(-52, 0.8), ray(-128, 0.95), ray(90, 1), ray(52, 0.8), ray(128, 0.95), ray(180, 0.85), ray(0, 0.3)],
  great: [ray(-62, 0.5), ray(-118, 0.5), ray(62, 0.5), ray(118, 0.5)],
};

/** × を 1 つ。edge = ふちどりの色（無ければ付けない） */
export function cross(ctx, x, y, s, width, color, edge) {
  ctx.beginPath();
  ctx.moveTo(x - s, y - s);
  ctx.lineTo(x + s, y + s);
  ctx.moveTo(x + s, y - s);
  ctx.lineTo(x - s, y + s);
  ctx.lineCap = 'round';
  if (edge) {
    ctx.lineWidth = width + 4;
    ctx.strokeStyle = edge;
    ctx.stroke();
  }
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.lineCap = 'butt';
}

/** @param o.ctx 描く先、o.still 動きを減らす設定（広がる輪とすじを出さず、色と形だけにする） */
export function makeHitFx({ ctx, still }) {
  const slots = Array.from({ length: SLOTS }, () => ({ at: -9, cut: 0, type: '', x: 0, y: 0, r: 0, rim: 0, half: 0, dir: 0, ghost: null, ghostR: 0, glow: null }));
  const rolls = Array.from({ length: SLOTS }, () => ({ at: -9, x: 0, y: 0, r: 0 }));
  let turn = 0;
  let rollTurn = 0;

  const circle = (x, y, r, width, color) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  /** 前の光が引いていく割合（次を叩いていなければ 1） */
  const left = (e, t) => (e.cut ? Math.max(0, 1 - (t - e.cut) / CUT) : 1);

  /**
   * @param type 5 つの見せ方か 'empty'（音の無いところを叩いた）
   * @param o.r   光の大きさのもと、o.rim 丸の縁の半径、o.half 光の届く上下の幅
   * @param o.dir 早め・遅めの印の向き（1 = 右、-1 = 左、0 = 無し）
   * @param o.ghost 叩いた瞬間に音がいた x（無ければ null）、o.ghostR その半径
   */
  function hit(type, { x, y, r, rim = r, half = r * 2, dir = 0, ghost = null, ghostR = 0 }) {
    const t = performance.now() / 1000;
    for (const s of slots) if (!s.cut) s.cut = t;
    const e = slots[turn++ % SLOTS];
    Object.assign(e, { at: t, cut: 0, type, x, y, r, rim, half, dir, ghost, ghostR, glow: null });
    if (type === 'perfect') {
      e.glow = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 3);
      e.glow.addColorStop(0, 'rgb(255 200 60 / 0.75)');
      e.glow.addColorStop(1, 'rgb(255 200 60 / 0)');
    }
  }

  /** 早め・遅めの向き：丸のその側に、太い弧と三角 */
  function side(e, color) {
    const from = e.dir > 0 ? 0 : Math.PI;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r * 1.3, from - 0.6, from + 0.6);
    ctx.lineWidth = Math.max(2.5, e.r * 0.16);
    ctx.strokeStyle = color;
    ctx.stroke();
    const s = Math.max(3.5, e.r * 0.24);
    const x = e.x + e.dir * (e.r * 1.3 + s * 0.9);
    ctx.beginPath();
    ctx.moveTo(x, e.y - s);
    ctx.lineTo(x + e.dir * s * 1.3, e.y);
    ctx.lineTo(x, e.y + s);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawOne(e, t, col) {
    const age = t - e.at;
    const on = left(e, t);
    if (!on) return;
    const { x, y, r, type } = e;
    const color = type === 'perfect' ? col.hit.shine : col.hit[type];
    if (e.ghost != null && age < GHOST) {
      ctx.globalAlpha = on * 0.7 * Math.min(1, 2 * (1 - age / GHOST));
      circle(e.ghost, y, e.ghostR, 2.5, color);
    }
    const life = LIFE[type];
    if (age >= life) return;
    const k = age / life;
    const out = still ? 0 : 1 - (1 - k) * (1 - k); // はじめ速く、あとはゆっくり広がる
    const fade = on * Math.min(1, 1.8 * (1 - k));
    if (type === 'empty') {
      ctx.globalAlpha = 0.35 * fade;
      circle(x, y, e.rim, 3, col.sub);
    } else if (type === 'miss' || type === 'wrong') {
      ctx.globalAlpha = fade * (type === 'miss' ? 0.8 : 1);
      circle(x, y, e.rim, Math.max(2, r * 0.17), color);
    } else if (type === 'perfect') {
      ctx.globalAlpha = fade * 0.8;
      ctx.fillStyle = e.glow;
      ctx.fillRect(x - r * 3, y - e.half, r * 6, 2 * e.half);
      const fill = still ? 0.45 : Math.min(1, (FILL - age) / (FILL * 0.6));
      if (fill > 0) {
        ctx.globalAlpha = on * fill;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fillStyle = color;
        ctx.fill();
      }
      ctx.globalAlpha = fade;
      circle(x, y, r * (1.12 + 0.55 * out), Math.max(2, r * (0.3 - 0.18 * out)), color);
    } else {
      const great = type === 'great';
      if (great && (still || age < FILL)) {
        ctx.globalAlpha = on * 0.28;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fillStyle = color;
        ctx.fill();
      }
      ctx.globalAlpha = fade;
      circle(x, y, r * (1.08 + (great ? 0.36 : 0.16) * out), Math.max(great ? 2 : 1.5, r * (great ? 0.17 - 0.07 * out : 0.08)), color);
    }
    if (HITS[type]?.rays && !still) {
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.5, r * 0.15 * (1 - 0.5 * k));
      ctx.strokeStyle = color;
      ctx.globalAlpha = fade;
      ctx.beginPath();
      for (const d of RAYS[type]) {
        const a = r * (1.3 + 0.55 * out * d.len);
        const b = a + r * 0.8 * d.len * (1 - 0.6 * k);
        ctx.moveTo(x + d.x * a, y + d.y * a);
        ctx.lineTo(x + d.x * b, y + d.y * b);
      }
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    if (e.dir) {
      ctx.globalAlpha = fade;
      side(e, color);
    }
  }

  return {
    hit,
    /** 連打の 1 打 */
    roll(x, y, r) {
      const e = rolls[rollTurn++ % SLOTS];
      e.at = performance.now() / 1000;
      e.x = x;
      e.y = y;
      e.r = r;
    },
    behind(t, col) {
      for (const e of slots) if (t - e.at < 0.5) drawOne(e, t, col);
      ctx.globalAlpha = 1;
    },
    /** ちがう面の × */
    front(t, col) {
      for (const e of slots) {
        const k = (t - e.at) / LIFE.wrong;
        if (e.type !== 'wrong' || k >= 1) continue;
        ctx.globalAlpha = left(e, t) * Math.min(1, 2.5 * (1 - k));
        cross(ctx, e.x, e.y, e.r * 0.62, Math.max(2.5, e.r * 0.24), col.hit.wrong, col.paper);
      }
      ctx.globalAlpha = 1;
    },
    rolls(t, col) {
      for (const e of rolls) {
        const k = (t - e.at) / ROLL;
        if (k >= 1) continue;
        ctx.globalAlpha = 0.9 * (1 - k);
        const r = e.r * (still ? 0.8 : 0.5 + 0.4 * k);
        circle(e.x, e.y, r, 4.5, col.donEdge); // 連打の帯も金なので、ふちを付ける
        circle(e.x, e.y, r, 2.5, col.hit.shine);
      }
      ctx.globalAlpha = 1;
    },
  };
}
