import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTempo } from '../src/core/tempoMap.js';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} ≠ ${b}`);

test('テンポの時計：拍と時刻を行き来できる（0 拍より前も）', () => {
  const t = makeTempo(120, 10);
  near(t.time(4), 12);
  near(t.beat(12), 4);
  near(t.beat(9.5), -1);
});

test('途中でテンポを変えても、それより前の拍は動かず、つなぎ目で時刻がとばない', () => {
  const t = makeTempo(60, 0);
  t.set(120, 4); // 4 拍めから倍の速さ
  near(t.time(3), 3, '前の拍');
  near(t.time(4), 4, 'つなぎ目');
  near(t.time(6), 5, '後の拍');
  near(t.beat(5), 6);
  t.set(30, 5);
  near(t.time(4), 4, '前の区切りはそのまま');
  near(t.time(7), 7);
  assert.equal(t.bpm, 30);
  assert.deepEqual([1, 5, 6.5].map((b) => t.bpmAt(b)), [60, 120, 30]);
  // 行って戻って同じ拍になる・時刻が進めば拍も進む
  let last = -Infinity;
  for (let s = -1; s < 12; s += 0.13) {
    near(t.time(t.beat(s)), s);
    assert.ok(t.beat(s) > last);
    last = t.beat(s);
  }
});

test('まだ始まっていない区切りの中で何度変えても、最後のテンポだけが効く', () => {
  const t = makeTempo(80, 5);
  t.set(100, 4);
  t.set(120, 4.5);
  near(t.time(2), 6);
  assert.equal(t.bpmAt(0), 120);
});
