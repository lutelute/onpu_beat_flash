// リズムのカード：型 1 つのカード・カードの選び方と回し方・流れと判定
import assert from 'node:assert/strict';
import test from 'node:test';
import { BEAT, CELLS, TIE_CARDS, cardOf, rhythmPattern, tieCardsFor } from '../src/generators/rhythmPattern.js';
import { missedCells, tieNear, weakCells, cardDeck } from '../src/core/review.js';
import { makeDrillLoop } from '../src/core/drillLoop.js';
import { makeRhythmEngine, windowsFor, WINDOWS } from '../src/core/rhythmEngine.js';
import { makeRng } from '../src/core/rng.js';
import { makeTempo } from '../src/core/tempoMap.js';

const CARDS = CELLS.map((c) => cardOf(c.id)).filter(Boolean);
const TIES = TIE_CARDS.map(cardOf);
const TEMPOS = [40, 80, 160];
/** 3 回並べた譜面の真ん中の回で、叩く場所と間隔を数え直す。notes = [[長さ, 休符か, つながれているか]…] */
function repeated(notes) {
  const len = notes.reduce((s, [t]) => s + t, 0);
  const heads = [];
  let pos = -len;
  for (let k = 0; k < 3; k++) for (const [ticks, rest, tied] of notes) {
    heads.push({ pos, silent: rest || tied });
    pos += ticks;
  }
  return heads.flatMap(({ pos: p, silent }, i) => (silent || p < 0 || p >= len ? []
    : [{ beat: p / BEAT, gap: Math.min(p - heads[i - 1].pos, heads[i + 1].pos - p) / BEAT }]));
}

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
    assert.equal(card.bar, 4);
    assert.equal(card.barline, undefined);
    assert.deepEqual(card.onsets, repeated(cell.notes), cell.id);
  }
});

test('cardOf（タイ）：全部の組で、作れない条件・長さ・1 小節の拍・小節線・叩く場所と間隔が合う', () => {
  let made = 0;
  for (const a of CELLS) for (const b of CELLS) for (const bar of ['', '|']) {
    const id = `${a.id}~${bar}${b.id}`;
    const card = cardOf(id);
    if (a.notes.at(-1)[1] || b.notes[0][1] || (a.notes.length === 1 && b.notes.length === 1)) {
      assert.equal(card, null, id);
      continue;
    }
    made++;
    const written = [...a.notes, ...b.notes].map(([t, rest], i) => [t, rest, i === a.notes.length]);
    const front = a.notes.reduce((s, [t]) => s + t, 0) / BEAT;
    const beats = written.reduce((s, [t]) => s + t, 0) / BEAT;
    assert.equal(card.id, id);
    assert.equal(card.beats, beats, id);
    assert.ok(beats >= 2 && beats <= 4, id);
    assert.equal(card.bar, beats === 3 ? 3 : 4, id);
    assert.equal(card.barline, bar ? front : undefined, id);
    assert.deepEqual(card.notes.map((n) => [n.ticks, n.rest, !!n.tied]), written, id);
    assert.deepEqual(card.onsets, repeated(written), id);
    assert.equal(card.label, `タイ：${a.label} → ${b.label}${bar ? '（小節をまたぐ）' : ''}`);
  }
  assert.ok(made > 400);
  assert.ok(TIES.every(Boolean), '始める前の画面のカードに、作れないものがある');
  for (const id of ['e2~', '~e2', 'e2~zzz', 'zzz~|e2', 'e2~e2~e2', 'e2|e2', 'e2~||e2', 'e2~|']) assert.equal(cardOf(id), null, id);
});

