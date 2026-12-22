import { ANAGRAM_WORDS } from '../data/anagramWords.js';
import { BLIND_TEST_SONGS, JUSTE_PRIX_ITEMS } from '../data/newGamesData.js';
import { RIDDLES } from '../data/riddles.js';
import { fetchQuizQuestions } from '../data/triviaApi.js';
import { scoreRepository } from '../db/repository.js';
import { isAnswerMatch, normalizeText, shuffle } from '../utils/normalize.js';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const MULTI_DISCIPLINES = ['quiz', 'calcul', 'anagramme', 'blindtest', 'devinette'];

const DISCIPLINE_LABELS = {
  multi: '🎲 Multi-Jeux (Quiz • Calcul • Anagrammes • Blind Test • Devinettes • Juste Prix)',
  quiz: '🎯 Quiz Afrique & Cameroun',
  calcul: '🧮 Calcul Mental Express',
  anagramme: '🔤 Anagramme Express',
  blindtest: '🎵 Blind Test Afro & 237',
  devinette: '🧩 Devinette Express',
};

function mentionTag(jid) {
  return `@${String(jid || '').split('@')[0]}`;
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function scrambleWord(word) {
  const letters = word.split('');
  if (letters.length <= 2) return letters.join(' ');
  let mixed = letters;
  for (let attempt = 0; attempt < 6; attempt++) {
    mixed = shuffle([...letters]);
    if (mixed.join('') !== word) break;
  }
  return mixed.join(' ');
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
  if (playerCount <= 2) return '🏆 GRANDE FINALE';
  if (playerCount <= 4) return '🔥 DEMI-FINALES';
  if (playerCount <= 8) return '⚔️ QUARTS DE FINALE';
  return `🏟️ TOUR ÉLIMINATOIRE (${playerCount} joueurs)`;
}

function targetWinsForStage(playerCount, session) {
  if (session.quickMode) return 1;
  if (playerCount <= 2) return 4; // Grande Finale : Premier à 4 pts (Best-of-7)
  if (playerCount <= 4) return 3; // Demi-finales : Premier à 3 pts (Best-of-5)
  return 2; // Quarts & tours précédents : Premier à 2 pts (Best-of-3)
}

/**
 * Moteur complet de Tournoi Multi-Jeux en 2 Grandes Phases + Départages Multi-Jeux :
 * - PHASE 1 : Qualifications Multi-Jeux (5 manches sur 5 jeux différents pour TOUS les inscrits)
 *   + Manche(s) de Départage automatique si égalité à la frontière du Top 4 / Top 8 !
 * - PHASE 2 : Carré Final 1v1 Multi-Jeux (Quarts Bo3 -> Demis Bo5 -> Petite Finale Bo3 -> Grande Finale Bo7)
 *   + Manche Décisive « Le Plus Proche Gagne » (Juste Prix 237 en FCFA) pour départager toute égalité sans tirage au sort !
 */
export class TournamentController {
  constructor(gameManager) {
    this.gm = gameManager;
  }

  async launchTournament(session) {
    const rawList = session.participants.map((p) => ({ jid: p.jid, name: p.name }));
    session.mode = session.mode || 'multi';
    session.roundIndex = 1;
    session.currentMatches = [];
    session.nextRoundWinners = [];
    session.semiLosers = [];
    session.thirdPlaceWinner = null;
    session.runnerUp = null;
    session.finalScore = '';
    session.playingThirdPlace = false;
    session.pendingFinalists = null;
    session.matchIndex = 0;
    session.activeMatch = null;
    session.activeQuestion = null;

    // Les Duels Hebdo / Grande Finale Mensuelle / mode rapide ont déjà leurs qualifiés -> Phase 2 directe
    const skipQualifPhase = Boolean(
      session.quickMode || session.isWeeklyDuel || session.isMonthlyFinale || rawList.length < 4
    );

    const titleLine = session.isMonthlyFinale
      ? `👑🔥 *GRANDE FINALE MENSUELLE DES CHAMPIONS — ${session.seasonName || 'SAISON'} !*`
      : session.isWeeklyDuel
        ? `⚔️🏟️ *ARÈNE 1v1 DU TOURNOI HEBDOMADAIRE${session.weeklyPhaseLabel ? ` (${session.weeklyPhaseLabel.toUpperCase()})` : ''} !*`
        : `🏟️🔥 *GRAND MINI-TOURNOI MULTI-JEUX LANCÉ !*`;

    const formatLine = session.quickMode
      ? `⚡ Format Express : *1 point gagnant par duel*`
      : skipQualifPhase
        ? `📏 Format : *Demis en 3 pts (Bo5)* → *Petite Finale (3e place)* → *Grande Finale en 4 pts (Bo7)* + *Départage Juste Prix* !`
        : `📏 *2 Phases complètes :*\n` +
          `   1️⃣ *Qualifications Multi-Jeux (5 manches = 5 jeux différents)* pour classer & départager tous les joueurs\n` +
          `   2️⃣ *Phases Finales 1v1 Multi-Jeux* : Demis (3 pts) → Petite Finale (2 pts) → Grande Finale (4 pts) + *Départages Multi-Jeux* !`;

    const rewardLine = session.isMonthlyFinale
      ? `🏆 Enjeu : Titre de *Vainqueur Mensuel de la Saison* + *+5 pts* + *+25 XP* + Trophée *👑* !`
      : `🏆 Podium : 🥇 *+3 pts & Trophée 🏟️* • 🥈 *+2 pts* • 🥉 *+1 pt* !`;

    await this.gm.sendMessage(
      session.groupJid,
      `${titleLine}\n` +
        `🎮 Épreuves : *${DISCIPLINE_LABELS[session.mode] || DISCIPLINE_LABELS.multi}*\n` +
        `${formatLine}\n` +
        `👥 Compétiteurs : *${rawList.length} joueurs*\n` +
        rewardLine,
      rawList.map((c) => c.jid)
    );

    if (!skipQualifPhase) {
      await this.startQualificationPhase(session, rawList);
      return;
    }

    session.phase = 'bracket';
    session.seededOrder = true;
    session.competitors =
      session.isMonthlyFinale && rawList.length === 4
        ? [rawList[0], rawList[3], rawList[1], rawList[2]]
        : session.isMonthlyFinale
          ? rawList
          : shuffle(rawList);

    await this.startBracketStage(session);
  }

  // =========================================================================
  // PHASE 1 : QUALIFICATIONS MULTI-JEUX (5 MANCHES = 5 JEUX DIFFÉRENTS) + DÉPARTAGE EX-ÆQUO
  // =========================================================================
  async startQualificationPhase(session, players) {
    session.phase = 'qualif';
    session.qualifPlayers = players.map((p) => ({ jid: p.jid, name: p.name }));
    session.qualifScores = new Map(players.map((p) => [p.jid, 0]));
    session.qualifDisciplines =
      session.mode === 'calcul'
        ? ['calcul', 'calcul', 'calcul', 'calcul', 'calcul']
        : session.mode === 'quiz'
          ? ['quiz', 'quiz', 'quiz', 'quiz', 'quiz']
          : [...MULTI_DISCIPLINES]; // 5 manches sur les 5 jeux différents !
    session.qualifRoundIndex = 0;
    session.qualifCutSize = players.length >= 8 ? 8 : 4;
    session.tiebreakCandidates = null;
    session.tiebreakSpots = 0;
    session.tiebreakUsedDisciplines = [];

    await this.sendNextQualifQuestion(session);
  }

  async sendNextQualifQuestion(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.qualifRoundIndex >= session.qualifDisciplines.length) {
      await this.evaluateQualifStandings(session);
      return;
    }

    const settings = await scoreRepository.getGroupSettings(session.groupJid);
    const discipline = session.qualifDisciplines[session.qualifRoundIndex];
    const q = await this.buildDisciplineQuestion(session, discipline, settings);
    session.activeQuestion = q;
    session.matchLocked = false;
    session.qualifWrongThisRound = new Set();

    await this.gm.sendMessage(
      session.groupJid,
      `🟢 *PHASE 1 : QUALIFICATIONS — Manche ${session.qualifRoundIndex + 1}/${session.qualifDisciplines.length}*\n` +
        `${q.badge}\n\n` +
        `${q.prompt}\n\n` +
        `⚡ _Tous les *${session.qualifPlayers.length} inscrits* jouent ! Le 1er à trouver marque *+1 pt* pour le classement qualificatif ! (⏳ ${q.roundSec}s)_`,
      session.qualifPlayers.map((p) => p.jid)
    );

    session.roundTimer = setTimeout(async () => {
      if (!this.gm.sessions.has(session.groupJid) || session.matchLocked || session.phase !== 'qualif') return;
      session.matchLocked = true;
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ Temps écoulé ! La réponse était : *${q.displayAnswer}*`
      );
      session.qualifRoundIndex += 1;
      await this.sendNextQualifQuestion(session);
    }, q.roundSec * 1000);
  }

  async evaluateQualifStandings(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const ranked = [...session.qualifPlayers].sort(
      (a, b) => (session.qualifScores.get(b.jid) || 0) - (session.qualifScores.get(a.jid) || 0)
    );
    const cut = Math.min(session.qualifCutSize, ranked.length);

    // Vérifie s'il y a égalité de points à la frontière de qualification (ex: entre le 4e et le 5e !)
    if (ranked.length > cut) {
      const boundaryScore = session.qualifScores.get(ranked[cut - 1].jid) || 0;
      const afterBoundaryScore = session.qualifScores.get(ranked[cut].jid) || 0;

      if (boundaryScore === afterBoundaryScore) {
        const safelyQualified = ranked.filter(
          (p) => (session.qualifScores.get(p.jid) || 0) > boundaryScore
        );
        const tiedPlayers = ranked.filter(
          (p) => (session.qualifScores.get(p.jid) || 0) === boundaryScore
        );
        const spotsLeft = cut - safelyQualified.length;

        session.phase = 'qualif_tiebreak';
        session.safelyQualified = safelyQualified;
        session.tiebreakCandidates = tiedPlayers;
        session.tiebreakSpots = spotsLeft;
        session.tiebreakWinners = [];

        await this.gm.sendMessage(
          session.groupJid,
          `⚡🔥 *ÉGALITÉ À LA QUALIFICATION (${boundaryScore} pt${boundaryScore > 1 ? 's' : ''}) — PLACE AU DÉPARTAGE MULTI-JEUX !*\n\n` +
            `👥 En ballottage pour *${spotsLeft} place${spotsLeft > 1 ? 's' : ''}* : ${tiedPlayers.map((p) => mentionTag(p.jid)).join(', ')}\n` +
            `🎯 _Aucun tirage au sort : plusieurs épreuves vont vous départager à la loyale !_`,
          tiedPlayers.map((p) => p.jid)
        );

        await this.sendQualifTiebreakQuestion(session);
        return;
      }
    }

    await this.transitionQualifToBracket(session, ranked.slice(0, cut));
  }

  async sendQualifTiebreakQuestion(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (
      session.tiebreakWinners.length >= session.tiebreakSpots ||
      session.tiebreakCandidates.length === 0
    ) {
      const finalQualified = [
        ...(session.safelyQualified || []),
        ...session.tiebreakWinners,
      ];
      await this.transitionQualifToBracket(session, finalQualified);
      return;
    }

    const settings = await scoreRepository.getGroupSettings(session.groupJid);
    const pool =
      session.mode === 'calcul'
        ? ['calcul']
        : session.mode === 'quiz'
          ? ['quiz']
          : MULTI_DISCIPLINES.filter((d) => !session.tiebreakUsedDisciplines.includes(d));
    const usable = pool.length > 0 ? pool : MULTI_DISCIPLINES;
    const discipline = usable[Math.floor(Math.random() * usable.length)];
    session.tiebreakUsedDisciplines.push(discipline);

    const q = await this.buildDisciplineQuestion(session, discipline, settings);
    session.activeQuestion = q;
    session.matchLocked = false;
    session.qualifWrongThisRound = new Set();

    const remainingSpots = session.tiebreakSpots - session.tiebreakWinners.length;
    await this.gm.sendMessage(
      session.groupJid,
      `⚡ *ÉPREUVE DE DÉPARTAGE (${remainingSpots} place${remainingSpots > 1 ? 's' : ''} restante${remainingSpots > 1 ? 's' : ''})*\n` +
        `👥 Joueurs concernés : ${session.tiebreakCandidates.map((p) => mentionTag(p.jid)).join(', ')}\n` +
        `${q.badge}\n\n` +
        `${q.prompt}\n\n` +
        `⚡ _Le 1er parmi les ex-æquo à répondre juste décroche sa qualification ! (⏳ ${q.roundSec}s)_`,
      session.tiebreakCandidates.map((p) => p.jid)
    );

    session.roundTimer = setTimeout(async () => {
      if (!this.gm.sessions.has(session.groupJid) || session.matchLocked || session.phase !== 'qualif_tiebreak') return;
      session.matchLocked = true;
      // Si personne ne trouve après le chrono de départage, lance un départage « Le Plus Proche » (Juste Prix) ou prend l'ordre d'inscription
      const autoPick = session.tiebreakCandidates.shift();
      if (autoPick) session.tiebreakWinners.push(autoPick);
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ Temps écoulé (Réponse : *${q.displayAnswer}*) ! ${autoPick ? `${mentionTag(autoPick.jid)} avance au bénéfice de l'ancienneté d'inscription.` : ''}`,
        autoPick ? [autoPick.jid] : []
      );
      await this.sendQualifTiebreakQuestion(session);
    }, q.roundSec * 1000);
  }

  async transitionQualifToBracket(session, qualified) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const standLines = qualified.map(
      (p, idx) => `#${idx + 1} ${mentionTag(p.jid)} — *${session.qualifScores.get(p.jid) || 0} pt(s)*`
    );

    // Ordre des têtes de série : #1 vs #4 et #2 vs #3 (ou #1 vs #8, #4 vs #5, #2 vs #7, #3 vs #6)
    let seeded = [...qualified];
    if (seeded.length === 4) {
      seeded = [qualified[0], qualified[3], qualified[1], qualified[2]];
    } else if (seeded.length === 8) {
      seeded = [
        qualified[0], qualified[7],
        qualified[3], qualified[4],
        qualified[1], qualified[6],
        qualified[2], qualified[5],
      ];
    }

    session.phase = 'bracket';
    session.seededOrder = true;
    session.competitors = seeded;

    await this.gm.sendMessage(
      session.groupJid,
      `🏁 *FIN DES QUALIFICATIONS MULTI-JEUX !*\n\n` +
        `🏅 *Têtes de série qualifiées :*\n${standLines.join('\n')}\n\n` +
        `🔥 Place à la *PHASE 2 : DUELS 1v1 MULTI-JEUX* !`,
      qualified.map((p) => p.jid)
    );

    await this.startBracketStage(session);
  }

  // =========================================================================
  // PHASE 2 : DUELS 1v1 MULTI-JEUX + DÉPARTAGE « LE PLUS PROCHE » (JUSTE PRIX)
  // =========================================================================
  async startBracketStage(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const pool =
      session.isMonthlyFinale || session.seededOrder
        ? [...session.competitors]
        : shuffle(session.competitors);
    session.seededOrder = false;

    if (pool.length <= 1) {
      await this.concludeTournament(session, pool[0] || null);
      return;
    }

    const isSemiStage = pool.length >= 3 && pool.length <= 4 && !session.playingThirdPlace;
    const rawTargetWins = targetWinsForStage(pool.length, session);
    const actualTargetWins = session.playingThirdPlace
      ? session.quickMode
        ? 1
        : 2
      : rawTargetWins;

    const matches = [];
    const byes = [];
    for (let i = 0; i < pool.length; i += 2) {
      if (i + 1 < pool.length) {
        matches.push({
          p1: pool[i],
          p2: pool[i + 1],
          s1: 0,
          s2: 0,
          targetWins: actualTargetWins,
          roundInMatch: 0,
          usedDisciplines: [],
          isSemiStage,
          isGrandFinale: pool.length === 2 && !session.playingThirdPlace,
          isThirdPlaceMatch: Boolean(session.playingThirdPlace),
        });
      } else {
        byes.push(pool[i]);
      }
    }

    session.currentMatches = matches;
    session.nextRoundWinners = [...byes];
    if (isSemiStage) session.semiLosers = [];
    session.matchIndex = 0;

    const label = session.playingThirdPlace
      ? '🥉 PETITE FINALE (MATCH POUR LA 3e PLACE)'
      : stageName(pool.length);

    const bracketLines = matches.map(
      (m, idx) =>
        `• Duel ${idx + 1} : ${mentionTag(m.p1.jid)} ⚔️ ${mentionTag(m.p2.jid)} _(Premier à *${m.targetWins} pt${m.targetWins > 1 ? 's' : ''}*)_`
    );
    if (byes.length > 0) {
      bracketLines.push(`• 🎟️ Qualifié(e) d'office : ${mentionTag(byes[0].jid)}`);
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
      if (session.playingThirdPlace && session.pendingFinalists) {
        session.playingThirdPlace = false;
        session.competitors = session.pendingFinalists;
        session.pendingFinalists = null;
        session.seededOrder = true;
        session.roundIndex += 1;
        await this.startBracketStage(session);
        return;
      }

      if (
        !session.quickMode &&
        !session.playingThirdPlace &&
        session.semiLosers?.length === 2 &&
        session.nextRoundWinners.length === 2
      ) {
        session.pendingFinalists = [...session.nextRoundWinners];
        session.competitors = [...session.semiLosers];
        session.semiLosers = [];
        session.playingThirdPlace = true;
        session.seededOrder = true;
        await this.startBracketStage(session);
        return;
      }

      session.competitors = session.nextRoundWinners;
      session.seededOrder = true;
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

  pickDisciplineForMatch(session, match) {
    if (session.mode === 'calcul') return 'calcul';
    if (session.mode === 'quiz') return 'quiz';

    const unused = MULTI_DISCIPLINES.filter((d) => !match.usedDisciplines.includes(d));
    const pool =
      unused.length > 0
        ? unused
        : MULTI_DISCIPLINES.filter((d) => d !== match.usedDisciplines.at(-1));
    const picked = pool[Math.floor(Math.random() * pool.length)];
    match.usedDisciplines.push(picked);
    return picked;
  }

  async buildDisciplineQuestion(session, discipline, settings) {
    const recentIds = this.gm.getRecentIds(session.groupJid);

    if (discipline === 'justeprix_tiebreak') {
      const unseen = JUSTE_PRIX_ITEMS.filter((i) => !recentIds.has(i.id));
      const pool = unseen.length > 0 ? unseen : JUSTE_PRIX_ITEMS;
      const item = pool[Math.floor(Math.random() * pool.length)];
      this.gm.rememberQuestionId(session.groupJid, item.id);
      return {
        type: 'justeprix_tiebreak',
        badge: '💰⚡ *ÉPREUVE DE DÉPARTAGE — LE PLUS PROCHE GAGNE (en FCFA)*',
        prompt:
          `${item.item}\n\n` +
          `🎯 _Chacun des 2 adversaires envoie *1 estimation en FCFA* (ex: \`3500\`) : celui qui est *le plus proche du vrai prix* remporte le point !_`,
        price: item.price,
        answer: String(item.price),
        guesses: new Map(), // jid -> number
        displayAnswer: `${item.price.toLocaleString('fr-FR')} FCFA`,
        roundSec: 25,
      };
    }

    if (discipline === 'calcul') {
      const prob = buildMathDuelQuestion();
      return {
        type: 'calcul',
        badge: '🧮 *ÉPREUVE CALCUL MENTAL*',
        prompt: `🧮 *${prob.expression} = ?*`,
        answer: prob.answer,
        displayAnswer: prob.answer,
        roundSec: 25,
      };
    }

    if (discipline === 'anagramme') {
      const unseen = ANAGRAM_WORDS.filter((w) => !recentIds.has(`ana-${w.word}`));
      const pool = unseen.length > 0 ? unseen : ANAGRAM_WORDS;
      const item = pool[Math.floor(Math.random() * pool.length)];
      this.gm.rememberQuestionId(session.groupJid, `ana-${item.word}`);
      const cleanWord = normalizeText(item.word).toUpperCase().replace(/\s+/g, '');
      const scrambled = scrambleWord(cleanWord);
      return {
        type: 'anagramme',
        badge: '🔤 *ÉPREUVE ANAGRAMME EXPRESS*',
        prompt: `🔀 Remets ces lettres dans l'ordre : *\`${scrambled}\`*\n💡 Thème : _${item.theme}_`,
        answer: item.word,
        accepted: [item.word, cleanWord],
        displayAnswer: item.word,
        roundSec: 30,
      };
    }

    if (discipline === 'blindtest') {
      const unseen = BLIND_TEST_SONGS.filter((s) => !recentIds.has(s.id));
      const pool = unseen.length > 0 ? unseen : BLIND_TEST_SONGS;
      const song = pool[Math.floor(Math.random() * pool.length)];
      this.gm.rememberQuestionId(session.groupJid, song.id);
      const accepted = [song.artist.trim(), song.title.trim(), ...(song.answers || [])];
      return {
        type: 'blindtest',
        badge: '🎵 *ÉPREUVE BLIND TEST AFRO & 237*',
        prompt: `🎧 Style : *${song.style}*\n🎤 ${song.clue}\n_Donne l'Artiste ou le Titre !_`,
        answer: song.artist.trim(),
        accepted,
        displayAnswer: `${song.artist.trim()} — ${song.title.trim()}`,
        roundSec: 30,
      };
    }

    if (discipline === 'devinette') {
      const unseen = RIDDLES.filter((r) => !recentIds.has(r.id));
      const pool = unseen.length > 0 ? unseen : RIDDLES;
      const rid = pool[Math.floor(Math.random() * pool.length)];
      this.gm.rememberQuestionId(session.groupJid, rid.id);
      const hintLine = rid.hints?.[0] ? `\n💡 Indice : _${rid.hints[0]}_` : '';
      return {
        type: 'devinette',
        badge: '🧩 *ÉPREUVE DEVINETTE EXPRESS*',
        prompt: `❓ *${rid.riddle}*${hintLine}`,
        answer: rid.answers[0],
        accepted: rid.answers,
        displayAnswer: rid.answers[0],
        roundSec: settings.riddleSeconds || 35,
      };
    }

    const fetched = await fetchQuizQuestions({
      count: 1,
      difficulty: settings.defaultDifficulty || 'normal',
      excludeIds: recentIds,
    });
    const questions = Array.isArray(fetched) ? fetched : fetched?.questions || [];
    const q = questions[0] || null;
    if (!q) {
      return this.buildDisciplineQuestion(session, 'calcul', settings);
    }
    this.gm.rememberQuestionId(session.groupJid, q.id);
    const correctLetter = q.options ? OPTION_LETTERS[q.correctIndex] : null;
    const correctText = q.options ? q.options[q.correctIndex] : q.answers?.[0];
    const opts = q.options
      ? '\n\n' + q.options.map((opt, idx) => `*${OPTION_LETTERS[idx]}.* ${opt}`).join('\n')
      : '';
    return {
      type: 'quiz',
      badge: '🎯 *ÉPREUVE QUIZ CULTURE*',
      prompt: `❓ *${q.question}*${opts}`,
      options: q.options,
      correctIndex: q.correctIndex,
      answers: q.answers || [],
      answer: correctLetter || correctText,
      displayAnswer: correctLetter ? `${correctLetter}. ${correctText}` : correctText,
      roundSec: settings.quizSeconds || 30,
    };
  }

  async sendMatchQuestion(session, { forceTiebreakClosest = false } = {}) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const match = session.activeMatch;
    if (!match) return;
    session.matchLocked = false;
    match.roundInMatch += 1;

    const settings = await scoreRepository.getGroupSettings(session.groupJid);
    // À égalité sur balle de match décisive en mode Multi-Jeux (ex: 2-2 ou 3-3) ou après un timeout à égalité :
    // utilise l'épreuve de départage « Le Plus Proche » (Juste Prix 237) pour départager à coup sûr !
    const isDeciderTie =
      session.mode === 'multi' &&
      match.targetWins >= 2 &&
      match.s1 === match.targetWins - 1 &&
      match.s2 === match.targetWins - 1;
    const discipline =
      forceTiebreakClosest || isDeciderTie
        ? 'justeprix_tiebreak'
        : this.pickDisciplineForMatch(session, match);
    const q = await this.buildDisciplineQuestion(session, discipline, settings);
    session.activeQuestion = q;

    const stageHeader = match.isGrandFinale
      ? `🏆 *GRANDE FINALE — Manche ${match.roundInMatch}*`
      : match.isThirdPlaceMatch
        ? `🥉 *PETITE FINALE (3e PLACE) — Manche ${match.roundInMatch}*`
        : `⚔️ *DUEL ${session.matchIndex + 1}/${session.currentMatches.length} — Manche ${match.roundInMatch}*`;

    const scoreLine =
      match.targetWins > 1
        ? `📊 Score : ${mentionTag(match.p1.jid)} *[${match.s1}]* — *[${match.s2}]* ${mentionTag(match.p2.jid)} _(Premier à ${match.targetWins} pts)_\n`
        : `${mentionTag(match.p1.jid)} 🆚 ${mentionTag(match.p2.jid)}\n`;

    await this.gm.sendMessage(
      session.groupJid,
      `${stageHeader}\n` +
        `${scoreLine}` +
        `${q.badge}\n\n` +
        `${q.prompt}\n\n` +
        `⚡ _Seuls ${mentionTag(match.p1.jid)} et ${mentionTag(match.p2.jid)} peuvent répondre ! (⏳ ${q.roundSec}s)_`,
      [match.p1.jid, match.p2.jid]
    );

    session.roundTimer = setTimeout(async () => {
      if (!this.gm.sessions.has(session.groupJid) || session.matchLocked) return;

      // Résolution de l'épreuve de départage « Le Plus Proche » si au moins 1 joueur a proposé un prix
      if (q.type === 'justeprix_tiebreak' && q.guesses.size > 0) {
        await this.resolveClosestPriceTiebreak(session, match, q);
        return;
      }

      session.matchTimeouts += 1;
      if (session.matchTimeouts === 1 && match.s1 === match.s2) {
        await this.gm.sendMessage(
          session.groupJid,
          `⏰ Temps écoulé (Réponse : *${q.displayAnswer}*) ! Place à une *Épreuve de Départage au Plus Proche* pour départager ${mentionTag(match.p1.jid)} et ${mentionTag(match.p2.jid)} !`,
          [match.p1.jid, match.p2.jid]
        );
        await this.sendMatchQuestion(session, { forceTiebreakClosest: true });
        return;
      }

      if (session.matchTimeouts >= 2) {
        session.matchLocked = true;
        const winner =
          match.s1 >= match.s2 ? match.p1 : match.p2;
        const loser = winner.jid === match.p1.jid ? match.p2 : match.p1;
        await this.gm.sendMessage(
          session.groupJid,
          `⏰ Temps écoulé ! Réponse : *${q.displayAnswer}*\n` +
            (match.s1 !== match.s2
              ? `🏅 ${mentionTag(winner.jid)} l'emporte à l'avantage du score (*${Math.max(match.s1, match.s2)} - ${Math.min(match.s1, match.s2)}*) !`
              : `🏅 ${mentionTag(winner.jid)} avance au bénéfice de sa tête de série !`),
          [winner.jid]
        );
        await this.advanceMatchWinner(session, match, winner, loser);
        return;
      }

      await this.gm.sendMessage(
        session.groupJid,
        `⏰ Temps écoulé (Réponse : *${q.displayAnswer}*) ! Nouvelle épreuve pour ${mentionTag(match.p1.jid)} 🆚 ${mentionTag(match.p2.jid)} !`,
        [match.p1.jid, match.p2.jid]
      );
      await this.sendMatchQuestion(session);
    }, q.roundSec * 1000);
  }

  async resolveClosestPriceTiebreak(session, match, q) {
    if (session.matchLocked) return;
    session.matchLocked = true;
    this.gm.clearTimers(session);

    const g1 = q.guesses.get(match.p1.jid);
    const g2 = q.guesses.get(match.p2.jid);
    const d1 = g1 !== undefined ? Math.abs(g1 - q.price) : Infinity;
    const d2 = g2 !== undefined ? Math.abs(g2 - q.price) : Infinity;

    const p1Wins = d1 <= d2;
    if (p1Wins) match.s1 += 1;
    else match.s2 += 1;

    const scorer = p1Wins ? match.p1 : match.p2;
    const opponent = p1Wins ? match.p2 : match.p1;
    const scorerPts = p1Wins ? match.s1 : match.s2;
    const oppPts = p1Wins ? match.s2 : match.s1;

    const recap =
      `💵 Vrai prix : *${q.displayAnswer}*\n` +
      `• ${mentionTag(match.p1.jid)} : ${g1 !== undefined ? `*${g1.toLocaleString('fr-FR')} FCFA* (écart ${d1.toLocaleString('fr-FR')})` : '_aucune estimation_'}\n` +
      `• ${mentionTag(match.p2.jid)} : ${g2 !== undefined ? `*${g2.toLocaleString('fr-FR')} FCFA* (écart ${d2.toLocaleString('fr-FR')})` : '_aucune estimation_'}`;

    if (scorerPts < match.targetWins) {
      await this.gm.sendMessage(
        session.groupJid,
        `💰⚡ *DÉPARTAGE REMPORTÉ PAR ${mentionTag(scorer.jid)} !*\n${recap}\n` +
          `📊 *Score du duel :* ${mentionTag(match.p1.jid)} *[${match.s1}]* — *[${match.s2}]* ${mentionTag(match.p2.jid)}`,
        [match.p1.jid, match.p2.jid]
      );
      session.nextRoundTimer = setTimeout(() => {
        this.sendMatchQuestion(session);
      }, 2000);
      return;
    }

    await this.gm.sendMessage(
      session.groupJid,
      `🏆💰 *${mentionTag(scorer.jid)} remporte le match au départage (${scorerPts} - ${oppPts})* contre ${mentionTag(opponent.jid)} !\n${recap}`,
      [scorer.jid, opponent.jid]
    );
    await this.advanceMatchWinner(session, match, scorer, opponent);
  }

  async advanceMatchWinner(session, match, winner, loser) {
    if (match.isThirdPlaceMatch) {
      session.thirdPlaceWinner = winner;
    } else {
      session.nextRoundWinners.push(winner);
      if (match.isSemiStage) {
        session.semiLosers.push(loser);
      }
      if (match.isGrandFinale) {
        session.runnerUp = loser;
        session.finalScore = `${Math.max(match.s1, match.s2)} - ${Math.min(match.s1, match.s2)}`;
      }
    }

    session.matchIndex += 1;
    session.nextRoundTimer = setTimeout(() => {
      this.startNextMatch(session);
    }, 2200);
  }

  checkQuestionAnswer(q, text) {
    const norm = normalizeText(text);
    let isCorrect = false;
    let isAttempt = false;

    if (q.type === 'calcul') {
      if (/^-?\d+$/.test(text.trim())) isAttempt = true;
      isCorrect = text.trim() === String(q.answer);
    } else if (q.type === 'quiz') {
      const correctLetter = q.options ? OPTION_LETTERS[q.correctIndex] : null;
      const correctText = q.options ? q.options[q.correctIndex] : q.answers?.[0];
      const letterMatch = norm.match(/^(?:(?:reponse|option|choix|la|le|c est|je dis)\s+)?([abcd])$/);
      const pickedLetter = letterMatch ? letterMatch[1] : null;
      isAttempt =
        Boolean(pickedLetter) || isAnswerMatch(text, [...(q.options || []), ...(q.answers || [])]);
      if (correctLetter && pickedLetter === correctLetter.toLowerCase()) {
        isCorrect = true;
      } else {
        const accepted = [...(q.answers || [])];
        if (correctText) accepted.push(correctText);
        isCorrect = isAnswerMatch(text, accepted);
      }
    } else {
      const words = norm.split(' ').filter(Boolean);
      if (words.length >= 1 && words.length <= 5 && norm.length >= 2) isAttempt = true;
      isCorrect = isAnswerMatch(text, q.accepted || [q.answer]);
    }

    return { isCorrect, isAttempt };
  }

  async handleGroupMessage(session, playerJid, text, messageKey = null) {
    const q = session.activeQuestion;
    if (!q || session.matchLocked) return false;
    const cleanSender = String(playerJid || '').replace(/:\d+@/, '@');

    // --- PHASE 1 : QUALIFICATIONS MULTI-JEUX (tous les inscrits) ---
    if (session.phase === 'qualif') {
      const player = session.qualifPlayers?.find((p) => p.jid === cleanSender);
      if (!player) return false;
      if (q.type === 'quiz' && session.qualifWrongThisRound?.has(cleanSender)) return false;

      const { isCorrect, isAttempt } = this.checkQuestionAnswer(q, text);
      if (!isCorrect) {
        if (isAttempt) {
          if (q.type === 'quiz') session.qualifWrongThisRound?.add(cleanSender);
          await this.gm.reactMessage(session.groupJid, messageKey, '❌');
        }
        return false;
      }

      session.matchLocked = true;
      this.gm.clearTimers(session);
      const nextPts = (session.qualifScores.get(cleanSender) || 0) + 1;
      session.qualifScores.set(cleanSender, nextPts);

      await this.gm.reactMessage(session.groupJid, messageKey, '✅');
      await this.gm.sendMessage(
        session.groupJid,
        `✅ *Manche ${session.qualifRoundIndex + 1}/${session.qualifDisciplines.length} pour ${mentionTag(cleanSender)} !* _(💡 ${q.displayAnswer})_\n` +
          `📊 Score qualif : *${nextPts} pt${nextPts > 1 ? 's' : ''}*`,
        [cleanSender]
      );

      session.qualifRoundIndex += 1;
      session.nextRoundTimer = setTimeout(() => {
        this.sendNextQualifQuestion(session);
      }, 1800);
      return true;
    }

    // --- PHASE 1b : MANCHE(S) DE DÉPARTAGE ENTRE EX-ÆQUO POUR LA QUALIFICATION ---
    if (session.phase === 'qualif_tiebreak') {
      const candidateIdx = session.tiebreakCandidates?.findIndex((p) => p.jid === cleanSender) ?? -1;
      if (candidateIdx < 0) return false;
      if (q.type === 'quiz' && session.qualifWrongThisRound?.has(cleanSender)) return false;

      const { isCorrect, isAttempt } = this.checkQuestionAnswer(q, text);
      if (!isCorrect) {
        if (isAttempt) {
          if (q.type === 'quiz') session.qualifWrongThisRound?.add(cleanSender);
          await this.gm.reactMessage(session.groupJid, messageKey, '❌');
        }
        return false;
      }

      session.matchLocked = true;
      this.gm.clearTimers(session);
      const [winner] = session.tiebreakCandidates.splice(candidateIdx, 1);
      session.tiebreakWinners.push(winner);

      await this.gm.reactMessage(session.groupJid, messageKey, '✅');
      await this.gm.sendMessage(
        session.groupJid,
        `🔥✅ *${mentionTag(winner.jid)} remporte l'épreuve de départage* _(💡 ${q.displayAnswer})_ et décroche son billet pour les Phases Finales !`,
        [winner.jid]
      );

      session.nextRoundTimer = setTimeout(() => {
        this.sendQualifTiebreakQuestion(session);
      }, 1800);
      return true;
    }

    // --- PHASE 2 : DUELS 1v1 MULTI-JEUX ---
    const match = session.activeMatch;
    if (!match) return false;

    const isDuelist = cleanSender === match.p1.jid || cleanSender === match.p2.jid;
    if (!isDuelist) return false;

    // Épreuve spéciale de départage « Le Plus Proche » (Juste Prix en FCFA)
    if (q.type === 'justeprix_tiebreak') {
      const cleaned = text.trim().replace(/\s+/g, '').replace(/(?:fcfa|cfa|f)$/i, '');
      if (!/^\d{2,8}$/.test(cleaned)) return false;
      if (q.guesses.has(cleanSender)) return false;

      const val = Number(cleaned);
      if (!val || val <= 0) return false;
      q.guesses.set(cleanSender, val);
      await this.gm.reactMessage(session.groupJid, messageKey, '💰');

      // Si estimation pile exacte OU si les 2 adversaires ont proposé leur prix -> départage immédiat !
      if (val === q.price || (q.guesses.has(match.p1.jid) && q.guesses.has(match.p2.jid))) {
        await this.resolveClosestPriceTiebreak(session, match, q);
      }
      return true;
    }

    const { isCorrect, isAttempt } = this.checkQuestionAnswer(q, text);
    if (!isCorrect) {
      if (isAttempt) await this.gm.reactMessage(session.groupJid, messageKey, '❌');
      return false;
    }

    session.matchLocked = true;
    this.gm.clearTimers(session);
    session.matchTimeouts = 0;

    const scorerIsP1 = cleanSender === match.p1.jid;
    if (scorerIsP1) match.s1 += 1;
    else match.s2 += 1;

    const scorer = scorerIsP1 ? match.p1 : match.p2;
    const opponent = scorerIsP1 ? match.p2 : match.p1;
    const scorerPts = scorerIsP1 ? match.s1 : match.s2;
    const oppPts = scorerIsP1 ? match.s2 : match.s1;

    await this.gm.reactMessage(session.groupJid, messageKey, '✅');

    if (scorerPts < match.targetWins) {
      const drama =
        scorerPts === match.targetWins - 1 && oppPts === match.targetWins - 1
          ? `\n🔥⚡ *ÉGALITÉ PARFAITE (${scorerPts}-${oppPts}) — PLACE À LA MANCHE DÉCISIVE DE DÉPARTAGE !*`
          : scorerPts === match.targetWins - 1
            ? `\n🔥 *BALLE DE MATCH pour ${mentionTag(scorer.jid)} !*`
            : '';

      await this.gm.sendMessage(
        session.groupJid,
        `✅ *Point pour ${mentionTag(scorer.jid)} !* _(💡 ${q.displayAnswer})_\n` +
          `📊 *Score du duel :* ${mentionTag(match.p1.jid)} *[${match.s1}]* — *[${match.s2}]* ${mentionTag(match.p2.jid)} _(objectif : ${match.targetWins} pts)_` +
          drama,
        [match.p1.jid, match.p2.jid]
      );

      session.nextRoundTimer = setTimeout(() => {
        this.sendMatchQuestion(session);
      }, 2000);
      return true;
    }

    const winLine = match.isThirdPlaceMatch
      ? `🥉 *${mentionTag(scorer.jid)} remporte le match de la 3e place (${scorerPts} - ${oppPts})* contre ${mentionTag(opponent.jid)} et monte sur le podium ! 🔥`
      : `✅🏆 *${mentionTag(scorer.jid)} remporte le match (${scorerPts} - ${oppPts})* contre ${mentionTag(opponent.jid)}${match.isGrandFinale ? ' et décroche le TITRE !' : ' et file au tour suivant !'} 🔥`;

    await this.gm.sendMessage(
      session.groupJid,
      `${winLine}\n_(💡 Dernière réponse : ${q.displayAnswer})_`,
      [scorer.jid, opponent.jid]
    );

    await this.advanceMatchWinner(session, match, scorer, opponent);
    return true;
  }

  async concludeTournament(session, champion) {
    this.gm.clearTimers(session);
    this.gm.sessions.delete(session.groupJid);

    if (!champion) {
      await this.gm.sendMessage(session.groupJid, `🏟️ Tournoi terminé sans vainqueur.`);
      return;
    }

    if (session.runnerUp?.jid && session.runnerUp.jid !== champion.jid) {
      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: session.runnerUp.jid,
        playerName: session.runnerUp.name,
        gameType: 'tournoi',
        points: 2,
      });
    }
    if (
      session.thirdPlaceWinner?.jid &&
      session.thirdPlaceWinner.jid !== champion.jid &&
      session.thirdPlaceWinner.jid !== session.runnerUp?.jid
    ) {
      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: session.thirdPlaceWinner.jid,
        playerName: session.thirdPlaceWinner.name,
        gameType: 'tournoi',
        points: 1,
      });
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
          `Au terme du choc Multi-Jeux des Champions Hebdomadaires${session.finalScore ? ` (*${session.finalScore}*)` : ''}, ${mentionTag(champion.jid)} est sacré(e) *GRAND VAINQUEUR MENSUEL DE LA SAISON* ! 🔥👑\n\n` +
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
      points: 3,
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
    const modeLabel =
      session.mode === 'calcul' ? 'Calcul' : session.mode === 'quiz' ? 'Quiz' : 'Multi-Jeux';
    await scoreRepository.awardTrophy(champion.jid, {
      badge: '🏟️',
      label: session.isWeeklyDuel
        ? `Vainqueur Duels 1v1 (${session.weeklyPhaseLabel || 'Tournoi Hebdo'})`
        : `Vainqueur Tournoi (${modeLabel})`,
      scope: 'tournament',
      rank: 1,
    });

    const podiumLines = [
      `🥇 *Champion :* ${mentionTag(champion.jid)}${session.finalScore ? ` _(Finale : ${session.finalScore})_` : ''} — *+3 pts (+9 XP)*`,
    ];
    const mentions = [champion.jid];
    if (session.runnerUp?.jid) {
      podiumLines.push(`🥈 *Finaliste :* ${mentionTag(session.runnerUp.jid)} — *+2 pts (+6 XP)*`);
      mentions.push(session.runnerUp.jid);
    }
    if (session.thirdPlaceWinner?.jid) {
      podiumLines.push(`🥉 *3e Place :* ${mentionTag(session.thirdPlaceWinner.jid)} — *+1 pt (+3 XP)*`);
      mentions.push(session.thirdPlaceWinner.jid);
    }

    await this.gm.sendMessage(
      session.groupJid,
      `🏆🎉 *${session.isWeeklyDuel ? `GRAND VAINQUEUR DES DUELS 1v1${session.weeklyPhaseLabel ? ` — ${session.weeklyPhaseLabel.toUpperCase()}` : ''} !` : 'GRAND CHAMPION DU TOURNOI !'}*\n\n` +
        `${podiumLines.join('\n')}\n\n` +
        `🎖️ Trophée permanent *🏟️ Vainqueur Tournoi (${modeLabel})* décerné à ${mentionTag(champion.jid)} !`,
      mentions
    );
    this.gm.sendMoodSticker(session.groupJid, 'bravo', { force: true });
  }
}
