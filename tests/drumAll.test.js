// 太鼓の譜面を、はじめからの 9 曲と曲集の全曲 × 4 段で確かめる（判定の細かいところは drum.test.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SONGS } from '../src/core/songs.js';
import { BOOK } from '../src/data/songbook.js';
import { bookSong } from '../src/core/songbook.js';
import { DRUM_LEVELS, drumChart, feelOf, stars } from '../src/core/drumChart.js';
import { countIn } from '../src/core/drumRun.js';
import { BIG, flowSpeed, gapsOf, laneLayout } from '../src/core/drumFlow.js';
import { FEEL_KIT } from '../src/core/drumFeel.js';
import { makeDrumGame } from '../src/core/drumGame.js';
import { cardOf } from '../src/generators/rhythmPattern.js';
import { makeRng } from '../src/core/rng.js';

const LEVELS = Object.keys(DRUM_LEVELS);
const ALL = [...SONGS, ...BOOK.map(bookSong)];
const cpu = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1000; }; // ほかのテストで混んでいても変わらないように、使った CPU の時間で（ミリ秒）
const t0 = cpu();
const charts = new Map(ALL.map((song) => [song, Object.fromEntries(LEVELS.map((level) => [level, drumChart(song, { level })]))]));
const took = cpu() - t0;
const each = (fn) => { for (const [song, by] of charts) for (const level of LEVELS) fn(by[level], song, level); };
/** 合わない曲をまとめて出す */
const none = (bad) => assert.deepEqual(bad.slice(0, 12), [], `${bad.length} 件`);
const rate = (c) => c.notes.length / c.length;
const beat = (n) => Math.floor(n.b + 0.02);
const off = (n) => Math.round((n.b - beat(n)) * 12) / 12;
const headSet = (c) => new Set(c.bars.map((s) => s.toFixed(3)));
const heads = (c) => { const at = headSet(c); return c.notes.filter((n) => at.has(n.s.toFixed(3))); };
const of = (feel) => ALL.filter((s) => feelOf(s) === feel);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

test('全曲の譜面：作るのが遅すぎない。2 回作っても同じ', () => {
  assert.ok(took < 5000,`${Math.round(took)} ミリ秒`);
  for (const song of ALL) for (const level of LEVELS) assert.deepEqual(drumChart(song, { level }), charts.get(song)[level], song.title);
});

test('全曲の数え：はじめの叩く音より前に数え終わり、拍が曲へつながる。3 拍より短い拍子は 2 小節ぶん', () => {
  each((chart, song, level) => {
    if (level !== 'hard') return;
    const c = countIn(chart, song);
    assert.ok(c.from < 0, song.id);
    assert.equal(c.beats.length, chart.perBar < 3 ? chart.perBar * 2 : chart.perBar, song.id);
    assert.equal(c.beats.at(-1).left, 1);
    assert.ok(c.end <= chart.notes[0].s + 1e-6, `${song.id} 数え終わり ${c.end}、はじめの音 ${chart.notes[0].s}`);
    assert.ok(Math.abs(c.end - c.beats.at(-1).s - (chart.beats[1] - chart.beats[0])) < 1e-6, song.id);
  });
});

test('全曲のレーン：となりの音の中心が手前の音の半径より離れ、0.85 秒より先まで見える', () => {
  each((chart, song, level) => {
    const gaps = gapsOf(chart.notes);
    const bar = chart.perBar * (chart.beats[1] - chart.beats[0]);
    for (const [w, h] of [[358, 325], [328, 250], [804, 172], [1140, 360], [1320, 410], [320, 200]]) {
      const l = laneLayout(w, h, gaps);
      const pps = flowSpeed(l, bar, gaps);
      for (const { gap, big } of gaps) assert.ok(gap * pps > l.r * (big ? BIG : 1), `${song.id} ${level} ${w}×${h}`);
      assert.ok((w - l.hitX) / pps > 0.85, `${song.id} ${level} ${w}×${h} ${((w - l.hitX) / pps).toFixed(2)} 秒`);
    }
  });
});

