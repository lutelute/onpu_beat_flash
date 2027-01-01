// 太鼓の判定・点・ゲージ（画面にも音にも触らない。時刻を渡して使う）
//   ふつうの音は rhythmEngine で 1 つずつ判定する（ちがう面を叩いたら Miss）
//   連打は、始まりから終わりまで何回叩いてもよい。判定しない
//   大きい音は 1 回で当たり。もう片方の手で同じ面をほぼ同時に叩くと、点が増える
import { makeRhythmEngine, windowsFor, WINDOWS } from './rhythmEngine.js';
import { DRUM_LEVELS } from './drumChart.js';

const BOTH = 0.06; // 大きい音の 2 打めを、同時とみなす幅（秒）
const ROLL_EARLY = 0.08; // 連打の始まりより、これだけ早くても数える（秒）
const BASE = { perfect: 1000, great: 700, good: 400, miss: 0 };
const ROLL_POINT = 100;
// ゲージ：ぜんぶ Perfect なら 8 割のところで満タンになる
const FILL = { perfect: 1, great: 0.9, good: 0.5 };
const DROP = { easy: 0.6, normal: 1.2, hard: 1.2, expert: 1.2 };
const FULL_AT = 0.8;

/**
 * @param o.notes drumChart の notes
 * @param o.time  曲の秒 s → 時計の秒（流れる速さを変えたら retime を呼ぶ）
 * @param o.level DRUM_LEVELS の id
 */
export function makeDrumGame({ notes, time, level = 'normal' }) {
  const eng = makeRhythmEngine({ windows: WINDOWS });
  let rolls = [];
  let singles = []; // 判定する音（譜面の順）
  let drop = DROP[level];
  let clear = DRUM_LEVELS[level].clear;
  let points = 0;
  let gauge = 0;
  let rollHits = 0;
  let both = 0;
  let wait = null; // 大きい音に当たったあと、2 打めを待っているあいだ { kind, t, pts }

  const place = (n) => {
    n.t = time(n.item.s);
    n.windows = windowsFor(Math.abs(time(n.item.s + n.item.gap) - time(n.item.s)));
  };
  const load = (list) => {
    const hit = list.filter((n) => n.end == null);
    hit.forEach((n, i) => {
      const gap = Math.min(hit[i - 1] ? n.s - hit[i - 1].s : 9, hit[i + 1] ? hit[i + 1].s - n.s : 9);
      const e = eng.add({ ...n, answer: n.kind, gap }, 0);
      place(e);
      singles.push(e);
    });
    rolls.push(...list.filter((n) => n.end != null).map((item) => ({ item, hits: 0 })));
  };
  load(notes);

  const after = (r) => {
    const { item } = r.note;
    const step = 100 / (FULL_AT * Math.max(1, singles.length));
    if (r.grade === 'miss') gauge = Math.max(0, gauge - drop * step);
    else {
      gauge = Math.min(100, gauge + FILL[r.grade] * step);
      const { streak } = eng.score();
      r.points = Math.round((BASE[r.grade] * (item.big ? 1.5 : 1) * (10 + Math.min(10, Math.floor(streak / 10)))) / 10);
      points += r.points;
    }
    return r;
  };

  return {
    eng,
    get singles() { return singles; },
    get rolls() { return rolls; },
    /**
     * t 秒に kind（'don' | 'ka'）の面を叩いた
     * → 判定 { note, grade, dt, points }、連打 { roll }、大きい音の 2 打め { both: true }、空振り null
     */
    press(kind, t) {
      if (wait && wait.kind === kind && t - wait.t <= BOTH) {
        points += wait.pts;
        both++;
        wait = null;
        return { both: true };
      }
      wait = null;
      const roll = rolls.find((r) => t >= (r.from == null ? time(r.item.s) - ROLL_EARLY : time(r.from)) && t <= time(r.item.end));
      if (roll) {
        roll.hits++;
        rollHits++;
        points += ROLL_POINT;
        return { roll };
      }
      const r = eng.press(kind, t);
      if (!r) return null;
      after(r);
      if (r.grade !== 'miss' && r.note.item.big) wait = { kind, t, pts: Math.round(r.points / 3) }; // 1.5 倍 → 2 倍
      return r;
    },
    /** 通り過ぎた音を Miss にする → [判定…] */
    sweep: (t) => eng.sweep(t).map(after),
    /** 流れる速さを変えた：まだの音の時刻と判定の幅を決め直す */
    retime() {
      for (const n of singles) if (!n.judged) place(n);
    },
    /**
     * 一時停止のあと、少し前から流し直す（時計を置き直してから呼ぶ）。s = 止めるまでに判定した、曲の秒
     * 判定の済んだ音には old を付ける（もう見せない）。まだの音は、止めたところの少し前のものも、これから判定する
     * 連打は、止めたところ（from）から先だけを数える（くり返し止めても、同じところの点は増えない）
     */
    rewind(s) {
      wait = null;
      for (const n of singles) if (n.judged) n.old = true; else place(n);
      for (const r of rolls) if (r.item.s < s) r.from = Math.max(r.from ?? s, s);
    },
    /** 難しさを変えた：曲の from 秒よりあとの、まだの音を、新しい譜面の音に入れ替える。ゲージはそのまま */
    swap(next, from, nextLevel) {
      const stay = (s) => s < from;
      eng.drop((n) => !n.judged && !stay(n.item.s));
      singles = singles.filter((n) => n.judged || stay(n.item.s));
      rolls = rolls.filter((r) => stay(r.item.s));
      load(next.filter((n) => !stay(n.s)));
      drop = DROP[nextLevel];
      clear = DRUM_LEVELS[nextLevel].clear;
    },
    score: () => ({ ...eng.score(), points, gauge, clear, cleared: gauge >= clear, rollHits, both, total: singles.length }),
  };
}
