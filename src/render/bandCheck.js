// バンドの音の確かめ（自動テストと tests/shots/band.mjs だけが使う）：手元で書き出して、強さを測る
import { arrange, instsOf } from '../core/arrange.js';
import { OLD_VEL } from '../core/bandMix.js';
import { drumChart } from '../core/drumChart.js';
import { loadShelf } from '../modes/drumSongs.js';
import { renderOffline } from './audio.js';
import { renderBand, renderLong } from './band.js';

const dB = (x) => Math.round(200 * Math.log10(Math.max(1e-9, x))) / 10;
const rms = (list) => Math.sqrt(list.reduce((sum, d) => sum + d.reduce((a, x) => a + x * x, 0) / d.length, 0) / list.length);

/** 曲の番号 → 曲・譜面・鳴らすもの（render/band.js の b） */
async function bandFor(id) {
  const song = await (await loadShelf()).open(id);
  const chart = drumChart(song);
  const events = arrange(song, chart);
  return { song, chart, b: { events, music: chart.music, insts: instsOf(events), score: song.score } };
}

const STEP = 0.4; // 大きさを測る窓（秒）
/** 左右の波形 → 窓ごとの強さの 2 乗 */
function powers([l, r], step = STEP) {
  const n = Math.round(step * 44100);
  const out = [];
  for (let i = 0; i + n / 2 < l.length; i += n) {
    let sum = 0;
    const to = Math.min(l.length, i + n);
    for (let k = i; k < to; k++) sum += l[k] * l[k] + r[k] * r[k];
    out.push(sum / (2 * (to - i)));
  }
  return out;
}
/** 聞こえる大きさ：いちばん大きい窓より 25dB より小さいところ（休みや余韻）を除いた平均 */
const loudness = (ps) => {
  const top = Math.max(...ps);
  const on = ps.filter((p) => p > top / 316);
  return Math.sqrt(on.reduce((a, p) => a + p, 0) / on.length);
};
/**
 * 曲ぜんたい（sec 秒まで）を書き出して測る
 * @param o.parts 旋律だけ・伴奏だけも測る
 * @returns {{ id, all: 大きさ dB, main, back, peak, quiet: 無音のところ [[秒, 長さ]], jumps: 急に大きさの変わるところ [[秒, 差 dB]], bytes }}
 */
export async function measure(id, { sec = 400, parts = true } = {}) {
  const { chart, b } = await bandFor(id);
  const seconds = Math.min(sec, chart.length);
  const wave = await renderLong(b, seconds);
  const ps = powers(wave);
  const out = { id, all: dB(loudness(ps)), peak: wave.reduce((m, d) => d.reduce((a, x) => Math.max(a, Math.abs(x)), m), 0) };
  const top = Math.max(...ps);
  out.quiet = [];
  for (let i = 0; i < ps.length; i++) {
    let k = i;
    while (k < ps.length && ps[k] < top * 1e-5) k++; // いちばん大きいところより 50dB 小さい
    if ((k - i) * STEP > 4) out.quiet.push([Math.round(i * STEP), Math.round((k - i) * STEP)]);
    i = Math.max(i, k);
  }
  const one = powers(wave, 1);
  out.jumps = [];
  one.forEach((p, i) => {
    if (!i) return;
    const diff = 10 * Math.log10(Math.max(p, top * 1e-4) / Math.max(one[i - 1], top * 1e-4)); // −40dB より下の差は、数えない
    if (Math.abs(diff) > 15 && i < seconds - 3) out.jumps.push([i, Math.round(diff)]);
  });
  out.quiet = out.quiet.filter(([at, len]) => at + len < seconds - 1); // 終わりの余韻は別
  if (parts) {
    // 伴奏は、全体から旋律を引いた残り（長さが同じ、別々の音なので、強さの 2 乗は足し算になる）
    const sum = (list) => list.reduce((a, p) => a + p, 0) / list.length;
    const main = sum(powers(await renderLong(b, seconds, (e) => e.main)));
    const back = sum(ps) - main;
    out.main = dB(Math.sqrt(main));
    out.back = back > main * 1e-3 ? dB(Math.sqrt(back)) : null;
  }
  return out;
}

/**
 * 曲の番号 → 書き出した波形と、正解の拍（聞き取り core/listen/ の確かめ用）
 * @returns {{ id, title, bpm, bar, beats: [秒], bars: [秒], wav: 16 ビット・44100Hz・モノラルの波形（base64） }}
 */
export async function renderSong(id, sec = 60) {
  const { song, chart, b } = await bandFor(id);
  const seconds = Math.min(sec, chart.length);
  const [l, r] = await (b.score ? renderLong : renderBand)(b, seconds);
  const bytes = new Uint8Array(l.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < l.length; i++) view.setInt16(2 * i, Math.round(32767 * Math.max(-1, Math.min(1, (l[i] + r[i]) / 2))), true);
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { id, title: song.title, bpm: chart.bpm, tempos: song.tempos.length, bar: song.bar, beats: chart.beats.filter((s) => s < seconds), bars: chart.bars.filter((s) => s < seconds), pcm: btoa(text) };
}

/** 曲の番号 → はじめの sec 秒の { peak: 最大, all・main・back・old: 強さ（dB。全体・旋律だけ・伴奏だけ・いままでの音）, insts } */
export async function checkBand(id, sec = 20) {
  const { chart, b } = await bandFor(id);
  const { insts } = b;
  const seconds = Math.min(sec, chart.length);
  const draw = (which) => renderBand(b, seconds, which);
  const all = await draw();
  const main = await draw((e) => e.main);
  const back = await draw((e) => !e.main);
  const old = await renderOffline(chart.music.filter((n) => n.s < seconds).map((n) => ({ midi: n.midi, t: n.s, d: Math.min(4, n.d), vel: n.main ? OLD_VEL.main : OLD_VEL.back })), seconds);
  return {
    id, feel: chart.feel, insts, peak: all.reduce((m, d) => d.reduce((a, x) => Math.max(a, Math.abs(x)), m), 0),
    all: dB(rms(all)), main: dB(rms(main)), back: dB(rms(back)), old: dB(rms([old.data])),
  };
}
