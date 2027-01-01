// バンドの音量の計算（core/bandMix.js）。ほんとうの強さは、ブラウザで書き出して測る（tests/shots/band.mjs と通しテスト）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { BOOK } from '../src/data/songbook.js';
import { bookSong } from '../src/core/songbook.js';
import { SONGS } from '../src/core/songs.js';
import { drumChart } from '../src/core/drumChart.js';
import { arrange } from '../src/core/arrange.js';
import { INST, gainOf, mixOf, rowOf } from '../src/core/bandMix.js';

const INDEX = JSON.parse(readFileSync(new URL('../public/sounds/index.json', import.meta.url), 'utf8'));

test('どの楽器にも音量の表と mp3 があり、録音は頭の「カチ」のあとにある', () => {
  assert.deepEqual(Object.keys(INST).sort(), Object.keys(INDEX.files).sort());
  for (const [name, rows] of Object.entries(INDEX.files)) {
    assert.ok(existsSync(new URL(`../public/sounds/${name}.mp3`, import.meta.url)), name);
    assert.ok(INST[name].length === 5 && INST[name].every(Number.isFinite) && Math.abs(INST[name][1]) <= 0.5, name);
    assert.ok(rows[0][1] >= 0.2 && rows.every((r, i) => !i || r[1] >= rows[i - 1][1] + rows[i - 1][2]), name);
  }
  for (const name of INDEX.hold) assert.ok(INST[name][4] > 0, `${name} はやわらかく立ち上げる`);
});

test('いちばん近い高さの録音を使い、強い音ほど大きく、高さのむらはならす', () => {
  const rows = INDEX.files.piano;
  assert.equal(rowOf(rows, { midi: 61 })[0], 60);
  assert.equal(rowOf(rows, { midi: 63 })[0], 64);
  assert.equal(rowOf(INDEX.files.kit, { hit: 'hat' })[0], 'hat');
  const loud = (midi, vel) => { const e = { inst: 'piano', midi, vel }; const r = rowOf(rows, e); return gainOf(rows, r, e) * r[3]; };
  assert.ok(loud(60, 0.8) > loud(60, 0.4) * 1.5);
  const all = rows.map((r) => loud(r[0], 0.7));
  const raw = rows.map((r) => r[3]);
  assert.ok(Math.max(...all) / Math.min(...all) < 1.5 && Math.max(...raw) / Math.min(...raw) > 3);
});

test('全部の曲で、旋律と伴奏の音量が、極端にならない', () => {
  for (const song of [...SONGS, ...BOOK.map(bookSong)]) {
    const chart = drumChart(song);
    const { main, back } = mixOf(arrange(song, chart), INDEX, chart.music);
    assert.ok(main > 0.4 && main < 4, `${song.id} ${main}`);
    assert.ok(back >= main * 0.29 && back <= main * 1.21, `${song.id} ${back / main}`);
  }
});
