// 譜面を文字にして読むための表示。ふだんは何も出さない。読みたい曲の id を SHOW に書いて node --test tests/drumView.test.js
//   D = ドン、k = カッ（2 つ重ねたら大きい音）、~ = 連打、. = 休み。1 拍ごとに空けて書く。行の頭は小節の番号と heat
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SONGS } from '../src/core/songs.js';
import { BOOK } from '../src/data/songbook.js';
import { bookSong } from '../src/core/songbook.js';
import { drumChart } from '../src/core/drumChart.js';

const SHOW = ['furusato', 'shojoji', 'korobeiniki', 'hamabe', 'kiyoshi', 'unmei', 'habanera', 'turk-mozart', 'oshogatsu', 'jingle'];
const LEVELS = ['normal', 'hard'];
const BARS = 24; // はじめの何小節を出すか

export function textOf(c) {
  const ticks = c.notes.map((n) => Math.round(n.b * 12));
  const s2b = new Map(c.beats.map((s, i) => [s.toFixed(4), i]));
  const starts = c.bars.map((s) => s2b.get(s.toFixed(4)));
  return starts.map((from, i) => {
    const to = starts[i + 1] ?? c.beats.length;
    const out = [];
    for (let g = from; g < to; g++) {
      const here = c.notes.filter((_, j) => ticks[j] >= g * 12 && ticks[j] < g * 12 + 12);
      const offs = here.map((n) => Math.round(n.b * 12) - g * 12);
      const step = [12, 6, 4, 3, 2, 1].find((x) => offs.every((t) => t % x === 0));
      let text = '';
      for (let t = 0; t < 12; t += step) {
        const n = here[offs.indexOf(t)];
        const mark = n && (n.kind === 'don' ? 'D' : 'k').repeat(n.big ? 2 : 1);
        const s = c.beats[g] + ((c.beats[g + 1] ?? c.length) - c.beats[g]) * (t / 12);
        const held = c.notes.some((x) => x.end != null && x.s < s - 0.01 && x.end > s + 0.01);
        text += mark ? mark + (n.end != null ? '~' : '') : held ? '~' : '.';
      }
      out.push(text);
    }
    const p = c.phrases.findLast((x) => x.s <= c.bars[i] + 0.01);
    return `${String(i + 1).padStart(3)} h${p.heat} ${out.join(' ')}`;
  });
}

test('譜面の文字の表示', () => {
  const all = [...SONGS, ...BOOK.map(bookSong)];
  for (const id of SHOW) {
    const song = all.find((s) => s.id === id);
    assert.ok(song, id);
    for (const level of LEVELS) {
      const c = drumChart(song, { level });
      const lines = textOf(c).slice(0, BARS);
      const rows = [];
      for (let i = 0; i < lines.length; i += 2) rows.push(lines.slice(i, i + 2).join('   |'));
      console.log(`${song.title}・${level}・${c.feel}・★${c.stars}・${(c.notes.length / c.length).toFixed(2)}/秒・heat ${c.phrases.map((p) => p.heat).join('')}\n${rows.join('\n')}`);
    }
  }
  assert.equal(textOf(drumChart(SONGS[0], { level: 'easy' })).length, drumChart(SONGS[0], { level: 'easy' }).bars.length);
});
