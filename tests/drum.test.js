import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SONGS, checkSong, planSong, songFromMidi } from '../src/core/songs.js';
import { DRUM_LEVELS, drumChart } from '../src/core/drumChart.js';
import { makeDrumGame } from '../src/core/drumGame.js';
import { cardOf } from '../src/generators/rhythmPattern.js';
import { makeRng } from '../src/core/rng.js';

const LEVELS = Object.keys(DRUM_LEVELS);
const each = (fn) => { for (const song of SONGS) for (const level of LEVELS) fn(drumChart(song, { level }), song, level); };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('太鼓の譜面：同じ曲・同じ難しさなら、いつも同じ', () => {
  each((c, song, level) => assert.deepEqual(drumChart(song, { level }), c));
});

test('太鼓の譜面：時刻の順に並び、間隔は難しさの決まりより狭くない。連打のあいだと、そのすぐあとは空ける', () => {
  each((c, song, level) => {
    c.notes.forEach((n, i) => {
      const next = c.notes[i + 1];
      if (!next) return;
      assert.ok(next.s - n.s >= DRUM_LEVELS[level].gap - 1e-6, `${song.title}・${level}：${n.b} 拍`);
      if (n.end != null) assert.ok(n.end > n.s && next.s > n.end + 0.1, `${song.title}・${level}：連打 ${n.b} 拍`);
    });
    assert.ok(c.notes.at(-1).s < c.length);
  });
});

test('太鼓の譜面：難しいほど音が多い。ドンとカッのどちらかに偏りすぎない。どの曲も 45 秒ほどはある', () => {
  for (const song of SONGS) {
    const n = LEVELS.map((level) => drumChart(song, { level }).notes.length);
    assert.ok(n.every((x, i) => !i || x > n[i - 1]), `${song.title}：${n}`);
  }
  each((c, song, level) => {
    const ka = c.notes.filter((x) => x.kind === 'ka').length / c.notes.length;
    assert.ok(ka > 0.25 && ka < 0.7, `${song.title}・${level}：カッ ${Math.round(100 * ka)}%`);
    assert.ok(c.length >= 44 && c.length < 90, `${song.title}：${c.length} 秒`);
  });
});

test('太鼓の譜面：旋律の音の場所に音がある（ふつう以上は、詰まるところのほか全部）', () => {
  for (const song of SONGS) {
    const at = new Set(drumChart(song, { level: 'normal' }).notes.map((n) => n.b.toFixed(3)));
    const line = song.parts[0].notes;
    assert.ok(line.filter(([b]) => at.has(b.toFixed(3))).length / line.length > 0.95, song.title);
  }
});

test('太鼓の譜面：型の付いた音は、その型のカードと同じ場所にある', () => {
  each((c, song, level) => {
    const by = new Map();
    for (const n of c.notes) if (n.cell) by.set(Math.floor(n.b + 0.02), [...(by.get(Math.floor(n.b + 0.02)) ?? []), n]);
    for (const [b, ns] of by) {
      const card = cardOf(ns[0].cell);
      assert.deepEqual(ns.map((n) => (n.b - b).toFixed(2)), card.onsets.map((o) => o.beat.toFixed(2)), `${song.title}・${level}・${b} 拍・${card.id}`);
    }
  });
});

test('太鼓の譜面：曲の音は、くり返しの分も全部鳴る。終わりの音は大きいドン', () => {
  each((c, song) => {
    assert.equal(c.music.length, c.rounds * song.parts.reduce((s, p) => s + p.notes.length, 0));
    assert.ok(c.music.every((e, i) => !i || e.s >= c.music[i - 1].s));
    const last = c.notes.at(-1);
    assert.ok(last.big && last.kind === 'don' && last.end == null);
  });
});

test('太鼓の譜面：読み込んだ曲は、くり返さない。途中でテンポが変わっても時刻が合う。拍子も使う', () => {
  const notes = Array.from({ length: 24 }, (_, i) => ({ t: i + 0.01 * (i % 2), d: 0.9, midi: 60 + (i % 5) }));
  const song = songFromMidi({ tracks: [{ name: '旋律', channel: 0, notes }], tempos: [{ t: 0, bpm: 120 }, { t: 12, bpm: 60 }], meter: { num: 3, den: 4 } }, 'x.mid');
  const c = drumChart(song, { level: 'easy' });
  assert.equal(c.rounds, 1);
  assert.equal(c.perBar, 3);
  assert.equal(c.bars.length, 8);
  assert.ok(near(c.beats[12], 6) && near(c.beats[14], 8));
  // やさしいは、盛り上がらない区切りの弱い拍を休む。拍の頭の音は、ふつうなら全部入る
  const got = new Set(drumChart(song, { level: 'normal' }).notes.map((n) => n.b.toFixed(3)));
  assert.ok(song.parts[0].notes.every(([b]) => got.has(b.toFixed(3))), '拍から少しずれた音も入る');
  assert.ok(c.notes.some((n) => n.b % 1 > 0.005), 'やさしいにも、少しずれた音が入る');
  assert.equal(checkSong({ ...song, bar: undefined }).bar, 4, '前に読み込んだ曲');
  assert.equal(checkSong(JSON.parse(JSON.stringify(song))).bar, 3);
});

