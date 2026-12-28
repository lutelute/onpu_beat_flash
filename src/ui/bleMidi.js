// BLE-MIDI 1.0 (RP-052)。入力だけを購読し、機器への書き込みはしない。
const SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
const IO = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export const canScanMidi = () => typeof navigator !== 'undefined' && typeof navigator.bluetooth?.requestDevice === 'function';

// 先頭は時刻の上位、各メッセージの直前に下位。ランニングステータスは同一パケット内だけ。
export function readBleMidi(view, receive) {
  if (!view?.byteLength) return;
  const data = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (!(data[0] & 128)) return;
  let running = 0;
  let pos = 1;
  while (pos < data.length) {
    if (data[pos] & 128) pos++; // timestampLow
    if (pos >= data.length) break;
    if (data[pos] & 128) {
      const status = data[pos++];
      if (status === 0xf0) return; // SysEx は演奏入力に使わない
      if (status >= 0xf0) {
        pos += status === 0xf2 ? 2 : status === 0xf1 || status === 0xf3 ? 1 : 0;
        continue;
      }
      running = status;
    }
    if (!running) return;
    const kind = running & 0xf0;
    const size = kind === 0xc0 || kind === 0xd0 ? 1 : 2;
    if (pos + size > data.length || data[pos] >= 128 || (size === 2 && data[pos + 1] >= 128)) return;
    if (kind === 0x90 || kind === 0xb0) receive([running, data[pos], data[pos + 1]]);
    pos += size;
  }
}

// 機器選びはボタンの操作の中だけ。Web MIDI と同じ入力処理へ渡す。
export async function connectBleMidi(signal, onLost) {
  const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
  if (signal.aborted) return;
  const input = { name: device.name || 'Bluetooth MIDI', id: device.id, onmidimessage: null };
  let io;
  const message = event => {
    if (!signal.aborted) readBleMidi(event.target.value, data => input.onmidimessage?.({ data }));
  };
  const clear = () => {
    io?.removeEventListener('characteristicvaluechanged', message);
    device.removeEventListener('gattserverdisconnected', lost);
    signal.removeEventListener('abort', close);
  };
  const close = () => {
    clear();
    if (device.gatt?.connected) device.gatt.disconnect();
  };
  const lost = () => {
    clear();
    onLost();
  };
  signal.addEventListener('abort', close, { once: true });
  device.addEventListener('gattserverdisconnected', lost);
  try {
    const server = await device.gatt.connect();
    if (signal.aborted) { close(); return; }
    const service = await server.getPrimaryService(SERVICE);
    io = await service.getCharacteristic(IO);
    if (signal.aborted) return;
    // RP-052 §5 初回接続時の読み出しで、必要な機器はペアリングを開始する。
    if (io.properties?.read && io.readValue) {
      try { await io.readValue(); } catch { /* 通知だけに対応する機器もある */ }
    }
    if (signal.aborted) return;
    io.addEventListener('characteristicvaluechanged', message);
    await io.startNotifications();
    return { inputs: [input] };
  } catch (e) {
    close();
    throw e;
  }
}
