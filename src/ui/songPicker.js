// 曲を選ぶ画面（太鼓ビート）：さがす・種類でしぼる・並べる・試し聞き・お気に入り・自分の MIDI ファイル
// さがし方と並べ方は core/songSearch.js。★は曲ごとに譜面を作って数えるので、見えている行から、手の空いたときに 1 曲ずつ数える
import { h, onControl } from './dom.js';
import { ensureAudio } from '../render/audio.js';
import { playTimeline } from '../render/songPlayer.js';
import { SHELVES, SORTS, findSongs, previewOf } from '../core/songSearch.js';
import { CLEARED, FULL_COMBO, doneKey, recordId } from '../core/drumRun.js';
import { FULL_NOTE } from '../core/scoreSong.js';
import { getRecord, getSettings, saveSettings } from '../core/store.js';
import { songTools } from '../modes/battleSong.js';

const QUIET = 140; // 送りが止まってから、★を数え始めるまで（ミリ秒）
const view = { shelf: 'all', sort: 'pick' }; // 閉じて開いても、しぼり方と並べ方は残す
const favs = () => getSettings('mode', 'drumFav', { ids: [] }).ids;
const MARK = { [CLEARED]: 'クリア', [FULL_COMBO]: 'フルコンボ' };

/**
 * @param o.life    画面の寿命（終わったら閉じる）
 * @param o.shelf   core/songShelf.js の棚
 * @param o.level   いまの難しさ
 * @param o.current () => いまの曲の番号
 * @param o.onPick  (番号) 曲を決めた（読み込んだ・消したときも）
 * @param o.onClose 閉じた
 * @param o.band    (曲) => 試し聞きをバンドの音で鳴らすもの { events, play }（約束でもよい）。null なら、いつものピアノ
 */
