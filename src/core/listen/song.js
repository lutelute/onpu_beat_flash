// 聞き取りの結果（ear）と拍の格子 → 曲（core/songs.js と同じ形）。そのまま drumChart に渡すと 4 段の譜面になる
// 「拍を直す」で格子だけが変わったときも、ここだけをやり直す（波形は要らない）
//
// 音源の曲だけが持つもの
//   parts[0].notes の 4 つめ … 強さ 0〜1（譜面の間引きで、強い音を残す）
//   soft     … 旋律に選ばなかった、弱い立ち上がりの場所（1/12 拍の番号）。むずかしい譜面は、ここにだけ細かい音を足す
//   still    … 何も鳴っていない拍の番号。譜面は音を足さない
//   sections … [[小節の頭の拍, 盛り上がり 0〜3], …]
//   audio    … { at: 曲の 0 秒の、ファイルの中の秒, gain: 鳴らす強さ, dur, end?: 1 番だけのとき、消え終わる曲の秒 }
import { clockOf } from '../songs.js';
import { gridClock, moveHead } from './grid.js';
import { openOnset } from './index.js';
import { SLOW } from './spectrum.js';

const TICKS = 12; // 1 拍
const PHRASE = 4; // 小節
const PACE = [1.5, 2, 2.5, 3]; // 旋律に選ぶ音の数（1 秒あたり。盛り上がりごと）
const TARGET = -17; // 曲の大きいところを、この強さ（dB）にそろえる
const QUIET = 32; // 大きいところより、これだけ（dB）小さければ鳴っていない

const sum = (x) => x.reduce((a, b) => a + b, 0);
const mean = (x) => (x.length ? sum(x) / x.length : 0);
const scale = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const [lo, hi] = [s[Math.floor(0.05 * (s.length - 1))], s[Math.ceil(0.95 * (s.length - 1))]];
  return v.map((x) => (hi - lo > 1e-6 ? Math.max(0, Math.min(1, (x - lo) / (hi - lo))) : 0.5));
};

/** 1 拍が 3 つに分かれる（はねる）曲か：裏の音が、3 つ割りの場所に多い */
export function isTriple(onsets, beatOf) {
  let [three, four, half] = [0, 0, 0];
  for (const o of onsets) {
    const b = beatOf(o.t);
    const r = b - Math.floor(b);
    if (r < 0.14 || r > 0.9) continue;
    const near = [[1 / 3, 't'], [2 / 3, 't'], [0.25, 'f'], [0.75, 'f'], [0.5, 'h']].sort((p, q) => Math.abs(p[0] - r) - Math.abs(q[0] - r))[0];
    if (Math.abs(near[0] - r) > 0.06) continue;
    if (near[1] === 't') three += o.w;
    else if (near[1] === 'f') four += o.w;
    else half += o.w;
  }
  return three > 1.3 * (half + four);
}

/** 4 小節ごとの区切りと盛り上がり → [[小節の番号, heat], …] */
function sectionsOf({ ear, clock, bar, bars, first, onsets }) {
  const level = (list, i) => { const a = Math.max(0, Math.round(clock.sec(i * bar) / SLOW)); const b = Math.max(a + 1, Math.round(clock.sec((i + 1) * bar) / SLOW)); return list.slice(a, b); };
  const count = new Array(bars).fill(0);
  for (const o of onsets) { const i = Math.floor((o.b + 0.1) / bar); if (i >= 0 && i < bars) count[i] += Math.min(1, o.w); }
  const loud = scale(Array.from({ length: bars }, (_, i) => Math.max(ear.loud - 40, mean(level(ear.db, i)))));
  const bright = scale(Array.from({ length: bars }, (_, i) => mean(level(ear.br, i))));
  const busy = scale(count);
  const feel = loud.map((v, i) => v + 0.5 * bright[i] + 0.5 * busy[i]);
  // 区切りの始まりは、前と後ろの違いがいちばん大きくなるところに
  const turn = (i) => {
    if (i < first + 1 || i >= bars) return 0;
    const side = (x, a, b) => mean(x.slice(Math.max(0, a), Math.min(bars, b)));
    return Math.abs(side(feel, i - 2, i) - side(feel, i, i + 2)) + 0.5 * Math.abs(side(feel, i - 4, i) - side(feel, i, i + 4));
  };
  let shift = 0;
  let best = -1;
  for (let r = 0; r < PHRASE; r++) {
    let s = r ? 0 : 0.15;
    for (let i = first + r; i < bars; i += PHRASE) s += turn(i) ** 2;
    if (s > best + 1e-9) { best = s; shift = r; }
  }
  const heads = [first];
  for (let i = first + (shift || PHRASE); i < bars; i += PHRASE) if (i - heads.at(-1) >= 2 && bars - i >= 2) heads.push(i);
  const heat = heads.map((h, i) => mean(feel.slice(h, heads[i + 1] ?? bars)));
  const s = [...heat].sort((a, b) => a - b);
  const [lo, hi] = [s[0], s.at(-1)];
  const spread = hi - lo;
  let out = heat.map((v) => {
    if (spread < 0.25) return 2; // ずっと同じくらいの曲
    const x = (v - lo) / spread;
    return x < 0.3 ? 0 : x < 0.58 ? 1 : x < 0.82 ? 2 : 3;
  });
  const top = heat.indexOf(hi);
  out[top] = 3;
  const n = out.length;
  if (n > 2 && top > 0) out[0] = Math.min(1, out[0]);
  for (let i = 1; i < n; i++) out[i] = Math.max(out[i], out[i - 1] - 2);
  for (let i = n - 2; i >= 0; i--) out[i] = Math.max(out[i], out[i + 1] - 2);
  return heads.map((h, i) => [h * bar, out[i]]);
}

