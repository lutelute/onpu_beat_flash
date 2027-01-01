// 太鼓の譜面の「曲の感じ」の表：合いの手・音の分け方・ドンとカッの並び・大きい音の置き方。組み立ては drumChart.js
//
//   beat   小節の中の拍ごとの手（D = ドン、k = カッ）。beat3 は 1 小節 3 拍のとき
//   split  旋律の音が拍の頭に 1 つのとき、盛り上がるにつれて進む型の道すじ（前の型に音を足していく）と出やすさ
//   answer 旋律がのばしている拍に入れる合いの手の道すじ
//   order  音を足す順（小節の中の拍）
//   big    head = heat 0〜3 で、何小節ごとに頭を大きくするか（0 は置かない）、long = この拍数より長い音を大きくする
//   close  盛り上がらない区切りの終わりを「ドドンガ ドン」で締める
//   roll   区切りの途中でも連打にする長さ（拍）
//   much   1 秒あたりの音の数の目安に掛ける
//   run    同じ手が続いてよい数
const S_ESS = ['e2', 'ess', 's4'];
const S_SSE = ['e2', 'sse', 's4'];
export const FEEL_KIT = {
  march: {
    beat: 'DkDk', beat3: 'Dkk', split: [[S_ESS, 1], [S_SSE, 3]], answer: [[['q', ...S_SSE], 1]],
    order: [2, 3, 1, 0], big: { head: [0, 0, 4, 2], long: 3 }, close: true, roll: 4, much: 1, run: 4,
  },
  hop: {
    beat: 'DkDk', beat3: 'Dkk', split: [[['eds', 's4'], 1]], answer: [[['q', 'eds', 's4'], 1]],
    order: [0, 2, 1, 3], big: { head: [0, 0, 4, 2], long: 3 }, close: false, roll: 4, much: 1, run: 4,
  },
  waltz: {
    beat: 'DkkD', beat3: 'Dkk', split: [[S_ESS, 3], [S_SSE, 1]], answer: [[['q', ...S_ESS], 1]],
    order: [1, 2, 0, 3], big: { head: [0, 0, 4, 2], long: 3 }, close: false, roll: 4, much: 1, run: 4,
  },
  sway: {
    beat: 'DkDk', beat3: 'Dkk', split: [[S_ESS, 1]], answer: [[['q', ...S_ESS], 1]],
    order: [1, 0, 2, 3], big: { head: [0, 4, 2, 2], long: 3 }, close: false, roll: 4, much: 1, run: 4,
  },
  slow: {
    beat: 'DkDk', beat3: 'Dkk', split: [[S_ESS, 1], [S_SSE, 1]], answer: [[['q', ...S_ESS], 1]],
    order: [3, 2, 1, 0], big: { head: [0, 0, 4, 4], long: 3 }, close: false, roll: 3, much: 0.75, run: 4,
  },
  matsuri: {
    beat: 'DkDk', beat3: 'DDk', split: [[['ess', 's4'], 3], [['sse', 's4'], 3], [['ses', 's4'], 2]],
    answer: [[['q', 'ess', 's4'], 2], [['q', 'sse', 's4'], 3]],
    order: [0, 2, 3, 1], big: { head: [0, 4, 2, 2], long: 3 }, close: true, roll: 4, much: 1, run: 4,
  },
  dance: {
    beat: 'DkDk', beat3: 'Dkk', split: [[['ess', 's4'], 1]], answer: [[['q', 'ess', 's4'], 1]],
    order: [0, 2, 1, 3], big: { head: [0, 0, 4, 2], long: 3 }, close: false, roll: 4, much: 1, run: 4,
  },
  grand: {
    beat: 'DDkD', beat3: 'DkD', split: [[S_SSE, 2], [S_ESS, 1]], answer: [[['q', ...S_SSE], 1]],
    order: [3, 1, 2, 0], big: { head: [1, 1, 1, 1], long: 2 }, close: false, roll: 4, much: 0.9, run: 8,
  },
  latin: {
    // 1 拍めは「タッカ」、2 拍めは「タタ」。のばすところは頭を抜く
    beat: 'DkDk', beat3: 'Dkk', split: [[['eds', 's4'], 2], [['ses', 's4'], 1]], back: [[S_ESS, 1]], answer: [[['re'], 2], [['q', 'eds', 's4'], 1]],
    order: [0, 1, 2, 3], big: { head: [0, 0, 4, 2], long: 3 }, close: false, roll: 4, much: 1, run: 4,
  },
  flow: {
    beat: 'DkDk', beat3: 'Dkk', split: [[S_ESS, 1], [S_SSE, 1]], answer: [[['q', ...S_ESS], 1]],
    order: [1, 3, 0, 2], big: { head: [0, 0, 4, 4], long: 3 }, close: false, roll: 4, much: 1, run: 3,
  },
};
/** 1 拍が 3 つに分かれる曲は、どの感じでもこの道すじ */
export const TRI_SPLIT = [[['t21', 't3', 's6'], 1]];
export const TRI_ANSWER = [[['q', 't21', 't3', 's6'], 3], [['tr1', 't3'], 1]];

// 型の中の手。s = 拍の頭と同じ、o = 反対
const HANDS = {
  q: 's', e2: 'ss', re: 'o', eds: 'so', ess: 'soo', sse: 'sso', ses: 'sos', s4: 'ssoo', t21: 'so', t3: 'sso', t12: 'so', tr1: 'oo', s6: 'ssooso', tss: 'ssoo',
};
const FEEL_HANDS = {
  hop: { s4: 'soso', e2: 'so' },
  waltz: { ess: 'sss' },
  matsuri: { ess: 'sso', e2: 'so', s4: 'ssso' },
  dance: { s4: 'soso', e2: 'so' },
  grand: { ess: 'sss', s4: 'ssss' },
  latin: { e2: 'os', s4: 'soso' },
  flow: { e2: 'so', ess: 'sos', sse: 'sos', s4: 'soso', t3: 'sos', s6: 'sososo' },
};
/** 型の i 番めの音が、拍の頭と同じ手か */
export const sameHand = (feel, cell, i) => (FEEL_HANDS[feel]?.[cell] ?? HANDS[cell] ?? 'soso')[i] !== 'o';

const BUILTIN = { butterfly: 'march', london: 'hop', jingle: 'dance', minuet: 'waltz', nacht: 'grand', twinkle: 'march', mary: 'hop', frog: 'march', joy: 'grand' };

/** 曲の感じ。曲集の曲は書いてあるもの、はじめからの曲は表、読み込んだ曲は拍子・速さ・音の細かさから */
export function feelOf(song) {
  if (FEEL_KIT[song.feel]) return song.feel;
  if (!song.own && BUILTIN[song.id]) return BUILTIN[song.id];
  if (song.bar === 3) return 'waltz';
  const notes = song.parts[song.main ?? 0]?.notes ?? [];
  const bpm = song.tempos?.[0]?.[1] ?? 120;
  const at = (x, lo, hi) => { const o = (x[0] + 0.02) % 1; return o > lo && o < hi; };
  const share = (lo, hi) => notes.filter((x) => at(x, lo, hi)).length / Math.max(1, notes.length);
  const last = share(0.72, 0.82);
  const first = share(0.22, 0.3);
  if (last > 0.15 && first < last / 3) return 'hop';
  if (bpm < 80) return 'slow';
  if (first + last > 0.25 && bpm >= 100) return 'dance';
  return 'march';
}
