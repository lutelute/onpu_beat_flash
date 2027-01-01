// 編曲の表：曲の感じごとの楽器の組み合わせ・和音の刻み・低音の動き・打楽器の型。組み立ては arrange.js
//
// 味は、少し昔の歌謡曲の伴奏ふう：バイオリンとアコーディオン、裏打ちのギター、よく動く低音、弦の厚み、ミュートしたトランペットとサックス
//
// 組み合わせ（PLANS の 1 つ）
//   lead   旋律の楽器 2 つ。mix 'both' = いつも重ねる、'turn' = くり返しごとに替わり、盛り上がると重なる
//   harm   ハモりの数（0 = 付けない）。by = ハモる楽器（lead の番号）
//   chord  [楽器, 刻み]  pad = のばす弦（盛り上がってから）  bass [楽器, 動き]
//   perc   打楽器の型（PERC の名前）か null。full = はじめから全部の楽器で（試しに聴いてもらった 3 曲）

/** 楽器の、録音のある高さ [低い, 高い]（public/sounds/index.json と同じ。テストで確かめる） */
export const RANGE = {
  piano: [28, 96], glocken: [72, 102], musicbox: [60, 95], accordion: [48, 88], nylon: [40, 84], steel: [40, 84], upright: [28, 55], bass: [28, 55],
  violin: [55, 95], cello: [36, 64], pizz: [36, 86], harp: [36, 96], strings: [36, 88], trumpet: [55, 87], tuba: [28, 52], mutetrumpet: [55, 87],
  horn: [41, 77], brass: [43, 83], sax: [46, 78], oboe: [58, 86], clarinet: [50, 86], piccolo: [74, 102], flute: [60, 96], shakuhachi: [55, 83],
  shamisen: [48, 84], koto: [48, 88],
  marimba: [48, 96], bassoon: [34, 70], trombone: [34, 74], cbass: [28, 56], trem: [40, 88], strhi: [88, 104], timp: [40, 58], choir: [43, 83], celesta: [60, 105], cembalo: [36, 88], pipeorgan: [36, 96],
};
/** 伸ばす楽器（一覧 index.json の hold と同じ。テストで確かめる） */
export const HOLD = new Set(['accordion', 'violin', 'cello', 'strings', 'trumpet', 'tuba', 'mutetrumpet', 'horn', 'brass', 'sax', 'oboe', 'clarinet', 'piccolo', 'flute', 'shakuhachi',
  'organ', 'drive', 'synbass', 'square', 'saw', 'pad', 'synstr', 'bassoon', 'trombone', 'cbass', 'trem', 'choir', 'strhi', 'pipeorgan']);
/** 旋律がいちばん気持ちよく鳴る、平均の高さ */
export const SWEET = {
  piano: 74, glocken: 88, musicbox: 84, accordion: 67, nylon: 64, violin: 78, cello: 55, strings: 74, trumpet: 71, mutetrumpet: 76, horn: 62, brass: 67,
  sax: 66, oboe: 69, clarinet: 70, piccolo: 90, flute: 79, shakuhachi: 70, shamisen: 66, koto: 72, harp: 74,
};
/** 和音のいちばん低い音・低音のいちばん低い音 */
export const CHORD_LOW = { horn: 50, brass: 50, nylon: 52, steel: 52 }; // ほかは 55
export const BASS_LOW = { bass: 33, upright: 32, tuba: 30 }; // ほかは 36

const acc = (lead, chord, bass, more) => ({ mix: 'turn', harm: 1, pad: 'strings', perc: null, lead, chord, bass, ...more });

/** 試しに編曲して、この感じで決まった 3 曲 */
export const FIXED = {
  korobeiniki: acc(['violin', 'accordion'], ['steel', 'strum'], ['bass', 'eight'], { mix: 'both', by: 0, perc: 'dance', full: true }),
  furusato: acc(['flute', 'oboe'], ['piano', 'arp'], ['cello', 'long'], { extra: 'harp', full: true }),
  chairo: acc(['mutetrumpet', 'sax'], ['piano', 'comp'], ['upright', 'walk'], { mix: 'both', by: 1, harm: 2, pad: null, perc: 'shuffle', full: true }),
};

