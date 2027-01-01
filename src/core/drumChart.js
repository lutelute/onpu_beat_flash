// 太鼓の譜面：曲（core/songs.js）の主旋律から、ドン（面）・カッ（ふち）・大きい音・連打の並びを作る
// 画面にも音にも触らない。乱数は曲と小節の中身から決めるので、同じ曲・同じ難しさなら、いつでも同じ譜面になる
//
//   1. 旋律の音を置く。高い音は「カッ」、低い音は「ドン」（2 小節ごとの高さで分ける）。拍の頭と、足した音の手は、曲の感じの並び（drumFeel.js）
//   2. 4 小節ごとの区切りに、盛り上がり heat 0〜3 を付け、1 秒あたりの音の数の目安を決める
//   3. 目安まで、拍を 1 つずつ細かい型（リズム練習の型と同じ id）に育てる。育てる順は小節の中身で決まるので、
//      同じ旋律が戻ってくると、同じ骨組みに少し足した譜面になる
//   4. 盛り上がる直前に打ち込み（フィル）、区切りの終わりに連打か「ドドンガ ドン」
//
// 時刻は「曲のもとの速さでの秒」s で持つ（テンポが途中で変わる MIDI の曲でも、流れる速さを変えるのは掛け算 1 つで済むように）
import { clockOf, topLine } from './songs.js';
import { makeRng } from './rng.js';
import { FEEL_KIT, TRI_ANSWER, TRI_SPLIT, feelOf, sameHand } from './drumFeel.js';
import { BEAT, CELLS } from '../generators/rhythmPattern.js';

export { feelOf };

/** 難しさ（やさしい順）。gap = 音と音のいちばん狭い間隔（秒）、clear = クリアに要るゲージ（%） */
export const DRUM_LEVELS = {
  easy: { label: 'やさしい', gap: 0.42, clear: 60 },
  normal: { label: 'ふつう', gap: 0.21, clear: 70 },
  hard: { label: 'むずかしい', gap: 0.115, clear: 75 },
  expert: { label: '達人', gap: 0.09, clear: 80 },
};
// 1 秒あたりの音の数の目安（heat 0〜3）
const TARGET = { easy: [0.8, 1, 1.25, 1.5], normal: [1.4, 1.8, 2.2, 2.6], hard: [2.4, 3, 3.8, 4.5], expert: [3.2, 4.4, 5.8, 7] };
const THIN = { easy: 1.25, normal: 2.7, hard: 2.5, expert: 2.5 }; // 旋律だけで目安のこの倍を超えたら、大事でない音から抜く
const CALM = { easy: 1, normal: 1.3, hard: 1.4, expert: 1.9 }; // heat 0 では、旋律の音の数のこの倍までしか足さない
const ROOM = { easy: 1, normal: 2, hard: 3, expert: 4 }; // 1 拍に入れる音の数
// その難しさで足してよい型。hard の s4 は打ち込みだけ、expert の s4 は続けすぎない
const ALLOW = { easy: ['q'], normal: ['q', 'e2', 're', 'eds', 't21', 't3'], hard: ['q', 'e2', 're', 'eds', 'ess', 'sse', 'ses', 't21', 't3', 'tr1', 't12'], expert: null };
// 盛り上がる直前の小節の、終わりの拍ごとの打ち込み（先にあるものから、入るもの）
const FILL = {
  easy: [['q']], normal: [['e2', 'q'], ['e2', 'q']], hard: [['ess', 'sse', 'e2', 'q'], ['s4', 'sse', 'e2', 'q']], expert: [['s4', 'sse', 'e2', 'q'], ['s4', 'sse', 'e2', 'q']],
};
const TRI_FILL = { easy: [['q']], normal: [['t3', 't21', 'q']], hard: [['t3', 't21', 'q'], ['t3', 't21', 'q']], expert: [['t3', 't21', 'q'], ['s6', 't3', 't21', 'q']] };
// 音源を聞き取った曲では、鳴っている音の場所に合う型を、ほかの型からも探す
const SOFT = ['re', 'e2', 'eds', 'ses', 'ess', 'sse', 's4'];
const SOFT_TRI = ['t21', 't12', 't3'];
const PHRASE = 4; // 小節
const MIN_SEC = 45; // はじめから入っている短い曲は、この長さになるまでくり返す

