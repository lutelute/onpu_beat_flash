// 全パートの曲の表。曲のデータは public/scores/<曲の番号>.json（曲を選んだときだけ読む）、曲の形にするのは core/scoreSong.js
// 一覧では json を読まずに、ここの長さ・★・楽器を出す。json や譜面の作り方を変えたら、tests/scores.test.js が食いちがいを教える

// 拍の数え方。beat = 1 拍の長さ（48 = 4 分音符。書いていなければ 48）、tri = 1 拍が 3 つに分かれる
//   first = 弱起の長さ、short = { 何番めの小節: 長さ }：もとの MIDI に弱起の小節が書いていなくて、小節の線がずれていた曲
//   rate = もとのテンポに掛ける数：もとの MIDI に速さが書いていなくて（4 分音符 = 60）、よく弾かれる速さとかけ離れていた曲
const THREE = { beat: 72, tri: true };
const HOW = {
  'aria-g': { beat: 24 }, barcarolle: THREE, 'brahms-komori': { first: 24 }, campanella: THREE, canon: { beat: 24 }, clair: THREE, elise: { beat: 24, first: 24, short: { 7: 48 } },
  figaro: { beat: 96 }, hungrhap2: { beat: 24 }, jupiter: { first: 48 }, kanpai: { beat: 24, rate: 1.4 }, lacrimosa: THREE, libertybell: THREE, mapleleaf: { first: 24 },
  moonlight1: { tri: true }, morning: THREE, 'nobara-werner': THREE, nocturne: THREE, onnagokoro: { beat: 24 }, pathetique: { beat: 24 }, shuyo: THREE, spring: { first: 24 },
  stars: { beat: 96 }, sugarplum: { beat: 24 }, toccata: { beat: 24 }, traumerei: { first: 48 }, 'turk-mozart': { first: 48, rate: 2 }, valkyrie: THREE, wakare: { beat: 24 },
  washington: THREE, winter: { rate: 0.64 }, yume3: { beat: 144, tri: true },
};

