import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEY_FIFTHS, makeScale, scaleOfStage, scaleStep, wavePlan, phrasePlan, signatureText, keyName, staffQuestion, spellMidi, guessFifths, KEY_CHOICES, TYPE_CHOICES } from '../src/core/scales.js';
import { CLEFS, CLEF_ORDER, RANGES, midiOfStep, letterIndex, spelledName } from '../src/core/music.js';
import { makeRng } from '../src/core/rng.js';

const names = (list) => list.map((x) => spelledName(x, 'english')).join(' ');

test('音階：調の名前・調号・綴り', () => {
  assert.equal(names(makeScale(0).up), 'C D E F G A B C');
  assert.equal(names(makeScale(2).up), 'D E F♯ G A B C♯ D');
  assert.equal(names(makeScale(-3).up), 'E♭ F G A♭ B♭ C D E♭');
  assert.equal(names(makeScale(6).up), 'F♯ G♯ A♯ B C♯ D♯ E♯ F♯');
  assert.equal(makeScale(1).name, 'ト長調');
  assert.equal(makeScale(-2).name, '変ロ長調');
  assert.equal(keyName(3, true), '嬰ヘ短調');
  assert.equal(signatureText(2), '♯2つ：ファ・ド');
  assert.equal(signatureText(-1), '♭1つ：シ');
  assert.equal(signatureText(0), '調号なし');
});

test('音階：短調は、和声的で導音が、旋律的で上りだけ第6・7音が上がる', () => {
  const am = makeScale(0, 'harmonic');
  assert.equal(am.name, 'イ短調');
  assert.equal(names(am.up), 'A B C D E F G♯ A');
  const mel = makeScale(-3, 'melodic'); // ハ短調
  assert.equal(names(mel.up), 'C D E♭ F G A B C');
  assert.equal(names(mel.down), 'C D E♭ F G A♭ B♭ C');
  // 𝄪 が要る調は自然短音階にする
  assert.equal(makeScale(5, 'harmonic').type, 'natural');
});

test('音階：どの調・種類も、半音の並びが正しく、7 つの幹音を 1 回ずつ使う', () => {
  const want = { major: [0, 2, 4, 5, 7, 9, 11, 12], natural: [0, 2, 3, 5, 7, 8, 10, 12], harmonic: [0, 2, 3, 5, 7, 8, 11, 12], melodic: [0, 2, 3, 5, 7, 9, 11, 12] };
  for (const f of KEY_FIFTHS) {
    for (const type of Object.keys(want)) {
      const s = makeScale(f, type);
      for (const clef of CLEF_ORDER) {
        const midis = s.up.map((x) => midiOfStep(scaleStep(clef, s, x.d), x.acc));
        assert.deepEqual(midis.map((m) => m - midis[0]), want[s.type], `${f} ${type} ${clef}`);
        for (const x of s.up) {
          const step = scaleStep(clef, s, x.d);
          assert.equal(letterIndex(step), x.li);
          const pos = step - CLEFS[clef].bottom;
          assert.ok(pos >= RANGES.ledger1.lo && pos <= RANGES.ledger1.hi, `加線 1 本までに入る: ${pos}`);
        }
      }
      assert.equal(new Set(s.up.slice(0, 7).map((x) => x.li)).size, 7);
    }
  }
});

test('音階：面ごとに調が替わり、種類が増える。1 つの調だけも選べる', () => {
  assert.deepEqual([1, 2, 3, 4].map((n) => scaleOfStage(n, { type: 'major' }).name), ['ハ長調', 'ト長調', 'ヘ長調', 'ニ長調']);
  assert.deepEqual([1, 2, 3, 4].map((n) => scaleOfStage(n, { keys: 'fifths', type: 'major' }).name), ['ハ長調', 'ト長調', 'ニ長調', 'イ長調']);
  assert.deepEqual([1, 3, 5, 7].map((n) => scaleOfStage(n).type), ['major', 'natural', 'harmonic', 'melodic']);
  assert.equal(scaleOfStage(9, { keys: 'k-2', type: 'major' }).name, '変ロ長調');
  for (const k of KEY_CHOICES) for (const t of TYPE_CHOICES) for (let n = 1; n < 30; n++) assert.ok(scaleOfStage(n, { keys: k.id, type: t.id }).name);
  assert.ok(scaleOfStage(1, { keys: 'zzz', type: 'zzz' }).name, 'おかしな値でも動く');
});

test('音階：群れは上り・下り・3 度ずつ、ボスは続いた音', () => {
  assert.deepEqual(wavePlan(1, 1).list, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(wavePlan(1, 2).list, [7, 6, 5, 4, 3, 2, 1, 0]);
  assert.equal(wavePlan(1, 3).list.length, 12);
  for (let seed = 1; seed < 50; seed++) {
    const p = phrasePlan(makeRng(seed), 6);
    assert.equal(p.length, 6);
    for (let i = 0; i < 6; i++) {
      assert.ok(p[i].d >= 0 && p[i].d <= 7);
      if (i) assert.equal(Math.abs(p[i].d - p[i - 1].d), 1);
    }
  }
});

test('調号で読む：調号どおりの音には何も付けず、違う音にだけ付ける。答えと結果の表示は本当の高さ', () => {
  const step = 31; // ファ（F4）
  const plain = staffQuestion({ clef: 'treble', step, acc: 1, fifths: 1 });
  assert.equal(plain.prompt.acc, 1);
  const sig = staffQuestion({ clef: 'treble', step, acc: 1, fifths: 1, signature: true });
  assert.equal(sig.prompt.acc, 0);
  assert.equal(sig.prompt.real, 1);
  assert.equal(sig.answer, '6');
  assert.equal(sig.plain.prompt.acc, 1);
  const nat = staffQuestion({ clef: 'treble', step, acc: 0, fifths: 1, signature: true });
  assert.equal(nat.prompt.nat, true);
  assert.equal(nat.answer, '5');
  assert.equal(staffQuestion({ clef: 'treble', step: 30, acc: 1 }).odd, true, 'ミ♯ は成績に数えない');
});

test('鳴る高さから、調に合う綴りを選ぶ', () => {
  for (const f of KEY_FIFTHS) for (let m = 36; m <= 96; m++) {
    const { step, acc } = spellMidi(m, f);
    assert.equal(midiOfStep(step, acc), m, `${m} in ${f}`);
    assert.ok(Math.abs(acc) <= 1);
  }
  assert.equal(spellMidi(66, 2).acc, 1, 'ニ長調では ファ♯');
  assert.equal(spellMidi(66, -5).acc, -1, '変ニ長調では ソ♭');
});

test('調号の当て方', () => {
  const w = (pcs) => Array.from({ length: 12 }, (_, i) => (pcs.includes(i) ? 3 : 0));
  assert.equal(guessFifths(w([0, 2, 4, 5, 7, 9, 11])), 0);
  assert.equal(guessFifths(w([2, 4, 6, 7, 9, 11, 1])), 2);
  assert.equal(guessFifths(w([10, 0, 2, 3, 5, 7, 9])), -2);
});
