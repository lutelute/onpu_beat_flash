// 太鼓ビート：曲に合わせて、流れてくる音が丸に重なった瞬間に太鼓を叩く
// 譜面は core/drumChart.js、判定・点・ゲージは core/drumGame.js、数えと結果のまとめは core/drumRun.js、レーンは render/drumLane.js、太鼓は ui/drumPad.js
//
// 時刻は「曲のもとの速さでの秒」s で持ち、速さ（rate）は core/songClock.js で掛ける。止める・途中から鳴らすのも、ここ。
// 音は鳴らしてから耳に届くまで outputDelay() だけ遅れるので、画面も判定も「いま聞こえている音」に合わせる（なぞって採点と同じ）。
// 「タイミングの調整」は、その遅れを引いたうえで残るずれ（叩き方のくせや、ブラウザの教えない遅れ）
import { h, onControl, typingInField } from '../ui/dom.js';
import { getSettings, saveSettings, globalSettings, recordAnswer, getRecord, offerRecord } from '../core/store.js';
import { audioReady, audioNow, audioRunning, clickAt, ensureAudio, outputDelay, playEventsAt, sfx, stopAll, stopSong, taikoAt } from '../render/audio.js';
import { HAS_BAND, cutBytes, holdDecoding, loadSounds, makeBand, soundsReady } from '../render/band.js';
import { listenFile } from '../render/listenFile.js';
import { FADE, dropTrack, loadTrack, playTrack } from '../render/track.js';
import { arrange, instsOf, previewBand } from '../core/arrange.js';
import { previewOf } from '../core/songSearch.js';
import { cutOf, firstVerse } from '../core/listen/song.js';
import { DRUM_LEVELS, drumChart, stars } from '../core/drumChart.js';
import { makeDrumGame } from '../core/drumGame.js';
import { withWords } from '../core/drumFlow.js';
import { CLEARED, FULL_COMBO, addOffset, bestKey, cardTempo, countIn, cueQueue, doneKey, headline, makeCues, recordId, resumeCount, summarize, voiceLimit, wrongSide } from '../core/drumRun.js';
import { FULL_NOTE } from '../core/scoreSong.js';
import { missedCells } from '../core/review.js';
import { makeSongClock } from '../core/songClock.js';
import { cardOf } from '../generators/rhythmPattern.js';
import { HOW_ART, VIEW_ART } from '../art/drumViews.js';
import { crowdPicture } from '../art/drumCrowd.js';
import { makeDrumLane } from '../render/drumLane.js';
import { makeDrumScore } from '../render/drumScore.js';
import { drumPad } from '../ui/drumPad.js';
import { icon } from '../ui/icons.js';
import { pauseButton, pauseCard } from '../ui/pauseCard.js';
import { runTools } from '../ui/runTools.js';
import { PRIVATE, dropSongs, importButton } from '../ui/songImport.js';
import { openSongPicker } from '../ui/songPicker.js';
import { toast } from '../ui/toast.js';
import { beatFix } from './beatFix.js';
import { liveSteps, phase, resultScreen, setupScreen, shareButton } from './common.js';
import { loadShelf } from './drumSongs.js';
import { rhythmCards } from './rhythmCards.js';
import { readShared } from './share.js';
import { AHEAD, BPM } from './tapCommon.js';

const RATES = [{ id: 0.6, label: '0.6倍' }, { id: 0.8, label: '0.8倍' }, { id: 1, label: 'ふつう' }, { id: 1.2, label: '1.2倍' }];
const RATE_STEPS = RATES.map(({ id }) => ({ id, label: `${id.toFixed(1)}倍` }));
const DELAY_STEP = 0.03; // 音の遅れは揺れるので、これより大きく変わったときだけ読み直す（秒）

const BAND_WAIT = 3000; // はじめるを押してから、楽器を待つ長さ（ミリ秒）。間に合わなければ、ピアノの音で始める
const PREVIEW_WAIT = 1500; // 同じく、試し聞き
const FULL_WAIT = 20000; // 全パートの曲は、楽器が多く、ピアノだけでは曲の形が変わるので、長く待つ
const NOT_HERE = 'この曲は、まだこの端末に入っていません。つながっているときに 1 回遊ぶと、次からはいつでも遊べます';
const TONES = [{ id: 'band', label: 'バンド' }, { id: 'piano', label: 'ピアノ' }];

