import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';
import { QUIZ_CATEGORIES, QUIZ_QUESTIONS } from './quiz.js';
import { shuffle } from '../utils/normalize.js';

let cachedQuizRows = null;
let cachedQuizFetchedAt = 0;

export function clearQuizQuestionsCache() {
  cachedQuizRows = null;
  cachedQuizFetchedAt = 0;
}

function getSupabaseClient() {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  return createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function loadAllSupabaseQuizRows(supabase) {
  const now = Date.now();
  if (cachedQuizRows && now - cachedQuizFetchedAt < 10 * 60 * 1000) {
    return cachedQuizRows;
  }

  const allRows = [];
  let from = 0;
  const PAGE = 1000;
  while (true) {
    const { data, error } = await supabase
      .from('quiz_questions')
      .select('id, category, difficulty, question, correct_answer, wrong_answers, hint')
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);

    if (error) {
      throw new Error(error.message);
    }
    if (!Array.isArray(data) || data.length === 0) break;
    allRows.push(...data);
    if (data.length < PAGE) break;
    from += PAGE;
  }

  if (allRows.length > 0) {
    cachedQuizRows = allRows;
    cachedQuizFetchedAt = now;
  }
  return allRows;
}

function mapSupabaseQuestion(row) {
  const wrong = Array.isArray(row.wrong_answers) ? row.wrong_answers : [];
  if (!row.question || !row.correct_answer || wrong.length < 3) return null;

  const options = shuffle([row.correct_answer, ...wrong.slice(0, 3)]);
  const correctIndex = options.indexOf(row.correct_answer);
  const category = QUIZ_CATEGORIES[row.category] ? row.category : 'culture';

  return {
    id: `db-${row.id}`,
    category,
    categoryLabel: QUIZ_CATEGORIES[category] || '🌍 Afrique & Cameroun',
    difficulty: row.difficulty || 'normal',
    question: row.question.trim(),
    options,
    correctIndex,
    answers: [row.correct_answer.trim()],
    hint: row.hint || null,
  };
}

/**
 * Récupère un lot de questions 100 % Afrique, Cameroun & Culture depuis Supabase (`public.quiz_questions`),
 * avec vrai cycle de paquet complet (aucune répétition tant que 100 % du filtre n'a pas été joué !).
 */
export async function fetchQuizQuestions({
  count = 5,
  category = null,
  difficulty = null,
  excludeIds = new Set(),
  skipRemote = false,
}) {
  const results = [];
  const usedIds = excludeIds instanceof Set ? excludeIds : new Set(excludeIds);

  // 1. Lecture depuis la banque Supabase (avec cache mémoire 10 min + pagination > 1000 lignes)
  if (!skipRemote && process.env.DISABLE_REMOTE_TRIVIA !== 'true') {
    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        let data = await loadAllSupabaseQuizRows(supabase);
        if (category) {
          data = data.filter((r) => r.category === category);
        }
        if (difficulty && ['facile', 'normal', 'difficile'].includes(difficulty)) {
          data = data.filter((r) => (r.difficulty || 'normal') === difficulty);
        }

        if (Array.isArray(data) && data.length > 0) {
          const unseen = shuffle(data.filter((r) => !usedIds.has(`db-${r.id}`)));
          let orderedRows = unseen;

          // Si le paquet de cette catégorie/difficulté arrive en fin de cycle :
          // on prend d'abord les dernières inédites, puis on réinitialise uniquement CE sous-paquet !
          if (unseen.length < count) {
            const unseenIdSet = new Set(unseen.map((r) => `db-${r.id}`));
            for (const r of data) {
              const id = `db-${r.id}`;
              if (!unseenIdSet.has(id)) {
                usedIds.delete(id);
              }
            }
            const refilled = shuffle(data.filter((r) => !unseenIdSet.has(`db-${r.id}`)));
            orderedRows = [...unseen, ...refilled];
          }

          for (const row of orderedRows) {
            const mapped = mapSupabaseQuestion(row);
            if (!mapped) continue;
            usedIds.add(mapped.id);
            results.push(mapped);
            if (results.length >= count) break;
          }
        }
      } catch (err) {
        console.warn('⚠️ Lecture quiz Supabase échouée, bascule sur fallback local :', err.message);
      }
    }
  }

  // 2. Fallback local (100 % Afrique & Cameroun)
  if (results.length < count) {
    let localPool = category
      ? QUIZ_QUESTIONS.filter((q) => q.category === category)
      : QUIZ_QUESTIONS;
    if (difficulty && ['facile', 'normal', 'difficile'].includes(difficulty)) {
      const diffPool = localPool.filter((q) => (q.difficulty || 'normal') === difficulty);
      if (diffPool.length > 0) localPool = diffPool;
    }
    if (localPool.length === 0) localPool = QUIZ_QUESTIONS;

    const needed = count - results.length;
    const unseen = shuffle(localPool.filter((q) => !usedIds.has(q.id)));
    let orderedLocal = unseen;

    if (unseen.length < needed) {
      const unseenIdSet = new Set(unseen.map((q) => q.id));
      for (const q of localPool) {
        if (!unseenIdSet.has(q.id)) usedIds.delete(q.id);
      }
      const refilled = shuffle(localPool.filter((q) => !unseenIdSet.has(q.id)));
      orderedLocal = [...unseen, ...refilled];
    }

    for (const q of orderedLocal) {
      if (results.length >= count) break;
      usedIds.add(q.id);
      const tagged = q.options.map((text, idx) => ({
        text,
        isCorrect: idx === q.correctIndex,
      }));
      const mixed = shuffle(tagged);
      results.push({
        ...q,
        categoryLabel: QUIZ_CATEGORIES[q.category] || '🌍 Afrique & Cameroun',
        options: mixed.map((item) => item.text),
        correctIndex: mixed.findIndex((item) => item.isCorrect),
      });
    }
  }

  return results;
}
