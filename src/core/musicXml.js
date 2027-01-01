// 楽譜のファイル（MusicXML）を読み、parseMidi（core/midiFile.js）と同じ形にする。画面にも保存にも触らない
//   読むもの：パートの名前・高さ（移調楽器も、鳴る高さに）・長さ・和音・休み・タイ・速さ・調・拍子・弱起・くり返し（1 番・2 番かっこ）
//   読まないもの：装飾音・打楽器・D.C. や D.S.（1 回だけ通す）・歌詞・強弱
import { kid, kidsOf, numOf, readXml, textOf } from './xml.js';
import { unzip, zipList } from './zip.js';

export const MAX_XML_BYTES = 32 * 1024 * 1024; // 戻したあとの大きさ
const MAX_NOTES = 60000;
const MAX_ORDER = 5000; // くり返しを開いたあとの小節の数
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const UNIT = { breve: 8, whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125 };
const EPS = 1e-3;

/** 圧縮した楽譜（.mxl）→ XML の文字。META-INF/container.xml の示すファイル。無ければ、はじめの楽譜 */
export async function readMxl(bytes) {
  const list = zipList(bytes);
  const find = (name) => list.find((x) => x.name === name);
  let entry = null;
  const box = find('META-INF/container.xml');
  if (box) {
    try {
      const files = kid(readXml(decodeXml(await unzip(bytes, box, 1024 * 1024))), 'rootfiles');
      entry = find(kidsOf(files, 'rootfile')[0]?.attrs['full-path']);
    } catch {
      /* 示すファイルが読めなければ、名前で探す */
    }
  }
  entry ??= list.find((x) => /\.(musicxml|xml)$/i.test(x.name) && !x.name.startsWith('META-INF/'));
  if (!entry) throw new Error('この圧縮ファイルの中に、楽譜（MusicXML）が見つかりません');
  return decodeXml(await unzip(bytes, entry, MAX_XML_BYTES));
}
/** 文字の形：UTF-8 か、印（BOM）の付いた UTF-16 */
export function decodeXml(bytes) {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(wide).decode(bytes);
}

const clean = (s) => s.replace(/\s+/g, ' ').trim().slice(0, 80);

