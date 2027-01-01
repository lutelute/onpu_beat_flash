// ブラウザで全部のゲームを通しで動かす確認（本番と同じビルドを使う）
//   npm run e2e            画面を出さずに、全部の場面を 3 つに分けて同時に走らせる
//   E2E_PART=1/1           分けずに 1 つずつ
//   HEADFUL=1 npm run e2e  画面を出して走らせる
//   E2E_ONLY=オトバトル     名前にその文字が入る場面だけ
//   E2E_PART=2/3           場面を 3 つに分けた 2 つめだけ（どの場面も、前の場面に頼らないこと）
// 手元の Google Chrome を使う（CHROME=/path/to/chrome で変えられる）
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SONGS, planSong } from '../../src/core/songs.js';
import { SPEEDS } from '../../src/core/battleEngine.js';
import { isGrowthRecord } from '../../src/core/growth.js';
import { cardOf, rhythmPattern } from '../../src/generators/rhythmPattern.js';
import { makeRng } from '../../src/core/rng.js';
import { TWELVE, judge, rowText } from '../lib/listenJudge.js';
import { popSong, wav } from '../lib/synth.js';

const CHROME = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => existsSync(p));
if (!CHROME) {
  console.error('Chrome が見つかりません。CHROME=/path/to/chrome を指定してください');
  process.exit(2);
}

const KEY = 'onpu-beat-flash.v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PORT = Number(process.env.E2E_PORT || 5318);
const outDir = process.env.E2E_DIST; // 作ってあるビルドを使う（tests/e2e/all.mjs）
// 1 つずつ流すと 14 分ほどかかるので、ふだんは場面を分けて同時に流す（全部の場面を、どれか 1 つが必ず受け持つ）
const SPLIT = 3;
if (!outDir && !process.env.E2E_PART && !process.env.E2E_ONLY && !process.env.HEADFUL) {
  const dir = mkdtempSync(join(tmpdir(), 'onpu-smoke-'));
  await build({ logLevel: 'error', build: { outDir: dir, emptyOutDir: true } });
  await build({ mode: 'offline', logLevel: 'error', build: { outDir: dir } });
  const codes = await Promise.all(Array.from({ length: SPLIT }, (_, i) => new Promise((done) => {
    spawn(process.execPath, [import.meta.filename], { stdio: 'inherit', env: { ...process.env, E2E_PART: `${i + 1}/${SPLIT}`, E2E_DIST: dir, E2E_PORT: String(PORT + 1 + i) } }).on('close', done);
  })));
  rmSync(dir, { recursive: true, force: true });
  console.log(codes.some(Boolean) ? `\n失敗した場面があります（${SPLIT} つに分けて流しました）` : `\n${SPLIT} つに分けた全部の場面が通りました`);
  process.exit(codes.some(Boolean) ? 1 : 0);
}
if (!outDir) {
  await build({ logLevel: 'error' });
  await build({ mode: 'offline', logLevel: 'error' }); // 1 枚にまとめたオフライン版を足す
}
const server = await preview({ ...(outDir ? { build: { outDir } } : {}), preview: { port: PORT, strictPort: true }, logLevel: 'error' });
const BASE = `http://localhost:${PORT}/`;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: !process.env.HEADFUL,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--window-size=420,900'],
  defaultViewport: { width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false },
});

const results = [];
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
// 偽の MIDI 鍵盤（Web MIDI の代わり）。window.__midi.plug(名前) でつなぎ、send(番号) で鍵盤を押したことにする
await page.evaluateOnNewDocument(() => {
  window.__ONPU_E2E__ = true; // オトバトルの中を見られるようにする（window.__battle）。リズムのカードは window.__cards
  const inputs = new Map();
  const fake = {
    access: null,
    plug(name) {
      const id = `in${inputs.size}`;
      inputs.set(id, { id, name, onmidimessage: null });
      fake.access?.onstatechange?.({ port: inputs.get(id) });
    },
    send(note, vel = 100) {
      for (const i of inputs.values()) i.onmidimessage?.({ data: new Uint8Array([0x90, note, vel]) });
      for (const i of inputs.values()) i.onmidimessage?.({ data: new Uint8Array([0x80, note, 0]) });
    },
  };
  window.__midi = fake;
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true,
    value: async () => (fake.access = { inputs, outputs: new Map(), onstatechange: null }),
  });
});
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});

async function open(hash, store) {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.evaluate((k, v) => {
    if (v === undefined) localStorage.removeItem(k);
    else localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, KEY, store);
  // 開いているアプリは古い設定を覚えている。いちど別の URL で開き直して、書いた中身を読ませてから目当ての画面へ行く
  // （# だけ変えると、開いたままのアプリが古い設定を保存し直すことがある）
  await page.goto(`${BASE}?e2e`, { waitUntil: 'load' });
  await page.goto(`${BASE}${hash}`, { waitUntil: 'load' });
}
const start = () => page.click('.actions.sticky .btn.primary');
// フラッシュの答えのボタンは光らせる前から薄く置いてあるので、答える段階（.below.waiting が消える）を待つ
const text = (sel) => page.$eval(sel, (e) => e.textContent).catch(() => null);
const count = (sel) => page.$$eval(sel, (es) => es.length);
async function waitFor(fn, ms = 15000, step = 50) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await fn()) return true;
    await sleep(step);
  }
  return false;
}

const [part, parts] = (process.env.E2E_PART || '1/1').split('/').map(Number);
let nth = 0;
async function scenario(name, fn, limit = 90) {
  if (process.env.E2E_ONLY && !name.includes(process.env.E2E_ONLY)) return;
  if (nth++ % parts !== part - 1) return;
  const before = errors.length;
  const t = Date.now();
  try {
    // 1 つの場面は 90 秒まで（止まったらどこで止まったか分かるように）
    await Promise.race([fn(), sleep(limit * 1000).then(() => { throw new Error(`${limit} 秒たっても終わらない`); })]);
    const newErr = errors.slice(before);
    if (newErr.length) throw new Error(newErr.join('\n'));
    results.push([name, true]);
    console.log(`✔ ${name}（${((Date.now() - t) / 1000).toFixed(1)}秒）`);
  } catch (e) {
    results.push([name, false]);
    console.log(`✖ ${name}\n    ${String(e.message).split('\n').join('\n    ')}`);
  }
}
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

/** 四分音符を並べただけの MIDI ファイル（120 で 1 拍 0.5 秒） */
function tinyMidi(notes) {
  const track = notes.flatMap((n) => [0, 0x90, n, 90, 96, 0x80, n, 0]);
  track.push(0, 0xff, 0x2f, 0);
  const len = [24, 16, 8, 0].map((s) => (track.length >> s) & 255);
  return new Uint8Array([...'MThd'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 6, 0, 0, 0, 1, 0, 96], [...'MTrk'].map((c) => c.charCodeAt(0)), len, track));
}

const base = (patch = {}) => ({
  global: { naming: 'doremi', sound: true, keyHints: true, volume: 0.7 },
  gen: {}, mode: {}, stats: {}, records: {},
  ...patch,
});

// ------------------------------------------------------------
await scenario('ホームにゲームの札が並ぶ', async () => {
  await open('#/', undefined);
  expect((await count('a.gamecard')) >= 7, `札の数 ${await count('a.gamecard')}`);
});

await scenario('ホーム：ゲームが 1 列に並び、送らずに 1 画面で全部見える', async () => {
  try {
    // iPhone・Android（ブラウザの帯を引いた高さ）、iPad 縦・横、PC
    for (const [width, height] of [[390, 664], [393, 759], [360, 640], [820, 1106], [810, 1010], [1180, 746], [1280, 760]]) {
      await page.setViewport({ width, height, deviceScaleFactor: 1 });
      await open('#/', base({ gen: { reading: { clefs: ['tenor', 'treble'], range: 'ledger1' } } }));
      const m = await page.evaluate(() => {
        const seen = (e) => e.offsetParent !== null;
        const box = (e) => e.getBoundingClientRect();
        const rows = [...document.querySelectorAll('.home-games .gamecard')].filter(seen);
        return {
          tall: document.documentElement.scrollHeight - innerHeight,
          wide: document.documentElement.scrollWidth - innerWidth,
          rows: rows.length,
          lefts: new Set(rows.map((e) => Math.round(box(e).left))).size,
          low: Math.min(...rows.map((e) => box(e).height)),
          cut: [...document.querySelectorAll('.home :is(.gc-t, .gc-l, .btn, .short, .lv-title)')].filter((e) => seen(e) && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
        };
      });
      const at = `${width}×${height} ${JSON.stringify(m)}`;
      expect(m.tall <= 0 && m.wide <= 0, `画面からはみ出す ${at}`);
      expect(m.rows === 11 && m.lefts === 1, `ゲームが 1 列に 11 行並ばない ${at}`);
      expect(m.low >= 42, `行が低くて押しにくい ${at}`);
      expect(m.cut.length === 0, `字が切れる ${at}`);
    }
  } finally {
    await page.setViewport({ width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false });
  }
});

await scenario('ホームの動く絵：11 個とも動き、音名は設定の呼び方で出る。動きを減らす設定では止まる', async () => {
  try {
    await open('#/', base({ global: { naming: 'german' } }));
    const look = () => page.evaluate(() => ({
      still: [...document.querySelectorAll('.gamecard')].filter((c) => !document.getAnimations().some((a) => c.querySelector('.scene')?.contains(a.effect.target))).map((c) => c.textContent),
      words: [...document.querySelectorAll('.sc-word')].map((e) => e.textContent),
      // 開いた直後でも、かわりばんこに出る絵が重ならない（コードの C と Cm・即答の 3 つの音）
      both: ['.sc-turn2', '.sc-turn3'].map((q) => [...document.querySelectorAll(q)].filter((e) => Number(getComputedStyle(e).opacity) > 0.5).length),
      n: document.querySelectorAll('.gamecard .scene svg').length,
    }));
    const a = await look();
    expect(a.n === 11 && a.still.length === 0, `動かない絵がある ${JSON.stringify(a)}`);
    expect(a.words.includes('G') && !a.words.includes('ソ'), `音名が設定と違う ${a.words}`);
    expect(a.both.every((n) => n <= 1), `絵が重なっている ${a.both}`);
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const b = await look();
    expect(b.still.length === 11 && b.both.every((n) => n === 1), `動きを減らす設定で止まらない ${JSON.stringify(b)}`);
  } finally {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  }
});

await scenario('譜読みフラッシュ（自由練習）を最後まで', async () => {
  await open('#/game/flash', base({ mode: { flash: { style: 'free', count: 4, ms: 150, startLevel: '0', flashSound: true } } }));
  await start();
  expect(await waitFor(async () => (await count('.pad .key')) === 7 && !(await page.$('.below.waiting'))), '答えのボタンが出ない');
  expect((await count('.stage svg')) === 1, '五線が無い');
  for (const k of ['c', 'd', 'Backspace', 'e', 'f', 'g']) await page.keyboard.press(k);
  expect(await waitFor(async () => (await count('.qcard')) === 4), '結果のカードが 4 枚にならない');
  expect((await text('.result h2'))?.length > 0, '見出しが無い');
});

await scenario('譜読みフラッシュ（検定）', async () => {
  await open('#/game/flash', base({ mode: { flash: { style: 'kentei', count: 5, ms: 800, startLevel: '0', flashSound: false } } }));
  await start();
  expect(await waitFor(async () => (await count('.pad .key')) === 7 && !(await page.$('.below.waiting')), 20000), '答えのボタンが出ない');
  for (const k of ['c', 'd', 'e']) await page.keyboard.press(k);
  expect(await waitFor(async () => /10級/.test((await text('.result h2')) || '')), '10級の結果が出ない');
});

await scenario('譜読み即答（テノール＋ヘ音・鍵盤で答える・20問）', async () => {
  await open('#/game/quick', base({
    gen: { reading: { clefs: ['tenor', 'bass'], range: 'ledger2', answer: 'piano', accidentals: 'none', weak: true } },
    mode: { quick: { length: 'count20', feedback: 'fast' } },
  }));
  await start();
  expect(await waitFor(async () => (await count('.pad .wkey')) > 14), '鍵盤が出ない');
  for (let i = 0; i < 20; i++) {
    await waitFor(async () => !(await page.$('.pad.disabled')));
    // 鍵盤は横にスクロールするので、見えている場所でなく DOM の click で押す
    await page.$$eval('.pad .wkey', (ks, n) => ks[n % ks.length].click(), i);
    await sleep(60);
  }
  expect(await waitFor(async () => !!(await page.$('.result'))), '結果が出ない');
  expect((await count('.breakdown .bd-staff')) >= 1, '内訳の五線が無い');
});

await scenario('譜読み即答（30秒・時間切れ）', async () => {
  await open('#/game/quick', base({ mode: { quick: { length: 'time30', feedback: 'fast' } } }));
  await page.evaluate(() => {
    // 30 秒待たないよう、時計を 25 秒進める
    const real = performance.now.bind(performance);
    let skew = 0;
    performance.now = () => real() + skew;
    window.__skew = (ms) => { skew += ms; };
  });
  await start();
  await page.keyboard.press('c');
  await page.evaluate(() => window.__skew(29500));
  expect(await waitFor(async () => !!(await page.$('.result')), 4000), '時間切れで終わらない');
});

for (const [id, gen, keys] of [
  ['pitch', { set: 'chroma', ref: 'C', register: 'two', weak: false }, ['c', 'd', 'e']],
  ['pitch', { set: 'white', ref: 'none', register: 'mid', weak: true }, ['c', 'g']],
  ['interval', { set: ['m2', 'M2', 'm3', 'M3', 'P4', 'TT', 'P5', 'm6', 'M6', 'm7', 'M7', 'P8'], dir: 'mix', weak: false }, ['1', '0', '=']],
  ['chord', { set: ['maj', 'min', 'dim', 'aug', 'sus4', 'dom7', 'maj7', 'min7', 'm7b5', 'dim7', 'mM7'], play: 'both', inv: 'all', weak: false }, ['1', '5', '-']],
]) {
  await scenario(`${id}（${JSON.stringify(gen).slice(0, 40)}…）を10問`, async () => {
    await open(`#/game/${id}`, base({ gen: { [id]: gen }, mode: { [id]: { length: 'count10', feedback: 'study' } } }));
    await start();
    expect(await waitFor(async () => !!(await page.$('.listen'))), '「もう一度聞く」が出ない');
    await page.keyboard.press(' ');
    for (let i = 0; i < 10; i++) {
      await waitFor(async () => !(await page.$('.pad.disabled')));
      await page.keyboard.press(keys[i % keys.length]);
      await sleep(80);
      const cmp = await page.$$('.controls .btn');
      if (cmp.length > 1) await cmp[0].click(); // 聞き比べ
      await page.keyboard.press('Enter');
      await sleep(60);
    }
    expect(await waitFor(async () => !!(await page.$('.result'))), '結果が出ない');
    expect((await count('.bd-table tbody tr')) >= 1, '内訳の表が無い');
  });
}

await scenario('コード聞き取り：MIDI 鍵盤で和音を弾いて答えられる（ド・ミ・ソ＝メジャー、ラ・ド・ミ＝マイナー）', async () => {
  await open('#/game/chord', base({
    global: { naming: 'doremi', sound: false, keyHints: true, volume: 0.7, midi: true },
    gen: { chord: { set: ['maj', 'min'], play: 'block', inv: 'root', weak: false } },
    mode: { chord: { length: 'count10', feedback: 'study' } },
  }));
  await page.evaluate(() => window.__midi.plug('テスト鍵盤'));
  await start();
  for (const [notes, name] of [[[60, 64, 67], 'メジャー'], [[57, 60, 64], 'マイナー']]) {
    expect(await waitFor(async () => !(await page.$('.pad.disabled')), 5000), '答えを待たない');
    await page.evaluate((ns) => ns.forEach((n) => window.__midi.send(n)), notes);
    expect(await waitFor(async () => /[✓×]/.test((await text('.reveal')) || ''), 3000), `和音で答えが入らない（${name}）`);
    const r = await text('.reveal');
    expect(new RegExp(`✓.*${name}|あなたの答え: ${name}`).test(r), `${name} と答えていない: ${r}`);
    await page.keyboard.press('Enter');
    await sleep(200);
  }
  // 2 音だけ（ド・ミ）では答えにならない
  expect(await waitFor(async () => !(await page.$('.pad.disabled')), 5000), '答えを待たない');
  await page.evaluate(() => [60, 64].forEach((n) => window.__midi.send(n)));
  await sleep(400);
  expect(!/[✓×]/.test((await text('.reveal')) || ''), '2 音で答えになった');
});

await scenario('譜読みリズム（16音・速め）', async () => {
  await open('#/game/rhythm', base({ mode: { rhythm: { bpm: 200, density: 'every1', length: 'n16', metronome: true, pitch: true, offset: 0 } } }));
  await start();
  expect(await waitFor(async () => (await count('.rnote')) > 0, 5000), '音符が流れてこない');
  const keys = 'cdefgab';
  let i = 0;
  const done = await waitFor(async () => {
    await page.keyboard.press(keys[i++ % 7]);
    return !!(await page.$('.result'));
  }, 20000, 150);
  expect(done, 'リズムが終わらない');
  expect(/Miss/.test(await page.$eval('.tiles', (e) => e.textContent)), '判定の内訳が無い');
});

await scenario('ゲームの中から Web MIDI を接続し、入力を1つだけ選ぶ', async () => {
  await open('#/game/battle', base());
  await page.click('.midi-launch > summary');
  await page.evaluate(() => { window.__midi.plug('A'); window.__midi.plug('B'); });
  await page.click('.midi-retry');
  await page.waitForSelector('.midi-source select', { visible: true });
  await page.select('.midi-source select', 'in1');
  await page.evaluate(() => window.__midi.send(60));
  const note = await text('.midi-note');
  expect(note.includes('受信 1 回') && note.endsWith('B'), '入力元を選べない ' + note);
});

await scenario('iPad の Safari：MIDI の使えるアプリで開くボタンが出て、開いた先で Bluetooth の鍵盤を選んで弾ける', async () => {
  // Safari のつもりのページ（Web MIDI も Web Bluetooth も無い）
  const ctx = await browser.createBrowserContext();
  const safari = await ctx.newPage();
  await safari.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15');
  await safari.setViewport({ width: 820, height: 1106, hasTouch: true });
  await safari.evaluateOnNewDocument(() => {
    delete Navigator.prototype.requestMIDIAccess;
    delete Navigator.prototype.bluetooth;
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
  });
  await safari.goto(`${BASE}#/game/battle`, { waitUntil: 'load' });
  await safari.click('.midi-launch > summary');
  const link = await safari.waitForSelector('.midi-open-app', { visible: true });
  const href = await link.evaluate((a) => a.getAttribute('href'));
  expect(!(await safari.$eval('.midi-retry', (e) => e.offsetParent)), 'つながらない「Web MIDI を接続」が出ている');
  const over = await safari.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(over <= 0, `横にはみ出す ${over}`);
  await ctx.close();

  // アプリの中のつもりのページ：リンクのアドレスを開くと、MIDI がオンで接続の欄が開いている
  const opened = new URL(href).searchParams.get('url');
  await open('#/', base());
  const inApp = await page.evaluateOnNewDocument(() => {
    window.midiweb = { bluetoothMIDIAvailable: true, openBluetoothMIDI() { window.__midi.plug('BLE 鍵盤'); return true; } };
  });
  try {
    await page.goto(opened, { waitUntil: 'load' });
    await page.waitForSelector('.midi-pair', { visible: true });
    expect(!(await page.$eval('.midi-app', (e) => e.offsetParent)), 'アプリの中でもアプリへの案内が出ている');
    expect(await page.evaluate(() => location.search === '' && location.hash === '#/game/battle'), 'アドレスに midi=1 が残る');
    await page.click('.midi-pair');
    expect(await waitFor(async () => (await text('.midi-status')).includes('BLE 鍵盤')), 'Bluetooth で選んだ鍵盤が入ってこない');
    await page.evaluate(() => window.__midi.send(60));
    expect((await text('.midi-note')).includes('受信 1 回'), '鍵盤の音が届かない');
  } finally {
    await page.removeScriptToEvaluateOnNewDocument(inApp.identifier);
  }
});

await scenario('MIDI パッドの登録・再接続・リズム練習でお手本の後に叩く', async () => {
  await open('#/settings', base({
    global: { midi: true, volume: 0.4 },
    gen: { rhythmPattern: { level: '1', time: '3', measures: '1', rests: false } },
    mode: { tap: { bpm: 160, count: 'n4', listen: true } },
  }));
  await page.evaluate(() => window.__midi.plug('テストパッド'));
  await page.click('.midi-retry');
  await page.click('.midi-learn summary');
  await page.click('.midi-learn button');
  const sendPad = () => page.evaluate(() => {
    const port = window.__midi.access.inputs.get('in0');
    for (const value of [127, 0]) port.onmidimessage({ data: new Uint8Array([0xb9, 33, value]) });
  });
  await sendPad();
  expect((await text('.midi-note')).includes('CC 33'), 'パッドの信号が見えない');
  await page.evaluate(() => { location.hash = '#/game/tap'; });
  await page.waitForSelector('.actions.sticky .btn.primary');
  await start();
  await page.waitForSelector('.beat-key');
  expect(await count('.beat-key') === 4, 'パッドの数');
  await page.click('[data-drum="hat"]');
  expect(await count('[data-drum="hat"].hit') === 1, '画面のパッドが反応しない');
  expect(await waitFor(async () => (await text('.tap-status')) === 'お手本'), 'お手本が始まらない');
  expect(await waitFor(async () => (await text('.tap-status')) === 'あなたの番'), '叩く順番が来ない');
  await sendPad();
  expect(await count('[data-drum="kick"].hit') === 1, '登録した CC でキックを叩けない');
  await page.evaluate(() => window.__midi.send(38));
  expect(await count('[data-drum="snare"].hit') === 1, 'ノートでスネアを叩けない');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.result');
  await sleep(100);
});

await scenario('リズム練習（叩いて最後まで）', async () => {
  await open('#/game/tap', base({
    gen: { rhythmPattern: { level: '3', time: '3', measures: '1', rests: true, weak: false } },
    mode: { tap: { bpm: 160, count: 'n4', listen: false, metronome: true, offset: 0 } },
  }));
  await start();
  expect(await waitFor(async () => (await count('.tapscore svg')) === 1, 5000), 'リズム譜が出ない');
  const done = await waitFor(async () => {
    await page.keyboard.press(' ');
    return !!(await page.$('.result'));
  }, 40000, 120);
  expect(done, 'リズム練習が終わらない');
  expect((await page.$eval('.tiles', (e) => e.textContent)).includes('空振り'), '空振りの数が無い');
  expect((await count('.bd-table tbody tr')) >= 1, '型ごとの表が無い');
});

await scenario('リズム練習：お手本なしに切り替えるとすぐ自分の番になり、ダイヤルで変えたテンポが結果と次の回に残る', async () => {
  await open('#/game/tap', base({
    gen: { rhythmPattern: { level: '1', time: '4', measures: '1', rests: false, weak: false } },
    mode: { tap: { bpm: 120, count: 'n4', listen: true, metronome: true, offset: 0 } },
  }));
  expect((await count('[data-fk="listen"]')) === 2, '設定に「お手本 あり・なし」が無い');
  await start();
  expect(await waitFor(async () => (await text('.tap-status')) === 'お手本', 6000), 'お手本が始まらない');
  await page.click('.demo-btn');
  expect(await waitFor(async () => (await text('.tap-status')) === 'あなたの番（数えて…）', 1500), 'お手本をやめても、すぐ自分の番にならない');
  expect((await text('.runbar .progress')) === '1 / 4', '同じ問題のままでない');
  // つまみを上から右へ 90 度まわす（15 度で 1 目盛り）
  const c = await page.$eval('.dial', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(c.x, c.y - 22);
  await page.mouse.down();
  for (let a = 5; a <= 90; a += 5) await page.mouse.move(c.x + Math.sin((a * Math.PI) / 180) * 22, c.y - Math.cos((a * Math.PI) / 180) * 22);
  await page.mouse.up();
  const bpm = Number((await text('.dial-v')).replace(/\D/g, ''));
  expect(bpm >= 136 && bpm <= 148, `ダイヤルでテンポが上がらない（${bpm}）`);
  await page.keyboard.press('ArrowUp');
  expect((await text('.dial-v')).includes(String(bpm + 4)), '↑ でテンポが上がらない');
  const heard = [];
  const done = await waitFor(async () => {
    heard.push(await text('.tap-status'));
    await page.keyboard.press(' ');
    return !!(await page.$('.result'));
  }, 30000, 110);
  expect(done, 'リズム練習が終わらない');
  expect(!heard.includes('お手本'), 'お手本なしにしたのに、お手本が出る');
  expect((await text('.result-hero')).includes(`${bpm + 4}`), '結果に変えたテンポが出ない');
  await sleep(400);
  const db = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  expect(db.mode.tap.bpm === bpm + 4 && db.mode.tap.listen === false, '次の回に、テンポとお手本なしが残らない');
});

/** 自己ベストの鍵だけ（同じ入れ物に入る「きょうの課題」・バッジの印は除く。課題は日付で変わり、前の場面の分も数えるので、いつ付くか決まらない） */
const bestKeys = (db) => Object.keys(db.records).filter((k) => !isGrowthRecord(k));

await scenario('リズム練習：3連符とタイ（段をまたぐものも）の譜面が出て、最後まで叩ける', async () => {
  // 設定の画面：おすすめの「3連符」で組の選択が出て、段を選ぶと隠れる
  await open('#/game/tap', base());
  expect((await count('[data-fk="kinds"]')) === 0, '段を選んでいるのに、組の選択が出ている');
  await page.$$eval('.chip.preset', (es) => es.find((e) => e.textContent === '3連符').click());
  expect((await page.$$eval('[data-fk="kinds"].on', (es) => es.map((e) => e.dataset.oid).join())) === 'q,e,t', '「3連符」で四分・八分・3連符が選ばれない');
  await page.click('[data-fk="kinds"][data-oid="q"]');
  await page.$eval('[data-fk="ties"]', (e) => e.click());
  await waitFor(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).gen.rhythmPattern?.ties === true, KEY), 3000); // 保存は 0.2 秒あと
  const kept = (await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY)).gen.rhythmPattern;
  expect(kept.level === 'pick' && kept.kinds.join() === 'e,t' && kept.ties === true, `選んだ組とタイが残らない ${JSON.stringify(kept)}`);

  // 1 問めに、3連符・同じ段のタイ・段をまたぐタイ（この幅では 1 段 1 小節）がある種を選び、共有のリンクで開く
  const gs = { level: 'pick', kinds: ['e', 't'], time: '4', measures: '2', rests: true, ties: true, weak: false };
  let seed = 1000;
  let q;
  const tied = (m) => m.filter((n) => n.tied).length;
  do q = rhythmPattern.make(gs, { rng: makeRng(++seed) });
  while (!(q.prompt.measures[1][0].tied && tied(q.prompt.measures[0]) && q.prompt.measures.flat().some((n) => n.tuplet && n.rest)));
  const link = Buffer.from(JSON.stringify({ g: gs, m: { bpm: 160, count: 'n4', listen: false, metronome: true, offset: 0 }, seed })).toString('base64url');
  await open('#/', base());
  await page.evaluate((h) => { location.hash = h; }, `#/game/tap?s=${link}`);
  expect(await waitFor(async () => ((await text('main')) ?? '').includes(`問題番号 #${seed}`), 5000), '共有のお知らせが出ない');
  await start();
  expect(await waitFor(async () => (await count('.tapscore svg')) === 1, 5000), 'リズム譜が出ない');
  const all = q.prompt.measures.flat();
  expect((await count('.tapscore .vf-stavenote')) === all.length, `音符と休符の数 ${await count('.tapscore .vf-stavenote')}（${all.length} のはず）`);
  const ties = all.filter((n) => n.tied).length + 1; // 段をまたぐタイは、前後に半分ずつ
  expect((await count('.tapscore .vf-stavetie')) === ties, `タイの数 ${await count('.tapscore .vf-stavetie')}（${ties} のはず）`);
  const done = await waitFor(async () => {
    await page.keyboard.press(' ');
    return !!(await page.$('.result'));
  }, 60000, 110);
  expect(done, '3連符とタイのリズム練習が終わらない');
  expect((await text('.bd-table')).includes('3連符'), '型ごとの表に 3連符が無い');
  await sleep(300);
  const records = bestKeys(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY));
  expect(records.length === 1 && records[0] === 'tap|pick|4|2|r|e+t|tie|160|n4', `自己ベストの鍵 ${records}`);
});