const EPS = 0.02;
const other = (kind) => (kind === 'don' ? 'ka' : 'don');
// 型 → 叩く音の場所（1 拍 = BEAT）と、その逆（'0 6' → e2）。同じ場所になる型（e2 と er など）は、先にある休符のない方
const TICKS = {};
const ONE_BEAT = new Map();
for (const c of CELLS) {
  if (c.notes.reduce((s, [t]) => s + t, 0) !== BEAT || c.notes.every(([, rest]) => rest)) continue;
  let pos = 0;
  TICKS[c.id] = [];
  for (const [ticks, rest] of c.notes) {
    if (!rest) TICKS[c.id].push(pos);
    pos += ticks;
  }
  const key = TICKS[c.id].join(' ');
  if (!ONE_BEAT.has(key)) ONE_BEAT.set(key, c.id);
}

const hash = (str) => [...str].reduce((a, c) => Math.imul(a ^ c.codePointAt(0), 0x01000193) >>> 0, 0x811c9dc5);
const sum = (list) => list.reduce((a, b) => a + b, 0);

/** 曲の長さ（拍）。小節の終わりまでに切り上げる */
const beatsOfSong = (song) => Math.ceil(Math.max(...song.parts.flatMap((p) => p.notes.map(([b, d]) => b + d))) / song.bar - EPS) * song.bar;

/**
 * 曲と難しさ → 譜面
 * @param o.level DRUM_LEVELS の id
 * @param o.part  主旋律のパート（番号。範囲の外なら song.main）
 * @returns {{
 *   notes: [{ i, b: 拍, s: 秒, kind: 'don' | 'ka', big, cell: 型の id | null, end?: 連打の終わりの秒, endB?: 同じく拍 }],
 *   measures: [{ b: 小節の頭の拍, len: 拍の数 }]（楽譜に書くとき）, bars: [秒]（小節線）, beats: [秒]（拍）, perBar, rounds: くり返す回数, length: 秒, bpm,
 *   music: [{ midi: [高さ], s, d, main }]（伴奏に鳴らす曲。main は旋律）,
 *   feel: 曲の感じ, phrases: [{ b: 拍, s: 秒, heat: 0〜3 }]（区切りと盛り上がり）, stars: 星 1〜10
 * }}
 *   連打（end あり）は何回叩いてもよく、判定しない。ほかの音は 1 つずつ判定する
 */
export function drumChart(song, { level = 'normal', part } = {}) {
  const L = DRUM_LEVELS[level] ? level : 'normal';
  return { ...build(song, L, part), stars: starsOf(song, part)[L] };
}

/** 曲の並べ方：小節の線、くり返しのつなぎ方、拍 → 秒 */
function layout(song, line) {
  const perBar = song.bar ?? 4;
  let barAt = song.barAt;
  if (!barAt) {
    const total = beatsOfSong({ ...song, bar: perBar });
    barAt = Array.from({ length: Math.round(total / perBar) + 1 }, (_, i) => i * perBar);
  }
  const total = barAt.at(-1);
  const up = song.up ?? 0;
  const sec = clockOf(song.tempos);
  // 弱起のある曲は、前の回の最後の小節に次の回の弱起を重ねる。空きが足りなければ、そのまま（弱起の小節の休みが 1 小節のあき）
  const lineEnd = Math.max(...line.map(([b, d]) => b + d));
  const overlap = up > 0 && !song.score && barAt.length > 3 && song.tempos.length < 2 && Math.abs(total - barAt.at(-2) - barAt[1]) < EPS && total - lineEnd >= up - EPS;
  const stride = overlap ? barAt.at(-2) : total;
  const rounds = song.own ? 1 : Math.max(1, Math.ceil((MIN_SEC - 1) / sec(stride)));
  // くり返しは、曲の終わりの時刻にそのままつなぐ（途中でテンポの変わる曲も、2 回めははじめのテンポから）
  const at = (b) => {
    const r = Math.min(rounds - 1, Math.floor(b / stride + 1e-9));
    return r * sec(stride) + sec(b - r * stride);
  };
  const bars = []; // { b, len, round, i: 回の中の番号 }
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i + 1 < barAt.length; i++) {
      if (round < rounds - 1 && barAt[i] >= stride - EPS) break;
      bars.push({ b: round * stride + barAt[i], len: barAt[i + 1] - barAt[i], round, i });
    }
  }
  return { perBar, barAt, up, sec, overlap, stride, rounds, at, bars, total: stride * (rounds - 1) + total };
}

