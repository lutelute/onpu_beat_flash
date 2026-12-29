// 演奏しながら回せるダイヤル（テンポ、1 音を見せる時間）。つまみを回す・＋−・マウスのホイール・↑↓ のどれでも変えられる
import { h, typingInField } from './dom.js';
import { rankOf, stepFrom } from '../core/ladder.js';

const SWEEP = 270; // 端から端までの角度
const TURN = 15; // 1 目盛りぶん回す角度

/**
 * @param o.L                 場面の寿命（↑↓ のキーを受けるあいだ）
 * @param o.value             はじめの値
 * @param o.min, o.max, o.step  目盛り（右へ回すほど大きい）
 * @param o.values            目盛りを並べて渡すとき（左の端から順に。min・max・step の代わり）
 * @param o.label, o.format   名前と、値の書き方
 * @param o.onChange          (値) => void
 * @returns { el, value() }
 */
export function tempoDial({ L, value, min, max, step, values, onChange, label = 'テンポ', format = (v) => `♩ = ${v}` }) {
  const marks = (values ?? Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, i) => min + i * step)).map((id) => ({ id }));
  const last = marks.length - 1;
  let cur = value;
  const knob = h('div', { class: 'dial', role: 'slider', tabindex: '0', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': last }, h('i', {}));
  const out = h('output', { class: 'dial-v' });
  const btn = (text, name, n) => h('button', { type: 'button', class: 'dial-btn', 'aria-label': name, onclick: (e) => {
    move(n);
    if (e.detail) e.currentTarget.blur(); // 指で押したあとの Space を、叩くキーに戻す
  } }, text);
  const draw = () => {
    const at = Math.min(last, Math.max(0, rankOf(marks, cur)));
    const k = at / last;
    knob.style.setProperty('--k', k);
    knob.style.setProperty('--turn', `${(k - 0.5) * SWEEP}deg`);
    knob.setAttribute('aria-valuenow', at);
    knob.setAttribute('aria-valuetext', format(cur));
    out.textContent = format(cur);
  };
  function move(n) {
    const next = stepFrom(marks, rankOf(marks, cur), n);
    if (next === undefined) return;
    cur = next;
    draw();
    onChange(cur);
  }

  // 回す：つまみの中心から見た指の角度の動きを足していく（指がつまみの外へ出ても続く）
  let turn = null;
  const angle = (e) => {
    const r = knob.getBoundingClientRect();
    return (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180) / Math.PI;
  };
  knob.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    knob.setPointerCapture(e.pointerId);
    turn = { id: e.pointerId, a: angle(e), sum: 0 };
    knob.classList.add('on');
  });
  knob.addEventListener('pointermove', (e) => {
    if (turn?.id !== e.pointerId) return;
    const r = knob.getBoundingClientRect();
    if (Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) < 7) return; // 中心のすぐ近くは、角度が定まらない
    const a = angle(e);
    turn.sum += ((a - turn.a + 540) % 360) - 180;
    turn.a = a;
    const n = Math.trunc(turn.sum / TURN);
    if (!n) return;
    turn.sum -= n * TURN;
    move(n);
  });
  const release = () => {
    turn = null;
    knob.classList.remove('on');
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) knob.addEventListener(t, release);
  const el = h('div', { class: 'tempo', role: 'group', 'aria-label': label }, btn('−', `${label}を下げる`, -1), knob, btn('＋', `${label}を上げる`, 1), out);
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    move(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  L.on(window, 'keydown', (e) => {
    if (typingInField(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const n = { ArrowUp: 1, ArrowRight: e.target === knob ? 1 : 0, ArrowDown: -1, ArrowLeft: e.target === knob ? -1 : 0 }[e.key];
    if (!n) return;
    e.preventDefault();
    move(n);
  });
  draw();
  return { el, value: () => cur };
}

/** 演奏したテンポの書き方：変えなければ「♩ = 80」、変えたら「♩ = 80〜120」 */
export const tempoText = (lo, hi) => `♩ = ${lo === hi ? lo : `${lo}〜${hi}`}`;
