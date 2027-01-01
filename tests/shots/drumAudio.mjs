// 太鼓ビートの音源の曲の画面（聞き取り中・始める前・拍を直す・演奏）を撮り、聞き取りにかかる時間を測る
//   node --test tests/shots/drumAudio.mjs（ふだんの npm test には入らない）。画像は node_modules/.shots/audio-<大きさ>-<画面>.png
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';
import { popSong, wav } from '../lib/synth.js';

const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const PORT = 5393;
const BASE = `http://localhost:${PORT}/`;
const out = join(process.cwd(), 'node_modules/.shots');
const outDir = join(out, 'dist-audio');
const SONG = join(out, '夏の帰り道（ためしの曲）.wav');
let server;
let browser;

before(async () => {
  mkdirSync(out, { recursive: true });
  writeFileSync(SONG, wav(popSong(240)));
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
  server = await preview({ build: { outDir }, preview: { port: PORT, strictPort: true }, logLevel: 'error' });
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])] });
});
after(async () => {
  await browser?.close();
  server?.httpServer.close();
});
const wide = (page) => page.evaluate(() => [...document.querySelectorAll('button, input, .card, .runbar')].filter((e) => e.getClientRects().length && !e.closest('.sp-shelves'))
  .filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1; }).map((e) => `${e.className}`));

test('コマ：何もしないページ・いままでの曲・音源の曲で、コマ落ちと 1 コマの計算の時間をくらべる', { timeout: 200000 }, async (t) => {
  for (const what of ['何もしない', 'いままでの曲', '音源の曲', '音源の曲（楽譜）', '何もしない']) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 390, height: 760 });
    await page.evaluateOnNewDocument((v) => {
      window.__ONPU_E2E__ = true;
      if (!localStorage.getItem('onpu-beat-flash.v1')) localStorage.setItem('onpu-beat-flash.v1', v);
      const raf = window.requestAnimationFrame.bind(window);
      const c = window.__cost = { n: 0, sum: 0, slow: 0, worst: 0, last: 0 };
      window.requestAnimationFrame = (fn) => raf((at) => {
        const t0 = performance.now();
        fn(at);
        if (!window.__counting) return;
        const d = performance.now() - t0;
        if (c.last && at - c.last > 34) c.slow++;
        Object.assign(c, { n: c.n + 1, sum: c.sum + d, worst: Math.max(c.worst, d), last: at });
      });
    }, JSON.stringify({ v: 1, gen: { drum: { level: 'expert' } }, mode: { drum: { song: 'korobeiniki', view: what.includes('楽譜') ? 'score' : 'lane' } } }));
    if (what === '何もしない') {
      await page.goto(`${BASE}favicon-32.png`);
      await page.evaluate(() => { const loop = () => requestAnimationFrame(loop); requestAnimationFrame(loop); });
    } else {
      await page.goto(`${BASE}#/game/drum`);
      await page.waitForSelector('.song-own input[type=file]');
      if (what.startsWith('音源')) {
        await (await page.$('.song-own input[type=file]')).uploadFile(SONG);
        await page.waitForSelector('.beatfix-open', { timeout: 60000 });
      }
      await page.$eval('.actions .btn.primary', (e) => e.click());
      await page.waitForFunction(() => window.__drum?.game);
    }
    const c = await page.evaluate(() => new Promise((done) => {
      setTimeout(() => { window.__counting = true; }, 1500);
      const id = setInterval(() => { const d = window.__drum; if (d) for (const n of d.game.singles) if (!n.judged && n.t <= d.now() + 0.008) d.press(n.item.kind); }, 8);
      setTimeout(() => { clearInterval(id); done(window.__cost); }, 11500);
    }));
    t.diagnostic(`${what}：10 秒で ${c.n} コマ、34 ミリ秒より遅いコマ ${c.slow}、1 コマの計算 平均 ${(c.sum / c.n).toFixed(2)}・最大 ${c.worst.toFixed(1)} ミリ秒`);
    await ctx.close();
  }
});

for (const [name, width, height, theme] of [['phone', 390, 760, 'light'], ['pc', 1280, 800, 'light'], ['phone-dark', 390, 760, 'dark'], ['land', 844, 390, 'dark']]) {
  test(name, { timeout: 120000 }, async (t) => {
    const ctx = await browser.createBrowserContext();
    t.after(() => ctx.close());
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewport({ width, height });
    await page.evaluateOnNewDocument(() => { window.__ONPU_E2E__ = true; });
    await page.goto(BASE);
    await page.evaluate((v) => localStorage.setItem('onpu-beat-flash.v1', v), JSON.stringify({ v: 1, global: { theme }, gen: { drum: { level: 'normal' } } }));
    await page.goto(`${BASE}?shots#/game/drum`);
    await page.waitForSelector('.song-own input[type=file]');
    const shot = (what) => page.screenshot({ path: join(out, `audio-${name}-${what}.png`) });
    if (name.startsWith('phone')) await (await page.createCDPSession()).send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(() => {
      window.__gaps = [];
      let last = performance.now();
      const loop = (at) => { window.__gaps.push(at - last); last = at; requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    });
    const from = Date.now();
    await (await page.$('.song-own input[type=file]')).uploadFile(SONG);
    await page.waitForFunction(() => (document.querySelector('.listen-card progress')?.value ?? 0) > 30, { polling: 20 });
    await shot('listen');
    await page.waitForSelector('.beatfix-open', { timeout: 60000 });
    t.diagnostic(`4 分の曲の読み込み ${((Date.now() - from) / 1000).toFixed(1)} 秒${name.startsWith('phone') ? '（画面の側は 4 分の 1 の速さ）' : ''}、そのあいだの、いちばん長いコマ ${Math.round(await page.evaluate(() => Math.max(...window.__gaps.slice(3))))} ミリ秒`);
    t.diagnostic(await page.$eval('.song-card', (e) => e.textContent));
    await page.$eval('.song-card', (e) => e.scrollIntoView({ block: 'start' }));
    await shot('setup');
    assert.deepEqual(await wide(page), []);
    await page.$eval('.beatfix-open', (e) => e.click());
    await page.waitForFunction(() => window.__beatFix?.going() && window.__beatFix.heard() > 2);
    await shot('fix');
    assert.deepEqual(await wide(page), []);
    await page.$eval('.bf-tap', (e) => e.scrollIntoView({ block: 'center' }));
    await page.$eval('.bf-tap', (e) => e.click());
    await shot('tap');
    await page.$eval('.bf-back', (e) => e.click());
    await page.waitForSelector('.actions .btn.primary');
    await page.$eval('.actions .btn.primary', (e) => e.click());
    await page.waitForFunction(() => window.__drum?.game && window.__drum.heard() > 9, { timeout: 30000 });
    await shot('run');
    assert.deepEqual(errors, []);
  });
}
