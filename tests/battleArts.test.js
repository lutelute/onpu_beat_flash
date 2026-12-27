// オトバトルの しかけ（フェルマータ・特別な敵・カード）と、曲で戦う進み方
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, multiplier, songParams, BATTLE } from '../src/core/battleEngine.js';
import { CARDS, FERMATA, SPECIALS, cardById, drawCards, freshMods, pickSpecial } from '../src/core/arts.js';
import { SONGS, planSong } from '../src/core/songs.js';
import { makeRng } from '../src/core/rng.js';

function setup(o = {}) {
  const rng = makeRng(o.seed ?? 7);
  let n = 0;
  const calls = [];
  const make = (stage, at) => {
    calls.push({ stage, ...at });
    return { key: `k${n}`, answer: String(n++ % 7), prompt: {} };
  };
  const makePhrase = (k) => Array.from({ length: k }, () => make(0, {}));
  return Object.assign(makeBattle({ rng, make, makePhrase, cols: 4, rowH: 0.22, bossH: 0.3, rngArts: makeRng(99), ...o }), { calls });
}
const run = (b, sec, fn) => {
  for (let t = 0; t < sec; t += 1 / 60) {
    b.step(1 / 60);
    fn?.(b);
    if (b.s.phase === 'over' || b.s.phase === 'won') break;
  }
};
const bot = (b, wait = 0.25) => {
  const s = b.s;
  if (s.phase === 'choice') return b.choose(0);
  if (s.phase === 'boss' && s.boss) {
    const low = s.enemies.reduce((m, e) => (!m || e.y > m.y ? e : m), null);
    return b.press(low && low.y > s.boss.y ? low.q.answer : s.boss.phrase[s.boss.idx].answer);
  }
  const e = s.enemies.filter((x) => x.y > wait).sort((a, c) => c.y - a.y)[0];
  if (e) b.press(e.q.answer);
};
const foe = (id, answer, o = {}) => ({ id, q: { answer, key: `x${id}`, prompt: {} }, kind: 'drop', x: 0.5, cx: 0.5, y: 0.3, born: 0, alive: true, sway: 0, special: null, ...o });

test('しかけを入れなければ、前と同じ：カードもフェルマータも特別な敵も無い', () => {
  const b = setup({ stages: 2 });
  const types = new Set();
  run(b, 600, (x) => {
    bot(x);
    assert.equal(x.fermata(), false);
    for (const e of x.take()) {
      types.add(e.type);
      if (e.type === 'spawn') assert.equal(e.e.special, null);
    }
  });
  assert.equal(b.s.phase, 'won');
  for (const t of ['cards', 'card', 'gaugeFull', 'fermata', 'gold', 'blast']) assert.ok(!types.has(t), t);
  assert.equal(b.s.gauge, 0);
});

test('フェルマータ：当てるとたまり、使うと敵がゆっくりになって得点が 2 倍。終わればもとの速さ', () => {
  const b = setup({ arts: true });
  run(b, BATTLE.intro + 0.1);
  const n = Math.ceil(1 / FERMATA.per);
  for (let i = 0; i < n; i++) {
    b.s.enemies = [foe(500 + i, '3')];
    assert.equal(b.press('3').type, 'hit');
  }
  assert.equal(b.s.gauge, 1);
  assert.ok(b.take().some((e) => e.type === 'gaugeFull'));
  const e = foe(900, '3', { y: 0.1 });
  const speed = () => {
    Object.assign(e, { y: 0.1, alive: true });
    b.s.enemies = [e];
    b.s.spawnLeft = 99;
    b.step(1 / 60);
    return e.y - 0.1;
  };
  const v0 = speed();
  assert.equal(b.fermata(), true);
  assert.equal(b.fermata(), false, '続けては使えない');
  assert.ok(Math.abs(speed() / v0 - FERMATA.slow) < 1e-6);
  b.s.combo = 0;
  const pts = b.press('3').pts;
  b.s.enemies = [];
  b.s.spawnLeft = 99;
  run(b, FERMATA.sec + 0.1);
  b.s.combo = 0;
  b.s.enemies = [foe(901, '3', { y: e.y })];
  assert.ok(Math.abs(pts / b.press('3').pts - 2) < 0.03);
  assert.ok(Math.abs(speed() / v0 - 1) < 1e-6);
});

test('フェルマータの自動：敵が砦に近づいたときに使う', () => {
  const b = setup({ arts: true, autoFermata: true });
  run(b, BATTLE.intro + 0.1);
  b.s.gauge = 1;
  b.s.enemies = [foe(1, '3', { y: 0.5 })];
  b.step(0.01);
  assert.equal(b.s.fermatas, 0);
  b.s.enemies = [foe(1, '3', { y: 0.85 })];
  b.step(0.01);
  assert.equal(b.s.fermatas, 1);
});

