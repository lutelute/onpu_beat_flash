// 歌謡曲ふうのバンドの音が、2.11.0 から変わっていないこと（曲ごとの指紋 tests/lib/bandPrints.js と比べる）
// 2.12.0 で、わざと和音を直した曲（REHARMONIZED）だけは、音が変わってよい。譜面・旋律は、どの曲も変えない（listen.test.js でも見ている）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BOOK } from '../src/data/songbook.js';
import { bookSong } from '../src/core/songbook.js';
import { SONGS } from '../src/core/songs.js';
import { drumChart } from '../src/core/drumChart.js';
import { arrange } from '../src/core/arrange.js';
import { mixOf } from '../src/core/bandMix.js';
import { PRINTS, REHARMONIZED } from './lib/bandPrints.js';

const INDEX = JSON.parse(readFileSync(new URL('../public/sounds/index.json', import.meta.url), 'utf8'));
const print = (song) => {
  const chart = drumChart(song);
  const events = arrange(song, chart);
  return createHash('sha256').update(JSON.stringify([events, mixOf(events, INDEX, chart.music)])).digest('hex').slice(0, 8);
};

test('和音を直した曲のほかは、編曲も音量も 2.11.0 と 1 つも変わらない', () => {
  const now = Object.fromEntries([...SONGS, ...BOOK.map(bookSong)].map((s) => [s.id, print(s)]));
  assert.deepEqual(Object.keys(now).sort(), Object.keys(PRINTS).sort());
  const changed = Object.keys(now).filter((id) => now[id] !== PRINTS[id]);
  assert.deepEqual(changed.filter((id) => !REHARMONIZED.includes(id)), [], '直していない曲の音が変わった');
  assert.deepEqual(REHARMONIZED.filter((id) => !changed.includes(id)), [], '直したはずの曲が、もとのまま');
});
