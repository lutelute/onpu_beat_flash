// リズムのカード：型 1 つのカード・カードの選び方と回し方・流れと判定
import assert from 'node:assert/strict';
import test from 'node:test';
import { BEAT, CELLS, TIE_CARDS, cardOf, rhythmPattern, tieCardsFor } from '../src/generators/rhythmPattern.js';
import { missedCells, tieNear, weakCells, cardDeck } from '../src/core/review.js';
import { makeDrillLoop, startLag } from '../src/core/drillLoop.js';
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

test('cardDeck：合わせて 3 回できたらクリア。できなくても減らず、カードを替えて戻っても残る', () => {
  const deck = cardDeck(['a', 'b']);
  assert.deepEqual([true, false, true, false].map((ok) => [deck.answer(ok), deck.current.clean]), [[false, 1], [false, 1], [false, 2], [false, 2]]);
  deck.go(1);
  assert.equal(deck.current.clean, 0);
  deck.answer(false);
  deck.go(0);
  assert.equal(deck.current.clean, 2);
  assert.equal(deck.answer(true), true);
  assert.equal(deck.cleared, 1);
  const { tries, clean, done } = deck.current;
  assert.deepEqual({ tries, clean, done }, { tries: 5, clean: 3, done: true });
});

test('cardDeck：クリアしたあとも同じカードを続けられる。「自動で次へ」で移るのは、開いてから 3 回できたとき', () => {
  const deck = cardDeck(['a']);
  assert.deepEqual([true, true, true, true].map((ok) => [deck.answer(ok), deck.enough]), [[false, false], [false, false], [true, true], [false, true]]);
  assert.equal(deck.current.clean, 4);
  deck.go(0); // クリアしたカードを開き直した
  assert.deepEqual([true, false, true, true].map((ok) => [deck.answer(ok), deck.enough]), [[false, false], [false, false], [false, false], [false, true]]);
  assert.equal(deck.cleared, 1);
});

