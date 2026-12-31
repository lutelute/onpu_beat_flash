import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rhythmPattern, cardOf, CELLS } from '../src/generators/rhythmPattern.js';
import { makeRng } from '../src/core/rng.js';
import { sanitizeSettings } from '../src/core/settings.js';
import { stepFrom } from '../src/core/ladder.js';

const g = rhythmPattern;
const KIND_IDS = g.fields(g.defaults).find((f) => f.key === 'kinds').options.map((o) => o.id);
/** 組の選び方の全部（1 つ以上） */
const COMBOS = Array.from({ length: 2 ** KIND_IDS.length - 1 }, (_, i) => KIND_IDS.filter((_id, k) => (i + 1) & (1 << k)));

test('どの設定でも、小節は拍子どおりに埋まり、叩く音が必ずある', () => {
  for (const level of ['1', '2', '3', '4', '5', '6']) {
    for (const time of ['2', '3', '4']) {
      for (const rests of [true, false]) {
        const s = { level, time, measures: '2', rests, weak: false };
        const rng = makeRng(1);
        const allowed = new Set(g.pool(s).map((c) => c.id));
        for (let i = 0; i < 300; i++) {
          const q = g.make(s, { rng });
          assert.equal(q.prompt.measures.length, 2);
          for (const m of q.prompt.measures) {
            assert.equal(m.reduce((t, n) => t + n.ticks, 0), Number(time) * 12, '小節の長さ');
            assert.ok(m.some((n) => !n.rest), '休符だけの小節');
          }
          if (!rests) assert.ok(q.prompt.measures.flat().every((n) => !n.rest), '休符なしの設定で休符');
          for (const c of q.cells) assert.ok(allowed.has(c) || c === 'q', `出ないはずの型 ${c}`);
          // 叩く時刻は小節の中で増えていく
          for (let k = 1; k < q.onsets.length; k++) assert.ok(q.onsets[k].beat > q.onsets[k - 1].beat);
          assert.ok(q.onsets.every((o) => o.beat >= 0 && o.beat < 2 * Number(time)));
        }
      }
    }
  }
});

test('難しさが上がると、その段の型が出てくる', () => {
  const seen = (level) => {
    const rng = makeRng(3);
    const ids = new Set();
    for (let i = 0; i < 400; i++) g.make({ level, time: '4', measures: '2', rests: true, weak: false }, { rng }).cells.forEach((c) => ids.add(c));
    return ids;
  };
  assert.ok(!seen('1').has('e2'), '四分と二分のとき八分は出ない');
  assert.ok(seen('2').has('e2'));
  assert.ok(seen('3').has('sync') && seen('3').has('eds'));
  assert.ok(seen('4').has('s4'));
  // どの段でも、その段までの型は全部一度は出て、上の段の型は出ない
  for (const level of ['1', '2', '3', '4', '5', '6']) {
    const ids = seen(level);
    for (const c of CELLS) assert.equal(ids.has(c.id), c.level <= Number(level), `段 ${level} の ${c.id}`);
  }
});

test('自分で組み合わせる：どの組み合わせ・拍子でも作れて、選んだ組の型だけが出る（余りは四分音符）', () => {
  for (const kinds of COMBOS) for (const time of ['2', '3', '4']) for (const rests of [true, false]) for (const ties of [true, false]) {
    const s = { ...g.defaults, level: 'pick', kinds, time, rests, ties };
    const allowed = new Set(CELLS.filter((c) => kinds.includes(c.kind) && (rests || !c.rest)).map((c) => c.id));
    const rng = makeRng(11);
    for (let i = 0; i < 12; i++) {
      const q = g.make(s, { rng });
      for (const m of q.prompt.measures) assert.equal(m.reduce((t, n) => t + n.ticks, 0), Number(time) * 12);
      for (const [mi] of q.prompt.measures.entries()) assert.ok(q.onsets.some((o) => o.measure === mi), '叩く音の無い小節');
      for (const c of q.cells) assert.ok(allowed.has(c) || c === 'q', `${kinds.join('+')} で ${c}`);
    }
  }
});

test('自分で組み合わせる：2拍3連だけの 3/4 は、残りの 1 拍を四分音符で埋める', () => {
  const q = g.make({ ...g.defaults, level: 'pick', kinds: ['tq'], time: '3', measures: '4' }, { rng: makeRng(2) });
  for (const m of q.prompt.measures) assert.deepEqual(m.map((n) => [n.cell, n.ticks]), [['tq3', 8], ['tq3', 8], ['tq3', 8], ['q', 12]]);
});

