// 太鼓の判定 → 見せ方
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HITS, hitLook } from '../src/core/drumHit.js';
import { makeDrumGame } from '../src/core/drumGame.js';

const game = () => makeDrumGame({ notes: [{ s: 1, kind: 'don', big: false, gap: 1 }, { s: 3, kind: 'ka', big: true, gap: 1 }], time: (s) => s });
const tap = (kind, t) => hitLook(game().press(kind, t));

test('見せ方：ぴったり・早め・遅め', () => {
  assert.deepEqual(tap('don', 1.01), { type: 'perfect', side: '', label: 'Perfect', timing: '', text: 'Perfect', tapped: true, big: false });
  assert.deepEqual([tap('don', 0.93), tap('don', 1.07), tap('don', 0.87), tap('don', 1.13)].map((l) => [l.type, l.side, l.text]), [
    ['great', 'early', 'Great 早め'], ['great', 'late', 'Great 遅め'], ['good', 'early', 'Good 早め'], ['good', 'late', 'Good 遅め'],
  ]);
  assert.equal(tap('ka', 3).big, true);
});

test('見せ方：Miss は、ちがう面・大きくずれた・叩かなかった を分ける', () => {
  const show = (l) => [l.type, l.side, l.text, l.tapped];
  assert.deepEqual(show(tap('ka', 1)), ['wrong', '', 'ちがう面', true]);
  assert.deepEqual(show(tap('ka', 0.8)), ['wrong', '', 'ちがう面', true]); // 面もずれもちがうときは、面のほうを伝える
  assert.deepEqual(show(tap('don', 0.8)), ['miss', 'early', '早すぎ', true]);
  assert.deepEqual(show(tap('don', 1.2)), ['miss', 'late', '遅すぎ', true]);
  assert.deepEqual(show(hitLook(game().sweep(1.5)[0])), ['miss', '', 'Miss', false]);
  assert.deepEqual(show(hitLook(game().sweep(Infinity)[0])), ['miss', '', 'Miss', false]); // 曲の終わり
});

test('見せ方：5 つは形がぜんぶちがい、字は Perfect がいちばん大きい', () => {
  const all = Object.values(HITS);
  assert.equal(new Set(all.map((h) => h.mark)).size, 5);
  assert.ok(all.slice(1).every((h) => h.size < HITS.perfect.size && h.rays < HITS.perfect.rays));
});