await scenario('リズム練習：いちばん細かい段（2拍3連・6連符）も、4 小節で最後まで叩ける', async () => {
  await open('#/game/tap', base({
    gen: { rhythmPattern: { level: 'pick', kinds: ['tq', 'six'], time: '3', measures: '4', rests: true, ties: true, weak: false } },
    mode: { tap: { bpm: 160, count: 'n4', listen: false, metronome: true, offset: 0 } },
  }));
  await start();
  expect(await waitFor(async () => (await count('.tapscore svg')) === 1, 5000), 'リズム譜が出ない');
  const done = await waitFor(async () => {
    await page.keyboard.press(' ');
    return !!(await page.$('.result'));
  }, 60000, 90);
  expect(done, '6連符のリズム練習が終わらない');
});

await scenario('リズム練習：途中で「自分で組み合わせる」から段へ移った回は、自己ベストに入らない', async () => {
  await open('#/game/tap', base({
    gen: { rhythmPattern: { level: 'pick', kinds: ['e'], time: '2', measures: '1', rests: false, ties: false, weak: false } },
    mode: { tap: { bpm: 160, count: 'n4', listen: false, metronome: true, offset: 0 } },
  }));
  await start();
  const at = (n) => waitFor(async () => (await text('.runbar .progress')) === `${n} / 4`, 15000);
  expect(await at(1), '1 問めが出ない');
  expect((await text('.runbar [data-tool="level"] b')) === '自分で選択', '帯に「自分で選択」と出ない');
  expect(await at(2), '2 問めへ進まない');
  await page.keyboard.press(']');
  expect((await text('.runbar [data-tool="level"] b')) === '八分音符', '難しさを上げても、選んだ組の段へ移らない');
  expect(await waitFor(async () => !!(await page.$('.result')), 30000), '終わらない');
  expect((await text('.result-foot')).includes('自己ベストには入りません'), '自己ベストに入らない理由が出ない');
  await sleep(300);
  const db = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  expect(bestKeys(db).length === 0, `自己ベストに入っている ${bestKeys(db)}`);
});

// ---------------- 遊びながら変える・画面いっぱい ----------------
const tool = (id, n = 0) => page.$$eval(`.runbar [data-tool="${id}"]`, (es, k) => { const e = es[0]; (e.matches('button') ? e : e.querySelectorAll('.dial-btn')[k]).click(); }, n);
const toolText = (id) => text(`.runbar [data-tool="${id}"] b`);
const saved = async () => { await sleep(300); return page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY); };
const DOWN = 0;
const UP = 1;

/** カードの流れを覗いて、音符の時刻から late 秒あとに Space を押し続ける。window.__reps を入れると、自分の番のはじめのその回数だけ叩く */
const tapCards = (late = 0) => page.evaluate((wait) => {
  const hit = new Set();
  const id = setInterval(() => {
    if (!document.querySelector('.rc-stage')) return clearInterval(id);
    const { live, clock, offset } = window.__cards;
    for (const n of live?.loop.bars.flatMap((b) => b.eng?.notes ?? []) ?? []) {
      if (hit.has(n) || n.item.rep >= (window.__reps ?? Infinity) || (!wait && n.judged) || clock() - offset < n.t + wait) continue;
      hit.add(n);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    }
  }, 4);
}, late);
const cardNow = () => page.evaluate(() => ({ id: window.__cards.id, kind: window.__cards.live?.kind, bars: window.__cards.live?.loop.bars.map((b) => b.kind) }));
const cleared = (n) => waitFor(async () => ((await text('.runbar .progress')) ?? '').startsWith(`できた ${n} /`), 25000);

await scenario('リズムのカード：Miss のあった型を、結果から開いて 聴く・叩く。1 枚クリアして「次へ」で進み、もどると元の結果。成績と自己ベストは変わらない', async () => {
  // 1 問めに型が 2 つ以上ある種を選んで、共有のリンクで開く
  const gs = { level: '2', kinds: ['q'], time: '4', measures: '1', rests: false, ties: false, weak: false };
  let seed = 1000;
  while (rhythmPattern.make(gs, { rng: makeRng(++seed) }).cells.length < 2);
  const link = Buffer.from(JSON.stringify({ g: gs, m: { bpm: 160, count: 'n4', listen: true, metronome: true, offset: 0 }, seed })).toString('base64url');
  await open('#/', base());
  await page.evaluate((h) => { location.hash = h; }, `#/game/tap?s=${link}`);
  await page.waitForSelector('.practice-open');
  await start();
  expect(await waitFor(async () => (await text('.runbar .progress')) === '2 / 4', 20000), '2 問めへ進まない');
  await page.keyboard.press('Escape');
  expect(await waitFor(async () => (await text('.review-start b'))?.startsWith('できなかったリズムをカードで練習'), 3000), '結果にカードのボタンが無い');
  const hero = await text('.result-hero');
  const before = await saved();
  expect(Object.values(before.stats['rhythm-cell']).some((s) => s.ok < s.n), 'Miss が記録されていない');

  await page.click('.review-start');
  await page.waitForSelector('.rc-stage svg');
  const cards = await count('.rc-mini');
  expect(cards >= 2, `カードの数 ${cards}`);
  await page.click('[data-go="listen"]');
  expect(await waitFor(async () => (await text('.tap-status')).startsWith('お手本'), 3000), 'お手本が鳴らない');
  await tapCards();
  const first = await page.evaluate(() => window.__cards.id);
  await page.click('[data-go="tap"]');
  expect(await waitFor(async () => (await text('.tap-status')) === '数えて…', 2000), '数えが始まらない');
  expect(await waitFor(async () => (await count('.rc-stage.you')) === 1, 8000), '自分の番が来ない');
  expect(await waitFor(async () => (await text('.runbar .progress')) === `できた 1 / ${cards}枚`, 25000), '時刻どおりに叩いてもクリアしない');
  expect((await count('.rc-mini.done')) === 1, 'できた札に印が付かない');
  await page.click('.rc-next');
  const second = await cardNow();
  expect(second.id !== first && second.kind === 'tap', `「次へ」で次のカードが始まらない ${JSON.stringify(second)}`);
  await page.keyboard.press('Escape');
  expect(await waitFor(async () => ((await text('.result-hero')) ?? '').includes('カード練習の結果'), 3000), 'カードの結果が出ない');
  await page.$$eval('.result-actions .btn', (es) => es.find((e) => e.textContent.startsWith('もどる')).click());
  expect(await waitFor(async () => (await text('.result-hero')) === hero, 3000), '元の結果に戻らない');
  const after = await saved();
  expect(JSON.stringify(after.stats) === JSON.stringify(before.stats), 'カードの練習が成績に入っている');
  expect(JSON.stringify(after.records) === JSON.stringify(before.records), 'カードの練習が自己ベストに入っている');
  expect(JSON.stringify(after.mode) === JSON.stringify(before.mode), 'カードの練習で設定が変わっている');
});

await scenario('リズムのカード：「自動で次へ」がなしなら、クリアしても同じカードを続け、「次へ」で次のまだのカードが数えから始まる。ありなら自動で移る', async () => {
  await open('#/game/tap', base({
    gen: { rhythmPattern: { level: '2', time: '4', measures: '1', rests: false, ties: false, weak: false } },
    mode: { tap: { bpm: 160, count: 'n4', listen: false, metronome: true, offset: 0 } },
  }));
  await page.click('.practice-open');
  await page.waitForSelector('.rc-stage svg');
  expect((await toolText('auto')) === 'なし', '「自動で次へ」が、はじめから「あり」になっている');
  expect((await count('.rc-mini')) >= 3, 'カードが 3 枚より少ない');
  await tool('listen');
  await tapCards();
  const first = (await cardNow()).id;
  await page.click('[data-go="tap"]');
  expect(await cleared(1), '時刻どおりに叩いてもクリアしない');
  expect((await text('.rc-row')).includes('クリア！ 続けても、次へ進んでもよい'), `下の文が違う ${await text('.rc-row')}`);
  expect((await count('.rc-next.primary')) === 1, '「次へ」が目立つ色にならない');
  const then = (await cardNow()).bars.length;
  expect(await waitFor(async () => (await cardNow()).bars?.length >= then + 2, 6000), 'クリアしたあと、続きの小節が来ない');
  const still = await cardNow();
  expect(still.id === first && still.kind === 'tap', `クリアしたあと、同じカードが続かない ${JSON.stringify(still)}`);

  await page.keyboard.press('ArrowRight');
  const second = await cardNow();
  expect(second.id !== first && second.kind === 'tap', `「次へ」で次のカードが始まらない ${JSON.stringify(second)}`);
  expect(await waitFor(async () => (await text('.tap-status')) === '数えて…', 2000), '次のカードが、数えから始まらない');
  expect((await count('.rc-next.primary')) === 0, 'まだのカードで「次へ」が目立つ色のまま');

  await tool('auto');
  expect((await toolText('auto')) === 'あり', '「自動で次へ」が「あり」にならない');
  expect(await cleared(2), '2 枚めがクリアしない');
  expect(await waitFor(async () => { const c = await cardNow(); return c.id !== second.id && c.kind === 'tap'; }, 4000), '「あり」なのに、次のカードが自動で始まらない');
});

