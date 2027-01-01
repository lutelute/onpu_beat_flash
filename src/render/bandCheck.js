// バンドの音の確かめ（自動テストと tests/shots/band.mjs だけが使う）：手元で書き出して、強さを測る
import { arrange, instsOf } from '../core/arrange.js';
import { OLD_VEL } from '../core/bandMix.js';
import { drumChart } from '../core/drumChart.js';
import { loadShelf } from '../modes/drumSongs.js';
import { renderOffline } from './audio.js';
import { renderBand } from './band.js';

const dB = (x) => Math.round(200 * Math.log10(Math.max(1e-9, x))) / 10;
const rms = (list) => Math.sqrt(list.reduce((sum, d) => sum + d.reduce((a, x) => a + x * x, 0) / d.length, 0) / list.length);

/**
 * 曲の番号 → 書き出した波形と、正解の拍（聞き取り core/listen/ の確かめ用）
 * @returns {{ id, title, bpm, bar, beats: [秒], bars: [秒], wav: 16 ビット・44100Hz・モノラルの波形（base64） }}
 */
export async function renderSong(id, sec = 60) {
  const song = (await loadShelf()).song(id);
  const chart = drumChart(song);
  const events = arrange(song, chart);
  const seconds = Math.min(sec, chart.length);
  const [l, r] = await renderBand(events, chart.music, instsOf(events), seconds);
  const bytes = new Uint8Array(l.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < l.length; i++) view.setInt16(2 * i, Math.round(32767 * Math.max(-1, Math.min(1, (l[i] + r[i]) / 2))), true);
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { id, title: song.title, bpm: chart.bpm, tempos: song.tempos.length, bar: song.bar, beats: chart.beats.filter((s) => s < seconds), bars: chart.bars.filter((s) => s < seconds), pcm: btoa(text) };
}

/** 曲の番号 → はじめの sec 秒の { peak: 最大, all・main・back・old: 強さ（dB。全体・旋律だけ・伴奏だけ・いままでの音）, insts } */
export async function checkBand(id, sec = 20) {
  const song = (await loadShelf()).song(id);
  const chart = drumChart(song);
  const events = arrange(song, chart);
  const insts = instsOf(events);
  const seconds = Math.min(sec, chart.length);
  const draw = (which) => renderBand(events, chart.music, insts, seconds, which);
  const all = await draw();
  const main = await draw((e) => e.main);
  const back = await draw((e) => !e.main);
  const old = await renderOffline(chart.music.filter((n) => n.s < seconds).map((n) => ({ midi: n.midi, t: n.s, d: Math.min(4, n.d), vel: n.main ? OLD_VEL.main : OLD_VEL.back })), seconds);
  return {
    id, feel: chart.feel, insts, peak: all.reduce((m, d) => d.reduce((a, x) => Math.max(a, Math.abs(x)), m), 0),
    all: dB(rms(all)), main: dB(rms(main)), back: dB(rms(back)), old: dB(rms([old.data])),
  };
}
