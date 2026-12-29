import {
  BOTTLE_DUO_PROMPTS,
  CHRONO_PROMPTS,
  COMPATIBILITY_QUESTIONS,
  FLAG_PROMPTS,
} from '../data/spicyGames.js';
import { CONFESSION_THEMES } from '../data/megaPackQuizAndVoa.js';
import { scoreRepository } from '../db/repository.js';
import { normalizeText, shuffle } from '../utils/normalize.js';
import { personalizeVoaPrompt } from './gameManager.js';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const MEDALS = ['🥇', '🥈', '🥉'];

function mentionTag(jid) {
  return `@${String(jid || '').split('@')[0]}`;
}

function cleanJid(jid) {
  return String(jid || '').replace(/:\d+@/, '@');
}

function extractDigits(jid) {
  return cleanJid(jid).split('@')[0].replace(/\D/g, '');
}

function matchPlayer(players, senderJid, senderAltJid = '') {
  const c1 = cleanJid(senderJid);
  const c2 = cleanJid(senderAltJid);
  const d1 = extractDigits(c1);
  const d2 = extractDigits(c2);

  return (
    players.find((p) => {
      if (p.jid === c1 || p.dmJid === c1) return true;
      if (c2 && (p.jid === c2 || p.dmJid === c2)) return true;
      const pd1 = extractDigits(p.jid);
      const pd2 = extractDigits(p.dmJid);
      for (const sd of [d1, d2].filter((d) => d.length >= 9)) {
        for (const pd of [pd1, pd2].filter((d) => d.length >= 9)) {
          if (sd === pd || sd.endsWith(pd) || pd.endsWith(sd)) return true;
        }
      }
      return false;
    }) || null
  );
}

/**
 * Contrôleur des 5 nouveaux jeux 18+ :
 * 1. Confessions Anonymes (!confession)
 * 2. La Bouteille Hot (!bouteille)
 * 3. Compatibilité au Lit (!compatibilite)
 * 4. Green Flag / Red Flag (!flag)
 * 5. Chrono Express Hot (!chrono)
 */
export class SpicyGamesController {
  constructor(gameManager) {
    this.gm = gameManager;
  }

