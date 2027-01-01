// 曲（オトバトルの「曲」）：はじめから入っている曲と、読み込んだ MIDI ファイルを同じ形にし、
// 敵の並び（いつ・どの音を出すか）と伴奏に直す。画面にも音にも保存にも触らない
//
// 曲 = { id, title, note, parts: [{ name, notes: [[拍, 長さ, 高さ], …] }], main: 主旋律の番号, tempos: [[拍, テンポ], …], fifths, bar: 1 小節の拍, own, barAt?: 小節の頭の拍（長さの変わる曲だけ）, up?: 弱起の拍 }
// 読み込んだ曲は、太鼓ビートの編曲（core/arrange.js）のために、パートの楽器の番号 prog と、打楽器 drums: [[拍, 番号, 強さ], …] も持つ（あれば）
// はじめから入っている曲は、作者の権利が切れた（または民謡の）旋律だけ。歌詞は使わない
import { songScore, parseScore } from './melodies.js';
import { guessFifths, spellMidi, staffQuestion } from './scales.js';
import { CLEFS, RANGES } from './music.js';

export const MAX_PART_NOTES = 2000; // 1 パートの音符の上限（もとのオトバトルと同じ）
const MAX_PARTS = 24;
const MAX_TOTAL = 9000;
const MAX_DRUMS = 4000;

// 伴奏は和音の名前だけを書く（1 小節を同じ長さに割る）。C・F・G … は長三和音、m が付けば短三和音、7 は属七
const EXTRA = {
  butterfly: {
    label: 'ちょうちょう', note: 'ドイツの古い歌', fifths: 0, bpm: 108,
    score: 'G4 E4 E4:2 | F4 D4 D4:2 | C4 D4 E4 F4 | G4 G4 G4:2 | G4 E4 E4 E4 | F4 D4 D4 D4 | C4 E4 G4 G4 | E4 E4 E4:2 | D4 D4 D4 D4 | D4 E4 F4:2 | E4 E4 E4 E4 | E4 F4 G4:2 | G4 E4 E4 E4 | F4 D4 D4 D4 | C4 E4 G4 G4 | E4 E4 E4:2',
    chords: 'C C | G7 G7 | C F | C C | C C | G7 G7 | C G7 | C C | G7 G7 | G7 G7 | C C | C C | C C | G7 G7 | C G7 | C C',
  },
  london: {
    label: 'ロンドン橋', note: 'イギリスの古い歌', fifths: 0, bpm: 116,
    score: 'G4:1.5 A4:0.5 G4 F4 | E4 F4 G4:2 | D4 E4 F4:2 | E4 F4 G4:2 | G4:1.5 A4:0.5 G4 F4 | E4 F4 G4:2 | D4:2 G4:2 | E4 C4:3',
    chords: 'C C | C C | G7 G7 | C C | C C | C C | G7 G7 | C C',
  },
  jingle: {
    label: 'ジングルベル', note: 'ピアポント（1857年）', fifths: 0, bpm: 120,
    score: 'E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:0.5 | E4:4 | F4 F4 F4:1.5 F4:0.5 | F4 E4 E4 E4:0.5 E4:0.5 | E4 D4 D4 E4 | D4:2 G4:2 | E4 E4 E4:2 | E4 E4 E4:2 | E4 G4 C4:1.5 D4:0.5 | E4:4 | F4 F4 F4:1.5 F4:0.5 | F4 E4 E4 E4:0.5 E4:0.5 | G4 G4 F4 D4 | C4:4',
    chords: 'C C | C C | C C | C C | F F | C C | D7 D7 | G7 G7 | C C | C C | C C | C C | F F | C C | G7 G7 | C C',
  },
  minuet: {
    label: 'メヌエット ト長調', note: 'ペツォールト（バッハの音楽帳から）', fifths: 1, bpm: 112,
    score: 'D5 G4:0.5 A4:0.5 B4:0.5 C5:0.5 | D5 G4 G4 | E5 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 | G5 G4 G4 | C5 D5:0.5 C5:0.5 B4:0.5 A4:0.5 | B4 C5:0.5 B4:0.5 A4:0.5 G4:0.5 | F#4 G4:0.5 A4:0.5 B4:0.5 G4:0.5 | A4:3 | D5 G4:0.5 A4:0.5 B4:0.5 C5:0.5 | D5 G4 G4 | E5 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 | G5 G4 G4 | C5 D5:0.5 C5:0.5 B4:0.5 A4:0.5 | B4 C5:0.5 B4:0.5 A4:0.5 G4:0.5 | A4 B4:0.5 A4:0.5 G4:0.5 F#4:0.5 | G4:3',
    chords: 'G | G | C | G | Am | G | D7 | D7 | G | G | C | G | Am | G | D7 | G',
  },
  nacht: {
    label: 'アイネ・クライネ・ナハトムジーク', note: 'モーツァルト K.525 第1楽章のはじめ', fifths: 1, bpm: 126,
    score: 'G4 r:0.5 D4:0.5 G4 r:0.5 D4:0.5 | G4:0.5 D4:0.5 G4:0.5 B4:0.5 D5 r | C5 r:0.5 A4:0.5 C5 r:0.5 A4:0.5 | C5:0.5 A4:0.5 F#4:0.5 A4:0.5 D4 r | G4 r:0.5 D4:0.5 G4 r:0.5 D4:0.5 | G4:0.5 D4:0.5 G4:0.5 B4:0.5 D5 r | C5 r:0.5 A4:0.5 C5 r:0.5 A4:0.5 | C5:0.5 A4:0.5 F#4:0.5 A4:0.5 D4 r',
    chords: 'G G | G G | D7 D7 | D7 D7 | G G | G G | D7 D7 | D7 D7',
  },
};
// 「なぞって採点」と同じ旋律に、伴奏の和音を付けたもの
const SHARED = {
  twinkle: { bpm: 104, chords: 'C C | F C | F C | G7 C | C F | C G7 | C F | C G7 | C C | F C | F C | G7 C' },
  mary: { bpm: 112, chords: 'C C | C C | G7 G7 | C C | C C | C C | G7 G7 | C C' },
  frog: { bpm: 112, chords: 'C C | G7 C | C F | G7 C | C C | C C | C F | G7 C' },
  joy: { bpm: 112, chords: 'C G7 | C G7 | C C | C G7 | C G7 | C G7 | C C | G7 C' },
};

