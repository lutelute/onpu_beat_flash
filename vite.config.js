import { defineConfig } from 'vite';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// ビルドのたびに Service Worker（sw.js）を作る。出力したファイルを全部入れておき、オフラインで開けるようにする
function serviceWorker() {
  return {
    name: 'onpu-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      // public/ のうち、アプリが使うもの（maskable の元 SVG と共有用の大きな画像は除く）
      // フォルダ（sounds）は入れない。楽器の音は合わせて 13MB あるので、使ったものだけを render/band.js が別の入れ物にしまう。先に入れるのは置き場の一覧だけ
      // 全パートの曲（scores。2.8MB）も入れない。遊んだ曲だけを、sw.js が自分の入れ物にしまう（版が上がると入れ物ごと替わり、次に遊んだときに新しいものを読む）
      const pub = readdirSync('public', { withFileTypes: true }).filter((f) => f.isFile() && !f.name.startsWith('.') && !['icon-maskable.svg', 'og.png'].includes(f.name)).map((f) => f.name);
      const files = [...new Set(['./', './index.html', ...[...built, ...pub, 'sounds/index.json'].map((f) => `./${f}`)])];
      const version = createHash('sha256').update(files.join('\n') + pkg.version + built.map((f) => bundle[f].code ?? '').join('')).digest('hex').slice(0, 12);
      const source = readFileSync(new URL('./src/sw-template.js', import.meta.url), 'utf8')
        .replaceAll('__CACHE__', `onpu-${version}`)
        .replaceAll('__ASSETS__', JSON.stringify(files));
      if (source.includes('__CACHE__') || source.includes('__ASSETS__')) this.error('sw.js の埋め込みに失敗しました');
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// オフライン版（offline.html）：JS・CSS・アイコンを 1 枚の HTML にまとめる
// アプリの中のブラウザには Service Worker の使えないものがある。ページを保存する機能で確実に残せるよう、あとから読むファイルを無くす
function singleFile() {
  return {
    name: 'onpu-single-file',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const files = Object.values(bundle);
      const js = files.filter((f) => f.type === 'chunk');
      const css = files.filter((f) => f.fileName.endsWith('.css'));
      const page = bundle['index.html'];
      if (!page || js.length !== 1) this.error(`1 枚にまとめられません（JS が ${js.length} 個）`);
      // HTML の中に置くと途中で閉じたことになる並びを、同じ意味の書き方に替える
      const code = '"use strict";' + js[0].code.replace(/<(?=\/script|script|!--)/gi, '\\x3C');
      new Script(code); // 文として読めなければ、ここで止まる
      const icon = readFileSync('public/icon.svg').toString('base64');
      const touch = readFileSync('public/apple-touch-icon.png').toString('base64');
      const source = String(page.source)
        .replace(/\s*<script\b[^>]*\bsrc=[^>]*><\/script>/g, '')
        .replace(/\s*<link\b[^>]*rel="(?:stylesheet|modulepreload|manifest|icon|apple-touch-icon)"[^>]*>/g, '')
        .replace(/\s*<meta property="og:[^>]*>|\s*<meta name="twitter:[^>]*>/g, '')
        .replace('<title>音符ビートフラッシュ</title>', '<title>音符ビートフラッシュ（オフライン版）</title>')
        .replace('</head>', () => `  <meta name="robots" content="noindex" />
    <link rel="icon" href="data:image/svg+xml;base64,${icon}" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="data:image/png;base64,${touch}" />
    <style>${css.map((f) => f.source).join('\n')}</style>
  </head>`)
        .replace('</body>', () => `  <script>${code}</script>\n  </body>`);
      if (/(?:src|href)="\.?\//.test(source.replace(/<(script|style)>[\s\S]*?<\/\1>/g, ''))) this.error('外のファイルを読む所が残っています');
      for (const name of Object.keys(bundle)) delete bundle[name];
      this.emitFile({ type: 'asset', fileName: 'offline.html', source });
    },
  };
}

// base: './' で、どのフォルダに置いても（GitHub Pages など）そのまま動く
// npm run build は 2 回まわす：ふつうの版と、1 枚にまとめたオフライン版（--mode offline。dist に足すだけ）
export default defineConfig(({ mode }) => {
  const offline = mode === 'offline';
  return {
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __APP_URL__: JSON.stringify(pkg.homepage),
      __OFFLINE_PAGE__: JSON.stringify(offline),
    },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 1500,
      ...(offline && {
        emptyOutDir: false,
        copyPublicDir: false,
        modulePreload: false,
        rolldownOptions: {
          output: { format: 'iife', codeSplitting: false },
          // Vite が import() に足す読み込み役の import.meta への警告。1 枚の版では読み足すものが無く、そこは通らない
          onLog: (level, log, next) => {
            if (log.code !== 'EMPTY_IMPORT_META') next(level, log);
          },
        },
      }),
    },
    plugins: [offline ? singleFile() : serviceWorker()],
  };
});