test('連符の拍：3連符は 1/3 拍ずつ、2拍3連は 2/3 拍ずつ、6連符は 1/6 拍ずつ', () => {
  const beats = (kinds, id) => {
    const rng = makeRng(4);
    for (let i = 0; i < 200; i++) {
      const q = g.make({ ...g.defaults, level: 'pick', kinds, time: '2', measures: '1', rests: false }, { rng });
      if (q.prompt.measures[0][0].cell === id) return q.onsets.filter((o) => o.index < CELLS.find((c) => c.id === id).notes.length).map((o) => o.beat);
    }
    return null;
  };
  const near = (got, want) => {
    assert.equal(got?.length, want.length);
    got.forEach((b, i) => assert.ok(Math.abs(b - want[i]) < 1e-9, `${got}`));
  };
  near(beats(['t'], 't3'), [0, 1 / 3, 2 / 3]);
  near(beats(['t'], 't21'), [0, 2 / 3]);
  near(beats(['t'], 't12'), [0, 1 / 3]);
  near(beats(['tq'], 'tq3'), [0, 2 / 3, 4 / 3]);
  near(beats(['six'], 's6'), [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6]);
  near(beats(['six'], 'tss'), [0, 1 / 6, 2 / 6, 4 / 6]);
});

test('タイ：休符・1 音どうしはつながず、続けてつながず、つながれた音は叩かない。どの小節にも叩く音が残る', () => {
  let ties = 0;
  let across = 0;
  let chances = 0;
  for (const s of [
    ...['1', '2', '3', '4', '5', '6'].map((level) => ({ ...g.defaults, level })),
    ...COMBOS.map((kinds) => ({ ...g.defaults, level: 'pick', kinds })),
  ]) for (const time of ['2', '3', '4']) {
    const rng = makeRng(21);
    for (let i = 0; i < 30; i++) {
      const q = g.make({ ...s, time, measures: '4', ties: true }, { rng });
      const flat = q.prompt.measures.flatMap((m, mi) => m.map((n, ni) => ({ ...n, mi, ni })));
      const cells = [];
      for (const n of flat) n.cellStart ? cells.push([n]) : cells.at(-1).push(n);
      cells.forEach((b, k) => {
        assert.ok(b.slice(1).every((n) => !n.tied), '型の途中の音がつながれている');
        const a = cells[k - 1];
        const ok = a && !a.at(-1).rest && !b[0].rest && (a.length > 1 || b.length > 1);
        if (ok) chances++;
        if (!b[0].tied) return;
        ties++;
        if (a?.[0].mi !== b[0].mi) across++;
        assert.ok(ok, 'つないではいけない所のタイ');
        assert.ok(!a[0].tied, 'タイが 2 つ続く');
      });
      // onsets は、休符でもタイの先でもない音とちょうど同じ
      assert.deepEqual(q.onsets.map((o) => [o.measure, o.index]), flat.filter((n) => !n.rest && !n.tied).map((n) => [n.mi, n.ni]));
      for (let m = 0; m < 4; m++) assert.ok(q.onsets.some((o) => o.measure === m), '叩く音の無い小節');
    }
  }
  assert.ok(across > 100, '小節線をまたぐタイが出ない');
  assert.ok(ties / chances > 0.12 && ties / chances < 0.3, `タイの割合 ${ties}/${chances}`);
});

test('タイをオンにしても、1 問めの型の並びは同じ。オフならどこもつながない', () => {
  const s = { ...g.defaults, level: '5', measures: '4' };
  const off = g.make(s, { rng: makeRng(77) });
  const on = g.make({ ...s, ties: true }, { rng: makeRng(77) });
  assert.equal(on.key, off.key);
  assert.ok(off.prompt.measures.flat().every((n) => !n.tied));
});

/** タイありの、いろいろな設定の問題 */
function* tiedQuestions(per, ties = true) {
  for (const s of [
    ...['1', '2', '3', '4', '5', '6'].map((level) => ({ ...g.defaults, level })),
    ...COMBOS.map((kinds) => ({ ...g.defaults, level: 'pick', kinds })),
  ]) for (const time of ['2', '3', '4']) for (const rests of [true, false]) {
    const rng = makeRng(33);
    for (let i = 0; i < per; i++) yield g.make({ ...s, time, rests, measures: '4', ties }, { rng });
  }
}

test('同じ種なら、型の並びとタイの場所は 2.7.0 と同じ', () => {
  const sum = createHash('sha256');
  for (const q of tiedQuestions(6)) sum.update(`${q.key}/${q.prompt.measures.flat().map((n) => (n.tied ? 1 : 0)).join('')}\n`);
  assert.equal(sum.digest('hex').slice(0, 16), '71e301f5c1985bc3'); // カードの番号を足す前の版で作った値
});

test('タイのカードの番号：頭がつながれた型の音に付き、カードの叩く場所が、問題の中のその 2 つの型と一致する', () => {
  let seen = 0;
  for (const q of tiedQuestions(6)) {
    // 譜面から、型の始まりの拍とつながれた頭を数え直す
    const cells = [];
    let pos = 0;
    q.prompt.measures.forEach((m, mi) => m.forEach((n) => {
      if (n.cellStart) cells.push({ id: n.cell, mi, from: pos, tied: !!n.tied });
      pos += n.ticks;
      cells.at(-1).to = pos;
    }));
    const inside = ({ from, to }) => q.onsets.filter((o) => o.beat * 12 > from - 1e-6 && o.beat * 12 < to - 1e-6);
    const want = [];
    cells.forEach((b, i) => {
      if (!b.tied) return assert.ok(inside(b).every((o) => !('tie' in o)), 'つながれていない型に番号が付いている');
      const a = cells[i - 1];
      const id = `${a.id}~${a.mi === b.mi ? '' : '|'}${b.id}`;
      want.push({ beat: b.from / 12, id });
      assert.ok(inside(b).every((o) => o.tie === id), id);
      const card = cardOf(id);
      const got = [...inside(a), ...inside(b)].map((o) => o.beat - a.from / 12);
      assert.equal(got.length, card.onsets.length, id);
      got.forEach((beat, k) => assert.ok(Math.abs(beat - card.onsets[k].beat) < 1e-9, id));
      seen++;
    });
    assert.deepEqual(q.ties, want);
  }
  assert.ok(seen > 1000);
  for (const q of tiedQuestions(2, false)) assert.ok(!q.ties.length && q.onsets.every((o) => !('tie' in o)));
});

