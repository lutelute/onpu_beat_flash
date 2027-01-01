// 旋律と和音がぶつかっていないか（数え方は tests/lib/harmony.js。悪い順に見るには tests/shots/harmony.mjs）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK } from '../src/data/songbook.js';
import { SCORES } from '../src/data/scores.js';
import { bookSong } from '../src/core/songbook.js';
import { drumChart } from '../src/core/drumChart.js';
import { arrange } from '../src/core/arrange.js';
import { CLASSIC } from '../src/core/arrangeKit.js';
import { harmonyOf } from './lib/harmony.js';

// 全パートの曲に入れ替えた曲の、前の短い形（オフライン版だけで使う）は数えない
const songs = BOOK.filter((x) => !SCORES[x.id]).map(bookSong);

test('長い音が、和音の音と半音でぶつかる割合は、どの曲も 0.05 より小さい', () => {
  assert.ok(songs.length >= 170, `${songs.length} 曲`);
  const bad = songs.map((s) => [s.id, harmonyOf(s)]).filter(([, h]) => h.long >= 0.05);
  assert.deepEqual(bad.map(([id, h]) => `${id} ${h.long.toFixed(2)}：${h.bad.map((x) => x.bar)} 小節`), []);
});

test('和音に入っていない旋律の音：根音と五度だけで鳴らす曲のほかは、3 割 5 分まで', () => {
  const thin = (s) => s.genre === 'W' || s.feel === 'matsuri' || s.chords.some((c) => c.tones.length === 2);
  const bad = songs.filter((s) => !thin(s)).map((s) => [s.id, harmonyOf(s).out]).filter(([id, x]) => x > 0.35 && id !== 'usagi-dance'); // 兎のダンスは、F の和音の上で第六音と第二音を歌う、もとからの形
  assert.deepEqual(bad, []);
});

test('数え方：わざとぶつけた和音は見つかる', () => {
  const one = (m, c) => harmonyOf({ id: 'x', feel: 'march', genre: 'K', main: 0, tempos: [[0, 120]], barAt: [0, 4], parts: [{ notes: m }], chords: c });
  const C = { b: 0, d: 4, root: 0, tones: [0, 4, 7] };
  assert.equal(one([[0, 4, 65]], [C]).long, 1); // ファ と ミ
  assert.equal(one([[0, 2, 64], [2, 2, 62]], [C]).long, 0);
  assert.equal(one([[0, 4, 65]], [{ ...C, d: 2 }, { ...C, b: 2, d: 2, root: 5 }]).long, 0.5);
  assert.ok(Math.abs(one([[0, 2, 64], [2, 2, 62]], [C]).out - 0.4) < 1e-9);
});

test('全パートの楽譜が無い 7 曲：弦・木管・ピアノだけ。太鼓は行進曲の小太鼓だけで、ベースやギターは使わない', () => {
  const OK = new Set(['violin', 'cello', 'strings', 'pizz', 'flute', 'oboe', 'clarinet', 'piano', 'orch']);
  assert.equal(Object.keys(CLASSIC).length, 7);
  for (const id of Object.keys(CLASSIC)) {
    const song = songs.find((s) => s.id === id);
    const list = arrange(song, drumChart(song));
    assert.ok(list.every((e) => OK.has(e.inst) && e.role !== 'harm'), id);
    assert.ok(list.every((e) => !e.hit || (e.hit === 'snare' && song.genre === 'M')), id);
  }
});
