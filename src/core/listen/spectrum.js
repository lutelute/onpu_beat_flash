// 聞き取りの 1 段め：波形 → 10 ミリ秒ごとの「音の立ち上がり」の強さ（低い・中くらい・高い）と、100 ミリ秒ごとの大きさ・明るさ・12 音の強さ
// 純粋な関数だけ（画面にも音にも触らない）。Worker の中でも、テストの node でも動く
import { fft, plan } from '../fft.js';

export const RATE = 22050;
export const HOP = 0.01; // 立ち上がりの列の、1 コマの長さ（秒）
export const SLOW = 0.1; // 大きさ・明るさ・12 音の列の、1 コマの長さ（秒）
const N = 1024;
const WIDE = 4096; // 12 音を聞き分ける窓
const PER_OCT = 4; // 1 オクターブを分ける数
const LOW_HZ = 32;
const SPLIT = [170, 2400]; // 低い｜中くらい｜高い の境（Hz）

/** 標本化周波数をそろえる（ふつうはブラウザがほどくときに済んでいる）。窓の平均なので、高い音の折り返しも抑える */
export function toRate(x, from, to = RATE) {
  if (Math.abs(from - to) < 1) return x;
  const k = from / to;
  const out = new Float32Array(Math.floor(x.length / k));
  for (let i = 0; i < out.length; i++) {
    const a = i * k;
    if (k <= 1) {
      const j = Math.floor(a);
      out[i] = x[j] + ((x[j + 1] ?? x[j]) - x[j]) * (a - j);
      continue;
    }
    let sum = 0;
    let n = 0;
    for (let j = Math.ceil(a - k / 2); j <= a + k / 2; j++) if (j >= 0 && j < x.length) { sum += x[j]; n++; }
    out[i] = n ? sum / n : 0;
  }
  return out;
}

const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

/** 大きいほうから share の割合のところの値 */
export function topOf(list, share) {
  const s = Float64Array.from(list).sort();
  return s.length ? s[Math.min(s.length - 1, Math.floor((1 - share) * s.length))] : 0;
}

/** まわり（前後 half コマ）の中央値を引き、負は 0 に */
export function lessMedian(x, half = 30, step = 6) {
  const mids = [];
  const buf = new Float64Array(2 * half + 1);
  for (let c = 0; c < x.length + step; c += step) {
    const a = Math.max(0, c - half);
    const b = Math.min(x.length, c + half + 1);
    const part = buf.subarray(0, Math.max(0, b - a));
    for (let i = a; i < b; i++) part[i - a] = x[i];
    part.sort();
    mids.push(part.length ? part[part.length >> 1] : 0);
  }
  return x.map((v, i) => {
    const j = Math.floor(i / step);
    const m = mids[j] + ((mids[j + 1] ?? mids[j]) - mids[j]) * (i / step - j);
    return Math.max(0, v - m);
  });
}

/**
 * @param x    モノラルの波形（RATE）
 * @param tell (0〜1) 進み具合
 * @returns {{ n, low, mid, high: 立ち上がりの列（HOP ごと）, tone: 立ち上がった音の高さ（半音）, body: 中くらいの音の強さ（伸びている音を見分ける）,
 *   slow: { n, db: 大きさ（dB）, bright: 明るさ, chroma: [12 音]… }, fine: 1 ミリ秒ごとの強さ（立ち上がりの時刻を細かく決める）}}
 */
