import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BADGES, badgeList, bestStreakOf, expFor, growthOf, isGrowthRecord, levelOf, nextTitle, streakOf, titleOf } from '../src/core/growth.js';
import { QUESTS, addDays, dayBefore, dayKey, daysBetween, freshDay, questList, questsFor } from '../src/core/daily.js';
import { countData, isEmptyData, merge3, emptyData } from '../src/core/sync.js';

const stat = (n, ok) => ({ n, ok, ms: 0, msN: 0, conf: {} });

test('レベル：経験値の境目がつながり、上がるほど多く要る', () => {
  assert.deepEqual([1, 2, 3, 10].map(expFor), [0, 15, 50, 701]);
  for (let l = 1; l < 120; l++) {
    assert.ok(expFor(l + 1) - expFor(l) >= (l > 1 ? expFor(l) - expFor(l - 1) : 0));
    assert.equal(levelOf(expFor(l)).level, l);
    assert.equal(levelOf(expFor(l + 1) - 1).level, l);
  }
  assert.deepEqual(levelOf(20), { level: 2, exp: 20, into: 5, need: 35, left: 30 });
  assert.equal(titleOf(1), 'はじめの一音');
  assert.equal(titleOf(11), '譜読みの使い手');
  assert.equal(nextTitle(11).level, 15);
  assert.equal(nextTitle(500), null);
});

test('経験値：いままでの正解がそのまま入り、課題とバッジのおまけが付く', () => {
  const data = { stats: { read: { 'treble:30:0': stat(12, 10) }, exp: { sing: stat(5, 5) } }, records: { 'day|2026-12-27': 1, 'day|2026-12-28': 3, 'badge|n100': 1, 'badge|知らない': 1, 'quiz|x': { ok: 5, ng: 0 } } };
  const g = growthOf(data, '2026-12-28');
  assert.equal(g.answers, 15);
  assert.equal(g.exp, 15 + 10 + 50 + 15);
  assert.equal(g.streak, 2);
});

test('続けた日数：きょうがまだでも、きのうまでの続きは切れない。月と年をまたぐ', () => {
  const days = { '2026-12-30': 1, '2026-12-31': 2, '2027-01-01': 1 };
  assert.equal(streakOf(days, '2027-01-01'), 3);
  assert.equal(streakOf(days, '2027-01-02'), 3);
  assert.equal(streakOf(days, '2027-01-03'), 0);
  assert.equal(bestStreakOf({ ...days, '2027-01-05': 1 }), 3);
  assert.equal(dayBefore('2027-01-01'), '2026-12-31');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(daysBetween('2026-12-28', '2027-01-04'), 7);
  assert.match(dayKey(new Date(2026, 0, 5)), /^2026-01-05$/);
});

test('きょうの課題：同じ日はいつも同じ 3 つで、前の日と重ならず、全部の課題がいつか出る', () => {
  const seen = new Set();
  let prev = [];
  for (let i = 0; i < 400; i++) {
    const day = addDays('2026-12-28', i);
    const q = questsFor(day).map((x) => x.id);
    assert.deepEqual(q, questsFor(day).map((x) => x.id));
    assert.equal(new Set(q).size, 3);
    if (Math.floor(Date.parse(day) / 864e5) % 10) q.forEach((id, k) => assert.notEqual(id, prev[k], `${day} ${id}`));
    q.forEach((id) => seen.add(id));
    prev = q;
  }
  assert.equal(seen.size, QUESTS.length);
  assert.ok(QUESTS.every((q) => q.goal > 0 && q.href.startsWith('#/') && q.text));
});

test('きょう数えた分：日付や人が替わったら空から。壊れた値は捨てる', () => {
  const s = freshDay({ day: '2026-12-28', who: '', n: { ok: 12, x: 'a', y: -1 }, games: ['quick', 3] }, '2026-12-28');
  assert.deepEqual(s.n, { ok: 12 });
  assert.deepEqual(s.games, ['quick']);
  assert.deepEqual(freshDay(s, '2026-12-29').n, {});
  assert.deepEqual(freshDay(s, '2026-12-28', 'u1').n, {});
  assert.deepEqual(freshDay('x', '2026-12-28').n, {});
  const list = questList({ ...s, n: Object.fromEntries(QUESTS.map((q) => [q.metric, 999])) });
  assert.ok(list.every((q) => q.done && q.now === q.goal));
});

test('バッジ：番号が重ならず、はじめは 1 つも届いておらず、記録から届く', () => {
  assert.equal(new Set(BADGES.map((b) => b.id)).size, BADGES.length);
  assert.ok(badgeList(emptyData(), '2026-12-28').every((b) => !b.reached && !b.got && b.goal > 0 && b.now === 0));
  const read = Object.fromEntries(['tenor', 'alto', 'soprano', 'mezzo', 'baritone', 'treble', 'bass'].map((c) => [`${c}:30:0`, stat(2000, 1500)]));
  const records = {
    'kentei|read': 12, 'max|combo': 120, 'max|stage': 10, 'max|cards': 6, 'battlestars|rush|name|normal': 1,
    ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`battlestars|boss${n}|name|normal`, 1])),
    ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`songdone|s${n}`, n === 1 ? 2 : 1])),
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`scaledone|${i - 5}`, 1])),
    ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`day|${addDays('2026-11-29', i)}`, 3])),
  };
  const all = badgeList({ stats: { read, 'ear-pitch': { a: stat(50, 50) }, 'ear-interval': { a: stat(50, 50) }, 'ear-chord': { a: stat(50, 50) }, 'rhythm-cell': { a: stat(200, 200) } }, records }, '2026-12-28');
  assert.deepEqual(all.filter((b) => !b.reached).map((b) => b.id), []);
});

test('印は「自己ベストの数」に入らず、2 台で別々に進めても合わさる', () => {
  const a = { stats: { exp: { sing: stat(8, 8) } }, records: { 'day|2026-12-28': 1, 'badge|n100': 1, 'quiz|a': 3 } };
  assert.deepEqual(countData(a), { answers: 0, bests: 1 });
  assert.equal(isEmptyData({ stats: {}, records: { 'day|2026-12-28': 1 } }), false, '課題だけでも、空ではない');
  assert.ok(isGrowthRecord('songdone|x') && !isGrowthRecord('battle|x'));
  const b = { stats: { exp: { sing: stat(3, 3) } }, records: { 'day|2026-12-28': 3 } };
  const m = merge3(emptyData(), a, b);
  assert.equal(m.records['day|2026-12-28'], 3);
  assert.equal(m.stats.exp.sing.ok, 11);
});
