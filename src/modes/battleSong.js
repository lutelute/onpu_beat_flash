// オトバトルの「曲」：設定の画面で、曲を選ぶ項目の下に置く部品（MIDI ファイルの読み込み・試し聞き・消す）
import { h } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { ensureAudio } from '../render/audio.js';
import { playTimeline, songEvents } from '../render/songPlayer.js';
import { MAX_FILE_BYTES, parseMidi } from '../core/midiFile.js';
import { planSong, songFromMidi } from '../core/songs.js';
import { addSong, removeSong, songById } from '../core/songStore.js';

/**
 * @param o.song   () => いまの曲の番号
 * @param o.plan   () => planSong に渡す設定
 * @param o.onPick (番号) 曲を読み込んだ・消したので、選び直す
 * @param o.L      画面の寿命
 * @param o.find   (番号) → 曲（太鼓ビートは曲集の曲もある）
 * @param o.about  (曲) → 下の説明。これがあれば、試し聞きは出さない（曲の一覧にある）
 */
export function songTools({ song, plan, onPick, L, find = songById, about: say = null }) {
  let player = null;
  const file = h('input', { type: 'file', accept: '.mid,.midi,.kar,.rmi,audio/midi,audio/x-midi', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true', onchange: () => file.files[0] && read(file.files[0]) });
  const openBtn = h('button', { type: 'button', class: 'btn', onclick: () => file.click() }, 'MIDI ファイルを読み込む');
  const playBtn = h('button', { type: 'button', class: 'btn', onclick: listen }, '試し聞き');
  const delBtn = h('button', { type: 'button', class: 'linkbtn danger', onclick: () => {
    const s = find(song());
    if (!s.own) return;
    removeSong(s.id);
    toast(`「${s.title}」を消しました`, { ms: 8000, action: { label: '元に戻す', run: () => { addSong(s); if (L.alive) onPick(s.id); } } });
    onPick('twinkle');
  } }, 'この曲を消す');
  const about = h('p', { class: 'field-note' });
  const el = h('div', { class: 'song-tools' }, h('div', { class: 'row' }, say ? null : playBtn, openBtn, file, delBtn), about);

  function refresh() {
    const s = find(song());
    delBtn.hidden = !s.own;
    if (say) {
      delBtn.textContent = `「${s.title}」を消す`;
      about.textContent = say(s);
      return;
    }
    const p = planSong(s, plan());
    const sec = p.notes.at(-1)?.t ?? 0;
    about.textContent = `${s.note}・敵 ${p.notes.length} 体・およそ ${Math.max(1, Math.round(sec / 6) / 10).toFixed(1)} 分。読み込んだ曲は、この端末の中だけに置きます（送信しません）。`;
    player?.stop();
  }
  function listen() {
    playBtn.blur();
    if (player) return player.stop();
    ensureAudio();
    playBtn.textContent = '■ 止める';
    player = playTimeline(songEvents(planSong(songById(song()), plan())), L, () => {
      player = null;
      playBtn.textContent = '試し聞き';
    });
  }
  async function read(f) {
    file.value = '';
    try {
      if (f.size > MAX_FILE_BYTES) throw new Error('ファイルが大きすぎます（4MB まで）');
      const s = songFromMidi(parseMidi(await f.arrayBuffer()), f.name);
      if (!L.alive) return;
      const kept = addSong(s);
      const parts = s.parts.length > 1 ? `（${s.parts.length}パート。弾くのは「${s.parts[s.main].name}」）` : '';
      toast(kept ? `「${s.title}」を読み込みました${parts}` : `「${s.title}」を読み込みました。この端末には保存できないので、閉じると消えます`, { ms: 5000 });
      onPick(s.id);
    } catch (e) {
      toast(e?.message && /[ぁ-んァ-ン]/.test(e.message) ? e.message : 'このファイルは読めませんでした', { ms: 5000 });
    }
  }
  refresh();
  return { el, refresh };
}
