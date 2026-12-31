// リズム練習：リズム譜を見て、メトロノームに合わせて音符のところで叩く
// 1 問 = 1〜4 小節。数え（1 小節）→（お手本 → 数え）→ あなたの番。判定は譜読みリズムと同じ rhythmEngine
// お手本のあり・なし・テンポ（ダイヤル）・難しさは、演奏しながら変えられる（ui/runTools.js）。時刻は拍で持ち、core/tempoMap.js で秒に直す
import { h, typingInField } from '../ui/dom.js';
import { onMidiInput, onMidiNote } from '../ui/midi.js';
import { DRUMS, drumFor, EMPTY_PADS } from '../core/beatPads.js';
import { makeRng, newSeed } from '../core/rng.js';
import { getSettings, saveSettings, globalSettings, recordAnswer, getRecord, offerRecord } from '../core/store.js';
import { audioReady, audioNow, clickAt, clapAt, drumAt, stopAll, sfx } from '../render/audio.js';
import { COLOR } from '../render/staff.js';
import { renderRhythm } from '../render/rhythmScore.js';
import { makeRhythmEngine, windowsFor, WINDOWS } from '../core/rhythmEngine.js';
import { PICK } from '../generators/rhythmPattern.js';
import { makeTempo } from '../core/tempoMap.js';
import { easiest, spanText } from '../core/ladder.js';
import { runTools } from '../ui/runTools.js';
import { tempoText } from '../ui/tempoDial.js';
import { laddersOf, liveSteps, setupScreen, shareButton, spaceOf, snapshotWeights, weightFn, phase, resultScreen, rateCell } from './common.js';
import { readShared } from './share.js';

const COUNT = { n4: { label: '4問', n: 4 }, n8: { label: '8問', n: 8 }, n16: { label: '16問', n: 16 }, endless: { label: 'エンドレス', n: Infinity } };
const GRADE_COLOR = { perfect: COLOR.ok, great: COLOR.ok, good: COLOR.warn, miss: COLOR.ng };
const BPM = { min: 40, max: 160, step: 4 };
const AHEAD = 0.18; // 音はこの秒数だけ先まで予約する。テンポの変更は、予約した音のすぐあとから効く
const GRADE_LABEL = { perfect: 'Perfect', great: 'Great', good: 'Good', miss: 'Miss' };

const modeFields = () => [
  {
    key: 'listen', type: 'segmented', label: 'お手本', options: [{ id: true, label: 'あり' }, { id: false, label: 'なし' }],
    note: 'あり：先にお手本が鳴り、1 小節数えてからあなたの番。なし：1 小節数えたら、譜面だけを見てすぐ叩きます。演奏中にも切り替えられます',
  },
  { key: 'bpm', type: 'slider', label: 'テンポ', ...BPM, format: (v) => `♩ = ${v}`, note: '演奏中も、ダイヤルを回して変えられます' },
  { key: 'count', type: 'segmented', label: '問題の数', options: Object.entries(COUNT).map(([id, c]) => ({ id, label: c.label })) },
  { key: 'pads', type: 'toggle', label: 'ビートパッド', note: 'どの音色でもリズムが合えば正解。MIDI 機器は設定の「MIDI 鍵盤で答える」をオンにします。' },
  { key: 'metronome', type: 'toggle', label: 'メトロノーム' },
  {
    key: 'offset', type: 'slider', label: 'タイミングの調整', min: -200, max: 200, step: 10,
    format: (v) => (v === 0 ? '0 ミリ秒' : `${v > 0 ? '+' : ''}${v} ミリ秒`),
    note: 'いつも「遅め」と出るならプラスへ（Bluetooth のイヤホンは音が遅れがち）',
  },
];

const recordKey = (gen, gs, ms) => `tap|${gen.signature(gs)}|${ms.bpm}|${ms.count}`;