/** 全パートの楽譜が見つからなかったクラシックと行進曲：歌謡曲ふうにせず、弦・木管・ピアノだけで控えめに（行進曲は小太鼓も）。ハモりは付けない */
const calm = (lead, chord, bass, more) => acc(lead, chord, bass, { harm: 0, ...more });
export const CLASSIC = {
  'donau-sazanami': calm(['violin', 'clarinet'], ['piano', 'waltz'], ['cello', 'one']),
  'spring-mendel': calm(['violin', 'flute'], ['piano', 'arp'], ['cello', 'long']),
  amaryllis: calm(['flute', 'oboe'], ['piano', 'arp'], ['cello', 'long']),
  surprise: calm(['violin', 'oboe'], ['pizz', 'block'], ['cello', 'half']),
  ifudodo: calm(['violin', 'clarinet'], ['piano', 'block'], ['cello', 'half'], { perc: 'snare' }),
  toysoldier: calm(['flute', 'clarinet'], ['piano', 'block'], ['pizz', 'oom'], { perc: 'snare' }),
  csikos: calm(['violin', 'clarinet'], ['pizz', 'back'], ['cello', 'one'], { perc: 'snare' }),
};

/** 感じ（.種類）→ 組み合わせ 2〜3 とおり */
export const PLANS = {
  march: [
    acc(['piccolo', 'trumpet'], ['horn', 'back'], ['tuba', 'oom'], { pad: null, perc: 'march' }),
    acc(['trumpet', 'clarinet'], ['horn', 'back'], ['tuba', 'oom'], { perc: 'march' }),
    acc(['accordion', 'violin'], ['nylon', 'back'], ['upright', 'oom'], { perc: 'soft' }),
  ],
  'march.J': [
    acc(['accordion', 'violin'], ['nylon', 'back'], ['upright', 'oom'], { perc: 'soft' }),
    acc(['clarinet', 'flute'], ['piano', 'back'], ['upright', 'oom'], { perc: 'soft' }),
    acc(['trumpet', 'clarinet'], ['horn', 'back'], ['tuba', 'oom'], { perc: 'march' }),
  ],
  'march.K': [
    acc(['flute', 'glocken'], ['nylon', 'back'], ['upright', 'oom'], { perc: 'soft' }),
    acc(['clarinet', 'mutetrumpet'], ['piano', 'back'], ['upright', 'oom'], { perc: 'soft' }),
    acc(['piccolo', 'trumpet'], ['horn', 'back'], ['tuba', 'oom'], { pad: null, perc: 'march' }),
  ],
  hop: [
    acc(['mutetrumpet', 'sax'], ['piano', 'comp'], ['upright', 'walk'], { mix: 'both', by: 1, perc: 'shuffle' }),
    acc(['clarinet', 'mutetrumpet'], ['nylon', 'comp'], ['upright', 'walk'], { perc: 'shuffle' }),
    acc(['sax', 'accordion'], ['piano', 'comp'], ['upright', 'walk'], { perc: 'shuffle' }),
  ],
  waltz: [
    acc(['violin', 'accordion'], ['nylon', 'waltz'], ['upright', 'one'], { perc: 'waltz' }),
    acc(['clarinet', 'violin'], ['piano', 'waltz'], ['cello', 'one'], { perc: 'waltz' }),
    acc(['flute', 'oboe'], ['harp', 'waltz'], ['cello', 'one'], { perc: 'waltz' }),
  ],
  sway: [
    acc(['violin', 'oboe'], ['harp', 'sway'], ['upright', 'one'], { perc: 'sway' }),
    acc(['accordion', 'violin'], ['nylon', 'sway'], ['upright', 'one'], { perc: 'sway' }),
    acc(['sax', 'flute'], ['piano', 'sway'], ['upright', 'one'], { perc: 'sway' }),
  ],
  slow: [
    acc(['flute', 'oboe'], ['piano', 'arp'], ['cello', 'long'], { extra: 'harp' }),
    acc(['violin', 'clarinet'], ['harp', 'arp'], ['cello', 'long']),
    acc(['oboe', 'violin'], ['piano', 'arp'], ['cello', 'long']),
  ],
  'slow.J': [
    acc(['flute', 'oboe'], ['piano', 'arp'], ['cello', 'long'], { extra: 'harp' }),
    acc(['violin', 'accordion'], ['nylon', 'arp'], ['cello', 'long']),
    acc(['shakuhachi', 'violin'], ['koto', 'arp'], ['cello', 'long']),
  ],
  flow: [
    acc(['violin', 'flute'], ['harp', 'arp'], ['cello', 'long']),
    acc(['clarinet', 'violin'], ['piano', 'arp'], ['cello', 'long']),
    acc(['oboe', 'violin'], ['piano', 'arp'], ['cello', 'long'], { extra: 'harp' }),
  ],
  // お祭りと、わらべうた・民謡：和音は根音と五度だけ。弦でふくらませず、楽器を重ねて厚くする
  matsuri: [
    acc(['shakuhachi', 'shamisen'], ['koto', 'fifth'], ['pizz', 'oom'], { harm: 0, pad: null, perc: 'wa' }),
    acc(['shamisen', 'shakuhachi'], ['koto', 'fifth'], ['pizz', 'oom'], { harm: 0, pad: null, perc: 'wa' }),
    acc(['koto', 'shakuhachi'], ['shamisen', 'fifth'], ['pizz', 'oom'], { harm: 0, pad: null, perc: 'wa' }),
  ],
  'slow.W': [
    acc(['shakuhachi', 'koto'], ['koto', 'fifth'], ['cello', 'long'], { harm: 0, pad: null }),
    acc(['koto', 'shakuhachi'], ['koto', 'fifth'], ['cello', 'long'], { harm: 0, pad: null }),
  ],
  dance: [
    acc(['violin', 'accordion'], ['steel', 'strum'], ['bass', 'eight'], { mix: 'both', by: 0, perc: 'dance' }),
    acc(['accordion', 'trumpet'], ['nylon', 'strum'], ['bass', 'eight'], { perc: 'dance' }),
    acc(['clarinet', 'violin'], ['steel', 'strum'], ['bass', 'eight'], { perc: 'dance' }),
  ],
  'dance.C': [
    acc(['violin', 'flute'], ['pizz', 'back'], ['upright', 'four'], { perc: 'gallop' }),
    acc(['clarinet', 'violin'], ['pizz', 'back'], ['upright', 'four'], { perc: 'gallop' }),
  ],
  'dance.M': [
    acc(['violin', 'piccolo'], ['horn', 'back'], ['upright', 'four'], { perc: 'gallop' }),
    acc(['trumpet', 'violin'], ['accordion', 'back'], ['upright', 'four'], { perc: 'gallop' }),
  ],
  grand: [
    acc(['trumpet', 'violin'], ['brass', 'block'], ['tuba', 'half'], { perc: 'grand' }),
    acc(['violin', 'trumpet'], ['horn', 'block'], ['cello', 'half'], { perc: 'grand' }),
    acc(['trumpet', 'horn'], ['brass', 'block'], ['tuba', 'half'], { perc: 'grand' }),
  ],
  latin: [
    acc(['clarinet', 'accordion'], ['nylon', 'habanera'], ['upright', 'habanera'], { perc: 'latin' }),
    acc(['accordion', 'violin'], ['nylon', 'habanera'], ['upright', 'habanera'], { perc: 'latin' }),
  ],
  'latin.C': [
    acc(['clarinet', 'mutetrumpet'], ['piano', 'habanera'], ['upright', 'habanera'], { perc: 'latin' }),
    acc(['accordion', 'clarinet'], ['nylon', 'habanera'], ['upright', 'habanera'], { perc: 'latin' }),
  ],
};
/** 曲 → 表の鍵。わらべうた・民謡は、どの感じでも和の楽器で */
export const planKey = ({ feel, genre }) => {
  if (genre === 'W') return feel === 'slow' ? 'slow.W' : 'matsuri';
  return PLANS[`${feel}.${genre}`] ? `${feel}.${genre}` : PLANS[feel] ? feel : 'march';
};

