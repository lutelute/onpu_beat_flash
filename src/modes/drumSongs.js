// 太鼓ビートの曲の棚。曲集（156KB）は、太鼓ビートを開いたときにだけ読み込む（ほかのゲームの開きはじめを重くしない）
import { OFFLINE_PAGE } from '../core/appUrl.js';
import { makeShelf } from '../core/songShelf.js';
import { mySongs } from '../core/songStore.js';
import { audioRows, audioSong, loadAudio } from '../core/audioStore.js';

/** 全パートの曲のデータ（1 曲 3〜200KB）。遊んだ曲は Service Worker がしまうので、次からはつながっていなくても読める */
async function readScore(id) {
  const res = await fetch(`${import.meta.env.BASE_URL}scores/${id}.json`);
  if (!res.ok) throw new Error(`${id} ${res.status}`);
  return res.json();
}

let loading = null;
/** → core/songShelf.js の棚。読めなければ例外（次に呼んだとき、もう一度読む）。1 枚にまとめたオフライン版には、全パートの曲は無い */
export function loadShelf() {
  loading ??= Promise.all([import('../data/songbook.js'), OFFLINE_PAGE ? null : import('../data/scores.js'), loadAudio()]).then(([{ BOOK }, scores]) => (
    makeShelf(BOOK, mySongs, { rows: audioRows, song: audioSong }, scores && { table: scores.SCORES, fresh: scores.FRESH, read: readScore })
  )).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
