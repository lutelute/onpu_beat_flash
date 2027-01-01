// 太鼓ビートの、ゲージ・判定の字・コンボ・点・曲の進み（流れる丸 drumLane.js と楽譜 drumScore.js の両方で使う）
const POP = 0.55; // 判定の字の出ている秒
const FONT = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
const LABEL = { perfect: 'Perfect', great: 'Great', good: 'Good', miss: 'Miss' };

export function colorsOf(el) {
  const cs = getComputedStyle(el);
  const v = (n) => cs.getPropertyValue(n).trim();
  return {
    ink: v('--ink'), sub: v('--sub'), line: v('--line'), paper: v('--paper'), ok: v('--ok'), warn: v('--warn'), ng: v('--ng'), gold: v('--gold'),
    don: v('--don'), donEdge: v('--don-edge'), ka: v('--ka'), kaIn: v('--ka-in'), band: v('--drum-band'), pit: v('--surface-2'),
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
  if (h < 250) return { gauge: { x: 14, y: 10, w: w * 0.4, h: 9 }, y: 17, line: 28, popX: w * 0.53, comboX: w * 0.72, right: w - 14, bottom: 32 };
  return { gauge: { x: 14, y: 12, w: w - 28, h: 11 }, y: 48, line: 36, popX: 60, comboX: w * 0.52, right: w - 14, bottom: 68 };
}

/**
 * @param o.ctx   描く先、o.still 動きを減らす設定
 * 置き場 at = { gauge: { x, y, w, h }, y: 字の行のまん中, line: 行の高さ, popX: 判定の字のまん中, comboX, right: 点の右端 }
 */
export function makeHud({ ctx, still }) {
  const pen = makePen(ctx);
  let pop = null; // いちばん新しい判定 { at, grade, timing }
  let bump = -1; // コンボの増えた時刻

  function drawGauge(at, col, { gauge: value, clear, cleared }) {
    const { x, y, w, h } = at.gauge;
    ctx.fillStyle = col.pit;
    pen.pill(x, y, w, h);
    ctx.fill();
    ctx.strokeStyle = col.line;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (value > 0) {
      ctx.save();
      pen.pill(x, y, w, h);
      ctx.clip();
      ctx.fillStyle = cleared ? col.ok : col.don;
      ctx.fillRect(x, y, (w * value) / 100, h);
      ctx.restore();
    }
    // クリアの線
    const cx = x + (w * clear) / 100;
    ctx.fillStyle = col.ink;
    ctx.fillRect(cx - 1, y - 3, 2, h + 6);
    pen.text('クリア', Math.min(cx + 5, x + w - 36), y + h + 9, 10, cleared ? col.ok : col.sub, { align: 'left', weight: 700 });
  }
  function drawPop(at, col, t) {
    if (!pop || t - pop.at >= POP) return;
    const k = (t - pop.at) / POP;
    const size = Math.min(24, at.line * 0.62);
    const s = LABEL[pop.grade] + (pop.timing ? ` ${pop.timing}` : '');
    const x = Math.max(at.popX, pen.width(s, size) / 2 + 10);
    ctx.globalAlpha = Math.min(1, 3 * (1 - k));
    pen.text(s, x, at.y - (still ? 0 : 4 * k), size, pop.grade === 'miss' ? col.ng : pop.grade === 'good' ? col.warn : col.ok);
    ctx.globalAlpha = 1;
  }
  function drawScore(at, col, t, { points, streak }) {
    pen.text(points.toLocaleString('ja-JP'), at.right, at.y, Math.min(22, at.line * 0.58), col.ink, { align: 'right' });
    if (streak < 5) return;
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
    judged({ grade, dt }) {
      const near = grade === 'great' || grade === 'good';
      pop = { at: performance.now() / 1000, grade, timing: near ? (dt < 0 ? '早め' : '遅め') : '' };
      if (grade !== 'miss') bump = pop.at;
    },
  };
}
