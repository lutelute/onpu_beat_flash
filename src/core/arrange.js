// 太鼓ビートの編曲：曲と譜面から、バンドの鳴らすものの並びを作る。画面にも音にも触らない（鳴らすのは render/band.js）
//
//   [{ inst: 楽器, midi | hit: 高さか打楽器の呼び名, s: 秒, d: 長さ, vel: 強さ 0〜1, main: 旋律か, role }]
//   role = lead（旋律）・harm（ハモり）・chord（和音）・pad（のばす弦）・bass・perc・part（読み込んだ曲の伴奏）
//
// 楽器の組み合わせと刻みの表は arrangeKit.js。ゆらぎも組み合わせの選び方も曲の id から決めるので、同じ曲はいつも同じになる
// 譜面（drumChart）は読むだけで、変えない。時刻は「曲のもとの速さでの秒」
import { feelOf, layoutOf } from './drumChart.js';
import { topLine } from './songs.js';
import {
  BASS_LOW, BASS_MOVES, BUILTIN, CHORD_BEATS, CHORD_LOW, CLASSIC, FIXED, GM_DRUMS, HIT_SEC, HOLD, NAMES, PERC, PLANS, PROGRAMS, RANGE, SWEET, planKey,
} from './arrangeKit.js';

export const MAX_VOICES = 28; // 同時に鳴らす音
export const SCORE_VOICES = 44; // 同じく、全パートの曲
const LOOSE = new Set(['strings', 'strhi', 'trem', 'pizz', 'violin', 'cello', 'cbass', 'flute', 'piccolo', 'oboe', 'clarinet', 'bassoon', 'sax']); // 時刻を少しゆらす（弦と木管）
const JOIN = { every: 2.6, over: 0.3 }; // 長い音の弾き足し（秒）。速さ 0.6 倍でも、録音の長さに収まる
const MAX_INSTS = 9; // 読み込んだ曲で使う楽器の種類
const EPS = 0.02;
const REACH = 4; // 録音のある高さから、これだけ（半音）は外れてよい

const hash = (str) => [...str].reduce((a, c) => Math.imul(a ^ c.codePointAt(0), 0x01000193) >>> 0, 0x811c9dc5);
/** 曲から決まる乱数 −1〜1 */
function wobble(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * 2 - 1;
  };
}
const near = (pc, lo) => lo + ((((pc - lo) % 12) + 12) % 12);
/** 和音の音を、lo から 1 オクターブの中に置く */
const voicing = (c, lo, n = 4) => c.tones.slice(0, n).map((x) => near(c.root + x, lo)).sort((a, b) => a - b);
const fifthOf = (c) => (c.tones.includes(7) ? 7 : c.tones[2]);

/** 曲と譜面 → 鳴らすものの並び。part は、読み込んだ曲で叩くパートを選んだとき */
export function arrange(song, chart, { part } = {}) {
  if (song.score) return playScore(song, chart);
  const A = makeWriter(song, chart, layoutOf(song, part));
  if (song.own) playParts(A);
  else if (song.chords) playBand(A);
  else playBuiltin(A);
  return A.done();
}
/** 並びに出てくる楽器（読み込むもの） */
export const instsOf = (events) => [...new Set(events.map((e) => e.inst))];

/** 試し聞き：はじめの旋律の音から sec 秒ぶん → [{ …, t, d }] */
export function previewBand(events, sec = 8) {
  const from = (events.find((e) => e.main)?.s ?? 0) - 0.01;
  return events.filter((e) => e.s >= from && e.s < from + sec).map((e) => ({ ...e, t: e.s - from, d: Math.min(e.d, sec - (e.s - from)) }));
}

/** 使う組み合わせ */
export function planOf(song) {
  if (FIXED[song.id]) return FIXED[song.id];
  if (CLASSIC[song.id]) return CLASSIC[song.id];
  const list = PLANS[planKey({ feel: feelOf(song), genre: song.genre })];
  const plan = list[hash(song.id) % list.length];
  return song.genre === 'X' && song.tempos[0][1] >= 100 && plan.perc ? { ...plan, sleigh: true } : plan;
}

