// 太鼓ビートの舞台：提灯・お客さん・節目のコンボ
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUESTS, comboMark, guestCount, guestPlace, guestX, heatAt, hopOf, lanternFill } from '../src/core/drumStage.js';
import { laneLayout } from '../src/core/drumFlow.js';

test('提灯：10% ごとに 1 つ灯り、途中の分は次の提灯が少しずつ', () => {
  const lit = (g) => Array.from({ length: 10 }, (_, i) => lanternFill(i, g));
  assert.deepEqual(lit(0), Array(10).fill(0));
  assert.deepEqual(lit(100), Array(10).fill(1));
  assert.deepEqual(lit(25).map((x) => Math.round(x * 10) / 10), [1, 1, 0.5, 0, 0, 0, 0, 0, 0, 0]);
});

test('お客さん：はじめは 1 人、20% ごとに 1 人ずつ、5 人まで', () => {
  assert.deepEqual([0, 19, 20, 40, 60, 80, 100].map((g) => guestCount(g)), [1, 1, 2, 3, 4, 5, 5]);
  assert.equal(guestCount(100, 3), 3);
  assert.equal(guestCount(100, 0), 0);
});

test('お客さんの置き場：帯・判定の字・口で言うリズムに重ならず、左右にはみ出さない。低い画面では出さない', () => {
  for (const [w, h] of [[358, 325], [328, 250], [804, 172], [1140, 360], [1320, 410], [780, 460], [320, 200]]) {
    for (const gaps of [[], [{ gap: 0.09, big: true }]]) {
      const lay = laneLayout(w, h, gaps);
      const p = guestPlace(lay);
      if (h < 180) assert.equal(p.room, 0);
      if (!p.room) continue;
      assert.ok(p.y - p.size * 1.22 >= lay.y + lay.band / 2 + lay.word + 11, `${w}×${h} 帯に重なる`);
      const xs = Array.from({ length: p.room }, (_, i) => guestX(i, p.room, w)).sort((a, b) => a - b);
      assert.ok(xs[0] - p.size * 0.43 >= 0 && xs.at(-1) + p.size * 0.43 <= w, `${w}×${h} 横にはみ出す ${xs}`);
      xs.slice(1).forEach((x, i) => assert.ok(x - xs[i] >= p.size * 0.8, `${w}×${h} 重なる`));
    }
  }
  assert.equal(guestPlace(laneLayout(358, 325)).room, GUESTS, 'スマホ縦では 5 人とも');
});

test('節目のコンボ・跳ね方・盛り上がり', () => {
  assert.deepEqual([0, 49, 50, 51, 100, 150, 200, 1000].map(comboMark), [0, 0, 50, 0, 100, 0, 200, 1000]);
  assert.equal(hopOf(0, true), 0);
  assert.ok(hopOf(0.5, true) > hopOf(0.5, false));
  const phrases = [{ s: 0, heat: 0 }, { s: 8, heat: 3 }, { s: 16, heat: 1 }];
  assert.deepEqual([-2, 0, 7.9, 8, 15, 20].map((s) => heatAt(phrases, s)), [0, 0, 0, 3, 3, 1]);
});
