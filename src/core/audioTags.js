// 音源のファイルの種類の見分けと、中に書いてある題・歌手（ID3v1・v2 と MP4）。画像は読まない。画面にも保存にも触らない
const EXTS = ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus', 'mp4', 'mov'];
const extOf = (name) => /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '';

/** 名前か種類か中身から、音源のファイルか。head は、はじめの 12 バイト（あれば） */
export function isAudio(name = '', type = '', head = null) {
  if (EXTS.includes(extOf(name))) return true;
  if (/^(audio|video)\//.test(type) && !/midi?$/.test(type)) return true;
  if (!head || head.length < 12) return false;
  const s = String.fromCharCode(...head.subarray(0, 12));
  return s.startsWith('ID3') || s.startsWith('fLaC') || s.startsWith('OggS') || s.slice(4, 8) === 'ftyp' || (s.startsWith('RIFF') && s.slice(8) === 'WAVE');
}

const tidy = (s) => s.replace(/\0[\s\S]*$/, '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 100);
const decode = (name, bytes, fatal = false) => new TextDecoder(name, { fatal }).decode(bytes);
/** 古い形の字：ラテン文字のほかは、日本のソフトが書いた Shift_JIS のことが多い */
function oldText(bytes) {
  if (bytes.every((b) => b < 0x80)) return decode('utf-8', bytes);
  for (const name of ['utf-8', 'shift_jis']) {
    try {
      return decode(name, bytes, true);
    } catch { /* 次の読み方 */ }
  }
  return decode('windows-1252', bytes);
}
function textFrame(bytes) {
  const body = bytes.subarray(1);
  if (bytes[0] === 1) return decode(body[0] === 0xfe && body[1] === 0xff ? 'utf-16be' : 'utf-16le', body[0] === 0xfe || body[0] === 0xff ? body.subarray(2) : body);
  if (bytes[0] === 2) return decode('utf-16be', body);
  if (bytes[0] === 3) return decode('utf-8', body);
  return oldText(body);
}

function readId3(b) {
  const out = {};
  const safe = (i) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
  const big = (d, i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
  const ver = b[3];
  const end = Math.min(b.length, 10 + safe(6));
  let data = b.subarray(10, end);
  if (b[5] & 0x80 && ver < 4) {
    // 0xFF のあとに足してある 0 を外す
    const plain = new Uint8Array(data.length);
    let n = 0;
    for (let i = 0; i < data.length; i++) { plain[n++] = data[i]; if (data[i] === 0xff && data[i + 1] === 0) i++; }
    data = plain.subarray(0, n);
  }
  const syncsafe = (i) => (data[i] << 21) | (data[i + 1] << 14) | (data[i + 2] << 7) | data[i + 3];
  let at = 0;
  if (b[5] & 0x40 && ver > 2) at = ver === 4 ? syncsafe(0) : big(data, 0) + 4; // 拡張の頭
  const idLen = ver === 2 ? 3 : 4;
  const headLen = ver === 2 ? 6 : 10;
  const want = ver === 2 ? { TT2: 'title', TP1: 'artist' } : { TIT2: 'title', TPE1: 'artist' };
  while (at + headLen < data.length && data[at]) {
    const id = String.fromCharCode(...data.subarray(at, at + idLen));
    const size = ver === 2 ? (data[at + 3] << 16) | (data[at + 4] << 8) | data[at + 5] : ver === 4 ? syncsafe(at + 4) : big(data, at + 4);
    const from = at + headLen;
    if (!/^[A-Z0-9]+$/.test(id) || from + size > data.length) break;
    if (want[id] && size > 1) out[want[id]] = tidy(textFrame(data.subarray(from, from + size)));
    at = from + size;
  }
  return out;
}

/** MP4 の箱をたどる（moov → udta → meta → ilst → 題・歌手） */
function readMp4(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = {};
  const walk = (from, to, path) => {
    for (let at = from; at + 8 <= to;) {
      let size = view.getUint32(at);
      let head = 8;
      const id = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
      if (size === 1 && at + 16 <= to) { size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12); head = 16; }
      if (size === 0) size = to - at;
      if (size < head || at + size > to) return;
      const body = at + head;
      if (id === path[0]) {
        if (path.length === 1) readList(body, at + size);
        else {
          // meta は、あいだに 4 バイトある形と無い形がある
          const gap = id === 'meta' && String.fromCharCode(...b.subarray(body + 4, body + 8)) !== 'hdlr' ? 4 : 0;
          walk(body + gap, at + size, path.slice(1));
        }
      }
      at += size;
    }
  };
  const readList = (from, to) => {
    for (let at = from; at + 24 <= to;) {
      const size = view.getUint32(at);
      if (size < 8 || at + size > to) return;
      const id = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
      const key = { '\xa9nam': 'title', '\xa9ART': 'artist' }[id];
      if (key) {
        const len = view.getUint32(at + 8); // 中の data の箱
        if (len >= 16 && at + 8 + len <= to) out[key] = tidy(decode('utf-8', b.subarray(at + 24, at + 8 + len)));
      }
      at += size;
    }
  };
  walk(0, b.length, ['moov', 'udta', 'meta', 'ilst']);
  return out;
}

/** @returns {{ title, artist }} 無ければファイル名を題にする。壊れていても例外にしない */
export function tagsOf(b, fileName = '') {
  let tags = {};
  try {
    const s = String.fromCharCode(...b.subarray(0, 12));
    if (s.startsWith('ID3')) tags = readId3(b);
    else if (s.slice(4, 8) === 'ftyp') tags = readMp4(b);
    if (!tags.title && b.length > 128 && String.fromCharCode(...b.subarray(b.length - 128, b.length - 125)) === 'TAG') {
      const old = (from, n) => tidy(oldText(b.subarray(b.length - 128 + from, b.length - 128 + from + n).filter((c, i, a) => a.indexOf(0) < 0 || i < a.indexOf(0))));
      tags = { title: old(3, 30), artist: tags.artist || old(33, 30) };
    }
  } catch { /* 読めないところは、無いものとして扱う */ }
  const name = fileName.normalize('NFC').replace(/\.[^.]+$/, '').trim(); // Mac のファイル名は、濁点が別の字になっている
  return { title: (tags.title || name || '読み込んだ曲').slice(0, 60), artist: (tags.artist ?? '').slice(0, 60) };
}

/** 同じファイルかを見分ける番号（この端末の中だけで使う） */
export function printOf(b) {
  let a = 0x811c9dc5;
  const step = Math.max(1, Math.floor(b.length / 200000));
  for (let i = 0; i < b.length; i += step) a = Math.imul(a ^ b[i], 0x01000193) >>> 0;
  return `${b.length.toString(36)}-${a.toString(36)}`;
}
