// バンドの音の大きさの計算（画面にも音にも触らない）：楽器ごとの音量・左右・残響の表と、曲ごとのそろえ方
//
// 録音の強さは楽器でも高さでもばらばらなので、置き場の一覧（public/sounds/index.json）にある「はじめの 0.3 秒の強さ」でそろえる。
// そのうえで、曲ごとに音の強さの合計を見積もり、
//   ・旋律が、伴奏ぜんぶに埋もれない
//   ・全体が、いままでのピアノの音と同じくらい
// になるように、旋律と伴奏の音量を 1 つずつ決める（曲の途中では動かさない）

// [音量, 左右 −1〜1, 残響 0〜1, 離したあとの消え方（秒。この 3 倍ほどで聞こえなくなる）, 立ち上がり（秒。伸ばす楽器だけ）]
export const INST = {
  piano: [1, 0.1, 0.5, 0.09, 0], epiano: [0.9, 0.1, 0.4, 0.09, 0], organ: [0.7, -0.15, 0.4, 0.04, 0.01], accordion: [0.85, 0.19, 0.4, 0.04, 0.02],
  glocken: [0.55, 0.3, 0.6, 0.3, 0], musicbox: [0.8, 0.2, 0.6, 0.3, 0], marimba: [0.9, 0.25, 0.45, 0.15, 0],
  nylon: [0.85, 0.35, 0.35, 0.1, 0], steel: [0.7, 0.45, 0.25, 0.07, 0], eguitar: [0.8, 0.4, 0.25, 0.07, 0], mute: [0.8, 0.4, 0.2, 0.05, 0], drive: [0.6, 0.35, 0.3, 0.04, 0.01],
  upright: [1, 0, 0.12, 0.06, 0], bass: [0.9, 0, 0.08, 0.05, 0], synbass: [0.8, 0, 0.08, 0.04, 0.005], tuba: [0.85, 0.05, 0.3, 0.04, 0.015],
  violin: [1, -0.16, 0.55, 0.05, 0.035], cello: [0.85, 0.3, 0.6, 0.06, 0.04], strings: [0.7, -0.3, 0.7, 0.08, 0.07], pizz: [0.9, -0.2, 0.55, 0.12, 0],
  harp: [0.8, -0.45, 0.65, 0.25, 0], synstr: [0.7, -0.3, 0.6, 0.08, 0.06], pad: [0.7, 0, 0.7, 0.1, 0.08],
  trumpet: [0.85, -0.12, 0.45, 0.04, 0.015], mutetrumpet: [0.9, -0.12, 0.4, 0.04, 0.015], horn: [0.8, 0.3, 0.6, 0.05, 0.03], brass: [0.8, 0.2, 0.5, 0.05, 0.025],
  sax: [0.85, 0.25, 0.4, 0.04, 0.02], oboe: [0.85, 0.22, 0.55, 0.04, 0.02], clarinet: [0.9, 0.12, 0.5, 0.04, 0.02],
  piccolo: [0.7, -0.2, 0.5, 0.04, 0.015], flute: [0.95, -0.06, 0.6, 0.05, 0.025], shakuhachi: [1, -0.1, 0.65, 0.05, 0.025],
  square: [0.6, 0, 0.3, 0.03, 0.005], saw: [0.6, 0, 0.3, 0.03, 0.005], shamisen: [1, 0.25, 0.4, 0.12, 0], koto: [0.95, -0.25, 0.5, 0.25, 0],
  kit: [0.8, 0, 0.2, 0.1, 0], brush: [0.8, 0, 0.25, 0.1, 0], orch: [0.6, 0, 0.5, 0.2, 0], e808: [0.5, 0, 0.1, 0.1, 0], dance: [0.6, 0, 0.1, 0.1, 0],
  // 全パートの曲（オーケストラ）で使うもの
  bassoon: [0.85, 0.08, 0.55, 0.05, 0.02], trombone: [0.8, 0.3, 0.6, 0.05, 0.02], cbass: [0.95, 0.35, 0.55, 0.07, 0.05], trem: [0.7, -0.15, 0.7, 0.08, 0.04], strhi: [0.6, -0.35, 0.7, 0.08, 0.05],
  timp: [0.9, 0.05, 0.75, 0.25, 0], choir: [0.75, 0, 0.75, 0.1, 0.06], celesta: [0.7, -0.25, 0.6, 0.25, 0], cembalo: [0.7, -0.05, 0.45, 0.07, 0], pipeorgan: [0.7, 0, 0.75, 0.07, 0.015],
};
// 全パートの曲の、舞台の並び [左右, 残響]。書いていない楽器は INST のまま。弦は 1 つの録音なので、高さで席を分ける（seatOf）
const HALL = {
  strhi: [-0.38, 0.72], violin: [-0.22, 0.6], cello: [0.28, 0.62], cbass: [0.38, 0.6],
  piccolo: [-0.12, 0.62], flute: [-0.07, 0.65], oboe: [0.05, 0.62], clarinet: [-0.03, 0.62], bassoon: [0.09, 0.62], sax: [0.12, 0.6],
  horn: [0.2, 0.75], trumpet: [0.27, 0.68], trombone: [0.33, 0.68], tuba: [0.36, 0.65], brass: [0.28, 0.68],
  timp: [0.06, 0.85], orch: [0, 0.85], kit: [0.12, 0.8], choir: [0, 0.85], pipeorgan: [0, 0.85],
  harp: [-0.4, 0.65], celesta: [-0.3, 0.65], glocken: [-0.25, 0.7], marimba: [0.2, 0.6], cembalo: [-0.05, 0.5], piano: [-0.05, 0.42],
};
const DESK = [[67, -0.32], [55, -0.08], [0, 0.28]]; // バイオリン・ビオラ・チェロの高さ
const SECTION = new Set(['strings', 'trem', 'pizz']);
/** 全パートの曲の 1 音の席：{ key: 道の名前, pan, rev }。solo = ピアノだけの曲（残響は少なめ） */
export function seatOf(e, solo) {
  if (solo) return { key: 'solo', pan: 0, rev: 0.26 };
  if (SECTION.has(e.inst)) {
    const i = DESK.findIndex(([low]) => e.midi >= low);
    return { key: `${e.inst}${i}`, pan: DESK[i][1], rev: 0.72 };
  }
  const [pan, rev] = HALL[e.inst] ?? INST[e.inst].slice(1, 3);
  return { key: e.inst, pan, rev };
}
const ONE = 0.1; // 音量 1・強さ 1 の音の、はじめの 0.3 秒の強さ
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const force = (vel) => vel ** 1.5;