/** 並びを書きためる人。b は曲の頭からの拍（くり返しも通して数える） */
function makeWriter(song, chart, lay) {
  const out = [];
  const { at } = lay;
  const levels = levelsOf(chart.phrases);
  const phraseAt = (b) => Math.max(0, chart.phrases.findLastIndex((p) => p.b <= b + EPS));
  const notes = [];
  for (let round = 0; round < lay.rounds; round++) {
    for (const [b, d, m] of song.parts[lay.main].notes) notes.push({ b: b + round * lay.stride, d, m, round });
  }
  const rnd = wobble(hash(song.id));
  return {
    song, chart, lay, notes, phraseAt,
    lvAt: (b) => levels[phraseAt(b)],
    last: (lay.rounds - 1) * lay.stride + lay.line.at(-1)[0], // 旋律の最後の音。ここから先は、のばすだけ
    bpm: song.tempos[0]?.[1] ?? 120,
    note: (inst, b, d, midi, vel, role) => { const s = at(b); out.push({ inst, midi, s, d: at(b + d) - s, vel, main: role === 'lead', role }); },
    hit: (inst, hit, b, vel) => out.push({ inst, hit, s: at(b), d: HIT_SEC[hit] ?? 0.25, vel, main: false, role: 'perc' }),
    done() {
      const list = [];
      for (const e of out) {
        const [shift, force] = [rnd(), rnd()];
        // 打楽器は時刻をゆらさない。旋律は、叩く手がかりなので小さく
        const s = Math.max(0, e.s + shift * (e.main ? 0.0038 : e.hit ? 0 : 0.008));
        const d = Math.min(e.d, chart.length - s);
        if (d > 0.03) list.push({ ...e, s, d, vel: Math.min(1, Math.max(0.05, e.vel * (1 + 0.04 * force))) });
      }
      list.sort((a, b) => a.s - b.s || Number(b.main) - Number(a.main));
      return thin(list);
    },
  };
}

/** 同時に鳴る音を max までに。旋律の席が無ければ、鳴っている伴奏を 1 つ、そこで止める */
function thin(list, max = MAX_VOICES) {
  let on = [];
  return list.filter((e) => {
    on = on.filter((x) => x.s + x.d > e.s);
    if (on.length >= max) {
      const give = e.main ? on.find((x) => !x.main) : null;
      if (!give) return false;
      give.d = e.s - give.s;
      on.splice(on.indexOf(give), 1);
    }
    on.push(e);
    return true;
  });
}

/** 区切りごとの厚み 0〜3：盛り上がりと、曲のどのあたりか。はじめがいちばん薄く、最後がいちばん厚い */
function levelsOf(phrases) {
  const n = phrases.length;
  if (n === 1) return [2];
  return phrases.map((p, i) => (i === 0 ? 0 : i === n - 1 ? 3 : Math.min(3, Math.max(i > 1 ? 1 : 0, Math.round(0.45 * p.heat + (1.65 * i) / (n - 1))))));
}

/** 拍の裏の場所：ふつうは半分。3 つ割りの曲は 2/3、はねる曲は旋律に合わせる */
function offbeat(song, line) {
  if (song.tri) return 2 / 3;
  const count = (x) => line.filter(([b]) => Math.abs((b % 1) - x) < 0.03).length;
  const [half, third, dot] = [count(0.5), count(1 / 3) + count(2 / 3), count(0.75)];
  if (third > half + dot) return 2 / 3;
  if (feelOf(song) !== 'hop') return 0.5;
  return dot > half ? 0.75 : half ? 0.5 : 2 / 3;
}

