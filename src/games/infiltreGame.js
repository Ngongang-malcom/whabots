import { INFILTRE_WORD_PAIRS } from '../data/infiltreWords.js';
import { scoreRepository } from '../db/repository.js';
import { normalizeText, shuffle } from '../utils/normalize.js';

function mentionTag(jid) {
  return `@${String(jid || '').split('@')[0]}`;
}

function cleanJid(jid) {
  return String(jid || '').replace(/:\d+@/, '@');
}

export function getAliveInfiltrePlayers(session) {
  return session.players.filter((p) => p.alive);
}

export function checkInfiltreWinner(session) {
  const alive = getAliveInfiltrePlayers(session);
  const spies = alive.filter((p) => p.isInfiltre);
  const civilians = alive.filter((p) => !p.isInfiltre);

  if (spies.length === 0) return 'civils';
  if (spies.length >= civilians.length || alive.length <= 2) return 'infiltre';
  return null;
}

/**
 * Contrôleur complet du jeu "L'Infiltré" (Civils vs Infiltré uniquement, sans Mr. White).
 */
export class InfiltreController {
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

  pickWordPair(groupJid) {
    const recent = this.gm.getRecentIds(groupJid);
    const pool = INFILTRE_WORD_PAIRS.map((pair, idx) => ({
      id: `inf-${idx}`,
      pair,
    }));
    const fresh = pool.filter((p) => !recent.has(p.id));
    const chosen = shuffle(fresh.length > 0 ? fresh : pool)[0];
    this.gm.rememberQuestionId(groupJid, chosen.id);

    // Randomise quel mot va aux Civils vs à l'Infiltré
    const flip = Math.random() < 0.5;
    return {
      civilWord: flip ? chosen.pair[0] : chosen.pair[1],
      infiltreWord: flip ? chosen.pair[1] : chosen.pair[0],
    };
  }

  async launchGame(session) {
    const { civilWord, infiltreWord } = this.pickWordPair(session.groupJid);
    session.civilWord = civilWord;
    session.infiltreWord = infiltreWord;
    session.roundNumber = 0;

    const spyCount = session.participants.length >= 7 ? 2 : 1;
    const shuffledParticipants = shuffle(session.participants);
    const spyJids = new Set(shuffledParticipants.slice(0, spyCount).map((p) => cleanJid(p.jid)));

    session.players = session.participants.map((p) => {
      const jid = cleanJid(p.jid);
      const isInfiltre = spyJids.has(jid);
      return {
        jid,
        dmJid: cleanJid(p.dmJid || p.jid),
        name: p.name || jid.split('@')[0],
        isInfiltre,
        word: isInfiltre ? infiltreWord : civilWord,
        alive: true,
      };
    });

    await this.gm.sendMessage(
      session.groupJid,
      `🕵️‍♂️ *L'INFILTRÉ LANCÉ !* (${session.players.length} joueurs • *${spyCount} Infiltré${spyCount > 1 ? 's' : ''}*)\n\n` +
        `📩 *Je viens d'envoyer à chacun son rôle et son mot secret en message privé !*\n` +
        `🤫 _Ne montre ton message privé à personne — que le bluff commence !_`,
      session.players.map((p) => p.jid)
    );

    for (const p of session.players) {
      const dmText = p.isInfiltre
        ? `🕵️‍♂️ *L'INFILTRÉ (${session.groupName})*\n\n` +
          `🚨 *TU ES L'INFILTRÉ !*\n` +
          `🔑 Ton mot secret est : *${p.word.toUpperCase()}*\n\n` +
          `🤫 _Les Civils ont un autre mot très proche du tien ! Écoute leurs indices, bluffe pour ne pas te faire griller et survis jusqu'au bout !_`
        : `🕵️‍♂️ *L'INFILTRÉ (${session.groupName})*\n\n` +
          `🧑‍🤝‍🧑 *Tu es CIVIL !*\n` +
          `🔑 Ton mot secret est : *${p.word.toUpperCase()}*\n\n` +
          `🤫 _Retourne dans le groupe ! À ton tour, donne un indice court sans jamais prononcer ce mot et démasque l'Infiltré !_`;
      await this.sendDM(p, dmText);
    }

    await this.startClueRound(session);
  }

  async startClueRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    session.roundNumber += 1;
    session.phase = 'clues';
    session.cluesThisRound = [];

    const alive = getAliveInfiltrePlayers(session);
    let order = shuffle(alive);
    // Au 1er tour, évite de faire passer l'Infiltré en tout premier pour que ce soit juste
    if (session.roundNumber === 1 && order[0]?.isInfiltre) {
      const firstCivilIdx = order.findIndex((p) => !p.isInfiltre);
      if (firstCivilIdx > 0) {
        [order[0], order[firstCivilIdx]] = [order[firstCivilIdx], order[0]];
      }
    }

