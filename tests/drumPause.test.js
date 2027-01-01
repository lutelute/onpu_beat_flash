// 太鼓ビートの一時停止：時計の置き直し・並びの取り出し直し・数え・判定
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK } from '../src/data/songbook.js';
import { bookSong } from '../src/core/songbook.js';
import { drumChart } from '../src/core/drumChart.js';
import { makeDrumGame } from '../src/core/drumGame.js';
import { countIn, cueQueue, makeCues, resumeCount } from '../src/core/drumRun.js';
import { makeSongClock } from '../src/core/songClock.js';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} ${a} ≠ ${b}`);
const book = (id) => bookSong(BOOK.find((x) => x.id === id));
const AHEAD = 0.18;
const DT = 1 / 60;

/** 画面の代わり：drum.js と同じ順で、時計・並び・判定を動かす。叩く人はいつもぴったり */
function play(id, { level = 'normal', rate = 1, notes } = {}) {
  const song = book(id);
  const chart = drumChart(song, { level });
  const count = countIn(chart, song);
  const cues = makeCues(chart, count);
  const out = []; // いまの 1 回で取り出したもの
  const take = cueQueue(cues, (s) => deck.time(s));
  const deck = makeSongClock({ rate, source: {
    start: (s) => { take.seek(s); out.length = 0; },
    pump: (now) => { for (const c of take(now + AHEAD)) out.push({ c, at: deck.time(c.s) }); },
    stop: () => {},
  } });
  let t = 100;
  deck.playFrom(count.from, t + 0.5);
  const game = makeDrumGame({ notes: notes ?? chart.notes, time: deck.time, level });
  let stop = -Infinity;
  const me = {
    chart, count, cues, out, deck, game, plan: count, hit: true,
    get t() { return t; },
    now: () => deck.songAt(t),
    tick() {
      t += DT;
      deck.pump(t);
      if (me.hit) for (const n of game.singles) if (!n.judged && n.t <= t) game.press(n.item.kind, t);
      game.sweep(t);
    },
    until(s) { while (me.now() < s) me.tick(); return me; },
    /** 止めて、gap 秒たってから続ける */
    pause(gap = 3) {
      const at = me.now();
      stop = Math.max(stop, at);
      deck.stop();
      t += gap;
      me.plan = resumeCount(chart, count, stop);
      deck.playFrom(me.plan.from, t + 0.3);
      game.rewind(at);
      return at;
    },
  };
  return me;
}

test('止めて続けると、1 小節前の拍から始まり、数字は 4・3・2・1。時刻はちょうど置き直される', () => {
  const g = play('korobeiniki');
  g.until(g.chart.beats[9] + 0.1);
  const at = g.pause();
  assert.deepEqual(g.plan.beats.map((b) => b.left), [4, 3, 2, 1]);
  near(g.plan.from, g.chart.beats[5]);
  near(g.plan.end, g.chart.beats[9]);
  assert.ok(g.plan.end <= at);
  near(g.deck.time(g.plan.from), g.t + 0.3);
  near(g.deck.songAt(g.t + 0.3 + 1), g.plan.from + 1);
  for (const s of [0, 3.3, 50]) near(g.deck.songAt(g.deck.time(s)), s);
});

test('3 拍子は 3・2・1。曲のはじめの小節で止めたら、曲の前まで拍を延ばして数える', () => {
  const song = BOOK.map(bookSong).find((s) => s.bar === 3 && !s.up);
  const chart = drumChart(song, { level: 'easy' });
  const count = countIn(chart, song);
  const plan = resumeCount(chart, count, chart.beats[1] + 0.01);
  assert.deepEqual(plan.beats.map((b) => b.left), [3, 2, 1]);
  near(plan.end, chart.beats[1]);
  near(plan.end - plan.from, 3 * (chart.beats[1] - chart.beats[0]));
  assert.ok(plan.from < 0);
});

test('続けたあとは、流し直すところから先の音を 1 回ずつ、抜かさず、決まった時刻に取り出す', () => {
  const g = play('korobeiniki', { rate: 1.2 });
  for (const s of [5, 9.37, 9.5, 21]) {
    g.until(s);
    g.pause(1.7);
    const t0 = g.deck.time(g.plan.from);
    g.until(s + 4);
    const want = g.cues.filter((c) => c.s >= g.plan.from - 1e-6);
    assert.deepEqual(g.out.map((x) => x.c), want.slice(0, g.out.length));
    assert.ok(g.out.length > 10);
    for (const { c, at } of g.out) near(at, t0 + (c.s - g.plan.from) / 1.2);
  }
  g.until(g.chart.length + 0.5);
  assert.equal(g.out.at(-1).c, g.cues.at(-1));
});

test('何回止めても、どこで止めても、ずれが積もらず、フルコンボのまま。点も止めないときと同じ', () => {
  const plain = play('korobeiniki');
  plain.until(plain.chart.length + 0.5);
  const g = play('korobeiniki');
  for (let s = 0.13, k = 0; s < g.chart.length; s += 1.37, k++) {
    g.until(s);
    g.pause(0.1 + (k % 5) * 0.7);
  }
  g.until(g.chart.length + 0.5);
  near(g.deck.songAt(g.deck.time(g.plan.from) + 1), g.plan.from + 1);
  const score = g.game.score();
  assert.equal(score.tally.miss, 0);
  assert.equal(score.judged, g.game.singles.length);
  assert.equal(score.points, plain.game.score().points);
  assert.equal(score.maxStreak, plain.game.score().maxStreak);
});

test('速さを変えたあとに止めて続けても、変えた速さで合う。止まっているあいだに変えた速さは、続けたときから', () => {
  const g = play('korobeiniki');
  g.until(6);
  g.deck.setRate(0.6, g.t + AHEAD);
  g.game.retime();
  g.until(10);
  g.pause();
  near(g.deck.time(g.plan.from + 0.6) - g.deck.time(g.plan.from), 1);
  g.until(14);
  g.deck.stop();
  g.deck.setRate(1.2, g.t);
  g.deck.playFrom(12, g.t + 0.3);
  near(g.deck.time(13.2) - g.deck.time(12), 1);
});

test('止めたところのすぐ前後の音は、止めたせいで Miss にならない。済んだ音は、もう判定も表示もしない', () => {
  for (const off of [-0.1, -0.05,0, 0.05, 0.2]) {
    const g = play('furusato',{ level: 'easy' });
    const n = g.game.singles[5];
    g.until(g.game.singles[4].item.s + 0.05);
    g.hit = false; // ちょうど叩こうとしたところで止めた
    g.until(n.item.s - off);
    assert.ok(!n.judged);
    g.pause();
    assert.ok(g.game.singles.slice(0, 5).every((x) => x.old), '済んだ音に印が付く');
    assert.ok(!n.old);
    const before = g.game.score().judged;
    g.until(g.plan.end - 0.3); // 数えのあいだは何も起きない
    assert.equal(g.game.score().judged, before);
    g.hit = true;
    g.until(n.item.s + 0.3);
    assert.equal(n.grade, 'perfect');
    assert.equal(g.game.score().tally.miss, 0);
  }
});

test('連打の途中で止めると、数えのあいだは数えず、止めたところから先だけ数える', () => {
  const g = play('korobeiniki', { notes: [{ s: 4, end: 7, kind: 'don', b: 0 }, { s: 9, kind: 'don', b: 0 }] });
  g.until(5);
  assert.ok(g.game.press('don', g.t).roll);
  for (let k = 0; k < 3; k++) {
    g.until(5);
    g.pause();
    for (const s of [4, 4.5, 4.9]) { g.until(s); assert.equal(g.game.press('don', g.t), null, `${s} 秒`); }
  }
  g.until(5.05);
  assert.ok(g.game.press('don', g.t).roll);
  assert.equal(g.game.score().rollHits, 2);
});

test('数えの途中で止めたら、同じ数えのはじめから。何度でも', () => {
  const g = play('korobeiniki');
  g.until(g.count.beats[2].s);
  g.pause();
  assert.equal(g.plan, g.count); // はじめの数え
  g.until(12);
  g.pause();
  const { from, end } = g.plan;
  for (const s of [from + 0.1, end - 0.1, end + 0.01]) {
    g.until(s);
    g.pause();
    near(g.plan.from, from);
    near(g.plan.end, end);
  }
});

test('終わりの直前・最後の音のあとで止めても、続けて終われる', () => {
  for (const back of [0.3, 0.01, -0.3]) {
    const g = play('korobeiniki');
    g.until(g.chart.length - back);
    g.pause();
    assert.ok(g.plan.from < g.chart.length - 1);
    g.until(g.chart.length + 0.5);
    assert.equal(g.game.score().judged, g.game.singles.length);
    assert.equal(g.game.score().tally.miss, 0);
  }
});

test('1 本の長い音源でも同じ口で：止めると止まり、曲の秒と時計の秒を渡されて鳴り直す', () => {
  const calls = [];
  const deck = makeSongClock({ rate: 0.8, source: { start: (...a) => calls.push(['start', ...a]), stop: () => calls.push(['stop']), rate: (...a) => calls.push(['rate', ...a]) } });
  deck.playFrom(0, 10);
  deck.stop();
  deck.stop();
  deck.setRate(1, 11);
  deck.playFrom(30, 12);
  deck.setRate(1.2, 13);
  deck.pump(14);
  assert.deepEqual(calls, [['start', 0, 10, 0.8], ['stop'], ['start', 30, 12, 1], ['rate', 1.2, 13]]);
});
