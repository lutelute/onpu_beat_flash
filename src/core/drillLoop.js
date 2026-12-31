// リズムのカードの流れと判定（画面にも音にも触らない。時刻を渡して使う）
//   型 1 つを 4 拍の小節いっぱいにくり返し、止めるまで小節をつないでいく
//     聴く … お手本 → お手本 → …
//     叩く … 数え → お手本 → あなたの番 → お手本 → …（お手本なしなら、数え → あなたの番 → あなたの番 → …）
//   次の小節を何にするかは 1 拍前に決めるので、お手本のあり・なしは途中で変えられる
import { makeRhythmEngine, windowsFor, WINDOWS } from './rhythmEngine.js';

/** 1 小節の拍 */
export const BAR = 4;

/**
 * @param o.card    cardOf の戻り値（generators/rhythmPattern.js）
 * @param o.kind    'listen' | 'tap'
 * @param o.listen  () => お手本をはさむか（kind が 'tap' のとき）
 * @param o.tempo   core/tempoMap.js の時計。0 拍め = 1 小節めの頭
 */
export function makeDrillLoop({ card, kind, listen = () => true, tempo }) {
  const eng = makeRhythmEngine({ windows: WINDOWS });
  const bars = []; // { kind: 'count' | 'demo' | 'you', reps: [{ left: まだの音の数, bad: Miss か空振りがあったか }], closed }
  const turns = BAR / card.beats; // 1 小節に型が入る数

  // カードは成績に入れないので、連符でない型も、となりの音までの間隔で判定の幅を狭める
  const place = (n) => {
    n.t = tempo.time(n.beat);
    n.windows = windowsFor((n.item.gap * 60) / tempo.bpmAt(n.beat));
  };
  const nextKind = () => {
    if (kind === 'listen') return 'demo';
    if (!bars.length) return 'count';
    return bars.at(-1).kind !== 'demo' && listen() ? 'demo' : 'you';
  };
  const barAt = (t) => bars[Math.floor(tempo.beat(t) / BAR)];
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
        bars.push({ kind: what, closed: false, reps: Array.from({ length: turns }, () => ({ left: what === 'you' ? card.onsets.length : 0, bad: false })) });
        for (let b = 0; b < BAR; b++) cues.push({ b: i * BAR + b, type: 'click', accent: b === 0 });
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
      const bar = barAt(t);
      if (bar?.kind !== 'you') {
        // 番の前に叩いてよいのは、1 つめの音の少し早めだけ（お手本に合わせて叩いた音を、1 つめに数えない）
        const first = eng.notes.find((n) => !n.judged);
        if (!first || first.t - t > Math.min(first.windows.good, (first.item.gap * 30) / tempo.bpmAt(first.beat))) return null;
      }
      const r = eng.press('tap', t);
      if (r) return judged(r);
      if (bar?.kind !== 'you') return null;
      bar.reps[Math.floor((tempo.beat(t) % BAR) / card.beats)].bad = true;
      return { extra: true };
    },
    /** 通り過ぎた音を Miss にし、終わった自分の番をまとめる → { missed: [判定…], done: [{ ok }…] } */
    sweep(t) {
      const missed = eng.sweep(t).map(judged);
      const done = [];
      bars.forEach((bar, i) => {
        if (bar.kind !== 'you' || bar.closed || tempo.beat(t) < (i + 1) * BAR || bar.reps.some((r) => r.left)) return;
        bar.closed = true;
        eng.drop((n) => n.item.bar === i);
        done.push({ ok: !bar.reps.some((r) => r.bad) });
      });
      return { missed, done };
    },
    /** テンポを変える。まだの音の時刻と判定の幅を決め直す */
    setTempo(bpm, at) {
      tempo.set(bpm, at);
      for (const n of eng.notes) if (!n.judged) place(n);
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
