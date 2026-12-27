import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMidi } from '../src/core/midiFile.js';
import { SONGS, songFromMidi, planSong, songQuestions, clockOf, topLine, checkSong } from '../src/core/songs.js';
import { CLEFS, CLEF_ORDER, RANGES, midiOfStep } from '../src/core/music.js';

// ---- 手で作る MIDI ファイル ----
const vlq = (n) => {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
};
const str = (s) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (id, body) => [...str(id), ...u32(body.length), ...body];
const head = (format, n, div) => chunk('MThd', [0, format, 0, n, div >> 8, div & 255]);
const meta = (dt, type, data) => [...vlq(dt), 0xff, type, ...vlq(data.length), ...data];
const END = meta(0, 0x2f, []);
export const file = (format, div, ...tracks) => new Uint8Array([...head(format, tracks.length, div), ...tracks.flatMap((t) => chunk('MTrk', t))]);

test('MIDI：音符・テンポ・調号・名前を読む（命令の省略と、強さ 0 の終わりも）', () => {
  const m = parseMidi(file(0, 96, [
    ...meta(0, 0x03, [...new TextEncoder().encode('主旋律')]),
    ...meta(0, 0x51, [0x07, 0xa1, 0x20]), // 120
    ...meta(0, 0x59, [255, 0]), // ♭1
    ...vlq(0), 0x90, 60, 100,
    ...vlq(96), 60, 0, // 省略 + 強さ 0
    ...vlq(0), 64, 90,
    ...vlq(48), 0x80, 64, 0,
    ...vlq(0), 0xc0, 5,
    ...vlq(0), 0x91, 40, 80,
    ...vlq(96), 0x81, 40, 0,
    ...END,
  ]));
  assert.equal(m.tracks.length, 2, 'チャンネルごとに分ける');
  assert.equal(m.tracks[0].name, '主旋律');
  assert.deepEqual(m.tracks[0].notes.map((n) => [n.t, n.d, n.midi]), [[0, 1, 60], [1, 0.5, 64]]);
  assert.deepEqual(m.key, { fifths: -1, minor: false });
  assert.equal(Math.round(m.tempos[0].bpm), 120);
});

test('MIDI：Shift_JIS の名前・終わりの無い音・途中で切れたファイル', () => {
  const sjis = [0x83, 0x81, 0x83, 0x8d]; // メロ
  const body = [...meta(0, 0x03, sjis), ...vlq(0), 0x90, 72, 100, ...vlq(480), 74, 100, ...vlq(480), 0xb0, 7, 100];
  const m = parseMidi(file(1, 480, body));
  assert.equal(m.tracks[0].name, 'メロ');
  assert.ok(m.tracks[0].notes.every((n) => n.d > 0));
  const whole = file(1, 480, body);
  assert.ok(parseMidi(whole.slice(0, whole.length - 3)).tracks[0].notes.length === 2, 'あるところまで読む');
});

test('MIDI：違うファイル・壊れたファイルは、読める文の Error になる（止まらない）', () => {
  for (const bad of [new Uint8Array(0), new Uint8Array(str('hello world, not midi')), file(3, 96, []), file(0, 0, []), new Uint8Array(5 * 1024 * 1024)]) {
    assert.throws(() => parseMidi(bad), (e) => /[ぁ-んァ-ン]/.test(e.message));
  }
  assert.throws(() => songFromMidi(parseMidi(file(0, 96, [...END]))), /弾ける音符/);
  // でたらめな中身でも、例外か結果のどちらかで必ず終わる
  let a = 1;
  const rnd = () => (a = (a * 48271) % 2147483647) % 256;
  for (let k = 0; k < 400; k++) {
    try {
      songFromMidi(parseMidi(file(1, 96, Array.from({ length: 300 }, rnd))));
    } catch (e) {
      assert.ok(e instanceof Error);
    }
  }
});

test('MIDI → 曲：打楽器を除き、主旋律を選び、保存して読み戻しても同じ', () => {
  const part = (ch, midi, n, name) => [
    ...meta(0, 0x03, str(name)),
    ...Array.from({ length: n }, (_, i) => [...vlq(i ? 0 : 192), 0x90 | ch, midi + (i % 5), 90, ...vlq(96), 0x80 | ch, midi + (i % 5), 0]).flat(), ...END,
  ];
  const song = songFromMidi(parseMidi(file(1, 96, part(0, 40, 30, 'Bass'), part(9, 36, 30, 'Drums'), part(1, 72, 30, 'Melody'))), 'うた.mid');
  assert.equal(song.title, 'うた');
  assert.equal(song.parts.length, 2);
  assert.equal(song.parts[song.main].name, 'Melody');
  assert.equal(song.parts[0].notes[0][0], 0, '頭の空白を詰める');
  assert.deepEqual(checkSong(JSON.parse(JSON.stringify(song))), song);
  for (const bad of [null, {}, { ...song, parts: [] }, { ...song, parts: [{ name: 'x', notes: [['a', 1, 2]] }] }]) assert.equal(checkSong(bad), null);
});