await scenario('リズムのカード：1 回だけ叩いて待つと「続けて 4 回叩きます」と出る。1 枚だけでも、クリアしたら「次へ」で結果へ進める', async () => {
  await open('#/game/tap', base({
    stats: { 'rhythm-cell': { e2: { n: 9, ok: 1, ms: 0, msN: 0, conf: {} } } },
    mode: { tap: { bpm: 120, count: 'n4', listen: false, metronome: true, offset: 0 } },
  }));
  await page.click('.practice-open');
  await page.waitForSelector('.rc-stage svg');
  expect((await text('.tap-status')) === '「聴く」で確かめて、「叩く」で 4 回続けて練習', `止まっているときの文が違う ${await text('.tap-status')}`);
  expect((await count('.rc-reps i')) === 4, 'くり返しの丸が 4 つでない');
  expect(await page.$eval('.rc-next', (e) => e.disabled), '1 枚だけで、クリアしていないのに「次へ」が押せる');
  await page.evaluate(() => { window.__reps = 1; });
  await tapCards();
  await page.click('[data-go="tap"]');
  expect(await waitFor(async () => (await text('.tap-status')) === 'あなたの番（2 / 4 回め）', 12000), '何回めかが出ない');
  expect(await waitFor(async () => (await text('.tap-pop')) === '続けて 4 回叩きます', 5000), `1 回だけ叩いたときの知らせが出ない ${await text('.tap-pop')}`);
  await page.evaluate(() => { window.__reps = Infinity; });
  expect(await cleared(1), '4 回とも叩いてもクリアしない');
  await page.click('.rc-next');
  expect(await waitFor(async () => ((await text('.result-hero')) ?? '').includes('ぜんぶクリア'), 3000), '「次へ」で結果へ進まない');
});

await scenario('リズムのカード（タイ）：始める前の画面から開けて、またぐカードには小節線がある。タイのある問題を外すと、結果のカードにタイのカードが入る', async () => {
  // 始める前の画面から（「タイでつなぐ」はオフのまま）
  await open('#/game/tap', base({ gen: { rhythmPattern: { level: '2', time: '4', measures: '2', rests: true, ties: false, weak: false } } }));
  await page.click('.practice-open');
  await page.waitForSelector('[data-set="tie"]');
  await page.click('[data-set="tie"]');
  await page.waitForSelector('.rc-stage .vf-stavetie');
  const cards = await count('.rc-mini');
  expect(cards === 7, `タイのカードの数 ${cards}`);
  let across = 0;
  for (let i = 0; i < cards; i++) {
    await page.$$eval('.rc-mini', (es, k) => es[k].click(), i);
    const crossing = (await text('.rc-name')).includes('（小節をまたぐ）');
    across += crossing;
    expect((await count('.rc-stage .vf-stavetie')) === 1, `${i + 1} 枚めの譜面にタイが無い`);
    expect((await count('.rc-stage .vf-barnote')) === (crossing ? 1 : 0), `${i + 1} 枚めの小節線の数`);
    const xs = await page.$$eval('.rc-stage .vf-stavenote, .rc-stage .vf-barnote', (es) => es.map((e) => e.getBoundingClientRect().left));
    expect(xs.every((x, k) => !k || x > xs[k - 1]), `${i + 1} 枚めの音符と小節線が、左から順に並んでいない ${xs}`);
  }
  expect(across === 4, `小節をまたぐカードの数 ${across}`);

  // 1 問めに、小節をまたぐタイ（後ろに叩く音があるもの）がある種を選び、何も叩かずに終える
  const gs = { level: '2', kinds: ['q'], time: '2', measures: '2', rests: false, ties: true, weak: false };
  let seed = 1000;
  let id;
  do id = rhythmPattern.make(gs, { rng: makeRng(++seed) }).onsets.find((o) => o.tie?.includes('~|'))?.tie;
  while (!id);
  const link = Buffer.from(JSON.stringify({ g: gs, m: { bpm: 160, count: 'n4', listen: false, metronome: true, offset: 0 }, seed })).toString('base64url');
  await open('#/', base());
  await page.evaluate((h) => { location.hash = h; }, `#/game/tap?s=${link}`);
  await page.waitForSelector('.practice-open');
  await start();
  expect(await waitFor(async () => (await text('.runbar .progress')) === '2 / 4', 20000), '2 問めへ進まない');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.review-start');
  await page.click('.review-start');
  await page.waitForSelector('.rc-stage svg');
  const labels = await page.$$eval('.rc-mini', (es) => es.map((e) => e.getAttribute('aria-label')));
  const names = [await text('.rc-name'), ...labels];
  expect(names.includes(cardOf(id).label), `結果のカードに ${id} が無い ${names}`);
});

await scenario('リズムのカード：いつも 60 ミリ秒遅れて叩いてもクリアでき、引いた分が結果の下に出る。設定は変わらない', async () => {
  await open('#/game/tap', base({
    gen: { rhythmPattern: { level: '2', time: '4', measures: '1', rests: false, ties: false, weak: false } },
    mode: { tap: { bpm: 120, count: 'n4', listen: false, metronome: true, offset: 0 } },
  }));
  const before = await saved();
  await page.click('.practice-open');
  await page.waitForSelector('.rc-stage svg');
  await tapCards(0.06);
  await page.click('[data-go="tap"]');
  expect(await waitFor(async () => (await text('.runbar .progress')).startsWith('できた 1 /'), 25000), '同じだけ遅れて叩くとクリアしない');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.result-foot');
  const foot = await text('.result-foot');
  const shown = Number(foot.match(/いつもの遅れ (\d+) ミリ秒を引いて判定しました/)?.[1]);
  expect(shown >= 50 && shown <= 100, `引いた分が出ない ${foot}`);
  const after = await saved();
  expect(JSON.stringify(after.mode) === JSON.stringify(before.mode), 'カードの練習で設定が変わっている');
});

await scenario('リズムのカード：横向き・小さいスマホでも、1 画面に収まって重ならない', async () => {
  try {
    const miss = (n, ok) => ({ n, ok, ms: 0, msN: 0, conf: {} });
    for (const [width, height] of [[844, 390], [375, 667], [400, 860]]) {
      await page.setViewport({ width, height, deviceScaleFactor: 1 });
      await open('#/game/tap', base({ stats: { 'rhythm-cell': { sync: miss(9, 1), t3: miss(9, 3), s6: miss(9, 5) } } }));
      await page.click('.practice-open');
      await page.waitForSelector('.rc-stage svg');
      await sleep(200);
      const m = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll('.runbar, .rc-sets, .rc-strip, .rc-stage, .rc-controls, .beat-live')]
          .filter((e) => e.getClientRects().length).map((e) => [e.className, e.getBoundingClientRect()]);
        const over = [];
        boxes.forEach(([a, r], i) => boxes.slice(i + 1).forEach(([b, s]) => {
          if (Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1 && Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 1) over.push(`${a} と ${b}`);
        }));
        const out = boxes.filter(([c, r]) => r.top < -1 || r.bottom > innerHeight + 1 || (c !== 'rc-strip' && (r.left < -1 || r.right > innerWidth + 1))).map(([c]) => c);
        const go = [...document.querySelectorAll('.rc-go')].map((e) => Math.round(e.getBoundingClientRect().width));
        return { over, out, go, boxes: boxes.length };
      });
      expect(m.boxes >= 5 && !m.over.length && !m.out.length, `${width}×${height} ${JSON.stringify(m)}`);
      expect(Math.abs(m.go[0] - m.go[1]) <= 1, `「聴く」と「叩く」の幅が違う ${m.go}`);
    }
  } finally {
    await page.setViewport({ width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false });
  }
});

await scenario('遊びながら変える（譜読み即答）：範囲と ♯♭ を変えるとその問題から変わり、設定に残る。記録はやさしいほうに入る', async () => {
  await open('#/game/quick', base({
    gen: { reading: { clefs: ['tenor'], range: 'staff', accidentals: 'none', answer: 'name', weak: false } },
    mode: { quick: { length: 'count20', feedback: 'study' } },
  }));
  await start();
  await waitFor(async () => (await count('.pad button')) === 7);
  await page.keyboard.press('c');
  expect(await waitFor(async () => (await count('.controls .btn')) > 0), '「止まる」なのに答え合わせが出ない');
  await tool('feedback');
  await page.keyboard.press('Enter');
  await tool('range', UP);
  await tool('accidentals', UP);
  await waitFor(async () => (await count('.pad button')) === 12, 3000);
  expect((await count('.pad button')) === 12, `♯ を出すようにしても、答えのボタンが 12 音にならない（${await count('.pad button')}）`);
  for (let i = 0; i < 40 && !(await page.$('.result')); i++) {
    await page.keyboard.press('cdefgab'[i % 7]);
    await sleep(60);
    await waitFor(async () => !!(await page.$('.result')) || !(await page.$('.pad.disabled')), 3000, 20);
  }
  expect(await waitFor(async () => !!(await page.$('.result'))), '「すぐ次へ」にしたのに終わらない');
  const line = await text('.result');
  expect(line.includes('音の範囲 五線の中〜'), `結果に、変えた範囲が出ない：${line.slice(0, 160)}`);
  const buttons = await page.$$eval('main .btn, main .linkbtn', (es) => es.map((e) => e.textContent));
  expect(!buttons.some((t) => t.includes('同じ問題で再挑戦') || t.includes('この問題を共有')), '途中で変えた回なのに、同じ問題の再挑戦・共有が出る');
  const db = await saved();
  expect(db.gen.reading.range !== 'staff' && db.gen.reading.accidentals !== 'none' && db.mode.quick.feedback === 'fast', `変えた設定が残らない ${JSON.stringify([db.gen.reading, db.mode.quick])}`);
  const keys = bestKeys(db);
  expect(keys.length === 1 && keys[0].includes('staff') && keys[0].includes('none'), `記録が、やさしいほうの設定に入らない ${keys}`);
});

await scenario('遊びながら変える（聞き取り）：難しさを上げると、答えのボタンがその場で増える。休憩中は変わらない', async () => {
  const sel = '.pad button';
  for (const [id, before] of [['pitch', 7], ['interval', 0], ['chord', 2]]) {
    await open(`#/game/${id}`, base({ mode: { [id]: { length: 'count10', feedback: 'fast' } } }));
    await start();
    expect(await waitFor(async () => (await count(sel)) > 0), `${id}：答えのボタンが出ない`);
    const n = await count(sel);
    expect(!before || n === before, `${id}：はじめのボタンの数 ${n}`);
    await page.keyboard.press(']');
    const more = await count(sel);
    expect(more > n, `${id}：難しさを上げてもボタンが増えない ${n}→${more}`);
    await page.keyboard.press('[');
    expect((await count(sel)) === n, `${id}：難しさを下げてもボタンが戻らない`);
    await page.evaluate(() => [...document.querySelectorAll('.runbar .btn')].find((b) => b.textContent.includes('休憩')).click());
    await page.keyboard.press(']');
    expect((await count(sel)) === n, `${id}：休憩中に難しさが変わる`);
  }
});

await scenario('遊びながら変える（譜読みリズム）：テンポと難しさを変えると、先の音符から変わり、最後まで遊べる', async () => {
  await open('#/game/rhythm', base({
    gen: { reading: { clefs: ['tenor'], range: 'staff', accidentals: 'none', weak: false } },
    mode: { rhythm: { bpm: 100, density: 'every2', count: 'n16' } },
  }));
  await start();
  await waitFor(async () => !!(await page.$('.runbar [data-tool="density"]')));
  const was = await toolText('density');
  await tool('density', UP);
  await tool('density', UP);
  expect((await toolText('density')) !== was, '難しさの名前が変わらない');
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
  const bpm = Number((await text('.dial-v')).replace(/\D/g, ''));
  expect(bpm > 130, `テンポが上がらない（${bpm}）`);
  const done = await waitFor(async () => {
    await page.keyboard.press('c');
    return !!(await page.$('.result'));
  }, 40000, 160);
  expect(done, '終わらない');
  const db = await saved();
  expect(db.mode.rhythm.bpm === bpm && db.mode.rhythm.density !== 'every2', '変えたテンポ・難しさが次の回に残らない');
  expect(!(await page.$$eval('main .btn', (es) => es.some((e) => e.textContent.includes('同じ問題で再挑戦')))), '途中で変えた回なのに、同じ問題の再挑戦が出る');
});

await scenario('遊びながら変える（譜読みフラッシュ）：見ているあいだに音の数と速さを変えると、出し直しになる', async () => {
  await open('#/game/flash', base({ mode: { flash: { style: 'free', count: 5, ms: 1000 } } }));
  await start();
  await waitFor(async () => (await count('.slots > *')) > 0);
  const n = await count('.slots > *');
  await page.keyboard.press(']');
  expect(await waitFor(async () => (await count('.slots > *')) > n, 3000), `音の数が増えない（${n}→${await count('.slots > *')}）`);
  const speed = await text('.runbar [data-tool="ms"] .dial-v, .runbar .dial-v');
  await page.keyboard.press('ArrowUp');
  expect((await text('.runbar .dial-v')) !== speed, '速さが変わらない');
  expect(await waitFor(async () => !(await page.$('.below.waiting')), 25000), '出し直したあと、答える番にならない');
  const db = await saved();
  expect(db.mode.flash.count > 5 && db.mode.flash.ms !== 1000, `変えた設定が残らない ${JSON.stringify(db.mode.flash)}`);
});

await scenario('遊びながら変える（オトバトル）：難しさがその場で敵の速さに効き、一時停止の札でも変えられる', async () => {
  await open('#/game/battle', base({
    gen: { reading: { clefs: ['tenor'], range: 'staff', accidentals: 'none', answer: 'name', weak: false } },
    mode: { battle: { length: 's3', speed: 'slow', pad: 'name', hint: false, pitch: false } },
  }));
  await start();
  expect(await waitFor(async () => page.evaluate(() => window.__battle?.b.s.enemies.length > 0), 8000), '敵が出ない');
  const fall = () => page.evaluate(() => window.__battle.b.params().fall);
  const slow = await fall();
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  const fast = await fall();
  expect(fast < slow * 0.5, `難しさを 2 段上げても、敵が速くならない ${slow}→${fast}`);
  await page.keyboard.press('Escape');
  expect(await waitFor(async () => !(await page.$eval('.battle-pause', (e) => e.hidden))), '一時停止にならない');
  await page.$$eval('.battle-pause [data-tool="speed"] .dial-btn', (es) => es[0].click());
  expect((await fall()) > fast, '一時停止の札で難しさを下げられない');
  expect((await text('.battle-pause [data-tool="speed"] b')) === (await toolText('speed')), '札と帯の表示がずれる');
  await page.evaluate(() => [...document.querySelectorAll('.battle-pause .btn')].find((b) => b.textContent.includes('やめる')).click());
  await waitFor(async () => !!(await page.$('.result')));
  expect((await saved()).mode.battle.speed === 'normal', '変えた難しさが次の回に残らない');
});

const SIZES = [['iPad 横', 1180, 750, 45], ['PC', 1440, 820, 45], ['iPad 縦', 820, 1106, 45], ['スマホ横', 844, 390, 34], ['スマホ縦', 390, 760, 30]];
for (const games of [['flash', 'quick', 'rhythm', 'battle'], ['tap', 'pitch', 'interval', 'chord'], ['drum']]) {
  await scenario(`どの画面の形でも、遊ぶところが広く、送らずに全部見える（${games.join('・')}）`, async () => {
    try {
      const bad = [];
      for (const id of games) {
        for (const [name, width, height, least] of SIZES) {
          await page.setViewport({ width, height, deviceScaleFactor: 1 });
          await open(`#/game/${id}`, base());
          await page.waitForSelector('.actions.sticky .btn.primary'); // 太鼓ビートは、曲集を読んでから出る
          await start();
          await waitFor(async () => !!(await page.$('body[data-phase="run"] .run-tools')), 5000);
          await sleep(120);
          const m = await page.evaluate(() => {
            const box = (e) => e.getBoundingClientRect();
            const st = box(document.querySelector('main > .stage-wrap') ?? document.querySelector('main > .stage'));
            const seen = [...document.querySelectorAll('.runbar button, .pad button, .beat-grid button, .drum-lane, .drum-pad')].filter((e) => e.offsetParent && box(e).width);
            return {
              tall: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth,
              use: Math.round((100 * st.width * st.height) / innerWidth / innerHeight),
              out: seen.filter((e) => box(e).right > innerWidth + 1 || box(e).bottom > innerHeight + 1 || box(e).left < -1).length,
              cut: [...document.querySelectorAll('.run-tools :is(b, small, .dial-v)')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).length,
            };
          });
          if (m.tall > 0 || m.wide > 0 || m.out || m.cut || m.use < least) bad.push(`${id} ${name} ${JSON.stringify(m)}`);
        }
      }
      expect(!bad.length, bad.join('\n'));
    } finally {
      await page.setViewport({ width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false });
    }
  });
}

