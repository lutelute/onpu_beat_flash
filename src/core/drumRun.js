// 太鼓ビートの進め方と数え方（画面にも音にも触らない）：叩いた面の決め方・数え始め・鳴らす順・結果のまとめ
import { drumFor } from './beatPads.js';

const ROWS = { kick: 'don', snare: 'don', hat: 'ka', open: 'ka' };
const SKINS = new Set([35, 36, 38, 40, 41, 43, 45, 47, 48, 50]); // 打楽器のチャンネルの、バス・スネア・タム

/**
 * MIDI の 1 打 → 'don' | 'ka' | null（数えない）
 * ビートパッドで割り当てた打ち方が先。割り当てが無ければ、打楽器のチャンネル（10）は太鼓の種類で、ふつうの鍵盤は白鍵 = ドン・黒鍵 = カッ
 */
export function sideOfHit(hit, bindings = {}) {
  if (!hit) return null;
  const id = `${hit.type}:${hit.channel}:${hit.number}`;
  if (Object.values(bindings).includes(id)) return ROWS[drumFor(hit, bindings)];
  if (hit.type !== 'note') return null; // ペダルなどを勝手に叩いたことにしない
  if (hit.channel === 10) return SKINS.has(hit.number) ? 'don' : 'ka';
  return [1, 3, 6, 8, 10].includes(hit.number % 12) ? 'ka' : 'don';
}

/**
 * 始まる前の数え。1 小節ぶん（3 拍より短い拍子は 2 小節ぶん）を、曲のはじめの速さで数える
 * 弱起の曲は、弱起の音の前で数え終わる（曲のはじめの休みも数えに使う）
 * @returns {{ from: 数え始めの秒（負）, end: 数え終わりの秒, beats: [{ s, left: あと何拍, accent }] }}
 */
export function countIn(chart, song) {
  const beat = chart.beats.length > 1 ? chart.beats[1] - chart.beats[0] : 60 / chart.bpm;
  // 読み込んだ曲は、主旋律が前奏のあとから入ることがあるので、どれかの音が鳴る前に
  const first = song.score ? song.score.from : song.up ? (song.own ? chart.music[0] : chart.music.find((n) => n.main))?.s ?? 0 : 0;
  const end = chart.beats.findLast((s) => s <= first + 1e-6) ?? 0;
  const quick = song.score && chart.perBar * beat < 1.3; // 全パートの速い曲は、1 小節だけでは短すぎる
  const n = chart.perBar < 3 || quick ? chart.perBar * 2 : chart.perBar;
  const beats = Array.from({ length: n }, (_, i) => ({ s: end - (n - i) * beat, left: n - i, accent: i % chart.perBar === 0 }));
  return { from: beats[0].s, end, beats };
}

/** 鳴らすものの並び（曲の秒の順）：数え・曲の音・拍の音。拍の音（beat）は、曲を鳴らさないときだけ使う */
export function makeCues(chart, count) {
  const heads = new Set(chart.bars.map((s) => s.toFixed(4)));
  return [
    ...count.beats.map((b) => ({ type: 'count', s: b.s, accent: b.accent })),
    ...chart.beats.filter((s) => s >= count.end - 1e-6 && s < chart.length - 1e-6).map((s) => ({ type: 'beat', s, accent: heads.has(s.toFixed(4)) })),
    ...chart.music.map((n) => ({ type: 'note', ...n })),
  ].sort((a, b) => a.s - b.s || (a.main ? 0 : 1) - (b.main ? 0 : 1));
}

/**
 * 一時停止のあとの数え。止めたところ（曲の秒 stop）のすぐ前の拍で数え終わるように、その 1 小節前から流す
 * （拍の途中で止めても、数字は曲の拍の上で替わる）。はじめの数えのあいだに止めたら、はじめの数え（count そのもの）をやり直す
 * @returns countIn と同じ形 { from, end, beats: [{ s, left }] }
 */
