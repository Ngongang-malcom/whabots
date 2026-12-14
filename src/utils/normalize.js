const LEADING_ARTICLES = /^(le|la|les|l|un|une|des|du|de|d|au|aux)\s+/i;

/**
 * Normalise un texte français pour comparer les réponses de manière tolérante :
 * - minuscules
 * - suppression des accents/diacritiques
 * - suppression de la ponctuation et des espaces multiples
 */
export function normalizeText(text = '') {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`-]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Supprime les articles français en début de réponse ("le soleil" -> "soleil").
 */
export function stripLeadingArticle(normalized) {
  let result = normalized;
  let prev = '';
  while (result !== prev) {
    prev = result;
    result = result.replace(LEADING_ARTICLES, '').trim();
  }
  return result;
}

/**
 * Distance de Levenshtein pour tolérer les petites fautes de frappe.
 */
export function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

/**
 * Vérifie si la proposition du joueur correspond à l'une des réponses acceptées.
 */
export function isAnswerMatch(guess, acceptedAnswers = []) {
  const normGuess = normalizeText(guess);
  if (!normGuess) return false;
  const strippedGuess = stripLeadingArticle(normGuess);

  for (const rawAnswer of acceptedAnswers) {
    const normAnswer = normalizeText(rawAnswer);
    const strippedAnswer = stripLeadingArticle(normAnswer);

    if (normGuess === normAnswer || strippedGuess === strippedAnswer) {
      return true;
    }

    // Tolérance aux fautes de frappe uniquement pour les mots d'au moins 5 caractères
    if (strippedAnswer.length >= 5) {
      const maxDistance = strippedAnswer.length >= 9 ? 2 : 1;
      if (levenshtein(strippedGuess, strippedAnswer) <= maxDistance) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Mélange un tableau (Fisher-Yates) sans muter l'original.
 */
export function shuffle(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
