# 曲集について

`src/data/songbook.js` の曲は、どれも著作者の権利が切れた曲か、民謡・わらべうた・作曲者不詳の古い曲です。

- 日本では作曲者が 1967 年までに亡くなっていて、アメリカでは 1931 年までに発表された曲だけを入れています。
- 歌詞は入れていません（曲は古くても、歌詞には権利が残っているものがあるため）。
- 題は、日本でよく知られた呼び名です。

## 元にしたもの

- 旋律と和音の多く：kalz2q さんの [gakufu](https://github.com/kalz2q/gakufu)（MIT License）。速さ・拍の数え方・曲の感じを、このゲームに合わせて直しました。
- トルコ行進曲（モーツァルト）・K.545・山の魔王の宮殿にて・トロイメライ・G線上のアリア・子犬のワルツ・ノクターン 第2番・結婚行進曲・ジ・エンターテイナー・メープルリーフ・ラグ・カルメンの 2 曲・ワシントン・ポスト：旋律の音と和音の動きを、[Mutopia Project](https://www.mutopiaproject.org/) の楽譜で確かめました（楽譜を作った方：Rune Zedeler, Chris Sawer, Alejandro Sierra, Coyau, Ying-Chun Liu, jeff covey, Magnus Lewis-Smith, Renato Biolcati Rinaldi, Alexander Brock, Alex O'S）。
- `auto` の付いた曲の和音は、旋律に合わせて機械で付けたものです（いまは 1 曲も無い）。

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
