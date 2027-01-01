// 2.11.0 の、歌謡曲ふうのバンドの編曲の指紋（tests/bandKeep.test.js）。曲の番号:sha256 の頭 8 文字。わざと変えるのでなければ、書き替えない
export const PRINTS = Object.fromEntries(`
twinkle:6ba2e726 mary:0c9d9d50 frog:42d2a7cd joy:80952145 butterfly:c8cce51b london:77bd6e78 jingle:0c5610cb minuet:df139de5 nacht:1f9575cf furusato:37315c28
haru-ga-kita:4aaac048 haru-no-ogawa:55dda940 oborozukiyo:0d7c8cae momiji:75ed66bb momotaro:575deb71 urashima:7e96a839 kintaro:34bb40c6 hanasaka:512e5bde issun:3e86f5b0
ushiwaka:934223e8 usagi-kame:7e097ebf chatsumi:0beb86c8 muramatsuri:d3bb8238 mushi:f2c49fee umi-no-ko:aa97929c fujisan:5619fd8b koinobori-iraka:90b24372
koinobori:4ce72219 katatsumuri:470550e9 yuki:80717932 hato:2d0a4350 kouma:453f0a19 kakashi:1e376d44 tsuki:4e38010c tako:5eba242d kajiya:03eff3b6 kisha:cbd5e459
fuyugeshiki:ce2deca2 fuyu-no-yoru:43f78d14 umi-matsubara:1fc7045c oshogatsu:efaf42e0 kojo:5b9092fa hana:44ef095d hakone:13e60fae yuyake:83d86740 yurikago:c9bd5211
dokokade:538b3eb9 nanatsu:0a70dc5b akaikutsu:b8f55e03 aoime:3d8e2cfe jugoya:6c9d2c35 akatombo:13e0ec01 konomichi:36c52ca4 pechka:007aa25c machiboke:a5f84e71
shabondama:dde84e54 teruteru:575f8e21 shojoji:fe476016 amefuri-otsuki:d8be0a44 amefuri:14496f67 seikurabe:bc0959e2 katatataki:0b9e0332 usagi-dance:4f143796
koganemushi:6805c25e anomachi:9b796489 sunayama:102300dd mari:dbac888a gondola:49677e7b katyusha-uta:d6739fed kutsu:aa494a8e shikararete:3dfc5887
hamachidori:c28e9246 haruyo:e18e513e suzume:b19007dd hamabe:0ddc8d58 kanariya:47478ce8 akaitori:1132e2e7 donguri:eb78a67b tonbi:2aa607e6 soshunfu:b5c5ef88
yoimachi:77e3ce23 sabaku:cb39bce8 natsuwakinu:3fdbf894 tetsudo:974ed298 minato:236500e7 ichigatsu:38bb8234 omocha:dd6b5282 tennen:5a229d42 biwako:e74a6cc6
gion:b9c1f465 aogeba:76af4185 hotaru:67a59f9f hanyu:e6e98f85 chigusa:476f1237 ryoshu:96c15479 haika:6c40d641 fuyuseiza:5c46d5f1 kokyo-sora:c584d3f4
tokyobushi:f45071bd sakura:622b5699 usagi:3cf6aa41 hiraita:94e691d7 kagome:e8707d57 toryanse:46100e6c zuizui:850d2ceb hotarukoi:714f6b7d antagata:15344126
edo-komori:96e50cb7 itsuki:eb125f73 chugoku-komori:2f873872 kazoeuta:b4029a88 nihonbashi:8084c4e7 musunde:c6a93029 bunbun:57bc92fd kogitsune:4d617638
ongakuka:f44be57e kakkou:cc86b150 gonbe:0f95ca97 alps:dbaa31ac furudokei:e98a5cb2 clarinet:d12ea575 senro:83f67929 makiba-donald:7a91fe23 neko:6f3a9c51
auralee:0d615ed3 camptown:66159a0d susanna:11c8cf63 swanee:a127243a kentucky:d12f943e blackjoe:5940b63e jeanie:a7950d39 yumeji:cc267448 chairo:f28a13b6
bonnie:d811a7b4 annie:3a9db1bb lochlomond:1a7f16db londonderry:0b24f963 greensleeves:b1d58d5c scarborough:0aafd2c0 amazing:946961f3 range:ad683a22
clementine:66fa8b42 saints:5c8ce915 johnny:b4e3fa9a turkey:20ba3c52 michael:5a4e0e50 maggie:e7f268ed longago:6ce11f93 sasayaki:8cf4b0f4 alohaoe:1493f66e
cucaracha:f675416b cielito:f3489139 paloma:f592291e santalucia:9e227092 osolemio:eec380b4 funiculi:3dc558c8 sorrento:f1a2fc03 troika:372fe839 isshukan:fcc7bebb
korobeiniki:fc9add31 kalinka:5943386a razin:3549ea11 volga:aea0c376 sarafan:92908a2f omakiba:4833db4f mori-e:e9a44d26 vreneli:deda5d12 moero:9ea14818
lorelei:d8b4d877 arirang:2f7bbadd toraji:3dd7dc74 rasa:1bcaa2dc kiyoshi:03249e96 morobito:3026507a hiiragi:73c61cdf omedeto:fc4c2893 mominoki:2f5e6d1f
kaminomiko:fbc94210 arano:667773d8 makibito:55c2c142 unmei:f04de579 elise:54c43443 turk-beethoven:209a08c4 pathetique:a54c7582 spring:f6062e6c gaisen:67060c28
kanpai:42c2ba93 onnagokoro:8b469c96 habanera:53281a15 farandole:b8a304a8 ieji:caae63fc morning:c823a7a1 donau:fb133c4b donau-sazanami:a29e0e47
gymnopedie:f72509f1 jeteveux:c374af40 jupiter:f9d86133 salut:ca6b9eca wakare:04c9dc7e yume3:2a83b318 farmer:59195adc spring-mendel:12f9f06d masu:222e00ec
nobara:ac55ee9c serenade:190ce449 bodaiju:fdf09b0b nobara-werner:d90be0e6 brahms-komori:41d19661 shuyo:379ed78d amaryllis:083fa5f3 barcarolle:d750c3de
turk-mozart:41f05155 k545:b17acdb7 mountainking:a36e8dfb traumerei:f19c48d9 aria-g:0971aa69 minute:bfdabe6b nocturne:df9a5583 entertainer:b9c236d9
mapleleaf:f9e7edc9 carmen:a80ee02f toreador:7f4a0240 canon:a4c60003 sym40:7fcf1121 surprise:2006f748 swanlake:6767c4c3 tengoku:a7fcc3d7 csikos:f2c58abf
radetzky:132fd220 toysoldier:0f7331e6 ifudodo:bb0c2f34 weddingmarch:4e9ade3f washington:58fcf0a4 williamtell:ac63fc18 bridal:b2e02771
`.trim().split(/\s+/).map((x) => x.split(':')));
/** 2.12.0 で、和音か編成を直した曲 */
export const REHARMONIZED = [
  // 全パートの楽譜が無かったクラシックと行進曲（編成も変えた）
  'donau-sazanami', 'ifudodo', 'toysoldier', 'amaryllis', 'csikos', 'spring-mendel', 'surprise',
  // 旋律と和音がぶつかっていた歌
  'edo-komori', 'kazoeuta', 'jugoya', 'kaminomiko', 'sakura', 'auralee', 'kojo', 'razin', 'gion', 'mori-e', 'umi-no-ko', 'tennen', 'nihonbashi', 'umi-matsubara', 'koinobori', 'kakashi',
  'sasayaki', 'akaikutsu', 'haru-no-ogawa', 'longago', 'clarinet', 'santalucia', 'kakkou', 'nanatsu', 'gonbe', 'kanariya', 'chugoku-komori', 'tsuki', 'kutsu', 'oshogatsu', 'omakiba',
];
