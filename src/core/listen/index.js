// 曲の聞き取り：波形 → 聞き取りの結果（ear）。ear と格子から、いつでも曲（譜面のもと）を作り直せる（core/listen/song.js）
//   ear = { v, dur: 長さ（秒）, loud: 大きいところの強さ（dB）, on: 音の始まり [[秒, 強さ, 低, 中, 高, 高さ, 伸び], …],
//           db・br: 0.1 秒ごとの大きさと明るさ, grid: 拍の格子（core/listen/grid.js）, sure: 拍の確かさ 0〜1 }
import { RATE, analyse, toRate } from './spectrum.js';
import { evened, mixOf, pickOnsets } from './onsets.js';
import { findBeats } from './tempo.js';
import { findBars } from './meter.js';
import { moveHead } from './grid.js';

export const EAR = 1; // 聞き取り方の版
export const SHORTEST = 10; // 秒
export const LONGEST = 15 * 60;
/** 人が読める、聞き取れないわけ */
export const TROUBLE = {
  silent: '音が入っていないファイルです。ほかの曲のファイルを選んでください',
  short: `曲が短すぎます。${SHORTEST} 秒より長い曲を選んでください`,
  long: `曲が長すぎます。${LONGEST / 60} 分までの曲を選んでください`,
  flat: '拍を聞き取れませんでした。リズムのある曲を選んでください',
};
const fail = (code) => Object.assign(new Error(TROUBLE[code]), { code });

const fix = (v, k) => Math.round(v * k) / k;
export const packOnset = (o) => [fix(o.t, 1000), fix(o.w, 100), fix(o.lo, 100), fix(o.mi, 100), fix(o.hi, 100), Math.round(o.m), fix(o.hold, 100)];
export const openOnset = ([t, w, lo, mi, hi, m, hold]) => ({ t, w, lo, mi, hi, m, hold });

export function checkLength(sec) {
  if (sec < SHORTEST) throw fail('short');
  if (sec > LONGEST) throw fail('long');
}

/**
 * @param wave モノラルの波形、rate その標本化周波数
 * @param tell (0〜1) 進み具合
 * @param debug true なら、途中の数字も付ける（確かめ用）
 */
export function hear(wave, rate, tell = () => {}, debug = false) {
  checkLength(wave.length / rate);
  let top = 0;
  for (let i = 0; i < wave.length; i++) if (Math.abs(wave[i]) > top) top = Math.abs(wave[i]);
  if (top < 1e-3) throw fail('silent');
  const x = toRate(wave, rate);
  const dur = x.length / RATE;
  const f = analyse(x, tell);
  const mix = mixOf(f);
  const onsets = pickOnsets(f, mix);
  if (onsets.length < 8) throw fail('flat');
  const E = evened(mix.all);
  const low = evened(mix.low);
  const found = findBeats({ E, low, high: evened(mix.high), chroma: f.slow.chroma, onsets, length: dur });
  if (!found || found.beats.length < 8) throw fail('flat');
  tell(0.97);
  const bars = findBars({ E, low, chroma: f.slow.chroma, beats: found.beats, onsets });
  const grid = moveHead({ at: found.beats[0], tempos: found.tempos, bar: bars.bar }, bars.head);
  tell(1);
  return {
    v: EAR, dur, loud: fix(f.loud, 10), on: onsets.map(packOnset), db: Array.from(f.slow.db, (v) => Math.round(v)), br: Array.from(f.slow.bright, (v) => fix(v, 100)),
    grid, sure: fix(found.sure, 100), ...(debug && { debug: { found, bars } }),
  };
}
