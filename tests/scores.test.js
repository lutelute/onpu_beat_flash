// 全パートの曲（public/scores/*.json）：表と食いちがわない・時刻がずれない・書いてある音のまま鳴る・端末のメモリーに収まる
// 大きさ・割れ・無音は、ブラウザで書き出して測る（tests/shots/scoresSound.mjs）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOOK } from '../src/data/songbook.js';
import { FRESH, SCORES } from '../src/data/scores.js';
import { SONGS, clockOf } from '../src/core/songs.js';
import { FEELS, GENRES } from '../src/core/songbook.js';
import { DRUM_LEVELS, drumChart, layoutOf, stars } from '../src/core/drumChart.js';
import { SCORE_VOICES, arrange, instsOf, previewBand } from '../src/core/arrange.js';
import { HOLD } from '../src/core/arrangeKit.js';
import { INST, scoreMix, seatOf } from '../src/core/bandMix.js';
import { cutsOf } from '../src/core/bandCuts.js';
import { countIn, cueQueue, makeCues, recordId, resumeCount } from '../src/core/drumRun.js';
import { makeSongClock } from '../src/core/songClock.js';
import { notate } from '../src/core/drumNotation.js';
import { makeShelf } from '../src/core/songShelf.js';
import { findSongs } from '../src/core/songSearch.js';
import { INDEX, SCORE_IDS, fullSong, readScore } from './lib/scores.js';

const LEVELS = Object.keys(DRUM_LEVELS);
const ALL = SCORE_IDS.map((id) => {
  const song = fullSong(id);
  const chart = drumChart(song);
  return { id, song, chart, events: arrange(song, chart), data: readScore(id) };
});
const none = (bad) => assert.deepEqual(bad.slice(0, 12), [], `${bad.length} 件`);
/** [差, 長さ, 高さ, 強さ] の並び → 音ごと */
const unpack = (list) => {
  const out = [];
  for (let i = 0, p = 0; i < list.length; i += 4) { p += list[i]; out.push([p, ...list.slice(i + 1, i + 4)]); }
  return out;
};

test('曲の表：84 曲の json と、長さ・速さ・★・楽器が合っている（合わなければ、右の行に書き替える）', () => {
  assert.deepEqual(Object.keys(SCORES).sort(), [...SCORE_IDS].sort());
  const bad = [];
  for (const { id, song, chart, events } of ALL) {
    const x = SCORES[id];
    const now = [Math.round(chart.length), Math.round(chart.bpm), LEVELS.map((l) => stars(song, l)).join(','), instsOf(events).sort().join(',')];
    const was = [x.sec, x.bpm, x.stars.join(','), [...x.insts].sort().join(',')];
    if (now.join() !== was.join()) bad.push(`${id} ${now.join(' ')}`);
  }
  none(bad);
});

test('新しい 33 曲：題などが scripts/scores-src.json と同じで、ほかの曲と重ならない。51 曲は前からある番号', () => {
  const src = JSON.parse(readFileSync(new URL('../scripts/scores-src.json', import.meta.url), 'utf8'));
  assert.deepEqual(FRESH.map((x) => x.id).sort(), src.filter((x) => x.new).map((x) => x.id).sort());
  for (const x of FRESH) {
    const { title, yomi, by, genre, feel } = src.find((s) => s.id === x.id).new;
    assert.deepEqual(x, { id: x.id, title, yomi, by, genre, feel });
    assert.ok(GENRES[genre] && FEELS[feel], x.id);
  }
  const old = new Set([...SONGS, ...BOOK].map((x) => x.id));
  assert.ok(FRESH.every((x) => !old.has(x.id)));
  assert.equal(SCORE_IDS.filter((id) => old.has(id)).length, 51);
  assert.equal(new Set([...BOOK, ...FRESH].map((x) => x.title)).size, BOOK.length + FRESH.length);
});

