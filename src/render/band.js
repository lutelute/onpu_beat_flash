// 録音した楽器の音（太鼓ビートの曲）。public/sounds/ の、楽器ごとに 1 つの mp3 を読み、1 音ずつ切り出して鳴らす
//
// ・読むのは、その曲で使う楽器だけ。一度読んだ mp3 は、ブラウザの中の入れ物（BOX）にしまい、次からは通信しない
// ・ほどいた音は、14 楽器まで覚えておく（iPhone のメモリのため。古いものから捨てる）
// ・mp3 の頭のずれはブラウザで違うので、どのファイルにも入っている「カチ」の場所から数える
// ・音量の計算は core/bandMix.js。出口（音量の設定・残響・割れ止め・stopAll）は render/audio.js のものを使う
// ・全パートの曲は楽器が多いので、1 つずつ順にほどき、使う高さだけを切り出して持つ（core/bandCuts.js）。曲を替えたら、前の曲の分は捨てる
//
// 1 曲ぶんの音 b = { events, music, insts, score?: 曲の score（全パートの曲だけ） }（modes/drum.js の bandOf）
import { INST, gainOf, mixOf, rowOf, scoreMix, seatOf } from '../core/bandMix.js';
import { CUT_RATE, cutsOf, rowKey } from '../core/bandCuts.js';
import { OFFLINE_PAGE } from '../core/appUrl.js';
import { joinVoice, offlinePorts, round07, soundPorts } from './audio.js';

/** 1 枚にまとめたオフライン版には、楽器が入っていない */
export const HAS_BAND = !OFFLINE_PAGE;
const KEEP = 14;
// アプリの版が上がっても消えない入れ物（src/sw-template.js は onpu- で始まる古いものだけを消す）。同じ名前の mp3 を作り直したら、数を上げる
const BOX = 'sounds-onpu-1';
const RATE = 44100;
const urlOf = (file) => `${import.meta.env.BASE_URL}sounds/${file}`;

let index = null; // 置き場の一覧
let indexing = null;
const kept = new Map(); // 楽器 → { buffer, shift }（使った順）
const coming = new Map(); // 読んでいる途中
let wanted = new Set(); // いまの曲の楽器（捨てない）
let gate = null; // 演奏中は、mp3 をほどくのを待つ

/** 演奏中は true。ほどく処理でコマが落ちないように、終わるまで待たせる */
export function holdDecoding(on) {
  if (on && !gate) {
    let open;
    const wait = new Promise((r) => { open = r; });
    gate = { wait, open };
  } else if (!on && gate) {
    gate.open();
    gate = null;
  }
}

function loadIndex() {
  indexing ??= fetch(urlOf('index.json')).then(async (res) => {
    if (!res.ok) throw new Error(`index.json ${res.status}`);
    index = await res.json();
  }).catch((e) => {
    indexing = null; // 次に呼ばれたとき、もう一度読む
    throw e;
  });
  return indexing;
}

const openBox = async () => {
  try {
    return await caches.open(BOX);
  } catch {
    return null; // 使えない環境（https でない・保存できない）では、毎回読む
  }
};

/** mp3 を読んで（しまってあれば通信しない）ほどく → { buffer, shift } */
async function openInst(name, go = () => true) {
  const url = urlOf(`${name}.mp3`);
  const box = await openBox();
  const had = await box?.match(url);
  const res = had ?? await fetch(url);
  if (!res.ok) throw new Error(`${name} ${res.status}`);
  const copy = had ? null : res.clone();
  const bytes = await res.arrayBuffer();
  while (gate) await gate.wait;
  if (!go()) throw new Error('曲が替わった');
  const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes); // 画面の音の処理がまだ無くても、ほどける
  if (copy) box?.put(url, copy).catch(() => {}); // ほどけたものだけをしまう。いっぱいなら、しまわない
  return { buffer, shift: shiftOf(buffer) };
}
const loadInst = async (name) => { kept.set(name, await openInst(name)); };

// ---- 全パートの曲 ----
let cuts = null; // いまの曲の { events, map: 楽器と高さ → 切り出した音, done, job }

