import { h } from './dom.js';
import { canScanMidi } from './bleMidi.js';
import { enableMidi, midiStatus, midiSupported, onMidiInput, onMidiStatus, selectMidiInput } from './midi.js';
import { MIDI_APP, MIDI_APP_STORE, canPairInApp, midiAppLink, needsMidiApp, pairInApp, takeArrived } from './midiApp.js';
import { toast } from './toast.js';
import { midiLabel } from '../core/music.js';
import { appUrl, currentHash } from '../core/appUrl.js';
import { globalSettings, getSettings, saveSettings, setGlobal } from '../core/store.js';
import { bindPad, DRUMS, EMPTY_PADS, drumFor } from '../core/beatPads.js';
import { audioNow, drumAt, playEvents } from '../render/audio.js';

/** tip = そのゲームでの弾き方・叩き方（1 行） */
export function midiPanel(life, inline = false, tip = '') {
  const summary = h('summary');
  const section = h('details', { class: 'midi-launch' }, summary);
  const connect = (on, direct = false) => {
    if (inline) setGlobal({ midi: on });
    enableMidi(on, direct);
  };
  const line = h('div', { class: 'field-note midi-status', role: 'status' });
  const note = h('div', { class: 'midi-note', hidden: true, role: 'status' });
  const retry = h('button', { type: 'button', class: 'btn midi-retry', onclick: () => connect(true) });
  const scan = h('button', { type: 'button', class: 'btn midi-scan', hidden: !canScanMidi(),
    onclick: () => connect(true, true) }, 'Bluetooth MIDI を探す');
  // MIDIWeb Browser の中：アプリが持つ Bluetooth の画面を開く。選んだ鍵盤は onstatechange で入ってくる
  const pair = h('button', { type: 'button', class: 'btn midi-pair', onclick: () => {
    if (!pairInApp()) toast('開けませんでした。アプリの Bluetooth のボタンから選んでください');
  } }, 'Bluetooth の鍵盤を選ぶ');
  const off = h('button', { type: 'button', class: 'btn small', onclick: () => connect(false) }, '切断');
  const inputs = h('select', { 'aria-label': 'MIDI の入力元', onchange: e => selectMidiInput(e.target.value) });
  const source = h('label', { class: 'midi-source' }, '入力元を選ぶ', inputs);
  const hear = h('input', { type: 'checkbox', checked: true });
  const monitor = h('label', {}, hear, ' 受信音を鳴らす');
  const controls = h('div', { class: 'midi-controls' }, retry, pair, scan, off, monitor);
  const prompt = h('p', { class: 'field-note' });
  const buttons = new Map();
  let count = 0;
  let learning = null;
  let assignments = getSettings('mode', 'beatPads', EMPTY_PADS);

  function draw() {
    for (const [key, button] of buttons) {
      button.setAttribute('aria-pressed', String(key === learning));
      const [type, channel, num] = assignments[key].split(':');
      button.lastChild.textContent = key === learning ? '入力待ち' : !type ? '自動' :
        (type === 'cc' ? 'CC ' : '音 ') + num + ' · ch ' + channel;
    }
    prompt.textContent = learning ? DRUMS[learning] + 'に使うパッドを1回叩いてください。同じボタンで取り消せます。'
      : '音色を選んでから実物のパッドを叩くと、チャンネルと番号をこの端末に登録します。CC も使えます。';
  }

  for (const [key, label] of Object.entries(DRUMS)) {
    buttons.set(key, h('button', { type: 'button', class: 'btn', onclick: () => {
      learning = learning === key ? null : key;
      draw();
    } }, label, h('small')));
  }
  const learn = h('details', { class: 'midi-learn' },
    h('summary', {}, 'ビートパッドの割り当て'), prompt,
    h('div', { class: 'beat-grid' }, [...buttons.values()]),
    h('button', { type: 'button', class: 'linkbtn', onclick: () => {
      assignments = EMPTY_PADS;
      saveSettings('mode', 'beatPads', assignments);
      learning = null;
      draw();
    } }, '割り当てを自動に戻す'));
  life.on(learn, 'toggle', () => { if (!learn.open) { learning = null; draw(); } });
  const app = needsMidiApp();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(appUrl() + currentHash());
      toast('アドレスをコピーしました');
    } catch {
      toast('コピーできませんでした。上のアドレスを長押しして選んでください');
    }
  };
  const steps = h('div', { class: 'midi-app', hidden: !app },
    h('p', {}, `無料のアプリ ${MIDI_APP} でこのゲームを開くと、USB でも Bluetooth でも鍵盤で答えられます。`),
    h('ol', {},
      h('li', {}, h('span', {}, 'はじめての 1 回だけ、アプリを入れる'),
        h('a', { class: 'btn', href: MIDI_APP_STORE, target: '_blank', rel: 'noopener' }, 'App Store を開く')),
      h('li', {}, h('span', {}, 'このゲームをアプリで開く（MIDI は自動でつながります）'),
        h('a', { class: 'btn primary midi-open-app', href: midiAppLink(location.href) }, 'MIDIWeb で開く')),
      h('li', {}, h('span', {}, 'Bluetooth の鍵盤なら、開いた先の「Bluetooth の鍵盤を選ぶ」でつなぐ。USB は挿すだけ'))),
    h('p', { class: 'field-note' }, '記録はブラウザごとに別です。続きから遊ぶときは、アプリの中でも同じアカウントでログインしてください。'),
    h('p', { class: 'field-note' }, '楽器から音が出るなら、アプリを入れなくても「設定」の「マイクで答える」で弾いて答えられます。'));
  const help = h('details', { class: 'midi-help' },
    h('summary', {}, 'iPad で反応しないとき'),
    h('p', {}, '鍵盤の音は、つないだアプリの中で開いたページにだけ届きます。Safari・Chrome で開いたこのゲームには届きません。'),
    h('p', {}, 'Bluetooth の鍵盤が一覧に出ないときは、前に使ったアプリで接続を切り、鍵盤の電源を入れ直してから、もう一度選んでください。'),
    h('p', {}, 'Web MIDI Connect を使うときは、そのアプリで下のアドレスを開き、歯車 → Check for Bluetooth MIDI Devices で鍵盤をつなぎます。続けて ⇆ → Real → In → Source Ports で鍵盤を有効にし、チャンネルを All にします。'),
    h('p', { class: 'midi-url' }, h('code', {}, appUrl())),
    h('button', { type: 'button', class: 'btn small', onclick: copy }, 'この画面のアドレスをコピー'),
    h('p', {}, '別のピアノアプリで音が出ても、この画面に「受信」が出なければ信号は届いていません。'));
  const box = h('div', { class: 'device-box midi-box' }, tip ? h('p', { class: 'midi-tip' }, tip) : null, line, steps, controls, source, note, learn, help);
  if (inline) {
    section.append(box);
    if (takeArrived()) section.open = true;
  }
  function show(st) {
    const enabled = globalSettings().midi;
    box.hidden = !inline && !enabled;
    const connected = st.state === 'on';
    summary.textContent = connected ? 'MIDI 接続中 ・ 入力を確認' : st.state === 'waiting' ? 'MIDI 接続中…' : 'MIDI を接続';
    retry.hidden = !midiSupported();
    pair.hidden = !canPairInApp() || !enabled || st.state === 'waiting' || st.state === 'off';
    retry.textContent = !enabled || st.direct ? 'Web MIDI を接続' : 'MIDI を再接続';
    off.hidden = !inline || !enabled || app;
    monitor.hidden = !connected;
    line.textContent = box.hidden ? '' : app ? 'iPad・iPhone の Safari や Chrome は、MIDI の鍵盤の音をゲームに渡せません。'
      : st.state === 'none' && canPairInApp() ? '鍵盤が見つかりません。USB の鍵盤は挿し、Bluetooth の鍵盤は「Bluetooth の鍵盤を選ぶ」からつないでください。' : st.text || (midiSupported() || canScanMidi()
      ? '接続方法を選び、白鍵のドかパッドを押してください。'
      : 'このブラウザでは MIDI を受信できません。Web MIDI 対応ブラウザで開いてください。');
    source.hidden = !connected || st.direct || !st.inputs?.length;
    if (!source.hidden) {
      inputs.replaceChildren(h('option', { value: '' }, 'すべての入力'),
        ...st.inputs.map(p => h('option', { value: p.id }, p.name)));
      inputs.value = st.selected;
    }
    learn.hidden = st.state !== 'on';
    if (box.hidden || st.state !== 'on') {
      count = 0;
      note.hidden = true;
      learning = null;
      draw();
    }
  }
  draw();
  show(midiStatus());
  onMidiStatus(show, life);
  life.on(inputs, 'change', () => { count = 0; note.hidden = true; learning = null; draw(); });
  if (inline) life.on(section, 'toggle', () => {
    if (!section.open) { learning = null; draw(); }
  });
  onMidiInput(life, hit => {
    if (!globalSettings().midi || (inline && !section.open)) return;
    const { type, name, channel, number, value } = hit;
    const assigning = learning && learn.open;
    if (assigning) {
      assignments = bindPad(assignments, learning, hit);
      saveSettings('mode', 'beatPads', assignments);
      learning = null;
      draw();
    }
    const label = type === 'note' ? midiLabel(number, globalSettings().naming) + '（MIDI ' + number + '）' : 'CC ' + number;
    note.hidden = false;
    note.textContent = '受信 ' + (++count) + ' 回　' + label + ' ・ ch ' + channel + ' ・ ' + name;
    if (!hear.checked) return;
    const drum = drumFor(hit, assignments);
    if (drum && (assigning || learn.open || channel === 10 || type === 'cc')) drumAt(drum, audioNow(), 0.5 + value / 254);
    else if (type === 'note') playEvents([{ midi: [number], t: 0, d: 0.22 }], { delay: 0.005, vel: 0.5 });
  });
  return inline ? section : box;
}
