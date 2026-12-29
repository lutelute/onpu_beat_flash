// 1 問ずつ答える遊び方。譜面の問題（即答）にも音の問題（聞き取り）にも使う
// 出題の範囲（生成器の live）と、答えたあとの進み方は、遊びながら変えられる（ui/runTools.js）
import { h, fmtSec, typingInField, onControl } from '../ui/dom.js';
import { makePad } from '../ui/pads.js';
import { onMidiNote, onChord } from '../ui/midi.js';
import { makeRng, newSeed } from '../core/rng.js';
import { getSettings, saveSettings, globalSettings, recordAnswer, getRecord, offerRecord } from '../core/store.js';
import { playEvents, stopAll, sfx } from '../render/audio.js';
import { COLOR } from '../render/staff.js';
import { promptSVG, breakdown, changedText, laddersOf, liveSteps, summary, setupScreen, shareButton, spaceOf, snapshotWeights, weightFn, phase, resultScreen } from './common.js';
import { icon } from '../ui/icons.js';
import { runTools } from '../ui/runTools.js';
import { easiest } from '../core/ladder.js';
import { roundClock } from '../core/roundClock.js';
import { missedQuestions, reviewDeck } from '../core/review.js';
import { readShared } from './share.js';

export const LENGTHS = {
  count10: { label: '10問', count: 10 },
  count20: { label: '20問', count: 20 },
  count50: { label: '50問', count: 50 },
  time30: { label: '30秒', sec: 30 },
  time60: { label: '60秒', sec: 60 },
  endless: { label: 'エンドレス' },
};

const modeFields = (game) => () => [
  { key: 'length', type: 'segmented', label: '長さ', options: game.lengths.map((id) => ({ id, label: LENGTHS[id].label })) },
  {
    key: 'feedback', type: 'segmented', label: '答えたあと',
    options: [
      { id: 'fast', label: 'テンポよく次へ' },
      { id: 'study', label: '止まって確かめる' },
    ],
  },
];

// 記録：時間の部は正解数が多いほど、問題数の部は全問の時間が短いほど上
const recordKey = (game, gen, gs, ms) => `quiz|${game.id}|${ms.length}|${gen.signature(gs)}`;
const recordText = (r, ms) => (!r ? 'まだ記録なし' : LENGTHS[ms.length].sec ? `正解 ${r.ok}（ミス ${r.ng}）` : `${r.ok}問正解・${(r.time / 1000).toFixed(1)}秒`);

