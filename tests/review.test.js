import assert from 'node:assert/strict';
import test from 'node:test';
import { missedQuestions, reviewDeck } from '../src/core/review.js';

const staff = (key) => ({ key, answer: '0', prompt: { type: 'staff' } });
const audio = (midi) => ({ key: 'M3', answer: 'M3', prompt: { type: 'audio', events: [{ midi }] } });
const a = staff('treble:C4');
const b = staff('bass:C4');

test('同じ譜面は1回、音部記号や音域が違う問題は別々に復習する', () => {
  const chord = audio([60, 64]);
  const higher = audio([72, 76]);
  const log = [a, a, b, audio([60, 64]), chord, higher].map(q => ({ q, ok: false }));
  log.push({ q: staff('alto:C4'), ok: true });
  const missed = missedQuestions(log);
  assert.deepEqual(missed, [a, b, chord, higher]);
  assert.equal(missed[2], chord);
  assert.equal(log.length, 7);
  assert.deepEqual(missedQuestions([{ q: a, ok: true }]), []);
});

test('ほかの問題を挟み、2回正解したら出題を終了する', () => {
  const deck = reviewDeck([a, b]);
  for (const q of [a, b, a, b]) {
    assert.equal(deck.current, q);
    deck.answer(true);
  }
  assert.equal(deck.cleared, 2);
  assert.equal(deck.current, undefined);
  assert.deepEqual(deck.remaining, []);
});

test('正解が足りなくても3回で区切り、中断時にも残りの問題だけを渡す', () => {
  const deck = reviewDeck([a, b]);
  for (const ok of [false, true, false, true]) deck.answer(ok);
  assert.equal(deck.cleared, 1);
  assert.deepEqual(deck.remaining, [a]);
  deck.answer(true);
  assert.equal(deck.current, undefined);
  assert.deepEqual(deck.remaining, [a]);
  const retry = reviewDeck(deck.remaining);
  assert.equal(retry.hits, 0);
  retry.answer(true);
  retry.answer(false);
  retry.answer(true);
  assert.equal(retry.cleared, 1);
});
