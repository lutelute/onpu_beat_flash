// 自分の曲を読み込む部品：ボタンと、ファイルを落とす（ドラッグ & ドロップ）。太鼓ビートとオトバトルで使う
// 読んだ曲はこの端末のブラウザの中だけに置く（core/songStore.js）
import { h } from './dom.js';
import { toast } from './toast.js';
import { addSong } from '../core/songStore.js';
import { checkSize, songFromFile } from '../core/songFile.js';

export const IMPORT_LABEL = '自分の曲を読み込む（MIDI・楽譜）';

/** ファイルを 1 つ読んで、置き場に足す → 曲。読めなければ、わけを知らせて null */
export async function importSong(f) {
  try {
    checkSize(f.size, f.name);
    const s = await songFromFile(new Uint8Array(await f.arrayBuffer()), f.name);
    const kept = addSong(s);
    const parts = s.parts.length > 1 ? `（${s.parts.length}パート。弾くのは「${s.parts[s.main].name}」）` : '';
    toast(kept ? `「${s.title}」を読み込みました${parts}` : `「${s.title}」を読み込みました。この端末には保存できないので、閉じると消えます`, { ms: 5000 });
    return s;
  } catch (e) {
    toast(e?.message && /[ぁ-んァ-ン]/.test(e.message) ? e.message : 'このファイルは読めませんでした', { ms: 7000 });
    return null;
  }
}

/** ボタン（と、見えないファイルの欄）。onSong(曲) は、画面が残っているときだけ呼ぶ */
export function importButton({ L, onSong, cls = 'btn' }) {
  // accept は付けない：楽譜の種類を知らない端末では、読めるファイルまで選べなくなる（読めないものは、選んだあとで知らせる）
  const file = h('input', { type: 'file', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true', onchange: async () => {
    const f = file.files[0];
    if (!f) return;
    const s = await importSong(f);
    file.value = '';
    if (s && L.alive) onSong(s);
  } });
  return [h('button', { type: 'button', class: `${cls} song-import`, onclick: () => file.click() }, IMPORT_LABEL), file];
}

/** 画面のどこに落としても読み込む */
export function dropSongs({ L, onSong }) {
  const has = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  const show = (on) => document.body.classList.toggle('dropping', on);
  L.on(window, 'dragover', (e) => {
    if (!has(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    show(true);
  });
  L.on(window, 'dragleave', (e) => { if (!e.relatedTarget) show(false); });
  L.on(window, 'drop', async (e) => {
    if (!has(e)) return;
    e.preventDefault();
    show(false);
    const f = e.dataTransfer.files[0];
    const s = f && await importSong(f);
    if (s && L.alive) onSong(s);
  });
  L.signal.addEventListener('abort', () => show(false), { once: true });
}