/** その音に使う録音の行 [高さか呼び名, はじまり, 長さ, 強さ]：いちばん近い高さ */
export function rowOf(rows, e) {
  if (e.hit) return rows.find((r) => r[0] === e.hit) ?? null;
  return rows.reduce((a, r) => (Math.abs(r[0] - e.midi) < Math.abs(a[0] - e.midi) ? r : a));
}
/** 録音に掛ける大きさ。高さごとのむらは、ならしすぎると不自然なので、7 割だけそろえる。打楽器は組の中の釣り合いをそのまま使う */
export function gainOf(rows, row, e) {
  const [vol] = INST[e.inst];
  if (e.hit) return vol * force(e.vel);
  rows.mean ??= rows.reduce((a, r) => a + r[3], 0) / rows.length;
  return (ONE * vol * force(e.vel)) / (row[3] ** 0.7 * rows.mean ** 0.3);
}

// 見積もりに使う、響きの長さ（秒）。はじく楽器のうち、ほかより早く消えるもの
const FADE = { pizz: 0.25, musicbox: 0.45, glocken: 0.5, shamisen: 0.35, marimba: 0.3, mute: 0.2, timp: 0.5, celesta: 0.5, cembalo: 0.5 };
const RING = 0.9; // そのほか
const STAY = { shakuhachi: 0.5 }; // 伸ばす楽器のうち、吹きはじめより小さくなるもの（2 乗で）
/** 1 音の強さの合計（強さの 2 乗 × 秒）の見積もり */
function powerOf(rows, e, hold) {
  const row = rowOf(rows, e);
  if (!row) return 0;
  const level = (gainOf(rows, row, e) * row[3]) ** 2;
  if (e.hit) return level * 0.3;
  if (hold) return level * Math.min(e.d, row[2]) * (STAY[e.inst] ?? 1);
  const fade = FADE[e.inst] ?? RING;
  const head = (1 - Math.exp(-0.6 / fade)) / (0.6 / fade);
  return (level / head) * (fade / 2) * (1 - Math.exp((-2 * (e.d + INST[e.inst][3])) / fade));
}
/** いままでのピアノの音（render/audio.js の pianoVoice）1 音の、同じ見積もり */
function pianoPower(midi, d, vel) {
  const f = 440 * 2 ** ((midi - 69) / 12);
  const count = clamp(Math.floor(10000 / f), 1, 16);
  const tau = clamp(2.6 - (midi - 36) * 0.035, 0.55, 2.8);
  const amps = Array.from({ length: count }, (_, i) => ((0.35 + 0.65 * Math.abs(Math.sin((Math.PI * (i + 1)) / 8.3))) * vel ** (i * 0.18)) / (i + 1) ** 1.15);
  const peak = (0.42 * vel * (1 + 0.7 * clamp((250 - f) / 200, 0, 1))) / amps.reduce((a, b) => a + b, 0);
  return amps.reduce((sum, a, i) => {
    const t = tau / (1 + 0.5 * i);
    return sum + (((a * peak) ** 2 * t) / 4) * (1 - Math.exp((-2 * d) / t));
  }, 0);
}
/** いままでの曲の音の強さ（旋律と伴奏） */
export const OLD_VEL = { main: 0.5, back: 0.26 };
const CHORD_TRIM = 1 / Math.sqrt(0.75); // playEventsAt が 1 音だけのときに掛ける数

