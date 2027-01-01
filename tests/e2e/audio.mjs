// 通しテスト（smoke.mjs）のうち、音源の曲の場面だけを流す：node --test tests/e2e/audio.mjs
//   node --test --test-name-pattern=12 tests/e2e/audio.mjs   その中の 1 つだけ（名前にその字が入るもの）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

for (const [i, only] of ['最後まで遊べる。通信はせず', '長い曲は 1 番だけ', 'mp3 も開ける', '通信なしで読み込んで', '12 曲を書き出して'].entries()) {
  test(only, { timeout: 900000 }, async (t) => {
    let out = '';
    const code = await new Promise((done) => {
      const p = spawn(process.execPath, [join(import.meta.dirname, 'smoke.mjs')], { env: { ...process.env, E2E_ONLY: only, E2E_PORT: String(5340 + i) } });
      for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
      p.on('close', done);
    });
    t.diagnostic(out);
    assert.equal(code, 0);
  });
}