export function openSongPicker({ life, shelf, level, current, onPick, onClose, band = () => null }) {
  const L = life.child();
  const back = [...document.body.children].filter((e) => !e.inert);
  const rows = new Map(); // 番号 → { el, star, mark, heart, play }
  const known = new Map(); // 番号 → ★
  let all = shelf.list();
  let shown = [];
  let player = null; // { id, stop }

  // ---------------- 1 行 ----------------
  function rowOf(x) {
    if (rows.has(x.id)) return rows.get(x.id);
    const star = h('span', { class: 'sr-star' }, '★–');
    const mark = h('span', { class: 'sr-mark' });
    const pick = h('button', { type: 'button', class: 'sr-pick', onclick: () => choose(x.id) },
      h('span', { class: 'sr-text' }, h('b', {}, x.title), h('small', {}, x.full ? h('span', { class: 'sr-full', title: FULL_NOTE[x.full] }, '全パート') : null, x.by)), mark, star);
    const heart = h('button', { type: 'button', class: 'sr-btn sr-fav', onclick: () => {
      const list = favs();
      saveSettings('mode', 'drumFav', { ids: list.includes(x.id) ? list.filter((id) => id !== x.id) : [...list, x.id] });
      paint(x.id);
      if (view.shelf === 'fav') draw();
    } });
    const play = h('button', { type: 'button', class: 'sr-btn sr-play', onclick: () => listen(x.id) });
    const row = { x, el: h('div', { class: 'songrow', role: 'listitem', dataset: { song: x.id } }, pick, heart, play), pick, star, mark, heart, play };
    rows.set(x.id, row);
    paint(x.id);
    seen.observe(row.el);
    return row;
  }
  function paint(id) {
    const r = rows.get(id);
    if (!r) return;
    const on = favs().includes(id);
    r.heart.textContent = on ? '♥' : '♡';
    r.heart.setAttribute('aria-pressed', String(on));
    r.heart.setAttribute('aria-label', `${r.x.title}をお気に入りに${on ? '入れている' : '入れる'}`);
    const going = player?.id === id;
    const waiting = going && player.wait;
    r.play.textContent = waiting ? '…' : going ? '■' : '▶';
    r.play.setAttribute('aria-label', waiting ? '試し聞きを読み込み中。押すと止めます' : going ? '試し聞きを止める' : `${r.x.title}を試し聞き`);
    r.play.classList.toggle('on', going);
    const done = MARK[getRecord(doneKey(recordId(r.x), level))] ?? '';
    r.mark.textContent = done;
    r.mark.dataset.done = done ? (done === 'クリア' ? 'clear' : 'full') : '';
    const n = known.get(id);
    if (n) r.star.textContent = `★${n}`;
    const me = id === current();
    r.el.classList.toggle('now', me);
    if (me) r.pick.setAttribute('aria-current', 'true');
    else r.pick.removeAttribute('aria-current');
  }

  // ---------------- ★ ----------------
  const wanted = new Set(); // 見えていて、まだ数えていない曲
  let scrolled = 0;
  let busy = 0;
  const seen = new IntersectionObserver((list) => {
    for (const e of list) {
      const { song } = e.target.dataset;
      if (e.isIntersecting && !known.has(song)) wanted.add(song);
      else wanted.delete(song);
    }
    count();
  }, { root: null, rootMargin: '120px' });
  function count() {
    if (busy || !L.alive) return;
    const rest = view.sort === 'stars' ? all.find((x) => !known.has(x.id))?.id : undefined; // ★の順には、全部の★が要る
    const id = wanted.values().next().value ?? rest;
    if (!id) return;
    busy = L.timeout(() => {
      busy = 0;
      if (performance.now() - scrolled >= QUIET) {
        // 1 回に 8 ミリ秒ほどまで
        const until = performance.now() + 8;
        for (let next = id; next && performance.now() < until; next = wanted.values().next().value) {
          wanted.delete(next);
          if (shelf.has(next)) known.set(next, shelf.stars(next, level));
          paint(next);
        }
        if (view.sort === 'stars') {
          if (all.every((x) => known.has(x.id))) draw();
          else say();
        }
      }
      count();
    }, performance.now() - scrolled >= QUIET ? 0 : QUIET);
  }

  // ---------------- 試し聞き・決める ----------------
  function listen(id) {
    const same = player?.id === id;
    player?.stop();
    if (same) return;
    ensureAudio();
    const song = shelf.song(id);
    let playing = null;
    let over = false; // 楽器を待っているあいだに止めた
    const done = () => {
      if (player === me) player = null;
      paint(id);
    };
    const me = { id, stop: () => {
      over = true;
      if (playing) playing.stop();
      else done();
    } };
    player = me;
    paint(id);
    // 全パートの曲は、読み込むものが多い。待っているあいだは「…」
    me.wait = !!song.cover;
    paint(id);
    Promise.resolve(band(song, () => !over && L.alive)).catch(() => null).then((x) => {
      if (over || !L.alive) return;
      me.wait = false;
      paint(id);
      if (!x && song.cover) return done();
      playing = x ? playTimeline(x.events, L, done, x.play) : playTimeline(previewOf(song), L, done);
    });
  }
  function choose(id) {
    onPick(id);
    close();
  }
  function close() {
    if (L.alive) L.end();
  }

  // ---------------- 画面 ----------------
  const search = h('input', { type: 'search', class: 'sp-search', placeholder: '題・よみ・作った人でさがす', 'aria-label': '曲をさがす', autocomplete: 'off', enterkeyhint: 'search', oninput: () => draw(true) });
  const chips = h('div', { class: 'sp-shelves', role: 'group', 'aria-label': '種類' }, SHELVES.map((s) => h('button', { type: 'button', class: 'sp-chip', dataset: { shelf: s.id }, onclick: () => { view.shelf = s.id; draw(true); } }, s.label)));
  const sort = h('select', { class: 'select', 'aria-label': '並べ方', onchange: () => { view.sort = sort.value; draw(true); } }, SORTS.map((s) => h('option', { value: s.id, selected: s.id === view.sort }, s.label)));
  const any = h('button', { type: 'button', class: 'btn small', onclick: () => {
    const from = shown.length > 1 ? shown.filter((x) => x.id !== current()) : shown;
    if (from.length) choose(from[Math.floor(Math.random() * from.length)].id);
  } }, 'おまかせ');
  const total = h('span', { class: 'sp-total' });
  const status = h('p', { class: 'sp-status', role: 'status' });
  const list = h('div', { class: 'sp-list', role: 'list', 'aria-label': '曲' });
  const tools = songTools({
    L, song: current, plan: () => ({}), find: (id) => shelf.song(id),
    about: () => '買った曲やカラオケの音源（mp3・m4a・wav など）、MIDI（.mid）、楽譜（.musicxml・.mxl）のファイルで遊べます。曲はこの端末の中だけで使い、どこにも送りません。',
    onPick: (id) => {
      onPick(id);
      all = shelf.list();
      for (const [key, r] of rows) if (!shelf.has(key)) { seen.unobserve(r.el); rows.delete(key); }
      view.shelf = shelf.song(id).own ? 'own' : view.shelf;
      search.value = '';
      for (const key of rows.keys()) paint(key);
      tools.refresh();
      draw(true);
    },
  });
  const scroll = h('div', { class: 'sp-scroll' }, status, list, tools.el);
  const el = h('div', { class: 'songpick', role: 'dialog', 'aria-modal': 'true', 'aria-label': '曲を選ぶ', dataset: { tone: 'drum' } },
    h('div', { class: 'sp-head' },
      h('div', { class: 'sp-title' }, h('h2', {}, '曲を選ぶ'), total, h('button', { type: 'button', class: 'btn small songpick-close', onclick: close }, '閉じる', h('kbd', {}, 'Esc'))),
      h('div', { class: 'sp-tools' }, search, sort, any),
      chips),
    scroll);

  function say() {
    const left = all.filter((x) => !known.has(x.id)).length;
    status.textContent = !shown.length ? (view.shelf === 'fav' ? '♡ を押した曲が、ここに並びます' : view.shelf === 'own' ? '下のボタンから音源・MIDI・楽譜のファイルを読み込むと、ここに並びます' : '当てはまる曲がありません')
      : view.sort === 'stars' && left ? `★を数えています…（あと ${left} 曲）` : search.value.trim() ? `${shown.length} 曲` : '';
    status.hidden = !status.textContent;
  }
  function draw(top = false) {
    for (const b of chips.children) {
      b.classList.toggle('on', b.dataset.shelf === view.shelf);
      b.setAttribute('aria-pressed', String(b.dataset.shelf === view.shelf));
    }
    shown = findSongs(all, { ...view, query: search.value, favs: favs(), starsOf: (id) => known.get(id) ?? null });
    list.replaceChildren(...shown.map((x) => rowOf(x).el));
    total.replaceChildren('クリアした曲 ', h('b', {}, String(all.filter((x) => getRecord(doneKey(recordId(x), level))).length)), ` / ${all.length}`);
    any.disabled = !shown.length;
    say();
    if (top) scroll.scrollTop = 0;
    count();
  }

  L.on(scroll, 'scroll', () => { scrolled = performance.now(); }, { passive: true });
  // この画面のキーは、後ろの画面（Enter ではじめる など）に渡さない
  L.on(window, 'keydown', (e) => {
    if (el.inert) return; // 曲を聞き取っている札が、上にある
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return close();
    }
    if (!el.contains(e.target) || !onControl(e)) e.stopImmediatePropagation();
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || e.isComposing || e.target === sort) return;
    const at = shown.findIndex((x) => rows.get(x.id).el.contains(e.target));
    if (at < 0 && e.target !== search) return;
    e.preventDefault();
    if (at + step < 0) search.focus();
    else if (shown[at + step]) rows.get(shown[at + step].id).pick.focus();
  }, { capture: true });
  L.signal.addEventListener('abort', () => {
    seen.disconnect();
    el.remove();
    for (const x of back) x.inert = false;
    document.body.classList.remove('picking');
    if (life.alive) onClose?.();
  }, { once: true });

  for (const x of back) x.inert = true;
  document.body.classList.add('picking');
  document.body.append(el);
  draw();
  chips.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  const now = rows.get(current());
  if (now?.el.isConnected && shown.findIndex((x) => x.id === current()) > 5) now.el.scrollIntoView({ block: 'center' });
  (now?.el.isConnected ? now.pick : search).focus({ preventScroll: true });
}
