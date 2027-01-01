// バトル（オトバトル）：降りてくる（または四方から迫る）敵の五線を読んで、その音を答えて撃つ
//
// 出題（音部記号・範囲・臨時記号・答え方）は「譜読み」の生成器の設定をそのまま使う。
// 「だんだん広がる」コースでは、もとのオトバトルの面のように、ステージごとに音部記号・範囲・臨時記号が増える。
// 「ボス練習」「5体連戦」は、もとのオトバトルにあった遊び方。群れを飛ばしてボスとだけ戦い、点数の代わりに星（3 つまで）を残す。
// 「音階」「曲」も、もとのオトバトルから。音階は調ごとに上り・下り・3度ずつ（core/scales.js）、曲は内蔵の曲か MIDI ファイルの
// 旋律が順番どおりに降りてきて、倒していくと曲になる（core/songs.js）。どちらも加線 1 本までの範囲で、音部記号は出題の設定を使う。
// しかけ（core/arts.js）：フェルマータ・特別な敵・ステージクリアごとのカード。ボスだけの戦いには入れない（星の条件をそろえるため）。
// 照準：画面をタップ（マウスなら重ねる）すると、同じ音の敵が 2 つ以上いるとき照準に近いほうを撃つ。
// 難しさ・音の範囲・近い敵の音名は、遊びながら変えられる（ui/runTools.js。上の帯と、一時停止の札）。
// 進行と判定は core/battleEngine.js、絵は render/battleCanvas.js。
// 答えは記録（苦手な音）にも数える。外したときは、いちばん近い敵の音をまちがえたものとして数える。
import { h, typingInField, onControl } from '../ui/dom.js';
import { makePad } from '../ui/pads.js';
import { onMidiNote } from '../ui/midi.js';
import { onMicLevel } from '../ui/mic.js';
import { makeRng, newSeed } from '../core/rng.js';
import { RANGES, CLEF_ORDER, CLEFS, chromaNameFlat } from '../core/music.js';
import { getSettings, saveSettings, globalSettings, recordAnswer, getRecord, offerRecord } from '../core/store.js';
import { audioReady, playEvents, stopAll, sfx } from '../render/audio.js';
import { makeGroove } from '../render/groove.js';
import { playTimeline, songEvents } from '../render/songPlayer.js';
import { battleStars, LEVELS, makeBattle, multiplier, rankOfTime, SPEEDS, stageParams } from '../core/battleEngine.js';
import { easiest, rankOf, spanText } from '../core/ladder.js';
import { runTools } from '../ui/runTools.js';
import { FERMATA } from '../core/arts.js';
import { KEY_CHOICES, TYPE_CHOICES, clarify, phrasePlan, scaleOfStage, scaleStep, signatureText, staffQuestion, wavePlan } from '../core/scales.js';
import { DENSITY, SONG_LENGTH, planSong, songQuestions } from '../core/songs.js';
import { allSongs, songById } from '../core/songStore.js';
import { mark, note } from '../core/progress.js';
import { makeBattleView } from '../render/battleCanvas.js';
import { breakdown, changedText, laddersOf, liveSteps, setupScreen, shareButton, spaceOf, snapshotWeights, weightFn, phase, resultScreen } from './common.js';
import { reviewMisses } from './quiz.js';
import { readShared } from './share.js';
import { makeBattleHud, ownedChips } from '../ui/battleHud.js';
import { songTools } from './battleSong.js';
import { toast } from '../ui/toast.js';

const LENGTH = {
  s3: { label: '3ステージ', n: 3 },
  s5: { label: '5ステージ', n: 5 },
  endless: { label: 'エンドレス', n: Infinity },
};
// 難しさ。設定と記録の中の名前（speed: slow・normal・fast）は、「敵の速さ」と呼んでいた 2.4 までと同じ
const SPEED_LABEL = { slow: 'やさしい', normal: 'ふつう', fast: 'むずかしい', expert: '達人', auto: 'おまかせ' };
const STEPS = ['slow', 'normal', 'fast', 'expert']; // やさしい順
// 遊びながら変える段。おまかせは左の端（曲・ボスだけの戦いには無い）
const LEVEL_STEPS = ['auto', ...STEPS].map((id) => ({ id, label: SPEED_LABEL[id] }));
const PACE_KEEP = { pace: 1 }; // おまかせの、前の回の終わりの速さ（次の回はここから始める）
const sec = (ms) => `${(ms / 1000).toFixed(2)}秒`;

// 「だんだん広がる」コース。はじめの 5 面は、もとのオトバトルの面の名前と順番（テノール記号を足してある）
const COURSE = [
  { name: 'ハ長調の門', clefs: ['treble'], range: 'staff', accidentals: 'none', news: 'ト音記号・五線の中の音から' },
  { name: '低音の森', clefs: ['treble', 'bass'], range: 'staff', accidentals: 'none', news: 'ヘ音記号が加わります' },
  { name: '半音の迷宮', clefs: ['treble', 'bass'], range: 'near', accidentals: 'sharp', news: '♯ と、五線のすぐ外の音が加わります' },
  { name: '三種の調べ', clefs: ['treble', 'bass', 'alto'], range: 'near', accidentals: 'both', news: 'アルト記号と ♭ が加わります' },
  { name: '不協和の王', clefs: ['treble', 'bass', 'alto', 'tenor'], range: 'ledger1', accidentals: 'both', news: 'テノール記号と加線1本が加わります' },
  { name: '混沌', clefs: CLEF_ORDER, range: 'ledger2', accidentals: 'both', news: '7つの音部記号すべて・加線2本まで' },
  { name: '混沌', clefs: CLEF_ORDER, range: 'ledger3', accidentals: 'both', news: '加線3本まで' },
];
const courseOf = (n) => {
  const c = COURSE[Math.min(n, COURSE.length) - 1];
  return n >= 6 ? { ...c, name: `混沌 ${n - 5}` } : c;
};

// ボスだけと戦う遊び方（ボス練習・5体連戦）。ボスは「だんだん広がる」のはじめの 5 面のもの
const BOSSES = 5;
const isTrial = (ms) => ms.play === 'boss' || ms.play === 'rush';
const isSong = (ms) => ms.play === 'song';
const isScale = (ms) => ms.play === 'scale';
const isGrow = (ms) => isTrial(ms) || (ms.play === 'story' && ms.course === 'grow');
const hasArts = (ms) => ms.arts && !isTrial(ms);
const PLAY_LABEL = { story: 'ステージ', scale: '音階', song: '曲', boss: 'ボス練習', rush: `${BOSSES}体連戦` };
// 「おまかせ」は群れごとに速さを合わせるので、群れの無いボス戦と、テンポの決まっている曲では「ふつう」と同じ
const speedOf = (ms) => ((isTrial(ms) || isSong(ms)) && ms.speed === 'auto' ? 'normal' : ms.speed);
/** 曲の並びの作り方（core/songs.js の planSong） */
const planOf = (ms) => ({ part: /^p\d+$/.test(ms.part) ? Number(ms.part.slice(1)) : undefined, density: ms.density, length: ms.slen, rate: 1 / SPEEDS[speedOf(ms)] });
/** 曲の一覧の名前（終えた曲に印） */
const songLabel = (s) => {
  const done = getRecord(`songdone|${s.id}`);
  return `${s.own ? '♪ ' : ''}${s.title}${done >= 2 ? '　★' : done ? '　✓' : ''}`;
};
const starText = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);