await scenario('横長の画面では、始める前と結果が 2 列になる。縦の画面では 1 列', async () => {
  const cols = (sel) => page.$$eval(sel, (es) => new Set(es.map((e) => Math.round(e.getBoundingClientRect().left))).size);
  try {
    for (const [width, height, want] of [[1180, 750, 2], [844, 390, 2], [820, 1106, 1]]) {
      await page.setViewport({ width, height, deviceScaleFactor: 1 });
      await open('#/game/quick', base({ mode: { quick: { length: 'count20', feedback: 'fast' } } }));
      const at = `${width}×${height}`;
      expect((await cols('.cols > .col')) === want, `${at}：始める前の画面が ${want} 列でない`);
      await start();
      await waitFor(async () => !!(await page.$('.pad button')));
      await page.keyboard.press('c');
      await sleep(250);
      await page.keyboard.press('Escape');
      expect(await waitFor(async () => !!(await page.$('.result-details'))), '結果が出ない');
      expect((await cols('main > .result, main > .result-details')) === want, `${at}：結果の画面が ${want} 列でない`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${at}：横にはみ出す`);
      expect((await page.$$eval('.tile', (es) => es.filter((e) => [...e.children].some((c) => c.getBoundingClientRect().width > e.getBoundingClientRect().width || c.scrollWidth > c.clientWidth + 1)).length)) === 0, `${at}：数字が札からはみ出す`);
    }
  } finally {
    await page.setViewport({ width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false });
  }
});

await scenario('フラッシュ：もう一度見ても答えが残り、答えを見るで答え合わせ', async () => {
  await open('#/game/flash', base({ mode: { flash: { style: 'free', display: 'flash', count: 4, ms: 150, startLevel: '0', flashSound: false } } }));
  await start();
  const answering = async () => (await count('.pad .key')) === 7 && !(await page.$('.below.waiting'));
  expect(await waitFor(answering), '答える段階にならない');
  await page.keyboard.press('c');
  await page.keyboard.press('d');
  await page.keyboard.press('r');
  await sleep(300);
  expect(await waitFor(answering), 'もう一度見たあと答える段階に戻らない');
  expect((await count('.slot.filled')) === 2, `答えが消えた（${await count('.slot.filled')}）`);
  await page.evaluate(() => [...document.querySelectorAll('.below .btn')].find((b) => b.textContent.includes('答えを見る')).click());
  expect(await waitFor(async () => (await count('.qcard')) === 4), '答え合わせに進まない');
  expect((await page.$eval('.qcards', (e) => e.textContent)).includes('答えなし'), '答えていない音の表示が無い');
});

await scenario('オトバトル：届かれるとハートが減り、答えると倒せる。一時停止とやめる', async () => {
  await open('#/game/battle', base({
    gen: { reading: { clefs: ['tenor'], range: 'staff', accidentals: 'none', answer: 'name', weak: false } },
    mode: { battle: { length: 's3', speed: 'fast', pad: 'keys', hint: false, pitch: true } },
  }));
  await start();
  expect(await waitFor(async () => (await count('canvas.battle-canvas')) === 1 && (await count('.hearts svg.on')) === 5, 5000), '戦場かハートが出ない');
  // 何もしないと、そのうち砦に届かれる
  expect(await waitFor(async () => (await count('.hearts svg.on')) < 5, 20000), 'ハートが減らない');
  // 音名のキーを順に押せば、どれかが当たる（外すと少し撃てないので間をあける）
  const score = () => page.$eval('.scoreline b', (e) => Number(e.textContent.replace(/\D/g, '')));
  const hit = await waitFor(async () => {
    for (const k of 'cdefgab') {
      await page.keyboard.press(k);
      await sleep(480);
      if ((await score()) > 0) return true;
    }
    return false;
  }, 30000, 0);
  expect(hit, '答えても倒せない');
  await page.keyboard.press('Escape');
  expect(await waitFor(async () => !(await page.$eval('.battle-pause', (e) => e.hidden))), '一時停止にならない');
  await page.keyboard.press('Enter');
  expect(await waitFor(async () => await page.$eval('.battle-pause', (e) => e.hidden)), '続けられない');
  await page.keyboard.press('Escape');
  await page.evaluate(() => [...document.querySelectorAll('.battle-pause .btn')].find((b) => b.textContent.includes('やめる')).click());
  expect(await waitFor(async () => !!(await page.$('.result'))), '結果の画面にならない');
  expect((await page.$eval('.result-line', (e) => e.textContent)).includes('届かれた'), '結果の数字が無い');
  // 続けるボタンは、内訳より上にある
  expect(await page.evaluate(() => document.querySelector('.result-actions').getBoundingClientRect().top < document.querySelector('.result-details').getBoundingClientRect().top), '続けるボタンが内訳の下にある');
  expect((await count('.bd-staff')) >= 1, '音ごとの結果が無い');
  const rec = await page.evaluate((k) => Object.keys(JSON.parse(localStorage.getItem(k)).stats.read || {}).length, KEY);
  expect(rec >= 1, '苦手な音の記録に残らない');
});

await scenario('オトバトル（ボス練習）：選んだボスとすぐに戦い、倒すと星が残って、設定の一覧にも出る', async () => {
  await open('#/game/battle', base({
    gen: { reading: { clefs: ['tenor'], range: 'ledger1', accidentals: 'both', answer: 'name', weak: false } },
    mode: { battle: { play: 'boss', boss: '1', field: 'fall', course: 'set', length: 's3', speed: 'slow', pad: 'keys', hint: false, colors: false, pitch: true } },
  }));
  expect((await count('.course-list li')) === 5, 'ボスの一覧が 5 体でない');
  expect((await text('.course-list .stars')) === '☆☆☆', 'はじめから星がある');
  expect((await count('[data-fk="length"]')) === 0 && (await count('[data-fk="course"]')) === 0, '使わない設定が出ている');
  await start();
  expect(await waitFor(async () => ((await text('.battle-banner')) ?? '').includes('ハ長調の門'), 5000), 'ボスの名前が出ない');
  expect(((await text('.runbar .progress')) ?? '').includes('ボス練習'), '上の表示にボス練習と出ない');
  // 白鍵 7 つを順に試せば、フレーズはいつか弾ききれる（外すと少し撃てないので間をあける）
  const done = await waitFor(async () => {
    for (const k of 'cdefgab') {
      if (await page.$('.result')) return true;
      await page.keyboard.press(k);
      await sleep(470);
    }
    return !!(await page.$('.result'));
  }, 60000, 0);
  expect(done, 'ボスを倒しても結果の画面にならない');
  const res = await text('.result');
  expect(res.includes('ボス撃破！') && res.includes('★'), `結果に星が無い：${res}`);
  expect((await text('.result-actions')).includes('次のボス「低音の森」'), '次のボスへ進めない');
  // 保存は少し遅れてまとめて書かれるので、待ってから見る
  const records = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).records, KEY);
  expect(await waitFor(async () => (await records())['battlestars|boss1|name|slow'] >= 1, 5000), '星が記録に残らない');
  const recs = await records();
  expect(!Object.keys(recs).some((k) => k.startsWith('battle|')), 'ボス練習の点がハイスコアに入っている');
  await page.evaluate(() => [...document.querySelectorAll('.result-actions .btn')].find((b) => b.textContent.includes('設定を変える')).click());
  expect(await waitFor(async () => ((await text('.course-list .stars')) ?? '').includes('★')), '設定の一覧に星が出ない');
  // 速さを変えると別の記録なので、一覧の星もその速さのものになる
  await page.click('[data-fk="speed"][data-oid="fast"]');
  expect((await text('.course-list .stars')) === '☆☆☆', '速さを変えても星がそのまま');
});

await scenario('オトバトル（5体連戦）：1 体めから始まり、やめた所のボスだけの練習に移れる', async () => {
  await open('#/game/battle', base({
    gen: { reading: { clefs: ['treble'], range: 'staff', accidentals: 'none', answer: 'name', weak: false } },
    mode: { battle: { play: 'rush', boss: '4', field: 'around', course: 'set', length: 's3', speed: 'auto', pad: 'keys', hint: false, colors: false, pitch: true } },
  }));
  await start();
  expect(await waitFor(async () => /ボス 1 \/ 5/.test((await text('.runbar .progress')) ?? ''), 5000), '1 体めから始まらない');
  expect((await text('.runbar .progress')).includes('5体連戦'), '上の表示に 5体連戦と出ない');
  await page.keyboard.press('Escape');
  await page.evaluate(() => [...document.querySelectorAll('.battle-pause .btn')].find((b) => b.textContent.includes('やめる')).click());
  expect(await waitFor(async () => !!(await page.$('.result'))), '結果の画面にならない');
  const res = await text('.result');
  expect(res.includes('5体連戦') && res.includes('0体撃破') && res.includes('ふつう') && res.includes('☆☆☆'), `結果が違う：${res}`);
  await page.evaluate(() => [...document.querySelectorAll('.result-actions .btn')].find((b) => b.textContent.includes('だけ練習')).click());
  expect(await waitFor(async () => ((await text('.runbar .progress')) ?? '').includes('ボス練習'), 5000), 'ボス練習に移れない');
});

await scenario('オトバトル（四方から・だんだん広がる・照準）：面の名前が出て、届かれるとハートが減り、狙って倒せる', async () => {
  await open('#/game/battle', base({
    gen: { reading: { clefs: ['tenor'], range: 'ledger1', accidentals: 'both', answer: 'name', weak: false } },
    mode: { battle: { field: 'around', course: 'grow', length: 's3', speed: 'fast', pad: 'keys', hint: false, colors: true, pitch: true } },
  }));
  await start();
  expect(await waitFor(async () => (await count('canvas.battle-canvas')) === 1, 5000), '戦場が出ない');
  // 1 面は「ハ長調の門」（ト音記号・五線の中・臨時記号なし）。鍵盤は白鍵だけ使う
  expect(await waitFor(async () => (await page.$eval('.battle-banner', (e) => e.textContent)).includes('ハ長調の門'), 4000), '面の名前が出ない');
  expect((await page.$eval('canvas.battle-canvas', (e) => e.getAttribute('aria-label'))).includes('四方から'), '四方からの説明が無い');
  // 照準：戦場をクリックしても止まらない（同じ音の敵が 2 つのとき近いほうを撃つ）
  const box = await (await page.$('canvas.battle-canvas')).boundingBox();
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
  expect(await waitFor(async () => (await count('.hearts svg.on')) < 5, 25000), 'ハートが減らない');
  const score = () => page.$eval('.scoreline b', (e) => Number(e.textContent.replace(/\D/g, '')));
  const hit = await waitFor(async () => {
    for (const k of 'cdefgab') {
      await page.keyboard.press(k);
      await sleep(480);
      if ((await score()) > 0) return true;
    }
    return false;
  }, 30000, 0);
  expect(hit, '答えても倒せない');
  await page.keyboard.press('Escape');
  await page.evaluate(() => [...document.querySelectorAll('.battle-pause .btn')].find((b) => b.textContent.includes('やめる')).click());
  expect(await waitFor(async () => !!(await page.$('.result'))), '結果の画面にならない');
  const sub = await page.$eval('.result', (e) => e.textContent);
  expect(sub.includes('ハ長調の門') && sub.includes('四方から'), '結果に面の名前か戦い方が無い');
});

await scenario('記録の画面', async () => {
  await open('#/stats', base({ stats: { read: { 'tenor:30:0': { n: 20, ok: 12, ms: 9000, msN: 12, conf: {} }, 'tenor:31:0': { n: 9, ok: 9, ms: 7000, msN: 9, conf: {} } } } }));
  expect((await count('.bd-staff svg')) >= 1, '譜読みの記録の五線が出ない');
  expect((await count('section.card .bd-table tbody tr')) >= 1, '苦手な順の表が出ない');
});

await scenario('譜読み即答（臨時記号 ♯♭・12音のボタン・Shift で ♯）', async () => {
  await open('#/game/quick', base({
    gen: { reading: { clefs: ['tenor'], range: 'ledger1', accidentals: 'both', answer: 'name', weak: false } },
    mode: { quick: { length: 'count20', feedback: 'fast' } },
  }));
  await start();
  expect(await waitFor(async () => (await count('.pad-chroma .bkey')) === 5), '12音のボタンが出ない');
  for (let i = 0; i < 20; i++) {
    await waitFor(async () => !(await page.$('.pad.disabled')));
    await page.keyboard.down('Shift');
    await page.keyboard.press('f');
    await page.keyboard.up('Shift');
    await sleep(60);
  }
  expect(await waitFor(async () => !!(await page.$('.result'))), '結果が出ない');
  expect(/♯|♭/.test(await page.$eval('.breakdown', (e) => e.textContent)), '内訳に臨時記号つきの音が無い');
});

await scenario('共有リンク：同じ問題番号なら同じ問題', async () => {
  const shared = { g: { clefs: ['tenor'], range: 'ledger1', accidentals: 'none', answer: 'name', weak: false }, m: { length: 'count20', feedback: 'fast' }, seed: 4242 };
  const q = Buffer.from(JSON.stringify(shared)).toString('base64url');
  const firstThree = async () => {
    // アプリは共有の部分を読んだらアドレスから外すので、読み込み直さずにリンクへ移る
    await open('#/', base());
    await page.evaluate((h) => { location.hash = h; }, `#/game/quick?s=${q}`);
    await sleep(300);
    expect((await page.$eval('main', (e) => e.textContent)).includes('問題番号 #4242'), '共有のお知らせが出ない');
    expect(!page.url().includes('?s='), 'アドレスから共有の設定が消えていない');
    await start();
    const out = [];
    for (let i = 0; i < 3; i++) {
      await waitFor(async () => !(await page.$('.pad.disabled')) && !!(await page.$('.stage svg')));
      out.push(await page.$eval('.stage svg', (e) => e.innerHTML));
      await page.keyboard.press('c');
      await sleep(1300);
    }
    return out.join('|');
  };
  const a = await firstThree();
  const b = await firstThree();
  expect(a === b, '同じ問題番号なのに問題が違う');
});

await scenario('読み方ガイド・このアプリについて', async () => {
  await open('#/guide', base());
  expect((await count('.guide .score svg')) === 7, `早見表の五線が 7 つでない: ${await count('.guide .score svg')}`);
  expect((await page.$eval('main', (e) => e.textContent)).includes('中央のド'), 'テノール記号のコツが無い');
  await page.evaluate(() => { location.hash = '#/about'; });
  await sleep(200);
  expect((await page.$eval('main', (e) => e.textContent)).includes('VexFlow'), 'ライセンスの表記が無い');
});

await scenario('明るさの切り替え', async () => {
  await open('#/', base({ global: { naming: 'doremi', sound: true, keyHints: true, volume: 0.7, midi: false, theme: 'dark' } }));
  expect((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', '暗い画面にならない');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg === 'rgb(39, 43, 51)', `背景の色が暗くない: ${bg}`);
});

await scenario('フォーカスのあるリンクで Enter を押しても、ゲームは始まらない', async () => {
  await open('#/game/flash', base());
  await page.focus('a.back');
  await page.keyboard.press('Enter');
  await sleep(300);
  expect((await count('a.gamecard')) >= 7, 'ホームへ戻らない（Enter がゲームに取られた）');
});

await scenario('フラッシュ：答え終えた直後の ⌫ で答えが欠けない', async () => {
  await open('#/game/flash', base({ mode: { flash: { style: 'free', count: 3, ms: 150, startLevel: '0', flashSound: false } } }));
  await start();
  expect(await waitFor(async () => (await count('.pad .key')) === 7 && !(await page.$('.below.waiting'))), '答えのボタンが出ない');
  for (const k of ['c', 'd', 'e']) await page.keyboard.press(k);
  await page.keyboard.press('Backspace');
  expect(await waitFor(async () => (await count('.qcard')) === 3), '結果が出ない');
  expect(!(await page.$eval('.qcards', (e) => e.textContent)).includes('undefined'), '答えが欠けている（undefined）');
});

await scenario('即答を途中でやめた回は記録にしない', async () => {
  await open('#/game/quick', base({ mode: { quick: { length: 'time30', feedback: 'fast' } } }));
  await start();
  await page.keyboard.press('c');
  await sleep(300);
  await page.keyboard.press('Escape');
  expect(await waitFor(async () => !!(await page.$('.result'))), '結果が出ない');
  const head = await page.$eval('.result h2', (e) => e.textContent);
  expect(head.includes('途中まで') && !head.includes('自己ベスト'), `見出しがおかしい: ${head}`);
});

await scenario('オフラインでも開ける（Service Worker）', async () => {
  await open('#/', base());
  const ok = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'no-sw';
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 8000))]);
    return reg ? 'ready' : 'timeout';
  });
  expect(ok === 'ready', `Service Worker が動かない: ${ok}`);
  await page.reload({ waitUntil: 'load' }); // 制御下に入る
  await page.setOfflineMode(true);
  try {
    await page.reload({ waitUntil: 'load' });
    expect((await count('a.gamecard')) >= 7, 'オフラインでホームが出ない');
    await page.evaluate(() => { location.hash = '#/game/flash'; });
    await sleep(300);
    await start();
    expect(await waitFor(async () => (await count('.stage svg')) === 1, 5000), 'オフラインで五線が出ない');
    await page.evaluate(() => { location.hash = '#/settings'; });
    expect(await waitFor(async () => (await count('.offline-state[data-state="ready"]')) === 1, 5000), '保存してあるのに「通信がなくても開けます」と出ない');
  } finally {
    await page.setOfflineMode(false);
  }
});

await scenario('オフライン版（1 枚の HTML）：保存できないブラウザで手順が出て、そのファイルだけで鍵盤まで使える', async () => {
  const ctx = await browser.createBrowserContext();
  // Service Worker の無い、MIDI の使えるアプリの中のつもりのページ
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.evaluateOnNewDocument(() => {
    window.__ONPU_E2E__ = true;
    delete Navigator.prototype.serviceWorker;
    window.__inputs = new Map([['a', { id: 'a', name: 'BLE 鍵盤' }]]);
    window.midiweb = { bluetoothMIDIAvailable: true, openBluetoothMIDI: () => true };
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true, value: async () => ({ inputs: window.__inputs, outputs: new Map() }),
    });
  });
  await p.goto(`${BASE}#/settings`, { waitUntil: 'load' });
  await p.waitForSelector('.offline-state[data-state="none"]', { timeout: 5000 });
  await Promise.all([p.waitForNavigation({ waitUntil: 'load' }), p.click('.offline-open')]);
  expect(p.url() === `${BASE}offline.html`, `オフライン版が開かない: ${p.url()}`);
  expect((await p.$eval('.toast.show', (e) => e.textContent)).includes('保存'), '保存のしかたが出ない');

  // できたファイルを、通信なしで直に開く。読んでよいのはそのファイルだけ
  const file = pathToFileURL(join(outDir ?? join(import.meta.dirname, '../../dist'), 'offline.html')).href;
  const others = [];
  p.on('request', (r) => { if (r.url() !== file && !/^(data|blob):/.test(r.url())) others.push(r.url()); });
  await p.setOfflineMode(true);
  await p.goto(file, { waitUntil: 'load' });
  expect((await p.$$('a.gamecard')).length >= 7, 'ホームが出ない');
  await p.click('a.gamecard[href="#/game/quick"]');
  // 設定が空で開いても、アプリの中なら MIDI は初めからつながっている
  await p.click('.midi-launch > summary');
  await p.waitForFunction(() => document.querySelector('.midi-status')?.textContent.includes('BLE 鍵盤'), { timeout: 5000 });
  await p.evaluate(() => window.__inputs.get('a').onmidimessage({ data: new Uint8Array([0x90, 60, 90]) }));
  expect((await p.$eval('.midi-note', (e) => e.textContent)).includes('受信 1 回'), '鍵盤の音が届かない');
  await p.click('.actions.sticky .btn.primary');
  await p.waitForSelector('.stage svg', { timeout: 5000 });
  await p.keyboard.press('Escape'); // ゲーム中は上の帯が隠れている
  await (await p.waitForSelector('a.back', { visible: true, timeout: 5000 })).click();
  await p.waitForSelector('a.gamecard', { timeout: 5000 });
  expect(p.url() === file, `アドレスが変わった（アプリが保存したページは、# が変わると落ちることがある）: ${p.url()}`);
  // 太鼓ビート：曲集の曲も、このファイルの中だけで開ける
  await p.click('a.gamecard[href="#/game/drum"]');
  await (await p.waitForSelector('.songpick-open', { timeout: 10000 })).click();
  await p.waitForSelector('.songrow[data-song="donau"]', { timeout: 5000 });
  // 全パートの曲は、ここでは前の短い形のまま。足した曲は出ない
  expect(!(await p.$('.sr-full')) && !(await p.$('.songrow[data-song="stars"]')), 'オフライン版に、全パートの曲が出る');
  await p.type('.sp-search', 'ドナウ');
  await p.click('.songrow[data-song="donau"] .sr-pick');
  await p.waitForFunction(() => document.querySelector('.song-title')?.textContent.includes('ドナウ') && !document.querySelector('.songpick'), { timeout: 5000 });
  // 楽器は入っていないので、「曲の音」は選べない（いままでの音で鳴る。ほかのファイルを読まないことは下で確かめる）
  expect(!!(await p.$('[data-fk="music"]')) && !(await p.$('[data-fk="tone"]')), 'オフライン版に「曲の音」が出る');
  await p.click('.actions.sticky .btn.primary');
  await p.waitForSelector('.drum-lane canvas', { timeout: 5000 });
  const short = await p.evaluate(() => ({ old: !!window.__drum.tune.chords && !window.__drum.tune.score, tone: window.__drum.tone, n: window.__drum.chart.notes.length }));
  expect(short.old && short.tone === 'piano' && short.n > 20, `前の短い形で始まらない ${JSON.stringify(short)}`);
  await p.keyboard.press('Escape');
  await sleep(2000); // アカウントの部品が動き出すまで
  const local = others.filter((u) => !u.startsWith('https://'));
  expect(!local.length, `ほかのファイルを読んだ: ${local}`);
  expect(!errs.length, errs.join('\n'));
  await ctx.close();
});

