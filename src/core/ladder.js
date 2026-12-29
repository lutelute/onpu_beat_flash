// 遊びながら変えられる設定の「段」（画面にも音にも触らない）
//   段 = [{ id: 設定に入る値, label }]。やさしい順に並べる。値は文字・数・配列（出す種類の組み合わせ）のどれか
//   途中で段を変えた回の記録は、答えたときの設定のうち、いちばんやさしいものとして残す（テンポは、いちばん遅いところ）

const sameValue = (a, b) => (Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x) => b.includes(x)) : a === b);
const sizeOf = (v) => (Array.isArray(v) ? v.length : typeof v === 'number' ? v : NaN);

/** 値が段の何番めか（0 から）。段に無い値（自分で選んだ組み合わせや、半端な数）は、段と段の間（0.5 きざみ）で返す */
export function rankOf(options, value) {
  const i = options.findIndex((o) => sameValue(o.id, value));
  if (i >= 0) return i;
  const v = sizeOf(value);
  const sizes = options.map((o) => sizeOf(o.id));
  if (Number.isNaN(v) || sizes.some(Number.isNaN)) return 0;
  const rising = sizes.at(-1) >= sizes[0];
  return sizes.filter((s) => (rising ? s < v : s > v)).length - 0.5;
}

/** n 段ぶん動かした先の値（n は ±）。端まで来ていれば undefined */
export function stepFrom(options, rank, n) {
  const from = n > 0 ? Math.floor(rank) : Math.ceil(rank);
  const to = Math.min(options.length - 1, Math.max(0, from + n));
  return n > 0 ? (to > rank ? options[to].id : undefined) : to < rank ? options[to].id : undefined;
}

/** 使った設定の並び → 項目ごとに、いちばんやさしい値だけを集めたもの（空なら {}） */
export function easiest(used, ladders) {
  const out = {};
  if (!used.length) return out;
  for (const [key, options] of Object.entries(ladders)) {
    out[key] = used.map((u) => u[key]).reduce((a, b) => (rankOf(options, b) < rankOf(options, a) ? b : a));
  }
  return out;
}

/** 使った段の書き方：変えなければ「ふつう」、変えたら「やさしい〜むずかしい」 */
export function spanText(used, options, label = (v) => options.find((o) => sameValue(o.id, v))?.label ?? '') {
  const vs = [...used].sort((a, b) => rankOf(options, a) - rankOf(options, b));
  if (!vs.length) return '';
  const [a, b] = [label(vs[0]), label(vs.at(-1))];
  return a === b ? a : `${a}〜${b}`;
}
