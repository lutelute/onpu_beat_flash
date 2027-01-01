// 楽譜のファイル（MusicXML・圧縮した .mxl）を曲にする。どれも自分で書いた小さな楽譜
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readXml, kid, textOf } from '../src/core/xml.js';
import { parseMusicXml, playOrder } from '../src/core/musicXml.js';
import { songFromFile } from '../src/core/songFile.js';
import { checkSong, songFromMidi } from '../src/core/songs.js';
import { drumChart } from '../src/core/drumChart.js';
import { notate } from '../src/core/drumNotation.js';

const enc = (s) => new TextEncoder().encode(s);
const note = (name, d, more = '') => {
  const [, step, sharp, oct] = /^([A-G])(#?)(\d)$/.exec(name);
  const tie = (type) => (more.includes(type) ? `<tie type="${type}"/>` : '');
  return `<note>${more.includes('chord') ? '<chord/>' : ''}<pitch><step>${step}</step>${sharp ? '<alter>1</alter>' : ''}<octave>${oct}</octave></pitch><duration>${d}</duration>${tie('stop')}${tie('start')}<voice>1</voice>${/staff(\d)/.test(more) ? `<staff>${/staff(\d)/.exec(more)[1]}</staff>` : ''}</note>`;
};
const rest = (d) => `<note><rest/><duration>${d}</duration></note>`;
const attrs = (num = 4, den = 4, more = '') => `<attributes><divisions>2</divisions><key><fifths>1</fifths></key><time><beats>${num}</beats><beat-type>${den}</beat-type></time>${more}</attributes>`;
const score = (parts, { title = 'ためしの曲', names = ['Flute'] } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<!-- 自分で書いた楽譜 -->
<score-partwise version="4.0">${title ? `<work><work-title>${title}</work-title></work>` : ''}
<part-list>${parts.map((_, i) => `<score-part id="P${i}"><part-name>${names[i]}</part-name></score-part>`).join('')}</part-list>
${parts.map((bars, i) => `<part id="P${i}">${bars.map((b, k) => `<measure number="${k + 1}">${b}</measure>`).join('')}</part>`).join('')}</score-partwise>`;
const rows = (tr) => tr.notes.map((n) => [n.t, n.d, n.midi]);
const FOUR = note('C4', 2) + note('D4', 2) + note('E4', 2) + note('F4', 2);

test('XML：属性・入れ子・決まった実体。DTD と自作の実体は展開しない。壊れていれば、読める文の Error', () => {
  const x = readXml('<?xml version="1.0"?><!DOCTYPE a [<!ENTITY b "bbbb"> <!ENTITY c "&b;&b;">]><a k="1 &gt; 0" j=\'x\'><b>1 &amp; &#x3042;&c;</b><!-- <z> --><b/><![CDATA[<i>]]></a>');
  assert.deepEqual(x.attrs, { k: '1 > 0', j: 'x' });
  assert.equal(textOf(x, 'b'), '1 & あ');
  assert.equal(x.kids.length, 2);
  assert.equal(x.text, '<i>');
  assert.equal(kid(x, 'z'), undefined);
  for (const bad of ['', '<a>', '<a></b>', '<a', '<!-- a', '</a>', `${'<a>'.repeat(100)}${'</a>'.repeat(100)}`]) assert.throws(() => readXml(bad), (e) => /[ぁ-ん]/.test(e.message), bad.slice(0, 12));
});

test('題・調・拍子・速さ・和音・休み・装飾音・打楽器', () => {
  const m = parseMusicXml(score([[
    attrs() + '<direction><direction-type><metronome><beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>60</per-minute></metronome></direction-type></direction>'
      + note('C4', 2) + note('E4', 2, 'chord') + rest(1) + '<note><grace/><pitch><step>A</step><octave>5</octave></pitch></note>' + note('F#4', 1) + '<direction><sound tempo="72"/></direction>' + note('G4', 4),
    '<note><unpitched><display-step>E</display-step><display-octave>4</display-octave></unpitched><duration>4</duration></note>' + note('A4', 4),
  ]]));
  assert.equal(m.title, 'ためしの曲');
  assert.deepEqual(m.key, { fifths: 1, minor: false });
  assert.deepEqual(m.meter, { num: 4, den: 4 });
  assert.equal(m.tracks[0].name, 'Flute');
  assert.deepEqual(rows(m.tracks[0]), [[0, 1, 60], [0, 1, 64], [1.5, 0.5, 66], [2, 2, 67], [6, 2, 69]]);
  assert.deepEqual(m.tempos, [{ t: 0, bpm: 90 }, { t: 2, bpm: 72 }]);
  assert.deepEqual(m.bars, [0, 4, 8]);
});

test('タイは 1 つの音に（小節をまたいでも）', () => {
  const m = parseMusicXml(score([[attrs() + note('C4', 4) + note('E4', 4, 'start'), note('E4', 8, 'stop start'), note('E4', 2, 'stop') + note('E4', 6)]]));
  assert.deepEqual(rows(m.tracks[0]), [[0, 2, 60], [2, 7, 64], [9, 3, 64]]);
});

test('弱起：はじめの短い小節のあとの小節線に、拍がそろう。半拍の弱起は、前に休みを足す', () => {
  const song = songFromMidi(parseMusicXml(score([[attrs() + note('G4', 2), FOUR, FOUR, note('C4', 6)]])), 'x.musicxml');
  assert.deepEqual(song.barAt.slice(0, 3), [0, 1, 5]);
  assert.equal(song.up, 1);
  const half = songFromMidi(parseMusicXml(score([[attrs() + note('G4', 1), FOUR, FOUR]])));
  assert.deepEqual(half.parts[0].notes.slice(0, 2).map((n) => n[0]), [0.5, 1]);
  assert.deepEqual(half.barAt, [0, 1, 5, 9]);
  assert.deepEqual(checkSong(JSON.parse(JSON.stringify(half))), half, '保存して読み戻しても同じ');
  const c = drumChart(half, { level: 'normal' });
  const list = notate(c.notes, c.measures);
  assert.deepEqual(list.map((x) => [x.len, x.meter, x.sig]), [[1, 4, true], [4, 4, false], [4, 4, false]]);
});

test('くり返し：前後の反復、1 番・2 番かっこ、3 回', () => {
  const bar = (o = {}) => ({ forward: false, backward: 0, ends: [], close: false, ...o });
  assert.deepEqual(playOrder([bar(), bar({ backward: 2 }), bar()]), [0, 1, 0, 1, 2]);
  assert.deepEqual(playOrder([bar(), bar({ forward: true }), bar({ ends: [1], close: true, backward: 2 }), bar({ ends: [2], close: true }), bar()]), [0, 1, 2, 1, 3, 4]);
  assert.deepEqual(playOrder([bar({ forward: true }), bar({ ends: [1, 2], close: true, backward: 2 }), bar({ ends: [3], close: true })]), [0, 1, 0, 1, 0, 2]);
  assert.deepEqual(playOrder([bar({ backward: 2 }), bar({ backward: 2 })]), [0, 0, 1, 1]);
  assert.deepEqual(playOrder([bar({ forward: true, backward: 3, times: true })]), [0, 0, 0]);
  const m = parseMusicXml(score([[
    attrs() + note('C4', 8),
    '<barline location="left"><ending number="1" type="start"/></barline>' + note('D4', 8) + '<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>',
    '<barline location="left"><ending number="2" type="start"/></barline>' + note('E4', 8) + '<barline location="right"><ending number="2" type="stop"/></barline>',
  ]]));
  assert.deepEqual(rows(m.tracks[0]), [[0, 4, 60], [4, 4, 62], [8, 4, 60], [12, 4, 64]]);
});

test('ピアノの 2 段は別のパートに。移調楽器は、鳴る高さと調に', () => {
  const m = parseMusicXml(score([
    [attrs(4, 4, '<staves>2</staves>') + note('E5', 4, 'staff1') + note('D5', 4, 'staff1') + '<backup><duration>8</duration></backup>' + note('C3', 8, 'staff2')],
    [attrs(4, 4, '<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>') + note('D5', 8)],
  ], { names: ['Piano', 'Clarinet'] }));
  assert.deepEqual(m.tracks.map((t) => t.name), ['Piano（上の段）', 'Piano（下の段）', 'Clarinet']);
  assert.deepEqual(rows(m.tracks[1]), [[0, 4, 48]]);
  assert.deepEqual(rows(m.tracks[2]), [[0, 4, 72]]);
  const only = parseMusicXml(score([[attrs(4, 4, '<transpose><chromatic>-2</chromatic></transpose>') + note('D5', 8)]]));
  assert.equal(only.key.fifths, -1, 'ト長調で書いたクラリネットは、ヘ長調に聞こえる');
});

test('途中で拍子が変わる楽譜は、小節線も変わる', async () => {
  const song = await songFromFile(enc(score([[attrs() + FOUR, attrs(3, 4) + note('C4', 2) + note('D4', 2) + note('E4', 2), FOUR.replace(/<note>.*?<\/note>$/, ''), FOUR]], { title: '' })), 'ふたつの拍子.musicxml');
  assert.equal(song.title, 'ふたつの拍子', '題が無ければファイル名');
  assert.equal(song.barAt[1], 4);
  assert.equal(song.barAt[2], 7);
});

/** zip を作る（0 = そのまま、8 = 圧縮） */
function zip(files, method = 8) {
  const u16 = (n) => [n & 255, (n >> 8) & 255];
  const u32 = (n) => [...u16(n & 65535), ...u16(n >>> 16)];
  const out = [];
  const index = [];
  for (const [name, text] of files) {
    const raw = enc(text);
    const body = method ? new Uint8Array(deflateRawSync(raw)) : raw;
    const head = [...u16(20), ...u16(0x800), ...u16(method), ...u32(0), ...u32(0), ...u32(body.length), ...u32(raw.length), ...u16(enc(name).length), ...u16(0)];
    index.push(0x50, 0x4b, 1, 2, ...u16(20), ...head, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(out.length), ...enc(name));
    out.push(0x50, 0x4b, 3, 4, ...head, ...enc(name), ...body);
  }
  return new Uint8Array([...out, ...index, 0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(index.length), ...u32(out.length), ...u16(0)]);
}

test('圧縮した楽譜（.mxl）：示されたファイルを読む。示していなければ、はじめの楽譜', async () => {
  const xml = score([[attrs() + FOUR, FOUR]], { title: '圧縮の曲' });
  const box = '<container><rootfiles><rootfile full-path="in/real.xml"/></rootfiles></container>';
  for (const method of [0, 8]) {
    const song = await songFromFile(zip([['META-INF/container.xml', box], ['a.xml', '<wrong/>'], ['in/real.xml', xml]], method), 'a.mxl');
    assert.equal(song.title, '圧縮の曲');
    assert.equal(song.parts[0].notes.length, 8);
  }
  assert.equal((await songFromFile(zip([['p.musicxml', xml]]), 'a.mxl')).title, '圧縮の曲');
  const whole = zip([['p.musicxml', xml]]);
  for (const bad of [whole.slice(0, whole.length - 30), zip([['p.txt', xml]]), new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])]) await assert.rejects(songFromFile(bad, 'a.mxl'), (e) => /[ぁ-ん]/.test(e.message));
});

test('読めないファイルは、どうすればよいかを知らせる', async () => {
  for (const [name, bytes] of [['a.mscz', zip([['a.mscx', '<museScore/>']])], ['a.pdf', enc('%PDF-1.7')], ['a.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47])], ['x.xml', enc('<?xml version="1.0"?><museScore version="4"></museScore>')]]) {
    await assert.rejects(songFromFile(bytes, name), /MuseScore の『ファイル → エクスポート』で MusicXML か MIDI/, name);
  }
  await assert.rejects(songFromFile(enc('<html><body></body></html>'), 'a.xml'), /MusicXML/);
  await assert.rejects(songFromFile(enc('こんにちは'), 'a.txt'), /読めるのは/);
  await assert.rejects(songFromFile(enc(score([[attrs() + rest(8)]])), 'a.xml'), /弾ける音符/);
});
