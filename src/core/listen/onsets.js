// 聞き取りの 2 段め：立ち上がりの列 → 音の始まりの並び [{ t: 秒, w: 強さ（ふつうの強い音で 1）, lo, mi, hi: 帯ごとの強さ, m: 高さ（半音）, hold: 伸びているか 0〜1 }]
import { HOP, attackAt, topOf } from './spectrum.js';

/** 帯ごとの強さをそろえて、1 本の列にまとめる */
export function mixOf(f) {
  const unit = (x) => topOf(x, 0.02) || 1;
  const [l, m, h] = [unit(f.low), unit(f.mid), unit(f.high)];
  const low = f.low.map((v) => v / l);
  const mid = f.mid.map((v) => v / m);
  const high = f.high.map((v) => v / h);
  // 中くらいの帯（歌・旋律）を、少しひいきする
  return { low, mid, high, all: low.map((v, i) => 0.8 * v + 1.2 * mid[i] + 0.6 * high[i]) };
}

/** まわり 4 秒の大きさでならす（静かな 1 番と大きいサビを、同じように聞く） */
export function evened(x, sec = 4) {
  const half = Math.round(sec / 2 / HOP);
  const sum = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) sum[i + 1] = sum[i] + x[i] * x[i];
  const floor = 0.15 * Math.sqrt(sum[x.length] / Math.max(1, x.length));
  return x.map((v, i) => {
    const a = Math.max(0, i - half);
    const b = Math.min(x.length, i + half);
    return v / (Math.sqrt((sum[b] - sum[a]) / (b - a)) + floor + 1e-9);
  });
}

export function pickOnsets(f, mix) {
  const { all, low, mid, high } = mix;
  const n = all.length;
  const unit = topOf(all, 0.02) || 1;
  const sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + all[i];
  const near = (x, i, a, b) => {
    let m = 0;
    for (let k = Math.max(0, i - a); k <= Math.min(n - 1, i + b); k++) if (x[k] > m) m = x[k];
    return m;
  };
  const out = [];
  for (let i = 0; i < n; i++) {
    const v = all[i];
    if (v < 0.07 * unit || v < near(all, i, 4, 4)) continue;
    const a = Math.max(0, i - 40);
    const b = Math.min(n, i + 41);
    if (v < 1.5 * ((sum[b] - sum[a]) / (b - a))) continue;
    if (out.length && i - out.at(-1).i < 5) continue;
    // 伸びているか：立ち上がる前と、0.1〜0.2 秒あとの、中くらいの音の強さをくらべる
    const mean = (x, p, q) => { let s = 0; let c = 0; for (let k = Math.max(0, p); k < Math.min(n, q); k++) { s += x[k]; c++; } return c ? s / c : 0; };
    const was = mean(f.body, i - 6, i - 2);
    const hit = near(f.body, i, 0, 6);
    const later = mean(f.body, i + 10, i + 20);
    const hold = hit - was > 0.02 ? Math.max(0, Math.min(1, (later - was) / (hit - was))) : 0;
    out.push({ i, t: attackAt(f.fine, i * HOP), w: v / unit, lo: near(low, i, 2, 2), mi: near(mid, i, 2, 2), hi: near(high, i, 2, 2), m: f.tone[i], hold });
  }
  // 細かく決めた時刻が前後しないように
  for (let k = 1; k < out.length; k++) if (out[k].t <= out[k - 1].t) out[k].t = out[k - 1].t + 0.01;
  return out.map(({ i, ...x }) => x);
}