// 曲（song）は曲の札で選ぶので、項目には出さない。パートは読み込んだ曲だけ
const VIEWS = [{ id: 'lane', label: '流れる丸', art: VIEW_ART.lane }, { id: 'score', label: '楽譜', art: VIEW_ART.score }];
const SPANS = [{ id: 'one', label: '1 番だけ' }, { id: 'all', label: '全部' }];
const FIELDS = () => [
  { key: 'view', type: 'segmented', label: '見せ方', options: VIEWS },
  { key: 'span', type: 'segmented', label: '長さ', options: SPANS, note: '1 番だけは、90 秒ほどの区切りのよいところまで' }, // 長い音源の曲だけ
  { key: 'rate', type: 'segmented', label: '速さ', options: RATES, note: '演奏中も変えられます' },
  { key: 'words', type: 'toggle', label: '口で言うリズム', note: '音の下に、ドン・カッを出します' },
  { key: 'music', type: 'toggle', label: '曲を鳴らす', note: 'オフにすると、拍の音だけになります' },
  ...(HAS_BAND ? [{ key: 'tone', type: 'segmented', label: '曲の音', options: TONES, show: (v) => v.music, note: 'バンドは、録音した楽器の音です。はじめの 1 回だけ、2MB ほど（全パートの曲は 5MB まで）読み込みます' }] : []),
  {
    key: 'offset', type: 'slider', label: 'タイミングの調整', min: -200, max: 200, step: 10,
    format: (v) => (v === 0 ? '0 ミリ秒' : `${v > 0 ? '+' : ''}${v} ミリ秒`),
    note: 'いつも「遅め」と出るならプラスへ（Bluetooth のイヤホンは音が遅れがち）',
  },
];
/** 音源の曲では、高さの変わる「速さ」と、楽器を選ぶ「曲の音」は出さない */
const fieldsFor = (s) => FIELDS().filter((f) => (s.audio ? !['rate', 'tone'].includes(f.key) && (f.key !== 'span' || cutOf(s) != null) : f.key !== 'span'));
const partOf = (ms) => (/^p\d+$/.test(ms.part) ? Number(ms.part.slice(1)) : undefined);
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const starText = (n) => `★${n}`;

