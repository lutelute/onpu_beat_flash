// 太鼓ビートの画面を、大きさごとに撮る（ふだんの npm test には入らない）
//   node --test tests/shots/drum.mjs                                 全部
//   node --test --test-name-pattern=score- tests/shots/drum.mjs      楽譜だけ（名前の一部で選ぶ）
// 正しい面を自動で叩き、画像を node_modules/.shots/ に置く。はみ出し・玉の重なり・遅いコマの数を知らせる
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const PORT = 5397;
const BASE = `http://localhost:${PORT}/`;
const out = join(process.cwd(), 'node_modules/.shots');
const outDir = join(out, 'dist-score');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

async function open(t, { width, height, store, hash }) {
  const ctx = await browser.createBrowserContext();
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width, height });
  await page.evaluateOnNewDocument(() => {
    window.__ONPU_E2E__ = true;
    // 1 コマの計算にかかった時間（画面の無いブラウザは塗りが遅いので、コマの数だけでは分からない）
    const own = window.__cost = { n: 0, sum: 0, over: 0, worst: 0 };
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (fn) => raf((t) => {
      const t0 = performance.now();
      fn(t);
      const d = performance.now() - t0;
      if (!window.__frames) return;
      own.n++;
      own.sum += d;
      if (d > 8) own.over++;
      own.worst = Math.max(own.worst, d);
    });
  });
  await page.goto(BASE);
  await page.evaluate((v) => localStorage.setItem('onpu-beat-flash.v1', v), JSON.stringify({ v: 1, gen: {}, mode: {}, ...store }));
  await page.goto(`${BASE}?shots${hash}`);
  return { page, errors };
}

test('home', async (t) => {
  for (const [width, height] of [[390, 664], [390, 692], [390, 693], [390, 756], [393, 759], [360, 640], [820, 1106], [810, 1010], [1180, 746], [1280, 760]]) {
    const { page } = await open(t, { width, height, store: {}, hash: '#/' });
    await page.waitForSelector('.gamecard[data-tone="drum"]');
    const m = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.home-games .gamecard')];
      return { over: document.documentElement.scrollHeight - innerHeight, rows: rows.length, low: Math.min(...rows.map((e) => e.getBoundingClientRect().height)) };
    });
    t.diagnostic(`${width}×${height} ${JSON.stringify(m)}`);
    if (height === 664) await page.screenshot({ path: join(out, 'home-664.png') });
    assert.ok(m.over <= 0 && m.low >= 42, `${width}×${height} ${JSON.stringify(m)}`);
  }
});

/** 正しい面を、音の時刻に叩く人（../shots.mjs と同じ） */
const autoplay = (page) => page.evaluate(() => {
  let at = 0;
  const f = window.__frames = { n: 0, slow: 0, worst: 0, last: 0 };
  const loop = (t) => {
    if (f.last && t - f.last > 34) f.slow++;
    if (f.last) f.worst = Math.max(f.worst, Math.round(t - f.last));
    f.last = t;
    f.n++;
    const d = window.__drum;
    if (!d || document.body.dataset.phase !== 'run') return;
    const now = d.now();
    for (const n of d.game.singles) if (!n.judged && n.t <= now + 0.008) { d.press(n.item.kind); if (n.item.big) d.press(n.item.kind); }
    if (now - at > 0.09 && d.rollNow()) { at = now; d.press('don'); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});

// 名前・見せ方・大きさ・明るさ・難しさ・曲・撮る時刻（秒）
const SHOTS = [
  ['score-phone', 'score', 390, 760, 'light', 'hard', 'korobeiniki', [2, 7, 12, 22]],
  ['score-small', 'score', 360, 640, 'dark', 'easy', 'furusato', [2, 12, 20]],
  ['score-land', 'score', 844, 390, 'light', 'expert', 'turk-mozart', [2, 8, 16]],
  ['score-ipad', 'score', 1180, 750, 'light', 'normal', 'donau', [2, 8, 16]],
  ['score-pc', 'score', 1440, 820, 'dark', 'hard', 'chairo', [2, 8, 16]],
  ['lane-phone', 'lane', 390, 760, 'light', 'hard', 'korobeiniki', [2, 9, 20, 40]],
  ['lane-land', 'lane', 844, 390, 'light', 'hard', 'korobeiniki', [9, 40]],
  ['lane-tall', 'lane', 820, 1106, 'light', 'normal', 'korobeiniki', [9, 45]],
  ['score-tall', 'score', 820, 1106, 'light', 'expert', 'turk-mozart', [2, 10]],
];
for (const [name, view, width, height, theme, level, song, times] of SHOTS) {
  test(name, async (t) => {
    const { page, errors } = await open(t, { width, height, store: { global: { theme }, gen: { drum: { level } }, mode: { drum: { song, view } } }, hash: '#/game/drum' });
    await page.waitForSelector('.actions .btn.primary');
    await sleep(300);
    await page.screenshot({ path: join(out, `${name}-setup.png`) });
    await page.$eval('.actions .btn.primary', (e) => e.click());
    await page.waitForFunction(() => window.__drum?.game);
    await autoplay(page);
    const t0 = Date.now();
    for (const s of times) {
      await sleep(Math.max(0, s * 1000 - (Date.now() - t0)));
      await page.screenshot({ path: join(out, `${name}-${s}.png`) });
      const bad = await page.evaluate(() => [...document.querySelectorAll('.runbar button, .stage-wrap, .stage-wrap > *, .ds-row, .drum-pad')]
        .filter((e) => e.getClientRects().length)
        .map((e) => [e.getAttribute('class') || e.tagName, e.getBoundingClientRect()])
        .filter(([, r]) => r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1)
        .map(([c, r]) => `${c}（左${Math.round(r.left)} 上${Math.round(r.top)} 右${Math.round(r.right)} 下${Math.round(r.bottom)}）`));
      assert.deepEqual(bad, [], `${s} 秒ではみ出し`);
    }
    if (view === 'score') {
      // 画面の上での、となりの玉の中心の間隔（同じ段の中）
      const close = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.ds-row:not(.wait)')].flatMap((r) => {
        const xs = [...r.querySelectorAll('.ds-note .vf-notehead')].map((e) => { const b = e.getBoundingClientRect(); return (b.left + b.right) / 2; }).sort((a, b) => a - b);
        return xs.slice(1).map((x, i) => x - xs[i]);
      })));
      t.diagnostic(`玉の中心のいちばん狭い間隔 ${close.toFixed(1)}px`);
      assert.ok(close >= 12.9, `玉の間隔が狭い ${close}`);
    }
    const [f, c] = await page.evaluate(() => [window.__frames, window.__cost]);
    t.diagnostic(`1 コマの計算：平均 ${(c.sum / c.n).toFixed(2)} ミリ秒、8 ミリ秒を超えた回数 ${c.over}（いちばん長い ${c.worst.toFixed(1)}）`);
    t.diagnostic(`コマ ${f.n}、34 ミリ秒より遅いコマ ${f.slow}（いちばん長い ${f.worst} ミリ秒）`);
    assert.deepEqual(errors, []);
  });
}
