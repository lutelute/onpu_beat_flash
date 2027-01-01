// 標準 MIDI ファイル（.mid・.midi・.kar）を読む。外のライブラリは使わない。画面にも保存にも触らない
//
// 読むもの：音符（チャンネルごと）・楽器の番号・曲名・テンポ・調号・拍子。そのほかは読み飛ばす。
// ファイルは人が選んだもので、壊れていることも、わざとおかしく作られていることもある。長さは必ず残りの大きさと比べ、
// 音符の数にも上限を置く。読めないときは、人が読める文の Error を投げる。
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_NOTES = 60000; // 1 ファイルで読む音符の上限（これより長いところは読まない）
const MAX_TRACKS = 256;

class Reader {
  constructor(bytes, pos = 0, end = bytes.length) {
    this.b = bytes;
    this.p = pos;
    this.end = Math.min(end, bytes.length);
  }
  get left() {
    return this.end - this.p;
  }
  u8() {
    if (this.p >= this.end) throw new Error('MIDI ファイルが途中で切れています');
    return this.b[this.p++];
  }
  u16() {
    return (this.u8() << 8) | this.u8();
  }
  u32() {
    return this.u16() * 65536 + this.u16();
  }
  /** 可変長の数（最大 4 バイト） */
  vlq() {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const c = this.u8();
      v = v * 128 + (c & 0x7f);
      if (!(c & 0x80)) return v;
    }
    throw new Error('MIDI ファイルの長さの書き方が壊れています');
  }
  id() {
    return String.fromCharCode(this.u8(), this.u8(), this.u8(), this.u8());
  }
  take(n) {
    if (n > this.left) throw new Error('MIDI ファイルが途中で切れています');
    const s = this.b.subarray(this.p, this.p + n);
    this.p += n;
    return s;
  }
}

/** 曲名など。日本語のファイルは UTF-8 か Shift_JIS のどちらか */
function decodeText(bytes) {
  for (const [enc, fatal] of [['utf-8', true], ['shift_jis', true], ['latin1', false]]) {
    try {
      // 制御文字は消す（名前として画面に出すため）
      // eslint-disable-next-line no-control-regex
      return new TextDecoder(enc, { fatal }).decode(bytes).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').trim().slice(0, 80);
    } catch {
      /* 次の文字の形で */
    }
  }
  return '';
}

/**
 * @param {ArrayBuffer|Uint8Array} data
 * @returns {{ ppq: number, tracks: Array<{ name: string, channel: number, program?: number, notes: Array<{ t: number, d: number, midi: number, vel: number }> }>,
 *   tempos: Array<{ t: number, bpm: number }>, key: { fifths: number, minor: boolean } | null, meter: { num: number, den: number }, title: string }}
 *   t・d は拍（4 分音符 = 1）
 */
export function parseMidi(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length > MAX_FILE_BYTES) throw new Error('ファイルが大きすぎます（4MB まで）');
  // RIFF の入れ物（.rmi）なら、中の MThd から
  let start = 0;
  if (bytes.length > 24 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF') {
    for (let i = 8; i < Math.min(bytes.length - 4, 512); i++) {
      if (bytes[i] === 0x4d && bytes[i + 1] === 0x54 && bytes[i + 2] === 0x68 && bytes[i + 3] === 0x64) {
        start = i;
        break;
      }
    }
  }
  const r = new Reader(bytes, start);
  if (r.left < 14 || r.id() !== 'MThd') throw new Error('MIDI ファイルではないようです（.mid を選んでください）');
  const headLen = r.u32();
  if (headLen < 6) throw new Error('MIDI ファイルの先頭が壊れています');
  const head = new Reader(r.take(headLen));
  const format = head.u16();
  head.u16(); // トラックの数（実際に入っている分を読むので使わない）
  const division = head.u16();
  if (format > 2) throw new Error('この形の MIDI ファイルには対応していません');
  // 時間の単位：ふつうは 4 分音符あたりの数。映像用（SMPTE）は 1 秒あたりの数なので、テンポ 120 の拍に直す
  const smpte = (division & 0x8000) !== 0;
  const ppq = smpte ? Math.max(1, ((256 - (division >> 8)) * (division & 0xff)) / 2) : division;
  if (!(ppq > 0)) throw new Error('MIDI ファイルの時間の単位が読めません');

  const tracks = [];
  const tempos = [];
  let key = null;
  let meter = null;
  let title = '';
  let total = 0;
  const programs = new Map(); // チャンネル → はじめの楽器の番号（音符とは別のトラックに書いてあるファイルのため）
  for (let n = 0; r.left >= 8 && n < MAX_TRACKS; n++) {
    const id = r.id();
    const len = Math.min(r.u32(), r.left); // 長さが大きすぎても、あるところまでは読む
    const body = r.take(len);
    if (id !== 'MTrk') continue;
    const tr = readTrack(new Reader(body), ppq, MAX_NOTES - total);
    if (!smpte) tempos.push(...tr.tempos);
    key ??= tr.key;
    meter ??= tr.meter;
    if (n === 0) title = tr.name;
    for (const [channel, program] of tr.programs) if (!programs.has(channel)) programs.set(channel, program);
    for (const [channel, notes] of tr.channels) {
      total += notes.length;
      tracks.push({ name: tr.name, channel, program: tr.programs.get(channel), notes: notes.sort((a, b) => a.t - b.t || a.midi - b.midi) });
    }
  }
  for (const t of tracks) t.program ??= programs.get(t.channel);
  tempos.sort((a, b) => a.t - b.t);
  if (!tempos.length || tempos[0].t > 0) tempos.unshift({ t: 0, bpm: 120 });
  return { ppq, tracks, tempos, key, meter: meter ?? { num: 4, den: 4 }, title };
}

