// 太鼓ビートのお客さん：目と手足のある音符の 5 人（四分音符・八分音符・連桁の 2 人組・付点・四分休符）。canvas に描く
//   舞台（render/drumStage.js）と、結果の画面の小さな絵（crowdPicture）で使う
import { h } from '../ui/dom.js';
import { GUESTS, guestX, hopOf } from '../core/drumStage.js';

const TAU = Math.PI * 2;
// 体の色（明るい画面・暗い画面のどちらでも見える、中くらいの明るさ）と、濃い色（棒・手足）
const COLORS = [['#8a5fd6', '#55359a'], ['#1f9e8c', '#0e6558'], ['#dd5c86', '#97305a'], ['#cf8d14', '#865603'], ['#4a7fe0', '#2450a0']];

/** 手か足：付け根から曲がって先まで。先に丸い手・靴 */
function limb(c, x0, y0, x1, y1, bend, r) {
  c.beginPath();
  c.moveTo(x0, y0);
  c.quadraticCurveTo((x0 + x1) / 2 + bend, (y0 + y1) / 2, x1, y1);
  c.stroke();
  c.beginPath();
  c.arc(x1, y1, r, 0, TAU);
  c.fill();
}
function shoe(c, x0, y0, x1, y1, side) {
  c.beginPath();
  c.moveTo(x0, y0);
  c.lineTo(x1, y1 - 2);
  c.stroke();
  c.beginPath();
  c.ellipse(x1 + side * 2, y1 - 1.6, 4.6, 2.8, 0, 0, TAU);
  c.fill();
}
/** 顔。mood：'glad'（手を挙げて笑う）・'worry'（眉が下がる）・'' */
function face(c, x, y, k, mood, dark) {
  const gap = 5.4 * k;
  if (mood === 'glad') { // 笑った目
    c.strokeStyle = '#fff';
    c.lineWidth = 2.1 * k;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.arc(x + s * gap, y + 1 * k, 2.9 * k, Math.PI * 1.1, Math.PI * 1.9);
      c.stroke();
    }
  } else {
    for (const s of [-1, 1]) {
      c.fillStyle = '#fff';
      c.beginPath();
      c.ellipse(x + s * gap, y, 3.5 * k, 4.3 * k, 0, 0, TAU);
      c.fill();
      c.fillStyle = '#22202c';
      c.beginPath();
      c.arc(x + s * gap + 0.5 * k, y + (mood === 'worry' ? 1.3 : 0.4) * k, 2 * k, 0, TAU);
      c.fill();
    }
  }
  c.strokeStyle = mood === 'worry' ? dark : '#fff';
  c.lineWidth = 1.7 * k;
  c.beginPath();
  if (mood === 'worry') {
    for (const s of [-1, 1]) { c.moveTo(x + s * (gap + 3.4 * k), y - 4.6 * k); c.lineTo(x + s * (gap - 2.6 * k), y - 7.2 * k); }
    c.stroke();
    c.strokeStyle = '#fff';
    c.beginPath();
    c.arc(x, y + 10.4 * k, 3 * k, Math.PI * 1.15, Math.PI * 1.85);
    c.stroke();
  } else if (mood === 'glad') {
    c.fillStyle = '#fff';
    c.moveTo(x - 4 * k, y + 4.6 * k);
    c.quadraticCurveTo(x, y + 11.5 * k, x + 4 * k, y + 4.6 * k);
    c.closePath();
    c.fill();
  } else {
    c.arc(x, y + 4.4 * k, 3.2 * k, Math.PI * 0.15, Math.PI * 0.85);
    c.stroke();
  }
}
const oval = (c, x, y, rx, ry, tilt) => {
  c.beginPath();
  c.ellipse(x, y, rx, ry, tilt, 0, TAU);
  c.fill();
};

function shadow(c, x, y, size, hop) {
  const a = c.globalAlpha;
  c.globalAlpha = a * 0.16 * (1 - 0.5 * hop);
  c.fillStyle = '#000';
  oval(c, x, y + 1, size * 0.24 * (1 - 0.25 * hop), size * 0.035, 0);
  c.globalAlpha = a;
}
/** 着地で少しつぶれ、跳ぶと伸びる */
const squashOf = (hop) => 1 + 0.07 * hop - 0.05 * Math.max(0, 1 - hop * 5);

