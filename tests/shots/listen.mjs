// 曲の聞き取りを、曲集の曲を書き出した波形で測る（ふだんの npm test には入らない）
//   node --test tests/shots/listen.mjs                                 12 曲（通しテストと同じ曲）と、調整に使った曲
//   node --test --test-name-pattern=調整 tests/shots/listen.mjs         調整に使った曲だけ
// 書き出した波形は node_modules/.shots/listen/ に残し、次からはそれを使う（曲の音を変えたら、消してからやり直す）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hear } from '../../src/core/listen/index.js';
import { DEV, TWELVE, judge, rowText } from '../lib/listenJudge.js';

const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const PORT = 5394;
const dir = join(process.cwd(), 'node_modules/.shots/listen');
const fileOf = (id) => join(dir, `${id}.json`);

async function render(ids) {
  const need = ids.filter((id) => !existsSync(fileOf(id)));
  if (!need.length) return;
  const { build, preview } = await import('vite');
  const puppeteer = (await import('puppeteer-core')).default;
  mkdirSync(dir, { recursive: true });
  const outDir = join(dir, 'dist');
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
  const server = await preview({ build: { outDir }, preview: { port: PORT, strictPort: true }, logLevel: 'error' });
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 900000, args: ['--mute-audio', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])] });
  try {
    await Promise.all([0, 1, 2, 3].map(async () => {
      const page = await browser.newPage();
      await page.evaluateOnNewDocument(() => { window.__ONPU_E2E__ = true; });
      await page.goto(`http://localhost:${PORT}/#/game/drum`);
      await page.waitForFunction(() => window.__renderSong);
      for (let id = need.shift(); id; id = need.shift()) writeFileSync(fileOf(id), JSON.stringify(await page.evaluate((x) => window.__renderSong(x, 75), id)));
      await page.close();
    }));
  } finally {
    await browser.close();
    server.httpServer.close();
  }
}

for (const [name, ids] of [['調整に使った曲', DEV], ['12 曲', TWELVE]]) {
  test(name, { timeout: 1800000 }, async (t) => {
    await render(ids);
    const rows = [];
    const tune = [];
    for (const id of ids) {
      const truth = JSON.parse(readFileSync(fileOf(id), 'utf8'));
      const raw = Buffer.from(truth.pcm, 'base64');
      const x = Float32Array.from({ length: raw.length / 2 }, (_, i) => raw.readInt16LE(2 * i) / 32768);
      const from = performance.now();
      const ear = hear(x, 44100, undefined, true);
      const row = judge(truth, ear.grid);
      rows.push(row);
      const { found, bars } = ear.debug;
      tune.push({ id, bpm: truth.bpm, ranks: found.ranks });
      t.diagnostic(`${rowText(row)}　${Math.round(performance.now() - from)}ms かたより ${row.lean.toFixed(1)} 大きさ ${ear.loud}dB 確かさ ${ear.sure}${found.even ? '' : ' 追う'}　${found.ranks.slice(0, row.barOk ? 1 : 4).map((r) => `${r.bpm.toFixed(1)}(${r.score.toFixed(2)}/${r.echo.toFixed(2)}/${r.contrast.toFixed(2)}/${r.swap.toFixed(2)}/${r.tight.toFixed(2)})`).join(' ')}　3−4 ${bars.lead.toFixed(2)} ${bars.means.map((m) => m.map((v) => v.toFixed(1)).join(',')).join(' | ')}`);
    }
    if (ids === DEV) writeFileSync(join(dir, 'ranks.json'), JSON.stringify(tune));
    t.diagnostic(`拍が合った ${rows.filter((r) => r.beatOk).length} / ${rows.length}、小節の頭が合った ${rows.filter((r) => r.barOk).length} / ${rows.length}`);
    if (ids === TWELVE) assert.ok(rows.filter((r) => r.beatOk).length >= 10 && rows.filter((r) => r.barOk).length >= 8);
  });
}