test('判定の幅に使う間隔は連符の型だけに付く（譜面でとなりの音までの近いほう）', () => {
  const rng = makeRng(8);
  const GAPS = { t3: 4, t21: 4, t12: 4, tr1: 4, tr2: 4, tr3: 4, tq3: 8, s6: 2 };
  for (let i = 0; i < 300; i++) {
    const q = g.make({ ...g.defaults, level: '6', ties: i % 2 === 0 }, { rng });
    for (const o of q.onsets) {
      const n = q.prompt.measures[o.measure][o.index];
      if (!n.tuplet) assert.equal(o.gap, undefined);
      else if (!n.cellStart && GAPS[o.cell]) assert.ok(Math.abs(o.gap * 12 - GAPS[o.cell]) < 1e-9, `${o.cell} ${o.gap}`);
      else assert.ok(o.gap > 0 && o.gap * 12 <= n.ticks + 1e-9);
    }
  }
});

test('自己ベストの鍵：段 5・6 は今の書式、組み合わせは kinds、タイは印を足す', () => {
  const s = { ...g.defaults, time: '4', measures: '2', rests: true };
  assert.equal(g.signature({ ...s, level: '2' }), '2|4|2|r');
  assert.equal(g.signature({ ...s, level: '6' }), '6|4|2|r');
  assert.equal(g.signature({ ...s, level: '2', ties: true }), '2|4|2|r|tie');
  assert.equal(g.signature({ ...s, level: 'pick', kinds: ['t', 'e'] }), 'pick|4|2|r|e+t'); // 選んだ順によらない
  assert.equal(g.signature({ ...s, level: 'pick', kinds: ['e', 't'], rests: false, ties: true }), 'pick|4|2||e+t|tie');
});

test('遊びながら難しさを変える：「自分で組み合わせる」からは、選んだ組に近い段へ移る', () => {
  const o = g.live[0].options;
  const rank = (kinds) => g.pickRank({ kinds });
  assert.equal(stepFrom(o, rank(['e', 't']), 1), '5');
  assert.equal(stepFrom(o, rank(['e', 't']), -1), '4');
  assert.equal(stepFrom(o, rank(['q']), 1), '1');
  assert.equal(stepFrom(o, rank(['q']), -1), undefined);
  assert.equal(stepFrom(o, rank(['six']), 1), '6');
});

test('苦手な型を多めに', () => {
  const s = { level: '4', time: '4', measures: '4', rests: true, weak: true };
  const count = (weight) => {
    const rng = makeRng(5);
    let n = 0;
    for (let i = 0; i < 300; i++) n += g.make(s, { rng, weight }).cells.includes('ses') ? 1 : 0;
    return n;
  };
  assert.ok(count((k) => (k === 'ses' ? 20 : 1)) > count(() => 1) * 1.5);
});

test('壊れた保存値でも作れる', () => {
  const s = sanitizeSettings({ level: '9', time: 'x', measures: 7, rests: 'no' }, g.defaults, g.fields);
  assert.deepEqual(s, g.defaults);
  g.make(s, { rng: makeRng(1) });
  // 2.6.0 で保存した設定（kinds・ties が無い）は、タイなしで開く
  const old = sanitizeSettings({ level: '4', time: '3', measures: '1', rests: false, weak: true }, g.defaults, g.fields);
  assert.deepEqual(old, { ...g.defaults, level: '4', time: '3', measures: '1', rests: false, weak: true });
  // 組み合わせ・タイの壊れた値
  for (const kinds of [[], 'e', null, 3, ['zzz'], {}]) {
    const p = sanitizeSettings({ level: 'pick', kinds, ties: 'yes' }, g.defaults, g.fields);
    assert.equal(p.level, 'pick');
    assert.deepEqual(p.kinds, g.defaults.kinds);
    assert.equal(p.ties, false);
    g.make(p, { rng: makeRng(1) });
  }
  assert.deepEqual(sanitizeSettings({ level: 'pick', kinds: ['t', 'zzz', 'e', 'e'] }, g.defaults, g.fields).kinds, ['e', 't']);
  // 確かめる前の設定がそのまま来ても、四分音符で埋めて作れる
  assert.deepEqual(g.make({ level: 'pick', time: '2', measures: '1' }, { rng: makeRng(1) }).cells, ['q']);
});
