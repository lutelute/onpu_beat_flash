// リズム練習（tap.js）と、そのカード（rhythmCards.js）で同じにするもの
import { COLOR } from '../render/staff.js';

export const BPM = { min: 40, max: 160, step: 4 };
export const AHEAD = 0.18; // 音はこの秒数だけ先まで予約する。テンポの変更は、予約した音のすぐあとから効く
export const GRADE_COLOR = { perfect: COLOR.ok, great: COLOR.ok, good: COLOR.warn, miss: COLOR.ng };
export const GRADE_LABEL = { perfect: 'Perfect', great: 'Great', good: 'Good', miss: 'Miss' };
