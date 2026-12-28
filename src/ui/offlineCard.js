// 「オフラインで遊ぶ」の欄：通信なしで開けるかと、開けないブラウザでの保存のしかた
import { h } from './dom.js';
import { OFFLINE_PAGE, markSaving, offlineUrl } from '../core/appUrl.js';
import { offlineState, onOffline } from '../sw-register.js';

const SAVE = 'Make Available Offline';
const BLUETOOTH = 'Bluetooth の鍵盤を使うときは、機内モードにしたあと Bluetooth だけオンに戻します。';

export const saveHint = `オフライン版を開きました。ブラウザのメニューから、このページを保存してください（MIDIWeb Browser では「${SAVE}」）`;

export function offlineCard(life) {
  const line = h('p', { class: 'offline-state', role: 'status' });
  const open = (label) => h('a', { class: 'btn offline-open', href: offlineUrl(), onclick: markSaving }, label);
  const steps = () => h('ol', {},
    h('li', {}, h('span', {}, '通信のあるところで、オフライン版を開く'), open('オフライン版を開く')),
    h('li', {}, h('span', {}, `ブラウザのメニューから、そのページを保存する（MIDIWeb Browser では「${SAVE}」）`)),
    h('li', {}, h('span', {}, '機内モードにして、保存したページが開くか確かめる')));
  const notes = () => [
    h('p', { class: 'field-note' }, BLUETOOTH),
    h('p', { class: 'field-note' }, '保存したページの記録は、ふだんのページと別になることがあります。両方で同じアカウントにログインすると、通信のあるときに揃います。'),
  ];
  const body = h('div', {});
  const show = (state) => {
    line.dataset.state = state;
    if (state === 'page') {
      line.textContent = 'いま開いているのはオフライン版です。';
      body.replaceChildren(
        h('p', {}, `ゲームがこの 1 ページに全部入っています。ブラウザのメニューから保存すると（MIDIWeb Browser では「${SAVE}」）、通信がなくても開けます。`),
        ...notes(),
        h('p', { class: 'field-note' }, '保存したページは自動では新しくなりません。通信のあるところで開き直して、もう一度保存してください。'),
        open('新しいオフライン版を開く'));
    } else if (state === 'ready') {
      line.textContent = 'この端末に保存してあります。通信がなくても開けます。';
      body.replaceChildren(
        h('p', { class: 'field-note' }, BLUETOOTH),
        h('details', {}, h('summary', {}, '通信がないと開けないとき'), steps(), ...notes().slice(1)));
    } else if (state === 'wait') {
      line.textContent = 'この端末に保存しています…';
      body.replaceChildren();
    } else {
      line.textContent = 'このブラウザでは、ゲームが自動では保存されません。次の手順で保存すると、通信がなくても遊べます。';
      body.replaceChildren(steps(), ...notes());
    }
  };
  show(OFFLINE_PAGE ? 'page' : offlineState());
  onOffline(show, life);
  return h('section', { class: 'card offline-card', id: 'offline' }, h('h2', {}, 'オフラインで遊ぶ'), line, body);
}