const ROOT = { C: 48, D: 50, E: 52, F: 53, G: 43, A: 45, B: 47 };
/** 和音の並び → 伴奏の音符（低い根音を拍の頭に、和音をそのあとに） */
function accompany(chords, barBeats) {
  const out = [];
  let bar = 0;
  for (const cell of chords.split('|')) {
    const names = cell.trim().split(/\s+/);
    const len = barBeats / names.length;
    names.forEach((name, i) => {
      const m = /^([A-G])(m?)(7?)$/.exec(name);
      if (!m) throw new Error(`和音が読めません: ${name}`);
      const root = ROOT[m[1]];
      const t = bar * barBeats + i * len;
      out.push([t, 0.9, root]);
      const tones = [m[2] ? 3 : 4, 7, ...(m[3] ? [10] : [])].map((x) => root + x + (root < 48 ? 12 : 0));
      for (let b = 1; b < len; b++) for (const x of tones) out.push([t + b, 0.7, x]);
    });
    bar++;
  }
  return out;
}

function builtin(id, label, note, score, chords, bpm, fifths) {
  const melody = [];
  let t = 0;
  for (const x of parseScore(score)) {
    if (x.midi != null) melody.push([t, x.beats, x.midi]);
    t += x.beats;
  }
  const bars = score.split('|').length;
  return {
    id, title: label, note, own: false, main: 0, fifths, tempos: [[0, bpm]], bar: t / bars,
    parts: [{ name: '旋律', notes: melody }, { name: '伴奏', notes: accompany(chords, t / bars) }],
  };
}

