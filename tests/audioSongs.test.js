// 音源の曲：ファイルの見分け・中の題と歌手・置き場（しまえない環境での動き）・曲の棚
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAudio, printOf, tagsOf } from '../src/core/audioTags.js';
import { addAudio, audioEar, audioFile, audioRows, audioSong, clearAudio, findAudio, fixAudio, loadAudio, removeAudio, restoreAudio } from '../src/core/audioStore.js';
import { makeShelf } from '../src/core/songShelf.js';
import { stars } from '../src/core/drumChart.js';
import { hear } from '../src/core/listen/index.js';
import { FIXES } from '../src/core/listen/grid.js';
import { RATE, band, wav, wave } from './lib/synth.js';

const utf8 = (s) => [...new TextEncoder().encode(s)];
const latin = (s) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const safe = (n) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const utf16 = (s) => [0xff, 0xfe, ...[...s].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])];
/** ID3v2：frames = [[名前, 中身], …] */
const id3 = (ver, frames, { pad = 20 } = {}) => {
  const body = frames.flatMap(([id, data]) => [...latin(id), ...(ver === 2 ? u32(data.length).slice(1) : ver === 4 ? safe(data.length) : u32(data.length)), ...(ver === 2 ? [] : [0, 0]), ...data]);
  const all = [...body, ...new Array(pad).fill(0)];
  return new Uint8Array([...latin('ID3'), ver, 0, 0, ...safe(all.length), ...all, 0xff, 0xfb, 0x90, 0x00]);
};
const box = (id, ...body) => { const b = body.flat(); return [...u32(b.length + 8), ...latin(id), ...b]; };

test('ファイルの見分け：名前・種類・中身', () => {
  for (const x of ['a.mp3', 'a.M4A', 'b.aac', 'b.wav', 'c.flac', 'c.ogg', 'd.opus', 'd.mp4', 'e.mov']) assert.ok(isAudio(x), x);
  for (const x of ['a.mid', 'a.midi', 'a.musicxml', 'a.mxl', 'a.pdf', 'a']) assert.ok(!isAudio(x), x);
  assert.ok(isAudio('曲', 'audio/mpeg') && isAudio('曲', 'video/mp4') && !isAudio('曲', 'audio/midi'));
  assert.ok(isAudio('曲', '', wav(wave(0.01)).subarray(0, 12)));
  assert.ok(!isAudio('曲', '', new Uint8Array(latin('RIFF0000RMID'))), 'MIDI の入った RIFF は、いままでどおり');
});

test('題と歌手：ID3 の 2.2・2.3・2.4、いろいろな字の書き方。画像は読み飛ばす', () => {
  const cover = ['APIC', new Array(5000).fill(7)];
  assert.deepEqual(tagsOf(id3(3, [cover, ['TIT2', [1, ...utf16('ためしの歌')]], ['TPE1', [1, ...utf16('ためしの人')]]]), 'x.mp3'), { title: 'ためしの歌', artist: 'ためしの人' });
  assert.deepEqual(tagsOf(id3(4, [['TPE1', [3, ...utf8('だれか')]], ['TIT2', [3, ...utf8('新しい形'), 0, ...utf8('二つめ')]]]), 'x.mp3'), { title: '新しい形', artist: 'だれか' });
  assert.deepEqual(tagsOf(id3(2, [['TT2', [0, ...latin('Old form')]]]), 'x.mp3'), { title: 'Old form', artist: '' });
  assert.equal(tagsOf(id3(3, [['TIT2', [0, 0x82, 0xcc, 0x82, 0xe7]]]), 'x.mp3').title, 'のら', '書き方の印が無い日本語（Shift_JIS）');
});
test('題と歌手：ID3v1・MP4・無いとき・壊れているとき', () => {
  const old = new Uint8Array(400);
  old.set(latin('TAG'), 272);
  old.set(latin('Tail title'), 275);
  old.set(latin('Tail artist'), 305);
  assert.deepEqual(tagsOf(old, 'x.mp3'), { title: 'Tail title', artist: 'Tail artist' });
  const item = (id, s) => box(id, box('data', u32(1), u32(0), utf8(s)));
  const meta = (gap) => box('moov', box('mvhd', new Array(20).fill(0)), box('udta', box('meta', gap ? [0, 0, 0, 0] : [], box('hdlr', new Array(24).fill(0)), box('ilst', item('\xa9ART', '歌う人'), item('covr', 'x'.repeat(99)), item('\xa9nam', '箱の中の歌')))));
  for (const gap of [true, false]) assert.deepEqual(tagsOf(new Uint8Array([...box('ftyp', latin('M4A 0000')), ...box('mdat', new Array(50).fill(1)), ...meta(gap)]), 'x.m4a'), { title: '箱の中の歌', artist: '歌う人' });
  assert.deepEqual(tagsOf(wav(wave(0.1)), 'ファイルの名前.wav'), { title: 'ファイルの名前', artist: '' });
  assert.equal(tagsOf(new Uint8Array(latin('ID3')), 'こわれた.mp3').title, 'こわれた');
  assert.equal(tagsOf(new Uint8Array([...box('ftyp', latin('M4A 0000')), 0xff, 0xff, 0xff, 0xff, ...latin('moov')]), 'こわれた.m4a').title, 'こわれた');
  assert.equal(tagsOf(new Uint8Array(0), '').title, '読み込んだ曲');
});

test('置き場：しまえない環境でも、このタブの中では遊べる。直す・消す・元に戻す・全部消す', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await loadAudio();
  assert.deepEqual(audioRows(), []);
  const x = wave(40);
  band(x, { beats: 72, beat: (k) => 0.2 + k * 0.5 });
  const bytes = wav(x);
  const print = printOf(bytes);
  const file = new Blob([bytes]);
  const { id, kept } = await addAudio(file, { title: 'ためし', by: 'だれか', print, ear: hear(x, RATE) });
  assert.equal(kept, false);
  assert.match(id, /^au-/);
  assert.equal(findAudio(print).id, id);
  assert.equal(findAudio('ほか'), null);
  assert.equal(await audioFile(id), file);
  const shelf = makeShelf([], () => [], { rows: audioRows, song: audioSong });
  assert.deepEqual(shelf.list()[0], { id, title: 'ためし', by: 'だれか', yomi: '', genre: 'own', own: true });
  assert.ok(shelf.has(id) && !shelf.has('au-none'));
  const song = shelf.song(id);
  assert.equal(shelf.song(id), song, '同じ曲は同じもの');
  assert.ok(stars(song, 'easy') >= 1 && stars(song, 'expert') >= 5);
  await fixAudio(id, FIXES.double(audioEar(id).grid));
  assert.ok(Math.abs(shelf.song(id).tempos[0][1] - 2 * song.tempos[0][1]) < 1e-6, '直すと、曲が作り直される');
  const was = removeAudio(id);
  assert.ok(!shelf.has(id) && !audioRows().length);
  restoreAudio(was);
  t.mock.timers.tick(60000);
  assert.ok(shelf.has(id) && await audioFile(id) === file, '元に戻せる');
  removeAudio(id);
  t.mock.timers.tick(60000);
  assert.equal(await audioFile(id), null);
  await addAudio(file, { title: 'もう 1 つ', by: '', print, ear: hear(x, RATE) });
  assert.equal(audioRows()[0].by, '読み込んだ音源');
  await clearAudio();
  assert.deepEqual(audioRows(), []);
});