// 遊び方（設定の画面で出題より先に出す）と、細かい設定（出題のあと）
const mainFields = (cur) => [
  {
    key: 'play', type: 'segmented', label: '遊ぶもの',
    options: Object.entries(PLAY_LABEL).map(([id, label]) => ({ id, label })),
    note: '音階：調ごとに、上り・下り・3度ずつ。曲：旋律が順番どおりに降りてきて、倒していくと曲になります（MIDI ファイルも使えます）。ボス練習：好きなボスとすぐに戦います。5体連戦：残りのハートを引き継いで 5 体と続けて戦います（途中で回復しません）。どちらも、倒しきる・ハートを減らさない・外さない、で星が 1 つずつ',
  },
  {
    key: 'speed', type: 'segmented', label: '難しさ', options: Object.entries(SPEED_LABEL).map(([id, label]) => ({ id, label })),
    note: '敵の降りる速さと、出てくる間隔が変わります。1音を答えるのに、やさしいは3秒、ふつうは2秒、むずかしいは1秒、達人は0.7秒くらいの人向け。おまかせは、答える速さを測ってちょうどよく合わせ、次の回もその続きから始めます（曲・ボス練習・5体連戦では「ふつう」と同じ）',
  },
  {
    key: 'boss', type: 'segmented', label: 'ボス', show: (s) => s.play === 'boss',
    options: COURSE.slice(0, BOSSES).map((c, i) => ({ id: String(i + 1), label: `${i + 1}　${c.name}` })),
  },
  { key: 'keys', type: 'select', label: '調', show: isScale, options: KEY_CHOICES },
  {
    key: 'scaleType', type: 'segmented', label: '音階の種類', show: isScale, options: TYPE_CHOICES,
    note: 'だんだん増える：長音階から始まり、自然短・和声短・旋律短音階が加わります',
  },
  {
    key: 'song', type: 'select', label: '曲', show: isSong, options: allSongs().map((s) => ({ id: s.id, label: songLabel(s) })),
    note: '✓ は最後まで演奏した曲、★ は1つも外さなかった曲',
  },
  ...partField(cur),
  {
    key: 'density', type: 'segmented', label: '音の多さ', show: isSong, options: Object.entries(DENSITY).map(([id, d]) => ({ id, label: d.label })),
    note: '間隔のつまったところは音を間引き、間引いた音は伴奏として鳴らします',
  },
  { key: 'slen', type: 'segmented', label: '長さ', show: isSong, options: Object.entries(SONG_LENGTH).map(([id, d]) => ({ id, label: d.label })) },
  {
    key: 'sig', type: 'segmented', label: '♯・♭ の書き方', show: (s) => isScale(s) || isSong(s),
    options: [{ id: 'each', label: '音符に付ける' }, { id: 'key', label: '調号で読む' }],
    note: '調号で読む：調号にある ♯・♭ は音符に付けず、戦場の下に調号を出します。楽譜を読むときと同じ読み方です',
  },
  {
    key: 'field', type: 'segmented', label: '戦い方',
    options: [{ id: 'fall', label: '上から' }, { id: 'around', label: '四方から' }],
    note: '「四方から」は、もとのオトバトルのように、真ん中の砦へまわりから迫ってきます（縦長の画面では上と下から、横長なら左右からも）',
  },
  {
    key: 'course', type: 'segmented', label: 'ステージ', show: (s) => s.play === 'story',
    options: [{ id: 'set', label: 'この設定で' }, { id: 'grow', label: 'だんだん広がる' }],
    note: '「だんだん広がる」は、もとのオトバトルの面のように、ト音記号の五線の中から始まり、ヘ音記号・♯・アルト記号…と増えていきます（音部記号・範囲・臨時記号は面ごとに決まります）',
  },
  {
    key: 'length', type: 'segmented', label: '長さ', show: (s) => s.play === 'story' || isScale(s),
    options: Object.entries(LENGTH).map(([id, d]) => ({ id, label: d.label })),
    note: '1ステージ ＝ 敵の群れ 3つ ＋ ボス。ボスは五線の短いフレーズを持っていて、左から順に答えると削れます',
  },
  {
    key: 'arts', type: 'toggle', label: 'しかけを入れる', show: (s) => !isTrial(s),
    note: `フェルマータ：当てるとたまり、使うと${FERMATA.sec}秒ほど時間がゆっくりになって得点が2倍（Enter か左下のボタン。マイク・MIDI 鍵盤がオンなら、危ないときに自動）。ほかに、特別な敵（金・花火・よろい）と、ステージクリアごとに1枚選ぶカード。曲ではフェルマータだけ。ハイスコアは、しかけなしと別に残します`,
  },
  {
    key: 'look', type: 'segmented', label: '音符の見え方',
    options: [{ id: 'always', label: 'いつも見える' }, { id: 'flash', label: 'フラッシュ' }],
    note: 'フラッシュ：敵の音符は現れて少しのあいだだけ見え、あとは「?」になります。ボスのフレーズは 1 音ずつ光って消えるので、覚えて順に答えます。Space（砲台をタップ）でもう一度見られますが、コンボは切れます',
  },
  { key: 'flashMs', type: 'slider', label: '見える時間（1音）', min: 200, max: 2500, step: 50, format: sec, show: (s) => s.look === 'flash' },
];
/** 弾くパート（パートが 2 つ以上ある、読み込んだ曲だけ） */
function partField(cur) {
  const s = isSong(cur) ? songById(cur.song) : null;
  if (!s?.own || s.parts.length < 2) return [];
  return [{
    key: 'part', type: 'select', label: '弾くパート',
    options: [{ id: 'auto', label: `おまかせ（${s.parts[s.main].name}）` }, ...s.parts.map((p, i) => ({ id: `p${i}`, label: `${i + 1}　${p.name}（${p.notes.length}音）` }))],
    note: 'ほかのパートは伴奏として鳴ります',
  }];
}
const moreFields = () => [
  {
    key: 'pad', type: 'segmented', label: '答えるところ',
    options: [{ id: 'keys', label: '鍵盤' }, { id: 'buttons', label: 'ボタン' }],
    note: 'ボタン：大きなボタンで答えます（♯・♭ があるときは 12 音を 6 列 × 2 段に）。答え方を「高さまで（オクターブも）」にしているときは、どちらでも高さまで答える横長の鍵盤になります',
  },
  {
    key: 'hint', type: 'toggle', label: '近づいた敵に音名を出す（はじめての人向け）',
    note: '音名が出てから倒すと得点は半分で、苦手な音の記録にも数えません',
  },
  {
    key: 'colors', type: 'toggle', label: '音符を音ごとに色分けする（もとのオトバトルの色）',
    note: 'ドは赤、レは橙…と色で分かります。色で覚えてしまわないよう、慣れたら外しましょう。ハイスコアは色なしと別に残します',
  },
  {
    key: 'pitch', type: 'toggle', label: '倒したら音符の音を鳴らす',
    note: 'マイクで答える設定のときは鳴らしません（アプリの音をマイクが拾わないように）。「イヤホンで聞いている」をオンにすれば鳴ります',
  },
  {
    key: 'groove', type: 'toggle', label: '打楽器の伴奏（コンボで厚くなる）', show: (s) => !isSong(s),
    note: '高さの無い音だけなので、音符の音とは混ざりません。マイクで答える設定のときは鳴らしません',
  },
];

