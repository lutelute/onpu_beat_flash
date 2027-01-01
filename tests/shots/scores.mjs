// 全パートの曲（public/scores/*.json）を調べる（ふだんの npm test には入らない）
//   node --test --test-name-pattern=形 tests/shots/scores.mjs      小節・テンポ・楽器の形
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { arrange, instsOf } from '../../src/core/arrange.js';
import { cutsOf } from '../../src/core/bandCuts.js';
import { drumChart, layoutOf, stars } from '../../src/core/drumChart.js';
import { countIn } from '../../src/core/drumRun.js';
import { SCORES } from '../../src/data/scores.js';
import { INDEX, fullSong } from '../lib/scores.js';

const DIR = new URL('../../public/scores/', import.meta.url);
const IDS = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const read = (id) => JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8'));

test('強拍：小節の中のどこに、低い音と長い音が集まるか（0 でないところが一番なら、小節の線がずれているかもしれない）', () => {
  for (const id of IDS) {
    const x = read(id);
    const count = new Map();
    x.barAt.slice(1).forEach((b, i) => count.set(b - x.barAt[i], (count.get(b - x.barAt[i]) ?? 0) + 1));
    const len = [...count].sort((a, b) => b[1] - a[1])[0][0];
    const all = Object.entries(x.parts).flatMap(([inst, list]) => {
      const out = [];
      for (let i = 0, p = 0; i < list.length; i += 4) { p += list[i]; out.push({ s: p, d: list[i + 1], m: list[i + 2], v: list[i + 3] % 100, inst }); }
      return out;
    }).sort((a, b) => a.s - b.s);
    const score = new Map();
    let k = 0;
    for (const n of all) {
      while (x.barAt[k + 1] <= n.s) k++;
      if (x.barAt[k + 1] - x.barAt[k] !== len) continue;
      const at = n.s - x.barAt[k];
      if (at % 12) continue;
      const low = Math.max(0, 62 - n.m) / 12;
      score.set(at, (score.get(at) ?? 0) + low * (0.5 + Math.min(1.5, n.d / 48)) + (n.v / 300));
    }
    const top = [...score].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const zero = score.get(0) ?? 0;
    console.log(`${top[0][0] ? '？' : '　'} ${id} ${len}：${top.map(([p, v]) => `${p}=${(v / (zero || 1)).toFixed(2)}`).join(' ')} ／テンポ ${x.tempos.slice(0, 9).map(([b, v]) => `${b}:${v}`).join(' ')} ／はじめの低い音 ${all.filter((n) => n.m < 60).slice(0, 6).map((n) => `${n.s}:${n.m}`).join(' ')} ／旋律 ${all.filter((n) => n.s < 400).sort((a, b) => a.s - b.s || b.m - a.m).filter((n, i, l) => !i || l[i - 1].s !== n.s).slice(0, 9).map((n) => `${n.s}:${n.m}`).join(' ')}`);
  }
});

test('窓：8 小節ごとの、強拍の場所の移り変わり', () => {
  for (const id of IDS) {
    const x = read(id);
    const lens = x.barAt.slice(1).map((b, i) => b - x.barAt[i]);
    const len = [...lens].sort((a, b) => lens.filter((v) => v === b).length - lens.filter((v) => v === a).length)[0];
    const all = Object.values(x.parts).flatMap((list) => {
      const out = [];
      for (let i = 0, p = 0; i < list.length; i += 4) { p += list[i]; out.push({ s: p, d: list[i + 1], m: list[i + 2] }); }
      return out;
    });
    const line = [];
    for (let w = 0; w + 4 <= lens.length; w += 8) {
      const score = new Map();
      for (const n of all) {
        if (n.s < x.barAt[w] || n.s >= (x.barAt[w + 8] ?? Infinity)) continue;
        const k = x.barAt.findLastIndex((b) => b <= n.s);
        const at = n.s - x.barAt[k];
        if (at % 24) continue;
        score.set(at, (score.get(at) ?? 0) + (Math.max(0, 62 - n.m) / 12) * (0.4 + Math.min(3, n.d / 48)));
      }
      const top = [...score].sort((a, b) => b[1] - a[1]);
      if (top.length) line.push(`${top[0][0]}${top[0][0] && top[0][1] > 1.4 * (score.get(0) ?? 0) ? '!' : ''}`);
    }
    if (line.some((t) => t !== '0')) console.log(`${id} ${len}：${line.join(' ')}`);
  }
});