/** はじめから入っている 9 曲（和音の情報が無いので、いまのパートをそのまま弾く）。split = 伴奏の 1 つだけの音を低音の楽器に */
export const BUILTIN = {
  twinkle: { lead: ['musicbox', 'flute'], chord: 'harp', bass: 'pizz', perc: null },
  mary: { lead: ['flute', 'clarinet'], chord: 'nylon', bass: 'upright', perc: 'soft' },
  frog: { lead: ['clarinet', 'flute'], chord: 'pizz', bass: 'upright', perc: 'soft' },
  joy: { lead: ['strings', 'trumpet'], chord: 'horn', bass: 'cello', perc: 'grand' },
  butterfly: { lead: ['flute', 'violin'], chord: 'nylon', bass: 'upright', perc: 'soft' },
  london: { lead: ['mutetrumpet', 'clarinet'], chord: 'piano', bass: 'upright', perc: 'soft' },
  jingle: { lead: ['clarinet', 'trumpet'], chord: 'piano', bass: 'upright', perc: 'soft', sleigh: true },
  minuet: { lead: ['piano', 'piano'], chord: 'piano', bass: 'piano', perc: null },
  nacht: { lead: ['violin', 'strings'], chord: 'strings', bass: 'cello', perc: null },
};

/** 和音の刻み：[小節の頭からの拍, 長さ, 強さ]。up = 裏の場所（はねる曲は 2/3 か 3/4） */
export const CHORD_BEATS = {
  strum: ({ up }) => [[up, 0.3, 0.55], [1, 0.3, 0.69], [1 + up, 0.3, 0.5], [2 + up, 0.3, 0.57], [3, 0.3, 0.71], [3 + up, 0.3, 0.52], ...(up === 0.5 ? [[3.75, 0.2, 0.46]] : [])],
  back: ({ len, up, fast }) => Array.from({ length: len }, (_, k) => (fast ? (k % 2 ? [k, 0.45, 0.5] : null) : [k + up, 0.32, k % 2 ? 0.48 : 0.52])).filter(Boolean),
  waltz: ({ len }) => Array.from({ length: len - 1 }, (_, k) => [k + 1, 0.5, k ? 0.46 : 0.5]),
  sway: ({ len, tri, up }) => Array.from({ length: len }, (_, k) => (tri ? [[k + 1 / 3, 0.28, 0.42], [k + 2 / 3, 0.28, 0.46]] : [[k + up, 0.45, 0.45]])).flat(),
  comp: ({ up, odd }) => (odd ? [[1, 0.3, 0.55], [1 + up, 0.5, 0.61], [3 + up, 0.3, 0.52]] : [[up, 0.3, 0.58], [2, 0.6, 0.55]]),
  habanera: ({ len }) => (len === 2 ? [[1, 0.4, 0.5], [1.5, 0.4, 0.46]] : [[0.5, 0.4, 0.46], [1, 0.4, 0.5], [1.5, 0.4, 0.44], [2.5, 0.4, 0.46], [3, 0.4, 0.5], [3.5, 0.4, 0.44]]),
  block: ({ len }) => Array.from({ length: Math.ceil(len / 2) }, (_, k) => [k * 2, 1.8, k ? 0.5 : 0.58]),
};

