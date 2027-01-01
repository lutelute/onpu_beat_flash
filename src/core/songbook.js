// 曲集（data/songbook.js）の 1 行を、はじめから入っている曲（core/songs.js の SONGS）と同じ形の曲にする。画面にも音にも触らない
//
// 曲に足すもの： feel = 曲の感じ（伴奏の刻み・太鼓の譜面の型を決める）、tri = 1 拍が 3 つに分かれる曲、barAt = 小節の頭の拍の並び、
// chords = 和音の並び（readChords。編曲 core/arrange.js が使う）、yomi = よみ（さがす・並べる）、genre = 種類、up = 弱起（はじめの小節の、空いている拍 = barAt[1] - up まで休み）
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const CHORD = {
  '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], M7: [0, 4, 7, 11], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9],
  dim: [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], aug: [0, 4, 8], sus4: [0, 5, 7], '7sus4': [0, 5, 7, 10],
  5: [0, 7], // 根音と五度だけ（日本の音階の曲。三度を入れると、旋律と半音でぶつかる）
};
/** 曲の種類（曲を選ぶ画面の並び） */
export const GENRES = { J: '日本の歌', W: 'わらべうた・民謡', K: 'こどもの歌', F: '世界の歌', X: 'クリスマス', C: 'クラシック', M: '行進曲・運動会' };
/** 曲の感じ。label は画面に出す言葉 */
export const FEELS = {
  march: '元気に', hop: 'はずんで', waltz: '3拍子でゆれて', sway: 'ゆったりゆれて', slow: 'しずかに', matsuri: 'お祭りのように',
  dance: '速い踊り', grand: 'どうどうと', latin: 'リズムに乗って', flow: '流れるように',
};

const beatsOf = (s) => {
  const [a, b = 1] = (s ?? '1').split('/');
  return a / b;
};
const semi = (letter, acc) => PC[letter] + (acc === '#' ? 1 : acc === 'b' ? -1 : 0);

/** 旋律の文 → [[拍, 長さ, 高さ], …]。from = はじめの音の拍 */
export function readMelody(text, from = 0) {
  const out = [];
  let t = from;
  for (const tok of text.split(/[\s|]+/)) {
    if (!tok) continue;
    const [name, len] = tok.split(':');
    const d = beatsOf(len);
    if (!(d > 0)) throw new Error(`長さが読めません: ${tok}`);
    if (name !== 'r') {
      const m = /^([A-G])([#b]?)(\d)$/.exec(name);
      if (!m) throw new Error(`音が読めません: ${tok}`);
      out.push([t, d, 12 * (Number(m[3]) + 1) + semi(m[1], m[2])]);
    }
    t += d;
  }
  return out;
}

/** 小節の頭の拍の並び（count 小節ぶんと、その終わり） */
function barLines(x, count) {
  const meter = x.meter ?? [[0, x.bar]];
  const out = [0];
  for (let i = 0; i < count; i++) out.push(out[i] + meter.filter(([b]) => b <= out[i] + 0.01).at(-1)[1]);
  return out;
}

/** 和音の文 → [{ b: 拍, d: 長さ, root: 0〜11, tones: [根音からの半音] }, …]（続く間は 1 つにまとめる） */
export function readChords(text, barAt) {
  const out = [];
  text.split('|').forEach((cell, i) => {
    const names = cell.trim().split(/\s+/);
    const len = (barAt[i + 1] - barAt[i]) / names.length;
    names.forEach((name, k) => {
      const b = barAt[i] + k * len;
      if (name === '.' || name === '') {
        if (out.length) out.at(-1).d += len;
        return;
      }
      if (name === '-') return;
      const m = /^([A-G])([#b]?)(.*)$/.exec(name);
      if (!m || !CHORD[m[3]]) throw new Error(`和音が読めません: ${name}`);
      out.push({ b, d: len, root: (semi(m[1], m[2]) + 12) % 12, tones: CHORD[m[3]] });
    });
  });
  return out;
}

const low = (pc) => (pc < 5 ? 48 : 36) + pc; // 伴奏の根音：F2〜E3
const high = (root, tones) => tones.slice(1, 4).map((x) => { const p = 48 + ((root + x) % 12); return p < 52 ? p + 12 : p; }); // E3〜D#4

/** 和音 → 伴奏の音符。曲の感じで刻み方を変える */
function accompany(x, barAt, chords) {
  const out = [];
  const at = (b) => chords.find((c) => b >= c.b - 0.01 && b < c.b + c.d - 0.01);
  for (let i = 0; i + 1 < barAt.length; i++) {
    const from = barAt[i];
    const len = barAt[i + 1] - from;
    for (let k = 0; k < len - 0.01; k++) {
      const b = from + k;
      const c = at(b);
      if (!c) continue;
      const head = k === 0 || Math.abs(c.b - b) < 0.01;
      const tones = high(c.root, c.tones);
      const bass = low(c.root);
      const chord = (off, d) => { for (const p of tones) out.push([b + off, d, p]); };
      if (x.feel === 'slow' || x.feel === 'flow') {
        // 分散和音：根音のあと、和音の音を 1 つずつ
        const steps = x.tri ? 3 : 2;
        const row = [...tones].sort((p, q) => p - q);
        for (let s = 0; s < steps; s++) {
          if (head && s === 0) out.push([b, Math.min(c.d, 2) * 0.95, bass]);
          else out.push([b + s / steps, 0.9 / steps, row[(k * steps + s) % row.length]]);
        }
      } else if (x.feel === 'sway' || (x.tri && x.feel !== 'dance')) {
        if (head) out.push([b, 0.9, bass]);
        else chord(0, 0.3);
        chord(2 / 3, 0.25);
      } else if (x.feel === 'latin' && len === 2) {
        // ハバネラの刻み：付点八分・十六分・八分・八分
        if (k === 0) out.push([b, 0.7, bass], [b + 0.75, 0.2, bass + 7]);
        else { chord(0, 0.4); chord(0.5, 0.4); }
      } else if (x.feel === 'dance' && !x.tri && len !== 3) {
        out.push([b, 0.4, k % 2 && !head ? bass + 7 : bass]);
        chord(0.5, 0.35);
      } else if (x.feel === 'grand') {
        if (head) out.push([b, 0.95, bass], [b, 0.95, bass - 12 < 28 ? bass : bass - 12]);
        chord(0, 0.9);
      } else if (x.feel === 'matsuri') {
        // 和音を重ねず、根音と五度だけ
        out.push([b, 0.6, head ? bass : bass + 7]);
      } else if (head || (len === 4 && k === 2)) out.push([b, 0.8, k === 2 && !head ? bass + 7 : bass]);
      else chord(0, 0.6);
    }
  }
  return out;
}

/** 曲集の 1 行 → 曲 */
export function bookSong(x) {
  const count = x.m.split('|').length;
  const barAt = barLines(x, count);
  const notes = readMelody(x.m, x.up ? x.bar - x.up : 0);
  const chords = readChords(x.c, barAt);
  return {
    id: x.id, title: x.title, note: x.by, own: false, main: 0, fifths: x.fifths, bar: x.bar,
    tempos: Array.isArray(x.bpm) ? x.bpm : [[0, x.bpm]],
    parts: [{ name: '旋律', notes }, { name: '伴奏', notes: accompany(x, barAt, chords) }],
    yomi: x.yomi, genre: x.genre, feel: x.feel, tri: Boolean(x.tri), barAt, up: x.up ?? 0, chords,
  };
}
