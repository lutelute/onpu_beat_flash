// リズム譜を描く（線 1 本の打楽器譜。連桁は拍ごと）
// 戻り値で、音符の要素（叩いた結果の色を付ける）と、拍 → 横の位置（流れる縦の線）を渡す
import { BarlineType, BarNote, Renderer, Stave, StaveNote, StaveTie, Tuplet, Voice, Formatter, Beam, Dot, Fraction } from 'vexflow/bravura';
import { BEAT } from '../generators/rhythmPattern.js';

const DUR = { 3: '16', 6: '8', 9: '8d', 12: 'q', 18: 'qd', 24: 'h', 36: 'hd', 48: 'w' };
/** 書く音符の種類。連符の中の音は、実際の長さの 1.5 倍の音符で書く（3連符の八分 4 → 八分 6） */
const durOf = (n) => DUR[n.tuplet ? n.ticks * 1.5 : n.ticks];
const SVGNS = 'http://www.w3.org/2000/svg';

const BEAT_W = 64; // 1 拍の幅
const NOTE_W = 17; // 1 拍に 5 つ以上入るときの、音符 1 つぶんの幅（6連符の音符の頭が重ならないように）
const BARLINE_W = 20; // カードの中の小節線の幅
const TSS_W = 80; // 3連符の頭だけ十六分：4 つでも間隔が揃わないので少し広く

/** 小節を型ごとに分ける：[{ from, to（含まない）, tuplet }] */
function cellsOf(notes) {
  const cells = [];
  notes.forEach((n, i) => {
    if (n.cellStart || !cells.length) cells.push({ from: i, to: i + 1, tuplet: n.tuplet });
    else cells.at(-1).to = i + 1;
  });
  return cells;
}

/** 音符を並べるのに要る幅。細かい連符が入る小節だけ広くなる（段 1〜4 の小節は、いつも拍の数 × 64） */
function widthOf(notes, beats) {
  const more = cellsOf(notes).filter((c) => c.tuplet).reduce((sum, c) => {
    const len = notes.slice(c.from, c.to);
    if (len.reduce((t, n) => t + n.ticks, 0) > BEAT || len.length < 4) return sum;
    return sum + Math.max(len.length > 4 ? len.length * NOTE_W : TSS_W, BEAT_W) - BEAT_W;
  }, 0);
  return beats * BEAT_W + more;
}

/** 連符の型の連桁：休符と四分音符で区切り、2 つ以上続く所をつなぐ */
function tupletBeams(sn, notes, { from, to }) {
  const runs = [[]];
  for (let i = from; i < to; i++) {
    if (notes[i].rest || durOf(notes[i]) === 'q') runs.push([]);
    else runs.at(-1).push(sn[i]);
  }
  return runs.filter((r) => r.length > 1).map((r) => new Beam(r));
}

/**
 * @param {HTMLElement} container  ここに SVG を入れる
 * @param {{ beats:number, measures:Array, barline?:number }} pattern  生成器の prompt。barline = この拍の前に小節線を引く（小節をまたぐタイのカードだけ）
 * @param {number} perRow  1 段に並べる小節の数
 * @param {{ card?: boolean }} o  card = カード（音部記号・拍子・両端の小節線を付けない）
 * @returns {{ svg, notes:[{el, beat}], at(beat) → {x, y1, y2}, playhead }}  notes は叩く音だけ（休符とタイの先の音は入らない。生成器の onsets と同じ並び）
 */