await scenario('途中で画面を離れても後を引かない', async () => {
  await open('#/game/flash', base({ mode: { flash: { style: 'free', count: 10, ms: 400, startLevel: '0', flashSound: true } } }));
  await start();
  await sleep(1500);
  await page.evaluate(() => { location.hash = '#/'; });
  await sleep(300);
  const html = await page.$eval('main', (e) => e.innerHTML);
  await sleep(4000);
  expect(html === (await page.$eval('main', (e) => e.innerHTML)), 'ホームに戻ったあとも画面が書き換わる');
  expect((await count('a.gamecard')) >= 7, 'ホームが出ていない');
});

await scenario('壊れた保存データでも開ける', async () => {
  for (const bad of [
    '{not json',
    JSON.stringify({ gen: { reading: { clefs: [], range: 'nope', answer: 'x' }, interval: { set: [] }, chord: { set: ['zzz'] } }, mode: { quick: { length: 'bad' }, flash: { count: 'x', ms: -5 }, battle: { field: 'zzz', look: 9, flashMs: 'x', speed: 'warp', course: null } } }),
    JSON.stringify({ global: null, gen: null, stats: { read: { 'tenor:abc': { n: 'x' } } } }),
  ]) {
    await open('#/', bad);
    expect((await count('a.gamecard')) >= 7, `ホームが出ない: ${bad.slice(0, 30)}`);
    for (const g of ['flash', 'quick', 'interval', 'chord', 'rhythm', 'tap', 'battle']) {
      await page.evaluate((h) => { location.hash = h; }, `#/game/${g}`);
      await sleep(150);
      expect(!!(await page.$('.actions.sticky .btn.primary')), `${g} の設定画面が出ない`);
    }
    await page.evaluate(() => { location.hash = '#/stats'; });
    await sleep(150);
  }
});

await scenario('MIDI 鍵盤：あとからつないでも使え、設定の画面に受け取った音が出て、オトバトルで撃てる', async () => {
  await open('#/settings', base({ global: { naming: 'doremi', sound: false, keyHints: true, volume: 0.7, midi: true } }));
  expect(await waitFor(async () => (await text('.midi-status'))?.includes('見つかりません')), '鍵盤が無いときの知らせが出ない');
  await page.evaluate(() => window.__midi.plug('テスト鍵盤'));
  expect(await waitFor(async () => (await text('.midi-status'))?.includes('テスト鍵盤')), 'あとからつないだ鍵盤が出ない');
  await page.evaluate(() => window.__midi.send(60));
  expect(await waitFor(async () => (await text('.midi-note'))?.includes('MIDI 60')), '受け取った音が出ない');
  // オトバトル：鍵盤の音で撃てる（ド〜シを順に）
  await page.evaluate(() => { location.hash = '#/game/battle'; });
  await sleep(300);
  await page.evaluate(() => {
    const k = 'onpu-beat-flash.v1';
    const st = JSON.parse(localStorage.getItem(k));
    st.gen.reading = { clefs: ['treble'], range: 'staff', accidentals: 'none', answer: 'name', weak: false };
    st.mode.battle = { field: 'fall', course: 'set', length: 's3', speed: 'fast', look: 'always', flashMs: 900, pad: 'keys', hint: false, colors: false, pitch: false };
    localStorage.setItem(k, JSON.stringify(st));
  });
  await page.reload({ waitUntil: 'load' });
  await page.evaluate(() => window.__midi.plug('テスト鍵盤'));
  await start();
  expect(await waitFor(async () => (await count('canvas.battle-canvas')) === 1, 5000), '戦場が出ない');
  const score = () => page.$eval('.scoreline b', (e) => Number(e.textContent.replace(/\D/g, '')));
  const hit = await waitFor(async () => {
    for (const n of [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77]) {
      await page.evaluate((m) => window.__midi.send(m), n);
      await sleep(480);
      if ((await score()) > 0) return true;
    }
    return false;
  }, 30000, 0);
  expect(hit, '鍵盤の音で倒せない');
});

await scenario('オトバトル（フラッシュ・おまかせ）：音符が「?」になり、Space でもう一度見られる', async () => {
  await open('#/game/battle', base({
    gen: { reading: { clefs: ['tenor'], range: 'staff', accidentals: 'none', answer: 'name', weak: false } },
    mode: { battle: { field: 'fall', course: 'set', length: 's3', speed: 'auto', look: 'flash', flashMs: 300, pad: 'keys', hint: false, colors: false, pitch: true } },
  }));
  await start();
  expect(await waitFor(async () => (await page.$eval('.battle-banner', (e) => e.textContent)).includes('Space'), 4000), 'フラッシュの説明が出ない');
  await sleep(5000);
  await page.keyboard.press('Space');
  await sleep(200);
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await page.evaluate(() => [...document.querySelectorAll('.battle-pause .btn')].find((b) => b.textContent.includes('やめる')).click());
  expect(await waitFor(async () => !!(await page.$('.result'))), '結果の画面にならない');
  const res = await page.$eval('.result', (e) => e.textContent);
  expect(res.includes('もう一度見た') && res.includes('最後の速さ') && res.includes('おまかせ'), '結果にフラッシュ・おまかせの数字が無い');
  const peeks = await page.$eval('.result-line [data-k="もう一度見た"] b', (e) => e.textContent).catch(() => null);
  expect(peeks === '2', `もう一度見た回数が 2 でない: ${peeks}`);
});

// ---- 2.0.0：音階・曲・しかけ・腕前 ----
const LETTER = { 0: 'c', 2: 'd', 4: 'e', 5: 'f', 7: 'g', 9: 'a', 11: 'b' };
const scoreNow = () => page.$eval('.scoreline b', (e) => Number(e.textContent.replace(/\D/g, ''))).catch(() => -1);
/** その音の敵が来るまで待って撃つ（来ていないうちに押すと、外したことになる） */
async function shoot(pc, ready) {
  await waitFor(ready, 12000, 30);
  const was = await scoreNow();
  await page.keyboard.press(LETTER[pc]);
  return waitFor(async () => (await scoreNow()) !== was, 1500, 20);
}
/** いちばん近い敵（ボスなら次の音）の答えを読んで、その鍵盤のキーを押し続ける。done() が真になるまで */
async function playUntil(done, ms) {
  return waitFor(async () => {
    if (await done()) return true;
    const pc = await page.evaluate(() => {
      const s = window.__battle.b.s;
      const q = s.phase === 'boss' && s.boss ? s.boss.phrase[s.boss.idx] : s.phase === 'wave' ? s.enemies.filter((e) => e.y > 0.03).sort((a, b) => b.y - a.y)[0]?.q : null;
      return q ? q.answer : null;
    });
    if (pc != null) await page.keyboard.press(LETTER[pc]);
    return false;
  }, ms, 60);
}
const quit = async () => {
  await page.keyboard.press('Escape');
  await page.evaluate(() => [...document.querySelectorAll('.battle-pause .btn')].find((b) => b.textContent.includes('やめる')).click());
  expect(await waitFor(async () => !!(await page.$('.result'))), '結果の画面にならない');
};

await scenario('オトバトル（音階）：近道から開くと調を選べて、ハ長調を下から順に撃てる。フェルマータも使える', async () => {
  await open('#/game/battle?play=scale', base({
    gen: { reading: { clefs: ['treble'], range: 'staff', accidentals: 'none', answer: 'name', weak: false } },
    mode: { battle: { field: 'fall', length: 's3', speed: 'slow', pad: 'keys', sig: 'key' } },
  }));
  expect((await page.$eval('[data-fk="play"].on', (e) => e.dataset.oid)) === 'scale', '音階が選ばれていない');
  expect((await count('[data-fk="keys"]')) === 1 && (await count('[data-fk="range"]')) === 0, '音階の設定になっていない');
  await start();
  expect(await waitFor(async () => ((await text('.runbar .progress')) ?? '').includes('ハ長調'), 5000), '調の名前が出ない');
  expect(await waitFor(async () => ((await text('.battle-notice')) ?? '').includes('調号'), 3000), '調号が出ない');
  // 群れ 1 は上り、群れ 2 は下り。敵は音階の順に出てくる
  const hits = () => page.evaluate(() => window.__battle.b.s.log.filter((r) => r.ok).map((r) => Number(r.q.answer)));
  expect(await playUntil(async () => (await hits()).length >= 8, 60000), '1 つめの群れを倒しきれない');
  expect(JSON.stringify((await hits()).slice(0, 8)) === '[0,2,4,5,7,9,11,0]', `ハ長調の上りの順でない：${await hits()}`);
  expect(await playUntil(async () => !!(await page.$('.fermata-btn.full')), 60000), 'フェルマータがたまらない');
  // 群れの合間は効かないので、敵がいるときに押す
  expect(await waitFor(async () => {
    if (await page.evaluate(() => window.__battle.b.s.enemies.some((e) => e.alive))) await page.keyboard.press('Enter');
    return !!(await page.$('.fermata-btn.active'));
  }, 15000, 200), 'Enter でフェルマータにならない');
  await quit();
  const res = await text('.result');
  expect(res.includes('ハ長調') && res.includes('フェルマータ') && !!(await page.$('.growth-strip')), `結果が違う：${res}`);
}, 120);

await scenario('オトバトル（曲）：きらきら星を順番どおりに弾ききると「完全な演奏」になり、曲の一覧と腕前に残る', async () => {
  const mode = { play: 'song', song: 'twinkle', density: 'normal', slen: 'n32', speed: 'fast', field: 'fall', pad: 'keys' };
  await open('#/game/battle', base({ gen: { reading: { clefs: ['treble'], range: 'staff', accidentals: 'none', answer: 'name', weak: false } }, mode: { battle: mode } }));
  await start();
  const plan = planSong(SONGS.find((s) => s.id === 'twinkle'), { density: mode.density, length: mode.slen, rate: 1 / SPEEDS.fast });
  const hits = () => page.evaluate(() => window.__battle.b.s.log.filter((r) => r.ok).map((r) => Number(r.q.answer)));
  expect(await playUntil(async () => (await hits()).length >= plan.notes.length, 80000), '曲を弾ききれない');
  expect(JSON.stringify(await hits()) === JSON.stringify(plan.notes.map((n) => n.midi % 12)), `曲の順番どおりでない：${await hits()}`);
  expect(await waitFor(async () => !!(await page.$('.result')), 9000), '曲が終わっても結果の画面にならない');
  const res = await text('.result');
  expect(res.includes('完全な演奏！') && res.includes('100%') && res.includes('きらきら星') && res.includes('初演'), `結果が違う：${res}`);
  await page.evaluate(() => { location.hash = '#/growth'; });
  expect(await waitFor(async () => (await count('.bdg.got')) >= 2, 4000), 'バッジが付いていない');
  await page.evaluate(() => { location.hash = '#/game/battle'; });
  expect(await waitFor(async () => ((await page.$eval('select[data-fk="song"]', (e) => e.selectedOptions[0].textContent).catch(() => '')).includes('★')), 4000), '曲の一覧に ★ が付かない');
});

await scenario('オトバトル（しかけ）：ステージをクリアするとカードが 3 枚出て、選ぶと次のステージへ進む', async () => {
  await open('#/game/battle', base({
    gen: { reading: { clefs: ['treble'], range: 'staff', accidentals: 'none', answer: 'name', weak: false } },
    mode: { battle: { play: 'story', field: 'around', course: 'set', length: 's3', speed: 'normal', pad: 'keys' } },
  }));
  await start();
  const cleared = await playUntil(async () => !!(await page.$('.battle-cards:not([hidden])')), 110000);
  expect(cleared, 'カードが出ない');
  expect((await count('.art-card')) === 3, 'カードが 3 枚でない');
  const name = await text('.art-card:nth-child(2) .ac-name i');
  // 出てすぐ（0.7 秒）は、押しても選ばれない
  expect(await waitFor(async () => {
    if (!(await page.$('.battle-cards:not([hidden])'))) return true;
    await page.keyboard.press('2');
    return false;
  }, 6000, 300), '2 を押してもカードが選べない');
  expect(await waitFor(async () => ((await text('.runbar .progress')) ?? '').includes('ステージ 2'), 5000), '次のステージに進まない');
  await quit();
  expect(((await text('.owned')) ?? '').includes(name), '結果に取ったカードが無い');
}, 120);

await scenario('オトバトル（曲）：MIDI ファイルを読み込むと一覧に入り、その曲で遊べる。共有はできず、消せる', async () => {
  await open('#/game/battle?play=song', base());
  const dir = mkdtempSync(join(tmpdir(), 'onpu-midi-'));
  try {
    const path = join(dir, 'ためしの曲.mid');
    writeFileSync(path, tinyMidi([60, 62, 64, 65, 67, 65, 64, 62, 60, 64, 67, 72]));
    await (await page.$('.song-tools input[type=file]')).uploadFile(path);
    const picked = () => page.$eval('select[data-fk="song"]', (e) => e.selectedOptions[0].textContent).catch(() => '');
    expect(await waitFor(async () => (await picked()).includes('ためしの曲'), 5000), `読み込んだ曲が選ばれない：${await picked()}`);
    await page.click('.actions.sticky .iconbtn');
    expect(await waitFor(async () => ((await text('.toast')) ?? '').includes('共有できません'), 3000), '読み込んだ曲を共有できてしまう');
    // 読み込み直しても残っている
    await sleep(300);
    await page.reload({ waitUntil: 'load' });
    expect(await waitFor(async () => (await picked()).includes('ためしの曲'), 5000), '読み込んだ曲が残っていない');
    await start();
    expect(await waitFor(async () => ((await text('.runbar .progress')) ?? '').includes('ためしの曲'), 5000), '曲の名前が出ない');
    expect(await waitFor(() => shoot(0, async () => true), 12000, 100), '1 つめの音（ド）が倒せない');
    await quit();
    await page.evaluate(() => [...document.querySelectorAll('.result-actions .btn')].find((b) => b.textContent.includes('設定を変える')).click());
    await waitFor(async () => !!(await page.$('.song-tools .linkbtn.danger')));
    // 固定の「はじめる」より上までスクロールし、実際のボタンを押す。
    await page.$eval('.song-tools .linkbtn.danger', el => el.scrollIntoView({ block: 'center' }));
    await page.click('.song-tools .linkbtn.danger');
    expect(await waitFor(async () => (await picked()).includes('きらきら星'), 3000), '消しても選ばれたまま');
    // 壊れたファイルは、読めないと言う
    writeFileSync(path, 'not a midi file');
    await (await page.$('.song-tools input[type=file]')).uploadFile(path);
    expect(await waitFor(async () => /MIDI|読め/.test((await page.$$eval('.toast', (es) => es.map((e) => e.textContent).join(' ')).catch(() => ''))), 3000), '読めない知らせが出ない');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- 太鼓ビート ----
const drumStore = ({ level = 'easy', ...mode } = {}, more = {}) => base({ gen: { drum: { level } }, mode: { drum: { song: 'twinkle', rate: 1.2, ...mode }, ...more.mode }, ...(more.global && { global: { ...base().global, ...more.global } }) });
/** 始める前の画面を開き、（run なら）はじめて、曲の時計が見えるまで待つ */
async function openDrum(store, run = true) {
  await open('#/game/drum', store);
  await page.waitForSelector('.songpick-open');
  if (run) await runDrum();
}
async function runDrum() {
  await start();
  await page.waitForFunction(() => window.__drum?.game && document.body.dataset.phase === 'run');
}
/** 曲の時計に合わせて、画面の太鼓（まん中・はじ）を正しく叩き続ける。終わりの画面になったら止まる */
const drumBot = () => page.evaluate(() => {
  const el = document.querySelector('.drum-pad');
  const hit = (kind) => {
    const r = el.getBoundingClientRect();
    const [x, y] = kind === 'don' ? [r.left + r.width / 2, r.top + r.height / 2] : [r.left + 8, r.top + r.height / 2];
    document.elementFromPoint(x, y).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'touch' }));
  };
  let rolled = 0;
  const id = setInterval(() => {
    if (document.body.dataset.phase !== 'run') return clearInterval(id);
    const { game, now, rollNow } = window.__drum;
    const t = now();
    for (const n of game.singles) if (!n.judged && n.t <= t + 0.004) hit(n.item.kind);
    if (rollNow() && t - rolled > 0.1) { rolled = t; hit('don'); }
  }, 4);
  window.__bot = id;
});
/** kind の音が来るまで、ほかの音を正しく叩きながら待つ（big なら大きい音）→ その音の番号 */
const drumNext = (kind, big = false) => page.evaluate((want, wantBig) => new Promise((resolve, reject) => {
  const until = performance.now() + 30000;
  const id = setInterval(() => {
    const { game, now, press } = window.__drum;
    const t = now();
    if (performance.now() > until || document.body.dataset.phase !== 'run') { clearInterval(id); return reject(new Error(`${want} の音が来ない`)); }
    for (const [i, n] of game.singles.entries()) {
      if (n.judged) continue;
      const mine = n.item.kind === want && (!wantBig || n.item.big);
      if (n.t > t + (mine ? 0.03 : 0.004)) return;
      if (mine) { clearInterval(id); return resolve(i); }
      press(n.item.kind);
    }
  }, 3);
}), kind, big);
const drumGrade = (i) => page.evaluate((k) => { const n = window.__drum.game.singles[k]; return { judged: n.judged, grade: n.grade, given: n.given }; }, i);
const drumDone = (ms) => waitFor(async () => (await page.evaluate(() => document.body.dataset.phase)) === 'result', ms, 100);
const drumSaved = async () => { await sleep(600); return page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY); }; // 保存は 0.2 秒あと
/** kind の音に合わせて act() で叩き、その面として当たることを確かめる。混んでいて遅れたとき（面は合っている Miss）だけ、次の音でもう一度 */
async function drumTry(name, kind, act) {
  let g;
  for (let k = 0; k < 4; k++) {
    const i = await drumNext(kind);
    await act();
    g = await drumGrade(i);
    expect(!g.given || g.given === kind, `${name} が ${kind} にならない ${JSON.stringify(g)}`);
    if (g.judged && g.grade !== 'miss') return;
  }
  throw new Error(`${name} で ${kind} が当たらない ${JSON.stringify(g)}`);
}

await scenario('太鼓ビート：画面の太鼓で最後まで叩くとフルコンボ。点が自己ベストに残り、曲の一覧に印が付く', async () => {
  await openDrum(drumStore());
  await drumBot();
  expect(await drumDone(80000), '曲が終わらない');
  expect(((await text('.result h2')) ?? '').includes('フルコンボ'), `見出し ${await text('.result h2')} ${await text('.tiles')}`);
  expect((await count('.crowd-pic')) === 1, 'お客さんの絵が無い');
  const points = Number((await text('.tile.wide .tile-v')).replace(/,/g, ''));
  expect(points > 10000, `点 ${points}`);
  const { records } = await drumSaved();
  expect(records['drum|twinkle|easy|1.2'] === points && records['drumdone|twinkle|easy'] === 2, `記録 ${JSON.stringify(records)}`);
  await page.evaluate(() => [...document.querySelectorAll('.result-actions .btn')].find((b) => b.textContent === '曲を選ぶ').click());
  await page.waitForSelector('.songrow[data-song="twinkle"]');
  expect((await text('.songrow[data-song="twinkle"] .sr-mark')) === 'フルコンボ', '一覧に印が無い');
}, 120);

