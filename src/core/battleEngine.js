// オトバトルの進行と判定（画面にも音にも触らない。経過秒 dt を渡して進める）
//
// 上から五線のパネルを持った敵が降りてくる。書いてある音を答えると、その音の敵を撃つ。
// 下の線（砦）に届かれるとハートが 1 つ減る。ステージは「ウェーブ 3 つ → ボス」。
// ボスは短いフレーズ（同じ音部記号の音の並び）を持っていて、左から順に答えると削れる。
//
// 戦い方（field）は 2 つ
//   'fall'   … 上から降りてくる。砦は下の線
//   'around' … もとのオトバトルのように、真ん中の砦へ四方から迫ってくる。通り道（lanes）は絵の側が
//              画面の形に合わせて決める（縦長なら上下から、横長なら左右からも）。重ならない通り道だけを選ぶ
//
// ボスだけと戦う（bossOnly）：群れを飛ばして first のステージのボスから始め、倒すと次のステージのボスへ進む。
// ハートは回復しない（ボス練習と 5 体連戦。星は battleStars）
//
// 曲で戦う（song）：曲の並び（core/songs.js の planSong）のとおりの時刻に、順番どおりの音の敵が出る。
// 曲の終わりはボス（フィナーレ）で、そのフレーズも曲の続き。画面がいっぱいで出せないときは、曲の時計を止めて待つ
//
// しかけ（arts。core/arts.js）：フェルマータ（時間がゆっくり）、特別な敵、ステージクリアごとのカード選び（場面 'choice'）。
// しかけの乱数（rngArts）は、問題や敵の出し方の乱数とは別にする
//
// 座標（画面の大きさによらない割合）
//   x = 横の位置（0 左端〜1 右端。パネルの中心）
//   y = 進んだ割合（0 = 現れたところ、1 = 砦に届いたところ）。'fall' ではパネルの下端が砦の線に届いたところ
//   'around' の敵は、通り道の始まり（x0, y0）と終わり（x1, y1）を y で結んだところにいる（px, py。画面の割合）
//
// 使い方
//   const b = makeBattle({ rng, make, makePhrase, cols, rowH, ... })
//   b.step(dt)      時間を進める（一時停止中は呼ばない）
//   b.press(id, rank)  答えた → { type: 'hit' | 'boss' | 'miss' | 'jammed' } か、受け付けない場面なら null
//                   rank(敵 または 'boss') を渡すと、同じ音の的のうち rank の小さいものを撃つ（照準）
//   b.fermata()     フェルマータを使う（たまっているとき）
//   b.choose(i)     カードを選ぶ（場面 'choice' のとき）
//   b.peek()        「もう一度見る」（フラッシュ表示で消えた音符を見せ直す。コンボは切れる）
//   b.retune({ speed, adapt, hint, songRate })  遊びながら難しさを変える（いる敵の速さも、その場で変わる）
//   b.take()        起きたこと（出現・命中・突破・場面の切り替え…）を取り出す。描画と音はこれを見て出す
//   b.setLayout(layout)   画面の大きさが変わったとき（layout は絵の側の layout() の結果）
//   b.s             いまの状態（描画が読む）

import { FERMATA, cardById, drawCards, freshMods, pickSpecial } from './arts.js';

export const BATTLE = {
  hearts: 5,
  jam: 0.45, // 外したあと撃てない秒数（連打で当てられないように）
  hintAt: 0.62, // 「近づいたら音名を出す」の位置
  intro: 1.8, // ステージの始まりの見出し
  between: 1.3, // ウェーブの間
  bossIntro: 2.0,
  clear: 2.8, // ステージクリアの見出し
  choiceWait: 0.7, // カードが出てから選べるようになるまで（戦いの続きの入力で選んでしまわないように）
  guard: 1.0, // ハートが減ったあと、次に届かれても減らない秒数（隊列がまとめて届いても 1 つだけ）
};

/** 曲のテンポ：難しさの設定 → 時間の倍率（大きいほどゆっくり） */
export const SPEEDS = { slow: 1.4, normal: 1, fast: 0.75, expert: 0.6, auto: 1 };
/**
 * 敵の時間の倍率：難しさの設定 → 降りる秒数と出てくる間隔に掛ける。
 * 1 音を答える秒数の目安で決めてある（やさしい 3 秒・ふつう 1.8 秒・むずかしい 1.1 秒・達人 0.7 秒の人が、
 * 3 ステージをどうにか越えられるくらい）。確かめ方は tests/battleLevels.test.js
 */
export const LEVELS = { slow: 1.75, normal: 1, fast: 0.62, expert: 0.4, auto: 1 };
/** おまかせの倍率の範囲と、群れ 1 つで動かす幅 */
export const PACE = { min: 0.3, max: 2.6, down: 0.68, up: 1.4 };
/** おまかせ：手がふさがっている時間の割合の目安。ステージが進むと少しずつ上げる */
export const loadOf = (stage) => Math.min(0.9, 0.74 + 0.05 * (stage - 1));