  async sendDM(player, text) {
    try {
      await this.gm.sendMessage(player.dmJid, text);
      return true;
    } catch {
      if (player.dmJid !== player.jid) {
        try {
          await this.gm.sendMessage(player.jid, text);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  }

  // =========================================================================
  // 15. CONFESSIONS ANONYMES 18+ (!confession)
  // =========================================================================
  async launchConfession(session) {
    session.players = session.participants.map((p) => ({
      jid: cleanJid(p.jid),
      dmJid: cleanJid(p.dmJid || p.jid),
      name: p.name || cleanJid(p.jid).split('@')[0],
    }));
    session.phase = 'collecting';
    session.confessions = new Map(); // playerJid -> text
    session.confessionResponses = new Set();
    session.currentConfessionIdx = 0;

    await this.gm.sendMessage(
      session.groupJid,
      `💌 *CONFESSIONS ANONYMES 18+ LANCÉ !* (${session.players.length} joueurs)\n\n` +
        `📩 *Vérifiez vos messages privés avec Yuri !*\n` +
        `Partagez une confession en privé si vous le souhaitez, ou répondez *passe* (⏳ *90 secondes*).\n` +
        `_Les textes sont affichés sans nom, mais leurs détails peuvent révéler l’auteur ; une bonne déduction le révèle. Évitez les noms et détails identifiants._`,
      session.players.map((p) => p.jid)
    );

    const [theme] = this.gm.pickFreshItems(
      session.groupJid,
      CONFESSION_THEMES,
      1,
      (t, idx) => `${idx}:${t}`
    );
    const themeLine = theme ? `\n💡 *Idée / Thème d'inspiration :* _${theme}_\n` : '\n';
    for (const p of session.players) {
      await this.sendDM(
        p,
        `💌 *CONFESSION ANONYME (${session.groupName})*\n\n` +
          `Si tu le souhaites, partage une confession ou un fantasme non explicite, sans nom ni détail identifiant.${themeLine}` +
          `🤫 _Elle sera publiée sans ton nom, mais les détails peuvent te faire reconnaître et une bonne déduction révélera l’auteur. Réponds *passe* si tu préfères ne rien partager (⏳ 90s)._`
      );
    }

    session.roundTimer = setTimeout(() => {
      this.startConfessionGuessing(session);
    }, 90 * 1000);
  }

  async startConfessionGuessing(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'collecting') return;
    this.gm.clearTimers(session);

    const list = shuffle(
      [...session.confessions.entries()].map(([authorJid, text]) => ({ authorJid, text }))
    );

    if (list.length < 2) {
      this.gm.sessions.delete(session.groupJid);
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ Pas assez de confessions reçues en privé (${list.length}/2 min). Partie annulée !`
      );
      return;
    }

    session.confessionQueue = list;
    session.currentConfessionIdx = 0;
    await this.sendNextConfession(session);
  }

  async sendNextConfession(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.currentConfessionIdx >= session.confessionQueue.length) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    session.phase = 'guessing';
    session.roundVotes = new Map();
    const item = session.confessionQueue[session.currentConfessionIdx];
    const numList = session.players.map((p, i) => `*${i + 1}.* ${mentionTag(p.jid)}`).join('\n');

    await this.gm.sendMessage(
      session.groupJid,
      `💌 *CONFESSION ANONYME ${session.currentConfessionIdx + 1}/${session.confessionQueue.length}*\n\n` +
        `🔥 _« ${item.text} »_\n\n` +
        `👀 *Qui a écrit ça ?*\n${numList}\n\n` +
        `👉 Vote par *chiffre* (1-${session.players.length}) ou *@mention* ! (⏳ 45s)`,
      session.players.map((p) => p.jid)
    );

    session.roundTimer = setTimeout(() => {
      this.resolveConfessionRound(session);
    }, 45 * 1000);
  }

  async resolveConfessionRound(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'guessing') return;
    this.gm.clearTimers(session);

    const item = session.confessionQueue[session.currentConfessionIdx];
    const winners = [];
    for (const [voterJid, guessedJid] of session.roundVotes.entries()) {
      if (voterJid !== item.authorJid && guessedJid === item.authorJid) {
        winners.push(voterJid);
        const voter = session.players.find((p) => p.jid === voterJid);
        const prev = session.scores.get(voterJid) || {
          name: voter?.name || voterJid.split('@')[0],
          points: 0,
          correct: 0,
        };
        prev.points += 1;
        prev.correct += 1;
        session.scores.set(voterJid, prev);
        await scoreRepository.recordCorrectAnswer({
          groupJid: session.groupJid,
          groupName: session.groupName,
          playerJid: voterJid,
          playerName: prev.name,
          gameType: 'confession',
          points: 1,
        });
      }
    }

    if (winners.length > 0) {
      await this.gm.sendMessage(
        session.groupJid,
        `🎭 *GRILLÉ(E) !* Cette confession venait bien de ${mentionTag(item.authorJid)} ! 🔥\n` +
          `🎯 *Bien vu (+1 pt) :* ${winners.map(mentionTag).join(', ')}`,
        [item.authorJid, ...winners]
      );
    } else {
      await this.gm.sendMessage(
        session.groupJid,
        `🕵️‍♂️ *MYSTÈRE TOTAL !* Personne n'a identifié l’auteur pendant cette manche.`
      );
    }

    session.currentConfessionIdx += 1;
    session.nextRoundTimer = setTimeout(() => {
      this.sendNextConfession(session);
    }, 2500);
  }

  // =========================================================================
  // 16. LA BOUTEILLE HOT (!bouteille)
  // =========================================================================
  async launchBottle(session) {
    session.turnNumber = 1;
    session.usedPrompts = new Set();
    await this.spinBottle(session);
  }

  async spinBottle(session) {
    this.gm.resetInactivityTimer(session, 480);
    const men = shuffle(session.participants.filter((p) => p.gender === 'H'));
    const women = shuffle(session.participants.filter((p) => p.gender === 'F'));
    let p1;
    let p2;
    if (men.length > 0 && women.length > 0) {
      // Priorise un duo mixte (1 Homme + 1 Femme) quand les deux sexes sont présents !
      const flip = Math.random() < 0.5;
      p1 = flip ? men[0] : women[0];
      p2 = flip ? women[0] : men[0];
    } else {
      const picked = shuffle(session.participants);
      p1 = picked[0];
      p2 = picked[1] || picked[0];
    }

    const pool = BOTTLE_DUO_PROMPTS.map((text, idx) => ({ id: `bot-${idx}`, text }));
    const [chosen] = this.gm.pickFreshItems(session.groupJid, pool, 1, (c) => c.id);

    await this.gm.sendMessage(
      session.groupJid,
      `🍾 *LA BOUTEILLE TOURNE… (Tour #${session.turnNumber})*\n\n` +
        `🎯 *Duo désigné :*\n` +
        `1️⃣ *Joueur 1 :* ${mentionTag(p1.jid)}\n` +
        `2️⃣ *Joueur 2 :* ${mentionTag(p2.jid)}\n\n` +
        `🔥 _${chosen.text}_\n\n` +
        `👉 Si le duo est partant, faites le défi puis tapez *\`suivant\`* (ou *\`valide\`*). Vous pouvez aussi passer sans gage !`,
      [p1.jid, p2.jid]
    );
  }

  // =========================================================================
  // 17. COMPATIBILITÉ AU LIT (!compatibilite — TOUTES COMBINAISONS H × F)
  // =========================================================================
  async launchCompatibility(session) {
    session.players = session.participants.map((p) => ({
      jid: cleanJid(p.jid),
      dmJid: cleanJid(p.dmJid || p.jid),
      name: p.name || cleanJid(p.jid).split('@')[0],
      gender: p.gender || null,
      answers: [],
    }));
    const qPool = COMPATIBILITY_QUESTIONS.map((item, idx) => ({ id: `cmp-${idx}`, ...item }));
    session.questions = this.gm.pickFreshItems(session.groupJid, qPool, 5, (q) => q.id);
    session.phase = 'answering';

    const menCount = session.players.filter((p) => p.gender === 'H').length;
    const womenCount = session.players.filter((p) => p.gender === 'F').length;
    const totalCombos = menCount * womenCount;

    await this.gm.sendMessage(
      session.groupJid,
      `🔥 *TEST DE COMPATIBILITÉ AU LIT LANCÉ !*\n` +
        `👥 *${session.players.length} inscrits* (${menCount} ♂️ × ${womenCount} ♀️ = *${totalCombos} combinaison${totalCombos > 1 ? 's' : ''}* à tester !)\n\n` +
        `📩 *Vérifiez vos messages privés avec Yuri !*\n` +
        `Répondez chacun aux mêmes 5 questions chaudes en privé (A, B, C ou D) — Yuri mélangera ensuite *toutes les combinaisons Homme × Femme* pour révéler les verdicts ! (⏳ 3 min)`,
      session.players.map((p) => p.jid)
    );

    for (const p of session.players) {
      await this.sendCompatQuestion(session, p);
    }

    session.roundTimer = setTimeout(() => {
      this.concludeCompatibility(session, true);
    }, 180 * 1000);
  }

  async sendCompatQuestion(session, player) {
    const idx = player.answers.length;
    if (idx >= session.questions.length) return;
    const item = session.questions[idx];
    const opts = item.options.map((o, i) => `*${OPTION_LETTERS[i]}.* ${o}`).join('\n');

    await this.sendDM(
      player,
      `🔥 *Compatibilité — Question ${idx + 1}/${session.questions.length}*\n\n` +
        `*${item.q}*\n\n${opts}\n\n👉 Réponds *A*, *B*, *C* ou *D* !`
    );
  }

  async concludeCompatibility(session, timedOut = false) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);
    this.gm.sessions.delete(session.groupJid);

