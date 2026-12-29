// リズム：右から流れてくる音符を、線に重なった瞬間に答える
// 時刻はすべて音の時計（audioNow）で決める。メトロノーム・表示・判定がずれないように
// テンポ（ダイヤル）・音符の間隔・音の範囲は、演奏しながら変えられる（ui/runTools.js）。音符の場所は拍で持ち、core/tempoMap.js で秒に直す
import { h, typingInField } from '../ui/dom.js';
import { makePad } from '../ui/pads.js';
import { onMidiNote } from '../ui/midi.js';
import { makeRng, newSeed } from '../core/rng.js';
import { CLEFS, RANGES } from '../core/music.js';
import { easiest, rankOf, spanText } from '../core/ladder.js';
import { getSettings, saveSettings, globalSettings, recordAnswer, getRecord, offerRecord } from '../core/store.js';
import { audioReady, audioNow, clickAt, playEventsAt, stopAll, sfx } from '../render/audio.js';
import { staffSVG, glyphPath, STAFF, COLOR } from '../render/staff.js';
import { breakdown, laddersOf, liveSteps, setupScreen, shareButton, spaceOf, snapshotWeights, weightFn, phase, resultScreen } from './common.js';
import { reviewMisses } from './quiz.js';
import { readShared } from './share.js';
import { makeRhythmEngine, WINDOWS } from '../core/rhythmEngine.js';
import { makeTempo } from '../core/tempoMap.js';
import { runTools } from '../ui/runTools.js';
import { tempoText } from '../ui/tempoDial.js';

const SVGNS = 'http://www.w3.org/2000/svg';

const BPM = { min: 40, max: 200, step: 4 };
const AHEAD = 0.18; // 拍の音はこの秒数だけ先まで予約する。テンポの変更は、予約した音のすぐあとから効く
const DENSITY = {
  every2: { label: '2拍に1つ', gaps: [2] },
  every1: { label: '1拍に1つ', gaps: [1] },
  mix: { label: '1拍か2拍', gaps: [1, 2] },
  eighth: { label: '半拍もまぜる', gaps: [0.5, 1, 1, 2] },
};
// 遊びながら変えるときの並び（やさしい順。音符が少ないほどやさしい）
const DENSITY_STEPS = ['every2', 'mix', 'every1', 'eighth'].map((id) => ({ id, label: DENSITY[id].label }));
const LENGTH = { n16: { label: '16音', n: 16 }, n32: { label: '32音', n: 32 }, n64: { label: '64音', n: 64 }, endless: { label: 'エンドレス', n: Infinity } };
const GRADE = {
  perfect: { label: 'Perfect', pts: 3, color: COLOR.ok },
  great: { label: 'Great', pts: 2, color: COLOR.ok },
  good: { label: 'Good', pts: 1, color: COLOR.warn },
  miss: { label: 'Miss', pts: 0, color: COLOR.ng },
};

const modeFields = () => [
  {
    key: 'pad', type: 'segmented', label: '答えるところ',
    options: [{ id: 'keys', label: '鍵盤' }, { id: 'buttons', label: 'ボタン' }],
    note: '答え方を「高さまで（オクターブも）」にしているときは、高さまで答える横長の鍵盤になります',
  },
  { key: 'bpm', type: 'slider', label: 'テンポ', ...BPM, format: (v) => `♩ = ${v}`, note: '演奏中も、ダイヤルを回して変えられます' },
  { key: 'density', type: 'segmented', label: '音符の間隔', options: Object.entries(DENSITY).map(([id, d]) => ({ id, label: d.label })) },
  { key: 'length', type: 'segmented', label: '長さ', options: Object.entries(LENGTH).map(([id, d]) => ({ id, label: d.label })) },
  { key: 'metronome', type: 'toggle', label: 'メトロノーム' },
  { key: 'pitch', type: 'toggle', label: '当たったら音符の音を鳴らす', note: 'ランダムな音の並びがそのままメロディーになります。マイクで答えるときは、「イヤホンで聞いている」がオンのときだけ鳴らします' },
  {
    key: 'offset', type: 'slider', label: 'タイミングの調整', min: -200, max: 200, step: 10,
    format: (v) => (v === 0 ? '0 ミリ秒' : `${v > 0 ? '+' : ''}${v} ミリ秒`),
    note: 'いつも「遅め」と出るならプラスへ（Bluetooth のイヤホンは音が遅れがち）',
  },
];

