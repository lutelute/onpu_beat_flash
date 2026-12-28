// リズム練習では音の高さは採点しない。パッドの割り当ては音色と点灯だけを決める。
export const DRUMS = { kick: 'キック', snare: 'スネア', hat: 'ハット', open: 'オープン' };
export const EMPTY_PADS = { kick: '', snare: '', hat: '', open: '' };

export function bindPad(bindings, drum, hit) {
  const id = hit.type + ':' + hit.channel + ':' + hit.number;
  const updated = { ...bindings };
  for (const key of Object.keys(DRUMS)) if (updated[key] === id) updated[key] = '';
  updated[drum] = id;
  return updated;
}

export function drumFor(hit, bindings) {
  const id = hit.type + ':' + hit.channel + ':' + hit.number;
  const learned = Object.keys(DRUMS).find(key => bindings[key] === id);
  if (learned) return learned;
  if (hit.type !== 'note') return null; // ペダルなどの CC を勝手に叩いたことにしない
  if ([35, 36].includes(hit.number)) return 'kick';
  if ([37, 38, 39, 40].includes(hit.number)) return 'snare';
  if ([42, 44].includes(hit.number)) return 'hat';
  if (hit.number === 46) return 'open';
  return Object.keys(DRUMS)[hit.number % 4];
}
