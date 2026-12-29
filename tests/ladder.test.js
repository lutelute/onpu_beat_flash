import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankOf, stepFrom, easiest, spanText } from '../src/core/ladder.js';
import { GENERATORS } from '../src/generators/index.js';
import { makeRng } from '../src/core/rng.js';

const SETS = [['a', 'b'], ['a', 'b', 'c', 'd'], ['a', 'b', 'c', 'd', 'e']].map((id) => ({ id, label: `${id.length}種類` }));
const NUMS = [3000, 2000, 1000, 500].map((id) => ({ id, label: String(id) })); // 右へ行くほど小さい

test('値が段の何番めか。段に無い値は、段と段の間', () => {
  assert.equal(rankOf(SETS, ['b', 'a']), 0); // 並び順は問わない
  assert.equal(rankOf(SETS, ['a', 'b', 'c']), 0.5);
  assert.equal(rankOf(SETS, ['x', 'y', 'z', 'w', 'v', 'u']), 2.5);
  assert.equal(rankOf(NUMS, 1000), 2);
  assert.equal(rankOf(NUMS, 800), 2.5);
  assert.equal(rankOf(NUMS, 4000), -0.5);
});

test('段の上げ下げ：間の値からは、すぐ隣の段へ。端では動かない', () => {
  assert.deepEqual(stepFrom(SETS, 0.5, 1), SETS[1].id);
  assert.deepEqual(stepFrom(SETS, 0.5, -1), SETS[0].id);
  assert.equal(stepFrom(SETS, 0, -1), undefined);
  assert.equal(stepFrom(SETS, 2, 1), undefined);
  assert.deepEqual(stepFrom(SETS, 2.5, -1), SETS[2].id); // 段より多く選んでいても、下げれば段に戻る
  assert.equal(stepFrom(SETS, 2.5, 1), undefined);
  assert.equal(stepFrom(NUMS, 2.5, 1), 500);
  assert.equal(stepFrom(NUMS, -0.5, 1), 3000);
  assert.equal(stepFrom(NUMS, 0, 9), 500); // 大きく回しても端で止まる
});

test('途中で変えた回は、項目ごとにいちばんやさしい値を残す', () => {
  const ladders = { range: [{ id: 'staff' }, { id: 'near' }, { id: 'wide' }], acc: [{ id: 'none' }, { id: 'both' }] };
  const used = [{ range: 'near', acc: 'both' }, { range: 'wide', acc: 'none' }, { range: 'near', acc: 'both' }];
  assert.deepEqual(easiest(used, ladders), { range: 'near', acc: 'none' });
  assert.deepEqual(easiest([], ladders), {});
});

test('使った段の書き方', () => {
  const o = [{ id: 1, label: 'やさしい' }, { id: 2, label: 'ふつう' }, { id: 3, label: 'むずかしい' }];
  assert.equal(spanText([2, 2], o), 'ふつう');
  assert.equal(spanText([3, 1, 2], o), 'やさしい〜むずかしい');
  assert.equal(spanText([], o), '');
});

test('どの生成器の段も、設定で選べる値だけ。その段で問題が作れて、答えのボタンに正解がある', () => {
  for (const gen of Object.values(GENERATORS)) {
    if (!gen.live) continue;
    const fields = gen.fields(gen.defaults);
    for (const step of gen.live) {
      const field = fields.find((f) => f.key === step.key);
      assert.ok(field, `${gen.id} の ${step.key} が設定に無い`);
      const ids = field.options.map((o) => o.id);
      assert.ok(step.options.length >= 2);
      for (const o of step.options) {
        for (const v of [o.id].flat()) assert.ok(ids.includes(v), `${gen.id} ${step.key} の ${v} が選べない`);
        assert.ok(o.label, `${gen.id} ${step.key} の名前が無い`);
        const s = { ...gen.defaults, [step.key]: o.id };
        const rng = makeRng(5);
        let prev = null;
        for (let i = 0; i < 20; i++) prev = gen.make(s, { rng, prev });
        const pad = gen.answerPad?.(s);
        if (pad?.type === 'choices') assert.ok(pad.options.some((x) => x.id === prev.answer));
        if (pad?.type === 'name7') assert.ok(pad.ids.includes(prev.answer));
      }
    }
  }
});