    const answered = session.players.filter((p) => p.answers.length > 0);
    const men = shuffle(answered.filter((p) => p.gender === 'H'));
    const women = shuffle(answered.filter((p) => p.gender === 'F'));

    if (men.length === 0 || women.length === 0) {
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ Test de compatibilité annulé : il fallait au moins les réponses d'1 Homme et d'1 Femme en privé !`
      );
      return;
    }

    // Génère TOUTES les combinaisons possibles Homme × Femme (mélangées pour le suspense)
    const combos = [];
    for (const m of men) {
      for (const w of women) {
        const compared = Math.min(m.answers.length, w.answers.length);
        let matches = 0;
        for (let i = 0; i < compared; i++) {
          if (m.answers[i] === w.answers[i]) matches += 1;
        }
        const pct = compared > 0 ? Math.round((matches / compared) * 100) : 0;
        combos.push({ man: m, woman: w, matches, compared, pct });
      }
    }

    const verdictFor = (pct) => {
      if (pct >= 80) return '🔥 *ALCHIMIE EXPLOSIVE !* Faits pour passer la nuit ensemble 😏💋';
      if (pct >= 60) return '😈 *TRÈS CHAUD !* Grosse compatibilité, ça peut faire des étincelles !';
      if (pct >= 40) return '👀 *MOYEN MAIS CURIEUX !* Quelques compromis, mais la curiosité est là !';
      return '😂 *OPPOSÉS TOTAUX !* Les contraires s’attirent… ou pas !';
    };

    const mentions = [...new Set([...men.map((p) => p.jid), ...women.map((p) => p.jid)])];

    // Cas 1 seule combinaison (duel 1v1 classique)
    if (combos.length === 1) {
      const c = combos[0];
      await this.gm.sendMessage(
        session.groupJid,
        `🔥 *VERDICT COMPATIBILITÉ AU LIT*\n\n` +
          `💑 ${mentionTag(c.man.jid)} ♂️ ❤️ ${mentionTag(c.woman.jid)} ♀️\n` +
          `📊 Score : *${c.pct}%* (${c.matches}/${c.compared} réponses identiques${timedOut ? ' — fin du chrono' : ''})\n\n` +
          `${verdictFor(c.pct)}`,
        mentions
      );
      this.gm.sendMoodSticker(session.groupJid, c.pct >= 60 ? 'hot' : 'rire', { force: true });
      return;
    }

    // Cas multi-joueurs : affiche toutes les manches mélangées + Podium des meilleurs couples !
    const shuffledCombos = shuffle(combos);
    const roundLines = shuffledCombos.map(
      (c, idx) =>
        `*Manche ${idx + 1}/${shuffledCombos.length}* — ${mentionTag(c.man.jid)} ♂️ ❤️ ${mentionTag(c.woman.jid)} ♀️ : *${c.pct}%* (${c.matches}/${c.compared})\n` +
        `   ↳ ${verdictFor(c.pct)}`
    );

    const ranked = [...combos].sort((a, b) => b.pct - a.pct);
    const topLines = ranked
      .slice(0, 3)
      .map(
        (c, i) =>
          `${MEDALS[i] || '•'} ${mentionTag(c.man.jid)} ❤️ ${mentionTag(c.woman.jid)} — *${c.pct}%*`
      );

    await this.gm.sendMessage(
      session.groupJid,
      `🔥 *VERDICTS COMPATIBILITÉ AU LIT — TOUTES LES COMBINAISONS (${combos.length} manches)*${timedOut ? ' _(fin du chrono)_' : ''}\n\n` +
        `${roundLines.join('\n\n')}\n\n` +
        `━━━━━━━━━━━━━━━━━━\n` +
        `🏆 *PODIUM DES COUPLES LES PLUS COMPATIBLES :*\n` +
        `${topLines.join('\n')}`,
      mentions
    );
    this.gm.sendMoodSticker(session.groupJid, ranked[0].pct >= 60 ? 'hot' : 'rire', { force: true });
  }

  // =========================================================================
  // 18. GREEN FLAG / RED FLAG 18+ (!flag)
  // =========================================================================
  async sendFlagRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.currentIndex >= session.items.length) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    session.roundActive = true;
    session.roundVotes = new Map();
    const item = session.items[session.currentIndex];
    const roundLabel = `${session.currentIndex + 1}/${session.items.length}`;

    await this.gm.sendMessage(
      session.groupJid,
      `🚦 *GREEN FLAG ou RED FLAG ? (${roundLabel})*\n\n` +
        `🔥 _« ${item} »_\n\n` +
        `👉 Vote *\`green\`* (🟢 J'adore / ça m'excite) ou *\`red\`* (🔴 Tue-l'amour) ! (⏳ 35s)`
    );

