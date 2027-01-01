// 聞き取りを、画面とは別のところで行う（render/listenFile.js が呼ぶ）
import { hear } from './index.js';

self.onmessage = ({ data: { wave, rate } }) => {
  try {
    self.postMessage({ ear: hear(wave, rate, (p) => self.postMessage({ p })) });
  } catch (e) {
    self.postMessage({ error: e.message, code: e.code ?? 'flat' });
  }
};