function readTrack(r, ppq, room) {
  const channels = new Map(); // チャンネル → 音符
  const open = new Map(); // 鳴っている音：チャンネル*128+高さ → [音符]
  const out = { name: '', channels, programs: new Map(), tempos: [], key: null, meter: null };
  let tick = 0;
  let status = 0;
  let count = 0;
  const off = (k) => {
    const n = open.get(k)?.shift();
    if (n) n.d = Math.max(0.05, tick / ppq - n.t);
  };
  try {
    while (r.left > 0) {
      tick += r.vlq();
      let b = r.u8();
      if (b === 0xff) {
        const type = r.u8();
        const data = r.take(r.vlq());
        if (type === 0x2f) break;
        if (type === 0x03 && !out.name) out.name = decodeText(data);
        else if (type === 0x51 && data.length >= 3) {
          const us = (data[0] << 16) | (data[1] << 8) | data[2];
          if (us > 0) out.tempos.push({ t: tick / ppq, bpm: Math.min(400, Math.max(10, 6e7 / us)) });
        } else if (type === 0x58 && data.length >= 2) out.meter ??= { num: Math.max(1, data[0]), den: 2 ** Math.min(6, data[1]) };
        else if (type === 0x59 && data.length >= 2) {
          const f = data[0] > 127 ? data[0] - 256 : data[0];
          if (Math.abs(f) <= 7) out.key ??= { fifths: f, minor: data[1] === 1 };
        }
        continue;
      }
      if (b === 0xf0 || b === 0xf7) {
        r.take(r.vlq());
        continue;
      }
      let d1;
      if (b & 0x80) {
        if (b >= 0xf0) throw new Error('MIDI ファイルに読めない命令があります');
        status = b;
        d1 = r.u8();
      } else {
        if (!status) throw new Error('MIDI ファイルに読めない命令があります');
        d1 = b; // 命令の省略（前と同じ）
      }
      const cmd = status >> 4;
      const ch = status & 15;
      const d2 = cmd === 0xc || cmd === 0xd ? 0 : r.u8();
      if (cmd === 0xc && !channels.has(ch)) out.programs.set(ch, d1 & 0x7f); // 音符が始まったあとの持ち替えは見ない
      if (cmd !== 9 && cmd !== 8) continue;
      const midi = d1 & 0x7f;
      const k = ch * 128 + midi;
      if (cmd === 9 && d2 > 0) {
        if (count >= room) break;
        count++;
        const note = { t: tick / ppq, d: 0, midi, vel: d2 & 0x7f };
        if (!channels.has(ch)) channels.set(ch, []);
        channels.get(ch).push(note);
        if (!open.has(k)) open.set(k, []);
        open.get(k).push(note);
      } else off(k);
    }
  } catch (e) {
    // 終わりのほうが壊れていても、そこまでに音符があれば使う
    if (!count) throw e;
  }
  for (const list of open.values()) for (const n of list) n.d = Math.max(0.25, Math.min(4, tick / ppq - n.t));
  return out;
}