// 曲の番号・長さ（秒）・速さ・★（やさしい〜達人）・楽器
const FACTS = `
anitra 208 156 1,4,7,10 piano
aria-g 152 60 1,3,5,5 strings
barber 142 165 2,4,7,10 orch,pizz,bassoon,horn,timp,trombone,oboe,trumpet,clarinet,strings,flute
barcarolle 195 56 1,5,5,7 clarinet,flute,trumpet,oboe,bassoon,cbass,trombone,sax,tuba,timp,kit,horn
beet7-2 163 72 2,3,5,7 clarinet,horn,bassoon,oboe,strings,cbass,flute,timp,trumpet
bodaiju 147 70 1,3,8,8 piano,cello
brahms-komori 87 75 1,3,5,7 piano,violin
brand3 129 88 2,4,8,8 cembalo,strings,cbass
bridal 185 112 3,4,7,8 piano,choir,clarinet
campanella 168 67 1,6,9,10 piano
canon 144 80 2,3,6,7 cembalo,strings
carmen 117 138 3,6,6,10 piccolo,strings,orch,bassoon,cbass,timp,trombone,clarinet,flute,oboe,kit,horn,pizz,strhi
clair 117 40 1,3,4,5 piano
denen 165 140 3,6,8,10 strings,horn,cbass,bassoon,clarinet,oboe,flute,pizz
diesirae 111 147 2,3,5,9 choir,horn,trombone,pipeorgan,timp,bassoon,strings
donau 148 142 4,4,6,9 piano
eiyu 160 85 2,4,9,9 piano
elise 131 144 1,3,8,10 piano
entertainer 140 72 1,3,7,7 piano
farandole 64 120 3,4,6,8 trumpet,horn,trombone,tuba
farmer 58 100 2,4,7,9 piano,violin
figaro 147 140 3,6,6,10 strings,cbass,bassoon,oboe,horn,clarinet,flute,timp,trumpet
flowers 168 150 1,4,6,10 piano
gaisen 139 100 2,3,8,9 piccolo,orch,choir,strings,timp,trombone,horn,oboe,trumpet,bassoon,cbass,clarinet,flute,brass,pizz
genso 125 160 3,5,9,10 piano
gymnopedie 141 60 1,2,4,5 piano
habanera 207 72 2,4,6,7 strings,pizz,clarinet,flute,bassoon,kit,orch,choir,cbass,oboe,horn,strhi,timp,trumpet
hallelujah 211 110 3,4,6,8 strings,bassoon,cbass,oboe,flute,choir,tuba,trombone,horn,clarinet,trumpet,timp
hanayaka 137 220 2,5,9,9 piano
hungarian5 150 126 3,5,8,10 clarinet,flute,piano,violin
hungrhap2 170 160 2,5,7,10 piano
ieji 187 52 1,3,4,5 strings,timp,cbass,oboe,clarinet,bassoon,horn,flute,trombone,trumpet
jeteveux 168 114 3,4,7,10 piano,violin
joy 188 148 4,4,5,8 cbass,strings,bassoon,flute,oboe,clarinet,timp,horn,trumpet
jupiter 86 100 2,3,5,8 piano,harp,violin
k545 155 132 3,6,6,10 piano
kakumei 126 160 2,4,6,10 piano
kanpai 81 168 1,4,6,7 piano
lacrimosa 151 33 1,3,3,5 strings,bassoon,choir,horn,pipeorgan,trombone,timp
libertybell 191 133 3,3,7,9 piano
mapleleaf 144 120 2,5,10,10 piano
masu 130 75 2,4,6,7 piano,clarinet
mikansei 141 80 1,4,6,7 strings,cbass,pizz,oboe,clarinet,trombone,horn,bassoon,flute,timp,trumpet
minuet 116 150 2,4,6,10 piano
minute 90 280 4,6,7,10 piano
moonlight1 128 60 1,5,5,7 piano
moonlight3 108 160 2,4,7,10 piano
morning 115 50 1,4,5,7 piano,flute
mountainking 156 135 2,5,6,10 piano
nacht 118 120 4,5,8,9 strings
nobara 89 69 2,5,6,6 piano,oboe
nobara-werner 65 52 1,4,5,6 choir
nocturne 153 37 1,5,5,5 piano
onnagokoro 132 138 3,4,6,10 bassoon,strings,trombone,cbass,horn,clarinet,oboe,flute,piccolo,trumpet
pathetique 120 72 1,3,6,7 piano
pizzicato 137 90 2,4,7,8 pizz,glocken,kit
promenade 100 86 2,4,6,7 trumpet,trombone,horn,tuba,cbass,strings,oboe,bassoon,clarinet,pizz,flute,piccolo
radetzky 106 120 3,4,6,9 flute,piano,trombone,sax,clarinet
salut 170 72 1,3,5,7 piano
serenade 163 62 1,3,5,5 piano,violin
shuyo 185 70 2,6,6,9 bassoon,trumpet,oboe,clarinet,tuba,horn,choir,flute
slavonic 148 144 3,4,6,10 clarinet,piccolo,flute,oboe,cbass,sax,orch,timp,trombone,tuba,trumpet,bassoon,horn,kit,glocken
spring 172 115 3,5,9,10 strings,violin
stars 144 120 3,5,7,9 piano
sugarplum 105 115 4,5,8,10 piano
summer3 167 140 4,7,7,10 strings,strhi
swanlake 181 80 2,5,5,8 sax,marimba,clarinet,oboe,cbass,bassoon,piccolo,horn,timp,tuba,trombone,flute,trumpet
sym40 125 190 2,4,7,7 cbass,strings,flute,clarinet,bassoon,oboe,horn
tengoku 131 160 2,4,7,10 piano
thunder 152 152 2,4,6,10 piano
toccata 160 120 4,4,9,10 pipeorgan
toreador 48 120 3,4,7,8 piano,flute
traumerei 111 56 1,3,4,5 piano
trepak 70 144 1,4,7,10 trumpet,tuba,trombone,horn
turk-beethoven 118 105 4,5,7,9 piano
turk-mozart 64 120 2,6,10,10 piano
unmei 80 184 3,4,7,7 strings,cbass,clarinet,bassoon,oboe,timp,trombone,horn,flute
valkyrie 66 97 4,4,6,10 strings,clarinet,oboe,flute,piccolo,bassoon,horn,trumpet,strhi
wakare 119 50 3,4,5,8 piano
washington 152 120 3,3,7,9 piano
weddingmarch 140 150 2,3,6,8 pipeorgan
williamtell 194 152 2,4,7,10 trumpet,kit,pizz,bassoon,oboe,cbass,horn,timp,trombone,strings,clarinet,piccolo,flute,orch,piano,strhi
winter 169 90 2,4,8,9 strings,violin
yume3 145 48 2,4,8,8 piano
`;
// 大きさの倍率：書き出した音を測って（tests/shots/scores.mjs の「大きさ」）、ほかの曲の中央の値にそろえたもの
const GAINS = Object.fromEntries(`
anitra:1.33 aria-g:1.24 barber:1.41 barcarolle:1.45 beet7-2:0.75 bodaiju:1.25 brahms-komori:1.00 brand3:1.51 bridal:1.16 campanella:1.84 canon:1.84 carmen:0.86
clair:1.86 denen:1.38 diesirae:1.10 donau:1.38 eiyu:0.90 elise:1.50 entertainer:1.40 farandole:1.84 farmer:1.23 figaro:0.95 flowers:1.32 gaisen:1.29
genso:1.23 gymnopedie:1.89 habanera:1.15 hallelujah:1.00 hanayaka:1.24 hungarian5:1.07 hungrhap2:1.80 ieji:1.45 jeteveux:1.07 joy:1.62 jupiter:0.97 k545:1.38
kakumei:1.15 kanpai:1.37 lacrimosa:1.17 libertybell:1.27 mapleleaf:1.10 masu:1.53 mikansei:1.50 minuet:1.64 minute:1.02 moonlight1:1.66 moonlight3:1.19 morning:1.62
mountainking:1.48 nacht:1.80 nobara:1.53 nobara-werner:1.64 nocturne:2.14 onnagokoro:1.50 pathetique:1.88 pizzicato:1.93 promenade:1.30 radetzky:1.40 salut:1.48 serenade:0.73
shuyo:0.89 slavonic:1.36 spring:1.62 stars:1.22 sugarplum:1.27 summer3:1.82 swanlake:1.45 sym40:1.29 tengoku:1.12 thunder:1.24 toccata:2.75 toreador:1.32
traumerei:1.87 trepak:1.72 turk-beethoven:1.07 turk-mozart:1.24 unmei:1.01 valkyrie:1.24 wakare:1.82 washington:1.38 weddingmarch:1.32 williamtell:0.85 winter:1.48 yume3:1.75
`.trim().split(/\s+/).map((x) => x.split(':')).map(([id, gain]) => [id, Number(gain)]));

