// 音階（オトバトルの「音階」）：調・調号・音階の並びと、五線の問題への直し方。画面にも音にも触らない
//
// 調は五度圏の番号 f で表す（0 = ハ長調、+1 = ♯1つ、-1 = ♭1つ）。短調は、同じ調号の短調（平行調）。
// 音は { li: 幹音の番号, acc: 変化 }。調号の変化をもとに、短調の導音などだけを半音上げるので、綴りはいつも正しい。
import { CLEFS, WHITE_PCS, letterIndex, midiOfStep, spelledName, spelledNoteOct } from './music.js';

export const SCALE_TYPES = {
  major: { label: '長音階', minor: false, up: {}, down: {} },
  natural: { label: '自然短音階', minor: true, up: {}, down: {} },
  harmonic: { label: '和声短音階', minor: true, up: { 6: 1 }, down: { 6: 1 } }, // 第7音を半音上げる
  melodic: { label: '旋律短音階', minor: true, up: { 5: 1, 6: 1 }, down: {} }, // 上りだけ第6・7音を上げる
};

const SHARPS = [3, 0, 4, 1, 5, 2, 6]; // ファ・ド・ソ・レ・ラ・ミ・シ
const FLATS = [6, 2, 5, 1, 4, 0, 3]; // シ・ミ・ラ・レ・ソ・ド・ファ
const mod = (a, n) => ((a % n) + n) % n;

/** 調号 f のもとでの、幹音 li の変化（♯ = 1・♭ = -1・なし = 0） */
export const signatureAcc = (f, li) => (f > 0 && SHARPS.slice(0, f).includes(li) ? 1 : f < 0 && FLATS.slice(0, -f).includes(li) ? -1 : 0);
/** 調号の音の並び（幹音の番号） */
export const signatureLetters = (f) => (f >= 0 ? SHARPS.slice(0, f) : FLATS.slice(0, -f));

/** 主音の綴り */
export function tonicOf(f, minor = false) {
  const major = mod(f * 4, 7); // 五度上がるごとに、幹音は 4 つ進む
  const li = minor ? mod(major + 5, 7) : major;
  return { li, acc: signatureAcc(f, li) };
}
/** 調の名前（例：ト長調・嬰ヘ短調） */
export const keyName = (f, minor = false) => `${spelledName(tonicOf(f, minor), 'japanese')}${minor ? '短調' : '長調'}`;
/** 調号の説明（例：♯2つ：ファ・ド）。なければ「調号なし」 */
export function signatureText(f, naming = 'doremi') {
  if (!f) return '調号なし';
  const names = signatureLetters(f).map((li) => spelledName({ li, acc: 0 }, naming));
  return `${f > 0 ? '♯' : '♭'}${Math.abs(f)}つ：${names.join('・')}`;
}

/** 選べる調。F♯ と G♭ は同じ高さなので嬰ヘ長調だけ、C♯ は変ニ長調にする */
export const KEY_FIFTHS = [0, 1, 2, 3, 4, 5, 6, -5, -4, -3, -2, -1]; // 五度圏をひと回り
const BY_COUNT = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]; // 調号が少ない順
export const KEY_ORDERS = {
  count: { label: '調号が少ない順（ハ → ト → ヘ → ニ …）', list: BY_COUNT },
  fifths: { label: '五度圏をまわる（ハ → ト → ニ → イ …）', list: KEY_FIFTHS },
};
export const KEY_CHOICES = [
  ...Object.entries(KEY_ORDERS).map(([id, o]) => ({ id, label: o.label })),
  ...KEY_FIFTHS.map((f) => ({ id: `k${f}`, label: `${keyName(f)}・${keyName(f, true)}だけ（${f ? `${f > 0 ? '♯' : '♭'}${Math.abs(f)}つ` : '調号なし'}）` })),
];
// 「だんだん増える」：もとのオトバトルと同じ順（長 → 自然短 → 和声短 → 旋律短）で加わる
const GROW = ['major', 'major', 'natural', 'major', 'harmonic', 'major', 'melodic'];
export const TYPE_CHOICES = [
  { id: 'grow', label: 'だんだん増える' },
  ...Object.entries(SCALE_TYPES).map(([id, t]) => ({ id, label: t.label })),
];

/** ステージ n（1 から）の音階 */
export function scaleOfStage(n, { keys = 'count', type = 'grow' } = {}) {
  const i = Math.max(0, Math.floor(n) - 1);
  const list = KEY_ORDERS[keys]?.list;
  const one = /^k(-?\d+)$/.exec(keys);
  const f = one && KEY_FIFTHS.includes(Number(one[1])) ? Number(one[1]) : (list ?? BY_COUNT)[i % (list ?? BY_COUNT).length];
  return makeScale(f, type === 'grow' ? GROW[i % GROW.length] : type);
}

/** 音階 1 つ。up・down は 0〜7 度（7 = 1 オクターブ上の主音）の綴り */
export function makeScale(f, typeId = 'major') {
  let id = SCALE_TYPES[typeId] ? typeId : 'major';
  const build = (raise) => {
    const t = tonicOf(f, SCALE_TYPES[id].minor);
    return Array.from({ length: 8 }, (_, d) => {
      const li = mod(t.li + d, 7);
      return { d, li, acc: signatureAcc(f, li) + (raise[d % 7] ?? 0) };
    });
  };
  let up = build(SCALE_TYPES[id].up);
  // 重嬰（𝄪）が要る調では、譜読みの練習として重すぎるので自然短音階にする
  if (up.some((x) => x.acc > 1)) {
    id = 'natural';
    up = build({});
  }
  const T = SCALE_TYPES[id];
  return { fifths: f, type: id, minor: T.minor, name: keyName(f, T.minor), label: T.label, up, down: build(T.down) };
}

