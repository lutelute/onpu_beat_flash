// 曲をさがす・しぼる・並べる（core/songShelf.js の一覧の行を使う。画面にも保存にも触らない）
import { GENRES } from './songbook.js';
import { clockOf, topLine } from './songs.js';

/** 種類の札（並び順） */
export const SHELVES = [
  ['all', 'すべて'], ['fav', 'お気に入り'], ['J', '日本の歌'], ['W', 'わらべうた'], ['K', 'こどもの歌'], ['F', '世界の歌'],
  ['X', 'クリスマス'], ['C', 'クラシック'], ['M', '行進曲と運動会'], ['own', '自分の曲'],
].map(([id, label]) => ({ id, label }));
export const SORTS = [{ id: 'pick', label: 'おすすめ' }, { id: 'stars', label: '★の少ない順' }, { id: 'yomi', label: '五十音順' }];

/** まず並べる、よく知られていて叩いて楽しい曲（種類を混ぜる） */
export const PICKS = [
  'korobeiniki', 'tengoku', 'shojoji', 'twinkle', 'turk-mozart', 'sakura', 'furudokei', 'radetzky', 'jingle', 'senro',
  'carmen', 'muramatsuri', 'toysoldier', 'alps', 'momotaro', 'unmei', 'saints', 'donguri', 'csikos', 'joy',
  'omocha', 'neko', 'tetsudo', 'mountainking', 'funiculi', 'clarinet', 'williamtell', 'furusato', 'entertainer', 'morobito', 'zuizui',
];

const SMALL = { ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ', ぢ: 'じ', づ: 'ず', を: 'お' };
const VU = { ゔぁ: 'ば', ゔぃ: 'び', ゔぇ: 'べ', ゔぉ: 'ぼ' };
/** 書き方のゆれをそろえる：全角と半角、カタカナとひらがな、ヴ、小さい字、長音・空白・記号 */
export const foldText = (s) => s.normalize('NFKC').toLowerCase()
  .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
  .replace(/ゔ[ぁぃぇぉ]/g, (c) => VU[c]).replace(/ゔ/g, 'ぶ')
  .replace(/[ぁぃぅぇぉっゃゅょゎぢづを]/g, (c) => SMALL[c])
  .replace(/[\sー〜\-・、。.,「」『』（）()！!？?]/g, '');
const ROWS = ['あかさたなはまやらわがざだばぱ', 'いきしちにひみりぎじびぴ', 'うくすつぬふむゆるぐずぶぷ', 'えけせてねへめれげぜでべぺ', 'おこそとのほもよろごぞどぼぽ'];
const LONG = ['あ', 'い', 'う', 'えい', 'おう'];
/** のばす音も無くす（こうしん・こーしん・こおしん → こしん） */
const shorten = (s) => {
  let out = '';
  for (const c of s) {
    const row = ROWS.findIndex((r) => r.includes(out.at(-1)));
    if (out && row >= 0 && LONG[row].includes(c)) continue;
    out += c;
  }
  return out;
};
// 種類のよみ（「うんどうかい」で運動会の曲が出るように）
const GENRE_WORDS = { J: '日本の歌 にほんのうた', W: 'わらべうた 民謡 みんよう', K: 'こどもの歌', F: '世界の歌 せかいのうた', X: 'クリスマス', C: 'クラシック', M: '運動会 うんどうかい', own: '' };

const indexed = new Map(); // 行の文字 → さがす文字
const textOf = (row) => {
  const key = `${row.title}|${row.yomi}|${row.by}|${row.genre}`;
  if (!indexed.has(key)) {
    const plain = `${row.title}|${row.yomi}|${row.by}|${GENRE_WORDS[row.genre] ?? ''}`.split(/[|\s]/).map(foldText).filter(Boolean);
    const whole = [row.title, row.yomi].map(foldText); // 空白をまたいで続けて打ったとき
    const all = [...plain, ...whole];
    indexed.set(key, { plain: all.join('|'), short: all.map(shorten).join('|') });
  }
  return indexed.get(key);
};
/** さがす言葉（空白で区切ると、全部に当たるもの）に当たるか */
export function matches(row, query) {
  const { plain, short } = textOf(row);
  return query.split(/\s+/).map(foldText).filter(Boolean).every((q) => plain.includes(q) || short.includes(shorten(q)));
}

const GENRE_ORDER = Object.keys(GENRES);
const nameKey = (row) => foldText(row.yomi || row.title);
/**
 * しぼって並べる
 * @param o.shelf SHELVES の id、o.sort SORTS の id、o.query さがす言葉
 * @param o.favs  お気に入りの曲の番号、o.starsOf(id) → ★ | null（まだ数えていない）
 */
export function findSongs(rows, { shelf = 'all', sort = 'pick', query = '', favs = [], starsOf = () => null } = {}) {
  const list = rows.filter((x) => (shelf === 'all' || (shelf === 'fav' ? favs.includes(x.id) : x.genre === shelf)) && matches(x, query));
  const byName = (a, b) => nameKey(a).localeCompare(nameKey(b), 'ja');
  if (sort === 'yomi') return list.sort(byName);
  if (sort === 'stars') return list.sort((a, b) => (starsOf(a.id) ?? 99) - (starsOf(b.id) ?? 99) || byName(a, b));
  const rank = (x) => {
    const i = PICKS.indexOf(x.id);
    return i >= 0 ? i : 100 + GENRE_ORDER.indexOf(x.genre); // 自分の曲（-1）は、おすすめのすぐあと
  };
  return list.map((x, i) => [x, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([x]) => x);
}

/** 試し聞き：はじめの旋律の音から sec 秒ぶん → [{ midi, t, d, vel }]（render/songPlayer.js の playTimeline に渡す） */
export function previewOf(song, sec = 8) {
  const at = clockOf(song.tempos);
  const line = topLine(song.parts[song.main].notes);
  const t0 = at(line[0][0]);
  const out = [];
  const add = (notes, vel, max) => {
    const near = [];
    for (const [b, d, m] of notes) {
      const t = at(b) - t0;
      if (t < -0.01 || t >= sec) continue;
      while (near.length && near[0] < t - 0.03) near.shift();
      if (near.length >= max) continue; // 音の多い MIDI でも詰まらないように
      near.push(t);
      out.push({ midi: [m], t: Math.max(0, t), d: Math.min(at(b + d) - at(b), sec - t), vel });
    }
  };
  add(line, 0.66, 1);
  song.parts.forEach((p, i) => { if (i !== song.main) add([...p.notes].sort((a, b) => a[0] - b[0]), 0.3, 3); });
  return out.sort((a, b) => a.t - b.t);
}
