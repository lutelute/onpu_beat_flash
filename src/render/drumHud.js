// 太鼓ビートの、ゲージ・判定の字・コンボ・点・曲の進み（流れる丸 drumLane.js と楽譜 drumScore.js の両方で使う）
import { makeLantern } from '../art/lantern.js';
import { HITS } from '../core/drumHit.js';
import { LANTERNS, comboMark, lanternFill } from '../core/drumStage.js';

const POP = 0.6; // 判定の字の出ている秒
const TIMING = 0.7; // 「早め・遅め」の字の、判定の字に対する大きさ
const MARK_SEC = 0.9; // 節目のコンボのひとこと
const FONT = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
/** 判定の字の右の端。ここから右は、コンボの数字（3 けた）のもの */
export const popEdge = (at) => at.comboX - 54;

export function colorsOf(el) {
  const cs = getComputedStyle(el);
  const v = (n) => cs.getPropertyValue(n).trim();
  return {
    ink: v('--ink'), sub: v('--sub'), line: v('--line'), paper: v('--paper'), ok: v('--ok'), warn: v('--warn'), ng: v('--ng'), gold: v('--gold'),
    don: v('--don'), donEdge: v('--don-edge'), ka: v('--ka'), kaIn: v('--ka-in'), band: v('--drum-band'), pit: v('--surface-2'),
    skyTop: v('--fest-top'), skyLow: v('--fest-low'), shade: v('--fest-shade'), makuA: v('--maku-a'), makuB: v('--maku-b'), cap: v('--lantern-cap'),
    hit: { perfect: v('--hit-perfect'), shine: v('--hit-shine'), great: v('--hit-great'), good: v('--hit-good'), wrong: v('--hit-wrong'), miss: v('--hit-miss') },
  };
}

/** canvas の大きさを画面に合わせる → { w, h }（まだ置かれていなければ null） */
export function fitCanvas(cv, ctx) {
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  if (!w || !h) return null;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}

export function makePen(ctx) {
  // 引数：字・場所・大きさ・色。edge = ふちどりの色
  return {
    text(s, x, y, size, color, { align = 'center', weight = 800, edge = null } = {}) {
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
    },
    width(s, size, weight = 800) {
      ctx.font = `${weight} ${size}px ${FONT}`;
      return ctx.measureText(s).width;
    },
    pill(x, y, w, h) {
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(h, w), h, h / 2);
    },
  };
}

/** 楽譜の上の、ゲージと字の置き場。低い画面では 1 段にまとめる。bottom = ここから下に楽譜 */
export function hudPlace(w, h) {
  if (h < 250) return { gauge: { x: 14, y: 5, w: w * 0.4, h: 22 }, y: 17, line: 25, popX: w * 0.53, comboX: w * 0.72, right: w - 14, bottom: 32 };
  return { gauge: { x: 12, y: 7, w: w - 24, h: 32 }, y: 62, line: 34, popX: 60, comboX: w * 0.52, right: w - 14, bottom: 77 }; // 字の行は、提灯の「クリア」の字より下
}

/**
 * @param o.ctx   描く先（コマごとに描くもの）、o.lamps 提灯だけの canvas（変わったときだけ描く）、o.still 動きを減らす設定
 * 置き場 at = { gauge: { x, y, w, h }, y: 字の行のまん中, line: 行の高さ, popX: 判定の字のまん中, comboX, right: 点の右端 }
 */
