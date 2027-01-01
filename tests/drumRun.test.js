// 太鼓ビートの、画面に触らない部分：面の決め方・数え・鳴らす順・結果のまとめ
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SONGS } from '../src/core/songs.js';
import { BOOK } from '../src/data/songbook.js';
import { bookSong } from '../src/core/songbook.js';
import { drumChart } from '../src/core/drumChart.js';
import { makeTempo } from '../src/core/tempoMap.js';
import { addOffset, bestKey, cardTempo, countIn, cueQueue, headline, makeCues, sideOfHit, summarize, voiceLimit } from '../src/core/drumRun.js';
import { missedCells } from '../src/core/review.js';
import { isGrowthRecord } from '../src/core/growth.js';

const BPM = { min: 40, max: 160, step: 4 }; // modes/tapCommon.js（画面の部品を読むので、ここでは同じ値を書く）

const note = (number, channel = 1, type = 'note') => ({ type, channel, number, value: 100 });
const book = (id) => bookSong(BOOK.find((x) => x.id === id));

test('MIDI の面：割り当て → 打楽器のチャンネル → 白鍵と黒鍵。割り当ての無い CC は数えない', () => {
  const pads = { kick: 'note:1:61', snare: 'cc:1:20', hat: 'note:1:60', open: 'note:10:36' };
  assert.equal(sideOfHit(note(61), pads), 'don'); // 黒鍵でも、キックに割り当てたらドン
  assert.equal(sideOfHit(note(60), pads), 'ka');
  assert.equal(sideOfHit(note(36, 10), pads), 'ka');
  assert.equal(sideOfHit(note(20, 1, 'cc'), pads), 'don');
  assert.equal(sideOfHit(note(64, 1, 'cc'), pads), null);
  for (const n of [35, 36, 38, 41, 45, 50]) assert.equal(sideOfHit(note(n, 10)), 'don', `${n}`);
  for (const n of [37, 42, 44, 46, 49, 51]) assert.equal(sideOfHit(note(n, 10)), 'ka', `${n}`);
  assert.deepEqual([60, 61, 62, 63, 64, 65, 66].map((n) => sideOfHit(note(n))), ['don', 'ka', 'don', 'ka', 'don', 'don', 'ka']);
  assert.equal(sideOfHit(undefined), null); // マイクの音
});

test('数え：全曲で、はじめの叩く音より前に数え終わる。3 拍より短い拍子は 2 小節ぶん', () => {
  for (const song of [...SONGS, ...BOOK.map(bookSong)]) {
    const chart = drumChart(song, { level: 'hard' });
    const c = countIn(chart, song);
    assert.ok(c.from < 0, song.id);
    assert.equal(c.beats.length, chart.perBar < 3 ? chart.perBar * 2 : chart.perBar, song.id);
    assert.equal(c.beats.at(-1).left, 1);
    assert.ok(c.end <= chart.notes[0].s + 1e-6, `${song.id} 数え終わり ${c.end}、はじめの音 ${chart.notes[0].s}`);
    assert.ok(Math.abs(c.end - c.beats.at(-1).s - (chart.beats[1] - chart.beats[0])) < 1e-6, '数えから曲へ、拍がつながる');
  }
  const up = BOOK.map(bookSong).find((s) => s.up === 1 && s.bar === 4);
  const chart = drumChart(up, { level: 'hard' });
  assert.ok(Math.abs(countIn(chart, up).end - chart.beats[3]) < 1e-6, '4 拍子で 1 拍の弱起なら、3 拍めまでで数え終わる');
});

