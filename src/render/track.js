// 音源の曲（読み込んだファイル）を鳴らす。ほどいた波形は大きい（4 分で 90MB ほど）ので、いつも 1 曲だけを持つ
// 出口（音量の設定・割れ止め・stopAll）は render/audio.js のもの。録音にはもう響きが入っているので、残響は足さない
import { joinVoice, soundPorts } from './audio.js';
import { audioFile } from '../core/audioStore.js';

const SOFT = 0.012; // はじめと終わりを、ごく短くなだらかに（プツッと鳴らないように）
export const FADE = 3; // 「1 番だけ」の終わりを小さくする長さ（秒）

let held = null; // { id, buffer }
let coming = null; // { id, job }

/** 曲をほどいて持つ → 鳴らせるか */
export async function loadTrack(id) {
  if (held?.id === id) return true;
  if (coming?.id === id) return coming.job;
  held = null;
  const job = (async () => {
    const file = await audioFile(id);
    const ports = soundPorts();
    if (!file || !ports) return false;
    try {
      const buffer = await ports.ctx.decodeAudioData(await file.arrayBuffer());
      if (coming?.job !== job) return false; // 待っているあいだに、ほかの曲に替わった
      held = { id, buffer };
      return true;
    } catch {
      return false;
    }
  })();
  coming = { id, job };
  const ok = await job;
  if (coming?.job === job) coming = null;
  return ok;
}
/** 持っている波形を手放す */
export function dropTrack() {
  held = null;
  coming = null;
}

/**
 * 曲の from 秒（ファイルの中）のところを、時計の at 秒に鳴らし始める。1 回に 1 つだけ（前のものは呼ぶ側が stopSong・stopAll で止める）
 * @param o.gain 強さ（曲ごとの大きさをそろえる）、o.until ここで終わる（ファイルの中の秒）、o.fade 終わりを小さくしていく長さ
 */
export function playTrack(id, { from, at, gain = 1, until = Infinity, fade = SOFT }) {
  const ports = soundPorts();
  if (!ports || held?.id !== id) return false;
  const { ctx, dry } = ports;
  const { buffer } = held;
  let [t, s] = [at, from];
  if (s < 0) [t, s] = [t - s, 0]; // 曲の前の空き
  const late = ctx.currentTime + 0.005 - t;
  if (late > 0) [t, s] = [t + late, s + late];
  const stop = Math.min(until, buffer.duration);
  if (s >= stop - 0.02) return false;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const out = ctx.createGain();
  const end = t + stop - s;
  const g = out.gain;
  const left = Math.min(1, (stop - s) / fade); // 小さくしている途中から始めるとき
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(gain * left, t + SOFT);
  if (left === 1) g.setValueAtTime(gain, Math.max(t + SOFT, end - fade));
  g.linearRampToValueAtTime(0, end);
  src.connect(out).connect(dry);
  src.start(t, s);
  src.stop(end + 0.02);
  joinVoice({ out, oscs: [src], at: t, end });
  return true;
}