export const SONGS = [
  ...Object.entries(SHARED).map(([id, x]) => {
    const s = songScore(id);
    return builtin(id, s.label, s.note, s.score, x.chords, x.bpm, 0);
  }),
  ...Object.entries(EXTRA).map(([id, x]) => builtin(id, x.label, x.note, x.score, x.chords, x.bpm, x.fifths)),
];

const round = (x) => Math.round(x * 1000) / 1000;
/** 中身から決まる短い番号（同じファイルをもう一度読んでも、同じ曲として扱う） */
function hash(str) {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < str.length; i++) {
    a = Math.imul(a ^ str.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b + str.charCodeAt(i), 0x5bd1e995) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/** 主旋律らしさ：名前・高さ・音の多さ・重なりの少なさ */
function melodyScore(p) {
  const n = p.notes.length;
  if (n < 8) return -100 + n;
  let overlap = 0;
  for (let i = 1; i < n; i++) if (p.notes[i][0] - p.notes[i - 1][0] < 0.05) overlap++;
  const mean = p.notes.reduce((s, x) => s + x[2], 0) / n;
  const named = /melod|vocal|voice|lead|solo|sing|メロ|旋律|主|歌|唄/i.test(p.name) ? 30 : /bass|ベース|drum|pad|chord|コード|伴奏/i.test(p.name) ? -20 : 0;
  return named + (mean - 60) * 0.7 + Math.min(12, n / 20) - (overlap / n) * 25;
}

/** 拍子 → 1 小節の拍（四分音符で数える。6/8 なら 3）。3/8・7/8 のような半端なものは 2 小節ぶん。分からないときは 4 */
function barOf(meter) {
  const one = meter ? (meter.num * 4) / meter.den : 4;
  const bar = Number.isInteger(one) ? one : one * 2;
  return bar >= 2 && bar <= 8 && Number.isInteger(bar) ? bar : 4;
}

const MAX_BARS = 5000;
/**
 * 頭の空白をどれだけ詰めるか（shift）と、小節の頭の拍の並び（barAt）
 * はじめの小節が短い（弱起・小節の途中から始まる）か、途中で小節の長さが変わるときだけ barAt を返す
 * @param lines 小節の頭と終わりの拍（楽譜のファイルだけ。MIDI には無いので、拍子で区切る）
 */
function barLines(lines, bar, start, end) {
  const from = Math.floor(start);
  const next = lines?.find((x) => x > from + 1e-3) ?? (Math.floor(from / bar) + 1) * bar;
  const lead = Math.ceil(next - from - 1e-3); // 半拍の弱起などは、前に休みを足して、拍にそろえる
  const shift = next - lead;
  // 拍の途中の線（くり返しの中の、半拍の弱起など）は数えない。それで合わなくなる楽譜は、拍子で区切る
  let at = lines ? [0, ...lines.map((x) => x - shift).filter((x) => x > 1e-3 && Math.abs(x - Math.round(x)) < 1e-3).map(Math.round)] : null;
  if (!at || at.some((x, i) => i && x - at[i - 1] > Math.max(8, bar))) at = [0, lead];
  while (at.at(-1) < end - shift - 1e-3 && at.length < MAX_BARS) at.push(at.at(-1) + bar);
  return { shift, ...(at.some((x, i) => i && x - at[i - 1] !== bar) && { barAt: at, up: lead < bar ? lead : 0 }) };
}

/** 読んだ MIDI（core/midiFile.js の parseMidi）か楽譜（core/musicXml.js）→ 曲。弾ける音符が無ければ Error */
export function songFromMidi(midi, fileName = '') {
  const parts = [];
  const programs = [];
  let total = 0;
  for (const tr of midi.tracks) {
    if (tr.channel === 9 || !tr.notes.length || parts.length >= MAX_PARTS) continue; // 9 = 打楽器
    const notes = tr.notes.slice(0, Math.min(MAX_PART_NOTES, MAX_TOTAL - total)).map((x) => [round(x.t), round(x.d), x.midi]);
    if (!notes.length) continue;
    total += notes.length;
    parts.push({ name: tr.name || `パート ${parts.length + 1}`, notes });
    programs.push(tr.program);
  }
  if (!parts.length) throw new Error(`弾ける音符が入っていない${midi.score ? '楽譜' : ' MIDI ファイル'}です`);
  // 曲の頭の空白を詰める。小節線の場所は変えない
  const bar = barOf(midi.meter);
  const start = Math.min(...parts.map((p) => p.notes[0][0]));
  const end = parts.reduce((m, p) => p.notes.reduce((a, [b, d]) => Math.max(a, b + d), m), 0);
  const { shift, ...lines } = barLines(midi.bars, bar, start, end);
  if (shift) for (const p of parts) for (const x of p.notes) x[0] = round(x[0] - shift);
  const before = midi.tempos.filter((x) => x.t <= shift).at(-1) ?? midi.tempos[0];
  const tempos = [[0, round(before.bpm)], ...midi.tempos.filter((x) => x.t > shift).slice(0, 500).map((x) => [round(x.t - shift), round(x.bpm)])];
  const weights = new Array(12).fill(0);
  for (const p of parts) for (const [, d, m] of p.notes) weights[m % 12] += Math.min(4, d);
  const f = midi.key?.fifths;
  let main = 0;
  parts.forEach((p, i) => { if (melodyScore(p) > melodyScore(parts[main])) main = i; });
  // MIDI の中の名前は、作ったソフトの名前などのことが多いのでファイル名を先に。楽譜は、書いてある題を先に
  const named = fileName.replace(/\.(midi?|kar|rmi|musicxml|xml|mxl)$/i, '');
  const title = ((midi.score ? midi.title || named : named || midi.title) || '読み込んだ曲').slice(0, 60);
  // 番号は、いままでどおり名前と音符だけから決める（楽器と打楽器を入れると、前に読み込んだ曲の自己ベストとつながらなくなる）
  const id = `my-${hash(JSON.stringify(parts))}`;
  parts.forEach((p, i) => { if (programs[i] != null) p.prog = programs[i]; });
  const drums = midi.tracks.filter((tr) => tr.channel === 9).flatMap((tr) => tr.notes)
    .filter((x) => x.t >= shift - 1e-3 && x.t < end).map((x) => [round(Math.max(0, x.t - shift)), x.midi, x.vel])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, MAX_DRUMS);
  return {
    ...(drums.length && { drums }), id, title, note: '読み込んだ曲', own: true, main, tempos, parts, bar, ...lines,
    fifths: f != null && Math.abs(f) <= 6 && f !== 0 ? f : guessFifths(weights), // 調号 0 は「書いていない」ことが多いので当て直す
  };
}