await scenario('太鼓ビート：キー・面・ふち・2 本指が、正しい面になる。ちがう面は Miss', async () => {
  await openDrum(drumStore({ rate: 1 }));
  for (const [key, kind] of [['f', 'don'], ['d', 'ka'], ['j', 'don'], ['k', 'ka']]) await drumTry(key, kind, () => page.keyboard.press(key));
  const box = await page.$eval('.drum-pad', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  for (const [name, kind, x] of [['画面の面', 'don', box.x + box.w / 2], ['画面のふち', 'ka', box.x + 10]]) await drumTry(name, kind, () => page.mouse.click(x, box.y + box.h / 2));
  // 大きい音を、2 本の指で同時に
  await drumNext('don', true);
  const both = await page.evaluate(() => {
    const r = document.querySelector('.dp-face').getBoundingClientRect();
    for (const k of [0.35, 0.65]) document.querySelector('.dp-face').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: r.left + r.width * k, clientY: r.top + r.height / 2, pointerId: k * 100, pointerType: 'touch' }));
    return window.__drum.game.score().both;
  });
  expect(both === 1, '2 本指の同時が数えられない');
  const i = await drumNext('don');
  await page.keyboard.press('d');
  const g = await drumGrade(i);
  expect(g.grade === 'miss' && g.given === 'ka', `ちがう面が Miss にならない ${JSON.stringify(g)}`);
});

/** となりと離れた次の音を、off 秒ずらして叩く（other ならちがう面で。off が null なら叩かない）→ そのときの見せ方 */
const drumShown = (off, other = false) => page.evaluate((late, wrong) => new Promise((resolve, reject) => {
  const { game, now, press, shown } = window.__drum;
  const until = performance.now() + 20000;
  let mine = null;
  const id = setInterval(() => {
    if (performance.now() > until || document.body.dataset.phase !== 'run') { clearInterval(id); return reject(new Error('離れた音が来ない')); }
    const t = now();
    const list = game.singles;
    mine ??= list.find((n, i) => n.t > t + 0.3 && n.t - (list[i - 1]?.t ?? -9) > 0.5 && (list[i + 1]?.t ?? Infinity) - n.t > 0.5);
    for (const n of list) if (n !== mine && !n.judged && n.t <= t) press(n.item.kind);
    if (!mine) return;
    if (!mine.judged && late != null && t >= mine.t + late) press((mine.item.kind === 'don') !== wrong ? 'don' : 'ka');
    if (!mine.judged) return;
    clearInterval(id);
    const { type, timing, side, tapped } = shown();
    resolve({ type, timing, side, tapped });
  }, 3);
}), off, other);

await scenario('太鼓ビート：ぴったり・早め・ちがう面・叩かない、で見せ方が替わる（流れる丸と楽譜）', async () => {
  for (const view of ['lane', 'score']) {
    await openDrum(drumStore({ view, rate: 0.6 }));
    for (const [name, off, other, ok] of [
      ['ぴったり', 0, false, (l) => l.type === 'perfect' && !l.timing],
      ['早め', -0.085, false, (l) => l.type === 'great' && l.timing === '早め' && l.side === 'early'],
      ['ちがう面', 0, true, (l) => l.type === 'wrong'],
      ['叩かない', null, false, (l) => l.type === 'miss' && !l.tapped],
    ]) {
      // 混んでいて叩くのが遅れたときだけ、次の音でもう一度
      let look;
      for (let k = 0; k < 4 && !(look && ok(look)); k++) look = await drumShown(off, other);
      expect(ok(look), `${view} の${name}が ${JSON.stringify(look)}`);
      if (view === 'score') expect((await count(`.ds-note.judged.g-${look.type}`)) > 0, `楽譜の${name}の色が付かない`);
    }
    if (view === 'score') expect((await count('.g-wrong .ds-x')) > 0 && (await count('.g-miss .ds-x')) > 0, '楽譜に × が残らない');
    await page.keyboard.press('Escape');
  }
}, 120);

await scenario('太鼓ビート：何も叩かないと「もう一回！」。できなかったリズムのカードへ行って、結果に戻れる', async () => {
  await openDrum(drumStore());
  expect(await drumDone(80000), '曲が終わらない');
  expect(((await text('.result h2')) ?? '').includes('もう一回！'), `見出し ${await text('.result h2')}`);
  expect((await text('.tile.wide .tile-v')) === '0', '叩いていないのに点がある');
  expect(!Object.keys((await drumSaved()).records).some((k) => k.startsWith('drum')), '0 点の回が記録に残る');
  await page.click('.review-start');
  await page.waitForSelector('.rc-stage svg');
  await page.keyboard.press('Escape');
  expect(await waitFor(async () => !!(await page.$('.review-start')) && ((await text('.result h2')) ?? '').includes('もう一回！'), 5000), '結果に戻れない');
}, 120);

await scenario('太鼓ビート：曲をさがして選ぶ。お気に入りが残り、試し聞きは閉じると止まる', async () => {
  await openDrum(drumStore(), false);
  await page.click('.songpick-open');
  await page.waitForSelector('.songpick .songrow');
  expect((await count('.songrow')) > 200, '曲が 200 曲より少ない');
  await page.type('.sp-search', 'さくら');
  expect(await waitFor(async () => { const n = await count('.songrow'); return n > 0 && n < 20; }, 4000), `「さくら」で ${await count('.songrow')} 曲`);
  const { id, title } = await page.$eval('.songrow', (e) => ({ id: e.dataset.song, title: e.querySelector('b').textContent }));
  expect(title.includes('さくら'), `はじめの曲 ${title}`);
  await page.click(`.songrow[data-song="${id}"] .sr-fav`);
  // 鳴らし始めた音を数える
  await page.evaluate(() => {
    window.__sounds = 0;
    for (const C of [AudioScheduledSourceNode, AudioBufferSourceNode]) {
      if (!Object.hasOwn(C.prototype, 'start')) continue;
      const own = C.prototype.start;
      C.prototype.start = function (...a) { window.__sounds++; return own.apply(this, a); };
    }
  });
  const sounds = () => page.evaluate(() => window.__sounds);
  await page.click(`.songrow[data-song="${id}"] .sr-play`);
  expect(await waitFor(async () => (await count('.sr-play.on')) === 1 && (await sounds()) > 0, 4000), '試し聞きが始まらない');
  await page.click('.songpick-close');
  await page.waitForSelector('.songpick', { hidden: true });
  const at = await sounds();
  await sleep(900);
  expect((await sounds()) === at, '閉じても試し聞きが続く');
  // 読み込み直しても、お気に入りが残る
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.songpick-open');
  await page.click('.songpick-open');
  await page.waitForSelector('.songpick .songrow');
  await page.click('.sp-chip[data-shelf="fav"]');
  expect((await count('.songrow')) === 1 && (await text('.songrow b')) === title, 'お気に入りが残っていない');
  await page.click('.songrow .sr-pick');
  await page.waitForSelector('.songpick', { hidden: true });
  expect((await text('.song-title')) === title, '選んだ曲にならない');
  await runDrum();
  expect((await text('.drum-title')) === title, `ちがう曲が始まる ${await text('.drum-title')}`);
  await page.keyboard.press('Escape');
});

await scenario('太鼓ビート：途中で難しさと速さを変えても、見えている音は変わらず、最後まで遊べて、自己ベストには入らない', async () => {
  await openDrum(drumStore({ rate: 1 }));
  await drumBot();
  await page.waitForFunction(() => window.__drum.game.score().judged >= 4, { timeout: 20000 });
  const [before, after, total] = await page.evaluate(() => {
    const { game, seen } = window.__drum;
    const until = seen();
    const list = () => [...game.singles.filter((n) => !n.judged), ...game.rolls].map((n) => n.item).filter((n) => n.s < until).map((n) => `${n.s.toFixed(3)} ${n.kind}`).join('、');
    const a = list();
    const n = game.singles.length;
    document.querySelectorAll('[data-tool="level"] .dial-btn')[1].click();
    document.querySelectorAll('[data-tool="level"] .dial-btn')[1].click();
    return [a, list(), [n, game.singles.length]];
  });
  expect(before && before === after, `見えている音が変わった\n${before}\n${after}`);
  expect(total[1] > total[0], `先の音が増えない ${total}`);
  await page.evaluate(() => document.querySelectorAll('[data-tool="rate"] .dial-btn')[1].click());
  expect(await drumDone(80000), '最後まで終わらない');
  expect(((await text('.result-foot')) ?? '').includes('自己ベストには入りません'), '途中で変えた知らせが無い');
  const db = await drumSaved();
  expect(!Object.keys(db.records).some((k) => k.startsWith('drum')), `自己ベストに入った ${JSON.stringify(db.records)}`);
  expect(db.gen.drum.level === 'hard' && db.mode.drum.rate === 1.2, '変えた設定が次に残らない');
}, 120);

const drumPaused = () => page.evaluate(() => window.__drum.paused() && !document.querySelector('.drum-pause').hidden);
const drumGoing = () => page.evaluate(() => !window.__drum.paused() && document.querySelector('.drum-pause').hidden && !document.querySelector('.drum-pad').inert);
const pauseClick = (label) => page.evaluate((t) => [...document.querySelectorAll('.drum-pause .row .btn')].find((b) => b.textContent.startsWith(t)).click(), label);

for (const [view, how] of [['lane', '流れる丸'], ['score', '楽譜']]) {
  await scenario(`太鼓ビート（一時停止）：${how}で、止めて 3 秒待って続けても、最後までフルコンボで自己ベストに入る`, async () => {
    await openDrum(drumStore({ view }));
    await page.evaluate(() => {
      window.__sounds = 0;
      for (const C of [AudioScheduledSourceNode, AudioBufferSourceNode]) {
        if (!Object.hasOwn(C.prototype, 'start')) continue;
        const own = C.prototype.start;
        C.prototype.start = function (...a) { window.__sounds++; return own.apply(this, a); };
      }
    });
    await drumBot();
    await page.waitForFunction(() => window.__drum.game.score().judged >= 9, { timeout: 30000 });
    const state = () => page.evaluate(() => ({ sounds: window.__sounds, at: window.__drum.heard(), score: JSON.stringify(window.__drum.game.score()) }));
    await page.keyboard.press('Escape');
    expect(await drumPaused(), 'Esc で止まらない');
    expect(await page.evaluate(() => document.activeElement.textContent.startsWith('つづける')), '「つづける」が選ばれていない');
    const a = await state();
    expect(a.sounds > 10, `音を数えられていない ${a.sounds}`);
    for (const k of ['f', 'd', 'j', 'k']) await page.keyboard.press(k);
    await page.evaluate(() => {
      for (const kind of ['don', 'ka']) window.__drum.press(kind);
      const r = document.querySelector('.dp-face').getBoundingClientRect();
      document.querySelector('.dp-face').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 1, pointerType: 'touch' }));
    });
    await sleep(3000);
    const b = await state();
    expect(JSON.stringify(a) === JSON.stringify(b), `止まっているあいだに何か起きた\n${JSON.stringify(a)}\n${JSON.stringify(b)}`);
    if (view === 'lane') await pauseClick('つづける');
    else await page.keyboard.press('Enter');
    expect(await waitFor(drumGoing, 3000), '続かない');
    const plan = await page.evaluate(() => window.__drum.plan());
    expect(plan.beats.map((x) => x.left).join('') === '4321' && plan.end <= a.at && a.at - plan.from < 1.3 * (plan.end - plan.from), `数え ${JSON.stringify(plan)} 止めたところ ${a.at}`);
    // 数えのあいだに止めても、同じ数えのはじめから
    await page.waitForFunction((s) => window.__drum.heard() > s, {}, plan.beats[1].s);
    if (view === 'score') expect(['3', '2', '1'].includes(await text('.ds-count')), `楽譜に数字が無い ${await text('.ds-count')}`);
    await page.keyboard.press('p');
    expect(await drumPaused(), 'P で止まらない');
    expect((await state()).score === a.score, '数えのあいだに点や Miss が付いた');
    await page.keyboard.press('p');
    expect(await waitFor(drumGoing, 3000), 'P で続かない');
    expect(JSON.stringify(await page.evaluate(() => window.__drum.plan())) === JSON.stringify(plan), '数えのはじめに戻らない');
    expect(await drumDone(80000), '曲が終わらない');
    expect(((await text('.result h2')) ?? '').includes('フルコンボ'), `見出し ${await text('.result h2')} ${await text('.tiles')}`);
    expect((await drumSaved()).records['drum|twinkle|easy|1.2'] > 10000, '自己ベストに入らない');
  }, 120);
}

await scenario('太鼓ビート（一時停止）：ボタン・札の 3 つのボタン・Space。画面を離れると自動で止まる', async () => {
  await openDrum(drumStore({ rate: 1 }));
  await page.click('.pausebtn');
  expect(await drumPaused(), 'ボタンで止まらない');
  expect((await text('.drum-pause .pause-song')) === (await text('.drum-title')), '札に曲名が無い');
  // 札の中の速さは、いまの帯と同じもの
  await page.$eval('.drum-pause [data-tool="rate"] .dial-btn', (e) => e.click());
  expect((await text('.drum-pause [data-tool="rate"] b')) === '0.8倍' && (await toolText('rate')) === '0.8倍', '札で速さが変わらない');
  await page.$eval('.drum-pause [data-tool="rate"] .dial-btn:last-child', (e) => e.click());
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Space');
  expect(await waitFor(drumGoing, 3000), 'Space で続かない');
  // 画面を離れる
  await drumNext('don');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(await drumPaused(), '離れても止まらない');
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await sleep(300);
  expect((await drumPaused()) && (await page.evaluate(() => document.body.dataset.phase)) === 'run', '戻ったときに札が出ていない');
  // はじめから
  await page.evaluate(() => { window.__old = window.__drum.game; });
  await pauseClick('はじめから');
  await page.waitForFunction(() => window.__drum.game !== window.__old && document.body.dataset.phase === 'run');
  expect((await drumGoing()) && (await page.evaluate(() => window.__drum.game.score().judged)) === 0, 'はじめからにならない');
  await drumNext('don');
  await page.keyboard.press('f');
  await page.keyboard.press('Escape');
  await pauseClick('やめる');
  expect(await drumDone(3000), 'やめても結果にならない');
  expect((await text('.result h2')) === '途中までの結果', `見出し ${await text('.result h2')}`);
});

await scenario('太鼓ビート（一時停止）：どの画面の大きさでも、ボタンと札が収まり、帯の中で重ならない', async () => {
  const bad = [];
  try {
    for (const [name, width, height] of [...SIZES, ['小さいスマホ', 360, 640]]) {
      await page.setViewport({ width, height, deviceScaleFactor: 1 });
      await openDrum(drumStore());
      await page.keyboard.press('Escape');
      expect(await drumPaused(), `${name}：止まらない`);
      bad.push(...await page.evaluate((who) => {
        const box = (e) => e.getBoundingClientRect();
        const seen = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length);
        const out = seen('.runbar button, .drum-pause .card, .drum-pause button').filter((e) => { const r = box(e); return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight; }).map((e) => `${who}：はみ出し ${e.className}`);
        const p = box(document.querySelector('.pausebtn'));
        if (p.width < 42 || p.height < 42) out.push(`${who}：ボタンが小さい ${p.width}×${p.height}`);
        for (const e of seen('.runbar > :not(.pausebtn), .runbar .run-tools > *')) {
          const r = box(e);
          if (e.matches('.run-tools')) continue;
          if (r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top) out.push(`${who}：重なり ${e.className}`);
        }
        return out;
      }, name));
    }
    expect(!bad.length, bad.join('\n'));
  } finally {
    await page.setViewport({ width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false });
  }
});

await scenario('太鼓ビート（楽譜）：段が送られ、弾いている段は書き換わらず、判定の色が付く', async () => {
  await page.setViewport({ width: 390, height: 760, deviceScaleFactor: 1 });
  try {
    await openDrum(drumStore({ view: 'score', song: 'korobeiniki', level: 'normal' }));
    await page.waitForSelector('.ds-slot.now .ds-row:not(.wait) svg');
    await drumBot();
    // 弾いている段の形（音符の線）と、次の段が見えているかを、ずっと見ておく
    await page.evaluate(() => {
      const w = window.__rows = { shape: {}, changed: [], alone: [], order: [] };
      let since = 0;
      const id = setInterval(() => {
        if (document.body.dataset.phase !== 'run') return clearInterval(id);
        const row = document.querySelector('.ds-slot.now .ds-row:not(.wait)');
        if (!row) return;
        const r = Number(row.dataset.row);
        const shape = [...row.querySelectorAll('path')].map((p) => p.getAttribute('d')).join('') + row.getBoundingClientRect().top;
        if (w.order.at(-1) !== r) { w.order.push(r); since = performance.now(); }
        if ((w.shape[r] ??= shape) !== shape) w.changed.push(r);
        if (!document.querySelector(`.ds-row:not(.wait)[data-row="${r + 1}"]`) && performance.now() - since > 500) w.alone.push(r);
        const colored = [...row.querySelectorAll('.ds-note.judged')].length;
        w.colored = Math.max(w.colored ?? 0, colored);
      }, 40);
    });
    expect(await drumDone(100000), '曲が終わらない');
    const w = await page.evaluate(() => window.__rows);
    const last = w.order.at(-1);
    expect(last > 5 && w.order.every((r, i) => r === i), `段の順 ${w.order}`);
    expect(!w.changed.length, `弾いている段が書き換わった ${[...new Set(w.changed)]}`);
    expect(w.alone.every((r) => r === last), `次の段が見えない ${[...new Set(w.alone)]}`);
    expect(w.colored >= 3, `判定の色が付かない ${w.colored}`);
    expect(((await text('.result h2')) ?? '').match(/フルコンボ|クリア/), `見出し ${await text('.result h2')}`);
    expect((await drumSaved()).records['drum|korobeiniki|normal|1.2'] > 0, '楽譜で遊んだ回が自己ベストに入らない');
  } finally {
    await page.setViewport({ width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false });
  }
}, 140);

await scenario('太鼓ビート（楽譜）：どの画面の形でも送らずに全部見え、遊びながら丸と替えられる', async () => {
  const bad = [];
  try {
    for (const [name, width, height] of SIZES) {
      await page.setViewport({ width, height, deviceScaleFactor: 1 });
      await openDrum(drumStore({ view: 'score', song: 'donau', level: 'hard' }));
      await page.waitForSelector('.ds-row:not(.wait) svg');
      const m = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect();
        const st = box(document.querySelector('.drum-stage'));
        const rows = [...document.querySelectorAll('.ds-row:not(.wait)')].map(box);
        return {
          tall: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth, rows: rows.length,
          out: rows.filter((r) => r.left < st.left || r.right > st.right || r.top < st.top || r.bottom > st.bottom).length,
          pad: innerHeight - box(document.querySelector('.drum-pad')).bottom,
        };
      });
      const want = name === 'スマホ縦' || name === 'スマホ横' ? [2, 2] : [3, 4];
      if (m.tall > 0 || m.wide > 0 || m.out || m.pad < 0 || m.rows < want[0] || m.rows > want[1]) bad.push(`${name} ${JSON.stringify(m)}`);
      if (name !== 'iPad 横') continue;
      await page.click('[data-tool="view"]');
      expect((await count('.drum-lane .dl-main')) === 1 && !(await page.$('.drum-score')), '丸に替わらない');
      await page.click('[data-tool="view"]');
      expect(await waitFor(async () => (await count('.ds-row:not(.wait)')) >= 3 && !(await page.$('.drum-lane')), 3000), '楽譜に戻らない');
      expect((await drumSaved()).mode.drum.view === 'score', '見せ方が残らない');
    }
    expect(!bad.length, bad.join('\n'));
  } finally {
    await page.setViewport({ width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false });
  }
});

