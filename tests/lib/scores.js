// 全パートの曲を、テストで使う形で読む（ブラウザの中では modes/drumSongs.js が通信で読む）
import { readFileSync, readdirSync } from 'node:fs';
import { BOOK } from '../../src/data/songbook.js';
import { FRESH, SCORES, howOf } from '../../src/data/scores.js';
import { SONGS } from '../../src/core/songs.js';
import { scoreSong } from '../../src/core/scoreSong.js';

const DIR = new URL('../../public/scores/', import.meta.url);
export const SCORE_IDS = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
export const readScore = (id) => JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));
/** 題など：新しい曲・曲集・はじめからの曲の順にさがす */
export const rowFor = (id) => {
  const s = SONGS.find((x) => x.id === id);
  return FRESH.find((x) => x.id === id) ?? BOOK.find((x) => x.id === id) ?? { id, title: s.title, by: s.note, yomi: '', genre: 'C' };
};
export const fullSong = (id) => scoreSong(readScore(id), rowFor(id), SCORES[id] ?? howOf(id));
export const INDEX = JSON.parse(readFileSync(new URL('../../public/sounds/index.json', import.meta.url), 'utf8'));
