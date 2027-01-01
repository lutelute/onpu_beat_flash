// 太鼓の判定 → 見せ方（画面に触らない計算だけ）。流れる丸・楽譜・判定の字が、同じものを使う。描くのは render/drumHitFx.js
//   色だけでなく、形（輪か ×）・すじの数・字の大きさでも見分けられるようにする

/** rays = 散る光のすじの数、mark = 形、size = 判定の字の大きさ（行の高さに対して） */
export const HITS = {
  perfect: { label: 'Perfect', mark: 'burst', rays: 8, size: 0.88 },
  great: { label: 'Great', mark: 'ring', rays: 4, size: 0.74 },
  good: { label: 'Good', mark: 'thin', rays: 0, size: 0.66 },
  wrong: { label: 'ちがう面', mark: 'cross', rays: 0, size: 0.66 },
  miss: { label: 'Miss', mark: 'faint', rays: 0, size: 0.58 },
};

/**
 * 5 つのどれか。ちがう面は wrong、叩かなかった・面は合っているが大きくずれたのは miss
 * （core/drumRun.js の wrongSide は記録のためのもので、大きくずれた Miss も含む。ここでは分ける）
 * @param note 判定の済んだ音（core/rhythmEngine.js の note）
 */
export function hitType({ grade, given, item }) {
  if (grade !== 'miss') return grade;
  return given != null && given !== item.kind ? 'wrong' : 'miss';
}

/**
 * 判定の結果 { dt, note }（core/drumGame.js の press・sweep の戻り値）→ 見せ方
 * @returns {{ type, side: 'early' | 'late' | '', label, timing, text, tapped: 叩いた判定か, big }}
 */
export function hitLook({ dt, note }) {
  const type = hitType(note);
  const tapped = note.given != null;
  const late = dt >= 0;
  const off = type === 'miss' && tapped; // 叩いたが、大きくずれた
  const near = type === 'great' || type === 'good';
  const label = off ? (late ? '遅すぎ' : '早すぎ') : HITS[type].label;
  const timing = near ? (late ? '遅め' : '早め') : '';
  return { type, side: off || near ? (late ? 'late' : 'early') : '', label, timing, text: timing ? `${label} ${timing}` : label, tapped, big: !!note.item.big };
}
