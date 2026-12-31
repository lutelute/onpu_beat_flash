// リズムのカード：型 1 つのカード・カードの選び方と回し方・流れと判定
import assert from 'node:assert/strict';
import test from 'node:test';
import { BEAT, CELLS, cardOf } from '../src/generators/rhythmPattern.js';
import { missedCells, weakCells, cardDeck } from '../src/core/review.js';
import { makeDrillLoop, BAR } from '../src/core/drillLoop.js';
import { makeTempo } from '../src/core/tempoMap.js';

const CARDS = CELLS.map((c) => cardOf(c.id)).filter(Boolean);
const TEMPOS = [40, 80, 160];

// ---------------- カード ----------------
test('cardOf：全部の型で、長さ・叩く場所・となりの音までの間隔が、くり返した譜面と合う', () => {
  assert.equal(CARDS.length, CELLS.length - 2);
  for (const cell of CELLS) {
    const card = cardOf(cell.id);
    if (cell.notes.every(([, rest]) => rest)) {
      assert.equal(card, null, cell.id);
      continue;
    }
    const len = cell.notes.reduce((s, [t]) => s + t, 0);
    assert.equal(card.beats, len / BEAT, cell.id);
    assert.ok(card.beats === 1 || card.beats === 2, cell.id);
    assert.equal(card.label, cell.label);
    assert.deepEqual(card.notes.map((n) => [n.ticks, n.rest]), cell.notes);
    // 3 回並べた譜面の真ん中の回で、叩く場所と間隔を数え直す
    const heads = [];
    let pos = -len;
    for (let k = 0; k < 3; k++) for (const [ticks, rest] of cell.notes) {
      heads.push({ pos, rest });
      pos += ticks;
    }
    const want = heads.flatMap(({ pos: p, rest }, i) => (rest || p < 0 || p >= len ? []
      : [{ beat: p / BEAT, gap: Math.min(p - heads[i - 1].pos, heads[i + 1].pos - p) / BEAT }]));
    assert.deepEqual(card.onsets, want, cell.id);
  }
});

test('cardOf：休符だけの型と、知らない id は null', () => {
  for (const id of ['qr', 'hr', 'old-cell', '', undefined]) assert.equal(cardOf(id), null, String(id));
});

// ---------------- カードの選び方・回し方 ----------------
test('missedCells：Miss のあった型だけを、Miss の割合の高い順に', () => {
  const log = [['q', 'perfect'], ['e2', 'miss'], ['e2', 'good'], ['t3', 'miss'], ['s4', 'miss'], ['s4', 'great'], ['s4', 'miss'], ['s4', 'good']]
    .map(([cell, grade]) => ({ cell, grade }));
  assert.deepEqual(missedCells(log), ['t3', 's4', 'e2']);
  assert.deepEqual(missedCells([{ cell: 'q', grade: 'good' }]), []);
  assert.deepEqual(missedCells([]), []);
});

test('weakCells：正解が 9 割に届かない型を苦手な順に。もう無い型は、枚数にも数えない', () => {
  const stats = { q: { n: 10, ok: 9 }, e2: { n: 10, ok: 8 }, t3: { n: 4, ok: 1 }, s4: { n: 0, ok: 0 }, old: { n: 5, ok: 0 }, qr: { n: 5, ok: 0 } };
  assert.deepEqual(weakCells(stats, cardOf), ['t3', 'e2']);
  assert.deepEqual(weakCells(stats, cardOf, 1), ['t3']);
  assert.deepEqual(weakCells({}, cardOf), []);
});

test('cardDeck：3 回続けてできたらクリア。途中で失敗すると数え直す', () => {
  const deck = cardDeck(['a', 'b']);
  assert.deepEqual([true, true, false, true, true, true].map((ok) => deck.answer(ok)), [false, false, false, false, false, true]);
  assert.equal(deck.cleared, 1);
  const { tries, clean, done } = deck.current;
  assert.deepEqual({ tries, clean, done }, { tries: 6, clean: 5, done: true });
});

test('cardDeck：終わったカードをとばして回り、カードを移ると続きの回数は数え直す', () => {
  const deck = cardDeck(['a', 'b', 'c']);
  const clear = () => { for (let i = 0; i < 3; i++) deck.answer(true); };
  deck.go(1);
  clear();
  assert.ok(deck.next());
  assert.equal(deck.current.id, 'c');
  deck.answer(true);
  assert.ok(deck.next());
  assert.equal(deck.current.id, 'a');
  assert.ok(deck.next());
  assert.equal(deck.current.id, 'c'); // b は終わっている
  assert.equal(deck.current.row, 0);
  clear();
  assert.ok(deck.next());
  clear();
  assert.equal(deck.next(), false);
  assert.equal(deck.cleared, 3);
});

