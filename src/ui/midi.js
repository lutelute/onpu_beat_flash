// MIDI 鍵盤（Web MIDI。Chrome・Edge など）。いま答えを待っている入力 1 つにだけ音を渡す
// マイクで聞き取った音も emitNote で同じところへ渡るので、onMidiNote の受け手はどちらも区別しない
// 和音を待っているあいだ（onChord。コード聞き取り）は、120 ms のうちに押した 3 音以上を 1 つの和音にして emitChord で渡す
// （マイクで聞き取った和音も emitChord で同じところへ渡る）
import { chordFromMidi } from '../core/chordListen.js';
import { canScanMidi, connectBleMidi } from './bleMidi.js';

let access = null;
let bluetooth = null;
let selected = '';
let target = null;
let chordTarget = null; // { fn, allow }
let pending = null; // 和音にまとめている途中 { notes: Set, timer }
const CHORD_WINDOW_MS = 120;
const listeners = new Set(); // つながり具合が変わったら知らせる先

export const midiSupported = () => typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

/**
 * 鳴った音（MIDI 番号）を、いま答えを待っている入力へ渡す。マイク（mic.js）もここを通す
 * midi は楽譜に書く高さ、sounding は鳴った高さ（ギターとコントラバス・ベースのマイクだけ 12 ちがう）
 */
export function emitNote(midi, sounding = midi, hit) {
  target?.(midi, sounding, hit);
}

// 設定での受信確認はマイクと分ける。CC はリズム練習で登録したものだけを使う。
const monitors = new Set();
export function onMidiInput(life, fn) {
  monitors.add(fn);
  life.signal.addEventListener('abort', () => monitors.delete(fn), { once: true });
}

function onMessage(port, e) {
  if (selected && port.id !== selected) return;
  const data = e.data instanceof ArrayBuffer ? new Uint8Array(e.data) : e.data;
  if (!data) return;
  const status = data[0], number = data[1], value = data[2];
  const kind = status & 0xf0;
  if (kind !== 0x90 && kind !== 0xb0) return;
  if (![number, value].every(n => Number.isInteger(n) && n >= 0 && n <= 127)) return;
  const channel = (status & 15) + 1;
  if (kind === 0xb0) {
    // つまみやペダルの連続した値を、連打として数えない。
    const id = channel * 128 + number;
    if (!value) { port.down.delete(id); return; }
    if (port.down.has(id) || number >= 120) return;
    port.down.add(id);
  }
  if (!value) return;
  const hit = { type: kind === 0x90 ? 'note' : 'cc', channel, number, value, name: port.name };
  for (const fn of monitors) fn(hit);
  if (hit.type === 'cc') return;
  if (chordTarget) gather(number);
  else emitNote(number, number, hit);
}

/** 和音にまとめる：最初の音から 120 ms のうちに押した音 */
function gather(note) {
  if (!pending) pending = { notes: new Set(), timer: setTimeout(flush, CHORD_WINDOW_MS) };
  pending.notes.add(note);
}
function flush() {
  const notes = [...(pending?.notes ?? [])];
  pending = null;
  if (notes.length < 3 || !chordTarget) return;
  const c = chordFromMidi(notes, { allow: chordTarget.allow });
  if (c?.complete) emitChord({ ...c, notes: notes.sort((a, b) => a - b), from: 'midi' });
}

/** 弾いた和音 { root, quality, alts, notes } を、いま和音を待っている入力へ渡す。マイク（mic.js）もここを通す */
export function emitChord(c) {
  chordTarget?.fn(c);
}

/** 和音を待っているか（マイクが和音を探すかどうかに使う）。{ allow } か null */
export const chordListening = () => chordTarget;

/**
 * 画面の場面（life）が続くあいだ、鍵盤とマイクの和音を fn(chord) に渡す
 * @param opts.allow 選んでよいコードの種類（ゲームで出す種類。少ないほど聞きまちがえにくい）
 */
export function onChord(life, fn, { allow = null } = {}) {
  const me = { fn, allow };
  chordTarget = me;
  life.signal.addEventListener('abort', () => {
    if (chordTarget !== me) return;
    chordTarget = null;
    clearTimeout(pending?.timer);
    pending = null;
  }, { once: true });
  return me; // 出す種類が途中で変わったら、allow を書き換える
}

const ports = new Map();
let request = 0;
let state = { state: 'off', text: '' };
export const midiStatus = () => state;

function report(key, text) {
  state = { state: key, text, direct: !!bluetooth, selected,
    inputs: [...ports.values()].filter(p => !p.failed).map(({ id, name }) => ({ id, name })) };
  for (const fn of listeners) fn(state);
  return state;
}

export function selectMidiInput(id) {
  selected = id;
  for (const port of ports.values()) port.down.clear();
  clearTimeout(pending?.timer);
  pending = null;
  showPorts();
}