/** 音階の度（0〜7）を、その音部記号の五線に置く。1 オクターブが加線 1 本までに収まり、いちばん真ん中に来る高さ */
export function scaleStep(clef, scale, d) {
  const bottom = CLEFS[clef].bottom;
  const li = scale.up[0].li;
  for (let pos = -3; pos <= 3; pos++) if (letterIndex(bottom + pos) === li) return bottom + pos + d;
  return bottom + d; // ここには来ない（7 つ続きの中に、どの幹音もある）
}

// 群れごとの並び（度）。1 = 上り、2 = 下り、3 = 3 度ずつ（面ごとに上りと下り）
const run = (a, b) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => a + Math.sign(b - a) * i);
const THIRDS_UP = [0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 7];
const THIRDS_DOWN = [7, 5, 6, 4, 5, 3, 4, 2, 3, 1, 2, 0];
export function wavePlan(stage, wave) {
  if (wave === 1) return { label: '上り', down: false, list: run(0, 7) };
  if (wave === 2) return { label: '下り', down: true, list: run(7, 0) };
  const up = stage % 2 === 1;
  return { label: up ? '3度ずつ上る' : '3度ずつ下る', down: !up, list: up ? THIRDS_UP : THIRDS_DOWN };
}
/** ボスのフレーズ：音階を続けて n 音（端まで来たら折り返す） */
export function phrasePlan(rng, n) {
  let d = rng.int(8);
  let dir = rng.next() < 0.5 ? -1 : 1;
  const list = [];
  for (let i = 0; i < n; i++) {
    list.push({ d, down: dir < 0 });
    if (d + dir < 0 || d + dir > 7) dir = -dir;
    d += dir;
  }
  return list;
}

/** 白鍵と同じ高さの綴り（ミ♯・シ♯・ファ♭・ド♭）。譜読みの成績では扱っていないので、記録に数えない */
const oddSpelling = (li, acc) => (acc === 1 && (li === 2 || li === 6)) || (acc === -1 && (li === 0 || li === 3)) || Math.abs(acc) > 1;

/**
 * 五線の問題 1 つ（譜読みの生成器の make と同じ形）
 * @param o.fifths     調号
 * @param o.signature  true なら調号で読む：調号どおりの ♯・♭ は音符に付けない（調号と違うときだけ ♯・♭・♮）
 * @param o.answer     'name'（音名）か 'piano'（高さまで）
 * @param o.frame      { lo, hi } 札に入れる範囲
 * @param o.sound      鳴らす音（省けば書いた高さ）
 */
export function staffQuestion({ clef, step, acc = 0, fifths = 0, signature = false, answer = 'name', frame, sound }) {
  const midi = midiOfStep(step, acc);
  const li = letterIndex(step);
  const sig = signatureAcc(fifths, li);
  const q = {
    key: `${clef}:${step}:${acc}`,
    answer: answer === 'piano' ? String(midi) : String(mod(midi, 12)),
    prompt: { type: 'staff', clef, step, acc, frame },
    sound: sound ?? [{ midi: [midi], t: 0, d: 0.9 }],
    reveal: (naming) => spelledNoteOct(step, acc, naming),
    odd: oddSpelling(li, acc),
  };
  if (!signature) return q;
  // 結果の画面と復習では、調号が見えないので、♯・♭ の付いた形（plain）を使う
  return { ...q, plain: q, prompt: { ...q.prompt, acc: acc === sig ? 0 : acc, nat: acc === 0 && sig !== 0, real: acc } };
}

/**
 * 調号で読むフレーズ：同じ高さの音に、前の音の臨時記号がまだ効いているように見えるときは、本来の ♯・♭ を書き直す
 * （旋律短音階の上りから下りへ移るところなど）。♮ のほうは、描くときに付く（render/notation.js の naturalsFor）
 */
export function clarify(list) {
  const last = new Map();
  return list.map((q) => {
    const { step, real } = q.prompt;
    if (real === undefined) return q;
    const before = last.get(step);
    last.set(step, real);
    if (before === undefined || before === real || real === 0) return q;
    return { ...q, prompt: { ...q.prompt, acc: real, nat: false } };
  });
}

/** 鳴る高さ（MIDI 番号）を、調 f に合う綴りで五線の音にする */
export function spellMidi(midi, f = 0) {
  const pc = mod(midi, 12);
  let li = -1;
  let acc = 0;
  for (let i = 0; i < 7; i++) {
    const a = signatureAcc(f, i);
    if (mod(WHITE_PCS[i] + a, 12) === pc) [li, acc] = [i, a];
  }
  if (li < 0 && WHITE_PCS.includes(pc)) li = WHITE_PCS.indexOf(pc);
  else if (li < 0) {
    acc = f >= 0 ? 1 : -1;
    li = WHITE_PCS.indexOf(mod(pc - acc, 12));
  }
  return { step: (Math.floor((midi - acc) / 12) - 1) * 7 + li, acc };
}

/** 音の並びに、いちばん合う調号を当てる（MIDI ファイルに調号が無いとき）。weights = 高さの種類ごとの長さの合計（12 個） */
export function guessFifths(weights) {
  let best = 0;
  let bestScore = -Infinity;
  for (const f of BY_COUNT) {
    const inKey = new Set(WHITE_PCS.map((pc, li) => mod(pc + signatureAcc(f, li), 12)));
    const score = weights.reduce((s, w, pc) => s + (inKey.has(pc) ? w : -w), 0);
    if (score > bestScore + 1e-9) [best, bestScore] = [f, score]; // 同点なら調号の少ないほう
  }
  return best;
}
