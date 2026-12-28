// 途中でテンポが変わる時計：拍と時刻（秒）を行き来する（画面にも音にも触らない）
//   const t = makeTempo(bpm, t0)   t0 秒が 0 拍め
//   t.time(拍) → 秒　　t.beat(秒) → 拍（0 拍より前は負）
//   t.set(bpm, 秒)                 その時刻からテンポを変える（それより前の拍の時刻は動かない）
//   t.bpm                          いま（いちばん新しい）のテンポ　　t.bpmAt(拍) その拍のテンポ
export function makeTempo(bpm, t0) {
  const parts = [{ t: t0, b: 0, bpm }];
  const last = () => parts[parts.length - 1];
  const find = (key, x) => {
    let i = parts.length - 1;
    while (i > 0 && parts[i][key] > x) i--;
    return parts[i];
  };
  const beat = (t) => {
    const p = find('t', t);
    return p.b + ((t - p.t) * p.bpm) / 60;
  };
  return {
    beat,
    time(b) {
      const p = find('b', b);
      return p.t + ((b - p.b) * 60) / p.bpm;
    },
    set(next, at) {
      const p = last();
      if (next === p.bpm) return;
      if (at <= p.t) p.bpm = next; // まだ始まっていない区切りなら、そのテンポだけを替える
      else parts.push({ t: at, b: beat(at), bpm: next });
    },
    get bpm() { return last().bpm; },
    bpmAt: (b) => find('b', b).bpm,
  };
}