/** 旋律を、その楽器の高さに収めるオクターブ（1 つの曲の中では変えない）。収まらなければ null */
function shiftFor(inst, notes) {
  const ms = notes.map((n) => n.m);
  const [lo, hi] = [Math.min(...ms), Math.max(...ms)];
  const mean = ms.reduce((a, b) => a + b, 0) / ms.length;
  const [from, to] = RANGE[inst];
  return [0, 12, -12, 24, -24].filter((x) => lo + x >= from - REACH && hi + x <= to + REACH)
    .sort((a, b) => Math.abs(mean + a - SWEET[inst]) - Math.abs(mean + b - SWEET[inst]))[0] ?? null;
}
function leadsOf(names, notes) {
  const fit = [...names, 'violin', 'piano'].map((inst) => ({ inst, shift: shiftFor(inst, notes) })).filter((x) => x.shift != null);
  const first = fit[0] ?? { inst: 'piano', shift: 0 };
  return [first, fit.slice(1).find((x) => names.includes(x.inst)) ?? first];
}

/** 旋律。くり返しの 2 回めからは、別の楽器に替わるか、ハモりが付く */
function playMelody(A, plan, chordAt = () => null) {
  const { notes, lay, last } = A;
  const leads = leadsOf(plan.lead, notes);
  const crisp = plan.perc === 'shuffle';
  notes.forEach((n, i) => {
    const { b, d, m, round } = n;
    const lv = A.lvAt(b);
    const inBar = lay.bars.findLast((x) => x.b <= b + EPS);
    const k = b - (inBar?.b ?? 0);
    const accent = k < EPS ? 0.06 : Math.abs(k - Math.round(k)) < EPS ? 0.01 : -0.04;
    const base = 0.72 + 0.02 * lv + accent;
    let len = d < 1 ? (crisp ? Math.min(d * 0.85, d - 0.06) : d * 0.92) : d * 0.96;
    const next = notes[i + 1];
    if (next?.m === m && next.b - b < d + 0.1) len = Math.min(len, d * 0.82); // 同じ音が続くときは、少し切る
    if (b >= last - EPS) len = lay.total - b;
    len = Math.max(0.08, len);
    const turn = plan.mix === 'both' ? 0 : round % 2;
    const [a, z] = [leads[turn], leads[1 - turn]];
    A.note(a.inst, b, len, m + a.shift, base, 'lead');
    const twin = z.inst !== a.inst || z.shift !== a.shift;
    if (twin && (plan.mix === 'both' || lv > 1)) A.note(z.inst, b, len, m + z.shift, base * (plan.mix === 'both' ? 0.88 : 0.74), 'lead');
    // ハモりは、くり返しの 2 回めから（1 回しか弾かない曲は、盛り上がったところ。決まった 3 曲は、もとの編曲と同じく 4 小節から）
    if (!plan.harm || (!round && !(plan.full ? b > 16 - EPS : lay.rounds === 1 && lv > 1))) return;
    const c = chordAt(b);
    if (!c) return;
    // 三度から六度下の、和音の音
    const who = leads[plan.by ?? 1 - turn];
    const top = m + a.shift;
    const [from, to] = RANGE[who.inst];
    const below = [];
    for (let p = top - 3; p >= top - (plan.harm > 1 ? 14 : 9); p--) {
      if (c.tones.includes((((p - c.root) % 12) + 12) % 12) && p >= from - REACH && p <= to + REACH) below.push(p);
    }
    for (const p of below.slice(0, plan.harm)) A.note(who.inst, b, len, p, base * 0.72, 'harm');
  });
}