test('全曲の譜面：時刻の順・間隔の下限・連打のあいだは空く。終わりは大きいドン', () => {
  const bad = [];
  each((c, song, level) => {
    c.notes.forEach((n, i) => {
      const next = c.notes[i + 1];
      if (!next) return;
      if (next.s - n.s < DRUM_LEVELS[level].gap - 1e-6) bad.push(`${song.id} ${level} ${n.b}：間隔`);
      if (n.end != null && !(n.end > n.s + 0.5 && next.s > n.end + 0.1)) bad.push(`${song.id} ${level} ${n.b}：連打`);
    });
    const last = c.notes.at(-1);
    if (!(last.s < c.length && last.big && last.kind === 'don' && last.end == null)) bad.push(`${song.id} ${level}：終わり`);
  });
  none(bad);
});

test('全曲の譜面：型の付いた音は、その型のカードと同じ場所にある', () => {
  const bad = [];
  each((c, song, level) => {
    const by = new Map();
    for (const n of c.notes) by.set(beat(n), [...(by.get(beat(n)) ?? []), n]);
    for (const [b, ns] of by) {
      if (!ns[0].cell) continue;
      const want = cardOf(ns[0].cell).onsets.map((o) => o.beat);
      if (ns.length !== want.length || ns.some((n, i) => Math.abs(n.b - b - want[i]) > 0.01)) bad.push(`${song.id} ${level} ${b} ${ns[0].cell}`);
    }
  });
  none(bad);
});

test('全曲の譜面：段が上がるほど、1 秒あたりの音が増える', () => {
  none([...charts].filter(([, by]) => LEVELS.some((l, i) => i && rate(by[l]) <= rate(by[LEVELS[i - 1]]))).map(([s, by]) => `${s.id} ${LEVELS.map((l) => rate(by[l]).toFixed(2))}`));
});

test('全曲の譜面：区切りの盛り上がりは 0〜3、となりとの差は 2 まで。終わりは 3', () => {
  each((c, song, level) => {
    const h = c.phrases.map((p) => p.heat);
    const at = `${song.id} ${level} ${h}`;
    assert.ok(h.every((x, i) => x >= 0 && x <= 3 && (!i || Math.abs(x - h[i - 1]) <= 2)), at);
    if (h.length > 2) assert.ok(h[0] === 0 && h.at(-1) === 3, at);
    assert.ok(c.phrases.every((p, i) => !i || p.b > c.phrases[i - 1].b) && c.phrases[0].b === 0, at);
  });
});

test('全曲の譜面：盛り上がる区切りは、手も忙しい（むずかしい・達人。9 割以上の曲で 1.15 倍以上）', () => {
  for (const level of ['hard', 'expert']) {
    const list = [...charts].filter(([, by]) => by[level].phrases.length >= 4);
    const bad = [];
    for (const [song, by] of list) {
      const c = by[level];
      const sec = [0, 0];
      const n = [0, 0];
      c.phrases.forEach((p, i) => {
        const to = c.phrases[i + 1]?.s ?? c.length;
        const hot = p.heat >= 2 ? 1 : 0;
        sec[hot] += to - p.s;
        n[hot] += c.notes.filter((x) => x.s >= p.s - 0.01 && x.s < to - 0.01).length;
      });
      const ratio = n[1] / sec[1] / (n[0] / sec[0]);
      if (!(ratio >= 1.15)) bad.push(`${song.id} ${ratio.toFixed(2)}`);
    }
    assert.ok(bad.length <= 0.1 * list.length, `${level}：${list.length} 曲のうち ${bad.length} 曲：${bad}`);
  }
});

test('全曲の譜面：ドンとカッは、どちらも 2 割以上', () => {
  const bad = [];
  each((c, song, level) => {
    const ka = c.notes.filter((n) => n.kind === 'ka').length / c.notes.length;
    if (c.notes.length >= 20 && (ka < 0.2 || ka > 0.8)) bad.push(`${song.id} ${level} ${ka.toFixed(2)}`);
  });
  none(bad);
});

test('全曲の譜面：小節の頭で始まる旋律の音は、必ず叩く', () => {
  const bad = [];
  each((c, song, level) => {
    const at = new Set(c.notes.map((n) => n.s.toFixed(3)));
    const line = headSet(c);
    // 曲の終わりの音（必ず大きいドン）のすぐ前で、間隔の下限に入らないものだけは除く
    const end = c.notes.at(-1).s - DRUM_LEVELS[level].gap;
    const missed = c.music.filter((n) => n.main && line.has(n.s.toFixed(3)) && !at.has(n.s.toFixed(3)) && n.s <= end);
    if (missed.length) bad.push(`${song.id} ${level} ${missed.length}`);
  });
  none(bad);
});

