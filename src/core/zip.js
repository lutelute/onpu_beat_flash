// zip の中のファイルを読む（圧縮した楽譜 .mxl 用）。戻すのはブラウザの DecompressionStream。外のライブラリは使わない
// 長さは必ず残りの大きさと比べ、戻したあとの大きさにも上限を置く
const MAX_ENTRIES = 1000;
const broken = () => new Error('圧縮した楽譜のファイルが壊れています');

/** @returns [{ name, method, size: 縮めた大きさ, at: 中身の見出しの場所 }] */
export function zipList(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // 終わりの見出しを、後ろから探す（その後ろに書ける覚え書きは 64KB まで）
  let end = bytes.length - 22;
  const stop = Math.max(0, end - 65536);
  while (end >= stop && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < stop || end < 0) throw broken();
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  if (count > MAX_ENTRIES) throw broken();
  const out = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== 0x02014b50) throw broken();
    const [nameLen, extra, note] = [28, 30, 32].map((o) => v.getUint16(p + o, true));
    if (p + 46 + nameLen > bytes.length) throw broken();
    out.push({
      name: new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen)),
      locked: (v.getUint16(p + 8, true) & 1) === 1, method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true),
    });
    p += 46 + nameLen + extra + note;
  }
  return out;
}

/** 1 つを戻す。max より大きくなるものは読まない */
export async function unzip(bytes, { at, size, method, locked }, max) {
  if (locked) throw new Error('鍵のかかったファイルは読めません');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (at + 30 > bytes.length || v.getUint32(at, true) !== 0x04034b50) throw broken();
  const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
  if (from + size > bytes.length) throw broken();
  const body = bytes.subarray(from, from + size);
  if (method === 0) {
    if (body.length > max) throw new Error('楽譜のファイルが大きすぎます');
    return body;
  }
  if (method !== 8) throw broken();
  if (typeof DecompressionStream === 'undefined') throw new Error('このブラウザでは、圧縮した楽譜（.mxl）を読めません。.musicxml で書き出してください');
  const reader = new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let total = 0;
  for (;;) {
    let step;
    try {
      step = await reader.read();
    } catch {
      throw broken();
    }
    if (step.done) break;
    total += step.value.length;
    if (total > max) {
      reader.cancel().catch(() => {});
      throw new Error('楽譜のファイルが大きすぎます');
    }
    parts.push(step.value);
  }
  const out = new Uint8Array(total);
  let p = 0;
  for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}
