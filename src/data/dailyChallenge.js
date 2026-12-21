import { QUIZ_QUESTIONS } from './quiz.js';

let cachedRemotePool = null;
let cachedRemoteAt = 0;

function computeDateAndHash(now = new Date()) {
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Douala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const parts = Object.fromEntries(dateParts.map(({ type, value }) => [type, value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;

  let hash = 2166136261;
  for (const char of date) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return { date, hash };
}

function deterministicShuffleOptions(options, correctIndex, seed) {
  const tagged = options.map((opt, idx) => ({ opt, isCorrect: idx === correctIndex }));
  let state = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = tagged.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [tagged[i], tagged[j]] = [tagged[j], tagged[i]];
  }
  return {
    options: tagged.map((t) => t.opt),
    correctIndex: tagged.findIndex((t) => t.isCorrect),
  };
}

export function getDailyChallenge(now = new Date(), customPool = null) {
  const { date, hash } = computeDateAndHash(now);
  const pool = Array.isArray(customPool) && customPool.length > 0 ? customPool : QUIZ_QUESTIONS;
  const question = pool[hash % pool.length];
  const shuffled = deterministicShuffleOptions(question.options, question.correctIndex, hash);

  return {
    ...question,
    options: shuffled.options,
    correctIndex: shuffled.correctIndex,
    date,
  };
}

/**
 * Résout la question quotidienne parmi les 117+ questions Supabase (avec cache mémoire 1h),
 * ou bascule automatiquement sur la banque locale en mode mémoire / tests.
 */
export async function resolveDailyChallenge(now = new Date(), supabase = null) {
  if (!supabase || process.env.DISABLE_REMOTE_TRIVIA === 'true') {
    return getDailyChallenge(now);
  }

  const nowMs = Date.now();
  if (!cachedRemotePool || nowMs - cachedRemoteAt > 60 * 60 * 1000) {
    try {
      const { data, error } = await supabase
        .from('quiz_questions')
        .select('id, category, difficulty, question, correct_answer, wrong_answers, hint')
        .order('id', { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        const mapped = data
          .filter((r) => r.question && r.correct_answer && Array.isArray(r.wrong_answers) && r.wrong_answers.length >= 3)
          .map((r) => ({
            id: `db-${r.id}`,
            category: r.category || 'culture',
            difficulty: r.difficulty || 'normal',
            question: r.question.trim(),
            options: [r.correct_answer.trim(), ...r.wrong_answers.slice(0, 3).map((w) => String(w).trim())],
            correctIndex: 0,
            answers: [r.correct_answer.trim()],
            hint: r.hint || null,
          }));
        if (mapped.length > 0) {
          cachedRemotePool = mapped;
          cachedRemoteAt = nowMs;
        }
      }
    } catch {}
  }

  return getDailyChallenge(now, cachedRemotePool);
}
