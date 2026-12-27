import test from 'node:test';
import assert from 'node:assert/strict';
import { sequenceOrder, sequencePlayer } from '../src/core/sequenceReview.js';

test('前後１音を端で切り、連続ミスがあっても元の順番で１回ずつ', () => {
  const marks = [false, false, true, true, true, false];
  assert.deepEqual(sequenceOrder(marks, true), [0, 1, 2, 4, 5]);
  assert.deepEqual(sequenceOrder(marks, false), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(sequenceOrder([true, true], true), []);
});

test('飛ばした区間で間を取り、再生の切り替え・停止後に古い音が鳴らない', () => {
  const notes = [], timers = new Map();
  const player = sequencePlayer({
    schedule: (fn, ms) => { timers.set(fn, ms); return fn; },
    cancel: fn => timers.delete(fn), onNote: i => notes.push(i), onStop() {},
  });
  const step = () => {
    const [fn, delay] = timers.entries().next().value;
    timers.delete(fn);
    fn();
    return delay;
  };
  player.start([0, 1, 4], 600);
  assert.equal(step(), 600);
  assert.equal(step(), 1000);
  const stale = [...timers.keys()][0];
  player.start([2, 3], 850);
  stale();
  assert.equal(step(), 850);
  step();
  assert.equal(player.playing, false);
  assert.deepEqual(notes, [0, 1, 4, 2, 3]);
  player.start([5, 6], 600);
  player.stop();
  assert.equal(timers.size, 0);
});
