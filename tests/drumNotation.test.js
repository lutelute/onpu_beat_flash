// 太鼓の楽譜の書き方：音が抜けない・小節の長さがちょうど・書ける長さだけを使う
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SONGS } from '../src/core/songs.js';
import { BOOK } from '../src/data/songbook.js';
import { bookSong } from '../src/core/songbook.js';
import { DRUM_LEVELS, drumChart } from '../src/core/drumChart.js';
import { barsPerRow, measureWidth, notate, rowSlots, valueOf } from '../src/core/drumNotation.js';

const ALL = [...SONGS, ...BOOK.map(bookSong)];

function check(notes, measures, name) {
  const list = notate(notes, measures);
  assert.equal(list.length, measures.length, name);
  const seen = [];
  for (const m of list) {
    assert.ok(Math.abs(m.items.reduce((s, it) => s + it.ticks, 0) - m.len * 12) < 1e-6, `${name} ${m.b} 拍の小節の長さ`);
    let at = 0;
    for (const it of m.items) {
      assert.ok(Math.abs(it.at - at) < 1e-6, `${name} ${m.b} 場所`);
      assert.ok(valueOf(it), `${name} ${m.b} 書けない長さ ${it.ticks}（連符 ${it.tuplet}）`);
      at += it.ticks;
      if (it.rest || it.tied) continue;
      for (const n of it.notes) {
        seen.push(n);
        it.off = Math.abs(n.b * 12 - (m.b * 12 + it.at));
      }
    }
  }
  assert.deepEqual(seen, notes, `${name} 音が抜けている・順がちがう`);
  return list;
}

test('全曲 × 4 段：音が 1 つも抜けず、小節の長さがちょうど。型のある拍は、ちょうどの場所に書く', () => {
  for (const song of ALL) {
    for (const level of Object.keys(DRUM_LEVELS)) {
      const c = drumChart(song, { level });
      const last = c.measures.at(-1);
      assert.equal(last.b + last.len, c.beats.length, `${song.id} 小節の拍の合計`);
      const list = check(c.notes, c.measures, `${song.id} ${level}`);
      for (const m of list) for (const it of m.items) if (it.notes?.[0].cell) assert.ok(it.off < 0.01, `${song.id} ${level} ${m.b}`);
    }
  }
});

const beat = (offs, more = {}) => notate(offs.map((o) => ({ b: o / 12, cell: null, kind: 'don', ...more })), [{ b: 0, len: 1 }])[0].items;
const text = (items) => items.map((it) => `${it.rest ? 'r' : ''}${valueOf(it)}`).join(' ');

test('型の無い拍：十六分か 3連符の、近いほうに寄せる', () => {
  assert.equal(text(beat([0.4, 2.6, 6.3, 8.8])), '16 16 16 16');
  assert.equal(text(beat([0.2, 4.3, 7.8])), '8 8 8');
  assert.equal(beat([0.2, 4.3, 7.8])[0].tuplet, 3);
  assert.equal(text(beat([5.6])), 'r8 8');
  assert.equal(text(beat([3])), 'r16 8d');
  assert.equal(text(beat([9])), 'r8 r16 16');
  assert.equal(text(beat([8])), 'rq 8');
  assert.equal(text(beat([0, 2, 4, 6, 8, 10])), '16 16 16 16 16 16');
  assert.equal(beat([0, 2, 4, 6, 8, 10])[0].tuplet, 6);
  assert.equal(text(beat([0, 1.5, 3, 4.5, 6])), '32 32 32 32 8');
});

test('詰まりすぎた拍も、音を抜かない。拍の頭より少し早い音は、次の拍に書く', () => {
  for (const n of [9, 14, 20, 33, 50]) check(Array.from({ length: n }, (_, i) => ({ b: i / n, cell: null, kind: 'don' })), [{ b: 0, len: 1 }], `${n} 個`);
  const [m] = check([{ b: 0, cell: null }, { b: 0.97, cell: null }], [{ b: 0, len: 2 }], '早い音');
  assert.equal(text(m.items), 'q q');
});

test('連打：次の音の拍か小節の終わりまで。休みは二分・全休符にまとめる', () => {
  const [a, b, c] = check([{ b: 0, endB: 2.5 }, { b: 3, cell: 'q' }, { b: 10, cell: 'q' }], [{ b: 0, len: 4 }, { b: 4, len: 4 }, { b: 8, len: 4 }], '連打');
  assert.equal(text(a.items), 'hd q');
  assert.ok(a.items[0].roll);
  assert.equal(text(b.items), 'rw');
  assert.equal(text(c.items), 'rh q rq');
  const [d] = check([{ b: 0, endB: 5.5 }], [{ b: 0, len: 6 }], '長い連打');
  assert.equal(text(d.items), 'w h');
  assert.ok(d.items[1].tied);
});

test('拍子記号は、はじめと変わるときだけ', () => {
  assert.deepEqual(notate([], [{ b: 0, len: 4 }, { b: 4, len: 4 }, { b: 8, len: 3 }]).map((m) => m.sig), [true, false, true]);
});

test('1 段の小節の数：玉の間隔を下限より狭めない。1〜4', () => {
  for (const song of ALL.slice(0, 60)) {
    for (const level of ['easy', 'expert']) {
      const c = drumChart(song, { level });
      const list = notate(c.notes, c.measures);
      for (const width of [340, 800, 1380]) {
        const o = { width, pad: 24, head: 20, sig: 26, min: 13.5, beat: 30 };
        const n = barsPerRow(list, o);
        assert.ok(n >= 1 && n <= 4);
        if (n > 1) for (let i = 0; i < list.length; i += n) assert.ok(list.slice(i, i + n).reduce((s, m) => s + measureWidth(m, 13.5, 0) + 24, 20) <= width, `${song.id} ${width}`);
      }
    }
  }
});

test('段の置き場：いまの段と次の段がいつも見え、弾いている段の場所は変わらない', () => {
  for (const slots of [2, 3, 4]) {
    for (let cur = 0; cur < 9; cur++) {
      const now = rowSlots(cur, slots, 10);
      assert.ok(now.includes(cur) && now.includes(cur + 1), `${slots} ${cur}`);
      const next = rowSlots(cur + 1, slots, 10);
      now.forEach((r, i) => { if (r > cur) assert.equal(next[i], r, '見えている段が動いた'); });
    }
  }
  assert.deepEqual(rowSlots(9, 2, 10), [-1, 9]);
});
