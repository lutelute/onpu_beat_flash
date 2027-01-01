// リズムのカード：できなかった型を 1 枚ずつ、聴いて、続けて叩けるまでくり返す
// リズム練習の結果（その回で Miss のあった型）と、始める前の画面（これまでの苦手な型・いまの設定の型）から開く
// カード 1 枚 = 型 1 つ（1 拍。シンコペーションや 2拍3連のように 2 拍で 1 つの型は 2 拍）か、タイでつながった 2 つの型（2〜4 拍）
// 流れと判定は core/drillLoop.js
// 復習なので、成績・自己ベストには入れない
import { h, onControl, typingInField } from '../ui/dom.js';
import { BIG_DELAY, makeDrillLoop, startLag } from '../core/drillLoop.js';
import { cardDeck } from '../core/review.js';
import { makeTempo } from '../core/tempoMap.js';
import { globalSettings } from '../core/store.js';
import { cardOf } from '../generators/rhythmPattern.js';
import { audioReady, audioNow, clickAt, clapAt, outputDelay, stopAll, sfx } from '../render/audio.js';
import { COLOR } from '../render/staff.js';
import { renderRhythm } from '../render/rhythmScore.js';
import { runTools } from '../ui/runTools.js';
import { tapPads } from '../ui/tapPads.js';
import { tempoText } from '../ui/tempoDial.js';
import { phase, rateCell, resultScreen } from './common.js';
import { AHEAD, BPM, GRADE_COLOR, GRADE_LABEL } from './tapCommon.js';

const NEED = 3; // 合わせてこの回数できたら、クリア
const SLOW_AFTER = 3; // 続けてこの回数できなかったら、ゆっくりにするようすすめる

const scoreOf = (box, card) => renderRhythm(box, { beats: card.beats, measures: [card.notes], barline: card.barline }, 1, { card: true });

/**
 * @param o.root, o.life  画面とその寿命
 * @param o.sets   [{ id, label, ids: [カードの id（cardOf）] }]  カードの組。2 つ以上なら上で切り替えられる
 * @param o.ms     リズム練習の遊び方の設定（はじめのテンポ・パッド・タイミングの調整に使う。書き戻さない）
 * @param o.back   () => void  もとの画面へ
 * @param o.mean   リズム練習で測った、いつもの遅れの平均（秒。早いときは負。無ければ null）
 * @param o.known  前の回のカードで測った { lag, base }（続けて練習するとき）
 *   引く分 lag は、叩くたびに測り直し、カードを替えても引き継ぐ。保存はしない
 */
