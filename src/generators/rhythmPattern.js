// リズム練習：リズム譜を見て、音符のところで叩く
//
// 小節を「型（cell）」で埋めて作る。型は 1 拍か 2 拍ぶんの短いリズム（例: 八分音符 2 つ、裏拍、付点）。
// 長さは 1 拍を 12 とした数（ticks）。十六分 = 3、3連符の八分 = 4、6連符 = 2。
// 成績は型ごとに取るので、苦手な型を多めに出せる。
import { weakField } from './common.js';

/** 1 拍の長さ（ticks） */
export const BEAT = 12;

/**
 * 型：notes = [[長さ, 休符か]…]、level = 出てくる難しさ、kind = 「自分で組み合わせる」の組、w = 出やすさ、tuplet = 連符の数字
 * 新しい型は終わりに足す（段 1〜4 の候補の並びが変わると、前に配った「同じ問題」のリンクが違う問題になる）
 */
export const CELLS = [
  { id: 'q', label: '四分音符', notes: [[12, false]], level: 1, kind: 'q', w: 5 },
  { id: 'qr', label: '四分休符', notes: [[12, true]], level: 1, kind: 'q', w: 1.5, rest: true },
  { id: 'h', label: '二分音符', notes: [[24, false]], level: 1, kind: 'q', w: 2 },
  { id: 'hr', label: '二分休符', notes: [[24, true]], level: 1, kind: 'q', w: 0.6, rest: true },
  { id: 'e2', label: '八分音符 2 つ', notes: [[6, false], [6, false]], level: 2, kind: 'e', w: 4 },
  { id: 're', label: '裏拍（八分休符＋八分）', notes: [[6, true], [6, false]], level: 2, kind: 'e', w: 1.5, rest: true },
  { id: 'er', label: '八分＋八分休符', notes: [[6, false], [6, true]], level: 2, kind: 'e', w: 1, rest: true },
  { id: 'qde', label: '付点四分＋八分', notes: [[18, false], [6, false]], level: 3, kind: 'dot', w: 2 },
  { id: 'sync', label: 'シンコペーション（八分・四分・八分）', notes: [[6, false], [12, false], [6, false]], level: 3, kind: 'dot', w: 2 },
  { id: 'eds', label: '付点八分＋十六分', notes: [[9, false], [3, false]], level: 3, kind: 'dot', w: 2 },
  { id: 's4', label: '十六分音符 4 つ', notes: [[3, false], [3, false], [3, false], [3, false]], level: 4, kind: 's', w: 3 },
  { id: 'ess', label: '八分＋十六分 2 つ', notes: [[6, false], [3, false], [3, false]], level: 4, kind: 's', w: 2.5 },
  { id: 'sse', label: '十六分 2 つ＋八分', notes: [[3, false], [3, false], [6, false]], level: 4, kind: 's', w: 2.5 },
  { id: 'ses', label: '十六分・八分・十六分', notes: [[3, false], [6, false], [3, false]], level: 4, kind: 's', w: 1.5 },
  { id: 't3', label: '3連符', notes: [[4, false], [4, false], [4, false]], level: 5, kind: 't', w: 5, tuplet: 3 },
  { id: 't21', label: '3連符（四分＋八分）', notes: [[8, false], [4, false]], level: 5, kind: 't', w: 2.5, tuplet: 3 },
  { id: 't12', label: '3連符（八分＋四分）', notes: [[4, false], [8, false]], level: 5, kind: 't', w: 2, tuplet: 3 },
  { id: 'tr1', label: '3連符（1つめが休符）', notes: [[4, true], [4, false], [4, false]], level: 5, kind: 't', w: 1, rest: true, tuplet: 3 },
  { id: 'tr2', label: '3連符（2つめが休符）', notes: [[4, false], [4, true], [4, false]], level: 5, kind: 't', w: 1, rest: true, tuplet: 3 },
  { id: 'tr3', label: '3連符（3つめが休符）', notes: [[4, false], [4, false], [4, true]], level: 5, kind: 't', w: 1, rest: true, tuplet: 3 },
  { id: 'tq3', label: '2拍3連', notes: [[8, false], [8, false], [8, false]], level: 6, kind: 'tq', w: 3, tuplet: 3 },
  { id: 's6', label: '6連符', notes: [[2, false], [2, false], [2, false], [2, false], [2, false], [2, false]], level: 6, kind: 'six', w: 3, tuplet: 6 },
  { id: 'tss', label: '3連符の頭だけ十六分 2 つ', notes: [[2, false], [2, false], [4, false], [4, false]], level: 6, kind: 'six', w: 2, tuplet: 3 },
];
const BY_ID = Object.fromEntries(CELLS.map((c) => [c.id, c]));
const ticksOf = (c) => c.notes.reduce((s, [t]) => s + t, 0);
/** 型を譜面の音符にする */
const notesOf = (c) => c.notes.map(([ticks, rest], i) => ({ ticks, rest, cell: c.id, cellStart: i === 0, ...(c.tuplet && { tuplet: c.tuplet }) }));

