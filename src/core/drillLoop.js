// リズムのカードの流れと判定（画面にも音にも触らない。時刻を渡して使う）
//   カードを 1 小節（4 拍。3 拍のカードは 3 拍）いっぱいにくり返し、止めるまで小節をつないでいく
//     聴く … お手本 → お手本 → …
//     叩く … 数え → お手本 → あなたの番 → お手本 → …（お手本なしなら、数え → あなたの番 → あなたの番 → …）
//   次の小節を何にするかは 1 拍前に決めるので、お手本のあり・なしは途中で変えられる
//   小節をまたぐタイのカードは、譜面の小節線の前から入る。クリックの強い音は、小節の頭でなく小節線のすぐあとの拍に置く
import { makeRhythmEngine, windowsFor, WINDOWS } from './rhythmEngine.js';

/**
 * @param o.card    cardOf の戻り値（generators/rhythmPattern.js）
 * @param o.kind    'listen' | 'tap'
 * @param o.listen  () => お手本をはさむか（kind が 'tap' のとき）
 * @param o.tempo   core/tempoMap.js の時計。0 拍め = 1 小節めの頭
 */
export function makeDrillLoop({ card, kind, listen = () => true, tempo }) {
  // { kind: 'count' | 'demo' | 'you', reps: [{ left: まだの音の数, bad: Miss か空振りがあったか }], eng: その小節の判定（自分の番だけ）, closed }
  // 判定は小節ごとに分ける（1 音多く叩いた回の終わりの音が、次の回の 1 つめに数えられないように）
  const bars = [];
  const BAR = card.bar; // 1 小節の拍
  const turns = BAR / card.beats; // 1 小節にカードが入る数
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

  return {
    bars,
    turns,
    /** いまの時刻まで（1 拍先まで）の小節を決める。戻り値は、新しく鳴らすもの [{ b: 拍, type: 'click' | 'clap', accent }]（拍の順） */
    plan(t) {
      const cues = [];
      while (bars.length * BAR <= tempo.beat(t) + 1) {
        const i = bars.length;
        const what = nextKind();
        const eng = what === 'you' ? makeRhythmEngine({ windows: WINDOWS }) : null;
        bars.push({ kind: what, closed: false, eng, reps: Array.from({ length: turns }, () => ({ left: what === 'you' ? card.onsets.length : 0, bad: false })) });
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
    /** t 秒に叩いた → 判定 { note, grade, dt }、空振りなら { extra: true }、自分の番でなければ null */
    press(t) {
      const i = Math.floor(tempo.beat(t) / BAR);
      const [before, bar, next] = [bars[i - 1], bars[i], bars[i + 1]];
      // 小節の変わりめの前に次の番の音と数えるのは、1 つめの音の少し早めだけ（お手本に合わせて叩いた音を、1 つめに数えない）
      const soon = early(i + 1, t);
      if (soon && next?.kind === 'you' && !next.eng.notes[0].judged) return judged(next.eng.press('tap', t));
      // 小節の変わりめのすぐあとは、前の番の終わりの音の遅めかもしれない
      const mine = distance(before, t) < distance(bar, t) ? before : bar;
      const r = mine?.eng?.press('tap', t);
      if (r) return judged(r);
      if (bar?.kind !== 'you') return null;
      if (soon && next?.kind === 'demo') return null; // 次のお手本に合わせて、少し早めに叩いた
      bar.reps[Math.floor((tempo.beat(t) % BAR) / card.beats)].bad = true;
      return { extra: true };
    },
    /** 通り過ぎた音を Miss にし、終わった自分の番をまとめる → { missed: [判定…], done: [{ ok }…] } */
    sweep(t) {
      const missed = [];
      const done = [];
      bars.forEach((bar, i) => {
        if (bar.kind !== 'you' || bar.closed) return;
        missed.push(...bar.eng.sweep(t).map(judged));
        if (tempo.beat(t) < (i + 1) * BAR || bar.reps.some((r) => r.left)) return;
        bar.closed = true;
        done.push({ ok: !bar.reps.some((r) => r.bad) });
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
