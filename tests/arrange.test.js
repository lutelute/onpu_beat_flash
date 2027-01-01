// 太鼓ビートの編曲（core/arrange.js）：全部の曲で、楽器・高さ・和音・数・時刻の決まりが守られている
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOOK } from '../src/data/songbook.js';
import { bookSong } from '../src/core/songbook.js';
import { SONGS, checkSong, songFromMidi } from '../src/core/songs.js';
import { parseMidi } from '../src/core/midiFile.js';
import { parseMusicXml } from '../src/core/musicXml.js';
import { drumChart, layoutOf } from '../src/core/drumChart.js';
import { MAX_VOICES, arrange, instsOf, planOf, previewBand } from '../src/core/arrange.js';
import { BUILTIN, FIXED, GM_DRUMS, PERC, PLANS, PROGRAMS, RANGE, planKey } from '../src/core/arrangeKit.js';

const INDEX = JSON.parse(readFileSync(new URL('../public/sounds/index.json', import.meta.url), 'utf8'));
const book = BOOK.map(bookSong);

/** 拍 480 の小さな MIDI。tracks = [[チャンネル, 楽器の番号 | null, [[拍, 長さ, 高さ], …]], …] */
function midi(tracks) {
  const vlq = (n) => { const out = [n & 127]; while ((n >>= 7)) out.unshift((n & 127) | 128); return out; };
  const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const str = (s) => [...s].map((c) => c.charCodeAt(0));
  const body = tracks.map(([ch, program, notes]) => {
    const ev = notes.flatMap(([b, d, m]) => [[b * 480, 1, [0x90 | ch, m, 90]], [(b + d) * 480, 0, [0x80 | ch, m, 0]]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let at = 0;
    const bytes = program == null ? [] : [0, 0xc0 | ch, program];
    for (const [t, , data] of ev) { bytes.push(...vlq(t - at), ...data); at = t; }
    bytes.push(0, 0xff, 0x2f, 0);
    return [...str('MTrk'), ...u32(bytes.length), ...bytes];
  });
  return new Uint8Array([...str('MThd'), 0, 0, 0, 6, 0, 1, 0, tracks.length, 1, 0xe0, ...body.flat()]);
}
const tune = (n, base = 60) => Array.from({ length: n }, (_, i) => [i, 0.9, base + ((i * 5) % 12)]);
const SMALL = midi([
  [0, 73, tune(32, 72)], [1, 33, tune(32, 36)], [2, 48, Array.from({ length: 8 }, (_, i) => [[i * 4, 4, 60], [i * 4, 4, 64], [i * 4, 4, 67]]).flat()],
  [9, null, Array.from({ length: 64 }, (_, i) => [i / 2, 0.2, i % 2 ? 42 : 36])],
]);
const own = songFromMidi(parseMidi(SMALL), '小さな.mid');
// 音の多いファイル：同時に 40 音
const thick = songFromMidi(parseMidi(midi([[0, null, tune(16, 84)], [1, 0, Array.from({ length: 4 }, (_, i) => Array.from({ length: 40 }, (_, k) => [i * 4, 4, 30 + k])).flat()]])), '厚い.mid');

const ALL = [...book, ...SONGS, own, thick];
assert.ok(ALL.length >= 235 + 2); // 画面に出る 235 曲（曲集 226 ＋ はじめから 9）と、MIDI 2 つ

test('録音のある高さの表は、置き場の一覧と同じ。使う呼び名は、どれも一覧にある', () => {
  for (const [inst, [lo, hi]] of Object.entries(RANGE)) {
    const rows = INDEX.files[inst];
    assert.deepEqual([rows[0][0], rows.at(-1)[0]], [lo, hi], inst);
  }
  const kit = new Set(INDEX.files.kit.map((r) => r[0]));
  for (const name of Object.values(GM_DRUMS)) assert.ok(kit.has(name), name);
  assert.equal(PROGRAMS.length, 128);
  for (const x of PROGRAMS) assert.ok(RANGE[x], x);
  // 番号の割り当ての見本
  for (const [n, x] of [[0, 'piano'], [24, 'nylon'], [32, 'upright'], [33, 'bass'], [40, 'violin'], [42, 'cello'], [46, 'harp'], [56, 'trumpet'], [58, 'tuba'], [60, 'horn'], [65, 'sax'], [68, 'oboe'], [71, 'clarinet'], [72, 'piccolo'], [73, 'flute'], [77, 'shakuhachi'], [106, 'shamisen'], [107, 'koto']]) assert.equal(PROGRAMS[n], x, `${n}`);
});

test('どの曲も：空でない・曲の外にはみ出さない・楽器の高さ・和音の中の音・同時に 28 まで・旋律の時刻・毎回同じ', () => {
  let most = 0;
  for (const song of ALL) {
    const chart = drumChart(song);
    const before = JSON.stringify(chart);
    const list = arrange(song, chart);
    assert.equal(JSON.stringify(chart), before, `${song.id} 譜面は変えない`);
    assert.ok(list.length > chart.music.length * 0.5, `${song.id} 空でない`);
    const lay = layoutOf(song);
    const chords = (song.chords ?? []).flatMap((c) => Array.from({ length: lay.rounds }, (_, r) => ({ ...c, from: lay.at(c.b + r * lay.stride), to: lay.at(c.b + c.d + r * lay.stride) })));
    const times = chart.music.filter((n) => n.main).map((n) => n.s);
    const heard = new Set();
    let j = 0;
    let on = [];
    for (const e of list) {
      const name = `${song.id} ${JSON.stringify(e)}`;
      assert.ok(e.s >= 0 && e.d > 0 && e.s + e.d <= chart.length + 1e-6, `${name} はみ出し（${chart.length}）`);
      assert.ok(e.vel > 0 && e.vel <= 1, name);
      const rows = INDEX.files[e.inst];
      if (e.hit) assert.ok(rows.some((r) => r[0] === e.hit), name);
      else assert.ok(e.midi >= rows[0][0] - 5 && e.midi <= rows.at(-1)[0] + 5, name);
      if (song.chords && (e.role === 'chord' || e.role === 'pad' || e.role === 'harm')) {
        const now = chords.filter((c) => c.from < e.s + 0.05 && c.to > e.s - 0.01);
        assert.ok(now.some((c) => c.tones.some((x) => (c.root + x - e.midi) % 12 === 0)), `${name} 和音の外`);
      }
      on = on.filter((x) => x.s + x.d > e.s);
      on.push(e);
      most = Math.max(most, on.length);
      assert.ok(on.length <= MAX_VOICES && MAX_VOICES <= 28, `${name} 同時に ${on.length}`);
      if (e.main) {
        while (j < times.length - 1 && times[j + 1] < e.s + 0.0041) j++;
        const k = [j - 1, j, j + 1].find((i) => i >= 0 && Math.abs((times[i] ?? 1e9) - e.s) <= 0.0041);
        assert.ok(k != null, `${name} 旋律の時刻`);
        heard.add(times[k].toFixed(3));
      }
    }
    assert.equal(heard.size, new Set(times.map((s) => s.toFixed(3))).size, `${song.id} 旋律が抜けない`);
    assert.deepEqual(arrange(song, chart), list, `${song.id} 毎回同じ`);
    if (!song.own) assert.ok(instsOf(list).length <= 7, `${song.id} 楽器 ${instsOf(list)}`);
  }
  assert.ok(most > 12);
});

test('はじめは薄く、終わりは厚い。くり返すと、楽器が替わるかハモりが付く。低いタムは使わない', () => {
  for (const song of book) {
    const chart = drumChart(song);
    const list = arrange(song, chart);
    assert.ok(!list.some((e) => ['tom3', 'tom4'].includes(e.hit)), song.id);
    const n = chart.phrases.length;
    if (n < 4) continue;
    const part = (from, to) => list.filter((e) => e.s >= from && e.s < to);
    const head = part(0, chart.phrases[1].s - 0.01);
    const tail = part(chart.phrases[n - 2].s, chart.length);
    // 楽器と役の数と、同時に鳴っている音の平均
    const kinds = (x) => new Set(x.map((e) => `${e.inst} ${e.hit ?? e.role}`)).size;
    const thick = (x, sec) => x.reduce((a, e) => a + e.d, 0) / sec;
    assert.ok(kinds(tail) > kinds(head), `${song.id} 楽器と役 ${kinds(head)} → ${kinds(tail)}`);
    const [t0, t1] = [thick(head, chart.phrases[1].s), thick(tail, chart.length - chart.phrases[n - 2].s)];
    assert.ok(t1 > t0, `${song.id} 厚み ${t0.toFixed(1)} → ${t1.toFixed(1)}`);
    const lay = layoutOf(song);
    if (lay.rounds < 2) continue;
    const voices = (r) => {
      const [a, b] = [0.05 * lay.stride, Math.min(0.45 * lay.stride, 14)].map((x) => lay.at(r * lay.stride + x)); // くり返しの同じところ
      return [...new Set(list.filter((e) => e.s >= a && e.s < b && ['lead', 'harm'].includes(e.role)).map((e) => `${e.inst}${e.role}`))].sort().join();
    };
    assert.notEqual(voices(0), voices(1), song.id);
  }
});

test('感じ 10 種のどれにも組み合わせがあり、和の曲は和の楽器で、和音は根音と五度だけ', () => {
  for (const feel of ['march', 'hop', 'waltz', 'sway', 'slow', 'matsuri', 'dance', 'grand', 'latin', 'flow']) assert.ok(PLANS[feel].length >= 2, feel);
  const used = new Map();
  for (const song of book) {
    const plan = planOf(song);
    const key = planKey(song);
    used.set(key, new Set([...(used.get(key) ?? []), plan.lead.join()]));
    if (!['slow', 'flow', 'matsuri'].includes(song.feel) && song.genre !== 'W') continue;
    const list = arrange(song, drumChart(song));
    assert.ok(!list.some((e) => ['crash', 'cymbal'].includes(e.hit)), `${song.id} シンバル`);
    if (song.genre !== 'W') continue;
    assert.ok(instsOf(list).some((x) => ['shakuhachi', 'shamisen', 'koto'].includes(x)), song.id);
    const lay = layoutOf(song);
    for (const e of list) {
      if (e.role !== 'chord') continue;
      assert.ok(song.chords.some((c) => [0, c.tones.includes(7) ? 7 : c.tones[2]].some((x) => (c.root + x - e.midi) % 12 === 0)), `${song.id} ${lay.rounds}`);
    }
  }
  for (const key of ['march.J', 'hop', 'waltz', 'dance', 'matsuri']) assert.ok(used.get(key).size > 1, `${key} が 1 とおりしかない`);
  assert.deepEqual(Object.keys(FIXED), ['korobeiniki', 'furusato', 'chairo']);
  assert.deepEqual(Object.keys(BUILTIN).sort(), SONGS.map((s) => s.id).sort());
  for (const p of Object.values(PLANS).flat()) assert.ok(p.perc === null || PERC[p.perc]);
});

test('読み込んだ曲：楽器の番号と打楽器を読み、保存しても残る。曲の番号は、いままでと同じ', () => {
  assert.deepEqual(own.parts.map((p) => p.prog), [73, 33, 48]);
  assert.equal(own.drums.length, 64);
  assert.deepEqual(checkSong(JSON.parse(JSON.stringify(own))), own);
  const list = arrange(own, drumChart(own));
  assert.deepEqual(instsOf(list).sort(), ['bass', 'flute', 'kit', 'strings']);
  assert.ok(list.some((e) => e.hit === 'kick') && list.some((e) => e.hit === 'hat'));
  // 番号が無いファイル・名前だけの楽譜
  const plain = songFromMidi(parseMidi(midi([[0, null, tune(32, 72)]])), 'x.mid');
  assert.ok(!('prog' in plain.parts[0]) && !('drums' in plain));
  const same = songFromMidi(parseMidi(midi([[0, 40, tune(32, 72)]])), 'x.mid');
  assert.equal(same.id, plain.id, '楽器の番号で、曲の番号は変わらない');
  assert.deepEqual(instsOf(arrange(plain, drumChart(plain))), ['piano']);
  const note = (s) => `<note><pitch><step>${s}</step><octave>5</octave></pitch><duration>1</duration></note>`;
  const score = (name) => songFromMidi(parseMusicXml(`<score-partwise><part-list><score-part id="P1"><part-name>${name}</part-name></score-part></part-list><part id="P1">${Array.from({ length: 4 }, () => `<measure><attributes><divisions>1</divisions></attributes>${[...'CDEF'].map(note).join('')}</measure>`).join('')}</part></score-partwise>`));
  for (const [name, inst] of [['バイオリン', 'violin'], ['Clarinet in Bb', 'clarinet'], ['なぞのパート', 'piano']]) {
    const s = score(name);
    assert.deepEqual(instsOf(arrange(s, drumChart(s))), [inst], name);
  }
});

test('叩くパートを選んだ曲は、そのパートが旋律になる。試し聞きは、はじめの旋律の音から', () => {
  const list = arrange(own, drumChart(own, { part: 1 }), { part: 1 });
  assert.ok(list.filter((e) => e.main).every((e) => e.inst === 'bass'));
  const song = book.find((s) => s.id === 'sakura');
  const cut = previewBand(arrange(song, drumChart(song)), 8);
  assert.ok(cut.length > 10 && cut.every((e) => e.t >= 0 && e.t < 8 && e.t + e.d <= 8.01));
  assert.ok(cut.find((e) => e.main).t < 0.02);
});
