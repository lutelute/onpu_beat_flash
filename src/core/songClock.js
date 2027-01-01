// 曲の時計と、鳴らすものの口（画面にも音にも触らない）。「この曲の秒から鳴らす」と「止める」を 1 つにまとめる
//   const deck = makeSongClock({ rate, source })
//   deck.playFrom(s, at)    時計の at 秒に、曲の s 秒が来るように置き直して鳴らす。毎回ちょうど置くので、何回止めてもずれが積もらない
//   deck.stop()             止める　　deck.setRate(rate, at)  at 秒から速さを変える（止まっていれば、次に鳴らすときから）
//   deck.pump(now)          毎コマ呼ぶ（少し先まで予約するものだけが使う）
//   deck.time(曲の秒) → 時計の秒　　deck.songAt(時計の秒) → 曲の秒
// source = { start(s, at, rate), stop(), pump?(now), rate?(rate, at) }
//   いまは 1 音ずつ予約する並び（core/drumRun.js の cueQueue）。1 本の長い音源なら、start で s 秒のところから鳴らすだけでよい
import { makeTempo } from './tempoMap.js';

export function makeSongClock({ rate = 1, source }) {
  let speed = rate;
  let base = 0; // tempo の 0 拍めに置いた、曲の秒
  let tempo = makeTempo(60 * speed, 0);
  let running = false;
  return {
    get running() { return running; },
    time: (s) => tempo.time(s - base),
    songAt: (t) => tempo.beat(t) + base,
    playFrom(s, at) {
      if (running) source.stop();
      base = s;
      tempo = makeTempo(60 * speed, at);
      running = true;
      source.start(s, at, speed);
    },
    stop() {
      if (!running) return;
      running = false;
      source.stop();
    },
    setRate(next, at) {
      speed = next;
      if (!running) return;
      tempo.set(60 * next, at);
      source.rate?.(next, at);
    },
    pump(now) { if (running) source.pump?.(now); },
  };
}