export function mountTap(root, { game, gen, life, query }) {
  const FIELDS = modeFields;
  let gs = getSettings('gen', gen.id, gen.defaults, gen.fields);
  let ms = getSettings('mode', game.id, game.modeDefaults, FIELDS);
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

  setup();

  function setup() {
    setupScreen({
      root, game, gen, modeFields: FIELDS, L: life.child(), modeTitle: '進め方', modeFirst: true, sharedSeed,
      get: () => ({ gs, ms }),
      set: (p) => {
        if (p.gs) saveSettings('gen', gen.id, (gs = p.gs));
        if (p.ms) saveSettings('mode', game.id, (ms = p.ms));
      },
      info: () => {
        const r = getRecord(recordKey(gen, gs, ms));
        return ms.count === 'endless' ? '' : `自己ベスト（この設定）: ${r == null ? 'まだ記録なし' : `${r}%`}`;
      },
      onStart: () => run(takeSeed()),
    });
  }

  // ---------------- 叩く ----------------
  async function run(seed, weights = snapshotWeights(gen, gs)) {
    const L = life.child();
    phase('run');
    const g = globalSettings();
    const space = spaceOf(gen, gs);
    root.replaceChildren(h('p', { class: 'lead center' }, '準備しています…'));
    const sound = await audioReady();
    if (!L.alive) return;
    const clock = sound ? audioNow : () => performance.now() / 1000;
    let rng = makeRng(seed);
    const offset = ms.offset / 1000;
    const total = COUNT[ms.count].n;
    const log = []; // { cell, grade, dt, level }
    let changed = false; // 途中で難しさを変えたか（同じ問題をもう一度は出せない）
    let extra = 0;
    let ended = false;
    let prev = null;
    let done = 0;
    let lo = Infinity; // 判定した音符の、いちばん遅いテンポと速いテンポ
    let hi = 0;
    const save = (p) => saveSettings('mode', game.id, (ms = { ...ms, ...p }));

    const progress = h('div', { class: 'progress' });
    const status = h('div', { class: 'tap-status' });
    const score = h('div', { class: 'score tapscore' });
    const stage = h('div', { class: 'stage tapstage' }, status, score);
    const count = h('div', { class: 'overlay' });
    const pop = h('div', { class: 'tap-pop', 'aria-live': 'polite' });
    const tapBtn = h('button', { class: 'tapbtn', type: 'button', 'aria-label': '叩く' },
      h('span', {}, 'ここを叩く'), h('kbd', {}, 'Space'));
    const assignments = getSettings('mode', 'beatPads', EMPTY_PADS);
    const drums = new Map(Object.entries(DRUMS).map(([id, label], i) => [
      id, h('button', { type: 'button', class: 'beat-key', dataset: { drum: id } },
        h('span', {}, label), h('kbd', {}, String(i + 1))),
    ]));
    // 演奏しながら変えるもの：お手本のあり・なし、テンポ、難しさ
    const waiting = (margin = 0) => cur && cur.tempo.beat(clock()) < cur.you - margin; // まだ自分の番の前か
    const tools = runTools({ L, items: [
      { id: 'listen', type: 'switch', label: 'お手本', get: () => ms.listen, set: (listen) => {
        save({ listen });
        // まだ自分の番の前なら、いまの問題から変える（なし → すぐ自分の番、あり → お手本から）
        if (cur && cur.listen !== listen && waiting(listen ? 0 : cur.perBar)) cur.skip = 'again';
      } },
      { id: 'bpm', type: 'dial', value: ms.bpm, ...BPM, onChange: (bpm) => {
        save({ bpm });
        if (!cur) return;
        cur.tempo.set(bpm, clock() + AHEAD);
        for (const n of eng?.notes ?? []) if (!n.judged) place(n, cur.tempo);
      } },
      ...liveSteps(gen, { get: () => gs, set: (p) => {
        saveSettings('gen', gen.id, (gs = { ...gs, ...p }));
        weights = snapshotWeights(gen, gs);
        if (log.length) changed = true;
        else [rng, prev] = [makeRng(seed), null]; // まだ 1 つも叩いていなければ、はじめから数え直す
        // まだ自分の番の前なら、問題ごと出し直す。叩いているあいだは次の問題から
        if (waiting()) cur.skip = 'fresh';
        else if (cur) showPop('次の問題から変わります', COLOR.mute);
      } }).map((it, i) => ({ ...it, main: i === 0, rank: () => (gs.level === PICK ? gen.pickRank(gs) : undefined) })),
    ] });
    const pads = h('div', { class: 'beat-grid beat-live', role: 'group', 'aria-label': 'ビートパッド' }, [...drums.values()]);
    root.replaceChildren(
      h('div', { class: 'runbar' }, progress, tools.el, h('button', { class: 'btn ghost small', onclick: () => finish(false) }, 'やめる', h('kbd', {}, 'Esc'))),
      h('div', { class: 'pbar' }, h('span')),
      h('div', { class: 'stage-wrap' }, stage, count),
      pop,
      ms.pads ? pads : tapBtn,
    );
    const perRow = root.clientWidth < 560 ? 1 : 2;
    // 開発中だけ、自動テストから判定を覗けるようにする
    if (import.meta.env?.DEV) window.__tap = { get eng() { return eng; }, clock, offset };

    let eng = null; // いまの問題の判定（あなたの番のときだけ）
    let cur = null; // いまの問題 { q, notes, tempo, listen, level, you: あなたの番の拍, perBar, skip }
    /** 音符の時刻と判定の幅を、いまのテンポで決める。連符の型だけ、となりの音までの間隔で幅を狭める */
    const place = (n, tempo) => {
      n.t = tempo.time(n.beat);
      if (n.item.gap) n.windows = windowsFor((n.item.gap * 60) / tempo.bpmAt(n.beat));
    };
    const showPop = (text, color) => {
      pop.textContent = text;
      pop.style.color = color;
      pop.classList.remove('go');
      void pop.offsetWidth;
      pop.classList.add('go');
    };

    function tap(drum = 'kick', value = 100, feedback = true) {
      if (ended) return;
      const now = clock() - offset;
      const button = ms.pads ? drums.get(drum) : tapBtn;
      button.classList.remove('hit');
      void button.offsetWidth;
      button.classList.add('hit');
      if (ms.pads && sound && feedback) drumAt(drum, audioNow(), 0.4 + value / 210);
      if (!eng || now < cur.tempo.time(cur.you) - WINDOWS.good) return;
      const r = eng.press('tap', now);
      if (!r) {
        extra++;
        showPop('…', COLOR.mute);
        return;
      }
      judged(r);
    }
    function judged({ note, grade, dt }) {
      const n = cur.notes[note.item.i];
      if (n?.el) n.el.style.color = GRADE_COLOR[grade];
      log.push({ cell: note.item.cell, grade, dt, level: cur.level });
      const bpm = cur.tempo.bpmAt(note.beat);
      lo = Math.min(lo, bpm);
      hi = Math.max(hi, bpm);
      recordAnswer(space, note.item.cell, { ok: grade !== 'miss', ms: grade !== 'miss' ? Math.abs(dt) * 1000 + 1 : undefined });
      const timing = grade === 'great' || grade === 'good' ? (dt < 0 ? ' 早め' : ' 遅め') : '';
      showPop(GRADE_LABEL[grade] + timing, GRADE_COLOR[grade]);
    }

    // 1 問ぶんの流れ。場面の区切りはすべて拍で持つ（テンポが途中で変わっても、譜面とずれないように）
    //   0 = 数えはじめ → play =（お手本 → 数え →）あなたの番 → end
    // 戻り値：終わったら 'done'。途中で変えたときは 'again'（同じ問題を出し直す）か 'fresh'（新しい難しさの問題に替える）
    async function playOne(q) {
      const r = renderRhythm(score, q.prompt, perRow);
      const perBar = q.prompt.beats; // 1 小節の拍
      const len = q.prompt.measures.length * perBar;
      const listen = ms.listen;
      const you = listen ? 2 * perBar + len : perBar;
      const end = you + len;
      const tempo = makeTempo(ms.bpm, clock() + 0.35);
      const now0 = { q, notes: r.notes, tempo, listen, level: gs.level, you, perBar, skip: '' };
      cur = now0;
      // 鳴らすもの（拍の順）：数えとメトロノーム、お手本
      const cues = [];
      for (let b = 0; b < end; b++) if (ms.metronome || b < perBar || (listen && b >= you - perBar && b < you)) cues.push({ b, play: (t) => clickAt(t, b % perBar === 0) });
      if (listen) for (const o of q.onsets) cues.push({ b: perBar + o.beat, play: clapAt });
      cues.sort((a, b) => a.b - b.b);
      let next = sound ? 0 : cues.length;
      // あなたの番の判定
      eng = makeRhythmEngine({ windows: WINDOWS });
      q.onsets.forEach((o, i) => {
        const n = eng.add({ answer: 'tap', i, cell: o.cell, gap: o.gap }, 0);
        n.beat = you + o.beat;
        place(n, tempo);
      });
      progress.textContent = Number.isFinite(total) ? `${done + 1} / ${total}` : `${done + 1}問目`;

      // 画面：縦の線・数え・いまの場面
      await new Promise((resolve) => {
        const frame = () => {
          if (!L.alive || ended || now0.skip) return resolve();
          const now = clock();
          for (; next < cues.length && tempo.time(cues[next].b) < now + AHEAD; next++) cues[next].play(tempo.time(cues[next].b));
          eng.sweep(now - offset).forEach(judged);
          const at = tempo.beat(now);
          let label = '';
          let b = null; // 譜面の上の拍
          if (at < perBar) label = listen ? '数えて…' : 'あなたの番（数えて…）';
          else if (at < you - perBar) { label = 'お手本'; b = at - perBar; }
          else if (at < you) label = 'あなたの番（数えて…）';
          else if (at < end) { label = 'あなたの番'; b = at - you; }
          status.textContent = label;
          status.className = `tap-status${label.startsWith('あなた') ? ' you' : ''}`;
          // 数え（あなたの番の前の 1 小節と、はじめの 1 小節）
          const to = at < perBar ? perBar : at >= you - perBar && at < you ? you : null;
          const left = to == null ? 0 : Math.min(perBar, Math.ceil(to - at));
          count.textContent = left > 0 ? String(left) : '';
          count.className = left > 0 ? 'overlay show soft' : 'overlay';
          if (b != null) {
            const p = r.at(b);
            r.playhead.setAttribute('x1', p.x); r.playhead.setAttribute('x2', p.x);
            r.playhead.setAttribute('y1', p.y1); r.playhead.setAttribute('y2', p.y2);
            r.playhead.style.opacity = 1;
          } else r.playhead.style.opacity = 0;
          if (now > tempo.time(end) + WINDOWS.good + 0.05) return resolve();
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      if (!L.alive || ended) return 'done';
      if (now0.skip) {
        stopAll();
        eng = null;
        return now0.skip;
      }
      eng.sweep(Infinity).forEach(judged);
      eng = null;
      done++;
      root.querySelector('.pbar span').style.width = Number.isFinite(total) ? `${(100 * done) / total}%` : '0';
      return 'done';
    }

    function finish(completed, note) {
      if (ended) return;
      ended = true;
      stopAll();
      L.end();
      result(seed, { log, extra, completed, weights, note, changed, lo: log.length ? lo : ms.bpm, hi: log.length ? hi : ms.bpm });
    }

    for (const [drum, button] of ms.pads ? drums : [['kick', tapBtn]]) {
      L.on(button, 'pointerdown', (e) => {
        e.preventDefault();
        tap(drum);
      });
      L.on(button, 'click', e => { if (e.detail === 0) tap(drum); });
    }
    L.on(window, 'keydown', (e) => {
      if (typingInField(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') return finish(false);
      // Space・Enter・文字のキーで叩く（Tab などは除く）
      if (e.key === ' ' || e.key === 'Enter' || /^[a-z0-9]$/i.test(e.key)) {
        e.preventDefault();
        const focused = e.target?.dataset?.drum;
        tap(Object.keys(DRUMS)[Number(e.key) - 1] ?? focused ?? 'kick');
      }
    });
    L.on(document, 'visibilitychange', () => {
      if (document.hidden) finish(false, '画面を離れたので止めました。');
    });
    onMidiNote(L, (_m, _sounding, hit) => {
      if (hit) tap(drumFor(hit, assignments), hit.value);
      else tap('kick', 100, false); // マイクで拾った音をスピーカーへ返さない
    });
    onMidiInput(L, hit => {
      if (hit.type !== 'cc') return;
      const drum = drumFor(hit, assignments);
      if (drum) tap(drum, hit.value);
    });

    while (!ended && done < total) {
      const q = gen.make(gs, { rng, prev, weight: weightFn(weights) });
      prev = q;
      let how;
      do how = await playOne(q); while (how === 'again');
      if (!L.alive || ended) return;
      if (how === 'fresh') continue;
      // 次の問題の前に少し間
      if (!(await L.sleep(500))) return;
    }
    finish(true);
  }

  // ---------------- 結果 ----------------
  function result(seed, { log, extra, completed, weights, note, changed, lo, hi }) {
    const L = life.child();
    const g = globalSettings();
    const tally = { perfect: 0, great: 0, good: 0, miss: 0 };
    for (const r of log) tally[r.grade]++;
    // 途中で変えたら、いちばん遅かったテンポ・いちばんやさしかった難しさの記録にする
    const levels = log.map((r) => r.level);
    // 「自分で組み合わせる」と段をまたいだ回は、どちらがやさしいか比べられないので、自己ベストに入れない
    const crossed = levels.includes(PICK) && levels.some((v) => v !== PICK);
    const key = recordKey(gen, { ...gs, ...easiest(log, laddersOf(gen)) }, { ...ms, bpm: lo });
    const n = log.length;
    const pts = tally.perfect * 3 + tally.great * 2 + tally.good;
    const acc = n ? Math.round((100 * pts) / (3 * n)) : 0;
    let isNew = false;
    if (completed && Number.isFinite(COUNT[ms.count].n) && n && !crossed) isNew = offerRecord(key, acc);
    if (completed && g.sound) sfx(tally.miss === 0 && n ? 'fanfare' : 'ok');
    const hits = log.filter((r) => r.grade !== 'miss');
    const mean = hits.length ? (hits.reduce((s, r) => s + r.dt, 0) / hits.length) * 1000 : 0;
    const tendency = !hits.length ? '' : Math.abs(mean) < 20 ? 'ずれはほとんどありません' : `平均で ${Math.round(Math.abs(mean))} ミリ秒${mean > 0 ? '遅め' : '早め'}です`;
    // 型ごとの結果
    const byCell = new Map();
    for (const r of log) {
      const b = byCell.get(r.cell) || { n: 0, ok: 0, dt: 0 };
      b.n++;
      if (r.grade !== 'miss') {
        b.ok++;
        b.dt += r.dt;
      }
      byCell.set(r.cell, b);
    }
    const rows = [...byCell.entries()].sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n);
    const table = rows.length
      ? h('div', { class: 'breakdown' },
        h('h3', {}, 'リズムの型ごと'),
        h('div', { class: 'table-scroll' }, h('table', { class: 'bd-table' },
          h('thead', {}, h('tr', {}, h('th', {}, '型'), h('th', {}, '正解'), h('th', {}, 'ずれ'))),
          h('tbody', {}, rows.map(([cell, b]) => h('tr', {},
            h('th', {}, gen.keyLabel(cell)),
            h('td', {}, rateCell(b.ok, b.n)),
            h('td', {}, b.ok ? `${b.dt / b.ok >= 0 ? '+' : ''}${Math.round((b.dt / b.ok) * 1000)}ms` : '—')))))))
      : null;
    const rec = getRecord(key);
    const full = completed && tally.miss === 0 && n > 0;
    resultScreen({
      root, L, pass: full,
      title: full ? 'ぜんぶ叩けました！' : completed ? (acc >= 90 ? 'よくできました' : '結果') : '途中までの結果',
      sub: [tempoText(lo, hi), spanText(levels, gen.live[0].options, gen.live[0].text), tendency].filter(Boolean).join('・'),
      badge: isNew ? '自己ベスト更新' : null,
      tiles: [
        ['正確さ', `${acc}%`, acc >= 90 ? 'ok' : ''],
        ['Perfect', `${tally.perfect}`, 'dim'],
        ['Great', `${tally.great}`, 'dim'],
        ['Good', `${tally.good}`, 'dim'],
        ['Miss', `${tally.miss}`, tally.miss ? 'ng' : 'dim'],
        ['空振り', `${extra}`, 'dim'],
      ],
      body: [note ? h('p', { class: 'notice' }, note) : null, table].filter(Boolean),
      primary: ['もう一度', () => run(newSeed())],
      secondary: [changed ? null : ['同じ問題で再挑戦', () => run(seed, weights)], ['設定を変える', setup]],
      foot: [h('span', {}, crossed ? '途中で「自分で組み合わせる」と段をまたいだので、自己ベストには入りません' : `自己ベスト: ${rec == null ? '—' : `${rec}%`}`), shareButton(game, gs, ms, changed ? null : seed)],
    });
  }
}