test('並び：低い音と長い音から、小節の線をたどり直す（弱起の書いていない MIDI のため）', () => {
  const src = JSON.parse(readFileSync(new URL('../../scripts/scores-src.json', import.meta.url), 'utf8'));
  for (const id of IDS.filter((v) => !src.find((s) => s.id === v).src.startsWith('PDMX'))) {
    const x = read(id);
    const lens = x.barAt.slice(1).map((b, i) => b - x.barAt[i]);
    const L = [...lens].sort((a, b) => lens.filter((v) => v === b).length - lens.filter((v) => v === a).length)[0];
    const G = 24;
    const end = Math.ceil(x.barAt.at(-1) / G);
    const S = new Float64Array(end + 1);
    const put = (list, f) => { for (let i = 0, p = 0; i < list.length; i += 4) { p += list[i]; if (p % G === 0) S[p / G] += f(list[i + 1], list[i + 2]); } };
    for (const list of Object.values(x.parts)) put(list, (d, m) => (Math.max(0, 62 - m) / 12) * (0.4 + Math.min(3, d / 48)));
    put(x.lead, (d) => 1.2 * Math.min(3, d / 48));
    const top = [...S].sort((a, b) => b - a)[Math.floor(end / (L / G))] || 1;
    const V = [...S].map((v) => Math.min(v, 1.6 * top) / top);
    const n = L / G;
    const best = new Float64Array(end + n + 1).fill(-Infinity);
    const back = new Int32Array(end + n + 1);
    best[0] = 0;
    for (let p = 0; p < end; p++) {
      if (best[p] === -Infinity) continue;
      for (let l = 1; l <= 2 * n - 1; l++) {
        const q = Math.min(p + l, end);
        const v = best[p] + (p ? V[p] : 0) * (l / n > 1 ? 1 : 1) - (l === n || q === end ? 0 : p === 0 && l < n ? 0.5 : 3.2);
        if (v > best[q]) { best[q] = v; back[q] = p; }
      }
    }
    const lines = [end];
    while (lines[0] > 0) lines.unshift(back[lines[0]]);
    const runs = [];
    lines.slice(1).forEach((b, i) => { const l = (b - lines[i]) * G; if (runs.at(-1)?.[0] === l) runs.at(-1)[1]++; else runs.push([l, 1]); });
    console.log(`${id} ${L}：${runs.map(([l, k]) => `${l}×${k}`).join(' ')}（${best[end].toFixed(1)}、もとの線 ${x.barAt.slice(1, -1).reduce((a, b) => a + (V[b / G] ?? 0), 0).toFixed(1)}）`);
  }
});

test('表：src/data/scores.js に書く数', () => {
  for (const id of IDS) {
    const song = fullSong(id);
    const chart = drumChart(song);
    const events = arrange(song, chart);
    const cuts = cutsOf(events, INDEX);
    let on = [];
    let most = 0;
    for (const e of events) { on = on.filter((x) => x.s + x.d > e.s); on.push(e); most = Math.max(most, on.length); }
    const list = ['easy', 'normal', 'hard', 'expert'].map((l) => stars(song, l));
    console.log(`${id} ${Math.round(chart.length)} ${Math.round(chart.bpm)} ${list} ${SCORES[id]?.gain ?? 1} ${instsOf(events)} # 小節 ${song.bar} 数え ${countIn(chart, song).beats.length} 弱起 ${song.up.toFixed(2)} 回 ${chart.rounds} 音 ${events.length} 同時 ${most} 持つ ${(cuts.bytes / 1e6).toFixed(0)}MB（${cuts.list.length} 本・${cuts.most.toFixed(1)} 秒まで）`);
  }
});

test('休み：どの楽器も、楽譜の上で鳴っていないところ（0.5 秒より長いもの）', () => {
  for (const id of IDS) {
    const song = fullSong(id);
    const { at } = layoutOf(song);
    const spans = [];
    let end = 0;
    for (const n of song.score.notes) {
      const s = at(n.b);
      if (s - end > 0.5) spans.push(`${end.toFixed(1)}〜${s.toFixed(1)}`);
      end = Math.max(end, at(n.b + n.d));
    }
    if (spans.length) console.log(`${id}：${spans.join(' ')}`);
  }
});

