import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';
import { QUIZ_CATEGORIES, QUIZ_QUESTIONS } from './quiz.js';
import { shuffle } from '../utils/normalize.js';

function getSupabaseClient() {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  return createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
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
 * Récupère un lot de questions 100 % Afrique & Cameroun depuis Supabase (`public.quiz_questions`),
 * avec bascule automatique sur la banque locale Afrique & Cameroun en cas de mode mémoire/tests.
 */
export async function fetchQuizQuestions({
  count = 5,
  category = null,
  difficulty = null,
  excludeIds = new Set(),
  skipRemote = false,
}) {
  const results = [];
  const usedIds = new Set(excludeIds);

  // 1. Lecture depuis la banque Supabase 100 % Afrique & Cameroun
  if (!skipRemote && process.env.DISABLE_REMOTE_TRIVIA !== 'true') {
    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        let query = supabase
          .from('quiz_questions')
          .select('id, category, difficulty, question, correct_answer, wrong_answers, hint');

        if (category) {
          query = query.eq('category', category);
        }
        if (difficulty && ['facile', 'normal', 'difficile'].includes(difficulty)) {
          query = query.eq('difficulty', difficulty);
        }

        const { data, error } = await query;
        if (!error && Array.isArray(data) && data.length > 0) {
          const unseen = shuffle(data.filter((r) => !usedIds.has(`db-${r.id}`)));
          const fallback = shuffle(data.filter((r) => usedIds.has(`db-${r.id}`)));

          for (const row of [...unseen, ...fallback]) {
            const mapped = mapSupabaseQuestion(row);
            if (!mapped) continue;
            usedIds.add(mapped.id);
            results.push(mapped);
            if (results.length >= count) break;
          }
        } else if (error) {
          console.error('Erreur Supabase (quiz_questions):', error.message);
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

    if (localPool.length === 0) localPool = QUIZ_QUESTIONS;

    const unseen = shuffle(localPool.filter((q) => !usedIds.has(q.id)));
    const fallback = shuffle(localPool.filter((q) => usedIds.has(q.id)));

    for (const q of [...unseen, ...fallback]) {
      if (results.length >= count) break;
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