/** 曲の番号 → { sec, bpm, stars: [4 段], gain, insts, …HOW } */
export const SCORES = Object.fromEntries(FACTS.trim().split('\n').map((line) => {
  const [id, sec, bpm, stars, insts] = line.split(' ');
  return [id, { sec: Number(sec), bpm: Number(bpm), stars: stars.split(',').map(Number), gain: GAINS[id] ?? 1, insts: insts.split(','), ...HOW[id] }];
}));
export const howOf = (id) => HOW[id] ?? {};

/** 曲集に無かった 33 曲（題・読み・作曲者・種類・感じ） */
export const FRESH = [
  ['trepak', 'トレパーク（くるみ割り人形）', 'とれぱーく', 'チャイコフスキー（1892年）', 'C', 'dance'],
  ['sugarplum', '金平糖の踊り（くるみ割り人形）', 'こんぺいとうのおどり', 'チャイコフスキー（1892年）', 'C', 'hop'],
  ['flowers', '花のワルツ（くるみ割り人形）', 'はなのわるつ', 'チャイコフスキー（1892年）', 'C', 'waltz'],
  ['hungarian5', 'ハンガリー舞曲 第5番', 'はんがりーぶきょくだい5ばん', 'ブラームス（1869年）', 'C', 'dance'],
  ['beet7-2', '交響曲 第7番 第2楽章', 'こうきょうきょくだい7ばんだい2がくしょう', 'ベートーベン（1812年）', 'C', 'march'],
  ['denen', '交響曲 第6番「田園」', 'こうきょうきょくだい6ばんでんえん', 'ベートーベン（1808年）', 'C', 'flow'],
  ['moonlight1', '月光 第1楽章', 'げっこうだい1がくしょう', 'ベートーベン（1801年）', 'C', 'slow'],
  ['moonlight3', '月光 第3楽章', 'げっこうだい3がくしょう', 'ベートーベン（1801年）', 'C', 'dance'],
  ['toccata', 'トッカータとフーガ ニ短調', 'とっかーたとふーがにたんちょう', 'バッハ（1704年ごろ）', 'C', 'grand'],
  ['brand3', 'ブランデンブルク協奏曲 第3番', 'ぶらんでんぶるくきょうそうきょくだい3ばん', 'バッハ（1721年）', 'C', 'flow'],
  ['winter', '「四季」より 冬', 'しきよりふゆ', 'ヴィヴァルディ（1725年）', 'C', 'grand'],
  ['summer3', '「四季」より 夏 第3楽章', 'しきよりなつだい3がくしょう', 'ヴィヴァルディ（1725年）', 'C', 'dance'],
  ['hallelujah', 'ハレルヤ・コーラス', 'はれるやこーらす', 'ヘンデル（1741年）', 'C', 'grand'],
  ['lacrimosa', 'ラクリモーサ（レクイエム）', 'らくりもーさ', 'モーツァルト（1791年）', 'C', 'sway'],
  ['diesirae', '怒りの日（レクイエム）', 'いかりのひ', 'モーツァルト（1791年）', 'C', 'grand'],
  ['figaro', '「フィガロの結婚」序曲', 'ふぃがろのけっこんじょきょく', 'モーツァルト（1786年）', 'C', 'dance'],
  ['promenade', 'プロムナード（展覧会の絵）', 'ぷろむなーど', 'ムソルグスキー（1874年）', 'C', 'grand'],
  ['anitra', 'アニトラの踊り（ペール・ギュント）', 'あにとらのおどり', 'グリーグ（1875年）', 'C', 'waltz'],
  ['thunder', '雷鳴と稲妻', 'らいめいといなずま', 'ヨハン・シュトラウス2世（1868年）', 'C', 'dance'],
  ['pizzicato', 'ピチカート・ポルカ', 'ぴちかーとぽるか', 'ヨハン＆ヨーゼフ・シュトラウス（1869年）', 'C', 'hop'],
  ['campanella', 'ラ・カンパネラ', 'らかんぱねら', 'リスト（1851年）', 'C', 'flow'],
  ['hungrhap2', 'ハンガリー狂詩曲 第2番', 'はんがりーきょうしきょくだい2ばん', 'リスト（1847年）', 'C', 'dance'],
  ['kakumei', '革命のエチュード', 'かくめいのえちゅーど', 'ショパン（1831年）', 'C', 'grand'],
  ['eiyu', '英雄ポロネーズ', 'えいゆうぽろねーず', 'ショパン（1842年）', 'C', 'grand'],
  ['genso', '幻想即興曲', 'げんそうそっきょうきょく', 'ショパン（1834年ごろ）', 'C', 'flow'],
  ['hanayaka', '華麗なる大円舞曲', 'かれいなるだいえんぶきょく', 'ショパン（1833年）', 'C', 'waltz'],
  ['barber', '「セビリアの理髪師」序曲', 'せびりあのりはつしじょきょく', 'ロッシーニ（1816年）', 'C', 'dance'],
  ['valkyrie', 'ワルキューレの騎行', 'わるきゅーれのきこう', 'ワーグナー（1856年）', 'C', 'grand'],
  ['mikansei', '交響曲「未完成」', 'こうきょうきょくみかんせい', 'シューベルト（1822年）', 'C', 'sway'],
  ['slavonic', 'スラヴ舞曲 第9番', 'すらぶぶきょくだい9ばん', 'ドヴォルザーク（1886年）', 'C', 'dance'],
  ['stars', '星条旗よ永遠なれ', 'せいじょうきよえいえんなれ', 'スーザ（1896年）', 'M', 'dance'],
  ['libertybell', '自由の鐘', 'じゆうのかね', 'スーザ（1893年）', 'M', 'dance'],
  ['clair', '月の光', 'つきのひかり', 'ドビュッシー（1905年）', 'C', 'slow'],
].map(([id, title, yomi, by, genre, feel]) => ({ id, title, yomi, by, genre, feel }));
