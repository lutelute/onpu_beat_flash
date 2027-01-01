// 太鼓ビートの曲の棚。曲集（156KB）は、太鼓ビートを開いたときにだけ読み込む（ほかのゲームの開きはじめを重くしない）
import { makeShelf } from '../core/songShelf.js';
import { mySongs } from '../core/songStore.js';

let loading = null;
/** → core/songShelf.js の棚。読めなければ例外（次に呼んだとき、もう一度読む） */
export function loadShelf() {
  loading ??= import('../data/songbook.js').then(({ BOOK }) => makeShelf(BOOK, mySongs)).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
