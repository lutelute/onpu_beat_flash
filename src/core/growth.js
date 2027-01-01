// 育つ楽しさ：いままでの成績と記録から、経験値・レベル・称号・続けた日数・バッジを数える。画面にも保存にも触らない
//
// 経験値は「正解した回数」そのもの（＋課題とバッジのおまけ）。別に貯めないので、前から遊んでいる人の分もはじめから入っていて、
// 端末が 2 台あっても、成績が合わされば自然に合う（core/sync.js）。
// 保存に足すのは次の小さな印だけ（どれも、大きいほうを残せば正しく合わさる数）
//   records['day|2026-12-28']   その日に終えた課題の数（1〜3）
//   records['max|combo'] など   いちばん大きかった数
//   records['songdone|<曲>']    1 = 最後まで、2 = 外さずに最後まで
//   records['scaledone|<調>']   1 = その調の音階を終えた
//   records['badge|<id>']       1 = もらったバッジ
//   stats.exp[<もと>]           答えの記録を消しても残す正解数・歌った音の数（ok に入れる）
import { dayBefore, daysBetween } from './daily.js';

/** 自己ベストの数・答えた回数には入れない印（core/sync.js の countData） */
export const EXP_SPACE = 'exp';
export const isGrowthRecord = (key) => /^(day|max|songdone|scaledone|drumdone|badge)\|/.test(key);

const QUEST_EXP = 10; // 課題 1 つ
const FULL_EXP = 20; // 3 つ全部のおまけ
const BADGE_EXP = 15;

/** レベル L になるのに要る経験値の合計 */
export const expFor = (level) => (level <= 1 ? 0 : Math.round(15 * (level - 1) ** 1.75));
export function levelOf(exp) {
  let level = 1;
  while (expFor(level + 1) <= exp) level++;
  const from = expFor(level);
  const to = expFor(level + 1);
  return { level, exp, into: exp - from, need: to - from, left: to - exp };
}

const TITLES = [
  [1, 'はじめの一音'], [3, '音符見習い'], [6, '五線の旅人'], [10, '譜読みの使い手'], [15, '調べの騎士'], [20, 'カノンの守り手'],
  [27, 'ソナタの名手'], [35, 'コンサートマスター'], [45, '指揮者'], [60, 'マエストロ'], [80, '音の賢者'], [100, '伝説の楽聖'],
];
export const titleOf = (level) => TITLES.findLast(([l]) => level >= l)[1];
/** 次の称号（なければ null） */
export const nextTitle = (level) => {
  const t = TITLES.find(([l]) => l > level);
  return t ? { level: t[0], title: t[1] } : null;
};

const sumOk = (m) => Object.values(m ?? {}).reduce((s, x) => s + (x.ok || 0), 0);

