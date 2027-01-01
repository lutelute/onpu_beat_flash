// 太鼓ビートの舞台の決まり（画面に触らない計算だけ）：提灯の灯り方・お客さんの人数と置き場・節目のコンボ・跳ね方・盛り上がり
// 描くのは render/drumStage.js・art/drumCrowd.js・art/lantern.js
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const LANTERNS = 10;
/** i 番め（0〜9）の提灯が、下からどれだけ灯っているか（0〜1） */
export const lanternFill = (i, gauge) => clamp((gauge - i * 10) / 10, 0, 1);

export const GUESTS = 5;
/** 出てくる人数。はじめは 1 人で、いちばん増えたときのゲージ（減っても帰らない）20% ごとに 1 人 */
export const guestCount = (most, room = GUESTS) => Math.min(room, GUESTS, 1 + Math.floor(most / 20 + 1e-9));

/** 節目のコンボ：50・100・以後 100 ごと。節目でなければ 0 */
export const comboMark = (n) => (n === 50 || (n > 0 && n % 100 === 0) ? n : 0);

/** 続けて何回 Miss したら心配するか */
export const WORRY = 3;

/** 跳ねる高さ（0〜1）。phase = 拍の中の位置（0〜1）、head = 小節の頭。着地は拍の頭 */
export const hopOf = (phase, head) => 4 * phase * (1 - phase) * (head ? 1 : 0.55);

/** 曲の s 秒の盛り上がり（0〜3） */
export const heatAt = (phrases, s) => {
  let heat = phrases[0]?.heat ?? 0;
  for (const p of phrases) {
    if (p.s > s + 1e-6) break;
    heat = p.heat;
  }
  return heat;
};

const TALL = 40; // お客さんを出す、いちばん低い高さ（px）
/**
 * お客さんの置き場。口で言うリズムの下の空いたところ。狭いところでは人数を減らし、低いところでは出さない
 * @param lay core/drumFlow.js の laneLayout
 * @returns {{ room: 出せる人数, size: 1 人の高さ, y: 足もと, top: 手を挙げて跳ねても、ここより上に出ない }}
 */
export function guestPlace(lay) {
  const top = lay.y + lay.band / 2 + lay.word + 12;
  const y = lay.h - 11;
  const free = y - top;
  // 跳ねる分を残す。横は、5 人が並べる大きさまで小さくしてよい
  const size = Math.min(free / 1.26, 96, Math.max(50, (lay.w - 14) / (GUESTS * 0.92)));
  if (size < TALL) return { room: 0, size: 0, y, top };
  return { room: clamp(Math.floor((lay.w - 12) / (size * 0.92)), 1, GUESTS), size, y, top };
}
/** i 人めの横の位置。出てくる順に、まん中から外へ */
export const guestX = (i, room, w) => {
  const step = Math.min((w - 18) / room, 190);
  const turn = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
  return w / 2 + (turn + (room % 2 ? 0 : -0.5)) * step;
};
