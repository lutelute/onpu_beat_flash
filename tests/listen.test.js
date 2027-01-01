// 曲の聞き取り：数式で作った波形で、速さ・拍・小節の頭・譜面のもとを確かめる（録音した楽器で作った曲での確かめは tests/e2e/smoke.mjs）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { RATE, band, hit, note, wave } from './lib/synth.js';
import { hear } from '../src/core/listen/index.js';
import { FIXES, gridClock, gridFromTaps, moveHead } from '../src/core/listen/grid.js';
import { cutOf, firstVerse, songOfEar } from '../src/core/listen/song.js';
import { DRUM_LEVELS, drumChart } from '../src/core/drumChart.js';
import { makeDrumGame } from '../src/core/drumGame.js';
import { countIn, resumeCount } from '../src/core/drumRun.js';
import { notate } from '../src/core/drumNotation.js';
import { SONGS, clockOf } from '../src/core/songs.js';
import { bookSong } from '../src/core/songbook.js';
import { BOOK } from '../src/data/songbook.js';

const mid = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
/** 正解の拍と、聞き取った格子のずれ（秒） */
const offs = (ear, truth) => { const c = gridClock(ear.grid); return truth.map((t) => { const b = c.beat(t); return Math.abs(c.sec(Math.round(b)) - t); }); };
const near = (a, b, e, msg) => assert.ok(Math.abs(a - b) <= e, `${msg}：${a} と ${b}`);
const steady = (bpm, from = 0) => (k) => from + (k * 60) / bpm;
const headOf = (ear, t, bar) => { const b = gridClock(ear.grid).beat(t); return ((Math.round(b) % bar) + bar) % bar; };

test('カチ音だけ：速さが 0.1% 以内、拍が 15 ミリ秒以内', () => {
  for (const bpm of [92.5, 120, 143.27]) {
    const x = wave(40);
    const beat = steady(bpm, 0.31);
    const truth = [];
    for (let k = 0; beat(k) < 39.5; k++) { hit(x, beat(k), 'click', k % 4 ? 0.4 : 0.6); truth.push(beat(k)); }
    const ear = hear(x, RATE);
    near(ear.grid.tempos[0][1], bpm, bpm * 0.001, '速さ');
    assert.ok(mid(offs(ear, truth)) < 0.015, `ずれ ${mid(offs(ear, truth))}`);
  }
});

test('小さなバンド：速さ・拍・4 拍子・小節の頭', () => {
  for (const bpm of [76, 104, 128.4, 168]) {
    const x = wave(40);
    const beat = steady(bpm, 0.2);
    const beats = Math.floor(39 * bpm / 60 / 4) * 4;
    band(x, { beats, beat });
    const ear = hear(x, RATE);
    near(ear.grid.tempos[0][1], bpm, bpm * 0.001, '速さ');
    assert.ok(mid(offs(ear, Array.from({ length: beats }, (_, k) => beat(k)))) < 0.015);
    assert.equal(ear.grid.bar, 4);
    assert.equal(headOf(ear, beat(0), 4), 0, `${bpm} 小節の頭`);
  }
});

test('低い音と高い音の交互：低い音が頭の側、和音の変わり目が小節の頭', () => {
  const x = wave(50);
  const beat = steady(112, 0.5);
  for (let k = 0; k < 84; k++) {
    hit(x, beat(k), k % 2 ? 'hat' : 'kick', 0.4);
    if (k % 4 === 0) note(x, beat(k), 2, [60, 65, 67, 62][(k / 4) % 4], 0.15);
  }
  const ear = hear(x, RATE);
  near(ear.grid.tempos[0][1], 112, 0.112, '速さ');
  assert.equal(headOf(ear, beat(0), 4), 0);
});

test('3 拍子', () => {
  const x = wave(60);
  const beat = steady(132, 0.1);
  band(x, { beats: 126, beat, bar: 3 });
  const ear = hear(x, RATE);
  near(ear.grid.tempos[0][1], 132, 0.132, '速さ');
  assert.equal(ear.grid.bar, 3);
  assert.equal(headOf(ear, beat(0), 3), 0);
});

test('はねるリズム：3 つ割りの曲として譜面にする', () => {
  const x = wave(50);
  const beat = steady(116, 0.1);
  band(x, { beats: 92, beat, swing: 2 / 3 });
  const ear = hear(x, RATE);
  near(ear.grid.tempos[0][1], 116, 0.116, '速さ');
  const song = songOfEar(ear);
  assert.equal(song.tri, true);
  for (const [b] of song.parts[0].notes) assert.ok(Math.abs(b * 3 - Math.round(b * 3)) < 1e-6);
});

test('はじめに 3 秒の無音：曲は無音のあとから始まり、そこに音を置かない', () => {
  const x = wave(50);
  const beat = steady(120, 3);
  band(x, { beats: 88, beat });
  const ear = hear(x, RATE);
  const song = songOfEar(ear);
  near(song.audio.at, 3, 0.02, '0 拍め');
  const chart = drumChart(song, { level: 'hard' });
  assert.ok(chart.notes[0].s >= -0.02 && chart.notes[0].s < 1);
});

