// 2.11.0 の、歌謡曲ふうのバンドの編曲の指紋（tests/bandKeep.test.js）。曲の番号:sha256 の頭 8 文字（数は小数 6 桁に丸めてから）。わざと変えるのでなければ、書き替えない
export const PRINTS = Object.fromEntries(`
twinkle:9c9ec401 mary:935499c9 frog:87cb9cd3 joy:7592ac36 butterfly:345c0fea london:6c826a34 jingle:2307b04d minuet:01ad9821 nacht:58648481 furusato:210fe2d3
haru-ga-kita:9196e981 haru-no-ogawa:f01de37b oborozukiyo:86df7261 momiji:b7b84bcf momotaro:15fe4ef5 urashima:4f540ffb kintaro:102f01fc hanasaka:65af504f issun:932177f3
ushiwaka:28f094be usagi-kame:0dd1d5fc chatsumi:62d7ad64 muramatsuri:c56cd76f mushi:fbd3d07a umi-no-ko:3923c8d1 fujisan:a0e119ea koinobori-iraka:6a2749a2
koinobori:9f359d65 katatsumuri:e5320ee2 yuki:c9edbe2e hato:b32cf9d7 kouma:a0afebaf kakashi:afb0911c tsuki:8fa41ff5 tako:a855a03b kajiya:793bf92d kisha:f885f335
fuyugeshiki:0f53afdb fuyu-no-yoru:5adbfc6a umi-matsubara:ef821033 oshogatsu:3933636d kojo:e6235146 hana:fa77a7ae hakone:01727822 yuyake:6453d59b yurikago:8d53848d
dokokade:d331a941 nanatsu:fe40f27c akaikutsu:f77c904e aoime:4d41a5cc jugoya:11e7b832 akatombo:c1e82039 konomichi:2f0d812c pechka:92014132 machiboke:76a177db
shabondama:2935bbd1 teruteru:6a38c1fb shojoji:94910616 amefuri-otsuki:30dac461 amefuri:98032cd3 seikurabe:00e11ed7 katatataki:20c60702 usagi-dance:5bbd276c
koganemushi:a3aefc87 anomachi:b14dca54 sunayama:5db76498 mari:3d7cb1ff gondola:03095423 katyusha-uta:007e4cda kutsu:f4d9a50e shikararete:6748099e
hamachidori:c82bccd2 haruyo:16d615a4 suzume:ba8ac140 hamabe:4bfca2a4 kanariya:15c51152 akaitori:b8c674a1 donguri:cdddc7db tonbi:5eea2949 soshunfu:4bf1c534
yoimachi:c31dd227 sabaku:da21f069 natsuwakinu:65aa4849 tetsudo:5f278569 minato:b0cdaec1 ichigatsu:dfaf3a97 omocha:88698e62 tennen:c8adb6a0 biwako:44766761
gion:256f9065 aogeba:b815544c hotaru:ae72d474 hanyu:349183a3 chigusa:a64e5f24 ryoshu:832b3597 haika:df169b1f fuyuseiza:5874b61b kokyo-sora:7ee44a3c
tokyobushi:b3339798 sakura:4362888c usagi:39cfae9a hiraita:ba5ca8fa kagome:4d24fc97 toryanse:a89a74cf zuizui:7587314f hotarukoi:d44d24a4 antagata:9a35414f
edo-komori:1ed42f55 itsuki:0f9e64b0 chugoku-komori:2162929f kazoeuta:c39b98a2 nihonbashi:5604d278 musunde:7a83ab66 bunbun:04bbaf44 kogitsune:0624235d
ongakuka:4b69585a kakkou:8532439c gonbe:2795b331 alps:b3a4e10a furudokei:67733932 clarinet:768ec661 senro:1856ee46 makiba-donald:94e91f69 neko:f55e87ad
auralee:f45ce54e camptown:1de91947 susanna:248a9580 swanee:f59c9237 kentucky:47623022 blackjoe:c1c0a448 jeanie:7066b299 yumeji:5174bed1 chairo:a6441c65
bonnie:600e398c annie:b41cf233 lochlomond:468a2db6 londonderry:99b0c6a9 greensleeves:90704465 scarborough:45750a45 amazing:4470ea57 range:6c0e5c84
clementine:eb2b9427 saints:47505ffb johnny:6b21a8be turkey:ccd4f32e michael:18dec5b2 maggie:b91ad5be longago:711df432 sasayaki:da17e1f2 alohaoe:ff082293
cucaracha:5352df3e cielito:3e34d3d7 paloma:2690a9db santalucia:0f0d2e1e osolemio:47c11e43 funiculi:2e733db2 sorrento:7b37c862 troika:213dd13b isshukan:4082851d
korobeiniki:e2e8af51 kalinka:ab143a4f razin:d87f065e volga:7599bea2 sarafan:693d13c2 omakiba:83b3a5ff mori-e:0dd825c2 vreneli:6e148b02 moero:7c44ac18
lorelei:90ccc178 arirang:1d52d482 toraji:90bc0636 rasa:3814dc19 kiyoshi:31df846b morobito:162494b8 hiiragi:77c1dcb2 omedeto:c0c71cde mominoki:60cdcb94
kaminomiko:9f89b4f6 arano:96c456a7 makibito:9fc20f09 unmei:0355a539 elise:1e60fd52 turk-beethoven:eef0347d pathetique:12071f7c spring:2fe22516 gaisen:9f2dcdb1
kanpai:e4434f7a onnagokoro:63d404f2 habanera:7d96d2b7 farandole:6744f4aa ieji:dce30481 morning:4b59f2d0 donau:e13ecea9 donau-sazanami:10bece09
gymnopedie:2ba9fbcc jeteveux:55f02131 jupiter:1ba855cb salut:327d0c3a wakare:80cfc29a yume3:7a4f6f7d farmer:0f9e0880 spring-mendel:89390eaf masu:7c47ee47
nobara:8e7a8ac0 serenade:0e060b08 bodaiju:aee9f819 nobara-werner:fc433b6f brahms-komori:9747cb31 shuyo:d946e409 amaryllis:3fcc6c31 barcarolle:8d1654ed
turk-mozart:e82c1c80 k545:6107720a mountainking:20435707 traumerei:7fe4f5af aria-g:8e74096b minute:00343a2a nocturne:b2ac192e entertainer:2669fce0
mapleleaf:78dc1494 carmen:a8705443 toreador:5ff23340 canon:cc53c2aa sym40:6b708933 surprise:0c133fa1 swanlake:9cbbe932 tengoku:cb04102d csikos:2c9aa2c3
radetzky:51204d53 toysoldier:2e17bdfd ifudodo:44a66866 weddingmarch:ba32afe4 washington:ce4d461a williamtell:28ccc1fe bridal:95ccd4f6
`.trim().split(/\s+/).map((x) => x.split(':')));
/** 2.12.0 で、和音か編成を直した曲 */
export const REHARMONIZED = [
  // 全パートの楽譜が無かったクラシックと行進曲（編成も変えた）
  'donau-sazanami', 'ifudodo', 'toysoldier', 'amaryllis', 'csikos', 'spring-mendel', 'surprise',
  // 旋律と和音がぶつかっていた歌
  'edo-komori', 'kazoeuta', 'jugoya', 'kaminomiko', 'sakura', 'auralee', 'kojo', 'razin', 'gion', 'mori-e', 'umi-no-ko', 'tennen', 'nihonbashi', 'umi-matsubara', 'koinobori', 'kakashi',
  'sasayaki', 'akaikutsu', 'haru-no-ogawa', 'longago', 'clarinet', 'santalucia', 'kakkou', 'nanatsu', 'gonbe', 'kanariya', 'chugoku-komori', 'tsuki', 'kutsu', 'oshogatsu', 'omakiba',
];