test('特別な敵：よろいは 2 音、金は回復、花火は近くの 2 体を巻きこむ', () => {
  const b = setup({ arts: true });
  run(b, BATTLE.intro + 0.1);
  const next = { answer: '5', key: 'next', prompt: {} };
  const armor = foe(1, '3', { special: 'armor', next });
  b.s.enemies = [armor];
  let r = b.press('3');
  assert.equal(r.broke, true);
  assert.equal(r.q.key, 'x1', '答えた音は、よろいの上の音');
  assert.equal(b.s.enemies.length, 1);
  assert.equal(b.s.kills, 0);
  r = b.press('5');
  assert.equal(r.broke, false);
  assert.equal(r.q.key, 'next');
  assert.equal(b.s.enemies.length, 0);

  b.s.hearts = 3;
  b.s.enemies = [foe(2, '3', { special: 'gold' })];
  b.press('3');
  assert.equal(b.s.hearts, 4);
  b.s.hearts = b.s.maxHearts;
  b.s.gauge = 0;
  b.s.enemies = [foe(3, '3', { special: 'gold' })];
  b.press('3');
  assert.ok(b.s.gauge > 3 * FERMATA.per, '減っていなければフェルマータがたまる');

  const kills = b.s.kills;
  const logged = b.s.log.length;
  b.s.enemies = [foe(4, '3', { special: 'bomb' }), foe(5, '1', { x: 0.6 }), foe(6, '1', { x: 0.9 }), foe(7, '1', { x: 0.55 })];
  b.press('3');
  assert.deepEqual(b.s.enemies.map((e) => e.id), [6], '近いほうから 2 体');
  assert.equal(b.s.kills, kills + 3);
  assert.equal(b.s.log.length, logged + 1, '巻きこんだ敵は、成績に数えない');
  assert.equal(b.s.specials, 4);
});

test('特別な敵の割合：出はじめるステージを守り、ほどほどの数', () => {
  const rng = makeRng(3);
  const count = {};
  for (let i = 0; i < 4000; i++) {
    const k = pickSpecial(rng, 1);
    count[k] = (count[k] ?? 0) + 1;
  }
  assert.equal(count.armor, undefined);
  for (const k of ['gold', 'bomb']) assert.ok(Math.abs(count[k] / 4000 - SPECIALS[k].rate) < 0.02);
});

test('カード：ステージクリアのあと 3 枚から選ぶ。すぐには選べず、1〜3 番か ド・ミ・ソ で選べる', () => {
  const b = setup({ arts: true, stages: 3 });
  run(b, 300, (x) => { if (x.s.phase !== 'choice') bot(x); });
  assert.equal(b.s.phase, 'choice', '選ぶまで待つ');
  const cards = b.s.cards;
  assert.equal(new Set(cards).size, 3);
  b.s.phaseLeft = 0.5;
  assert.equal(b.choose(0), null, '出てすぐは選べない');
  b.step(0.6);
  assert.equal(b.press('2'), null, 'レ では選べない');
  const r = b.press('64'); // ミ（高さまで答えるときの番号）
  assert.equal(r.card.id, cards[1]);
  assert.equal(b.s.phase, 'intro');
  assert.equal(b.s.stage, 2);
  assert.deepEqual(b.s.owned, { [cards[1]]: 1 });
});

test('カード：最後のステージのあとと、ボスだけの戦いでは出ない', () => {
  for (const o of [{ stages: 1 }, { stages: 2, bossOnly: true }]) {
    const b = setup({ arts: true, ...o });
    let seen = false;
    run(b, 600, (x) => {
      bot(x);
      seen ||= x.s.phase === 'choice';
    });
    assert.equal(b.s.phase, 'won');
    assert.equal(seen, false);
  }
});

test('カードの効き目：どのカードも何かを変え、重ねられる回数を超えて出ない', () => {
  for (const c of CARDS) {
    const m = freshMods();
    c.apply(m);
    assert.notDeepEqual(m, freshMods(), c.id);
    assert.ok(c.name && c.read && c.mean && c.text);
  }
  const owned = Object.fromEntries(CARDS.map((c) => [c.id, c.max]));
  assert.deepEqual(drawCards(makeRng(1), owned), []);
  assert.deepEqual(drawCards(makeRng(1), { ...owned, eco: 0 }), ['eco']);
  assert.equal(cardById('dacapo').read, 'ダ・カーポ');
  assert.equal(multiplier(7), 1);
  assert.equal(multiplier(7, 7), 2);
});