test('オトバトルの曲の並びは変わらない（bar を足しただけ）', () => {
  for (const song of SONGS) assert.deepEqual(planSong({ ...song, bar: undefined }), planSong(song));
});

// ---- 判定 ----
const start = 3;
const gameOf = (c, level, rate = 1) => makeDrumGame({ notes: c.notes, level, time: (s) => start + s / rate });
/** 模擬の人：ばらつき sd 秒、遅れ lag 秒で、正しい面を叩く。skip(n) の音は叩かない */
function play(c, level, { sd = 0, lag = 0, rate = 1, skip = () => false, flip = () => false, seed = 1 } = {}) {
  const game = gameOf(c, level, rate);
  const rng = makeRng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
  const taps = c.notes.filter((n) => !n.end && !skip(n)).map((n) => ({ t: start + n.s / rate + lag + sd * gauss(), kind: flip(n) ? (n.kind === 'don' ? 'ka' : 'don') : n.kind })).sort((a, b) => a.t - b.t);
  for (const { t, kind } of taps) {
    game.sweep(t);
    game.press(kind, t);
  }
  game.sweep(Infinity);
  return game.score();
}

test('太鼓の判定：ぴったり叩けば、どの曲もフルコンボでゲージが満タン', () => {
  each((c, song, level) => {
    const r = play(c, level);
    assert.equal(r.tally.perfect, r.total, `${song.title}・${level}`);
    assert.equal(r.maxStreak, r.total);
    assert.ok(r.gauge === 100 && r.cleared);
  });
});

test('太鼓の判定：ふつうの手のばらつき（30 ミリ秒）ならクリア、何もしない・全部ちがう面ならクリアしない', () => {
  each((c, song, level) => {
    for (const rate of [0.7, 1]) assert.ok(play(c, level, { sd: 0.03, rate }).cleared, `${song.title}・${level}・${rate}`);
    assert.equal(play(c, level, { skip: () => true }).gauge, 0);
    assert.equal(play(c, level, { flip: () => true }).tally.perfect, 0);
  });
});

test('太鼓の判定：3 つに 1 つ落とすとクリアしない（ふつう以上）', () => {
  for (const song of SONGS) for (const level of LEVELS.slice(1)) assert.ok(!play(drumChart(song, { level }), level, { skip: (n) => n.i % 3 === 0 }).cleared, `${song.title}・${level}`);
});

const single = (o) => ({ i: 0, b: 0, s: 0, kind: 'don', big: false, cell: null, ...o });
test('太鼓の判定：大きい音は 1 回で当たり、ほぼ同時の 2 打めで点が増える。おそい 2 打め・ちがう面は空振り', () => {
  const g = () => makeDrumGame({ notes: [single({ big: true })], time: (s) => start + s, level: 'normal' });
  const a = g();
  assert.equal(a.press('don', start).grade, 'perfect');
  assert.equal(a.score().points, 1500);
  assert.deepEqual(a.press('don', start + 0.03), { both: true });
  assert.equal(a.score().points, 2000);
  assert.equal(a.press('don', start + 0.04), null, '3 打めは空振り');
  const b = g();
  b.press('don', start);
  assert.equal(b.press('ka', start + 0.02), null);
  assert.equal(b.press('don', start + 0.1), null);
  assert.equal(b.score().points, 1500);
});

test('太鼓の判定：連打は何回でも数え、判定もコンボも変えない', () => {
  const g = makeDrumGame({ notes: [single({ end: 1 }), single({ i: 1, s: 2 })], time: (s) => start + s, level: 'normal' });
  for (let t = 0; t <= 1; t += 0.1) assert.ok(g.press(t > 0.5 ? 'ka' : 'don', start + t).roll);
  assert.equal(g.press('don', start + 1.3), null);
  assert.deepEqual(g.sweep(start + 1.9), []);
  assert.equal(g.press('don', start + 2).grade, 'perfect');
  const r = g.score();
  assert.ok(r.rollHits >= 10 && r.total === 1 && r.maxStreak === 1);
});

test('太鼓の判定：途中で難しさ・速さを変えても、済んだ音はそのままで、先の音だけが入れ替わる', () => {
  const song = SONGS[0];
  const [a, b] = ['normal', 'hard'].map((level) => drumChart(song, { level }));
  let rate = 1;
  let base = start; // 曲の 0 秒の時刻
  const game = makeDrumGame({ notes: a.notes, level: 'normal', time: (s) => base + s / rate });
  const hit = (upto, from = 0) => {
    for (const n of [...game.singles].filter((x) => !x.judged && x.item.s < upto && x.item.s >= from)) assert.equal(game.press(n.item.kind, n.t).grade, 'perfect');
  };
  hit(10);
  const done = game.score().judged;
  game.swap(b.notes, 12, 'hard');
  assert.equal(game.score().judged, done);
  assert.equal(game.singles.length, a.notes.filter((n) => !n.end && n.s < 12).length + b.notes.filter((n) => !n.end && n.s >= 12).length);
  // 10 秒のところから半分の速さに
  base = base + 10 - 20;
  rate = 0.5;
  game.retime();
  hit(Infinity);
  const r = game.score();
  assert.equal(r.tally.perfect, r.total);
  assert.equal(r.clear, DRUM_LEVELS.hard.clear);
});
