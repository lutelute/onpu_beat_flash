// iPhone・iPad で MIDI を受け取る道
// Safari も Chrome も（iPad ではどれも同じしくみ）、鍵盤の音を Web ページに渡さない。渡してくれる無料のブラウザで開き直す
// 開くためのリンクと Bluetooth の画面の呼び出し方は https://midiweb.app/developers/ のとおり
import { appleTouch } from './mic.js';
import { canScanMidi } from './bleMidi.js';
import { midiSupported } from './midi.js';

export const MIDI_APP = 'MIDIWeb Browser';
export const MIDI_APP_STORE = 'https://apps.apple.com/jp/app/midiweb-browser/id6757226617';

/** いまのブラウザでは鍵盤を受け取れず、アプリで開き直せば受け取れるか */
export const needsMidiApp = () => appleTouch() && !midiSupported() && !canScanMidi();

/** 同じ画面をアプリで開くリンク。midi=1 を付けて、開いた先では自動で MIDI につなぐ */
export function midiAppLink(href) {
  const url = new URL(href);
  url.searchParams.set('midi', '1');
  return 'midiweb://open-url?url=' + encodeURIComponent(url.href);
}

/** アドレスの midi=1 を読んで外したアドレスを返す（付いていなければ null）。残すと、切断しても読み直すたびにつながる */
export function stripMidiFlag(href) {
  const url = new URL(href);
  if (url.searchParams.get('midi') !== '1') return null;
  url.searchParams.delete('midi');
  return url.href;
}

let arrived = false;
export const markArrived = () => { arrived = true; };
/** アプリで開き直した直後か（接続の欄を 1 回だけ開いておく） */
export function takeArrived() {
  const was = arrived;
  arrived = false;
  return was;
}

/** アプリが持つ「Bluetooth の鍵盤を選ぶ画面」。押した操作の中で呼ぶこと */
export const canPairInApp = () => !!globalThis.midiweb?.bluetoothMIDIAvailable && typeof globalThis.midiweb.openBluetoothMIDI === 'function';
export const pairInApp = () => canPairInApp() && globalThis.midiweb.openBluetoothMIDI() !== false;
