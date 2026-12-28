// Service Worker（オフラインで使えるようにする）を登録し、新しい版が来たら知らせる
import { toast } from './ui/toast.js';
import { OFFLINE_PAGE } from './core/appUrl.js';

// 通信なしで開けるか：wait = 保存している途中、ready = 保存した、none = このブラウザでは保存できない、page = オフライン版そのもの
let state = OFFLINE_PAGE ? 'page' : 'wait';
const listeners = new Set();
const set = (next) => {
  if (state === next || OFFLINE_PAGE) return;
  state = next;
  for (const fn of [...listeners]) fn(state);
};
export const offlineState = () => state;
export function onOffline(fn, life) {
  listeners.add(fn);
  life.signal.addEventListener('abort', () => listeners.delete(fn), { once: true });
}

/** 保存が済んだか。動いている Service Worker があり、ページがしまってあるときだけ ready にする */
async function check(reg) {
  if (reg.active) set((await caches.match('./index.html')) ? 'ready' : 'none');
}

export function registerSW() {
  if (OFFLINE_PAGE) return; // 1 枚に全部入っているので、しまうものが無い
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return set('none');
  const go = async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      const first = reg.installing ?? reg.waiting;
      const verify = () => check(reg).catch(() => set('none')); // 待たない（下の updatefound を取りこぼさないように）
      if (reg.active) verify();
      else first?.addEventListener('statechange', () => {
        if (first.state === 'activated') verify();
        else if (first.state === 'redundant') set('none'); // しまえなかった
      });
      // 読み込み直すのは「更新する」を押したときだけ（初めて開いたときの引き継ぎでは読み込み直さない）
      let asked = false;
      const offer = (worker) =>
        toast('新しい版があります', {
          action: {
            label: '更新する',
            run: () => {
              asked = true;
              worker.postMessage('skipWaiting');
            },
          },
        });
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
        });
      });
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded || !asked) return;
        reloaded = true;
        location.reload();
      });
    } catch {
      set('none'); // 登録できない環境（アプリの中のブラウザ・file:// など）。通信があればそのまま使える
    }
  };
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}