export function mountQuiz(root, { game, gen, life, query }) {
  const FIELDS = modeFields(game);
  let gs = getSettings('gen', gen.id, gen.defaults, gen.fields);
  let ms = getSettings('mode', game.id, game.modeDefaults, FIELDS);
  // 共有リンクで来たら、その設定にして、はじめの 1 回はその問題番号で出す
  const shared = readShared(query, { gen, game, modeFields: FIELDS });
  let sharedSeed = null;
  if (shared) {
    ({ gs, ms } = shared);
    saveSettings('gen', gen.id, gs);
    saveSettings('mode', game.id, ms);
    sharedSeed = shared.seed;
  }
  const takeSeed = () => {
    const s = sharedSeed ?? newSeed();
    sharedSeed = null;
    return s;
  };
  const setupBase = {
    root, game, gen, modeFields: FIELDS,
    get: () => ({ gs, ms }),
    set: (p) => {
      if (p.gs) saveSettings('gen', gen.id, (gs = p.gs));
      if (p.ms) saveSettings('mode', game.id, (ms = p.ms));
    },
  };

  setup();

  // ---------------- 設定 ----------------
  function setup() {
    setupScreen({
      ...setupBase, L: life.child(), modeTitle: '進め方', sharedSeed,
      info: () => {
        const best = ms.length === 'endless' ? '' : `自己ベスト（この設定）: ${recordText(getRecord(recordKey(game, gen, gs, ms)), ms)}`;
        // コード聞き取りは、楽器で和音を弾いても答えられる（マイク・MIDI 鍵盤がオンのとき）
        const g = globalSettings();
        const how = gen.id === 'chord' && (g.mic || g.midi) ? `聞いた和音を${g.mic ? '楽器（マイク）' : ''}${g.mic && g.midi ? 'や ' : ''}${g.midi ? 'MIDI 鍵盤' : ''}で弾いても答えられます（どの高さで弾いても、種類が合えば正解）` : '';
        return [best, how].filter(Boolean).join('\n');
      },
      onStart: () => run(takeSeed()),
    });
  }

  // ---------------- 出題 ----------------
  // weights: 「同じ問題でもう一度」のときは前回の重みの写しを使う（同じ並びになる）
  function run(seed, weights = snapshotWeights(gen, gs)) {
    const rng = makeRng(seed);
    let prev = null;
    let changed = false; // 途中で出題を変えたか（同じ問題をもう一度は出せない）
    questionRound({
      root, life, gen, gs, len: LENGTHS[ms.length], feedback: () => ms.feedback,
      make: () => (prev = { ...gen.make(gs, { rng, prev, weight: weightFn(weights) }), gs }),
      live: {
        get: () => gs,
        set: (p) => {
          saveSettings('gen', gen.id, (gs = { ...gs, ...p }));
          weights = snapshotWeights(gen, gs);
          changed = true;
        },
        setFeedback: (feedback) => saveSettings('mode', game.id, (ms = { ...ms, feedback })),
      },
      onFinish: (log, done) => result(log, seed, { done, weights, changed }),
    });
  }

  // ---------------- 結果 ----------------
  function result(log, seed, { done, weights, changed }) {
    const L = life.child();
    const g = globalSettings();
    const s = summary(log);
    const len = LENGTHS[ms.length];
    let isNew = false;
    const total = log.reduce((t, r) => t + r.ms + r.lost, 0);
    // 途中で変えたら、いちばんやさしかった出題の記録にする
    const used = log.map((r) => r.q.gs);
    const key = recordKey(game, gen, { ...gs, ...easiest(used, laddersOf(gen)) }, ms);
    const finished = done && (len.sec || len.count);
    if (finished && log.length) {
      const rec = len.sec ? { ok: s.ok, ng: s.ng } : { ok: s.ok, ng: s.ng, time: total };
      isNew = offerRecord(key, rec); // 比べ方は core/sync.js の betterRecord
    }
    const perfect = finished && s.n > 0 && s.rate === 100;
    const best = getRecord(key);
    resultScreen({
      root, L,
      pass: perfect,
      title: perfect ? '全問正解！' : !done ? '途中までの結果' : s.rate >= 90 ? 'よくできました' : s.rate >= 70 ? 'もう少し' : '結果',
      sub: [s.n === 0 ? 'まだ答えていません' : len.sec ? `${len.label}で ${s.ok}問 正解` : `${s.n}問中 ${s.ok}問 正解`, changedText(gen, used)].filter(Boolean).join('・'),
      badge: isNew ? '自己ベスト更新' : null,
      tiles: s.n ? [
        ['正答率', `${s.rate}%`, s.rate >= 90 ? 'ok' : ''],
        ['正解', `${s.ok}`],
        s.avg != null ? ['正解までの平均', fmtSec(s.avg)] : null,
        ['まちがい', `${s.ng}`, 'dim'],
      ] : null,
      review: reviewMisses({ root, life, gen, gs, log }),
      body: [breakdown(gen, gs, log, g.naming)],
      primary: ['もう一度', () => run(newSeed())],
      secondary: [changed ? null : ['同じ問題で再挑戦', () => run(seed, weights)], ['設定を変える', setup]],
      foot: [
        ms.length === 'endless' ? null : h('span', {}, `自己ベスト: ${recordText(best, ms)}`),
        shareButton(game, gs, ms, changed ? null : seed),
      ],
    });
  }
}

