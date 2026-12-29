// 遊びながら変えるものの帯：お手本のあり・なし、速さのダイヤル、難しさの段。どのゲームも同じ形で、上の帯（.runbar）に入れる
//   広い画面では帯の真ん中に並び、狭い画面では帯の 2 段めに回る（style.css）
//   ここで変えた値は、始める前の画面の設定と同じところに入る（保存は呼ぶ側の set で）
import { h, typingInField } from './dom.js';
import { rankOf, stepFrom } from '../core/ladder.js';
import { tempoDial } from './tempoDial.js';

/**
 * @param o.L      場面の寿命
 * @param o.items  出すもの（並び順）
 *   { id, type: 'switch', label, on, off, get(), set(値) }                        あり・なし
 *   { id, type: 'step', label, options, get(), set(値), text?(値), rank?(), main? }  段（options はやさしい順。main は [ ] のキーでも動く）
 *   { id, type: 'dial', ...tempoDial の引数 }                                      速さ
 * @returns { el, view(ids), draw() }  view = 同じものをもう 1 組（オトバトルの一時停止の札）。draw = 外で値が変わったとき
 */
export function runTools({ L, items }) {
  const redraws = [];
  const draw = () => { for (const f of redraws) f(); };
  const done = (e) => { if (e?.detail) e.currentTarget.blur(); }; // 指で押したあとの Space・Enter を、ゲームのキーに戻す

  function makeSwitch(it) {
    const b = h('button', { type: 'button', class: 'btn small demo-btn', dataset: { tool: it.id }, onclick: (e) => {
      it.set(!it.get());
      draw();
      done(e);
    } });
    redraws.push(() => {
      const on = it.get();
      b.replaceChildren(h('small', {}, it.label), h('b', {}, on ? it.on ?? 'あり' : it.off ?? 'なし'));
      b.setAttribute('aria-pressed', String(!!on));
    });
    return b;
  }

  const rank = (it) => it.rank?.() ?? rankOf(it.options, it.get());
  const move = (it, n) => {
    const next = stepFrom(it.options, rank(it), n);
    if (next === undefined) return;
    it.set(next);
    draw();
  };
  const textOf = (it) => it.text?.(it.get()) ?? it.options[Math.round(rank(it))]?.label ?? '';

  function makeStep(it) {
    const btn = (label, name, n) => h('button', { type: 'button', class: 'dial-btn', 'aria-label': `${it.label}を${name}`, onclick: (e) => {
      move(it, n);
      done(e);
    } }, label);
    const down = btn('−', '下げる', -1);
    const up = btn('＋', '上げる', 1);
    const value = h('b', { 'aria-live': 'polite' });
    const dots = h('span', { class: 'step-dots', 'aria-hidden': 'true' }, it.options.length <= 7 ? it.options.map(() => h('i')) : null);
    redraws.push(() => {
      const r = rank(it);
      value.textContent = textOf(it);
      [...dots.children].forEach((d, i) => d.classList.toggle('on', i <= r));
      down.disabled = stepFrom(it.options, r, -1) === undefined;
      up.disabled = stepFrom(it.options, r, 1) === undefined;
    });
    // 値が変わっても ＋ の場所が動かないよう、いちばん長い名前の幅を取っておく
    const wide = Math.max(it.label.length * 0.8, ...it.options.map((o) => o.label.length));
    return h('div', { class: 'step', role: 'group', 'aria-label': it.label, dataset: { tool: it.id } },
      down, h('div', { class: 'step-v', style: { minWidth: `${wide}em` } }, h('small', {}, it.label), value, dots), up);
  }

  const make = { switch: makeSwitch, step: makeStep, dial: (it) => tempoDial({ L, ...it }).el };
  function view(ids = items.map((it) => it.id), cls = 'run-tools') {
    const el = h('div', { class: cls, role: 'group', 'aria-label': '遊びながら変える' }, items.filter((it) => ids.includes(it.id)).map((it) => make[it.type](it)));
    draw();
    return el;
  }

  const el = view();
  const main = items.find((it) => it.main);
  if (main) {
    L.on(window, 'keydown', (e) => {
      const n = { '[': -1, ']': 1 }[e.key];
      if (!n || typingInField(e) || e.metaKey || e.ctrlKey || e.altKey || el.closest('[inert]')) return; // 休憩中は変えない
      e.preventDefault();
      move(main, n);
    });
  }
  return { el, view, draw };
}
