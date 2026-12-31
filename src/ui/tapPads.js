// 叩くところ：ビートパッド 4 枚か、大きなボタン 1 つ。画面・キーボード・MIDI のどれで叩いても同じ onTap に届く（リズム練習とリズムのカード）
import { h, typingInField } from './dom.js';
import { onMidiInput, onMidiNote } from './midi.js';
import { DRUMS, drumFor, EMPTY_PADS } from '../core/beatPads.js';
import { getSettings } from '../core/store.js';
import { audioNow, drumAt } from '../render/audio.js';

/**
 * @param o.L      場面の寿命
 * @param o.pads   ビートパッドを出すか（false なら大きなボタン 1 つ）
 * @param o.sound  音を出せるか
 * @param o.now    () => 秒  叩いた時刻の読み方
 * @param o.onTap  (秒) => void
 * @param o.enter  Enter でも叩くか
 * @returns 画面に置く要素
 */
export function tapPads({ L, pads, sound, now, onTap, enter = true }) {
  const tapBtn = h('button', { class: 'tapbtn', type: 'button', 'aria-label': '叩く' },
    h('span', {}, 'ここを叩く'), h('kbd', {}, 'Space'));
  const assignments = getSettings('mode', 'beatPads', EMPTY_PADS);
  const drums = new Map(Object.entries(DRUMS).map(([id, label], i) => [
    id, h('button', { type: 'button', class: 'beat-key', dataset: { drum: id } },
      h('span', {}, label), h('kbd', {}, String(i + 1))),
  ]));

  function tap(drum = 'kick', value = 100, feedback = true) {
    const t = now();
    const button = pads ? drums.get(drum) : tapBtn;
    button.classList.remove('hit');
    void button.offsetWidth;
    button.classList.add('hit');
    if (pads && sound && feedback) drumAt(drum, audioNow(), 0.4 + value / 210);
    onTap(t);
  }

  for (const [drum, button] of pads ? drums : [['kick', tapBtn]]) {
    L.on(button, 'pointerdown', (e) => {
      e.preventDefault();
      tap(drum);
    });
    L.on(button, 'click', (e) => { if (e.detail === 0) tap(drum); });
  }
  L.on(window, 'keydown', (e) => {
    if (typingInField(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    // Space・Enter・文字のキーで叩く（Tab などは除く）
    if (e.key === ' ' || (enter && e.key === 'Enter') || /^[a-z0-9]$/i.test(e.key)) {
      e.preventDefault();
      const focused = e.target?.dataset?.drum;
      tap(Object.keys(DRUMS)[Number(e.key) - 1] ?? focused ?? 'kick');
    }
  });
  onMidiNote(L, (_m, _sounding, hit) => {
    if (hit) tap(drumFor(hit, assignments), hit.value);
    else tap('kick', 100, false); // マイクで拾った音をスピーカーへ返さない
  });
  onMidiInput(L, (hit) => {
    if (hit.type !== 'cc') return;
    const drum = drumFor(hit, assignments);
    if (drum) tap(drum, hit.value);
  });
  return pads ? h('div', { class: 'beat-grid beat-live', role: 'group', 'aria-label': 'ビートパッド' }, [...drums.values()]) : tapBtn;
}
