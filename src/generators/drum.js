// 太鼓ビート：難しさだけを持つ小さな生成器。曲は core/songbook.js、譜面は core/drumChart.js、進め方は modes/drum.js
// 成績は、叩いた音の入っていたリズムの型ごとに取る（型はリズム練習と同じ。置き場は別）
import { DRUM_LEVELS } from '../core/drumChart.js';
import { CELLS, cellById } from './rhythmPattern.js';

const LEVELS = Object.entries(DRUM_LEVELS).map(([id, { label }]) => ({ id, label }));

export const drum = {
  id: 'drum',
  title: '太鼓ビート',
  space: 'drum',
  defaults: { level: 'easy' },

  fields: () => [{ key: 'level', type: 'segmented', label: '難しさ', options: LEVELS, note: '演奏中も、帯の − と ＋ で変えられます' }],
  live: [{ key: 'level', label: '難しさ', options: LEVELS }],

  allKeys: () => CELLS.map((c) => c.id),
  pool: () => [],
  /** 譜面は曲ごとに決まっているので、1 問ずつは作らない */
  make: () => ({ key: '', answer: null, prompt: { type: 'drum' } }),
  answerPad: () => ({ type: 'none' }),
  answerLabel: () => '',
  keyLabel: (key) => cellById(key)?.label ?? key,
  summary: (s) => DRUM_LEVELS[s.level]?.label ?? '',
  signature: (s) => s.level,
};