/** 前の型の終わりの音と、後ろの型の頭の音をつなげるか：休符はつながない・1 音どうしはつながない */
const canTie = (a, b) => !a.notes.at(-1)[1] && !b.notes[0][1] && (a.notes.length > 1 || b.notes.length > 1);
/** タイのカードの番号：同じ小節の中なら e2~e2、小節線をまたぐなら e2~|e2 */
const tieId = (a, b, across) => `${a}~${across ? '|' : ''}${b}`;

/**
 * 型 1 つか、タイでつながった 2 つの型（tieId の番号）のカード（modes/rhythmCards.js）
 * くり返して叩くので、間隔 gap は前のくり返しの終わりの音からも数える（つながれた音も、書いてある音符として数える）
 * @returns {{ id, label, beats: 1〜4, bar: 1 小節の拍, barline?: 小節線のすぐあとの拍, notes, onsets: [{ beat, gap }] } | null}
 *   叩く音の無い型（休符だけ）・つなげない組・知らない id は null
 */
export function cardOf(id) {
  const [front, back] = String(id).split(/~\|?/);
  const tie = back !== undefined;
  const cells = (tie ? [front, back] : [front]).map((k) => BY_ID[k]);
  if (cells.some((c) => !c)) return null;
  const across = String(id).includes('|');
  if (tie && (!canTie(...cells) || id !== tieId(front, back, across))) return null;
  const notes = cells.flatMap(notesOf);
  if (tie) notes[cells[0].notes.length].tied = true;
  if (notes.every((n) => n.rest)) return null;
  const onsets = [];
  let pos = 0;
  notes.forEach((n, i) => {
    if (!n.rest && !n.tied) onsets.push({ beat: pos / BEAT, gap: Math.min(notes.at(i - 1).ticks, n.ticks) / BEAT });
    pos += n.ticks;
  });
  const beats = pos / BEAT;
  return {
    id, beats, notes, onsets,
    label: tie ? `タイ：${cells.map((c) => c.label).join(' → ')}${across ? '（小節をまたぐ）' : ''}` : cells[0].label,
    bar: beats === 3 ? 3 : 4,
    ...(across && { barline: ticksOf(cells[0]) / BEAT }),
  };
}

/** 始める前の画面から開くタイのカード（やさしい順） */
export const TIE_CARDS = [
  'q~e2', 'e2~q', 'e2~e2', 'e2~|q', 'q~|e2', 'e2~|e2', 'h~|e2', 'qde~e2', 'qde~|e2', 'eds~|e2', 'sync~|q', 'q~|s4', 'ess~e2',
  's4~|q', 's4~|s4', 'q~|t3', 't3~q', 't3~t3', 't3~|t3', 'tq3~|e2', 's6~|q', 'tq3~|tq3',
];
/** そのうち、前後の型がどちらも cells にあるもの。多ければ難しいほうから max 枚（並びはやさしい順のまま） */
export const tieCardsFor = (cells, max = 8) => TIE_CARDS.filter((id) => id.split(/~\|?/).every((c) => cells.includes(c))).slice(-max);

