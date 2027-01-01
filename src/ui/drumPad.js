// 叩くところ：上から見た大きな太鼓を 1 つ。まん中の面 = ドン、ふちとその外側 = カッ（太鼓ビート）
// 画面（指は何本でも）・キーボード・MIDI のどれで叩いても、同じ onHit に届く。マイクの音は使わない
import { h, typingInField } from './dom.js';
import { onMidiInput } from './midi.js';
import { EMPTY_PADS } from '../core/beatPads.js';
import { getSettings } from '../core/store.js';
import { sideOfHit } from '../core/drumRun.js';

const KEYS = { f: 'don', j: 'don', ' ': 'don', enter: 'don', d: 'ka', k: 'ka' };
const MARKS = 6; // 同時に出す、指の跡の数
const GLOW = 0.3; // 叩いたときの明るさ。判定は上で見せるので、目を取らないように

/**
 * @param o.L      場面の寿命
 * @param o.onHit  ('don' | 'ka') => void
 * @returns {{ el, flash(kind) }}  flash = 光らせるだけ（自動の確認用）
 */
export function drumPad({ L, onHit }) {
  const face = h('button', { type: 'button', class: 'dp-face', 'aria-label': 'ドン（面を叩く）' },
    h('b', { 'aria-hidden': 'true' }, 'ドン'), h('span', { class: 'dp-keys', 'aria-hidden': 'true' }, h('kbd', {}, 'F'), h('kbd', {}, 'J')));
  const rim = h('button', { type: 'button', class: 'dp-rim', 'aria-label': 'カッ（ふちを叩く）' });
  const side = (key, cls) => h('span', { class: `dp-side ${cls}`, 'aria-hidden': 'true' }, h('b', {}, 'カッ'), h('kbd', {}, key));
  const lights = { don: h('i', { class: 'dp-light don' }), ka: h('i', { class: 'dp-light ka' }) };
  const marks = Array.from({ length: MARKS }, () => h('i', { class: 'dp-mark' }));
  const el = h('div', { class: 'drum-pad', role: 'group', 'aria-label': '太鼓' },
    rim, lights.ka, h('i', { class: 'dp-studs' }), side('D', 'l'), side('K', 'r'), face, lights.don, marks);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let turn = 0;

  const flash = (kind) => lights[kind].animate([{ opacity: GLOW }, { opacity: 0 }], { duration: 120, easing: 'ease-out' });
  const markAt = (kind, x, y) => {
    const m = marks[turn++ % MARKS];
    m.dataset.kind = kind;
    Object.assign(m.style, { left: `${x}px`, top: `${y}px` });
    m.animate([{ opacity: 0.45, transform: still ? 'none' : 'scale(0.6)' }, { opacity: 0, transform: still ? 'none' : 'scale(1.1)' }], { duration: 150, easing: 'ease-out' });
  };
  const hit = (kind) => {
    if (el.inert) return; // 一時停止のあいだ
    onHit(kind);
    flash(kind);
  };

  // どちらの面かは、面の中心からの距離で（横長の面では、だ円で）決める
  L.on(el, 'pointerdown', (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    const r = face.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.right) / 2) / (r.width / 2);
    const dy = (e.clientY - (r.top + r.bottom) / 2) / (r.height / 2);
    const kind = dx * dx + dy * dy <= 1 ? 'don' : 'ka';
    hit(kind);
    const box = el.getBoundingClientRect();
    markAt(kind, e.clientX - box.left, e.clientY - box.top);
  });
  // 長押しのメニュー・文字の選択・2 回押しの拡大を出さない
  for (const type of ['contextmenu', 'selectstart', 'dblclick', 'touchstart', 'touchend']) L.on(el, type, (e) => e.cancelable && e.preventDefault(), { passive: false });
  // 読み上げの操作など、指の位置の無い押し方
  L.on(face, 'click', (e) => { if (e.detail === 0) hit('don'); });
  L.on(rim, 'click', (e) => { if (e.detail === 0) hit('ka'); });

  L.on(window, 'keydown', (e) => {
    if (el.inert || typingInField(e) || e.metaKey || e.ctrlKey || e.altKey) return; // 止まっているあいだの Space・Enter は、札のもの
    const plain = e.key === ' ' || e.key === 'Enter';
    if (plain && e.target.closest?.('.runbar')) return; // 帯のボタンにいるときは、そのボタンのもの
    const kind = plain && e.target === rim ? 'ka' : KEYS[e.key.toLowerCase()];
    if (!kind) return;
    e.preventDefault();
    if (!e.repeat) hit(kind);
  });
  const pads = getSettings('mode', 'beatPads', EMPTY_PADS);
  onMidiInput(L, (m) => {
    const kind = sideOfHit(m, pads);
    if (kind) hit(kind);
  });
  return { el, flash };
}
