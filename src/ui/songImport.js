// 自分の曲を読み込む部品：ボタンと、ファイルを落とす（ドラッグ & ドロップ）。太鼓ビートとオトバトルで使う
// 読んだ曲はこの端末のブラウザの中だけに置く（MIDI・楽譜は core/songStore.js、音源は core/audioStore.js）
import { h } from './dom.js';
import { toast } from './toast.js';
import { addSong } from '../core/songStore.js';
import { checkSize, songFromFile } from '../core/songFile.js';
import { isAudio, printOf, tagsOf } from '../core/audioTags.js';
import { MAX_AUDIO, MAX_AUDIO_BYTES, addAudio, audioRows, audioSong, findAudio, loadAudio } from '../core/audioStore.js';
import { listenFile } from '../render/listenFile.js';

/** audio = 音源も読む（太鼓ビートだけ） */
const labelOf = (audio) => `自分の曲を読み込む（${audio ? '音源・' : ''}MIDI・楽譜）`;
export const PRIVATE = '曲はこの端末の中だけで使い、どこにも送りません';

const say = (e) => toast(e?.message && /[ぁ-んァ-ン]/.test(e.message) ? e.message : 'このファイルは読めませんでした', { ms: 9000 });

/** 聞き取っているあいだ、画面に重ねる札（進み具合と、やめるボタン） */
function listenCard(name, onCancel) {
  const back = [...document.body.children].filter((e) => !e.inert);
  const focus = document.activeElement;
  const bar = h('progress', { max: 100, value: 0, 'aria-label': '進み具合' });
  const num = h('b', { class: 'listen-num' }, '0%');
  const title = h('p', { class: 'pause-song' }, name);
  const cancel = h('button', { type: 'button', class: 'btn', onclick: onCancel }, 'やめる');
  const el = h('div', { class: 'battle-pause drum-pause listen-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': '曲を聞き取っています', dataset: { tone: 'drum' } },
    h('div', { class: 'card' },
      h('h2', {}, '曲を聞き取っています'), title,
      h('div', { class: 'listen-bar' }, bar, num),
      h('p', { class: 'field-note' }, '速さと拍を聞き取って、太鼓の譜面を作ります。'),
      h('p', { class: 'field-note' }, `${PRIVATE}。`),
      cancel));
  for (const x of back) x.inert = true;
  document.body.append(el);
  cancel.focus({ preventScroll: true });
  const key = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
    if (e.key !== 'Tab' && !el.contains(e.target)) e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', key, true);
  return {
    name: (text) => { title.textContent = text; },
    tell(p) {
      const v = Math.round(100 * p);
      if (v <= bar.value) return;
      bar.value = v;
      num.textContent = `${v}%`;
    },
    close() {
      window.removeEventListener('keydown', key, true);
      el.remove();
      for (const x of back) x.inert = false;
      focus?.focus?.({ preventScroll: true });
    },
  };
}

let busy = false;
/** 音源のファイルを聞き取って、置き場に足す → 曲。だめなら、わけを知らせて null */
async function importAudio(f) {
  if (busy) return null;
  busy = true;
  const stop = new AbortController();
  let card = null;
  try {
    if (f.size > MAX_AUDIO_BYTES) throw new Error(`ファイルが大きすぎます（${MAX_AUDIO_BYTES / 1024 / 1024}MB まで）。動画は、音だけのファイル（mp3・m4a）にすると小さくなります`);
    await loadAudio();
    card = listenCard(f.name, () => stop.abort());
    const bytes = await f.arrayBuffer();
    const view = new Uint8Array(bytes);
    const print = printOf(view);
    const old = findAudio(print);
    if (old) {
      toast(`「${old.title}」は、もう読み込んであります`, { ms: 5000 });
      return audioSong(old.id);
    }
    if (audioRows().length >= MAX_AUDIO) throw new Error(`音源の曲は ${MAX_AUDIO} 曲までです。「曲を選ぶ」から、使わない曲を消してください`);
    const { title, artist } = tagsOf(view, f.name);
    card.name(title);
    const ear = await listenFile(bytes, { tell: card.tell, signal: stop.signal });
    const { id, kept, full } = await addAudio(f, { title, by: artist, print, ear });
    const s = audioSong(id);
    toast(!kept ? `「${title}」を読み込みました。${full ? '端末の空きが足りなくて' : 'このブラウザでは'}しまえなかったので、閉じると消えます`
      : ear.sure < 0.4 ? `「${title}」を読み込みました。拍がはっきりしない曲です。ずれていたら「拍を直す」で直せます`
        : `「${title}」を読み込みました（♩ = ${Math.round(s.tempos[0][1])}）。ずれていたら「拍を直す」で直せます`, { ms: 6000 });
    return s;
  } catch (e) {
    if (e?.name !== 'AbortError') say(e);
    return null;
  } finally {
    card?.close();
    busy = false;
  }
}

/** ファイルを 1 つ読んで、置き場に足す → 曲。読めなければ、わけを知らせて null */
async function importSong(f, audio) {
  try {
    if (isAudio(f.name, f.type, new Uint8Array(await f.slice(0, 12).arrayBuffer()))) {
      if (audio) return await importAudio(f);
      throw new Error('音源の曲は「太鼓ビート」で遊べます。ここで読めるのは、MIDI と楽譜のファイルです');
    }
    checkSize(f.size, f.name);
    const s = await songFromFile(new Uint8Array(await f.arrayBuffer()), f.name);
    const kept = addSong(s);
    const parts = s.parts.length > 1 ? `（${s.parts.length}パート。弾くのは「${s.parts[s.main].name}」）` : '';
    toast(kept ? `「${s.title}」を読み込みました${parts}` : `「${s.title}」を読み込みました。この端末には保存できないので、閉じると消えます`, { ms: 5000 });
    return s;
  } catch (e) {
    say(e);
    return null;
  }
}

/** ボタン（と、見えないファイルの欄）。onSong(曲) は、画面が残っているときだけ呼ぶ */
export function importButton({ L, onSong, cls = 'btn', audio = false }) {
  // accept は付けない：楽譜の種類を知らない端末では、読めるファイルまで選べなくなる（読めないものは、選んだあとで知らせる）
  const file = h('input', { type: 'file', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true', onchange: async () => {
    const f = file.files[0];
    if (!f) return;
    const s = await importSong(f, audio);
    file.value = '';
    if (s && L.alive) onSong(s);
  } });
  return [h('button', { type: 'button', class: `${cls} song-import`, onclick: () => file.click() }, labelOf(audio)), file];
}

/** 画面のどこに落としても読み込む */
export function dropSongs({ L, onSong, audio = false }) {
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
    const s = f && await importSong(f, audio);
    if (s && L.alive) onSong(s);
  });
  L.signal.addEventListener('abort', () => show(false), { once: true });
}
