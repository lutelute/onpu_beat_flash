// 太鼓の譜面：曲（core/songs.js）の主旋律から、ドン（面）・カッ（ふち）・大きい音・連打の並びを作る
// 画面にも音にも触らない。乱数は曲と小節の中身から決めるので、同じ曲・同じ難しさなら、いつでも同じ譜面になる
//
//   高い音は「カッ」、低い音は「ドン」（2 小節ごとの高さのまん中で分ける）。旋律の上がり下がりが、手の動きになる
//   難しいほど、旋律の 1 拍の音を細かい型（リズム練習の型と同じ id）に分け、のばす音のあいだに合いの手（反対の音）を入れる
//
// 時刻は「曲のもとの速さでの秒」s で持つ（テンポが途中で変わる MIDI の曲でも、流れる速さを変えるのは掛け算 1 つで済むように）
import { clockOf, topLine } from './songs.js';
import { makeRng } from './rng.js';
import { BEAT, CELLS } from '../generators/rhythmPattern.js';

/** 難しさ（やさしい順）。gap = 音と音のいちばん狭い間隔（秒）、clear = クリアに要るゲージ（%） */
export const DRUM_LEVELS = {
  easy: { label: 'やさしい', gap: 0.42, clear: 60 },
  normal: { label: 'ふつう', gap: 0.21, clear: 70 },
  hard: { label: 'むずかしい', gap: 0.115, clear: 75 },
  expert: { label: '達人', gap: 0.09, clear: 80 },
};
// 1 拍に旋律の音が 1 つだけのとき、どの型に分けるか（型の id と出やすさ）。q はそのまま
const SPLIT = {
  easy: [['q', 1]],
  normal: [['q', 5], ['e2', 2]],
  hard: [['q', 3], ['e2', 5], ['sse', 1.5], ['ess', 1.5]],
  expert: [['q', 1], ['e2', 3], ['ess', 3], ['sse', 2.5], ['ses', 1], ['eds', 1.5], ['s4', 3]],
};
// のばす音のあいだの拍（旋律の音が無い拍）に入れる合いの手。null は休み
const ANSWER = {
  easy: [[null, 1]],
  normal: [[null, 2], ['q', 2], ['e2', 3]],
  hard: [[null, 1], ['e2', 3], ['re', 1], ['ess', 2]],
  expert: [[null, 0.5], ['e2', 1], ['ess', 2], ['sse', 2], ['s4', 2]],
};
const PHRASE = 4; // 小節。この区切りの終わりの、のばす音を連打にする
const MIN_SEC = 45; // はじめから入っている短い曲は、この長さになるまでくり返す

const EPS = 0.02;
const other = (kind) => (kind === 'don' ? 'ka' : 'don');
/** 型の、叩く音の場所（拍） */
const beatsOf = (id) => {
  let pos = 0;
  const out = [];
  for (const [ticks, rest] of CELLS.find((c) => c.id === id).notes) {
    if (!rest) out.push(pos / BEAT);
    pos += ticks;
  }
  return out;
};
// 1 拍の型を、叩く音の場所から引く（'0 0.5' → e2）。同じ場所になる型（e2 と er など）は、先にある休符のない方
const ONE_BEAT = new Map();
for (const c of CELLS) {
  if (c.notes.reduce((s, [t]) => s + t, 0) !== BEAT || c.notes.every(([, rest]) => rest)) continue;
  const key = beatsOf(c.id).map((b) => Math.round(b * BEAT)).join(' ');
  if (!ONE_BEAT.has(key)) ONE_BEAT.set(key, c.id);
}
const cellAt = (offs) => ONE_BEAT.get(offs.map((b) => Math.round(b * BEAT)).join(' ')) ?? null;

const hash = (str) => [...str].reduce((a, c) => Math.imul(a ^ c.codePointAt(0), 0x01000193) >>> 0, 0x811c9dc5);

/** 曲の長さ（拍）。小節の終わりまでに切り上げる */
const beatsOfSong = (song) => Math.ceil(Math.max(...song.parts.flatMap((p) => p.notes.map(([b, d]) => b + d))) / song.bar - EPS) * song.bar;

/**
 * 曲と難しさ → 譜面
 * @param o.level DRUM_LEVELS の id
 * @param o.part  主旋律のパート（番号。範囲の外なら song.main）
 * @returns {{
 *   notes: [{ i, b: 拍, s: 秒, kind: 'don' | 'ka', big, cell: 型の id | null, end?: 連打の終わりの秒 }],
 *   bars: [秒]（小節線）, beats: [秒]（拍）, perBar, rounds: くり返す回数, length: 秒, bpm,
 *   music: [{ midi: [高さ], s, d, main }]（伴奏に鳴らす曲。main は旋律）
 * }}
 *   連打（end あり）は何回叩いてもよく、判定しない。ほかの音は 1 つずつ判定する
 */