test('カードの効き目：立て直し・上限・外したあと', () => {
  const b = setup({ arts: true });
  run(b, BATTLE.intro + 0.1);
  cardById('dacapo').apply(b.s.mods);
  cardById('tenuto').apply(b.s.mods);
  cardById('staccato').apply(b.s.mods);
  b.s.hearts = 1;
  b.s.enemies = [foe(1, '3', { y: 0.9999 })];
  b.step(0.05);
  assert.equal(b.s.hearts, 2);
  assert.notEqual(b.s.phase, 'over');
  b.s.hearts = 1;
  b.s.guardUntil = -1;
  b.s.enemies = [foe(2, '3', { y: 0.9999 })];
  b.step(0.05);
  assert.equal(b.s.phase, 'over', '2 度めは無い');

  const c = setup({ arts: true });
  run(c, BATTLE.intro + 0.1);
  cardById('tenuto').apply(c.s.mods);
  cardById('staccato').apply(c.s.mods);
  c.s.combo = 13;
  c.s.enemies = [foe(1, '3')];
  c.press('1');
  assert.equal(c.s.combo, 6);
  c.s.spawnLeft = 99;
  c.step(BATTLE.jam * 0.5);
  assert.equal(c.press('3').type, 'hit', '早く撃ち直せる');
});

test('しかけを入れても、敵の出る順番と問題は同じ種なら同じ', () => {
  const list = () => {
    const b = setup({ arts: true, stages: 2 });
    const out = [];
    run(b, 600, (x) => {
      bot(x);
      for (const e of x.take()) if (e.type === 'spawn') out.push(`${e.e.q.key}:${e.e.special}`);
    });
    return out;
  };
  assert.deepEqual(list(), list());
});

test('音階：群れごとの数を決められ、何番めの敵かが問題づくりに渡る', () => {
  const b = setup({ waveQuota: (stage, wave) => [8, 8, 12][wave - 1], stages: 1 });
  run(b, 600, (x) => bot(x));
  assert.equal(b.s.phase, 'won');
  const waves = [1, 2, 3].map((w) => b.calls.filter((c) => c.wave === w && !c.minion).map((c) => c.i));
  assert.deepEqual(waves, [8, 8, 12].map((n) => Array.from({ length: n }, (_, i) => i)));
});

// ---- 曲 ----
function songBattle(song, o = {}, planO = {}) {
  const plan = planSong(song, { density: 'normal', length: 'n64', ...planO });
  const bossFrom = plan.notes.length - plan.finale.reduce((a, b) => a + b, 0);
  const mean = plan.notes.at(-1).t / Math.max(1, plan.notes.length - 1);
  const q = (n) => ({ answer: String(n.midi % 12), key: `n${n.i}`, prompt: {}, n });
  const asked = [];
  const b = makeBattle({
    rng: makeRng(1), cols: 4, rowH: 0.22, bossH: 0.3, stages: 1, arts: true, rngArts: makeRng(2),
    make: (stage, { i }) => (asked.push(i), q(plan.notes[i])),
    makePhrase: (len, stage, k) => {
      const from = bossFrom + plan.finale.slice(0, k).reduce((a, x) => a + x, 0);
      return plan.notes.slice(from, from + len).map(q);
    },
    song: { notes: plan.notes.map((n) => ({ t: n.t, x: (n.midi - 55) / 24 })), finale: plan.finale, gap: mean },
    ...o,
  });
  return { b, plan, asked, bossFrom };
}

for (const field of ['fall', 'around']) {
  test(`曲で戦う（${field}）：どの曲も、曲の順番どおりに出て、最後はボス。全部答えれば全部の音が鳴る`, () => {
    const lanes = [[0, 0.5], [1, 0.5], [0.5, 0], [0.5, 1]].map(([x0, y0]) => ({ x0, y0, x1: 0.5 + (x0 - 0.5) * 0.3, y1: 0.5 + (y0 - 0.5) * 0.3 }));
    const geo = { lanes, hw: 0.08, hh: 0.06, mx: 0, my: 0, rows: false, rowY0: 0, rowY1: 1, boss: { w: 0.4, h: 0.1, y0: 0, y1: 0.4 } };
    for (const song of SONGS) for (const density of ['easy', 'full']) {
      const { b, plan, asked, bossFrom } = songBattle(song, { field, geo: field === 'around' ? geo : null }, { density });
      run(b, 900, (x) => bot(x, 0.1));
      assert.equal(b.s.phase, 'won', `${song.title} ${density}: ${b.s.phase}`);
      assert.deepEqual(asked, Array.from({ length: bossFrom }, (_, i) => i));
      const hit = b.s.log.filter((l) => l.ok).map((l) => l.q.n.i);
      assert.equal(new Set(hit).size, plan.notes.length, song.title);
      assert.equal(b.s.fullCombo, true);
      assert.ok(b.take().every((e) => !e.e?.special), '曲には特別な敵を出さない');
    }
  });
}

test('曲で戦う：何もしなければ終わる（止まったままにならない）。敵は重ならない', () => {
  const { b } = songBattle(SONGS[0], {}, { density: 'full' });
  run(b, 300, (x) => {
    const es = x.s.enemies;
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
      assert.ok(Math.abs(es[i].cx - es[j].cx) > 0.01 || Math.abs(es[i].y - es[j].y) >= x.s.rowH - 1e-9);
    }
  });
  assert.equal(b.s.phase, 'over');
  assert.equal(b.s.fullCombo, false);
  const p = songParams(0.4, 10);
  assert.ok(p.fall >= 3.4 && songParams(3, 10).fall <= 9);
});