test('出典：84 曲とも docs/songbook.md の表にあり、もと・条件・作った人が scores-src.json と同じ。CC BY-SA の曲名は、画面にも出す', () => {
  const src = JSON.parse(readFileSync(new URL('../scripts/scores-src.json', import.meta.url), 'utf8'));
  const doc = readFileSync(new URL('../docs/songbook.md', import.meta.url), 'utf8');
  const about = readFileSync(new URL('../src/screens/about.js', import.meta.url), 'utf8');
  for (const s of src) {
    const row = doc.split('\n').find((line) => line.startsWith(`| ${s.id} |`)) ?? '';
    const { title } = ALL.find((x) => x.id === s.id).song;
    assert.ok(row.includes(`| ${title} |`) && row.includes(`(${s.url})`) && row.includes(`| ${s.lic} | ${s.maker ?? ''} |`), `${s.id}：${row}`);
    if (s.lic.startsWith('CC BY')) assert.ok(about.includes(title), `${title} が画面の出典に無い`);
  }
});

test('時刻：旋律・伴奏・小節の線が、もとの json の秒からずれない（テンポが 50 回より多く変わる曲も）', () => {
  let many = 0;
  for (const { id, song, chart, data } of ALL) {
    if (data.tempos.length > 50) many++;
    // もとの時刻 → 秒（4 分音符 = 48）
    const { rate = 1 } = SCORES[id];
    const sec = clockOf(data.tempos.map(([t, bpm]) => [t / 48, bpm * rate]));
    const from = song.score.from;
    const want = unpack(data.lead).map(([t]) => from + sec(t / 48));
    const got = chart.music.filter((n) => n.main).map((n) => n.s);
    got.slice(0, got.length / chart.rounds).forEach((s, i) => assert.ok(want.some((x) => Math.abs(x - s) < 1e-6), `${id} 旋律 ${i}：${s}`));
    want.forEach((s) => assert.ok(got.some((x) => Math.abs(x - s) < 0.15), `${id} 旋律が抜けた ${s}`)); // 抜けるのは、ほかの音とくっついた装飾音だけ
    const { at } = layoutOf(song);
    const all = Object.values(data.parts).flatMap(unpack).map(([t]) => from + sec(t / 48)).sort((a, b) => a - b);
    const notes = song.score.notes.map((n) => at(n.b)).sort((a, b) => a - b);
    assert.equal(notes.length, all.length);
    all.forEach((s, i) => assert.ok(Math.abs(s - notes[i]) < 1e-6, `${id} 音 ${i}`));
    // 小節の線は整数の拍にあり、もとの線（弱起を直した曲は、はじめの線から先）と同じ秒
    assert.ok(song.barAt.every((b, i) => Number.isInteger(b) && (!i || b > song.barAt[i - 1])), id);
    if (!SCORES[id].first) {
      song.barAt.slice(1).forEach((b, i) => assert.ok(Math.abs(at(b) - from - sec(data.barAt[i + 1] / 48)) < 1e-6, `${id} 小節 ${i}`));
    }
    chart.bars.forEach((s, i) => assert.ok(chart.beats.some((x) => Math.abs(x - s) < 1e-9), `${id} 小節の線 ${i} が拍の上に無い`));
    assert.ok(chart.beats.every((s, i) => !i || s > chart.beats[i - 1]), id);
  }
  assert.ok(many >= 4, `${many} 曲`);
});

