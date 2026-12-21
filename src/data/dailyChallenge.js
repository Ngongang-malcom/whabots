import { QUIZ_QUESTIONS } from './quiz.js';

export function getDailyChallenge(now = new Date()) {
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Douala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const parts = Object.fromEntries(dateParts.map(({ type, value }) => [type, value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;

  let hash = 0;
  for (const char of date) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }

  const question = QUIZ_QUESTIONS[hash % QUIZ_QUESTIONS.length];
  return { ...question, options: [...question.options], date };
}
