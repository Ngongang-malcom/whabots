import { QUIZ_CATEGORIES, QUIZ_QUESTIONS } from './quiz.js';
import { shuffle } from '../utils/normalize.js';

const QUIZZ_API_URL = 'https://quizzapi.jomoreschi.fr/api/v2/quiz';

/**
 * Correspondance entre les clés simples tapées dans WhatsApp et les catégories QuizzAPI.
 */
const CATEGORY_TO_API = {
  culture: 'culture_generale',
  geo: 'geographie',
  science: 'science',
  histoire: 'histoire',
  cinema: 'tv_cinema',
  pop: 'tv_cinema',
  musique: 'musique',
  sport: 'sport',
  gaming: 'jeux_videos',
  tech: 'jeux_videos',
  art: 'art_litterature',
  gastro: 'gastronomie',
  actu: 'actu_politique',
};

const API_TO_LOCAL_CATEGORY = {
  culture_generale: 'culture',
  geographie: 'geo',
  science: 'science',
  histoire: 'histoire',
  tv_cinema: 'cinema',
  musique: 'musique',
  sport: 'sport',
  jeux_videos: 'gaming',
  art_litterature: 'art',
  gastronomie: 'gastro',
  actu_politique: 'actu',
};

/**
 * Normalise une question venant de QuizzAPI au format interne du bot.
 */
function mapApiQuestion(raw) {
  if (!raw?.question || !raw?.answer || !Array.isArray(raw.badAnswers) || raw.badAnswers.length < 3) {
    return null;
  }

  const options = shuffle([raw.answer, ...raw.badAnswers.slice(0, 3)]);
  const correctIndex = options.indexOf(raw.answer);
  const localCategory = API_TO_LOCAL_CATEGORY[raw.category] || 'culture';

  return {
    id: `api-${raw.id}`,
    category: localCategory,
    categoryLabel: QUIZ_CATEGORIES[localCategory] || 'Culture générale',
    difficulty: raw.difficulty || 'normal',
    question: raw.question.trim(),
    options,
    correctIndex,
    answers: [raw.answer.trim()],
    hint: null, // Généré dynamiquement (50/50 + 1ère lettre) si demandé
  };
}

/**
 * Récupère un lot de questions variées en français depuis QuizzAPI,
 * puis complète/bascule automatiquement sur la banque locale en cas d'erreur réseau.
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

  // 1. Appel à QuizzAPI (milliers de questions françaises variées)
  if (!skipRemote && process.env.DISABLE_REMOTE_TRIVIA !== 'true') {
    try {
      const fetchLimit = Math.min(30, Math.max(count * 2, 12));
      const params = new URLSearchParams({ limit: String(fetchLimit) });
      if (category && CATEGORY_TO_API[category]) {
        params.set('category', CATEGORY_TO_API[category]);
      }
      if (difficulty && ['facile', 'normal', 'difficile'].includes(difficulty)) {
        params.set('difficulty', difficulty);
      }

      const response = await fetch(`${QUIZZ_API_URL}?${params.toString()}`, {
        signal: AbortSignal.timeout(5000),
      });

      if (response.ok) {
        const data = await response.json();
        const apiQuizzes = Array.isArray(data?.quizzes) ? data.quizzes : [];
        for (const raw of shuffle(apiQuizzes)) {
          const mapped = mapApiQuestion(raw);
          if (!mapped || usedIds.has(mapped.id)) continue;
          usedIds.add(mapped.id);
          results.push(mapped);
          if (results.length >= count) break;
        }
      }
    } catch (err) {
      console.warn('⚠️ QuizzAPI indisponible, bascule sur la banque locale :', err.message);
    }
  }

  // 2. Compléter avec la banque locale si besoin
  if (results.length < count) {
    let localPool = category
      ? QUIZ_QUESTIONS.filter((q) => q.category === category)
      : QUIZ_QUESTIONS;

    if (difficulty) {
      const diffNormalized = difficulty === 'normal' ? 'moyen' : difficulty;
      const diffPool = localPool.filter(
        (q) => q.difficulty === difficulty || q.difficulty === diffNormalized
      );
      if (diffPool.length > 0) localPool = diffPool;
    }

    // Priorité aux questions jamais posées récemment dans ce groupe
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
        categoryLabel: QUIZ_CATEGORIES[q.category] || 'Culture générale',
        options: mixed.map((item) => item.text),
        correctIndex: mixed.findIndex((item) => item.isCorrect),
      });
    }
  }

  return results;
}