test('譜面：4 段とも、間隔の下限を守り、段が上がるほど音が増え、小節の頭の旋律は必ず叩く。数えは、はじめの音の前', () => {
  const bad = [];
  for (const { id, song } of ALL) {
    let before = 0;
    for (const level of LEVELS) {
      const c = drumChart(song, { level });
      const { gap } = DRUM_LEVELS[level];
      if (c.notes.some((n, i) => i && n.s - c.notes[i - 1].s < gap - 1e-6)) bad.push(`${id} ${level} 間隔`);
      if (c.notes.length <= before) bad.push(`${id} ${level} 数`);
      before = c.notes.length;
      const ka = c.notes.filter((n) => n.kind === 'ka').length / c.notes.length;
      if (ka < 0.2 || ka > 0.8) bad.push(`${id} ${level} 片寄り ${ka.toFixed(2)}`);
      const last = c.notes.at(-1);
      if (!(last.big && last.kind === 'don' && last.s < c.length)) bad.push(`${id} ${level} 終わり`);
      const heads = new Set(c.bars.map((s) => s.toFixed(3)));
      const hit = new Set(c.notes.map((n) => n.s.toFixed(3)));
      const missed = c.music.filter((n) => n.main && heads.has(n.s.toFixed(3)) && !hit.has(n.s.toFixed(3)) && n.s <= last.s - gap && !c.notes.some((x) => Math.abs(x.s - n.s) < gap));
      if (missed.length) bad.push(`${id} ${level} 小節の頭の旋律 ${missed.map((n) => `${n.s.toFixed(2)}（となり ${c.notes.map((x) => x.s).sort((a, b) => Math.abs(a - n.s) - Math.abs(b - n.s)).slice(0, 2).map((s) => s.toFixed(2))}）`)}`);
      const count = countIn(c, song);
      if (count.end > c.notes[0].s + 1e-6 || count.end - count.from < 1.2) bad.push(`${id} ${level} 数え ${(count.end - count.from).toFixed(2)} 秒`);
      // 楽譜の見せ方：音が抜けず、小節の長さが合う
      const list = notate(c.notes.map((n) => ({ ...n })), c.measures);
      if (list.some((m) => Math.abs(m.items.reduce((a, it) => a + it.ticks, 0) - m.len * 12) > 1e-6)) bad.push(`${id} ${level} 楽譜の長さ`);
      if (list.flatMap((m) => m.items).filter((it) => it.notes && !it.tied).flatMap((it) => it.notes).length !== c.notes.length) bad.push(`${id} ${level} 楽譜の音`);
    }
  }
  none(bad);
});

test('鳴らすもの：書いてある音だけを、書いてある楽器と強さで。ゆらぎは 4 ミリ秒まで（ピアノと打楽器は無し）。同時に 44 まで', () => {
  let most = 0;
  for (const { id, song, chart, events, data } of ALL) {
    const { at, rounds, stride } = layoutOf(song);
    const written = new Map(); // 楽器と高さ → [秒]
    const put = (key, s) => { if (!written.has(key)) written.set(key, []); written.get(key).push(s); };
    for (let r = 0; r < rounds; r++) {
      for (const n of song.score.notes) put(`${n.inst} ${n.m}`, at(n.b + r * stride));
      for (const x of song.score.hits) put(`${x.inst} ${x.hit}`, at(x.b + r * stride));
    }
    assert.ok(events.every((e) => written.has(`${e.inst} ${e.hit ?? e.midi}`)), `${id} 書いていない音`);
    let on = [];
    let j = 0;
    for (const e of events) {
      assert.ok(e.s >= 0 && e.d > 0 && e.s + e.d <= chart.length + 1e-6 && e.vel > 0 && e.vel <= 1, `${id} ${JSON.stringify(e)}`);
      const rows = INDEX.files[e.inst];
      if (e.hit) assert.ok(rows.some((r) => r[0] === e.hit), `${id} ${e.hit}`);
      else assert.ok(e.midi >= rows[0][0] - 4 && e.midi <= rows.at(-1)[0] + 6, `${id} ${e.inst} ${e.midi}`); // チェロは録音が 64 まで
      if (!e.xin) {
        const late = Math.min(...written.get(`${e.inst} ${e.hit ?? e.midi}`).map((s) => Math.abs(s - e.s)));
        assert.ok(late <= (e.hit || e.inst === 'piano' ? 1e-9 : 0.0041), `${id} ${e.inst} のゆらぎ ${late}`);
      }
      on = on.filter((x) => x.s + x.d > e.s);
      on.push(e);
      most = Math.max(most, on.length);
      j++;
    }
    assert.ok(j && most <= SCORE_VOICES, `${id} 同時に ${most}`);
    // 抜けるのは、同時の数を超えたものだけ
    const starts = events.filter((e) => !e.xin).length;
    const all = rounds * (song.score.notes.length + data.hits.length);
    assert.ok(starts > 0.98 * all, `${id} ${all} のうち ${starts}`);
    // 叩く手がかりの旋律は、いつも鳴っている
    const heard = events.filter((e) => e.main && !e.xin).map((e) => e.s).sort((a, b) => a - b);
    const quiet = chart.music.filter((n) => n.main && !heard.some((s) => Math.abs(s - n.s) < 0.005));
    assert.ok(quiet.length <= 0.01 * heard.length, `${id} 鳴らない旋律 ${quiet.length}`);
    assert.deepEqual(arrange(song, chart), events, `${id} 毎回同じ`);
  }
  assert.equal(SCORE_VOICES, 44);
});

