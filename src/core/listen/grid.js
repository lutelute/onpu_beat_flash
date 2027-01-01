// 拍の格子：{ at: 0 拍めの、ファイルの中の秒, tempos: [[拍, テンポ], …]（はじめは 0 拍め）, bar: 1 小節の拍 }。0 拍めは、必ず小節の頭
// 「拍を直す」の 1 つ 1 つも、格子 → 新しい格子 の関数。画面にも音にも触らない

/** 拍 ⇄ ファイルの中の秒（0 拍めより前は、はじめの速さで延ばす） */
export function gridClock({ at, tempos }) {
  const secs = [at];
  for (let i = 1; i < tempos.length; i++) secs.push(secs[i - 1] + ((tempos[i][0] - tempos[i - 1][0]) * 60) / tempos[i - 1][1]);
  const find = (list, v) => {
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (list[m] <= v) lo = m; else hi = m - 1; }
    return lo;
  };
  const heads = tempos.map((x) => x[0]);
  return {
    sec: (b) => { const i = find(heads, b); return secs[i] + ((b - heads[i]) * 60) / tempos[i][1]; },
    beat: (s) => { const i = find(secs, s); return heads[i] + ((s - secs[i]) * tempos[i][1]) / 60; },
  };
}

/** 0 拍めを k 拍め（整数でなくてもよい）に置き直す */
export function moveHead(grid, k) {
  const at = gridClock(grid).sec(k);
  const now = grid.tempos.findLastIndex(([b]) => b <= k + 1e-9);
  return { ...grid, at, tempos: [[0, grid.tempos[Math.max(0, now)][1]], ...grid.tempos.slice(now + 1).filter(([b]) => b > k + 1e-9).map(([b, v]) => [b - k, v])] };
}
const MIN = 40;
const MAX = 260;
const between = (grid) => grid.tempos.every(([, v]) => v >= MIN && v <= MAX);
const scaled = (grid, k) => ({ ...grid, tempos: grid.tempos.map(([b, v]) => [b * k, v * k]) });

/** 直し方。できないとき（速すぎる・遅すぎる）は、そのまま返す */
export const FIXES = {
  double: (g) => { const x = scaled(g, 2); return between(x) ? x : g; },
  half: (g) => { const x = scaled(g, 0.5); return between(x) ? x : g; },
  shift: (g) => moveHead(g, 1),
  early: (g) => ({ ...g, at: g.at - 0.01 }),
  late: (g) => ({ ...g, at: g.at + 0.01 }),
  three: (g) => ({ ...g, bar: 3 }),
  four: (g) => ({ ...g, bar: 4 }),
};

/** 点の並び（x = 番号, y = 秒）に合う直線 → { k: 傾き, c: 切片 } */
export function lineFit(xs, ys, ws = null) {
  let [w, x, y, xx, xy] = [0, 0, 0, 0, 0];
  for (let i = 0; i < xs.length; i++) {
    const v = ws ? ws[i] : 1;
    w += v; x += v * xs[i]; y += v * ys[i]; xx += v * xs[i] * xs[i]; xy += v * xs[i] * ys[i];
  }
  const d = w * xx - x * x;
  const k = Math.abs(d) > 1e-12 ? (w * xy - x * y) / d : 0;
  return { k, c: (y - k * x) / (w || 1) };
}

/**
 * 叩いた時刻（ファイルの中の秒）→ 格子。はじめに叩いたところを、小節の頭にする
 * 手の速さはゆれるので、そのまわりで音の始まりにいちばん合う速さを探し、曲ぜんぶに延ばす
 */
export function gridFromTaps(onsets, taps, bar) {
  const { k, c } = lineFit(taps.map((_, i) => i), taps);
  if (!(k > 60 / MAX && k < 60 / MIN)) return null;
  const width = Math.min(0.05, k * 0.12);
  const fit = (list, period, phase) => {
    let s = 0;
    for (const o of list) {
      const b = (o.t - phase) / period;
      // 拍を 2 つに分けたところも、弱く数える
      for (const [div, v] of [[1, 1], [2, 0.4]]) {
        const e = (Math.abs(b * div - Math.round(b * div)) / div) * period;
        if (e < width) { s += v * Math.min(1, o.w) * (1 - e / width); break; }
      }
    }
    return s;
  };
  // 叩いたところの近くから、窓を広げながら細かくする
  const home = Math.round((taps.length - 1) / 2);
  let [period, mid] = [k, c + k * home];
  const end = onsets.at(-1)?.t ?? 0;
  for (let span = 8 * k; ; span *= 2) {
    const near = onsets.filter((o) => Math.abs(o.t - mid) < span);
    let best = [-1, period, mid];
    const reach = (0.6 * width * period) / span;
    for (let i = -24; i <= 24; i++) {
      for (let j = -6; j <= 6; j++) {
        const p = period + (reach * i) / 8;
        const q = mid + (width * j) / 8;
        const s = fit(near, p, q) - 0.002 * (Math.abs(i) + Math.abs(j));
        if (s > best[0]) best = [s, p, q];
      }
    }
    if (Math.abs(best[1] / k - 1) > 0.06) break; // 手の速さから離れすぎた
    [, period, mid] = best;
    if (mid - span < 0 && mid + span > end) break;
  }
  return { at: mid - home * period, tempos: [[0, 60 / period]], bar };
}
