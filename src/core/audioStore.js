// 音源の曲の置き場（IndexedDB）。元のファイルと聞き取りの結果を、この端末のブラウザの中だけに置き、どこにも送らない
// （アカウントにも、書き出す記録にも入れない。自己ベストの鍵に使う番号も、ファイルの中身からは作らない）
import { songOfEar } from './listen/song.js';

const NAME = 'onpu-beat-flash-audio';
export const MAX_AUDIO = 30;
export const MAX_AUDIO_BYTES = 60 * 1024 * 1024;
const LATER = 12000; // 消した曲を「元に戻す」で戻せるあいだ（ミリ秒）

let db = null; // 開けなければ null のまま（このタブの中だけで使う）
let opening = null;
let rows = []; // [{ id, title, by, print, ear, grid, added }]
const made = new Map(); // 番号 → 曲（同じ曲は同じもの。★の計算を覚えておけるように）
const loose = new Map(); // しまえなかった曲のファイル（閉じると消える）

const done = (req) => new Promise((ok, ng) => { req.onsuccess = () => ok(req.result); req.onerror = () => ng(req.error); });
function open() {
  return new Promise((ok, ng) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('songs', { keyPath: 'id' });
      req.result.createObjectStore('files');
    };
    req.onsuccess = () => {
      // ほかのタブが新しい版にするとき、じゃまをしない
      req.result.onversionchange = () => { req.result.close(); db = null; };
      ok(req.result);
    };
    req.onerror = () => ng(req.error);
    req.onblocked = () => ng(new Error('blocked'));
  });
}
/** 書きこむ（曲とファイルは、両方そろって残るか、どちらも残らないか） */
const write = (act) => new Promise((ok, ng) => {
  if (!db) return ng(new Error('no db'));
  const tx = db.transaction(['songs', 'files'], 'readwrite');
  tx.oncomplete = () => ok();
  tx.onerror = tx.onabort = () => ng(tx.error ?? new Error('abort'));
  act(tx.objectStore('songs'), tx.objectStore('files'));
});

const usable = (r) => r && typeof r.id === 'string' && typeof r.title === 'string' && r.ear?.v && Array.isArray(r.ear.on) && r.ear.on.length && Array.isArray(r.ear.db)
  && r.grid && Number.isFinite(r.grid.at) && Array.isArray(r.grid.tempos) && r.grid.tempos.length && [3, 4].includes(r.grid.bar);

/** 一覧を読む（はじめの 1 回だけ）。開けない環境でも例外にしない */
export function loadAudio() {
  opening ??= (async () => {
    try {
      db = await open();
      const all = await done(db.transaction('songs').objectStore('songs').getAll());
      rows = all.filter((r) => usable(r) && !r.gone).sort((a, b) => b.added - a.added);
      const gone = all.filter((r) => r.gone); // 「元に戻す」を押さずに閉じた曲
      if (gone.length) await write((songs, files) => gone.forEach((r) => { songs.delete(r.id); files.delete(r.id); }));
    } catch { /* プライベートブラウズなど。このタブの中だけで使う */ }
  })();
  return opening;
}

export const audioRows = () => rows.map(({ id, title, by }) => ({ id, title, by: by || '読み込んだ音源' }));
export const findAudio = (print) => rows.find((r) => r.print === print) ?? null;
/** 番号 → 曲。無ければ undefined */
export function audioSong(id) {
  const r = rows.find((x) => x.id === id);
  if (!r) return undefined;
  if (!made.has(id)) made.set(id, songOfEar(r.ear, r.grid, r));
  return made.get(id);
}
/** 番号 → 聞き取りの結果と、いまの格子（「拍を直す」に使う） */
export const audioEar = (id) => { const r = rows.find((x) => x.id === id); return r ? { ear: r.ear, grid: r.grid } : null; };
/** 番号 → 元のファイル（無ければ null） */
export async function audioFile(id) {
  if (loose.has(id)) return loose.get(id);
  try {
    return (await done(db.transaction('files').objectStore('files').get(id))) ?? null;
  } catch {
    return null;
  }
}

/**
 * 足す
 * @returns {{ id, kept: 次に開いたときにも残るか, full: 空きが足りなかったか }}
 */
export async function addAudio(file, { title, by, print, ear }) {
  const id = `au-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (v) => v.toString(36).padStart(2, '0')).join('')}`;
  const row = { id, title, by, print, ear, grid: ear.grid, added: Date.now() };
  let kept = true;
  let full = false;
  try {
    await write((songs, files) => { songs.put(row); files.put(file, id); });
  } catch (e) {
    kept = false;
    full = e?.name === 'QuotaExceededError';
    loose.set(id, file);
  }
  rows = [row, ...rows];
  return { id, kept, full };
}

/** 拍の格子を直す → しまえたか */
export async function fixAudio(id, grid) {
  const r = rows.find((x) => x.id === id);
  if (!r) return false;
  r.grid = grid;
  made.delete(id);
  if (loose.has(id)) return false;
  return write((songs) => songs.put(r)).then(() => true, () => false);
}

/** 消す。しばらくは restoreAudio で戻せる。戻り値は、戻すときに渡すもの */
export function removeAudio(id) {
  const r = rows.find((x) => x.id === id);
  if (!r) return null;
  rows = rows.filter((x) => x !== r);
  write((songs) => songs.put({ ...r, gone: true })).catch(() => {});
  const timer = setTimeout(() => {
    loose.delete(id);
    made.delete(id);
    write((songs, files) => { songs.delete(id); files.delete(id); }).catch(() => {});
  }, LATER);
  return { r, timer };
}
export function restoreAudio({ r, timer }) {
  clearTimeout(timer);
  if (rows.some((x) => x.id === r.id)) return;
  rows = [...rows, r].sort((a, b) => b.added - a.added);
  write((songs) => songs.put(r)).catch(() => {});
}

/** 全部消す（「全部消す」のとき） */
export async function clearAudio() {
  await loadAudio();
  rows = [];
  made.clear();
  loose.clear();
  await write((songs, files) => { songs.clear(); files.clear(); }).catch(() => {});
}
