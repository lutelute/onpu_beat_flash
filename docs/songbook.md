# 曲集について

`src/data/songbook.js` の曲は、どれも著作者の権利が切れた曲か、民謡・わらべうた・作曲者不詳の古い曲です。

- 日本では作曲者が 1967 年までに亡くなっていて、アメリカでは 1931 年までに発表された曲だけを入れています。
- 歌詞は入れていません（曲は古くても、歌詞には権利が残っているものがあるため）。
- 題は、日本でよく知られた呼び名です。

## 元にしたもの

- 旋律と和音の多く：kalz2q さんの [gakufu](https://github.com/kalz2q/gakufu)（MIT License）。速さ・拍の数え方・曲の感じを、このゲームに合わせて直しました。
- トルコ行進曲（モーツァルト）・K.545・山の魔王の宮殿にて・トロイメライ・G線上のアリア・子犬のワルツ・ノクターン 第2番・結婚行進曲・ジ・エンターテイナー・メープルリーフ・ラグ・カルメンの 2 曲・ワシントン・ポスト：旋律の音と和音の動きを、[Mutopia Project](https://www.mutopiaproject.org/) の楽譜で確かめました（楽譜を作った方：Rune Zedeler, Chris Sawer, Alejandro Sierra, Coyau, Ying-Chun Liu, jeff covey, Magnus Lewis-Smith, Renato Biolcati Rinaldi, Alexander Brock, Alex O'S）。
- `auto` の付いた曲の和音は、旋律に合わせて機械で付けたものです（いまは 1 曲も無い）。
- 2.12.0 で、旋律の長い音と半音でぶつかっていた和音を、31 曲で直しました（よく歌われる伴奏の和音か、日本の音階の曲では根音と五度だけに。`5` の付いた和音）。数え方は `tests/lib/harmony.js`。

## 全パートの曲

クラシックと行進曲の 84 曲は、もとの楽譜の全部のパートが入ったデータ（`public/scores/<曲の番号>.json`）で鳴らします。どれも作曲者の権利が切れた曲で、データは下のもとから `scripts/make-scores.py` で作りました（長い曲は一部分。楽器の割り当て・強さ・音の間引きを変えています）。

- **CC BY-SA のもとから作った曲のデータは、同じ CC BY-SA で使えます**（春・G線上のアリア・ワシントン・ポスト・月光 第1楽章・月光 第3楽章・冬）。
- PDMX は Long・Novack・Berg-Kirkpatrick・McAuley のデータ集（CC BY 4.0、https://zenodo.org/records/15571083 ）で、1 曲ずつの楽譜は、作った人が CC0 かパブリックドメインにしたものです。
- 拍の数え方・弱起・速さの直しは `src/data/scores.js` の `HOW` にあります。もとに弱起の小節が書かれていなかった 7 曲（ブラームスの子守歌・エリーゼのために・木星・メープルリーフ・ラグ・春・トロイメライ・トルコ行進曲〔モーツァルト〕）は小節の線を引き直し、速さが書かれていなかった 3 曲（トルコ行進曲〔モーツァルト〕・乾杯の歌・冬）は、よく弾かれる速さにしました。
- 1 枚にまとめたオフライン版では、前からある 51 曲は短い形（旋律と和音）のままで、足した 33 曲は出ません。

| 番号 | 曲 | もと | 使ってよい条件 | 作った人 |
| --- | --- | --- | --- | --- |
| swanlake | 白鳥の湖 | [PDMX](https://musescore.com/score/5969235) | CC0 |  |
| gymnopedie | ジムノペディ 第1番 | [Mutopia Project](https://www.mutopiaproject.org/ftp/SatieE/gymnopedie_1/) | パブリックドメイン |  |
| kanpai | 乾杯の歌 | [Mutopia Project](https://www.mutopiaproject.org/ftp/VerdiG/Traviata_02/) | パブリックドメイン |  |
| farandole | ファランドール | [PDMX](https://musescore.com/score/5857658) | CC0 |  |
| brahms-komori | ブラームスの子守歌 | [OpenScore Lieder](https://github.com/OpenScore/Lieder) | CC0 |  |
| serenade | セレナーデ（シューベルト） | [OpenScore Lieder](https://github.com/OpenScore/Lieder) | CC0 |  |
| onnagokoro | 女心の歌 | [PDMX](https://musescore.com/score/5664313) | CC0 |  |
| jeteveux | ジュ・トゥ・ヴ | [OpenScore Lieder](https://github.com/OpenScore/Lieder) | CC0 |  |
| bodaiju | 菩提樹 | [OpenScore Lieder](https://github.com/OpenScore/Lieder) | CC0 |  |
| nobara | 野ばら（シューベルト） | [Mutopia Project](https://www.mutopiaproject.org/ftp/SchubertF/D257/SchubertF-D257-Heidenroeslein/) | パブリックドメイン |  |
| masu | ます | [Mutopia Project](https://www.mutopiaproject.org/ftp/SchubertF/D550/forelle/) | パブリックドメイン |  |
| donau | 美しく青きドナウ | [PDMX](https://musescore.com/score/114435) | CC0 |  |
| traumerei | トロイメライ | [Mutopia Project](https://www.mutopiaproject.org/ftp/SchumannR/O15/SchumannOp15No07/) | パブリックドメイン |  |
| sym40 | 交響曲 第40番 | [PDMX](https://musescore.com/score/3291171) | CC0 |  |
| barcarolle | ホフマンの舟歌 | [PDMX](https://musescore.com/score/5481954) | CC0 |  |
| canon | カノン | [PDMX](https://musescore.com/score/1632191) | CC0 |  |
| carmen | カルメン前奏曲 | [PDMX](https://musescore.com/score/1251626) | パブリックドメイン |  |
| toreador | 闘牛士の歌（カルメン） | [PDMX](https://musescore.com/score/84845) | パブリックドメイン |  |
| habanera | ハバネラ（カルメン） | [PDMX](https://musescore.com/score/1832781) | パブリックドメイン |  |
| minute | 子犬のワルツ | [Mutopia Project](https://www.mutopiaproject.org/ftp/ChopinFF/O64/chopin_valse_op64_no1/) | パブリックドメイン |  |
| turk-mozart | トルコ行進曲（モーツァルト） | [Mutopia Project](https://www.mutopiaproject.org/ftp/MozartWA/KV331/KV331_3_RondoAllaTurca/) | パブリックドメイン |  |
| spring | 「四季」より 春 | [Mutopia Project](https://www.mutopiaproject.org/ftp/VivaldiA/O8/spring/) | CC BY-SA 3.0 | 匿名 |
| aria-g | G線上のアリア | [Mutopia Project](https://www.mutopiaproject.org/ftp/BachJS/BWV1068/bach-air/) | CC BY-SA 3.0 | jeff covey |
| wakare | 別れの曲 | [PDMX](https://musescore.com/score/6075555) | CC0 |  |
| yume3 | 愛の夢 第3番 | [PDMX](https://musescore.com/score/1578986) | CC0 |  |
| shuyo | 主よ、人の望みの喜びよ | [PDMX](https://musescore.com/score/3804286) | パブリックドメイン |  |
| washington | ワシントン・ポスト | [Mutopia Project](https://www.mutopiaproject.org/ftp/SousaJP/sousa_washington_post/) | CC BY-SA 3.0 | Renato Biolcati Rinaldi |
| k545 | ピアノソナタ K.545 | [PDMX](https://musescore.com/score/110272) | CC0 |  |
| nocturne | ノクターン 第2番 | [PDMX](https://musescore.com/score/5575313) | CC0 |  |
| morning | 朝（ペール・ギュント） | [PDMX](https://musescore.com/score/5842106) | CC0 |  |
| radetzky | ラデツキー行進曲 | [PDMX](https://musescore.com/score/153800) | CC0 |  |
| entertainer | ジ・エンターテイナー | [Mutopia Project](https://www.mutopiaproject.org/ftp/JoplinS/entertainer/) | パブリックドメイン |  |
| mapleleaf | メープルリーフ・ラグ | [Mutopia Project](https://www.mutopiaproject.org/ftp/JoplinS/maple/) | パブリックドメイン |  |
| mountainking | 山の魔王の宮殿にて | [PDMX](https://musescore.com/score/6333927) | CC0 |  |
| weddingmarch | 結婚行進曲 | [PDMX](https://musescore.com/score/6335457) | CC0 |  |
| elise | エリーゼのために | [Mutopia Project](https://www.mutopiaproject.org/ftp/BeethovenLv/WoO59/fur_Elise_WoO59/) | パブリックドメイン |  |
| pathetique | 悲愴 第2楽章 | [Mutopia Project](https://www.mutopiaproject.org/ftp/BeethovenLv/O13/pathetique-2/) | パブリックドメイン |  |
| farmer | 楽しき農夫 | [PDMX](https://musescore.com/score/5843892) | CC0 |  |
| unmei | 運命 | [PDMX](https://musescore.com/score/6320597) | CC0 |  |
| bridal | 婚礼の合唱 | [PDMX](https://musescore.com/score/43724) | CC0 |  |
| williamtell | ウィリアム・テル序曲 | [PDMX](https://musescore.com/score/2522981) | CC0 |  |
| gaisen | 「アイーダ」凱旋行進曲 | [PDMX](https://musescore.com/score/6031714) | CC0 |  |
| turk-beethoven | トルコ行進曲（ベートーベン） | [PDMX](https://musescore.com/score/5890181) | CC0 |  |
| ieji | 家路（「新世界より」） | [PDMX](https://musescore.com/score/1509871) | パブリックドメイン |  |
| jupiter | 木星（「惑星」より） | [Mutopia Project](https://www.mutopiaproject.org/ftp/HolstGT/Thaxted/) | パブリックドメイン |  |
| nobara-werner | 野ばら（ウェルナー） | [Mutopia Project](https://www.mutopiaproject.org/ftp/WernerH/Heidenroeslein/) | CC BY 4.0 | Klaus Rettinghaus |
| tengoku | 天国と地獄 | [PDMX](https://musescore.com/score/5262237) | CC0 |  |
| salut | 愛の挨拶 | [PDMX](https://github.com/NobiDevs/keyframe-library) | CC0 またはパブリックドメイン |  |
| joy | よろこびの歌 | [PDMX](https://musescore.com/score/5942325) | CC0 |  |
| nacht | アイネ・クライネ・ナハトムジーク | [PDMX](https://musescore.com/score/2225101) | CC0 |  |
| minuet | メヌエット ト長調 | [PDMX](https://musescore.com/score/6293498) | CC0 |  |
| trepak | トレパーク（くるみ割り人形） | [PDMX](https://musescore.com/score/5901395) | CC0 |  |
| sugarplum | 金平糖の踊り（くるみ割り人形） | [PDMX](https://musescore.com/score/4667306) | CC0 |  |
| flowers | 花のワルツ（くるみ割り人形） | [PDMX](https://musescore.com/score/1460071) | CC0 |  |
| hungarian5 | ハンガリー舞曲 第5番 | [PDMX](https://musescore.com/score/2706286) | CC0 |  |
| beet7-2 | 交響曲 第7番 第2楽章 | [Hauptstimme（OpenScore）](https://github.com/MarkGotham/Hauptstimme) | CC0 |  |
| denen | 交響曲 第6番「田園」 | [PDMX](https://musescore.com/score/1172761) | CC0 |  |
| moonlight1 | 月光 第1楽章 | [Mutopia Project](https://www.mutopiaproject.org/ftp/BeethovenLv/O27/moonlight/) | CC BY-SA 2.5 | Mutopia Project の協力者 |
| moonlight3 | 月光 第3楽章 | [Mutopia Project](https://www.mutopiaproject.org/ftp/BeethovenLv/O27/moonlight/) | CC BY-SA 2.5 | Mutopia Project の協力者 |
| toccata | トッカータとフーガ ニ短調 | [Mutopia Project](https://www.mutopiaproject.org/ftp/BachJS/BWV565/ToccataFugue/) | パブリックドメイン |  |
| brand3 | ブランデンブルク協奏曲 第3番 | [PDMX](https://musescore.com/score/4927174) | CC0 |  |
| winter | 「四季」より 冬 | [Mutopia Project](https://www.mutopiaproject.org/ftp/VivaldiA/O8/winter/) | CC BY-SA 3.0 | 匿名 |
| summer3 | 「四季」より 夏 第3楽章 | [PDMX](https://musescore.com/score/5573287) | CC0 |  |
| hallelujah | ハレルヤ・コーラス | [PDMX](https://musescore.com/score/1527131) | CC0 |  |
| lacrimosa | ラクリモーサ（レクイエム） | [PDMX](https://musescore.com/score/5520570) | CC0 |  |
| diesirae | 怒りの日（レクイエム） | [PDMX](https://musescore.com/score/2733156) | CC0 |  |
| figaro | 「フィガロの結婚」序曲 | [PDMX](https://musescore.com/score/6288887) | CC0 |  |
| promenade | プロムナード（展覧会の絵） | [PDMX](https://musescore.com/score/6160938) | CC0 |  |
| anitra | アニトラの踊り（ペール・ギュント） | [PDMX](https://musescore.com/score/147716) | CC0 |  |
| thunder | 雷鳴と稲妻 | [Mutopia Project](https://www.mutopiaproject.org/ftp/StraussJJ/O324/blitz/) | パブリックドメイン |  |
| pizzicato | ピチカート・ポルカ | [PDMX](https://musescore.com/score/3756771) | パブリックドメイン |  |
| campanella | ラ・カンパネラ | [PDMX](https://musescore.com/score/5570847) | CC0 |  |
| hungrhap2 | ハンガリー狂詩曲 第2番 | [PDMX](https://musescore.com/score/6401484) | CC0 |  |
| kakumei | 革命のエチュード | [PDMX](https://musescore.com/score/6275940) | CC0 |  |
| eiyu | 英雄ポロネーズ | [PDMX](https://musescore.com/score/1800506) | CC0 |  |
| genso | 幻想即興曲 | [PDMX](https://musescore.com/score/4997558) | CC0 |  |
| hanayaka | 華麗なる大円舞曲 | [PDMX](https://musescore.com/score/5833250) | CC0 |  |
| barber | 「セビリアの理髪師」序曲 | [PDMX](https://musescore.com/score/2540876) | CC0 |  |
| valkyrie | ワルキューレの騎行 | [PDMX](https://musescore.com/score/5081082) | CC0 |  |
| mikansei | 交響曲「未完成」 | [PDMX](https://musescore.com/score/5126660) | CC0 |  |
| slavonic | スラヴ舞曲 第9番 | [PDMX](https://musescore.com/score/6353246) | CC0 |  |
| stars | 星条旗よ永遠なれ | [Mutopia Project](https://www.mutopiaproject.org/ftp/SousaJP/TheStarsAndStripesForever/) | パブリックドメイン |  |
| libertybell | 自由の鐘 | [Mutopia Project](https://www.mutopiaproject.org/ftp/SousaJP/TheLibertyBell/) | パブリックドメイン |  |
| clair | 月の光 | [Mutopia Project](https://www.mutopiaproject.org/ftp/DebussyC/L75/debussy_Ste_Bergamesq_Clair/) | パブリックドメイン |  |

## gakufu のライセンス

```
MIT License

Copyright (c) 2020 kalz2q

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
