// きょうの課題：日付から決まる 3 つの課題（量・技・いろいろ）。どの端末でも、その日は同じ課題になる。
// 利用者の設定は変えない（「この設定で何問」とは言わない）。マイクや MIDI 鍵盤が無いとできない課題は出さない
import { makeRng } from './rng.js';

const pad = (n) => String(n).padStart(2, '0');
/** その端末の時刻での日付 'YYYY-MM-DD' */
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const utc = (key) => Date.UTC(...key.split('-').map((x, i) => Number(x) - (i === 1 ? 1 : 0)));
export const addDays = (key, n) => new Date(utc(key) + n * 864e5).toISOString().slice(0, 10);
export const dayBefore = (key) => addDays(key, -1);
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);

// metric = 数えるもの。how: 'add' は足し、'max' はいちばん大きい数
//   ok 正解 / read 譜読みの正解 / ear 聞き取りの正解 / row 続けて正解 / kills 倒した敵 / combo コンボ / stage 倒したステージ
//   perfect ノーダメージのステージ / song 終えた曲 / scale 終えた音階のステージ / kinds 遊んだゲームの種類 / review 復習で正解した数
//   beat リズム練習で合った数 / boss 倒したボス / fermata フェルマータ
const POOL = [
  [ // 量
    { id: 'ok30', metric: 'ok', goal: 30, text: '30回 正解する', href: '#/game/quick' },
    { id: 'ok50', metric: 'ok', goal: 50, text: '50回 正解する', href: '#/game/quick' },
    { id: 'read40', metric: 'read', goal: 40, text: '譜読みで40回 正解する', href: '#/game/quick' },
    { id: 'kills25', metric: 'kills', goal: 25, text: 'オトバトルで敵を25体 倒す', href: '#/game/battle?play=story' },
  ],
  [ // 技
    { id: 'row12', metric: 'row', goal: 12, how: 'max', text: '12問 続けて正解する', href: '#/game/quick' },
    { id: 'row20', metric: 'row', goal: 20, how: 'max', text: '20問 続けて正解する', href: '#/game/quick' },
    { id: 'combo15', metric: 'combo', goal: 15, how: 'max', text: 'オトバトルで15コンボ', href: '#/game/battle?play=story' },
    { id: 'perfect1', metric: 'perfect', goal: 1, text: 'オトバトルのステージを、ハートを減らさずにクリアする', href: '#/game/battle?play=story' },
    { id: 'boss1', metric: 'boss', goal: 1, text: 'オトバトルのボスを1体 倒す', href: '#/game/battle?play=boss' },
  ],
  [ // いろいろ
    { id: 'ear10', metric: 'ear', goal: 10, text: '聞き取り（音名・音程・コード）で10回 正解する', href: '#/game/pitch' },
    { id: 'beat20', metric: 'beat', goal: 20, text: 'リズム練習で20回 合わせる', href: '#/game/tap' },
    { id: 'song1', metric: 'song', goal: 1, text: '曲を1つ、最後まで演奏する', href: '#/game/battle?play=song' },
    { id: 'scale1', metric: 'scale', goal: 1, text: '音階のステージを1つ クリアする', href: '#/game/battle?play=scale' },
    { id: 'kinds2', metric: 'kinds', goal: 2, text: '2種類のゲームで遊ぶ', href: '#/' },
  ],
];
export const QUESTS = POOL.flat();

/** その日の 3 つ。なるべく、前の日と同じものは出さない（10 日ごとの区切りでは、たまに重なる） */
export function questsFor(day) {
  const pick = (d) => {
    const rng = makeRng(Math.floor(utc(d) / 864e5) * 2654435 + 17);
    return POOL.map((list) => rng.int(list.length));
  };
  // 前の日の選び方は、そのまた前の日によるので、10 日前から順にたどる（どの端末でも同じ結果になるよう、始まりをそろえる）
  const n = Math.floor(utc(day) / 864e5);
  const start = n - (n % 10);
  let prev = [];
  for (let k = start; k <= n; k++) {
    const d = new Date(k * 864e5).toISOString().slice(0, 10);
    prev = pick(d).map((i, slot) => (i === prev[slot] ? (i + 1) % POOL[slot].length : i));
  }
  return prev.map((i, slot) => POOL[slot][i]);
}

/** きょう数えた分の入れ物。日付や人が替わったら空から */
export function freshDay(saved, day, who = '') {
  const ok = saved && saved.day === day && saved.who === who && saved.n && typeof saved.n === 'object';
  const n = {};
  if (ok) for (const [k, v] of Object.entries(saved.n)) if (Number.isFinite(v) && v >= 0) n[k] = v;
  return {
    day, who, n,
    told: ok && Array.isArray(saved.told) ? saved.told.filter((x) => typeof x === 'string').slice(0, 20) : [], // もう知らせた課題
    games: ok && Array.isArray(saved.games) ? saved.games.filter((x) => typeof x === 'string').slice(0, 20) : [],
  };
}

/** 課題ごとの進み具合 [{ id, text, href, goal, now, done }] */
export const questList = (state) => questsFor(state.day).map((q) => {
  const now = Math.min(q.goal, state.n[q.metric] ?? 0);
  return { ...q, now, done: now >= q.goal };
});
