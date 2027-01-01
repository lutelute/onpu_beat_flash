// 録音した楽器の音（太鼓ビートの曲）。public/sounds/ の、楽器ごとに 1 つの mp3 を読み、1 音ずつ切り出して鳴らす
//
// ・読むのは、その曲で使う楽器だけ。一度読んだ mp3 は、ブラウザの中の入れ物（BOX）にしまい、次からは通信しない
// ・ほどいた音は、14 楽器まで覚えておく（iPhone のメモリのため。古いものから捨てる）
// ・mp3 の頭のずれはブラウザで違うので、どのファイルにも入っている「カチ」の場所から数える
// ・音量の計算は core/bandMix.js。出口（音量の設定・残響・割れ止め・stopAll）は render/audio.js のものを使う
import { INST, gainOf, mixOf, rowOf } from '../core/bandMix.js';
import { OFFLINE_PAGE } from '../core/appUrl.js';
import { joinVoice, offlinePorts, soundPorts } from './audio.js';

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

async function loadInst(name) {
  const url = urlOf(`${name}.mp3`);
  const box = await openBox();
  const had = await box?.match(url);
  const res = had ?? await fetch(url);
  if (!res.ok) throw new Error(`${name} ${res.status}`);
  const copy = had ? null : res.clone();
  const bytes = await res.arrayBuffer();
  while (gate) await gate.wait;
  const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes); // 画面の音の処理がまだ無くても、ほどける
  kept.set(name, { buffer, shift: shiftOf(buffer) });
  if (copy) box?.put(url, copy).catch(() => {}); // ほどけたものだけをしまう。いっぱいなら、しまわない
}

/** 「カチ」の場所のずれ（秒）。はじめの 0.2 秒で、いちばん大きいところ */
function shiftOf(buffer) {
  const d = buffer.getChannelData(0);
  const end = Math.min(d.length, Math.floor(0.2 * buffer.sampleRate));
  let at = 0;
  for (let i = 1; i < end; i++) if (Math.abs(d[i]) > Math.abs(d[at])) at = i;
  return Math.abs(d[at] ?? 0) > 0.05 ? at / buffer.sampleRate - index.mark : 0;
}

/** 楽器を読み込む → 全部そろったか（読めなくても例外にしない） */
export async function loadBand(names) {
  if (!HAS_BAND) return false;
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
export const bandReady = (names) => !!index && names.every((name) => kept.has(name));

/** 楽器ごとの道：音量 → 左右 → 素の音と、残響への送り */
function makeStrips({ ctx, dry, wet }) {
  const made = new Map();
  return (inst) => {
    if (made.has(inst)) return made.get(inst);
    const [, pan, rev] = INST[inst];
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
function strike(ctx, strip, e, t, d, mix) {
  const got = kept.get(e.inst);
  const rows = index.files[e.inst];
  const row = got && rowOf(rows, e);
  if (!row) return null;
  const rate = e.hit ? 1 : 2 ** ((e.midi - row[0]) / 12);
  const full = row[2] / rate; // 録音の長さ
  const peak = gainOf(rows, row, e) * (e.main ? mix.main : mix.back);
  const [, , , tail, attack] = INST[e.inst];
  const src = ctx.createBufferSource();
  src.buffer = got.buffer;
  src.playbackRate.value = rate;
  const out = ctx.createGain();
  const g = out.gain;
  let end = t + full;
  if (e.hit) g.setValueAtTime(peak, t);
  else if (index.hold.includes(e.inst)) {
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
    if (d < full) {
      g.setTargetAtTime(0, t + d, tail);
      end = Math.min(end, t + d + tail * 6);
    }
  }
  let to = out;
  if (!e.hit && e.vel < 0.5) {
    // 弱い音は、こもらせる
    to = ctx.createBiquadFilter();
    to.type = 'lowpass';
    to.frequency.value = 1500 + 14000 * e.vel * e.vel;
    to.Q.value = 0.3;
    out.connect(to);
  }
  src.connect(out);
  to.connect(strip(e.inst));
  src.start(t, Math.max(0, row[1] + got.shift), row[2]);
  src.stop(end);
  return { out, oscs: [src], at: t, end };
}

/** その曲の鳴らし方。読み込めていなければ null。→ (音, 時刻, 長さ)（時刻は audioNow の時計） */
export function makeBand(events, music, names) {
  if (!bandReady(names)) return null;
  const mix = mixOf(events, index, music);
  let ports = null;
  let strip = null;
  return (e, at, d) => {
    const now = soundPorts();
    if (!now) return;
    if (now.ctx !== ports?.ctx) { // はじめと、音の処理を作り直したあと
      ports = now;
      strip = makeStrips(now);
    }
    const v = strike(now.ctx, strip, e, Math.max(at, now.ctx.currentTime), d, mix);
    if (v) joinVoice(v);
  };
}

/** 手元で音を書き出す（確かめ用。画面では使わない）。which(音) が偽の音は抜く。戻り値は左右の波形 */
export async function renderBand(events, music, names, seconds, which = () => true) {
  if (!(await loadBand(names))) throw new Error('楽器が読めません');
  const mix = mixOf(events, index, music);
  const ports = offlinePorts(seconds, RATE);
  const strip = makeStrips(ports);
  for (const e of events) if (e.s < seconds && which(e)) strike(ports.ctx, strip, e, e.s, e.d, mix);
  const buf = await ports.ctx.startRendering();
  return [buf.getChannelData(0), buf.getChannelData(1)];
}