/**
 * 1 人描く。高さ 100 の枠の中（足もと = 0、頭の上 = -100、左右 ±43）に描いて、size に合わせて縮める
 * @param i 0〜4、x・y 足もとのまん中、size 高さ、hop 跳ねた高さ（0〜1）、mood 顔、sway 手の振り（-1〜1）
 */
export function drawGuest(c, i, x, y, size, hop = 0, mood = '', sway = 0) {
  const [body, dark] = COLORS[i % GUESTS];
  const s = size / 100;
  c.save();
  if (hop != null) shadow(c, x, y, size, hop); // null = 影もつぶれも無い、もとの形
  const squash = hop == null ? 1 : squashOf(hop);
  c.translate(x, y - size * 0.2 * hop);
  c.scale(s / Math.sqrt(squash), s * squash);
  c.lineCap = c.lineJoin = 'round';
  const up = mood === 'glad';
  const arms = (lx, rx, ay) => {
    c.strokeStyle = c.fillStyle = dark;
    c.lineWidth = 3.4;
    if (up) {
      limb(c, lx, ay, lx - 11 + sway * 3, ay - 23, -7, 3.6);
      limb(c, rx, ay, rx + 11 + sway * 3, ay - 23, 7, 3.6);
    } else if (mood === 'worry') { // 手を前で合わせる
      limb(c, lx, ay, -4, ay + 12, -10, 3.4);
      limb(c, rx, ay, 4, ay + 12, 10, 3.4);
    } else {
      limb(c, lx, ay, lx - 11, ay + 8 - 5 * sway, -4, 3.5);
      limb(c, rx, ay, rx + 11, ay + 8 + 5 * sway, 4, 3.5);
    }
  };
  const legs = (cx, top, wide = 7) => {
    c.strokeStyle = c.fillStyle = dark;
    c.lineWidth = 3.6;
    shoe(c, cx - wide, top, cx - wide - 1, 0, -1);
    shoe(c, cx + wide, top, cx + wide + 1, 0, 1);
  };
  const stem = (sx, from, to) => {
    c.strokeStyle = dark;
    c.lineWidth = 4.2;
    c.beginPath();
    c.moveTo(sx, from);
    c.lineTo(sx, to);
    c.stroke();
  };
  if (i === 2) {
    // 連桁の 2 人組：肩を並べて、桁でつながっている
    for (const k of [-1, 1]) {
      c.strokeStyle = c.fillStyle = dark;
      c.lineWidth = 3.2;
      shoe(c, k * 19 - 5, -14, k * 19 - 5.5, 0, -1);
      shoe(c, k * 19 + 5, -14, k * 19 + 5.5, 0, 1);
    }
    stem(-4, -28, -84);
    stem(34, -28, -88);
    c.fillStyle = dark;
    c.beginPath();
    c.moveTo(-6, -90);
    c.lineTo(36, -95);
    c.lineTo(36, -83);
    c.lineTo(-6, -78);
    c.closePath();
    c.fill();
    arms(-33, 35, -24);
    c.fillStyle = body;
    oval(c, -19, -26, 17, 14, -0.3);
    oval(c, 19, -26, 17, 14, -0.3);
    face(c, -19, -27, 0.8, mood, dark);
    face(c, 19, -27, 0.8, mood, dark);
  } else if (i === 4) {
    // 四分休符：ぎざぎざの体
    legs(1, -16, 6);
    arms(-13, 15, -40);
    c.strokeStyle = body;
    c.lineWidth = 17;
    c.beginPath();
    c.moveTo(-9, -86);
    c.lineTo(9, -66);
    c.quadraticCurveTo(-13, -52, 0, -40);
    c.lineTo(11, -28);
    c.stroke();
    c.lineWidth = 12;
    c.beginPath();
    c.moveTo(11, -28);
    c.quadraticCurveTo(-13, -37, -9, -20);
    c.stroke();
    face(c, 3, -65, 0.9, mood, dark);
  } else {
    // 四分音符・八分音符・付点四分：大きな玉が顔
    legs(0, -18);
    stem(21, -36, -92);
    if (i === 1) { // 旗
      c.fillStyle = dark;
      c.beginPath();
      c.moveTo(19.4, -94);
      c.bezierCurveTo(23, -78, 42, -76, 37, -52);
      c.bezierCurveTo(37, -66, 27, -69, 20.5, -73);
      c.closePath();
      c.fill();
    }
    arms(-22, 22, -30);
    c.fillStyle = body;
    oval(c, 0, -34, 25, 20, -0.32);
    c.globalAlpha = 0.22;
    c.fillStyle = '#fff';
    oval(c, -6, -44, 11, 4.6, -0.42);
    c.globalAlpha = 1;
    face(c, -1, -35, 1.08, mood, dark);
    if (i === 3) { // 付点：となりで弾む小さな点
      c.fillStyle = body;
      const dy = -14 - 10 * hop;
      oval(c, 37, dy, 6.4, 6.4, 0);
      c.fillStyle = '#fff';
      oval(c, 35, dy - 0.6, 1.5, 2, 0);
      oval(c, 39.4, dy - 0.6, 1.5, 2, 0);
    }
  }
  c.restore();
}

