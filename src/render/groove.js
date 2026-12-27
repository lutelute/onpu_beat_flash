// オトバトルの伴奏：打楽器だけ（高さの無い音）なので、倒した音の高さを聞き取るじゃまをしない。コンボの倍率が上がるほど厚くなる
import { audioNow, drumAt } from './audio.js';

// 16 分音符 16 個で 1 小節。level = コンボの倍率（1〜4）
const PATTERN = {
  kick: { 1: [0, 8], 2: [0, 8], 3: [0, 6, 8], 4: [0, 3, 6, 8, 11] },
  snare: { 1: [], 2: [], 3: [4, 12], 4: [4, 12, 15] },
  hat: { 1: [], 2: [4, 12], 3: [0, 4, 8, 12], 4: [0, 2, 4, 6, 8, 10, 12, 14] },
  open: { 1: [], 2: [], 3: [], 4: [14] },
};
const AHEAD = 0.18; // 何秒先まで予約するか（画面が少し引っかかっても途切れないように）

export function makeGroove() {
  let step = 0;
  let at = 0;
  return {
    /** 毎コマ呼ぶ。on = 鳴らすか、bpm、level（1〜4）、half = 半分の速さ（フェルマータ中） */
    tick({ on, bpm, level, half }) {
      const now = audioNow();
      if (!on) {
        at = 0;
        return;
      }
      if (at < now - 0.05) {
        // 始まり・止めていたあとは、小節の頭から
        at = now + 0.06;
        step = 0;
      }
      const len = 15 / bpm * (half ? 2 : 1);
      while (at < now + AHEAD) {
        for (const [kind, p] of Object.entries(PATTERN)) if (p[level]?.includes(step)) drumAt(kind, at, step % 8 === 0 ? 1 : 0.8);
        at += len;
        step = (step + 1) % 16;
      }
    },
  };
}