export function renderRhythm(container, { beats, measures, barline = 0 }, perRow = 2, { card = false } = {}) {
  const measureW = (card ? 40 : 60) + (barline ? BARLINE_W : 0) + Math.max(...measures.map((m) => widthOf(m, beats)));
  const clefW = card ? 0 : 34;
  const timeW = card ? 0 : 30;
  const rowH = 100;
  const rows = [];
  for (let i = 0; i < measures.length; i += perRow) rows.push(measures.slice(i, i + perRow).map((m, k) => [m, i + k]));
  const W = Math.min(perRow, measures.length) * measureW + clefW + timeW + 12;
  const H = rows.length * rowH + 10;

  container.innerHTML = '';
  const renderer = new Renderer(container, Renderer.Backends.SVG);
  renderer.resize(W, H);
  const ctx = renderer.getContext();
  ctx.setFillStyle('currentColor');
  ctx.setStrokeStyle('currentColor');

  const out = [];
  const ties = []; // { first, last }：段をまたぐときは、前の段の半分と次の段の半分に分ける
  let before = null; // ひとつ前の音符 { note, row }
  const spans = []; // 小節ごとの { b0, b1, knots:[[拍, x]], y1, y2 }
  let beatPos = 0;
  rows.forEach((row, r) => {
    let x = 4;
    row.forEach(([notes, mi], k) => {
      const w = measureW + (k === 0 ? clefW : 0) + (mi === 0 ? timeW : 0);
      const stave = new Stave(x, 6 + r * rowH, w);
      stave.setConfigForLines([0, 1, 2, 3, 4].map((i) => ({ visible: i === 2 })));
      stave.setStyle({ fillStyle: 'currentColor', strokeStyle: 'currentColor' });
      if (card) stave.setBegBarType(BarlineType.NONE).setEndBarType(BarlineType.NONE);
      if (k === 0 && !card) stave.addClef('percussion');
      if (mi === 0 && !card) stave.addTimeSignature(`${beats}/4`);
      stave.setContext(ctx).draw();

      const sn = notes.map((n) => {
        const d = durOf(n);
        const note = new StaveNote({ keys: ['b/4'], duration: d + (n.rest ? 'r' : ''), clef: 'percussion', stem_direction: 1, auto_stem: false });
        if (d.endsWith('d')) Dot.buildAndAttach([note], { all: true });
        return note;
      });
      // 連桁：連符の型は型ごとに、そのほかは連符にはさまれた区間ごとに拍で区切る（連符の四分音符が、次の拍の連桁を崩さないように）
      const beams = [];
      const tuplets = [];
      let plain = []; // まだ連桁を付けていない、連符でない音符
      const flushPlain = () => {
        if (plain.length) beams.push(...Beam.generateBeams(plain, { groups: [new Fraction(1, 4)], stem_direction: 1 }));
        plain = [];
      };
      let pos = 0;
      const barAt = barline ? notes.findIndex((n) => (pos += n.ticks) > barline * BEAT) : -1; // 小節線のすぐあとの音符
      for (const c of cellsOf(notes)) {
        if (c.from === barAt) flushPlain(); // 連桁は小節線をまたがない
        const own = sn.slice(c.from, c.to);
        if (!c.tuplet) {
          plain.push(...own);
          continue;
        }
        flushPlain();
        const joined = tupletBeams(sn, notes, c);
        beams.push(...joined);
        // かっこは、連桁でつながらない音か休符を含むときだけ
        const bracketed = joined.length !== 1 || joined[0].getNotes().length !== own.length;
        tuplets.push(new Tuplet(own, { num_notes: c.tuplet, notes_occupied: c.tuplet === 6 ? 4 : 2, ratioed: false, bracketed }));
      }
      flushPlain();
      const voice = new Voice({ num_beats: beats, beat_value: 4 }).addTickables(barAt < 0 ? sn : [...sn.slice(0, barAt), new BarNote(), ...sn.slice(barAt)]);
      new Formatter().joinVoices([voice]).format([voice], stave.getNoteEndX() - stave.getNoteStartX() - 12);
      voice.draw(ctx, stave);
      beams.forEach((b) => b.setContext(ctx).draw());
      tuplets.forEach((t) => t.setContext(ctx).draw());

      const knots = [[beatPos, stave.getNoteStartX() - 4]];
      let b = beatPos;
      notes.forEach((n, ni) => {
        const xMid = sn[ni].getAbsoluteX() + 6;
        knots.push([b, xMid]);
        if (n.tied && before) {
          if (before.row === r) ties.push({ first_note: before.note, last_note: sn[ni] });
          else ties.push({ first_note: before.note }, { last_note: sn[ni] });
        }
        before = { note: sn[ni], row: r };
        if (!n.rest && !n.tied) out.push({ note: sn[ni], beat: b });
        b += n.ticks / BEAT;
      });
      knots.push([beatPos + beats, x + w - 6]);
      const yMid = stave.getYForLine(2);
      spans.push({ b0: beatPos, b1: beatPos + beats, knots, y1: yMid - 46, y2: yMid + 22 });
      beatPos += beats;
      x += w;
    });
  });

  // タイは音符を全部置いてから（次の小節・次の段の音へつなぐため）
  for (const t of ties) new StaveTie(t).setContext(ctx).draw();

  const svg = container.querySelector('svg');
  // カードは、上下の余白を切って大きく見せる（上は連符の数字、下は縦の線が入るところまで）
  svg.setAttribute('viewBox', card ? `0 ${spans[0].y1 - 12} ${W} ${spans[0].y2 - spans[0].y1 + 16}` : `0 0 ${W} ${H}`);
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.removeAttribute('style'); // VexFlow が書いた幅の指定を外し、入れ物の幅に合わせる
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'リズム譜');

  // 流れる縦の線（五線の下に敷く）
  const playhead = document.createElementNS(SVGNS, 'line');
  playhead.setAttribute('class', 'playhead');
  svg.insertBefore(playhead, svg.firstChild);

  const at = (beat) => {
    const sp = spans.find((s) => beat >= s.b0 && beat < s.b1) ?? spans[beat < 0 ? 0 : spans.length - 1];
    const k = sp.knots;
    const bb = Math.min(Math.max(beat, sp.b0), sp.b1);
    let i = 0;
    while (i < k.length - 2 && k[i + 1][0] <= bb) i++;
    const [b0, x0] = k[i];
    const [b1, x1] = k[i + 1];
    const x = b1 > b0 ? x0 + ((bb - b0) / (b1 - b0)) * (x1 - x0) : x0;
    return { x, y1: sp.y1, y2: sp.y2 };
  };

  const notes = out.map(({ note, beat }) => ({ el: svg.querySelector(`[id="vf-${note.getAttribute('id')}"]`), beat }));
  return { svg, notes, at, playhead };
}