/** 保存してあった曲の形を確かめる。使えなければ null */
export function checkSong(s) {
  const num = Number.isFinite;
  if (!s || typeof s !== 'object' || typeof s.id !== 'string' || typeof s.title !== 'string' || !Array.isArray(s.parts) || !s.parts.length) return null;
  const parts = s.parts
    .filter((p) => p && typeof p.name === 'string' && Array.isArray(p.notes))
    .map((p) => ({
      name: p.name, notes: p.notes.filter((x) => Array.isArray(x) && x.length === 3 && x.every(num) && x[0] >= 0 && x[1] > 0 && x[2] >= 0 && x[2] <= 127),
      ...(Number.isInteger(p.prog) && p.prog >= 0 && p.prog <= 127 && { prog: p.prog }),
    }));
  const drums = (Array.isArray(s.drums) ? s.drums : []).filter((x) => Array.isArray(x) && x.length === 3 && x.every(num) && x[0] >= 0 && x[2] > 0 && x[2] <= 127).slice(0, MAX_DRUMS);
  if (parts.length !== s.parts.length || parts.some((p) => !p.notes.length)) return null;
  const tempos = (Array.isArray(s.tempos) ? s.tempos : []).filter((x) => Array.isArray(x) && num(x[0]) && num(x[1]) && x[1] >= 10);
  const end = parts.reduce((m, p) => p.notes.reduce((a, [b, d]) => Math.max(a, b + d), m), 0);
  const lines = Array.isArray(s.barAt) && s.barAt.length > 1 && s.barAt[0] === 0 && s.barAt.at(-1) >= end - 0.01
    && s.barAt.every((x, i) => Number.isInteger(x) && (!i || (x > s.barAt[i - 1] && x - s.barAt[i - 1] <= 32)));
  return {
    id: s.id, title: s.title, note: '読み込んだ曲', own: true, parts,
    main: Number.isInteger(s.main) && parts[s.main] ? s.main : 0,
    tempos: tempos.length ? tempos : [[0, 120]],
    fifths: Number.isInteger(s.fifths) && Math.abs(s.fifths) <= 6 ? s.fifths : 0,
    bar: Number.isInteger(s.bar) && s.bar >= 2 && s.bar <= 8 ? s.bar : 4, // 2.8 までに読み込んだ曲には無い
    ...(drums.length && { drums }),
    ...(lines && { barAt: s.barAt, up: Number.isInteger(s.up) && s.up >= 0 && s.up <= s.barAt[1] ? s.up : 0 }),
  };
}