/** 1 つのパートの小節を順に読む → 小節ごとの { len, notes, tempos, repeat, … } */
function readPart(measures, room) {
  let divisions = 1;
  let shifts = []; // 移調 { staff, by }
  let count = 0;
  const first = { key: null, meter: null };
  let meter = null;
  const out = measures.map((m) => {
    const bar = { len: 0, notes: [], tempos: [], forward: false, backward: 0, ends: [], close: false, meter: null };
    let t = 0;
    let before = 0; // 前の音の始まり（和音のため）
    const tempo = (el, at) => {
      const bpm = Number(el?.attrs.tempo);
      if (bpm > 0) bar.tempos.push({ t: at, bpm });
      return bpm > 0;
    };
    for (const el of m.kids) {
      if (el.name === 'attributes') {
        divisions = Math.max(1e-3, numOf(el, 'divisions', divisions));
        const changes = kidsOf(el, 'transpose');
        if (changes.length) shifts = changes.map((x) => ({ staff: x.attrs.number ? Number(x.attrs.number) : 0, by: numOf(x, 'chromatic', 0) + 12 * numOf(x, 'octave-change', 0) }));
        const time = kid(el, 'time');
        if (time && kid(time, 'beats')) {
          const num = textOf(time, 'beats').split('+').reduce((a, x) => a + (Number(x) || 0), 0);
          const den = numOf(time, 'beat-type', 4);
          if (num > 0 && num <= 64 && den > 0 && den <= 64) meter = { num, den };
          first.meter ??= meter;
        }
        const key = kid(el, 'key');
        const fifths = numOf(key, 'fifths');
        if (!first.key && Number.isInteger(fifths) && Math.abs(fifths) <= 7) {
          // 移調楽器の調号は、鳴る調に直す
          const by = ((((shifts[0]?.by ?? 0) * 7) % 12) + 12) % 12;
          const real = (((fifths + by + 5) % 12) + 12) % 12 - 5;
          first.key = { fifths: by ? real : fifths, minor: textOf(key, 'mode') === 'minor' };
        }
      } else if (el.name === 'backup') t = Math.max(0, t - Math.max(0, numOf(el, 'duration', 0)) / divisions);
      else if (el.name === 'forward') t += Math.max(0, numOf(el, 'duration', 0)) / divisions;
      else if (el.name === 'sound') tempo(el, t);
      else if (el.name === 'direction') {
        const at = Math.max(0, t + numOf(el, 'offset', 0) / divisions);
        if (tempo(kid(el, 'sound'), at)) continue;
        for (const type of kidsOf(el, 'direction-type')) {
          const mark = kid(type, 'metronome');
          const per = parseFloat(/[\d.]+/.exec(textOf(mark, 'per-minute'))?.[0]);
          const unit = UNIT[textOf(mark, 'beat-unit')];
          if (per > 0 && unit) bar.tempos.push({ t: at, bpm: per * unit * (kid(mark, 'beat-unit-dot') ? 1.5 : 1) });
        }
      } else if (el.name === 'barline') {
        const rep = kid(el, 'repeat');
        if (rep?.attrs.direction === 'forward') bar.forward = true;
        if (rep?.attrs.direction === 'backward') bar.backward = Math.min(16, Math.max(2, Number(rep.attrs.times) || 0));
        if (rep?.attrs.times) bar.times = true;
        const end = kid(el, 'ending');
        if (end?.attrs.type === 'start') bar.ends = (end.attrs.number ?? '').split(/[\s,]+/).map(Number).filter((x) => x > 0);
        else if (end) bar.close = true;
      } else if (el.name === 'note') {
        if (kid(el, 'grace')) continue;
        const d = Math.max(0, numOf(el, 'duration', 0)) / divisions;
        const at = kid(el, 'chord') ? before : t;
        if (!kid(el, 'chord')) { before = t; t += d; }
        bar.len = Math.max(bar.len, at + d);
        const pitch = kid(el, 'pitch');
        const pc = STEP[textOf(pitch, 'step')];
        if (!pitch || pc == null || d <= 0 || kid(el, 'rest') || kid(el, 'cue') || count >= room) continue;
        const staff = numOf(el, 'staff', 1);
        const by = (shifts.find((x) => x.staff === staff) ?? shifts.find((x) => !x.staff))?.by ?? 0;
        const midi = Math.round(12 * (numOf(pitch, 'octave', 4) + 1) + pc + numOf(pitch, 'alter', 0) + by);
        if (midi < 0 || midi > 127) continue;
        const ties = kidsOf(el, 'tie').map((x) => x.attrs.type);
        bar.notes.push({ t: at, d, midi, staff, from: ties.includes('stop'), on: ties.includes('start') });
        count++;
      }
      bar.len = Math.max(bar.len, t);
    }
    bar.meter = meter;
    if (bar.len < EPS) bar.len = meter ? (meter.num * 4) / meter.den : 4;
    return bar;
  });
  return { bars: out, count, ...first };
}

/** くり返しを開いた、小節の番号の並び */
export function playOrder(bars) {
  // かっこ（1 番・2 番）の番号を、かかっている小節すべてに
  const ends = [];
  let now = [];
  for (const b of bars) {
    if (b.ends.length) now = b.ends;
    ends.push(now);
    if (b.close) now = [];
  }
  const order = [];
  let from = 0;
  let pass = 1;
  let inEnd = false;
  for (let i = 0; i < bars.length && order.length < MAX_ORDER;) {
    const b = bars[i];
    if (inEnd && !ends[i].length) { pass = 1; from = i; inEnd = false; } // かっこを抜けた
    if (b.forward && from !== i) { from = i; pass = 1; }
    if (ends[i].length && !ends[i].includes(pass)) { i++; continue; }
    order.push(i);
    inEnd = ends[i].length > 0;
    if (!b.backward) { i++; continue; }
    // 何回通すか：書いてあればその数。無ければ、続くかっこの番号のいちばん大きいもの
    let times = b.backward;
    if (!b.times) for (let k = i; k < bars.length && ends[k].length; k++) times = Math.max(times, ...ends[k]);
    if (pass < times) { pass++; i = from; inEnd = false; continue; }
    i++;
    pass = 1;
    from = i;
    inEnd = false;
  }
  return order;
}

/**
 * @param {string} src MusicXML の文字
 * @returns parseMidi と同じ形 { tracks, tempos, key, meter, title } に、score: true と bars（小節の頭と終わりの拍）を足したもの
 */