/** 打楽器：小節ごとの型・区切りの頭のシンバル・区切りの前の短いフィル */
function playDrums(A, plan, up) {
  const { song, lay, last } = A;
  const kit = PERC[plan.perc];
  if (!kit && !plan.sleigh) return;
  const fine = up === 0.5;
  lay.bars.forEach((bar, j) => {
    const lv = A.lvAt(bar.b);
    const after = lay.bars[j + 1];
    const put = (inst, hit, x, vel) => { if (x < bar.len - EPS && bar.b + x < last - EPS) A.hit(inst, hit, bar.b + x, vel * (0.9 + 0.035 * lv)); };
    if (kit && (!bar.i && song.up && !bar.round ? false : true)) {
      for (const h of kit.beats({ len: bar.len, lv, odd: j % 2, up, tri: !fine, fast: A.bpm >= 145 })) put(...h);
      const here = A.phraseAt(bar.b);
      if (kit.crash && lv && j && A.phraseAt(lay.bars[j - 1].b) !== here) put(kit.crash[0], kit.crash[1], 0, kit.crash[2]);
      if (kit.fill && after && A.phraseAt(after.b) !== here && bar.len > 1) {
        const x0 = bar.len - 1;
        const steps = fine ? [0, 0.25, 0.5, 0.75] : [0, 1 / 3, 2 / 3];
        const names = { kit: ['snare', 'snare', 'tom1', 'tom2'], conga: ['bongohi', 'bongohi', 'bongolo', 'conga'], orch: ['snare', 'snare', 'snare', 'snare'] }[kit.fill].slice(-steps.length);
        steps.forEach((x, i) => put(kit.fill === 'orch' ? 'orch' : 'kit', names[i], x0 + x, 0.36 + 0.06 * i));
      }
    }
    if (plan.sleigh) for (let k = 0; k < bar.len; k++) { put('kit', 'sleigh', k, 0.34); put('kit', 'sleigh', k + up, 0.22); }
  });
  if (kit?.crash) A.hit(kit.crash[0], kit.crash[1], last, kit.crash[2]);
}

/**
 * 全パートの曲（core/scoreSong.js）：書いてある音を、書いてある強さで、そのまま。伴奏・ドラム・ハモり・飾りは足さない
 * 並びに足すもの： amp = [はじめ, 終わり] の大きさ（終わりに向けて消える曲だけ）、xin・xout = 長い音の継ぎ目（重ねてつなぐ）
 */
function playScore(song, chart) {
  const { at, rounds, stride } = layoutOf(song);
  const { notes, hits, fade } = song.score;
  const rnd = wobble(hash(song.id));
  const from = chart.length - fade;
  const amp = (s) => (fade && s > from ? Math.max(0, 1 - (s - from) / fade) ** 1.5 : 1);
  const list = [];
  const push = (e) => {
    const d = Math.min(e.d, chart.length - e.s);
    if (d > 0.02) list.push({ ...e, d, ...(fade && e.s + d > from && { amp: [amp(e.s), amp(e.s + d)] }) });
  };
  for (let round = 0; round < rounds; round++) {
    const go = (b) => at(b + round * stride);
    const keys = []; // ピアノ
    for (const n of notes) {
      const s0 = go(n.b);
      const s = Math.max(0, s0 + (LOOSE.has(n.inst) ? rnd() * 0.004 : 0));
      const e = { inst: n.inst, midi: n.m, s, d: Math.max(0.05, go(n.b + n.d) - s0), vel: Math.min(1, Math.max(0.04, n.v)), main: n.main, role: n.main ? 'lead' : 'part' };
      if (n.inst === 'piano') { keys.push(e); continue; }
      // 録音より長くのばす音は、途中で弾き足して、重ねてつなぐ
      const times = HOLD.has(n.inst) && e.d > 1.5 * JOIN.every ? Math.round(e.d / JOIN.every) : 1;
      const step = e.d / times;
      for (let i = 0; i < times; i++) push({ ...e, s: s + i * step, d: step + (i < times - 1 ? JOIN.over : 0), ...(i && { xin: JOIN.over }), ...(i < times - 1 && { xout: JOIN.over }) });
    }
    // ペダルの代わり：次の音が鳴るまで、少し余韻を残す。同じ鍵をもう一度弾くところは、そこで切る
    const onsets = [...new Set(keys.map((e) => e.s))];
    const again = new Map();
    let k = onsets.length - 1;
    for (let i = keys.length - 1; i >= 0; i--) {
      const e = keys[i];
      const end = e.s + e.d;
      while (k > 0 && onsets[k - 1] >= end - 0.005) k--;
      while (k < onsets.length - 1 && onsets[k] < end - 0.005) k++;
      const next = onsets[k] >= end - 0.005 ? onsets[k] : end + 0.5;
      // 短く切る音は短いまま、ゆったりした音は、次の音が鳴るところまで（休みで急に無音にならないように）
      const ring = Math.min(next + 0.05, end + (e.d < 0.45 ? 0.1 + 0.6 * e.d : 2), again.get(e.midi) ?? Infinity);
      again.set(e.midi, e.s);
      push({ ...e, d: Math.max(0.05, ring - e.s) });
    }
    for (const x of hits) push({ inst: x.inst, hit: x.hit, s: go(x.b), d: HIT_SEC[x.hit] ?? 0.25, vel: Math.min(1, x.v), main: false, role: 'perc' });
  }
  list.sort((a, b) => a.s - b.s || Number(b.main) - Number(a.main) || (a.midi ?? 0) - (b.midi ?? 0));
  return thin(list, SCORE_VOICES);
}

