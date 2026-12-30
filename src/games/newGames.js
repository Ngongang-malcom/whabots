import { config } from '../config.js';
import { BLIND_TEST_SONGS, JUSTE_PRIX_ITEMS, MOTUS_WORDS } from '../data/newGamesData.js';
import { BLUFF_THEMES } from '../data/megaPackQuizAndVoa.js';
import { fetchQuizQuestions } from '../data/triviaApi.js';
import { scoreRepository } from '../db/repository.js';
import { isAnswerMatch, normalizeText, shuffle } from '../utils/normalize.js';
import { matchWerewolfPlayer } from './werewolfGame.js';
import {
  TABOO_WORDS,
  EMOJI_MYSTERY_ITEMS,
  MEMORY_EMOJIS,
  TRUTH_LIE_STATEMENTS,
} from '../data/extraFiveGames.js';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

function mentionTag(jid) {
  return `@${String(jid || '').split('@')[0]}`;
}

function cleanJid(jid) {
  return String(jid || '').replace(/:\d+@/, '@');
}

/**
 * Calcule le retour couleur officiel type Motus / Wordle à double passe :
 * 🟩 = bonne lettre bien placée
 * 🟨 = bonne lettre mal placée
 * ⬛ = lettre absente
 */
export function evaluateMotusGuess(targetWord, guessWord) {
  const target = targetWord.split('');
  const guess = guessWord.split('');
  const result = new Array(target.length).fill('⬛');
  const remaining = new Map();

  for (let i = 0; i < target.length; i++) {
    if (guess[i] === target[i]) {
      result[i] = '🟩';
    } else {
      remaining.set(target[i], (remaining.get(target[i]) || 0) + 1);
    }
  }

  for (let i = 0; i < target.length; i++) {
    if (result[i] === '🟩') continue;
    const left = remaining.get(guess[i]) || 0;
    if (left > 0) {
      result[i] = '🟨';
      remaining.set(guess[i], left - 1);
    }
  }

  return result.join('');
}

/**
 * Contrôleur des 5 nouveaux jeux (#21 à #25) :
 * - 21. Blind Test Afro (!blindtest / !bt)
 * - 22. Le Juste Prix 237 (!justeprix / !jp)
 * - 23. Questions pour un Champion (!qpc / !champion)
 * - 24. Motus Express (!motus / !wordle)
 * - 25. Duel de Bluff — Vrai ou Faux (!bluff / !vraifaux)
 */
export class NewGamesController {
  constructor(gameManager) {
    this.gm = gameManager;
  }

  async sendDM(player, text) {
    const dm = cleanJid(player.dmJid || player.jid);
    try {
      await this.gm.sendMessage(dm, text);
      return true;
    } catch {
      if (dm !== cleanJid(player.jid)) {
        try {
          await this.gm.sendMessage(cleanJid(player.jid), text);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  }

  // =========================================================================
  // 21. BLIND TEST AFRO (!blindtest [nb])
  // =========================================================================
  async startBlindTest(groupJid, groupName, args = []) {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'blindtest'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const countArg = args.find((a) => /^\d+$/.test(a));
    const count = Math.min(30, Math.max(1, Number(countArg) || 5));

    const items = this.gm.pickFreshItems(groupJid, BLIND_TEST_SONGS, count, (s) => s.id);

    const session = {
      type: 'blindtest',
      status: 'waiting_ready',
      groupJid,
      groupName,
      items,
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

    await this.gm.enterReadyLobby(
      session,
      `🎵 *BLIND TEST AFRO & CAMEROUN PRÉPARÉ !*\n` +
        `🎶 Manches : *${items.length}* | ⏱️ Temps : *45s / son*`
    );
  }

  async sendBlindTestRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const item = session.items[session.currentIndex];
    if (!item) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    session.hintsUsedThisRound = 0;
    session.roundStartedAt = Date.now();
    session.roundActive = true;

    await this.gm.sendMessage(
      session.groupJid,
      `🎵 *BLIND TEST — Son ${session.currentIndex + 1}/${session.items.length}*\n` +
        `🎧 Style : *${item.style}*\n\n` +
        `🎤 ${item.clue}\n\n` +
        `👉 _Donne le nom de *l'Artiste* ou le *Titre* du son ! (⏳ 45s • \`${config.prefix}indice\` si bloqué)_`
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive) return;
      session.roundActive = false;
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ *Temps écoulé !*\n🎶 C'était : *${item.artist} — ${item.title}* !`
      );
      this.scheduleBlindTestNext(session);
    }, 45 * 1000);
  }

  scheduleBlindTestNext(session) {
    this.gm.clearTimers(session);
    session.currentIndex += 1;
    if (session.currentIndex >= session.items.length) {
      session.nextRoundTimer = setTimeout(() => this.gm.finishGame(session.groupJid), 1500);
    } else {
      session.nextRoundTimer = setTimeout(() => this.sendBlindTestRound(session), 2200);
    }
  }

  async handleBlindTestGuess(session, playerJid, playerName, text, messageKey) {
    const item = session.items[session.currentIndex];
    if (!item || !session.roundActive) return false;

    const accepted = [item.artist.trim(), item.title.trim(), ...(item.answers || [])];
    if (!isAnswerMatch(text, accepted)) return false;

    session.roundActive = false;
    this.gm.clearTimers(session);
    await this.gm.reactMessage(session.groupJid, messageKey, '✅');

    const vip = await scoreRepository.getPlayerVipStatus(session.groupJid, playerJid);
    const elapsed = Math.max(0.5, (Date.now() - session.roundStartedAt) / 1000);
    const hintProtected = session.hintsUsedThisRound === 0 || vip.hasHintProtection;
    const pts = elapsed <= 18 && hintProtected ? 2 : 1;

    const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
    prev.name = playerName;
    prev.points += pts;
    prev.correct += 1;
    session.scores.set(playerJid, prev);

    await scoreRepository.recordCorrectAnswer({
      groupJid: session.groupJid,
      groupName: session.groupName,
      playerJid,
      playerName,
      gameType: 'blindtest',
      points: pts,
    });

    await this.gm.sendMessage(
      session.groupJid,
      `🎶✅ *Bien joué ${mentionTag(playerJid)} !* (*+${pts} pt${pts > 1 ? 's' : ''}*)\n` +
        `💿 Son : *${item.artist.trim()} — ${item.title.trim()}* (${elapsed.toFixed(1)}s)`,
      [playerJid]
    );
    this.scheduleBlindTestNext(session);
    return true;
  }