/** 全パートの曲の音を用意する → 全部そろったか */
function loadCuts(b) {
  if (cuts?.events === b.events) return cuts.job;
  const mine = cuts = { events: b.events, map: new Map(), done: false, job: null };
  const go = () => cuts === mine;
  kept.clear();
  wanted = new Set();
  mine.job = (async () => {
    try {
      await loadIndex();
      const { list } = cutsOf(b.events, index);
      const names = [...new Set(list.map((x) => x.inst))];
      // 通信はまとめて先に始め、ほどくのは 1 つずつ
      const box = await openBox();
      if (box) await Promise.all(names.map(async (name) => {
        const url = urlOf(`${name}.mp3`);
        if (await box.match(url)) return;
        const res = await fetch(url);
        if (res.ok) await box.put(url, res).catch(() => {});
      }));
      for (const name of names) {
        const { buffer, shift } = await openInst(name, go);
        if (!go()) return false;
        const wave = buffer.getChannelData(0);
        for (const x of list) {
          if (x.inst !== name) continue;
          const at = Math.max(0, Math.round((x.from + shift) * CUT_RATE));
          const cut = new AudioBuffer({ length: Math.max(1, Math.ceil(x.sec * CUT_RATE)), numberOfChannels: 1, sampleRate: CUT_RATE });
          cut.copyToChannel(wave.subarray(at, at + cut.length), 0);
          mine.map.set(`${name} ${x.key}`, cut);
        }
      }
      mine.done = true;
      return true;
    } catch {
      if (go()) cuts = null; // 次に呼ばれたとき、もう一度読む
      return false;
    }
  })();
  return mine.job;
}
/** いま持っている、切り出した音の大きさ（バイト。自動テスト用） */
export const cutBytes = () => [...(cuts?.map.values() ?? [])].reduce((a, x) => a + x.length * 4, 0);

/** その曲の音を用意する → 全部そろったか（読めなくても例外にしない） */
export function loadSounds(b) {
  if (!HAS_BAND) return Promise.resolve(false);
  return b.score ? loadCuts(b) : loadBand(b.insts);
}
export const soundsReady = (b) => (b.score ? !!cuts?.done && cuts.events === b.events : bandReady(b.insts));

/** 「カチ」の場所のずれ（秒）。はじめの 0.2 秒で、いちばん大きいところ */
function shiftOf(buffer) {
  const d = buffer.getChannelData(0);
  const end = Math.min(d.length, Math.floor(0.2 * buffer.sampleRate));
  let at = 0;
  for (let i = 1; i < end; i++) if (Math.abs(d[i]) > Math.abs(d[at])) at = i;
  return Math.abs(d[at] ?? 0) > 0.05 ? at / buffer.sampleRate - index.mark : 0;
}

/** 楽器を読み込む → 全部そろったか（読めなくても例外にしない） */
async function loadBand(names) {
  cuts = null;
  wanted = new Set(names);
  try {
    await Promise.all([loadIndex(), ...names.map((name) => {
      if (kept.has(name)) return null;
      if (!coming.has(name)) coming.set(name, loadIndex().then(() => loadInst(name)).finally(() => coming.delete(name)));
      return coming.get(name);
    })]);
  } catch {
    return false;
  }
  for (const name of names) {
    const x = kept.get(name);
    if (!x) return false;
    kept.delete(name);
    kept.set(name, x); // 新しいほうへ
  }
  for (const name of kept.keys()) {
    if (kept.size <= KEEP) break;
    if (!wanted.has(name)) kept.delete(name);
  }
  return true;
}
const bandReady = (names) => !!index && names.every((name) => kept.has(name));

