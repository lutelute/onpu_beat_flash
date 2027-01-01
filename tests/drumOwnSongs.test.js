// 読み込んだ MIDI の曲で、譜面・判定・楽譜の書き方が最後まで通る（いろいろな形の小さな MIDI を、ここで作る）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMidi } from '../src/core/midiFile.js';
import { checkSong, songFromMidi } from '../src/core/songs.js';
import { DRUM_LEVELS, drumChart } from '../src/core/drumChart.js';
import { makeDrumGame } from '../src/core/drumGame.js';
import { countIn, makeCues } from '../src/core/drumRun.js';
import { notate } from '../src/core/drumNotation.js';

const PPQ = 480;
const vlq = (n) => {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
};
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (id, body) => [...[...id].map((c) => c.charCodeAt(0)), ...u32(body.length), ...body];
/** [拍, 中身] の並び → トラック */
function track(events) {
  let at = 0;
  const body = events.slice().sort((a, b) => a[0] - b[0]).flatMap(([b, data]) => {
    const tick = Math.round(b * PPQ);
    const out = [...vlq(tick - at), ...data];
    at = tick;
    return out;
  });
  return chunk('MTrk', [...body, 0, 0xff, 0x2f, 0]);
}
const tempo = (b, bpm) => [b, [0xff, 0x51, 3, ...u32(Math.round(6e7 / bpm)).slice(1)]];
const meter = (num) => [0, [0xff, 0x58, 4, num, 2, 24, 8]];
const notes = (list, ch = 0) => list.flatMap(([b, d, ...ms]) => ms.flatMap((m) => [[b, [0x90 | ch, m, 90]], [b + d, [0x80 | ch, m, 0]]]));
const midi = (head, ...tracks) => new Uint8Array([...chunk('MThd', [0, 1, 0, tracks.length + 1, PPQ >> 8, PPQ & 255]), ...track(head), ...tracks.flatMap(track)]);
const line = (n, step = 1, from = 0) => Array.from({ length: n }, (_, i) => [from + i * step, step * 0.9, 60 + ((i * 5) % 12)]);

const SONGS = {
  テンポが途中で変わる: midi([tempo(0, 120), tempo(16, 72), tempo(32, 150)], notes(line(96, 0.5))),
  '3拍子': midi([tempo(0, 132), meter(3)], notes(line(60))),
  前に休みがある: midi([tempo(0, 100)], notes(line(48, 1, 10))),
  格子からずれている: midi([tempo(0, 110)], notes(line(120, 0.5).map(([b, d, m], i) => [Math.max(0, b + 0.07 * Math.sin(i * 1.7)), d, m]))),
  '5連符と細かい音': midi([tempo(0, 60)], notes([...line(40, 0.2), ...line(64, 0.125, 8), ...line(8, 1, 16)])),
  和音だけ: midi([tempo(0, 90)], notes(Array.from({ length: 24 }, (_, i) => [i * 2, 1.8, 48 + (i % 4), 52 + (i % 4), 55 + (i % 4)]))),
  '10分ある': midi([tempo(0, 120)], notes(line(1200))),
  打楽器もある: midi([tempo(0, 120)], notes(line(64)), notes(line(128, 0.5).map(([b, d]) => [b, d, 36]), 9)),
};

for (const [name, bytes] of Object.entries(SONGS)) {
  test(`読み込んだ MIDI：${name}`, () => {
    const song = songFromMidi(parseMidi(bytes), `${name}.mid`);
    assert.deepEqual(checkSong(JSON.parse(JSON.stringify(song))), song, '保存して読み戻しても同じ');
    for (const level of Object.keys(DRUM_LEVELS)) {
      const c = drumChart(song, { level });
      assert.ok(c.notes.length > 4, `${level} 音がある`);
      const last = c.measures.at(-1);
      assert.equal(last.b + last.len, c.beats.length);
      // 楽譜：音が抜けず、小節がちょうど
      const list = notate(c.notes, c.measures);
      assert.deepEqual(list.flatMap((m) => m.items.flatMap((it) => (it.tied ? [] : it.notes ?? []))), c.notes, `${level} 楽譜に全部の音`);
      for (const m of list) assert.ok(Math.abs(m.items.reduce((s, it) => s + it.ticks, 0) - m.len * 12) < 1e-6);
      // 数え終わってから曲が始まる
      const count = countIn(c, song);
      assert.ok(count.end <= Math.min(c.notes[0].s, c.music[0].s) + 1e-6, `${level} 数え`);
      assert.ok(makeCues(c, count).length > c.music.length);
      // ぴったり叩けばフルコンボ
      const game = makeDrumGame({ notes: c.notes, time: (s) => s, level });
      for (const n of c.notes) if (n.end == null) { game.sweep(n.s); game.press(n.kind, n.s); }
      game.sweep(Infinity);
      assert.equal(game.score().tally.miss, 0, `${level} Miss なし`);
    }
  });
}

test('読み込んだ MIDI：途中の拍から始まる曲も、小節線の場所がもとのまま', () => {
  const song = songFromMidi(parseMidi(SONGS['前に休みがある']), 'x.mid');
  assert.equal(song.parts[0].notes[0][0], 0);
  assert.deepEqual(song.barAt.slice(0, 3), [0, 2, 6], '10 拍めから始まる 4 拍子：はじめの小節は 2 拍');
});