test('一時停止と速さ：テンポのよく変わる曲でも、止めたところの 1 小節前から続き、速さを変えても音と譜面が離れない', () => {
  for (const id of ['genso', 'nocturne', 'hungrhap2', 'salut', 'williamtell', 'promenade', 'elise']) {
    const { song, chart, events } = ALL.find((x) => x.id === id);
    const count = countIn(chart, song);
    const cues = makeCues({ ...chart, music: events }, count);
    assert.ok(cues.every((c, i) => !i || c.s >= cues[i - 1].s), id);
    let time = 0;
    let clock = null;
    const take = cueQueue(cues, (s) => clock.time(s));
    clock = makeSongClock({ rate: 0.6, source: { start: (s) => take.seek(s), stop: () => {} } });
    clock.playFrom(count.from, 0.5);
    for (const at of [0.13, 0.5, 0.87]) {
      const stop = at * chart.length;
      const plan = resumeCount(chart, count, stop);
      assert.ok(plan.end <= stop + 1e-6 && plan.from < plan.end && plan.beats.length === chart.perBar && plan.beats.every((b, i) => !i || b.s > plan.beats[i - 1].s), `${id} ${at}`);
      clock.playFrom(plan.from, time += 10);
      clock.setRate(1.2, time + 1);
      const got = take(time + 6).filter((c) => c.type === 'note');
      // 取り出した音は、止めたところの前から、時刻の順に抜けなく
      const first = events.findIndex((e) => e.s >= plan.from - 1e-6);
      assert.deepEqual(got.map((c) => c.s), events.slice(first, first + got.length).map((e) => e.s), `${id} ${at}`);
      for (const n of chart.notes.filter((x) => x.s > plan.end && x.s < plan.end + 3)) assert.ok(Math.abs(clock.songAt(clock.time(n.s)) - n.s) < 1e-6);
    }
  }
});

test('終わりに消える曲は、最後に向けて小さくなる。長くのばす音は、録音の長さを超えない', () => {
  for (const { id, song, chart, events } of ALL) {
    const tail = events.filter((e) => e.s > chart.length - 0.6 * song.score.fade);
    if (song.score.fade) assert.ok(tail.length === 0 || tail.every((e) => e.amp && e.amp[0] <= 0.55 && e.amp[1] <= e.amp[0]), id);
    else assert.ok(!events.some((e) => e.amp), id);
    for (const e of events) if (HOLD.has(e.inst)) assert.ok(e.d <= 4.2, `${id} ${e.inst} ${e.d}`);
  }
  assert.deepEqual([...HOLD].sort(), [...INDEX.hold].sort());
});

test('端末のメモリー：使う高さだけを切り出して持つと、どの曲も 60MB まで。短くしなくても収まる', () => {
  let top = [0, ''];
  for (const { id, events } of ALL) {
    const { list, bytes, most } = cutsOf(events, INDEX);
    assert.equal(bytes, list.reduce((a, x) => a + Math.ceil(x.sec * 44100) * 4, 0));
    assert.ok(bytes <= 60e6, `${id} ${(bytes / 1e6).toFixed(1)}MB`);
    assert.ok(most >= 5, `${id} 長さを ${most} 秒に切っている`);
    if (bytes > top[0]) top = [bytes, id];
    for (const x of list) {
      const row = INDEX.files[x.inst].find((r) => String(r[0]) === x.key);
      assert.ok(x.from === row[1] && x.sec <= row[2] + 1e-9 && x.sec > 0, `${id} ${x.inst} ${x.key}`);
    }
    // 試し聞きは、もっと少ない
    assert.ok(cutsOf(previewBand(events), INDEX).bytes <= bytes);
  }
  // 上限を小さくすれば、長いものから短くして収める
  const big = ALL.find((x) => x.id === top[1]);
  assert.ok(cutsOf(big.events, INDEX, { limit: 20e6 }).bytes <= 20e6);
});