const TEN = ['aria-g', 'beet7-2', 'canon', 'denen', 'figaro', 'ieji', 'joy', 'mikansei', 'nacht', 'sym40', 'unmei', 'summer3'];
test('旋律：弦の多い曲で、手がかりの旋律が、その小節でいちばん目立つ線か', () => {
  for (const id of TEN) {
    const song = fullSong(id);
    const { notes } = song.score;
    const lead = song.parts[0].notes;
    const bad = [];
    let good = 0;
    let bare = 0;
    for (let i = 0; i + 1 < song.barAt.length; i++) {
      const [a, z] = [song.barAt[i], song.barAt[i + 1]];
      const here = notes.filter((n) => n.b >= a - 1e-6 && n.b < z - 1e-6);
      if (!here.length) continue;
      const mine = lead.filter(([b]) => b >= a - 1e-6 && b < z - 1e-6);
      if (!mine.length) { bare++; bad.push(`${i + 1}無`); continue; }
      // 楽器ごとの上の線の目立ちかた：強さ × 長さ。重ねている楽器は足す。低音の楽器は旋律に数えない
      const lines = new Map();
      for (const n of here) {
        if (['cbass', 'timp', 'tuba'].includes(n.inst)) continue;
        const key = `${n.b.toFixed(3)} ${n.m % 12}`;
        const x = lines.get(key) ?? { b: n.b, pc: n.m % 12, w: 0, top: 0 };
        x.w += (n.v / (n.main ? 1.12 / 0.78 : 1)) ** 1.5 * Math.min(1.5, 0.3 + n.d); // 旋律の印で上げてあるぶんは戻してくらべる
        x.top = Math.max(x.top, n.m);
        lines.set(key, x);
      }
      const all = [...lines.values()].map((x) => ({ ...x, w: x.w * (1 + Math.max(0, x.top - 60) / 24) }));
      const isLead = (x) => mine.some(([b, , m]) => Math.abs(b - x.b) < 0.02 && m % 12 === x.pc);
      // 同時に鳴り始める音のうち、いちばん目立つものが旋律か
      let hit = 0;
      let n = 0;
      for (const [b, , m] of mine) {
        const same = all.filter((x) => Math.abs(x.b - b) < 0.02);
        if (!same.length) continue;
        n++;
        const top = same.reduce((p, x) => (x.w > p.w ? x : p));
        const me = same.find((x) => x.pc === m % 12);
        if (me && me.w >= 0.6 * top.w) hit++;
      }
      // ほかの線のほうが、ずっとよく動いていないか
      const other = new Set(all.filter((x) => !isLead(x) && x.top >= 60).map((x) => x.b.toFixed(2))).size;
      if (n && hit / n >= 0.6) good++;
      else bad.push(`${i + 1}（${hit}/${n}、ほか ${other}）`);
    }
    console.log(`${id}：${song.barAt.length - 1} 小節のうち合う ${good}、旋律の無い小節 ${bare} ／${bad.slice(0, 30).join(' ')}`);
  }
});

test('形：小節の長さ（48 = 4 分音符）と、拍の途中に来る小節の線', () => {
  for (const id of IDS) {
    const x = read(id);
    const runs = [];
    x.barAt.slice(1).forEach((b, i) => {
      const len = b - x.barAt[i];
      if (runs.at(-1)?.[0] === len) runs.at(-1)[1]++;
      else runs.push([len, 1]);
    });
    const first = x.lead[0];
    const grid = (m) => { let p = 0; let n = 0; let all = 0; for (let i = 0; i < x.lead.length; i += 4) { p += x.lead[i]; all++; if (p % m === 0) n++; } return Math.round((100 * n) / all); };
    console.log(`${id} 小節 ${runs.map(([l, n]) => `${l}×${n}`).join(' ')} ／端数 ${x.barAt.filter((b) => b % 48).length}/${x.barAt.length} ／テンポ ${x.tempos.length}（${x.tempos[0][1]}） 消 ${x.fade} ／旋律 ${x.lead.length / 4} はじめ ${first} 拍の頭 ${grid(48)}% 八分 ${grid(24)}% 三連 ${grid(16)}% 付点 ${grid(72)}% ／${Object.keys(x.parts).join(' ')} 打 ${x.hits.length}`);
  }
});
