import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK } from '../src/data/songbook.js';
import { FEELS, GENRES, bookSong, readChords, readMelody } from '../src/core/songbook.js';
import { SONGS, clockOf, topLine } from '../src/core/songs.js';

const books = BOOK.map((x) => [x, bookSong(x)]);

test('曲集：220 曲より多く、番号と題は重ならず、項目がそろっている', () => {
  assert.ok(BOOK.length >= 220, `${BOOK.length} 曲`);
  assert.equal(new Set([...BOOK, ...SONGS].map((x) => x.id)).size, BOOK.length + SONGS.length);
  assert.equal(new Set(BOOK.map((x) => x.title)).size, BOOK.length);
  for (const x of BOOK) {
    assert.ok(GENRES[x.genre] && FEELS[x.feel], x.id);
    assert.match(x.yomi, /^[ぁ-ゔー ]+$/, x.id);
    assert.match(x.id, /^[a-z0-9-]+$/);
    assert.ok(x.by.length > 1, x.id);
  }
});

test('曲集：旋律は重ならず、小節の目印と音の場所が合い、弾ける高さと長さに収まる', () => {
  for (const [x, s] of books) {
    const notes = s.parts[0].notes;
    notes.forEach(([b, d, m], i) => {
      assert.ok(d > 0.02 && m >= 48 && m <= 96, `${x.id} ${i}`);
      if (i) assert.ok(b >= notes[i - 1][0] + notes[i - 1][1] - 0.01, `${x.id}：${i} 番めの音が前と重なる`);
    });
    // 小節ごとに書いた音の数と、時刻から数えた音の数が同じ
    const written = x.m.split('|').map((bar) => bar.split(/\s+/).filter((t) => t && !t.startsWith('r')).length);
    const counted = written.map((_, i) => notes.filter(([b]) => b >= s.barAt[i] - 0.03 && b < s.barAt[i + 1] - 0.03).length);
    assert.deepEqual(counted, written, x.id);
    assert.ok(notes.at(-1)[0] + notes.at(-1)[1] <= s.barAt.at(-1) + 0.05, `${x.id}：終わりがはみ出す`);
    const sec = clockOf(s.tempos)(s.barAt.at(-1));
    assert.ok(sec >= 7 && sec <= 110, `${x.id}：${sec.toFixed(0)} 秒`);
  }
});

test('曲集：和音は小節の数だけあり、長い音の多くが和音の中にある', () => {
  for (const [x, s] of books) {
    const chords = readChords(x.c, s.barAt);
    assert.equal(x.c.split('|').length, x.m.split('|').length, x.id);
    let all = 0;
    let hit = 0;
    for (const [b, d, m] of s.parts[0].notes) {
      const c = chords.find((y) => b >= y.b - 0.01 && b < y.b + y.d - 0.01);
      if (!c || d < 0.5) continue;
      all += d;
      if (c.tones.some((t) => (c.root + t) % 12 === m % 12)) hit += d;
    }
    assert.ok(all === 0 || hit / all >= 0.55, `${x.id}：${(hit / all).toFixed(2)}`);
  }
});

test('曲集の伴奏：曲の中に収まり、低すぎず、旋律の上の線は伴奏でなく旋律から取れる', () => {
  for (const [x, s] of books) {
    const acc = s.parts[1].notes;
    assert.ok(acc.length > 4, x.id);
    for (const [b, d, m] of acc) assert.ok(b >= 0 && b + d <= s.barAt.at(-1) + 0.01 && m >= 24 && m <= 72 && Number.isFinite(m), `${x.id} ${b} ${m}`);
    assert.equal(topLine(s.parts[0].notes).length, s.parts[0].notes.length, x.id);
  }
});

test('曲集の読み方：分数の長さ・弱起・途中で変わる拍子', () => {
  assert.deepEqual(readMelody('C4:1/2 r:1/2|D#4 Bb3:3/2', 3), [[3, 0.5, 60], [4, 1, 63], [5, 1.5, 58]]);
  assert.throws(() => readMelody('H4'));
  const d = bookSong(BOOK.find((x) => x.id === 'dokokade'));
  assert.deepEqual(d.barAt.slice(0, 5), [0, 4, 8, 10, 14]);
  const t = bookSong(BOOK.find((x) => x.id === 'troika'));
  assert.equal(t.parts[0].notes[0][0], 3.5);
});
