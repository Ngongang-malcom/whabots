import { config } from '../config.js';
import { QUIZ_CATEGORIES } from '../data/quiz.js';
import { fetchQuizQuestions } from '../data/triviaApi.js';
import { RIDDLES } from '../data/riddles.js';
import { scoreRepository } from '../db/repository.js';
import { isAnswerMatch, normalizeText, shuffle } from '../utils/normalize.js';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const MEDALS = ['🥇', '🥈', '🥉'];
const MAX_RECENT_IDS = 300;

function mentionTag(jid) {
  return `@${jid.split('@')[0]}`;
}

/**
 * Construit un indice 50/50 intelligent pour les questions API sans indice rédigé.
 */
function buildDynamicQuizHint(item) {
  if (item.hint) return item.hint;
  if (item.options && item.options.length >= 4) {
    const wrongIndices = [0, 1, 2, 3].filter((i) => i !== item.correctIndex);
    const keptWrong = shuffle(wrongIndices)[0];
    const remaining = [item.correctIndex, keptWrong].sort((a, b) => a - b);
    return (
      `Joker 50/50 ! Il ne reste que deux choix possibles :\n` +
      remaining.map((idx) => `• *${OPTION_LETTERS[idx]}.* ${item.options[idx]}`).join('\n')
    );
  }
  const ans = item.answers?.[0] || '';
  return `La réponse commence par "${ans.charAt(0).toUpperCase()}" (${ans.length} caractères).`;
}

export class GameManager {
  constructor(sendMessage) {
    /**
     * sendMessage(jid, text, mentions = []) => Promise<void>
     */
    this.sendMessage = sendMessage;
    /**
     * Map<groupJid, Session>
     */
    this.sessions = new Map();
    /**
     * Mémoire anti-répétition par groupe : Map<groupJid, Set<string>>
     */
    this.recentIdsByGroup = new Map();
  }

  getRecentIds(groupJid) {
    if (!this.recentIdsByGroup.has(groupJid)) {
      this.recentIdsByGroup.set(groupJid, new Set());
    }
    return this.recentIdsByGroup.get(groupJid);
  }

  rememberQuestionId(groupJid, id) {
    if (!id) return;
    const recent = this.getRecentIds(groupJid);
    recent.add(id);
    if (recent.size > MAX_RECENT_IDS) {
      const oldest = recent.values().next().value;
      recent.delete(oldest);
    }
  }

  hasActiveGame(groupJid) {
    return this.sessions.has(groupJid);
  }

  clearTimers(session) {
    if (session.roundTimer) {
      clearTimeout(session.roundTimer);
      session.roundTimer = null;
    }
    if (session.hintTimer) {
      clearTimeout(session.hintTimer);
      session.hintTimer = null;
    }
    if (session.nextRoundTimer) {
      clearTimeout(session.nextRoundTimer);
      session.nextRoundTimer = null;
    }
  }

