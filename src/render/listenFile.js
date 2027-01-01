// 音源のファイルをほどいて、聞き取る（別の場所 = Worker で。画面は止めない）
// Worker は本体の中に入れてある（?worker&inline）ので、1 枚の HTML のオフライン版でも動く
import { checkLength, hear } from '../core/listen/index.js';
import { RATE } from '../core/listen/spectrum.js';
import ListenWorker from '../core/listen/listen.worker.js?worker&inline';

export const LOCKED = 'この曲は開けませんでした。聴き放題のサービスで保存した曲は、鍵がかかっていて読み込めません。買った曲のファイル（mp3・m4a）か、CD から取り込んだものを使ってください';
const AUDIO_PART = 0.25; // 進み具合のうち、ほどくところの割合

/** ファイルの中身 → モノラルの波形。ほどいた左右の波形は、すぐに手放す */
async function monoOf(bytes) {
  let buffer;
  try {
    let ctx;
    try {
      ctx = new OfflineAudioContext(1, 1, RATE);
    } catch {
      ctx = new OfflineAudioContext(1, 1, 44100); // 低い周波数を受け付けないブラウザ（あとで core/listen がそろえる）
    }
    buffer = await ctx.decodeAudioData(bytes);
  } catch {
    throw new Error(LOCKED);
  }
  checkLength(buffer.duration);
  const wave = new Float32Array(buffer.length);
  const n = buffer.numberOfChannels;
  for (let c = 0; c < n; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) wave[i] += d[i] / n;
  }
  return { wave, rate: buffer.sampleRate };
}

const pause = () => new Promise((r) => setTimeout(r, 30));

/**
 * @param bytes ArrayBuffer（渡すと空になる）
 * @param o.tell (0〜1) 進み具合、o.signal やめる合図
 * @returns {Promise<聞き取りの結果 ear>} だめなら、人が読める文の Error。やめたら name が AbortError
 */
export async function listenFile(bytes, { tell = () => {}, signal } = {}) {
  const stop = () => { if (signal?.aborted) throw new DOMException('やめました', 'AbortError'); };
  tell(0.03);
  const { wave, rate } = await monoOf(bytes);
  stop();
  tell(AUDIO_PART);
  const on = (p) => tell(AUDIO_PART + (1 - AUDIO_PART) * p);
  let worker = null;
  try {
    worker = new ListenWorker();
  } catch { /* 下で、そのまま聞き取る */ }
  if (worker) {
    try {
      const r = await new Promise((ok, ng) => {
        worker.onmessage = ({ data }) => { if (data.p != null) on(data.p); else ok(data); };
        worker.onerror = (e) => { e.preventDefault?.(); ng(new Error('worker')); };
        signal?.addEventListener('abort', () => ok(null), { once: true });
        worker.postMessage({ wave, rate }); // 写しを渡す（Worker が動かないときに、もう一度使えるように）
      });
      stop();
      if (r.ear) return r.ear;
      throw Object.assign(new Error(r.error), { code: r.code });
    } catch (e) {
      if (e.message !== 'worker') throw e;
    } finally {
      worker.terminate();
    }
  }
  // Worker の使えない環境：画面は少し止まるが、聞き取れる
  await pause();
  stop();
  return hear(wave, rate, on);
}
