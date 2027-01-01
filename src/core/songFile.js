// 読み込むファイルの種類を中身で見分け、曲にする（MIDI・MusicXML・圧縮した MusicXML）。画面にも保存にも触らない
import { MAX_FILE_BYTES, parseMidi } from './midiFile.js';
import { ASK_EXPORT, decodeXml, parseMusicXml, readMxl } from './musicXml.js';
import { songFromMidi } from './songs.js';

const MAX_TEXT_BYTES = 24 * 1024 * 1024; // 圧縮していない楽譜は大きい

/** ファイルの大きさの上限を、読む前に見る */
export function checkSize(size, name = '') {
  const text = /\.(musicxml|xml)$/i.test(name);
  if (size > (text ? MAX_TEXT_BYTES : MAX_FILE_BYTES)) throw new Error(`ファイルが大きすぎます（${text ? 24 : 4}MB まで）`);
}

/** @returns {Promise<曲>}  読めなければ、人が読める文の Error */
export async function songFromFile(bytes, name = '') {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  const ext = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '';
  if (['mscz', 'mscx', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'tif', 'tiff', 'bmp', 'svg'].includes(ext)
    || head.startsWith('%PDF') || head.startsWith('\x89PNG') || head.startsWith('\xff\xd8\xff') || head.startsWith('GIF8')) throw new Error(ASK_EXPORT);
  checkSize(bytes.length, name);
  if (head.startsWith('PK')) return songFromMidi(parseMusicXml(await readMxl(bytes)), name);
  const wide = head.startsWith('\xff\xfe') || head.startsWith('\xfe\xff');
  if (wide || /^(\xef\xbb\xbf)?\s*</.test(head)) return songFromMidi(parseMusicXml(decodeXml(bytes)), name);
  if (head.startsWith('MThd') || head.startsWith('RIFF') || ['mid', 'midi', 'kar', 'rmi'].includes(ext)) return songFromMidi(parseMidi(bytes), name);
  throw new Error('読めるのは、MIDI（.mid）と楽譜（.musicxml・.mxl）のファイルです');
}
