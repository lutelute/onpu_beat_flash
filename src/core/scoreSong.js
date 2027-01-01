// 全パートの曲（public/scores/<曲の id>.json。形は scripts/make-scores.py）→ 太鼓ビートの「曲」の形。画面にも音にも通信にも触らない
//
// もとの時刻は 1 拍（4 分音符）= 48。太鼓の譜面（drumChart.js）は「小節の線が、ちょうど拍の上にある」ことを頼りにしているので、
// 曲ごとの拍の単位（how.beat）で拍に直し、半端な小節は、その小節の最後の拍だけを短く（長く）数える。
// 拍の長さが変わるぶんはテンポの並びで打ち消すので、どの音も、もとの秒からずれない
//
// 曲に足すもの： score = { notes: [{ inst, b, d, m, v: 0〜1, main }], hits: [{ b, inst, hit, v }], fade, from, gain, solo }、pace = いちばん長く続く速さ、full = 'all' | 'piano' | 'organ'
import { RANGE } from './arrangeKit.js';

export const TICK = 48;
const EPS = 1e-9;
/** 録音の高さから大きく外れる音は、オクターブを寄せる（4 半音低い・6 半音高いところまでは、そのまま鳴らす） */
const fold = (m, [lo, hi]) => (m < lo - 4 ? m + 12 : m > hi + 6 ? m - 12 : m);

/** [前からの差, 長さ, 高さ, 強さ, …] を 1 音ずつ */
function* unpack(list) {
  let p = 0;
  for (let i = 0; i < list.length; i += 4) {
    p += list[i];
    yield [p, list[i + 1], list[i + 2], list[i + 3]];
  }
}

