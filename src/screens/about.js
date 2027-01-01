// このアプリについて：記録の書き出し・読み込み・全消去、使い方のヒント、使っている部品とライセンス
import { h } from '../ui/dom.js';
import { exportData, importData, resetAll, canSave } from '../core/store.js';
import { clearSongs } from '../core/songStore.js';
import { clearAudio } from '../core/audioStore.js';
import { forgetToday } from '../core/progress.js';
import { toast } from '../ui/toast.js';
import { account, onAccount } from '../account/account.js';

/* global __APP_VERSION__ */
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

export function mountAbout(root, { life }) {
  const fileInput = h('input', {
    type: 'file', accept: 'application/json,.json', hidden: true,
    onchange: async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        importData(await f.text());
        toast('記録を読み込みました');
      } catch (err) {
        toast(`読み込めませんでした: ${err.message}`);
      }
      e.target.value = '';
    },
  });

  const download = () => {
    const blob = new Blob([exportData()], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `onpu-beat-flash-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // 全部消す：1 回目で確認の表示、3 秒以内にもう 1 回で消す
  const wipeLabel = () => (account().phase === 'in' ? 'アカウントの記録と、この端末の設定・読み込んだ曲を全部消す' : '記録・設定・読み込んだ曲を全部消す');
  const wipe = h('button', { class: 'btn ghost' }, wipeLabel());
  let armed = false;
  wipe.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      wipe.textContent = 'もう一度押すと全部消えます（元に戻せません）';
      wipe.classList.add('danger');
      life.timeout(() => {
        armed = false;
        wipe.textContent = wipeLabel();
        wipe.classList.remove('danger');
      }, 3000);
      return;
    }
    resetAll();
    clearSongs();
    clearAudio();
    forgetToday();
    armed = false;
    wipe.textContent = wipeLabel();
    wipe.classList.remove('danger');
    toast('全部消しました');
  });

  // ログインしているかどうかで、記録の置き場所の説明が変わる
  const privacy = h('p', {}, '');
  const showPrivacy = (s) => {
    privacy.replaceChildren(...(s.phase === 'in'
      ? [`${s.name} さんでログイン中です。成績と自己ベストは、アカウント（釣りすごろくと同じ Firebase）に保存され、ほかの端末でも同じアカウントで続きから使えます。設定は、この端末のこのブラウザの中にだけ保存されます。`]
      : ['記録と設定は、この端末のこのブラウザの中にだけ保存されます。どこにも送りません。ほかの端末へ移すときは、書き出したファイルを向こうで読み込むか、',
        h('a', { href: '#/account' }, 'アカウント'), 'にログインします（成績と自己ベストがアカウントに残ります）。']));
    if (!armed) wipe.textContent = wipeLabel();
  };
  showPrivacy(account());
  onAccount(showPrivacy, life);

  root.replaceChildren(
    h('section', { class: 'card' },
      h('h2', {}, '音符ビートフラッシュ', h('small', {}, `版 ${VERSION}`)),
      h('p', {}, '譜読み（テノール記号などのハ音記号・ト音・ヘ音）と、音名・音程・コードの聞き取りを、ランダムな問題でいくらでも練習できるアプリです。インターネットにつながっていなくても使えます（',
        h('a', { href: '#/settings' }, '設定の「オフラインで遊ぶ」'), 'で、この端末で使えるかを確かめられます）。')),
    h('section', { class: 'card' },
      h('h2', {}, '記録とプライバシー'),
      privacy,
      canSave() ? null : h('p', { class: 'notice' }, 'いまのブラウザは保存ができない状態です（プライベートブラウズなど）。'),
      h('div', { class: 'actions left' },
        h('button', { class: 'btn', onclick: download }, '記録を書き出す'),
        h('button', { class: 'btn', onclick: () => fileInput.click() }, '書き出したファイルを読み込む'),
        fileInput),
      h('div', { class: 'actions left' }, wipe)),
    h('section', { class: 'card' },
      h('h2', {}, '使い方のヒント'),
      h('ul', { class: 'tips' },
        h('li', {}, 'iPhone・iPad で音が出ないときは、本体の消音（マナーモード）スイッチを切ってください。'),
        h('li', {}, 'Bluetooth のイヤホンは音が遅れます。リズムで「遅め」と出続けるときは、リズムの設定の「タイミングの調整」をプラスにします。'),
        h('li', {}, 'パソコンでは C D E F G A B（ドイツ音名なら H）のキーで答えられます。Shift を押しながらで ♯。数字の 1〜9 は選択肢の番号です。Space でもう一度聞く、Enter で次へ・はじめる、Esc でやめる（太鼓ビートとオトバトルでは一時停止）。'),
        h('li', {}, '「設定」で「MIDI 鍵盤で答える」をオンにして、受信回数と音名を確認できます。iPad・iPhone の Safari と Chrome は MIDI を受け取れないので、ゲーム開始前の「MIDI を接続」から、無料のアプリ MIDIWeb Browser で開き直してください。「リズム練習」には画面のビートパッドがあり、外部のパッドも使えます。'),
        h('li', {}, '楽器を弾いたり歌ったりして答えるには、「設定」の「マイクで答える」をオンにします。アプリの音が鳴っているあいだは聞かないので、問題の音を拾って勝手に答えることはありません。イヤホンを使うとより確かです。「マイクで聞く楽器」で楽器を選ぶと、その音域の音だけを聞きます（ギターとコントラバス・ベースは楽譜に書く高さで受け取ります）。弾いていないのに音が出る・小さな音を拾わないときは「マイクの感度」を変えるか、設定の画面の「周りの音を測る」で部屋に合わせます。'),
        h('li', {}, 'オトバトルは「譜読み」の出題の設定（音部記号・範囲・臨時記号・答え方）をほかの譜読みのゲームと共有しています。外すと少しのあいだ撃てなくなるので、連打より読んで答えるほうが速く進めます。戦い方を「四方から」にすると、もとのオトバトルのように真ん中の砦を守ります。戦場をタップ（マウスなら重ねる）すると照準になり、同じ音の敵が 2 つあるとき近いほうを撃ちます。音符の見え方を「フラッシュ」にすると、音符は少しのあいだだけ見え、ボスのフレーズは 1 音ずつ光って消えます。Space（砲台をタップ）でもう一度見られますが、コンボは切れます。'),
        h('li', {}, '「太鼓ビート」とオトバトルの「曲」では、自分の MIDI（.mid）や楽譜（MusicXML の .musicxml・.mxl）のファイルを読み込んで、その曲で遊べます。MuseScore の曲は「ファイル → エクスポート」で MusicXML か MIDI にします。「太鼓ビート」では、買った曲やカラオケの音源（mp3・m4a・wav など）も読み込めます。曲を聞き取って譜面を作り、その曲に合わせて叩けます。拍がずれていたら「拍を直す」で直します。ファイルは端末の中だけに置き、どこにも送りません。書き出した記録にも入りません。オトバトルは「しかけを入れる」をオフにすると、カードもフェルマータも無い、いままでのオトバトルになります。'),
        h('li', {}, '正解した回数が経験値になり、「腕前」のレベルが上がります。きょうの課題は毎日 3 つで、どのゲームも、いつもの設定のままで数えます。'),
        h('li', {}, '「設定を共有」「この問題を共有」で作ったリンクを開くと、同じ設定・同じ問題で始まります。授業やレッスンで同じ問題を配れます。'),
        h('li', {}, 'スマホではブラウザの「ホーム画面に追加」で、アプリのように開けます。'))),
    h('section', { class: 'card' },
      h('h2', {}, '使っている部品とライセンス'),
      h('ul', { class: 'credits' },
        h('li', {}, h('b', {}, 'VexFlow 4.2.5'), ' — 楽譜の描画。MIT License, Copyright (c) 2010 Mohit Muthanna Cheppudira and contributors. ', h('a', { href: 'https://github.com/vexflow/vexflow', rel: 'noopener', target: '_blank' }, 'github.com/vexflow/vexflow')),
        h('li', {}, h('b', {}, 'Bravura'), ' — 音符・記号の字形（VexFlow に含まれる）。SIL Open Font License 1.1, Copyright (c) Steinberg Media Technologies GmbH. ', h('a', { href: 'https://github.com/steinbergmedia/bravura', rel: 'noopener', target: '_blank' }, 'github.com/steinbergmedia/bravura')),
        h('li', {}, h('b', {}, '太鼓ビートの曲集'), ' — どれも作者の権利が切れた曲か、古い民謡・わらべうたです。旋律と和音の多くは kalz2q さんの gakufu から（MIT License, Copyright (c) 2020 kalz2q。', h('a', { href: 'https://github.com/kalz2q/gakufu', rel: 'noopener', target: '_blank' }, 'github.com/kalz2q/gakufu'),
          '）。クラシックの一部は Mutopia Project の楽譜で確かめました（', h('a', { href: 'https://www.mutopiaproject.org/', rel: 'noopener', target: '_blank' }, 'mutopiaproject.org'),
          '。楽譜を作った方：Rune Zedeler, Chris Sawer, Alejandro Sierra, Coyau, Ying-Chun Liu, jeff covey, Magnus Lewis-Smith, Renato Biolcati Rinaldi, Alexander Brock, Alex O’S）。', h('a', { href: 'https://github.com/lutelute/onpu_beat_flash/blob/main/docs/songbook.md', rel: 'noopener', target: '_blank' }, 'くわしい出典とライセンス')),
        h('li', {}, h('b', {}, '太鼓ビートの「全パート」の曲'), ' — Mutopia Project・OpenScore・PDMX（データ集は CC BY 4.0）の楽譜から、楽器と強さを直し、長い曲は一部分にして作りました。多くはパブリックドメインか CC0 です。',
          'CC BY-SA の楽譜から作った曲（データも同じ条件で使えます）：「四季」より 春・「四季」より 冬（CC BY-SA 3.0、匿名）、G線上のアリア（CC BY-SA 3.0、jeff covey）、ワシントン・ポスト（CC BY-SA 3.0、Renato Biolcati Rinaldi）、月光 第1楽章・月光 第3楽章（CC BY-SA 2.5、Mutopia Project の協力者）。',
          '野ばら（ウェルナー）は CC BY 4.0、Klaus Rettinghaus。', h('a', { href: 'https://github.com/lutelute/onpu_beat_flash/blob/main/docs/songbook.md', rel: 'noopener', target: '_blank' }, '1 曲ずつの出典とライセンス')),
        h('li', {}, h('b', {}, 'MuseScore_General SoundFont'), ' — 太鼓ビートの曲の楽器の音。MIT License, Copyright (c) 2018-2021 S. Christian Collins ほか。', h('a', { href: 'https://github.com/lutelute/onpu_beat_flash/blob/main/docs/sounds.md', rel: 'noopener', target: '_blank' }, 'くわしい出典とライセンス')),
        h('li', {}, 'ほかの音は、ブラウザの Web Audio で作っています。'))),
  );
}