export function parseMusicXml(src) {
  const root = readXml(src);
  if (root.name === 'museScore') throw new Error(ASK_EXPORT);
  if (root.name !== 'score-partwise' && root.name !== 'score-timewise') throw new Error('楽譜（MusicXML）ではないようです');
  // 小節ごとにパートが並ぶ書き方は、パートごとに並べ直す
  const lists = new Map();
  if (root.name === 'score-partwise') for (const p of kidsOf(root, 'part')) lists.set(p.attrs.id, kidsOf(p, 'measure'));
  else for (const m of kidsOf(root, 'measure')) for (const p of kidsOf(m, 'part')) lists.set(p.attrs.id, [...(lists.get(p.attrs.id) ?? []), p]);
  const names = new Map();
  for (const p of kidsOf(kid(root, 'part-list'), 'score-part')) names.set(p.attrs.id, clean(textOf(p, 'part-name')));
  let room = MAX_NOTES;
  const parts = [...lists].map(([id, list]) => {
    const p = { name: names.get(id) ?? '', ...readPart(list, room) };
    room -= p.count;
    return p;
  }).filter((p) => p.bars.length);
  if (!parts.length) throw new Error('この楽譜には、小節がありません');

  // 小節の長さ・くり返し・速さは、どのパートに書いてあっても全体のもの
  const size = Math.max(...parts.map((p) => p.bars.length));
  const all = Array.from({ length: size }, (_, i) => {
    const own = parts.map((p) => p.bars[i]).filter(Boolean);
    const ending = own.find((b) => b.ends.length);
    return {
      len: Math.max(...own.map((b) => b.len)), tempos: own.flatMap((b) => b.tempos).sort((a, b) => a.t - b.t),
      forward: own.some((b) => b.forward), backward: Math.max(...own.map((b) => b.backward)), times: own.some((b) => b.times),
      ends: ending?.ends ?? [], close: own.some((b) => b.close),
    };
  });
  let bpm = all.find((b) => b.tempos.length)?.tempos[0].bpm ?? 120; // はじめに書いていなければ、いちばん先の速さ
  for (const b of all) { b.bpm = bpm; bpm = b.tempos.at(-1)?.bpm ?? bpm; }
  const order = playOrder(all);
  const bars = [0];
  for (const i of order) bars.push(bars.at(-1) + all[i].len);

  const tempos = [];
  const pace = (t, v) => {
    const x = Math.min(400, Math.max(10, v));
    if (tempos.length && Math.abs(tempos.at(-1).t - t) < EPS) tempos.pop();
    if (tempos.at(-1)?.bpm !== x) tempos.push({ t, bpm: x });
  };
  order.forEach((i, n) => {
    pace(bars[n], all[i].bpm);
    for (const x of all[i].tempos) pace(bars[n] + Math.min(x.t, all[i].len), x.bpm);
  });

  const tracks = [];
  let total = 0;
  for (const p of parts) {
    const staves = [...new Set(p.bars.flatMap((b) => b.notes.map((n) => n.staff)))].sort((a, b) => a - b);
    for (const staff of staves) {
      const notes = [];
      const held = new Map(); // タイで続く音：高さ → 音
      order.forEach((i, n) => {
        for (const x of p.bars[i]?.notes ?? []) {
          if (x.staff !== staff) continue;
          const t = bars[n] + x.t;
          const prev = x.from ? held.get(x.midi) : null;
          if (prev && Math.abs(prev.t + prev.d - t) < 0.02) {
            prev.d += x.d;
            if (!x.on) held.delete(x.midi);
            continue;
          }
          if (total >= MAX_NOTES) return;
          total++;
          const note = { t, d: x.d, midi: x.midi, vel: 90 };
          notes.push(note);
          if (x.on) held.set(x.midi, note);
        }
      });
      const side = staves.length === 2 ? ['（上の段）', '（下の段）'][staves.indexOf(staff)] : staves.length > 2 ? `（${staff} 段め）` : '';
      if (notes.length) tracks.push({ name: `${p.name || `パート ${tracks.length + 1}`}${side}`, channel: 0, notes: notes.sort((a, b) => a.t - b.t || a.midi - b.midi) });
    }
  }
  const credit = kidsOf(root, 'credit').find((c) => textOf(c, 'credit-type') === 'title');
  const title = clean(textOf(kid(root, 'work'), 'work-title')) || clean(textOf(root, 'movement-title')) || clean(textOf(credit, 'credit-words'));
  return {
    score: true, tracks, tempos, bars, title,
    key: parts.find((p) => p.key)?.key ?? null, meter: parts.find((p) => p.meter)?.meter ?? { num: 4, den: 4 },
  };
}

export const ASK_EXPORT = 'この形のファイルは読めません。MuseScore の『ファイル → エクスポート』で MusicXML か MIDI にすると読めます';
