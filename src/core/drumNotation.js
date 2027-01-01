// 太鼓の譜面（音の拍）→ 楽譜の書き方（音価・休符・連符）。画面に触らない計算だけ。描くのは render/drumScore.js
//   型 cell のある拍は、リズム練習と同じ書き方。無い拍（読み込んだ MIDI など）は、十六分か 3連符の格子の近いほうに寄せて書く
//   寄せるのは書く場所だけ。判定の時刻（s）は変えない
import { BEAT, CELLS } from '../generators/rhythmPattern.js';

const CELL = Object.fromEntries(CELLS.map((c) => [c.id, c]));
/** 書ける長さ（1 拍 = 12）→ VexFlow の音価。大きい順 */
export const VALUES = [[48, 'w'], [36, 'hd'], [24, 'h'], [18, 'qd'], [12, 'q'], [9, '8d'], [6, '8'], [4.5, '16d'], [3, '16'], [1.5, '32'], [0.75, '64'], [0.375, '128']];
const NAME = new Map(VALUES);
/** 音価の名前。連符の中の音は、実際の長さの 1.5 倍で書く */
export const valueOf = ({ ticks, tuplet }) => NAME.get(tuplet ? ticks * 1.5 : ticks);

const EPS = 1e-6;
const tickOf = (n) => Math.round(n.b * BEAT);
const same = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < EPS);

/** 休みを、拍の区切りに沿って書ける長さに分ける */
function rests(from, to, tuplet) {
  const out = [];
  const units = tuplet ? [8, 4, 2] : [6, 3, 1.5, 0.75, 0.375];
  for (let p = from; p < to - EPS;) {
    const ticks = units.find((u) => p + u <= to + EPS && (Math.abs(p % u) < EPS || (tuplet && u === 8 && p % 4 === 0))) ?? units.at(-1);
    out.push({ ticks, rest: true });
    p += ticks;
  }
  return out;
}

/** 1 拍の中の場所 → 音と休符。長さは次の音まで（書けない長さは、書ける長さ ＋ 休符） */
function spell(slots, tuplet) {
  const out = rests(0, slots[0], tuplet);
  const can = tuplet ? [8, 4, 2] : [12, 9, 6, 4.5, 3, 1.5, 0.75, 0.375];
  slots.forEach((t, i) => {
    const to = slots[i + 1] ?? BEAT;
    const ticks = can.find((x) => x <= to - t + EPS) ?? can.at(-1);
    out.push({ ticks, k: i });
    out.push(...rests(t + ticks, to, tuplet));
  });
  return out;
}

/** 格子に寄せる。1 つの場所に 2 つは置かない（置けなければ null） */
function snap(offs, step) {
  const slots = offs.map((o) => Math.min(BEAT - step, Math.max(0, Math.round(o / step) * step)));
  return slots.every((t, i) => !i || t > slots[i - 1]) ? slots : null;
}
/** 細かすぎて寄せると重なるところ：順に、空いている場所へ */
function pack(offs) {
  for (const step of [1.5, 0.75, 0.375]) {
    const n = Math.round(BEAT / step);
    if (offs.length > n) continue;
    const slots = [];
    offs.forEach((o, i) => slots.push(Math.min(n - offs.length + i, Math.max(i ? slots[i - 1] + 1 : 0, Math.round(o / step)))));
    return slots.map((x) => x * step);
  }
  return null;
}
const miss = (offs, slots) => offs.reduce((s, o, i) => s + (o - slots[i]) ** 2, 0);

/** 1 拍ぶんの音 → { tuplet, items }。offs = 拍の頭からの場所（1 拍 = 12） */
function writeBeat(notes, offs) {
  const cell = CELL[notes[0].cell];
  if (cell && notes.every((n) => n.cell === cell.id)) {
    let p = 0;
    const at = [];
    for (const [ticks, rest] of cell.notes) { if (!rest) at.push(p); p += ticks; }
    if (p === BEAT && same(at, offs.map(Math.round))) {
      let k = 0;
      return { tuplet: cell.tuplet ?? 0, items: cell.notes.map(([ticks, rest]) => (rest ? { ticks, rest: true } : { ticks, k: k++ })) };
    }
  }
  const four = snap(offs, 3);
  const three = snap(offs, 4);
  if (four || three) {
    const tri = !four || (three && miss(offs, three) < miss(offs, four) - EPS);
    return { tuplet: tri ? 3 : 0, items: spell(tri ? three : four, tri) };
  }
  const six = snap(offs, 2);
  const eight = snap(offs, 1.5);
  if (six && (!eight || miss(offs, six) <= miss(offs, eight) + EPS)) return { tuplet: 6, items: spell(six, true) };
  const slots = eight ?? pack(offs);
  if (slots) return { tuplet: 0, items: spell(slots, false) };
  // 1 拍に 33 個より多い：書ききれない分は、いちばん近い玉に重ねる（音は抜かない）
  const items = spell(Array.from({ length: 32 }, (_, i) => i * 0.375), false);
  return { tuplet: 0, items: items.map((it) => ({ ...it, more: offs.map((o, k) => k).filter((k) => Math.min(31, Math.floor((k * 32) / offs.length)) === it.k) })) };
}

