// 曲の棚：はじめから入っている曲（core/songs.js）・曲集（data/songbook.js）・読み込んだ曲を、1 つの一覧にする。画面にも保存にも触らない
// 一覧の 1 行 = { id, title, by, yomi, genre: GENRES の記号 | 'own', own, full?: 全パートの曲の種類 }。曲の形（bookSong）にするのは、要るときだけ
import { SONGS } from './songs.js';
import { bookSong } from './songbook.js';
import { fullOf, scoreSong } from './scoreSong.js';
import { stars } from './drumChart.js';

// はじめから入っている曲の、よみと種類
const BUILTIN = {
  twinkle: ['きらきらぼし', 'K'], mary: ['めりーさんのひつじ', 'K'], frog: ['かえるのがっしょう', 'K'], joy: ['よろこびのうた', 'C'],
  butterfly: ['ちょうちょう', 'K'], london: ['ろんどんばし', 'K'], jingle: ['じんぐるべる', 'X'], minuet: ['めぬえっととちょうちょう', 'C'],
  nacht: ['あいねくらいねなはとむじーく', 'C'],
};

const LEVELS = ['easy', 'normal', 'hard', 'expert'];
const KEEP = 2; // 覚えておく全パートの曲（1 曲で数 MB になる）

/**
 * @param book 曲集の行（BOOK）
 * @param mine () => 読み込んだ曲（MIDI・楽譜）
 * @param audio 読み込んだ曲（音源）：{ rows() → [{ id, title, by }], song(番号) → 曲 | undefined }
 * @param full 全パートの曲：{ table: SCORES, fresh: FRESH, read(番号) → 約束(json) }（data/scores.js）。無ければ（オフライン版）、前の短い形だけ
 */
export function makeShelf(book, mine = () => [], audio = { rows: () => [], song: () => undefined }, full = null) {
  const made = new Map(SONGS.map((s) => [s.id, s]));
  const raw = new Map(book.map((x) => [x.id, x]));
  const fixed = [
    ...SONGS.map((s) => ({ id: s.id, title: s.title, by: s.note, yomi: BUILTIN[s.id]?.[0] ?? '', genre: BUILTIN[s.id]?.[1] ?? 'F', own: false })),
    ...[...book, ...(full?.fresh ?? [])].map((x) => ({ id: x.id, title: x.title, by: x.by, yomi: x.yomi, genre: x.genre, own: false })),
  ].map((x) => (full?.table[x.id] ? { ...x, full: fullOf(full.table[x.id].insts) } : x));
  const own = (id) => mine().find((s) => s.id === id) ?? audio.song(id);
  // 全パートの曲：読むまでは、表紙（題・長さ・★だけ。cover: true）
  const covers = new Map(full ? fixed.filter((x) => x.full).map((x) => {
    const { sec, bpm, stars, insts } = full.table[x.id];
    return [x.id, { id: x.id, title: x.title, note: x.by, own: false, main: 0, parts: [{ name: '旋律', notes: [] }], full: x.full, cover: true, sec, bpm, stars, insts }];
  }) : []);
  const opened = new Map(); // 読んだ曲（読んでいる途中も）の約束。使った順
  return {
    /** 曲を読む → 約束(曲)。全パートの曲でなければ、すぐ。読めなければ例外（覚えないので、次にもう一度読む） */
    async open(id) {
      if (!covers.has(id)) return this.song(id);
      let job = opened.get(id);
      if (!job) {
        const row = full.fresh.find((x) => x.id === id) ?? raw.get(id) ?? fixed.find((x) => x.id === id);
        job = full.read(id).then((data) => scoreSong(data, row, full.table[id]));
      }
      opened.delete(id);
      opened.set(id, job);
      for (const key of opened.keys()) if (opened.size > KEEP) opened.delete(key);
      try {
        return await job;
      } catch (e) {
        if (opened.get(id) === job) opened.delete(id);
        throw e;
      }
    },
    /** ★。全パートの曲は、表から（読まない） */
    stars(id, level) {
      const cover = covers.get(id);
      return cover ? cover.stars[Math.max(0, LEVELS.indexOf(level))] : stars(this.song(id), level);
    },
    /** 一覧（読み込んだ曲が先） */
    list: () => [...audio.rows().map((s) => ({ ...s, yomi: '', genre: 'own', own: true })), ...mine().map((s) => ({ id: s.id, title: s.title, by: s.note, yomi: '', genre: 'own', own: true })), ...fixed],
    has: (id) => made.has(id) || raw.has(id) || covers.has(id) || !!own(id),
    /** 番号から曲を（全パートの曲は、表紙を。中身は open で読む）。無ければ（消した・ほかの端末の曲など）はじめの曲 */
    song(id) {
      if (covers.has(id)) return covers.get(id);
      if (!made.has(id) && raw.has(id)) made.set(id, bookSong(raw.get(id))); // 同じ曲は同じもの（★の計算を覚えておけるように）
      return made.get(id) ?? own(id) ?? SONGS[0];
    },
  };
}