test('曲の感じ：10 個とも、その感じのしるしが譜面に出る', () => {
  const share = (feel, level, test, among = () => true) => mean(of(feel).map((s) => {
    const list = charts.get(s)[level].notes.filter((n) => among(n, charts.get(s)[level]));
    return list.length ? list.filter((n) => test(n, charts.get(s)[level])).length / list.length : 0;
  }));
  const cell = (...ids) => (n) => ids.includes(n.cell);
  for (const feel of Object.keys(FEEL_KIT)) assert.ok(of(feel).length, feel);
  // march：裏の拍（2・4 拍め）は、表の拍よりカッが多い
  const back = (odd) => (n, c) => c.perBar % 2 === 0 && off(n) === 0 && beat(n) % 2 === odd;
  const ka = (n) => n.kind === 'ka';
  assert.ok(share('march', 'hard', ka, back(1)) > share('march', 'hard', ka, back(0)) + 0.25, 'march');
  // hop：付点八分＋十六分がいちばん多い感じ
  const eds = Object.keys(FEEL_KIT).map((f) => [share(f, 'hard', cell('eds')), f]).sort((a, b) => b[0] - a[0]);
  assert.equal(eds[0][1], 'hop');
  // waltz：小節の頭の 7 割以上がドン
  for (const s of of('waltz')) for (const level of LEVELS) { const h = heads(charts.get(s)[level]); assert.ok(h.filter((n) => n.kind === 'don').length >= 0.7 * h.length, `waltz ${s.id}`); }
  // sway：4 つ割りの位置に、足した音が無い
  for (const s of of('sway')) {
    const own = new Set(s.parts[0].notes.map(([b]) => Math.round((b % 1) * 12)));
    for (const level of LEVELS) for (const n of charts.get(s)[level].notes) { const t = Math.round(off(n) * 12); assert.ok((t !== 3 && t !== 9) || own.has(t), `sway ${s.id} ${n.b}`); }
  }
  // slow：音が少なめで、連打が多め
  const rolls = (f) => mean(of(f).map((s) => { const c = charts.get(s).normal; return c.notes.filter((n) => n.end != null).length / c.length; }));
  assert.ok(mean(of('slow').map((s) => rate(charts.get(s).hard))) < 0.9 * mean(of('march').map((s) => rate(charts.get(s).hard))), 'slow：音の数');
  assert.ok(rolls('slow') > rolls('march'), 'slow：連打');
  // matsuri：どの曲にも、祭り囃子の型
  for (const s of of('matsuri')) assert.ok(charts.get(s).hard.notes.some(cell('ess', 'sse', 'ses')), `matsuri ${s.id}`);
  // dance：「ドカカ」が march より多い（十六分が間隔の下限に入る速さの曲どうしで、むずかしいをくらべる）
  const ess = (f) => mean(of(f).filter((s) => s.tempos[0][1] <= 130).map((s) => { const ns = charts.get(s).hard.notes; return ns.filter(cell('ess')).length / ns.length; }));
  assert.ok(ess('dance') > 1.3 * ess('march'), `dance ${ess('dance')} ${ess('march')}`);
  // grand：小節の頭の大きい音が march より多い
  const big = (f) => mean(of(f).map((s) => { const h = heads(charts.get(s).normal); return h.filter((n) => n.big).length / h.length; }));
  assert.ok(big('grand') > big('march') + 0.3, 'grand');
  // latin：シンコペーションの型（付点・抜き・十六分八分十六分）が march より多い
  assert.ok(share('latin', 'hard', cell('eds', 're', 'ses')) > 1.5 * share('march', 'hard', cell('eds', 're', 'ses')), 'latin');
  // flow：手がよく入れ替わる
  const turns = (f) => mean(of(f).map((s) => { const ns = charts.get(s).hard.notes; return ns.filter((n, i) => i && n.kind !== ns[i - 1].kind).length / ns.length; }));
  assert.ok(turns('flow') > turns('march'), `flow ${turns('flow')} ${turns('march')}`);
});