  /**
   * Lance une partie de Quiz (1 à 15 questions, catégorie optionnelle).
   */
  async startQuiz(groupJid, groupName, args = []) {
    if (this.sessions.has(groupJid)) {
      await this.sendMessage(
        groupJid,
        `⚠️ Une partie est déjà en cours dans ce groupe !\nTape *${config.prefix}stop* pour l'arrêter.`
      );
      return;
    }

    let roundCount = 5;
    let categoryFilter = null;
    let difficultyFilter = null;

    for (const arg of args) {
      const clean = normalizeText(arg);
      if (/^\d+$/.test(clean)) {
        roundCount = Math.min(20, Math.max(1, Number(clean)));
      } else if (QUIZ_CATEGORIES[clean]) {
        categoryFilter = clean;
      } else if (clean === 'pop') {
        categoryFilter = 'cinema';
      } else if (clean === 'tech') {
        categoryFilter = 'gaming';
      } else if (['facile', 'normal', 'moyen', 'difficile'].includes(clean)) {
        difficultyFilter = clean === 'moyen' ? 'normal' : clean;
      } else if (clean === 'categories' || clean === 'themes') {
        const list = Object.entries(QUIZ_CATEGORIES)
          .map(([key, label]) => `• \`${key}\` — ${label}`)
          .join('\n');
        await this.sendMessage(
          groupJid,
          `📚 *Catégories de Quiz disponibles (milliers de questions !) :*\n\n${list}\n\n` +
            `🎚️ Difficultés : \`facile\`, \`normal\`, \`difficile\`\n` +
            `Exemples : *${config.prefix}quiz musique 10* ou *${config.prefix}quiz difficile 5*`
        );
        return;
      }
    }

    const recentIds = this.getRecentIds(groupJid);
    const questions = await fetchQuizQuestions({
      count: roundCount,
      category: categoryFilter,
      difficulty: difficultyFilter,
      excludeIds: recentIds,
    });

    if (questions.length === 0) {
      await this.sendMessage(groupJid, '❌ Aucune question trouvée pour cette sélection.');
      return;
    }

    for (const q of questions) {
      this.rememberQuestionId(groupJid, q.id);
    }

    const session = {
      type: 'quiz',
      groupJid,
      groupName,
      categoryLabel: categoryFilter ? QUIZ_CATEGORIES[categoryFilter] : 'Toutes catégories',
      difficultyLabel: difficultyFilter || 'Variée',
      items: questions,
      currentIndex: 0,
      scores: new Map(), // playerJid -> { name, points, correct }
      hintsUsedThisRound: 0,
      roundStartedAt: null,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    this.sessions.set(groupJid, session);

    await this.sendMessage(
      groupJid,
      `🎯 *NOUVEAU QUIZ LANCÉ !*\n` +
        `📂 Thème : *${session.categoryLabel}* | 🎚️ Niveau : *${session.difficultyLabel}*\n` +
        `🔢 Manches : *${questions.length}* | ⏱️ Temps : *${config.quizRoundSeconds}s*\n\n` +
        `_Réponds directement dans le chat (A, B, C, D ou la réponse complète)._\n` +
        `_Commandes utiles : *${config.prefix}indice* (50/50), *${config.prefix}skip*, *${config.prefix}stop*_`
    );

    await this.sendCurrentRound(session);
  }

  /**
   * Lance une partie de Devinettes (1 à 10 manches).
   */
  async startRiddle(groupJid, groupName, args = []) {
    if (this.sessions.has(groupJid)) {
      await this.sendMessage(
        groupJid,
        `⚠️ Une partie est déjà en cours dans ce groupe !\nTape *${config.prefix}stop* pour l'arrêter.`
      );
      return;
    }

    let roundCount = 3;
    if (args[0] && /^\d+$/.test(args[0])) {
      roundCount = Math.min(10, Math.max(1, Number(args[0])));
    }

    const recentIds = this.getRecentIds(groupJid);
    const unseen = shuffle(RIDDLES.filter((r) => !recentIds.has(r.id)));
    const fallback = shuffle(RIDDLES.filter((r) => recentIds.has(r.id)));
    const riddles = [...unseen, ...fallback].slice(0, Math.min(roundCount, RIDDLES.length));

    for (const r of riddles) {
      this.rememberQuestionId(groupJid, r.id);
    }
    const session = {
      type: 'devinette',
      groupJid,
      groupName,
      items: riddles,
      currentIndex: 0,
      scores: new Map(),
      hintsUsedThisRound: 0,
      roundStartedAt: null,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    this.sessions.set(groupJid, session);

    await this.sendMessage(
      groupJid,
      `🧩 *SESSION DEVINETTES LANCÉE !*\n` +
        `🔢 Manches : *${riddles.length}*\n` +
        `⏱️ Temps par devinette : *${config.riddleRoundSeconds}s*\n\n` +
        `_Écris ta réponse directement dans le groupe !_\n` +
        `_Commandes utiles : *${config.prefix}indice*, *${config.prefix}skip*, *${config.prefix}stop*_`
    );

    await this.sendCurrentRound(session);
  }

  async sendCurrentRound(session) {
    this.clearTimers(session);
    const item = session.items[session.currentIndex];
    if (!item) {
      await this.finishGame(session.groupJid);
      return;
    }

    session.hintsUsedThisRound = 0;
    session.roundStartedAt = Date.now();
    session.roundActive = true;

    const roundLabel = `${session.currentIndex + 1}/${session.items.length}`;

    if (session.type === 'quiz') {
      const catName = QUIZ_CATEGORIES[item.category] || 'Culture générale';
      const optionsBlock = item.options
        ? '\n\n' + item.options.map((opt, idx) => `*${OPTION_LETTERS[idx]}.* ${opt}`).join('\n')
        : '';

      await this.sendMessage(
        session.groupJid,
        `❓ *Question ${roundLabel}* — _${catName} (${item.difficulty})_\n\n` +
          `*${item.question}*${optionsBlock}\n\n` +
          `⏳ Vous avez *${config.quizRoundSeconds} secondes* !`
      );

      const durationMs = config.quizRoundSeconds * 1000;
      session.roundTimer = setTimeout(() => {
        this.handleTimeout(session.groupJid);
      }, durationMs);
    } else {
      await this.sendMessage(
        session.groupJid,
        `🧩 *Devinette ${roundLabel}*\n\n` +
          `_${item.riddle}_\n\n` +
          `⏳ Vous avez *${config.riddleRoundSeconds} secondes* ! Tape *${config.prefix}indice* si vous bloquez.`
      );

      const durationMs = config.riddleRoundSeconds * 1000;
      session.roundTimer = setTimeout(() => {
        this.handleTimeout(session.groupJid);
      }, durationMs);
    }
  }

  /**
   * Vérifie si un message libre dans le groupe est la bonne réponse à la manche en cours.
   * Retourne true si le message a été consommé par une victoire de manche.
   */
  async handleAnswerAttempt({ groupJid, playerJid, playerName, text }) {
    const session = this.sessions.get(groupJid);
    if (!session || !session.roundActive) return false;

    const item = session.items[session.currentIndex];
    if (!item) return false;

    let isCorrect = false;
    let displayAnswer = '';

    if (session.type === 'quiz') {
      const correctLetter = item.options ? OPTION_LETTERS[item.correctIndex] : null;
      const correctOptionText = item.options ? item.options[item.correctIndex] : item.answers[0];
      displayAnswer = correctLetter ? `${correctLetter}. ${correctOptionText}` : correctOptionText;

      const norm = normalizeText(text);
      if (correctLetter && norm === correctLetter.toLowerCase()) {
        isCorrect = true;
      } else {
        const allAccepted = [...(item.answers || [])];
        if (correctOptionText) allAccepted.push(correctOptionText);
        isCorrect = isAnswerMatch(text, allAccepted);
      }
    } else {
      displayAnswer = item.answers[0];
      isCorrect = isAnswerMatch(text, item.answers);
    }

    if (!isCorrect) return false;

    // Manche gagnée !
    session.roundActive = false;
    this.clearTimers(session);

    const elapsedSec = Math.max(0.5, (Date.now() - session.roundStartedAt) / 1000);
    const maxSec = session.type === 'quiz' ? config.quizRoundSeconds : config.riddleRoundSeconds;
    const basePoints = session.type === 'quiz' ? 10 : 15;
    const speedBonus = Math.max(0, Math.round(((maxSec - elapsedSec) / maxSec) * 5));
    const hintPenalty = session.hintsUsedThisRound * 3;
    const pointsEarned = Math.max(5, basePoints + speedBonus - hintPenalty);

    const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
    prev.name = playerName;
    prev.points += pointsEarned;
    prev.correct += 1;
    session.scores.set(playerJid, prev);

    const dbRecord = await scoreRepository.recordCorrectAnswer({
      groupJid,
      groupName: session.groupName,
      playerJid,
      playerName,
      gameType: session.type,
      points: pointsEarned,
    });

    const streakText =
      dbRecord && dbRecord.current_streak >= 3 ? ` 🔥 Série de ${dbRecord.current_streak} !` : '';

    await this.sendMessage(
      groupJid,
      `✅ *Bravo ${mentionTag(playerJid)} !*\n` +
        `💡 Réponse : *${displayAnswer}*\n` +
        `⚡ Trouvé en *${elapsedSec.toFixed(1)}s* → *+${pointsEarned} pts*${streakText}`,
      [playerJid]
    );

    this.scheduleNextRound(session);
    return true;
  }

  async requestHint(groupJid) {
    const session = this.sessions.get(groupJid);
    if (!session || !session.roundActive) {
      await this.sendMessage(groupJid, 'ℹ️ Aucune manche active en ce moment.');
      return;
    }

    const item = session.items[session.currentIndex];
    if (session.type === 'quiz') {
      if (session.hintsUsedThisRound >= 1) {
        await this.sendMessage(groupJid, '💡 L’indice de cette question a déjà été donné.');
        return;
      }
      session.hintsUsedThisRound = 1;
      await this.sendMessage(groupJid, `💡 *Indice :* ${buildDynamicQuizHint(item)}`);
    } else {
      const hints = item.hints || [];
      if (session.hintsUsedThisRound >= hints.length) {
        await this.sendMessage(groupJid, '💡 Tous les indices ont déjà été révélés pour cette devinette.');
        return;
      }
      const hintText = hints[session.hintsUsedThisRound];
      session.hintsUsedThisRound += 1;
      await this.sendMessage(
        groupJid,
        `💡 *Indice ${session.hintsUsedThisRound}/${hints.length} :* ${hintText}`
      );
    }
  }

  async skipRound(groupJid) {
    const session = this.sessions.get(groupJid);
    if (!session || !session.roundActive) {
      await this.sendMessage(groupJid, 'ℹ️ Aucune manche active à passer.');
      return;
    }

    session.roundActive = false;
    this.clearTimers(session);

    const item = session.items[session.currentIndex];
    const answerText =
      session.type === 'quiz' && item.options
        ? `${OPTION_LETTERS[item.correctIndex]}. ${item.options[item.correctIndex]}`
        : item.answers[0];

    await this.sendMessage(groupJid, `⏭️ Manche passée ! La réponse était : *${answerText}*`);
    this.scheduleNextRound(session);
  }

  async handleTimeout(groupJid) {
    const session = this.sessions.get(groupJid);
    if (!session || !session.roundActive) return;

    session.roundActive = false;
    this.clearTimers(session);

    const item = session.items[session.currentIndex];
    const answerText =
      session.type === 'quiz' && item.options
        ? `${OPTION_LETTERS[item.correctIndex]}. ${item.options[item.correctIndex]}`
        : item.answers[0];

    await this.sendMessage(
      groupJid,
      `⏰ *Temps écoulé !* Personne n'a trouvé.\n💡 La bonne réponse était : *${answerText}*`
    );

    this.scheduleNextRound(session);
  }

  scheduleNextRound(session) {
    session.currentIndex += 1;
    if (session.currentIndex >= session.items.length) {
      session.nextRoundTimer = setTimeout(() => {
        this.finishGame(session.groupJid);
      }, 2000);
    } else {
      session.nextRoundTimer = setTimeout(() => {
        this.sendCurrentRound(session);
      }, 3000);
    }
  }

  async stopGame(groupJid) {
    const session = this.sessions.get(groupJid);
    if (!session) {
      await this.sendMessage(groupJid, 'ℹ️ Aucune partie en cours dans ce groupe.');
      return;
    }
    await this.finishGame(groupJid, true);
  }

  async finishGame(groupJid, stoppedManually = false) {
    const session = this.sessions.get(groupJid);
    if (!session) return;

    this.clearTimers(session);
    this.sessions.delete(groupJid);

    const ranked = [...session.scores.entries()].sort((a, b) => b[1].points - a[1].points);
    const title = stoppedManually ? '🛑 *PARTIE ARRÊTÉE*' : '🏁 *PARTIE TERMINÉE !*';

    if (ranked.length === 0) {
      await this.sendMessage(
        groupJid,
        `${title}\n\nAucun point marqué cette fois-ci. Retentez avec *${config.prefix}quiz* ou *${config.prefix}devinette* !`
      );
      return;
    }

    const [winnerJid, winnerStats] = ranked[0];

    await scoreRepository.recordGameFinished({
      groupJid,
      groupName: session.groupName,
      gameType: session.type,
      winnerJid,
      winnerName: winnerStats.name,
      totalRounds: session.currentIndex || 1,
      topScore: winnerStats.points,
      startedAt: session.startedAt,
    });

    const mentions = [];
    const lines = ranked.map(([jid, stats], idx) => {
      mentions.push(jid);
      const medal = MEDALS[idx] || `${idx + 1}.`;
      return `${medal} ${mentionTag(jid)} — *${stats.points} pts* (${stats.correct} bonne${stats.correct > 1 ? 's' : ''} réponse${stats.correct > 1 ? 's' : ''})`;
    });

    await this.sendMessage(
      groupJid,
      `${title}\n\n🏆 *Podium de la partie :*\n${lines.join('\n')}\n\n_Tape *${config.prefix}top* pour voir le classement général du groupe !_`,
      mentions
    );
  }
}
