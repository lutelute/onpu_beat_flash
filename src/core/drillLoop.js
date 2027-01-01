// リズムのカードの流れと判定（画面にも音にも触らない。時刻を渡して使う）
//   カードを 1 小節（4 拍。3 拍のカードは 3 拍）いっぱいにくり返し、止めるまで小節をつないでいく
//     聴く … お手本 → お手本 → …
//     叩く … 数え → お手本 → あなたの番 → お手本 → …（お手本なしなら、数え → あなたの番 → あなたの番 → …）
//   次の小節を何にするかは 1 拍前に決めるので、お手本のあり・なしは途中で変えられる
//   小節をまたぐタイのカードは、譜面の小節線の前から入る。クリックの強い音は、小節の頭でなく小節線のすぐあとの拍に置く
//   画面やイヤホンのせいで、いつも同じだけ遅れる（早まる）分 lag は、叩いた時刻から引いて判定する。
//   自分の番が終わるたびに、その小節の叩き方から測り直す（音の数だけ叩けた小節だけ）
//   上限は、機器の遅れとして分かっている値 base から数える（上限を広げると、裏拍を表で叩いても「早いだけ」と取り違える）
import { makeRhythmEngine, windowsFor, WINDOWS } from './rhythmEngine.js';

const LAG_MAX = 0.12; // 引く分の上限（秒。base から）
const LAG_SEEN = 0.15; // 測ったずれが base からこれより大きければ、機器の遅れでなく叩きまちがい
const LAG_SPLIT = 0.08; // まん中の 2 つがこれより離れていれば、測らない
/** ブラウザの教える音の遅れがこれ以上なら、イヤホンなどの大きな遅れと分かっている（秒） */
export const BIG_DELAY = 0.1;
const LATE = { min: 0.15, max: 0.35, spread: 0.06, join: 0.1, apart: 0.06 }; // 「全体に遅れている」とみなすずれ・ばらつき・小節をまたいだ音をつなぐ幅・ほかの音からの離れ（秒）
/** 引く分を、上限の中に収める */
export const clampLag = (s, base = 0) => Math.min(base + LAG_MAX, Math.max(base - LAG_MAX, s));
/**
 * はじめに引く分 { lag, base }（秒）
 * @param o.delay   ブラウザの教える音の遅れ（render/audio.js の outputDelay）
 * @param o.offset  「タイミングの調整」（叩いた時刻から、もう引いてある分）
 * @param o.mean    リズム練習で測ったずれの平均（無ければ null）。遅れが大きいときは、判定の幅で切られていて当てにならないので使わない
 */
export function startLag({ delay, offset = 0, mean = null }) {
  const big = delay >= BIG_DELAY;
  // ブラウザが大きな遅れを教えないのに調整してあれば、その調整は手で合わせたもの。打ち消さない
  const base = big || !offset ? delay - offset : 0;
  return { base, lag: big || mean == null ? base : clampLag(mean, base) };
}
/** まん中の 2 つ（奇数なら同じもの 2 つ） */
const middle = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return [s[(s.length - 1) >> 1], s[s.length >> 1]];
};
const median = (xs) => middle(xs).reduce((a, b) => a + b) / 2;

/**
 * @param o.card    cardOf の戻り値（generators/rhythmPattern.js）
 * @param o.kind    'listen' | 'tap'
 * @param o.listen  () => お手本をはさむか（kind が 'tap' のとき）
 * @param o.tempo   core/tempoMap.js の時計。0 拍め = 1 小節めの頭
 * @param o.lag     はじめに引く分（秒。遅いほうが正）
 * @param o.base    引く分の上限を数える元（秒）。lag を前のカードから引き継いでも、これは替えない
 */
