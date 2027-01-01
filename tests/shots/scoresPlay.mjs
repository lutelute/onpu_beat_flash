// 全パートの曲を、ブラウザで開いて遊ぶ（ふだんの npm test には入らない）。画面の写しは node_modules/.shots/ に置く
//   node --test tests/shots/scoresPlay.mjs
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const PORT = 5398;
const out = join(process.cwd(), 'node_modules/.shots');
const outDir = join(out, 'dist-play');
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

async function open(song, mode = {}, level = 'normal') {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 760 });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.evaluateOnNewDocument((v) => {
    window.__ONPU_E2E__ = true;
    if (!localStorage.getItem('onpu-beat-flash.v1')) localStorage.setItem('onpu-beat-flash.v1', v);
  }, JSON.stringify({ v: 1, gen: { drum: { level } }, mode: { drum: { song, ...mode } }, records: { [`drum|${song}|${level}|1`]: 12345 } }));
  await p.goto(`http://localhost:${PORT}/#/game/drum`);
  await p.waitForSelector('.songpick-open');
  return { ctx, p, errs };
}
const start = (p) => p.$eval('.actions .btn.primary', (e) => e.click());

test('遊ぶ：オーケストラの曲が、バンドの音で始まり、メモリーは 60MB まで。丸と楽譜', async (t) => {
  for (const [song, view] of [['swanlake', 'lane'], ['promenade', 'score'], ['clair', 'score'], ['valkyrie', 'lane']]) {
    const { ctx, p, errs } = await open(song, { view });
    await p.screenshot({ path: join(out, `full-setup-${song}.png`) });
    const t0 = Date.now();
    await start(p);
    await p.waitForFunction(() => window.__drum?.game, { timeout: 30000 });
    const ms = Date.now() - t0;
    const r = await p.evaluate(() => ({ tone: window.__drum.tone, bytes: window.__cutBytes(), full: window.__drum.tune.full }));
    await new Promise((f) => setTimeout(f, 9000));
    await p.screenshot({ path: join(out, `full-play-${song}.png`) });
    t.diagnostic(`${song}：始まるまで ${ms} ミリ秒、${r.tone}、持っている音 ${(r.bytes / 1e6).toFixed(1)}MB`);
    assert.equal(r.tone, 'band');
    assert.ok(r.bytes > 1e6 && r.bytes <= 60e6);
    assert.deepEqual(errs, []);
    await ctx.close();
  }
});

test('一覧：全パートの印・試し聞き・前の記録は見せない', async () => {
  const { ctx, p, errs } = await open('elise');
  assert.ok((await p.$eval('main', (e) => e.textContent)).includes('まだ記録なし'), '前の自己ベストが出ている');
  await p.click('.songpick-open');
  await p.waitForSelector('.songrow');
  await p.click('.sp-chip[data-shelf="C"]');
  await p.screenshot({ path: join(out, 'full-list.png') });
  const { rows, full } = await p.evaluate(() => ({ rows: document.querySelectorAll('.songrow').length, full: document.querySelectorAll('.songrow .sr-full').length }));
  assert.ok(rows >= 80 && full === 76, `${rows} 曲のうち ${full}`);
  await p.$eval('.songrow[data-song="figaro"] .sr-play', (e) => e.click());
  await p.waitForFunction(() => document.querySelector('.songrow[data-song="figaro"] .sr-play').textContent === '■', { timeout: 20000 });
  const bytes = await p.evaluate(() => window.__cutBytes());
  assert.ok(bytes > 0 && bytes < 30e6, `試し聞きの音 ${bytes}`);
  assert.deepEqual(errs, []);
  await ctx.close();
});

test('つながっていないとき：遊んだ曲は遊べる。遊んでいない曲は、知らせて一覧に戻る', async () => {
  const { ctx, p } = await open('farmer');
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.reload({ waitUntil: 'load' });
  await p.waitForSelector('.songpick-open');
  await start(p);
  await p.waitForFunction(() => window.__drum?.game, { timeout: 30000 });
  await p.keyboard.press('Escape');
  const box = await p.evaluate(async () => (await Promise.all((await caches.keys()).filter((n) => n.startsWith('onpu-')).map(async (n) => (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname)))).flat());
  assert.deepEqual(box.filter((x) => x.includes('/scores/')), ['/scores/farmer.json']);
  await p.setOfflineMode(true);
  await p.reload({ waitUntil: 'load' });
  await p.waitForSelector('.songpick-open');
  await start(p);
  await p.waitForFunction(() => window.__drum?.game, { timeout: 30000 });
  assert.equal(await p.evaluate(() => window.__drum.tone), 'band');
  // オフラインのまねは Service Worker の通信には効かないので、曲のデータだけを止める
  await p.setOfflineMode(false);
  await p.setBypassServiceWorker(true);
  await p.setRequestInterception(true);
  p.on('request', (r) => (r.url().includes('/scores/') ? r.abort() : r.continue()));
  await p.reload({ waitUntil: 'load' });
  await p.waitForSelector('.songpick-open');
  await p.click('.songpick-open');
  await p.$eval('.songrow[data-song="unmei"] .sr-pick', (e) => e.click());
  await p.waitForSelector('.songpick', { hidden: true });
  await start(p);
  await p.waitForSelector('.songpick .songrow', { timeout: 10000 });
  await p.waitForSelector('.toast.show');
  assert.match(await p.$eval('.toast.show', (e) => e.textContent), /まだこの端末に入っていません/);
  await p.screenshot({ path: join(out, 'full-offline.png') });
  await ctx.close();
});