// 本番と復習で出題・判定・入力・音の再生を共通にする。
// 問題 q が自分の設定 q.gs を持っていれば、それに合わせて答えるボタンを作り直す（途中で出題を変えた回と、その復習）
// live = 遊びながら変えるもの { get, set, setFeedback }（復習では出さない）
function questionRound({ root, life, gen, gs, len, feedback, make, onFinish, deck, live }) {
  const L = life.child();
  phase('run');
  const g = globalSettings();
  const log = [];
  let q = null;
  let t0 = 0;
  let lost = 0; // 途中で出題を変えて、出し直す前の問題に使った時間（記録の時間には入れる）
  let state = 'wait'; // ask → 答え待ち / shown → 答え合わせ中 / done
  let advanceTimer = 0;
  let playTimer = 0;
  let ringTimer = 0;
  let asked = 0; // 出した問題の数（いま何問目か）
  const clock = roundClock();

  const progress = h('div', { class: 'progress' });
  // 上の細い棒：時間の部は残り時間、問題数の部は進み具合
  const bar = h('div', { class: len.sec ? 'timebar' : 'pbar' }, h('span'));
  const score = h('div', { class: 'scoreline' });
  const stage = h('div', { class: 'stage' });
  const reveal = h('div', { class: 'reveal', 'aria-live': 'polite' });
  const controls = h('div', { class: 'controls' });
  const newPad = () => makePad(gen.answerPad(gs), { naming: g.naming, keyHints: g.keyHints, onAnswer: answer });
  let pad = newPad();
  let chords = null; // 和音で答えるとき、選んでよい種類（onChord）
  function use(next) {
    if (!next || next === gs) return;
    gs = next;
    const old = pad;
    pad = newPad();
    old.el.replaceWith(pad.el);
    if (chords) chords.allow = gs.set;
  }
  const tools = live && runTools({ L, items: [
    ...liveSteps(gen, { get: live.get, set: (p) => {
      live.set(p);
      if (state !== 'ask') return; // 答え合わせのあいだは、次の問題から
      lost += clock.elapsed() - t0;
      asked--;
      next();
    } }).map((it, i) => ({ ...it, main: i === 0 })),
    { id: 'feedback', type: 'switch', label: '答えのあと', on: 'すぐ次へ', off: '止まる', get: () => feedback() === 'fast', set: (fast) => live.setFeedback(fast ? 'fast' : 'study') },
  ] });

  const resumeButton = h('button', { class: 'btn primary', onclick: resume }, 'つづける');
  const pauseNote = h('p');
  const pauseBox = h('div', { class: 'quiz-break', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': '休憩中' },
    h('div', { class: 'card' }, h('h2', {}, '休憩中'), pauseNote, resumeButton,
      h('button', { class: 'btn ghost', onclick: () => finish(false) }, 'ここまでの結果を見る')));
  const pauseButton = h('button', { class: 'btn small quiz-pause', onclick: pause, title: '一時停止' }, 'Ⅱ 休憩');
  root.replaceChildren(...[
    h('div', { class: 'runbar quiz-bar' }, progress, tools?.el, score,
      h('button', { class: 'btn ghost small', onclick: () => finish(false) }, 'やめる', h('kbd', {}, 'Esc')), pauseButton),
    deck ? h('div', { class: 'review-track' },
      h('span', {}, '1問ずつ、2回正解でクリア'), bar, h('small', {}, '成績には含めません')) : len.sec || len.count ? bar : null,
    stage, reveal, pad.el, controls, pauseBox,
  ].filter(Boolean));

  const updateTop = () => {
    if (deck) {
      progress.textContent = '復習 ' + deck.cleared + ' / ' + len.total;
      score.textContent = state === 'shown' ? (log.at(-1).ok ? '正解！' : 'もう一度') : 'この問題 ' + deck.hits + ' / 2';
      bar.firstChild.style.width = (100 * deck.cleared / len.total) + '%';
      return;
    }
    const ok = log.filter((r) => r.ok).length;
    // 5 問続けて正解したら「n 連続」（続けるほど色が変わる）
    let row = 0;
    while (row < log.length && log[log.length - 1 - row].ok) row++;
    const run = row >= 5 ? `<span class="row-n" data-lv="${Math.min(3, Math.floor(row / 10))}">${row}連続</span>` : '';
    score.innerHTML = `${run}<b class="ok">○ ${ok}</b>　<b class="ng">× ${log.length - ok}</b>`;
    if (len.count) {
      progress.textContent = `${asked} / ${len.count}`;
      bar.firstChild.style.width = `${(100 * log.length) / len.count}%`;
    }
    else if (!len.sec) progress.textContent = `${asked}問目`;
  };

  let frame = 0;
  function tick() {
    if (clock.paused || !L.alive || state === 'done') return;
    const left = Math.max(0, len.sec * 1000 - clock.elapsed());
    progress.textContent = `残り ${Math.ceil(left / 1000)}秒`;
    bar.firstChild.style.width = `${(100 * left) / (len.sec * 1000)}%`;
    if (left <= 0) finish(true);
    else frame = requestAnimationFrame(tick);
  }
  if (len.sec) {
    frame = requestAnimationFrame(tick);
    L.signal.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });
  }

  function pause() {
    if (clock.paused || state === 'done' || !L.alive) return;
    if (len.sec && clock.elapsed() >= len.sec * 1000) return finish(true);
    clock.pause();
    cancelAnimationFrame(frame);
    L.clear(playTimer);
    L.clear(ringTimer);
    L.clear(advanceTimer);
    stopAll();
    stage.classList.remove('playing');
    pauseNote.textContent = q?.prompt.type === 'audio' && state === 'ask'
      ? '再開すると、同じ問題の音をもう一度流します。' : '休んでいる時間は記録に入りません。';
    for (const el of root.children) if (el !== pauseBox) el.inert = true;
    pauseBox.hidden = false;
    resumeButton.focus();
  }
  function resume() {
    if (!clock.paused || !L.alive || document.hidden) return;
    for (const el of root.children) if (el !== pauseBox) el.inert = false;
    pauseBox.hidden = true;
    resumeButton.blur();
    clock.resume();
    if (state === 'ask' && q.prompt.type === 'audio') play();
    const delay = clock.untilNext();
    if (delay !== null) advanceTimer = L.timeout(next, delay);
    if (len.sec) frame = requestAnimationFrame(tick);
  }
  function advanceIn(ms) {
    clock.advanceIn(ms);
    advanceTimer = L.timeout(next, ms);
  }
  L.on(document, 'visibilitychange', () => { if (document.hidden) pause(); });
  L.on(window, 'blur', pause);

  const play = () => {
    if (clock.paused || q?.prompt.type !== 'audio') return;
    stopAll();
    L.clear(playTimer);
    L.clear(ringTimer);
    stage.classList.remove('playing');
    void stage.offsetWidth;
    stage.classList.add('playing');
    const dur = playEvents(q.prompt.events);
    ringTimer = L.timeout(() => stage.classList.remove('playing'), dur * 1000);
  };

  // 聞き直しのボタンは押したらフォーカスを外す（そのあとの Enter・Space が「次へ」「聞く」になるように）
  const playAndBlur = (e) => {
    e?.currentTarget?.blur?.();
    play();
  };

  function next() {
    if (clock.paused || state === 'done' || !L.alive) return;
    clock.advanceIn(null);
    L.clear(advanceTimer);
    L.clear(playTimer);
    L.clear(ringTimer);
    if ((len.count && log.length >= len.count) || (deck && !deck.current)) return finish(true);
    stopAll();
    q = make();
    use(q.gs);
    asked++;
    pad.clear();
    pad.setEnabled(true);
    reveal.replaceChildren();
    reveal.className = 'reveal';
    controls.replaceChildren();
    stage.className = `stage ${q.prompt.type}`;
    if (q.prompt.type === 'staff') {
      stage.innerHTML = promptSVG(q);
    } else {
      stage.replaceChildren(h('button', { class: 'listen', onclick: playAndBlur, 'aria-label': 'もう一度聞く' },
        h('span', { class: 'ring' }), h('span', { html: icon('play') }), h('span', { class: 'txt' }, 'もう一度聞く'), h('kbd', {}, 'Space')));
      playTimer = L.timeout(play, 250);
    }
    state = 'ask';
    updateTop();
    t0 = clock.elapsed();
  }

  function answer(id) {
    if (clock.paused || state !== 'ask') return;
    if (len.sec && clock.elapsed() >= len.sec * 1000) return finish(true);
    L.clear(playTimer);
    state = 'shown';
    const ok = id === q.answer;
    const dt = clock.elapsed() - t0;
    if (deck) deck.answer(ok);
    else recordAnswer(spaceOf(gen, gs), q.key, { ok, ms: dt, given: id });
    log.push({ q, id, ok, ms: dt, lost });
    lost = 0;
    pad.mark(id, ok ? 'ok' : 'ng');
    if (!ok) pad.mark(q.answer, 'ok');
    pad.setEnabled(false);
    stage.classList.add(ok ? 'is-ok' : 'is-ng');
    if (q.prompt.type === 'staff') {
      stage.innerHTML = promptSVG(q, ok ? COLOR.ok : COLOR.ng);
      if (g.sound) {
        stopAll();
        playEvents(q.sound);
        if (!ok) sfx('ng');
      }
    }
    // 判定の文：大きく正解、小さくあなたの答え
    reveal.className = `reveal ${ok ? 'ok' : 'ng'}`;
    reveal.replaceChildren(...[
      h('span', { class: 'r-main' }, `${ok ? '✓' : '×'} ${q.reveal(g.naming)}`),
      ok ? null : h('span', { class: 'r-sub' }, `あなたの答え: ${gen.answerLabel(id, gs, g.naming)}`),
    ].filter(Boolean)); // replaceChildren は null を「null」という文字にしてしまうので除く
    updateTop();

    if (feedback() === 'fast') {
      advanceIn(ok ? 160 : 1100);
      return;
    }
    // 止まって確かめる：音の問題なら聞き比べられる
    const btns = [];
    if (q.prompt.type === 'audio') {
      btns.push(h('button', { class: 'btn', onclick: playAndBlur }, '正解を聞く'));
      if (!ok && q.compare) btns.push(h('button', { class: 'btn', onclick: (e) => { e.currentTarget.blur(); stopAll(); playEvents(q.compare(id)); } }, `「${gen.answerLabel(id, gs, g.naming)}」を聞く`));
    }
    btns.push(h('button', { class: 'btn primary', onclick: next }, deck && !deck.current ? '復習の結果へ' : '次へ', h('kbd', {}, 'Enter')));
    controls.replaceChildren(...btns);
    if (ok) advanceIn(1400);
  }

  // done: 最後まで（時間切れ・全問）やったか。途中でやめた回は記録にしない
  function finish(done) {
    if (state === 'done') return;
    state = 'done';
    stopAll();
    L.end();
    onFinish(log, done);
  }

  L.on(window, 'keydown', (e) => {
    if (typingInField(e) || e.isComposing) return;
    if (clock.paused) {
      if (!e.repeat && (e.key === 'Escape' || (e.key === 'Enter' && !onControl(e)))) {
        e.preventDefault();
        resume();
      }
      return;
    }
    if (e.key === 'Escape' && !e.repeat) return finish(false);
    if ((e.key === ' ' || e.key === 'Enter') && (onControl(e) || e.repeat)) return; // ボタンなどの上ではその部品に任せる
    if (e.key === ' ' && q?.prompt.type === 'audio') {
      e.preventDefault();
      return play();
    }
    if (e.key === 'Enter' && state === 'shown') {
      e.preventDefault();
      return next();
    }
    if (state === 'ask' && !e.repeat && pad.handleKey(e)) e.preventDefault();
  });

  // 聞き取りの答えは鳴った高さで比べる（gen.sounding）。譜読みは楽譜に書く高さ（ギターは鳴る音の 1 オクターブ上）
  onMidiNote(L, (m, sounding) => !clock.paused && state === 'ask' && pad.handleMidi(gen.sounding ? sounding : m));
  // コード聞き取り：楽器（マイク）や MIDI 鍵盤で和音を弾いて答えられる。弾いた和音の種類が答え
  // （同じ音の組み合わせになる読みが出す種類の中にあれば、それで答える。出す種類の中から選ぶ）
  if (gen.id === 'chord') {
    chords = onChord(L, (c) => {
      if (clock.paused || state !== 'ask') return;
      answer(c.alts.includes(q.answer) ? q.answer : c.quality);
    }, { allow: gs.set });
  }
  next();
}

export function reviewMisses({ root, life, gen, gs, log }) {
  const missed = missedQuestions(log);
  if (!missed.length) return null;
  function start(questions, back) {
    const deck = reviewDeck(questions);
    questionRound({
      root, life, gen, gs, deck, len: { total: questions.length }, feedback: () => 'study',
      make: () => deck.current,
      onFinish: (answers) => {
        const rest = deck.remaining;
        const pass = !rest.length;
        resultScreen({
          root, L: life.child(), pass,
          title: pass ? '復習クリア！' : '復習の結果',
          sub: questions.length + '問のうち ' + deck.cleared + '問で、2回正解しました。',
          tiles: [['クリア', deck.cleared, 'ok'], ['あと', rest.length], ['答えた回数', answers.length]],
          primary: pass ? ['元の結果へ', back] : ['残りの ' + rest.length + '問を復習', () => start(rest, back)],
          secondary: pass ? [] : [['元の結果へ', back]],
          body: [breakdown(gen, gs, answers, globalSettings().naming)],
          foot: [h('span', {}, '復習は1問につき最大3回。成績・自己ベストには含めません。')],
        });
      },
    });
  }
  return { life, count: missed.length, open: (back) => start(missed, back) };
}
