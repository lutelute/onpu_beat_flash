// 小さな XML の読み手（楽譜のファイル用）。画面の無いところ（node --test）でも同じに動くように、自分で読む
// 人が選んだファイルなので、DTD と実体参照は展開しない（決まった 5 つと文字番号だけ）。大きさ・深さ・数に上限を置く
const MAX_DEPTH = 64;
const MAX_NODES = 3_000_000;
const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const plain = (s) => (s.includes('&') ? s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w+);/gi, (all, name) => {
  if (name[0] !== '#') return NAMED[name] ?? '';
  const n = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '';
}) : s);

const broken = () => new Error('楽譜のファイルが途中で切れているか、壊れています');

/**
 * @returns いちばん外の要素 { name, attrs, kids: [要素], text }（text は、その要素にじかに書かれた文字だけ）
 */
export function readXml(src) {
  const top = { name: '', attrs: {}, kids: [], text: '' };
  const stack = [top];
  let count = 0;
  let p = 0;
  while (p < src.length) {
    const lt = src.indexOf('<', p);
    const text = src.slice(p, lt < 0 ? src.length : lt);
    if (text.trim()) stack.at(-1).text += plain(text);
    if (lt < 0) break;
    const skip = (open, close) => {
      if (!src.startsWith(open, lt)) return false;
      const end = src.indexOf(close, lt + open.length);
      if (end < 0) throw broken();
      p = end + close.length;
      return true;
    };
    if (skip('<!--', '-->') || skip('<?', '?>')) continue;
    if (src.startsWith('<![CDATA[', lt)) {
      skip('<![CDATA[', ']]>');
      stack.at(-1).text += src.slice(lt + 9, p - 3);
      continue;
    }
    if (src.startsWith('<!', lt)) { // DOCTYPE：中の [ … ] ごと読み飛ばす
      const end = src.indexOf('>', lt);
      const inner = src.indexOf('[', lt);
      if (inner > 0 && inner < end) {
        const close = /\]\s*>/g;
        close.lastIndex = inner;
        const m = close.exec(src);
        if (!m) throw broken();
        p = m.index + m[0].length;
      } else if (end < 0) throw broken();
      else p = end + 1;
      continue;
    }
    // 札の終わり。引用符の中の > は数えない
    let gt = lt + 1;
    for (let quote = ''; gt < src.length; gt++) {
      const c = src[gt];
      if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
    }
    if (gt >= src.length) throw broken();
    p = gt + 1;
    if (src[lt + 1] === '/') {
      const name = src.slice(lt + 2, gt).trim();
      if (stack.length < 2 || stack.at(-1).name !== name) throw broken();
      stack.pop();
      continue;
    }
    const self = src[gt - 1] === '/';
    const body = src.slice(lt + 1, self ? gt - 1 : gt);
    const name = /^[^\s]+/.exec(body)?.[0];
    if (!name) throw broken();
    if (++count > MAX_NODES) throw new Error('楽譜のファイルが大きすぎます');
    const el = { name, attrs: {}, kids: [], text: '' };
    if (body.length > name.length) for (const m of body.slice(name.length).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.attrs[m[1]] = plain(m[2] ?? m[3]);
    stack.at(-1).kids.push(el);
    if (self) continue;
    stack.push(el);
    if (stack.length > MAX_DEPTH) throw new Error('楽譜のファイルの形が複雑すぎて読めません');
  }
  if (stack.length !== 1 || !top.kids.length) throw broken();
  return top.kids[0];
}

/** じかの子のうち、その名前のもの（はじめの 1 つ・全部）、その文字・数 */
export const kid = (el, name) => el?.kids.find((k) => k.name === name);
export const kidsOf = (el, name) => el?.kids.filter((k) => k.name === name) ?? [];
export const textOf = (el, name) => (name ? kid(el, name) : el)?.text.trim() ?? '';
export const numOf = (el, name, or = NaN) => {
  const s = textOf(el, name);
  return s !== '' && Number.isFinite(Number(s)) ? Number(s) : or;
};