/**
 * おまかせ：1 つの群れの出来から、次の時間の倍率を決める（大きいほどゆっくり）
 *   敵がいるあいだに 1 音答えるのにかかった秒数（busy / hits）を測り、次の敵がちょうどよい間で出るようにする
 * @param w { hits: 答えた数, busy: 敵がいた秒数, breaches: 届かれた数 }
 * @param o.every 倍率 1 のときの、敵が出てくる間隔（秒）
 * @param o.load  手がふさがっている割合の目安
 */
export function nextPace(pace, w, { every, load = loadOf(1) }) {
  const fit = w.hits >= 3 ? w.busy / w.hits / load / every : w.breaches ? Infinity : pace;
  let k = Math.min(PACE.up, Math.max(PACE.down, fit / pace));
  // 届かれたら、計算では余裕があっても速くしない
  if (w.breaches === 1) k = Math.max(k, 1.05);
  else if (w.breaches > 1) k = Math.max(k, 1.2);
  return Math.min(PACE.max, Math.max(PACE.min, pace * k));
}

/** ステージ n（1 から）の難しさ。時間は speed 倍 */
export function stageParams(n, speed = 1) {
  const k = Math.max(0, n - 1);
  return {
    fall: Math.max(4.2, 10.5 - 1.1 * k) * speed, // 上から砦まで降りる秒数
    quota: Math.min(14, 6 + 2 * k), // 1 ウェーブの敵の数
    every: Math.max(0.8, 2.3 - 0.25 * k) * speed, // 出てくる間隔（秒）
    most: Math.min(6, 3 + k), // 同時に出ている数の上限（列の数でも制限）
    waves: 3,
    rowSize: Math.min(5, 3 + Math.floor(k / 2)), // 隊列の数
    bossHp: Math.min(5, 2 + Math.floor(k / 2)), // フレーズをいくつ弾けば倒せるか
    phrase: Math.min(6, 3 + Math.floor(k / 2)), // フレーズの音の数
    bossFall: Math.max(24, 46 - 4 * k) * speed, // ボスが砦まで降りる秒数
    minion: Math.max(2.6, 5.2 - 0.4 * k) * speed, // ボスが手下を出す間隔
  };
}

/** いまの時間の倍率（おまかせの動いた先など）が、段 steps（LEVELS の名前。やさしい順）の何番めにあたるか。間なら 0.5 きざみ */
export function rankOfTime(time, steps) {
  const i = steps.findIndex((id) => Math.abs(LEVELS[id] - time) < 0.02);
  return i >= 0 ? i : steps.filter((id) => LEVELS[id] > time).length - 0.5;
}

/** 曲で戦うときの難しさ。敵の間隔（gap 秒）から、同時に 5 体くらい見える速さで降ろす */
export function songParams(gap, count) {
  return {
    fall: Math.min(9, Math.max(3.4, 5.2 * gap)),
    quota: count, every: gap, most: 12, waves: 1, rowSize: 0,
    bossHp: 0, phrase: 0, bossFall: 34, minion: Infinity,
  };
}

/** コンボで得点が増える（10 コンボごとに 1 倍ずつ、4 倍まで。カードで早くなることがある） */
export const multiplier = (combo, step = 10) => 1 + Math.min(3, Math.floor(combo / step));

/** ボスだけの戦いの星：倒しきって 1 つ、ハートを減らさずに 1 つ、外さずに 1 つ（倒しきっていなければ 0） */
export const battleStars = (s) => (s.phase === 'won' ? 1 + Number(s.hearts === s.maxHearts) + Number(s.misses === 0) : 0);

/**
 * @param o.rng         makeRng の乱数
 * @param o.make        (stage, { wave, i, minion }) => 問題（生成器の make の結果。answer・key・prompt を持つ）。i = 群れの中の順番
 * @param o.makePhrase  (n, stage, k) => 問題の並び（同じ音部記号）。ボスのフレーズ。k = 何本めのフレーズか（0 から）
 * @param o.waveQuota   (stage, wave) => その群れの敵の数（省けば stageParams のとおり）
 * @param o.song        { notes: [{ t, x }], finale: [音の数, …], gap } 曲で戦う。t = 出る秒、x = 横の位置（0〜1）
 * @param o.arts        しかけ（フェルマータ・特別な敵・カード）を入れるか
 * @param o.rngArts     しかけの乱数
 * @param o.autoFermata たまったフェルマータを、危ないときに自動で使うか
 * @param o.cols        横に並べられるパネルの数
 * @param o.rowH        パネルの高さ（降りる距離に対する割合）。重ならないように使う
 * @param o.bossH       ボスのパネルの高さ（同じく割合）
 * @param o.speed       時間の倍率（LEVELS の値）
 * @param o.adapt       おまかせ（人の答える速さに合わせて、時間の倍率を動かす）か
 * @param o.pace        おまかせの、はじめの倍率（前の回の続きから始めるとき）
 * @param o.stages      何ステージで終わりか（Infinity でエンドレス）
 * @param o.first       何ステージめから始めるか
 * @param o.bossOnly    ボスだけと戦うか（群れを飛ばす。ステージクリアでハートは回復しない）
 * @param o.hint        近づいた敵に音名を出すか
 */
