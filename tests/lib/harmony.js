// 旋律と和音のぶつかりを数える（tests/harmony.test.js）
//   long  旋律の長い音（0.9 拍より長い）のうち、和音のどれかの音と半音でぶつかっている割合（長さで重く数える）
//   out   旋律の音のうち、和音に入っていない音の割合（拍の頭の音は 2 倍、小節の頭は 3 倍に数える）
// 鳴る音で数える：わらべうた・お祭りの曲の伴奏は、根音と五度だけ（core/arrange.js の刻み 'fifth'）
import { planOf } from '../../src/core/arrange.js';

const mod = (x) => ((x % 12) + 12) % 12;
const sounding = (song) => {
  const fifths = planOf(song).chord[1] === 'fifth';
  return (c) => (fifths ? [0, c.tones.includes(7) ? 7 : c.tones[2]] : c.tones).map((x) => mod(c.root + x));
};

/** @returns {{ long: number, out: number, bad: [{ bar, b, d, m, chord }] }} bad = ぶつかっている長い音 */
export function harmonyOf(song) {
  const tones = sounding(song);
  const notes = song.parts[song.main].notes;
  let all = 0;
  let hit = 0;
  let sum = 0;
  let out = 0;
  const bad = [];
  for (const [b, d, m] of notes) {
    const here = song.chords.filter((c) => c.b < b + d - 0.05 && c.b + c.d > b + 0.05);
    const at = here.find((c) => c.b <= b + 0.05) ?? null;
    if (d > 0.9) {
      all += d;
      for (const c of here) {
        const len = Math.min(b + d, c.b + c.d) - Math.max(b, c.b);
        if (!tones(c).some((p) => mod(p - m) === 1 || mod(p - m) === 11)) continue;
        hit += len;
        bad.push({ bar: song.barAt.findLastIndex((x) => x <= b + 0.01) + 1, b, d: len, m, c });
      }
    }
    if (!at) continue;
    const bar = song.barAt.findLast((x) => x <= b + 0.01);
    const w = Math.abs(b - bar) < 0.02 ? 3 : Math.abs(b - Math.round(b)) < 0.02 ? 2 : 1;
    sum += w;
    if (!tones(at).includes(mod(m))) out += w;
  }
  return { long: all ? hit / all : 0, out: sum ? out / sum : 0, bad };
}