    session.clueOrder = order;
    session.clueIndex = 0;

    await this.gm.sendMessage(
      session.groupJid,
      `🗣️ *MANCHE #${session.roundNumber} — TOUR DES INDICES !*\n` +
        `Chacun son tour va donner *1 indice court* (1 à 4 mots max) sans dire son mot secret.`
    );

    await this.promptNextClue(session);
  }

  async promptNextClue(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'clues') return;
    this.gm.clearTimers(session);

    if (session.clueIndex >= session.clueOrder.length) {
      await this.startVotePhase(session);
      return;
    }

    const active = session.clueOrder[session.clueIndex];
    await this.gm.sendMessage(
      session.groupJid,
      `👉 *Indice (${session.clueIndex + 1}/${session.clueOrder.length})* — C'est à ${mentionTag(active.jid)} !\n` +
        `_Écris ton indice court dans le chat (⏳ 45s)._`,
      [active.jid]
    );

    session.roundTimer = setTimeout(async () => {
      if (session.phase !== 'clues') return;
      const cur = session.clueOrder[session.clueIndex];
      if (!cur) return;
      session.cluesThisRound.push({ jid: cur.jid, name: cur.name, clue: '_(aucun indice — temps écoulé)_' });
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ Temps écoulé pour ${mentionTag(cur.jid)} ! On passe au joueur suivant.`,
        [cur.jid]
      );
      session.clueIndex += 1;
      await this.promptNextClue(session);
    }, 45 * 1000);
  }

  async startVotePhase(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    session.phase = 'vote';
    session.dayVotes = new Map();
    const alive = getAliveInfiltrePlayers(session);
    session.voteTargets = alive;

    const recap = session.cluesThisRound
      .map((c) => `• ${mentionTag(c.jid)} : *« ${c.clue} »*`)
      .join('\n');
    const voteList = alive.map((p, idx) => `*${idx + 1}.* ${mentionTag(p.jid)}`).join('\n');

    await this.gm.sendMessage(
      session.groupJid,
      `📋 *RÉCAPITULATIF DES INDICES (Manche #${session.roundNumber}) :*\n${recap}\n\n` +
        `━━━━━━━━━━━━━━━━━━\n` +
        `⚖️ *DÉBAT & VOTE — Qui est l'Infiltré ?*\n` +
        `${voteList}\n\n` +
        `👉 Vote en tapant le *chiffre* (ex: \`2\`), *@mention*, ou *\`passer\`*.\n` +
        `⏳ *90 secondes* (se termine dès que tous les survivants ont voté).`,
      alive.map((p) => p.jid)
    );

    session.roundTimer = setTimeout(() => {
      this.resolveVote(session);
    }, 90 * 1000);
  }

  async resolveVote(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'vote') return;
    this.gm.clearTimers(session);

    const tally = new Map();
    for (const targetJid of session.dayVotes.values()) {
      if (targetJid === 'SKIP') continue;
      tally.set(targetJid, (tally.get(targetJid) || 0) + 1);
    }

    const sorted = [...tally.entries()].sort((a, b) => b[1] - a[1]);
    const isTie = sorted.length >= 2 && sorted[0][1] === sorted[1][1];

    if (sorted.length === 0 || isTie) {
      await this.gm.sendMessage(
        session.groupJid,
        `⚖️ *Verdict du vote :* ${isTie ? 'Égalité parfaite !' : 'Aucun vote décisif !'}\n` +
          `Personne n'est éliminé sur cette manche — on repart pour un nouveau tour d'indices !`
      );
      await this.startClueRound(session);
      return;
    }

    const [eliminatedJid, voteCount] = sorted[0];
    const victim = session.players.find((p) => p.jid === eliminatedJid && p.alive);
    if (!victim) {
      await this.startClueRound(session);
      return;
    }

    victim.alive = false;
    const roleBanner = victim.isInfiltre
      ? `🕵️‍♂️ *C'ÉTAIT BIEN L'INFILTRÉ !* 🎯`
      : `😱 *ERREUR !* ${mentionTag(victim.jid)} était un simple *CIVIL* !`;

    await this.gm.sendMessage(
      session.groupJid,
      `🔥 *RÉSULTAT DU VOTE !*\n\n` +
        `${mentionTag(victim.jid)} est éliminé(e) avec *${voteCount} vote${voteCount > 1 ? 's' : ''}* !\n` +
        `${roleBanner}`,
      [victim.jid]
    );

    const winner = checkInfiltreWinner(session);
    if (winner) {
      await this.concludeGame(session, winner);
      return;
    }

    await this.startClueRound(session);
  }

  async handleGroupMessage(session, playerJid, text, mentionedJids = [], messageKey = null) {
    const cleanSender = cleanJid(playerJid);
    const trimmed = (text || '').trim();
    const norm = normalizeText(trimmed);

    // 1. Phase INDICES (uniquement le joueur actif du tour)
    if (session.phase === 'clues') {
      const active = session.clueOrder[session.clueIndex];
      if (!active || active.jid !== cleanSender) return false;

      const words = norm.split(' ').filter(Boolean);
      if (words.length === 0 || words.length > 6 || trimmed.length > 55) {
        await this.gm.sendMessage(
          session.groupJid,
          `⚠️ ${mentionTag(active.jid)}, donne un indice court (1 à 4 mots max) !`,
          [active.jid]
        );
        return true;
      }

      // Interdit de révéler directement un des deux mots secrets
      const normCivil = normalizeText(session.civilWord);
      const normSpy = normalizeText(session.infiltreWord);
      if (
        (normCivil.length >= 3 && norm.includes(normCivil)) ||
        (normSpy.length >= 3 && norm.includes(normSpy))
      ) {
        await this.gm.reactMessage(session.groupJid, messageKey, '🚫');
        await this.gm.sendMessage(
          session.groupJid,
          `🚫 ${mentionTag(active.jid)}, tu ne peux pas écrire le mot secret directement ! Donne un autre indice.`,
          [active.jid]
        );
        return true;
      }

      await this.gm.reactMessage(session.groupJid, messageKey, '✅');
      session.cluesThisRound.push({ jid: active.jid, name: active.name, clue: trimmed });
      session.clueIndex += 1;
      await this.promptNextClue(session);
      return true;
    }

    // 2. Phase VOTE (seuls les survivants votent)
    if (session.phase === 'vote') {
      const voter = session.players.find((p) => p.jid === cleanSender && p.alive);
      if (!voter) return false;

      if (['passer', 'blanc', 'vote blanc', 'skip', 'personne'].includes(norm)) {
        session.dayVotes.set(voter.jid, 'SKIP');
        await this.gm.reactMessage(session.groupJid, messageKey, '✅');
        if (session.dayVotes.size >= getAliveInfiltrePlayers(session).length) {
          await this.resolveVote(session);
        }
        return true;
      }

      let target = null;
      if (mentionedJids.length > 0) {
        target = session.voteTargets.find((p) => p.jid === cleanJid(mentionedJids[0]));
      } else {
        const m = norm.match(/^(?:(?:vote|voter|numero)\s+)?(\d+)$/);
        if (m) target = session.voteTargets[Number(m[1]) - 1];
      }
      if (!target) return false;

      session.dayVotes.set(voter.jid, target.jid);
      await this.gm.reactMessage(session.groupJid, messageKey, '✅');

      if (session.dayVotes.size >= getAliveInfiltrePlayers(session).length) {
        await this.resolveVote(session);
      }
      return true;
    }

    return false;
  }

  async concludeGame(session, winnerTeam) {
    this.gm.clearTimers(session);
    this.gm.sessions.delete(session.groupJid);

    const winners = session.players.filter((p) =>
      winnerTeam === 'infiltre' ? p.isInfiltre : !p.isInfiltre
    );

    for (const w of winners) {
      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: w.jid,
        playerName: w.name,
        gameType: 'infiltre',
        points: 2,
      });
    }

    const revealLines = session.players.map(
      (p) =>
        `${p.alive ? '🟢' : '💀'} ${mentionTag(p.jid)} — ${p.isInfiltre ? '🕵️‍♂️ *Infiltré*' : '🧑‍🤝‍🧑 Civil'} (_${p.word}_)`
    );

    const headline =
      winnerTeam === 'infiltre'
        ? `🕵️‍♂️🔥 *VICTOIRE DE L'INFILTRÉ !*\nIl/elle vous a tous bernés jusqu'au bout !`
        : `🎉✅ *VICTOIRE DES CIVILS !*\nL'Infiltré a été démasqué !`;

    await this.gm.sendMessage(
      session.groupJid,
      `${headline}\n\n` +
        `🔑 *Mot des Civils :* *${session.civilWord}*\n` +
        `🕵️‍♂️ *Mot de l'Infiltré :* *${session.infiltreWord}*\n\n` +
        `🎭 *Révélation :*\n${revealLines.join('\n')}\n\n` +
        `🏆 *+2 pts* pour chaque vainqueur !`,
      session.players.map((p) => p.jid)
    );
    this.gm.sendMoodSticker(session.groupJid, 'bravo', { force: true });
  }
}