// ---------------- 流れと判定 ----------------
const T0 = 10;
/**
 * 1/100 秒ずつ進めて、決めた時刻に叩く
 * @param o.taps    (tempo) => [秒…]   o.at = { 秒: () => 途中ですること }
 * @returns { done, kinds, cues, loop, tempo }
 */
function play(card, bpm, { taps, kind = 'tap', listen = () => false, bars = 3, at = [] }) {
  const tempo = makeTempo(bpm, T0);
  const loop = makeDrillLoop({ card, kind, listen, tempo });
  const queue = [...(taps?.(tempo) ?? [])].sort((a, b) => a - b);
  const todo = [...at];
  const [done, cues, presses] = [[], [], []];
  for (let t = T0 - 0.25; tempo.beat(t) < bars * BAR + 0.9; t += 0.01) {
    cues.push(...loop.plan(t));
    while (todo.length && tempo.beat(t) >= todo[0][0]) todo.shift()[1]({ loop, t, queue, tempo });
    while (queue.length && queue[0] <= t) presses.push(loop.press(queue.shift()));
    done.push(...loop.sweep(t).done);
  }
  return { done: done.map((d) => d.ok), kinds: loop.bars.map((b) => b.kind), cues, presses, loop, tempo };
}
/** 小節 bar の、型どおりの拍 */
const beatsOf = (card, bar) => Array.from({ length: BAR / card.beats }, (_, rep) => card.onsets.map((o) => bar * BAR + rep * card.beats + o.beat)).flat();
const exact = (card, ...bars) => (tempo) => bars.flatMap((b) => beatsOf(card, b)).map(tempo.time);
const each = (fn) => {
  for (const card of CARDS) for (const bpm of TEMPOS) fn(card, bpm, `${card.id} ♩=${bpm}`);
};

test('流れ：聴くはお手本だけ。叩くは 数え → お手本 → あなたの番 …、お手本なしは 数え → あなたの番 …', () => {
  const card = cardOf('e2');
  assert.deepEqual(play(card, 80, { kind: 'listen' }).kinds.slice(0, 3), ['demo', 'demo', 'demo']);
  assert.deepEqual(play(card, 80, { listen: () => true, bars: 4 }).kinds.slice(0, 5), ['count', 'demo', 'you', 'demo', 'you']);
  assert.deepEqual(play(card, 80, {}).kinds.slice(0, 3), ['count', 'you', 'you']);
  const { cues } = play(card, 80, { listen: () => true, bars: 2 });
  assert.deepEqual(cues.filter((c) => c.type === 'clap' && c.b < 8).map((c) => c.b), beatsOf(card, 1));
  assert.deepEqual(cues.filter((c) => c.type === 'click' && c.accent).slice(0, 3).map((c) => c.b), [0, 4, 8]);
});

test('時刻どおりに叩けば、どの型もどのテンポでも必ず「できた」', () => {
  each((card, bpm, name) => {
    assert.deepEqual(play(card, bpm, { taps: exact(card, 1, 2) }).done, [true, true], name);
    const { done } = play(card, bpm, { listen: () => true, bars: 5, taps: exact(card, 2, 4) });
    assert.deepEqual(done, [true, true], `${name} お手本あり`);
  });
});

test('1 音抜くと「できた」にならない（どの音でも）。次の番には響かない', () => {
  each((card, bpm, name) => {
    beatsOf(card, 1).forEach((_, i, all) => {
      const { done } = play(card, bpm, { taps: (tempo) => [...all.filter((__, k) => k !== i), ...beatsOf(card, 2)].map(tempo.time) });
      assert.deepEqual(done, [false, true], `${name} ${i + 1} つめ`);
    });
  });
});

test('1 音多いと「できた」にならない。細かい型でも、次の番の 1 つめに数えられない', () => {
  each((card, bpm, name) => {
    const [a, b = card.beats + card.onsets[0].beat] = card.onsets.map((o) => o.beat);
    const { done } = play(card, bpm, { taps: (tempo) => [BAR + (a + b) / 2, ...beatsOf(card, 1), ...beatsOf(card, 2)].map(tempo.time) });
    assert.deepEqual(done, [false, true], name);
  });
});