/** 楽器ごとの道：音量 → 左右 → 素の音と、残響への送り。全パートの曲は、舞台の席ごと */
function makeStrips({ ctx, dry, wet }, score) {
  const made = new Map();
  const seat = score ? (e) => seatOf(e, score.solo) : (e) => ({ key: e.inst, pan: INST[e.inst][1], rev: INST[e.inst][2] });
  return (e) => {
    const { key: inst, pan, rev } = seat(e);
    if (made.has(inst)) return made.get(inst);
    const input = ctx.createGain();
    input.gain.value = Math.SQRT2; // まん中に置くと 0.7 倍になるぶんを戻す（いままでの音は、左右に同じ大きさで出ている）
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    const send = ctx.createGain();
    send.gain.value = rev;
    input.connect(side).connect(dry);
    side.connect(send).connect(wet);
    made.set(inst, input);
    return input;
  };
}

/** 1 音を、時刻 t から d 秒。戻り値は止めるための部品（鳴らせなければ null） */
function strike(ctx, strip, e, t, d, mix, score) {
  const rows = index.files[e.inst];
  const row = rows && rowOf(rows, e);
  const cut = score && row ? cuts?.map.get(`${e.inst} ${rowKey(row)}`) : null;
  const got = cut ? { buffer: cut } : score ? null : kept.get(e.inst);
  if (!row || !got) return null;
  const rate = e.hit ? 1 : 2 ** ((e.midi - row[0]) / 12);
  const length = cut ? Math.min(row[2], cut.length / CUT_RATE) : row[2];
  const full = length / rate; // 録音の長さ
  const peak = gainOf(rows, row, e) * (e.main ? mix.main : mix.back);
  const [, , , tail, slow] = INST[e.inst];
  const attack = score && e.main ? Math.min(slow, 0.03) : slow; // 全パートの曲の旋律は、叩く手がかりなので、はっきり
  const src = ctx.createBufferSource();
  src.buffer = got.buffer;
  src.playbackRate.value = rate;
  const out = ctx.createGain();
  const g = out.gain;
  let end = t + full;
  if (e.hit) g.setValueAtTime(peak, t);
  else if (e.xin || e.xout) {
    // 長い音の継ぎ目：重ねて入れ替わる
    const len = Math.min(d, full);
    const turn = (x) => (x / e.d) * len; // 速さを変えていても、同じ割合で
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(peak, t + (e.xin ? turn(e.xin) : Math.min(attack, len / 3)));
    g.setValueAtTime(peak, t + len - (e.xout ? turn(e.xout) : Math.min(tail, len / 3)));
    g.linearRampToValueAtTime(0, t + len);
    end = Math.min(end, t + len);
  } else if (index.hold.includes(e.inst)) {
    // やわらかく立ち上げ、長い音は少しふくらませる。録音より長い音は、終わりへ向けて小さく
    const len = Math.min(d, full);
    const long = len > 1;
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(peak * (long ? 0.86 : 1), t + Math.min(attack, len / 3));
    if (long) g.linearRampToValueAtTime(peak, t + len * 0.35);
    if (d > full - 0.1) {
      g.setValueAtTime(peak, t + len * 0.55);
      g.linearRampToValueAtTime(0, t + full - 0.01);
    } else {
      g.setTargetAtTime(0, t + len, tail);
      end = Math.min(end, t + len + tail * 6);
    }
  } else {
    g.setValueAtTime(peak, t);
    if (score && e.inst === 'piano') {
      // 録音のピアノは減るのが早い（1 秒に 25dB ほど）。のばす音は、少しずつ持ち上げて、ほんとうのピアノくらいにする
      const hold = Math.min(d, full, 1.8);
      if (hold > 0.3) {
        const lift = e.midi < 60 ? 5 : e.midi < 72 ? 8 : 12; // 1 秒に dB
        g.setValueAtTime(peak, t + 0.1);
        g.exponentialRampToValueAtTime(peak * 10 ** ((lift * (hold - 0.1)) / 20), t + hold);
      }
    }
    if (d < full) {
      g.setTargetAtTime(0, t + d, tail);
      end = Math.min(end, t + d + tail * 6);
    }
    if (cut && end > t + full - 0.01 && length < row[2] - 0.01) {
      // 切り出した音の終わりで、ぷつっと切れないように
      const from = Math.max(t + 0.01, t + full - 0.15);
      if (d >= from - t) {
        g.setValueAtTime(peak, from);
        g.linearRampToValueAtTime(0, t + full);
      }
    }
  }
  let to = out;
  if (!e.hit && e.vel < (score ? 0.3 : 0.5)) {
    // 弱い音は、こもらせる（全パートの曲は、もとの強弱が広いので、ごく弱い音だけ、少し）
    to = ctx.createBiquadFilter();
    to.type = 'lowpass';
    to.frequency.value = score ? 3500 + 40000 * e.vel * e.vel : 1500 + 14000 * e.vel * e.vel;
    to.Q.value = 0.3;
    out.connect(to);
  }
  if (e.amp) {
    // 曲の終わりに向けて、消えていく
    const fade = ctx.createGain();
    fade.gain.setValueAtTime(e.amp[0], t);
    fade.gain.linearRampToValueAtTime(e.amp[1], t + d);
    to.connect(fade);
    to = fade;
  }
  src.connect(out);
  to.connect(strip(e));
  src.start(t, cut ? 0 : Math.max(0, row[1] + got.shift), length);
  src.stop(end);
  return { out, oscs: [src], at: t, end };
}

