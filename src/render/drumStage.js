// 太鼓ビートの舞台：背景（やぐらの影と幕）・お客さん・飛んでいく丸・紙吹雪・帯の光り方（流れる丸 drumLane.js の上下に描く）
// 動かない背景は別の canvas に 1 回だけ描いておく。コマごとに新しい配列やオブジェクトは作らない
import { guestSprites } from '../art/drumCrowd.js';
import { WORRY, guestCount, guestPlace, guestX, heatAt, hopOf } from '../core/drumStage.js';

const TAU = Math.PI * 2;
const FLY = 0.35; // 丸が提灯まで飛ぶ秒
const FLYERS = 12;
const FLASH = 0.2; // 大きい音で帯が明るくなる秒
const ENTER = 0.5; // お客さんが出てくる秒
const PAPERS = 26;
const PAPER = ['#f2b33d', '#e46a8c', '#5f9bea', '#48b39f', '#a27ae0'];

/** 背景：空の色・幕・やぐらの影・並んだ小さな灯り */
function paintBack(cv, w, h, dpr, lay, col) {
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const c = cv.getContext('2d');
  c.scale(dpr, dpr);
  const sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, col.skyTop);
  sky.addColorStop(1, col.skyLow);
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  // やぐら：下の空いたところのまん中に、屋根・欄干・足
  const floor = h - 6;
  const top = lay.y + lay.band / 2 + lay.word + 8;
  const tall = floor - top;
  if (tall > 44) {
    const m = w / 2;
    const half = Math.min(w * 0.2, tall * 0.95);
    c.fillStyle = col.shade;
    c.beginPath(); // 屋根
    c.moveTo(m - half * 1.16, top + tall * 0.26);
    c.quadraticCurveTo(m - half * 0.5, top + tall * 0.2, m, top);
    c.quadraticCurveTo(m + half * 0.5, top + tall * 0.2, m + half * 1.16, top + tall * 0.26);
    c.closePath();
    c.fill();
    for (const x of [-0.86, 0.86]) c.fillRect(m + half * x - 3, top + tall * 0.26, 6, tall * 0.36);
    c.fillRect(m - half * 1.1, top + tall * 0.6, half * 2.2, tall * 0.07); // 床
    c.fillRect(m - half, top + tall * 0.48, half * 2, 3); // 欄干
    for (let i = -3; i <= 3; i++) c.fillRect(m + (half * i) / 3.2 - 1, top + tall * 0.48, 2, tall * 0.13);
    c.lineWidth = 6;
    c.strokeStyle = col.shade;
    c.beginPath(); // 足と筋交い
    c.moveTo(m - half * 0.9, top + tall * 0.66); c.lineTo(m - half * 1.06, floor);
    c.moveTo(m + half * 0.9, top + tall * 0.66); c.lineTo(m + half * 1.06, floor);
    c.stroke();
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(m - half * 0.92, top + tall * 0.7); c.lineTo(m + half, floor);
    c.moveTo(m + half * 0.92, top + tall * 0.7); c.lineTo(m - half, floor);
    c.stroke();
    // 左右へ渡した綱と、小さな灯り
    for (const side of [-1, 1]) {
      const x0 = m + side * half * 1.1;
      const x1 = side < 0 ? 0 : w;
      const y0 = top + tall * 0.24;
      const sag = tall * 0.2;
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(x0, y0);
      c.quadraticCurveTo((x0 + x1) / 2, y0 + sag * 2, x1, y0);
      c.stroke();
      const n = Math.max(2, Math.round(Math.abs(x1 - x0) / 46));
      for (let i = 1; i < n; i++) {
        const k = i / n;
        c.beginPath();
        c.arc(x0 + (x1 - x0) * k, y0 + 4 * sag * k * (1 - k) + 5, 3.6, 0, TAU);
        c.fill();
      }
    }
  }
  // 幕：提灯のうしろに、この作品の色（藤色と藍）の垂れ幕。下の端は波形
  const drop = lay.gauge.y + lay.gauge.h * 0.62;
  const n = Math.max(6, Math.round(w / 74)) * 2;
  const step = w / n;
  for (let i = 0; i < n; i++) {
    c.fillStyle = i % 2 ? col.makuA : col.makuB;
    c.beginPath();
    c.moveTo(i * step, 0);
    c.lineTo((i + 1) * step, 0);
    c.lineTo((i + 1) * step, drop);
    c.quadraticCurveTo((i + 0.5) * step, drop + step * 0.34, i * step, drop);
    c.closePath();
    c.fill();
  }
}

