// 太鼓ビートのバンドの音を書き出して、強さを測る（ふだんの npm test には入らない）
//   node --test tests/shots/band.mjs                                  感じ 10 種から 1 曲ずつ
//   node --test --test-name-pattern=ほかの曲 tests/shots/band.mjs      いろいろな曲を 20 曲
// 決まり：最大 0.98 以下・無音でない・旋律が伴奏より 5dB 以上小さくない・いままでの音との差が 3dB 以内
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';
import { BOOK } from '../../src/data/songbook.js';

const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const PORT = 5396;
const out = join(process.cwd(), 'node_modules/.shots');
const outDir = join(out, 'dist-band');
/** 感じ 10 種から 1 曲ずつ（tests/e2e/smoke.mjs と同じ曲） */
const TEN = ['radetzky', 'chairo', 'furusato', 'barcarolle', 'yuyake', 'muramatsuri', 'korobeiniki', 'morobito', 'habanera', 'elise'];
const MORE = ['twinkle', 'jingle', 'joy', 'minuet', 'nacht', 'sakura', 'zuizui', 'hiraita', 'tetsudo', 'entertainer', ...BOOK.filter((_, i) => i % 24 === 3).map((x) => x.id)];
let server;
let browser;
let page;

before(async () => {
  mkdirSync(out, { recursive: true });
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
  server = await preview({ build: { outDir }, preview: { port: PORT, strictPort: true }, logLevel: 'error' });
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])] });
  page = await browser.newPage();
  await page.evaluateOnNewDocument(() => { window.__ONPU_E2E__ = true; });
  await page.goto(`http://localhost:${PORT}/#/game/drum`);
  await page.waitForSelector('.songpick-open');
});
after(async () => {
  await browser?.close();
  server?.httpServer.close();
});

test('コマ：バンドとピアノで、1 コマの計算の時間とコマ落ちを比べる', async (t) => {
  for (const tone of ['piano', 'band', 'piano', 'band']) {
    const p = await browser.newPage();
    await p.setViewport({ width: 390, height: 760 });
    await p.evaluateOnNewDocument((v) => {
      window.__ONPU_E2E__ = true;
      localStorage.setItem('onpu-beat-flash.v1', v);
      const raf = window.requestAnimationFrame.bind(window);
      const c = window.__cost = { n: 0, sum: 0, over: 0, worst: 0, slow: 0, last: 0 };
      window.requestAnimationFrame = (fn) => raf((at) => {
        const t0 = performance.now();
        fn(at);
        const d = performance.now() - t0;
        if (!window.__counting) return;
        if (c.last && at - c.last > 34) c.slow++;
        Object.assign(c, { n: c.n + 1, sum: c.sum + d, over: c.over + (d > 8), worst: Math.max(c.worst, d), last: at });
      });
    }, JSON.stringify({ v: 1, gen: { drum: { level: 'expert' } }, mode: { drum: { song: 'korobeiniki', tone } } }));
    await p.goto(`http://localhost:${PORT}/#/game/drum`);
    await p.waitForSelector('.actions .btn.primary');
    await new Promise((r) => setTimeout(r, 1500));
    await p.$eval('.actions .btn.primary', (e) => e.click());
    await p.waitForFunction(() => window.__drum?.game);
    assert.equal(await p.evaluate(() => window.__drum.tone), tone);
    const c = await p.evaluate(() => new Promise((done) => {
      window.__counting = true;
      const id = setInterval(() => { const d = window.__drum; for (const n of d.game.singles) if (!n.judged && n.t <= d.now() + 0.008) d.press(n.item.kind); }, 8);
      setTimeout(() => { clearInterval(id); done(window.__cost); }, 15000);
    }));
    t.diagnostic(`${tone}：${c.n} コマ、1 コマの計算 平均 ${(c.sum / c.n).toFixed(2)} ミリ秒、8 ミリ秒を超えた回数 ${c.over}（いちばん長い ${c.worst.toFixed(1)}）、34 ミリ秒より遅いコマ ${c.slow}`);
    await p.close();
  }
});

test('画面：始める前の画面の「曲の音」', async () => {
  const p = await browser.newPage();
  await p.evaluateOnNewDocument(() => { window.__ONPU_E2E__ = true; });
  for (const [name, width, height] of [['phone', 390, 760], ['pc', 1280, 800]]) {
    await p.setViewport({ width, height });
    await p.goto(`http://localhost:${PORT}/?${name}#/game/drum`);
    await p.waitForSelector('[data-fk="tone"]');
    await p.$eval('[data-fk="tone"]', (e) => e.scrollIntoView({ block: 'center' }));
    await p.screenshot({ path: join(out, `band-setup-${name}.png`) });
  }
  await p.close();
});

// あとで厚くなるので、60 秒までも見る（書き出しに 1 曲 1 分ほどかかる）
for (const [name, ids, sec] of [['感じ 10 種', TEN, 20], ['ほかの曲', MORE, 20], ['60 秒まで', TEN, 60]]) {
  test(name, async (t) => {
    const bad = [];
    for (const id of ids) {
      const r = await page.evaluate((x, s) => window.__checkBand(x, s), id, sec);
      const line = `${r.feel} ${id}：最大 ${r.peak.toFixed(2)}、全体 ${r.all}、旋律 ${r.main}、伴奏 ${r.back}（旋律−伴奏 ${(r.main - r.back).toFixed(1)}）、いままで ${r.old}（差 ${(r.all - r.old).toFixed(1)}）、${r.insts.join('・')}`;
      t.diagnostic(line);
      if (!(r.peak <= 0.98 && r.all > -50 && r.main - r.back > -5 && Math.abs(r.all - r.old) <= 3)) bad.push(line);
    }
    assert.deepEqual(bad, []);
  });
}