/** 低音の動き：[拍, 長さ, 根音からどれだけ, 強さ]。'5' = 五度（和音に合わせる）、'n' = 次の和音へのつなぎ */
export const BASS_MOVES = {
  eight: ({ up }) => [[0, 0.42, 0, 0.79], [up, 0.42, 0, 0.64], [1, 0.42, 12, 0.66], [1 + up, 0.42, 0, 0.64], [2, 0.42, '5', 0.79], [2 + up, 0.42, 0, 0.64], [3, 0.42, 12, 0.66], [3 + up, 0.42, '5', 0.64]],
  walk: ({ len }) => [[0, 0.92, 0, 0.77], ...(len > 2 ? [[1, 0.92, '3', 0.7]] : []), ...(len > 3 ? [[2, 0.92, '5', 0.77]] : []), [len - 1, 0.92, 'n', 0.7]],
  oom: ({ len }) => [[0, 0.8, 0, 0.72], ...(len > 1 ? [[len === 4 ? 2 : 1, 0.8, '5', 0.64]] : [])].filter(([x]) => len !== 3 || !x),
  one: ({ len, odd }) => [[0, Math.min(len, 3) * 0.9, odd ? '5' : 0, 0.66]],
  four: ({ len }) => Array.from({ length: len }, (_, k) => [k, 0.6, k % 2 ? '5' : 0, k ? 0.6 : 0.7]),
  half: ({ len }) => Array.from({ length: Math.ceil(len / 2) }, (_, k) => [k * 2, 1.8, 0, k ? 0.6 : 0.68]),
  long: ({ len }) => [[0, len, 0, 0.55]],
  habanera: ({ len }) => (len === 2 ? [[0, 0.7, 0, 0.72], [0.75, 0.22, '5', 0.56], [1, 0.45, 12, 0.6], [1.5, 0.45, '5', 0.58]] : [[0, 1.3, 0, 0.72], [1.5, 0.45, '5', 0.6], [2, 0.9, 12, 0.62], [3, 0.8, '5', 0.6]]),
};

