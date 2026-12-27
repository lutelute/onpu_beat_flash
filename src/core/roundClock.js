// 制限時間、解答時間、答え合わせの自動送りに同じ時計を使う。
export function roundClock(now = () => performance.now()) {
  let origin = now();
  let stopped = null;
  let advanceAt = null;
  const elapsed = () => (stopped ?? now()) - origin;
  return {
    elapsed,
    get paused() { return stopped != null; },
    pause() { stopped ??= now(); },
    resume() {
      if (stopped == null) return;
      origin += now() - stopped;
      stopped = null;
    },
    advanceIn(ms) { advanceAt = ms == null ? null : elapsed() + ms; },
    untilNext() { return advanceAt == null ? null : Math.max(0, advanceAt - elapsed()); },
  };
}
