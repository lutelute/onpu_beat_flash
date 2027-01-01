// 曲を選ぶ画面の、さがす・しぼる・並べる・試し聞き
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK } from '../src/data/songbook.js';
import { GENRES } from '../src/core/songbook.js';
import { SONGS } from '../src/core/songs.js';
import { makeShelf } from '../src/core/songShelf.js';
import { PICKS, SHELVES, findSongs, previewOf } from '../src/core/songSearch.js';

const mine = { id: 'my-1', title: 'ぼくの曲', note: '読み込んだ曲', own: true, main: 0, tempos: [[0, 120]], bar: 4, parts: [{ name: 'a', notes: [[0, 1, 60], [1, 1, 62]] }] };
const shelf = makeShelf(BOOK, () => [mine]);
const rows = shelf.list();
const find = (query, o = {}) => findSongs(rows, { query, ...o }).map((x) => x.id);

test('棚：はじめからの 9 曲・曲集・読み込んだ曲が、重なりなく並ぶ。知らない番号は、はじめの曲', () => {
  assert.equal(rows.length, SONGS.length + BOOK.length + 1);
  assert.equal(new Set(rows.map((x) => x.id)).size, rows.length);
  for (const x of rows) assert.ok(x.own || (x.yomi && GENRES[x.genre]), x.id);
  assert.equal(shelf.song('kojo').title, '荒城の月');
  assert.equal(shelf.song('kojo'), shelf.song('kojo'), '同じものを返す（★を覚えておける）');
  assert.equal(shelf.song('my-1'), mine);
  assert.equal(shelf.song('無い').id, 'twinkle');
  assert.equal(shelf.has('無い'), false);
});

test('さがす：題・よみ・作った人に、書き方がちがっても当たる', () => {
  for (const q of ['さくら', 'サクラ', 'さくらさくら', 'ｻｸﾗ']) assert.ok(find(q).includes('sakura'), q);
  for (const q of ['ベートーベン', 'べーとーべん', 'ベートーヴェン', 'べえとおべん', 'ベトベン']) {
    assert.ok(['unmei', 'elise', 'turk-beethoven', 'pathetique'].every((id) => find(q).includes(id)), q);
  }
  for (const q of ['こうしんきょく', 'コーシンキョク', '行進曲']) assert.ok(['turk-mozart', 'radetzky', 'gaisen'].every((id) => find(q).includes(id)), q);
  assert.ok(find('ラデッキー').includes('radetzky'));
  assert.ok(find('うんどうかい').includes('tengoku'));
  assert.ok(find('運動会').includes('csikos'));
  assert.ok(find('うま').includes('kouma'), 'のばす音をまたいだ、よみの途中からでも');
  assert.deepEqual(find('トルコ モーツァルト'), ['turk-mozart']);
  assert.deepEqual(find('ざざざざ'), []);
  assert.equal(find('').length, rows.length);
  assert.equal(find(' ー ').length, rows.length);
});

test('しぼる・並べる', () => {
  for (const { id } of SHELVES) if (id !== 'fav') assert.ok(find('', { shelf: id }).length > 0, id);
  assert.deepEqual(find('', { shelf: 'own' }), ['my-1']);
  assert.deepEqual(find('', { shelf: 'fav', favs: ['kojo', '無い'] }), ['kojo']);
  assert.ok(PICKS.length >= 28 && new Set(PICKS).size === PICKS.length);
  for (const id of PICKS) assert.ok(shelf.has(id), id);
  assert.deepEqual(find('').slice(0, PICKS.length), PICKS);
  const kinds = PICKS.slice(0, 10).map((id) => rows.find((x) => x.id === id).genre);
  assert.ok(new Set(kinds).size >= 5, 'はじめの 10 曲に、いろいろな種類が混ざる');
  const names = findSongs(rows, { sort: 'yomi' }).map((x) => x.yomi || x.title);
  assert.ok(names[0].startsWith('あ') && names.indexOf('さくらさくら') < names.findIndex((s) => s.startsWith('わしんとん')));
  const star = (id) => ({ kojo: 1, sakura: 3 })[id] ?? null;
  assert.deepEqual(findSongs(rows, { sort: 'stars', starsOf: star }).slice(0, 2).map((x) => x.id), ['kojo', 'sakura']);
});

test('試し聞き：旋律の頭から 8 秒ほど。時刻の順で、同時の音は少なく', () => {
  for (const { id } of rows.filter((x) => !x.own)) {
    const ev = previewOf(shelf.song(id));
    assert.ok(ev.length > 3 && ev[0].t < 0.3, id);
    assert.ok(ev.every((e, i) => e.t >= 0 && e.d > 0 && e.t + e.d <= 8.01 && (!i || e.t >= ev[i - 1].t)), id);
  }
  const busy = { ...mine, parts: [...mine.parts, { name: 'b', notes: Array.from({ length: 30 }, (_, i) => [0, 1, 40 + i]) }] };
  assert.ok(previewOf(busy).filter((e) => e.t === 0).length <= 4);
});