test('混ぜ方：高い弦は左・低い弦は右・木管は中・金管は右寄り・打楽器は奥。旋律より伴奏を上げない', () => {
  const pan = (inst, midi = 60) => seatOf({ inst, midi }, false).pan;
  assert.ok(pan('strings', 80) < -0.2 && pan('strings', 45) > 0.2 && pan('cbass') > 0.2 && pan('strhi', 95) < -0.2);
  for (const x of ['flute', 'oboe', 'clarinet', 'bassoon']) assert.ok(Math.abs(pan(x)) < 0.15, x);
  for (const x of ['horn', 'trumpet', 'trombone', 'tuba', 'brass']) assert.ok(pan(x) > 0.15, x);
  assert.ok(seatOf({ inst: 'timp', midi: 45 }).rev > seatOf({ inst: 'violin', midi: 70 }).rev && seatOf({ inst: 'orch', hit: 'snare' }).rev >= 0.8);
  assert.ok(seatOf({ inst: 'piano', midi: 60 }, true).rev < 0.35);
  for (const { id, song, events } of ALL) {
    const { main, back } = scoreMix(events, INDEX, song.score.gain);
    assert.ok(back <= main + 1e-9 && back >= 0.35 * main && main === SCORES[id].gain, id);
    assert.ok(events.every((e) => INST[e.inst]), id);
  }
});

test('棚：一覧では json を読まない。選ぶと読み、★は表のまま。読めなければ例外で、次にもう一度読む。無ければ、前の短い形', async () => {
  const asked = [];
  let down = false;
  const read = async (id) => { asked.push(id); if (down) throw new Error('つながらない'); return readScore(id); };
  const shelf = makeShelf(BOOK, () => [], undefined, { table: SCORES, fresh: FRESH, read });
  const rows = shelf.list();
  assert.equal(rows.length, SONGS.length + BOOK.length + 33);
  assert.equal(rows.filter((x) => x.full).length, 84);
  assert.equal(rows.find((x) => x.id === 'elise').full, 'piano');
  assert.equal(rows.find((x) => x.id === 'carmen').full, 'all');
  for (const x of rows) for (const l of LEVELS) if (x.full) assert.equal(shelf.stars(x.id, l), SCORES[x.id].stars[LEVELS.indexOf(l)]);
  const cover = shelf.song('unmei');
  assert.ok(cover.cover && cover.sec === SCORES.unmei.sec && cover.title === '運命');
  assert.deepEqual(asked, []);
  const [a, b] = await Promise.all([shelf.open('unmei'), shelf.open('unmei')]);
  assert.ok(a === b && a.score && a.title === '運命' && a.yomi && a.feel === 'grand');
  assert.deepEqual(asked, ['unmei']);
  assert.equal((await shelf.open('joy')).title, SONGS.find((s) => s.id === 'joy').title);
  down = true;
  await assert.rejects(shelf.open('stars'));
  down = false;
  assert.equal((await shelf.open('stars')).title, '星条旗よ永遠なれ');
  assert.equal(await shelf.open('furusato'), shelf.song('furusato'));
  // さがす：新しい曲も、よみ・作った人で当たる
  assert.ok(findSongs(rows, { query: 'つきのひかり' }).some((x) => x.id === 'clair'));
  assert.ok(findSongs(rows, { shelf: 'M' }).some((x) => x.id === 'stars'));
  // オフライン版
  const plain = makeShelf(BOOK);
  assert.ok(plain.list().every((x) => !x.full) && !plain.has('stars') && plain.song('elise').chords && !plain.song('elise').cover);
});

test('自己ベスト：全パートの曲は、前の短い形の記録と別に取る。ほかの曲の鍵は、いままでと同じ', () => {
  assert.equal(recordId({ id: 'elise', full: 'piano' }), 'elise+full');
  assert.equal(recordId({ id: 'furusato' }), 'furusato');
  assert.equal(recordId(fullSong('elise')), 'elise+full');
});