const LEVELS = {
  1: '四分と二分',
  2: '八分音符も',
  3: '付点・シンコペーションも',
  4: '十六分音符も',
  5: '3連符も',
  6: '2拍3連・6連符も',
};
/** 遊びながら変える帯に出す、短い名前 */
const LIVE_LEVELS = [
  { id: '1', label: '四分・二分' }, { id: '2', label: '八分音符' }, { id: '3', label: '付点も' },
  { id: '4', label: '十六分も' }, { id: '5', label: '3連符も' }, { id: '6', label: '6連符も' },
];
/** 段を使わず、組（kinds）を自分で選ぶときの level */
export const PICK = 'pick';
const KINDS = [
  { id: 'q', label: '四分・二分' },
  { id: 'e', label: '八分音符' },
  { id: 'dot', label: '付点・シンコペーション' },
  { id: 's', label: '十六分音符' },
  { id: 't', label: '3連符' },
  { id: 'tq', label: '2拍3連' },
  { id: 'six', label: '6連符' },
];
const kindsOf = (s) => KINDS.filter((k) => s.kinds?.includes(k.id)); // 並びはいつも定義の順

const TIE_RATE = 1 / 4;

/**
 * となり合う型の終わりの音と次の頭の音を、ところどころタイでつなぐ（つないだ先の音に tied を付ける）
 * 休符はつながない・1 音どうしはつながない・続けてつながない・どの小節にも叩く音を 1 つは残す
 */
function addTies(measures, rng) {
  const cells = []; // 並び順の型 { first, last, size, left: その小節の、まだ叩く音の数 }
  for (const notes of measures) {
    const left = { n: notes.filter((n) => !n.rest).length };
    for (const n of notes) {
      if (n.cellStart) cells.push({ first: n, last: n, size: 1, left });
      else Object.assign(cells.at(-1), { last: n, size: cells.at(-1).size + 1 });
    }
  }
  for (let i = 1; i < cells.length; i++) {
    const [a, b] = [cells[i - 1], cells[i]];
    if (a.last.rest || b.first.rest || (a.size < 2 && b.size < 2) || a.first.tied || b.left.n < 2) continue;
    if (rng.next() >= TIE_RATE) continue;
    b.first.tied = true;
    b.left.n--;
  }
}

