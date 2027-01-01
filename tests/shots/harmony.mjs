// 和音のぶつかりを、悪い順に出す（直すときに見る）：node --test tests/shots/harmony.mjs
import { test } from 'node:test';
import { BOOK } from '../../src/data/songbook.js';
import { SCORES } from '../../src/data/scores.js';
import { bookSong } from '../../src/core/songbook.js';
import { harmonyOf } from '../lib/harmony.js';

const NAME = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const rows = BOOK.filter((x) => !SCORES[x.id]).map((x) => ({ x, ...harmonyOf(bookSong(x)) }));

test('数：悪い順', () => {
  const s = [...rows].sort((a, b) => b.long + b.out / 2 - a.long - a.out / 2);
  console.log(s.filter((r) => r.long >= 0.03 || r.out > 0.35).map((r) => `${r.x.id}（${r.x.title}）${r.long.toFixed(2)}・${r.out.toFixed(2)}`).join('\n'));
});
const SEE = ['edo-komori', 'kazoeuta', 'jugoya', 'kaminomiko', 'sakura', 'auralee', 'kojo', 'razin', 'gion', 'mori-e', 'umi-no-ko', 'tennen', 'nihonbashi', 'umi-matsubara', 'kagome', 'koinobori', 'kakashi', 'sasayaki', 'akaikutsu',
  'haru-no-ogawa', 'longago', 'clarinet', 'santalucia', 'kakkou', 'nanatsu', 'gonbe', 'kanariya', 'chugoku-komori', 'tsuki', 'kutsu', 'oshogatsu', 'omakiba', 'donau-sazanami', 'ifudodo', 'toysoldier', 'amaryllis', 'csikos', 'spring-mendel', 'surprise'];
test('譜：旋律と和音を小節ごとに並べる', () => {
  for (const id of SEE) {
    const x = BOOK.find((s) => s.id === id);
    const c = x.c.split('|');
    console.log(`${id} bar${x.bar} up${x.up ?? 0} ${x.genre} ${x.feel} fifths${x.fifths} ${x.meter ? JSON.stringify(x.meter) : ''}\n${x.m.split('|').map((m, i) => `${i + 1}【${c[i].trim()}】${m.trim().replace(/(\d):1(?=\s|$)/g, '$1')}`).join('  ')}`);
  }
});
test('場所：長くぶつかる音', () => {
  for (const r of [...rows].sort((a, b) => b.long - a.long)) {
    if (r.long >= 0.05) console.log(`${r.x.id} ${r.long.toFixed(2)}：${r.bad.map((n) => `${n.bar}小節 ${NAME[n.m % 12]}×${NAME[n.c.root]}[${n.c.tones}] ${n.d}拍`).join('、')}`);
  }
});
