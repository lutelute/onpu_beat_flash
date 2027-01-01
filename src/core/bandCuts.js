// 全パートの曲で、録音のどこを、どれだけ持つか（画面にも音にも触らない）
// 楽器が 10〜14 種あり、ほどいたまま全部を持つと 150MB を超えるので、その曲で使う高さの、要る長さだけを切り出す（切り出すのは render/band.js）
import { INST, rowOf } from './bandMix.js';

export const CUT_RATE = 44100;
/** 持ってよい大きさ（バイト。ほどいた音は 1 点 4 バイト） */
export const CUT_LIMIT = 56e6;
const SLOWEST = 0.6; // いちばん遅い速さでも足りるように
export const rowKey = (row) => String(row[0]);

/**
 * @param events arrange の並び  @param index 置き場の一覧
 * @returns {{ list: [{ inst, key: 高さか呼び名, from: 録音の中のはじまり（秒）, sec: 長さ }], bytes: 合わせた大きさ }}
 */
export function cutsOf(events, index, { limit = CUT_LIMIT, slowest = SLOWEST } = {}) {
  const need = new Map(); // 楽器と高さ → { inst, key, from, sec }
  for (const e of events) {
    const rows = index.files[e.inst];
    const row = rows && rowOf(rows, e);
    if (!row) continue;
    const id = `${e.inst} ${rowKey(row)}`;
    const rate = e.hit ? 1 : 2 ** ((e.midi - row[0]) / 12);
    const sec = e.hit ? row[2] : Math.min(row[2], (e.d / slowest + INST[e.inst][3] * 6) * rate);
    const had = need.get(id);
    if (had) had.sec = Math.max(had.sec, sec);
    else need.set(id, { inst: e.inst, key: rowKey(row), from: row[1], sec });
  }
  const list = [...need.values()].sort((a, b) => a.inst.localeCompare(b.inst) || a.from - b.from);
  const size = (most) => list.reduce((a, x) => a + Math.ceil(Math.min(x.sec, most) * CUT_RATE) * 4, 0);
  // 収まらなければ、長いものから短くする（のばす音は、録音の終わりへ向けて小さくなる）
  let most = 6;
  while (size(most) > limit && most > 0.5) most -= 0.1;
  for (const x of list) x.sec = Math.min(x.sec, most);
  return { list, bytes: size(most), most };
}
