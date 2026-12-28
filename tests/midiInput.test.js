import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { enableMidi, midiStatus, refreshMidi, selectMidiInput, onMidiInput, onMidiNote, emitNote } from '../src/ui/midi.js';
import { readBleMidi } from '../src/ui/bleMidi.js';
import { canPairInApp, midiAppLink, needsMidiApp, pairInApp, stripMidiFlag } from '../src/ui/midiApp.js';
import { bindPad, EMPTY_PADS, drumFor } from '../src/core/beatPads.js';

const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
function stub(requestMIDIAccess) {
  Object.defineProperty(globalThis, 'navigator', { value: { requestMIDIAccess }, configurable: true });
}
afterEach(async () => {
  await enableMidi(false);
  if (original) Object.defineProperty(globalThis, 'navigator', original);
  else delete globalThis.navigator;
});

test('非対応・権限拒否・入力なしを区別し、再接続で復帰する', async () => {
  stub(undefined);
  assert.equal((await enableMidi(true)).state, 'unsupported');
  stub(async () => { throw new DOMException('no', 'NotAllowedError'); });
  assert.match((await enableMidi(true)).text, /許可/);
  stub(async () => ({ inputs: new Map() }));
  assert.equal((await enableMidi(true)).state, 'none');
  stub(async () => ({ inputs: [{ name: 'Keyboard' }] }));
  assert.match((await enableMidi(true)).text, /Keyboard/);
});

test('オフのあとに接続許可が届いても機器を開かない', async () => {
  let finish;
  stub(() => new Promise(resolve => { finish = resolve; }));
  const port = { name: 'late' };
  const wait = enableMidi(true);
  await enableMidi(false);
  finish({ inputs: [port] });
  await wait;
  assert.equal(midiStatus().state, 'off');
  assert.equal(port.onmidimessage, undefined);
});

test('差し替え・復帰・再接続後も発音ごとに1回。マイクは MIDI の受信表示に入らない', async () => {
  let opens = 0;
  const first = { name: '1', open() { opens++; } };
  const next = { name: '2' };
  const access = { inputs: new Map([['A', first]]) };
  stub(async () => access);
  const life = new AbortController();
  const notes = [], hits = [];
  onMidiNote(life, m => notes.push(m));
  onMidiInput(life, hit => hits.push(hit));
  await enableMidi(true);
  refreshMidi();
  assert.equal(opens, 1);
  const sendOld = first.onmidimessage;
  for (const data of [[0x99, 36, 90], [0x99, 36, 0], [0x89, 36, 100], [0x90, 63]]) sendOld({ data });
  emitNote(64);
  access.inputs.set('A', next);
  refreshMidi();
  sendOld({ data: [0x90, 70, 100] });
  assert.equal(first.onmidimessage, null);
  await enableMidi(true);
  next.onmidimessage({ data: new Uint8Array([0x9f, 65, 95]) });
  assert.deepEqual(notes, [36, 64, 65]);
  assert.deepEqual(hits.map(h => [h.number, h.name, h.channel]), [[36, '1', 10], [65, '2', 16]]);
  next.state = 'disconnected';
  access.onstatechange();
  assert.equal(midiStatus().state, 'none');
  life.abort();
});

test('開けない入力があっても別のポートで弾ける', async () => {
  const bad = { name: 'bad', open: async () => { throw Error(); } };
  const good = { name: 'good' };
  stub(async () => ({ inputs: () => [bad, good] }));
  await enableMidi(true);
  assert.equal(midiStatus().state, 'on');
  assert.match(midiStatus().text, /good/);
  good.state = 'disconnected';
  refreshMidi();
  assert.equal(midiStatus().state, 'error');
});

test('CC は登録したチャンネルと番号だけをリズム入力に使う。離すまで1打', async () => {
  const port = { name: 'pads' };
  stub(async () => ({ inputs: [port] }));
  await enableMidi(true);
  const life = new AbortController();
  const hits = [];
  onMidiInput(life, hit => hits.push(hit));
  onMidiNote(life, () => assert.fail('CC は鍵盤の音にしない'));
  for (const value of [127, 85, 4, 0, 90, 0]) port.onmidimessage({ data: [0xb9, 23, value] });
  assert.equal(hits.length, 2);
  const [hit] = hits;
  assert.equal(drumFor(hit, EMPTY_PADS), null);
  const bound = bindPad(EMPTY_PADS, 'hat', hit);
  assert.equal(drumFor(hit, bound), 'hat');
  assert.equal(drumFor({ ...hit, channel: 1 }, bound), null);
  const moved = bindPad(bound, 'snare', hit);
  assert.equal(moved.hat, '');
  assert.equal(drumFor(hit, moved), 'snare');
  assert.equal(drumFor({ type: 'note', channel: 10, number: 36 }, moved), 'kick');
  life.abort();
});

