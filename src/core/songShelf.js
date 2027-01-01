// 曲の棚：はじめから入っている曲（core/songs.js）・曲集（data/songbook.js）・読み込んだ曲を、1 つの一覧にする。画面にも保存にも触らない
// 一覧の 1 行 = { id, title, by, yomi, genre: GENRES の記号 | 'own', own }。曲の形（bookSong）にするのは、要るときだけ
import { SONGS } from './songs.js';
import { bookSong } from './songbook.js';

// はじめから入っている曲の、よみと種類
const BUILTIN = {
  twinkle: ['きらきらぼし', 'K'], mary: ['めりーさんのひつじ', 'K'], frog: ['かえるのがっしょう', 'K'], joy: ['よろこびのうた', 'C'],
  butterfly: ['ちょうちょう', 'K'], london: ['ろんどんばし', 'K'], jingle: ['じんぐるべる', 'X'], minuet: ['めぬえっととちょうちょう', 'C'],
  nacht: ['あいねくらいねなはとむじーく', 'C'],
};

/**
 * @param book 曲集の行（BOOK）
 * @param mine () => 読み込んだ曲（MIDI・楽譜）
 * @param audio 読み込んだ曲（音源）：{ rows() → [{ id, title, by }], song(番号) → 曲 | undefined }
 */
export function makeShelf(book, mine = () => [], audio = { rows: () => [], song: () => undefined }) {
  const made = new Map(SONGS.map((s) => [s.id, s]));
  const raw = new Map(book.map((x) => [x.id, x]));
  const fixed = [
    ...SONGS.map((s) => ({ id: s.id, title: s.title, by: s.note, yomi: BUILTIN[s.id]?.[0] ?? '', genre: BUILTIN[s.id]?.[1] ?? 'F', own: false })),
    ...book.map((x) => ({ id: x.id, title: x.title, by: x.by, yomi: x.yomi, genre: x.genre, own: false })),
  ];
  const own = (id) => mine().find((s) => s.id === id) ?? audio.song(id);
  return {
    /** 一覧（読み込んだ曲が先） */
    list: () => [...audio.rows().map((s) => ({ ...s, yomi: '', genre: 'own', own: true })), ...mine().map((s) => ({ id: s.id, title: s.title, by: s.note, yomi: '', genre: 'own', own: true })), ...fixed],
    has: (id) => made.has(id) || raw.has(id) || !!own(id),
    /** 番号から曲を。無ければ（消した・ほかの端末の曲など）はじめの曲 */
    song(id) {
      if (!made.has(id) && raw.has(id)) made.set(id, bookSong(raw.get(id))); // 同じ曲は同じもの（★の計算を覚えておけるように）
      return made.get(id) ?? own(id) ?? SONGS[0];
    },
  };
}