export function resumeCount(chart, count, stop) {
  if (stop < count.end - 1e-6) return count;
  const { beats, perBar: n } = chart;
  const beat = count.beats[1].s - count.beats[0].s;
  const i = Math.max(0, beats.findLastIndex((s) => s <= stop + 1e-6));
  const at = (k) => (k < 0 ? beats[0] + k * beat : beats[k]); // 曲の始まる前にも拍を延ばす
  const list = Array.from({ length: n }, (_, k) => ({ s: at(i - n + k), left: n - k }));
  return { from: list[0].s, end: beats[i], beats: list };
}

/**
 * 並びを、いまから少し先の分だけ順に取り出す。time(s) は速さを変えると変わるので、取り出すときに読む
 * take.seek(s) で、曲の s 秒から取り出し直す
 */
export function cueQueue(cues, time) {
  let next = 0;
  const take = (until) => {
    const from = next;
    while (next < cues.length && time(cues[next].s) < until) next++;
    return cues.slice(from, next);
  };
  take.seek = (s) => {
    const i = cues.findIndex((c) => c.s >= s - 1e-6);
    next = i < 0 ? cues.length : i;
  };
  return take;
}

/** 同時に鳴らす数の上限。旋律には席を残しておく。take(始まり, 終わり, 旋律か) → 鳴らしてよいか */
export function voiceLimit({ all = 16, back = 11 } = {}) {
  let ends = [];
  return (t, end, main) => {
    ends = ends.filter((x) => x > t);
    if (ends.length >= (main ? all : back)) return false;
    ends.push(end);
    return true;
  };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};

/** ちがう面を叩いた Miss（リズムは合っている） */
export const wrongSide = (r) => r.grade === 'miss' && r.given != null;

/**
 * 1 回分の記録 [{ cell, grade, dt, given }] → まとめ
 * @returns {{ rhythm: 型のある音の記録（ちがう面の Miss を除く）, hits, mean: ずれの平均（秒）, lean: いつものずれ（10 ミリ秒きざみ。直すほどでなければ 0）}}
 */
export function summarize(log) {
  const rhythm = log.filter((r) => r.cell && !wrongSide(r));
  const dts = log.filter((r) => r.grade !== 'miss').map((r) => r.dt);
  const mid = dts.length >= 20 ? median(dts) * 1000 : 0;
  const lean = Math.abs(mid) >= 25 - 1e-6 ? Math.sign(mid) * Math.round(Math.abs(mid) / 10) * 10 : 0;
  return { rhythm, hits: dts.length, mean: dts.length ? dts.reduce((a, b) => a + b, 0) / dts.length : 0, lean };
}

/** 「タイミングの調整」に足した値（±200 まで） */
export const addOffset = (offset, lean) => Math.max(-200, Math.min(200, offset + lean));

/** 曲の速さ → カードのテンポ（範囲ときざみに丸める） */
export const cardTempo = (bpm, { min, max, step }) => Math.max(min, Math.min(max, min + Math.round((bpm - min) / step) * step));

/** 結果の見出し */
export function headline({ completed, misses, judged, cleared, gauge }) {
  if (!completed) return '途中までの結果';
  if (judged && !misses) return 'フルコンボ！';
  if (cleared) return 'クリア！';
  return gauge < 40 ? 'もう一回！' : 'あと少し！';
}

export const CLEARED = 1;
export const FULL_COMBO = 2;
/** 記録に使う曲の番号。全パートの曲は譜面がちがうので、前の短い形の記録とは別に取る（前の記録は消さない） */
export const recordId = (song) => (song.full ? `${song.id}+full` : song.id);
/** 自己ベスト（点）の鍵。part は、読み込んだ曲でパートを選んだときだけ */
export const bestKey = (song, level, rate, part = 'auto') => `drum|${song}|${level}|${rate}${part === 'auto' ? '' : `|${part}`}`;
/** できた印の鍵（1 = クリア、2 = フルコンボ）。速さは問わない */
export const doneKey = (song, level) => `drumdone|${song}|${level}`;
