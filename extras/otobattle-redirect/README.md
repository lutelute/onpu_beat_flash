# 元の otobattle からの案内ページ

https://lutelute.github.io/otobattle/ を開いた人を、音符ビートフラッシュの中のオトバトルへ案内するページです。

元のリポジトリ（`lutelute/otobattle`）の `redirect/index.html` に同じものを置き、GitHub Pages にはそれだけを出します（`.github/workflows/deploy.yml`）。
直すときは、両方をそろえてください。

`?from=otobattle` が付いていると、オトバトルは「四方から・だんだん広がる」（前の版と同じ遊び方）で開きます。

## 前の記録

前のオトバトルの最高点は、ブラウザの `localStorage` の `otobattle_best_score` に入っています。
音符ビートフラッシュも `lutelute.github.io` で公開すれば同じ場所として読めるので、
オトバトルの設定の画面に「もとのオトバトルの最高点」として出します（点の付け方が違うので、新しいハイスコアとは別にしています）。