const each = (len, fn) => Array.from({ length: len }, (_, k) => fn(k)).flat();
/**
 * 打楽器の型。beats(小節) → [楽器, 呼び名, 拍, 強さ]（lv = 盛り上がり 0〜3）、crash = 区切りの頭、fill = 区切りの前
 * 叩く太鼓と似た低い音（低いタム）は使わず、キックと大太鼓は小さくする
 */
export const PERC = {
  dance: {
    crash: ['kit', 'crash', 0.5], fill: 'kit',
    beats: ({ len, lv, odd, up, tri, fast }) => [
      ...(odd ? [0, 2, 2 + up] : [0, 1 + up, 2]).map((x) => ['kit', 'kick', x, 0.5]),
      ...each(len, (k) => (k % 2 || (len === 3 && k === 2) ? [['kit', 'snare', k, 0.58], ...(lv > 2 ? [['kit', 'clap', k, 0.36]] : [])] : [])),
      ...each(len, (k) => [['kit', 'hat', k, 0.56], ['kit', k === len - 1 ? 'hatopen' : 'hat', k + up, 0.46]]),
      ...(lv && !tri && !fast ? each(len * 4, (i) => [['kit', 'maracas', i / 4, i % 2 ? 0.26 : 0.36]]) : []),
    ],
  },
  shuffle: {
    crash: ['kit', 'crash', 0.46], fill: 'kit',
    beats: ({ len, lv, up }) => each(len, (k) => [
      ['kit', 'ride', k, k % 2 ? 0.64 : 0.54], ['kit', 'kick', k, 0.3],
      ...(k % 2 ? [['kit', 'ride', k + up, 0.5], ['kit', 'hatpedal', k, 0.56], ['kit', 'snare', k, lv > 1 ? 0.42 : 0.34]] : []),
    ]),
  },
  soft: {
    crash: ['kit', 'crash', 0.36], fill: 'kit',
    beats: ({ len, lv, up }) => each(len, (k) => [
      ['kit', 'hat', k + up, 0.4], ...(k % 2 ? [['kit', 'stick', k, 0.5]] : lv ? [['kit', 'kick', k, 0.34]] : []),
      ...(lv > 1 ? [['kit', 'hat', k, 0.34]] : []), ...(lv > 2 && k % 2 ? [['kit', 'tamb', k, 0.3]] : []),
    ]),
  },
  march: {
    crash: ['orch', 'cymbal', 0.44], fill: 'orch',
    beats: ({ len, lv, up, tri }) => each(len, (k) => [
      ...(k % 2 ? [] : [['orch', 'bassdrum', k, k ? 0.32 : 0.4]]), ['orch', 'snare', k, k % 2 ? 0.42 : 0.3], ['orch', 'snare', k + up, 0.24],
      ...(lv > 1 && !tri && k % 2 ? [['orch', 'snare', k + 0.75, 0.24]] : []),
    ]),
  },
  // 小太鼓だけ（CLASSIC の行進曲）。はじめの区切りは休み
  snare: {
    crash: null, fill: null,
    beats: ({ len, lv, up }) => (lv ? each(len, (k) => [['orch', 'snare', k, k % 2 ? 0.28 : 0.34], ...(lv > 1 && k % 2 ? [['orch', 'snare', k + up, 0.22]] : [])]) : []),
  },
  waltz: {
    crash: ['kit', 'crash', 0.3], fill: null,
    beats: ({ len, lv }) => each(len, (k) => (k ? [['kit', 'hat', k, 0.42], ...(lv > 1 ? [['kit', 'tamb', k, 0.24]] : [])] : lv ? [['kit', 'ride', 0, 0.42]] : [])),
  },
  sway: {
    crash: ['kit', 'crash', 0.26], fill: null,
    beats: ({ len, lv, up }) => (lv ? each(len, (k) => [['kit', 'shaker', k, 0.3], ['kit', 'shaker', k + up, 0.24], ...(lv > 1 && !k ? [['kit', 'triangle', 0, 0.26]] : [])]) : []),
  },
  grand: {
    crash: ['orch', 'cymbal', 0.5], fill: 'orch',
    beats: ({ len, lv }) => [['orch', 'bassdrum', 0, 0.38], ...(lv > 1 ? each(len, (k) => (k % 2 ? [['orch', 'snare', k, 0.3]] : [])) : [])],
  },
  latin: {
    crash: ['kit', 'crash', 0.34], fill: 'conga',
    beats: ({ len, lv, odd }) => [
      ...[0.5, 1.5, 1.75, 2.5, 3, 3.5].map((x) => ['kit', 'conga', x, x % 1 === 0.5 ? 0.44 : 0.36]),
      ...each(len * 2, (i) => [['kit', 'cabasa', i / 2, i % 2 ? 0.4 : 0.32]]),
      ...(lv ? (len === 2 && odd ? [0.5, 1] : [0, 0.75, 1.5, 2.5, 3]).map((x) => ['kit', 'claves', x, 0.42]) : []),
    ],
  },
  gallop: {
    crash: ['kit', 'crash', 0.4], fill: 'kit',
    beats: ({ len, lv, up }) => each(len, (k) => [
      ['kit', 'hat', k + up, 0.44], ['kit', 'stick', k, 0.4], ...(lv && k % 2 ? [['kit', 'snare', k, 0.4]] : []), ...(lv > 1 ? [['kit', 'tamb', k + up, 0.26]] : []),
    ]),
  },
  wa: {
    crash: null, fill: null,
    beats: ({ len, lv, up }) => [
      ['kit', 'claves', 0, 0.44], ...(len > 2 ? [['kit', 'claves', 2, 0.34]] : []),
      ...(lv ? each(len, (k) => [['kit', 'trianglemute', k + up, 0.3]]) : []), ...(lv > 1 ? [['kit', 'blockhi', len - 1, 0.34], ['kit', 'blockhi', len - 1 + up, 0.28]] : []),
    ],
  },
};