// ハイスコアの記録の名前。前からある「上から・この設定で・色なし」は前と同じ名前のまま
const recordKey = (gen, gs, ms) => {
  const extra = [ms.field === 'around' ? 'around' : '', ms.colors ? 'color' : '', ms.look === 'flash' ? `flash${ms.flashMs}` : '', hasArts(ms) ? 'arts' : ''].filter(Boolean).join('+');
  if (isSong(ms)) return `battlesong|${ms.song}|${ms.part}|${ms.density}|${ms.slen}|${gs.clefs.join('+')}|${gs.answer}|${ms.sig}|${speedOf(ms)}${extra ? `|${extra}` : ''}`;
  const what = isScale(ms) ? `scale:${ms.keys}:${ms.scaleType}:${ms.sig}:${gs.clefs.join('+')}:${gs.answer}` : ms.course === 'grow' ? `grow:${gs.answer}` : gen.signature(gs);
  return `battle|${what}|${ms.length}|${ms.speed}${extra ? `|${extra}` : ''}`;
};
/** ボス練習・5体連戦の星の記録の名前（ボス・答え方・速さ・見え方ごと） */
const starKey = (gs, ms) => {
  const extra = [ms.field === 'around' ? 'around' : '', ms.colors ? 'color' : '', ms.look === 'flash' ? `flash${ms.flashMs}` : ''].filter(Boolean).join('+');
  return `battlestars|${ms.play === 'rush' ? 'rush' : `boss${ms.boss}`}|${gs.answer}|${speedOf(ms)}${extra ? `|${extra}` : ''}`;
};
const bestStars = (gs, ms) => getRecord(starKey(gs, ms)) ?? 0;
// もとのオトバトル（同じ場所で公開していれば読める）の最高点。点の付け方が違うので、見せるだけ
const oldBest = () => {
  try {
    return Number(localStorage.getItem('otobattle_best_score')) || 0;
  } catch {
    return 0;
  }
};

const modeFields = (s) => [...mainFields(s), ...moreFields(s)];

/** 「音階」の面の一覧（設定の画面） */
const scalePreview = (ms, naming) =>
  h('ol', { class: 'course-list' }, Array.from({ length: 6 }, (_, i) => scaleOfStage(i + 1, { keys: ms.keys, type: ms.scaleType })).map((s) => h('li', {}, h('b', {}, `${s.name}`), h('span', {}, `${s.label}／${signatureText(s.fifths, naming)}`))));

/** 「だんだん広がる」の面の一覧（設定の画面で、出題の設定の代わりに見せる）。stars を渡すと、はじめの 5 面のボスの星も */
const coursePreview = (stars) =>
  h('ol', { class: 'course-list' },
    COURSE.slice(0, stars ? BOSSES : COURSE.length).map((c, i) => h('li', {},
      h('b', {}, i < 5 ? c.name : `混沌 ${i - 4}`),
      stars ? h('span', { class: 'stars', role: 'img', 'aria-label': `星 ${stars[i]} つ` }, starText(stars[i])) : null,
      h('span', {}, `${c.clefs.length === CLEF_ORDER.length ? '7つの音部記号' : c.clefs.map((k) => CLEFS[k].short).join('・')}／${RANGES[c.range].label}${c.accidentals === 'none' ? '' : `／${{ sharp: '♯', flat: '♭', both: '♯♭' }[c.accidentals]}`}`))));

