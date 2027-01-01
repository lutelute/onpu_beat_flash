// 太鼓ビートの一時停止の札と、続けたあとの数えを撮る（ふだんの npm test には入らない）：node --test tests/shots/drumPause.mjs
// 画像は node_modules/.shots/pause-<大きさ>-<見せ方>-<止めた・数え>.png。はみ出しも確かめる
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const PORT = 5396;
const BASE = `http://localhost:${PORT}/`;
const out = join(process.cwd(), 'node_modules/.shots');
const outDir = join(out, 'dist-pause');
let server;
let browser;

before(async () => {
  mkdirSync(out, { recursive: true });
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
  server = await preview({ build: { outDir }, preview: { port: PORT, strictPort: true }, logLevel: 'error' });
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])] });
});
after(async () => {
  await browser?.close();
  server?.httpServer.close();
});

for (const [name, width, height, theme, view] of [
  ['phone-light', 390, 760, 'light', 'lane'], ['phone-dark', 390, 760, 'dark', 'score'],
  ['pc-light', 1280, 800, 'light', 'score'], ['pc-dark', 1280, 800, 'dark', 'lane'],
  ['small', 360, 640, 'light', 'score'], ['land', 844, 390, 'light', 'lane'],
]) {
  test(name, async (t) => {
    const ctx = await browser.createBrowserContext();
    t.after(() => ctx.close());
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewport({ width, height });
    await page.evaluateOnNewDocument(() => { window.__ONPU_E2E__ = true; });
    await page.goto(BASE);
    await page.evaluate((v) => localStorage.setItem('onpu-beat-flash.v1', v), JSON.stringify({ v: 1, global: { theme }, gen: { drum: { level: 'normal' } }, mode: { drum: { song: 'korobeiniki', view } } }));
    await page.goto(`${BASE}?shots#/game/drum`);
    await page.waitForSelector('.actions .btn.primary');
    await page.$eval('.actions .btn.primary', (e) => e.click());
    await page.waitForFunction(() => window.__drum?.game);
    // 正しく叩きながら進み、小節の途中で止める
    await page.evaluate(() => {
      const loop = () => {
        const d = window.__drum;
        if (document.body.dataset.phase !== 'run') return;
        if (!d.paused()) for (const n of d.game.singles) if (!n.judged && n.t <= d.now() + 0.008) d.press(n.item.kind);
        setTimeout(loop, 4);
      };
      loop();
    });
    await page.waitForFunction(() => window.__drum.heard() > 7.3, { timeout: 30000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.drum-pause:not([hidden])');
    await page.screenshot({ path: join(out, `pause-${name}-${view}-stop.png`) });
    const bad = await page.evaluate(() => [...document.querySelectorAll('.runbar button, .drum-pause .card, .drum-pause button')]
      .filter((e) => e.getClientRects().length).map((e) => [e.className, e.getBoundingClientRect()])
      .filter(([, r]) => r.right > innerWidth || r.left < 0 || r.bottom > innerHeight || r.top < 0).map(([c]) => c));
    assert.deepEqual(bad, []);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__drum.paused() && window.__drum.heard() >= window.__drum.plan().beats[1].s);
    await page.screenshot({ path: join(out, `pause-${name}-${view}-count.png`) });
    assert.deepEqual(errors, []);
  });
}