/** 打楽器を数えるときの長さ（秒）。書いていないものは 0.25 */
export const HIT_SEC = { crash: 1.6, cymbal: 1.6, ride: 0.5, hatopen: 0.5, triangle: 0.8, bassdrum: 0.8 };

// ---- 読み込んだ曲 ----
const spread = (rows) => rows.flatMap(([inst, n]) => Array(n).fill(inst));
/** MIDI の楽器の番号 0〜127 → 近い楽器。電子の音の番号も、いまの味に合う楽器で鳴らす */
export const PROGRAMS = spread([
  ['piano', 8], ['glocken', 2], ['musicbox', 1], ['glocken', 1], ['musicbox', 2], ['glocken', 1], ['steel', 1], // ピアノ・鍵盤打楽器
  ['accordion', 8], ['nylon', 1], ['steel', 7], ['upright', 1], ['bass', 7], // オルガン・ギター・ベース
  ['violin', 2], ['cello', 1], ['upright', 1], ['strings', 1], ['pizz', 1], ['harp', 1], ['pizz', 1], ['strings', 7], ['brass', 1], // 弦・合奏
  ['trumpet', 1], ['brass', 1], ['tuba', 1], ['mutetrumpet', 1], ['horn', 1], ['brass', 3], ['sax', 4], ['oboe', 2], ['cello', 1], ['clarinet', 1], // 金管・木管
  ['piccolo', 1], ['flute', 4], ['shakuhachi', 1], ['flute', 2], ['clarinet', 8], ['strings', 16], // 笛・電子の音
  ['shamisen', 3], ['koto', 1], ['musicbox', 1], ['accordion', 1], ['violin', 1], ['oboe', 1], ['glocken', 1], ['pizz', 7], ['piano', 8], // 民族楽器・そのほか
]);
/** パートの名前 → 楽器（上から順に見る） */
export const NAMES = [
  [/piccolo|ピッコロ/i, 'piccolo'], [/shakuhachi|尺八/i, 'shakuhachi'], [/shamisen|三味線/i, 'shamisen'], [/koto|琴|箏/i, 'koto'],
  [/flute|recorder|フルート|リコーダー|笛/i, 'flute'], [/oboe|オーボエ/i, 'oboe'], [/clarinet|クラリネット/i, 'clarinet'], [/sax|サックス|サクソ/i, 'sax'],
  [/bassoon|fagott|ファゴット/i, 'cello'], [/trumpet|cornet|トランペット|コルネット/i, 'trumpet'], [/trombone|トロンボーン|brass|金管/i, 'brass'],
  [/horn|ホルン/i, 'horn'], [/tuba|チューバ/i, 'tuba'], [/accordion|アコーディオン/i, 'accordion'],
  [/contrabass|double bass|コントラバス/i, 'upright'], [/cello|チェロ/i, 'cello'], [/violin|viola|バイオリン|ヴァイオリン|ビオラ|ヴィオラ/i, 'violin'],
  [/strings|弦/i, 'strings'], [/harp|ハープ/i, 'harp'], [/guitar|ギター/i, 'nylon'], [/bass|ベース/i, 'bass'],
  [/glocken|鉄琴/i, 'glocken'], [/music ?box|オルゴール/i, 'musicbox'],
];
/** 打楽器のチャンネルの番号 → kit の呼び名 */
export const GM_DRUMS = {
  35: 'kick', 36: 'kick', 37: 'stick', 38: 'snare', 39: 'clap', 40: 'snare', 41: 'tom4', 42: 'hat', 43: 'tom4', 44: 'hatpedal', 45: 'tom3', 46: 'hatopen', 47: 'tom3',
  48: 'tom2', 49: 'crash', 50: 'tom1', 51: 'ride', 52: 'crash', 53: 'ridebell', 54: 'tamb', 55: 'crash', 56: 'cowbell', 57: 'crash', 59: 'ride', 60: 'bongohi', 61: 'bongolo',
  62: 'conga', 63: 'conga', 64: 'conga', 65: 'bongohi', 66: 'bongolo', 67: 'cowbell', 68: 'cowbell', 69: 'cabasa', 70: 'maracas', 73: 'cabasa', 74: 'cabasa',
  75: 'claves', 76: 'blockhi', 77: 'blocklo', 80: 'trianglemute', 81: 'triangle', 82: 'shaker', 83: 'sleigh', 85: 'castanets',
};
