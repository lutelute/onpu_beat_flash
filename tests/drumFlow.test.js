// 太鼓ビートのレーン：寸法・流れる速さ・口で言うリズム
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIG, flowSpeed, laneLayout, withWords } from '../src/core/drumFlow.js';

const SIZES = [[358, 325], [328, 250], [804, 172], [1140, 360], [1320, 410], [320, 200]]; // レーンの箱（スマホ縦・小さいスマホ・横・iPad・PC・いちばん狭い）

test('寸法：ゲージ・字・帯・口で言うリズムが、上から順に重ならずに収まる', () => {
  for (const [w, h] of SIZES) {
    const l = laneLayout(w, h);
    assert.ok(l.y - l.band / 2 >= l.gauge.y + l.gauge.h + l.line * 0.75, `${w}×${h} 上`);
    assert.ok(l.y + l.band / 2 + l.word + 9 <= h, `${w}×${h} 下`);
    assert.ok(l.hitX - l.r * BIG > 4 && l.hitX <= w * 0.21, `${w}×${h} 叩く場所 ${l.hitX}`);
  }
});

test('流れる速さ：ゆったりした曲では、スマホ縦で 2 小節弱、PC で 3 小節ほど先まで見える（全曲は drumAll.test.js）', () => {
  const bars = ([w, h]) => {
    const l = laneLayout(w, h);
    return (w - l.hitX) / flowSpeed(l, 2, [{ gap: 0.5, big: false }]) / 2;
  };
  assert.ok(bars(SIZES[0]) > 1.7 && bars(SIZES[0]) < 2, `${bars(SIZES[0])}`);
  assert.ok(Math.abs(bars(SIZES[4]) - 3) < 0.1, `${bars(SIZES[4])}`);
});

test('口で言うリズム：0.9 拍以上あけば「ドン・カッ」、短ければ「ド・カ」、連打は「ドロロロ…」', () => {
  const n = (b, kind, end) => ({ b, s: b / 2, kind, ...(end && { end }) });
  assert.deepEqual(withWords([n(0, 'don'), n(1, 'ka'), n(1.5, 'don'), n(2, 'ka'), n(3, 'don', 2), n(6, 'don')]).map((x) => x.word), ['ドン', 'カ', 'ド', 'カッ', 'ドロロロ…', 'ドン']);
});