test('3 つ割りの曲に 4 つ割り、ふつうの曲に 3 つ割りの音を足さない', () => {
  const bad = [];
  each((c, song, level) => {
    const own = new Set(c.music.filter((n) => n.main).map((n) => n.s.toFixed(3)));
    // 「tri」が付いていなくても、裏の音がほとんど 3 つ割りの曲（茶色の小瓶など）は、3 つ割りとして扱う
    const line = song.parts[0].notes.map(([b]) => Math.round(b * 12) % 12).filter(Boolean);
    const swing = line.filter((t) => t % 4 === 0).length > line.length / 2;
    for (const n of c.notes) {
      const t = Math.round(off(n) * 12);
      if (own.has(n.s.toFixed(3)) || t === 0) continue;
      if (song.tri ? t === 3 || t === 9 : !swing && t % 4 === 0) { bad.push(`${song.id} ${level} ${n.b}`); break; }
    }
  });
  none(bad);
});

test('くり返し：弱起のある曲も、つなぎめで拍がずれない。旋律は回の数だけ鳴り、重ならない', () => {
  const bad = [];
  for (const [song, by] of charts) {
    const c = by.normal;
    const main = c.music.filter((n) => n.main);
    if (main.length !== c.rounds * song.parts[0].notes.length) bad.push(`${song.id}：音の数`);
    if (main.some((n, i) => i && n.s < main[i - 1].s + 0.02)) bad.push(`${song.id}：重なる`);
    // 小節の長さは、曲のいちばん長い小節と短い小節のあいだ
    if (!song.barAt || song.tempos.length > 1) continue;
    const len = song.barAt.slice(1).map((b, i) => ((b - song.barAt[i]) * 60) / song.tempos[0][1]);
    const got = c.bars.slice(1).map((s, i) => s - c.bars[i]);
    if (got.some((x) => x < Math.min(...len) - 1e-3 || x > Math.max(...len) + 1e-3)) bad.push(`${song.id}：小節の線`);
    // 2 回めの旋律は、1 回めと同じ、小節の中の場所にある
    if (c.rounds > 1) {
      const n = song.parts[0].notes.length;
      const shift = main[n].s - main[0].s;
      const line = new Set(c.bars.map((s) => s.toFixed(2)));
      if (c.bars.filter((s) => s < c.length - shift - 0.1).some((s) => !line.has((s + shift).toFixed(2)))) bad.push(`${song.id}：つなぎめ`);
    }
  }
  none(bad);
});

test('星：段が上がるほど大きいか同じ。やさしいは 1〜4、達人は 5〜10 に散らばる', () => {
  const seen = { easy: [0, 0, 0, 0, 0], expert: new Set() };
  for (const song of ALL) {
    const n = LEVELS.map((l) => stars(song, l));
    assert.ok(n.every((x, i) => Number.isInteger(x) && x >= 1 && x <= 10 && (!i || x >= n[i - 1])) && n[3] - n[0] >= 3 && n[0] <= 4 && n[3] >= 5, `${song.id} ${n}`);
    assert.equal(charts.get(song).hard.stars, n[2]);
    seen.easy[n[0]]++;
    seen.expert.add(n[3]);
  }
  // 曲を選ぶ手がかりになるように：どの星も 1 割以上、1 つの星に半分より多く集まらない
  assert.ok(seen.easy.slice(1).every((x) => x >= ALL.length * 0.1 && x <= ALL.length * 0.5), `やさしい ${seen.easy}`);
  assert.ok(seen.expert.size >= 5, `達人 ${[...seen.expert]}`);
});

test('全曲の判定：ぴったりならフルコンボ、30 ミリ秒のばらつきでクリア、3 つに 1 つ落とすとクリアしない', () => {
  const play = (c, level, { sd = 0, skip = () => false } = {}) => {
    const game = makeDrumGame({ notes: c.notes, level, time: (s) => 3 + s });
    const rng = makeRng(7);
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
    const taps = c.notes.filter((n) => n.end == null && !skip(n)).map((n) => ({ t: 3 + n.s + sd * gauss(), kind: n.kind })).sort((a, b) => a.t - b.t);
    for (const { t, kind } of taps) { game.sweep(t); game.press(kind, t); }
    game.sweep(Infinity);
    return game.score();
  };
  const bad = [];
  each((c, song, level) => {
    const r = play(c, level);
    if (r.maxStreak !== r.total || !r.cleared) bad.push(`${song.id} ${level}：ぴったり`);
    if (!play(c, level, { sd: 0.03 }).cleared) bad.push(`${song.id} ${level}：ばらつき`);
    if (level !== 'easy' && play(c, level, { skip: (n) => n.i % 3 === 0 }).cleared) bad.push(`${song.id} ${level}：落とす`);
  });
  none(bad);
});
