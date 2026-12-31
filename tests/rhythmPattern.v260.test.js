// 段 1〜4 は、2.6.0（c7d4a27）と同じ種で同じ問題を出す（配った「同じ問題」のリンクと自己ベストのため）
// 下の固定値は 2.6.0 のプログラムで取ったもの。合わなくなったら、値ではなく生成器を直す
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rhythmPattern as g } from '../src/generators/rhythmPattern.js';
import { makeRng } from '../src/core/rng.js';

const SEEDS = [1, 777, 48213];
const weight = (k) => 1 + (k.charCodeAt(0) % 5) + k.length; // 「苦手を多めに」の重みの代わり

/** 長さの単位によらない書き方（1 拍 = 12 に揃える） */
function plain(q) {
  const unit = q.prompt.measures[0].reduce((t, n) => t + n.ticks, 0) / q.prompt.beats;
  return {
    key: q.key, cells: q.cells, beats: q.prompt.beats,
    measures: q.prompt.measures.map((m) => m.map((n) => [(n.ticks * 12) / unit, n.rest, n.cell, n.cellStart])),
    onsets: q.onsets.map((o) => [Math.round(o.beat * 12), o.measure, o.index, o.cell]),
  };
}
/** 目で読める形：小節ごとに「型:長さ」（r = 休符） */
const readable = (q) => plain(q).measures.map((m) => m.map(([t, rest, cell]) => `${cell}:${rest ? 'r' : ''}${t}`).join(' ')).join(' | ');

function digest(level, time, rests, weak) {
  const hash = createHash('sha256');
  for (const measures of ['1', '2', '4']) for (const seed of SEEDS) {
    const s = { level, time, measures, rests, weak };
    const rng = makeRng(seed);
    let prev = null;
    for (let i = 0; i < 40; i++) {
      prev = g.make(s, { rng, prev, weight: weak ? weight : undefined });
      hash.update(JSON.stringify(plain(prev)));
    }
    hash.update(g.signature(s));
  }
  return hash.digest('hex').slice(0, 16);
}

/** 段|拍子 → [休符あり, 休符なし, 休符あり・苦手を多めに]。それぞれ 1・2・4 小節 × 種 3 つ × 40 問と signature */
const FIXED = {
  '1|2': ['45e398bb847958ff', 'ede51737d69ee4ec', 'b7d4e67d6ee7b656'],
  '1|3': ['95d926e2024a3efe', 'e7b5f4e9fabedb9b', '4dbc72aeb07ec44b'],
  '1|4': ['45e4fd6611f78745', '76f4744e05f1e58f', '92f2d29914455c29'],
  '2|2': ['615463fe762e2dce', 'f3bfe5b814cef833', '17ce265a24982298'],
  '2|3': ['3f36f9e4079bc397', '004d73904157caaa', 'd36d2cf2230d5e8f'],
  '2|4': ['5963568cf9aa60ec', 'd92663bfc720e2b6', '03cb4ad043790465'],
  '3|2': ['e2b1b619a9e7c033', 'cbb9bde0f73a87b4', '71fa5c74570c5cae'],
  '3|3': ['4b364da4520c4bd0', 'ea5cff08c5cd4fbd', 'dc946e608de97a28'],
  '3|4': ['2d47f9f2a70dc04d', 'e23ed979658cf130', 'a306bc6935e8d352'],
  '4|2': ['cf4fb90eb8721171', '092f0532bee5629d', 'fd5c5666cd8ffb71'],
  '4|3': ['d02fabfce9bc2b37', 'afa76d5df62a39ba', '064c6da7124950f9'],
  '4|4': ['3ee540999ac26460', 'ef10c86451553f96', '6edf5837d8f493dd'],
};

/** 4/4・2 小節・休符あり・種 48213 の 1 問め（段 1〜4） */
const EXAMPLES = [
  'q:12 h:24 q:12 | q:12 h:24 qr:r12',
  'q:12 e2:6 e2:6 e2:6 e2:6 q:12 | e2:6 e2:6 re:r6 re:6 q:12 e2:6 e2:6',
  'h:24 qde:18 qde:6 | e2:6 e2:6 q:12 sync:6 sync:12 sync:6',
  'e2:6 e2:6 s4:3 s4:3 s4:3 s4:3 sync:6 sync:12 sync:6 | q:12 sse:3 sse:3 sse:6 sse:3 sse:3 sse:6 q:12',
];

test('段 1〜4 の 1 問めが 2.6.0 と同じ（読める形）', () => {
  EXAMPLES.forEach((want, i) => {
    const s = { level: String(i + 1), time: '4', measures: '2', rests: true, weak: false };
    assert.equal(readable(g.make(s, { rng: makeRng(48213) })), want);
  });
});

test('段 1〜4 は、どの拍子・小節数・休符・苦手の設定でも 2.6.0 と同じ問題と signature', () => {
  for (const [k, want] of Object.entries(FIXED)) {
    const [level, time] = k.split('|');
    const got = [[true, false], [false, false], [true, true]].map(([rests, weak]) => digest(level, time, rests, weak));
    assert.deepEqual(got, want, `段 ${level}・${time}/4`);
  }
});

test('signature は 2.6.0 と同じ文字列', () => {
  assert.equal(g.signature({ level: '2', time: '4', measures: '2', rests: true, weak: false }), '2|4|2|r');
  assert.equal(g.signature({ level: '4', time: '3', measures: '1', rests: false, weak: true }), '4|3|1|');
});
