// 育つ楽しさと、きょうの課題の「数えるところ」。答えの記録（core/store.js）を見て数え、区切り（結果の画面）でまとめる
//
// 数えた途中経過は、その日のあいだだけ、この端末に置く。終えた課題の数・バッジなどの印だけを記録に入れる（アカウントにも送られる）
import { activeAccount, currentData, offerRecord, onAnswer, addExp } from './store.js';
import { dayKey, freshDay, questList } from './daily.js';
import { badgeList, growthOf, levelOf, titleOf } from './growth.js';

const KEY = 'onpu-beat-flash.today';
let state = null;
let row = 0; // 続けて正解した数
let lastExp = null; // 前の区切りの経験値
let touched = false; // 前の区切りから、何か数えたか

function today() {
  const day = dayKey();
  const who = activeAccount()?.uid ?? '';
  if (!state) {
    try {
      state = freshDay(JSON.parse(localStorage.getItem(KEY) ?? 'null'), day, who);
    } catch {
      state = freshDay(null, day, who);
    }
  } else if (state.day !== day || state.who !== who) {
    state = freshDay(state, day, who);
    lastExp = null;
  }
  return state;
}
let timer = 0;
function save() {
  clearTimeout(timer);
  timer = setTimeout(write, 250);
}
function write() {
  timer = 0;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* 保存できない環境では、開いているあいだだけ数える */
  }
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => timer && write());

/** 数える。how = 'max' なら、いちばん大きい数を残す */
export function note(metric, v = 1, how = 'add') {
  const s = today();
  if (lastExp == null) lastExp = growth().exp;
  touched = true;
  const old = s.n[metric] ?? 0;
  s.n[metric] = how === 'max' ? Math.max(old, v) : old + v;
  save();
}
/** 結果の画面まで来たゲーム。何も答えていなければ数えない */
export function played(gameId) {
  if (!touched || !gameId) return;
  const s = today();
  if (!s.games.includes(gameId)) s.games.push(gameId);
  note('kinds', s.games.length, 'max');
}
/** 記録に残す印（いちばん大きい数） */
export const mark = (key, v) => offerRecord(key, v);

onAnswer((space, ok) => {
  if (!ok) {
    row = 0;
    return;
  }
  row++;
  note('ok');
  note('row', row, 'max');
  if (space === 'read') note('read');
  else if (space.startsWith('ear-')) note('ear');
  else if (space === 'rhythm-cell') note('beat');
}, () => (lastExp ??= growth().exp)); // 1 つめの答えを数える前の経験値を覚えておく

export const growth = () => growthOf(currentData(), dayKey());
export const quests = () => questList(today());
export const badges = () => badgeList(currentData(), dayKey());

/**
 * 区切り：終えた課題とバッジを記録に入れて、増えた分をまとめる
 * @returns {{ gained, level, title, up, into, need, quests: 新しく終えた課題, badges: 新しいバッジ, streak, allDone }}
 */
export function settle() {
  const before = lastExp ?? growth().exp;
  const list = quests();
  const done = list.filter((q) => q.done).length;
  const key = `day|${dayKey()}`;
  const had = currentData().records[key] ?? 0;
  if (done > had) offerRecord(key, done);
  const s = today();
  const told = new Set(s.told);
  const freshQuests = list.filter((q) => q.done && !told.has(q.id));
  if (freshQuests.length) {
    s.told = [...told, ...freshQuests.map((q) => q.id)];
    save();
  }
  const freshBadges = badges().filter((b) => b.reached && !b.got);
  for (const b of freshBadges) offerRecord(`badge|${b.id}`, 1);
  const g = growth();
  const up = g.level > levelOf(before).level;
  lastExp = g.exp;
  touched = false;
  return { ...g, title: titleOf(g.level), gained: Math.max(0, g.exp - before), up, quests: freshQuests, badges: freshBadges, allDone: done === list.length && freshQuests.length > 0 };
}

export { addExp };

/** きょうの途中経過を忘れる（「全部消す」のとき） */
export function forgetToday() {
  clearTimeout(timer);
  timer = 0;
  state = freshDay(null, dayKey(), activeAccount()?.uid ?? '');
  row = 0;
  lastExp = null;
  touched = false;
  write();
}