/** 曲集の曲：和音の並びから、低音・和音・弦・打楽器 */
function playBand(A) {
  const { song, lay, last } = A;
  const plan = planOf(song);
  const up = offbeat(song, lay.line);
  const chords = [];
  for (let round = 0; round < lay.rounds; round++) {
    for (const c of song.chords) {
      if (lay.overlap && round && c.b < lay.barAt[1] - EPS) continue; // 弱起を重ねた小節は、前の回の和音
      chords.push({ ...c, b: c.b + round * lay.stride, end: c.b + c.d + round * lay.stride });
    }
  }
  const chordAt = (b) => chords.findLast((c) => c.b <= b + EPS && b < c.end - EPS) ?? null;
  playMelody(A, plan, chordAt);
  playDrums(A, plan, up);

  const [chordInst, beat] = plan.chord;
  const low = CHORD_LOW[chordInst] ?? 55;
  const roll = ['nylon', 'steel', 'koto', 'harp'].includes(chordInst) ? 0.018 : 0; // はじく楽器は、弦を順に
  const hold = (b, d, c) => Math.min(d, c.end - b, b < last - EPS ? last - b : Infinity);
  const strike = (inst, b, d, pitches, vel, role) => pitches.forEach((p, i) => A.note(inst, b + i * (role === 'chord' ? roll : 0), d, p, vel, role));
  const fifths = (c, lo) => { const r = near(c.root, lo); return [r, r + fifthOf(c)]; };

  const [bassInst, move] = plan.bass;
  const bassLow = BASS_LOW[bassInst] ?? 36;
  const rootOf = (c) => { const r = near(c.root, bassLow); return bassInst === 'cello' && r < 40 ? r + 12 : r; };
  const step = (c, want, b) => {
    const r = rootOf(c);
    if (want === '3') return r + c.tones[1];
    if (want === '5') return r + fifthOf(c) > bassLow + 15 ? r + fifthOf(c) - 12 : r + fifthOf(c);
    if (want === 'n') {
      const next = chordAt(Math.floor(b + 1 + EPS));
      const to = next && next.root !== c.root ? near(next.root, bassLow) : null;
      return to == null ? r + fifthOf(c) : to + (to < r + 4 ? 1 : -1);
    }
    return r + want;
  };

  lay.bars.forEach((bar, j) => {
    const lv = A.lvAt(bar.b);
    const info = { len: bar.len, lv, odd: j % 2, up, tri: up !== 0.5, fast: A.bpm >= 145 };
    const grow = 0.92 + 0.04 * lv;
    const inside = (x) => x < bar.len - EPS && bar.b + x < last - EPS;
    // 低音。小節の途中で和音が替わるところは、そこで根音に
    const swaps = chords.filter((c) => c.b > bar.b + EPS && c.b < bar.b + bar.len - EPS).map((c) => c.b - bar.b);
    const moves = BASS_MOVES[move](info);
    for (const x of swaps) if (!moves.some((m) => Math.abs(m[0] - x) < EPS)) moves.push([x, bar.len - x, 0, 0.62]);
    for (const [x, d, want, vel] of moves) {
      const b = bar.b + x;
      const c = inside(x) && chordAt(b);
      if (!c) continue;
      const fresh = Math.abs(c.b - b) < EPS;
      A.note(bassInst, b, hold(b, d, c), step(c, fresh ? 0 : want, b), vel * grow, 'bass');
    }
    // 和音
    if (beat === 'arp') {
      const per = up === 0.5 ? (A.bpm >= 125 ? 1 : 2) : 3;
      for (let i = 0; i < bar.len * per; i++) {
        const x = i / per;
        const c = inside(x) && chordAt(bar.b + x);
        if (!c) continue;
        const head = !i || Math.abs(c.b - bar.b - x) < EPS;
        const v = voicing(c, 55, 3);
        const root = near(c.root, chordInst === 'koto' ? 48 : chordInst === 'nylon' ? 40 : 36);
        const top = v[2] ?? v[0] + 12; // 根音と五度だけの和音
        const p = head ? root : i === 1 && root + 12 < v[0] ? root + 12 : [v[0], v[1], top, v[1]][(i + 2) % 4];
        A.note(chordInst, bar.b + x, hold(bar.b + x, Math.min(3, bar.len - x), c), p, (head ? 0.55 : 0.42 + 0.01 * (i % 6)) * grow, 'chord');
      }
    } else if (beat === 'fifth') {
      for (const [x, d, which, vel, from] of [[0, 0.9, 2, 0.5, 0], [1, 0.8, 1, 0.42, 0], [1 + up, 0.45, 0, 0.36, 1], [2, 0.9, 2, 0.46, 0], [3, 0.8, 1, 0.42, 0], [3 + up, 0.45, 0, 0.36, 1]]) {
        const c = inside(x) && lv >= from && chordAt(bar.b + x);
        if (!c) continue;
        const pair = fifths(c, 55);
        strike(chordInst, bar.b + x, hold(bar.b + x, d, c), which === 2 ? pair : [pair[which]], vel * grow, 'chord');
      }
    } else {
      for (const [x, d, vel] of CHORD_BEATS[beat](info)) {
        const c = inside(x) && chordAt(bar.b + x);
        const dd = c ? hold(bar.b + x, d, c) : 0;
        if (dd < 0.1) continue;
        strike(chordInst, bar.b + x, dd, [...voicing(c, low), ...(beat === 'strum' ? [near(c.root, 64)] : [])], vel * grow, 'chord');
      }
    }
    // のばす弦（和音ごとに弾き直す）
    if (plan.pad && (lv || plan.full)) {
      for (const x of [0, ...swaps]) {
        const c = inside(x) && chordAt(bar.b + x);
        if (!c) continue;
        const v = voicing(c, 55, lv > 2 ? 4 : 3);
        strike(plan.pad, bar.b + x, hold(bar.b + x, bar.len - x, c), lv > 2 ? [...v, near(c.root, 48)] : v, 0.36 + 0.05 * lv, 'pad');
      }
    }
    // 区切りの終わりの、ハープのひとなで
    const after = lay.bars[j + 1];
    if (plan.extra && after && A.phraseAt(after.b) !== A.phraseAt(bar.b) && bar.len > 2) {
      const c = chordAt(bar.b + bar.len / 2);
      if (c) {
        const v = voicing(c, 67, 3);
        [...v, ...v.map((p) => p + 12)].forEach((p, i) => {
          const b = bar.b + bar.len / 2 + i * 0.2;
          const d = hold(b, 1.6, c);
          if (inside(b - bar.b) && d > 0.1) A.note(plan.extra, b, d, p, 0.38 + 0.015 * i, 'chord');
        });
      }
    }
  });

  // 終わりは、最後の音をのばして止める
  const c = chordAt(last);
  if (!c) return;
  const d = lay.total - last;
  const long = Math.min(d, c.end - last);
  A.note(bassInst, last, d, rootOf(c), 0.72, 'bass');
  strike(chordInst, last, long, beat === 'fifth' ? fifths(c, 55) : voicing(c, low), 0.56, 'chord');
  if (plan.pad) strike(plan.pad, last, long, voicing(c, 55), 0.5, 'pad');
}

