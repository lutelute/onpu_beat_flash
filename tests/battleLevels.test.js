// オトバトルの難しさ：1 音を答えるのに決まった秒数かかる「模擬の人」に 3 ステージ遊ばせ、段階がねらいどおりかを確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, loadOf, makeBattle, nextPace, PACE, rankOfTime } from '../src/core/battleEngine.js';
import { battleGeometry, engineLayout } from '../src/core/battleLayout.js';
import { makeRng } from '../src/core/rng.js';

const layout = engineLayout(battleGeometry({ W: 1152, H: 505, span: { lo: -4, hi: 12 }, maxPhrase: 6 }));

/** rt 秒（±25%）で答え、err の割合でまちがえる人。戻り値は勝ったか・届かれた数・手のあいていた割合 */
function play({ rt, err, level, seed, pace }) {
  const rng = makeRng(seed);
  const rngQ = makeRng(seed + 9);
  const me = makeRng(seed + 77);
  const make = () => ({ answer: String(rngQ.int(7)), key: 'k', prompt: {} });
  const b = makeBattle({ rng, make, makePhrase: (n) => Array.from({ length: n }, make), ...layout, speed: LEVELS[level], adapt: level === 'auto', pace, stages: 3 });
  const dt = 1 / 30;
  let look = null; // いま読んでいる敵
  let left = 0;
  let idle = 0;
  let busy = 0;
  for (let t = 0; t < 1500 && b.s.phase !== 'over' && b.s.phase !== 'won'; t += dt) {
    b.step(dt);
    b.take();
    const s = b.s;
    if (s.phase !== 'wave' && s.phase !== 'boss') continue;
    const want = s.enemies.reduce((m, e) => (!m || e.y > m.y ? e : m), null) ?? (s.boss && 'boss');
    if (!want) {
      look = null;
      idle += dt;
      continue;
    }
    busy += dt;
    if (!look) {
      look = want;
      left = rt * (0.75 + me.next() * 0.5);
    }
    left -= dt;
    if (left > 0) continue;
    const q = look === 'boss' ? s.boss?.phrase[s.boss.idx] : look.alive && look.q;
    if (q) b.press(me.next() < err ? String((Number(q.answer) + 1) % 7) : q.answer);
    look = null;
  }
  return { won: b.s.phase === 'won', breaches: b.s.breaches, idle: idle / (idle + busy), pace: b.s.pace };
}
const PEOPLE = { slow: { rt: 3, err: 0.15 }, normal: { rt: 1.8, err: 0.08 }, fast: { rt: 1.1, err: 0.04 }, expert: { rt: 0.7, err: 0.02 } };
const ORDER = Object.keys(PEOPLE);
const tryout = (who, level, o = {}) => {
  const list = Array.from({ length: 12 }, (_, i) => play({ ...PEOPLE[who], level, seed: 1 + i * 31, ...o }));
  const avg = (f) => list.reduce((a, r) => a + Number(f(r)), 0) / list.length;
  return { won: avg((r) => r.won), breaches: avg((r) => r.breaches), idle: avg((r) => r.idle), pace: avg((r) => r.pace) };
};

test('難しさの 4 段階：向いている人はほぼ勝て、1 つ上の段階では勝てない', () => {
  ORDER.forEach((who, i) => {
    const mine = tryout(who, who);
    assert.ok(mine.won >= 0.75, `${who}: 勝率 ${mine.won}`);
    if (i < 3) {
      const up = tryout(who, ORDER[i + 1]);
      assert.ok(up.won <= 0.25, `${who} が ${ORDER[i + 1]} で勝率 ${up.won}`);
    }
    if (i > 0) {
      const down = tryout(who, ORDER[i - 1]);
      assert.ok(down.idle > mine.idle + 0.08, `${who}: 1 つ下は手があく（${down.idle.toFixed(2)} と ${mine.idle.toFixed(2)}）`);
    }
  });
});

test('おまかせ：どの速さの人にも合い、ほぼ勝てて、待ちすぎない', () => {
  const paces = [];
  for (const who of ORDER) {
    const first = tryout(who, 'auto');
    assert.ok(first.won >= 0.8, `${who}: 勝率 ${first.won}`);
    assert.ok(first.breaches < 2.5, `${who}: 届かれた ${first.breaches}`);
    // 2 回めは前の続きの速さから始まるので、はじめから待たされない
    const again = tryout(who, 'auto', { pace: first.pace });
    assert.ok(again.won >= 0.8, `${who}: 2 回めの勝率 ${again.won}`);
    assert.ok(again.idle < 0.2, `${who}: 2 回めの待ち ${again.idle}`);
    paces.push(first.pace);
  }
  assert.ok(paces.every((p, i) => !i || p < paces[i - 1]), `速く答える人ほど速い: ${paces}`);
});