function showPorts() {
  const all = [...ports.values()];
  if (!all.some(p => p.id === selected && !p.failed)) selected = '';
  if (!all.length) return report('none', '入力が見つかりません。鍵盤やパッドを接続し、ブラウザで入力元に選んでください。');
  const ready = all.filter(p => !p.failed);
  if (!ready.length) return report('error', 'MIDI 入力を開けません。ほかのアプリで使用中なら、そちらの入力を外して再接続してください。');
  return report('on', '入力元　' + ready.filter(p => !selected || selected === p.id).map(p => p.name).join('、') +
    (ready.length < all.length ? '（開けない入力があります）' : '') + '。鍵盤かパッドを押して受信を確認してください。');
}

function unbind(input) {
  const port = ports.get(input);
  ports.delete(input);
  if (port.event) input.removeEventListener('midimessage', port.receive);
  else if (input.onmidimessage === port.receive) input.onmidimessage = null;
}

function bind(input) {
  const port = { id: String(input.id || input.name || ('in-' + ports.size)), name: input.name || input.id || '名称なし', down: new Set(), failed: false };
  ports.set(input, port);
  port.receive = e => {
    if (ports.get(input) !== port) return;
    if (port.failed) { port.failed = false; showPorts(); }
    onMessage(port, e);
  };
  const failed = () => {
    if (ports.get(input) !== port) return;
    port.failed = true;
    showPorts();
  };
  try {
    port.event = !('onmidimessage' in input) && !!input.addEventListener && !!input.removeEventListener;
    if (port.event) input.addEventListener('midimessage', port.receive);
    else input.onmidimessage = port.receive;
    // Web MIDI を仲介するブラウザでは、明示的に入力を開く必要がある場合がある。
    if (input.open && input.connection !== 'open') Promise.resolve(input.open()).catch(failed);
  } catch { failed(); }
}

// 機器の抜き差し・別アプリからの復帰時に、既存の入力を二重登録せず差分を反映する。
export function refreshMidi() {
  if (!access) return;
  try {
    const list = typeof access.inputs === 'function' ? access.inputs() : access.inputs;
    const values = [];
    if (typeof list.forEach === 'function') list.forEach(input => values.push(input));
    else values.push(...(typeof list.values === 'function' ? list.values() : Object.values(list)));
    const current = new Set(values.filter(i => i && i.state !== 'disconnected'));
    for (const input of ports.keys()) if (!current.has(input)) unbind(input);
    for (const input of current) if (!ports.has(input)) bind(input);
    showPorts();
  } catch {
    report('error', 'MIDI 入力の一覧を取得できません。ブラウザの MIDI 設定を確認してください。');
  }
}

/** 操作で再接続できるようにする。古い許可要求が後から完了しても復帰させない。 */
export async function enableMidi(on, direct = false) {
  const id = ++request;
  bluetooth?.abort();
  bluetooth = null;
  selected = '';
  if (access) access.onstatechange = null;
  access = null;
  for (const input of ports.keys()) unbind(input);
  clearTimeout(pending?.timer);
  pending = null;
  if (!on) return report('off', '');
  if (direct && canScanMidi()) {
    bluetooth = new AbortController();
    report('waiting', '接続したい Bluetooth MIDI 機器を選んでください。');
    try {
      const next = await connectBleMidi(bluetooth.signal, () => {
        if (id !== request) return;
        enableMidi(false);
        report('error', 'Bluetooth MIDI の接続が切れました。もう一度機器を選んでください。');
      });
      if (id !== request || !next) return state;
      access = next;
      refreshMidi();
    } catch (e) {
      if (id !== request) return state;
      bluetooth = null;
      report('error', e?.name === 'NotFoundError' ? '機器が選ばれていません。鍵盤を接続待ちにして、もう一度探してください。'
        : 'Bluetooth MIDI に接続できません。Bluetooth の許可と、ほかのアプリで使用中でないかを確認してください。');
    }
    return state;
  }
  if (!midiSupported() && canScanMidi()) return report('ready', '「Bluetooth MIDI を探す」から機器を選んでください。');
  if (!midiSupported()) return report('unsupported',
    'このブラウザは MIDI 非対応です。Web MIDI に対応したブラウザ（パソコンの Chrome・Edge・Firefox など）で開いてください。');
  report('waiting', 'MIDI の使用許可を待っています。');
  try {
    const next = await navigator.requestMIDIAccess();
    if (id !== request) return state;
    access = next;
    access.onstatechange = refreshMidi;
    refreshMidi();
  } catch (e) {
    if (id !== request) return state;
    access = null;
    const denied = ['NotAllowedError', 'SecurityError'].includes(e?.name);
    report('error', denied ? 'MIDI が許可されていません。ブラウザでこのページの MIDI を許可し、再接続してください。'
      : 'MIDI に接続できません。機器を接続し直してから再接続してください。');
  }
  return state;
}

export function onMidiStatus(fn, life) {
  listeners.add(fn);
  life?.signal.addEventListener('abort', () => listeners.delete(fn), { once: true });
}

/** 画面の場面（life）が続くあいだ、鍵盤（とマイク）の音を fn(midi, sounding) に渡す（emitNote） */
export function onMidiNote(life, fn) {
  target = fn;
  life.signal.addEventListener('abort', () => { if (target === fn) target = null; }, { once: true });
}
