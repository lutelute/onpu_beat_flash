// 提灯の絵（太鼓ビートのゲージ）。灯っていない・暖かい・金色 の 3 枚を、はじめに 1 回だけ描いておき、コマごとには写すだけ
const LOOK = {
  warm: { top: '#ffd08a', mid: '#fb8f3c', low: '#dc5a1e', rib: 'rgb(140 50 8 / 0.34)', mark: '#fff6e0', glow: 'rgb(255 150 60 / 0.75)' },
  gold: { top: '#fff3b4', mid: '#ffcf3f', low: '#eda312', rib: 'rgb(140 88 0 / 0.34)', mark: '#7c3d00', glow: 'rgb(255 205 70 / 0.9)' },
};
const PAD = 0.3; // 光のにじむ余白（提灯の高さに対して）

/** 1 枚描く。w × h は提灯の大きさ。まわりに光の余白を付けた canvas を返す */
function paint(w, h, dpr, look, col) {
  const pad = h * PAD;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil((w + 2 * pad) * dpr);
  cv.height = Math.ceil((h + 2 * pad) * dpr);
  const c = cv.getContext('2d');
  c.scale(dpr, dpr);
  c.translate(pad, pad);
  const top = h * 0.13;
  const low = h * 0.84;
  const cap = (y, tall, wide) => {
    c.fillStyle = col.cap;
    c.beginPath();
    c.roundRect((w - wide) / 2, y, wide, tall, Math.min(2, tall / 2));
    c.fill();
  };
  // 胴：上下がすぼまった、ふっくらした形
  c.beginPath();
  c.moveTo(w * 0.24, top);
  c.bezierCurveTo(-w * 0.07, h * 0.24, -w * 0.07, h * 0.72, w * 0.24, low);
  c.lineTo(w * 0.76, low);
  c.bezierCurveTo(w * 1.07, h * 0.72, w * 1.07, h * 0.24, w * 0.76, top);
  c.closePath();
  if (look) {
    const g = c.createRadialGradient(w / 2, h * 0.5, h * 0.05, w / 2, h * 0.5, h * 0.5);
    g.addColorStop(0, look.top);
    g.addColorStop(0.55, look.mid);
    g.addColorStop(1, look.low);
    c.shadowColor = look.glow;
    c.shadowBlur = h * 0.24 * dpr;
    c.fillStyle = g;
    c.fill();
    c.shadowColor = 'transparent';
  } else {
    c.fillStyle = col.pit;
    c.fill();
    c.lineWidth = 1;
    c.strokeStyle = col.sub;
    c.globalAlpha = 0.55;
    c.stroke();
    c.globalAlpha = 1;
  }
  // 骨（横の線）
  c.save();
  c.clip();
  c.strokeStyle = look ? look.rib : col.sub;
  c.globalAlpha = look ? 1 : 0.28;
  c.lineWidth = Math.max(0.6, h * 0.018);
  for (let i = 1; i < 6; i++) {
    const y = top + ((low - top) * i) / 6;
    c.beginPath();
    c.moveTo(-2, y - h * 0.012);
    c.quadraticCurveTo(w / 2, y + h * 0.03, w + 2, y - h * 0.012);
    c.stroke();
  }
  c.restore();
  cap(h * 0.06, h * 0.085, w * 0.56);
  cap(h * 0.825, h * 0.07, w * 0.56);
  // 房
  c.strokeStyle = look ? look.low : col.sub;
  c.globalAlpha = look ? 1 : 0.5;
  c.lineWidth = Math.max(0.8, h * 0.028);
  c.beginPath();
  for (const k of [-0.07, 0, 0.07]) { c.moveTo(w / 2, h * 0.89); c.lineTo(w * (0.5 + k), h); }
  c.stroke();
  // まん中の印：八分音符
  c.globalAlpha = look ? 1 : 0.4;
  c.fillStyle = c.strokeStyle = look ? look.mark : col.sub;
  c.beginPath();
  c.ellipse(w * 0.43, h * 0.61, h * 0.085, h * 0.062, -0.4, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = Math.max(0.9, h * 0.034);
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(w * 0.43 + h * 0.075, h * 0.59);
  c.lineTo(w * 0.43 + h * 0.075, h * 0.31);
  c.quadraticCurveTo(w * 0.43 + h * 0.1, h * 0.4, w * 0.43 + h * 0.19, h * 0.45);
  c.stroke();
  return cv;
}

/** 提灯の 3 枚。draw(ctx, x まん中, y 上の端, 灯り 0〜1, 金色か, 傾き) */
export function makeLantern(w, h, dpr, col) {
  const off = paint(w, h, dpr, null, col);
  const warm = paint(w, h, dpr, LOOK.warm, col);
  const gold = paint(w, h, dpr, LOOK.gold, col);
  const pad = h * PAD;
  const W = w + 2 * pad;
  const H = h + 2 * pad;
  return {
    draw(ctx, x, y, fill, isGold, tilt, glow = 1) {
      ctx.save();
      ctx.translate(x, y);
      if (tilt) ctx.rotate(tilt);
      if (fill < 1 || glow < 1) ctx.drawImage(off, -W / 2, -pad, W, H);
      if (fill > 0) {
        // 下から灯る：胴の高さの fill までを写す
        const k = fill >= 1 ? 0 : (pad + h * (0.84 - 0.71 * fill)) / H;
        const src = isGold ? gold : warm;
        ctx.globalAlpha = glow;
        ctx.drawImage(src, 0, src.height * k, src.width, src.height * (1 - k), -W / 2, -pad + H * k, W, H * (1 - k));
      }
      ctx.restore();
    },
  };
}