export function makeDrillLoop({ card, kind, listen = () => true, tempo, lag = 0, base = 0 }) {
  let measured = false; // この流れの中で、lag を測れたか
  // { kind: 'count' | 'demo' | 'you', reps: [{ left: まだの音の数, bad: Miss か空振りがあったか, taps: 叩いた数 }], eng: その小節の判定（自分の番だけ）,
  //   taps: [叩いた時刻（lag を引く前）], heard: [同じ。全体の遅れに気づくためだけに、小節の終わりからはみ出した音もこの小節に入れる], closed }
  // 判定は小節ごとに分ける（1 音多く叩いた回の終わりの音が、次の回の 1 つめに数えられないように）
  const bars = [];
  const BAR = card.bar; // 1 小節の拍
  const turns = BAR / card.beats; // 1 小節にカードが入る数
  // 小節の「できた」に要る回数。4 回入るカードは 1 回まで外してよい（手のばらつきで 1 音外しただけで、やり直しにしない。毎回同じ所をまちがえれば 4 回とも外れる）
  const enough = turns === 4 ? 3 : turns;
  const strong = (b) => (card.barline ? b % card.beats === card.barline : b === 0); // 小節の中の b 拍めは強いクリックか

  // カードは成績に入れないので、連符でない型も、となりの音までの間隔で判定の幅を狭める
  const windowsAt = (beat, gap) => windowsFor((gap * 60) / tempo.bpmAt(beat));
  const place = (n) => {
    n.t = tempo.time(n.beat);
    n.windows = windowsAt(n.beat, n.item.gap);
  };
  const waiting = (bar) => (bar?.eng?.notes ?? []).filter((n) => !n.judged);
  /** いちばん近い、まだの音までの秒 */
  const distance = (bar, t) => Math.min(Infinity, ...waiting(bar).map((n) => Math.abs(n.t - t)));
  /** i 番めの小節の前の時刻 t が、その 1 つめの音の少し早めか（となりの音までの半分より近い） */
  const early = (i, t) => {
    const [o] = card.onsets;
    const beat = i * BAR + o.beat;
    return tempo.time(beat) - t < Math.min(windowsAt(beat, o.gap).good, (o.gap * 30) / tempo.bpmAt(beat));
  };
  const nextKind = () => {
    if (kind === 'listen') return 'demo';
    if (!bars.length) return 'count';
    return bars.at(-1).kind !== 'demo' && listen() ? 'demo' : 'you';
  };
  const judged = (r) => {
    const { bar, rep } = r.note.item;
    const one = bars[bar].reps[rep];
    one.left--;
    if (r.grade === 'miss') one.bad = true;
    return r;
  };
  /** 叩いて判定が出た */
  const tapped = (r) => {
    bars[r.note.item.bar].reps[r.note.item.rep].taps++;
    return judged(r);
  };
  /** 1 回め（4 回のカードは 2 回めまででも）を正しく叩いて、残りを 1 つも叩かなかったか（1 回だけ叩くものと思っている） */
  const stopped = ({ reps }) => {
    const n = reps.findIndex((r) => !r.taps);
    return n >= 1 && n <= 2 && reps.every((r, i) => (i < n ? !r.bad : !r.taps));
  };
  /** 叩いた時刻 − 音の時刻 */
  const offBy = (bar, tap, k) => tap - tempo.time(bar.eng.notes[k].beat);
  /**
   * 自分の番の終わりぎわに叩いた音は、次の小節への早めか、遅れて叩いた終わりの音か（lag を測るときだけの区別。判定には使わない）
   * その音でちょうど数がそろい、どの音も同じくらいずれていれば、終わりの音とみなす
   */
  const lastOne = (bar, raw) => {
    if (bar?.kind !== 'you' || !bar.taps.length || bar.taps.length !== bar.eng.notes.length - 1) return false;
    const off = [...bar.taps, raw].map((tap, k) => offBy(bar, tap, k));
    const m = median(off);
    const half = (card.onsets.at(-1).gap * 30) / tempo.bpmAt(bar.eng.notes.at(-1).beat); // となりの音までの半分
    return off.every((d) => Math.abs(d - m) < half);
  };
  /** 終わった小節から lag を測り直す。近い音とでなく順に組にする（遅れが大きいと、となりの音と取り違えるため） */
  const measure = (bar) => {
    if (bar.taps.length !== bar.eng.notes.length) return;
    const off = bar.taps.map((tap, k) => offBy(bar, tap, k));
    // まん中の 2 つが離れていれば、ずれは 2 つの山に分かれている（組が 1 つずれたなど）。その間の値は、いつものずれではない
    const [a, b] = middle(off);
    if (b - a > LAG_SPLIT) return;
    const m = median(off);
    if (Math.abs(m - base) > LAG_SEEN) return;
    lag = clampLag(m, base);
    measured = true;
  };
  /** 叩いた音を heard に入れる。前の番の音が足りず、そこまでと同じくらい遅れているなら、前の番の続き */
  const hear = (raw) => {
    const i = Math.floor(tempo.beat(raw) / BAR);
    const before = bars[i - 1];
    const k = before?.heard.length;
    if (before?.kind === 'you' && k && k < before.eng.notes.length) {
      const off = offBy(before, raw, k);
      if (off <= LATE.max + LATE.join && Math.abs(off - median(before.heard.map((tap, j) => offBy(before, tap, j)))) <= LATE.join) return void before.heard.push(raw);
    }
    if (bars[i]?.kind === 'you') bars[i].heard.push(raw);
  };
  /** 数は合っていて、どの音も同じくらい遅れていれば、その遅れ（秒）。ほかは 0 */
  const lateBy = (bar) => {
    if (!bar || bar.heard.length !== bar.eng.notes.length) return 0;
    // ほとんどの音が、どれかの音の時刻に合っている：1 つめを飛ばして、あとは時刻どおりに叩いた人と見分けられない
    const beats = bars.flatMap((b, i) => (Math.abs(i - bars.indexOf(bar)) < 2 ? card.onsets.flatMap((o) => Array.from({ length: turns }, (_, rep) => tempo.time(i * BAR + rep * card.beats + o.beat))) : []));
    if (median(bar.heard.map((tap) => Math.min(...beats.map((t) => Math.abs(tap - t))))) < LATE.apart) return 0;
    const off = bar.heard.map((tap, k) => offBy(bar, tap, k));
    const mean = off.reduce((a, b) => a + b) / off.length;
    const spread = Math.sqrt(off.reduce((s, d) => s + (d - mean) ** 2, 0) / off.length);
    const m = median(off);
    return spread <= LATE.spread && m >= LATE.min && m <= LATE.max ? m : 0;
  };
  /** 全体に遅れた番が 2 回続いていれば、その遅れ（10 ミリ秒単位のミリ秒）。終わりの音がまだの小節もあるので、1 つ前の組も見る */
  const allLate = () => {
    const mine = bars.filter((b) => b.kind === 'you' && b.closed).reverse();
    for (const [a, b] of [[0, 1], [1, 2]].map((p) => p.map((i) => lateBy(mine[i])))) if (a && b) return Math.round((a + b) * 50) * 10;
    return 0;
  };

  return {
    bars,
    turns,
    /** いま引いている分（秒） */
    get lag() { return lag; },
    /** 叩き方から lag を測れたか */
    get measured() { return measured; },
    /** はじめに引く分を決め直す（音が鳴り始めてから遅れの分かるブラウザのため）。自分の番が決まったあとは変えない */
    restart(from) {
      if (!bars.some((b) => b.kind === 'you')) ({ lag, base } = from);
    },
    /** いまの時刻まで（1 拍先まで）の小節を決める。戻り値は、新しく鳴らすもの [{ b: 拍, type: 'click' | 'clap', accent }]（拍の順） */
    plan(t) {
      const cues = [];
      while (bars.length * BAR <= tempo.beat(t) + 1) {
        const i = bars.length;
        const what = nextKind();
        const eng = what === 'you' ? makeRhythmEngine({ windows: WINDOWS }) : null;
        bars.push({ kind: what, closed: false, eng, taps: [], heard: [], reps: Array.from({ length: turns }, () => ({ left: what === 'you' ? card.onsets.length : 0, bad: false, taps: 0 })) });
        for (let b = 0; b < BAR; b++) cues.push({ b: i * BAR + b, type: 'click', accent: strong(b) });
        if (what === 'count') continue;
        for (let rep = 0; rep < turns; rep++) {
          card.onsets.forEach((o, k) => {
            const b = i * BAR + rep * card.beats + o.beat;
            if (what === 'demo') cues.push({ b, type: 'clap' });
            else {
              const n = eng.add({ answer: 'tap', bar: i, rep, i: k, gap: o.gap }, 0);
              n.beat = b;
              place(n);
            }
          });
        }
      }
      return cues.sort((a, b) => a.b - b.b);
    },
    /** raw 秒に叩いた → 判定 { note, grade, dt }、空振りなら { extra: true }、自分の番でなければ null */
    press(raw) {
      hear(raw);
      const t = raw - lag;
      const i = Math.floor(tempo.beat(t) / BAR);
      const [before, bar, next] = [bars[i - 1], bars[i], bars[i + 1]];
      // 小節の変わりめの前に次の番の音と数えるのは、1 つめの音の少し早めだけ（お手本に合わせて叩いた音を、1 つめに数えない）
      const soon = early(i + 1, t);
      if (soon && next?.kind === 'you' && !next.eng.notes[0].judged) {
        (lastOne(bar, raw) ? bar : next).taps.push(raw);
        return tapped(next.eng.press('tap', t));
      }
      // 小節の変わりめのすぐあとは、前の番の終わりの音の遅めかもしれない
      const mine = distance(before, t) < distance(bar, t) ? before : bar;
      const r = mine?.eng?.press('tap', t);
      if (r) {
        mine.taps.push(raw);
        return tapped(r);
      }
      if (bar?.kind !== 'you') return null;
      if (soon && next?.kind === 'demo') { // 次のお手本に合わせて、少し早めに叩いた
        if (lastOne(bar, raw)) bar.taps.push(raw);
        return null;
      }
      bar.taps.push(raw);
      const rep = bar.reps[Math.floor((tempo.beat(t) % BAR) / card.beats)];
      rep.bad = true;
      rep.taps++;
      return { extra: true };
    },
    /** 通り過ぎた音を Miss にし、終わった自分の番をまとめる → { missed: [判定…], done: [{ ok, late: 全体に遅れている分（ミリ秒。無ければ 0）, stopped: はじめだけ叩いてやめたか }…] } */
    sweep(raw) {
      const t = raw - lag; // ここで lag を測り直しても、この回の残りは前の lag のまま
      const missed = [];
      const done = [];
      bars.forEach((bar, i) => {
        if (bar.kind !== 'you' || bar.closed) return;
        missed.push(...bar.eng.sweep(t).map(judged));
        if (tempo.beat(t) < (i + 1) * BAR || bar.reps.some((r) => r.left)) return;
        bar.closed = true;
        measure(bar);
        done.push({ ok: bar.reps.filter((r) => !r.bad).length >= enough, late: allLate(), stopped: stopped(bar) });
      });
      return { missed, done };
    },
    /** テンポを変える。まだの音の時刻と判定の幅を決め直す */
    setTempo(bpm, at) {
      tempo.set(bpm, at);
      for (const n of bars.flatMap(waiting)) place(n);
    },
    /** いまの場所：{ index: 小節の番号, bar, inBar: 小節の中の拍, rep: 何回めのくり返し, pos: 型の中の拍 } */
    at(t) {
      const beat = tempo.beat(t);
      const index = Math.floor(beat / BAR);
      const inBar = beat - index * BAR;
      const rep = Math.floor(inBar / card.beats);
      return { index, bar: bars[index], inBar, rep, pos: inBar - rep * card.beats };
    },
  };
}