test('途中で速さが変わる：変わったあとも拍に付いていく', () => {
  const x = wave(64);
  const times = [];
  let t = 0.2;
  for (let k = 0; t < 63; k++) { times.push(t); t += 60 / (k < 56 ? 104 : 132); }
  band(x, { beats: times.length - 1, beat: (k) => times[k] ?? times.at(-1) + 0.45 * (k - times.length + 1) });
  const ear = hear(x, RATE);
  const e = offs(ear, times.slice(4, -4));
  assert.ok(mid(e) < 0.02, `中央値 ${mid(e)}`);
  assert.ok(e.filter((v) => v > 0.06).length < e.length * 0.12, `外れた拍 ${e.filter((v) => v > 0.06).length} / ${e.length}`);
  const bpm = (s) => { const c = gridClock(ear.grid); return 60 / (c.sec(Math.round(c.beat(s)) + 1) - c.sec(Math.round(c.beat(s)))); };
  near(bpm(20), 104, 3, '前の速さ');
  near(bpm(50), 132, 4, '後ろの速さ');
});

/** 静かな前奏 → 1 番 → サビ → 間（無音） → サビ の形の曲 */
function formed(seconds = 150) {
  const bpm = 120;
  const x = wave(seconds);
  const beat = steady(bpm, 0);
  const bars = Math.floor(seconds / 2);
  const parts = [];
  for (let m = 0; m < bars; m++) {
    const k = (m % 48);
    const kind = k < 4 ? 'quiet' : k < 20 ? 'verse' : k < 36 ? 'chorus' : k < 38 ? 'rest' : 'verse';
    parts.push(kind);
    const root = [48, 53, 55, 57][m % 4];
    for (let b = 0; b < 4; b++) {
      const at = beat(m * 4 + b);
      if (kind === 'quiet' && b === 0) note(x, at, 1.9, root + 24, 0.03);
      if (kind === 'verse' || kind === 'chorus') {
        const v = kind === 'chorus' ? 1 : 0.45;
        hit(x, at, b % 2 ? 'snare' : 'kick', 0.5 * v);
        if (b === 0) note(x, at, 1.9, root - 12, 0.2 * v);
        note(x, at, 0.3, root + 24 + [0, 4, 7, 4][b], 0.15 * v);
        if (kind === 'chorus') { hit(x, at, 'hat', 0.15); hit(x, at + 0.25, 'hat', 0.15); note(x, at + 0.25, 0.2, root + 31, 0.12); }
      }
    }
  }
  return { x, parts, beat };
}

test('譜面：4 段とも通り、強い音のところにあり、無音の小節に音を置かず、サビがいちばん盛り上がる', () => {
  const { x, parts, beat } = formed();
  const ear = hear(x, RATE);
  const song = songOfEar(ear, ear.grid, { id: 'au-test', title: 'ためし' });
  const at = (s) => parts[Math.floor((s + song.audio.at + 0.05) / 2)];
  const top = song.sections.filter(([, h]) => h === 3);
  assert.ok(top.length && top.every(([b]) => at(clockOf(song.tempos)(b) + 2) === 'chorus'), JSON.stringify(song.sections));
  let before = 0;
  for (const level of Object.keys(DRUM_LEVELS)) {
    const c = drumChart(song, { level });
    assert.ok(c.notes.length > before, `${level} の音の数 ${c.notes.length}`);
    before = c.notes.length;
    assert.ok(c.notes.every((n) => at(n.s) !== 'rest'), `${level} 無音の小節に音がある`);
    const strong = c.notes.filter((n) => at(n.s) === 'chorus');
    for (const n of strong) assert.ok(Math.min(...ear.on.map(([t]) => Math.abs(t - n.s - song.audio.at))) < 0.04 || Number.isInteger(n.b), `${level} ${n.s} に立ち上がりが無い`);
    assert.ok(c.notes.some((n) => n.kind === 'don') && c.notes.some((n) => n.kind === 'ka'));
    const list = notate(c.notes, c.measures);
    assert.deepEqual(list.flatMap((m) => m.items.flatMap((it) => (it.tied ? [] : it.notes ?? []))), c.notes, `${level} 楽譜に全部の音`);
    const count = countIn(c, song);
    assert.ok(count.end <= c.notes[0].s + 1e-6);
    assert.ok(resumeCount(c, count, 40).from >= 37);
    const game = makeDrumGame({ notes: c.notes, time: (s) => s, level });
    for (const n of c.notes) if (n.end == null) { game.sweep(n.s); game.press(n.kind, n.s); }
    game.sweep(Infinity);
    assert.equal(game.score().tally.miss, 0);
  }
  assert.ok(beat(0) === 0);
});