export function drumChart(song, { level = 'normal', part } = {}) {
  const L = DRUM_LEVELS[level] ? level : 'normal';
  const { gap } = DRUM_LEVELS[L];
  const perBar = song.bar ?? 4;
  const one = beatsOfSong({ ...song, bar: perBar });
  const sec = clockOf(song.tempos);
  const rounds = song.own ? 1 : Math.max(1, Math.ceil((MIN_SEC - 1) / sec(one)));
  // くり返しは、曲の終わりの時刻にそのままつなぐ（途中でテンポの変わる曲も、2 回めははじめのテンポから）
  const at = (b) => {
    const r = Math.min(rounds - 1, Math.floor(b / one + 1e-9));
    return r * sec(one) + sec(b - r * one);
  };
  const line = topLine(song.parts[song.parts[part] ? part : song.main].notes);

  // 2 小節ごとの、高さのまん中。これより高ければカッ
  const span = 2 * perBar;
  const mid = new Map();
  for (const [b, , m] of line) {
    const k = Math.floor((b + EPS) / span);
    const [lo, hi] = mid.get(k) ?? [Infinity, -Infinity];
    mid.set(k, [Math.min(lo, m), Math.max(hi, m)]);
  }
  const kindOf = ([b, , m]) => {
    const [lo, hi] = mid.get(Math.floor((b + EPS) / span));
    return m > (lo + hi) / 2 ? 'ka' : 'don';
  };

  const made = []; // { b, kind, big, cell, end?, own: 旋律の音か }
  for (let round = 0; round < rounds; round++) {
    for (let bar = 0; bar * perBar < one - EPS; bar++) {
      const from = bar * perBar;
      const mine = line.filter(([b]) => b > from - EPS && b < from + perBar - EPS);
      // 旋律が同じ小節には、同じ型を出す（くり返しの 2 回めは別の型）
      const rng = makeRng(hash(`${L}|${round}|${mine.map(([b, d, m]) => `${(b - from).toFixed(2)},${d},${m}`).join(' ')}`));
      const pick = (list) => rng.weighted(list, (x) => x[1])[0];
      let rollEnd = -1;
      let held = 'don'; // いちばん近い前の旋律の音
      for (let k = 0; k < perBar; k++) {
        const b0 = from + k;
        const here = mine.filter(([b]) => b > b0 - EPS && b < b0 + 1 - EPS);
        const put = (off, kind, more) => made.push({ b: round * one + b0 + off, kind, big: false, cell: null, own: false, ...more });
        if (!here.length) {
          if (b0 < rollEnd || !mine.length || (round === rounds - 1 && b0 > line.at(-1)[0])) continue; // 連打のあいだ・旋律の休みの小節・曲の終わりの音のあとは空ける
          const id = pick(ANSWER[L]);
          for (const off of id ? beatsOf(id) : []) put(off, other(held), { cell: id });
          continue;
        }
        const offs = here.map(([b]) => Math.max(0, b - b0));
        const first = here[0];
        held = kindOf(here.at(-1));
        const phraseEnd = bar % PHRASE === PHRASE - 1;
        const last = round === rounds - 1 && first === line.at(-1);
        const long = here.length === 1 && offs[0] < EPS ? first[1] : 0; // 拍の頭からのばす音の長さ
        if (last) put(offs[0], 'don', { big: true, own: true });
        else if (L !== 'easy' && long >= 2 && (long >= 3 || phraseEnd)) {
          rollEnd = b0 + Math.min(long, from + perBar - b0) - 0.5; // 次の音の前に、半拍あける
          put(0, 'don', { end: rollEnd + round * one, big: long >= 3, own: true });
        } else if (long >= 2) put(0, kindOf(first), { big: true, own: true, cell: 'q' });
        else if (here.length === 1 && offs[0] < EPS) {
          const id = pick(SPLIT[L]);
          const cell = beatsOf(id);
          const turn = L === 'expert' && rng.next() < 0.5; // 終わりの 1 音だけ、反対の手
          const kind = kindOf(first);
          cell.forEach((off, i) => put(off, turn && i && i === cell.length - 1 ? other(kind) : kind, { cell: id, own: i === 0 }));
        } else {
          const id = cellAt(offs);
          here.forEach((x, i) => put(offs[i], kindOf(x), { cell: id, own: true }));
        }
      }
    }
  }

  // 詰まりすぎる音を抜く：足した音 → 旋律の音 の順。やさしいは拍の頭だけ
  const keep = [];
  const room = (x) => keep.every((y) => Math.abs(at(y.b) - at(x.b)) >= gap - 1e-6 && !(y.end != null && x.b > y.b && x.b < y.end + 0.25));
  const onBeat = (x) => Math.abs(x.b - Math.round(x.b)) < 0.1; // 人が弾いた MIDI は、拍の頭から少しずれている
  for (const own of [true, false]) {
    for (const x of made) if (x.own === own && (L !== 'easy' || onBeat(x)) && room(x)) keep.push(x);
  }
  // 抜いたところのある型は、型の成績に数えない
  const size = new Map();
  for (const x of keep) {
    const k = Math.floor(x.b + EPS);
    size.set(k, (size.get(k) ?? 0) + 1);
  }
  keep.sort((a, b) => a.b - b.b);
  const notes = keep.map(({ b, kind, big, cell, end }, i) => ({
    i, b, s: at(b), kind, big,
    cell: cell && size.get(Math.floor(b + EPS)) === beatsOf(cell).length ? cell : null,
    ...(end != null && { end: at(end) }),
  }));

  const total = one * rounds;
  const music = [];
  for (let round = 0; round < rounds; round++) {
    song.parts.forEach((p, k) => {
      const main = k === (song.parts[part] ? part : song.main);
      for (const [b, d, m] of p.notes) {
        const s = at(round * one + b);
        music.push({ midi: [m], s, d: Math.max(0.1, sec(b + d) - sec(b)), main });
      }
    });
  }
  music.sort((a, b) => a.s - b.s);
  const every = (n) => Array.from({ length: Math.floor(total / n + EPS) }, (_, i) => at(i * n));
  return { notes, bars: every(perBar), beats: every(1), perBar, rounds, length: rounds * sec(one), bpm: song.tempos[0]?.[1] ?? 120, music };
}