/** その曲の鳴らし方。読み込めていなければ null。→ (音, 時刻, 長さ)（時刻は audioNow の時計） */
export function makeBand(b) {
  if (!soundsReady(b)) return null;
  const { events, score } = b;
  const mix = score ? scoreMix(b.whole ?? events, index, score.gain) : mixOf(events, index, b.music); // whole = 試し聞きのとき、曲ぜんたいの並び
  let ports = null;
  let strip = null;
  return (e, at, d) => {
    const now = soundPorts();
    if (!now) return;
    if (now.ctx !== ports?.ctx) { // はじめと、音の処理を作り直したあと
      ports = now;
      strip = makeStrips(now, score);
    }
    const v = strike(now.ctx, strip, e, Math.max(at, now.ctx.currentTime), d, mix, score);
    if (v) joinVoice(v);
  };
}

/** 手元で音を書き出す（確かめ用。画面では使わない）。b は 1 曲ぶんの音、which(音) が偽の音は抜く。戻り値は左右の波形 */
export async function renderBand(b, seconds, which = () => true) {
  if (!(await loadSounds(b))) throw new Error('楽器が読めません');
  const { events, score } = b;
  const mix = score ? scoreMix(events, index, score.gain) : mixOf(events, index, b.music);
  const ports = offlinePorts(seconds, RATE);
  const strip = makeStrips(ports, score);
  for (const e of events) if (e.s < seconds && which(e)) strike(ports.ctx, strip, e, e.s, e.d, mix, score);
  const buf = await ports.ctx.startRendering();
  return [buf.getChannelData(0), buf.getChannelData(1)];
}
/** 同じものを、長い曲のために少しずつ書き出してつなぐ（音の数だけ遅くなるので、1 本で書き出すより速い） */
export async function renderLong(b, seconds, which = () => true) {
  if (!(await loadSounds(b))) throw new Error('楽器が読めません');
  const { events, score } = b;
  const mix = score ? scoreMix(events, index, score.gain) : mixOf(events, index, b.music);
  const out = [0, 1].map(() => new Float32Array(Math.ceil(seconds * RATE)));
  const part = 12;
  for (let from = 0; from < seconds; from += part) {
    const mine = events.filter((e) => e.s >= from && e.s < from + part && e.s < seconds && which(e));
    if (!mine.length) continue;
    const ports = offlinePorts(mine.reduce((m, e) => Math.max(m, e.s + e.d), 0) - from + 2.5, RATE, true);
    const strip = makeStrips(ports, score);
    for (const e of mine) strike(ports.ctx, strip, e, e.s - from, e.d, mix, score);
    const buf = await ports.ctx.startRendering();
    const at = Math.round(from * RATE);
    out.forEach((to, ch) => {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length && at + i < to.length; i++) to[at + i] += d[i];
    });
  }
  for (const d of out) for (let i = 0; i < d.length; i++) d[i] = round07(d[i]); // 割れ止めは、ぜんぶ足してから
  return out;
}
