# 太鼓ビートの楽器の音

`public/sounds/` の音は、**MuseScore_General SoundFont**（MIT License。Copyright © 2018-2021 S. Christian Collins ほか）の楽器を、1 音ずつ書き出して mp3 にしたものです。ライセンスの全文と、元になった音の出典は [public/sounds/LICENSE.txt](../public/sounds/LICENSE.txt) にあります。

## 中身

- 楽器 37 種（`piano.mp3` など）と、打楽器 5 組（`kit`・`brush`・`orch`・`e808`・`dance`）。モノラルで、合わせて 13MB ほど。1 曲で使うのは 7 種まで
- `index.json`：置き場の一覧。`files.<名前>` は `[高さか呼び名, はじまりの秒, 長さの秒, はじめの 0.3 秒の強さ]` の並び。`hold` は伸ばす楽器
- どの mp3 も、`mark`（0.05 秒）のところに短い「カチ」が入っている。mp3 の頭のずれはブラウザで違うので、読み込んだらこの場所を探して、ずれを直す（「カチ」は鳴らさない）
- `epiano`・`organ`・`eguitar`・`mute`・`drive`・`synbass`・`square`・`saw`・`pad`・`synstr`・`marimba`・`e808`・`dance` は、いまの曲では使っていない

## 作り方

`scripts/make-samples.py`（要るもの：fluidsynth・ffmpeg・Python の mido と numpy）。

```bash
python3 scripts/make-samples.py MuseScore_General.sf3 public/sounds
```

もうある mp3 は作り直さない（作り直すときは、その mp3 を消してから）。同じ名前の mp3 を作り直したら、`src/render/band.js` の `BOX` の数を 1 つ上げる（遊ぶ人の端末にしまってある、古い音を使わないように）。

## 使い方（アプリの中）

- `src/core/arrange.js`：曲と譜面から、鳴らすものの並びを作る。楽器の組み合わせの表は `src/core/arrangeKit.js`
- `src/core/bandMix.js`：楽器ごとの音量・左右・残響の表と、曲ごとの音量のそろえ方
- `src/render/band.js`：その曲で使う楽器だけを読み込んで鳴らす。読んだ mp3 は端末の中（Cache Storage の `sounds-onpu-1`）にしまう

音の大きさは `node --test tests/shots/band.mjs` で測れる（ブラウザで書き出して、最大・旋律と伴奏の強さ・いままでの音との差を出す）。