/** いちばん多い小節の長さ */
function usual(barAt) {
  const count = new Map();
  for (let i = 1; i < barAt.length; i++) count.set(barAt[i] - barAt[i - 1], (count.get(barAt[i] - barAt[i - 1]) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0][0];
}

/** 弱起の書いていなかった曲：はじめの小節の長さ first（と、短い小節 short = { 何番め: 長さ }）から、小節の線を引き直す */
function redraw(barAt, { first, short = {} }) {
  const len = usual(barAt);
  const end = barAt.at(-1);
  const out = [0, first];
  for (let i = 0; out.at(-1) + (short[i] ?? len) <= end; i++) out.push(out.at(-1) + (short[i] ?? len));
  if (out.at(-1) < end) out.push(end);
  return out;
}

/** 小節の並び → [{ t: 頭の時刻, b: 頭の拍, n: 拍の数, last: 最後の拍の長さ }] と、頭に足す休み */
function barsOf(lines, unit) {
  const up = lines.length > 2 && lines[1] - lines[0] < 0.7 * (lines[2] - lines[1]); // 5 拍子と 6 拍子が交互の曲は、弱起ではない
  const pad = up ? Math.ceil(lines[1] / unit - EPS) * unit - lines[1] : 0;
  const bars = [];
  let b = 0;
  for (let i = 0; i + 1 < lines.length; i++) {
    const t = i ? lines[i] : -pad;
    const len = lines[i + 1] - t;
    const whole = Math.floor(len / unit + EPS);
    const n = Math.max(1, whole + (len - whole * unit >= unit / 2 - EPS ? 1 : 0));
    bars.push({ t, b, n, last: len - (n - 1) * unit });
    b += n;
  }
  return { bars, pad, up: up ? lines[1] / unit : 0 };
}

/** もとの時刻 → 拍 */
function beatMap(bars, unit) {
  let k = 0;
  return (t) => {
    while (k > 0 && bars[k].t > t) k--;
    while (k + 1 < bars.length && bars[k + 1].t <= t) k++;
    const x = bars[k];
    const q = (t - x.t) / unit;
    return q <= x.n - 1 ? x.b + q : x.b + x.n - 1 + (t - x.t - (x.n - 1) * unit) / x.last;
  };
}

/** テンポの並び [[拍, 1 分の拍], …]。最後の拍の長さがちがう小節では、そのぶん速さを変える */
function temposOf(list, bars, unit, beat, rate) {
  const marks = list.map(([t, bpm]) => [t, (bpm * rate * TICK) / unit]);
  marks[0][0] = bars[0].t;
  const odd = bars.filter((x) => Math.abs(x.last - unit) > EPS).map((x) => [x.t + (x.n - 1) * unit, x.t + (x.n - 1) * unit + x.last, unit / x.last]);
  const cuts = [...new Set([...marks.map((x) => x[0]), ...odd.flatMap((x) => [x[0], x[1]])])].sort((a, b) => a - b);
  const end = bars.at(-1).t + (bars.at(-1).n - 1) * unit + bars.at(-1).last;
  const out = [];
  let m = 0;
  let o = 0;
  for (const t of cuts) {
    if (t >= end) break;
    while (m + 1 < marks.length && marks[m + 1][0] <= t) m++;
    while (o < odd.length && odd[o][1] <= t) o++;
    const bpm = marks[m][1] * (odd[o] && odd[o][0] <= t ? odd[o][2] : 1);
    if (!out.length || Math.abs(out.at(-1)[1] - bpm) > EPS) out.push([beat(t), bpm]);
  }
  return out;
}

/** いちばん長く続く速さ（拍の数で重みを付けた、まん中） */
function paceOf(tempos, total) {
  const list = tempos.map(([b, bpm], i) => [bpm, (tempos[i + 1]?.[0] ?? total) - b]).sort((a, b) => a[0] - b[0]);
  let left = total / 2;
  for (const [bpm, n] of list) if ((left -= n) <= 0) return Math.round(bpm * 10) / 10;
  return list[0][0];
}

/** 楽器の音が使えないとき（いままでのピアノの音）の伴奏：同時の音は、いちばん低い音と上の 2 つだけ。細かすぎる音は抜く */
function plainBack(notes) {
  const out = [];
  let from = -1;
  let group = [];
  const flush = () => {
    const ms = [...new Map(group.map((n) => [n.m, n])).values()].sort((a, b) => a.m - b.m);
    for (const n of ms.length > 3 ? [ms[0], ...ms.slice(-2)] : ms) out.push([n.b, Math.max(0.1, n.d), n.m]);
  };
  for (const n of notes) {
    if (n.main) continue;
    if (n.b - from < 0.06) { group.push(n); continue; }
    if (n.b - from < 0.45 && from >= 0) continue;
    flush();
    group = [n];
    from = n.b;
  }
  flush();
  return out;
}

/** 楽器の並び → 一覧の印の種類 */
export const fullOf = (insts) => (insts.join() === 'piano' ? 'piano' : insts.join() === 'pipeorgan' ? 'organ' : 'all');
/** 印の説明 */
export const FULL_NOTE = { all: 'もとの楽譜の全部のパートが入っています', piano: 'ピアノの楽譜どおり', organ: 'オルガンの楽譜どおり' };

/**
 * @param data 読んだ json
 * @param row  { id, title, by, yomi, genre, feel }（曲集の行か、data/scores.js の新しい曲）
 * @param how  拍の数え方と音量（data/scores.js の行）：beat = 1 拍の長さ（48 = 4 分音符）、tri = 1 拍が 3 つに分かれる、first・short = 弱起、rate = もとのテンポに掛ける数、gain = 大きさの倍率
 */
export function scoreSong(data, row, how = {}) {
  const unit = how.beat ?? TICK;
  let lines = how.first ? redraw(data.barAt, how) : data.barAt;
  // 終わりの、何も鳴っていない小節は切る
  const sounding = Math.max(...Object.values(data.parts).map((list) => { let m = 0; for (const [t, d] of unpack(list)) m = Math.max(m, t + d); return m; }));
  while (lines.length > 3 && lines.at(-2) >= sounding) lines = lines.slice(0, -1);
  const { bars, pad, up } = barsOf(lines, unit);
  const beat = beatMap(bars, unit);
  const span = (t, d) => { const b = beat(t); return [b, beat(t + d) - b]; };
  const tempos = temposOf(data.tempos, bars, unit, beat, how.rate ?? 1);
  const barAt = [...bars.map((x) => x.b), bars.at(-1).b + bars.at(-1).n];
  const notes = [];
  for (const [inst, list] of Object.entries(data.parts)) {
    for (const [t, len, m, v] of unpack(list)) {
      const [b, d] = span(t, len);
      notes.push({ inst, b, d, m: fold(m, RANGE[inst]), v: (v % 100) / 100, main: v >= 100 });
    }
  }
  notes.sort((a, b) => a.b - b.b || a.m - b.m);
  const lead = [];
  for (const [t, len, m] of unpack(data.lead)) {
    const n = [...span(t, len), m];
    // すぐ前の装飾音とくっついているときは、長いほうを手がかりにする（topLine は先の音を残すので、小節の頭が抜けてしまう）
    if (lead.length && n[0] - lead.at(-1)[0] < 0.06 && n[1] > lead.at(-1)[1]) lead.pop();
    lead.push(n);
  }
  const count = new Map();
  for (const x of bars) count.set(x.n, (count.get(x.n) ?? 0) + 1);
  const insts = Object.keys(data.parts);
  return {
    id: row.id, title: row.title, note: row.by, own: false, main: 0, fifths: 0, bar: [...count].sort((a, b) => b[1] - a[1])[0][0],
    tempos, parts: [{ name: '旋律', notes: lead }, { name: '伴奏', notes: plainBack(notes) }].filter((p) => p.notes.length),
    yomi: row.yomi, genre: row.genre, feel: row.feel, tri: Boolean(how.tri), barAt, up, pace: paceOf(tempos, barAt.at(-1)), full: fullOf(insts),
    score: {
      notes, hits: data.hits.map(([t, inst, hit, v]) => ({ b: beat(t), inst, hit, v: v / 100 })), fade: data.fade,
      from: (pad / unit) * (60 / tempos[0][1]), gain: how.gain ?? 1, solo: insts.length === 1 && insts[0] === 'piano',
    },
  };
}
