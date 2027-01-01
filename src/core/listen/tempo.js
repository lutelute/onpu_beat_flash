// 聞き取りの 3 段め：速さと拍。まず一定の格子を曲ぜんぶに合わせ、合わないときだけ 1 拍ずつ追う
import { HOP } from './spectrum.js';
import { lineFit } from './grid.js';
import { turnsOf } from './meter.js';

const MIN = 60;
const MAX = 200;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
const prior = (bpm) => Math.exp(-0.5 * (Math.log2(bpm / 116) / 0.9) ** 2);

/** x の、ずらして重ねた強さ（ずらし 0 を 1 とする）。a〜b コマの間で */
function echoes(x, most, a = 0, b = x.length) {
  let mean = 0;
  for (let i = a; i < b; i++) mean += x[i];
  mean /= Math.max(1, b - a);
  const out = new Float64Array(most + 2);
  for (let lag = 0; lag <= most + 1; lag++) {
    let s = 0;
    for (let i = a; i + lag < b; i++) s += (x[i] - mean) * (x[i + lag] - mean);
    out[lag] = s / Math.max(1, b - a - lag);
  }
  const top = out[0] || 1;
  return out.map((v) => v / top);
}
const at = (r, x) => { const i = Math.floor(x); return i + 1 < r.length ? r[i] + (r[i + 1] - r[i]) * (x - i) : 0; };
/** その速さで 1・2・3・4 拍ずらしたときの重なり */
function comb(r, bpm) {
  const T = 60 / bpm / HOP;
  let s = 0;
  for (let k = 1; k <= 4; k++) {
    let m = -1;
    for (const e of [-1, -0.5, 0, 0.5, 1]) m = Math.max(m, at(r, k * T + e));
    s += m;
  }
  return s / 4;
}

/** 音の始まりが、拍・その 2 つ割り・3 つ割り・4 つ割りに、どれだけそろうか */
function coherence(pts, f) {
  let s = 0;
  for (const h of [1, 2, 3, 4]) {
    let [re, im, w] = [0, 0, 0];
    for (const [t, v] of pts) {
      const a = 2 * Math.PI * h * f * t;
      re += v * Math.cos(a);
      im += v * Math.sin(a);
      w += v;
    }
    s += (re * re + im * im) / (w * w || 1);
  }
  return s;
}
/** bpm の近くで、いちばんそろう速さを 0.01 より細かく */
function sharpen(pts, bpm, length, range = 0.015) {
  let best = [-1, bpm];
  const scan = (from, to, step) => { for (let v = from; v <= to + 1e-9; v += step) { const c = coherence(pts, v / 60); if (c > best[0]) best = [c, v]; } };
  const step = Math.max(0.01, 60 / (4 * length) / 4);
  scan(bpm * (1 - range), bpm * (1 + range), step);
  scan(best[1] - step, best[1] + step, step / 8);
  return { bpm: best[1], tight: best[0] };
}

/** 拍の長さで折りたたんだ、立ち上がりの平均（BINS 個の場所） */
const BINS = 48;
function folded(x, bpm) {
  const T = 60 / bpm / HOP;
  const s = new Float64Array(BINS);
  const c = new Float64Array(BINS);
  for (let i = 0; i < x.length; i++) {
    const k = Math.round(((i / T) % 1) * BINS) % BINS;
    s[k] += x[i];
    c[k]++;
  }
  const raw = s.map((v, k) => v / Math.max(1, c[k]));
  return raw.map((v, k) => (raw[(k + BINS - 1) % BINS] + 2 * v + raw[(k + 1) % BINS]) / 4);
}
/**
 * 拍の場所（0〜1 拍）と、拍の頭と裏の差
 * 裏の音（手拍子・刻み）や「タ・ターン」の短い音のほうが強い曲があるので、強さだけで決めず、和音と旋律の変わり目も見る
 */