test('おまかせの計算：答える速さに合わせ、届かれたら速くしない。範囲の中に収まる', () => {
  const o = { every: 2, load: 0.8 };
  const w = (x) => ({ hits: 6, busy: 9.6, breaches: 0, ...x }); // 1 音 1.6 秒 → 間隔 2 秒でちょうど
  assert.ok(Math.abs(nextPace(1, w({}), o) - 1) < 1e-9);
  assert.ok(nextPace(1, w({ busy: 6 }), o) < 0.8);
  assert.ok(nextPace(1, w({ busy: 14 }), o) > 1.2);
  assert.ok(nextPace(1, w({ busy: 6, breaches: 1 }), o) > 1, '速く答えていても、届かれたらゆっくり');
  assert.ok(nextPace(1, w({ breaches: 2 }), o) >= 1.2);
  assert.equal(nextPace(1, { hits: 1, busy: 1, breaches: 0 }, o), 1, '答えが少なければ動かさない');
  assert.equal(nextPace(PACE.min, w({ busy: 1 }), o), PACE.min);
  assert.equal(nextPace(PACE.max, w({ busy: 60, breaches: 3 }), o), PACE.max);
  assert.ok(loadOf(1) < loadOf(3) && loadOf(99) <= 0.9);
});

// ---------------- 遊びながら難しさを変える（retune） ----------------
const battle = (o = {}) => {
  const rng = makeRng(3);
  let n = 0;
  const make = () => ({ key: `k${n}`, answer: String(n++ % 7), prompt: {} });
  return makeBattle({ rng, make, makePhrase: (k) => Array.from({ length: k }, make), cols: 6, rowH: 0.2, bossH: 0.3, hearts: 99, ...o });
};
const go = (b, sec) => { for (let t = 0; t < sec; t += 1 / 60) b.step(1 / 60); };

test('途中で難しさを上げると、いる敵の降りる速さも、次の敵までの間も、その場で変わる', () => {
  const b = battle();
  go(b, 4);
  const e = b.s.enemies[0];
  const speed = () => { const y = e.y; go(b, 0.5); return e.y - y; };
  const slow = speed();
  const left = b.s.spawnLeft;
  b.retune({ speed: LEVELS.fast });
  assert.ok(Math.abs(b.s.spawnLeft / left - LEVELS.fast) < 1e-9);
  assert.ok(Math.abs(speed() / slow - 1 / LEVELS.fast) < 0.02);
  assert.equal(b.s.stage, 1);
});

test('おまかせに切り替えると、いまの速さから続ける。決まった難しさに戻すと、その速さになる', () => {
  const b = battle({ speed: LEVELS.fast });
  go(b, 3);
  const fall = b.params().fall;
  b.retune({ speed: LEVELS.auto, adapt: true });
  assert.ok(Math.abs(b.params().fall - fall) < 1e-9);
  assert.equal(rankOfTime(b.s.pace, ['slow', 'normal', 'fast', 'expert']), 2);
  b.retune({ speed: LEVELS.slow, adapt: false });
  assert.equal(b.s.pace, 1);
  assert.ok(b.params().fall > fall * 2);
});

test('近い敵の音名は、途中でオンにするとすぐ出て、オフにすると次から出ない', () => {
  const b = battle();
  go(b, 9.5);
  assert.ok(b.s.enemies.some((e) => e.y >= 0.62) && b.s.enemies.every((e) => !e.hinted));
  b.retune({ hint: true });
  go(b, 0.05);
  assert.ok(b.s.enemies.some((e) => e.hinted));
  b.retune({ hint: false });
  const before = b.s.enemies.filter((e) => e.hinted).length;
  go(b, 2);
  assert.ok(b.s.enemies.filter((e) => e.hinted).length <= before);
});

test('曲：途中で速くすると、並びはそのままで、音の来る間と降りる速さが変わる', () => {
  const notes = Array.from({ length: 12 }, (_, i) => ({ t: i, x: 0.5 }));
  const at = (rate) => {
    const b = battle({ song: { notes, finale: [], gap: 1 } });
    if (rate) b.retune({ songRate: rate });
    const born = [];
    for (let t = 0; t < 12; t += 1 / 60) {
      b.step(1 / 60);
      for (const ev of b.take()) if (ev.type === 'spawn') born.push(b.s.t);
      for (const e of b.s.enemies) if (e.y > 0.3) b.press(e.q.answer);
    }
    return { gap: born[4] - born[3], fall: b.params().fall, first: b.s.log.slice(0, 5).map((r) => r.q.key) };
  };
  const a = at(0);
  const c = at(2);
  assert.ok(Math.abs(a.gap - 1) < 0.05 && Math.abs(c.gap - 0.5) < 0.05, `${a.gap} ${c.gap}`);
  assert.ok(c.fall < a.fall);
  assert.deepEqual(a.first, c.first);
});

test('時間の倍率が、段の何番めか', () => {
  const steps = ['slow', 'normal', 'fast', 'expert'];
  assert.equal(rankOfTime(2.4, steps), -0.5);
  assert.equal(rankOfTime(1, steps), 1);
  assert.equal(rankOfTime(0.8, steps), 1.5);
  assert.equal(rankOfTime(0.3, steps), 3.5);
});