/** 譜面と同じ並べ方（編曲 core/arrange.js が、同じ小節・同じくり返しで伴奏を作るため） */
export function layoutOf(song, part) {
  const main = song.parts[part] ? part : song.main;
  const line = topLine(song.parts[main].notes);
  return { main, line, ...layout(song, line) };
}

/** 4 小節ごとの区切りと、盛り上がり。弱起の音は次の区切りに入れる */
function phrasesOf(lay, tune, sections) {
  const { barAt, up, stride, rounds, total } = lay;
  const count = barAt.length - 1;
  const first = up > 0 ? 1 : 0;
  if (sections?.length) {
    // 音源を聞き取った曲：区切りも盛り上がりも、音の強さから決めてある（core/listen/song.js）
    const list = sections.map(([head, heat], i) => ({ head, heat, b: i ? head - up : 0, round: 0 }));
    list.forEach((p, i) => {
      p.to = list[i + 1]?.b ?? total;
      p.tune = tune.filter((x) => x.b >= p.b - EPS && x.b < p.to - EPS);
      p.sec = lay.at(p.to) - lay.at(p.b);
    });
    return list;
  }
  const heads = [];
  for (let i = first; i < count; i += PHRASE) {
    const from = barAt[i] - up - EPS;
    if (i > first && (count - i < 2 || tune.filter((n) => n.round === 0 && n.b > from).length < 2)) break; // 終わりの半端は前に入れる
    heads.push(barAt[i]);
  }
  const list = [];
  for (let round = 0; round < rounds; round++) {
    for (const h of heads) list.push({ head: round * stride + h, b: list.length ? round * stride + h - up : 0, round });
  }
  list.forEach((p, i) => { p.to = list[i + 1]?.b ?? total; });
  const n = list.length;
  for (const p of list) {
    p.tune = tune.filter((x) => x.b >= p.b - EPS && x.b < p.to - EPS);
    p.sec = lay.at(p.to) - lay.at(p.b);
  }
  const scale = (f) => {
    const v = list.map(f);
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    return v.map((x) => (hi - lo > 1e-6 ? (x - lo) / (hi - lo) : 0));
  };
  const fine = scale((p) => p.tune.length / p.sec);
  const high = scale((p) => (p.tune.length ? sum(p.tune.map((x) => x.m)) / p.tune.length : 0));
  const heat = list.map((p, i) => fine[i] + 0.8 * high[i] + 1.1 * (i / Math.max(1, n - 1)) + 0.8 * (p.round / Math.max(1, rounds - 1)));
  const norm = scale((p, i) => heat[i]);
  list.forEach((p, i) => { p.heat = norm[i] < 0.25 ? 0 : norm[i] < 0.52 ? 1 : norm[i] < 0.82 ? 2 : 3; });
  if (n === 1) list[0].heat = 2;
  else if (n === 2) { list[0].heat = 1; list[1].heat = 3; } // 0 → 3 は差が大きすぎる
  else {
    const top = heat.reduce((m, x, i) => (i > 1 && x > heat[m] ? i : m), 2);
    list[top].heat = 3;
    list[n - 1].heat = 3;
    list[0].heat = 0;
    list[1].heat = Math.min(2, list[1].heat);
    for (let i = 1; i < n; i++) list[i].heat = Math.max(list[i].heat, list[i - 1].heat - 2);
    for (let i = n - 2; i > 0; i--) list[i].heat = Math.max(list[i].heat, list[i + 1].heat - 2);
  }
  return list;
}