/**
 * @param ear  core/listen/index.js の hear の戻り値
 * @param grid 拍の格子（直したもの。無ければ、聞き取ったまま）
 * @param info { id, title, by }
 */
export function songOfEar(ear, grid = ear.grid, { id = 'au-', title = '', by = '' } = {}) {
  const all = ear.on.map(openOnset);
  const { bar } = grid;
  const floor = ear.loud - QUIET;
  const dbAt = (s) => ear.db[Math.max(0, Math.min(ear.db.length - 1, Math.floor(s / SLOW)))];
  const heard = all.filter((o) => Math.max(dbAt(o.t), dbAt(o.t + SLOW)) > floor);
  const list = heard.length >= 4 ? heard : all;

  // ---- 0 拍めを、はじめの音のある小節の頭に ----
  const open = gridClock(grid).beat(list[0].t) + 0.12;
  const home = moveHead(grid, Math.floor(open / bar) * bar);
  const clock = gridClock(home);
  const first = Math.floor(open - Math.floor(open / bar) * bar); // はじめの音の拍
  const stop = (ear.db.findLastIndex((v) => v > floor) + 1) * SLOW;
  const bars = Math.max(2, Math.ceil((clock.beat(stop) - 0.3) / bar));
  const total = bars * bar;
  const up = first > 0 ? bar - first : 0;

  // ---- 立ち上がりを、格子の場所に寄せる ----
  const onsets = list.map((o) => ({ ...o, b: clock.beat(o.t) })).filter((o) => o.b > -0.12 && o.b < total - 0.05);
  const tri = isTriple(onsets, (t) => clock.beat(t));
  const step = tri ? 4 : 3;
  const slots = new Map(); // 場所（1/12 拍）→ 音
  for (const o of onsets) {
    const g = Math.max(0, Math.round((o.b * TICKS) / step));
    const off = Math.abs(o.b * TICKS - g * step) / step; // 0〜0.5
    const tick = g * step;
    if (off > 0.32) continue; // 格子のどこにも合わない音は、使わない
    // 歌や旋律（伸びる音・中くらいの帯）を、太鼓のリズムより少しひいき
    const force = Math.min(1.2, o.w) * (1 + 0.5 * o.hold * Math.min(1, o.mi)) * (1 - 0.6 * Math.max(0, off - 0.2));
    const old = slots.get(tick);
    if (!old || old.force < force) slots.set(tick, { tick, force, o });
  }
  const ticks = [...slots.values()].sort((a, b) => a.tick - b.tick);
  const strong = [...ticks].map((x) => x.force).sort((a, b) => b - a)[Math.floor(ticks.length * 0.15)] || 1;
  // 同じ場所の音は、となりの小節の同じ場所とも見くらべる（くり返しのリズムが、小節ごとに欠けたり出たりしないように）
  const span = bar * TICKS;
  for (const x of ticks) {
    const same = [-2, -1, 1, 2].map((k) => slots.get(x.tick + k * span)?.force ?? 0);
    x.worth = 0.75 * x.force + 0.25 * mean(same);
    const r = x.tick % TICKS;
    x.worth *= r === 0 ? 1.2 : r === TICKS / 2 || tri ? 1 : 0.8;
  }

  // ---- 区切り・盛り上がり・鳴っていない拍 ----
  const firstBar = up ? 1 : 0;
  const sections = bars - firstBar > 1 ? sectionsOf({ ear, clock, bar, bars, first: firstBar, onsets }) : [[firstBar * bar, 2]];
  const still = [];
  let j = 0;
  for (let g = 0; g < total; g++) {
    while (j < onsets.length && onsets[j].b < g - 1.1) j++;
    const near = onsets[j] && onsets[j].b < g + 1.1;
    const db = Math.max(dbAt(clock.sec(g) + 0.05), dbAt(clock.sec(g + 0.5)));
    if (!near || db <= floor) still.push(g);
  }

  // ---- 旋律：区切りごとに、手ごたえのある音から選ぶ ----
  const chosen = new Set();
  sections.forEach(([h, heat], i) => {
    const a = i ? (h - up) * TICKS : 0;
    const b = ((sections[i + 1]?.[0] ?? total + up) - up) * TICKS;
    const mine = ticks.filter((x) => x.tick >= a && x.tick < b);
    const sec = clock.sec(b / TICKS) - clock.sec(a / TICKS);
    const many = Math.round(sec * PACE[heat]);
    mine.sort((p, q) => q.worth - p.worth || p.tick - q.tick);
    mine.slice(0, many).forEach((x) => { if (x.worth > 0.22 * strong) chosen.add(x); });
  });
  // どの音も弱い曲でも、譜面が空にならないように
  if (chosen.size < 4) ticks.slice().sort((p, q) => q.worth - p.worth).slice(0, 16).forEach((x) => chosen.add(x));
  const line = ticks.filter((x) => chosen.has(x));
  const notes = line.map((x, i) => {
    const gap = (line[i + 1]?.tick ?? total * TICKS) - x.tick;
    let d = Math.min(gap, 4 * TICKS) / TICKS;
    if (d >= 1.5) {
      // のばす音：鳴り続けているところまで
      const s0 = clock.sec(x.tick / TICKS);
      const from = Math.max(dbAt(s0 + 0.1), dbAt(s0 + 0.2));
      let s = s0 + 0.2;
      while (s < clock.sec(x.tick / TICKS + d) && dbAt(s) > from - 9) s += SLOW;
      d = Math.max(0.9, Math.min(d, clock.beat(s) - x.tick / TICKS));
    }
    const { lo, mi, hi } = x.o;
    // 高さ：低い音（バスドラム・ベース）はドン、高い音（小太鼓・シンバル・高い声）はカッになるように
    const tilt = lo + mi + hi > 0 ? (10 * (hi - lo)) / (lo + mi + hi) : 0;
    const m = Math.round(Math.max(24, Math.min(100, x.o.m + tilt)));
    return [x.tick / TICKS, Math.max(0.1, Math.round(d * 1000) / 1000), m, Math.round(100 * Math.min(1, x.worth / strong)) / 100];
  });
  return {
    id, title, note: by || '読み込んだ音源', own: true, main: 0, fifths: 0, bar, tempos: home.tempos, ...(tri && { tri: true }),
    barAt: Array.from({ length: bars + 1 }, (_, i) => i * bar), up, parts: [{ name: '旋律', notes }],
    soft: ticks.filter((x) => !chosen.has(x) && x.force > 0.12 * strong).map((x) => x.tick), still, sections,
    audio: { at: home.at, gain: Math.round(1000 * Math.max(0.1, Math.min(1.6, 10 ** ((TARGET - ear.loud) / 20)))) / 1000, dur: ear.dur },
  };
}