export const rhythmPattern = {
  id: 'rhythmPattern',
  title: 'リズム練習',
  space: 'rhythm-cell',
  defaults: { level: '2', kinds: ['q', 'e', 't'], time: '4', measures: '2', rests: true, ties: false, weak: false },

  presets: [
    { label: 'はじめ（四分・二分）', values: { level: '1', rests: false } },
    { label: '八分音符', values: { level: '2' } },
    { label: '付点・シンコペーション', values: { level: '3' } },
    { label: '十六分音符', values: { level: '4' } },
    { label: '3連符', values: { level: PICK, kinds: ['q', 'e', 't'] } },
    { label: 'ぜんぶ', values: { level: '6' } },
  ],

  fields: () => [
    { key: 'level', type: 'segmented', label: '出てくるリズム', options: [...Object.entries(LEVELS).map(([id, label]) => ({ id, label })), { id: PICK, label: '自分で組み合わせる' }] },
    {
      key: 'kinds', type: 'multi', label: '組み合わせるリズム', min: 1, options: KINDS, show: (s) => s.level === PICK,
      note: '例：八分音符と 3連符だけにすると、2 等分と 3 等分の切り替えを練習できます。拍が余るところは四分音符で埋めます',
    },
    { key: 'time', type: 'segmented', label: '拍子', options: [{ id: '2', label: '2/4' }, { id: '3', label: '3/4' }, { id: '4', label: '4/4' }] },
    { key: 'measures', type: 'segmented', label: '小節の数', options: [{ id: '1', label: '1小節' }, { id: '2', label: '2小節' }, { id: '4', label: '4小節' }] },
    { key: 'rests', type: 'toggle', label: '休符を入れる' },
    { key: 'ties', type: 'toggle', label: 'タイでつなぐ', note: 'ところどころで、となりの音とつなぎます。つながれた音は叩かず、のばしたままにします' },
    { ...weakField, label: '苦手なリズムを多めに出す' },
  ],

  live: [
    {
      key: 'level', label: '難しさ',
      options: LIVE_LEVELS,
      text: (v) => (v === PICK ? '自分で選択' : LIVE_LEVELS.find((o) => o.id === v)?.label ?? ''),
    },
  ],
  /** 「自分で組み合わせる」が段のどのあたりか：選んだうちいちばん難しい組の、すぐ下（＋ でその段、− で 1 つやさしい段へ） */
  pickRank: (s) => Math.max(1, ...CELLS.filter((c) => s.kinds?.includes(c.kind)).map((c) => c.level)) - 1.5,

  /** いまの設定で出る型 */
  pool: (s) => CELLS
    .filter((c) => (s.level === PICK ? s.kinds?.includes(c.kind) : c.level <= Number(s.level)) && (s.rests || !c.rest))
    .map((c) => ({ key: c.id, ...c })),
  allKeys: () => CELLS.map((c) => c.id),

  make(s, ctx) {
    const { rng, weight } = ctx;
    const pool = this.pool(s);
    const beats = Number(s.time);
    const measures = [];
    const cellsUsed = [];
    for (let m = 0; m < Number(s.measures); m++) {
      const notes = [];
      let left = beats * BEAT;
      let tries = 0;
      while (left > 0) {
        // 残りの拍に入る型だけ。2 拍の型は拍の頭から
        const fit = pool.filter((c) => ticksOf(c) <= left);
        // 1 小節が休符だらけにならないよう、休符の型は音のある型のあとだけ
        const hasNote = notes.some((n) => !n.rest);
        const cands = fit.filter((c) => !c.rest || hasNote || tries > 6);
        tries++;
        const pickFrom = cands.length ? cands : fit;
        // 入る型が無いとき（2拍3連だけを選んだ 3/4 の残り 1 拍など）は四分音符で埋める
        const c = pickFrom.length ? rng.weighted(pickFrom, (x) => x.w * (s.weak && weight ? weight(x.key) : 1)) : BY_ID.q;
        notes.push(...notesOf(c));
        cellsUsed.push(c.id);
        left -= ticksOf(c);
      }
      // 小節が全部休符なら、頭を四分音符にする
      if (!notes.some((n) => !n.rest)) {
        notes.splice(0, notes.length, ...notes.map((n, i) => (i === 0 ? { ...n, rest: false, cell: 'q' } : n)));
      }
      measures.push(notes);
    }
    // 型を並べ終えてからつなぐ（タイがオフなら乱数を使わないので、前と同じ問題になる）
    if (s.ties) addTies(measures, rng);
    // 叩く時刻（拍）：休符でなく、前の音からつながれてもいない音符の頭
    // 連符の型には、譜面でとなりの音（休符・つながれた音も数える）までの近いほうの間隔 gap（拍）を付ける。判定の幅を決めるのに使う
    // 頭がつながれた型の音には、そのタイのカードの番号 tie を付ける。つながれた先の音（叩かない）は ties に並べる
    const onsets = [];
    const ties = [];
    let pos = 0;
    let before = null; // ひとつ前の音
    let tie = null; // いまの型の頭がつながれていれば、カードの番号
    measures.forEach((notes, mi) => notes.forEach((n, ni) => {
      if (n.cellStart) tie = n.tied ? tieId(before.cell, n.cell, ni === 0) : null;
      if (n.tied) ties.push({ beat: pos / BEAT, id: tie });
      else if (!n.rest) {
        onsets.push({ beat: pos / BEAT, measure: mi, index: ni, cell: n.cell, ...(n.tuplet && { gap: Math.min(before?.ticks ?? Infinity, n.ticks) / BEAT }), ...(tie && { tie }) });
      }
      pos += n.ticks;
      before = n;
    }));
    return {
      key: cellsUsed.join(','),
      prompt: { type: 'rhythm', beats, measures },
      onsets,
      ties,
      cells: [...new Set(cellsUsed)],
      reveal: () => '',
    };
  },

  answerPad: () => ({ type: 'tap' }), // 叩くボタン 1 つ（modes/tap.js）
  keyLabel: (key) => BY_ID[key]?.label ?? key,
  answerLabel: (id) => id,
  summary: (s) => `${s.level === PICK ? kindsOf(s).map((k) => k.label).join('＋') : LEVELS[s.level]}／${s.time}/4・${s.measures}小節${s.ties ? '・タイ' : ''}`,
  // 自己ベストの鍵。段でタイがオフのときの書式は 2.6.0 から変えない
  signature: (s) => `${s.level}|${s.time}|${s.measures}|${s.rests ? 'r' : ''}${s.level === PICK ? `|${kindsOf(s).map((k) => k.id).join('+')}` : ''}${s.ties ? '|tie' : ''}`,
};

export const cellById = (id) => BY_ID[id];