  // =========================================================================
  // 22. LE JUSTE PRIX 237 (!justeprix [nb])
  // =========================================================================
  async startJustePrix(groupJid, groupName, args = []) {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'justeprix'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const countArg = args.find((a) => /^\d+$/.test(a));
    const count = Math.min(30, Math.max(1, Number(countArg) || 5));

    const items = this.gm.pickFreshItems(groupJid, JUSTE_PRIX_ITEMS, count, (i) => i.id);

    const session = {
      type: 'justeprix',
      status: 'waiting_ready',
      groupJid,
      groupName,
      items,
      currentIndex: 0,
      minBound: 0,
      maxBound: Infinity,
      scores: new Map(),
      roundStartedAt: null,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.gm.enterReadyLobby(
      session,
      `💰 *LE JUSTE PRIX 237 PRÉPARÉ !*\n` +
        `🛒 Articles : *${items.length}* | ⏱️ Temps : *45s / article*`
    );
  }

  async sendJustePrixRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const item = session.items[session.currentIndex];
    if (!item) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    session.minBound = 0;
    session.maxBound = Infinity;
    session.roundStartedAt = Date.now();
    session.roundActive = true;

    await this.gm.sendMessage(
      session.groupJid,
      `💰 *LE JUSTE PRIX — Article ${session.currentIndex + 1}/${session.items.length}*\n` +
        `🏷️ Catégorie : *${item.category}*\n\n` +
        `${item.item}\n\n` +
        `👉 _Envoie un prix en *FCFA* (ex: \`2500\`) — je te dis *PLUS* ou *MOINS* en direct ! (⏳ 45s)_`
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive) return;
      session.roundActive = false;
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ *Temps écoulé !*\n💵 Le juste prix était : *${item.price.toLocaleString('fr-FR')} FCFA* !`
      );
      this.scheduleJustePrixNext(session);
    }, 45 * 1000);
  }

  scheduleJustePrixNext(session) {
    this.gm.clearTimers(session);
    session.currentIndex += 1;
    if (session.currentIndex >= session.items.length) {
      session.nextRoundTimer = setTimeout(() => this.gm.finishGame(session.groupJid), 1500);
    } else {
      session.nextRoundTimer = setTimeout(() => this.sendJustePrixRound(session), 2200);
    }
  }

  async handleJustePrixGuess(session, playerJid, playerName, text, messageKey) {
    const item = session.items[session.currentIndex];
    if (!item || !session.roundActive) return false;

    const cleaned = text.trim().replace(/\s+/g, '').replace(/(?:fcfa|cfa|f)$/i, '');
    if (!/^\d{2,8}$/.test(cleaned)) return false;

    const guess = Number(cleaned);
    if (!guess || guess <= 0) return false;

    const target = item.price;
    const diffRatio = Math.abs(guess - target) / target;

    // Victoire si prix exact (ou à ±3 % près sur les gros montants >= 3000 FCFA)
    const isExact = guess === target || (target >= 3000 && diffRatio <= 0.03);
    if (isExact) {
      session.roundActive = false;
      this.gm.clearTimers(session);
      await this.gm.reactMessage(session.groupJid, messageKey, '✅');

      const pts = guess === target ? 2 : 1;
      const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
      prev.name = playerName;
      prev.points += pts;
      prev.correct += 1;
      session.scores.set(playerJid, prev);

      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid,
        playerName,
        gameType: 'justeprix',
        points: pts,
      });

      await this.gm.sendMessage(
        session.groupJid,
        `💰🎉 *BINGO ${mentionTag(playerJid)} !* (*+${pts} pt${pts > 1 ? 's' : ''}*)\n` +
          `💵 Le juste prix était bien *${target.toLocaleString('fr-FR')} FCFA* !`,
        [playerJid]
      );
      this.scheduleJustePrixNext(session);
      return true;
    }

    if (guess < target) {
      session.minBound = Math.max(session.minBound, guess);
    } else {
      session.maxBound = Math.min(session.maxBound, guess);
    }

    const dir = guess < target ? '📈 *C’est PLUS !*' : '📉 *C’est MOINS !*';
    const hot = diffRatio <= 0.12 ? ' 🔥 *(Tu brûles !)*' : '';
    const rangeTxt =
      session.minBound > 0 && Number.isFinite(session.maxBound)
        ? `\n🎯 Fourchette : entre *${session.minBound.toLocaleString('fr-FR')}* et *${session.maxBound.toLocaleString('fr-FR')} FCFA*`
        : '';

    await this.gm.sendMessage(
      session.groupJid,
      `${dir}${hot} _(${mentionTag(playerJid)} : ${guess.toLocaleString('fr-FR')} FCFA)_${rangeTxt}`,
      [playerJid]
    );
    return true;
  }

  // =========================================================================
  // 23. QUESTIONS POUR UN CHAMPION (!qpc) — 4 MANCHES & ÉLIMINATIONS
  // =========================================================================
  async startQpc(groupJid, groupName, hostJid, hostName) {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'qpc'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const cleanHost = cleanJid(hostJid);
    const session = {
      type: 'qpc',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 2,
      participants: [{ jid: cleanHost, name: hostName }],
      stageIndex: 0, // 0..3 (4 manches)
      questionInStage: 0,
      stageQuestions: [],
      stageScores: new Map(),
      activeQuestion: null,
      eliminatedThisQuestion: new Set(),
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.gm.openMultiplayerLobby(
      session,
      `🏆 *QUESTIONS POUR UN CHAMPION — INSCRIPTIONS !* _(min 2 joueurs, 4 manches éliminatoires)_`,
      cleanHost
    );
  }

  async launchQpc(session) {
    session.survivors = session.participants.map((p) => ({ jid: cleanJid(p.jid), name: p.name }));
    session.stageIndex = 0;
    await this.startQpcStage(session);
  }

  async startQpcStage(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const STAGES = [
      { name: '🟢 MANCHE 1 — ÉCHAUFFEMENT (Facile)', difficulty: 'facile', count: 2 },
      { name: '🟡 MANCHE 2 — QUATRE À LA SUITE (Normal)', difficulty: 'normal', count: 2 },
      { name: '🟠 MANCHE 3 — DEMI-FINALE (Difficile)', difficulty: 'difficile', count: 2 },
      { name: '🔴 MANCHE 4 — FACE-À-FACE FINAL (Difficile)', difficulty: 'difficile', count: 3 },
    ];

    if (session.survivors.length <= 1 || session.stageIndex >= STAGES.length) {
      await this.concludeQpc(session);
      return;
    }

    const stage = STAGES[session.stageIndex];
    const recent = this.gm.getRecentIds(session.groupJid);
    const fetched = await fetchQuizQuestions({
      count: stage.count,
      difficulty: stage.difficulty,
      excludeIds: recent,
    });
    const questions = Array.isArray(fetched) ? fetched : fetched?.questions || [];
    for (const q of questions) this.gm.rememberQuestionId(session.groupJid, q.id);

    session.currentStage = stage;
    session.stageQuestions = questions;
    session.questionInStage = 0;
    session.stageScores = new Map(session.survivors.map((s) => [s.jid, 0]));

    await this.gm.sendMessage(
      session.groupJid,
      `🏆 *${stage.name}*\n` +
        `👥 En lice (${session.survivors.length}) : ${session.survivors.map((s) => mentionTag(s.jid)).join(', ')}\n` +
        (session.survivors.length > 2
          ? `⚠️ _Le joueur avec le moins de points à la fin de cette manche sera ÉLIMINÉ !_ 💀`
          : `🔥 _Dernier duel pour le titre de Grand Champion !_`),
      session.survivors.map((s) => s.jid)
    );

    await this.sendQpcQuestion(session);
  }

  async sendQpcQuestion(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const q = session.stageQuestions[session.questionInStage];
    if (!q) {
      await this.endQpcStage(session);
      return;
    }

    session.activeQuestion = q;
    session.eliminatedThisQuestion = new Set();
    session.roundActive = true;

    const opts = q.options
      ? '\n\n' + q.options.map((o, idx) => `*${OPTION_LETTERS[idx]}.* ${o}`).join('\n')
      : '';

    await this.gm.sendMessage(
      session.groupJid,
      `❓ *${session.currentStage.name} — Question ${session.questionInStage + 1}/${session.stageQuestions.length}*\n\n` +
        `*${q.question}*${opts}\n\n` +
        `⚡ _Seuls les qualifiés en lice peuvent répondre ! (⏳ 45s)_`
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive) return;
      session.roundActive = false;
      const ans = q.options ? `${OPTION_LETTERS[q.correctIndex]}. ${q.options[q.correctIndex]}` : q.answers?.[0];
      await this.gm.sendMessage(session.groupJid, `⏰ Temps écoulé ! Réponse : *${ans}*`);
      session.questionInStage += 1;
      await this.sendQpcQuestion(session);
    }, 45 * 1000);
  }

  async handleQpcMessage(session, playerJid, playerName, text, messageKey) {
    const q = session.activeQuestion;
    if (!q || !session.roundActive) return false;

    const clean = cleanJid(playerJid);
    const survivor = session.survivors.find((s) => s.jid === clean);
    if (!survivor) return false;
    if (session.eliminatedThisQuestion.has(clean)) return false;

    const norm = normalizeText(text);
    const correctLetter = q.options ? OPTION_LETTERS[q.correctIndex] : null;
    const correctText = q.options ? q.options[q.correctIndex] : q.answers?.[0];
    const letterMatch = norm.match(/^(?:(?:reponse|option|choix|la|le|c est|je dis)\s+)?([abcd])$/);
    const pickedLetter = letterMatch ? letterMatch[1] : null;

    const isAttempt =
      Boolean(pickedLetter) || isAnswerMatch(text, [...(q.options || []), ...(q.answers || [])]);
    if (!isAttempt) return false;

    let isCorrect = false;
    if (correctLetter && pickedLetter === correctLetter.toLowerCase()) {
      isCorrect = true;
    } else {
      const accepted = [...(q.answers || [])];
      if (correctText) accepted.push(correctText);
      isCorrect = isAnswerMatch(text, accepted);
    }

    if (!isCorrect) {
      session.eliminatedThisQuestion.add(clean);
      await this.gm.reactMessage(session.groupJid, messageKey, '❌');
      return false;
    }

    session.roundActive = false;
    this.gm.clearTimers(session);
    await this.gm.reactMessage(session.groupJid, messageKey, '✅');

    session.stageScores.set(clean, (session.stageScores.get(clean) || 0) + 1);
    const prev = session.scores.get(clean) || { name: playerName || survivor.name, points: 0, correct: 0 };
    prev.points += 1;
    prev.correct += 1;
    session.scores.set(clean, prev);

    await this.gm.sendMessage(
      session.groupJid,
      `✅ *Point pour ${mentionTag(clean)} !* (Manche : *${session.stageScores.get(clean)} pt*)`,
      [clean]
    );

    session.questionInStage += 1;
    session.nextRoundTimer = setTimeout(() => this.sendQpcQuestion(session), 1800);
    return true;
  }

  async endQpcStage(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;

    // Élimine le joueur le plus bas s'il reste plus de 2 joueurs (ou à la fin de la Manche 4 désigne le champion)
    const ranked = [...session.survivors].sort((a, b) => {
      const sa = session.stageScores.get(a.jid) || 0;
      const sb = session.stageScores.get(b.jid) || 0;
      if (sb !== sa) return sb - sa;
      const ta = session.scores.get(a.jid)?.points || 0;
      const tb = session.scores.get(b.jid)?.points || 0;
      return tb - ta;
    });

    if (session.stageIndex < 3 && ranked.length > 2) {
      const eliminated = ranked.pop();
      session.survivors = ranked;
      await this.gm.sendMessage(
        session.groupJid,
        `💀 *FIN DE MANCHE — ÉLIMINATION !*\n` +
          `${mentionTag(eliminated.jid)} quitte la compétition !\n` +
          `✅ Qualifiés pour la suite : ${ranked.map((r) => mentionTag(r.jid)).join(', ')}`,
        [eliminated.jid, ...ranked.map((r) => r.jid)]
      );
    } else {
      session.survivors = ranked;
    }

    session.stageIndex += 1;
    if (session.stageIndex >= 4 || session.survivors.length <= 1) {
      await this.concludeQpc(session);
      return;
    }

    session.nextRoundTimer = setTimeout(() => this.startQpcStage(session), 2200);
  }

  async concludeQpc(session) {
    this.gm.clearTimers(session);
    this.gm.sessions.delete(session.groupJid);

    const ranked = [...(session.survivors || [])].sort(
      (a, b) => (session.scores.get(b.jid)?.points || 0) - (session.scores.get(a.jid)?.points || 0)
    );
    const champion = ranked[0];
    if (!champion) {
      await this.gm.sendMessage(session.groupJid, `🏆 Fin de Questions pour un Champion !`);
      return;
    }

    await scoreRepository.recordCorrectAnswer({
      groupJid: session.groupJid,
      groupName: session.groupName,
      playerJid: champion.jid,
      playerName: champion.name,
      gameType: 'qpc',
      points: 3,
    });

    await this.gm.sendMessage(
      session.groupJid,
      `🏆🎉 *GRAND CHAMPION — QUESTIONS POUR UN CHAMPION !*\n\n` +
        `👑 Bravo à ${mentionTag(champion.jid)} qui survit aux 4 manches et remporte *+3 pts* (*+9 XP*) ! 🔥`,
      [champion.jid]
    );
    this.gm.sendMoodSticker(session.groupJid, 'bravo', { force: true });
  }

  // =========================================================================
  // 24. MOTUS EXPRESS (!motus) — 5 À 7 LETTRES, 6 ESSAIS, 🟩🟨⬛
  // =========================================================================
  async startMotus(groupJid, groupName) {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'motus'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const [chosen] = this.gm.pickFreshItems(groupJid, MOTUS_WORDS, 1, (w) => `motus-${w.word}`);

    const session = {
      type: 'motus',
      status: 'waiting_ready',
      groupJid,
      groupName,
      targetWord: chosen.word,
      themeHint: chosen.hint,
      maxAttempts: 6,
      attempts: [], // { word, grid, playerName }
      revealedLetters: chosen.word.split('').map((ch, idx) => (idx === 0 ? ch : '_')),
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.gm.enterReadyLobby(
      session,
      `🟩 *MOTUS EXPRESS PRÉPARÉ !*\n` +
        `🔤 Longueur : *${chosen.word.length} lettres* | 🎯 Essais : *6*`
    );
  }

  async sendMotusStart(session) {
    session.roundActive = true;
    this.gm.resetInactivityTimer(session, 300);

    await this.gm.sendMessage(
      session.groupJid,
      `🟩 *MOTUS EXPRESS — C’EST PARTI !*\n` +
        `💡 Indice : _${session.themeHint}_\n\n` +
        `🔤 Mot (*${session.targetWord.length} lettres*) : \`${session.revealedLetters.join(' ')}\`\n\n` +
        `👉 Proposez un mot de *${session.targetWord.length} lettres* commençant ou non par *${session.targetWord[0]}* !\n` +
        `🟩 Bien placée • 🟨 Mal placée • ⬛ Absente _(6 essais)_`
    );
  }

  async handleMotusGuess(session, playerJid, playerName, text, messageKey) {
    if (!session.roundActive) return false;
    const clean = normalizeText(text).toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z]+$/.test(clean)) return false;
    if (clean.length !== session.targetWord.length) return false;

    this.gm.resetInactivityTimer(session, 300);
    const grid = evaluateMotusGuess(session.targetWord, clean);
    for (let i = 0; i < clean.length; i++) {
      if (clean[i] === session.targetWord[i]) {
        session.revealedLetters[i] = session.targetWord[i];
      }
    }
    session.attempts.push({ word: clean, grid, playerName });

    if (clean === session.targetWord) {
      session.roundActive = false;
      this.gm.clearTimers(session);
      await this.gm.reactMessage(session.groupJid, messageKey, '✅');

      const pts = 2;
      session.scores.set(playerJid, { name: playerName, points: pts, correct: 1 });
      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid,
        playerName,
        gameType: 'motus',
        points: pts,
      });

      const historyBlock = session.attempts
        .map((a) => `${a.grid}  \`${a.word}\``)
        .join('\n');

      await this.gm.sendMessage(
        session.groupJid,
        `🟩🎉 *MOTUS TROUVÉ PAR ${mentionTag(playerJid)} !* (*+${pts} pts*)\n\n` +
          `${historyBlock}\n\n` +
          `💡 Mot : *${session.targetWord}* (${session.attempts.length}/${session.maxAttempts} essais)`,
        [playerJid]
      );
      await this.gm.finishGame(session.groupJid);
      return true;
    }

    await this.gm.reactMessage(session.groupJid, messageKey, '🟨');
    if (session.attempts.length >= session.maxAttempts) {
      session.roundActive = false;
      this.gm.clearTimers(session);
      const historyBlock = session.attempts
        .map((a) => `${a.grid}  \`${a.word}\``)
        .join('\n');
      await this.gm.sendMessage(
        session.groupJid,
        `💀 *FIN DU MOTUS (6/6 essais utilisés) !*\n\n${historyBlock}\n\n💡 Le mot caché était : *${session.targetWord}* !`
      );
      await this.gm.finishGame(session.groupJid);
      return true;
    }

    const historyBlock = session.attempts
      .map((a) => `${a.grid}  \`${a.word}\``)
      .join('\n');

    await this.gm.sendMessage(
      session.groupJid,
      `🟩 *MOTUS (${session.attempts.length}/${session.maxAttempts})*\n\n` +
        `${historyBlock}\n\n` +
        `🔤 Lettres trouvées : \`${session.revealedLetters.join(' ')}\` _(${session.targetWord.length} lettres)_`
    );
    return true;
  }

  // =========================================================================
  // 25. DUEL DE BLUFF — VRAI OU FAUX (!bluff, min 3 joueurs, affirmation en MP)
  // =========================================================================
  async startBluff(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'bluff'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const cleanHost = cleanJid(hostJid);
    const cleanDm = cleanJid(hostAltJid || hostJid);
    const session = {
      type: 'bluff',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 3,
      participants: [{ jid: cleanHost, dmJid: cleanDm, name: hostName }],
      speakerIndex: 0,
      phase: 'lobby', // 'waiting_dm' | 'voting'
      currentStatement: null, // { speaker, isTrue, statement }
      votes: new Map(), // voterJid -> boolean (true=vrai, false=faux)
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.gm.openMultiplayerLobby(
      session,
      `🎭 *DUEL DE BLUFF (VRAI OU FAUX) — INSCRIPTIONS !* _(min 3 joueurs)_`,
      cleanHost
    );
  }

  async launchBluff(session) {
    session.participants = shuffle(session.participants);
    session.speakerIndex = 0;
    await this.promptNextBluffSpeaker(session);
  }

  async promptNextBluffSpeaker(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.speakerIndex >= session.participants.length) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    const speaker = session.participants[session.speakerIndex];
    session.phase = 'waiting_dm';
    session.currentStatement = null;
    session.votes = new Map();
    session.roundActive = true;

    await this.gm.sendMessage(
      session.groupJid,
      `🎭 *DUEL DE BLUFF — Manche ${session.speakerIndex + 1}/${session.participants.length}*\n\n` +
        `🎙️ C'est au tour de ${mentionTag(speaker.jid)} !\n` +
        `📩 _Je viens de lui envoyer un message privé pour qu'il/elle prépare son affirmation secrète (VRAIE ou FAUSSE)…_ (⏳ 75s)`,
      [speaker.jid]
    );

    const bluffThemePool = BLUFF_THEMES.map((text, idx) => ({ id: `blt-${idx}`, text }));
    const [bluffIdea] = this.gm.pickFreshItems(session.groupJid, bluffThemePool, 1, (t) => t.id);
    const ideaLine = bluffIdea?.text ? `\n💡 *Piste d’inspiration du tour :* _${bluffIdea.text}_\n` : '';

    await this.sendDM(
      speaker,
      `🎭 *DUEL DE BLUFF (${session.groupName}) — À TOI !*\n\n` +
        `Envoie-moi ici une affirmation sur toi en commençant par *\`vrai\`* ou *\`faux\`* :${ideaLine}\n` +
        `• Exemple : \`vrai ...\` ou \`faux ...\`\n` +
        `😈 _Si tu pièges la majorité du groupe, tu gagnes *+2 pts* !_ (⏳ 75s)`
    );

    session.roundTimer = setTimeout(async () => {
      if (session.phase !== 'waiting_dm') return;
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ ${mentionTag(speaker.jid)} n'a pas envoyé son affirmation à temps — on passe au suivant !`,
        [speaker.jid]
      );
      session.speakerIndex += 1;
      await this.promptNextBluffSpeaker(session);
    }, 75 * 1000);
  }

  async handlePrivateMessage(session, senderJid, senderAltJid, text) {
    if (session.type === '2verites') {
      return this.handleTwoTruthsDM(session, senderJid, senderAltJid, text);
    }
    if (session.type !== 'bluff' || session.phase !== 'waiting_dm') return false;
    const speaker = session.participants[session.speakerIndex];
    if (!speaker) return false;

    const matched = matchWerewolfPlayer([speaker], senderJid, senderAltJid);
    if (!matched) return false;

    const trimmed = text.trim();
    const m = trimmed.match(/^(vrai|vraie|true|faux|fausse|false)[\s,:\-]+(.{6,280})$/i);
    if (!m) {
      await this.sendDM(
        speaker,
        `⚠️ Commence ton message par *\`vrai\`* ou *\`faux\`* suivi de ton affirmation !\nExemple : \`faux J'ai déjà rencontré Samuel Eto'o au restaurant\``
      );
      return true;
    }

    const isTrue = /^(vrai|vraie|true)$/i.test(m[1]);
    const statement = m[2].trim();

    this.gm.clearTimers(session);
    session.currentStatement = { speaker, isTrue, statement };
    session.phase = 'voting';
    session.votes = new Map();

    await this.sendDM(
      speaker,
      `✅ Affirmation enregistrée (${isTrue ? 'VRAI' : 'FAUX'}) ! Retourne dans le groupe regarder leurs votes 😈`
    );

    await this.gm.sendMessage(
      session.groupJid,
      `🎭 *AFFIRMATION DE ${mentionTag(speaker.jid)} :*\n\n` +
        `💬 _« ${statement} »_\n\n` +
        `⚖️ Alors le groupe : *\`vrai\`* ou *\`faux\`* ? Votez maintenant ! (⏳ 45s)`,
      [speaker.jid]
    );

    session.roundTimer = setTimeout(() => {
      this.resolveBluffVotes(session);
    }, 45 * 1000);
    return true;
  }

  async handleBluffGroupVote(session, playerJid, playerName, text, messageKey) {
    if (session.phase !== 'voting' || !session.currentStatement) return false;
    const clean = cleanJid(playerJid);
    const speaker = session.currentStatement.speaker;
    if (clean === speaker.jid) return false;

    const norm = normalizeText(text);
    let vote = null;
    if (['vrai', 'vraie', 'true', ' c est vrai', 'c est vrai'].includes(norm)) vote = true;
    else if (['faux', 'fausse', 'false', 'bluff', 'mensonge', 'c est faux'].includes(norm)) vote = false;
    if (vote === null) return false;

    session.votes.set(clean, { vote, name: playerName });
    await this.gm.reactMessage(session.groupJid, messageKey, '🗳️');

    const expectedVoters = session.participants.filter((p) => p.jid !== speaker.jid).length;
    if (expectedVoters > 0 && session.votes.size >= expectedVoters) {
      const allParticipantsVoted = session.participants
        .filter((p) => p.jid !== speaker.jid)
        .every((p) => session.votes.has(p.jid));
      if (allParticipantsVoted) {
        await this.resolveBluffVotes(session);
      }
    }
    return true;
  }

  async resolveBluffVotes(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'voting') return;
    this.gm.clearTimers(session);
    session.phase = 'revealing';

    const { speaker, isTrue, statement } = session.currentStatement;
    const winners = [];
    let fooledCount = 0;

    for (const [voterJid, entry] of session.votes.entries()) {
      if (entry.vote === isTrue) {
        winners.push({ jid: voterJid, name: entry.name });
      } else {
        fooledCount += 1;
      }
    }

    for (const w of winners) {
      const prev = session.scores.get(w.jid) || { name: w.name, points: 0, correct: 0 };
      prev.points += 1;
      prev.correct += 1;
      session.scores.set(w.jid, prev);
      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: w.jid,
        playerName: w.name,
        gameType: 'bluff',
        points: 1,
      });
    }

    const totalVotes = session.votes.size;
    const blufferWon = totalVotes > 0 && fooledCount >= Math.ceil(totalVotes / 2);
    if (blufferWon) {
      const prev = session.scores.get(speaker.jid) || { name: speaker.name, points: 0, correct: 0 };
      prev.points += 2;
      prev.correct += 1;
      session.scores.set(speaker.jid, prev);
      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: speaker.jid,
        playerName: speaker.name,
        gameType: 'bluff',
        points: 2,
      });
    }

    const verdictLabel = isTrue ? '✅ *C’ÉTAIT VRAI !*' : '😈 *C’ÉTAIT FAUX (PUR BLUFF) !*';
    const winnersLine =
      winners.length > 0
        ? `🕵️ Bons détectives (*+1 pt*) : ${winners.map((w) => mentionTag(w.jid)).join(', ')}`
        : `😱 *Personne n'a deviné juste !*`;
    const blufferLine = blufferWon
      ? `🎭 *Maître du Bluff !* ${mentionTag(speaker.jid)} a piégé ${fooledCount}/${totalVotes} votant(s) → *+2 pts* !`
      : `👀 Le groupe n'est pas tombé dans le panneau (${fooledCount}/${totalVotes} piégé(s)).`;

    await this.gm.sendMessage(
      session.groupJid,
      `🎭 *VERDICT DU BLUFF !*\n` +
        `💬 _« ${statement} »_\n\n` +
        `${verdictLabel}\n` +
        `${winnersLine}\n` +
        `${blufferLine}`,
      [speaker.jid, ...winners.map((w) => w.jid)]
    );

    session.speakerIndex += 1;
    session.nextRoundTimer = setTimeout(() => this.promptNextBluffSpeaker(session), 2500);
  }

  // =========================================================================
  // 26. MOTS INTERDITS (!motsinterdits)
  // =========================================================================
  // 26. MOTS INTERDITS (!motsinterdits [nb]) — MOT SECRET EN MP À L'ORATEUR
  // =========================================================================
  async startTaboo(groupJid, groupName, hostJid = '', hostName = 'Hôte', hostAltJid = '', countArg = '') {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'motsinterdits'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const requestedCount = Number.parseInt(countArg, 10);
    const totalRounds = Number.isFinite(requestedCount) && requestedCount >= 1
      ? Math.min(30, requestedCount)
      : 5;
    const items = this.gm.pickFreshItems(groupJid, TABOO_WORDS, totalRounds, (x) => x.id);
    const cleanHost = String(hostJid || '').replace(/:\d+@/, '@');
    const dmHost = String(hostAltJid || cleanHost || '').replace(/:\d+@/, '@');
    const participants = cleanHost ? [{ jid: cleanHost, dmJid: dmHost, name: hostName }] : [];

    const session = {
      type: 'motsinterdits',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 2,
      participants,
      turnIndex: 0,
      currentIndex: 0,
      items,
      item: items[0],
      describer: null,
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };
    await this.gm.enterReadyLobby(
      session,
      `🚫 *MOTS INTERDITS PRÉPARÉ !* (${items.length} manches)\n` +
        `Yuri envoie le *mot secret + les 3 mots interdits en MP* à l'orateur du tour, et le groupe doit deviner !\n\n` +
        `👥 *Inscrit (1/2 min) :* ${cleanHost ? mentionTag(cleanHost) : ''}\n` +
        `👉 Tapez *\`moi\`* pour rejoindre, puis *\`prêt\`* pour démarrer !`,
      cleanHost ? [cleanHost] : []
    );
  }

  async sendTabooRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.currentIndex >= session.items.length || session.participants.length < 2) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    const item = session.items[session.currentIndex];
    const describer = session.participants[session.turnIndex % session.participants.length];
    session.item = item;
    session.describer = describer;
    session.roundActive = true;

    const roundNum = session.currentIndex + 1;
    const total = session.items.length;

    // Envoi STRICTEMENT EN MP à l'orateur (JAMAIS dans le groupe !)
    const targetDm = describer.dmJid || describer.jid;
    await this.gm.sendMessage(
      targetDm,
      `🚫 *MOTS INTERDITS — C'EST TON TOUR !* (Manche ${roundNum}/${total})\n\n` +
        `🎯 *Mot secret à faire deviner :* *${item.word}*\n` +
        `📂 Catégorie : *${item.category}*\n` +
        `⛔ *Mots INTERDITS :* ${item.forbidden.map((w) => `*${w}*`).join(', ')}\n\n` +
        `👉 Retourne dans le groupe *${session.groupName}* et décris le mot sans jamais écrire le mot secret ni les mots interdits !`
    );

    // Annonce dans le groupe SANS révéler le mot ni les mots interdits
    await this.gm.sendMessage(
      session.groupJid,
      `🚫 *MOTS INTERDITS — Manche ${roundNum}/${total}*\n\n` +
        `🎙️ Orateur : ${mentionTag(describer.jid)} _(mot secret envoyé en MP ! 📩)_\n` +
        `📂 Catégorie : *${item.category}*\n\n` +
        `👉 ${mentionTag(describer.jid)}, donne tes indices ici ! Les autres, écrivez directement le mot pour deviner (*+2 pts* devineur, *+1 pt* orateur • ⏳ 60s) !`,
      [describer.jid]
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive) return;
      session.roundActive = false;
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ *Temps écoulé !* Le mot secret était : *${item.word}* (mots interdits : ${item.forbidden.join(', ')}).`
      );
      await this.advanceTabooRound(session);
    }, 60 * 1000);
  }

  async advanceTabooRound(session) {
    session.currentIndex += 1;
    session.turnIndex += 1;
    if (session.currentIndex >= session.items.length) {
      session.nextRoundTimer = setTimeout(() => this.gm.finishGame(session.groupJid), 1500);
    } else {
      session.nextRoundTimer = setTimeout(() => this.sendTabooRound(session), 2200);
    }
  }

  async handleTabooGuess(session, playerJid, playerName, text, messageKey) {
    if (!session.roundActive || !session.item || !session.describer) return false;
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    const norm = normalizeText(text);
    if (!norm) return false;

    const padded = ` ${norm} `;
    const secretNorm = normalizeText(session.item.word);

    // 1. Si c'est l'ORATEUR qui parle : vérifier qu'il ne dit ni le mot secret ni un mot interdit !
    if (clean === session.describer.jid) {
      const forbiddenList = [session.item.word, ...session.item.forbidden];
      const violated = forbiddenList.find((w) => {
        const fw = normalizeText(w);
        return fw && (padded.includes(` ${fw} `) || norm === fw);
      });
      if (violated) {
        session.roundActive = false;
        this.gm.clearTimers(session);
        await this.gm.reactMessage(session.groupJid, messageKey, '🚨');
        await this.gm.sendMessage(
          session.groupJid,
          `🚨 *FAUTE !* ${mentionTag(clean)} a prononcé le mot interdit *« ${violated} »* !\n` +
            `Le mot à deviner était : *${session.item.word}*. Manche perdue !`,
          [clean]
        );
        await this.advanceTabooRound(session);
        return true;
      }
      // Indice propre donné par l'orateur -> on laisse passer
      return false;
    }

    // 2. Si c'est un AUTRE joueur qui devine : accepte le mot directement (ou "trouvé <mot>")
    const stripped = norm.replace(/^(trouve|c est|le|la|l|un|une|des)\s+/i, '').trim();
    const matched =
      isAnswerMatch(stripped, [session.item.word]) ||
      isAnswerMatch(text, [session.item.word]) ||
      padded.includes(` ${secretNorm} `);
    if (!matched) return false;

    session.roundActive = false;
    this.gm.clearTimers(session);
    await this.gm.reactMessage(session.groupJid, messageKey, '✅');

    const prevGuesser = session.scores.get(clean) || { name: playerName, points: 0, correct: 0 };
    prevGuesser.points += 2;
    prevGuesser.correct += 1;
    session.scores.set(clean, prevGuesser);

    const descJid = session.describer.jid;
    const prevDesc = session.scores.get(descJid) || { name: session.describer.name, points: 0, correct: 0 };
    prevDesc.points += 1;
    prevDesc.correct += 1;
    session.scores.set(descJid, prevDesc);

    await Promise.all([
      scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: clean,
        playerName,
        gameType: 'motsinterdits',
        points: 2,
      }),
      scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: descJid,
        playerName: session.describer.name,
        gameType: 'motsinterdits',
        points: 1,
      }),
    ]);

    await this.gm.sendMessage(
      session.groupJid,
      `🚫✅ *TROUVÉ par ${mentionTag(clean)} !* Le mot secret était *${session.item.word}* !\n` +
        `🏆 *+2 pts* pour ${mentionTag(clean)} • *+1 pt* pour l'orateur ${mentionTag(descJid)} !`,
      [clean, descJid]
    );
    await this.advanceTabooRound(session);
    return true;
  }

  // =========================================================================
  // 27. EMOJI MYSTERE (!emojimystere [nb]) — MULTI-MANCHES + INDICES + SKIP
  // =========================================================================
  async startEmojiMystery(groupJid, groupName, countArg = 5) {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'emojimystere'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const count = Math.min(30, Math.max(1, Number.parseInt(countArg, 10) || 5));
    const items = this.gm.pickFreshItems(groupJid, EMOJI_MYSTERY_ITEMS, count, (x) => x.id);
    const session = {
      type: 'emojimystere',
      status: 'waiting_ready',
      groupJid,
      groupName,
      items,
      currentIndex: 0,
      item: items[0],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };
    await this.gm.enterReadyLobby(
      session,
      `🧩 *EMOJI MYSTÈRE PRÉPARÉ !*\n🔢 Manches : *${items.length}* | ⏱️ Temps : *45s / énigme*`
    );
  }

  async sendEmojiMysteryRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.currentIndex >= session.items.length) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    const item = session.items[session.currentIndex];
    session.item = item;
    session.roundActive = true;
    session.roundStartedAt = Date.now();
    session.hintUsed = false;

    const roundNum = session.currentIndex + 1;
    const total = session.items.length;

    await this.gm.sendMessage(
      session.groupJid,
      `🧩 *EMOJI MYSTÈRE — Manche ${roundNum}/${total}*\n\n` +
        `${item.emojis}\n\n` +
        `📂 Catégorie : *${item.category}*\n` +
        `⏳ Tu as *45 secondes* ! _(Tape \`${config.prefix}indice\` si tu bloques)_`
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive) return;
      session.roundActive = false;
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ *Temps écoulé !* C’était : *${item.answer}*`
      );
      await this.advanceEmojiMystery(session);
    }, 45 * 1000);
  }

  async advanceEmojiMystery(session) {
    session.currentIndex += 1;
    if (session.currentIndex >= session.items.length) {
      session.nextRoundTimer = setTimeout(() => this.gm.finishGame(session.groupJid), 1500);
    } else {
      session.nextRoundTimer = setTimeout(() => this.sendEmojiMysteryRound(session), 2200);
    }
  }

  async handleEmojiMysteryGuess(session, playerJid, playerName, text, messageKey) {
    if (!session.roundActive || !session.item) return false;
    const trimmed = String(text || '').trim();
    if (!trimmed) return false;

    if (!isAnswerMatch(trimmed, session.item.answers)) {
      if (trimmed.length <= 45) {
        await this.gm.reactMessage(session.groupJid, messageKey, '❌');
      }
      return false;
    }

    session.roundActive = false;
    this.gm.clearTimers(session);
    await this.gm.reactMessage(session.groupJid, messageKey, '✅');
    const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
    prev.points += 2;
    prev.correct += 1;
    session.scores.set(playerJid, prev);
    await scoreRepository.recordCorrectAnswer({
      groupJid: session.groupJid,
      groupName: session.groupName,
      playerJid,
      playerName,
      gameType: 'emojimystere',
      points: 2,
    });
    await this.gm.sendMessage(
      session.groupJid,
      `🧩✅ *Trouvé ${mentionTag(playerJid)} !* C’était *${session.item.answer}* (*+2 pts* — Total : ${prev.points} pts).`,
      [playerJid]
    );
    await this.advanceEmojiMystery(session);
    return true;
  }

  // =========================================================================
  // 28. CADAVRE EXQUIS (!cadavre)
  // =========================================================================
  async startCadavre(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'cadavre'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;
    const session = {
      type: 'cadavre',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 2,
      participants: [{ jid: cleanJid(hostJid), dmJid: cleanJid(hostAltJid || hostJid), name: hostName }],
      story: [],
      turnIndex: 0,
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };
    await this.gm.openMultiplayerLobby(
      session,
      `📖 *CADAVRE EXQUIS — INSCRIPTIONS !* _(min 2 joueurs)_`,
      cleanJid(hostJid)
    );
  }

  async launchCadavre(session) {
    session.participants = shuffle(session.participants);
    session.roundActive = true;
    await this.gm.sendMessage(
      session.groupJid,
      `📖 *CADAVRE EXQUIS LANCÉ !*\n\nPremier joueur : ${mentionTag(session.participants[0].jid)}\nÉcris une première phrase complète (1 seule phrase).`,
      [session.participants[0].jid]
    );
  }

  async handleCadavreMessage(session, playerJid, playerName, text, messageKey) {
    const clean = cleanJid(playerJid);
    const expected = session.participants[session.turnIndex]?.jid;
    if (clean !== expected) return false;
    const sentence = text.trim();
    if (sentence.length < 4 || sentence.length > 180) return false;
    session.story.push(sentence);
    await this.gm.reactMessage(session.groupJid, messageKey, '✍️');
    const prev = session.scores.get(clean) || { name: playerName, points: 0, correct: 0 };
    prev.points += 1;
    prev.correct += 1;
    session.scores.set(clean, prev);
    await scoreRepository.recordCorrectAnswer({
      groupJid: session.groupJid,
      groupName: session.groupName,
      playerJid: clean,
      playerName,
      gameType: 'cadavre',
      points: 1,
    });

    session.turnIndex += 1;
    if (session.turnIndex >= session.participants.length) {
      await this.gm.sendMessage(
        session.groupJid,
        `📖 *NOTRE HISTOIRE ABSTRAITE !*\n\n${session.story.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
      );
      await this.gm.finishGame(session.groupJid);
    } else {
      await this.gm.sendMessage(
        session.groupJid,
        `✍️ Suite par ${mentionTag(session.participants[session.turnIndex].jid)} : ajoute une phrase !`,
        [session.participants[session.turnIndex].jid]
      );
    }
    return true;
  }

  // =========================================================================
  // 29. MEMOIRE EXPRESS (!memoire [nb]) — MULTI-MANCHES + SUPPRESSION AUTO
  // =========================================================================
  async startMemory(groupJid, groupName, countArg = 5) {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'memoire'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const count = Math.min(30, Math.max(1, Number.parseInt(countArg, 10) || 5));
    const sequences = this.gm.pickFreshItems(groupJid, MEMORY_EMOJIS, count, (seq, i) => `mem:${i}:${seq.join('')}`);
    const items = sequences.map((sequence, idx) => ({ id: `memory-${idx + 1}`, sequence }));
    const session = {
      type: 'memoire',
      status: 'waiting_ready',
      groupJid,
      groupName,
      items,
      currentIndex: 0,
      sequence: items[0].sequence,
      sequenceMessageKey: null,
      collectingAnswer: false,
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };
    await this.gm.enterReadyLobby(
      session,
      `🧠 *MÉMOIRE EXPRESS PRÉPARÉE !*\n🔢 Manches : *${items.length}* | 👀 12s pour mémoriser (puis suppression auto) • ⏳ 45s pour répondre`
    );
  }

  async sendMemoryRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.currentIndex >= session.items.length) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    const current = session.items[session.currentIndex];
    session.sequence = current.sequence;
    session.roundActive = true;
    session.collectingAnswer = false;

    const roundNum = session.currentIndex + 1;
    const total = session.items.length;

    const seqMsg = await this.gm.sendMessage(
      session.groupJid,
      `🧠 *MÉMOIRE EXPRESS — Manche ${roundNum}/${total}*\n\nRetenez dans l’ordre :\n${session.sequence.join('  ')}\n\n⏳ Vous avez *12 secondes* avant suppression !`
    );
    session.sequenceMessageKey = seqMsg?.key || null;

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive) return;
      if (session.sequenceMessageKey) {
        await this.gm.deleteMessage(session.groupJid, session.sequenceMessageKey).catch(() => {});
        session.sequenceMessageKey = null;
      }
      await this.gm.sendMessage(
        session.groupJid,
        `🧠 *Manche ${roundNum}/${total} — La suite a été supprimée !*\nEnvoyez-la exactement dans l’ordre en utilisant uniquement les emojis ! (⏳ 45s)`
      );
      session.collectingAnswer = true;
      session.roundTimer = setTimeout(async () => {
        if (!session.roundActive) return;
        session.roundActive = false;
        session.collectingAnswer = false;
        await this.gm.sendMessage(
          session.groupJid,
          `⏰ Personne n’a reproduit la suite ! C’était : ${session.sequence.join('  ')}`
        );
        await this.advanceMemoryRound(session);
      }, 45 * 1000);
    }, 12 * 1000);
  }

  async advanceMemoryRound(session) {
    session.currentIndex += 1;
    if (session.currentIndex >= session.items.length) {
      session.nextRoundTimer = setTimeout(() => this.gm.finishGame(session.groupJid), 1500);
    } else {
      session.nextRoundTimer = setTimeout(() => this.sendMemoryRound(session), 2500);
    }
  }

  async handleMemoryGuess(session, playerJid, playerName, text, messageKey) {
    if (!session.collectingAnswer || !session.roundActive) return false;
    const compact = text.replace(/\s+/g, '');
    if (compact !== session.sequence.join('')) return false;
    session.roundActive = false;
    session.collectingAnswer = false;
    this.gm.clearTimers(session);
    await this.gm.reactMessage(session.groupJid, messageKey, '✅');
    const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
    prev.points += 2;
    prev.correct += 1;
    session.scores.set(playerJid, prev);
    await scoreRepository.recordCorrectAnswer({
      groupJid: session.groupJid,
      groupName: session.groupName,
      playerJid,
      playerName,
      gameType: 'memoire',
      points: 2,
    });
    await this.gm.sendMessage(
      session.groupJid,
      `🧠🏆 *Mémoire parfaite ${mentionTag(playerJid)} !* (*+2 pts* — Total : ${prev.points} pts)`,
      [playerJid]
    );
    await this.advanceMemoryRound(session);
    return true;
  }

  // =========================================================================
  // 30. DEUX VERITES, UN MENSONGE (!2verites) — JOUEURS EN MP + VOTE GROUPE
  // =========================================================================
  async startTwoTruths(groupJid, groupName, hostJid = '', hostName = 'Hôte', hostAltJid = '') {
    if (!(await this.gm.ensureGameAllowed(groupJid, '2verites'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const cleanHost = cleanJid(hostJid);
    const dmHost = cleanJid(hostAltJid || cleanHost);
    const participants = cleanHost ? [{ jid: cleanHost, dmJid: dmHost, name: hostName }] : [];

    const session = {
      type: '2verites',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 2,
      participants,
      speakerIndex: 0,
      phase: 'waiting_dm',
      pendingStatements: null,
      currentRound: null,
      votes: new Map(),
      items: [],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };
    await this.gm.enterReadyLobby(
      session,
      `🎭 *2 VÉRITÉS, 1 MENSONGE PRÉPARÉ !* _(min 2 joueurs)_\n` +
        `À tour de rôle, chaque joueur envoie ses *2 vérités + 1 mensonge en MP* à Yuri, et les autres devinent le mensonge !\n\n` +
        `👥 *Inscrit (1/2 min) :* ${cleanHost ? mentionTag(cleanHost) : ''}\n` +
        `👉 Tapez *\`moi\`* pour rejoindre, puis *\`prêt\`* pour démarrer !`,
      cleanHost ? [cleanHost] : []
    );
  }

  async sendTwoTruthsRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.speakerIndex >= session.participants.length || session.participants.length < 2) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    const speaker = session.participants[session.speakerIndex];
    session.phase = 'waiting_dm';
    session.pendingStatements = null;
    session.currentRound = null;
    session.votes = new Map();
    session.roundActive = true;

    const roundNum = session.speakerIndex + 1;
    const total = session.participants.length;

    await this.gm.sendMessage(
      session.groupJid,
      `🎭 *2 VÉRITÉS, 1 MENSONGE — Manche ${roundNum}/${total}*\n\n` +
        `🎙️ C'est au tour de ${mentionTag(speaker.jid)} !\n` +
        `📩 Envoie tes *2 vérités et 1 mensonge* en *MP* à Yuri (⏳ 90s).`,
      [speaker.jid]
    );

    await this.sendDM(
      speaker,
      `🎭 *2 VÉRITÉS, 1 MENSONGE (${session.groupName}) — À TOI !* (Manche ${roundNum}/${total})\n\n` +
        `Envoie-moi ici tes *3 phrases* dans UN seul message (1 par ligne, ou séparées par \`|\`), en mettant *M:* devant ton *MENSONGE* !\n\n` +
        `Exemple :\n` +
        `J'ai déjà mangé du crocodile\n` +
        `Je sais nager\n` +
        `M: J'ai déjà rencontré Beyoncé\n\n` +
        `⏳ _Tu as 90 secondes ! (Sinon tu peux aussi envoyer 3 lignes puis répondre 1, 2 ou 3)_`
    );

    session.roundTimer = setTimeout(async () => {
      if (session.phase !== 'waiting_dm') return;
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ ${mentionTag(speaker.jid)} n'a pas envoyé ses 3 phrases à temps — on passe au suivant !`,
        [speaker.jid]
      );
      session.speakerIndex += 1;
      await this.sendTwoTruthsRound(session);
    }, 90 * 1000);
  }

  async handleTwoTruthsDM(session, senderJid, senderAltJid, text) {
    if (session.phase !== 'waiting_dm') return false;
    const speaker = session.participants[session.speakerIndex];
    if (!speaker) return false;

    const matched = matchWerewolfPlayer([speaker], senderJid, senderAltJid);
    if (!matched) return false;

    const trimmed = String(text || '').trim();
    if (!trimmed) return false;

    // Cas B : le joueur avait déjà envoyé 3 phrases sans marqueur M:, et indique maintenant 1 / 2 / 3
    if (session.pendingStatements && /^[123]$/.test(trimmed)) {
      const lieIdx = Number(trimmed) - 1;
      await this.launchTwoTruthsVoting(session, speaker, session.pendingStatements, lieIdx);
      return true;
    }

    // Découpe en 3 phrases (par saut de ligne ou par |)
    const rawLines = (trimmed.includes('\n') ? trimmed.split(/\r?\n/) : trimmed.split('|'))
      .map((l) => l.trim().replace(/^[\d]+[.)\-\s]+/, '').trim())
      .filter((l) => l.length >= 2);

    if (rawLines.length !== 3) {
      await this.sendDM(
        speaker,
        `⚠️ Envoie exactement *3 phrases* (une par ligne ou séparées par \`|\`), en mettant *M:* devant ton mensonge !\n\n` +
          `Exemple :\nJ'adore le poulet DG\nJ'ai déjà voyagé en avion\nM: Je parle 6 langues`
      );
      return true;
    }

    const lieMarkerRe = /^(?:m\s*[:\-]|mensonge\s*[:\-]|faux\s*[:\-]|\(m\)|\(mensonge\)|\*)\s*/i;
    const lieEndMarkerRe = /\s*(?:\(m\)|\(mensonge\)|\(faux\))$/i;
    let lieIdx = -1;
    const cleaned = rawLines.map((line, i) => {
      if (lieMarkerRe.test(line) || lieEndMarkerRe.test(line)) {
        lieIdx = i;
        return line.replace(lieMarkerRe, '').replace(lieEndMarkerRe, '').trim();
      }
      return line;
    });

    if (lieIdx === -1) {
      session.pendingStatements = cleaned;
      await this.sendDM(
        speaker,
        `👍 Bien reçu tes 3 phrases !\n` +
          cleaned.map((s, i) => `*${i + 1}.* ${s}`).join('\n') +
          `\n\n👉 Réponds juste *1*, *2* ou *3* pour me dire laquelle est ton *MENSONGE* !`
      );
      return true;
    }

    await this.launchTwoTruthsVoting(session, speaker, cleaned, lieIdx);
    return true;
  }

  async launchTwoTruthsVoting(session, speaker, statements, lieIdx) {
    this.gm.clearTimers(session);
    session.pendingStatements = null;

    // Mélange les 3 phrases pour que le mensonge ne soit pas toujours en #3
    const tagged = statements.map((text, idx) => ({ text, isLie: idx === lieIdx }));
    const shuffled = shuffle(tagged);
    const shuffledLieIndex = shuffled.findIndex((x) => x.isLie);

    session.currentRound = {
      speaker,
      statements: shuffled.map((x) => x.text),
      lieIndex: shuffledLieIndex,
    };
    session.phase = 'voting';
    session.votes = new Map();

    await this.sendDM(
      speaker,
      `✅ C'est noté ! Tes 3 phrases ont été mélangées et publiées dans *${session.groupName}*. Voyons qui tu vas piéger 😈`
    );

    const roundNum = session.speakerIndex + 1;
    const total = session.participants.length;

    await this.gm.sendMessage(
      session.groupJid,
      `🎭 *2 VÉRITÉS, 1 MENSONGE — ${mentionTag(speaker.jid)}* (Manche ${roundNum}/${total})\n\n` +
        session.currentRound.statements.map((s, i) => `*${i + 1}.* ${s}`).join('\n') +
        `\n\n👉 Les autres joueurs, votez *1*, *2* ou *3* pour trouver le *MENSONGE* ! (⏳ 45s)`,
      [speaker.jid]
    );

    session.roundTimer = setTimeout(() => {
      this.resolveTwoTruthsRound(session);
    }, 45 * 1000);
  }

  async handleTwoTruthsGuess(session, playerJid, playerName, text, messageKey) {
    if (session.phase !== 'voting' || !session.currentRound) return false;
    const clean = cleanJid(playerJid);
    if (clean === session.currentRound.speaker.jid) return false;

    const match = text.trim().match(/^([123])$/);
    if (!match) return false;

    session.votes.set(clean, { name: playerName, choice: Number(match[1]) - 1 });
    await this.gm.reactMessage(session.groupJid, messageKey, '🗳️');

    const expectedVoters = Math.max(1, session.participants.length - 1);
    if (session.votes.size >= expectedVoters) {
      this.gm.clearTimers(session);
      await this.resolveTwoTruthsRound(session);
    }
    return true;
  }

  async resolveTwoTruthsRound(session) {
    if (session.phase !== 'voting' || !session.currentRound) return;
    this.gm.clearTimers(session);
    session.phase = 'resolving';

    const { speaker, statements, lieIndex } = session.currentRound;
    const winners = [];
    const fooled = [];

    for (const [voterJid, entry] of session.votes.entries()) {
      if (entry.choice === lieIndex) {
        winners.push({ jid: voterJid, name: entry.name });
      } else {
        fooled.push({ jid: voterJid, name: entry.name });
      }
    }

    for (const w of winners) {
      const prev = session.scores.get(w.jid) || { name: w.name, points: 0, correct: 0 };
      prev.points += 2;
      prev.correct += 1;
      session.scores.set(w.jid, prev);
      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: w.jid,
        playerName: w.name,
        gameType: '2verites',
        points: 2,
      });
    }

    const speakerPts = fooled.length > 0 ? fooled.length : 0;
    if (speakerPts > 0) {
      const prevS = session.scores.get(speaker.jid) || { name: speaker.name, points: 0, correct: 0 };
      prevS.points += speakerPts;
      prevS.correct += 1;
      session.scores.set(speaker.jid, prevS);
      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: speaker.jid,
        playerName: speaker.name,
        gameType: '2verites',
        points: speakerPts,
      });
    }

    const winnerTags = winners.length > 0
      ? winners.map((w) => mentionTag(w.jid)).join(', ')
      : '_Personne n’a trouvé !_';
    const speakerLine = speakerPts > 0
      ? `😈 ${mentionTag(speaker.jid)} a piégé *${fooled.length}* joueur${fooled.length > 1 ? 's' : ''} (*+${speakerPts} pt${speakerPts > 1 ? 's' : ''}*) !`
      : `😂 ${mentionTag(speaker.jid)} n'a piégé personne !`;

    const mentions = [speaker.jid, ...winners.map((w) => w.jid), ...fooled.map((f) => f.jid)];
    await this.gm.sendMessage(
      session.groupJid,
      `🎭 *RÉVÉLATION — ${mentionTag(speaker.jid)}*\n\n` +
        `❌ Le mensonge était le *${lieIndex + 1}* : _${statements[lieIndex]}_\n\n` +
        `✅ *Ont démasqué (+2 pts) :* ${winnerTags}\n` +
        `${speakerLine}`,
      [...new Set(mentions)]
    );

    session.speakerIndex += 1;
    if (session.speakerIndex >= session.participants.length) {
      session.nextRoundTimer = setTimeout(() => this.gm.finishGame(session.groupJid), 2000);
    } else {
      session.nextRoundTimer = setTimeout(() => this.sendTwoTruthsRound(session), 2500);
    }
  }
}
