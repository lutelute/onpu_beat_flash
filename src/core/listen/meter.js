// 聞き取りの 4 段め：拍の並び → 4 拍子か 3 拍子かと、小節の頭。低い音の強さ・和音の変わり目・音の強さから決める
import { HOP, SLOW } from './spectrum.js';

const standard = (x) => {
  const m = x.reduce((s, v) => s + v, 0) / (x.length || 1);
  const d = Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length || 1)) || 1;
  return x.map((v) => Math.max(-2.5, Math.min(2.5, (v - m) / d)));
};
/** a〜b 秒の 12 音の平均 */
function chordOf(chroma, a, b) {
  const c = new Float64Array(12);
  const i0 = Math.max(0, Math.round(a / SLOW));
  const i1 = Math.min(chroma.length, Math.max(i0 + 1, Math.round(b / SLOW)));
  for (let i = i0; i < i1; i++) for (let k = 0; k < 12; k++) c[k] += chroma[i][k];
  const len = Math.sqrt(c.reduce((s, v) => s + v * v, 0)) || 1;
  return c.map((v) => v / len);
}
const differ = (a, b) => 1 - a.reduce((s, v, k) => s + v * b[k], 0);
/** 拍ごとの、和音と旋律の変わり方（前の拍とくらべる） */
export function turnsOf(chroma, beats) {
  const end = (i) => beats[i + 1] ?? beats[i] + (beats[i] - beats[i - 1]);
  const now = beats.map((t, i) => chordOf(chroma, t + 0.05, end(i)));
  return beats.map((_, i) => (i ? differ(now[i - 1], now[i]) : 0));
}
const peak = (x, t, a = 2, b = 4) => {
  let m = 0;
  const i = Math.round(t / HOP);
  for (let k = Math.max(0, i - a); k <= Math.min(x.length - 1, i + b); k++) if (x[k] > m) m = x[k];
  return m;
};

/** 1 拍ごとの、和音の変わり目・音の強さ・低い音・長い音の始まり */
export function clues({ E, low, chroma, beats, onsets }) {
  const end = (i) => beats[i + 1] ?? beats[i] + (beats[i] - beats[i - 1]);
  const turn = turnsOf(chroma, beats);
  // 2 拍ぶんで見た和音の変わり目（旋律の動きに、だまされにくい）
  const wide = beats.map((t, i) => (i > 1 && i + 1 < beats.length ? differ(chordOf(chroma, beats[i - 2], t), chordOf(chroma, t + 0.05, end(i + 1))) : 0));
  const strong = beats.map((t) => peak(E, t));
  const deep = beats.map((t) => peak(low, t));
  // 長い音の始まり：次の強い音までの間
  let j = 0;
  const long = beats.map((t, i) => {
    while (j < onsets.length && onsets[j].t < t - 0.05) j++;
    if (!onsets[j] || onsets[j].t > t + 0.07) return 0;
    const next = onsets.slice(j + 1, j + 12).find((o) => o.mi > 0.35 * onsets[j].mi);
    return Math.min(2, ((next?.t ?? t + 2) - t) / (end(i) - t));
  });
  return { turn, wide, strong, deep, long };
}

/** 1 拍ごとの「小節の頭らしさ」 */
function headness(info) {
  const { turn, wide, strong, deep, long } = clues(info);
  const parts = [[turn, 0.7], [wide, 0.8], [strong, 0.45], [deep, 0.9], [long, 0.35]].map(([x, w]) => standard(x).map((v) => v * w));
  return info.beats.map((_, i) => parts.reduce((s, x) => s + x[i], 0));
}

/** → { bar: 3 | 4, head: はじめの小節の頭の、拍の番号, lead: 3 拍子と 4 拍子の差 } */
export function findBars(info, bar = null) {
  const x = headness(info);
  const n = x.length;
  const echo = (lag) => { let s = 0; let c = 0; for (let i = 0; i + lag < n; i++) { s += x[i] * x[i + lag]; c++; } return c ? s / c : 0; };
  const best = (M) => {
    const s = new Array(M).fill(0);
    const c = new Array(M).fill(0);
    x.forEach((v, i) => { s[i % M] += v; c[i % M]++; });
    const mean = s.map((v, i) => v / Math.max(1, c[i]));
    let o = 0;
    for (let i = 1; i < M; i++) if (mean[i] > mean[o]) o = i;
    return { o, gain: mean[o], mean };
  };
  const [three, four, two] = [best(3), best(4), best(2)];
  const r3 = (echo(3) + echo(6) + echo(9) + echo(12)) / 4;
  const r4 = (echo(4) + echo(8)) / 4 + (echo(2) + echo(6)) / 4;
  const lead = r3 - r4 + 0.35 * (three.gain - Math.max(four.gain, two.gain));
  const M = bar ?? (lead > 0 ? 3 : 4);
  return { bar: M, head: (M === 3 ? three : four).o, lead, gain: Math.max(three.gain, four.gain, two.gain),means: [three.mean, four.mean] };
}