/**
 * 演奏中のお客さん。顔と手の形ごとに 1 回だけ描いておき、コマごとには写すだけ（60 コマを保つため）
 * @returns (ctx, i, x, y, 大きさの倍率, hop, mood, pose 0 | 1) => void
 */
export function guestSprites(size, dpr) {
  // 1 枚の canvas に、横に 5 人・縦に顔と手の形（3 × 2）を並べる（canvas を何枚も作ると、はじめのコマが遅れる）
  const moods = ['', 'glad', 'worry'];
  const w = Math.ceil(size * 1.12 * dpr);
  const t = Math.ceil(size * 1.16 * dpr);
  const sheet = document.createElement('canvas');
  sheet.width = w * GUESTS;
  sheet.height = t * moods.length * 2;
  const s = sheet.getContext('2d');
  moods.forEach((mood, m) => {
    for (let i = 0; i < GUESTS; i++) {
      for (let pose = 0; pose < 2; pose++) {
        s.setTransform(dpr, 0, 0, dpr, w * i, t * (m * 2 + pose));
        drawGuest(s, i, w / dpr / 2, t / dpr - 3, size, null, mood, pose ? 0.9 : -0.9);
      }
    }
  });
  const W = w / dpr;
  const H = t / dpr;
  return (c, i, x, y, k, hop, mood, pose) => {
    shadow(c, x, y, size * k, hop);
    const tall = squashOf(hop) * k;
    const wide = k / Math.sqrt(squashOf(hop));
    c.drawImage(sheet, w * i, t * (moods.indexOf(mood) * 2 + pose), w, t, x - (W / 2) * wide, y - size * 0.2 * hop - (H - 3) * tall, W * wide, H * tall);
  };
}

/** 結果の画面の小さな絵：5 人が並んで跳ねる（動きを減らす設定では、手を挙げて立つ） */
export function crowdPicture(L) {
  const W = 300;
  const H = 74;
  const cv = h('canvas', { class: 'crowd-pic', role: 'img', 'aria-label': '手を挙げて跳ねる、音符のお客さんたち' });
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr;
  cv.height = H * dpr;
  const c = cv.getContext('2d');
  c.scale(dpr, dpr);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const draw = (t) => {
    c.clearRect(0, 0, W, H);
    for (let i = 0; i < GUESTS; i++) {
      const p = (t / 620 + i * 0.16) % 1;
      drawGuest(c, i, guestX(i, GUESTS, W), H - 3, 56, still ? 0 : hopOf(p, true), 'glad', still ? 0 : Math.sin(t / 200 + i));
    }
  };
  draw(0);
  if (!still) {
    let raf = requestAnimationFrame(function loop(t) {
      draw(t);
      raf = requestAnimationFrame(loop);
    });
    L.signal.addEventListener('abort', () => cancelAnimationFrame(raf), { once: true });
  }
  return cv;
}