/**
 * 音の並び → 小節ごとの書き方
 * @param notes    譜面の音（時刻の順）。{ b: 拍, cell, kind, big, endB?: 連打の終わりの拍 } と、持ち主の好きなもの
 * @param measures [{ b: 小節の頭の拍, len: 拍の数 }]
 * @returns [{ b, len, meter: 拍子記号に書く拍, sig: 拍子が変わった（はじめも）, items: [{ at: 小節の頭からの場所, ticks, tuplet, group: 拍の番号, rest?, notes?: [もとの音], roll?, tied? }] }]
 *   ticks の合計は、いつも len × 12。notes は、ふつう 1 つ。tied = 連打の続き（前の音とつなぐ）
 */
export function notate(notes, measures) {
  // 音を拍に分ける。人が弾いた MIDI の、拍の頭より少し早い音は、次の拍の音として書く
  const beats = new Map();
  const end = measures.length ? measures.at(-1).b + measures.at(-1).len : 0;
  const rolls = [];
  for (const n of notes) {
    const g = Math.min(end - 1, Math.max(0, Math.floor(tickOf(n) / BEAT)));
    const row = beats.get(g) ?? [];
    row.push(n);
    beats.set(g, row);
    if (n.endB != null) rolls.push({ n, g });
  }
  // 連打は、始まりの拍から、次の音の拍か小節の終わりまで（拍きざみ）
  const held = new Map(); // 拍 → { n, len } か 'in'
  for (const { n, g } of rolls) {
    const bar = measures.findLast((m) => m.b <= g);
    let len = Math.min(bar.b + bar.len - g, Math.max(1, Math.floor(n.endB + 0.5 - g + 0.1)));
    for (let k = 1; k < len; k++) if (beats.has(g + k)) len = k;
    if (beats.get(g).length > 1) continue; // 同じ拍にほかの音がある（めったに無い）：ふつうの音として書く
    held.set(g, { n, len });
    for (let k = 1; k < len; k++) held.set(g + k, 'in');
  }
  let before = 0;
  return measures.map(({ b, len }) => {
    const items = [];
    const add = (k, list, tuplet) => {
      let at = k * BEAT;
      for (const it of list) {
        items.push({ at, tuplet, group: k, ...it });
        at += it.ticks;
      }
    };
    for (let k = 0; k < len; k++) {
      const g = b + k;
      const roll = held.get(g);
      if (roll === 'in') continue;
      if (roll) {
        let left = roll.len;
        for (let at = k; left > 0;) {
          const part = [4, 3, 2, 1].find((x) => x <= left);
          add(at, [{ ticks: part * BEAT, notes: [roll.n], roll: true, ...(at > k && { tied: true }) }], 0);
          at += part;
          left -= part;
        }
        continue;
      }
      const here = beats.get(g);
      if (here) {
        const w = writeBeat(here, here.map((n) => Math.max(0, n.b * BEAT - g * BEAT)));
        add(k, w.items.map(({ k: i, more, ...it }) => (it.rest ? it : { ...it, notes: more ? more.map((j) => here[j]) : [here[i]] })), w.tuplet);
        continue;
      }
      // 休みが続くところは、全休符・二分休符にまとめる
      let run = 1;
      while (k + run < len && !beats.has(g + run) && !held.has(g + run)) run++;
      const size = run >= 4 && k === 0 ? 4 : run >= 2 && k % 2 === 0 ? 2 : 1;
      add(k, [{ ticks: size * BEAT, rest: true }], 0);
      k += size - 1;
    }
    // はじめの短い小節（弱起）は、次の小節の拍子で書く
    const meter = b === measures[0].b && measures[1]?.len > len ? measures[1].len : len;
    const sig = meter !== before;
    before = meter;
    return { b, len, meter, sig, items };
  });
}

/** 1 小節に要る幅：玉どうしが min より近づかず、長い音は少し広く。beat = 四分音符 1 つぶんの、ほしい幅 */
export const itemWidth = (it, min, beat = 0) => Math.max(it.rest ? min * 0.75 : min, (Math.min(it.ticks, 24) / BEAT) * beat);
export const measureWidth = (m, min, beat) => m.items.reduce((s, it) => s + itemWidth(it, min, beat), 0);

/**
 * 1 段に並べる小節の数（1〜most）。段の幅は曲のあいだ同じなので、いちばん詰まる段で決める
 * @param o.width 段の幅、o.pad 小節ごとの余白、o.head 段の頭に要る幅、o.sig 拍子記号の幅、o.min 玉の間隔の下限、o.beat 四分音符のほしい幅
 */
export function barsPerRow(list, { width, pad, head = 0, sig = 0, min, beat, most = 4 }) {
  const need = list.map((m) => measureWidth(m, min, beat) + pad + (m.sig ? sig : 0));
  for (let n = Math.min(most, Math.max(1, list.length)); n > 1; n--) {
    let fits = true;
    for (let i = 0; i < need.length && fits; i += n) fits = need.slice(i, i + n).reduce((a, x) => a + x, head) <= width + EPS;
    if (fits) return n;
  }
  return 1;
}

/** 段の置き場：いまの段 cur から slots 段が見える。終わった段のところに、そのまた先の段を入れる → 置き場ごとの段の番号（無ければ -1） */
export const rowSlots = (cur, slots, total) => Array.from({ length: slots }, (_, i) => {
  const r = cur + ((i - (cur % slots) + slots) % slots);
  return r < total ? r : -1;
});
