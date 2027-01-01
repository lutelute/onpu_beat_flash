// 太鼓ビートのレーンの寸法と、流れる速さ・口で言うリズム（画面に触らない計算だけ。描くのは render/drumLane.js）
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const BIG = 1.45; // 大きい音の倍率

const APART = 1.08; // となりの音の中心を、手前の音の半径のこの倍より離す
const needOf = (gaps) => gaps.reduce((m, { gap, big }) => Math.max(m, ((big ? BIG : 1) * APART) / gap), 0);

/**
 * レーンの置き方。上から：提灯のゲージ → 判定の字とコンボ → 音の流れる帯 → 口で言うリズム → お客さん（core/drumStage.js）
 * 音の細かい曲では、1 秒ほど先まで見えるように、音を少し小さくする
 */
export function laneLayout(w, h, gaps = []) {
  const full = clamp(Math.min(w * 0.06, h * 0.125), 15, 36);
  const r = clamp((w * 0.8) / Math.max(1e-6, needOf(gaps)), Math.min(full, 14), full);
  const gauge = { x: 12, y: h < 220 ? 4 : 8, w: w - 24, h: clamp(h * 0.125, 18, 46) };
  const line = clamp(h * 0.12, 20, 40); // 判定の字の行の高さ
  const word = clamp(r * 0.72, 12, 20);
  const band = 2 * r * BIG + 12;
  const top = gauge.y + gauge.h + 4 + line;
  // 下の空きはお客さんに。広く空くときだけ、帯を少し下げる
  const spare = h - top - band - word - 12;
  const y = top + band / 2 + Math.max(0, spare - 128) * 0.5;
  return { w, h, r, gauge, line, word, band, y, hitX: Math.max(w * 0.18, r * BIG + 12) };
}

/**
 * 1 秒（曲のもとの速さ）の幅。2〜3 小節ぶんが見える速さを土台に、となりの音の中心が音の半径より離れるまで上げる
 * @param gaps となりの音との間隔 [{ gap: 秒, big: 手前の音が大きいか }]
 */
export function flowSpeed({ w, hitX, r }, barSec, gaps) {
  const bars = clamp(1.8 + ((w - 390) / 700) * 1.2, 1.8, 3);
  return Math.max((w - hitX) / (bars * barSec), r * needOf(gaps));
}

export const gapsOf = (notes) => notes.slice(1).map((n, i) => ({ gap: n.s - notes[i].s, big: notes[i].big }));

/** 口で言うリズム：次の音まで 0.9 拍以上あれば長い言い方（ドン・カッ）、短ければ（ド・カ） */
export function wordOf(note, next) {
  if (note.end != null) return 'ドロロロ…';
  const long = !next || next.b - note.b >= 0.9 - 1e-6;
  if (note.kind === 'don') return long ? 'ドン' : 'ド';
  return long ? 'カッ' : 'カ';
}
export const withWords = (notes) => notes.map((n, i) => ({ ...n, word: wordOf(n, notes[i + 1]) }));