test('tieCardsFor：前後の型がどちらも設定にあるものだけ。多ければ難しいほうから 8 枚を、やさしい順のまま', () => {
  assert.deepEqual(tieCardsFor(['q', 'h']), []);
  assert.deepEqual(tieCardsFor(['q', 'e2']), ['q~e2', 'e2~q', 'e2~e2', 'e2~|q', 'q~|e2', 'e2~|e2']);
  assert.deepEqual(tieCardsFor(['t3', 'e2']), ['e2~e2', 'e2~|e2', 't3~t3', 't3~|t3']);
  assert.deepEqual(tieCardsFor(CELLS.map((c) => c.id)), TIE_CARDS.slice(-8));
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

test('missedCells：頭がつながれた型の Miss と、つながれた先を叩いた空振りは、タイのカードに数える', () => {
  const log = [{ cell: 'e2', grade: 'good' }, { cell: 'e2', tie: 'e2~e2', grade: 'miss' }, { cell: 'q', grade: 'miss' }, { cell: 'q', grade: 'good' }];
  assert.deepEqual(missedCells(log), ['e2~e2', 'q']);
  assert.deepEqual(missedCells([{ cell: 'e2', grade: 'good' }], ['e2~|q']), ['e2~|q']);
});

/** リズム練習（modes/tap.js）と同じ決まりで 1 問を叩き、結果に出るカードを返す */
function practice(q, bpm, taps) {
  const tempo = makeTempo(bpm, 10);
  const eng = makeRhythmEngine({ windows: WINDOWS });
  for (const o of q.onsets) {
    const n = eng.add({ answer: 'tap', cell: o.cell, tie: o.tie }, tempo.time(o.beat));
    if (o.gap) n.windows = windowsFor((o.gap * 60) / bpm);
  }
  const log = [];
  const slips = [];
  const put = (r) => log.push({ cell: r.note.item.cell, tie: r.note.item.tie, grade: r.grade });
  for (const t of taps.map(tempo.time).sort((a, b) => a - b)) {
    eng.sweep(t).forEach(put);
    const r = eng.press('tap', t);
    if (r) put(r);
    else slips.push(tieNear(q.ties, t, tempo.time, WINDOWS.good));
  }
  eng.sweep(Infinity).forEach(put);
  return missedCells(log, slips.filter(Boolean));
}

test('結果への数え方：つながれた先を叩いても、タイの後ろの音を外しても、そのタイのカードが入る', () => {
  const rng = makeRng(5);
  let [hitTie, missAfter] = [0, 0];
  for (let i = 0; i < 400; i++) {
    const q = rhythmPattern.make({ ...rhythmPattern.defaults, level: String(2 + (i % 5)), measures: '4', ties: true }, { rng });
    const beats = q.onsets.map((o) => o.beat);
    for (const bpm of [40, 80]) assert.deepEqual(practice(q, bpm, beats), [], '正しく叩いたのに Miss がある');
    for (const { beat, id } of q.ties) {
      hitTie++;
      assert.ok(practice(q, 60, [...beats, beat]).includes(id), `${id} の先を叩いた`);
      const after = q.onsets.find((o) => o.tie === id && o.beat > beat && o.beat < beat + 2);
      if (!after) continue;
      missAfter++;
      assert.ok(practice(q, 60, beats.filter((b) => b !== after.beat)).includes(id), `${id} の後ろを外した`);
    }
  }
  assert.ok(hitTie > 200 && missAfter > 150, `${hitTie} ${missAfter}`);
});

test('tieNear：幅の中で、いちばん近いつながれた音だけ', () => {
  const ties = [{ beat: 1, id: 'a' }, { beat: 1.2, id: 'b' }];
  const time = (b) => b;
  assert.equal(tieNear(ties, 1.14, time, 0.16), 'b');
  assert.equal(tieNear(ties, 0.9, time, 0.16), 'a');
  assert.equal(tieNear(ties, 0.8, time, 0.16), null);
  assert.equal(tieNear([], 1, time, 0.16), null);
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
  for (let t = T0 - 0.25; tempo.beat(t) < bars * card.bar + 0.9; t += 0.01) {
    cues.push(...loop.plan(t));
    while (todo.length && tempo.beat(t) >= todo[0][0]) todo.shift()[1]({ loop, t, queue, tempo });
    while (queue.length && queue[0] <= t) presses.push(loop.press(queue.shift()));
    done.push(...loop.sweep(t).done);
  }
  return { done: done.map((d) => d.ok), kinds: loop.bars.map((b) => b.kind), cues, presses, loop, tempo };
}
/** 小節 bar の、型どおりの拍 */
const beatsOf = (card, bar) => Array.from({ length: card.bar / card.beats }, (_, rep) => card.onsets.map((o) => bar * card.bar + rep * card.beats + o.beat)).flat();
const exact = (card, ...bars) => (tempo) => bars.flatMap((b) => beatsOf(card, b)).map(tempo.time);
const each = (fn) => {
  for (const card of [...CARDS, ...TIES]) for (const bpm of TEMPOS) fn(card, bpm, `${card.id} ♩=${bpm}`);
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

test('流れ：3 拍のカードは数えも小節も 3 拍。小節をまたぐカードは、小節線のすぐあとの拍が強い', () => {
  const clicks = (id) => {
    const card = cardOf(id);
    const { cues, kinds } = play(card, 80, { listen: () => true, bars: 3 });
    assert.deepEqual(kinds.slice(0, 3), ['count', 'demo', 'you'], id);
    assert.deepEqual(cues.filter((c) => c.type === 'clap' && c.b < 2 * card.bar).map((c) => c.b), beatsOf(card, 1), id);
    const all = cues.filter((c) => c.type === 'click').slice(0, 3 * card.bar);
    assert.deepEqual(all.map((c) => c.b), all.map((_, i) => i), id);
    const bars = [0, 1, 2].map((i) => all.slice(i * card.bar, (i + 1) * card.bar).map((c) => (c.accent ? '強' : '弱')).join(''));
    assert.ok(bars.every((b) => b === bars[0]), `${id} 数え・お手本・自分の番で強い音の場所が違う`);
    return bars[0];
  };
  const want = {
    'e2~e2': '強弱弱弱', 'e2~|e2': '弱強弱強', 'qde~e2': '強弱弱', 'qde~|e2': '弱弱強', 'h~|e2': '弱弱強', 'q~|sync': '弱強弱', 'tq3~|tq3': '弱弱強弱', 'tq3~tq3': '強弱弱弱',
  };
  for (const [id, s] of Object.entries(want)) assert.equal(clicks(id), s, id);
});

test('タイのつながれた先を叩くと「できた」にならない。次の番には響かない', () => {
  for (const card of TIES) for (const bpm of TEMPOS) {
    const front = card.notes.slice(0, card.notes.findIndex((n) => n.tied)).reduce((s, n) => s + n.ticks, 0) / BEAT;
    for (let rep = 0; rep < card.bar / card.beats; rep++) {
      const { done } = play(card, bpm, { taps: (tempo) => [card.bar + rep * card.beats + front, ...beatsOf(card, 1), ...beatsOf(card, 2)].map(tempo.time) });
      assert.deepEqual(done, [false, true], `${card.id} ♩=${bpm} ${rep}`);
    }
  }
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
    const { done } = play(card, bpm, { taps: (tempo) => [card.bar + (a + b) / 2, ...beatsOf(card, 1), ...beatsOf(card, 2)].map(tempo.time) });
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
      const { done } = play(card, bpm, { taps: (tempo) => [card.bar + rest, ...beatsOf(card, 1), ...beatsOf(card, 2)].map(tempo.time) });
      assert.deepEqual(done, [false, true], `${cell.id} ♩=${bpm}`);
    }
  }
});

test('3連符を八分や十六分の位置で叩くと「できた」にならない', () => {
  const off = (id, beats, tempos) => {
    for (const bpm of tempos) {
      const taps = (tempo) => [0, 1, 2, 3].flatMap((b) => beats.map((x) => tempo.time(4 + b + x)));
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
