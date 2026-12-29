// ブラウザの確認を、分けて同時に流す（npm run e2e:all）。1 回だけビルドして、みんなで使う
//   smoke を 7 つに分けたもの・account・mic の 9 本。出力は終わった順に、まとめて出す
import { build } from 'vite';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = mkdtempSync(join(tmpdir(), 'onpu-e2e-'));
await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
await build({ mode: 'offline', logLevel: 'error', build: { outDir } }); // 1 枚にまとめたオフライン版を足す
const jobs = [
  ...[1, 2, 3, 4, 5, 6, 7].map((i) => ({ name: `smoke ${i}/7`, file: 'smoke.mjs', env: { E2E_PART: `${i}/7` } })),
  { name: 'account', file: 'account.mjs' },
  { name: 'mic', file: 'mic.mjs' },
];
const t0 = Date.now();
const run = (job, i) => new Promise((done) => {
  let out = '';
  const p = spawn(process.execPath, [join(import.meta.dirname, job.file)], { env: { ...process.env, ...job.env, E2E_DIST: outDir, E2E_PORT: String(5331 + i) } });
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => {
    console.log(`\n=== ${job.name}（${Math.round((Date.now() - t0) / 1000)}秒）${code ? ' 失敗' : ''}\n${out.trim()}`);
    done(code);
  });
});
const codes = await Promise.all(jobs.map(run));
rmSync(outDir, { recursive: true, force: true });
process.exit(codes.some(Boolean) ? 1 : 0);
