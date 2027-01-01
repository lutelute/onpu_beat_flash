// 「拍を直す」：音源の曲を流しながら、聞き取った拍でカチッと鳴らし、丸を光らせる。ずれていたら、その場で直す
// 直し方の中身は core/listen/grid.js。直したら、譜面は core/listen/song.js が作り直す（波形は聞き直さない）
import { h, onControl } from '../ui/dom.js';
import { hideToast, toast } from '../ui/toast.js';
import { audioNow, audioReady, clickAt, outputDelay, stopSong } from '../render/audio.js';
import { loadTrack, playTrack } from '../render/track.js';
import { audioEar, audioSong, fixAudio } from '../core/audioStore.js';
import { FIXES, gridClock, gridFromTaps, moveHead } from '../core/listen/grid.js';
import { openOnset } from '../core/listen/index.js';
import { phase } from './common.js';
import { AHEAD } from './tapCommon.js';

const TAPS = 8;
const REST = 2.5; // 叩く間がこれより空いたら、数え直す（秒）
const fmt = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/**
 * @param o.life   ゲームの寿命、o.id 曲の番号
 * @param o.offset 「タイミングの調整」（ミリ秒。叩いて決めるときに引く）
 * @param o.back   () => 始める前の画面へ戻る
 */
export function beatFix({ root, life, id, offset = 0, back }) {
  const L = life.child();
  const got = audioEar(id);
  const song = audioSong(id);
  if (!got || !song) return back();
  phase('setup');
  const { ear } = got;
  const onsets = ear.on.map(openOnset);
  let grid = got.grid;
  let clock = gridClock(grid);
  let going = null; // 鳴っているあいだ { t0: 時計の秒, p0: そのときの、ファイルの中の秒, next: 次に鳴らす拍 }
  let at = Math.max(0, song.audio.at - 1); // 止まっているところ（ファイルの中の秒）
  let taps = null; // 叩いて決めているあいだの、叩いた時刻
  let over = false;

  const posAt = (t) => (going ? going.p0 + t - going.t0 : at);
  const heard = () => Math.min(ear.dur, posAt(audioNow() - outputDelay()));

  // ---------------- 画面 ----------------
  const big = h('b', { class: 'bf-num', 'aria-hidden': 'true' });
  const dot = h('div', { class: 'bf-dot' }, big);
  const row = h('div', { class: 'bf-row', 'aria-hidden': 'true' });
  const facts = h('p', { class: 'bf-facts', role: 'status' });
  const play = h('button', { type: 'button', class: 'btn bf-play', onclick: () => { toggle(); play.blur(); } });
  const time = h('output', {});
  const seek = h('input', { type: 'range', min: 0, max: Math.floor(ear.dur), step: 1, 'aria-label': '曲のどこから聞くか', oninput: () => {
    at = Number(seek.value);
    fill();
  }, onchange: () => {
    at = Number(seek.value);
    if (going) start();
  } });
  const fix = (name, label, note) => h('button', { type: 'button', class: 'btn bf-fix', dataset: { fix: name }, onclick: () => apply(FIXES[name](grid), name) }, label, note ? h('small', {}, note) : null);
  const three = fix('three', '3拍子');
  const four = fix('four', '4拍子');
  const tap = h('button', { type: 'button', class: 'btn bf-tap', onclick: () => { if (taps) hit(); else startTaps(); } });
  const reset = h('button', { type: 'button', class: 'linkbtn', onclick: () => { taps = null; apply(ear.grid, 'reset'); } }, '聞き取ったままに戻す');
  root.replaceChildren(
    h('div', { class: 'runbar' }, h('div', { class: 'progress drum-title' }, `拍を直す：${song.title}`), h('button', { type: 'button', class: 'btn ghost small bf-back', onclick: () => leave(false) }, 'やめる')),
    h('section', { class: 'card beatfix', dataset: { tone: 'drum' } },
      h('p', { class: 'lead' }, '聞き取った拍で「カチッ」と鳴らします。曲と合っていれば、直さなくて大丈夫です。'),
      h('div', { class: 'bf-look' }, dot, facts, row),
      h('div', { class: 'bf-run' }, play, h('div', { class: 'slider' }, seek, time)),
      h('div', { class: 'bf-group', role: 'group', 'aria-label': '直す' },
        fix('double', '2倍の速さ', 'カチッが少ないとき'), fix('half', '半分の速さ', 'カチッが多いとき'),
        fix('early', '少し早く', '10ミリ秒'), fix('late', '少し遅く', '10ミリ秒'),
        fix('shift', '頭を1拍ずらす', '「1」の場所が違うとき'), h('div', { class: 'bf-pair' }, three, four)),
      tap,
      reset),
    h('div', { class: 'actions sticky' }, h('button', { type: 'button', class: 'btn primary big bf-save', onclick: () => leave(true) }, 'この拍で決める', h('kbd', {}, 'Enter'))));

  function fill() {
    seek.style.setProperty('--v', `${(100 * seek.value) / Math.max(1, seek.max)}%`);
    time.textContent = `${fmt(Number(seek.value))} / ${fmt(ear.dur)}`;
  }
  function draw() {
    const bpms = grid.tempos.map((x) => x[1]).sort((a, b) => a - b);
    const mid = bpms[bpms.length >> 1];
    facts.textContent = `♩ = ${mid.toFixed(1)}${grid.tempos.length > 1 ? '（ゆれる）' : ''}・${grid.bar}拍子`;
    row.replaceChildren(...Array.from({ length: grid.bar }, () => h('i')));
    three.classList.toggle('on', grid.bar === 3);
    four.classList.toggle('on', grid.bar === 4);
    three.setAttribute('aria-pressed', String(grid.bar === 3));
    four.setAttribute('aria-pressed', String(grid.bar === 4));
    play.replaceChildren(going ? '■ 止める' : '▶ 曲を流す', h('kbd', {}, 'Space'));
    tap.replaceChildren(...(taps
      ? [h('b', {}, `曲に合わせて叩く（あと ${TAPS - taps.length} 回）`), h('small', {}, '「1」の拍から、1 拍に 1 回ずつ。Space でも叩けます')]
      : [h('b', {}, '自分で叩いて決める'), h('small', {}, '小節の頭から 8 回叩くと、その速さに合わせます')]));
    tap.classList.toggle('on', !!taps);
    reset.hidden = grid === ear.grid;
    fill();
  }

  // ---------------- 鳴らす ----------------
  async function start() {
    const run = {};
    going = null;
    stopSong();
    const ok = await audioReady(1500) && await loadTrack(id);
    if (!L.alive || over) return;
    if (!ok) {
      toast('曲を鳴らせませんでした。もう一度押してください');
      draw();
      return;
    }
    stopSong();
    if (at > ear.dur - 2) at = 0;
    Object.assign(run, { t0: audioNow() + 0.12, p0: at });
    run.next = Math.ceil(clock.beat(at) - 1e-6);
    going = run;
    playTrack(id, { from: at, at: run.t0, gain: 0.8 * song.audio.gain });
    draw();
  }
  function stop() {
    if (going) at = Math.max(0, heard());
    going = null;
    stopSong();
    draw();
  }
  const toggle = () => (going ? stop() : start());

  function apply(next, name) {
    grid = next;
    clock = gridClock(grid);
    if (going) going.next = Math.ceil(clock.beat(posAt(audioNow() + 0.03)));
    draw();
    facts.dataset.did = name; // 読み上げと、自動テストのため
  }
  function startTaps() {
    taps = [];
    if (!going) start();
    draw();
  }
  function hit() {
    if (!going) return;
    const s = heard() - offset / 1000;
    if (taps.length && s - taps.at(-1) > REST) taps = [];
    taps.push(s);
    dot.classList.remove('hit');
    void dot.offsetWidth; // 光り直す
    dot.classList.add('hit');
    if (taps.length >= TAPS) {
      const made = gridFromTaps(onsets, taps, grid.bar);
      taps = null;
      if (made) {
        apply(made, 'tap');
        toast('叩いた速さに合わせました');
      } else toast('叩く間がそろっていないので、決められませんでした。もう一度どうぞ');
    }
    draw();
  }

  async function leave(save) {
    if (over) return;
    over = true;
    stopSong();
    if (save && grid !== got.grid) {
      const kept = await fixAudio(id, moveHead(grid, 0));
      toast(kept ? '拍を直して、譜面を作り直しました' : '譜面を作り直しました（この端末にはしまえないので、閉じると戻ります）');
    }
    L.end();
    if (life.alive) back();
  }

  let raf = 0;
  let shown = null;
  const frame = () => {
    if (!L.alive || over) return;
    raf = requestAnimationFrame(frame);
    if (!going) return;
    const now = audioNow();
    // 叩いて決めているあいだは、カチッを止める（手がつられないように）
    for (;;) {
      const t = going.t0 + clock.sec(going.next) - going.p0;
      if (t > now + AHEAD) break;
      if (t > now - 0.02 && !taps && clock.sec(going.next) < ear.dur) clickAt(t, ((going.next % grid.bar) + grid.bar) % grid.bar === 0);
      going.next++;
    }
    const s = heard();
    if (s >= ear.dur - 0.05) { at = 0; stop(); return; }
    const b = clock.beat(s);
    const k = Math.floor(b);
    const n = ((k % grid.bar) + grid.bar) % grid.bar;
    const glow = Math.max(0, 1 - (b - k) * 2.2);
    dot.style.setProperty('--glow', glow.toFixed(3));
    if (shown !== `${k}/${grid.bar}`) {
      shown = `${k}/${grid.bar}`;
      big.textContent = taps ? '' : String(n + 1);
      dot.classList.toggle('head', n === 0);
      [...row.children].forEach((x, i) => x.classList.toggle('on', i === n && !taps));
    }
    if (document.activeElement !== seek && Math.floor(s) !== Number(seek.value)) { seek.value = Math.floor(s); fill(); }
  };
  raf = requestAnimationFrame(frame);
  L.signal.addEventListener('abort', () => { cancelAnimationFrame(raf); stopSong(); }, { once: true });
  L.on(document, 'visibilitychange', () => { if (document.hidden && going) stop(); });
  L.on(window, 'keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); leave(false); }
    else if (taps && [' ', 'f', 'j', 'd', 'k', 'F', 'J', 'D', 'K'].includes(e.key)) { e.preventDefault(); hit(); }
    else if (onControl(e)) { /* ボタンの上では、そのボタンに任せる */ }
    else if (e.key === ' ') { e.preventDefault(); toggle(); }
    else if (e.key === 'Enter') { e.preventDefault(); leave(true); }
  });
  // 叩くボタンは、離したときではなく、押した瞬間に数える
  L.on(tap, 'pointerdown', (e) => { if (taps) { e.preventDefault(); hit(); tap.dataset.held = '1'; } });
  tap.addEventListener('click', (e) => { if (tap.dataset.held) { delete tap.dataset.held; e.stopImmediatePropagation(); } }, { capture: true });
  if (import.meta.env?.DEV || window.__ONPU_E2E__) window.__beatFix = { grid: () => grid, heard, going: () => !!going };
  seek.value = Math.floor(at);
  hideToast(); // 「読み込みました」の知らせが、直すボタンに重ならないように
  draw();
  start();
  window.scrollTo(0, 0);
}