/** 成績と記録 → いまの育ち具合。today = 'YYYY-MM-DD' */
export function growthOf({ stats, records }, today) {
  let answers = 0; // 正解した回数
  const bySpace = {};
  for (const [space, m] of Object.entries(stats)) {
    bySpace[space] = sumOk(m);
    answers += bySpace[space];
  }
  const days = {};
  let bonus = 0;
  let badges = 0;
  for (const [k, v] of Object.entries(records)) {
    const day = /^day\|(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (day && v > 0) {
      days[day[1]] = Math.min(3, v);
      bonus += QUEST_EXP * Math.min(3, v) + (v >= 3 ? FULL_EXP : 0);
    } else if (k.startsWith('badge|') && BADGES.some((b) => `badge|${b.id}` === k)) badges++;
  }
  const exp = answers + bonus + badges * BADGE_EXP;
  return { answers, bySpace, days, badges, streak: streakOf(days, today), bestStreak: bestStreakOf(days), ...levelOf(exp) };
}

/** 続けている日数。きょうの分がまだでも、きのうまで続いていれば切れていない */
export function streakOf(days, today) {
  let d = days[today] ? today : dayBefore(today);
  let n = 0;
  while (days[d]) {
    n++;
    d = dayBefore(d);
  }
  return n;
}
export function bestStreakOf(days) {
  let best = 0;
  let run = 0;
  let prev = null;
  for (const d of Object.keys(days).sort()) {
    run = prev && daysBetween(prev, d) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

// ---- バッジ ----
const has = (records, re, min = 1) => Object.entries(records).some(([k, v]) => re.test(k) && v >= min);
const count = (records, re, min = 1) => Object.entries(records).filter(([k, v]) => re.test(k) && v >= min).length;
const upTo = (now, goal) => ({ now: Math.min(now, goal), goal });
/** どの音部記号でも n 音以上正解したか */
function clefsRead(stats, n) {
  const by = {};
  for (const [k, s] of Object.entries(stats.read ?? {})) by[k.split(':')[0]] = (by[k.split(':')[0]] ?? 0) + s.ok;
  return Object.values(by).filter((x) => x >= n).length;
}

// progress({ g, stats, records }) → { now, goal }。now が goal に届いたらもらえる
export const BADGES = [
  { id: 'n100', icon: '♪', name: '百の音', text: '100回 正解する', progress: ({ g }) => upTo(g.answers, 100) },
  { id: 'n1000', icon: '♫', name: '千の音', text: '1,000回 正解する', progress: ({ g }) => upTo(g.answers, 1000) },
  { id: 'n5000', icon: '♬', name: '五千の音', text: '5,000回 正解する', progress: ({ g }) => upTo(g.answers, 5000) },
  { id: 'n10000', icon: '万', name: '万の音', text: '10,000回 正解する', progress: ({ g }) => upTo(g.answers, 10000) },
  { id: 'clef3', icon: '3', name: '三つの記号', text: '3つの音部記号で、それぞれ30回 正解する', progress: ({ stats }) => upTo(clefsRead(stats, 30), 3) },
  { id: 'clef7', icon: '7', name: '記号の旅人', text: '7つの音部記号すべてで、それぞれ30回 正解する', progress: ({ stats }) => upTo(clefsRead(stats, 30), 7) },
  { id: 'kentei', icon: '級', name: '検定合格', text: '譜読みフラッシュの検定に合格する', progress: ({ records }) => upTo(Number(has(records, /^kentei\|/, 0)), 1) },
  { id: 'dan', icon: '段', name: '有段者', text: '検定で初段に合格する', progress: ({ records }) => upTo(Number(has(records, /^kentei\|/, 10)), 1) },
  { id: 'ear', icon: '耳', name: '聴く耳', text: '音名・音程・コードを、それぞれ50回 当てる', progress: ({ g }) => upTo([['ear-pitch', 'ear-pitch-abs'], ['ear-interval'], ['ear-chord']].filter((l) => l.reduce((s, x) => s + (g.bySpace[x] ?? 0), 0) >= 50).length, 3) },
  { id: 'beat', icon: '拍', name: '刻む手', text: 'リズム練習で200回 合わせる', progress: ({ g }) => upTo(g.bySpace['rhythm-cell'] ?? 0, 200) },
  { id: 'combo30', icon: '×4', name: '30コンボ', text: 'オトバトルで30コンボ', progress: ({ records }) => upTo(records['max|combo'] ?? 0, 30) },
  { id: 'combo100', icon: '百', name: '100コンボ', text: 'オトバトルで100コンボ', progress: ({ records }) => upTo(records['max|combo'] ?? 0, 100) },
  { id: 'stage10', icon: '10', name: '混沌の奥へ', text: 'オトバトルのエンドレスで、ステージ10をクリアする', progress: ({ records }) => upTo(records['max|stage'] ?? 0, 10) },
  { id: 'cards5', icon: '札', name: '五枚の札', text: '1回のオトバトルで、カードを5枚取る', progress: ({ records }) => upTo(records['max|cards'] ?? 0, 5) },
  { id: 'bosses', icon: '王', name: '五体の王', text: 'ボス練習で、5体すべてを倒す', progress: ({ records }) => upTo([1, 2, 3, 4, 5].filter((n) => has(records, new RegExp(`^battlestars\\|boss${n}\\|`))).length, 5) },
  { id: 'rush', icon: '★', name: '連戦突破', text: '5体連戦を倒しきる', progress: ({ records }) => upTo(Number(has(records, /^battlestars\|rush\|/)), 1) },
  { id: 'song1', icon: '曲', name: '初演', text: '曲を1つ、最後まで演奏する', progress: ({ records }) => upTo(count(records, /^songdone\|/), 1) },
  { id: 'song5', icon: '集', name: '五つの小品', text: '5つの曲を、最後まで演奏する', progress: ({ records }) => upTo(count(records, /^songdone\|/), 5) },
  { id: 'songfull', icon: '完', name: '完全な演奏', text: '曲を1つも外さず、最後まで演奏する', progress: ({ records }) => upTo(Number(has(records, /^songdone\|/, 2)), 1) },
  { id: 'scale12', icon: '調', name: '五度圏の旅', text: '12の調の音階を、すべて終える', progress: ({ records }) => upTo(count(records, /^scaledone\|/), 12) },
  { id: 'full1', icon: '満', name: 'きょうの満点', text: 'きょうの課題を3つとも終える', progress: ({ g }) => upTo(Number(Object.values(g.days).some((v) => v >= 3)), 1) },
  { id: 'streak3', icon: '3日', name: '三日つづけて', text: '3日つづけて課題を終える', progress: ({ g }) => upTo(g.bestStreak, 3) },
  { id: 'streak7', icon: '7日', name: '一週間', text: '7日つづけて課題を終える', progress: ({ g }) => upTo(g.bestStreak, 7) },
  { id: 'days30', icon: '30', name: '三十日', text: '課題を終えた日が、合わせて30日', progress: ({ g }) => upTo(Object.keys(g.days).length, 30) },
];

/** バッジごとの進み具合 [{ id, …, now, goal, got }] */
export function badgeList(data, today) {
  const g = growthOf(data, today);
  return BADGES.map((b) => {
    const p = b.progress({ g, stats: data.stats, records: data.records });
    return { ...b, ...p, got: data.records[`badge|${b.id}`] >= 1, reached: p.now >= p.goal };
  });
}
