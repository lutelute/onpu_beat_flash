// 腕前：レベルと称号・きょうの課題・続けた日のカレンダー・バッジ
import { h } from '../ui/dom.js';
import { badges, growth, quests, settle } from '../core/progress.js';
import { addDays, dayKey } from '../core/daily.js';
import { nextTitle, titleOf } from '../core/growth.js';
import { levelBar, questItems } from '../ui/growthBits.js';
import { onAccount, whereText } from '../account/account.js';

const WEEKS = 5;

export function mountGrowth(root, { life }) {
  const draw = () => {
    settle(); // ほかの端末の分が合わさって届いたバッジなどを、ここで受け取る
    const g = growth();
    const next = nextTitle(g.level);
    const list = badges();
    const got = list.filter((b) => b.got).length;
    root.replaceChildren(
      h('p', { class: 'lead' }, `正解した回数が、そのまま経験値になります（課題とバッジのおまけつき）。${whereText()}`),
      h('section', { class: 'card level-card' },
        levelBar(g, titleOf(g.level)),
        h('div', { class: 'tiles' },
          tile(g.answers.toLocaleString(), 'これまでの正解'),
          tile(`${g.streak}日`, '続けている日数'),
          tile(String(Object.keys(g.days).length), '課題を終えた日'),
          tile(`${got} / ${list.length}`, 'バッジ')),
        next ? h('p', { class: 'field-note center' }, `レベル ${next.level} で「${next.title}」`) : null),
      h('div', { class: 'cols' }, h('section', { class: 'card' },
        h('h2', {}, 'きょうの課題'),
        questItems(quests()),
        h('p', { class: 'field-note' }, '日付が替わると新しい3つになります。どのゲームも、いつもの設定のままで数えます。')),
      h('section', { class: 'card' }, h('h2', {}, '続けた日'), calendar(g.days))),
      h('section', { class: 'card' },
        h('h2', {}, 'バッジ'),
        h('div', { class: 'badges' }, list.map((b) => h('div', { class: `bdg${b.got ? ' got' : ''}` },
          h('span', { class: 'bdg-ico', 'aria-hidden': 'true' }, b.icon),
          h('b', {}, b.name),
          h('small', {}, b.text),
          b.got ? h('span', { class: 'bdg-got' }, 'もらった') : b.goal > 1 ? h('span', { class: 'bdg-now' }, h('i', { style: { width: `${(100 * b.now) / b.goal}%` } }), h('em', {}, `${b.now.toLocaleString()} / ${b.goal.toLocaleString()}`)) : null)))),
    );
  };
  draw();
  onAccount(() => life.alive && draw(), life);
}

const tile = (v, l) => h('div', { class: 'tile' }, h('div', { class: 'tile-v' }, v), h('div', { class: 'tile-l' }, l));

/** 直近 5 週のカレンダー（日曜始まり。濃いほど終えた課題が多い） */
function calendar(days) {
  const today = dayKey();
  const wd = new Date(`${today}T00:00:00Z`).getUTCDay();
  const start = addDays(today, -wd - 7 * (WEEKS - 1));
  const cells = [];
  for (let i = 0; i < 7 * WEEKS; i++) {
    const d = addDays(start, i);
    const n = days[d] ?? 0;
    const future = d > today;
    cells.push(h('span', { class: `cal-d n${n}${d === today ? ' now' : ''}${future ? ' future' : ''}`, title: future ? '' : `${d}：課題 ${n} つ`, 'aria-label': future ? null : `${d} 課題 ${n} つ` }, String(Number(d.slice(8)))));
  }
  return h('div', { class: 'cal' }, ['日', '月', '火', '水', '木', '金', '土'].map((x) => h('span', { class: 'cal-w' }, x)), cells);
}
