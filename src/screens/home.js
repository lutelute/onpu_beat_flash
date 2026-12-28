// ホーム：1 画面に、つづける・きょうの課題・ゲーム全部・調べる を収める（並べ方と行の高さは style.css が画面に合わせて決める）
import { h } from '../ui/dom.js';
import { GAMES, GROUPS, genOf, gameById } from '../games.js';
import { getSettings, globalSettings, canSave } from '../core/store.js';
import { icon } from '../ui/icons.js';
import { bannerArt } from '../art/banner.js';
import { scene } from '../art/scenes.js';
import { account, onAccount } from '../account/account.js';
import { growth, quests } from '../core/progress.js';
import { titleOf } from '../core/growth.js';
import { levelBar, questItems } from '../ui/growthBits.js';

export function mountHome(root, { life }) {
  // アカウント：ログインの状態は少し遅れて分かるので、分かったら書き換える
  const acct = tool('#/account', 'account', 'アカウント', 'top');
  const acctNow = h('span', { class: 'sr-only' }, '');
  acct.append(acctNow);
  const loggedOut = h('p', { class: 'notice', hidden: true }, h('span', {}, ''), ' ', h('a', { href: '#/account' }, 'ログインする'));
  const showAcct = (s) => {
    loggedOut.hidden = !s.notice || s.phase === 'in';
    loggedOut.firstChild.textContent = s.notice;
    acctNow.textContent = s.phase === 'in'
      ? `${s.name} さんでログイン中。成績と自己ベストはアカウントに残ります`
      : 'ログインすると、成績と自己ベストをほかの端末でも（釣りすごろくと同じアカウント）';
  };
  showAcct(account());
  onAccount(showAcct, life);
  // 腕前ときょうの課題。ログインやほかの端末の分の取り込みで変わるので、そのとき書き換える
  const today = h('section', { class: 'card today' });
  const drawToday = () => {
    const g = growth();
    const list = quests();
    const left = list.filter((q) => !q.done).length;
    today.replaceChildren(
      h('a', { class: 'today-lv', href: '#/growth', 'aria-label': '腕前を見る' }, levelBar(g, titleOf(g.level)), h('span', { class: 'q-count' }, `課題 ${list.length - left}/${list.length}`), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')),
      h('h2', {}, 'きょうの課題', h('small', {}, left ? `あと ${left} つ` : '3つとも達成'), g.streak ? h('span', { class: 'streak' }, `${g.streak}日つづけて`) : null),
      questItems(list));
  };
  drawToday();
  onAccount(drawToday, life);
  root.replaceChildren(...[
    loggedOut,
    canSave() ? null : h('p', { class: 'notice' }, 'このブラウザでは記録を保存できません（プライベートブラウズなど）。練習はできますが、閉じると記録は消えます。'),
    h('div', { class: 'home' },
      hero(),
      today,
      // ゲームは 1 列（左右に並べると、目が行き来して選びにくい）。段ごとに 1 枚の札にまとめる
      h('div', { class: 'home-games', style: { gridTemplateRows: GROUPS.map((grp) => `${rowsOf(grp)}fr`).join(' ') } }, GROUPS.map((grp) =>
        h('section', { class: 'group' },
          h('h2', {}, h('span', { class: 'ico', html: icon(grp.icon) }), grp.title),
          h('div', { class: 'gamelist' },
            (grp.links ?? []).map((l) => row(l.href, l.title, l.brief, l.tone)),
            GAMES.filter((x) => x.group === grp.id).map(card))))),
      h('nav', { class: 'card tools', 'aria-label': '調べる' },
        tool('#/guide', 'guide', '読み方ガイド'),
        tool('#/growth', 'growth', '腕前'),
        tool('#/stats', 'stats', '苦手な音'),
        tool('#/settings', 'settings', '設定', 'top'),
        acct,
        tool('#/about', 'about', 'このアプリ'))),
  ].filter(Boolean));
}

// 前回遊んだゲーム（ホームの大きなボタンを「つづける」にする）。保存できないブラウザでは使わない
const LAST = 'onpu-beat-flash.last';
export function rememberGame(id) {
  try {
    localStorage.setItem(LAST, id);
  } catch {
    /* 保存できない */
  }
}
function lastGame() {
  try {
    return gameById(localStorage.getItem(LAST) ?? '') ?? null;
  } catch {
    return null;
  }
}

function hero() {
  const last = lastGame();
  return h('section', { class: 'hero' },
    h('div', { class: 'hero-art', html: bannerArt({ w: 760, h: 200, sp: 15, notes: 9, animate: true, background: false, id: 'hero', align: 'xMinYMid' }) }),
    h('h2', {}, '音符を、見た瞬間に読む。'),
    last
      ? h('a', { class: 'btn primary', href: `#/game/${last.id}` }, h('span', { class: 'ico', html: icon('play') }), `つづける：${last.title}`)
      : h('a', { class: 'btn primary', href: '#/game/flash' }, h('span', { class: 'ico', html: icon('play') }), '譜読みフラッシュをはじめる'));
}

/** その段の行の数（どの行も同じ高さにするため） */
const rowsOf = (grp) => (grp.links?.length ?? 0) + GAMES.filter((x) => x.group === grp.id).length;

/** 一覧の 1 行：動く絵（tone = ゲームの id）・名前と説明・いまの設定（tags）・› 。行のどこを押しても入れる */
function row(href, title, lead, tone, tags = []) {
  return h('a', { class: 'gamecard', href, dataset: { tone } },
    h('span', { class: 'scene', html: scene(tone, globalSettings().naming) }),
    h('span', { class: 'gc-text' }, h('span', { class: 'gc-t' }, title), h('span', { class: 'gc-l' }, lead)),
    h('span', { class: 'gc-s' }, tags.map((t) => h('span', { class: 'tag' }, t))),
    h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
}

/** 調べる：アイコンと名前だけの小さなボタン。kind = top は、上の帯にも同じボタンがあるもの（スマホでは省く） */
const tool = (href, ico, title, kind = '') =>
  h('a', { class: `tool ${kind}`, href }, h('span', { class: 'ico', html: icon(ico) }), h('span', {}, title));

function card(game) {
  const gen = genOf(game);
  const s = getSettings('gen', gen.id, gen.defaults, gen.fields);
  const main = row(`#/game/${game.id}`, game.title, game.brief, game.id, gen.summary(s).split('／'));
  if (!game.shortcuts) return main;
  return h('div', { class: 'with-short' }, main,
    h('div', { class: 'shortcuts', dataset: { tone: game.id } }, game.shortcuts.map(([label, more, ico, href]) => h('a', { class: 'short', href, 'aria-label': label + more }, h('span', { class: 'ico', html: icon(ico) }), h('span', {}, label, more ? h('span', { class: 'more' }, more) : null)))));
}