/** @param o.ctx コマごとに描く先、o.back 背景の canvas、o.still 動きを減らす設定 */
export function makeStage({ ctx, back, still }) {
  let backKey = '';
  let place = { room: 0, size: 0, y: 0 };
  let guest = null; // お客さんを写す関数
  let w = 0;
  let h = 0;
  let most = 0; // いちばん増えたときのゲージ
  let misses = 0; // 続けた Miss
  let flash = -9;
  let hot = 0; // 盛り上がり（なめらかに）
  let beatAt = 0; // いまの拍（beats の番号）
  let barAt = 0;
  const came = new Float64Array(5).fill(-1); // 出てきた時刻
  const fly = Array.from({ length: FLYERS }, () => ({ at: -9, don: true, big: false }));
  let turn = 0;

  return {
    /** 大きさか色が変わったときだけ、背景を描き直す */
    fit(size, lay, col) {
      const key = `${size.w}|${size.h}|${lay.y}|${col.skyTop}|${col.shade}`;
      if (key === backKey) return;
      backKey = key;
      ({ w, h } = size);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      paintBack(back, w, h, dpr, lay, col);
      place = guestPlace(lay);
      guest = place.room ? guestSprites(place.size, dpr) : null;
    },
    /** 帯の色：見せ場では少し暖かく、大きい音では一瞬明るく */
    drawBand(t, now, phrases, lay, col) {
      const goal = heatAt(phrases, now) === 3 && now > 0 ? 1 : 0;
      hot = still ? goal : hot + (goal - hot) * 0.04;
      if (hot > 0.01) {
        ctx.globalAlpha = 0.13 * hot;
        ctx.fillStyle = col.don;
        ctx.fillRect(0, lay.y - lay.band / 2, w, lay.band);
      }
      const k = (t - flash) / FLASH;
      if (k < 1) {
        ctx.globalAlpha = 0.3 * (1 - k);
        ctx.fillStyle = col.gold;
        ctx.fillRect(0, lay.y - lay.band / 2, w, lay.band);
      }
      ctx.globalAlpha = 1;
    },
    /** お客さん。拍は曲の時計に合わせる */
    drawCrowd(t, now, beats, bars, gauge, cleared) {
      most = Math.max(most, gauge);
      if (!place.room) return;
      if (beats[beatAt] > now) beatAt = 0;
      while (beatAt < beats.length - 1 && beats[beatAt + 1] <= now) beatAt++;
      if (bars[barAt] > now) barAt = 0;
      while (barAt < bars.length - 1 && bars[barAt + 1] <= now) barAt++;
      const from = beats[beatAt];
      const len = (beats[beatAt + 1] ?? from + 0.5) - from;
      const phase = now < from ? 0 : Math.min(1, (now - from) / len);
      const head = Math.abs(from - bars[barAt]) < 0.01;
      const hop = still || now < 0 ? 0 : hopOf(phase, head);
      const mood = misses >= WORRY ? 'worry' : cleared ? 'glad' : '';
      const n = guestCount(most, place.room);
      for (let i = 0; i < n; i++) {
        if (came[i] < 0) came[i] = t;
        const k = still ? 1 : Math.min(1, (t - came[i]) / ENTER);
        ctx.globalAlpha = k;
        guest(ctx, i, guestX(i, place.room, w), place.y, 0.7 + 0.3 * k, hop, mood, still ? 0 : (beatAt + i) % 2);
      }
      ctx.globalAlpha = 1;
    },
    /** 紙吹雪：見せ場のあいだ、帯と字の行をよけて落ちる */
    drawPapers(t, lay) {
      if (still || hot < 0.05) return;
      const skipTop = lay.y - lay.band / 2 - lay.line;
      const skipLow = lay.y + lay.band / 2 + lay.word + 10;
      for (let i = 0; i < PAPERS; i++) {
        const y = ((t * (17 + (i % 5) * 4) + i * 61.7) % (h + 20)) - 10;
        if (y > skipTop - 4 && y < skipLow + 4) continue;
        const x = (((i * 0.618034) % 1) * w + Math.sin(t * 0.9 + i * 2.1) * 12 + w) % w;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(t * (1 + (i % 3) * 0.5) + i);
        ctx.scale(1, Math.cos(t * 2.3 + i));
        ctx.globalAlpha = 0.75 * hot;
        ctx.fillStyle = PAPER[i % PAPER.length];
        ctx.fillRect(-3.4, -2.2, 6.8, 4.4);
        ctx.restore();
      }
    },
    /** 叩いた丸が、半円を描いて提灯へ飛ぶ。to = 灯りかけの提灯の場所 */
    drawFlyers(t, lay, col, toX, toY) {
      if (still) return;
      for (let i = 0; i < FLYERS; i++) {
        const f = fly[i];
        const k = (t - f.at) / FLY;
        if (k < 0 || k >= 1) continue;
        // 叩いた場所と提灯を直径の両端にした半円（平たくして、画面の中に収める）
        const a = Math.PI * (1 - k);
        const x = (lay.hitX + toX) / 2 + ((toX - lay.hitX) / 2) * Math.cos(a);
        const y = lay.y + (toY - lay.y) * k - Math.sin(a) * Math.min(lay.y - toY, 60) * 0.5;
        const r = lay.r * (f.big ? 1.25 : 0.9) * (1 - 0.62 * k);
        ctx.globalAlpha = 1 - 0.35 * k;
        ctx.beginPath();
        ctx.arc(x, Math.max(r, y), r, 0, TAU);
        ctx.fillStyle = f.don ? col.don : col.kaIn;
        ctx.fill();
        ctx.lineWidth = f.don ? 2 : r * 0.36;
        ctx.strokeStyle = f.don ? col.donEdge : col.ka;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
    judged({ note, grade }) {
      misses = grade === 'miss' ? misses + 1 : 0;
      if (grade === 'miss') return;
      const t = performance.now() / 1000;
      if (note.item.big && !still) flash = t;
      if (grade === 'good') return;
      const f = fly[turn++ % FLYERS];
      f.at = t;
      f.don = note.item.kind === 'don';
      f.big = note.item.big;
    },
  };
}
