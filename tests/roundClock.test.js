import test from 'node:test';
import assert from 'node:assert/strict';
import { roundClock } from '../src/core/roundClock.js';

test('休憩で残り時間と反応時間が増減しない', () => {
  let t = 8000;
  const clock = roundClock(() => t);
  t += 1500;
  const t0 = clock.elapsed();
  t += 100;
  clock.pause();
  t += 10;
  clock.pause();
  t += 75_000;
  assert.equal(clock.elapsed(), 1600);
  clock.resume();
  t += 400;
  clock.resume();
  assert.equal(clock.elapsed() - t0, 500);
  assert.equal(30_000 - clock.elapsed(), 28_000);
});

test('自動送りの途中で止めたら残りだけ待つ。手動送りでは解除', () => {
  let t = 0;
  const clock = roundClock(() => t);
  clock.advanceIn(1400);
  t = 300;
  clock.pause();
  t = 60_300;
  clock.resume();
  assert.equal(clock.untilNext(), 1100);
  t += 1200;
  assert.equal(clock.untilNext(), 0);
  clock.advanceIn(null);
  assert.equal(clock.untilNext(), null);
});