test('鳴らすものは時刻の順に 1 回ずつ。途中で速さを変えても、抜けも重なりも無い', () => {
  const song = book('korobeiniki');
  const chart = drumChart(song, { level: 'normal' });
  const count = countIn(chart, song);
  const cues = makeCues(chart, count);
  assert.ok(cues.every((c, i) => !i || c.s >= cues[i - 1].s));
  assert.equal(cues.filter((c) => c.type === 'note').length, chart.music.length);
  const tempo = makeTempo(60, 1);
  const time = (s) => tempo.time(s - count.from);
  const take = cueQueue(cues, time);
  const out = [];
  for (let t = 0; t < 400; t += 1 / 60) {
    if (Math.abs(t - 9) < 0.005) tempo.set(72, t + 0.18);
    if (Math.abs(t - 20) < 0.005) tempo.set(36, t + 0.18);
    for (const c of take(t + 0.18)) {
      out.push(c);
      assert.ok(time(c.s) >= t + 0.18 - 1 / 30, '遅れて取り出していない');
    }
  }
  assert.deepEqual(out, cues);
});
test('同時に鳴らす数は上限まで。旋律の席は残る', () => {
  const ok = voiceLimit({ all: 5, back: 3 });
  assert.deepEqual([1, 2, 3, 4].map(() => ok(0, 2, false)), [true, true, true, false]);
  assert.deepEqual([1, 2, 3].map(() => ok(0, 2, true)), [true, true, false]);
  assert.equal(ok(2.1, 3, false), true); // 鳴り終わったら空く
});

test('結果のまとめ：ちがう面を叩いた Miss は、リズムのカードにも型の成績にも入れない', () => {
  const log = [
    { cell: 'e2', grade: 'miss', dt: 0.01, given: 'ka' },
    { cell: 's4', grade: 'miss', dt: 0.2, given: null },
    { cell: 'q', grade: 'perfect', dt: 0, given: 'don' },
    { cell: null, grade: 'miss', dt: 0.2, given: null },
  ];
  const r = summarize(log);
  assert.deepEqual(r.rhythm.map((x) => x.cell), ['s4', 'q']);
  assert.deepEqual(missedCells(r.rhythm), ['s4']);
  assert.equal(r.lean, 0); // 当たりが少なければ、くせは言わない
});
test('いつものずれ：20 個から、25 ミリ秒以上だけ、10 ミリ秒きざみで', () => {
  const hits = (dt, n = 20) => Array.from({ length: n }, () => ({ cell: 'q', grade: 'great', dt, given: 'don' }));
  assert.equal(summarize(hits(0.041)).lean, 40);
  assert.equal(summarize(hits(-0.041)).lean, -40);
  assert.equal(summarize(hits(0.025)).lean, 30);
  assert.equal(summarize(hits(-0.025)).lean, -30);
  assert.equal(summarize(hits(0.024)).lean, 0);
  assert.equal(summarize(hits(0.06, 19)).lean, 0);
  assert.equal(addOffset(180, 40), 200);
  assert.equal(addOffset(-190, -40), -200);
});
test('見出し・カードのテンポ・記録の鍵', () => {
  const base = { completed: true, misses: 3, judged: 50, cleared: false, gauge: 50 };
  assert.equal(headline({ ...base, misses: 0, cleared: true }), 'フルコンボ！');
  assert.equal(headline({ ...base, cleared: true }), 'クリア！');
  assert.equal(headline(base), 'あと少し！');
  assert.equal(headline({ ...base, gauge: 39 }), 'もう一回！');
  assert.equal(headline({ ...base, completed: false, cleared: true }), '途中までの結果');
  assert.deepEqual([30, 103, 104 * 0.6, 300].map((b) => cardTempo(b, BPM)), [40, 104, 64, 160]);
  assert.equal(bestKey('sakura', 'hard', 0.8), 'drum|sakura|hard|0.8');
  assert.equal(bestKey('my-x', 'hard', 1, 'p2'), 'drum|my-x|hard|1|p2');
  assert.equal(isGrowthRecord('drumdone|sakura|hard'), true); // 自己ベストの数には入れない
  assert.equal(isGrowthRecord('drum|sakura|hard|1'), false);
});
