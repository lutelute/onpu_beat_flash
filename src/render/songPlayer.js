// 曲を鳴らす（オトバトルの「曲」の試し聞き・自分の演奏）。長い曲でも一度に全部は予約せず、少し先の分だけを予約していく
import { audioNow, audioReady, playEventsAt, stopAll } from './audio.js';

const AHEAD = 1.2; // 何秒先まで予約するか

/**
 * planSong の並び（core/songs.js）→ 鳴らす音の並び。include(n) が偽の音は、伴奏ごと抜く（弾けなかったところ）
 * @returns [{ midi, t, d, vel }] 時刻の順
 */
export function songEvents(plan, include = () => true) {
  const out = [];
  for (const n of plan.notes) {
    if (!include(n)) continue;
    out.push({ midi: [n.midi], t: n.t, d: n.d, vel: 0.72 });
    for (const x of n.tail) out.push({ midi: x.midi, t: n.t + x.t, d: x.d, vel: 0.36 });
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * 並びを鳴らす。L（画面の寿命）が終わるか、stop() で止まる
 * @param onEnd 最後まで鳴ったときか、止めたときに 1 回呼ばれる
 * @param play  1 音の鳴らし方 (音, 時刻, 長さ)。無ければ、いつものピアノ
 * @returns {{ stop: () => void }}
 */
export function playTimeline(events, L, onEnd, play = (e, at, d) => playEventsAt([{ midi: e.midi, t: 0, d }], at, e.vel)) {
  let i = 0;
  let t0 = 0;
  let timer = 0;
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    clearInterval(timer);
    onEnd?.();
  };
  const stop = () => {
    if (!over) stopAll();
    end();
  };
  const last = events.reduce((m, e) => Math.max(m, e.t + e.d), 0);
  const pump = () => {
    const now = audioNow() - t0;
    while (i < events.length && events[i].t < now + AHEAD) {
      const e = events[i++];
      if (e.t > now - 0.3) play(e, t0 + e.t, e.d);
    }
    if (now > last + 0.3) end();
  };
  audioReady().then((ok) => {
    if (over || !L.alive) return;
    if (!ok || !events.length) return end();
    t0 = audioNow() + 0.1;
    pump();
    timer = setInterval(pump, 250);
  });
  L.signal.addEventListener('abort', stop, { once: true });
  return { stop };
}