/** 拍 → 秒 */
export function clockOf(tempos) {
  const list = tempos.length && tempos[0][0] <= 0 ? tempos : [[0, 120], ...tempos];
  const at = [];
  let sec = 0;
  list.forEach(([b, bpm], i) => {
    if (i) sec += ((b - list[i - 1][0]) * 60) / list[i - 1][1];
    at.push([b, sec, 60 / bpm]);
  });
  return (beat) => {
    let i = at.length - 1;
    while (i > 0 && at[i][0] > beat) i--;
    return at[i][1] + (beat - at[i][0]) * at[i][2];
  };
}

/** 主旋律だけにする：同時に鳴る音は、いちばん高いものを残す */
export function topLine(notes) {
  const out = [];
  for (const x of notes.slice().sort((a, b) => a[0] - b[0] || b[2] - a[2])) {
    if (out.length && x[0] - out.at(-1)[0] < 0.06) continue;
    out.push(x);
  }
  return out;
}

export const DENSITY = {
  easy: { label: 'ゆったり', gap: 1.5 },
  normal: { label: 'ふつう', gap: 0.85 },
  full: { label: '全部の音', gap: 0.15 },
};
export const SONG_LENGTH = { n32: { label: '32音', n: 32 }, n64: { label: '64音', n: 64 }, all: { label: '最後まで', n: Infinity } };

/**
 * 曲 → 敵の並び。間隔が詰まりすぎるところは音符を間引き、間引いた音とほかのパートは「おまけの音」（tail）にする。
 * 敵を倒すと、その音と、次の敵の音までのおまけが鳴るので、順に倒していくと曲になる
 * @param o.part     主旋律のパート（番号。範囲の外なら song.main）
 * @param o.density  DENSITY の id
 * @param o.length   SONG_LENGTH の id
 * @param o.rate     速さ（大きいほど速い）
 * @returns {{ notes: Array<{ i, t, d, midi, tail: Array<{ midi: number[], t: number, d: number }> }>, bpm: number, finale: number[], fifths: number }}
 *   t・d は秒。finale はボス（曲の終わり）のフレーズの長さの並び。notes の最後の sum(finale) 個がボスのぶん
 */
