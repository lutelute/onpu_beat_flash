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
import { SCORES } from '../../src/data/scores.js';

const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const PORT = 5396;
const out = join(process.cwd(), 'node_modules/.shots');
const outDir = join(out, 'dist-band');
/** 感じ 10 種から 1 曲ずつ（tests/e2e/smoke.mjs と同じ曲）。全パートの曲は scoresSound.mjs で測る */
const TEN = ['toysoldier', 'chairo', 'furusato', 'biwako', 'yuyake', 'muramatsuri', 'korobeiniki', 'morobito', 'cielito', 'donau-sazanami'];
const MORE = ['twinkle', 'jingle', 'sakura', 'zuizui', 'hiraita', 'tetsudo', 'kojo', ...BOOK.filter((x) => !SCORES[x.id]).filter((_, i) => i % 18 === 3).map((x) => x.id)];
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

test('通し：自動で最後まで叩く。ほかで重い計算が走っているときと比べる', async (t) => {
  for (const [name, tone, busy] of [['単独', 'band', false], ['混んでいる', 'band', true], ['混んでいる', 'piano', true]]) {
    const ctx = await browser.createBrowserContext(); // 楽器は、まだ端末に無い
    const p = await ctx.newPage();
    await p.evaluateOnNewDocument((v) => {
      window.__ONPU_E2E__ = true;
      if (!localStorage.getItem('onpu-beat-flash.v1')) localStorage.setItem('onpu-beat-flash.v1', v);
    }, JSON.stringify({ v: 1, gen: { drum: { level: 'easy' } }, mode: { drum: { song: 'twinkle', rate: 1.2, tone } } }));
    await p.goto(`http://localhost:${PORT}/#/game/drum`);
    await p.waitForSelector('.actions .btn.primary');
    await p.$eval('.actions .btn.primary', (e) => e.click());
    await p.waitForFunction(() => window.__drum?.game);
    assert.equal(await p.evaluate(() => window.__drum.tone), tone);
    let going = true;
    const load = busy ? Promise.all([0, 1, 2].map(async () => { while (going) await page.evaluate(() => window.__checkBand('chairo', 20)); })) : null;
    const r = await p.evaluate(() => new Promise((done) => {
      const { game, now, press } = window.__drum;
      let last = performance.now();
      let gap = 0;
      const id = setInterval(() => {
        const at = performance.now();
        gap = Math.max(gap, at - last);
        last = at;
        if (document.body.dataset.phase !== 'run') { clearInterval(id); return done({ miss: game.singles.filter((n) => n.grade === 'miss').length, n: game.singles.length, gap: Math.round(gap) }); }
        for (const n of game.singles) if (!n.judged && n.t <= now() + 0.004) press(n.item.kind);
      }, 4);
    }));
    going = false;
    await load;
    t.diagnostic(`${name}・${tone}：${r.n} 音のうち Miss ${r.miss}、叩く側がいちばん長く止まった時間 ${r.gap} ミリ秒`);
    if (!busy) assert.equal(r.miss, 0);
    await ctx.close();
  }
});

test('端末にしまう：2 回めは通信なしで鳴る', async (t) => {
  const ctx = await browser.createBrowserContext();
  t.after(() => ctx.close());
  const p = await ctx.newPage();
  const got = [];
  p.on('request', (r) => { if (r.url().endsWith('.mp3')) got.push(r.url().split('/').at(-1)); });
  await p.evaluateOnNewDocument(() => { window.__ONPU_E2E__ = true; });
  const play = async () => {
    await p.waitForSelector('.songpick-open');
    await p.$eval('.actions .btn.primary', (e) => e.click());
    await p.waitForFunction(() => window.__drum?.game);
    return p.evaluate(() => window.__drum.tone);
  };
  await p.goto(`http://localhost:${PORT}/#/game/drum`);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  assert.equal(await play(), 'band');
  const first = got.splice(0);
  const box = await p.evaluate(async () => Object.fromEntries(await Promise.all((await caches.keys()).map(async (n) => [n, (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname)]))));
  t.diagnostic(`読んだ楽器 ${first}、入れ物 ${Object.entries(box).map(([k, v]) => `${k}（${v.length}）`)}`);
  assert.equal(box['sounds-onpu-1'].length, first.length);
  const app = Object.entries(box).filter(([k]) => k.startsWith('onpu-')).flatMap(([, v]) => v);
  assert.ok(app.includes('/sounds/index.json') && !app.some((x) => x.endsWith('.mp3')));
  await p.setOfflineMode(true);
  await p.reload({ waitUntil: 'load' });
  assert.equal(await play(), 'band');
  assert.deepEqual(got, []);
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