export function mountBattle(root, { game, gen, life, query }) {
  const FIELDS = modeFields;
  let engine = null; // いちばん最近の 1 回（結果の画面で使う）
  let songPlan = null; // そのときの曲の並び（曲で戦ったときだけ）
  let gs = getSettings('gen', gen.id, gen.defaults, gen.fields);
  let ms = getSettings('mode', game.id, game.modeDefaults, FIELDS);
  const shared = readShared(query, { gen, game, modeFields: FIELDS });
  let sharedSeed = null;
  if (shared) {
    ({ gs, ms } = shared);
    saveSettings('gen', gen.id, gs);
    saveSettings('mode', game.id, ms);
    sharedSeed = shared.seed;
  }
  // もとのオトバトルの案内ページから来た人は、前と同じ遊び方（四方から・だんだん広がる）で始める
  if (!shared && new URLSearchParams(query || '').get('from') === 'otobattle') {
    ms = { ...ms, play: 'story', field: 'around', course: 'grow' };
    saveSettings('mode', game.id, ms);
    toast('もとのオトバトルと同じ「四方から・だんだん広がる」にしてあります');
  }
  // ホームの近道・きょうの課題から来たときは、その遊び方にして開く
  const want = new URLSearchParams(query || '').get('play');
  if (!shared && want && Object.hasOwn(PLAY_LABEL, want) && want !== ms.play) {
    ms = { ...ms, play: want };
    saveSettings('mode', game.id, ms);
  }
  const takeSeed = () => {
    const s = sharedSeed ?? newSeed();
    sharedSeed = null;
    return s;
  };

  setup();

  // ---------------- 設定 ----------------
  function setup() {
    // ボスごとの星。答え方や色分けなど、どの設定を変えても別の記録になるので、変えるたびに書き直す（info から）
    const bossList = h('div');
    const drawBosses = () => bossList.replaceChildren(
      coursePreview(COURSE.slice(0, BOSSES).map((_, i) => bestStars(gs, { ...ms, play: 'boss', boss: String(i + 1) }))));
    const L = life.child();
    const naming = globalSettings().naming;
    const tools = songTools({
      L, song: () => ms.song, plan: () => planOf(ms),
      onPick: (id) => {
        ms = { ...ms, song: id, part: 'auto' };
        saveSettings('mode', game.id, ms);
        L.end();
        setup();
      },
    });
    setupScreen({
      root, game, gen, modeFields: mainFields, moreFields, L, modeAfter: { song: tools.el }, modeTitle: '遊び方',
      noShare: () => (isSong(ms) && songById(ms.song).own ? '読み込んだ曲は、この端末の中だけにあるので共有できません' : ''), sharedSeed, modeFirst: true,
      // 「だんだん広がる」では、音部記号・範囲・臨時記号は面ごとに決まるので、出題の設定の代わりに面の一覧を見せる
      genView: (m) => (isGrow(m)
        ? {
          hide: ['clefs', 'range', 'accidentals'],
          note: h('div', { class: 'field-note' }, `${isTrial(m) ? 'ボス' : '面'}ごとに決まります（答え方と「苦手な音を多めに」はこの設定を使います）`, isTrial(m) ? bossList : coursePreview()),
        }
        : isScale(m) || isSong(m)
          ? {
            hide: ['range', 'accidentals', 'weak'],
            notes: { clefs: isScale(m) ? '2つ以上選ぶと、ステージごとに替わります' : '2つ以上選ぶと、8音ごとに替わります' },
            note: h('div', { class: 'field-note' },
              isScale(m) ? '選んだ音部記号で、加線1本までの高さに1オクターブの音階を置きます' : '選んだ音部記号に合わせて、曲をオクターブで動かして書きます（音はもとの高さで鳴ります）',
              isScale(m) ? scalePreview(m, naming) : null),
          }
          : null),
      get: () => ({ gs, ms }),
      set: (p) => {
        if (p.gs) saveSettings('gen', gen.id, (gs = p.gs));
        if (p.ms) {
          // 曲を替えたら、パートは選び直し
          saveSettings('mode', game.id, (ms = p.ms.song !== ms.song ? { ...p.ms, part: 'auto' } : p.ms));
          tools.refresh();
        }
      },
      info: () => {
        if (isTrial(ms)) {
          drawBosses();
          const what = [ms.play === 'boss' ? `ボス練習：${courseOf(Number(ms.boss)).name}` : PLAY_LABEL.rush, ms.field === 'around' ? '四方から' : '上から', SPEED_LABEL[speedOf(ms)], ms.look === 'flash' ? 'フラッシュ' : null].filter(Boolean).join('・');
          return `${what}　｜　最高の星: ${starText(bestStars(gs, ms))}`;
        }
        const r = getRecord(recordKey(gen, gs, ms));
        const old = ms.play === 'story' ? oldBest() : 0;
        // はじめるボタンの近くに、いまの遊び方を一行で
        const what = [isSong(ms) ? songById(ms.song).title : isScale(ms) ? '音階' : null, ms.field === 'around' ? '四方から' : '上から', isGrow(ms) ? 'だんだん広がる' : null, isSong(ms) ? SONG_LENGTH[ms.slen]?.label : LENGTH[ms.length]?.label, SPEED_LABEL[speedOf(ms)], ms.look === 'flash' ? 'フラッシュ' : null, ms.arts ? 'しかけ入り' : null].filter(Boolean).join('・');
        return `${what}　｜　ハイスコア: ${r == null ? 'まだ記録なし' : r.toLocaleString()}${old ? `　／　もとのオトバトルの最高点: ${old.toLocaleString()}（数え方が違うので別）` : ''}`;
      },
      onStart: () => run(takeSeed()),
    });
  }

  /** 結果の画面から、ボス n だけの練習に移る */
  function practice(n) {
    ms = { ...ms, play: 'boss', boss: String(n) };
    saveSettings('mode', game.id, ms);
    run(newSeed());
  }

  /** 結果の画面から、難しさだけを変えてもう一度 */
  function retry(speed) {
    ms = { ...ms, speed };
    saveSettings('mode', game.id, ms);
    run(newSeed());
  }

  // ---------------- 遊ぶ ----------------
  // 苦手の重み：「だんだん広がる」なら、どの面の音でも引けるように全部の音で
  const allGs = () => ({ ...gs, clefs: CLEF_ORDER, range: 'ledger3', accidentals: 'both' });
  async function run(seed, weights = snapshotWeights(gen, isGrow(ms) ? allGs() : gs)) {
    const L = life.child();
    phase('run');
    const g = globalSettings();
    const space = spaceOf(gen, gs);
    root.replaceChildren(h('p', { class: 'lead center' }, '準備しています…'));
    const sound = await audioReady();
    if (!L.alive) return;
    const micHears = g.mic && !g.micPhones; // マイクがスピーカーの音を拾うおそれがある
    const pitchSound = sound && ms.pitch && !micHears;
    // マイクで答えるときは、高さのある効果音を雑音の音に替える（マイクがアプリの音を聞かずに済む時間を短く）
    const MIC_SFX = { ok: 'pop', ng: 'thud', tick: null };
    const fx = (kind) => {
      const k = micHears && kind in MIC_SFX ? MIC_SFX[kind] : kind;
      if (k && sound && g.sound) sfx(k);
    };

    // 問題の素：ふつうの敵は 1 音ずつ、ボスは同じ音部記号の並び。
    // 乱数は「問題」「ボスの音部記号」「敵の出し方」で分ける（倒す速さや画面の幅で問題の並びが変わらないように）
    const rngQ = makeRng(seed);
    const rngClef = makeRng(seed + 7919);
    const rng = makeRng(seed + 104729);
    let weight = weightFn(weights);
    let prev = null;
    const grow = isGrow(ms);
    const trial = isTrial(ms);
    // 何ステージめから何ステージめまでか（ボス練習はその 1 体、5体連戦は 1〜5）
    const first = ms.play === 'boss' ? Number(ms.boss) : 1;
    const lastStage = ms.play === 'boss' ? first : ms.play === 'rush' ? BOSSES : isSong(ms) ? 1 : LENGTH[ms.length]?.n ?? 3;
    // 音階・曲：範囲は加線 1 本まで、♯・♭ は調に合わせて
    const scale = isScale(ms);
    const tune = isSong(ms) ? songById(ms.song) : null;
    const plan = tune ? planSong(tune, planOf(ms)) : null;
    const fixedGs = scale || tune ? { ...gs, range: 'ledger1', accidentals: 'both' } : null;
    const written = { signature: ms.sig === 'key', answer: gs.answer };
    // ステージ n の出題の設定（「だんだん広がる」なら面ごとに替わる）
    const gsOf = (n) => {
      if (fixedGs) return fixedGs;
      if (!grow) return gs;
      const c = courseOf(n);
      return { ...gs, clefs: c.clefs, range: c.range, accidentals: c.accidentals };
    };
    const ask = (s) => {
      const q = gen.make(s, { rng: rngQ, prev, weight });
      prev = q;
      return q;
    };
    // 音階：ステージごとに 1 つの調。群れは上り・下り・3 度ずつ、ボスは音階の一部
    const scaleAt = (n) => scaleOfStage(n, { keys: ms.keys, type: ms.scaleType });
    const scaleNote = (n, d, down) => {
      const sc = scaleAt(n);
      const clef = gs.clefs[(n - 1) % gs.clefs.length];
      return staffQuestion({ clef, step: scaleStep(clef, sc, d), acc: (down ? sc.down : sc.up)[d].acc, fifths: sc.fifths, frame: RANGES.ledger1, ...written });
    };
    // 曲：順番どおりの音。音部記号は 8 音ごと（ボスはフレーズごと）に替える
    const songQ = plan && songQuestions(plan, { range: 'ledger1', ...written });
    const songClefs = rngClef.shuffle(gs.clefs);
    const bossFrom = plan ? plan.notes.length - plan.finale.reduce((a, x) => a + x, 0) : 0;

    const make = (n = 1, at = {}) => {
      if (plan) return songQ(plan.notes[at.i], songClefs[Math.floor(at.i / 8) % songClefs.length]);
      if (scale) {
        if (at.minion || at.again) return scaleNote(n, rngQ.int(8), false);
        const w = wavePlan(n, at.wave);
        return scaleNote(n, w.list[at.i], w.down);
      }
      return ask(gsOf(n));
    };
    const makePhrase = (k, n = 1, nth = 0) => {
      if (plan) {
        const from = bossFrom + plan.finale.slice(0, nth).reduce((a, x) => a + x, 0);
        return clarify(plan.notes.slice(from, from + k).map((x) => songQ(x, songClefs[nth % songClefs.length])));
      }
      if (scale) return clarify(phrasePlan(rngQ, k).map((x) => scaleNote(n, x.d, x.down)));
      const sg = gsOf(n);
      const one = { ...sg, clefs: [rngClef.pick(sg.clefs)] };
      return Array.from({ length: k }, () => ask(one));
    };

    // 遊びながら変えるもの：難しさ、（この設定で戦うときだけ）音の範囲、近い敵の音名
    const used = []; // 答えたとき・届かれたときの { speed, range }。記録は、いちばんやさしかったものにする
    let changed = false; // 途中で出題を変えたか（同じ展開は出せない）
    const rate0 = SPEEDS[speedOf(ms)]; // 曲の並びを作ったときの速さ
    const ranges = laddersOf(gen).range;
    let wide = gsOf(first).range; // いまの面で使った、いちばん広い範囲（札は、これが入る高さにする）
    const levels = LEVEL_STEPS.filter((o) => o.id !== 'auto' || !(trial || tune));
    const saveMode = (p) => saveSettings('mode', game.id, (ms = { ...ms, ...p }));
    let b = null; // 進行（core/battleEngine.js）
    const tools = runTools({ L, items: [
      {
        id: 'speed', type: 'step', label: '難しさ', main: true, options: levels, get: () => speedOf(ms),
        // おまかせのあいだは、いまの速さにいちばん近い段から上げ下げする
        rank: () => {
          if (speedOf(ms) !== 'auto') return rankOf(levels, speedOf(ms));
          const r = b ? rankOfTime(b.s.pace, STEPS) : 1;
          return r < 0 ? 0 : 1 + r;
        },
        text: (id) => SPEED_LABEL[id],
        set: (speed) => {
          if (speedOf(ms) === 'auto' && b.s.tuned) saveSettings('mode', 'battlePace', { pace: Math.round(b.s.pace * 100) / 100 });
          saveMode({ speed });
          b.retune({ speed: LEVELS[speed], adapt: speed === 'auto', songRate: rate0 / SPEEDS[speed] });
        },
      },
      ...(grow || fixedGs ? [] : liveSteps(gen, { keys: ['range'], get: () => gs, set: (p) => {
        saveSettings('gen', gen.id, (gs = { ...gs, ...p }));
        weights = snapshotWeights(gen, gs);
        weight = weightFn(weights);
        changed = true;
        // 広げたら、札の高さと答えるところも広げる。縮めるのは、敵がいなくなる次のステージから
        if (rankOf(ranges, gs.range) > rankOf(ranges, wide)) fit({ ...gs, range: (wide = gs.range) });
        hud.say('次に出てくる敵から変わります', '', 1600);
      } })),
      { id: 'hint', type: 'switch', label: '近い敵の音名', get: () => ms.hint, set: (hint) => {
        saveMode({ hint });
        b.retune({ hint });
      } },
    ] });

    // 画面：上に状態（ui/battleHud.js）、真ん中に戦場（render/battleCanvas.js）、下に答え（ui/pads.js）
    const hud = makeBattleHud({ onPause: () => pause(true), onResume: () => pause(false), onQuit: () => finish('quit'), onPick: choose, onFermata: useFermata, tools: { bar: tools.el, card: tools.view(undefined, 'run-tools in-card') } });
    const around = ms.field === 'around';
    const canvas = h('canvas', {
      class: 'battle-canvas',
      'aria-label': around ? 'バトルの画面。四方から真ん中の砦へ迫る五線の音を答えて撃ちます' : 'バトルの画面。上から降りてくる五線の音を答えて撃ちます',
    });
    const wrap = h('div', { class: 'stage-wrap battle', dataset: { tone: 'battle', field: ms.field } }, canvas, around ? null : hud.fermata, hud.banner, hud.cardBox, hud.pauseBox);

    // 答えるところ：「鍵盤」なら鍵盤の形、「ボタン」なら大きなボタン（12 音のときは 6 列 × 2 段）
    const padOf = (sg) => {
      const spec = gen.answerPad(sg);
      if (ms.pad === 'keys' && spec.type === 'name7') return { type: 'chroma', whiteOnly: true };
      if (ms.pad === 'buttons' && spec.type === 'chroma') return { ...spec, grid: true };
      return spec;
    };
    let padKey = JSON.stringify(padOf(gsOf(first)));
    let pad = makePad(padOf(gsOf(first)), { naming: g.naming, keyHints: g.keyHints, onAnswer: press });
    // 四方からは左下からも敵が来るので、フェルマータのボタンは知らせの行に置く
    const foot = around && hasArts(ms) ? h('div', { class: 'battle-foot' }, hud.fermata, hud.notice) : hud.notice;
    root.replaceChildren(hud.bar, wrap, foot, pad.el);

    const view = makeBattleView(canvas, {
      frame: RANGES[gsOf(first).range], clefs: gsOf(first).clefs, maxPhrase: stageParams(99).phrase, naming: g.naming,
      field: ms.field, colors: ms.colors, answerLabel: (id) => gen.answerLabel(id, gs, g.naming),
      look: ms.look, flashMs: ms.flashMs,
      // 景色：音階は 6 面で一回り、曲は曲ごとに決まった景色
      sceneOf: scale ? (n) => ((n - 1) % 6) + 1 : tune ? () => ([...tune.id].reduce((a, c) => a + c.charCodeAt(0), 0) % 5) + 1 : undefined,
    });
    const flash = ms.look === 'flash';
    b = makeBattle({
      rng, make, makePhrase, field: ms.field, ...view.resize(),
      speed: LEVELS[speedOf(ms)] ?? 1, pace: getSettings('mode', 'battlePace', PACE_KEEP).pace * 1.06, first, stages: lastStage, bossOnly: trial, hint: ms.hint, adapt: speedOf(ms) === 'auto',
      waveQuota: scale ? (n, w) => wavePlan(n, w).list.length : null,
      song: plan ? songForEngine(plan, bossFrom) : null,
      arts: hasArts(ms), rngArts: makeRng(seed + 15485863), autoFermata: g.mic || g.midi,
    });
    // ステージが替わったら（敵はいない時）、パネルの高さと答えるところを合わせ直す（「だんだん広がる」と、途中で範囲を変えたとき）
    function applyStage(n) {
      const sg = gsOf(n);
      if (!grow && sg.range === wide) return;
      wide = sg.range;
      fit(sg);
    }
    /** 札の高さと答えるところを、出題 sg に合わせる */
    function fit(sg) {
      view.configure({ frame: RANGES[sg.range], clefs: sg.clefs });
      b.setLayout(view.resize());
      const spec = padOf(sg);
      const k = JSON.stringify(spec);
      if (k !== padKey) {
        padKey = k;
        const next = makePad(spec, { naming: g.naming, keyHints: g.keyHints, onAnswer: press });
        pad.el.replaceWith(next.el);
        pad = next;
      }
    }

    // 照準：タップ（マウスは重ねる）した場所。null ならいちばん砦に近い敵を撃つ
    let aim = null;
    const rank = (c) => {
      const p = c === 'boss' ? view.bossNoteAt(b.s.boss) : view.where(c);
      return Math.hypot(p.x - aim.x, p.y - aim.y);
    };
    const at = (e) => ({ x: e.offsetX, y: e.offsetY });
    L.on(canvas, 'pointermove', (e) => {
      if (e.pointerType === 'mouse') aim = at(e);
    });
    L.on(canvas, 'pointerleave', (e) => {
      if (e.pointerType === 'mouse') aim = null;
    });
    L.on(canvas, 'pointerdown', (e) => {
      const p = at(e);
      // フラッシュ表示：砲台を押すと「もう一度見る」
      if (flash && view.onCannon(p)) return peek();
      // 指：照準のところをもう一度タップすると外す
      if (e.pointerType !== 'mouse' && aim && Math.hypot(aim.x - p.x, aim.y - p.y) < 30) aim = null;
      else aim = p;
    });
    // 開発中だけ、自動テストから中を覗けるようにする
    // 開発中と、ブラウザの通しの確認（tests/e2e）では、中を見られるようにする
    if (import.meta.env?.DEV || window.__ONPU_E2E__) window.__battle = { b, press, view, aim: (p) => (aim = p) };
    const ro = new ResizeObserver(() => b.setLayout(view.resize()));
    ro.observe(wrap);
    L.signal.addEventListener('abort', () => ro.disconnect(), { once: true });
    // 端末の明るさが変わったら、色を読み直す
    L.on(matchMedia('(prefers-color-scheme: dark)'), 'change', () => b.setLayout(view.resize()));

    let paused = false;
    let paceNote = ''; // おまかせで速さを変えたとき、次の見出しに添える
    let ended = false;
    let last = 0;
    const showBanner = hud.show;

    function updateHud() {
      const s = b.s;
      hud.update({
        hearts: s.hearts, maxHearts: s.maxHearts, stage: s.stage, total: LENGTH[ms.length]?.n ?? Infinity,
        boss: s.phase === 'boss' || s.phase === 'bossIntro', wave: s.wave, waves: b.params().waves,
        name: grow ? courseOf(s.stage).name : scale ? stageName(s.stage) : '', score: s.score, combo: s.combo, comboStep: s.mods.comboStep,
        ...(tune ? { title: tune.title, total: Infinity, tag: `${songAt(s)} / ${plan.notes.length} 音` } : {}),
        ...(trial ? { title: `ボス ${s.stage}`, total: ms.play === 'rush' ? BOSSES : Infinity, tag: PLAY_LABEL[ms.play] } : {}),
      });
    }

    /** 曲の何音めまで来たか（群れは出てきた音、フィナーレは弾いた音） */
    function songAt(s) {
      if (s.phase === 'clear' || s.phase === 'won') return plan.notes.length;
      const done = s.boss ? plan.finale.slice(0, s.boss.maxHp - s.boss.hp).reduce((a, x) => a + x, 0) + s.boss.idx : 0;
      return Math.min(plan.notes.length, s.spawned + done);
    }
    const stageName = (n) => scaleAt(n).name;
    // 調号で読むとき：音符に ♯・♭ が付かないので、調号を戦場の下にずっと出しておく
    const signatureLine = (n) => (ms.sig !== 'key' || !(scale || tune) ? '' : `調号　${signatureText(tune ? plan.fifths : scaleAt(n).fifths, g.naming)}`);
    /** 倒した音を鳴らす。曲なら、次の音までの伴奏も続けて鳴らす */
    const tail = new Set();
    function stopTail() {
      for (const id of tail) L.clear(id);
      tail.clear();
    }
    function ring(q, d) {
      if (!pitchSound) return fx('pop');
      const n = q.song;
      playEvents(n ? q.sound : q.sound.map((x) => ({ ...x, d })), { delay: 0.005, vel: n ? 0.72 : 0.62 });
      if (!n) return;
      stopTail();
      for (const x of n.tail) {
        if (x.t < 0.02) playEvents([{ midi: x.midi, t: 0, d: x.d }], { delay: 0.005, vel: 0.34 });
        else tail.add(L.timeout(() => playEvents([{ midi: x.midi, t: 0, d: x.d / b.s.songRate }], { delay: 0.005, vel: 0.34 }), (x.t * 1000) / b.s.songRate));
      }
    }
    // 成績に数える（ミ♯・シ♯ のような、譜読みの記録に無い綴りは数えない）
    const count = (q, ok, given = null) => {
      if (q && !q.odd) recordAnswer(space, q.key, { ok, given });
    };
    const groove = makeGroove();
    const drums = sound && g.sound && ms.groove && !micHears && !tune;

    // 答えた鍵盤を少しのあいだ緑（当たり）か赤（外れ）に光らせる（MIDI・マイクで答えたときも、何が届いたか分かるように）
    let keyTimer = 0;
    function flashKey(id, cls) {
      L.clear(keyTimer);
      pad.clear();
      pad.mark(id, cls);
      keyTimer = L.timeout(() => pad.clear(), 260);
    }

    // 出来事 → 絵・音・記録・見出し
    function handle(events) {
      for (const ev of events) {
        if (['hit', 'boss', 'miss', 'breach', 'bossBreach'].includes(ev.type)) used.push({ speed: speedOf(ms), range: gs.range });
        view.fx(ev, b.s);
        if (ev.type === 'hit') flashKey(ev.q.answer, 'ok');
        else if (ev.type === 'boss') flashKey(ev.q.answer, 'ok');
        else if (ev.type === 'miss') flashKey(ev.id, 'ng');
        if (ev.type === 'hit') {
          if (!ev.hinted) count(ev.q, true);
          ring(ev.q, 0.6);
          if (ev.broke) hud.say('よろいが割れた！　次の音は？', 'good', 1200);
        } else if (ev.type === 'boss') {
          count(ev.q, true);
          ring(ev.q, 0.5);
          if (ev.phraseDone && !ev.down) {
            if (!tune) fx('ok');
            showBanner('フレーズ成功！', `ボスの残り ${b.s.boss?.hp ?? 0}`, 1100, 'small');
          }
        } else if (ev.type === 'miss') {
          // 音名が出ている敵のぶんは、倒したときと同じく記録に数えない
          if (!ev.hinted) count(ev.q, false, ev.id);
          fx('ng');
          // 何と答えたか（マイク・MIDI で答えたとき、何が届いたか分かるように）。正解は出さない
          hud.say(`× ${gen.answerLabel(ev.id, gs, g.naming)}　その音の敵はいません`, 'bad', 1400);
        } else if (ev.type === 'breach') {
          if (!ev.e.hinted) count(ev.e.q, false);
          fx('thud');
          hud.say(`届かれた：${ev.e.q.reveal(g.naming)} だった${ev.guarded ? '（続けて届いたのでハートはそのまま）' : ''}`, 'bad');
        } else if (ev.type === 'bossBreach') {
          count(b.s.boss.phrase[b.s.boss.idx], false);
          fx('thud');
          showBanner('ボスに届かれた！', `ハート −${ev.n}`, 1300, 'bad');
        } else if (ev.type === 'phase') {
          if (ev.phase === 'intro') {
            applyStage(ev.stage);
            const first = flash
              ? '消えたら Space（砲台をタップ）でもう一度見られます'
              : around ? '迫ってくる五線の音を答えて撃とう' : '降りてくる五線の音を答えて撃とう';
            if (tune) showBanner(tune.title, '曲の順番どおりに音がやってきます', 2000);
            else if (scale) {
              const sc = scaleAt(ev.stage);
              showBanner(`ステージ ${ev.stage}　${sc.name}`, `${sc.label}・${signatureText(sc.fifths, g.naming)}・まずは上り`, 2000);
            } else if (grow) {
              const c = courseOf(ev.stage);
              showBanner(`ステージ ${ev.stage}　${c.name}`, ev.stage <= COURSE.length ? c.news : '敵が速くなります', 2000);
            } else showBanner(`ステージ ${ev.stage}`, ev.stage === 1 ? first : '敵が速くなります', 1700);
          }
          else if (ev.phase === 'between') {
            const next = [scale ? wavePlan(ev.stage, ev.wave).label : '', paceNote].filter(Boolean).join('・');
            showBanner(`群れ ${ev.wave}/${b.params().waves}`, next, next ? 1400 : 1100, 'small');
            paceNote = '';
          }
          else if (ev.phase === 'bossIntro') {
            if (trial) applyStage(ev.stage);
            if (tune) showBanner('フィナーレ', '曲の続きを、左から順に', 1900, 'bad');
            else showBanner(trial ? `ボス ${ev.stage}　${courseOf(ev.stage).name}` : 'ボス出現', flash ? '1音ずつ光るフレーズを覚えて、順に答えよう' : 'フレーズを左から順に答えよう', 1900, 'bad');
            paceNote = '';
            fx('tick');
          }
        } else if (ev.type === 'pace') {
          tools.draw(); // おまかせの、いまの速さの目盛り
          paceNote = ev.slower ? '少しゆっくりにします' : '少し速くします';
          if (b.s.phase === 'wave') { // はじめの群れの途中で合わせたとき
            hud.say(`おまかせ：${paceNote}`, '', 1600);
            paceNote = '';
          }
        } else if (ev.type === 'bossDown') {
          if (!tune) note('boss');
        } else if (ev.type === 'cards') {
          stopTail();
          fx('tick');
          hud.showCards(ev.cards, b.s.owned, [0, 4, 7].map((pc) => chromaNameFlat(pc, g.naming)));
        } else if (ev.type === 'card') {
          fx('ok');
          hud.hideCards(b.s.owned);
          hud.say(`${ev.card.name}（${ev.card.read}）を取りました`, 'good', 2200);
        } else if (ev.type === 'gaugeFull') {
          hud.say(g.mic || g.midi ? 'フェルマータがたまった（Enter か、危ないときに自動）' : 'フェルマータがたまった！　Enter か左下のボタンで', 'good', 2400);
        } else if (ev.type === 'fermata') {
          fx('go');
          note('fermata');
          hud.say('フェルマータ！　時間がゆっくり・得点2倍', 'good', 1800);
        } else if (ev.type === 'gold') {
          hud.say(ev.heal ? '金の敵：ハートが1つ戻った' : '金の敵：フェルマータがたまった', 'good', 1500);
        } else if (ev.type === 'blast') {
          fx('thud');
          hud.say(ev.why === 'bomb' ? `花火の敵：${ev.list.length}体を巻きこんだ` : 'eco：近い敵がもう1体倒れた', 'good', 1500);
        } else if (ev.type === 'revive') {
          showBanner('da capo', 'ハート2つで立て直し', 1800, 'good');
        } else if (ev.type === 'stageClear') {
          if (!tune) fx('fanfare');
          if (!trial && !tune) note('stage');
          if (!trial && !tune && ev.perfect) note('perfect');
          if (scale) {
            note('scale');
            mark(`scaledone|${scaleAt(ev.stage).fifths}`, 1);
          }
          if (ms.play === 'story' && ms.length === 'endless') mark('max|stage', ev.stage);
          if (tune) showBanner(b.s.fullCombo ? '完全な演奏！' : '演奏おわり！', `+${ev.bonus.toLocaleString()}`, 2500, 'good');
          else if (trial) showBanner(ev.stage < lastStage ? 'ボス撃破！' : ms.play === 'rush' ? '全ボス撃破！' : 'ボス撃破！', ev.stage < lastStage ? `次は「${courseOf(ev.stage + 1).name}」・残りのハート ${b.s.hearts}` : '', 2500, 'good');
          else showBanner('ステージクリア！', `+${ev.bonus.toLocaleString()}${ev.perfect ? '（ノーダメージ）' : ''}${ev.healed ? '・ハート回復' : ''}`, 2500, 'good');
        } else if (ev.type === 'over') {
          showBanner('ゲームオーバー', '', 2000, 'bad');
          L.timeout(() => finish('over'), 1600);
        } else if (ev.type === 'won') {
          finish('won');
        }
      }
      updateHud();
    }

    function peek() {
      if (ended || paused || !flash) return;
      if (b.peek()) handle(b.take());
    }

    function press(id) {
      if (ended || paused) return;
      const r = b.press(id, aim ? rank : undefined);
      if (r) handle(b.take());
    }
    function choose(i) {
      if (!ended && !paused && b.choose(i)) handle(b.take());
    }
    function useFermata() {
      if (ended || paused) return;
      if (b.fermata()) handle(b.take());
      // 群れの合間に使うともったいないので効かない。たまっているのに黙っていると、壊れたように見える
      else if (b.s.gauge >= 1 && !b.fermataLeft()) hud.say('フェルマータは、敵がいるときに使えます', '', 1600);
    }

    function frameLoop(now) {
      if (!L.alive || ended) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      if (!paused) {
        b.step(dt);
        const ev = b.take();
        if (ev.length) handle(ev);
      }
      const fighting = !paused && (b.s.phase === 'wave' || b.s.phase === 'boss' || b.s.phase === 'between');
      hud.setGauge(b.s.arts, b.s.gauge, b.fermataLeft() / (FERMATA.sec + b.s.mods.hold));
      groove.tick({ on: drums && fighting, bpm: Math.min(138, 96 + 6 * b.s.stage), level: multiplier(b.s.combo, b.s.mods.comboStep), half: b.fermataLeft() > 0 });
      hud.setIdle(signatureLine(b.s.stage));
      hud.tick(now);
      view.draw(b.s, paused ? 0 : dt, { jammed: b.jammed(), aim, heard });
      requestAnimationFrame(frameLoop);
    }

    function pause(on) {
      // 終わった直後（結果の画面へ移るまでの間）は止めない
      if (ended || paused === on || b.s.phase === 'over' || b.s.phase === 'won') return;
      paused = on;
      hud.setPaused(on);
      if (on) {
        stopTail();
        stopAll();
      }
      last = 0;
    }

    function finish(how) {
      if (ended) return;
      if (b.s.phase === 'over') how = 'over';
      ended = true;
      stopAll();
      L.end();
      result(seed, how, { weights, used, changed });
    }

    L.on(window, 'keydown', (e) => {
      if (typingInField(e) || e.repeat) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        return pause(!paused);
      }
      if (paused) {
        // ボタンに合わせて Enter を押したときは、そのボタンに任せる
        if (e.key === 'Enter' && !onControl(e)) {
          e.preventDefault();
          pause(false);
        }
        return;
      }
      if (b.s.phase === 'choice' && ['1', '2', '3'].includes(e.key)) {
        e.preventDefault();
        return choose(Number(e.key) - 1);
      }
      if ((e.key === 'Enter' || e.key === ' ') && !onControl(e)) {
        e.preventDefault();
        return flash && e.key === ' ' ? peek() : useFermata();
      }
      if (pad.handleKey(e)) e.preventDefault();
    });
    // 裏に回ったら止める（戻ってきたら「つづける」で再開）
    L.on(document, 'visibilitychange', () => {
      if (document.hidden) pause(true);
    });
    L.on(window, 'blur', () => pause(true));
    onMidiNote(L, (m) => pad.handleMidi(m));
    // マイク：聞こえている音を砲台の横に出す（何に聞こえているか分かるように）
    let heard;
    if (g.mic) {
      heard = null;
      onMicLevel(({ midi, gated }) => {
        if (gated) heard = { gated: true };
        else if (midi == null) heard = null;
        else heard = { text: gen.answerLabel(String(gs.answer === 'piano' ? midi : midi % 12), gs, g.naming) };
      }, L);
    }

    engine = b;
    songPlan = plan;
    updateHud();
    handle(b.take());
    requestAnimationFrame(frameLoop);
  }

  // ---------------- 結果 ----------------
  function result(seed, how, { weights, used, changed }) {
    const L = life.child();
    // 途中で変えたら、いちばんやさしかった難しさ・範囲の記録にする
    const low = easiest(used, { speed: LEVEL_STEPS, range: laddersOf(gen).range });
    const kms = { ...ms, speed: low.speed ?? ms.speed };
    const kgs = { ...gs, range: low.range ?? gs.range };
    const g = globalSettings();
    const s = engine.s;
    // 内訳と復習では、♯・♭ の付いた形で見せる（調号で読んだときの問題は、そのままでは調号が見えない）
    const log = s.log.filter((r) => !r.hinted).map((r) => (r.q?.plain ? { ...r, q: r.q.plain } : r));
    const ok = log.filter((r) => r.ok).length;
    const acc = log.length ? Math.round((100 * ok) / log.length) : 0;
    const trial = isTrial(ms);
    const tune = songPlan && isSong(ms) ? songById(ms.song) : null;
    // 曲：弾けた音（同じ音を 2 度数えない）
    const hitNotes = new Set(tune ? s.log.filter((r) => r.ok && r.q.song).map((r) => r.q.song.i) : []);
    const stars = trial ? battleStars(s) : 0;
    const newStars = stars > 0 && offerRecord(starKey(kgs, kms), stars);
    const isNew = !trial && s.score > 0 && offerRecord(recordKey(gen, kgs, kms), s.score);
    const rec = getRecord(recordKey(gen, kgs, kms));
    const won = how === 'won';
    if (speedOf(ms) === 'auto' && s.tuned) saveSettings('mode', 'battlePace', { pace: Math.round(s.pace * 100) / 100 });
    note('kills', s.kills);
    note('combo', s.maxCombo, 'max');
    mark('max|combo', s.maxCombo);
    const taken = Object.values(s.owned).reduce((a, x) => a + x, 0);
    if (taken) mark('max|cards', taken);
    if (tune && won) {
      note('song');
      mark(`songdone|${tune.id}`, s.fullCombo && hitNotes.size === songPlan.notes.length ? 2 : 1);
    }
    if (won && g.sound) sfx('fanfare');
    const name = courseOf(s.stage).name;
    const reached = trial ? (ms.play === 'rush' ? `${PLAY_LABEL.rush}・${won ? 'すべて撃破' : `${s.stage - 1}体撃破（${name} まで）`}` : `ボス練習・${name}`) : tune ? tune.title : won ? `${isScale(ms) ? '音階・' : ''}${s.stage}ステージ クリア` : `ステージ ${s.stage}${isGrow(ms) ? `（${name}）` : isScale(ms) ? `（${scaleOfStage(s.stage, { keys: ms.keys, type: ms.scaleType }).name}）` : ''} まで`;
    // ボス戦では、次に進む先（負けた・やめたボスだけの練習、または次のボス）を出す
    const onward = !trial ? null
      : ms.play === 'rush' ? (won ? null : [`「${name}」だけ練習`, () => practice(s.stage)])
        : won && s.stage < BOSSES ? [`次のボス「${courseOf(s.stage + 1).name}」`, () => practice(s.stage + 1)] : null;
    // 楽に勝てた・すぐ負けたときは、隣の難しさをすすめる（おまかせは自分で合わせるので出さない）
    const at = STEPS.indexOf(speedOf(ms));
    const next = at < 0 || trial ? null
      : won && s.breaches <= 1 && acc >= 85 ? STEPS[at + 1]
        : how === 'over' && s.stage <= 2 ? STEPS[at - 1] : null;
    resultScreen({
      root, L, pass: won,
      title: won ? (tune ? (s.fullCombo ? '完全な演奏！' : '演奏おわり！') : !trial ? 'クリア！' : ms.play === 'rush' ? '全ボス撃破！' : 'ボス撃破！') : how === 'over' ? 'ゲームオーバー' : '途中までの結果',
      sub: `${reached}・${ms.field === 'around' ? '四方から・' : ''}${ms.look === 'flash' ? `フラッシュ ${sec(ms.flashMs)}・` : ''}${[spanText(used.map((u) => u.speed), LEVEL_STEPS) || SPEED_LABEL[speedOf(ms)], changed ? changedText(gen, used.map((u) => ({ ...gs, range: u.range }))) : ''].filter(Boolean).join('・')}`,
      badge: newStars ? '星の記録を更新' : isNew ? 'ハイスコア更新' : null,
      tiles: trial ? [
        ['星', starText(stars), newStars ? 'ok' : ''],
        ['残りのハート', `${s.hearts} / ${s.maxHearts}`, s.hearts === s.maxHearts ? 'ok' : ''],
        ['正答率', `${acc}%`, acc >= 90 ? 'ok' : ''],
      ] : [
        ['スコア', s.score.toLocaleString(), isNew ? 'ok' : ''],
        tune ? ['弾けた音', `${Math.round((100 * hitNotes.size) / songPlan.notes.length)}%`, hitNotes.size >= songPlan.notes.length * 0.9 ? 'ok' : ''] : null,
        ['正答率', `${acc}%`, acc >= 90 ? 'ok' : ''],
        ['最大コンボ', `${s.maxCombo}`],
      ],
      line: [
        ['倒した敵', `${s.kills}`],
        ['外した', `${s.misses}`, s.misses ? 'ng' : ''],
        ['届かれた', `${s.breaches}`, s.breaches ? 'ng' : ''],
        ms.look === 'flash' ? ['もう一度見た', `${s.peeks}`] : null,
        s.fermatas ? ['フェルマータ', `${s.fermatas}回`] : null,
        s.specials ? ['特別な敵', `${s.specials}`] : null,
        speedOf(ms) === 'auto' ? ['最後の速さ', `${(1 / s.pace).toFixed(2)}倍`] : null,
      ],
      body: [
        tune ? (RL) => performanceBox(RL, songPlan, hitNotes) : null,
        taken ? h('div', { class: 'owned' }, h('span', { class: 'field-note' }, '取ったカード'), ...ownedChips(s.owned)) : null,
        trial ? h('p', { class: 'field-note' }, '星：倒しきって 1 つ、ハートを減らさずに 1 つ、外さずに 1 つ。') : null,
        log.length ? null : h('p', { class: 'notice' }, s.log.length ? '音名が出てから答えた分は、正答率と苦手な音の記録に数えていません。' : 'まだ答えていません。'),
        breakdown(gen, gs, log.map((r) => ({ q: r.q, id: r.id, ok: r.ok, ms: r.ms ?? 0 })), g.naming),
      ].filter(Boolean),
      primary: ['もう一度（新しい展開）', () => run(newSeed())],
      review: reviewMisses({ root, life, gen, gs: isGrow(ms) || isScale(ms) || tune ? allGs() : changed ? { ...gs, range: 'ledger3' } : gs, log }),
      secondary: [onward ?? (changed ? null : ['同じ展開で再挑戦', () => run(seed, weights)]), next && [`難しさを「${SPEED_LABEL[next]}」に`, () => retry(next)], ['設定を変える', setup]].filter(Boolean),
      foot: [h('span', {}, trial ? `最高の星: ${starText(bestStars(kgs, kms))}` : `ハイスコア: ${rec == null ? '—' : rec.toLocaleString()}`), tune?.own ? null : shareButton(game, gs, ms, changed ? null : seed)],
    });
  }
}