export function analyse(x, tell = () => {}) {
  // 大きさをそろえる：大きいところの強さを 1 に
  const block = Math.round(RATE * SLOW);
  const ns = Math.max(1, Math.floor(x.length / block));
  const power = new Float64Array(ns);
  for (let i = 0; i < ns; i++) {
    let s = 0;
    for (let j = i * block, end = Math.min(x.length, j + block); j < end; j++) s += x[j] * x[j];
    power[i] = s / block;
  }
  const loud = Math.sqrt(topOf(power, 0.1)) || 1e-9;
  const db = Float32Array.from(power, (p) => 10 * Math.log10(Math.max(1e-12, p)));

  // 高さの帯（1/4 オクターブずつ。低いところは、FFT の目より細かくしない）
  const hz = RATE / N;
  const edges = [];
  for (let f = LOW_HZ; f < RATE / 2; f *= 2 ** (1 / PER_OCT)) {
    const k = Math.max(1, Math.round(f / hz));
    if (k !== edges.at(-1)) edges.push(k);
  }
  const bands = edges.length - 1;
  const mids = edges.slice(0, -1).map((k, b) => ((k + edges[b + 1] - 1) / 2) * hz);
  const zone = mids.map((f) => (f < SPLIT[0] ? 0 : f < SPLIT[1] ? 1 : 2));
  const pitch = mids.map((f) => 69 + 12 * Math.log2(f / 440));
  const width = [0, 1, 2].map((z) => zone.filter((v) => v === z).length || 1);

  const n = Math.max(1, Math.floor(x.length / (RATE * HOP)));
  const flux = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const tone = new Float32Array(n);
  const body = new Float32Array(n);
  const level = Array.from({ length: n }, () => null);
  const win = hann(N);
  const p = plan(N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const gain = 1 / (loud * N * 0.25);
  const from = (i) => Math.round(i * RATE * HOP) - N / 2;
  const put = (i, pick) => {
    const L = new Float32Array(bands);
    for (let b = 0; b < bands; b++) {
      let s = 0;
      for (let k = edges[b]; k < edges[b + 1]; k++) s += pick(k);
      L[b] = Math.log(1 + 60 * gain * Math.sqrt(s)); // 対数で縮める
    }
    level[i] = L;
    const old = level[i - 2];
    let sum = 0;
    let at = 0;
    for (let b = 0; b < bands; b++) {
      if (zone[b] === 1) body[i] += L[b] / width[1];
      // となりの帯の前の強さとも比べる（声のゆれを、立ち上がりと取り違えない）
      const was = old ? Math.max(old[b], old[b - 1] ?? 0, old[b + 1] ?? 0) : i < 2 ? L[b] : 0;
      const up = L[b] - was;
      if (up <= 0) continue;
      flux[zone[b]][i] += up / width[zone[b]];
      sum += up;
      at += up * pitch[b];
    }
    tone[i] = sum ? at / sum : 60;
    if (i > 3) level[i - 3] = null;
  };
  for (let i = 0; i < n; i += 2) {
    // 実数の 2 コマを 1 回の FFT で
    const a = from(i);
    const b = from(i + 1);
    for (let j = 0; j < N; j++) {
      re[j] = (x[a + j] ?? 0) * win[j];
      im[j] = (x[b + j] ?? 0) * win[j];
    }
    fft(re, im, p);
    put(i, (k) => { const r = re[k] + re[N - k]; const m = im[k] - im[N - k]; return (r * r + m * m) / 4; });
    if (i + 1 < n) put(i + 1, (k) => { const r = im[k] + im[N - k]; const m = re[N - k] - re[k]; return (r * r + m * m) / 4; });
    if (i % 1000 === 0) tell((0.7 * i) / n);
  }

  // 100 ミリ秒ごと：12 音の強さと明るさ
  const chroma = [];
  const bright = new Float32Array(ns);
  const wide = plan(WIDE);
  const wwin = hann(WIDE);
  const wr = new Float64Array(WIDE);
  const wi = new Float64Array(WIDE);
  const whz = RATE / WIDE;
  const [k0, k1] = [Math.ceil(100 / whz), Math.floor(2000 / whz)];
  const pcs = Array.from({ length: k1 + 2 }, (_, k) => (k ? 12 * Math.log2((k * whz) / 440) + 69 : 0));
  for (let i = 0; i < ns; i++) {
    const a = Math.round((i + 0.5) * block) - WIDE / 2;
    for (let j = 0; j < WIDE; j++) {
      wr[j] = (x[a + j] ?? 0) * wwin[j];
      wi[j] = 0;
    }
    fft(wr, wi, wide);
    const mag = (k) => Math.hypot(wr[k], wi[k]);
    const c = new Float32Array(12);
    let all = 0;
    let top = 0;
    let [m0, m1] = [mag(k0 - 1), mag(k0)];
    for (let k = k0; k <= k1; k++) {
      const m2 = mag(k + 1);
      if (m1 > m0 && m1 >= m2) {
        // 山だけを数える（となりの音への漏れを入れない）
        const shift = (0.5 * (m0 - m2)) / (m0 - 2 * m1 + m2 || 1);
        const note = pcs[k] + (pcs[k + 1] - pcs[k]) * shift;
        c[((Math.round(note) % 12) + 12) % 12] += Math.sqrt(m1);
      }
      all += m1 * m1;
      [m0, m1] = [m1, m2];
    }
    for (let k = k1 + 1; k < WIDE / 2; k += 2) { const m = mag(k); top += 2 * m * m; }
    let len = 0;
    for (const v of c) len += v * v;
    len = Math.sqrt(len) || 1;
    for (let j = 0; j < 12; j++) c[j] /= len;
    chroma.push(c);
    bright[i] = Math.sqrt(top / (all + top + 1e-12));
    if (i % 100 === 0) tell(0.7 + (0.25 * i) / ns);
  }

  // 1 ミリ秒ごとの強さ（高い音を持ち上げてから）
  const fine = new Float32Array(Math.floor((x.length / RATE) * 1000));
  const g = 1 / (loud * loud);
  for (let i = 0; i < fine.length; i++) {
    let s = 0;
    const a = Math.floor((i * RATE) / 1000);
    const b = Math.floor(((i + 1) * RATE) / 1000);
    for (let j = Math.max(1, a); j < b; j++) { const d = x[j] - 0.9 * x[j - 1]; s += d * d; }
    fine[i] = (g * s) / Math.max(1, b - a);
  }
  return { n, low: lessMedian(flux[0]), mid: lessMedian(flux[1]), high: lessMedian(flux[2]), tone, body, slow: { n: ns, db, bright, chroma }, fine, loud: 20 * Math.log10(loud) };
}

/** t 秒のあたりで、音が立ち上がった時刻（秒）を 1 ミリ秒の細かさで */
export function attackAt(fine, t) {
  const at = Math.round(t * 1000);
  const W = 12;
  const a = Math.max(W, at - 20);
  const b = Math.min(fine.length - W, at + 45);
  if (b <= a) return t;
  let before = 0;
  let after = 0;
  for (let i = 0; i < W; i++) { before += fine[a - W + i]; after += fine[a + i]; }
  let best = -Infinity;
  let pos = at;
  for (let k = a; k < b; k++) {
    const v = Math.log(after / W + 1e-4) - Math.log(before / W + 1e-4);
    if (v > best - 1e-3) { best = Math.max(best, v); pos = k; } // 同じなら、あとのほう（短い音の、ちょうど前）
    before += fine[k] - fine[k - W];
    after += fine[k + W] - fine[k];
  }
  // 弓や息の楽器は、ゆっくり大きくなる。いちばん強く立ち上がるところから、立ち上がり始めたところまで戻る
  const near = (k) => { let s = 0; for (let i = -2; i <= 2; i++) s += fine[k + i] ?? 0; return s / 5; };
  let base = Infinity;
  let top = 0;
  for (let k = Math.max(2, pos - 50); k <= pos; k += 2) base = Math.min(base, near(k));
  for (let k = pos; k < Math.min(fine.length - 2, pos + 40); k++) top = Math.max(top, near(k));
  const line = base + 0.05 * (top - base);
  let k = pos + 2;
  while (k > pos - 45 && k > 2 && near(k) > line) k--;
  return Math.min(pos, k + 2) / 1000;
}
