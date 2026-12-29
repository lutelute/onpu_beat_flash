// オトバトルの上の表示（ハート・どこまで進んだか・点数とコンボ・一時停止のボタン）と、
// 戦場に重ねる見出し・一時停止の札（DOM）。何を出すかは呼ぶ側（modes/battle.js）が渡すだけで、ここは見せるだけ。
import { h } from './dom.js';
import { icon } from './icons.js';
import { cardById } from '../core/arts.js';
import { multiplier } from '../core/battleEngine.js';

const heartSVG = (on) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" class="${on ? 'on' : 'off'}"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.2 0 3.6 1.2 5.3 3.1 1.7-1.9 3.1-3.1 5.3-3.1 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z"/></svg>`;

/**
 * @param o.onPause  一時停止のボタン
 * @param o.onResume 「続ける」
 * @param o.onQuit   「やめる」
 * @param o.onPick   (i) カードを選んだ
 * @param o.onFermata フェルマータのボタン
 * @param o.tools     { bar, card } 遊びながら変える帯（ui/runTools.js）。上の帯の中と、一時停止の札の中に置く
 * @returns { bar, banner, pauseBox, cardBox, fermata, notice, update, show, say, setIdle, tick, setPaused, showCards, hideCards, setGauge }
 */
export function makeBattleHud({ onPause, onResume, onQuit, onPick, onFermata, tools }) {
  const hearts = h('div', { class: 'hearts', role: 'img' });
  const where = h('div', { class: 'progress' });
  const scoreEl = h('div', { class: 'scoreline' });
  const pauseBtn = h('button', { class: 'btn ghost small pausebtn', 'aria-label': '一時停止', title: '一時停止（Esc）', onclick: onPause },
    h('span', { class: 'ico', html: icon('pause') }), h('kbd', {}, 'Esc'));
  const bar = h('div', { class: 'runbar battlebar' }, hearts, where, tools?.bar, scoreEl, pauseBtn);
  const banner = h('div', { class: 'battle-banner', 'aria-live': 'polite' });
  const ownedBox = h('div', { class: 'owned' });
  const pauseBox = h('div', { class: 'battle-pause', hidden: true },
    h('div', { class: 'card' },
      h('h2', {}, '一時停止'),
      ownedBox,
      tools?.card,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: onResume }, '続ける', h('kbd', {}, 'Enter')),
        h('button', { class: 'btn', onclick: onQuit }, 'やめる'))));
  // 戦場の下の知らせの行（「ラ（A4）だった」など）。戦場の楽譜に文字を重ねないよう、ここに出す
  const notice = h('div', { class: 'battle-notice', role: 'status', 'aria-live': 'polite' });
  // ステージクリアごとに 1 枚選ぶカード。戦場に重ねて出す
  const cardList = h('div', { class: 'art-list' });
  const cardBox = h('div', { class: 'battle-cards', hidden: true, role: 'dialog', 'aria-label': 'カードを1枚選ぶ' },
    h('h2', {}, '1枚選んで、次のステージへ'), cardList);
  // フェルマータ：たまり具合の輪と、使うボタン
  const fermata = h('button', { class: 'fermata-btn', hidden: true, title: 'フェルマータ（Enter）', onclick: (e) => { e.currentTarget.blur(); onFermata?.(); } },
    h('span', { class: 'fm-ico', html: icon('fermata') }), h('kbd', {}, 'Enter'));
  let gauge = '';
  let bannerUntil = 0;
  let noticeUntil = 0;
  let idle = '';
  let lastHearts = -1;

  /**
   * 上の表示を書き換える
   * @param o { hearts, maxHearts, stage, total（Infinity ならエンドレス）, boss（ボス戦か）, wave, waves, name（面の名前・無ければ空）, score, combo,
   *            title（「ステージ 1」の代わり）, tag（「群れ 1/3」「ボス」の代わり）, comboStep（何コンボで倍率が上がるか） }
   */
  function update(o) {
    if (o.hearts !== lastHearts) {
      // 減ったときだけ揺らす
      if (lastHearts > o.hearts) {
        hearts.classList.remove('hit');
        void hearts.offsetWidth;
        hearts.classList.add('hit');
      }
      lastHearts = o.hearts;
      hearts.innerHTML = Array.from({ length: o.maxHearts }, (_, i) => heartSVG(i < o.hearts)).join('');
      hearts.setAttribute('aria-label', `残り ${o.hearts}`);
    }
    where.replaceChildren(
      h('b', {}, o.title ?? `ステージ ${o.stage}`, Number.isFinite(o.total) ? h('small', {}, ` / ${o.total}`) : null),
      h('span', {}, [o.name, o.tag ?? (o.boss ? 'ボス' : `群れ ${o.wave}/${o.waves}`)].filter(Boolean).join('・')));
    const m = multiplier(o.combo, o.comboStep);
    const mult = m > 1 ? ` <span class="mult">×${m}</span>` : '';
    scoreEl.innerHTML = `<b>${o.score.toLocaleString()}</b><span class="combo">${o.combo >= 3 ? `<span class="ok">${o.combo} コンボ</span>${mult}` : ''}</span>`;
  }

  /** 戦場の真ん中の見出し。ms ミリ秒で消える。cls = small・bad・good */
  function show(main, sub = '', ms = 1500, cls = '') {
    // replaceChildren は null を「null」という文字にしてしまうので、副題が無いときは渡さない
    banner.replaceChildren(...[h('b', {}, main), sub ? h('span', {}, sub) : null].filter(Boolean));
    banner.className = `battle-banner show ${cls}`;
    bannerUntil = performance.now() + ms;
  }
  /** 戦場の下の知らせ。cls = bad・good・（なし） */
  function say(text, cls = '', ms = 2200) {
    notice.textContent = text;
    notice.className = `battle-notice show ${cls}`;
    noticeUntil = performance.now() + ms;
  }
  /** 毎コマ呼ぶ（見出しと知らせを時間で消す） */
  function tick(now) {
    if (bannerUntil && now > bannerUntil) {
      banner.classList.remove('show');
      bannerUntil = 0;
    }
    if (noticeUntil && now > noticeUntil) {
      noticeUntil = 0;
      if (idle) rest();
      else notice.classList.remove('show');
    }
  }
  const rest = () => {
    notice.textContent = idle;
    notice.className = `battle-notice${idle ? ' idle' : ''}`;
  };
  /** 知らせが無いあいだ、ずっと出しておく文（調号など） */
  function setIdle(text) {
    if (text === idle) return;
    idle = text;
    if (!noticeUntil) rest();
  }
  function setPaused(on) {
    pauseBox.hidden = !on;
    pauseBtn.disabled = on;
  }
  /** カードを出す。keys = 答える音の名前（ド・ミ・ソ）で、番号の横に添える */
  function showCards(ids, owned, keys) {
    banner.classList.remove('show');
    cardList.replaceChildren(...ids.map((id, i) => {
      const c = cardById(id);
      const n = owned[id] ?? 0;
      return h('button', { class: 'art-card', dataset: { i }, onclick: () => onPick?.(i) },
        h('span', { class: 'ac-key' }, h('b', {}, String(i + 1)), h('small', {}, keys[i])),
        h('span', { class: 'ac-text' },
          h('span', { class: 'ac-name' }, h('i', {}, c.name), h('small', {}, `${c.read}・${c.mean}`)),
          h('span', { class: 'ac-what' }, c.text, n ? h('small', {}, `（${n + 1}枚め）`) : null)));
    }));
    cardBox.hidden = false;
  }
  function hideCards(owned) {
    cardBox.hidden = true;
    ownedBox.replaceChildren(...ownedChips(owned));
  }
  /** フェルマータのたまり具合（0〜1）。left = 効いている残りの割合（効いていなければ 0） */
  function setGauge(on, k, left) {
    const key = `${on}|${Math.round(k * 100)}|${Math.round(left * 50)}`;
    if (key === gauge) return;
    gauge = key;
    fermata.hidden = !on;
    fermata.classList.toggle('full', k >= 1);
    fermata.classList.toggle('active', left > 0);
    fermata.style.setProperty('--k', left > 0 ? left : k);
    fermata.setAttribute('aria-label', left > 0 ? 'フェルマータ中' : k >= 1 ? 'フェルマータを使う' : `フェルマータ ${Math.round(k * 100)}%`);
    fermata.disabled = k < 1 || left > 0;
  }
  return { bar, banner, pauseBox, cardBox, fermata, notice, update, show, say, setIdle, tick, setPaused, showCards, hideCards, setGauge };
}

/** 取ったカードの札（一時停止と結果の画面） */
export const ownedChips = (owned) => Object.entries(owned).map(([id, n]) => {
  const c = cardById(id);
  return h('span', { class: 'owned-chip', title: `${c.read}：${c.text}` }, h('i', {}, c.name), n > 1 ? `×${n}` : '');
});