export async function rhythmCards({ root, life, sets, ms, back, mean = null, known = null }) {
  const L = life.child();
  phase('run');
  root.replaceChildren(h('p', { class: 'lead center' }, '準備しています…'));
  const sound = await audioReady();
  if (!L.alive) return;
  const clock = sound ? audioNow : () => performance.now() / 1000;
  const offset = ms.offset / 1000;
  // テンポ・お手本・自動で次へは、この練習のあいだだけのもの（ゆっくりにしても、リズム練習の設定と自己ベストは変わらない）
  let bpm = ms.bpm;
  let listen = true;
  let auto = false; // クリアしたら、次のカードへ自動で移るか（なしなら、同じカードを続ける）
  let set = sets[0];
  let deck = null;
  const decks = new Map(); // 組ごとの進み具合（切り替えて戻っても、できた印が残る）
  let card = null; // いまのカード（cardOf）
  let turns = 1; // 1 小節にくり返す回数
  let dots = []; // くり返しの丸
  let short = false; // 前の自分の番を、はじめだけ叩いてやめたか
  let view = null; // いまの譜面（renderRhythm）
  let live = null; // 動いているもの { kind, loop, tempo, cues, marks, shown }
  let waiting = 0; // 次のカードへ移るまでのタイマー
  let fails = 0;
  let tempos = null; // 叩いたテンポ [遅い, 速い]
  let used = 0; // 最後に叩き終えた小節の判定で引いた分（結果に出す）
  let measured = !!known; // 1 小節でも、叩き方から遅れを測れたか
  let { lag, base } = known ?? { lag: 0, base: 0 };
  let late = 0; // 全体に遅れている分（ミリ秒。知らせに出すだけで、判定には使わない）
  /** まだ測れていなければ、ブラウザの教える音の遅れから決め直す（音が鳴り始めてから値が出るブラウザもある） */
  const readDelay = () => {
    if (!measured) ({ lag, base } = startLag({ delay: sound ? outputDelay() : 0, offset, mean }));
  };

  const progress = h('div', { class: 'progress' });
  const strip = h('div', { class: 'rc-strip', role: 'group', 'aria-label': 'カードを選ぶ' });
  const name = h('div', { class: 'rc-name', 'aria-live': 'polite' });
  const status = h('div', { class: 'tap-status', 'aria-live': 'polite' });
  const score = h('div', { class: 'score tapscore' });
  const reps = h('div', { class: 'rc-reps', 'aria-hidden': 'true' });
  const note = h('span', { 'aria-live': 'polite' });
  const stars = h('span', { class: 'rc-stars', role: 'img' }, Array.from({ length: NEED }, () => h('i')));
  const row = h('div', { class: 'rc-row' }, note, stars);
  const count = h('div', { class: 'overlay' });
  const pop = h('div', { class: 'tap-pop', 'aria-live': 'polite' });
  const stage = h('div', { class: 'stage tapstage rc-stage' }, name, score, reps, status);
  const press = (fn) => (e) => {
    fn();
    if (e.detail) e.currentTarget.blur(); // 指で押したあとの Space を、叩くキーに戻す
  };
  const listenBtn = h('button', { type: 'button', class: 'btn rc-go', dataset: { go: 'listen' }, onclick: press(() => toggle('listen')) });
  const tapBtn = h('button', { type: 'button', class: 'btn primary rc-go', dataset: { go: 'tap' }, onclick: press(() => toggle('tap')) });
  const nextBtn = h('button', { type: 'button', class: 'btn rc-next', onclick: press(() => forward()) }, '次へ', h('kbd', {}, '→'));
  const tools = runTools({ L, items: [
    { id: 'listen', type: 'switch', label: 'お手本', get: () => listen, set: (v) => { listen = v; } },
    { id: 'auto', type: 'switch', label: '自動で次へ', get: () => auto, set: (v) => { auto = v; } },
    { id: 'bpm', type: 'dial', value: bpm, ...BPM, onChange: (v) => {
      bpm = v;
      live?.loop.setTempo(v, clock() + AHEAD);
    } },
  ] });
  const tabs = sets.length > 1
    ? h('div', { class: 'seg rc-sets', role: 'radiogroup', 'aria-label': 'カードの組' }, sets.map((s) =>
      h('button', { type: 'button', role: 'radio', dataset: { set: s.id }, onclick: press(() => { if (s !== set) useSet(s); }) }, `${s.label}（${s.ids.length}）`)))
    : null;
  root.replaceChildren(...[
    h('div', { class: 'runbar' }, progress, tools.el, h('button', { class: 'btn ghost small', onclick: () => finish() }, 'やめる', h('kbd', {}, 'Esc'))),
    h('div', { class: 'rc-top' }, tabs, strip),
    h('div', { class: 'stage-wrap' }, stage, count),
    pop,
    h('div', { class: 'rc-controls' }, row, listenBtn, tapBtn, nextBtn),
    tapPads({ L, pads: ms.pads, sound, now: () => clock() - offset, onTap: tap, enter: false }),
  ].filter(Boolean));

  const showPop = (text, color) => {
    pop.textContent = text;
    pop.style.color = color;
    pop.classList.remove('go');
    void pop.offsetWidth;
    pop.classList.add('go');
  };

  // ---------------- カード ----------------
  function useSet(s) {
    set = s;
    if (!decks.has(s)) decks.set(s, cardDeck(s.ids, NEED));
    deck = decks.get(s);
    for (const b of tabs?.children ?? []) {
      b.classList.toggle('on', b.dataset.set === s.id);
      b.setAttribute('aria-checked', String(b.dataset.set === s.id));
    }
    strip.replaceChildren(...s.ids.map((id, i) => {
      const c = cardOf(id);
      const b = h('button', { type: 'button', class: 'rc-mini', onclick: press(() => open(i)) });
      scoreOf(b, c);
      b.append(h('i', { 'aria-hidden': 'true' }, '✓'));
      return b;
    }));
    strip.hidden = s.ids.length < 2;
    open(deck.at);
  }
  function open(i) {
    stop();
    deck.go(i);
    card = cardOf(deck.current.id);
    fails = 0;
    name.textContent = card.label;
    view = scoreOf(score, card);
    turns = card.bar / card.beats;
    short = false;
    dots = turns > 1 ? Array.from({ length: turns }, (_, i) => h('i', { dataset: { n: i + 1 } })) : []; // 1 回だけのカードでは出さない（数えの数字の場所は残す）
    reps.replaceChildren(...(turns > 1 ? [h('span', {}, 'くり返し')] : []), ...dots);
    strip.children[i].scrollIntoView({ block: 'nearest', inline: 'center' });
    draw();
  }
  function step(n) {
    if (deck.cards.length > 1) open((deck.at + n + deck.cards.length) % deck.cards.length);
  }
  /** 「次へ」：クリアしたカードからは次のまだのカードへ（無ければ結果へ）。叩いている途中だったなら、数えから続けて始める */
  function forward() {
    if (!deck.current.done) return step(1);
    const going = waiting || live?.kind === 'tap';
    if (!goNext() || !going) return;
    start('tap');
    draw();
  }
  /** 下の文 */
  function noteText() {
    if (late) return `全体に約 ${late} ミリ秒遅れています。イヤホンなら「タイミングの調整」で直せます`;
    if (waiting) return 'クリア！';
    if (short) return `続けて ${turns} 回叩きます`; // 大きな文字はすぐ消えるので、次の番が終わるまでここにも出す
    if (deck.current.done) return 'クリア！ 続けても、次へ進んでもよい';
    return `合わせて${NEED}回できたらクリア`;
  }
  function draw() {
    const { cards, at, cleared, current } = deck;
    progress.textContent = `できた ${cleared} / ${cards.length}枚`;
    [...strip.children].forEach((b, i) => {
      b.classList.toggle('on', i === at);
      b.classList.toggle('done', cards[i].done);
      b.setAttribute('aria-label', `${cardOf(cards[i].id).label}${cards[i].done ? '（できた）' : ''}`);
      b.setAttribute('aria-pressed', String(i === at));
    });
    const text = noteText();
    if (note.textContent !== text) note.textContent = text;
    row.classList.toggle('late', late > 0);
    stars.setAttribute('aria-label', `${NEED}回のうち${Math.min(NEED, current.clean)}回できた`);
    [...stars.children].forEach((s, i) => s.classList.toggle('on', i < current.clean));
    nextBtn.disabled = cards.length < 2 && !current.done; // 1 枚だけでも、クリアしたら結果へ進める
    nextBtn.classList.toggle('primary', current.done);
    nextBtn.setAttribute('aria-label', current.done && cleared === cards.length ? '次へ（結果を見る）' : '次へ（次のカード）');
    listenBtn.replaceChildren(live?.kind === 'listen' ? '■ 止める' : '♪ 聴く');
    tapBtn.replaceChildren(live?.kind === 'tap' ? '■ 止める' : '叩く', h('kbd', {}, 'Enter'));
    listenBtn.setAttribute('aria-pressed', String(live?.kind === 'listen'));
    tapBtn.setAttribute('aria-pressed', String(live?.kind === 'tap'));
    if (!live) idle();
  }
  function idle() {
    status.replaceChildren(h('span', {}, '「聴く」で確かめて、'), h('span', {}, `「叩く」で${turns > 1 ? ` ${turns} 回続けて` : ''}練習`)); // 狭い画面では、この切れ目で折り返す
    status.className = 'tap-status idle';
    stage.classList.remove('you');
    count.className = 'overlay';
    if (view) view.playhead.style.opacity = 0;
    for (const n of view?.notes ?? []) n.el.style.color = '';
    for (const d of dots) d.className = '';
  }

  // ---------------- 聴く・叩く ----------------
  function stop() {
    L.clear(waiting);
    waiting = 0;
    if (!live) return;
    live = null;
    stopAll();
  }
  function toggle(kind) {
    const same = live?.kind === kind;
    stop();
    if (!same) start(kind);
    draw();
  }
  function start(kind) {
    const tempo = makeTempo(bpm, clock() + 0.25);
    readDelay();
    live = { kind, tempo, loop: makeDrillLoop({ card, kind, listen: () => listen, tempo, lag, base }), cues: [], marks: new Map(), shown: '' };
    const me = live;
    const frame = () => {
      if (!L.alive || live !== me) return;
      const now = clock();
      if (!measured && !me.loop.bars.some((b) => b.kind === 'you')) { // 数えやお手本の音で遅れが分かったら、はじめの番から引く
        readDelay();
        me.loop.restart({ lag, base });
      }
      me.cues.push(...me.loop.plan(Math.max(now, now - offset))); // 叩いた時刻が先へずれる設定でも、その小節が決まっているように
      while (me.cues.length && tempo.time(me.cues[0].b) < now + AHEAD) {
        const c = me.cues.shift();
        if (!sound) continue;
        if (c.type === 'clap') clapAt(tempo.time(c.b));
        else clickAt(tempo.time(c.b), c.accent);
      }
      const { missed, done } = me.loop.sweep(now - offset);
      if (done.length) [used, lag, measured] = [lag, me.loop.lag, measured || me.loop.measured];
      missed.forEach(judged);
      paint(me, now);
      for (const d of done) if (barDone(d)) return;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  function paint(me, now) {
    const { index, bar, inBar, rep, pos } = me.loop.at(now);
    const what = bar?.kind ?? (me.kind === 'tap' ? 'count' : 'demo');
    const text = what === 'count' ? '数えて…'
      : what === 'you' ? `あなたの番${turns > 1 ? `（${rep + 1} / ${turns} 回め）` : ''}`
        : me.kind === 'listen' ? 'お手本（合わせて叩いてもよい）'
          : inBar >= card.bar - 1 ? '次、あなたの番' : 'お手本';
    if (status.textContent !== text) status.textContent = text;
    status.className = `tap-status${what === 'you' || text.startsWith('次') ? ' you' : ''}`;
    stage.classList.toggle('you', what === 'you');
    const left = what === 'count' ? Math.min(card.bar, Math.ceil(card.bar - (index < 0 ? 0 : inBar))) : 0;
    count.textContent = left ? String(left) : '';
    count.className = left ? 'overlay show soft' : 'overlay';
    const on = what !== 'count' && index >= 0;
    view.playhead.style.opacity = on ? 1 : 0;
    if (!on) return;
    const p = view.at(pos);
    for (const [k, v] of Object.entries({ x1: p.x, x2: p.x, y1: p.y1, y2: p.y2 })) view.playhead.setAttribute(k, v);
    // くり返しが次へ移ったら、音符の色を塗り直す（早めに叩いて、もう判定した音は残す）
    const shown = `${index}:${rep}`;
    if (me.shown !== shown) {
      me.shown = shown;
      view.notes.forEach((n, i) => { n.el.style.color = me.marks.get(`${shown}:${i}`) ?? ''; });
    }
    dots.forEach((d, i) => {
      const r = bar.reps[i];
      d.className = `${i === rep ? 'now' : ''}${what !== 'you' ? '' : r.bad ? ' ng' : r.left ? '' : ' ok'}`;
    });
  }
  function tap(t) {
    if (live?.kind !== 'tap') return; // 止まっているとき・聴いているときは、自由に叩ける
    const r = live.loop.press(t);
    if (r?.extra) showPop('多い', COLOR.ng);
    else if (r) judged(r);
  }
  function judged({ note: { item }, grade, dt }) {
    const at = `${item.bar}:${item.rep}`;
    live.marks.set(`${at}:${item.i}`, GRADE_COLOR[grade]);
    if (live.shown === at) view.notes[item.i].el.style.color = GRADE_COLOR[grade];
    const timing = grade === 'great' || grade === 'good' ? (dt < 0 ? ' 早め' : ' 遅め') : '';
    showPop(GRADE_LABEL[grade] + timing, GRADE_COLOR[grade]);
  }
  /** 自分の番が 1 回終わった。次のカードへ移るために止めたら true */
  function barDone({ ok, late: by, stopped }) {
    short = stopped;
    const cleared = deck.answer(ok);
    if (by && outputDelay() < BIG_DELAY) late = by;
    else if (ok) late = 0; // 読めるように、遅れずにできるまで出しておく
    tempos = [Math.min(bpm, tempos?.[0] ?? bpm), Math.max(bpm, tempos?.[1] ?? bpm)];
    fails = ok || stopped || late ? 0 : fails + 1; // 回数の思いちがいや音の遅れには、テンポを下げるようすすめない
    const move = auto && ok && (cleared || deck.enough);
    if (cleared || move) {
      if (globalSettings().sound) sfx('ok');
      showPop('クリア！', COLOR.ok);
    } else if (ok) showPop(deck.current.done ? 'できた！' : `できた！ あと${NEED - deck.current.clean}回`, COLOR.ok);
    else if (stopped) showPop(`続けて ${turns} 回叩きます`, COLOR.warn);
    else showPop(fails >= SLOW_AFTER && bpm > BPM.min ? 'テンポを下げてみましょう' : 'もう一度', COLOR.warn);
    if (move) {
      stop();
      waiting = L.timeout(forward, 1100); // 次のカードは、数えから続けて始める（手を止めずに進めるように）
    }
    draw();
    return move;
  }
  /** まだのカードを開く。無ければ終わって false */
  function goNext() {
    if (!deck.next()) {
      finish();
      return false;
    }
    open(deck.at);
    return true;
  }

  // ---------------- 終わり ----------------
  function finish() {
    if (!L.alive) return;
    stop();
    stopAll();
    L.end();
    // いまの組をまだ叩いていなければ、前に叩いた組の結果を出す
    if (!deck.cards.some((c) => c.tries)) [set, deck] = [...decks].find(([, d]) => d.cards.some((c) => c.tries)) ?? [set, deck];
    const tried = deck.cards.filter((c) => c.tries);
    if (!tried.length) return back(); // 1 回も叩いていなければ、結果は出さない
    const rest = deck.cards.filter((c) => !c.done).map((c) => c.id);
    const pass = !rest.length;
    if (pass && globalSettings().sound) sfx('fanfare');
    const lagMs = Math.round(Math.abs(used) * 1000);
    const again = (label, ids) => [label, () => rhythmCards({ root, life, ms: { ...ms, bpm }, back, mean, known: measured ? { lag, base } : null, sets: [{ id: 'rest', label: 'のこり', ids }] })];
    resultScreen({
      root, L: life.child(), pass,
      title: pass ? 'ぜんぶクリア！' : 'カード練習の結果',
      sub: `${deck.cards.length}枚のうち ${deck.cleared}枚をクリア（合わせて${NEED}回できたらクリア）・${tempoText(...tempos)}`,
      tiles: [['クリア', `${deck.cleared}枚`, deck.cleared ? 'ok' : ''], ['あと', `${rest.length}枚`, rest.length ? '' : 'dim'], ['叩いた小節', `${tried.reduce((s, c) => s + c.tries, 0)}`, 'dim']],
      primary: pass ? ['もどる', back] : again(`残りの ${rest.length}枚を練習`, rest),
      secondary: pass ? [again('もう一度', set.ids)] : [['もどる', back]],
      body: [h('div', { class: 'breakdown' },
        h('h3', {}, 'カードごと'),
        h('div', { class: 'table-scroll' }, h('table', { class: 'bd-table' },
          h('thead', {}, h('tr', {}, h('th', {}, '型'), h('th', {}, 'できた小節'), h('th', {}, ''))),
          h('tbody', {}, tried.map((c) => h('tr', {},
            h('th', {}, cardOf(c.id).label), h('td', {}, rateCell(c.clean, c.tries)), h('td', {}, c.done ? 'クリア' : '—')))))))],
      foot: [
        h('span', {}, 'カードの練習は、成績・自己ベストには含めません。'),
        lagMs >= 20 ? h('span', {}, `いつもの${used > 0 ? '遅れ' : '早まり'} ${Math.round(lagMs / 10) * 10} ミリ秒を引いて判定しました`) : null,
      ].filter(Boolean),
    });
  }

  L.on(window, 'keydown', (e) => {
    if (typingInField(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') finish();
    else if (e.key === 'Enter' && !onControl(e)) {
      e.preventDefault();
      toggle('tap');
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.target.closest?.('[role="slider"]')) {
      e.preventDefault();
      if (e.key === 'ArrowRight') forward();
      else step(-1);
    }
  });
  L.on(document, 'visibilitychange', () => {
    if (!document.hidden) return;
    if (waiting) return void goNext(); // クリアしたすぐあとなら、次のカードを開いて待つ
    stop();
    draw();
  });
  // 自動テストから、叩く時刻を覗けるようにする（modes/battle.js と同じ）
  if (import.meta.env?.DEV || window.__ONPU_E2E__) window.__cards = { get live() { return live; }, get id() { return card.id; }, clock, offset };
  useSet(set);
}
