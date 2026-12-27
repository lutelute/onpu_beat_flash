// オトバトルの「しかけ」：ステージクリアごとに 1 枚選ぶ強化カード（音楽用語）と、特別な敵。
// 効き目の数字だけをここに置き、使うのは core/battleEngine.js。画面にも音にも触らない

/** カード。max = 重ねて取れる回数。apply(m) が効き目（m は freshMods() の形） */
export const CARDS = [
  { id: 'ritardando', name: 'ritardando', read: 'リタルダンド', mean: 'だんだん遅く', text: '敵がゆっくりになる', max: 3, apply: (m) => { m.slow *= 1.12; } },
  { id: 'staccato', name: 'staccato', read: 'スタッカート', mean: '短く切って', text: '外しても、すぐ撃ち直せる', max: 1, apply: (m) => { m.jam *= 0.45; } },
  { id: 'tenuto', name: 'tenuto', read: 'テヌート', mean: '音を十分に保って', text: '外してもコンボが半分残る', max: 1, apply: (m) => { m.keep = 0.5; } },
  { id: 'crescendo', name: 'crescendo', read: 'クレッシェンド', mean: 'だんだん強く', text: 'コンボの倍率が早く上がる', max: 1, apply: (m) => { m.comboStep = 7; } },
  { id: 'accento', name: 'accento', read: 'アッチェント', mean: 'その音を強く', text: '遠くで倒したときの得点が増える', max: 1, apply: (m) => { m.early = 2.5; } },
  { id: 'sostenuto', name: 'sostenuto', read: 'ソステヌート', mean: '音を保って', text: 'フェルマータが 2 秒長くなる', max: 2, apply: (m) => { m.hold += 2; } },
  { id: 'sforzando', name: 'sforzando', read: 'スフォルツァンド', mean: '急に強く', text: 'フェルマータが早くたまる', max: 2, apply: (m) => { m.charge *= 1.4; } },
  { id: 'eco', name: 'eco', read: 'エコ', mean: 'こだまのように', text: '8 コンボごとに、近い敵がもう 1 体倒れる', max: 1, apply: (m) => { m.echo = 8; } },
  { id: 'dolce', name: 'dolce', read: 'ドルチェ', mean: 'やわらかく', text: 'ステージクリアの回復が 1 つ増える', max: 1, apply: (m) => { m.heal += 1; } },
  { id: 'maestoso', name: 'maestoso', read: 'マエストーソ', mean: '堂々と', text: 'ハートの上限が 1 つ増える', max: 2, apply: (m) => { m.hearts += 1; } },
  { id: 'pesante', name: 'pesante', read: 'ペザンテ', mean: '重々しく', text: 'ボスを大きく押し返す。届かれても減るのは 1 つ', max: 1, apply: (m) => { m.push = 0.24; m.bossHurt = 1; } },
  { id: 'dacapo', name: 'da capo', read: 'ダ・カーポ', mean: 'はじめに戻って', text: 'ハートがなくなったとき、1 度だけ 2 つで立て直す', max: 1, apply: (m) => { m.revive += 1; } },
];
export const cardById = (id) => CARDS.find((c) => c.id === id);

/** 効き目の初めの値（カードが無いとき＝いままでのオトバトルと同じ） */
export const freshMods = () => ({
  slow: 1, jam: 1, keep: 0, comboStep: 10, early: 1, hold: 0, charge: 1, echo: 0, heal: 1, hearts: 0, push: 0.12, bossHurt: 2, revive: 0,
});

/** まだ取れるカードから n 枚（同じカードは並べない）。owned = { id: 取った回数 } */
export function drawCards(rng, owned, n = 3) {
  return rng.shuffle(CARDS.filter((c) => (owned[c.id] ?? 0) < c.max)).slice(0, n).map((c) => c.id);
}

/** フェルマータ：当てるとたまり、使うと時間がゆっくりになって得点が 2 倍 */
export const FERMATA = {
  per: 1 / 14, // 1 音あたりのたまり方
  sec: 5, // 続く秒数
  slow: 0.32, // そのあいだの敵の進む速さ
  score: 2,
};

/** 特別な敵。from = 出はじめるステージ、rate = ふつうの敵のうちの割合 */
export const SPECIALS = {
  gold: { from: 1, rate: 0.06, name: '金の敵', text: '倒すと、ハートが 1 つ戻る（減っていなければフェルマータがたまる）' },
  bomb: { from: 1, rate: 0.07, name: '花火の敵', text: '倒すと、近くの敵を 2 体まで巻きこむ' },
  armor: { from: 2, rate: 0.1, name: 'よろいの敵', text: '1 度めで よろいが割れて次の音が出る。もう 1 度当てると倒れる' },
};
/** この敵を特別な敵にするか。ふつうなら null */
export function pickSpecial(rng, stage) {
  let r = rng.next();
  for (const [id, sp] of Object.entries(SPECIALS)) {
    if (stage < sp.from) continue;
    if (r < sp.rate) return id;
    r -= sp.rate;
  }
  return null;
}