test('cardDeck：終わったカードをとばして回り、カードを移っても、できた回数は残る', () => {
  const deck = cardDeck(['a', 'b', 'c']);
  const clear = () => { while (!deck.current.done) deck.answer(true); };
  deck.go(1);
  clear();
  assert.ok(deck.next());
  assert.equal(deck.current.id, 'c');
  deck.answer(true);
  assert.ok(deck.next());
  assert.equal(deck.current.id, 'a');
  assert.ok(deck.next());
  assert.equal(deck.current.id, 'c'); // b は終わっている
  assert.equal(deck.current.clean, 1);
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
 * @param o.base    はじめから分かっている、音の遅れ（秒）
 * @returns { done, late, kinds, cues, loop, tempo }
 */
function play(card, bpm, { taps, kind = 'tap', listen = () => false, bars = 3, at = [], base = 0 }) {
  const tempo = makeTempo(bpm, T0);
  const loop = makeDrillLoop({ card, kind, listen, tempo, lag: base, base });
  const queue = [...(taps?.(tempo) ?? [])].sort((a, b) => a - b);
  const todo = [...at];
  const [done, cues, presses] = [[], [], []];
  for (let t = T0 - 0.25; tempo.beat(t) < bars * card.bar + 0.9; t += 0.01) {
    cues.push(...loop.plan(t));
    while (todo.length && tempo.beat(t) >= todo[0][0]) todo.shift()[1]({ loop, t, queue, tempo });
    while (queue.length && queue[0] <= t) presses.push(loop.press(queue.shift()));
    done.push(...loop.sweep(t).done);
  }
  return { done: done.map((d) => d.ok), stopped: done.map((d) => d.stopped), late: done.map((d) => d.late), kinds: loop.bars.map((b) => b.kind), cues, presses, loop, tempo };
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

/** この回数まちがえた小節は「できた」にならない（1 小節に 4 回入るカードは、1 回までは外してよい） */
const tooMany = (card) => (card.bar / card.beats === 4 ? 2 : 1);

test('1 音抜いた回は外れになる（どの音でも）。4 回のうち 1 回だけなら「できた」、2 回ならできない。2 回・1 回のカードは 1 回でもできない', () => {
  each((card, bpm, name) => {
    const len = card.onsets.length;
    const all = beatsOf(card, 1);
    const without = (...drop) => {
      const { done, loop } = play(card, bpm, { taps: (tempo) => [...all.filter((_, k) => !drop.includes(k)), ...beatsOf(card, 2)].map(tempo.time) });
      assert.deepEqual(loop.bars[1].reps.map((r) => r.bad), loop.bars[1].reps.map((_, rep) => drop.some((k) => Math.floor(k / len) === rep)), `${name} ${drop}`);
      return done;
    };
    all.forEach((_, i) => {
      assert.deepEqual(without(i), [tooMany(card) === 2, true], `${name} ${i + 1} つめ`);
      if (tooMany(card) === 2) assert.deepEqual(without(i, (i + len) % all.length), [false, true], `${name} ${i + 1} つめを 2 回`);
    });
  });
});

test('はじめの 1 回（か 2 回）だけ正しく叩いてやめた小節が分かる。まちがえたとき・1 つも叩かないとき・全部叩いたときは違う', () => {
  each((card, bpm, name) => {
    const turns = card.bar / card.beats;
    const len = card.onsets.length;
    const all = beatsOf(card, 1);
    const first = (beats) => play(card, bpm, { bars: 2, taps: (tempo) => beats.map(tempo.time) }).stopped[0];
    for (let n = 0; n <= turns; n++) assert.equal(first(all.slice(0, n * len)), n >= 1 && n <= 2 && n < turns, `${name} ${n} 回`);
    if (turns > 1) assert.equal(first(all.slice(len, 2 * len)), false, `${name} 2 回めだけ`);
    if (len > 1) assert.equal(first(all.slice(0, len - 1)), false, `${name} 1 回めの途中まで`);
  });
});

test('1 音多い回は外れになる。細かい型でも、次の番の 1 つめに数えられない', () => {
  each((card, bpm, name) => {
    const [a, b = card.beats + card.onsets[0].beat] = card.onsets.map((o) => o.beat);
    for (const n of span(tooMany(card))) {
      const more = span(n, 0).map((rep) => card.bar + rep * card.beats + (a + b) / 2);
      const { done } = play(card, bpm, { taps: (tempo) => [...more, ...beatsOf(card, 1), ...beatsOf(card, 2)].map(tempo.time) });
      assert.equal(done[1], true, `${name} ${n} 回 次の番`);
      // ♩=160 の十六分では、余分な 1 音が後ろの音の判定へ響き（rhythmEngine の決まり）、となりの回まで外れることがある
      if (bpm < 160 || n === tooMany(card)) assert.equal(done[0], n < tooMany(card), `${name} ${n} 回`);
    }
  });
});

test('休符で毎回叩くと「できた」にならない', () => {
  for (const cell of CELLS.filter((c) => c.rest && cardOf(c.id))) {
    let pos = 0;
    let rest = 0;
    for (const [ticks, r] of cell.notes) {
      if (r) rest = pos / BEAT;
      pos += ticks;
    }
    const card = cardOf(cell.id);
    for (const bpm of TEMPOS) {
      const { done } = play(card, bpm, { taps: (tempo) => [...span(card.bar / card.beats, 0).map((rep) => card.bar + rep * card.beats + rest), ...beatsOf(card, 1), ...beatsOf(card, 2)].map(tempo.time) });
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

// ---------------- いつも同じだけ遅れる（早まる）分 ----------------
/** 種の決まった、平均 0・ばらつき sd 秒のずれ */
function jitter(seed, sd = 0.02) {
  const rng = makeRng(seed);
  return () => sd * Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
}
/** beats 拍に、late 秒遅れ・ばらつきありで叩く */
const human = (beats, late, seed, sd) => (tempo) => {
  const off = jitter(seed, sd);
  return beats.map((b) => tempo.time(b) + late + off());
};
const span = (n, from = 1, step = 1) => Array.from({ length: n }, (_, i) => from + i * step);
const near = (got, want, name, by = 0.02) => assert.ok(Math.abs(got - want) < by, `${name}：lag ${got}（${want} のはず）`);

test('遅れ・早まりがあっても、ばらつき 20 ミリ秒なら 8 小節以内に 3 回続けて「できた」になる', () => {
  for (const id of ['s4', 'eds', 't3', 's6']) for (const late of [0, 0.05, 0.08, -0.06]) for (const demo of [false, true]) for (const seed of [1, 2, 3]) {
    const card = cardOf(id);
    const mine = demo ? span(8, 2, 2) : span(8);
    const { done } = play(card, 80, { listen: () => demo, bars: mine.at(-1) + 1, taps: human(mine.flatMap((b) => beatsOf(card, b)), late, seed) });
    const row = done.slice(0, 8).map((ok) => (ok ? '○' : '×')).join('');
    assert.ok(row.includes('○○○'), `${id} ${late} お手本${demo ? 'あり' : 'なし'} 種${seed} ${row}`);
  }
});

test('lag は、叩いた時刻のずれの中央値になる。はじめの値も渡せて、±0.12 秒で頭打ち', () => {
  const card = cardOf('e2');
  for (const late of [0, 0.05, 0.08, -0.06]) near(play(card, 80, { bars: 4, taps: human(span(4).flatMap((b) => beatsOf(card, b)), late, 7) }).loop.lag, late, `${late}`, 0.03); // 8 音の中央値のばらつきは 1σ で 9 ミリ秒ほど
  const exactly = (late, bars = 1) => play(card, 80, { bars: bars + 1, taps: (tempo) => exact(card, ...span(bars))(tempo).map((t) => t + late) }).loop.lag;
  near(exactly(0.14), 0.12, '頭打ち', 1e-9);
  near(exactly(-0.13), -0.12, '頭打ち', 1e-9);
  near(exactly(0.17), 0, '0.15 秒より大きいずれ', 1e-9);
  const tempo = makeTempo(80, T0);
  assert.equal(makeDrillLoop({ card, kind: 'tap', tempo, lag: 0.05 }).lag, 0.05);
  assert.equal(makeDrillLoop({ card, kind: 'tap', tempo }).lag, 0);
});

test('startLag：はじめに引く分は、音の遅れ − 「タイミングの調整」。測った平均は、遅れが 0.1 秒より小さいときだけ使う', () => {
  const check = (o, lag, base) => {
    const got = startLag(o);
    near(got.lag, lag, JSON.stringify(o), 1e-9);
    near(got.base, base, JSON.stringify(o), 1e-9);
  };
  check({ delay: 0 }, 0, 0);
  check({ delay: 0.03 }, 0.03, 0.03);
  check({ delay: 0.18 }, 0.18, 0.18);
  check({ delay: 0.18, offset: 0.18 }, 0, 0);
  check({ delay: 0.25, offset: 0.1, mean: 0.05 }, 0.15, 0.15);
  check({ delay: 0.03, mean: 0.06 }, 0.06, 0.03);
  check({ delay: 0, mean: 0.14 }, 0.12, 0);
  // ブラウザが遅れを教えないので、手で 200 ミリ秒に合わせた人の調整は、打ち消さない
  check({ delay: 0.02, offset: 0.2 }, 0, 0);
});

test('lag の上限は、はじめの値から ±0.12 秒。0.15 秒より離れたずれは測らない。途中の lag を引き継いでも、上限は動かない', () => {
  const card = cardOf('q');
  const after = (late, o) => play(card, 80, { bars: 2, taps: (tempo) => exact(card, 1)(tempo).map((t) => t + late), ...o }).loop;
  near(after(0.25, { base: 0.18 }).lag, 0.25, '遅れ 250', 1e-9);
  near(after(0.32, { base: 0.18 }).lag, 0.3, '頭打ち', 1e-9);
  near(after(0.05, { base: 0.18 }).lag, 0.06, '早いほうの頭打ち', 1e-9);
  near(after(0, { base: 0.18 }).lag, 0.18, '0.15 秒より離れたずれ', 1e-9);
  assert.equal(after(0, { base: 0.18 }).measured, false);
  assert.equal(after(0.2, { base: 0.18 }).measured, true);
  const tempo = makeTempo(80, T0);
  const loop = makeDrillLoop({ card, kind: 'tap', listen: () => false, tempo, lag: 0.1, base: 0 });
  const taps = exact(card, 1)(tempo).map((t) => t + 0.2);
  for (let t = T0; tempo.beat(t) < 8.9; t += 0.01) {
    loop.plan(t);
    while (taps.length && taps[0] <= t) loop.press(taps.shift());
    loop.sweep(t);
  }
  assert.equal(loop.lag, 0.1);
});

test('restart：はじめに引く分は、自分の番が決まるまで決め直せる', () => {
  const tempo = makeTempo(80, T0);
  const loop = makeDrillLoop({ card: cardOf('q'), kind: 'tap', listen: () => false, tempo });
  loop.plan(T0);
  loop.restart({ lag: 0.18, base: 0.18 });
  assert.equal(loop.lag, 0.18);
  loop.plan(tempo.time(3.5));
  loop.restart({ lag: 0, base: 0 });
  assert.equal(loop.lag, 0.18);
});

/** 10 小節叩いて、3 回できたか */
const clears = (id, { bpm = 100, late, sd, seed, base = 0, demo = false }) => {
  const card = cardOf(id);
  const mine = demo ? span(10, 2, 2) : span(10);
  const { done } = play(card, bpm, { base, listen: () => demo, bars: mine.at(-1) + 1, taps: human(mine.flatMap((b) => beatsOf(card, b)), late, seed, sd) });
  return done.slice(0, 10).filter(Boolean).length >= 3;
};

test('ふつうの手のばらつき（45 ミリ秒）・遅れ 40 ミリ秒でも、♩=100 の細かい型を 10 小節以内にクリアできる（20 回のうち 16 回以上）', () => {
  for (const id of ['s4', 'eds', 't3', 'e2']) for (const demo of [false, true]) {
    const n = span(20).filter((seed) => clears(id, { late: 0.04, sd: 0.045, seed, demo })).length;
    assert.ok(n >= 16, `${id} お手本${demo ? 'あり' : 'なし'} ${n} 回`);
  }
});

test('音が 180・250 ミリ秒遅れて聞こえても、遅れが分かっていれば、ばらつき 30 ミリ秒でクリアできる', () => {
  for (const id of ['q', 'e2', 're', 's4', 't3']) for (const late of [0.18, 0.25]) for (const demo of [false, true]) for (const seed of span(5)) {
    assert.ok(clears(id, { late, base: late, sd: 0.03, seed, demo }), `${id} ${late} お手本${demo ? 'あり' : 'なし'} 種${seed}`);
  }
});

test('全体に 200 ミリ秒遅れた小節が 2 回続くと知らせる。1 回だけ・ばらばらに外した小節・正しく叩いた小節では知らせない', () => {
  const lateOf = (id, beats, late, seed, sd, demo = false) => play(cardOf(id), 100, { listen: () => demo, bars: 8, taps: human(beats, late, seed, sd) });
  for (const id of ['q', 'e2', 're', 'eds']) for (const demo of [false, true]) for (const seed of span(5)) {
    const mine = demo ? [2, 4, 6] : span(6);
    const name = `${id} お手本${demo ? 'あり' : 'なし'} 種${seed}`;
    const beats = (bars) => bars.flatMap((b) => beatsOf(cardOf(id), b));
    const got = lateOf(id, beats(mine), 0.2, seed, 0.02, demo).late;
    assert.equal(got[0], 0, name);
    assert.ok(got.slice(0, 3).some((ms) => ms >= 180 && ms <= 220 && ms % 10 === 0), `${name} ${got}`);
    assert.ok(lateOf(id, beats(mine.slice(0, 1)), 0.2, seed, 0.02, demo).late.every((ms) => !ms), `${name} 1 回だけ`);
    assert.ok(lateOf(id, beats(mine), 0, seed, 0.03, demo).late.every((ms) => !ms), `${name} 遅れなし`);
    assert.ok(lateOf(id, beats(mine), 0.2, seed, 0.15, demo).late.every((ms) => !ms), `${name} ばらばら`);
  }
  // 1 つめを飛ばして、あとは時刻どおり（1 音ぶん = 150〜300 ミリ秒遅れたのと、数も並びも同じ）
  for (const id of ['e2', 's4', 't3']) for (const seed of span(5)) {
    const beats = span(6).flatMap((b) => beatsOf(cardOf(id), b)).slice(1);
    assert.ok(lateOf(id, beats, 0, seed, 0.03).late.every((ms) => !ms), `${id} 種${seed} 1 つめを飛ばした`);
  }
});

test('遅れを引いても、まちがいは「できた」にならない', () => {
  const wrong = {
    't3 を八分 2 つで': ['t3', [0, 0.5]],
    're を表で': ['re', [0]],
    'tr1 を 3 つとも': ['tr1', [0, 1 / 3, 2 / 3]],
    'ess のつもりで sse': ['ess', [0, 0.25, 0.5]],
    'e2 を頭だけ': ['e2', [0]],
  };
  // [遅れ, はじめから分かっている分]
  for (const [name, [id, at]] of Object.entries(wrong)) for (const [late, base] of [[0, 0], [0.05, 0], [-0.05, 0], [0.18, 0.18]]) for (const seed of [1, 2, 3]) for (const demo of [false, true]) {
    const mine = demo ? span(12, 2, 2) : span(12);
    const beats = mine.flatMap((b) => [0, 1, 2, 3].flatMap((k) => at.map((x) => b * 4 + k + x)));
    const { done } = play(cardOf(id), 80, { base, listen: () => demo, bars: mine.at(-1) + 1, taps: human(beats, late, seed) });
    assert.ok(done.length >= 12, name);
    assert.ok(done.slice(0, 12).every((ok) => !ok), `${name} ${late} 種${seed} ${done}`);
  }
});

test('叩いた数が合わない小節では、lag は変わらない', () => {
  for (const id of ['e2', 's4', 'eds', 't3', 'e2~|e2']) {
    const card = cardOf(id);
    const all = beatsOf(card, 1);
    const lagOf = (beats) => play(card, 80, { bars: 2, taps: (tempo) => beats.map((b) => tempo.time(b) + 0.04) }).loop.lag;
    near(lagOf(all), 0.04, id, 1e-9);
    all.forEach((_, i) => assert.equal(lagOf(all.filter((__, k) => k !== i)), 0, `${id} ${i + 1} つめを抜いた`));
    assert.equal(lagOf([...all, all[1] + card.onsets[0].gap / 2]), 0, `${id} 1 つ多い`);
    assert.equal(lagOf([]), 0, id);
  }
});

test('お手本に合わせて叩いた音では、lag は変わらない', () => {
  each((card, bpm, name) => {
    for (const dt of [-0.03, 0, 0.03]) {
      const only = play(card, bpm, { listen: () => true, bars: 5, taps: (tempo) => exact(card, 1, 3)(tempo).map((t) => t + dt) });
      assert.equal(only.loop.lag, 0, `${name} ${dt}`);
      // 自分の番も叩いたときは、自分の番のずれだけで決まる
      const both = play(card, bpm, { listen: () => true, bars: 5, taps: (tempo) => [...exact(card, 1, 3)(tempo).map((t) => t + dt), ...exact(card, 2, 4)(tempo)] });
      near(both.loop.lag, 0, `${name} ${dt}`, 1e-6);
    }
  });
});

test('新しい lag は次の小節から効き、もう出した判定は変わらない', () => {
  for (const late of [0.08, -0.06]) for (const card of [cardOf('s4'), cardOf('t3'), cardOf('e2')]) {
    const tempo = makeTempo(80, T0);
    const loop = makeDrillLoop({ card, kind: 'tap', listen: () => false, tempo });
    const queue = exact(card, 1, 2, 3)(tempo).map((t) => t + late);
    let before = 0;
    let changes = 0;
    const judgedNotes = () => loop.bars.flatMap((b) => b.eng?.notes ?? []).filter((n) => n.judged);
    for (let t = T0 - 0.25; tempo.beat(t) < 16.9; t += 0.01) {
      loop.plan(t);
      while (queue.length && queue[0] <= t) loop.press(queue.shift());
      const was = new Map(judgedNotes().map((n) => [n, n.grade]));
      const { missed } = loop.sweep(t);
      assert.equal(judgedNotes().length, was.size + missed.length);
      for (const [n, grade] of was) assert.equal(n.grade, grade);
      if (loop.lag === before) continue;
      // 変わった直後にもう一度見ても、増えも減りもしない
      const { length } = judgedNotes();
      assert.deepEqual(loop.sweep(t), { missed: [], done: [] });
      assert.equal(judgedNotes().length, length);
      if (!changes++) assert.ok(loop.bars[1].closed && !loop.bars[2].closed);
      before = loop.lag;
    }
    assert.ok(changes, '変わらなかった');
    near(loop.lag, late, card.id, 1e-6);
  }
});

test('テンポを途中で変えた小節でも、lag がおかしな値にならない', () => {
  for (const id of ['e2', 's4', 'eds', 't3', 'q', 'e2~|e2']) for (const [from, to] of [[80, 160], [160, 60], [100, 104]]) for (const late of [0, 0.05, -0.05]) for (const when of [5.1, 6.4, 7.8]) {
    const card = cardOf(id);
    const seen = [];
    const { loop } = play(card, from, {
      bars: 4,
      taps: (tempo) => exact(card, 1)(tempo).map((t) => t + late),
      at: [[when, ({ loop: l, t, queue, tempo }) => {
        const rest = queue.map((x) => tempo.beat(x - late));
        l.setTempo(to, t + 0.18);
        queue.splice(0, queue.length, ...[...rest, ...beatsOf(card, 2), ...beatsOf(card, 3)].map((b) => tempo.time(b) + late));
      }], [8.9, ({ loop: l }) => seen.push(l.lag)]],
    });
    const name = `${id} ${from}→${to} ${late} ${when}`;
    // 等間隔に並ぶ s4 だけは、♩=160 で「50 ミリ秒早い」と「1 つ前の音に 44 ミリ秒遅い」が、打鍵からは見分けられない（どちらでも判定は同じ）
    const same = (lag) => id === 's4' && late < 0 && Math.abs(lag - late - 15 / 160) < 1e-6;
    const right = (lag) => Math.abs(lag - late) < 1e-6 || lag === 0 || same(lag);
    assert.equal(seen.length, 1);
    assert.ok(right(seen[0]), `${name} 変えた小節のあと ${seen[0]}`);
    assert.ok(right(loop.lag), `${name} 終わり ${loop.lag}`);
  }
});

test('番でないとき・始まる前に叩いても、何も起きない', () => {
  const { presses, done } = play(cardOf('q'), 80, { taps: (tempo) => [T0 - 0.2, tempo.time(1), tempo.time(2.5), ...exact(cardOf('q'), 1, 2)(tempo)] });
  assert.deepEqual(presses.slice(0, 3), [null, null, null]);
  assert.deepEqual(done, [true, true]);
});
