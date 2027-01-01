// 全パートの曲の音を書き出して測る（ふだんの npm test には入らない）
//   node --test --test-name-pattern=中央 tests/shots/scoresSound.mjs    ほかの曲の大きさの、中央の値
//   node --test --test-name-pattern=前半 tests/shots/scoresSound.mjs    84 曲の大きさ・旋律と伴奏・割れ・無音・急な変化（前半と後半に分けて、6 分ずつ）
// 大きさの目標 TARGET は「中央」で測った値。そろえる倍率は src/data/scores.js の GAINS に書く
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';
import { BOOK } from '../../src/data/songbook.js';
import { SCORES } from '../../src/data/scores.js';
import { SCORE_IDS } from '../lib/scores.js';

const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const PORT = 5397;
const TARGET = -21;
const outDir = join(process.cwd(), 'node_modules/.shots/dist-scores');
let server;
let browser;
const pages = [];

before(async () => {
  mkdirSync(outDir, { recursive: true });
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
  server = await preview({ build: { outDir }, preview: { port: PORT, strictPort: true }, logLevel: 'error' });
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 600000, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])] });
  for (let i = 0; i < 4; i++) {
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => { window.__ONPU_E2E__ = true; });
    await page.goto(`http://localhost:${PORT}/#/game/drum`);
    await page.waitForSelector('.songpick-open');
    pages.push(page);
  }
});
after(async () => {
  await browser?.close();
  server?.httpServer.close();
});

/** 4 枚の画面で手分けして測る */
async function all(list, opts) {
  const rest = [...list];
  const out = [];
  await Promise.all(pages.map(async (page) => {
    while (rest.length) out.push(await page.evaluate((id, o) => window.__measure(id, o), rest.shift(), opts));
  }));
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

test('中央：ほかの曲（全パートでない曲）の大きさ', async () => {
  const got = await all(BOOK.filter((x) => !SCORES[x.id]).filter((_, i) => i % 4 === 0).map((x) => x.id), { sec: 60, parts: false });
  const s = got.map((x) => x.all).sort((a, b) => a - b);
  console.log(`${s.length} 曲：いちばん小さい ${s[0]}、中央 ${s[s.length >> 1]}、いちばん大きい ${s.at(-1)}（dB）`);
  assert.ok(Math.abs(s[s.length >> 1] - TARGET) < 1, `目標 ${TARGET} と、中央の値 ${s[s.length >> 1]} がちがう`);
});

async function check(list) {
  const bad = [];
  const gains = [];
  for (const r of await all(list, {})) {
    const line = `${r.id}：全体 ${r.all}（${(r.all - TARGET).toFixed(1)}）、旋律−伴奏 ${r.back == null ? 'なし' : (r.main - r.back).toFixed(1)}、最大 ${r.peak.toFixed(2)}${r.quiet.length ? `、無音 ${r.quiet.map((x) => `${x[0]} 秒から ${x[1]} 秒`)}` : ''}${r.jumps.length ? `、急 ${r.jumps.map((x) => `${x[0]} 秒 ${x[1]}dB`)}` : ''}`;
    console.log(line);
    gains.push(`${r.id}:${(SCORES[r.id].gain * 10 ** ((TARGET - r.all) / 20)).toFixed(2)}`);
    if (!(Math.abs(r.all - TARGET) <= 2 && !(r.main - r.back < -3) && r.peak <= 0.98 && !r.quiet.length)) bad.push(line);
  }
  console.log(`そろえる倍率：${gains.join(' ')}`);
  assert.equal(bad.length, 0, `決まりから外れた ${bad.length} 曲：${bad.map((x) => x.split('：')[0])}`);
}
// 12 曲ずつ（1 組に 2〜5 分）
for (let i = 0; i < SCORE_IDS.length; i += 12) {
  test(`大きさ${i < 48 ? '前半' : '後半'}${i / 12 + 1}：中央の値から ±2dB・旋律が伴奏より 3dB 以上小さくならない・割れない・長い無音が無い`, () => check(SCORE_IDS.slice(i, i + 12)));
}
test('余韻：ジムノペディのはじめの 6 秒を、0.25 秒ごとの大きさで', async () => {
  for (const id of ['gymnopedie', 'clair', 'furusato']) {
    const r = await pages[0].evaluate((x) => window.__renderSong(x, 9), id);
    const raw = Buffer.from(r.pcm, 'base64');
    const n = 11025;
    const out = [];
    for (let i = 0; i + n <= raw.length / 2; i += n) {
      let sum = 0;
      for (let k = i; k < i + n; k++) sum += (raw.readInt16LE(2 * k) / 32768) ** 2;
      out.push(Math.round(10 * Math.log10(sum / n + 1e-9)));
    }
    console.log(`${id}：${out.join(' ')}`);
  }
});
// 全パートの無い 7 曲と、和音を直した歌から（大きさは「いままでの曲」と同じ決まり：旋律が伴奏より 5dB 以上小さくない・割れない）
test('和音を直した曲の大きさ', async () => {
  const bad = [];
  for (const r of await all(['donau-sazanami', 'spring-mendel', 'amaryllis', 'surprise', 'ifudodo', 'toysoldier', 'csikos', 'kojo', 'sakura', 'edo-komori', 'kaminomiko', 'mori-e'], {})) {
    const line = `${r.id}：全体 ${r.all}（${(r.all - TARGET).toFixed(1)}）、旋律−伴奏 ${(r.main - r.back).toFixed(1)}、最大 ${r.peak.toFixed(2)}`;
    console.log(line);
    if (!(Math.abs(r.all - TARGET) <= 3.5 && r.main - r.back > -5 && r.peak <= 0.98 && !r.quiet.length)) bad.push(line);
  }
  assert.deepEqual(bad, []);
});
// 直したあとに見直す曲
const AGAIN = ['aria-g', 'bodaiju', 'brahms-komori', 'clair', 'donau', 'gymnopedie', 'jeteveux', 'jupiter', 'kanpai', 'moonlight1', 'morning', 'nocturne', 'pathetique', 'salut', 'serenade', 'traumerei', 'wakare', 'yume3', 'genso', 'hungrhap2', 'masu', 'eiyu', 'flowers', 'anitra'];
test('大きさの見直し', () => check(AGAIN));