function build(song, L, part) {
  const { gap } = DRUM_LEVELS[L];
  const main = song.parts[part] ? part : song.main;
  const line = topLine(song.parts[main].notes);
  const lay = layout(song, line);
  const { at, bars, total, rounds, stride } = lay;
  const feel = feelOf(song);
  const kit = FEEL_KIT[feel];
  // 書き方はふつうの曲でも、裏の音がほとんど 3 つ割りの位置にある曲は、3 つ割りの曲として扱う（4 つ割りを足すと、ぶつかってにごる）
  const offs = line.map(([b]) => Math.round(b * BEAT) % BEAT).filter(Boolean);
  const tri = Boolean(song.tri) || offs.filter((t) => t % 4 === 0).length > 0.6 * Math.max(offs.length, line.length / 6);

  // ---- 旋律 ----
  const tune = [];
  for (let round = 0; round < rounds; round++) {
    for (const [b, d, m, force = 0] of line) tune.push({ b: b + round * stride, d, m, force, round, own: true });
  }
  tune.sort((a, b) => a.b - b.b);
  const phrases = phrasesOf(lay, tune, song.sections);
  // 音源を聞き取った曲だけ：何も鳴っていない拍には足さず、拍の頭のほかは、音の立ち上がりのあるところにだけ足す
  const still = new Set(song.still);
  const soft = song.soft && new Set([...song.soft, ...line.map(([b]) => Math.round(b * BEAT))]);
  const phraseAt = (b) => phrases.findLast((p) => b >= p.b - EPS) ?? phrases[0];
  const beats = []; // 1 拍ごと：{ bar, k: 小節の中の番号, tune: 旋律の音の場所 }
  bars.forEach((bar, j) => {
    bar.at = j;
    for (let k = 0; k < bar.len - EPS; k++) beats.push({ g: Math.round(bar.b) + k, bar, k, tune: [], notes: [] });
  });
  for (const p of phrases) {
    p.bars = bars.filter((x) => x.b >= p.head - EPS && x.b < (phrases[phrases.indexOf(p) + 1]?.head ?? total) - EPS);
    p.bars.forEach((x, i) => { x.phrase = p; x.n = i; });
  }
  for (const x of bars) if (!x.phrase) { x.phrase = phrases[0]; x.n = -1; } // はじめの弱起の小節
  let before = null;
  for (const n of tune) {
    n.tick = Math.round(n.b * BEAT);
    n.beat = beats[Math.min(beats.length - 1, Math.floor(n.tick / BEAT))];
    n.beat.tune.push(n.tick % BEAT);
    n.same = before?.m === n.m;
    before = n;
  }
  // 2 小節ごとの高さの中で、どのくらい高いか（0〜1）
  const span = new Map();
  const spanKey = (n) => Math.floor((n.beat.bar.at - (lay.up > 0 ? 1 : 0)) / 2);
  for (const n of tune) {
    const [lo, hi] = span.get(spanKey(n)) ?? [Infinity, -Infinity];
    span.set(spanKey(n), [Math.min(lo, n.m), Math.max(hi, n.m)]);
  }
  for (const n of tune) {
    const [lo, hi] = span.get(spanKey(n));
    n.v = hi > lo ? (n.m - lo) / (hi - lo) : 0.5;
    n.worth = (n.tick % BEAT ? (n.tick % BEAT === BEAT / 2 ? 20 : 5) : n.beat.k === 0 ? 200 : n.beat.k === 2 ? 60 : 50) + Math.min(4, n.d) * 3 + n.v * 6 + n.force * 45; // force = 聞き取った音の強さ（音源の曲だけ）
  }
  // 区切りの頭と終わりは残す。ただし裏の音が、間隔の下限で拍の頭を追い出さないように
  for (const p of phrases) for (const n of [p.tune[0], p.tune.at(-1)]) if (n) { n.worth += n.tick % BEAT ? 25 : 90; n.edge = true; }
  const last = tune.at(-1);
  last.worth = 1000;

  // ---- 置く場所（時刻の順に並べておく） ----
  const seq = [];
  const indexAt = (b) => {
    let lo = 0;
    let hi = seq.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (seq[m].b < b) lo = m + 1; else hi = m; }
    return lo;
  };
  const put = (n) => {
    const i = indexAt(n.b);
    const prev = seq[i - 1];
    const next = seq[i];
    n.s ??= at(n.b);
    if (prev && (n.s - prev.s < gap - 1e-6 || (prev.end != null && (n.b < prev.end + 0.25 || n.s < at(prev.end) + 0.12)))) return false;
    if (next && next.s - n.s < gap - 1e-6) return false;
    seq.splice(i, 0, n);
    n.beat.notes.push(n);
    return true;
  };
  const drop = (n) => {
    seq.splice(seq.indexOf(n), 1);
    n.beat.notes.splice(n.beat.notes.indexOf(n), 1);
  };
  const onBeat = (n) => n.tick % BEAT === 0 && Math.abs(n.b - Math.round(n.b)) < 0.1; // 人が弾いた MIDI は、拍の頭から少しずれている
  for (const n of tune.slice().sort((a, b) => b.worth - a.worth || a.b - b.b)) if (L !== 'easy' || onBeat(n) || n === last) put(n);
  const inPhrase = (p) => indexAt(p.to - EPS) - indexAt(p.b - EPS);
  for (const p of phrases) {
    // 目安よりずっと多ければ、大事でない音から抜く
    // 同じ動機の片方だけが欠けないように、同じ場所の音（十六分の裏、八分の裏、偶数の拍）ごとにまとめて抜く
    const goal = p.sec * TARGET[L][p.heat];
    const mine = seq.slice(indexAt(p.b - EPS), indexAt(p.to - EPS));
    let left = mine.length;
    for (const group of [(n) => n.tick % BEAT && n.tick % BEAT !== BEAT / 2, (n) => n.tick % BEAT, (n) => n.beat.k % 2, (n) => n.beat.k]) {
      if (left <= goal * THIN[L]) break;
      const weak = mine.filter((n) => !n.edge && n.beat.notes.includes(n) && group(n)).sort((a, b) => a.worth - b.worth || b.b - a.b);
      const all = left - weak.length >= goal * 0.7; // まとめて抜くと少なすぎるときだけ、弱い音から
      for (const n of weak) { if (!all && left <= goal * THIN[L]) break; drop(n); left--; }
    }
  }

  // ---- 拍を、型まで育てる ----
  const allow = ALLOW[L] && new Set(ALLOW[L]);
  const ok = (beat) => beat && beat.g < last.b - EPS && beat.g > tune[0].b - 1 + EPS && !still.has(beat.g);
  // 旋律が「ン タタタ」と休んで入るところは、盛り上がるまで、休みのまま残す（のばしている音の上なら足してよい）
  const sounding = new Set();
  for (const n of tune) for (let g = Math.floor(n.b) + 1; g < n.b + n.d - 0.05; g++) sounding.add(g);
  const headOk = (beat) => beat.bar.phrase.heat > 1 || sounding.has(beat.g) || !beat.tune.length || beat.tune.includes(0);
  /** 拍を型 id にする（旋律の音とぶつからず、間隔も足りるときだけ）。足した音の数を返す */
  const grow = (beat, id, more) => {
    const ticks = TICKS[id];
    const have = beat.notes.map((n) => n.tick % BEAT);
    if (!ok(beat) || have.some((t) => !ticks.includes(t))) return 0;
    if (!beat.tune.every((t) => ticks.includes(t)) && !ticks.every((t) => beat.tune.includes(t))) return 0;
    if (ticks[0] === 0 && !have.includes(0) && !headOk(beat)) return 0;
    if (soft && ticks.some((t) => t && !have.includes(t) && !soft.has(beat.g * BEAT + t))) return 0;
    const added = [];
    for (const t of ticks) {
      if (have.includes(t)) continue;
      const n = { b: beat.g + t / BEAT, tick: beat.g * BEAT + t, beat, own: false, ...more };
      if (n.b < last.b - EPS && put(n)) { added.push(n); continue; }
      added.forEach(drop);
      return 0;
    }
    return added.length;
  };
  const beatBy = new Map(beats.map((x) => [x.g, x]));
  const tail = (p, back) => { const bar = p.bars.at(-1); return bar && beatBy.get(Math.round(bar.b + bar.len) - back); }; // 区切りの終わりから back 拍め

  phrases.forEach((p, i) => {
    const next = phrases[i + 1];
    const rise = next && next.heat > p.heat;
    const fills = (tri ? TRI_FILL : FILL)[L];
    const fillLen = rise ? Math.min(fills.length, (p.bars.at(-1)?.len ?? 0) - 1) : 0;
    if (next) next.hit = rise; // 大きい音で受ける
    // 連打：区切りの終わりの、のばす音。しずかな曲と見せ場は、途中の長い音も
    const end = p.tune.at(-1);
    for (const n of p.tune) {
      if (n === last || n.d < 2 || !onBeat(n) || !seq.includes(n)) continue;
      const closing = n === end && (p.heat > 0 || feel === 'slow');
      if (!closing && !(n.d >= kit.roll && (feel === 'slow' || p.heat === 3))) continue;
      const stop = Math.min(n.b + n.d, n.beat.bar.b + n.beat.bar.len - (n.beat.bar === p.bars.at(-1) ? fillLen : 0), seq[seq.indexOf(n) + 1]?.b ?? total);
      if (kit.close && closing && !rise && stop - n.b < 3.5) continue;
      if (stop - 0.5 - n.b < 1 || at(stop - 0.5) - n.s < 0.7) continue;
      n.end = stop - 0.5;
    }
    // 打ち込み
    for (let f = 0; f < fillLen; f++) {
      const beat = tail(p, fillLen - f);
      if (beat) for (const id of fills[fills.length - fillLen + f]) if (grow(beat, id, { fill: f })) break;
    }
    // 「ドドンガ ドン」
    if (kit.close && !rise && next && L !== 'easy') {
      const [a, b] = [tail(p, 2), tail(p, 1)];
      if (a && b && !tri) {
        for (const id of L === 'normal' ? ['e2', 'q'] : ['sse', 'e2', 'q']) if (grow(a, id, { close: true })) break;
        grow(b, 'q', { close: true });
      }
    }
  });

  // 小節の頭：旋律がのばしていても、叩いて場所を示す
  if (L !== 'easy') {
    for (const beat of beats) {
      if (beat.k || !ok(beat) || !headOk(beat) || beat.notes.some((n) => n.tick % BEAT === 0) || (feel === 'slow' && beat.bar.phrase.heat < 2)) continue;
      put({ b: beat.g, tick: beat.g * BEAT, beat, own: false });
    }
  }

  const size = (beat) => beat?.notes.length ?? 0;
  for (const bar of bars) bar.hash = hash(tune.filter((n) => n.beat.bar === bar).map((n) => `${n.tick - bar.b * BEAT},${n.m}`).join(' ') || `-${bar.n}`);
  for (const p of phrases) {
    const own = Math.max(1, inPhrase(p));
    const mine = beats.filter((x) => x.bar.phrase === p && x.g >= p.b - EPS);
    let goal = p.sec * TARGET[L][p.heat] * kit.much;
    // 遅い曲は、目安まで足すと、はじめから全部の拍が埋まる。埋まりきるのは見せ場だけにする
    const perBeat = mine.length ? p.sec / mine.length : 1;
    const most = [1, 2, 3, 4].findLast((k) => k <= ROOM[L] && perBeat / k >= gap) ?? 1;
    goal = Math.min(goal, mine.length * most * [0.5, 0.65, 0.85, 1][p.heat]);
    if (p.heat < 2) goal = Math.min(goal, own * CALM[L] * (p.heat ? 1.25 : 1));
    if (L === 'easy' && p.heat < 2) continue;
    // 順は「感じの表の拍 → 小節」。小節は 2・4・1・3 番めの順で、合いの手が先に後ろの小節に入る
    const turn = (x) => {
      const rank = kit.order.filter((k) => k < x.bar.len).indexOf(x.k % 4);
      return 10 * (rank < 0 ? 4 : rank) + [2, 0, 3, 1][Math.max(0, x.bar.n) % 4] + (x.tune.length ? 0.5 : 0);
    };
    mine.sort((a, b) => turn(a) - turn(b) || a.g - b.g);
    let count = inPhrase(p);
    for (let pass = 0; pass < 4 && count < goal; pass++) {
      for (const beat of mine) {
        if (count >= goal) break;
        if (beat.notes.some((n) => n.fill != null || n.close || n.end != null)) continue;
        const rng = makeRng(hash(`${beat.bar.hash}|${beat.k}`));
        const from = beat.tune.length ? (tri ? TRI_SPLIT : (beat.k % 2 && kit.back) || kit.split) : tri ? TRI_ANSWER : kit.answer;
        const chain = rng.weighted(from, (x) => x[1])[0];
        const now = size(beat);
        // 道すじの次の型。旋律の形と合わないときは、音の多い型のどれか
        const tries = [...chain, ...(tri || feel === 'hop' ? [] : ['e2', 'ess', 'sse']), ...(soft ? (tri ? SOFT_TRI : SOFT) : [])];
        for (const id of tries) {
          if (TICKS[id].length <= now || (allow && !allow.has(id))) continue;
          if (L === 'expert' && id === 's4') {
            // 走りは、見せ場で 2 拍、ほかは 1 拍まで
            let run = 1;
            for (const step of [-1, 1]) for (let g = beat.g + step; size(beatBy.get(g)) >= 4; g += step) run++;
            if (run > (p.heat === 3 ? 2 : 1)) continue;
          }
          const added = grow(beat, id);
          count += added;
          if (added) break;
        }
      }
    }
  }

  // ---- ドンとカッ ----
  const hand = (beat) => {
    const row = beat.bar.len === 3 ? kit.beat3 : beat.bar.len === 2 ? kit.beat.slice(0, 2) : kit.beat;
    return row[beat.k % row.length] === 'D' ? 'don' : 'ka';
  };
  const tuneKind = (n) => (!n.own || n.same || (n.v > 0.34 && n.v < 0.66) ? null : n.v > 0.5 ? 'ka' : 'don');
  for (const beat of beats) {
    beat.notes.sort((a, b) => a.b - b.b);
    const ticks = beat.notes.map((n) => n.tick % BEAT);
    const exact = beat.notes.every((n) => Math.abs(n.b * BEAT - n.tick) < 0.5);
    const cell = exact ? ONE_BEAT.get(ticks.join(' ')) ?? null : null;
    const rolled = beat.notes.some((n) => n.end != null);
    let head = hand(beat);
    beat.notes.forEach((n, i) => {
      const t = n.tick % BEAT;
      if (t === 0) {
        // 小節の頭はドン（旋律がいちばん高いところだけカッ）
        if (n.fill != null) head = n.fill % 2 ? 'ka' : 'don';
        else if (n.close) head = 'don';
        else if (beat.k === 0) head = n.own && !n.same && n.v > 0.9 && !['waltz', 'grand', 'matsuri'].includes(feel) ? 'ka' : 'don';
        else head = tuneKind(n) ?? head;
        n.kind = head;
      } else {
        const shape = sameHand(feel, cell, i) ? head : other(head);
        n.kind = (n.fill == null && !n.close && tuneKind(n)) || shape;
      }
      n.cell = rolled ? null : cell;
    });
  }
  // どうどうとした曲の「タタタ ターン」：同じ高さの続く音は、同じ手で打ち込む
  if (feel === 'grand') {
    tune.forEach((n, i) => {
      if (!n.same || !n.kind || !n.beat.k || n.fill != null || n.b - tune[i - 1].b > 0.6) return;
      const first = tune.slice(Math.max(0, i - 3), i).findLast((x) => x.kind);
      if (first) n.kind = first.kind;
    });
  }
  // 大きい音
  for (const n of seq) {
    const p = phraseAt(n.b);
    const bar = n.beat.bar;
    const every = kit.big.head[p.heat];
    const head = n.beat.k === 0 && onBeat(n);
    n.big = Boolean(
      (head && Math.abs(bar.b - p.head) < EPS && p.hit)
      || (head && n.own && every && bar.n >= 0 && bar.n % every === 0)
      || (n.own && onBeat(n) && n.d >= kit.big.long)
      || (feel === 'grand' && !n.own && onBeat(n) && !n.beat.tune.length && p.heat > 1 && size(n.beat) === 1 && n.beat.k >= bar.len - 2), // のばす音のあとの、重い 2 つ
    );
    if (n.end != null) n.kind = 'don';
  }
  // 同じ手が続きすぎたら、拍の頭でない音を反対にする
  for (let i = 1, run = 1; i < seq.length; i++) {
    run = seq[i].kind === seq[i - 1].kind && seq[i].b - seq[i - 1].b < 0.9 ? run + 1 : 1;
    if (run > kit.run && !seq[i].big && seq[i].tick % BEAT) { seq[i].kind = other(seq[i].kind); run = 1; }
  }
  // 片方に偏りすぎたら、足した音と弱い拍から替える
  const hits = seq.filter((n) => n.end == null);
  for (const kind of ['don', 'ka']) {
    const lack = (share) => hits.filter((n) => n.kind === kind).length < share * hits.length;
    const swap = (share, test) => {
      for (const turn of [3, 1, 2, 0]) for (const n of hits) if (n.kind !== kind && (n.beat.bar.n + 4) % 4 === turn && test(n) && lack(share)) n.kind = kind;
    };
    swap(0.27, (n) => n.beat.k && !n.big && !n.own && n.beat.k % 2);
    swap(0.27, (n) => n.beat.k && !n.big && n.beat.k === n.beat.bar.len - 1);
    swap(0.27, (n) => n.beat.k % 2 && !n.big);
    // やさしいで小節の頭しか無い速い曲は、区切りの 2・4 小節めをカッに
    swap(0.22, (n) => n.beat.bar.n % 2 === 1 && n !== last);
  }
  Object.assign(last, { kind: 'don', big: true });
  delete last.end;

  const notes = seq.map(({ b, s, kind, big, cell, end }, i) => ({ i, b, s, kind, big, cell, ...(end != null && { end: at(end), endB: end }) }));
  const music = [];
  for (let round = 0; round < rounds; round++) {
    song.parts.forEach((p, k) => {
      for (const [b, d, m] of p.notes) {
        if (lay.overlap && round && k !== main && b < lay.barAt[1] - EPS) continue; // 弱起を重ねた小節の伴奏は、前の回のものだけ
        const s = round * lay.sec(stride) + lay.sec(b);
        music.push({ midi: [m], s, d: Math.max(0.1, lay.sec(b + d) - lay.sec(b)), main: k === main });
      }
    });
  }
  music.sort((a, b) => a.s - b.s);
  return {
    notes, measures: bars.map(({ b, len }) => ({ b: Math.round(b), len: Math.round(len) })), bars: bars.map((x) => at(x.b)), beats: beats.map((x) => at(x.g)), perBar: lay.perBar, rounds,
    length: (rounds - 1) * lay.sec(stride) + lay.sec(lay.barAt.at(-1)), bpm: song.pace ?? song.tempos[0]?.[1] ?? 120, music,
    feel, phrases: phrases.map(({ b, heat }) => ({ b, s: at(b), heat })),
  };
}

