// 太鼓の判定 → 見せ方
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('見せ方：判定の字の色は、明るい画面でも暗い画面でも、背景との差が 4.5:1 以上', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  // 明るい画面、暗い画面（端末の設定）、暗い画面（選んだとき）の順
  const all = (name) => [...css.matchAll(new RegExp(`${name}: (#[0-9a-f]{6});`, 'g'))].map((m) => m[1]);
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const type of Object.keys(HITS)) {
    const colors = all(`--hit-${type}`);
    assert.equal(colors.length, 3, type);
    colors.forEach((c, i) => {
      for (const ground of ['--paper', '--fest-top', '--fest-low']) assert.ok(ratio(c, all(ground)[i]) >= 4.5, `${type} ${c} と ${ground} ${all(ground)[i]}：${ratio(c, all(ground)[i]).toFixed(2)}`);
    });
  }
});

test('見せ方：5 つは形がぜんぶちがい、字は Perfect がいちばん大きい', () => {
  const all = Object.values(HITS);
  assert.equal(new Set(all.map((h) => h.mark)).size, 5);
  assert.ok(all.slice(1).every((h) => h.size < HITS.perfect.size && h.rays < HITS.perfect.rays));
});