test('はじめから入っている曲：番号が重ならず、伴奏が旋律と同じ長さで、音階の音から大きく外れない', () => {
  assert.equal(new Set(SONGS.map((s) => s.id)).size, SONGS.length);
  assert.ok(SONGS.length >= 9);
  for (const s of SONGS) {
    const end = (p) => Math.max(...p.notes.map(([t, d]) => t + d));
    assert.ok(Math.abs(end(s.parts[0]) - end(s.parts[1])) <= 1.4, `${s.title}: ${end(s.parts[0])} と ${end(s.parts[1])}`);
    assert.equal(end(s.parts[0]) <= Math.ceil(end(s.parts[1]) / 1), true);
    for (const [, , m] of s.parts[0].notes) assert.ok(m >= 60 - 2 && m <= 81, `${s.title} ${m}`);
  }
});

test('拍 → 秒：テンポが途中で変わる', () => {
  const c = clockOf([[0, 60], [4, 120]]);
  assert.equal(c(2), 2);
  assert.equal(c(4), 4);
  assert.equal(c(6), 5);
});

test('曲の並び：間隔をあけて間引き、間引いた音と伴奏は「おまけ」になる。順番どおりで、数の上限も守る', () => {
  assert.deepEqual(topLine([[0, 1, 60], [0, 1, 64], [1, 1, 62]]).map((x) => x[2]), [64, 62]);
  for (const s of SONGS) for (const density of ['easy', 'normal', 'full']) for (const length of ['n32', 'n64', 'all']) for (const rate of [0.75, 1, 1.25]) {
    const p = planSong(s, { density, length, rate });
    const gap = { easy: 1.48, normal: 0.83, full: 0.13 }[density];
    assert.equal(p.notes[0].t, 0);
    for (let i = 1; i < p.notes.length; i++) assert.ok(p.notes[i].t - p.notes[i - 1].t >= gap - 1e-9);
    if (length === 'n32') assert.ok(p.notes.length <= 32);
    assert.ok(p.finale.reduce((a, b) => a + b, 0) < p.notes.length);
    for (const n of p.notes) {
      assert.ok(n.tail.length <= 14);
      assert.ok(n.tail.every((x) => x.t >= 0 && x.t <= 6 && x.d > 0));
    }
    if (density === 'full' && length === 'all') assert.equal(p.notes.length, s.parts[0].notes.length, `${s.title} は全部の音が出る`);
  }
  const all = planSong(SONGS[0], { density: 'full', length: 'all' });
  assert.ok(all.notes.some((n) => n.tail.length > 0), '伴奏が付く');
});

test('曲の音を五線に置く：どの音部記号でも加線 1 本までに入り、音名はもとの曲と同じ', () => {
  for (const s of SONGS) {
    const p = planSong(s, { density: 'full', length: 'all' });
    for (const clef of CLEF_ORDER) for (const signature of [false, true]) {
      const ask = songQuestions(p, { signature });
      for (const n of p.notes) {
        const q = ask(n, clef);
        const pos = q.prompt.step - CLEFS[clef].bottom;
        assert.ok(pos >= RANGES.ledger1.lo && pos <= RANGES.ledger1.hi);
        assert.equal(Number(q.answer), n.midi % 12);
        assert.equal(q.sound[0].midi[0], n.midi, 'もとの高さで鳴る');
      }
    }
    const q = songQuestions(p, { answer: 'piano' })(p.notes[0], 'bass');
    assert.equal(Number(q.answer), midiOfStep(q.prompt.step, q.prompt.acc));
    assert.equal(q.sound[0].midi[0], Number(q.answer), '高さまで答えるときは、書いた高さで鳴る');
  }
});

test('読み込んだ曲の置き場：新しい順に 20 曲まで。無い番号は、はじめの曲。全部消せる', async () => {
  const { addSong, removeSong, clearSongs, mySongs, songById, hasSong, MAX_SONGS } = await import('../src/core/songStore.js');
  clearSongs();
  const own = (i) => ({ ...songFromMidi(parseMidi(file(0, 96, [...vlq(0), 0x90, 60 + (i % 12), 90, ...vlq(96), 0x80, 60 + (i % 12), 0, ...vlq(0), 0x90, 64, 90, ...vlq(96), 0x80, 64, 0, ...END])), `曲${i}.mid`), id: `my${i}` });
  for (let i = 0; i < MAX_SONGS + 3; i++) addSong(own(i));
  assert.equal(mySongs().length, MAX_SONGS);
  assert.equal(mySongs()[0].id, `my${MAX_SONGS + 2}`);
  assert.ok(!hasSong('my0'));
  removeSong(`my${MAX_SONGS + 2}`);
  assert.equal(songById(`my${MAX_SONGS + 2}`).id, SONGS[0].id);
  clearSongs();
  assert.equal(mySongs().length, 0);
});