test('ブラウザで選んだ機器だけが答えになる。入力が1つのイベントでも1回だけ', async () => {
  const one = { name: 'one', id: '1' };
  const two = Object.assign(new EventTarget(), { name: 'two', id: '2' });
  stub(async () => ({ inputs: [one, two] }));
  await enableMidi(true);
  const life = new AbortController();
  const played = [];
  onMidiNote(life, note => played.push(note));
  selectMidiInput('2');
  one.onmidimessage({ data: [144, 60, 90] });
  const send = () => two.dispatchEvent(Object.assign(new Event('midimessage'), { data: new Uint8Array([144, 62, 90]).buffer }));
  send();
  await enableMidi(false);
  send();
  assert.deepEqual(played, [62]);
  life.abort();
});

test('BLE-MIDI は時刻とランニングステータスを処理し、不完全な音や時計を除く', () => {
  const hits = [];
  const packet = bytes => readBleMidi(new DataView(Uint8Array.from([99, ...bytes]).buffer, 1), row => hits.push(row));
  packet([0x80, 0x81, 0x90, 60, 80, 64, 81, 0x82, 67, 93, 0x83, 0xf8, 0x84, 60, 0]);
  packet([0x81, 0x82, 0xb9, 23, 100, 0x90, 0x89, 38, 0, 0x91, 0x99, 38, 110]);
  packet([0x80, 0x81, 60, 85]);
  packet([0x80, 0x81, 0x90, 60]);
  assert.deepEqual(hits, [[144,60,80], [144,64,81], [144,67,93], [144,60,0], [185,23,100], [153,38,110]]);
});

test('Bluetooth の選択・通知・切断を機器側の切断も含めて扱う', async () => {
  const device = Object.assign(new EventTarget(), { name: 'MIDI pad' });
  const io = Object.assign(new EventTarget(), { startNotifications: async () => {}, value: new DataView(Uint8Array.from([128, 129, 153, 36, 98]).buffer) });
  device.gatt = {
    connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => io }) }),
    connected: true, disconnect() { this.connected = false; },
  };
  stub(undefined);
  navigator.bluetooth = { requestDevice: async options => { assert.equal(options.filters[0].services.length, 1); return device; } };
  const life = new AbortController();
  const hits = [];
  onMidiInput(life, h => hits.push(h.number));
  assert.equal((await enableMidi(true)).state, 'ready');
  assert.equal((await enableMidi(true, true)).state, 'on');
  io.dispatchEvent(new Event('characteristicvaluechanged'));
  device.dispatchEvent(new Event('gattserverdisconnected'));
  assert.match(midiStatus().text, /切れ/);
  io.dispatchEvent(new Event('characteristicvaluechanged'));
  assert.deepEqual(hits, [36]);
  await enableMidi(true, true);
  await enableMidi(false);
  assert.equal(device.gatt.connected, false);
  life.abort();
});

test('iPad の Safari・Chrome だけをアプリへ案内する（パソコンと、MIDI の使えるブラウザは案内しない）', () => {
  const set = value => Object.defineProperty(globalThis, 'navigator', { value, configurable: true });
  const ipad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15', maxTouchPoints: 5 };
  set(ipad);
  assert.equal(needsMidiApp(), true);
  set({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/143.0 Mobile/15E148 Safari/604.1', maxTouchPoints: 5 });
  assert.equal(needsMidiApp(), true);
  set({ ...ipad, maxTouchPoints: 0 });
  assert.equal(needsMidiApp(), false);
  set({ ...ipad, requestMIDIAccess() {} });
  assert.equal(needsMidiApp(), false);
  set({ ...ipad, bluetooth: { requestDevice() {} } });
  assert.equal(needsMidiApp(), false);
});

test('アプリで開くリンクは画面の場所を保ち、開いた先で midi=1 だけを外す', () => {
  for (const page of ['https://example.com/onpu/#/game/battle', 'https://example.com/onpu/?a=1#/game/flash?s=x%26y']) {
    const link = midiAppLink(page);
    assert.match(link, /^midiweb:\/\/open-url\?url=https%3A%2F%2F/);
    const opened = new URL(link).searchParams.get('url');
    assert.equal(new URL(opened).searchParams.get('midi'), '1');
    assert.equal(stripMidiFlag(opened), page);
    assert.equal(stripMidiFlag(page), null);
  }
});

test('Bluetooth の画面は、アプリが用意しているときだけ開く', () => {
  assert.equal(pairInApp(), false);
  let opened = 0;
  globalThis.midiweb = { bluetoothMIDIAvailable: true, openBluetoothMIDI() { opened++; return true; } };
  assert.equal(canPairInApp() && pairInApp(), true);
  globalThis.midiweb = { bluetoothMIDIAvailable: false, openBluetoothMIDI() { opened++; return false; } };
  assert.equal(pairInApp(), false);
  assert.equal(opened, 1);
  delete globalThis.midiweb;
});
