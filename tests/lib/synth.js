// 聞き取りのテストに使う、数式で作った波形（正解の拍が分かる）と、WAV の書き出し
export const RATE = 22050;

const noise = (() => { let s = 12345; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x40000000) - 1; })();
const SOUNDS = {
  click: (t) => Math.sin(2 * Math.PI * 1800 * t) * Math.exp(-t / 0.012),
  kick: (t) => Math.sin(2 * Math.PI * (55 * t + 4 * (1 - Math.exp(-t / 0.03)))) * Math.exp(-t / 0.12),
  snare: (t) => (0.7 * noise() + 0.3 * Math.sin(2 * Math.PI * 190 * t)) * Math.exp(-t / 0.07),
  hat: (t) => noise() * Math.exp(-t / 0.025),
};
const LONG = { click: 0.08, kick: 0.5, snare: 0.35, hat: 0.12 };

export const wave = (sec) => new Float32Array(Math.round(sec * RATE));
/** 名前の音を t 秒に足す */
export function hit(x, t, name, vol = 0.5) {
  const a = Math.round(t * RATE);
  for (let i = 0; i < LONG[name] * RATE && a + i < x.length; i++) if (a + i >= 0) x[a + i] += vol * SOUNDS[name](i / RATE);
}
/** 倍音のある音（歌・鍵盤の代わり）を t 秒から d 秒 */
export function note(x, t, d, midi, vol = 0.2) {
  const f = 440 * 2 ** ((midi - 69) / 12);
  const a = Math.round(t * RATE);
  for (let h = 1; h <= 5 && h * f < 9000; h++) {
    // 正弦波は、1 つずつ回して作る（sin を毎回呼ぶより速い）
    const [c, q] = [Math.cos((2 * Math.PI * h * f) / RATE), Math.sin((2 * Math.PI * h * f) / RATE)];
    let [re, im, fade] = [1, 0, 1];
    const k = Math.exp(-1 / (0.3 * RATE));
    for (let i = 0; i < d * RATE && a + i < x.length; i++) {
      const s = i / RATE;
      x[a + i] += (vol / h) * Math.min(1, s / 0.006) * Math.min(1, (d - s) / 0.03) * (0.55 + 0.45 * fade) * im;
      [re, im, fade] = [re * c - im * q, re * q + im * c, fade * k];
    }
  }
}
export const chord = (x, t, d, ms, vol = 0.1) => { for (const m of ms) note(x, t, d, m, vol); };

/** 16 ビットの WAV（モノラル） */
export function wav(x, rate = RATE) {
  const out = new DataView(new ArrayBuffer(44 + x.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); out.setUint32(4, 36 + x.length * 2, true); text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); text(36, 'data'); out.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) out.setInt16(44 + i * 2, Math.round(32767 * Math.max(-1, Math.min(1, x[i]))), true);
  return new Uint8Array(out.buffer);
}

/** 前奏 → 1 番 → サビ → 間 → … の形のある曲（seconds 秒、120）。通しテストと、画面を撮るときに使う */
export function popSong(seconds = 150) {
  const x = wave(seconds);
  const bars = Math.floor(seconds / 2);
  for (let m = 0; m < bars; m++) {
    const k = m % 40;
    const chorus = k >= 20 && k < 36;
    const v = k < 4 ? 0.35 : chorus ? 1 : 0.55;
    const root = [48, 53, 55, 57][m % 4];
    note(x, m * 2, 1.9, root - 12, 0.16 * v);
    chord(x, m * 2, 1.9, [root + 12, root + 16, root + 19], 0.04 * v);
    for (let b = 0; b < 4; b++) {
      const t = m * 2 + b / 2;
      if (k >= 4) hit(x, t, b % 2 ? 'snare' : 'kick', 0.4 * v);
      if (chorus) { hit(x, t, 'hat', 0.1); hit(x, t + 0.25, 'hat', 0.1); }
      if (k >= 4 && (b < 3 || chorus)) note(x, t, 0.3, root + 24 + [0, 4, 7, 4][(b + m) % 4], 0.13 * v);
      if (chorus && b % 2) note(x, t + 0.25, 0.2, root + 31, 0.11);
    }
  }
  return x;
}

/** 歌・ベース・太鼓の小さなバンド。beat(k) = k 拍めの秒 */
export function band(x, { beats, beat, bar = 4, swing = 0, chords = [48, 53, 55, 48], drums = true }) {
  const MAJOR = [0, 4, 7];
  for (let k = 0; k < beats; k++) {
    const t = beat(k);
    const T = beat(k + 1) - t;
    const in4 = k % bar;
    const root = chords[Math.floor(k / bar) % chords.length];
    if (drums) {
      if (in4 === 0 || (bar === 4 && in4 === 2)) hit(x, t, 'kick', 0.5);
      if (bar === 4 ? in4 % 2 === 1 : in4 > 0) hit(x, t, 'snare', 0.2);
      hit(x, t, 'hat', 0.08);
      hit(x, t + T * (swing || 0.5), 'hat', 0.06);
    }
    if (in4 === 0) {
      note(x, t, T * bar * 0.95, root - 12, 0.2);
      chord(x, t, T * bar * 0.95, MAJOR.map((v) => root + 12 + v), 0.05);
    }
    // 旋律：小節の中の形を決めてくり返す
    const tone = root + 24 + MAJOR[(k * 2) % 3];
    if (in4 !== bar - 1) note(x, t, T * 0.45, tone, 0.14);
    if (in4 === 1) note(x, t + T * (swing || 0.5), T * 0.3, tone + 2, 0.12);
  }
}