function phaseOf(E, low, chroma, bpm) {
  const a = folded(E, bpm);
  const l = folded(low, bpm);
  const mean = (x) => x.reduce((s, v) => s + v, 0) / BINS || 1;
  const [ma, ml] = [mean(a), mean(l)];
  const p = a.map((v, k) => v / ma + 0.8 * (l[k] / ml));
  let top = 0;
  for (let k = 1; k < BINS; k++) if (p[k] > p[top]) top = k;
  const near = (x, k) => Math.max(x[(k + BINS - 1) % BINS], x[k % BINS], x[(k + 1) % BINS]);
  const T = 60 / bpm;
  const n = Math.floor((E.length * HOP) / T) - 1;
  const turnOf = (at) => turnsOf(chroma, Array.from({ length: n }, (_, i) => (i + at / BINS) * T)).reduce((s, v) => s + v, 0) / (n || 1);
  const list = [0, BINS / 2, BINS / 3, (2 * BINS) / 3, BINS / 4, (3 * BINS) / 4].map((k) => {
    const at = (top + k) % BINS;
    const turn = turnOf(at);
    return { at, turn, score: Math.log(near(a, at) / ma + 0.05) + 0.3 * Math.log(near(l, at) / ml + 0.05) + 4 * Math.log(turn + 0.02) };
  });
  const best = list.reduce((m, x) => (x.score > m.score ? x : m));
  const half = (best.at + BINS / 2) % BINS;
  const [on, off] = [near(p, best.at), near(p, half)];
  const other = list.find((x) => x.at === half)?.turn ?? turnOf(half);
  // move = 拍の頭と裏での、変わり方の差（半分の速さに取り違えると、0 に近い）
  return { phase: best.at / BINS, contrast: (on - off) / (on + off), move: Math.log((best.turn + 0.02) / (other + 0.02)) };
}

/** 「ドン・タッ」の並び：低い音と高い音が、1 拍ごとに入れ替わるほど大きい（0〜1）。速い曲を、半分の速さと取り違えないため */
function backbeat(low, high, bpm, phase) {
  const T = 60 / bpm / HOP;
  const sums = [[0, 0], [0, 0]];
  for (let k = 0; ; k++) {
    const i = Math.round((k + phase) * T);
    if (i + 3 >= low.length) break;
    [low, high].forEach((x, z) => { let m = 0; for (let j = Math.max(0, i - 2); j <= i + 3; j++) m = Math.max(m, x[j]); sums[z][k % 2] += m; });
  }
  const tilt = ([a, b]) => (a - b) / (a + b || 1);
  const [l, h] = sums.map(tilt);
  return l * h < 0 ? Math.min(Math.abs(l), Math.abs(h)) : 0;
}

/** 候補を出して、いちばんよいものを選ぶ → [{ bpm, score, … }]（よい順） */
export function rankTempos({ E, low, high, chroma, pts, length }) {
  const r = echoes(E, Math.ceil((4.2 * 60) / MIN / HOP));
  const row = [];
  for (let v = MIN * 0.97; v <= MAX * 1.03; v *= 1.005) row.push([v, Math.max(0, comb(r, v))]);
  const peaks = row.filter(([v, c], i) => c > 0.01 && c >= (row[i - 1]?.[1] ?? 0) && c >= (row[i + 1]?.[1] ?? 0))
    .sort((a, b) => b[1] * prior(b[0]) - a[1] * prior(a[0])).slice(0, 6).map(([v]) => v);
  const list = [];
  for (const p of peaks) for (const k of [1, 2, 0.5, 1.5, 2 / 3]) {
    const v = p * k;
    if (v >= MIN * 0.97 && v <= MAX * 1.03 && !list.some((x) => Math.abs(x / v - 1) < 0.012)) list.push(v);
  }
  return list.map((v) => {
    const { bpm, tight } = sharpen(pts, v, length);
    const { phase, contrast, move } = phaseOf(E, low, chroma, bpm);
    const echo = Math.max(0.01, comb(r, bpm));
    const swap = backbeat(low, high, bpm, phase);
    // 重みは、曲集の 52 曲（tests/shots/listen.mjs の「調整」）と、数式で作った小さなバンドと太鼓 16 通りで決めた
    return { bpm, tight, phase, contrast, echo, swap, move, score: Math.log(prior(bpm)) + 1.3 * Math.log(echo) + 3 * swap + 0.5 * move + 0.3 * Math.log(0.05 + tight) };
  }).filter((x) => x.bpm >= MIN * 0.99 && x.bpm <= MAX * 1.01).sort((a, b) => b.score - a.score);
}

/** 拍の並び beats（秒）のところの、立ち上がりの平均 */
const gripOf = (E, beats) => {
  let s = 0;
  let c = 0;
  for (const t of beats) {
    const i = Math.round(t / HOP);
    if (i < 2 || i > E.length - 3) continue;
    s += Math.max(E[i - 2], E[i - 1], E[i], E[i + 1], E[i + 2]);
    c++;
  }
  return c ? s / c : 0;
};

