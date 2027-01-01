// 同じ音程名・和音名でも、音域や転回形が違えば別の問題。
// 問題オブジェクトをそのまま持ち、生成器や共有シードは進めない。
export function missedQuestions(log) {
  const questions = new Map();
  for (const { q, ok } of log) {
    if (ok || !q) continue;
    const sound = q.prompt.type === 'audio' ? q.prompt.events : null;
    const id = JSON.stringify([q.key, q.answer, sound]);
    questions.set(id, q);
  }
  return [...questions.values()];
}

// ほかの問題を挟んでもう一度。2回正解したら卒業。1セットは各問3回まで。
export function reviewDeck(questions) {
  const queue = questions.map((q) => ({ q, hits: 0, turns: 0 }));
  const remaining = [];
  let cleared = 0;
  return {
    get current() { return queue[0]?.q; },
    get hits() { return queue[0]?.hits ?? 0; },
    get cleared() { return cleared; },
    get remaining() { return [...remaining, ...queue.map((card) => card.q)]; },
    answer(ok) {
      const card = queue.shift();
      if (!card) return;
      card.turns++;
      if (ok) card.hits++;
      if (card.hits === 2) cleared++;
      else if (card.turns === 3) remaining.push(card.q);
      else queue.push(card);
    },
  };
}

// ---- リズムのカード（modes/rhythmCards.js） ----
/** 空振りした時刻 t の近く（within 秒以内）で、いちばん近い「つながれた先の音」のカードの番号。ties = [{ beat, id }]、time = 拍 → 秒 */
export function tieNear(ties, t, time, within) {
  const [near] = ties.map(({ beat, id }) => ({ id, d: Math.abs(time(beat) - t) })).filter(({ d }) => d <= within).sort((a, b) => a.d - b.d);
  return near?.id ?? null;
}

/**
 * その回で Miss のあったカードを、Miss の割合の高い順に。log = [{ cell, grade, tie }]
 * 頭がつながれた型の音（tie あり）は、型でなくタイのカードに数える。slips = つながれた先の音を叩いてしまったカードの番号
 */
export function missedCells(log, slips = []) {
  const by = new Map();
  for (const { cell, tie, grade } of [...log, ...slips.map((tie) => ({ tie, grade: 'miss' }))]) {
    const id = tie ?? cell;
    const c = by.get(id) ?? { n: 0, miss: 0 };
    c.n++;
    if (grade === 'miss') c.miss++;
    by.set(id, c);
  }
  return [...by].filter(([, c]) => c.miss).sort(([, a], [, b]) => b.miss / b.n - a.miss / a.n || b.miss - a.miss).map(([id]) => id);
}

/** これまでの成績から、正解が 9 割に届かない型を、苦手な順に。stats = { 型: { n, ok } }、usable = カードにできる型か（成績には、もう無い型が残っていることがある） */
export function weakCells(stats, usable = () => true, max = 8) {
  return Object.entries(stats)
    .filter(([id, s]) => s.n > 0 && s.ok / s.n < 0.9 && usable(id))
    .sort(([, a], [, b]) => a.ok / a.n - b.ok / b.n || b.n - a.n)
    .slice(0, max).map(([id]) => id);
}

/** 1 枚ずつ、need 回続けてできたらクリア。できるまで何度でも。終わっていないカードを順に回す */
export function cardDeck(ids, need = 3) {
  // here = このカードを開いてから、できた回数
  const cards = ids.map((id) => ({ id, row: 0, here: 0, tries: 0, clean: 0, done: false }));
  let at = 0;
  const go = (i) => {
    at = i;
    cards[at].row = 0;
    cards[at].here = 0;
  };
  return {
    cards,
    need,
    go,
    get at() { return at; },
    get current() { return cards[at]; },
    get cleared() { return cards.filter((c) => c.done).length; },
    /** 1 回叩き終えた。いまクリアしたら true（クリアしたあとも続けて叩ける。そのときは false） */
    answer(ok) {
      const c = cards[at];
      c.tries++;
      c.row = ok ? c.row + 1 : 0;
      if (ok) {
        c.clean++;
        c.here++;
      }
      if (c.done || c.row < need) return false;
      c.done = true;
      return true;
    },
    /** 「自動で次へ」で移ってよいか：いまのカードがクリア済みで、開いてから need 回できた（開き直したカードも、すぐには移らない） */
    get enough() { return cards[at].done && cards[at].here >= need; },
    /** ほかの、まだのカードへ。無ければ false */
    next() {
      for (let k = 1; k < cards.length; k++) {
        const i = (at + k) % cards.length;
        if (cards[i].done) continue;
        go(i);
        return true;
      }
      return false;
    },
  };
}
