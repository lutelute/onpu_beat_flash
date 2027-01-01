// ゲーム = 生成器（何を出すか）× 遊び方（どう出すか）
// 新しいゲームはここに 1 行足すだけ。生成器は generators/、遊び方は modes/ にある
import { GENERATORS } from './generators/index.js';
import { mountFlash } from './modes/flash.js';
import { mountQuiz } from './modes/quiz.js';
import { mountRhythm } from './modes/rhythm.js';
import { mountTap } from './modes/tap.js';
import { mountBattle } from './modes/battle.js';
import { mountSing } from './modes/sing.js';
import { mountDrum } from './modes/drum.js';

export const MODES = { flash: mountFlash, quiz: mountQuiz, rhythm: mountRhythm, tap: mountTap, battle: mountBattle, sing: mountSing, drum: mountDrum };

export const GROUPS = [
  { id: 'read', icon: 'eye', title: '読む' },
  { id: 'beat', icon: 'tap', title: '刻む' },
  { id: 'ear', icon: 'ear', title: '聴く' },
  {
    id: 'play', icon: 'mic', title: '弾く・歌う',
    links: [{ href: '#/tuner', tone: 'tuner', title: 'チューナー', brief: '音の高さのずれを見る' }],
  },
];

export const GAMES = [
  {
    id: 'flash', group: 'read', mode: 'flash', gen: 'reading', icon: 'flash',
    title: '譜読みフラッシュ', brief: '光った音符を、順に答える',
    lead: '音符が次々に光ります。消えたら、出た順に音名を答えてください。検定は 10級 から 五段 まで。',
    modeDefaults: { style: 'free', display: 'flash', count: 5, ms: 800, startLevel: '0', flashSound: false },
  },
  {
    id: 'quick', group: 'read', mode: 'quiz', gen: 'reading', icon: 'quick',
    title: '譜読み即答', brief: '1音ずつ、速く答える',
    lead: '1音ずつ出ます。できるだけ速く答えてください。苦手な音は「記録」で見られます。',
    lengths: ['time30', 'time60', 'count20', 'count50', 'endless'],
    modeDefaults: { length: 'time60', feedback: 'fast' },
  },
  {
    id: 'rhythm', group: 'read', mode: 'rhythm', gen: 'reading', icon: 'rhythm',
    title: '譜読みリズム', brief: '流れる音符に、線の上で答える',
    lead: '右から流れてくる音符を、縦の線に重なった瞬間に答えます。当たると音符の音が鳴り、メロディーになります。',
    modeDefaults: { pad: 'keys', bpm: 72, density: 'every2', length: 'n32', metronome: true, pitch: true, offset: 0 },
  },
  {
    id: 'battle', group: 'read', mode: 'battle', gen: 'reading', icon: 'battle',
    title: 'オトバトル', brief: '敵の五線を撃つ',
    lead: '降りてくる敵の五線を読み、その音を答えて撃ちます。ステージの最後はフレーズを持ったボス。音階や好きな曲（MIDI ファイル）でも戦えます。四方から迫る戦い方、ボス練習、5体連戦も。',
    // ホームの行の右に出す近道：名前・名前の続き（狭い画面では省く）・アイコン・行き先
    shortcuts: [['音階', '', 'scale', '#/game/battle?play=scale'], ['曲', '・MIDI', 'song', '#/game/battle?play=song'], ['ボス', '練習', 'battle', '#/game/battle?play=boss']],
    modeDefaults: { play: 'story', boss: '1', keys: 'count', scaleType: 'grow', song: 'twinkle', part: 'auto', density: 'normal', slen: 'n64', sig: 'each', arts: true, groove: true, field: 'fall', course: 'set', length: 's3', speed: 'auto', look: 'always', flashMs: 900, pad: 'keys', hint: false, colors: false, pitch: true },
  },
  {
    id: 'tap', group: 'beat', mode: 'tap', gen: 'rhythmPattern', icon: 'tap',
    title: 'リズム練習', brief: 'リズム譜に合わせて叩く',
    lead: 'リズム譜を見て、メトロノームに合わせて音符のところで叩きます。画面のビートパッドや MIDI 鍵盤でも叩けます。',
    modeDefaults: { bpm: 80, count: 'n8', pads: true, listen: true, metronome: true, offset: 0 },
  },
  {
    id: 'drum', group: 'beat', mode: 'drum', gen: 'drum', icon: 'drum',
    title: '太鼓ビート', brief: '知っている曲で、ドンとカッ',
    lead: '曲に合わせて、流れてくる音が丸に重なった瞬間に太鼓を叩きます。長い帯は連打。楽譜を見て叩くこともできます。',
    midiTip: '鍵盤は 白鍵 = ドン、黒鍵 = カッ。パッドは キック・スネア = ドン、ハット = カッ',
    modeDefaults: { view: 'lane', span: 'one', song: 'twinkle', part: 'auto', rate: 1, words: true, music: true, tone: globalThis.navigator?.connection?.saveData ? 'piano' : 'band', offset: 0 }, // 通信の節約がオンなら、楽器を読まない
  },
  {
    id: 'pitch', group: 'ear', mode: 'quiz', gen: 'pitch', icon: 'pitch',
    title: '音名当て', brief: '鳴った音の名前を答える',
    lead: '鳴った音の名前を答えます。基準の音（ド）を先に鳴らすと相対音感、なしにすると絶対音感の練習です。',
    lengths: ['count10', 'count20', 'count50', 'time60', 'endless'],
    modeDefaults: { length: 'count20', feedback: 'study' },
  },
  {
    id: 'interval', group: 'ear', mode: 'quiz', gen: 'interval', icon: 'interval',
    title: '音程当て', brief: '2つの音の隔たりを答える',
    lead: '2つの音の隔たり（何度か）を答えます。まちがえたら、選んだ音程と聞き比べられます。',
    lengths: ['count10', 'count20', 'count50', 'time60', 'endless'],
    modeDefaults: { length: 'count20', feedback: 'study' },
  },
  {
    id: 'chord', group: 'ear', mode: 'quiz', gen: 'chord', icon: 'chord',
    title: 'コード聞き取り', brief: '和音の種類を答える',
    lead: '鳴った和音の種類（メジャー・マイナー…）を答えます。根音は毎回変わります。',
    lengths: ['count10', 'count20', 'count50', 'time60', 'endless'],
    modeDefaults: { length: 'count20', feedback: 'study' },
  },
  {
    id: 'sing', group: 'play', mode: 'sing', gen: 'melody', icon: 'sing',
    title: 'なぞって採点', brief: '音の帯を、声や楽器でなぞる',
    lead: '流れてくる音の帯を、歌うか弾いてなぞります。高さの線が帯に重なるほど高得点。音程・安定・出だし・ビブラートを、カラオケの採点のように 100 点満点で。声や、弦楽器・管楽器のように音をのばせる楽器向けです（ピアノは音が減っていくので、点が出にくくなります）。',
    modeDefaults: { bpm: 72, guide: 'start', metronome: true, strict: 'normal' },
  },
];

export const gameById = (id) => GAMES.find((g) => g.id === id);
export const genOf = (game) => GENERATORS[game.gen];