/** 一定の格子を、音の始まりの時刻に合わせて仕上げる */
function settle(onsets, period, phase, length) {
  let [T, p] = [period, phase];
  const n = Math.ceil(length / T);
  for (const reach of [0.05, 0.035, 0.025]) {
    const [xs, ys, ws] = [[], [], []];
    for (const o of onsets) {
      const b = (o.t - p) / T;
      for (const [div, v] of [[1, 1], [2, 0.5]]) {
        const k = Math.round(b * div) / div;
        const e = Math.abs(b - k) * T;
        if (e < reach && e < T * 0.12) { xs.push(k); ys.push(o.t); ws.push(v * Math.min(1, o.w) * (1 - (e / reach) ** 2)); break; }
      }
    }
    if (xs.length < 8 || Math.max(...xs) - Math.min(...xs) < n * 0.3) break;
    const { k, c } = lineFit(xs, ys, ws);
    if (Math.abs(k / T - 1) > 0.004) break;
    [T, p] = [k, c];
  }
  // ゆっくり立ち上がる音（弓・息）は、遅めに聞こえる。太鼓やピアノのような、はっきりした早いほうの音に合わせる
  const rest = onsets.map((o) => { const b = (o.t - p) / T; return (b - Math.round(b)) * T; }).filter((e) => Math.abs(e) < 0.035).sort((a, b) => a - b);
  if (rest.length > 8) p += Math.min(0, rest[Math.floor(rest.length * 0.25)]);
  return { T, p };
}

/** 曲を 16 拍ずつに分けて、格子からのずれ（秒）を見る */
function drift(E, T, p) {
  const out = [];
  const n = Math.floor((E.length * HOP - p) / T);
  const reach = Math.round((T * 0.3) / HOP);
  for (let a = 0; a + 8 <= n; a += 8) {
    let best = [-1, 0];
    let zero = 0;
    for (let d = -reach; d <= reach; d++) {
      let s = 0;
      for (let k = a; k < Math.min(n, a + 16); k++) s += (E[Math.round((p + k * T) / HOP) + d] ?? 0) + 0.5 * (E[Math.round((p + (k + 0.5) * T) / HOP) + d] ?? 0);
      if (Math.abs(d) < 3) zero = Math.max(zero, s);
      if (s > best[0]) best = [s, d];
    }
    if (best[0] > 0) out.push({ d: best[1] * HOP, off: zero < 0.8 * best[0] });
  }
  // どこも同じだけずれているのは、強い裏の音。場所によって違うときだけが、速さのずれ
  const usual = median(out.map((x) => x.d));
  return out.map((x) => ({ d: x.d - usual, off: x.off }));
}

/** 12 秒ずつ見て、決めた速さがそこに合っていないところの割合 */
function strays(E, bpm) {
  const half = Math.round(6 / HOP);
  let bad = 0;
  let all = 0;
  for (let c = half; c + half <= E.length; c += half) {
    const r = echoes(E, Math.ceil((4.2 * 60) / MIN / HOP), c - half, c + half);
    let best = 0;
    for (let v = MIN; v <= MAX; v *= 1.01) best = Math.max(best, comb(r, v) * prior(v));
    if (best < 0.08) continue; // 拍の無いところ
    all++;
    if (comb(r, bpm) * prior(bpm) < 0.4 * best) bad++;
  }
  return all ? bad / all : 0;
}