await scenario('太鼓ビート（MIDI）：白鍵・黒鍵、打楽器のチャンネル、割り当てたパッドで叩ける', async () => {
  await open('#/settings', drumStore({ rate: 1 }, { global: { midi: true }, mode: { beatPads: { kick: '', snare: '', hat: 'cc:3:20', open: '' } } }));
  await page.evaluate(() => window.__midi.plug('テスト鍵盤'));
  await page.click('.midi-retry');
  await page.evaluate(() => { location.hash = '#/game/drum'; });
  await page.waitForSelector('.songpick-open');
  expect(((await text('.midi-launch .midi-tip')) ?? '').includes('白鍵 = ドン、黒鍵 = カッ'), '叩き方の説明が無い');
  await runDrum();
  for (const [name, kind, data] of [
    ['白鍵', 'don', [0x90, 60, 90]], ['黒鍵', 'ka', [0x90, 61, 90]], ['スネア', 'don', [0x99, 38, 90]], ['ハット', 'ka', [0x99, 42, 90]], ['割り当てたパッド', 'ka', [0xb2, 20, 127]],
  ]) {
    await drumTry(name, kind, () => page.evaluate((d) => window.__midi.access.inputs.get('in0').onmidimessage({ data: new Uint8Array(d) }), data));
  }
  const i = await drumNext('don');
  await page.evaluate(() => window.__midi.send(61));
  expect((await drumGrade(i)).grade === 'miss', '黒鍵でドンが当たってしまう');
});

/** 4 分音符を並べただけの MusicXML（4/4） */
const tinyXml = (title, steps) => `<?xml version="1.0"?><score-partwise><work><work-title>${title}</work-title></work><part-list><score-part id="P1"><part-name>笛</part-name></score-part></part-list><part id="P1">${
  Array.from({ length: Math.ceil(steps.length / 4) }, (_, m) => `<measure number="${m + 1}">${m ? '' : '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><sound tempo="120"/></direction>'}${
    steps.slice(m * 4, m * 4 + 4).map((s) => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>1</duration></note>`).join('')}</measure>`).join('')}</part></score-partwise>`;

await scenario('太鼓ビート：自分の MIDI と楽譜のファイルを読み込み、楽譜の見せ方で最後まで遊べる', async () => {
  await openDrum(drumStore({ view: 'score', rate: 1 }), false);
  const dir = mkdtempSync(join(tmpdir(), 'onpu-drum-'));
  try {
    const midi = join(dir, 'ためしのMIDI.mid');
    writeFileSync(midi, tinyMidi([60, 62, 64, 65, 67, 65, 64, 62, 60, 64, 67, 72]));
    await (await page.$('.song-own input[type=file]')).uploadFile(midi);
    expect(await waitFor(async () => (await text('.song-title')) === 'ためしのMIDI', 5000), `MIDI の曲にならない ${await text('.song-title')}`);
    const play = async (what) => {
      await runDrum();
      await page.waitForSelector('.ds-row:not(.wait) .ds-note');
      await drumBot();
      expect(await drumDone(30000), `${what} が終わらない`);
      expect(((await text('.result h2')) ?? '').includes('フルコンボ'), `${what} ${await text('.result h2')}`);
      await page.evaluate(() => [...document.querySelectorAll('.result-actions .btn')].find((b) => b.textContent === '設定を変える').click());
      await page.waitForSelector('.song-own input[type=file]');
    };
    await play('MIDI');
    // 楽譜は、画面に落として読み込む
    await page.evaluate((xml) => {
      const dt = new DataTransfer();
      dt.items.add(new File([xml], 'ファイルの名前.musicxml', { type: 'application/xml' }));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, tinyXml('ためしの楽譜', [...'CDEFGFEDCEGE']));
    expect(await waitFor(async () => (await text('.song-title')) === 'ためしの楽譜', 5000), `楽譜の曲にならない ${await text('.song-title')}`);
    await play('楽譜');
    const other = join(dir, 'もとのファイル.mscz');
    writeFileSync(other, 'PK');
    await (await page.$('.song-own input[type=file]')).uploadFile(other);
    expect(await waitFor(async () => (await page.$$eval('.toast', (es) => es.map((e) => e.textContent).join(' '))).includes('エクスポート'), 3000), '書き出し方の案内が出ない');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await scenario('太鼓ビート（バンドの音）：はじめの 1 回だけ楽器を読み込み、最後まで遊べる。次からは通信が無くても鳴る', async () => {
  const got = [];
  const watch = (r) => { if (/\/sounds\/.+\.mp3/.test(r.url())) got.push(r.url().split('/').at(-1)); };
  page.on('request', watch);
  try {
    await open('#/', base());
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => caches.delete('sounds-onpu-1')));
    await openDrum(drumStore(), false);
    expect((await page.$eval('[data-fk="tone"][data-oid="band"]', (e) => e.getAttribute('aria-checked'))) === 'true', 'はじめが「バンド」でない');
    expect(((await text('main')) ?? '').includes('2MB ほど'), '読み込む大きさの目安が無い');
    await runDrum();
    expect((await page.evaluate(() => window.__drum.tone)) === 'band', 'バンドの音にならない');
    expect(got.length >= 3 && got.length <= 7 && new Set(got).size === got.length, `読んだ楽器 ${got}`);
    await drumBot();
    expect(await drumDone(80000), '曲が終わらない');
    // 混んでいると、自動で叩く人が 1 音遅れることがある（上の楽譜の場面と同じ決まり。全部当たることは、はじめの場面で見ている）
    expect(((await text('.result h2')) ?? '').match(/フルコンボ|クリア/), `見出し ${await text('.result h2')}`);
    console.log(`    ${await text('.result h2')} ${await text('.tiles')}`);
    const box = await page.evaluate(async () => {
      const names = await caches.keys();
      const list = async (n) => (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname);
      return { sounds: await list('sounds-onpu-1'), app: (await Promise.all(names.filter((n) => n.startsWith('onpu-')).map(list))).flat() };
    });
    expect(box.sounds.length === got.length, `しまった楽器 ${box.sounds}`);
    expect(!box.app.some((x) => x.endsWith('.mp3')) && box.app.some((x) => x.endsWith('/sounds/index.json')), 'アプリの入れ物の中身がおかしい');
    // 2 回めは、通信なしで
    got.length = 0;
    await page.setOfflineMode(true);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('.songpick-open');
    await runDrum();
    expect((await page.evaluate(() => window.__drum.tone)) === 'band', '通信が無いとバンドの音にならない');
    expect(!got.length, `2 回めも読み込んだ ${got}`);
    await page.keyboard.press('Escape');
  } finally {
    page.off('request', watch);
    await page.setOfflineMode(false);
  }
}, 120);

await scenario('太鼓ビート（バンドの音）：楽器が読めない・遅い・通信の節約のときは、いままでの音で始まる', async () => {
  for (const how of ['失敗', '返事が無い', '節約']) {
    const ctx = await browser.createBrowserContext();
    try {
      const p = await ctx.newPage();
      const errs = [];
      let asked = 0;
      p.on('pageerror', (e) => errs.push(e.message));
      await p.setBypassServiceWorker(true);
      await p.setRequestInterception(true);
      p.on('request', (r) => {
        if (!r.url().endsWith('.mp3')) return r.continue();
        asked++;
        if (how === '失敗') r.abort();
      });
      await p.evaluateOnNewDocument((save) => {
        window.__ONPU_E2E__ = true;
        if (save) Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } });
      }, how === '節約');
      await p.goto(`${BASE}#/game/drum`, { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('.songpick-open');
      await sleep(300);
      const t = Date.now();
      await p.click('.actions.sticky .btn.primary');
      await p.waitForFunction(() => window.__drum?.game, { timeout: 12000 });
      const sec = (Date.now() - t) / 1000;
      expect((await p.evaluate(() => window.__drum.tone)) === 'piano', `${how}：ピアノの音にならない`);
      expect(how === '節約' ? !asked && sec < 3 : asked > 0 && sec < 8, `${how}：読もうとした数 ${asked}、始まるまで ${sec.toFixed(1)} 秒`);
      if (how === '返事が無い') expect(sec > 2.5, `待たずに始まる ${sec.toFixed(1)} 秒`);
      expect(!(await p.$('.toast.show, .notice')) && !errs.length, `${how}：エラーが出る ${errs}`);
    } finally {
      await ctx.close();
    }
  }
});

await scenario('太鼓ビート（バンドの音）：感じ 10 種の音を書き出すと、割れず、旋律が埋もれず、いままでと同じくらいの大きさ', async () => {
  await openDrum(drumStore(), false);
  const bad = [];
  for (const id of ['toysoldier', 'chairo', 'furusato', 'biwako', 'yuyake', 'muramatsuri', 'korobeiniki', 'morobito', 'cielito', 'donau-sazanami']) {
    const r = await page.evaluate((x) => window.__checkBand(x, 20), id);
    const line = `${r.feel} ${id}：最大 ${r.peak.toFixed(2)}、全体 ${r.all}dB、旋律 ${r.main}dB、伴奏 ${r.back}dB（旋律−伴奏 ${(r.main - r.back).toFixed(1)}）、いままで ${r.old}dB（差 ${(r.all - r.old).toFixed(1)}）`;
    console.log(`    ${line}`);
    if (!(r.peak <= 0.98 && r.all > -50 && r.main - r.back > -5 && Math.abs(r.all - r.old) <= 3)) bad.push(line);
  }
  expect(!bad.length, bad.join('\n'));
}, 480);

// ---- 太鼓ビート：全パートの曲 ----
for (const [view, how, song, n] of [['lane', '流れる丸', 'farandole', 4], ['score', '楽譜', 'toreador', 2]]) {
  await scenario(`太鼓ビート（全パート）：${how}で、途中で一時停止して続けても最後まで遊べ、前の記録と別に残る`, async () => {
    const store = drumStore({ view, song });
    store.records = { [`drum|${song}|easy|1.2`]: 999999, [`drumdone|${song}|easy`]: 2 };
    await openDrum(store, false);
    expect(((await text('.song-full')) ?? '').includes('もとの楽譜の全部のパートが入っています'), `印の説明が無い ${await text('.song-full')}`);
    expect(((await text('main')) ?? '').includes('まだ記録なし'), '前の短い形の自己ベストが出ている');
    await runDrum();
    const r = await page.evaluate(() => ({ tone: window.__drum.tone, insts: new Set(window.__drum.tune.score.notes.map((x) => x.inst)).size, bytes: window.__cutBytes() }));
    expect(r.tone === 'band' && r.insts === n && r.bytes > 1e5 && r.bytes <= 60e6, `全パートで鳴っていない ${JSON.stringify(r)}`);
    await drumBot();
    await page.waitForFunction(() => window.__drum.game.score().judged >= 12, { timeout: 30000 });
    await page.keyboard.press('Escape');
    expect(await drumPaused(), 'Esc で止まらない');
    const at = await page.evaluate(() => window.__drum.heard());
    await sleep(1500);
    expect((await page.evaluate(() => window.__drum.heard())) === at, '止まっているあいだに曲が進む');
    await page.keyboard.press('Enter');
    expect(await waitFor(drumGoing, 3000), '続かない');
    const plan = await page.evaluate(() => window.__drum.plan());
    expect(plan.from < at && plan.end <= at + 1e-6, `数え ${JSON.stringify(plan)} 止めたところ ${at}`);
    expect(await drumDone(90000), '曲が終わらない');
    expect(((await text('.result h2')) ?? '').match(/フルコンボ|クリア/), `見出し ${await text('.result h2')} ${await text('.tiles')}`);
    const { records } = await drumSaved();
    expect(records[`drum|${song}+full|easy|1.2`] > 0 && records[`drum|${song}|easy|1.2`] === 999999 && records[`drumdone|${song}+full|easy`] >= 1, `記録 ${JSON.stringify(records)}`);
  }, 150);
}

