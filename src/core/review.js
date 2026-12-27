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