/** 速さが変わる曲：3 秒ごとに近くの速さを見て、なめらかにつなぐ → コマごとの拍の長さ（コマ） */
function paces(E, home) {
  const step = Math.round(1.5 / HOP);
  const half = Math.round(4 / HOP);
  const states = [];
  for (let v = Math.max(50, home / 1.9); v <= Math.min(220, home * 1.9); v *= 1.02) states.push(v);
  const rows = [];
  for (let c = 0; c < E.length; c += step) {
    const a = Math.max(0, Math.min(c - half, E.length - 2 * half));
    const r = echoes(E, Math.ceil((4.1 * 60) / states[0] / HOP), a, Math.min(E.length, a + 2 * half));
    rows.push(states.map((v) => Math.log(0.04 + Math.max(0, comb(r, v))) + 0.6 * Math.log(prior(v))));
  }
  const score = [rows[0].slice()];
  const back = [[]];
  for (let i = 1; i < rows.length; i++) {
    score.push([]);
    back.push([]);
    for (let s = 0; s < states.length; s++) {
      let best = [-Infinity, s];
      for (let q = 0; q < states.length; q++) {
        const v = score[i - 1][q] - Math.min(1.6, 0.22 * Math.abs(q - s));
        if (v > best[0]) best = [v, q];
      }
      score[i][s] = best[0] + rows[i][s];
      back[i][s] = best[1];
    }
  }
  let s = score.at(-1).reduce((m, v, i, a) => (v > a[m] ? i : m), 0);
  const path = [];
  for (let i = rows.length - 1; i >= 0; i--) { path[i] = 60 / states[s] / HOP; s = back[i][s]; }
  return (i) => path[Math.min(path.length - 1, Math.round(i / step))];
}
/** 1 拍ずつ追う（動的計画法）→ 拍の時刻（秒） */
function follow(E, pace) {
  const n = E.length;
  const sum = new Float64Array(n);
  const from = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const T = pace(i);
    let best = [0, -1];
    for (let j = Math.max(0, Math.round(i - 1.5 * T)); j <= i - 0.6 * T; j++) {
      const e = Math.log2((i - j) / T);
      const v = sum[j] - 18 * e * e;
      if (v > best[0]) best = [v, j];
    }
    sum[i] = E[i] + best[0];
    from[i] = best[1];
  }
  let i = n - 1;
  for (let k = Math.max(0, n - Math.round(1.5 * pace(n - 1))); k < n; k++) if (sum[k] > sum[i]) i = k;
  const out = [];
  for (; i >= 0; i = from[i]) out.push(i * HOP);
  return out.reverse();
}
/** 追った拍を、音の始まりに寄せてから、なめらかに */
function smooth(beats, onsets) {
  const snap = beats.map((t, i) => {
    const T = (beats[i + 1] ?? t) - t || t - beats[i - 1];
    let best = null;
    for (const o of onsets) { if (o.t > t + 0.05) break; if (o.t > t - 0.04 && Math.abs(o.t - t) < T * 0.12 && (!best || o.w > best.w)) best = o; }
    return best ? { t: best.t, w: Math.min(1, best.w) + 0.1 } : { t, w: 0.1 };
  });
  // 前・後ろ・両側の直線のうち、いちばん合うもので（速さの変わり目を、ならしてしまわない）
  return snap.map((_, i) => {
    let best = null;
    for (const [a, b] of [[i - 4, i + 4], [i - 6, i], [i, i + 6]]) {
      const ks = [];
      for (let k = Math.max(0, a); k <= Math.min(snap.length - 1, b); k++) ks.push(k);
      if (ks.length < 4) continue;
      const line = lineFit(ks, ks.map((k) => snap[k].t), ks.map((k) => snap[k].w));
      const err = ks.reduce((s, k) => s + Math.abs(snap[k].t - line.c - line.k * k), 0) / ks.length;
      if (!best || err < best.err - 0.002) best = { err, t: line.c + line.k * i };
    }
    return best ? best.t : beats[i];
  });
}

/**
 * @returns {{ beats: [秒], tempos: [[拍, テンポ]], even: 一定か, sure: 0〜1 }} tempos の 0 拍めは beats[0]
 */
export function findBeats({ E, low, high, chroma, onsets, length }) {
  const pts = onsets.map((o) => [o.t, Math.sqrt(Math.min(1.2, o.w))]);
  const ranks = rankTempos({ E, low, high, chroma, pts, length });
  if (!ranks.length) return null;
  const top = ranks[0];
  let T = 60 / top.bpm;
  let p = top.phase * T;
  ({ T, p } = settle(onsets, T, p, length));
  const even = { beats: [], T };
  p = ((p % T) + T) % T;
  for (let k = 0; p + k * T < length; k++) even.beats.push(p + k * T);
  const off = drift(E, T, p);
  const bad = Math.max(strays(E, top.bpm), off.filter((x) => x.off && Math.abs(x.d) > 0.035).length / Math.max(1, off.length));
  const sure = Math.max(0, Math.min(1, 1.6 * top.echo + 0.6 * top.contrast));
  const constant = { beats: even.beats, tempos: [[0, 60 / T]], even: true, sure: sure * (1 - bad), ranks };
  if (bad < 0.2 || even.beats.length < 16) return constant;
  const raw = follow(E, paces(E, top.bpm));
  if (raw.length < 8 || gripOf(E, raw) < 1.1 * gripOf(E, even.beats)) return constant;
  const beats = smooth(raw, onsets);
  const tempos = [];
  for (let i = 0; i + 1 < beats.length; i++) tempos.push([i, Math.max(20, Math.min(400, 60 / (beats[i + 1] - beats[i])))]);
  return { beats, tempos, even: false, sure: 0.5 * sure + 0.2, ranks };
}
