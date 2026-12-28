// このページの置き場所。ふつうの版と、1 枚にまとめたオフライン版（offline.html）で変わるところ
/* global __OFFLINE_PAGE__, __APP_URL__ */

/** 1 枚にまとめたオフライン版か（vite.config.js の singleFile が作る） */
export const OFFLINE_PAGE = typeof __OFFLINE_PAGE__ === 'boolean' && __OFFLINE_PAGE__;

/** 人に渡せるゲームのアドレス。端末に保存したページは自分のアドレスを渡しても開けないので、公開しているほうを返す */
export const appUrl = () => (OFFLINE_PAGE ? __APP_URL__ : location.origin + location.pathname);

/** オフライン版のアドレス */
export const offlineUrl = () => new URL('offline.html', OFFLINE_PAGE ? __APP_URL__ : location.href).href;

/** アドレスの <name>=1 を読んで外したアドレスを返す（付いていなければ null） */
export function stripFlag(href, name) {
  const url = new URL(href);
  if (url.searchParams.get(name) !== '1') return null;
  url.searchParams.delete(name);
  return url.href;
}

// 画面の場所（#/game/flash など）。ふつうの版はアドレスの # に置く。
// オフライン版はアドレスを変えない：iPad のアプリが保存したページを開いているときに # を変えると、
// WebKit がページごと落とすことがある（webarchive をファイルとして開いたとき。WKWebView で確認）
let place = OFFLINE_PAGE ? location.hash : '';
export const currentHash = () => (OFFLINE_PAGE ? place : location.hash);

/** 画面を変えずに、アドレスだけを書き換える */
export function replaceUrl(url) {
  if (!OFFLINE_PAGE) history.replaceState(null, '', url);
  else if (url.startsWith('#')) place = url;
}

/** 画面が変わったら route を呼ぶ。オフライン版では、# のリンクを押したことを自分で受け取る */
export function watchPlace(route) {
  if (!OFFLINE_PAGE) return window.addEventListener('hashchange', route);
  document.addEventListener('click', (e) => {
    const link = e.target instanceof Element && e.target.closest('a[href^="#/"]');
    if (!link || e.defaultPrevented) return;
    e.preventDefault();
    const to = link.getAttribute('href');
    if (to === place) return;
    place = to;
    route();
  });
}

// 「オフライン版を開く」を押したしるし。開いた先で 1 回だけ、保存のしかたを知らせる
const SAVING = 'onpu-beat-flash.saving';
export function markSaving() {
  try {
    sessionStorage.setItem(SAVING, '1');
  } catch {
    /* 残せない環境では、知らせを出さないだけ */
  }
}
export function takeSaving() {
  try {
    const was = sessionStorage.getItem(SAVING) === '1';
    sessionStorage.removeItem(SAVING);
    return was;
  } catch {
    return false;
  }
}