    session.roundTimer = setTimeout(() => {
      this.resolveFlagRound(session);
    }, 35 * 1000);
  }

  async resolveFlagRound(session) {
    if (!this.gm.sessions.has(session.groupJid) || !session.roundActive) return;
    session.roundActive = false;
    this.gm.clearTimers(session);

    const greens = [];
    const reds = [];
    for (const [jid, vote] of session.roundVotes.entries()) {
      if (vote === 'green') greens.push(jid);
      else reds.push(jid);
    }

    const total = greens.length + reds.length;
    const gPct = total ? Math.round((greens.length / total) * 100) : 0;
    const rPct = total ? 100 - gPct : 0;

    await this.gm.sendMessage(
      session.groupJid,
      `📊 *Verdict du groupe :*\n` +
        `🟢 *Green Flag (${gPct}%) :* ${greens.length ? greens.map(mentionTag).join(', ') : '_Personne_'}\n` +
        `🔴 *Red Flag (${rPct}%) :* ${reds.length ? reds.map(mentionTag).join(', ') : '_Personne_'}`,
      [...greens, ...reds]
    );

    session.currentIndex += 1;
    session.nextRoundTimer = setTimeout(() => {
      this.sendFlagRound(session);
    }, 2500);
  }

  // =========================================================================
  // 19. CHRONO EXPRESS HOT — CITE 3... (!chrono)
  // =========================================================================
  async launchChrono(session) {
    session.participants = shuffle(session.participants);
    session.turnIndex = 0;
    session.turnNumber = 1;
    session.usedPrompts = new Set();
    await this.promptChronoPlayer(session);
  }

  async promptChronoPlayer(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    const player = session.participants[session.turnIndex % session.participants.length];
    const chronoPool = CHRONO_PROMPTS.map((text, idx) => ({ id: `chr-${idx}`, text }));
    const [chosen] = this.gm.pickFreshItems(session.groupJid, chronoPool, 1, (c) => c.id);
    session.currentTarget = player;
    session.awaitingValidation = true;

    const personalized = personalizeVoaPrompt(chosen.text, player, session.participants);
    const mentions = [...new Set([player.jid, ...personalized.extraMentions])];

    await this.gm.sendMessage(
      session.groupJid,
      `⚡ *CHRONO HOT — Tour #${session.turnNumber} pour ${mentionTag(player.jid)} !*\n\n` +
        `🔥 *${personalized.text}*\n\n` +
        `⏱️ *Tu as 25 secondes* pour balancer tes 3 réponses dans le chat !\n` +
        `_Un autre joueur tape *\`valide\`* (✅) ou *\`rate\`* (❌) pour passer au suivant !_`,
      mentions
    );

    this.gm.resetInactivityTimer(session, 300);
  }

  // =========================================================================
  // ROUTAGE DES MESSAGES PRIVÉS (CONFESSION & COMPATIBILITÉ)
  // =========================================================================
  async handlePrivateMessage(session, senderJid, senderAltJid, text) {
    const player = matchPlayer(session.players || [], senderJid, senderAltJid);
    if (!player) return false;

    if (session.type === 'confession' && session.phase === 'collecting') {
      const cleanText = (text || '').trim();
      const normalizedText = normalizeText(cleanText);
      if (['passe', 'je passe', 'passer', 'skip'].includes(normalizedText)) {
        session.confessions.delete(player.jid);
        session.confessionResponses.add(player.jid);
        await this.sendDM(player, `🛡️ C’est noté : tu passes, aucune confession ne sera publiée et il n’y a aucun gage.`);
        if (session.confessionResponses.size >= session.players.length) {
          await this.startConfessionGuessing(session);
        }
        return true;
      }
      if (cleanText.length < 4) {
        await this.sendDM(player, `⚠️ Écris une vraie confession (au moins quelques mots) !`);
        return true;
      }
      session.confessions.set(player.jid, cleanText.slice(0, 350));
      session.confessionResponses.add(player.jid);
      await this.sendDM(
        player,
        `✅ Confession enregistrée sans ton nom. Évite les détails identifiants ; une bonne déduction peut révéler l’auteur.`
      );
      if (session.confessionResponses.size >= session.players.length) {
        await this.startConfessionGuessing(session);
      }
      return true;
    }

    if (session.type === 'compatibilite' && session.phase === 'answering') {
      if (player.answers.length >= session.questions.length) {
        await this.sendDM(player, `✅ Tu as déjà répondu aux 5 questions ! On attend ton/ta partenaire…`);
        return true;
      }
      const norm = normalizeText(text);
      const m = norm.match(/^(?:(?:reponse|option|choix)\s+)?([abcd])$/);
      if (!m) {
        await this.sendDM(player, `⚠️ Réponds simplement par *A*, *B*, *C* ou *D* !`);
        return true;
      }
      player.answers.push(m[1].toUpperCase());

      if (player.answers.length < session.questions.length) {
        await this.sendCompatQuestion(session, player);
      } else {
        await this.sendDM(player, `✅ C'est tout bon ! Retourne dans le groupe pour découvrir votre score 🔥`);
        if (session.players.every((p) => p.answers.length >= session.questions.length)) {
          await this.concludeCompatibility(session, false);
        }
      }
      return true;
    }

    return false;
  }

  // =========================================================================
  // ROUTAGE DES MESSAGES DE GROUPE
  // =========================================================================
  async handleGroupMessage(session, playerJid, playerName, text, mentionedJids = [], messageKey = null) {
    const cleanSender = cleanJid(playerJid);
    const norm = normalizeText(text);

    if (session.type === 'confession' && session.phase === 'guessing') {
      let target = null;
      if (mentionedJids.length > 0) {
        target = session.players.find((p) => p.jid === cleanJid(mentionedJids[0]));
      } else if (/^\d+$/.test(norm)) {
        target = session.players[Number(norm) - 1];
      }
      if (!target) return false;

      session.roundVotes.set(cleanSender, target.jid);
      await this.gm.reactMessage(session.groupJid, messageKey, '✅');
      if (session.roundVotes.size >= session.players.length) {
        await this.resolveConfessionRound(session);
      }
      return true;
    }

    if (session.type === 'bouteille') {
      if (['suivant', 'valide', 'validee', 'je valide', 'c est valide', 'fait', 'next', 'tourner', 'tourne'].includes(norm)) {
        await this.gm.reactMessage(session.groupJid, messageKey, '🍾');
        session.turnNumber += 1;
        await this.spinBottle(session);
        return true;
      }
      return false;
    }

    if (session.type === 'flag') {
      let vote = null;
      if (['green', 'green flag', 'vert', 'g', 'oui', 'jadore', 'j adore'].includes(norm)) vote = 'green';
      else if (['red', 'red flag', 'rouge', 'r', 'non', 'beurk'].includes(norm)) vote = 'red';
      if (!vote) return false;

      session.roundVotes.set(cleanSender, vote);
      await this.gm.reactMessage(session.groupJid, messageKey, vote === 'green' ? '🟢' : '🔴');
      return true;
    }

    if (session.type === 'chrono') {
      const target = session.currentTarget;
      const isValidate = ['valide', 'validee', 'je valide', 'c est valide', 'ok', 'gg', 'reussi', 'suivant'].includes(norm);
      const isFail = ['rate', 'raté', 'echoue', 'perdu', 'refus', 'nul', 'temps ecoule'].includes(norm);
      if (!isValidate && !isFail) return false;
      if (target && cleanSender === target.jid && isValidate) {
        await this.gm.reactMessage(session.groupJid, messageKey, '🚫');
        return true;
      }

      if (isValidate && target) {
        await this.gm.reactMessage(session.groupJid, messageKey, '✅');
        const prev = session.scores.get(target.jid) || { name: target.name, points: 0, correct: 0 };
        prev.points += 1;
        prev.correct += 1;
        session.scores.set(target.jid, prev);
        await scoreRepository.recordCorrectAnswer({
          groupJid: session.groupJid,
          groupName: session.groupName,
          playerJid: target.jid,
          playerName: target.name,
          gameType: 'chrono',
          points: 1,
        });
      } else {
        await this.gm.reactMessage(session.groupJid, messageKey, '❌');
      }

      session.turnIndex = (session.turnIndex + 1) % session.participants.length;
      session.turnNumber += 1;
      await this.promptChronoPlayer(session);
      return true;
    }

    return false;
  }
}
