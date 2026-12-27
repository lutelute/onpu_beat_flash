// 間違えた音の前後を１音ずつ残す。重なった範囲は一度だけ鳴らす。
export function sequenceOrder(marks, focus) {
  return marks.map((_, i) => i).filter(i =>
    !focus || !marks[i] || marks[i - 1] === false || marks[i + 1] === false);
}

// 復習で鳴らすたびに次の１音だけを予約。離脱や単音の試聴では予約を破棄する。
export function sequencePlayer({ schedule, cancel, onNote, onStop }) {
  let timer = null;
  let generation = 0;
  function stop() {
    generation++;
    if (timer !== null) cancel(timer);
    timer = null;
    onStop();
  }
  function start(order, interval) {
    stop();
    const id = generation;
    function play(i) {
      if (id !== generation) return;
      if (i === order.length) return stop();
      onNote(order[i]);
      const gap = order[i + 1] > order[i] + 1 ? 400 : 0;
      timer = schedule(() => play(i + 1), interval + gap);
    }
    play(0);
  }
  return { start, stop, get playing() { return timer !== null; } };
}
