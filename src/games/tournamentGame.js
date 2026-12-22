import { fetchQuizQuestions } from '../data/triviaApi.js';
import { scoreRepository } from '../db/repository.js';
import { isAnswerMatch, normalizeText, shuffle } from '../utils/normalize.js';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

function mentionTag(jid) {
  return `@${String(jid || '').split('@')[0]}`;
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function buildMathDuelQuestion() {
  const mode = randomInt(1, 3);
  if (mode === 1) {
    const a = randomInt(25, 95);
    const b = randomInt(15, 85);
    return { expression: `${a} + ${b}`, answer: String(a + b) };
  }
  if (mode === 2) {
    const a = randomInt(50, 140);
    const b = randomInt(15, a - 10);
    return { expression: `${a} - ${b}`, answer: String(a - b) };
  }
  const a = randomInt(6, 15);
  const b = randomInt(4, 12);
  return { expression: `${a} × ${b}`, answer: String(a * b) };
}

function stageName(playerCount) {
  if (playerCount <= 2) return '🏆 FINALE';
  if (playerCount <= 4) return '🔥 DEMI-FINALES';
  if (playerCount <= 8) return '⚔️ QUARTS DE FINALE';
  return `🏟️ TOUR (${playerCount} joueurs)`;
}

/**
 * Moteur de Tournoi à élimination directe (!tournoi [quiz|calcul]).
 */
export class TournamentController {
  constructor(gameManager) {
    this.gm = gameManager;
  }

  async launchTournament(session) {
    // En Grande Finale Mensuelle des 4 Champions Hebdo, conserve l'ordre des têtes de série (#1 vs #4, #2 vs #3)
    const rawList = session.participants.map((p) => ({ jid: p.jid, name: p.name }));
    session.competitors =
      session.isMonthlyFinale && rawList.length === 4
        ? [rawList[0], rawList[3], rawList[1], rawList[2]]
        : session.isMonthlyFinale
          ? rawList
          : shuffle(rawList);
    session.roundIndex = 1;
    session.currentMatches = [];
    session.nextRoundWinners = [];
    session.matchIndex = 0;
    session.activeMatch = null;
    session.activeQuestion = null;

    const titleLine = session.isMonthlyFinale
      ? `👑🔥 *GRANDE FINALE MENSUELLE DES CHAMPIONS — ${session.seasonName || 'SAISON'} !*`
      : `🏟️ *TOURNOI À ÉLIMINATION DIRECTE LANCÉ !*`;
    const rewardLine = session.isMonthlyFinale
      ? `🏆 Enjeu : Titre de *Vainqueur Mensuel de la Saison* + *+5 pts* + *+25 XP* + Trophée *👑* !`
      : `🏆 Récompense : *+2 pts* + Trophée permanent *🏟️ Vainqueur Tournoi* !`;

    await this.gm.sendMessage(
      session.groupJid,
      `${titleLine}\n` +
        `🎮 Discipline : *${session.mode === 'calcul' ? '🧮 Calcul Mental' : '🎯 Quiz Afrique & Cameroun'}*\n` +
        `👥 Finalistes : *${session.competitors.length} champions*\n` +
        rewardLine,
      session.competitors.map((c) => c.jid)
    );

    await this.startBracketStage(session);
  }

  async startBracketStage(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const pool = session.isMonthlyFinale ? [...session.competitors] : shuffle(session.competitors);
    if (pool.length <= 1) {
      await this.concludeTournament(session, pool[0] || null);
      return;
    }

    const matches = [];
    const byes = [];
    for (let i = 0; i < pool.length; i += 2) {
      if (i + 1 < pool.length) {
        matches.push({ p1: pool[i], p2: pool[i + 1] });
      } else {
        byes.push(pool[i]);
      }
    }

    session.currentMatches = matches;
    session.nextRoundWinners = [...byes];
    session.matchIndex = 0;

    const label = stageName(pool.length);
    const bracketLines = matches.map(
      (m, idx) => `• Match ${idx + 1} : ${mentionTag(m.p1.jid)} ⚔️ ${mentionTag(m.p2.jid)}`
    );
    if (byes.length > 0) {
      bracketLines.push(`• 🎟️ Qualifié(e) d'office (bye) : ${mentionTag(byes[0].jid)}`);
    }

    await this.gm.sendMessage(
      session.groupJid,
      `${label}\n\n${bracketLines.join('\n')}`,
      pool.map((p) => p.jid)
    );

    await this.startNextMatch(session);
  }

  async startNextMatch(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.matchIndex >= session.currentMatches.length) {
      session.competitors = session.nextRoundWinners;
      session.roundIndex += 1;
      await this.startBracketStage(session);
      return;
    }

    const match = session.currentMatches[session.matchIndex];
    session.activeMatch = match;
    session.matchLocked = false;
    session.matchTimeouts = 0;

    await this.sendMatchQuestion(session);
  }

  async sendMatchQuestion(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const match = session.activeMatch;
    if (!match) return;
    session.matchLocked = false;

    const settings = await scoreRepository.getGroupSettings(session.groupJid);
    const roundSec = session.mode === 'calcul' ? 25 : settings.quizSeconds || 30;

    if (session.mode === 'calcul') {
      const prob = buildMathDuelQuestion();
      session.activeQuestion = { type: 'calcul', ...prob };
      await this.gm.sendMessage(
        session.groupJid,
        `⚔️ *MATCH ${session.matchIndex + 1}/${session.currentMatches.length}*\n` +
          `${mentionTag(match.p1.jid)} 🆚 ${mentionTag(match.p2.jid)}\n\n` +
          `🧮 *${prob.expression} = ?*\n` +
          `⚡ Seuls les 2 adversaires jouent — le 1er à trouver se qualifie ! (⏳ ${roundSec}s)`,
        [match.p1.jid, match.p2.jid]
      );
    } else {
      const recentIds = this.gm.getRecentIds(session.groupJid);
      const fetched = await fetchQuizQuestions({
        count: 1,
        difficulty: settings.defaultDifficulty || 'normal',
        excludeIds: recentIds,
      });
      const questions = Array.isArray(fetched) ? fetched : fetched?.questions || [];
      const q = questions[0] || null;
      if (!q) {
        const prob = buildMathDuelQuestion();
        session.activeQuestion = { type: 'calcul', ...prob };
        await this.gm.sendMessage(
          session.groupJid,
          `⚔️ *MATCH ${session.matchIndex + 1}/${session.currentMatches.length}*\n` +
            `${mentionTag(match.p1.jid)} 🆚 ${mentionTag(match.p2.jid)}\n\n` +
            `🧮 *${prob.expression} = ?* (⏳ ${roundSec}s)`,
          [match.p1.jid, match.p2.jid]
        );
      } else {
        this.gm.rememberQuestionId(session.groupJid, q.id);
        session.activeQuestion = { type: 'quiz', ...q };
        const opts = q.options
          ? '\n\n' + q.options.map((opt, idx) => `*${OPTION_LETTERS[idx]}.* ${opt}`).join('\n')
          : '';
        await this.gm.sendMessage(
          session.groupJid,
          `⚔️ *MATCH ${session.matchIndex + 1}/${session.currentMatches.length}*\n` +
            `${mentionTag(match.p1.jid)} 🆚 ${mentionTag(match.p2.jid)}\n\n` +
            `❓ *${q.question}*${opts}\n\n` +
            `⚡ Seuls les 2 adversaires jouent — le 1er à répondre juste se qualifie ! (⏳ ${roundSec}s)`,
          [match.p1.jid, match.p2.jid]
        );
      }
    }

    session.roundTimer = setTimeout(async () => {
      if (!this.gm.sessions.has(session.groupJid) || session.matchLocked) return;
      session.matchTimeouts += 1;
      if (session.matchTimeouts >= 2) {
        // Départage au sort après 2 questions sans réponse pour ne jamais bloquer le tournoi
        const lucky = Math.random() < 0.5 ? match.p1 : match.p2;
        session.matchLocked = true;
        session.nextRoundWinners.push(lucky);
        await this.gm.sendMessage(
          session.groupJid,
          `⏰ Personne n'a trouvé ! Tirage au sort → ${mentionTag(lucky.jid)} passe au tour suivant !`,
          [lucky.jid]
        );
        session.matchIndex += 1;
        await this.startNextMatch(session);
        return;
      }
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ Temps écoulé ! Nouvelle question de départage pour ${mentionTag(match.p1.jid)} 🆚 ${mentionTag(match.p2.jid)} !`,
        [match.p1.jid, match.p2.jid]
      );
      await this.sendMatchQuestion(session);
    }, roundSec * 1000);
  }

  async handleGroupMessage(session, playerJid, text, messageKey = null) {
    const match = session.activeMatch;
    const q = session.activeQuestion;
    if (!match || !q || session.matchLocked) return false;

    const cleanSender = String(playerJid || '').replace(/:\d+@/, '@');
    const isDuelist = cleanSender === match.p1.jid || cleanSender === match.p2.jid;
    if (!isDuelist) return false;

    const norm = normalizeText(text);
    let isCorrect = false;
    let isAttempt = false;

    if (q.type === 'calcul') {
      if (/^-?\d+$/.test(text.trim())) isAttempt = true;
      isCorrect = text.trim() === String(q.answer);
    } else {
      const correctLetter = q.options ? OPTION_LETTERS[q.correctIndex] : null;
      const correctText = q.options ? q.options[q.correctIndex] : q.answers?.[0];
      const letterMatch = norm.match(/^(?:(?:reponse|option|choix|la|le|c est|je dis)\s+)?([abcd])$/);
      const pickedLetter = letterMatch ? letterMatch[1] : null;
      isAttempt = Boolean(pickedLetter) || isAnswerMatch(text, [...(q.options || []), ...(q.answers || [])]);
      if (correctLetter && pickedLetter === correctLetter.toLowerCase()) {
        isCorrect = true;
      } else {
        const accepted = [...(q.answers || [])];
        if (correctText) accepted.push(correctText);
        isCorrect = isAnswerMatch(text, accepted);
      }
    }

    if (!isCorrect) {
      if (isAttempt) await this.gm.reactMessage(session.groupJid, messageKey, '❌');
      return false;
    }

    // Verrou synchrone AVANT tout await
    session.matchLocked = true;
    this.gm.clearTimers(session);

    const winner = cleanSender === match.p1.jid ? match.p1 : match.p2;
    const loser = winner.jid === match.p1.jid ? match.p2 : match.p1;
    session.nextRoundWinners.push(winner);

    await this.gm.reactMessage(session.groupJid, messageKey, '✅');
    await this.gm.sendMessage(
      session.groupJid,
      `✅ *${mentionTag(winner.jid)} remporte le match* contre ${mentionTag(loser.jid)} et passe au tour suivant ! 🔥`,
      [winner.jid, loser.jid]
    );

    session.matchIndex += 1;
    session.nextRoundTimer = setTimeout(() => {
      this.startNextMatch(session);
    }, 2000);
    return true;
  }

  async concludeTournament(session, champion) {
    this.gm.clearTimers(session);
    this.gm.sessions.delete(session.groupJid);

    if (!champion) {
      await this.gm.sendMessage(session.groupJid, `🏟️ Tournoi terminé sans vainqueur.`);
      return;
    }

    if (session.isMonthlyFinale) {
      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: champion.jid,
        playerName: champion.name,
        gameType: 'tournoi',
        points: 5,
      });
      const crowned = await scoreRepository.crownMonthlySeasonChampion({
        jid: champion.jid,
        name: champion.name,
      });
      await this.gm.sendMessage(
        session.groupJid,
        `👑🏆🎉 *VAINQUEUR MENSUEL DE LA ${(crowned?.seasonName || session.seasonName || 'SAISON').toUpperCase()} !*\n\n` +
          `Au terme du choc des Champions Hebdomadaires, ${mentionTag(champion.jid)} est sacré(e) *GRAND VAINQUEUR MENSUEL DE LA SAISON* ! 🔥👑\n\n` +
          `🎁 *Récompenses suprêmes :*\n` +
          `• 👑 Trophée permanent *Vainqueur Mensuel — ${crowned?.seasonName || 'Saison'}*\n` +
          `• ⭐ *+5 pts* au classement & *+25 XP permanents* bonus\n` +
          `• 🛡️ Avantages VIP Champion Mensuel actifs toute la saison suivante !`,
        [champion.jid]
      );
      this.gm.sendMoodSticker(session.groupJid, 'bravo', { force: true });
      return;
    }

    await scoreRepository.recordCorrectAnswer({
      groupJid: session.groupJid,
      groupName: session.groupName,
      playerJid: champion.jid,
      playerName: champion.name,
      gameType: 'tournoi',
      points: 2,
    });
    if (session.isWeeklyDuel) {
      await scoreRepository.recordWeeklyTournamentPoints({
        groupJid: session.groupJid,
        playerJid: champion.jid,
        playerName: champion.name,
        gameType: session.mode === 'calcul' ? 'calcul' : 'quiz',
        points: 5,
      });
    }
    await scoreRepository.awardTrophy(champion.jid, {
      badge: '🏟️',
      label: session.isWeeklyDuel
        ? `Vainqueur Duels 1v1 (${session.weeklyPhaseLabel || 'Tournoi Hebdo'})`
        : `Vainqueur Tournoi (${session.mode === 'calcul' ? 'Calcul' : 'Quiz'})`,
      scope: 'tournament',
      rank: 1,
    });

    await this.gm.sendMessage(
      session.groupJid,
      `🏆🎉 *${session.isWeeklyDuel ? `GRAND VAINQUEUR DES DUELS 1v1${session.weeklyPhaseLabel ? ` — ${session.weeklyPhaseLabel.toUpperCase()}` : ''} !` : 'GRAND CHAMPION DU TOURNOI !'}*\n\n` +
        `👑 Félicitations à ${mentionTag(champion.jid)} !\n` +
        `⭐ Récompense : *+2 pts*${session.isWeeklyDuel ? ' + *bonus Tournoi Hebdo (+5 pts)*' : ''} + Trophée permanent *🏟️ Vainqueur Tournoi* (visible dans \`!trophees\` & \`!profil\`) !`,
      [champion.jid]
    );
    this.gm.sendMoodSticker(session.groupJid, 'bravo', { force: true });
  }
}