await scenario('太鼓ビート（全パート）：曲のデータが読めないときは、知らせて一覧に戻り、ほかの曲で遊べる。試し聞きでも知らせる', async () => {
  const ctx = await browser.createBrowserContext();
  try {
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.setBypassServiceWorker(true);
    await p.setRequestInterception(true);
    p.on('request', (r) => (r.url().includes('/scores/') ? r.abort() : r.continue()));
    await p.evaluateOnNewDocument((k, v) => { window.__ONPU_E2E__ = true; if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, KEY, JSON.stringify(drumStore({ song: 'unmei' })));
    await p.goto(`${BASE}#/game/drum`, { waitUntil: 'load' });
    await p.waitForSelector('.songpick-open');
    expect((await p.$eval('.song-stars', (e) => e.textContent)).startsWith('★'), '読まなくても出るはずの★が無い');
    await p.click('.actions.sticky .btn.primary');
    await p.waitForSelector('.songpick .songrow', { timeout: 10000 });
    await p.waitForSelector('.toast.show', { timeout: 3000 });
    expect((await p.$eval('.toast.show', (e) => e.textContent)).includes('まだこの端末に入っていません'), '知らせが無い');
    await p.$eval('.songrow[data-song="carmen"] .sr-play', (e) => e.click());
    await p.waitForFunction(() => document.querySelector('.songrow[data-song="carmen"] .sr-play').textContent === '▶', { timeout: 8000 });
    await p.$eval('.songrow[data-song="twinkle"] .sr-pick', (e) => e.click());
    await p.waitForSelector('.songpick', { hidden: true });
    await p.click('.actions.sticky .btn.primary');
    await p.waitForFunction(() => window.__drum?.game, { timeout: 12000 });
    expect((await p.evaluate(() => window.__drum.tune.id)) === 'twinkle' && !errs.length, `ほかの曲で始まらない ${errs}`);
  } finally {
    await ctx.close();
  }
});

await scenario('太鼓ビート（全パート）：曲ぜんたいを書き出すと、ほかの曲と同じ大きさで、割れず、旋律が埋もれない', async () => {
  await openDrum(drumStore(), false);
  const bad = [];
  for (const id of ['farandole', 'unmei', 'elise']) {
    const r = await page.evaluate((x) => window.__measure(x), id);
    const line = `${id}：全体 ${r.all}dB（中央の値 −21 から）、旋律−伴奏 ${(r.main - r.back).toFixed(1)}、最大 ${r.peak.toFixed(2)}、無音 ${r.quiet.length}`;
    console.log(`    ${line}`);
    if (!(Math.abs(r.all + 21) <= 2 && r.main - r.back >= -3 && r.peak <= 0.98 && !r.quiet.length)) bad.push(line);
  }
  expect(!bad.length, bad.join('\n'));
}, 240);

// ---- 太鼓ビート：音源の曲 ----
/** 書き出した 16 ビットの波形（base64）→ WAV のファイルの中身 */
const wavOf = (pcm, rate = 44100) => {
  const raw = Buffer.from(pcm, 'base64');
  const x = Float32Array.from({ length: raw.length / 2 }, (_, i) => raw.readInt16LE(2 * i) / 32768);
  return wav(x, rate);
};
const pickFile = async (p, path) => (await p.$('.song-own input[type=file]')).uploadFile(path);
const toastText = () => page.$$eval('.toast.show', (es) => es.map((e) => e.textContent).join(' '));
const leftResult = async (label) => {
  await page.evaluate((t) => [...document.querySelectorAll('.result-actions .btn')].find((b) => b.textContent === t).click(), label);
  await page.waitForSelector('.songpick-open');
};
async function inTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'onpu-audio-'));
  try {
    await fn((name, bytes) => { const path = join(dir, name); writeFileSync(path, bytes); return path; });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

await scenario('太鼓ビート（音源）：書き出した曲の WAV を読み込むと拍が合い、丸と楽譜で最後まで遊べる。通信はせず、開き直しても残り、消せる', async () => {
  await inTemp(async (put) => {
    await openDrum(drumStore({ rate: 0.8, tone: 'piano' }), false);
    const truth = await page.evaluate(() => window.__renderSong('furudokei', 32));
    const path = put('ためしの音源.wav', wavOf(truth.pcm));
    await sleep(3000); // アカウントの部品が動き出すまで
    const sent = [];
    // ブラウザが自分で読み直すアプリの絵（favicon）のほかは、1 つも無いこと
    const watch = (r) => { if (!/^(data|blob):/.test(r.url()) && !(r.method() === 'GET' && r.url() === `${BASE}favicon-32.png`)) sent.push(`${r.method()} ${r.url()}`); };
    page.on('request', watch);
    await pickFile(page, path);
    expect(await waitFor(async () => (await text('.song-title')) === 'ためしの音源', 60000), `曲にならない ${await text('.song-title')}`);
    expect((await toastText()).includes('拍を直す'), `知らせ ${await toastText()}`);
    expect(!(await page.$('[data-fk="rate"]')) && !(await page.$('[data-fk="tone"]')) && !(await page.$('[data-fk="span"]')) && !!(await page.$('[data-fk="music"]')), '音源の曲に、使えない項目が出る');
    expect(((await text('.song-card')) ?? '').includes('どこにも送りません'), '送らないことが書いていない');
    const play = async (what) => {
      await runDrum();
      const got = await page.evaluate(() => { const { tone, tune, chart } = window.__drum; return { tone, rate: !!document.querySelector('[data-tool="rate"]'), at: tune.audio.at, beats: chart.beats, n: chart.notes.length }; });
      expect(got.tone === 'audio' && !got.rate && got.n > 15, `${what}：音源の曲で始まらない ${JSON.stringify(got)}`);
      const off = truth.beats.slice(2, -2).map((t) => Math.min(...got.beats.map((s) => Math.abs(s + got.at - t)))).sort((a, b) => a - b);
      expect(off[off.length >> 1] < 0.015, `${what}：拍のずれ ${off[off.length >> 1]}`);
      await drumBot();
      if (what === '丸') {
        // 一時停止しても、止めたところの 1 小節前から続く
        await page.waitForFunction(() => window.__drum.heard() > 6);
        await page.keyboard.press('Escape');
        expect(await drumPaused(), '止まらない');
        expect(!(await page.$('.drum-pause [data-tool="rate"]')), '札に速さが出る');
        const at = await page.evaluate(() => window.__drum.heard());
        await sleep(500);
        await page.keyboard.press('Escape');
        expect(await waitFor(drumGoing, 3000), '続かない');
        const plan = await page.evaluate(() => window.__drum.plan());
        expect(plan.from < at && at - plan.from < 5.5, `続けるところ ${at} → ${plan.from}`);
      }
      expect(await drumDone(70000), `${what}：終わらない`);
      expect(((await text('.result h2')) ?? '').match(/フルコンボ|クリア/), `${what}：${await text('.result h2')} ${await text('.tiles')}`);
    };
    await play('丸');
    page.off('request', watch);
    expect(!sent.length, `通信した ${sent}`);
    const { records, mode } = await drumSaved();
    const key = `drum|${mode.drum.song}|easy|1`;
    expect(mode.drum.song.startsWith('au-') && records[key] > 0 && mode.drum.rate === 0.8, `記録 ${JSON.stringify(records)}`);
    // 開き直しても残っていて、楽譜でも遊べる
    await page.evaluate((k) => { const db = JSON.parse(localStorage.getItem(k)); db.mode.drum.view = 'score'; localStorage.setItem(k, JSON.stringify(db)); }, KEY);
    await page.goto(`${BASE}?again`, { waitUntil: 'load' });
    await page.goto(`${BASE}#/game/drum`, { waitUntil: 'load' });
    await page.waitForSelector('.songpick-open');
    expect((await text('.song-title')) === 'ためしの音源' && ((await text('.best')) ?? '').includes('点'), `開き直すと残っていない ${await text('.song-title')} ${await text('.best')}`);
    await play('楽譜');
    await leftResult('曲を選ぶ');
    // 消す：一覧から無くなり、開き直しても無い
    await page.waitForSelector(`.songrow[data-song="${mode.drum.song}"]`);
    await page.click(`.songrow[data-song="${mode.drum.song}"] .sr-play`);
    expect(await waitFor(async () => (await text(`.songrow[data-song="${mode.drum.song}"] .sr-play`)) === '■', 8000), '試し聞きが始まらない');
    await page.$eval('.songpick .linkbtn.danger', (e) => e.click());
    expect(await waitFor(async () => !(await page.$(`.songrow[data-song="${mode.drum.song}"]`)), 3000), '消えない');
    await page.goto(`${BASE}?gone`, { waitUntil: 'load' });
    await page.goto(`${BASE}#/game/drum`, { waitUntil: 'load' });
    await page.waitForSelector('.songpick-open');
    await page.click('.songpick-open');
    await page.waitForSelector('.songrow');
    expect(!(await page.$('.songrow[data-song^="au-"]')), '開き直すと戻っている');
  });
}, 240);

await scenario('太鼓ビート（音源）：長い曲は 1 番だけと全部。拍を直すと譜面が変わり、開き直しても残る', async () => {
  await inTemp(async (put) => {
    await openDrum(drumStore(), false);
    await pickFile(page, put('長い曲.wav', wav(popSong(130))));
    expect(await waitFor(async () => (await text('.song-title')) === '長い曲', 60000), '曲にならない');
    const len = async () => { const [m, s] = (await text('.song-facts > :nth-child(2)')).split(':').map(Number); return 60 * m + s; };
    expect((await page.$eval('[data-fk="span"][data-oid="one"]', (e) => e.getAttribute('aria-checked'))) === 'true', 'はじめが「1 番だけ」でない');
    const one = await len();
    await page.click('[data-fk="span"][data-oid="all"]');
    const all = await len();
    expect(one >= 60 && one <= 118 && all >= 124 && all <= 132, `長さ ${one}・${all}`);
    await page.click('[data-fk="span"][data-oid="one"]');
    const bpm = async () => Number((await text('.song-facts')).match(/♩ = (\d+)/)[1]);
    expect((await bpm()) === 120, `速さ ${await bpm()}`);
    // 拍を直す
    await page.click('.beatfix-open');
    await page.waitForFunction(() => window.__beatFix?.going());
    const grid = () => page.evaluate(() => window.__beatFix.grid());
    const g0 = await grid();
    const press = (name) => page.$eval(`[data-fix="${name}"]`, (e) => e.click());
    await press('double');
    expect(Math.round((await grid()).tempos[0][1]) === 240, '2 倍にならない');
    await press('half');
    await press('half');
    expect(Math.round((await grid()).tempos[0][1]) === 60, '半分にならない');
    await press('double');
    await press('early');
    await press('early');
    await press('late');
    expect(Math.abs((await grid()).at - g0.at + 0.01) < 1e-6, '10 ミリ秒ずれない');
    await press('shift');
    expect(Math.abs((await grid()).at - g0.at - 0.49) < 0.002, '頭がずれない');
    await press('three');
    expect((await grid()).bar === 3 && ((await text('.bf-facts')) ?? '').includes('3拍子'), '3 拍子にならない');
    await press('four');
    // 自分で叩く：曲の 1 秒ごと（半分の速さ）に 8 回
    await page.$eval('.bf-tap', (e) => e.click());
    await page.evaluate(() => new Promise((done) => {
      let next = Math.ceil(window.__beatFix.heard() / 2) * 2;
      let n = 0;
      const id = setInterval(() => {
        if (window.__beatFix.heard() < next) return;
        next++;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
        if (++n === 8) { clearInterval(id); done(); }
      }, 4);
    }));
    const tapped = await grid();
    expect(Math.abs(tapped.tempos[0][1] - 60) < 0.1, `叩いた速さ ${JSON.stringify(tapped)}`);
    await page.click('.bf-save');
    await page.waitForSelector('.songpick-open');
    expect((await bpm()) === 60, `直した速さにならない ${await bpm()}`);
    await sleep(500);
    await page.goto(`${BASE}?fixed`, { waitUntil: 'load' });
    await page.goto(`${BASE}#/game/drum`, { waitUntil: 'load' });
    await page.waitForSelector('.songpick-open');
    expect((await bpm()) === 60, `開き直すと戻る ${await bpm()}`);
    // 曲を鳴らさなくても始まる。やめると戻る
    await page.$eval('[data-fk="music"]', (e) => e.click());
    await runDrum();
    await page.waitForFunction(() => window.__drum.heard() > 1);
    await page.evaluate(() => [...document.querySelectorAll('.runbar .btn')].find((b) => b.textContent === 'やめる').click());
    expect(await waitFor(async () => !!(await page.$('.songpick-open, .result')), 3000), 'やめられない');
  });
}, 150);

await scenario('太鼓ビート（音源）：mp3 も開ける。壊れた・音の無い・短すぎる・大きすぎるファイルは、わけが出る。オトバトルでは読まない', async () => {
  await inTemp(async (put) => {
    await openDrum(drumStore(), false);
    for (const [name, bytes, want] of [
      ['こわれた.mp3', Buffer.from('これは音ではありません'.repeat(200)), '鍵がかかっていて'],
      ['からっぽ.m4a', Buffer.alloc(0), '開けませんでした'],
      ['無音.wav', wav(new Float32Array(22050 * 20)), '音が入っていない'],
      ['一秒.wav', wav(popSong(2).subarray(0, 22050)), '短すぎます'],
    ]) {
      await pickFile(page, put(name, bytes));
      expect(await waitFor(async () => (await toastText()).includes(want), 20000), `${name}：${await toastText()}`);
      expect(!(await page.$('.listen-card')) && (await text('.song-title')) === 'きらきら星', `${name}：画面が戻らない`);
    }
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(61 * 1024 * 1024)], '大きい.mp3', { type: 'audio/mpeg' }));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    expect(await waitFor(async () => (await toastText()).includes('60MB'), 10000), `大きい：${await toastText()}`);
    // 本物の mp3（このアプリの楽器の音）を、落として読み込む
    await page.evaluate(async () => {
      const bytes = await (await fetch('sounds/piano.mp3')).arrayBuffer();
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'ピアノの音.mp3', { type: 'audio/mpeg' }));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    expect(await waitFor(async () => (await text('.song-title')) === 'ピアノの音', 60000), `mp3 が開けない ${await toastText()}`);
    await open('#/game/battle?play=song', base());
    await (await page.waitForSelector('.song-tools input[type=file]')).uploadFile(put('曲.mp3', Buffer.from('ID3')));
    expect(await waitFor(async () => (await toastText()).includes('太鼓ビート'), 5000), `オトバトル：${await toastText()}`);
  });
}, 120);

await scenario('太鼓ビート（音源）：1 枚にまとめたオフライン版でも、通信なしで読み込んで遊べる', async () => {
  await inTemp(async (put) => {
    const path = put('手もとの曲.wav', wav(popSong(40)));
    const ctx = await browser.createBrowserContext();
    try {
      const p = await ctx.newPage();
      const errs = [];
      const others = [];
      p.on('pageerror', (e) => errs.push(e.message));
      await p.evaluateOnNewDocument(() => { window.__ONPU_E2E__ = true; });
      const file = pathToFileURL(join(outDir ?? join(import.meta.dirname, '../../dist'), 'offline.html')).href;
      p.on('request', (r) => { if (r.url() !== file && !/^(data|blob):/.test(r.url()) && !r.url().startsWith('https://')) others.push(r.url()); });
      await p.setOfflineMode(true);
      await p.goto(file, { waitUntil: 'load' });
      await p.click('a.gamecard[href="#/game/drum"]');
      await p.waitForSelector('.song-own input[type=file]', { timeout: 10000 });
      await pickFile(p, path);
      await p.waitForFunction(() => document.querySelector('.song-title')?.textContent === '手もとの曲', { timeout: 60000 });
      await p.click('.actions.sticky .btn.primary');
      await p.waitForFunction(() => window.__drum?.tone === 'audio' && window.__drum.heard() > 3, { timeout: 20000 });
      expect(Math.abs((await p.evaluate(() => window.__drum.chart.bpm)) - 120) < 0.2, '速さが合わない');
      expect(!others.length && !errs.length, `${others} ${errs}`);
    } finally {
      await ctx.close();
    }
  });
});

await scenario('太鼓ビート（音源）：曲集の 12 曲を書き出して聞き取ると、10 曲以上で拍が、8 曲以上で小節の頭が合う', async () => {
  await openDrum(drumStore(), false);
  const rows = [];
  for (const id of TWELVE) {
    const r = await page.evaluate(async (x) => {
      const { pcm, ...truth } = await window.__renderSong(x, 75);
      const raw = atob(pcm);
      const bytes = new Uint8Array(44 + raw.length);
      const v = new DataView(bytes.buffer);
      const word = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
      word(0, 'RIFF'); v.setUint32(4, 36 + raw.length, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, raw.length, true);
      for (let i = 0; i < raw.length; i++) bytes[44 + i] = raw.charCodeAt(i);
      const from = performance.now();
      const { grid } = await window.__listenFile(bytes.buffer);
      return { truth, grid, ms: performance.now() - from };
    }, id);
    rows.push(judge(r.truth, r.grid));
    console.log(`    ${rowText(rows.at(-1))}（${Math.round(r.ms)} ミリ秒）`);
  }
  const good = rows.filter((r) => r.beatOk);
  const heads = rows.filter((r) => r.barOk).length;
  const mids = good.map((r) => r.mid).sort((a, b) => a - b);
  console.log(`    拍が合った ${good.length} / 12、小節の頭が合った ${heads} / 12、ずれの中央値の中央値 ${mids[mids.length >> 1].toFixed(1)} ミリ秒`);
  expect(good.length >= 10 && heads >= 8, `拍 ${good.length}、小節の頭 ${heads}`);
  expect(good.every((r) => r.error < 0.1) && mids[mids.length >> 1] < 15, '速さか拍のずれが、目標より大きい');
}, 600);

await scenario('腕前：ホームに課題が 3 つ出て、終えると達成になり、レベル・カレンダー・バッジに出る', async () => {
  await open('#/', base({ stats: { read: { 'tenor:30:0': { n: 150, ok: 140, ms: 0, msN: 0, conf: {} } } } }));
  expect((await count('.today .quests li')) === 3, '課題が 3 つ出ない');
  expect((await count('.shortcuts .short')) === 3, 'オトバトルの近道が出ない');
  // この札は、アカウントの状態が分かったときに描き直される。押す瞬間に重なったら、新しいほうを押す
  expect(await waitFor(() => page.click('.today-lv').then(() => true, () => false), 3000), '腕前の札を押せない');
  expect(await waitFor(async () => !!(await page.$('.level-card')), 3000), '腕前の画面が開かない');
  expect(((await text('.level-card')) ?? '').includes('140'), '正解の数が合わない');
  expect((await count('.badges .bdg')) === 24 && (await count('.bdg.got')) >= 1, 'バッジが出ない');
  expect((await count('.cal-d')) === 35 && (await count('.cal-d.now')) === 1, 'カレンダーが出ない');
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(sw <= cw, `腕前が横にはみ出す（${sw} > ${cw}）`);
});

await scenario('スマホの幅で、どのゲームの設定の画面も横にはみ出さない', async () => {
  // 長い選択肢（加線1本まで（テノール A2–A4・アルト C3–C5）など）が出るように、音部記号を 2 つにしておく
  await open('#/', base({ gen: { reading: { clefs: ['tenor', 'alto'], range: 'ledger1', accidentals: 'both', answer: 'piano', weak: false } } }));
  for (const g of ['flash', 'quick', 'interval', 'chord', 'rhythm', 'battle', 'tap', 'pitch', 'drum']) {
    await page.evaluate((x) => { location.hash = x; }, `#/game/${g}`);
    await sleep(200);
    await page.waitForSelector('.actions.sticky .btn.primary');
    const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(sw <= cw, `${g} の設定が横にはみ出す（${sw} > ${cw}）`);
  }
});

await scenario('オトバトル（横向きのスマホ）：戦場と答えが左右に並び、描く大きさが見えている大きさと同じ', async () => {
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1 });
  try {
    await open('#/game/battle', base({
      gen: { reading: { clefs: ['tenor'], range: 'ledger1', accidentals: 'both', answer: 'name', weak: false } },
      mode: { battle: { field: 'around', course: 'set', length: 's3', speed: 'normal', look: 'always', flashMs: 900, pad: 'buttons', hint: false, colors: false, pitch: true } },
    }));
    await start();
    expect(await waitFor(async () => (await count('canvas.battle-canvas')) === 1, 5000), '戦場が出ない');
    await sleep(300);
    const m = await page.evaluate(() => {
      const c = document.querySelector('canvas.battle-canvas').getBoundingClientRect();
      const p = document.querySelector('.pad').getBoundingClientRect();
      const cv = document.querySelector('canvas.battle-canvas');
      return { cw: c.width, ch: c.height, iw: cv.width / Math.min(devicePixelRatio, 2), ih: cv.height / Math.min(devicePixelRatio, 2), padLeft: p.left, canvasRight: c.right, padBottom: p.bottom, vh: innerHeight, grid: document.querySelectorAll('.pad-grid12 .key').length };
    });
    expect(Math.abs(m.iw - m.cw) < 2 && Math.abs(m.ih - m.ch) < 2, `描く大きさがずれている ${JSON.stringify(m)}`);
    expect(m.padLeft >= m.canvasRight - 1, `答えが戦場の右にない ${JSON.stringify(m)}`);
    expect(m.padBottom <= m.vh + 1, '答えが画面からはみ出す');
    expect(m.grid === 12, '「ボタン」で 12 音のボタンにならない');
  } finally {
    await page.setViewport({ width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false });
  }
});

await scenario('オトバトル（iPad）：戦場が画面いっぱいに広がり、MIDI 鍵盤をつなぐとさらに縦に伸びる。負けると難しさを下げてすぐ遊べる', async () => {
  await page.setViewport({ width: 1180, height: 750, deviceScaleFactor: 1 });
  try {
    await open('#/game/battle', base({
      global: { naming: 'doremi', sound: false, keyHints: true, volume: 0.7, midi: true },
      gen: { reading: { clefs: ['tenor'], range: 'staff', accidentals: 'none', answer: 'name', weak: false } },
      mode: { battle: { field: 'fall', course: 'set', length: 's3', speed: 'expert', pad: 'keys' } },
    }));
    await start();
    expect(await waitFor(async () => (await count('canvas.battle-canvas')) === 1, 5000), '戦場が出ない');
    await sleep(300);
    const size = () => page.evaluate(() => {
      const c = document.querySelector('canvas.battle-canvas').getBoundingClientRect();
      const p = document.querySelector('.pad .piano').getBoundingClientRect();
      return { w: c.width, h: c.height, pad: p.height, bottom: p.bottom };
    });
    const a = await size();
    expect(a.w > 1100 && a.h > 480 && a.bottom <= 750, `戦場が狭い ${JSON.stringify(a)}`);
    await page.evaluate(() => window.__midi.plug('テスト鍵盤'));
    expect(await waitFor(async () => (await size()).pad < 80, 2000), 'MIDI をつないでも画面の鍵盤が細くならない');
    const c = await size();
    expect(c.h > a.h + 40 && c.bottom <= 750, `戦場が伸びない ${JSON.stringify(c)}`);
    expect(await waitFor(async () => !!(await page.$('.result')), 45000), '達人で何もしないのに負けない');
    await page.evaluate(() => [...document.querySelectorAll('.result-actions .btn')].find((x) => x.textContent.includes('むずかしい')).click());
    expect(await waitFor(async () => (await count('canvas.battle-canvas')) === 1, 5000), '難しさを下げて始まらない');
    await sleep(400);
    expect((await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).mode.battle.speed, KEY)) === 'fast', '難しさが残らない');
  } finally {
    await page.setViewport({ width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false });
  }
});

await scenario('横向きのスマホ：五線の右に答えがあり（横に流れる 2 つは、譜面が横幅いっぱいで答えは下）、1 画面に収まる', async () => {
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1 });
  try {
    for (const [hash, answer] of [['quick', '.pad'], ['flash', '.pad'], ['rhythm', '.pad'], ['tap', '.beat-live'], ['interval', '.pad'], ['chord', '.pad']]) {
      await open(`#/game/${hash}`, base({ mode: { flash: { style: 'free', display: 'stay', count: 4, ms: 150, startLevel: '0', flashSound: false } } }));
      await start();
      expect(await waitFor(async () => !!(await page.$(`main ${answer}`)) && !(await page.$('.below.waiting')), 8000), `${hash}：答えるところが出ない`);
      const m = await page.evaluate((sel) => {
        const s = document.querySelector('.stage').getBoundingClientRect();
        const p = document.querySelector(`main ${sel}`).getBoundingClientRect();
        return { stageRight: s.right, stageWide: s.width / innerWidth, stageBottom: s.bottom, top: p.top, left: p.left, right: p.right, bottom: p.bottom, w: innerWidth, h: innerHeight };
      }, answer);
      if (hash === 'rhythm' || hash === 'tap') expect(m.stageWide > 0.9 && m.top >= m.stageBottom - 1, `${hash}：譜面が横幅いっぱいで、答えがその下、になっていない ${JSON.stringify(m)}`);
      else expect(m.left >= m.stageRight - 1, `${hash}：答えが五線の右にない ${JSON.stringify(m)}`);
      expect(m.right <= m.w + 1, `${hash}：答えが画面の右にはみ出す ${JSON.stringify(m)}`);
      expect(m.bottom <= m.h + 1, `${hash}：答えが画面の下にはみ出す ${JSON.stringify(m)}`);
    }
  } finally {
    await page.setViewport({ width: 400, height: 860, deviceScaleFactor: 1, hasTouch: false });
  }
});

// ------------------------------------------------------------
await browser.close();
await server.close();
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed} / ${results.length} 通過`);
process.exit(failed ? 1 : 0);