export function planSong(song, { part, density = 'normal', length = 'n64', rate = 1 } = {}) {
  const main = song.parts[part] ? part : song.main;
  const sec = clockOf(song.tempos);
  const at = (b) => sec(b) / rate;
  const gap = (DENSITY[density] ?? DENSITY.normal).gap - 0.02;
  const max = (SONG_LENGTH[length] ?? SONG_LENGTH.n64).n;
  const line = topLine(song.parts[main].notes);
  const kept = [];
  let end = Infinity; // ここから先の伴奏は使わない
  for (const [b, d, midi] of line) {
    const t = at(b);
    if (kept.length && t - kept.at(-1).t < gap) continue;
    if (kept.length >= max) {
      end = t;
      break;
    }
    kept.push({ i: kept.length, t, d: Math.min(3, Math.max(0.2, at(b + d) - t)), midi, tail: [] });
  }
  // おまけの音：残した音のほかの全部を、直前の残した音に付ける（1 つの敵に 14 音まで、同時に 4 音まで）
  const used = new Set(kept.map((x) => x.t));
  const rest = song.parts.flatMap((p, k) => p.notes.map(([b, d, midi]) => ({ t: at(b), d: Math.min(2, Math.max(0.12, at(b + d) - at(b))), midi, main: k === main })))
    .filter((x) => x.t < end && !(x.main && used.has(x.t) && kept.some((n) => n.t === x.t && n.midi === x.midi)))
    .sort((a, b) => a.t - b.t);
  let k = 0;
  for (const x of rest) {
    while (k + 1 < kept.length && kept[k + 1].t <= x.t + 0.01) k++;
    const n = kept[k];
    if (!n || x.t < n.t - 0.01) continue; // 最初の音より前の前奏は使わない
    const dt = Math.max(0, x.t - n.t);
    if (dt > 6 || n.tail.length >= 14 || n.tail.filter((y) => Math.abs(y.t - dt) < 0.03).length >= 4) continue;
    n.tail.push({ midi: [x.midi], t: dt, d: x.d });
  }
  const t0 = kept[0]?.t ?? 0;
  for (const n of kept) n.t -= t0;
  // 曲の終わりは「フィナーレ」：最後の音をボスのフレーズにする（短い曲では無し）
  const finale = kept.length >= 36 ? [4, 4, 4] : kept.length >= 16 ? [4, 4] : [];
  return { notes: kept, bpm: (song.tempos[0]?.[1] ?? 120) * rate, finale, fifths: song.fifths };
}

/**
 * 曲の音を、選んだ音部記号の五線に置く。曲ぜんたいを同じだけオクターブで動かし、それでもはみ出す音だけを 1 オクターブずつ寄せる
 * @returns {(note, clef) => 問題}
 */
export function songQuestions(plan, { range = 'ledger1', signature = false, answer = 'name' }) {
  const R = RANGES[range];
  const shifts = new Map();
  const shiftOf = (clef) => {
    if (!shifts.has(clef)) {
      let best = 0;
      let bestOut = Infinity;
      for (const s of [0, -1, 1, -2, 2, -3, 3]) {
        const out = plan.notes.filter((n) => {
          const pos = spellMidi(n.midi, plan.fifths).step + 7 * s - CLEFS[clef].bottom;
          return pos < R.lo || pos > R.hi;
        }).length;
        if (out < bestOut) [best, bestOut] = [s, out]; // 同じなら、もとの高さに近いほう
      }
      shifts.set(clef, best);
    }
    return shifts.get(clef);
  };
  return (n, clef) => {
    const { step: s0, acc } = spellMidi(n.midi, plan.fifths);
    let step = s0 + 7 * shiftOf(clef);
    while (step - CLEFS[clef].bottom < R.lo) step += 7;
    while (step - CLEFS[clef].bottom > R.hi) step -= 7;
    const q = staffQuestion({
      clef, step, acc, fifths: plan.fifths, signature, answer, frame: { lo: R.lo, hi: R.hi },
      // 音名で答えるときは曲のもとの高さで鳴らす。高さまで答えるときは、書いてある高さで
      sound: answer === 'piano' ? undefined : [{ midi: [n.midi], t: 0, d: Math.max(0.35, n.d) }],
    });
    return Object.assign(q, { song: n });
  };
}