const SCORE_WANT = 0.8; // 全パートの曲：旋律の強さは、伴奏ぜんぶの、少なくともこの倍（2 乗で。−1dB）
/**
 * 全パートの曲の、旋律と伴奏の音量。楽器どうしの釣り合いはデータのほうで整えてあるので、旋律が埋もれるときだけ伴奏を下げる
 * @param gain 曲ごとの大きさの倍率（data/scores.js。書き出した音を測って決めた）
 */
export function scoreMix(events, index, gain = 1) {
  let main = 0;
  let rest = 0;
  for (const e of events) {
    if (!index.files[e.inst]) continue;
    const p = powerOf(index.files[e.inst], e, index.hold.includes(e.inst));
    if (e.main) main += p;
    else rest += p;
  }
  const back = rest > 0 ? clamp(Math.sqrt(main / (SCORE_WANT * rest)), 0.35, 1) : 1;
  return { main: gain, back: gain * back };
}

const WANT = 1.3;// 旋律の強さは、伴奏ぜんぶのこの倍（2 乗で）
const TOTAL = 1.13;// 全体の大きさ（見積もりと、書き出した音 tests/shots/band.mjs との差を直す）
const HEAD = 20; // 曲のはじめ（秒）
/**
 * 曲ごとの、旋律と伴奏の音量
 * @param events arrange の並び  @param index 置き場の一覧  @param music いままでの曲の音（chart.music）
 * @returns {{ main: number, back: number }}
 */
export function mixOf(events, index, music) {
  // [曲ぜんたい, はじめの HEAD 秒]
  const main = [0, 0];
  const rest = [0, 0];
  const old = [0, 0];
  const add = (to, s, x) => { to[0] += x; if (s < HEAD) to[1] += x; };
  for (const e of events) if (index.files[e.inst]) add(e.main ? main : rest, e.s, powerOf(index.files[e.inst], e, index.hold.includes(e.inst)));
  for (const n of music) add(old, n.s, pianoPower(n.midi[0], Math.min(4, n.d), (n.main ? OLD_VEL.main : OLD_VEL.back) * CHORD_TRIM));
  // 伴奏が厚い曲では伴奏を下げ、薄い曲では少しだけ上げる
  const back = rest[0] > 0 ? clamp(Math.sqrt(main[0] / (WANT * rest[0])), 0.3, 1.2) : 1;
  // はじめは薄く、あとで厚くなるので、曲ぜんたいと、はじめとの、あいだを取る
  const [whole, head] = [0, 1].map((i) => old[i] / Math.max(1e-9, main[i] + rest[i] * back * back));
  const all = TOTAL * (head > 0 ? whole * head : whole * whole) ** 0.25;
  return { main: all, back: all * back };
}