export function makeHud({ ctx, lamps, still }) {
  const pen = makePen(ctx);
  let pop = null; // いちばん新しい判定 { at, look }（look は core/drumHit.js の hitLook）
  let bump = -1; // コンボの増えた時刻
  let mark = 0; // 節目のコンボ（50・100…）と、その時刻
  let markAt = -9;
  let last = 0;
  let lantern = null;
  let lanternKey = '';
  let drawn = '';
  let drawnAt = -9;
  const lampCtx = lamps.getContext('2d');
  const lampPen = makePen(lampCtx);

  /** 提灯を 10 個。10% ごとに 1 つ灯り、途中の分は下から少しずつ。クリアに要るところに小さな旗 */
  function drawGauge(at, col, { gauge: value, clear, cleared }, t) {
    const { x, y, w, h } = at.gauge;
    const cell = w / LANTERNS;
    const key = `${w}|${h}|${clear}|${cleared}|${value.toFixed(1)}|${col.pit}|${col.sub}`;
    // 変わったときだけ描き直す。揺れている・明滅しているあいだは、1 秒に 20 回ほど
    if (key === drawn && !((cleared && !still) && t - drawnAt > 0.045)) return;
    drawn = key;
    drawnAt = t;
    const form = `${w}|${h}|${col.pit}|${col.sub}`;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (form !== lanternKey) {
      lanternKey = form;
      lantern = makeLantern(Math.min(cell * 0.72, h * 0.8), h, dpr, col);
      lamps.width = Math.round((w + 2 * x) * dpr);
      lamps.height = Math.round((y + h + 14) * dpr);
      Object.assign(lamps.style, { width: `${w + 2 * x}px`, height: `${y + h + 14}px` }); // 低い画面の楽譜では、左の 4 割だけ
    }
    const ctx = lampCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w + 2 * x, y + h + 14);
    // 綱
    ctx.strokeStyle = col.cap;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 12, y - 1);
    for (let i = 0; i < LANTERNS; i++) ctx.quadraticCurveTo(x + cell * i, y + 1, x + cell * (i + 0.5), y + h * 0.07);
    ctx.quadraticCurveTo(x + w, y + 1, x + w + 12, y - 1);
    ctx.stroke();
    const glow = value >= 100 && !still ? 0.76 + 0.24 * Math.sin(t * 2.6) : 1;
    for (let i = 0; i < LANTERNS; i++) {
      lantern.draw(ctx, x + cell * (i + 0.5), y, lanternFill(i, value), cleared, cleared && !still ? Math.sin(t * 2.2 + i * 0.7) * 0.07 : 0, glow);
    }
    // クリアの旗
    const fx = x + (w * clear) / 100;
    const size = Math.max(7, h * 0.26);
    ctx.strokeStyle = col.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(fx, y - 2);
    ctx.lineTo(fx, y + h + 2);
    ctx.stroke();
    ctx.fillStyle = cleared ? col.gold : col.ok;
    ctx.beginPath();
    ctx.moveTo(fx, y - 2);
    ctx.lineTo(fx + size * 1.25, y - 2 + size * 0.5);
    ctx.lineTo(fx, y - 2 + size);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.stroke();
    if (at.line >= 26) lampPen.text('クリア', fx - 4, y + h + 6, 10, cleared ? col.ok : col.sub, { align: 'right', weight: 700 }); // 右には点がある
  }
  function drawPop(at, col, t) {
    if (!pop || t - pop.at >= POP) return;
    const k = (t - pop.at) / POP;
    const { type, label, timing } = pop.look;
    let size = Math.min(36, at.line) * HITS[type].size;
    const widthOf = () => pen.width(label, size) + (timing ? size * 0.2 + pen.width(timing, size * TIMING) : 0);
    const edge = popEdge(at);
    let w = widthOf();
    if (w > edge - 8) { // コンボの数字に届かないように
      size *= (edge - 8) / w;
      w = widthOf();
    }
    // 出るときに、少し弾む
    const s = still ? 1 : 1 + 0.2 * Math.exp(-9 * k) * Math.cos(k * 20);
    const mid = Math.min(Math.max(at.popX, w / 2 + 8), edge - w / 2);
    const x = mid - (w * s) / 2;
    const color = col.hit[type];
    ctx.globalAlpha = Math.min(1, 4 * (1 - k));
    pen.text(label, x, at.y, size * s, color, { align: 'left', edge: col.paper });
    if (timing) pen.text(timing, mid + (w * s) / 2, at.y + size * 0.1, size * s * TIMING, color, { align: 'right', edge: col.paper });
    ctx.globalAlpha = 1;
  }
  function drawScore(at, col, t, { points, streak }) {
    pen.text(points.toLocaleString('ja-JP'), at.right, at.y, Math.min(22, at.line * 0.58), col.ink, { align: 'right' });
    if (streak !== last) {
      last = streak;
      if (comboMark(streak)) { mark = streak; markAt = t; }
    }
    if (streak < 5) return;
    // 節目では、数字が弾んで、ひとこと
    const since = (t - markAt) / MARK_SEC;
    if (since < 1 && streak >= mark) {
      const spring = still ? 0 : Math.exp(-6 * since) * Math.cos(since * 16);
      ctx.globalAlpha = Math.min(1, 6 * (1 - since));
      // 狭い画面では、判定の字と点のあいだに収める
      const s = `${mark} コンボ！`;
      const full = Math.min(26, at.line * 0.72);
      const from = popEdge(at) + 8;
      const room = at.right - 90 - from;
      const size = full * Math.min(1, room / (pen.width(s, full) * 1.1));
      const half = pen.width(s, size) * 0.55;
      const x = Math.min(Math.max(at.comboX + 12, from + half), from + room - half);
      pen.text(s, x, at.y, size * (1 + 0.3 * spring), col.don, { edge: col.paper });
      ctx.globalAlpha = 1;
      return;
    }
    const k = still ? 0 : Math.max(0, 1 - (t - bump) / 0.12);
    const size = Math.min(28, at.line * 0.7) * (1 + 0.14 * k);
    pen.text(String(streak), at.comboX, at.y, size, col.ink, { align: 'right' });
    pen.text('コンボ', at.comboX + 5, at.y + size * 0.12, Math.max(10, size * 0.48), col.sub, { align: 'left', weight: 700 });
  }
  /** 曲の進み具合（いちばん下の細い線） */
  function drawProgress(w, h, col, now, length) {
    ctx.fillStyle = col.pit;
    ctx.fillRect(0, h - 4, w, 4);
    ctx.fillStyle = col.sub;
    ctx.fillRect(0, h - 4, (w * Math.max(0, Math.min(now, length))) / length, 4);
  }
  return {
    pen, drawGauge, drawPop, drawScore, drawProgress,
    judged(look) {
      pop = { at: performance.now() / 1000, look };
      if (look.type !== 'miss' && look.type !== 'wrong') bump = pop.at;
    },
    /** いちばん新しい見せ方（自動テスト用） */
    shown: () => pop?.look ?? null,
  };
}