export function makeBattle({
  rng, make, makePhrase, field = 'fall', cols = 4, rowH = 0.25, bossH = 0.3, bossTravel = 0.7, sway = 0.03,
  geo = null, speed = 1, stages = Infinity, hint = false, hearts = BATTLE.hearts, guard = BATTLE.guard, adapt = false, pace = 1,
  first: firstStage = 1, bossOnly = false, waveQuota = null, song = null, arts = false, rngArts = rng, autoFermata = false,
}) {
  const around = field === 'around';
  const s = {
    t: 0,
    stage: firstStage,
    wave: 1,
    // intro → wave → between → wave … → bossIntro → boss → clear → intro …（over・won で終わり）
    // bossOnly なら bossIntro → boss → clear → bossIntro …
    phase: bossOnly ? 'bossIntro' : 'intro',
    phaseLeft: bossOnly ? BATTLE.bossIntro : BATTLE.intro,
    hearts,
    maxHearts: hearts,
    score: 0,
    combo: 0,
    maxCombo: 0,
    jamUntil: -1,
    enemies: [],
    boss: null,
    log: [], // [{ q, id, ok, ms, how }] how = hit・boss・miss・breach
    kills: 0,
    misses: 0,
    breaches: 0,
    stageDamage: 0,
    spawned: 0,
    spawnLeft: 0.4,
    rowPlan: [],
    cols,
    rowH,
    bossH, // ボスの札の下端（ボスが一番上のとき）。敵の上端の降りた割合で
    bossTravel, // ボスが一番上から砦まで降りる距離（同じく敵の降りる距離に対する割合）
    sway, // ふつうの敵が左右に揺れる幅（画面の幅に対する割合。隣の列と重ならない大きさ）
    field,
    geo, // 'around' の並べ方 { lanes, hw, hh, mx, my, rows, rowY0, rowY1, boss: { w, h, y0, y1 } }
    guardUntil: -1,
    peekAt: -Infinity, // 「もう一度見る」を押した時刻（フラッシュ表示で、この時刻からまた見える）
    peeks: 0,
    pace: adapt ? Math.min(PACE.max, Math.max(PACE.min, pace)) : 1, // おまかせの時間の倍率（adapt のときだけ動く）
    tuned: false, // おまかせ：この回の速さを 1 度でも合わせたか（はじめの群れでは、途中でも合わせる）
    w: null, // いまの群れの出来（おまかせ用）
    songT: 0, // 曲の時計（はじめのテンポでの秒）
    songRate: 1, // 曲の時計の進み（途中で難しさを変えたとき。大きいほど速い）
    // しかけ
    arts,
    gauge: 0, // フェルマータのたまり（0〜1）
    slowUntil: -1, // この時刻までフェルマータ
    fermatas: 0, // 使った回数
    mods: freshMods(),
    owned: {}, // 取ったカード { id: 枚数 }
    cards: null, // いま選ぶカード（場面 'choice'）
    specials: 0, // 倒した特別な敵の数
    fullCombo: true, // 1 度も外さず、届かれていないか
  };
  const events = [];
  let nextId = 1;
  const paramsOf = () => {
    const p = song ? { ...songParams(song.gap / s.songRate, song.notes.length - song.finale.reduce((a, b) => a + b, 0)), bossHp: song.finale.length } : stageParams(s.stage, speed * s.pace);
    if (waveQuota && !song) p.quota = waveQuota(s.stage, s.wave);
    if (s.mods.slow !== 1) for (const k of ['fall', 'bossFall']) p[k] *= s.mods.slow;
    return p;
  };
  let P = paramsOf();
  const refreshP = () => { P = paramsOf(); };
  const newW = () => ({ hits: 0, busy: 0, breaches: 0 });
  s.w = newW();
  /** おまかせなら、いまの群れの出来から次の速さを決める */
  function adaptPace() {
    if (!adapt) return;
    const before = s.pace;
    s.pace = nextPace(s.pace, s.w, { every: stageParams(s.stage).every, load: loadOf(s.stage) });
    s.tuned = true;
    s.w = newW();
    if (Math.abs(s.pace - before) / before > 0.04) emit({ type: 'pace', pace: s.pace, slower: s.pace > before });
  }
  const emit = (e) => events.push(e);
  emit({ type: 'phase', phase: s.phase, stage: s.stage, wave: 1 });

  const colX = (i, n = s.cols) => (i + 0.5) / n;
  const live = () => s.enemies.filter((e) => e.alive);
  const lerp = (a, b, k) => a + (b - a) * k;
  const gap = () => s.rowH * 1.3; // 同じ列で前の敵とこれだけ離れてから出す

  function setPhase(phase, left = 0) {
    s.phase = phase;
    s.phaseLeft = left;
    emit({ type: 'phase', phase, stage: s.stage, wave: s.wave });
  }

  function startWave() {
    refreshP();
    s.w = newW();
    s.spawned = 0;
    s.spawnLeft = 0.5;
    // 隊列：2 つめのウェーブは最初に、3 つめは途中で 1 度
    s.rowPlan = song ? [] : s.wave === 2 ? [0] : s.wave === 3 ? [Math.floor(P.quota / 2)] : [];
    setPhase('wave');
  }

  function newEnemy(kind, x, y, extra = {}) {
    const minion = !!s.boss;
    const at = { wave: s.wave, i: s.spawned, minion };
    const e = { id: nextId++, q: make(s.stage, at), kind, x, cx: x, y, born: s.t, alive: true, hinted: false, minion, sway: rng.next() * Math.PI * 2, special: null, ...extra };
    // 特別な敵。よろいの敵の次の音は、出たときに決めておく（倒す速さで問題の並びが変わらないように）
    if (arts && !song && kind === 'drop' && !minion) {
      e.special = pickSpecial(rngArts, s.stage);
      if (e.special === 'armor') e.next = make(s.stage, { ...at, again: true });
    }
    if (around) place(e);
    s.enemies.push(e);
    s.spawned++;
    emit({ type: 'spawn', e });
    return e;
  }

  /** 上のほうが空いている列（y < top の敵がいない列）。隊列は横に揺れるので、上にいるあいだは全部の列をふさぐ */
  function freeCols(top) {
    const used = new Set();
    for (const e of live()) {
      if (e.y >= top) continue;
      if (e.kind === 'row') return [];
      used.add(Math.min(s.cols - 1, Math.max(0, Math.floor(e.cx * s.cols))));
    }
    const out = [];
    for (let i = 0; i < s.cols; i++) if (!used.has(i)) out.push(i);
    return out;
  }

  // ---- 四方から（around）：先の動きまで見て、重ならない通り道を選ぶ ----
  /** 敵の画面の上の位置（割合）を y から決める */
  function place(e) {
    const G = s.geo;
    if (e.kind === 'row') {
      e.px = e.x;
      e.py = lerp(G.rowY0, G.rowY1, e.y);
    } else {
      const L = G.lanes[e.lane];
      e.px = lerp(L.x0, L.x1, e.y);
      e.py = lerp(L.y0, L.y1, e.y);
    }
  }
  // 動くもの（敵・隊列・ボス）を、tau 秒後の箱（中心と半分の幅・高さ）にする
  const moverOf = (e) => (e.kind === 'row' ? { kind: 'row', p: e.y, cx: e.cx, room: e.group.room } : { kind: 'drop', p: e.y, lane: e.lane });
  function boxAt(m, tau) {
    const G = s.geo;
    if (m.kind === 'boss') {
      const y = Math.min(1, m.p + tau / P.bossFall);
      const top = lerp(G.boss.y0, G.boss.y1, y);
      return { x: 0.5, y: top + G.boss.h / 2, w: G.boss.w / 2, h: G.boss.h / 2 };
    }
    const p = Math.min(1, m.p + tau / P.fall);
    if (m.kind === 'row') return { x: m.cx, y: lerp(G.rowY0, G.rowY1, p), w: G.hw + m.room, h: G.hh };
    const L = G.lanes[m.lane];
    return { x: lerp(L.x0, L.x1, p), y: lerp(L.y0, L.y1, p), w: G.hw, h: G.hh };
  }
  const lifeOf = (m) => (1 - m.p) * (m.kind === 'boss' ? P.bossFall : P.fall);
  /** a と b が、どちらかが砦に届くまでのあいだに重なるか */
  function clash(a, b) {
    const G = s.geo;
    const T = Math.max(0, Math.min(lifeOf(a), lifeOf(b)));
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const A = boxAt(a, (T * i) / n);
      const B = boxAt(b, (T * i) / n);
      if (Math.abs(A.x - B.x) < A.w + B.w + G.mx && Math.abs(A.y - B.y) < A.h + B.h + G.my) return true;
    }
    return false;
  }
  function movers() {
    const out = live().map(moverOf);
    if (s.boss) out.push({ kind: 'boss', p: s.boss.y });
    return out;
  }
  function spawnAround() {
    const G = s.geo;
    if (!G?.lanes?.length) return false;
    const others = movers();
    for (const lane of rng.shuffle(G.lanes.map((_, i) => i))) {
      const m = { kind: 'drop', p: 0, lane };
      if (others.some((o) => clash(m, o))) continue;
      newEnemy('drop', G.lanes[lane].x0, 0, { lane });
      return true;
    }
    return false;
  }

  function spawnDrop(y0 = 0) {
    if (around) return spawnAround();
    const free = freeCols(y0 + gap());
    if (!free.length) return false;
    const i = rng.pick(free);
    newEnemy('drop', colX(i), y0);
    return true;
  }

  function spawnRow() {
    const m = Math.min(s.cols, P.rowSize, P.quota - s.spawned);
    if (around && !s.geo?.rows) return false;
    if (m < 2 || (!around && freeCols(gap()).length < s.cols)) return false;
    const first = (s.cols - m) / 2; // 真ん中に置く（列が余る数が奇数なら半列ずれる）
    // 余った幅のぶんだけ左右に揺れる（列いっぱいなら揺れずに降りるだけ）
    const room = (s.cols - m) / 2 / s.cols;
    if (around) {
      const others = movers();
      for (let k = 0; k < m; k++) {
        const me = { kind: 'row', p: 0, cx: colX(first + k), room };
        if (others.some((o) => clash(me, o))) return false;
      }
    }
    const dir = rng.next() < 0.5 ? -1 : 1;
    const group = { off: -dir * room, dir, room, stepLeft: 0.9 };
    for (let k = 0; k < m; k++) newEnemy('row', colX(first + k), 0, { group });
    return true;
  }

  /** 曲：時刻の来た音の敵を、音の高さに合わせた横の位置（空いている列）に出す。出せなければ曲の時計を止めて待つ */
  function spawnSong(dt) {
    if (s.spawned >= P.quota) return;
    const n = song.notes[s.spawned];
    s.songT += dt * s.songRate;
    // 画面に誰もいなければ、長い休みは詰める
    if (!live().length && n.t - s.songT > 0.8) s.songT = n.t - 0.8;
    if (s.songT < n.t) return;
    let ok = false;
    if (live().length < P.most) {
      if (around) ok = spawnAround();
      else {
        const free = freeCols(gap());
        if (free.length) {
          const want = n.x * s.cols - 0.5;
          newEnemy('drop', colX(free.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a))), 0);
          ok = true;
        }
      }
    }
    if (!ok) s.songT = n.t;
  }

  function spawnTick(dt) {
    if (song) return spawnSong(dt);
    if (s.spawned >= P.quota) return;
    s.spawnLeft -= dt;
    if (s.spawnLeft > 0) return;
    if (s.rowPlan.length && around && !s.geo?.rows) s.rowPlan = []; // 隊列が入らない画面の形
    if (s.rowPlan.length && s.spawned >= s.rowPlan[0]) {
      if (spawnRow()) {
        s.rowPlan.shift();
        s.spawnLeft = P.every * 1.6;
      } else s.spawnLeft = 0.25;
      return;
    }
    if (live().length >= (around ? P.most : Math.min(P.most, s.cols + 1))) {
      s.spawnLeft = 0.2;
      return;
    }
    s.spawnLeft = spawnDrop() ? P.every * (0.75 + rng.next() * 0.5) : 0.2;
  }

  function moveEnemies(dt) {
    const groups = new Set();
    for (const e of live()) {
      if (e.kind === 'row') {
        groups.add(e.group);
        continue;
      }
      e.y += dt / P.fall;
      if (!around) e.x = e.cx + Math.sin(s.t * 1.9 + e.sway) * s.sway;
    }
    // 隊列：揃って左右に行き来しながら降りる（速さは他の敵と同じなので、縦の間隔が詰まらない）
    for (const gr of groups) {
      gr.stepLeft -= dt;
      gr.off += gr.dir * dt * ((2 * gr.room) / 0.9); // 0.9 秒で端から端へ
      if (Math.abs(gr.off) > gr.room) gr.off = Math.sign(gr.off) * gr.room;
      if (gr.stepLeft <= 0) {
        gr.stepLeft += 0.9;
        gr.dir = -gr.dir;
      }
    }
    for (const e of live()) {
      if (e.kind !== 'row') continue;
      e.y += dt / P.fall;
      e.x = e.cx + e.group.off;
    }
    if (around) for (const e of live()) place(e);
    for (const e of live()) {
      if (hint && !e.hinted && e.y >= BATTLE.hintAt) {
        e.hinted = true;
        emit({ type: 'hint', e });
      }
      if (e.y >= 1) breach(e);
    }
    s.enemies = s.enemies.filter((e) => e.alive);
  }

  function hurt(n) {
    s.guardUntil = s.t + guard;
    s.hearts = Math.max(0, s.hearts - n);
    s.stageDamage += n;
    s.combo = 0;
    if (s.hearts <= 0 && s.mods.revive > 0) {
      // ダ・カーポ：1 度だけ立て直す。いる敵は少し待ってくれる
      s.mods.revive--;
      s.hearts = Math.min(2, s.maxHearts);
      s.guardUntil = s.t + 3;
      emit({ type: 'revive' });
      return;
    }
    if (s.hearts <= 0 && s.phase !== 'over') {
      setPhase('over');
      emit({ type: 'over' });
    }
  }

  function breach(e) {
    e.alive = false;
    s.breaches++;
    s.fullCombo = false;
    s.log.push({ q: e.q, id: null, ok: false, ms: null, how: 'breach', hinted: e.hinted });
    s.w.breaches++;
    // 減った直後は守られる（もとのオトバトルの「無敵時間」。隊列がまとめて届いても 1 つだけ）
    const guarded = s.t < s.guardUntil;
    emit({ type: 'breach', e, guarded });
    if (guarded) s.combo = 0;
    else hurt(1);
  }

  // ---- ボス ----
  /** ボスの札の下端（敵の上端の降りた割合と同じ物差し） */
  const bossBottom = () => s.bossH + s.boss.y * s.bossTravel;
  // 砦への近さ（大きいほど近い）。'fall' はパネルの下端どうし、'around' は進んだ割合どうしで比べる
  const near = (e) => (around ? e.y : e.y + s.rowH);
  const bossNear = () => (around ? s.boss.y : bossBottom());
  function newPhrase() {
    const b = s.boss;
    const k = b.maxHp - b.hp;
    b.phrase = makePhrase(song ? song.finale[k] : P.phrase, s.stage, k);
    b.idx = 0;
    b.seq = { t0: s.t, from: 0 }; // フラッシュ表示：この時刻から、from 番めの音から順に光る
  }
  function startBoss() {
    refreshP();
    s.boss = { hp: P.bossHp, maxHp: P.bossHp, y: 0, phrase: [], idx: 0, minionLeft: P.minion * 0.8, flash: 0, born: s.t };
    newPhrase();
    setPhase('boss');
    emit({ type: 'bossStart', boss: s.boss });
  }
  function moveBoss(dt) {
    const b = s.boss;
    b.y += dt / P.bossFall;
    b.flash = Math.max(0, b.flash - dt);
    b.minionLeft -= dt;
    // 手下はボスの下から出てくる（ボスと重ならないように）
    if (b.minionLeft <= 0) {
      const y0 = around ? 0 : bossBottom() + 0.01; // ボスの札のすぐ下から（敵の上端の降りた割合で）。四方からなら端から
      const room = live().length < Math.min(P.most - 1, around ? P.most : s.cols);
      const ok = (around || y0 < 0.55) && room && spawnDrop(y0);
      b.minionLeft = ok ? P.minion * (0.8 + rng.next() * 0.4) : 0.6;
    }
    if (b.y >= 1) {
      // 砦に届いた：ハート 2 つ。ボスは上へ押し戻される
      const q = b.phrase[b.idx];
      s.log.push({ q, id: null, ok: false, ms: null, how: 'breach' });
      s.breaches++;
      s.fullCombo = false;
      b.y = 0;
      emit({ type: 'bossBreach', boss: b, n: s.mods.bossHurt });
      hurt(s.mods.bossHurt);
    }
  }

  function clearStage() {
    for (const e of live()) {
      e.alive = false;
      emit({ type: 'vanish', e });
    }
    s.enemies = [];
    let bonus = 1000 * s.stage;
    const perfect = s.stageDamage === 0;
    if (perfect) bonus += 500 * s.stage;
    s.score += bonus;
    const heal = bossOnly ? 0 : Math.min(s.mods.heal, s.maxHearts - s.hearts);
    s.hearts += heal;
    emit({ type: 'stageClear', stage: s.stage, bonus, perfect, healed: heal > 0 });
    s.boss = null;
    setPhase('clear', BATTLE.clear);
  }

  // ---- しかけ：カードとフェルマータ ----
  function offerCards() {
    const cards = drawCards(rngArts, s.owned);
    if (!cards.length) return nextStage();
    s.cards = cards;
    setPhase('choice', BATTLE.choiceWait);
    emit({ type: 'cards', cards });
  }
  /** カードを選ぶ（i = 0〜2）。まだ選べない・その番号が無いなら null */
  function choose(i) {
    if (s.phase !== 'choice' || s.phaseLeft > 0 || !s.cards?.[i]) return null;
    const card = cardById(s.cards[i]);
    const hearts0 = s.mods.hearts;
    card.apply(s.mods);
    s.owned[card.id] = (s.owned[card.id] ?? 0) + 1;
    if (s.mods.hearts > hearts0) {
      s.maxHearts += s.mods.hearts - hearts0;
      s.hearts += s.mods.hearts - hearts0;
    }
    s.cards = null;
    const r = { type: 'card', card };
    emit(r);
    nextStage();
    return r;
  }
  const fermataOn = () => s.t < s.slowUntil;
  function charge(k = 1) {
    if (!arts || fermataOn()) return;
    const before = s.gauge;
    s.gauge += FERMATA.per * s.mods.charge * k;
    if (s.gauge > 0.999) s.gauge = 1; // 足し算の端数で、あとわずかに届かないことがないように
    if (before < 1 && s.gauge >= 1) emit({ type: 'gaugeFull' });
  }
  /** フェルマータを使う。たまっていない・使えない場面なら false */
  function fermata() {
    if (!arts || s.gauge < 1 || fermataOn() || (s.phase !== 'wave' && s.phase !== 'boss')) return false;
    s.gauge = 0;
    s.fermatas++;
    const sec = FERMATA.sec + s.mods.hold;
    s.slowUntil = s.t + sec;
    emit({ type: 'fermata', sec });
    return true;
  }

  // ---- 進める ----
  function nextStage() {
    s.stage++;
    s.wave = 1;
    s.stageDamage = 0;
    refreshP();
    if (bossOnly) setPhase('bossIntro', BATTLE.bossIntro);
    else setPhase('intro', BATTLE.intro);
  }

  function step(real) {
    if (s.phase === 'over' || s.phase === 'won') return;
    s.t += real;
    if (s.phase === 'choice') {
      s.phaseLeft -= real; // 選ぶまで待つ
      return;
    }
    if (autoFermata && s.gauge >= 1 && ((s.boss && s.boss.y > 0.8) || live().some((e) => e.y > 0.8))) fermata();
    const dt = fermataOn() ? real * FERMATA.slow : real;
    if (s.phase === 'intro' || s.phase === 'between' || s.phase === 'bossIntro' || s.phase === 'clear') {
      // 見出しのあいだも、残っている敵は降り続ける（ウェーブの間は 0 体のはず）
      moveEnemies(dt);
      s.phaseLeft -= real;
      if (s.phaseLeft > 0 || s.phase === 'over') return;
      if (s.phase === 'intro' || s.phase === 'between') return startWave();
      if (s.phase === 'bossIntro') return startBoss();
      // clear → 次のステージ（または終わり）
      if (s.stage >= stages) {
        setPhase('won');
        emit({ type: 'won' });
        return;
      }
      if (arts && !bossOnly && !song) return offerCards();
      return nextStage();
    }
    if (s.phase === 'wave') {
      if (live().length) s.w.busy += real;
      spawnTick(dt);
      moveEnemies(dt);
      // はじめの群れは長く待たせない（速すぎ・遅すぎのまま 1 つの群れを終わらせない）
      if (adapt && !s.tuned && s.phase === 'wave' && (s.w.hits >= 4 || s.w.breaches)) {
        adaptPace();
        refreshP();
      }
      if (s.phase === 'wave' && s.spawned >= P.quota && live().length === 0) {
        adaptPace();
        if (song && !song.finale.length) return clearStage(); // 短い曲はボス無しで終わり
        if (s.wave < P.waves) {
          s.wave++;
          setPhase('between', BATTLE.between);
        } else setPhase('bossIntro', BATTLE.bossIntro);
      }
      return;
    }
    if (s.phase === 'boss') {
      moveBoss(dt);
      moveEnemies(dt);
    }
  }

  // ---- 答える ----
  function press(id, rank) {
    // カード選び：ド・ミ・ソ が左から 1・2・3 枚め（マイクや MIDI 鍵盤でも選べる）
    if (s.phase === 'choice') return choose([0, 4, 7].indexOf(((Number(id) % 12) + 12) % 12));
    if (s.phase !== 'wave' && s.phase !== 'boss') return null;
    if (s.t < s.jamUntil) return { type: 'jammed' };
    id = String(id);
    const b = s.boss;
    const bossNote = b && b.phrase[b.idx];
    const bossOk = !!bossNote && bossNote.answer === id;
    const cands = live().filter((e) => e.q.answer === id);
    // 照準があれば、同じ音の的のうち照準に近いものを撃つ（もとのオトバトルの狙い撃ち）
    if (rank && (cands.length || bossOk)) {
      let best = null;
      let bestR = Infinity;
      for (const e of cands) {
        const r = rank(e);
        if (r < bestR) [best, bestR] = [e, r];
      }
      if (bossOk && rank('boss') < bestR) return hitBoss(id);
      if (best) return hitEnemy(best, id);
    }
    // ふだんは、答えた音の敵のうち、いちばん砦に近いものを撃つ。ボスは「いま弾く音」だけが的
    let best = null;
    for (const e of cands) if (!best || e.y > best.y) best = e;
    if (bossOk && (!best || bossNear() > near(best))) return hitBoss(id);
    if (best) return hitEnemy(best, id);
    return miss(id);
  }

  function gain(base) {
    s.combo++;
    s.maxCombo = Math.max(s.maxCombo, s.combo);
    const pts = Math.round(base * multiplier(s.combo, s.mods.comboStep) * (fermataOn() ? FERMATA.score : 1));
    s.score += pts;
    return pts;
  }

  function hitEnemy(e, id) {
    const q = e.q;
    const broke = e.special === 'armor' && !!e.next; // よろいが割れただけ（まだ倒れない）
    if (!broke) kill(e);
    s.w.hits++;
    // 早く倒すほど少し多め。近づいて音名が出てからのは半分
    const pts = gain((100 + Math.round(60 * (1 - e.y) * s.mods.early)) * (e.hinted ? 0.5 : 1));
    s.log.push({ q, id, ok: true, ms: (s.t - e.born) * 1000, how: 'hit', hinted: e.hinted });
    const hinted = e.hinted;
    if (broke) {
      e.q = e.next;
      e.next = null;
      e.born = s.t; // 次の音はここから見える
      e.hinted = false;
    }
    if (!hinted) charge();
    const r = { type: 'hit', e, q, hinted, broke, pts, combo: s.combo };
    emit(r);
    if (!broke) afterKill(e);
    return r;
  }
  function kill(e) {
    e.alive = false;
    s.enemies = s.enemies.filter((x) => x.alive);
    s.kills++;
  }
  /** 特別な敵とこだまの効き目 */
  function afterKill(e) {
    if (e.special) s.specials++;
    if (e.special === 'gold') {
      const heal = s.hearts < s.maxHearts;
      if (heal) s.hearts++;
      else charge(6);
      emit({ type: 'gold', e, heal });
    }
    if (e.special === 'bomb') blast(e, 2, 'bomb');
    if (s.mods.echo && s.combo % s.mods.echo === 0) blast(e, 1, 'echo');
  }
  /** e のまわりの敵を n 体まで巻きこむ（答えていないので、成績には数えない） */
  function blast(e, n, why) {
    const at = (x) => (around ? [x.px, x.py] : [x.x, x.y]);
    const [x0, y0] = at(e);
    const far = (x) => Math.hypot(at(x)[0] - x0, at(x)[1] - y0);
    const list = live().sort((a, b) => (why === 'echo' ? b.y - a.y : far(a) - far(b))).slice(0, n);
    for (const x of list) {
      kill(x);
      s.score += 50;
    }
    if (list.length) emit({ type: 'blast', why, from: e, list });
  }

  function hitBoss(id) {
    const b = s.boss;
    const q = b.phrase[b.idx];
    const pts = gain(150);
    s.log.push({ q, id, ok: true, ms: null, how: 'boss' });
    charge();
    b.idx++;
    // 絵のために、当たった時点のボスの位置とフレーズの長さを添える（このあと押し戻し・倒されることがある）
    const r = { type: 'boss', q, idx: b.idx - 1, pts, combo: s.combo, phraseDone: false, down: false, bossY: b.y, n: b.phrase.length };
    if (b.idx >= b.phrase.length) {
      r.phraseDone = true;
      b.hp--;
      b.flash = 0.5;
      s.score += 400 * s.stage;
      if (b.hp <= 0) {
        r.down = true;
        emit(r);
        emit({ type: 'bossDown', boss: b });
        clearStage();
        return r;
      }
      b.y = Math.max(0, b.y - s.mods.push); // 弾ききると少し押し返す
      newPhrase();
    }
    emit(r);
    return r;
  }

  function miss(id) {
    s.combo = Math.floor(s.combo * s.mods.keep);
    s.misses++;
    s.fullCombo = false;
    s.jamUntil = s.t + BATTLE.jam * s.mods.jam;
    // まちがえた記録は、いちばん近い敵（読んでいたはずのもの）に付ける
    let blame = null;
    for (const e of live()) if (!blame || e.y > blame.y) blame = e;
    const b = s.boss;
    let q = blame?.q ?? null;
    if (b && (!blame || bossNear() > near(blame))) {
      blame = null;
      q = b.phrase[b.idx];
    }
    if (q) s.log.push({ q, id, ok: false, ms: null, how: 'miss', hinted: !!blame?.hinted });
    const r = { type: 'miss', id, blame, q, hinted: !!blame?.hinted };
    emit(r);
    return r;
  }

  /** もう一度見る：消えた音符をまた見せる（コンボは切れる）。受け付けない場面なら false */
  function peek() {
    if (s.phase !== 'wave' && s.phase !== 'boss') return false;
    s.peekAt = s.t;
    s.peeks++;
    s.combo = 0;
    if (s.boss) s.boss.seq = { t0: s.t, from: s.boss.idx };
    emit({ type: 'peek' });
    return true;
  }

  /**
   * 遊びながら難しさを変える。渡したものだけ変わる
   * @param o.speed 時間の倍率、o.adapt おまかせか（続きは、いまの速さから）、o.hint 近づいた敵に音名を出すか、o.songRate 曲の時計の進み
   */
  function retune(o) {
    const before = { every: P.every, minion: P.minion, time: speed * s.pace };
    if (o.speed != null) speed = o.speed;
    if (o.adapt != null && o.adapt !== adapt) {
      adapt = o.adapt;
      s.pace = adapt ? Math.min(PACE.max, Math.max(PACE.min, before.time / speed)) : 1;
      s.w = newW();
    }
    if (o.hint != null) hint = o.hint;
    if (o.songRate != null) s.songRate = o.songRate;
    refreshP();
    // 次の敵・手下を待つ残りの時間も、同じ割合で縮める（伸ばす）
    if (!song) s.spawnLeft *= P.every / before.every;
    if (s.boss && Number.isFinite(P.minion)) s.boss.minionLeft *= P.minion / before.minion;
  }

  return {
    s,
    step,
    retune,
    press,
    peek,
    choose,
    fermata,
    fermataLeft: () => Math.max(0, s.slowUntil - s.t),
    take: () => events.splice(0, events.length),
    params: () => P,
    jammed: () => s.t < s.jamUntil,
    /** 画面の大きさが変わったとき。列の数が変わったら、いる敵を新しい列に合わせ直す */
    setLayout({ cols: c, rowH: r, bossH: bh, bossTravel: bt, sway: sw, geo: G }) {
      if (around && G) {
        // 通り道が変わったら、いる敵を向きのいちばん近い新しい通り道へ移す（進んだ割合はそのまま）
        const ang = (L) => Math.atan2(L.y1 - L.y0, L.x1 - L.x0);
        const old = s.geo?.lanes ?? [];
        for (const e of live()) {
          if (e.kind === 'row' || !G.lanes.length) continue;
          const a = old[e.lane] ? ang(old[e.lane]) : 0;
          let bi = 0;
          let bd = Infinity;
          G.lanes.forEach((L, i) => {
            const d = Math.abs(Math.atan2(Math.sin(ang(L) - a), Math.cos(ang(L) - a)));
            if (d < bd) [bi, bd] = [i, d];
          });
          e.lane = bi;
        }
        s.geo = G;
      }
      if (r) s.rowH = r;
      if (bh) s.bossH = bh;
      if (bt) s.bossTravel = bt;
      if (sw != null) s.sway = sw;
      if (c && c !== s.cols) {
        const groups = new Set();
        for (const e of live()) {
          if (e.kind === 'row') groups.add(e.group);
          else e.cx = colX(Math.min(c - 1, Math.max(0, Math.floor(e.cx * c))), c);
        }
        for (const gr of groups) {
          const members = live().filter((e) => e.group === gr);
          const m = members.length;
          const mm = Math.min(m, c);
          const first = (c - mm) / 2;
          gr.room = Math.max(0, (c - mm) / 2 / c);
          gr.off = Math.max(-gr.room, Math.min(gr.room, gr.off));
          members.forEach((e, k) => { e.cx = (first + Math.min(k, c - 1) + 0.5) / c; });
        }
        s.cols = c;
      }
      if (around) for (const e of live()) place(e);
    },
  };
}
