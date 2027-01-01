// 線 1 本の打楽器譜を VexFlow で描くときの、共通の部分（リズム練習・カードの rhythmScore.js と、太鼓ビートの drumScore.js）
import { Beam, Dot, Renderer, Stave, StaveNote, Tuplet } from 'vexflow/bravura';

/** 入れ物に SVG を作る。色は文字の色に合わせる */
export function openSvg(container, W, H) {
  const renderer = new Renderer(container, Renderer.Backends.SVG);
  renderer.resize(W, H);
  const ctx = renderer.getContext();
  ctx.setFillStyle('currentColor');
  ctx.setStrokeStyle('currentColor');
  return ctx;
}
/** VexFlow が書いた幅の指定を外し、入れ物の幅に合わせる */
export function fitSvg(svg, viewBox) {
  svg.setAttribute('viewBox', viewBox);
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.removeAttribute('style');
}

/** 線が 1 本だけの五線（まん中の線だけを見せる） */
export function lineStave(x, y, w) {
  const stave = new Stave(x, y, w);
  stave.setConfigForLines([0, 1, 2, 3, 4].map((i) => ({ visible: i === 2 })));
  stave.setStyle({ fillStyle: 'currentColor', strokeStyle: 'currentColor' });
  return stave;
}

/** 棒が上向きの音符か休符。value = VexFlow の音価（付点は d） */
export function lineNote(value, rest, key = 'b/4') {
  const note = new StaveNote({ keys: [rest ? 'b/4' : key], duration: value + (rest ? 'r' : ''), clef: 'percussion', stem_direction: 1, auto_stem: false });
  if (value.endsWith('d')) Dot.buildAndAttach([note], { all: true });
  return note;
}

/** 連桁：休符と、旗の無い音符で区切り、2 つ以上続く所をつなぐ。plain(i) = つながない */
export function beamRuns(sn, { from, to }, plain) {
  const runs = [[]];
  for (let i = from; i < to; i++) {
    if (plain(i)) runs.push([]);
    else runs.at(-1).push(sn[i]);
  }
  return runs.filter((r) => r.length > 1).map((r) => new Beam(r));
}

/** 連符の数字。かっこは、連桁でつながらない音か休符を含むときだけ */
export function tupletOf(own, num, beams, more = {}) {
  const bracketed = beams.length !== 1 || beams[0].getNotes().length !== own.length;
  return new Tuplet(own, { num_notes: num, notes_occupied: num === 6 ? 4 : 2, ratioed: false, bracketed, ...more });
}

/** 描いた音符の SVG の要素 */
export const noteEl = (root, note) => root.querySelector(`[id="vf-${note.getAttribute('id')}"]`);

/** 拍 → 横の位置。spans = 小節ごとの { b0, b1, knots: [[拍, x]], …（y など、そのまま渡すもの） } */
export const beatAt = (spans) => (beat) => {
  const { b0: lo, b1: hi, knots: k, ...rest } = spans.find((s) => beat >= s.b0 && beat < s.b1) ?? spans[beat < spans[0].b0 ? 0 : spans.length - 1];
  const bb = Math.min(Math.max(beat, lo), hi);
  let i = 0;
  while (i < k.length - 2 && k[i + 1][0] <= bb) i++;
  const [b0, x0] = k[i];
  const [b1, x1] = k[i + 1];
  return { x: b1 > b0 ? x0 + ((bb - b0) / (b1 - b0)) * (x1 - x0) : x0, ...rest };
};
