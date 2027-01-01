// 一時停止のボタン（上の帯）と札（オトバトル・太鼓ビートで共通）。止める・続けるの中身は、呼ぶ側が持つ
import { h } from './dom.js';
import { icon } from './icons.js';

/** 縦 2 本の絵のボタン。keys = 押すと止まるキー（説明に出す） */
export const pauseButton = ({ onPause, keys = 'Esc' }) =>
  h('button', { type: 'button', class: 'btn ghost small pausebtn', 'aria-label': '一時停止', title: `一時停止（${keys}）`, onclick: onPause },
    h('span', { class: 'ico', html: icon('pause') }), h('kbd', {}, 'Esc'));

/**
 * @param o.cls       札の置き方（style.css）
 * @param o.body      見出しの下に置くもの（曲名・取ったカードなど）
 * @param o.tools     遊びながら変える帯（ui/runTools.js の view）
 * @param o.onResume  「つづける」、o.onRestart「はじめから」（無ければ出さない）、o.onQuit「やめる」
 * @returns {{ el, show(on), say(text), focus() }}  say = ボタンの上の知らせ。focus =「つづける」を選んでおく
 */
export function pauseCard({ cls = '', body = [], tools, onResume, onRestart, onQuit }) {
  const go = h('button', { type: 'button', class: 'btn primary', onclick: onResume }, 'つづける', h('kbd', {}, 'Enter'));
  const note = h('p', { class: 'notice', role: 'status', hidden: true });
  const el = h('div', { class: `battle-pause ${cls}`, hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': '一時停止' },
    h('div', { class: 'card' },
      h('h2', {}, '一時停止'),
      body,
      tools,
      note,
      h('div', { class: 'row' },
        go,
        onRestart ? h('button', { type: 'button', class: 'btn', onclick: onRestart }, 'はじめから') : null,
        h('button', { type: 'button', class: 'btn', onclick: onQuit }, 'やめる'))));
  const say = (text) => {
    note.textContent = text;
    note.hidden = !text;
  };
  return {
    el,
    say,
    show(on) {
      el.hidden = !on;
      say('');
    },
    focus: () => go.focus({ preventScroll: true }),
  };
}
