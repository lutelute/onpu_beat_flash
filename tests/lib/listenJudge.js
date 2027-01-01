// 聞き取りの採点：正解の拍・小節の頭と、聞き取った格子をくらべる（tests/e2e/smoke.mjs と tests/shots/listen.mjs）
import { gridClock } from '../../src/core/listen/grid.js';

/** 速さ・拍子・感じの違う 12 曲。調整には使わない（聞き取りの数を決めるのは DEV の曲だけで） */
export const TWELVE = ['muramatsuri', 'furusato', 'korobeiniki', 'chairo', 'saints', 'bonnie', 'furudokei', 'habanera', 'radetzky', 'kojo', 'funiculi', 'gaisen'];
/** 調整に使った曲 */
export const DEV = ['senro', 'tengoku', 'sakura', 'cielito', 'momotaro', 'carmen', 'canon', 'donau', 'zuizui', 'morobito', 'johnny', 'entertainer', 'scarborough', 'toysoldier', 'amazing', 'kutsu', 'susanna', 'umi-matsubara', 'hotaru', 'clarinet',
  'oborozukiyo', 'momiji', 'yuyake', 'akaikutsu', 'nanatsu', 'paloma', 'londonderry', 'surprise', 'kalinka', 'omakiba', 'troika', 'turkey', 'csikos', 'turk-mozart', 'tetsudo', 'williamtell',
  'greensleeves', 'kanpai', 'moero', 'osolemio', 'toreador', 'usagi-dance', 'hakone', 'sym40', 'mapleleaf', 'hamabe', 'itsuki', 'swanee', 'volga', 'maggie', 'yurikago', 'mori-e'];

const sorted = (xs) => [...xs].sort((a, b) => a - b);

/** @param truth { title, bpm, bar, beats, bars }、grid 聞き取った格子 */
export function judge(truth, grid) {
  const c = gridClock(grid);
  const beats = truth.beats;
  const off = sorted(beats.map((t) => Math.abs(c.sec(Math.round(c.beat(t))) - t)));
  const bpm = (60 * (Math.round(c.beat(beats.at(-1))) - Math.round(c.beat(beats[0])))) / (beats.at(-1) - beats[0]);
  const exact = grid.tempos.length === 1 ? grid.tempos[0][1] : bpm;
  const median = off[off.length >> 1];
  const lean = 1000 * sorted(beats.map((t) => c.sec(Math.round(c.beat(t))) - t))[beats.length >> 1]; // ＋ は、聞き取った拍が遅い
  const beatOk = Math.abs(exact / truth.bpm - 1) < 0.02 && off[Math.floor(off.length * 0.9)] < 0.07;
  // 小節の頭：聞き取った頭のうち、正解の頭（2 拍子の曲は、2 拍ごとの頭のどれか）にあるもの
  const heads = [];
  for (let b = 0; c.sec(b) < beats.at(-1) + 0.05; b += grid.bar) if (c.sec(b) > beats[0] - 0.05) heads.push(c.sec(b));
  const good = heads.filter((t) => truth.bars.some((s) => Math.abs(s - t) < 0.08)).length / (heads.length || 1);
  return { title: truth.title, id: truth.id, bpm: truth.bpm, got: exact, error: 100 * Math.abs(exact / truth.bpm - 1), mid: 1000 * median, most: 1000 * off[Math.floor(off.length * 0.9)], bar: truth.bar, gotBar: grid.bar, lean, beatOk, barOk: beatOk && good > 0.9 };
}
export const rowText = (r) => `${r.title}｜${r.bpm}｜${r.got.toFixed(2)}（誤り ${r.error.toFixed(3)}%）｜ずれ ${r.mid.toFixed(1)} / ${r.most.toFixed(1)} ミリ秒｜拍 ${r.beatOk ? '○' : '×'}｜${r.bar} 拍子 → ${r.gotBar}、頭 ${r.barOk ? '○' : '×'}`;