/** 譜面 → むずかしさの数（大きいほど忙しい）：1 秒あたりの音の数（平均と、いちばん忙しい 4 秒）・手の入れ替わり・細かい型の割合 */
function weigh({ notes, length }) {
  const hits = notes.filter((n) => n.end == null);
  if (!hits.length) return 0;
  let most = 0;
  let turns = 0;
  let fine = 0;
  for (let i = 0, j = 0; i < hits.length; i++) {
    while (hits[i].s - hits[j].s >= 4) j++;
    most = Math.max(most, i - j + 1);
    if (!i) continue;
    if (hits[i].kind !== hits[i - 1].kind) turns++;
    if (hits[i].b - hits[i - 1].b < 0.45) fine++;
  }
  return 0.6 * (hits.length / length) + 0.5 * (most / 4) + 0.35 * (turns / length) + 1.2 * (fine / hits.length);
}
// やさしいは、どの曲も音が少なくて差が小さい。曲を選ぶ手がかりになるよう、全曲を並べて 1〜4 に分けた境目で付ける
const EASY_STAR = [1.35, 1.75, 1.93];
const starCache = new WeakMap();
/** 4 つの難しさの星。段が上がるほど、必ず大きいか同じ */
function starsOf(song, part) {
  const main = song.parts[part] ? part : song.main;
  let kept = starCache.get(song);
  if (!kept) starCache.set(song, kept = new Map());
  if (!kept.has(main)) {
    const out = {};
    let floor = 1;
    for (const L of Object.keys(DRUM_LEVELS)) {
      const w = weigh(build(song, L, main));
      let n = L === 'easy' ? 1 + EASY_STAR.filter((x) => w >= x).length : Math.max(floor, Math.round(1.1 * w + 0.3));
      if (L === 'expert') n = Math.max(5, out.easy + 3, n);
      out[L] = floor = Math.min(10, n);
    }
    kept.set(main, out);
  }
  return kept.get(main);
}
/** 曲と難しさ → 星 1〜10 */
export const stars = (song, level, part) => starsOf(song, part)[DRUM_LEVELS[level] ? level : 'normal'];