const LONG = 115; // 秒。これより長い曲は、「1 番だけ」を選べる
const ONE = 90;
/** 「1 番だけ」の終わりの拍（小節の頭）。短い曲は null */
export function cutOf(song) {
  const sec = clockOf(song.tempos);
  if (sec(song.barAt.at(-1)) < LONG) return null;
  let best = null;
  song.sections.forEach(([b, heat], i) => {
    const s = sec(b);
    if (!i || s < 60 || s > 118) return;
    const before = song.sections[i - 1][1];
    // 盛り上がったあとで、静かになるところがよい
    const score = -Math.abs(s - ONE) / 20 + 0.6 * (before - heat) + (before === 3 ? 0.5 : 0);
    if (!best || score > best.score) best = { b, score };
  });
  return best?.b ?? song.barAt.find((b) => sec(b) >= ONE) ?? null;
}

const shorts = new WeakMap();
/** 1 番だけの曲（同じ曲からは、いつも同じもの） */
export function firstVerse(song) {
  if (shorts.has(song)) return shorts.get(song);
  const cut = cutOf(song);
  const notes = cut == null ? [] : song.parts[0].notes.filter(([b]) => b < cut - 0.05).map(([b, d, ...x]) => [b, Math.min(d, cut - b), ...x]);
  const out = notes.length < 4 ? song : {
    ...song, parts: [{ ...song.parts[0], notes }], barAt: song.barAt.filter((b) => b <= cut), soft: song.soft.filter((t) => t < cut * TICKS),
    still: song.still.filter((g) => g < cut), sections: song.sections.filter(([b]) => b < cut), audio: { ...song.audio, end: clockOf(song.tempos)(cut) },
  };
  shorts.set(song, out);
  return out;
}