test('休符で叩くと「できた」にならない', () => {
  for (const cell of CELLS.filter((c) => c.rest && cardOf(c.id))) {
    let pos = 0;
    let rest = 0;
    for (const [ticks, r] of cell.notes) {
      if (r) rest = pos / BEAT;
      pos += ticks;
    }
    const card = cardOf(cell.id);
    for (const bpm of TEMPOS) {
      const { done } = play(card, bpm, { taps: (tempo) => [BAR + rest, ...beatsOf(card, 1), ...beatsOf(card, 2)].map(tempo.time) });
      assert.deepEqual(done, [false, true], `${cell.id} ♩=${bpm}`);
    }
  }
});

test('3連符を八分や十六分の位置で叩くと「できた」にならない', () => {
  const off = (id, beats, tempos) => {
    for (const bpm of tempos) {
      const taps = (tempo) => [0, 1, 2, 3].flatMap((b) => beats.map((x) => tempo.time(BAR + b + x)));
      assert.deepEqual(play(cardOf(id), bpm, { bars: 2, taps }).done.slice(0, 1), [false], `${id} ♩=${bpm} ${beats}`);
    }
  };
  off('t3', [0, 0.5], TEMPOS);
  off('t3', [0, 0.25, 0.5], [40, 80]);
  // 2 音の 3連符は、八分とのずれが 1/6 拍。♩=125 より速いと、判定の幅の下限（80 ミリ秒）に入るので見分けない
  for (const id of ['t21', 't12', 'tr2', 'tr3']) off(id, [0, 0.5], [40, 80, 120]);
});

test('お手本に合わせて叩いた音は、早めでも遅めでも数えない', () => {
  each((card, bpm, name) => {
    for (const dt of [-0.02, 0, 0.02]) {
      const { done, presses } = play(card, bpm, {
        listen: () => true, bars: 5,
        taps: (tempo) => [...[1, 3].flatMap((b) => beatsOf(card, b)).map((b) => tempo.time(b) + dt), ...exact(card, 2, 4)(tempo)],
      });
      assert.deepEqual(done, [true, true], `${name} ${dt}`);
      assert.equal(presses.filter(Boolean).length, 2 * beatsOf(card, 0).length, `${name} ${dt}`);
    }
  });
});

test('少し早め・遅めに叩いても、小節の変わりめで取り違えない', () => {
  each((card, bpm, name) => {
    for (const dt of [-0.025, 0.025]) {
      const { done } = play(card, bpm, { taps: (tempo) => exact(card, 1, 2)(tempo).map((t) => t + dt) });
      assert.deepEqual(done, [true, true], `${name} ${dt}`);
    }
  });
});

test('お手本のあり・なしは、途中で切り替えると次の小節から変わる', () => {
  let on = true;
  const { kinds } = play(cardOf('q'), 80, { listen: () => on, bars: 7, at: [[9, () => { on = false; }], [17, () => { on = true; }]] });
  //              数え    お手本  番(なしに) 番     番(ありに) お手本  番
  assert.deepEqual(kinds.slice(0, 7), ['count', 'demo', 'you', 'you', 'you', 'demo', 'you']);
});

test('途中でテンポを変えても、変えたあとの時刻どおりに叩けば「できた」', () => {
  for (const card of CARDS) for (const [from, to] of [[80, 160], [160, 40], [100, 104]]) {
    const { done, loop, tempo } = play(card, from, {
      taps: exact(card, 1),
      at: [[5.3, ({ loop: l, t, queue, tempo: clock }) => {
        const rest = queue.map(clock.beat);
        l.setTempo(to, t + 0.18);
        queue.splice(0, queue.length, ...[...rest, ...beatsOf(card, 2)].map(clock.time));
      }]],
    });
    assert.deepEqual(done, [true, true], `${card.id} ${from}→${to}`);
    assert.ok(loop.bars[2].eng.notes.every((n) => Math.abs(n.t - tempo.time(n.beat)) < 1e-9), card.id);
  }
});

test('番でないとき・始まる前に叩いても、何も起きない', () => {
  const { presses, done } = play(cardOf('q'), 80, { taps: (tempo) => [T0 - 0.2, tempo.time(1), tempo.time(2.5), ...exact(cardOf('q'), 1, 2)(tempo)] });
  assert.deepEqual(presses.slice(0, 3), [null, null, null]);
  assert.deepEqual(done, [true, true]);
});
