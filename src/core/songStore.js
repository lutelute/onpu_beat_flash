// 読み込んだ曲（MIDI ファイル）の置き場。この端末のブラウザの中だけに置き、どこにも送らない
// （アカウントにも入れない。曲には作った人の権利があるので、配らない）
import { SONGS, checkSong } from './songs.js';

const KEY = 'onpu-beat-flash.songs';
export const MAX_SONGS = 20;

let mine = null;
function load() {
  if (mine) return mine;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    mine = Array.isArray(raw) ? raw.map(checkSong).filter(Boolean) : [];
  } catch {
    mine = [];
  }
  return mine;
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(mine));
    return true;
  } catch {
    return false;
  }
}

export const mySongs = () => load().slice();
export const allSongs = () => [...load(), ...SONGS];
/** 番号から曲を。無ければ（消した・ほかの端末の曲など）はじめの曲 */
export const songById = (id) => allSongs().find((s) => s.id === id) ?? SONGS[0];
export const hasSong = (id) => allSongs().some((s) => s.id === id);

/** 足す（同じ曲があれば入れ替える）。戻り値は、次に開いたときにも残るか */
export function addSong(song) {
  mine = [song, ...load().filter((s) => s.id !== song.id)].slice(0, MAX_SONGS);
  return save();
}
export function removeSong(id) {
  mine = load().filter((s) => s.id !== id);
  save();
}
/** 全部消す（「全部消す」のとき） */
export function clearSongs() {
  mine = [];
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 保存できない環境では、もともと残っていない */
  }
}