test('バスドラムはドン、小太鼓はカッになる', () => {
  const x = wave(40);
  const beat = steady(100, 0);
  for (let k = 0; k < 64; k++) hit(x, beat(k), k % 2 ? 'snare' : 'kick', 0.5);
  const ear = hear(x, RATE);
  const song = songOfEar(ear);
  const c = drumChart(song, { level: 'normal' });
  const wrong = c.notes.filter((n) => n.end == null && Number.isInteger(n.b) && n.kind !== (Math.round((n.s + song.audio.at) / 0.6) % 2 ? 'ka' : 'don'));
  assert.ok(wrong.length <= c.notes.length * 0.1, `${wrong.length} / ${c.notes.length}`);
});

test('1 番だけ：90 秒ほどの、区切りのよいところまで。短い曲には無い', () => {
  const ear = hear(formed(200).x, RATE);
  const song = songOfEar(ear);
  const s = clockOf(song.tempos)(cutOf(song));
  assert.ok(s >= 60 && s <= 118, `${s} 秒`);
  const one = firstVerse(song);
  assert.equal(firstVerse(song), one);
  assert.ok(Math.abs(drumChart(one).length - s) < 1e-6);
  assert.ok(Math.abs(one.audio.end - s) < 1e-6);
  const short = songOfEar(hear(formed(80).x, RATE));
  assert.equal(cutOf(short), null);
  assert.equal(firstVerse(short), short);
});

test('拍を直す：2 倍・半分・頭をずらす・10 ミリ秒・拍子・自分で叩く', () => {
  const x = wave(50);
  const beat = steady(110, 0.4);
  band(x, { beats: 88, beat });
  const ear = hear(x, RATE);
  const g = ear.grid;
  near(FIXES.double(g).tempos[0][1], 220, 0.3, '2 倍');
  near(FIXES.half(g).tempos[0][1], 55, 0.1, '半分');
  assert.equal(FIXES.double(FIXES.double(g)).tempos[0][1], FIXES.double(g).tempos[0][1], '速くなりすぎるときは、そのまま');
  near(FIXES.shift(g).at - g.at, 60 / 110, 0.001, '頭を 1 拍');
  near(FIXES.late(FIXES.early(FIXES.early(g))).at, g.at - 0.01, 1e-9, '10 ミリ秒');
  assert.equal(FIXES.three(g).bar, 3);
  const moved = { at: 1, bar: 4, tempos: [[0, 120], [8, 60], [12, 90]] };
  for (const k of [-4, 3, 8, 10]) {
    const [a, b] = [gridClock(moved), gridClock(moveHead(moved, k))];
    for (const q of [-2, 0, 5, 9, 13].filter((v) => k < 0 || v >= k)) near(b.sec(q - k), a.sec(q), 1e-9, `置き直し ${k}`);
    near(a.beat(a.sec(9.5)), 9.5, 1e-9, '行って戻る');
  }
  // 手で叩いた時刻は、少しゆれる
  const taps = [0.02, -0.015, 0.01, 0.025, -0.02, 0, 0.015, -0.01].map((e, i) => beat(20 + i) + e);
  const tapped = gridFromTaps(ear.on.map(([t, w]) => ({ t, w })), taps, 4);
  near(tapped.tempos[0][1], 110, 0.11, '叩いた速さ');
  assert.equal(headOf({ grid: tapped }, beat(20), 4), 0);
  assert.ok(mid(offs({ grid: tapped }, Array.from({ length: 88 }, (_, k) => beat(k)))) < 0.02);
  for (const fixed of [FIXES.double(g), FIXES.half(g), FIXES.shift(g), FIXES.three(g), tapped]) {
    for (const level of Object.keys(DRUM_LEVELS)) assert.ok(drumChart(songOfEar(ear, fixed), { level }).notes.length > 4);
  }
});

test('はじめからの曲と曲集の譜面は、2.10.1 から 1 つも変わっていない', () => {
  const h = createHash('sha256');
  for (const s of [...SONGS, ...BOOK.map(bookSong)]) {
    for (const level of Object.keys(DRUM_LEVELS)) {
      const { notes, phrases, stars, length } = drumChart(s, { level });
      h.update(JSON.stringify({ notes, phrases, stars, length }));
    }
  }
  assert.equal(h.digest('hex'), 'feed1dac370f0600c970ca273d32eb57fdc16f27fe2d7b2e4df2037f4bf7585c');
});

test('聞き取れないもの：短すぎる・音が無い・拍が無い', () => {
  assert.throws(() => hear(wave(1), RATE), /短すぎ/);
  assert.throws(() => hear(wave(20), RATE), /音が入っていない/);
  const hum = wave(20);
  for (let i = 0; i < hum.length; i++) hum[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE);
  assert.throws(() => hear(hum, RATE), /拍を聞き取れません/);
});

test('44100Hz の波形も、同じ速さに聞こえる', () => {
  const x = wave(30);
  band(x, { beats: 52, beat: steady(108, 0.2) });
  const y = new Float32Array(x.length * 2);
  for (let i = 0; i < x.length; i++) { y[2 * i] = x[i]; y[2 * i + 1] = (x[i] + (x[i + 1] ?? 0)) / 2; }
  near(hear(y, 2 * RATE).grid.tempos[0][1], 108, 0.108, '速さ');
});
