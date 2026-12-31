import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRhythmEngine, windowsFor, WINDOWS } from '../src/core/rhythmEngine.js';

const notesAt = (eng, list) => list.map(([answer, t]) => eng.add({ answer }, t));

test('ぴったり押せば Perfect、ずれると Great・Good', () => {
  const e = makeRhythmEngine();
  notesAt(e, [['0', 1], ['2', 2], ['4', 3], ['6', 4]]);
  assert.equal(e.press('0', 1.02).grade, 'perfect');
  assert.equal(e.press('2', 2.08).grade, 'great');
  const r = e.press('4', 2.87);
  assert.equal(r.grade, 'good');
  assert.ok(r.dt < 0, '早めは dt が負');
  assert.equal(e.press('6', 4.0).grade, 'perfect');
  const s = e.score();
  assert.deepEqual(s.tally, { perfect: 2, great: 1, good: 1, miss: 0 });
  assert.equal(s.maxStreak, 4);
  assert.equal(s.accuracy, Math.round((100 * (3 + 2 + 1 + 3)) / 12));
});

test('音名を間違えると Miss でコンボが切れる', () => {
  const e = makeRhythmEngine();
  notesAt(e, [['0', 1], ['1', 2], ['2', 3]]);
  e.press('0', 1);
  assert.equal(e.press('5', 2).grade, 'miss');
  assert.equal(e.score().streak, 0);
  e.press('2', 3);
  assert.equal(e.score().maxStreak, 1);
});

test('遠すぎる押し方は数えない・通り過ぎたら Miss', () => {
  const e = makeRhythmEngine();
  notesAt(e, [['0', 1], ['1', 2]]);
  assert.equal(e.press('0', 0.5), null, '0.5 秒も早いのは空振り（減点なし）');
  assert.equal(e.sweep(1.1).length, 0, 'まだ判定の幅の中');
  const missed = e.sweep(1.2);
  assert.equal(missed.length, 1);
  assert.equal(missed[0].grade, 'miss');
  assert.equal(e.press('1', 2.0).grade, 'perfect', '次の音符は普通に判定');
  assert.equal(e.score().judged, 2);
});

test('近い 2 つの音符では、近い方を判定する', () => {
  const e = makeRhythmEngine();
  notesAt(e, [['0', 1.0], ['1', 1.25]]);
  assert.equal(e.press('1', 1.22).note.item.answer, '1');
  assert.equal(e.press('0', 1.04).grade, 'perfect');
});

test('間隔の狭い音符で、少し遅れた答えは前の音符に当たる', () => {
  const e = makeRhythmEngine();
  notesAt(e, [['0', 1.0], ['1', 1.25], ['2', 1.5]]);
  const r = e.press('0', 1.13); // 次の音符（1.25）の方が近いが、答えは前の音符のもの
  assert.equal(r.note.item.answer, '0');
  assert.equal(r.grade, 'good');
  assert.equal(e.press('1', 1.26).grade, 'perfect');
  const w = e.press('5', 1.45); // まちがえた答えは、いちばん早い音符のまちがい
  assert.equal(w.note.item.answer, '2');
  assert.equal(w.grade, 'miss');
});

/** 等間隔 gap 秒の音符。narrow なら連符の幅にする */
const even = (gap, n, narrow = true) => {
  const e = makeRhythmEngine();
  for (let i = 0; i < n; i++) {
    const note = e.add({ answer: 'tap', i }, i * gap);
    if (narrow) note.windows = windowsFor(gap);
  }
  return e;
};

test('連符の判定の幅：となりの音までの間隔の 45% で頭打ち。Perfect・Great も同じ比で縮む', () => {
  const w = windowsFor(0.25); // ♩=80 の 3連符
  assert.ok(Math.abs(w.good - 0.1125) < 1e-9);
  assert.ok(Math.abs(w.perfect / w.good - WINDOWS.perfect / WINDOWS.good) < 1e-9);
  assert.ok(Math.abs(w.great / w.good - WINDOWS.great / WINDOWS.good) < 1e-9);
  assert.deepEqual(windowsFor(0.5), WINDOWS, '間隔が広ければ、ふつうの幅のまま');
});

test('連符の判定の幅は、もとの半分よりは狭くならない。♩=120 までは、3連符を八分の位置で叩くと Good の外', () => {
  for (const gap of [60 / 80 / 6, 60 / 160 / 6]) { // ♩=80・160 の 6連符
    const w = windowsFor(gap);
    for (const g of ['perfect', 'great', 'good']) assert.ok(Math.abs(w[g] - WINDOWS[g] / 2) < 1e-9, `${g} ${w[g]}`);
  }
  for (const bpm of [60, 80, 100, 120]) {
    const beat = 60 / bpm;
    assert.ok(beat / 2 - beat / 3 > windowsFor(beat / 3).good, `♩=${bpm}`);
  }
});

test('♩=80 の 3連符の 2 つめを八分の位置で叩くと Miss。幅を縮めない音符では、今までどおり Good', () => {
  const t = even(0.25, 3);
  assert.equal(t.press('tap', 0).grade, 'perfect');
  const r = t.press('tap', 0.375);
  assert.equal(r.grade, 'miss');
  assert.equal(r.note.item.i, 1);
  assert.equal(t.press('tap', 0.5).grade, 'perfect', '次の音は、ふつうに叩ける');
  const old = even(0.25, 3, false);
  old.press('tap', 0);
  assert.equal(old.press('tap', 0.375).grade, 'good');
});

test('連符を正しい所で叩けば、速くても全部 Perfect。1 回ずれても、次の音からは立て直せる', () => {
  const gap = 60 / 80 / 6; // ♩=80 の 6連符（125 ms）
  const e = even(gap, 6);
  for (let i = 0; i < 6; i++) assert.equal(e.press('tap', i * gap + 0.01).grade, 'perfect');
  const f = even(0.25, 6); // ♩=80 の 3連符
  f.press('tap', 0);
  assert.equal(f.press('tap', 0.375).grade, 'miss'); // 2 つめと 3 つめのまん中
  for (let i = 2; i < 6; i++) assert.equal(f.press('tap', i * 0.25).grade, 'perfect', `${i + 1} つめ`);
});

test('連符の音符は、縮めた幅を過ぎたところで Miss になる', () => {
  const e = even(0.25, 1);
  assert.equal(e.sweep(0.11).length, 0);
  assert.equal(e.sweep(0.12).length, 1);
});