/** 曲の並び → エンジンに渡す形（出る時刻と、音の高さに合わせた横の位置） */
function songForEngine(plan, waveCount) {
  const midis = plan.notes.map((n) => n.midi);
  const lo = Math.min(...midis);
  const span = Math.max(1, Math.max(...midis) - lo);
  const wave = plan.notes.slice(0, waveCount);
  return {
    notes: plan.notes.map((n) => ({ t: n.t, x: (n.midi - lo) / span })),
    finale: plan.finale,
    gap: wave.length > 1 ? wave.at(-1).t / (wave.length - 1) : 1,
  };
}

/** 結果の画面：自分の演奏（弾けた音だけ）と、お手本を聞く */
function performanceBox(L, plan, hit) {
  let player = null;
  let on = null;
  const btn = (label, include) => {
    const b = h('button', { class: 'btn', onclick: () => {
      b.blur();
      const again = on === b;
      player?.stop();
      if (again) return;
      on = b;
      b.textContent = '■ 止める';
      player = playTimeline(songEvents(plan, include), L, () => {
        on = null;
        b.textContent = label;
      });
    } }, label);
    return b;
  };
  return h('div', { class: 'song-tools' }, h('div', { class: 'row' }, btn('自分の演奏を聞く', (n) => hit.has(n.i)), btn('お手本を聞く', () => true)),
    h('p', { class: 'field-note' }, '弾けなかった音は抜けています。'));
}
