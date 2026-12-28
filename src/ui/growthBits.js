// 育つ楽しさの部品（レベルの帯・きょうの課題の一覧・結果の画面の一行）。ホーム・腕前・結果の画面で使う
import { h } from './dom.js';
import { icon } from './icons.js';

/** レベルの帯：Lv・称号・次のレベルまでの棒 */
export function levelBar(g, title, { gained = 0 } = {}) {
  const pct = Math.min(100, (100 * g.into) / g.need);
  // 今回増えた分を濃い色で（レベルが上がったときは、いまのレベルに入った分だけ）
  const add = Math.min(pct, (100 * gained) / g.need);
  return h('span', { class: 'lvbar' },
    h('span', { class: 'lv-top' },
      h('b', { class: 'lv-n' }, h('small', {}, 'Lv'), String(g.level)),
      h('span', { class: 'lv-title' }, title),
      h('span', { class: 'lv-left' }, gained ? h('b', {}, `+${gained.toLocaleString()}`) : `次まで ${g.left.toLocaleString()}`)),
    h('span', { class: 'lv-track', role: 'img', 'aria-label': `次のレベルまで あと ${g.left}` },
      h('i', { style: { width: `${pct - add}%` } }), h('i', { class: 'add', style: { width: `${add}%` } })));
}

/** 課題のゲームの id（絵と色は id と同じ名前）。ゲームを決めない課題は芽の印 */
const gameIn = (href) => /^#\/game\/(\w+)/.exec(href)?.[1];

/** きょうの課題の一覧（押すとそのゲームへ）。印はそのゲームの絵で、終えると ✓ になる */
export function questItems(list) {
  return h('ul', { class: 'quests' }, list.map((q) => h('li', { class: q.done ? 'done' : '' },
    h('a', { href: q.href, dataset: { tone: gameIn(q.href) ?? 'neutral' } },
      q.done ? h('span', { class: 'q-mark', 'aria-hidden': 'true' }, '✓') : h('span', { class: 'q-mark', html: icon(gameIn(q.href) ?? 'growth') }),
      h('span', { class: 'q-text' }, q.text),
      h('span', { class: 'q-now' }, q.done ? '達成' : q.goal > 1 ? `${q.now} / ${q.goal}` : 'まだ')))));
}

/** 結果の画面に出す一行：増えた経験値と、新しく終えた課題・もらったバッジ。何も増えていなければ null */
export function growthStrip(r) {
  if (!r || (!r.gained && !r.quests.length && !r.badges.length)) return null;
  const chips = [
    r.up ? h('span', { class: 'gchip up' }, `レベル ${r.level} に上がった！`) : null,
    ...r.quests.map((q) => h('span', { class: 'gchip quest' }, `きょうの課題 ✓ ${q.text}`)),
    r.allDone ? h('span', { class: 'gchip up' }, `3つとも達成！${r.streak > 1 ? ` ${r.streak}日つづけて` : ''}`) : null,
    ...r.badges.slice(0, 4).map((b) => h('span', { class: 'gchip badge-new' }, `バッジ「${b.name}」`)),
    r.badges.length > 4 ? h('span', { class: 'gchip badge-new' }, `ほか ${r.badges.length - 4} 個のバッジ`) : null,
  ].filter(Boolean);
  return h('div', { class: 'growth-strip' },
    h('a', { class: 'gs-main', href: '#/growth', 'aria-label': '腕前を見る' }, levelBar(r, r.title, { gained: r.gained })),
    chips.length ? h('div', { class: 'gchips' }, chips) : null);
}