const recordKey = (gen, gs, ms) => `rhythm|${gen.signature({ ...gs, clefs: [gs.clefs[0]] })}|${ms.bpm}|${ms.density}|${ms.length}`;

export function mountRhythm(root, { game, gen, life, query }) {
  const FIELDS = modeFields;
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
      ...setupBase, L: life.child(), modeTitle: 'リズム', sharedSeed,
      info: () => {
        const r = getRecord(recordKey(gen, gs, ms));
        return [
          gs.clefs.length > 1 ? `リズムでは最初の音部記号（${CLEFS[gs.clefs[0]].label}）だけを使います。` : '',
          ms.length === 'endless' ? '' : `自己ベスト（この設定）: ${r == null ? 'まだ記録なし' : `${r}%`}`,
        ].filter(Boolean).join('　');
      },
      onStart: () => run(takeSeed()),
    });
  }

  // ---------------- 演奏 ----------------
  // weights: 「同じ問題でもう一度」のときは前回の重みの写しを使う（同じ並びになる）
  async function run(seed, weights = snapshotWeights(gen, gs)) {
    const L = life.child();
    phase('run');
    const g = globalSettings();
    const space = spaceOf(gen, gs);
    root.replaceChildren(h('p', { class: 'lead center' }, '準備しています…'));
    // 音が出せるなら音の時計で、出せなければ画面の時計で進める（音なしでも遊べる）
    const sound = await audioReady();
    if (!L.alive) return;
    const clock = sound ? audioNow : () => performance.now() / 1000;
    let rs = { ...gs, clefs: [gs.clefs[0]] };
    const clef = rs.clefs[0];
    let wide = rs.range; // この回で使った、いちばん広い範囲（五線の画面と鍵盤は、これが入る大きさにする）
    let changed = false; // 途中で出題を変えたか（同じ問題をもう一度は出せない）
    const rng = makeRng(seed);
    const total = LENGTH[ms.length].n;
    const offset = ms.offset / 1000;

    const stage = h('div', { class: 'stage staff rhythm' });
    const combo = h('div', { class: 'scoreline' });
    const progress = h('div', { class: 'progress' });
    const count = h('div', { class: 'overlay' });
    // 音名で答えるときは 1 オクターブの鍵盤にもできる（黒鍵は臨時記号ありのときだけ押せる）
    const newPad = () => {
      const spec = gen.answerPad({ ...rs, range: wide });
      return makePad(ms.pad === 'keys' && spec.type === 'name7' ? { type: 'chroma', whiteOnly: true } : spec, { naming: g.naming, keyHints: g.keyHints, onAnswer: press });
    };
    let pad = newPad();
    // 演奏しながら変えるもの：テンポ、音符の間隔、音の範囲（どちらも、このあと右から出てくる音符から変わる）
    const saveMode = (p) => saveSettings('mode', game.id, (ms = { ...ms, ...p }));
    const tools = runTools({ L, items: [
      { id: 'bpm', type: 'dial', value: ms.bpm, ...BPM, onChange: (bpm) => {
        saveMode({ bpm });
        tempo.set(bpm, clock() + AHEAD);
        for (const n of eng.notes) if (!n.judged) n.t = tempo.time(n.beat);
      } },
      { id: 'density', type: 'step', label: '難しさ', main: true, options: DENSITY_STEPS, get: () => ms.density, set: (density) => {
        saveMode({ density });
        changed = true;
      } },
      ...liveSteps(gen, { keys: ['range'], get: () => rs, set: (p) => {
        saveSettings('gen', gen.id, (gs = { ...gs, ...p }));
        rs = { ...rs, ...p };
        changed = true;
        weights = snapshotWeights(gen, rs);
        if (rankOf(gen.live[0].options, rs.range) <= rankOf(gen.live[0].options, wide)) return;
        // 広げたら、五線の画面と（高さまで答えるときの）鍵盤も広げる。縮めるのは次の回から
        wide = rs.range;
        svg.setAttribute('viewBox', staffOf(W).getAttribute('viewBox'));
        if (gs.answer === 'piano') {
          const next = newPad();
          pad.el.replaceWith(next.el);
          pad = next;
        }
      } }),
    ] });
    root.replaceChildren(
      h('div', { class: 'runbar' }, progress, tools.el, combo, h('button', { class: 'btn ghost small', onclick: () => finish(false) }, 'やめる', h('kbd', {}, 'Esc'))),
      h('div', { class: 'stage-wrap' }, stage, count),
      h('div', { class: 'hint' }, sound ? '音符が縦の線に重なった瞬間に答える' : '音が出せない状態です（音なしで進みます）。音符が縦の線に重なった瞬間に答える'),
      pad.el,
    );

    // 画面：背景の五線（VexFlow）に、流れる音符の層を描き足す
    // 描く幅は、画面の形に合わせる（横に長い画面ほど、先の拍まで見える）
    const staffOf = (width) => {
      const box = h('div', { html: staffSVG({ clef, items: [], frame: RANGES[wide], width }) });
      const svg = box.querySelector('svg');
      // 線の上に出る判定の文字と、帯の下の端までが入る高さにする
      const [x, y, w, tall] = svg.getAttribute('viewBox').split(' ').map(Number);
      const top = Math.min(y, STAFF.topY - 62);
      svg.setAttribute('viewBox', `${x} ${top} ${w} ${Math.max(y + tall, STAFF.bottomY + 34) - top}`);
      return svg;
    };
    const room = stage.getBoundingClientRect();
    const tall = Number(staffOf(300).getAttribute('viewBox').split(' ')[3]);
    const W = Math.round(Math.min(640, Math.max(room.width < 600 ? 280 : 340, (tall * room.width) / Math.max(1, room.height))));
    const hitX = 88;
    const lookBeats = Math.max(3, Math.round((W - hitX - 24) / 58)); // 線に届く何拍前から見えるか
    const perBeat = (W - hitX - 24) / lookBeats; // 1 拍の幅（px）
    const svg = staffOf(W);
    stage.append(svg);
    const el = (tag, attrs) => {
      const e = document.createElementNS(SVGNS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      return e;
    };
    const yOf = (p) => STAFF.bottomY - p * STAFF.half;
    // 帯と縦の線は五線の下に敷く（五線の線を途切れさせない）
    svg.insertBefore(el('line', { x1: hitX, x2: hitX, y1: STAFF.topY - 30, y2: STAFF.bottomY + 30, class: 'hitline' }), svg.firstChild);
    svg.insertBefore(el('rect', { x: hitX - 13, y: STAFF.topY - 30, width: 26, height: 100, rx: 8, class: 'hitzone' }), svg.firstChild);
    const clip = el('clipPath', { id: 'lane-clip' });
    clip.append(el('rect', { x: 58, y: -500, width: W, height: 1500 }));
    svg.append(clip);
    const lane = el('g', { 'clip-path': 'url(#lane-clip)' });
    svg.append(lane);
    const pop = el('text', { x: hitX, y: STAFF.topY - 40, 'text-anchor': 'middle', class: 'pop' });
    svg.append(pop);

    // 音符を 1 つ描く（符頭と加線）
    function drawNote(q) {
      const p = q.prompt.step - CLEFS[clef].bottom;
      const y = yOf(p);
      const gEl = el('g', { class: 'rnote' });
      const ledgers = [];
      for (let lp = -2; lp >= p; lp -= 2) ledgers.push(lp);
      for (let lp = 10; lp <= p; lp += 2) ledgers.push(lp);
      for (const lp of ledgers) gEl.append(el('line', { x1: -10, x2: 10, y1: yOf(lp), y2: yOf(lp), class: 'ledger' }));
      gEl.append(el('path', { d: glyphPath('noteheadBlack', -5.9, y), class: 'head' }));
      // 符尾：真ん中の線より下は右に上向き、上は左に下向き（四分音符の形）
      gEl.append(p < 4
        ? el('line', { x1: 5.3, x2: 5.3, y1: y - 1, y2: y - 34, class: 'stem' })
        : el('line', { x1: -5.3, x2: -5.3, y1: y + 1, y2: y + 34, class: 'stem' }));
      const acc = q.prompt.acc;
      if (acc) gEl.append(el('path', { d: glyphPath(acc > 0 ? 'accidentalSharp' : 'accidentalFlat', -19, y), class: 'head' }));
      lane.append(gEl);
      return gEl;
    }

    const tempo = makeTempo(ms.bpm, clock() + 0.5); // 0 拍め = 数えはじめ
    const FIRST = 4; // 1 小節数えてから最初の音符（拍）
    let lo = Infinity; // 判定した音符の、いちばん遅いテンポと速いテンポ
    let hi = 0;
    const eng = makeRhythmEngine({ windows: WINDOWS });
    let made = 0;
    let nextAt = FIRST; // 次の音符の拍
    let prev = null;
    let nextBeat = 0;
    const log = [];
    let ended = false;
    // 開発中だけ、自動テストから判定を覗けるようにする
    if (import.meta.env?.DEV) window.__rhythm = { eng, now: clock, offset, tempo };

    /** now = いまの拍 */
    function produce(now) {
      while (made < total && nextAt < now + lookBeats + 1) {
        const q = gen.make(rs, { rng, prev, weight: weightFn(weights) });
        prev = q;
        const n = eng.add(q, tempo.time(nextAt));
        n.beat = nextAt;
        n.set = { density: ms.density, range: rs.range };
        n.el = drawNote(q);
        made++;
        nextAt += rng.pick(DENSITY[ms.density].gaps);
      }
    }

    function show(grade, dt) {
      const G = GRADE[grade];
      const timing = grade === 'great' || grade === 'good' ? (dt < 0 ? ' 早め' : ' 遅め') : '';
      pop.textContent = G.label + timing;
      pop.setAttribute('fill', G.color);
      pop.classList.remove('go');
      void pop.getBoundingClientRect();
      pop.classList.add('go');
    }

    // 判定が出たら：色・音・記録・コンボ
    function after({ note, grade, dt }) {
      const ok = grade !== 'miss';
      note.el.classList.add(ok ? 'hit' : 'missed');
      note.el.style.color = GRADE[grade].color;
      recordAnswer(space, note.item.key, { ok, given: note.given });
      log.push({ q: note.item, id: note.given, ok, ms: Math.abs(dt) * 1000, set: note.set });
      // マイクで答えるときは鳴らさない（鳴っているあいだマイクが止まり、次の音を取りこぼすため）。イヤホンなら鳴らす
      if (ok && ms.pitch && sound && (!g.mic || g.micPhones)) playEventsAt(note.item.sound, audioNow() + 0.005, 0.7);
      if (!ok && note.given != null && g.sound) sfx('ng');
      const bpm = tempo.bpmAt(note.beat);
      lo = Math.min(lo, bpm);
      hi = Math.max(hi, bpm);
      show(grade, dt);
      const { streak } = eng.score();
      combo.innerHTML = streak >= 2 ? `<b class="ok">${streak} コンボ</b>` : '';
    }

    function press(id) {
      if (ended) return;
      const r = eng.press(id, clock() - offset);
      if (r) after(r);
      else {
        pop.textContent = '…';
        pop.setAttribute('fill', COLOR.mute);
      }
    }

    function frame() {
      if (!L.alive || ended) return;
      const now = clock();
      const at = tempo.beat(now);
      produce(at);
      // メトロノーム（少し先まで予約。もう過ぎた拍は鳴らさない）
      const lastBeat = eng.notes.at(-1)?.beat ?? 0;
      while (tempo.time(nextBeat) < now + AHEAD && (made < total || nextBeat <= lastBeat)) {
        const bt = tempo.time(nextBeat);
        if (ms.metronome && sound && bt > now - 0.03) clickAt(bt, nextBeat % 4 === 0);
        nextBeat++;
      }
      // 数え（最初の音符までの拍）
      const before = Math.ceil(FIRST - at);
      const counting = before > 0 && before <= 4;
      count.textContent = counting ? String(before) : '';
      count.className = counting ? 'overlay show soft' : 'overlay';
      eng.sweep(now - offset).forEach(after);
      for (const n of eng.notes) n.el.setAttribute('transform', `translate(${(hitX + (n.beat - at) * perBeat).toFixed(1)} 0)`);
      // 左へ抜けた音符は片づける
      eng.drop((n) => {
        const gone = n.judged && hitX + (n.beat - at) * perBeat < 40;
        if (gone) n.el.remove();
        return gone;
      });
      progress.textContent = Number.isFinite(total) ? `${log.length} / ${total}` : `${log.length}音`;
      if (made >= total && eng.notes.every((n) => n.judged) && at > nextAt - 0.5) return finish(true);
      requestAnimationFrame(frame);
    }

    function finish(completed, note) {
      if (ended) return;
      ended = true;
      stopAll();
      L.end();
      const sc = eng.score();
      result(seed, { tally: sc.tally, maxStreak: sc.maxStreak, accuracy: sc.accuracy, log, completed, weights, note, changed, lo: log.length ? lo : ms.bpm, hi: log.length ? hi : ms.bpm });
    }

    L.on(window, 'keydown', (e) => {
      if (typingInField(e) || e.repeat) return;
      if (e.key === 'Escape') return finish(false);
      if (pad.handleKey(e)) e.preventDefault();
    });
    // 裏に回ると画面が止まり、時計だけ進んでしまうので、そこで終わりにする
    L.on(document, 'visibilitychange', () => {
      if (document.hidden) finish(false, '画面を離れたので止めました。');
    });

    onMidiNote(L, (m) => pad.handleMidi(m));
    requestAnimationFrame(frame);
  }

  // ---------------- 結果 ----------------
  function result(seed, { tally, maxStreak, accuracy: acc, log, completed, weights, note, changed, lo, hi }) {
    const L = life.child();
    // 途中で変えたら、いちばん遅かったテンポ・いちばんやさしかった出題の記録にする
    const low = easiest(log.map((r) => r.set), { density: DENSITY_STEPS, range: laddersOf(gen).range });
    const key = recordKey(gen, { ...gs, range: low.range ?? gs.range }, { ...ms, density: low.density ?? ms.density, bpm: lo });
    const g = globalSettings();
    const n = log.length;
    let isNew = false;
    if (completed && Number.isFinite(LENGTH[ms.length].n)) isNew = offerRecord(key, acc);
    if (completed && g.sound) sfx(tally.miss === 0 ? 'fanfare' : 'ok');
    const rec = getRecord(key);
    const full = completed && tally.miss === 0 && n > 0;
    resultScreen({
      root, L, pass: full,
      title: full ? 'フルコンボ！' : completed ? (acc >= 90 ? 'よくできました' : '結果') : '途中までの結果',
      sub: `${tempoText(lo, hi)}・${spanText(log.map((r) => r.set.density), DENSITY_STEPS) || DENSITY[ms.density].label}・${n}音`,
      badge: isNew ? '自己ベスト更新' : null,
      tiles: [
        ['正確さ', `${acc}%`, acc >= 90 ? 'ok' : ''],
        ['最大コンボ', `${maxStreak}`],
        ['Perfect', `${tally.perfect}`, 'dim'],
        ['Great', `${tally.great}`, 'dim'],
        ['Good', `${tally.good}`, 'dim'],
        ['Miss', `${tally.miss}`, tally.miss ? 'ng' : 'dim'],
      ],
      body: [note ? h('p', { class: 'notice' }, note) : null, breakdown(gen, { ...gs, clefs: [gs.clefs[0]] }, log, g.naming)].filter(Boolean),
      primary: ['もう一度', () => run(newSeed())],
      review: reviewMisses({ root, life, gen, gs: { ...gs, clefs: [gs.clefs[0]] }, log }),
      secondary: [changed ? null : ['同じ問題で再挑戦', () => run(seed, weights)], ['設定を変える', setup]],
      foot: [h('span', {}, `自己ベスト: ${rec == null ? '—' : `${rec}%`}`), shareButton(game, gs, ms, changed ? null : seed)],
    });
  }
}