export async function mountDrum(root, { game, gen, life, query }) {
  let gs = getSettings('gen', gen.id, gen.defaults, gen.fields);
  let ms = getSettings('mode', game.id, game.modeDefaults, FIELDS);
  const shared = readShared(query, { gen, game, modeFields: FIELDS });
  if (shared) ({ gs, ms } = shared);
  const saveGen = (p) => saveSettings('gen', gen.id, (gs = { ...gs, ...p }));
  const saveMode = (p) => saveSettings('mode', game.id, (ms = { ...ms, ...p }));

  phase('setup');
  let shelf = null;
  const open = async () => {
    root.replaceChildren(h('p', { class: 'lead center', role: 'status' }, '曲を読み込んでいます…'));
    try {
      shelf = await loadShelf();
    } catch {
      if (life.alive) {
        root.replaceChildren(
          h('p', { class: 'notice' }, '曲を読み込めませんでした。つながりを確かめて、もう一度試してください。'),
          h('button', { class: 'btn primary', onclick: open }, 'もう一度読み込む'));
      }
      return;
    }
    if (!life.alive) return;
    if (!shelf.has(ms.song)) {
      if (shared) toast('リンクの曲が見つからないので、はじめの曲で開きます');
      ms = { ...ms, song: game.modeDefaults.song, part: 'auto' };
    }
    if (!shelf.song(ms.song).parts[partOf(ms) ?? 0]) ms = { ...ms, part: 'auto' };
    if (shared) {
      saveGen({});
      saveMode({});
    }
    setup();
  };
  const song = () => shelf.song(ms.song);
  const isShort = (s) => !!s.audio && ms.span === 'one' && cutOf(s) != null;
  /** 遊ぶ曲（音源の長い曲は、1 番だけにできる）と、その速さ・自己ベストの鍵 */
  const tuneNow = () => { const s = song(); return isShort(s) ? firstVerse(s) : s; };
  const rateOf = (s) => (s.audio ? 1 : ms.rate);
  const recordKey = (s, level, rate) => bestKey(recordId(s), level, rate, s.audio ? (isShort(s) ? 'one' : 'auto') : ms.part);
  life.signal.addEventListener('abort', dropTrack, { once: true });

  // ---------------- 曲の音 ----------------
  const likesBand = () => HAS_BAND && ms.tone === 'band' && !song().audio;
  let made = null; // いちばん新しい編曲
  const bandOf = (tune, part) => {
    if (made?.tune !== tune || made.part !== part) {
      const chart = drumChart(tune, { part }); // 曲の音は、どの難しさでも同じ
      const events = arrange(tune, chart, { part });
      made = { tune, part, music: chart.music, events, insts: instsOf(events), score: tune.score };
    }
    return made;
  };
  const inTime = (b, ms) => Promise.race([loadSounds(b), new Promise((r) => setTimeout(r, b.score ? FULL_WAIT : ms))]);
  /** 曲を選んだときに、先に読み始める（全パートの曲は、曲のデータも）。読めなくても、ここでは知らせない */
  let asked = null;
  const prepare = async (s, part) => {
    asked = s.id;
    try {
      const tune = s.cover ? await shelf.open(s.id) : s;
      if (life.alive && asked === s.id && likesBand() && ms.music) await loadSounds(bandOf(tune, part));
    } catch { /* はじめるときに、もう一度読む */ }
  };
  const preview = async (s, still = () => true) => {
    asked = null;
    let tune = s;
    if (s.cover) {
      try {
        tune = await shelf.open(s.id);
      } catch {
        if (still()) toast(NOT_HERE, { ms: 8000 });
        return { events: [], play: () => {} };
      }
      if (!still()) return null;
    }
    if (tune.audio) {
      // 音源の曲は、盛り上がるところを 10 秒
      if (!await loadTrack(tune.id)) return { events: [], play: () => {} };
      const at = drumChart(tune).phrases.find((p) => p.heat === 3)?.s ?? 0;
      const from = tune.audio.at + at;
      return { events: [{ t: 0, d: 10 }], play: (e, when) => playTrack(tune.id, { from, at: when, gain: tune.audio.gain, until: from + e.d, fade: 1 }) };
    }
    const plain = tune.score ? { events: previewOf(tune) } : null; // 全パートの曲は、一覧の曲（表紙）に音が入っていない
    if (!(HAS_BAND && ms.tone === 'band')) return plain;
    const whole = bandOf(tune);
    // 全パートの曲は、試し聞きに要る音だけを用意する
    const b = tune.score ? { ...whole, events: previewBand(whole.events), whole: whole.events } : whole;
    if (!soundsReady(b)) await inTime(b, PREVIEW_WAIT);
    const play = makeBand(b);
    return play ? { events: tune.score ? b.events : previewBand(b.events), play } : plain;
  };
  // 自動テストから、音を書き出して測れるようにする
  if (import.meta.env?.DEV || window.__ONPU_E2E__) {
    window.__checkBand = async (...a) => (await import('../render/bandCheck.js')).checkBand(...a);
    window.__renderSong = async (...a) => (await import('../render/bandCheck.js')).renderSong(...a);
    window.__measure = async (...a) => (await import('../render/bandCheck.js')).measure(...a);
    window.__cutBytes = cutBytes;
    window.__listenFile = listenFile;
  }
  open();

  // ---------------- 始める前 ----------------
  function setup(picking = false) {
    const L = life.child();
    const card = h('section', { class: 'card song-card', 'aria-label': '曲' });
    const fields = () => {
      const s = song();
      if (s.audio) return fieldsFor(s);
      const part = s.own && s.parts.length > 1 ? [{
        key: 'part', type: 'select', label: '叩くパート',
        options: [{ id: 'auto', label: `おまかせ（${s.parts[s.main].name}）` }, ...s.parts.map((p, i) => ({ id: `p${i}`, label: `${p.name}（${p.notes.length}音）` }))],
      }] : [];
      const [view, ...more] = fieldsFor(s);
      return [view, ...part, ...more];
    };
    const fix = h('button', { type: 'button', class: 'btn small beatfix-open', onclick: () => {
      ensureAudio(); // 押した操作の中で音を起こす
      L.end();
      beatFix({ root, life, id: ms.song, offset: ms.offset, back: () => setup() });
    } }, '拍を直す');
    const drawCard = () => {
      const s = tuneNow();
      const rate = rateOf(s);
      const chart = s.cover ? { stars: shelf.stars(s.id, gs.level), length: s.sec, bpm: s.bpm } : drumChart(s, { level: gs.level, part: partOf(ms) });
      card.replaceChildren(
        h('div', { class: 'song-now' },
          h('b', { class: 'song-title' }, s.title),
          h('small', {}, s.note),
          s.full ? h('small', { class: 'song-full' }, h('span', { class: 'sr-full' }, '全パート'), FULL_NOTE[s.full]) : null,
          h('div', { class: 'song-facts' },
            h('span', { class: 'song-stars', 'aria-label': `むずかしさ ${chart.stars}` }, starText(chart.stars)),
            h('span', {}, fmtTime(chart.length / rate)),
            h('span', {}, `♩ = ${Math.round(chart.bpm * rate)}`))),
        h('button', { type: 'button', class: 'btn songpick-open', onclick: pick }, h('span', { class: 'ico', html: icon('song') }), '曲を選ぶ'),
        h('div', { class: 'song-own' }, s.audio ? fix : null, load, h('p', { class: 'field-note' }, `${PRIVATE}。`)));
      if (s.cover || (likesBand() && ms.music)) prepare(s, partOf(ms));
    };
    // 読み込んだら、その曲にして画面ごと作り直す（曲を選ぶ画面を開いていれば、いっしょに閉じる）
    const loaded = (s) => {
      saveMode({ song: s.id, part: 'auto' });
      L.end();
      setup();
    };
    const load = importButton({ L, onSong: loaded, cls: 'btn small', audio: true });
    dropSongs({ L, onSong: loaded, audio: true });
    const pick = () => openSongPicker({
      life: L, shelf, level: gs.level, current: () => ms.song, band: preview,
      onPick: (id) => { if (id !== ms.song) saveMode({ song: id, part: 'auto' }); },
      // 曲が替わると、項目（叩くパート）と自己ベストも変わるので、画面ごと作り直す
      onClose: () => {
        L.end();
        setup();
        root.querySelector('.songpick-open').focus({ preventScroll: true });
      },
    });
    setupScreen({
      root, game, gen, modeFields: fields, L, modeFirst: true, modeTitle: '遊び方', genTitle: '譜面',
      get: () => ({ gs, ms }),
      set: (p) => {
        if (p.gs) saveGen(p.gs);
        if (p.ms) saveMode(p.ms);
        drawCard();
      },
      info: () => {
        const s = song();
        const r = getRecord(recordKey(s, gs.level, rateOf(s)));
        return `自己ベスト（この曲・難しさ・${s.audio ? '長さ' : '速さ'}）:${r == null ? 'まだ記録なし' : `${r.toLocaleString('ja-JP')} 点`}`;
      },
      noShare: () => (song().own ? '読み込んだ曲は、この端末の中だけにあるので共有できません' : ''),
      onStart: run,
    });
    drawCard();
    root.querySelector('.lead').after(
      h('div', { class: 'drum-how' }, h('span', { html: HOW_ART }), h('p', {}, '太鼓のまん中を叩くと「ドン」、ふちを叩くと「カッ」。')),
      card);
    if (picking) pick();
  }

  // ---------------- 叩く ----------------
  async function run() {
    const L = life.child();
    phase('run');
    const wait = h('p', { class: 'lead center', role: 'status' }, '準備しています…');
    root.replaceChildren(wait);
    const sound = await audioReady();
    if (!L.alive) return;
    const clock = sound ? audioNow : () => performance.now() / 1000;
    let tune = tuneNow();
    if (tune.cover) {
      wait.textContent = '曲を読み込んでいます…';
      const { id } = tune;
      tune = await shelf.open(id).catch(() => null);
      if (!L.alive) return;
      if (!tune) {
        L.end();
        toast(NOT_HERE, { ms: 8000 });
        setup(true); // 一覧に戻って、ほかの曲を選べるように
        return;
      }
    }
    const { audio } = tune; // 音源の曲
    const part = partOf(ms);
    // 音源の曲：ほどいて持っておく（この曲だけ）
    const track = !!audio && sound && ms.music;
    if (track) {
      wait.textContent = '曲を用意しています…';
      const ok = await loadTrack(tune.id);
      if (!L.alive) return;
      if (!ok) {
        L.end();
        toast('曲のファイルを開けませんでした。この曲を消して、もう一度読み込んでください', { ms: 8000 });
        setup();
        return;
      }
    }
    // 楽器：読めなければ、いままでのピアノの音で。曲の途中では替えない
    let band = null;
    if (sound && ms.music && likesBand()) {
      const b = bandOf(tune, part);
      if (!soundsReady(b)) {
        wait.textContent = '楽器を用意しています…';
        await inTime(b, BAND_WAIT);
        if (!L.alive) return;
      }
      const play = makeBand(b);
      if (play) band = { play, events: b.events };
    }
    holdDecoding(true);
    L.signal.addEventListener('abort', () => holdDecoding(false), { once: true });
    const chartOf = (level) => drumChart(tune, { level, part });
    const chart = chartOf(gs.level); // 曲・小節線・長さは、難しさを変えても同じ
    const count = countIn(chart, tune);
    const offset = ms.offset / 1000;
    const level0 = gs.level;
    const rate0 = rateOf(tune);
    const rateNow = () => rateOf(tune);
    let changed = false; // 途中で難しさか速さを変えたか
    let ended = false;
    const log = []; // { cell, grade, dt, given }

    // 時計と鳴らすもの：曲の秒 s ⇔ 音の時計の秒。鳴らし始めを 0 拍めに置く（数えのあいだに速さを変えても、数字が飛ばないように）
    // 並びから、少し先までを順に予約する
    const take = cueQueue(makeCues(audio ? { ...chart, music: [] } : band ? { ...chart, music: band.events } : chart, count), (s) => deck.time(s));
    const freeRoom = () => (band ? voiceLimit(tune.score ? { all: 52, back: 47 } : { all: 34, back: 30 }) : voiceLimit()); // 編曲は 28 まで（全パートの曲は 44）。余韻や、遅れて重なったときのため
    let room;
    const deck = makeSongClock({ rate: rate0, source: {
      start: (s, at) => {
        take.seek(s);
        room = freeRoom();
        // 音源は 1 本だけ、曲の s 秒のところから。数えは、曲のはじまる前（あれば、曲の前の空き）に重なる
        if (track) playTrack(tune.id, { from: audio.at + s, at, gain: audio.gain, ...(audio.end != null && { until: audio.at + audio.end, fade: FADE }) });
      },
      stop: () => { if (sound) stopSong(); },
      pump: (now) => {
        for (const c of take(now + AHEAD)) {
          if (!sound) continue;
          const at = time(c.s);
          if (c.type === 'count') clickAt(at, c.accent);
          else if (c.type === 'beat') { if (!ms.music) clickAt(at, c.accent); }
          else if (ms.music && at > now - 0.1) {
            const d = Math.min(band ? 8 : 4, time(c.s + c.d) - at);
            if (!room(at, at + d, c.main)) continue;
            if (band) band.play(c, at, d);
            else playEventsAt([{ midi: c.midi, t: 0, d }], at, c.main ? 0.5 : 0.26);
          }
        }
      },
    } });
    const { time, songAt } = deck;
    deck.playFrom(count.from, clock() + 0.5);
    let lag = sound ? outputDelay() : 0; // 鳴らした音が聞こえるまで
    const readLag = () => {
      const d = sound ? outputDelay() : 0;
      if (Math.abs(d - lag) > DELAY_STEP) lag = d;
    };
    // 音の時計は、とびとびに進むブラウザがある。画面の動きは、コマの時計を音の時計に少しずつ寄せて使う
    let drift = null;
    const smooth = () => {
      const p = performance.now() / 1000;
      const d = clock() - p;
      drift = drift == null || Math.abs(d - drift) > 0.06 ? d : drift + (d - drift) * 0.06;
      return p + drift;
    };
    const judgeNow = () => clock() - lag - offset;

    // 一時停止
    let paused = false;
    let waking = false; // 「つづける」を押して、音の出口が起きるのを待っている
    let plan = count; // いまの数え（続けたあとは、止めたところの 1 小節前から）
    let mark = null; // 続けたあと、はじめに叩く音
    let stop = -Infinity; // 止めた、曲の秒（数えの途中で止めても、戻らない）
    let held = count.from; // 止まっている絵の、曲の秒
    let judgedTo = -Infinity; // 止めるまでに判定した、曲の秒
    let last = count.from; // さいごに描いたコマの、曲の秒
    let redraw = 0; // 止まっているあいだに、描き直すコマの数（画面の大きさ・見せ方が変わったとき）
    const heard = () => (paused ? held : songAt(clock() - lag)); // いま聞こえている、曲の秒

    const first = withWords(chart.notes);
    const play = makeDrumGame({ notes: first, time, level: gs.level });
    // 見せるもの（流れる丸か楽譜）。口は同じで、途中で替えられる（曲・判定・点は替わらない）
    const barSec = chart.perBar * (tune.score ? 60 / chart.bpm : chart.beats.length > 1 ? chart.beats[1] - chart.beats[0] : 60 / chart.bpm);
    const waiting = () => [...play.singles.filter((n) => !n.judged).map((n) => n.item), ...play.rolls.map((r) => r.item)].sort((a, b) => a.s - b.s);
    let lane = null;
    let V = null; // いまの見せ方の寿命
    const look = () => {
      V?.end();
      V = L.child();
      lane = ms.view === 'score' ? makeDrumScore({ L: V, chart }) : makeDrumLane({ L: V, barSec, phrases: chart.phrases });
      lane.load(waiting());
      redraw = 5;
    };
    look();

    const press = (kind) => {
      if (ended || paused) return;
      const r = play.press(kind, judgeNow());
      if (sound) taikoAt(kind, audioNow(), { big: !!(r?.both || (r?.grade && r.grade !== 'miss' && r.note.item.big)) });
      if (r?.roll) lane.rolled();
      else if (r?.grade) judged(r);
      else if (!r) lane.empty();
    };
    const pad = drumPad({ L, onHit: press });
    const judged = (r) => {
      const { cell } = r.note.item;
      const row = { cell, grade: r.grade, dt: r.dt, given: r.note.given };
      log.push(row);
      lane.judged(r, rateNow());
      if (cell && !wrongSide(row)) recordAnswer(gen.space, cell, { ok: r.grade !== 'miss', ms: r.grade !== 'miss' ? Math.abs(r.dt) * 1000 + 1 : undefined });
    };

    // 演奏しながら変えるもの
    const tools = runTools({ L, items: [
      ...liveSteps(gen, { get: () => gs, set: (p) => {
        saveGen(p);
        changed = true;
        // 見えている音は変えない。連打の途中で切り替わるところなら、その連打が終わってから
        let from = Math.max(heard() + lane.ahead(), stop + 0.2) + 0.1;
        for (const r of play.rolls) if (r.item.s < from && r.item.end > from) from = r.item.end + 0.1;
        const next = withWords(chartOf(p.level).notes);
        play.swap(next, from, p.level);
        lane.load(waiting());
      } }).map((it) => ({ ...it, main: true })),
      ...(audio ? [] : [{ id: 'rate', type: 'step', label: '速さ', options: RATE_STEPS, get: () => ms.rate, set: (rate) => {
        saveMode({ rate });
        changed = true;
        deck.setRate(rate, clock() + AHEAD); // 止まっていれば、続けたときから
        if (!paused) play.retime();
      } }]),
      { id: 'view', type: 'switch', label: '見せ方', on: '楽譜', off: '丸', get: () => ms.view === 'score', set: (on) => {
        saveMode({ view: on ? 'score' : 'lane' });
        const old = lane.el;
        look();
        old.replaceWith(lane.el);
      } },
    ] });
    const card = pauseCard({
      cls: 'drum-pause',
      body: h('p', { class: 'pause-song' }, tune.title),
      tools: tools.view(['level', 'rate'], 'run-tools in-card'),
      onResume: () => resume(),
      onRestart: () => {
        quit();
        run();
      },
      onQuit: () => finish(false),
    });
    root.replaceChildren(
      h('div', { class: 'runbar' },
        h('div', { class: 'progress drum-title' }, tune.title), tools.el,
        pauseButton({ onPause: () => pause(), keys: 'Esc・P' }),
        h('button', { class: 'btn ghost small', onclick: () => finish(false) }, 'やめる')),
      h('div', { class: 'stage-wrap drum-stage', dataset: { tone: 'drum' } }, lane.el),
      pad.el,
      card.el,
    );

    const draw = (now) => {
      const left = plan.beats.findLast((b) => now >= b.s)?.left ?? 0;
      lane.draw({ now, game: play, bars: chart.bars, beats: chart.beats, length: chart.length, words: ms.words, count: now < plan.end ? left : 0, again: plan !== count, mark });
    };
    let raf = 0;
    const frame = () => {
      if (!L.alive || ended) return;
      raf = requestAnimationFrame(frame);
      if (paused) {
        if (redraw > 0) {
          redraw--;
          draw(held);
        }
        return;
      }
      if (sound && !audioRunning()) return pause(); // 電話などで、音の出口だけが止められた
      readLag();
      deck.pump(clock());
      play.sweep(judgeNow()).forEach(judged);
      draw(songAt(smooth() - lag));
      last = heard();
      if (judgeNow() > time(chart.length) + 0.5) finish(true);
    };
    raf = requestAnimationFrame(frame);
    L.signal.addEventListener('abort', () => cancelAnimationFrame(raf), { once: true });
    L.on(window, 'resize', () => { redraw = 5; });

    const freeze = (on) => { for (const el of root.children) if (el !== card.el) el.inert = on; };
    function pause() {
      if (ended || paused) return;
      // 画面が長く止まっていたあとなら（端末の居眠りなど）、さいごに見えていたところで止めたことにする
      held = Math.min(heard(), last + 0.25);
      paused = true;
      stop = Math.max(stop, held);
      judgedTo = held - offset * rateNow();
      deck.stop();
      redraw = 0;
      freeze(true);
      card.show(true);
      card.focus();
    }
    async function resume() {
      if (!paused || waking) return;
      waking = true;
      const ok = !sound || await audioReady(1500); // 押したときに起こし直す（iPhone は、離れているあいだに音の出口が止まる）
      waking = false;
      if (!L.alive || ended || document.hidden) return;
      if (!ok) {
        card.say('音を出せませんでした。もう一度「つづける」を押してください。');
        return;
      }
      plan = resumeCount(chart, count, stop);
      lag = sound ? outputDelay() : 0; // 離れているあいだに、イヤホンが替わることがある
      drift = null;
      last = plan.from;
      paused = false;
      deck.playFrom(plan.from, clock() + 0.3);
      play.rewind(judgedTo);
      mark = waiting().find((n) => n.end == null || n.end > stop) ?? null;
      freeze(false);
      card.show(false);
      document.activeElement?.blur?.(); // Space・Enter を太鼓に戻す
    }
    const quit = () => {
      ended = true;
      deck.stop();
      L.end();
    };

    // 自動テストから、叩く時刻を覗けるようにする（rhythmCards.js と同じ）
    if (import.meta.env?.DEV || window.__ONPU_E2E__) {
      window.__drum = {
        game: play,
        tone: audio ? 'audio' : band ? 'band' : 'piano',
        tune,
        chart,
        press: (kind) => { press(kind); pad.flash(kind); },
        now: judgeNow,
        shown: () => lane.shown(), // いちばん新しい判定の見せ方（core/drumHit.js の hitLook）
        seen: () => heard() + lane.ahead(), // いま見えている終わり（曲の秒）
        rollNow: () => play.rolls.some((r) => judgeNow() >= time(r.from ?? r.item.s) && judgeNow() <= time(r.item.end)),
        heard,
        paused: () => paused,
        plan: () => plan,
      };
    }
    L.on(window, 'keydown', (e) => {
      if (typingInField(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (paused) resume();
        else pause();
      } else if (paused && (e.key === 'Enter' || e.key === ' ') && !onControl(e)) { // ボタンの上では、そのボタンに任せる
        e.preventDefault();
        resume();
      }
    });
    L.on(document, 'visibilitychange', () => { if (document.hidden) pause(); });
    if (document.hidden) pause(); // 準備のあいだに離れた

    function finish(completed) {
      if (ended) return;
      if (completed) {
        play.sweep(Infinity).forEach(judged);
        stopAll(); // さいごの太鼓は、鳴り終わるまで
      }
      quit();
      const score = play.score();
      if (!completed && !score.judged && !score.rollHits) { // まだ何も叩いていない
        setup();
        return;
      }
      result({ tune, chart, log, score, completed, changed, level: level0, rate: rate0, heardLag: lag });
    }
  }

  // ---------------- 結果 ----------------
  function result({ tune, chart, log, score, completed, changed, level, rate, heardLag }) {
    const L = life.child();
    const { tally, points, cleared } = score;
    const full = completed && score.judged > 0 && !tally.miss;
    const counts = completed && !changed;
    const key = recordKey(song(), level, rate);
    const isNew = counts && points > 0 && offerRecord(key, points);
    if (counts && (cleared || full)) offerRecord(doneKey(recordId(tune), level), full ? FULL_COMBO : CLEARED);
    if (completed && globalSettings().sound) sfx(cleared || full ? 'fanfare' : 'ok');
    const sum = summarize(log);
    const missed = missedCells(sum.rhythm).filter((id) => cardOf(id));
    const best = getRecord(key);
    const offset0 = ms.offset; // この回の調整（下のボタンで変わる前）
    const fix = addOffset(offset0, sum.lean) - offset0;
    const leanRow = fix ? () => {
      const sign = fix > 0 ? '+' : '−';
      const btn = h('button', { type: 'button', class: 'btn small', onclick: () => {
        saveMode({ offset: offset0 + fix });
        btn.disabled = true;
        btn.textContent = `調整に入れました（いま ${ms.offset > 0 ? '+' : ''}${ms.offset} ミリ秒）`;
      } }, `調整に入れる（${sign}${Math.abs(fix)} ミリ秒）`);
      return h('div', { class: 'lean-row' }, h('p', {}, `いつも ${Math.abs(sum.lean)} ミリ秒ほど${sum.lean > 0 ? '遅め' : '早め'}です`), btn);
    } : null;
    const levelText = changed ? '途中で変更' : `${DRUM_LEVELS[level].label} ${starText(stars(tune, level, partOf(ms)))}`;
    resultScreen({
      root, L, pass: completed && (cleared || full), art: crowdPicture,
      title: headline({ completed, misses: tally.miss, judged: score.judged, cleared, gauge: score.gauge }),
      sub: [tune.title, tune.audio?.end != null ? '1 番だけ' : '', levelText, !changed && rate !== 1 ? `${rate}倍` : ''].filter(Boolean).join('・'),
      badge: isNew ? '自己ベスト更新' : null,
      tiles: [
        ['点', points.toLocaleString('ja-JP'), 'wide'],
        ['正確さ', `${score.accuracy}%`, `third ${score.accuracy >= 90 ? 'ok' : ''}`],
        ['最大コンボ', `${score.maxStreak}`, 'third'],
        ['連打', `${score.rollHits}`, 'third'],
        ['Perfect', `${tally.perfect}`, 'dim'],
        ['Great', `${tally.great}`, 'dim'],
        ['Good', `${tally.good}`, 'dim'],
        ['Miss', `${tally.miss}`, tally.miss ? 'ng' : 'dim'],
      ],
      body: [leanRow].filter(Boolean),
      primary: ['もう一度', run],
      review: missed.length ? {
        life,
        label: `できなかったリズムをカードで練習（${missed.length}枚）`,
        note: '聴く・叩く　→',
        open: (back) => rhythmCards({
          root, life, back, sets: [{ id: 'missed', label: 'できなかったリズム', ids: missed }],
          // カードの「調整」は、音の遅れを引く前の時刻から引く（tap と同じ）ので、遅れも足して渡す
          ms: { pads: true, bpm: cardTempo(chart.bpm * rate, BPM), offset: offset0 + Math.round(heardLag * 1000) },
          mean: sum.hits >= 8 ? sum.mean : null,
        }),
      } : null,
      secondary: [['曲を選ぶ', () => setup(true)], ['設定を変える', () => setup()]],
      foot: [
        h('span', {}, changed ? `途中で難しさ${tune.audio ? '' : 'か速さ'}を変えたので、自己ベストには入りません` : `自己ベスト: ${best == null ? '—' : `${best.toLocaleString('ja-JP')} 点`}`),
        tune.own ? null : shareButton(game, gs, ms, null),
      ],
    });
  }
}