/** はじめから入っている曲：書いてある伴奏を、低音（1 つだけの音）と和音に分けて弾く */
function playBuiltin(A) {
  const { song, lay } = A;
  const plan = { mix: 'turn', harm: 0, ...(BUILTIN[song.id] ?? { lead: ['piano', 'piano'], chord: 'piano', bass: 'piano', perc: null }) };
  playMelody(A, plan);
  playDrums(A, plan, offbeat(song, lay.line));
  const low = ['upright', 'bass', 'pizz'].includes(plan.bass) ? 12 : 0;
  song.parts.forEach((p, k) => {
    if (k === lay.main) return;
    const size = new Map();
    for (const [b] of p.notes) size.set(b, (size.get(b) ?? 0) + 1);
    for (let round = 0; round < lay.rounds; round++) {
      for (const [b0, d, m] of p.notes) {
        const b = b0 + round * lay.stride;
        const grow = 0.9 + 0.05 * A.lvAt(b);
        if (size.get(b0) > 1) A.note(plan.chord, b, d, m, 0.46 * grow, 'chord');
        else A.note(plan.bass, b, d, m - low < RANGE[plan.bass][0] ? m : m - low, 0.62 * grow, 'bass');
      }
    }
  });
}

/** 読み込んだ曲のパート → 楽器。番号が読めればそれ、無ければ名前、分からなければピアノ。高さが合わなければピアノ */
function instOf(p) {
  const inst = p.prog != null ? PROGRAMS[p.prog] : NAMES.find(([re]) => re.test(p.name))?.[1] ?? 'piano';
  const [lo, hi] = RANGE[inst];
  return p.notes.every(([, , m]) => m >= lo - REACH && m <= hi + REACH) ? inst : 'piano';
}
/** ピアノの録音より外の音は、オクターブを寄せる */
const fold = (m, [lo, hi]) => {
  let p = m;
  while (p < lo - REACH) p += 12;
  while (p > hi + REACH) p -= 12;
  return p;
};
/** 読み込んだ曲：もとのパートのまま。打楽器のチャンネルも鳴らす */
function playParts(A) {
  const { song, lay } = A;
  const insts = song.parts.map(instOf);
  // 楽器の種類が多すぎるときは、音の少ないものからピアノに
  const count = new Map();
  insts.forEach((x, i) => count.set(x, (count.get(x) ?? 0) + song.parts[i].notes.length + (i === lay.main ? 1e6 : 0)));
  const keep = new Set([...count].sort((a, b) => b[1] - a[1]).slice(0, MAX_INSTS).map(([x]) => x));
  song.parts.forEach((p, k) => {
    const inst = keep.has(insts[k]) ? insts[k] : 'piano';
    const main = k === lay.main;
    const tops = main ? new Set(topLine(p.notes)) : null;
    const bass = ['bass', 'upright', 'tuba'].includes(inst);
    for (const x of p.notes) A.note(inst, x[0], x[1], fold(x[2], RANGE[inst]), main ? (tops.has(x) ? 0.78 : 0.62) : bass ? 0.6 : 0.48, main ? 'lead' : 'part');
  });
  for (const [b, n, v] of song.drums ?? []) if (GM_DRUMS[n]) A.hit('kit', GM_DRUMS[n], b, 0.15 + (0.5 * v) / 127);
}
