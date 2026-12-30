import {
  BAC_CATEGORIES,
  BAC_LETTERS,
  BOMBE_SYLLABLES,
  CHAINE_STARTER_WORDS,
  PAROLES_BANK,
  PROCES_GAGES,
  PROCES_SCENARIOS,
  QUITTE_QUESTIONS,
  THERMO_SCENARIOS,
} from '../data/extraTenGames.js';
import { yuriBrain } from '../ai/yuriBrain.js';
import { scoreRepository } from '../db/repository.js';
import { isAnswerMatch, normalizeText, shuffle } from '../utils/normalize.js';

const cleanJid = (jid) => String(jid || '').replace(/:\d+@/, '@');
const mentionTag = (jid) => `@${cleanJid(jid).split('@')[0]}`;

/**
 * Contrôleur des 10 jeux additionnels (#31 à #40) :
 * - 31 : Le Procès Hot (!proces)
 * - 32 : Thermomètre du Désir (!thermo)
 * - 33 : Match Secret (!match)
 * - 34 : Baccalauréat Express (!bac)
 * - 35 : Chaîne de Mots (!chaine)
 * - 36 : La Bombe (!bombe)
 * - 37 : Finis les Paroles (!paroles)
 * - 38 : Dés Menteurs (!des)
 * - 39 : Pierre-Feuille-Ciseaux (!pfc)
 * - 40 : Quitte ou Double (!quitte)
 */
export class ExtraTenGamesController {
  constructor(gameManager) {
    this.gm = gameManager;
  }

  /**
   * Crédite un joueur dans la session courante et dans Supabase.
   */
  async awardPoints(session, playerJid, playerName, points) {
    const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
    prev.points += points;
    prev.correct += 1;
    session.scores.set(playerJid, prev);
    await scoreRepository.recordCorrectAnswer({
      groupJid: session.groupJid,
      groupName: session.groupName,
      playerJid,
      playerName,
      gameType: session.type,
      points,
    });
  }

  /**
   * Crée un lobby multi-joueurs standard (minPlayers) pour les jeux à participants.
   */
  async startPlayerLobby(groupJid, groupName, hostJid, hostName, hostAltJid, opts) {
    if (!(await this.gm.ensureGameAllowed(groupJid, opts.type))) return null;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return null;

    const cleanHost = cleanJid(hostJid);
    const cleanDm = cleanJid(hostAltJid || hostJid);
    const session = {
      type: opts.type,
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: opts.minPlayers,
      participants: [{ jid: cleanHost, dmJid: cleanDm, name: hostName }],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
      ...opts.extra,
    };

    await this.gm.enterReadyLobby(
      session,
      `${opts.banner}\n` +
        `👥 Écris *moi* pour rejoindre (min ${opts.minPlayers} joueurs), puis *prêt* pour lancer !`,
      [cleanHost]
    );
    return session;
  }

  /**
   * Gère l'inscription `moi` dans un lobby multi-joueurs.
   */
  async handleLobbyJoin(session, playerJid, playerName, playerAltJid = '') {
    const clean = cleanJid(playerJid);
    if (session.participants.some((p) => p.jid === clean)) {
      await this.gm.sendMessage(session.groupJid, `✅ ${mentionTag(clean)}, tu es déjà inscrit(e) !`, [clean]);
      return true;
    }
    session.participants.push({
      jid: clean,
      dmJid: cleanJid(playerAltJid || playerJid),
      name: playerName,
    });
    await this.gm.sendMessage(
      session.groupJid,
      `➕ ${mentionTag(clean)} rejoint la partie ! (${session.participants.length} joueurs)`,
      [clean]
    );
    return true;
  }

  // =========================================================================
  // 31. LE PROCÈS HOT (!proces)
  // =========================================================================
  async startProces(groupJid, groupName, hostJid, hostName, hostAltJid = '', rounds = 3) {
    await this.startPlayerLobby(groupJid, groupName, hostJid, hostName, hostAltJid, {
      type: 'proces',
      minPlayers: 2,
      banner: `⚖️🔥 *LE PROCÈS HOT PRÉPARÉ !* (${rounds} manches)\nUn accusé, un dossier compromettant, et le groupe tranche : *Coupable* ou *Innocent* !`,
      extra: {
        totalRounds: Math.min(Math.max(1, rounds), 30),
        currentRound: 0,
        phase: 'lobby', // 'voting'
        accused: null,
        votes: new Map(),
      },
    });
  }

  async nextProcesRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.currentRound >= session.totalRounds) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    session.currentRound += 1;
    session.roundActive = true;
    session.phase = 'voting';
    session.votes = new Map();
    const accused = session.participants[(session.currentRound - 1) % session.participants.length];
    session.accused = accused;
    const [scenario] = this.gm.pickFreshItems(session.groupJid, PROCES_SCENARIOS, 1, (s, i) => `proc:${i}:${s}`);

    this.gm.resetInactivityTimer(session, 180);
    await this.gm.sendMessage(
      session.groupJid,
      `⚖️🔥 *PROCÈS HOT — MANCHE ${session.currentRound}/${session.totalRounds}*\n\n` +
        `👤 *Accusé(e) :* ${mentionTag(accused.jid)}\n` +
        `📜 *Chef d'accusation :* D’après nos sources, il/elle est accusé(e) d’*${scenario}*\n\n` +
        `🗳️ Débats ouverts ! Votez *coupable* 🔥 ou *innocent* 😇 (⏳ 45s) !`,
      [accused.jid]
    );

    session.roundTimer = setTimeout(() => this.resolveProcesRound(session), 45000);
  }

  async handleProcesMessage(session, playerJid, playerName, text, messageKey) {
    if (session.phase !== 'voting') return false;
    const clean = cleanJid(playerJid);
    if (clean === session.accused?.jid) return false;
    const norm = normalizeText(text);

    let vote = null;
    if (norm === 'coupable' || norm === '1' || norm === '🔥') vote = 'coupable';
    else if (norm === 'innocent' || norm === 'innocente' || norm === '2' || norm === '😇') vote = 'innocent';
    if (!vote) return false;

    session.votes.set(clean, { name: playerName, vote });
    await this.gm.reactMessage(session.groupJid, messageKey, vote === 'coupable' ? '🔥' : '😇');

    const eligibleVoters = session.participants.filter((p) => p.jid !== session.accused?.jid).length;
    if (session.votes.size >= Math.max(1, eligibleVoters)) {
      await this.resolveProcesRound(session);
    }
    return true;
  }

  async resolveProcesRound(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'voting') return;
    session.phase = 'resolved';
    this.gm.clearTimers(session);

    let guilty = 0;
    let innocent = 0;
    for (const v of session.votes.values()) {
      if (v.vote === 'coupable') guilty += 1;
      else innocent += 1;
    }

    const accused = session.accused;
    if (guilty >= innocent && guilty > 0) {
      const [gage] = this.gm.pickFreshItems(session.groupJid, PROCES_GAGES, 1, (g, i) => `pg:${i}:${g}`);
      for (const [vJid, v] of session.votes.entries()) {
        if (v.vote === 'coupable') await this.awardPoints(session, vJid, v.name, 1);
      }
      await this.gm.sendMessage(
        session.groupJid,
        `🔨🔥 *VERDICT : COUPABLE !* (${guilty} 🔥 vs ${innocent} 😇)\n\n` +
          `${mentionTag(accused.jid)}, voici ton gage :\n👉 _${gage}_\n\n` +
          `_(+1 pt pour les accusateurs)_`,
        [accused.jid]
      );
    } else {
      await this.awardPoints(session, accused.jid, accused.name, 2);
      await this.gm.sendMessage(
        session.groupJid,
        `⚖️😇 *VERDICT : ACQUITTÉ(E) !* (${innocent} 😇 vs ${guilty} 🔥)\n` +
          `${mentionTag(accused.jid)} s’en sort avec *+2 pts* !`,
        [accused.jid]
      );
    }

    session.nextRoundTimer = setTimeout(() => this.nextProcesRound(session), 3000);
  }

  // =========================================================================
  // 32. THERMOMÈTRE DU DÉSIR (!thermo)
  // =========================================================================
  async startThermo(groupJid, groupName, hostJid, hostName, hostAltJid = '', rounds = 3) {
    await this.startPlayerLobby(groupJid, groupName, hostJid, hostName, hostAltJid, {
      type: 'thermo',
      minPlayers: 2,
      banner: `🌡️🔥 *THERMOMÈTRE DU DÉSIR PRÉPARÉ !* (${rounds} manches)\nUn joueur fixe en secret son niveau d'audace (1 à 10) en MP, les autres devinent !`,
      extra: {
        totalRounds: Math.min(Math.max(1, rounds), 30),
        currentRound: 0,
        phase: 'lobby', // 'waiting_dm' | 'guessing'
        master: null,
        secretLevel: null,
        scenario: '',
        guesses: new Map(),
      },
    });
  }

  async nextThermoRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.currentRound >= session.totalRounds) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    session.currentRound += 1;
    session.roundActive = true;
    session.phase = 'waiting_dm';
    session.secretLevel = null;
    session.guesses = new Map();
    const master = session.participants[(session.currentRound - 1) % session.participants.length];
    session.master = master;
    const [scenario] = this.gm.pickFreshItems(session.groupJid, THERMO_SCENARIOS, 1, (s, i) => `th:${i}:${s}`);
    session.scenario = scenario;

    this.gm.resetInactivityTimer(session, 180);
    await this.gm.sendMessage(
      session.groupJid,
      `🌡️🔥 *THERMOMÈTRE — MANCHE ${session.currentRound}/${session.totalRounds}*\n\n` +
        `👤 *Maître du Thermo :* ${mentionTag(master.jid)}\n` +
        `💬 *Scénario :* _« ${scenario} »_\n\n` +
        `📩 ${mentionTag(master.jid)}, choisis ton degré de température de *1 à 10* en MP à Yuri (⏳ 45s) !`,
      [master.jid]
    );

    await this.gm.spicy.sendDM(
      master,
      `🌡️ *THERMOMÈTRE DU DÉSIR (${session.groupName})*\n\n` +
        `Scénario : _« ${scenario} »_\n\n` +
        `Réponds par un chiffre de *1 à 10* (1 = glacial 🧊, 10 = brûlant 🔥) !`
    );

    session.roundTimer = setTimeout(async () => {
      if (session.phase === 'waiting_dm') {
        session.secretLevel = Math.floor(Math.random() * 10) + 1;
        await this.openThermoGuessing(session, true);
      }
    }, 45000);
  }

  async openThermoGuessing(session, autoPicked = false) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'waiting_dm') return;
    session.phase = 'guessing';
    this.gm.clearTimers(session);

    await this.gm.sendMessage(
      session.groupJid,
      `🌡️ *NIVEAU VERROUILLÉ ${autoPicked ? '(auto) ' : ''}!*\n` +
        `À combien ${mentionTag(session.master.jid)} a monté le thermomètre ?\n` +
        `👉 Envoyez un chiffre de *1 à 10* dans le groupe (⏳ 45s) !`,
      [session.master.jid]
    );

    session.roundTimer = setTimeout(() => this.resolveThermoRound(session), 45000);
  }

  async handleThermoDM(session, senderJid, senderAltJid, text) {
    if (session.phase !== 'waiting_dm' || !session.master) return false;
    const s1 = cleanJid(senderJid);
    const s2 = cleanJid(senderAltJid);
    if (s1 !== session.master.jid && s2 !== session.master.jid && s1 !== session.master.dmJid && s2 !== session.master.dmJid) {
      return false;
    }
    const num = Number.parseInt(text.trim(), 10);
    if (Number.isNaN(num) || num < 1 || num > 10) {
      await this.gm.spicy.sendDM(session.master, '⚠️ Envoie un chiffre entre *1* et *10* !');
      return true;
    }
    session.secretLevel = num;
    await this.gm.spicy.sendDM(session.master, `✅ Niveau *${num}/10* enregistré !`);
    await this.openThermoGuessing(session, false);
    return true;
  }

  async handleThermoGuess(session, playerJid, playerName, text, messageKey) {
    if (session.phase !== 'guessing') return false;
    const clean = cleanJid(playerJid);
    if (clean === session.master?.jid) return false;
    const num = Number.parseInt(text.trim(), 10);
    if (Number.isNaN(num) || num < 1 || num > 10) return false;

    session.guesses.set(clean, { name: playerName, value: num });
    await this.gm.reactMessage(session.groupJid, messageKey, '🌡️');

    const othersCount = Math.max(1, session.participants.length - 1);
    if (session.guesses.size >= othersCount) {
      await this.resolveThermoRound(session);
    }
    return true;
  }

  async resolveThermoRound(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'guessing') return;
    session.phase = 'resolved';
    this.gm.clearTimers(session);

    const target = session.secretLevel;
    let bestDiff = Infinity;
    const winners = [];
    for (const [jid, g] of session.guesses.entries()) {
      const diff = Math.abs(g.value - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        winners.length = 0;
        winners.push({ jid, ...g });
      } else if (diff === bestDiff) {
        winners.push({ jid, ...g });
      }
    }

    const pts = bestDiff === 0 ? 3 : 2;
    for (const w of winners) {
      await this.awardPoints(session, w.jid, w.name, pts);
    }

    const winText =
      winners.length > 0
        ? winners.map((w) => `${mentionTag(w.jid)} (${w.value}/10)`).join(', ') + ` gagne(nt) *+${pts} pts* !`
        : '_Personne n’a deviné à temps._';

    await this.gm.sendMessage(
      session.groupJid,
      `🌡️🔥 *RÉSULTAT DU THERMOMÈTRE : ${target}/10 !*\n` +
        `🏆 ${winText}`,
      winners.map((w) => w.jid)
    );

    session.nextRoundTimer = setTimeout(() => this.nextThermoRound(session), 3000);
  }

  // =========================================================================
  // 33. MATCH SECRET (!match)
  // =========================================================================
  async startMatch(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    await this.startPlayerLobby(groupJid, groupName, hostJid, hostName, hostAltJid, {
      type: 'match',
      minPlayers: 3,
      banner: `💌🔥 *MATCH SECRET PRÉPARÉ !*\nChacun envoie en MP son crush du groupe. Seuls les matchs mutuels sont révélés !`,
      extra: {
        phase: 'lobby', // 'collecting'
        choices: new Map(), // chooserJid -> targetJid | null
        optionsMap: new Map(), // chooserJid -> Array<{ idx, player }>
      },
    });
  }

  async launchMatch(session) {
    session.roundActive = true;
    session.phase = 'collecting';
    session.choices = new Map();
    session.optionsMap = new Map();
    this.gm.resetInactivityTimer(session, 180);

    await this.gm.sendMessage(
      session.groupJid,
      `💌🔥 *MATCH SECRET LANCÉ !*\n\n` +
        `📩 Yuri vient d’envoyer à chacun la liste en MP.\n` +
        `Choisissez secrètement la personne qui vous attire (⏳ 45s) !`
    );

    for (const p of session.participants) {
      const others = session.participants.filter((o) => o.jid !== p.jid);
      session.optionsMap.set(p.jid, others);
      const list = others.map((o, i) => `${i + 1}. ${o.name}`).join('\n');
      await this.gm.spicy.sendDM(
        p,
        `💌 *MATCH SECRET (${session.groupName})*\n\n` +
          `Qui te fait craquer dans cette partie ? Réponds par le *numéro* (ou *0* pour ne choisir personne) :\n\n` +
          `${list}\n\n` +
          `🤫 _Secret garanti : rien ne sera révélé s’il n’y a pas match mutuel._`
      );
    }

    session.roundTimer = setTimeout(() => this.resolveMatch(session), 45000);
  }

  async handleMatchDM(session, senderJid, senderAltJid, text) {
    if (session.phase !== 'collecting') return false;
    const s1 = cleanJid(senderJid);
    const s2 = cleanJid(senderAltJid);
    const player = session.participants.find(
      (p) => p.jid === s1 || p.jid === s2 || p.dmJid === s1 || p.dmJid === s2
    );
    if (!player) return false;

    const others = session.optionsMap.get(player.jid) || [];
    const num = Number.parseInt(text.trim(), 10);
    if (Number.isNaN(num) || num < 0 || num > others.length) {
      await this.gm.spicy.sendDM(player, `⚠️ Réponds par un numéro entre *0* et *${others.length}*.`);
      return true;
    }

    const picked = num === 0 ? null : others[num - 1];
    session.choices.set(player.jid, picked ? picked.jid : null);
    await this.gm.spicy.sendDM(
      player,
      picked ? `💘 Choix secret enregistré pour *${picked.name}* !` : `🤐 Aucun crush sélectionné pour cette manche.`
    );

    if (session.choices.size >= session.participants.length) {
      await this.resolveMatch(session);
    }
    return true;
  }

  async resolveMatch(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'collecting') return;
    session.phase = 'resolved';
    this.gm.clearTimers(session);

    const matchedPairs = [];
    const seen = new Set();
    const mentions = [];

    for (const [a, b] of session.choices.entries()) {
      if (!b) continue;
      if (session.choices.get(b) === a) {
        const key = [a, b].sort().join('|');
        if (!seen.has(key)) {
          seen.add(key);
          const pa = session.participants.find((p) => p.jid === a);
          const pb = session.participants.find((p) => p.jid === b);
          if (pa && pb) {
            matchedPairs.push([pa, pb]);
            mentions.push(pa.jid, pb.jid);
            await this.awardPoints(session, pa.jid, pa.name, 3, true);
            await this.awardPoints(session, pb.jid, pb.name, 3, true);
          }
        }
      }
    }

    if (matchedPairs.length === 0) {
      await this.gm.sendMessage(
        session.groupJid,
        `💌 *FIN DU MATCH SECRET !*\n\n😶 Aucun match mutuel cette fois-ci… les cœurs restent bien cachés !`
      );
    } else {
      const lines = matchedPairs.map(([a, b]) => `💘 ${mentionTag(a.jid)} × ${mentionTag(b.jid)} (*+3 pts chacun*)`);
      await this.gm.sendMessage(
        session.groupJid,
        `💌🔥 *MATCHS SECRETS RÉVÉLÉS !*\n\n${lines.join('\n')}\n\n_Yuri valide la tension électrique !_`,
        mentions
      );
    }

    await this.gm.finishGame(session.groupJid);
  }

  // =========================================================================
  // 34. BACCALAURÉAT EXPRESS (!bac)
  // =========================================================================
  async startBac(groupJid, groupName, rounds = 26) {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'bac'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const totalRounds = Math.min(Math.max(1, rounds), 30);
    const letterDeck = shuffle([...BAC_LETTERS]);
    while (letterDeck.length < totalRounds) {
      letterDeck.push(...shuffle([...BAC_LETTERS]));
    }

    const session = {
      type: 'bac',
      status: 'waiting_ready',
      groupJid,
      groupName,
      totalRounds,
      letterDeck,
      currentRound: 0,
      letter: null,
      categories: [],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.gm.enterReadyLobby(
      session,
      `🗺️ *BACCALAURÉAT EXPRESS PRÉPARÉ !* (${session.totalRounds} manches)\nTrouve 3 mots commençant par la lettre tirée !`
    );
  }

  async nextBacRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.currentRound >= session.totalRounds) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    session.currentRound += 1;
    session.roundActive = true;
    const letter =
      session.letterDeck?.[session.currentRound - 1] ||
      this.gm.pickFreshItems(session.groupJid, BAC_LETTERS, 1, (l) => `bac:${l}`)[0];
    session.letter = letter;
    session.categories = shuffle(BAC_CATEGORIES).slice(0, 3);
    this.gm.resetInactivityTimer(session, 180);

    await this.gm.sendMessage(
      session.groupJid,
      `🗺️ *BAC EXPRESS — MANCHE ${session.currentRound}/${session.totalRounds}*\n\n` +
        `🔤 *Lettre :* *${letter}*\n` +
        `📋 *Catégories :*\n` +
        session.categories.map((c, i) => `${i + 1}. ${c}`).join('\n') +
        `\n\n👉 Envoie 3 mots commençant par *${letter}* séparés par des virgules ou espaces (⏳ 45s) !`
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive) return;
      session.roundActive = false;
      await this.gm.sendMessage(session.groupJid, `⏰ Temps écoulé pour la lettre *${letter}* !`);
      session.nextRoundTimer = setTimeout(() => this.nextBacRound(session), 2500);
    }, 45000);
  }

  async handleBacGuess(session, playerJid, playerName, text, messageKey) {
    if (!session.roundActive || !session.letter) return false;
    const words = text
      .split(/[,;\n/|]+|\s+/)
      .map((w) => normalizeText(w))
      .filter((w) => w.length >= 2);
    if (words.length < 3) return false;

    const targetLetter = normalizeText(session.letter);
    const uniqueWords = [...new Set(words.slice(0, 3))];
    if (uniqueWords.length < 3) return false;
    if (!uniqueWords.every((w) => w.startsWith(targetLetter))) return false;

    session.roundActive = false;
    this.gm.clearTimers(session);
    await this.gm.reactMessage(session.groupJid, messageKey, '✅');
    await this.awardPoints(session, playerJid, playerName, 2);

    await this.gm.sendMessage(
      session.groupJid,
      `🗺️🎉 *BACCALAURÉAT VALIDÉ par ${mentionTag(playerJid)} !* (*+2 pts*)\n` +
        `✅ Mots : _${words.slice(0, 3).join(', ')}_`,
      [playerJid]
    );

    session.nextRoundTimer = setTimeout(() => this.nextBacRound(session), 2500);
    return true;
  }

  // =========================================================================
  // 35. CHAÎNE DE MOTS (!chaine)
  // =========================================================================
  async startChaine(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    await this.startPlayerLobby(groupJid, groupName, hostJid, hostName, hostAltJid, {
      type: 'chaine',
      minPlayers: 2,
      banner: `🔗 *CHAÎNE DE MOTS PRÉPARÉE !*\nChaque mot doit commencer par la dernière lettre du mot précédent (⏳ 45s par tour) !`,
      extra: {
        alive: [],
        turnIndex: 0,
        currentWord: '',
        usedWords: new Set(),
      },
    });
  }

  async launchChaine(session) {
    session.alive = shuffle([...session.participants]);
    session.turnIndex = 0;
    const [starter] = this.gm.pickFreshItems(session.groupJid, CHAINE_STARTER_WORDS, 1, (w) => `ch:${w}`);
    session.currentWord = starter;
    session.usedWords = new Set([normalizeText(starter)]);
    await this.promptChaineTurn(session);
  }

  async promptChaineTurn(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.alive.length <= 1) {
      const winner = session.alive[0];
      if (winner) {
        await this.awardPoints(session, winner.jid, winner.name, 4, true);
        await this.gm.sendMessage(
          session.groupJid,
          `🔗🏆 *VICTOIRE DE ${mentionTag(winner.jid)} !* (*+4 pts*)`,
          [winner.jid]
        );
      }
      await this.gm.finishGame(session.groupJid);
      return;
    }

    session.roundActive = true;
    session.turnIndex %= session.alive.length;
    const current = session.alive[session.turnIndex];
    const neededLetter = normalizeText(session.currentWord).slice(-1).toUpperCase();
    this.gm.resetInactivityTimer(session, 180);

    await this.gm.sendMessage(
      session.groupJid,
      `🔗 *CHAÎNE DE MOTS* (${session.alive.length} en jeu)\n\n` +
        `📌 Mot actuel : *${session.currentWord}*\n` +
        `👉 ${mentionTag(current.jid)}, donne un mot commençant par *${neededLetter}* (⏳ 45s) !`,
      [current.jid]
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive || this.gm.sessions.get(session.groupJid) !== session) return;
      session.roundActive = false;
      session.alive.splice(session.turnIndex, 1);
      await this.gm.sendMessage(
        session.groupJid,
        `⏰💥 *${mentionTag(current.jid)} a dépassé les 45s — ÉLIMINÉ(E) !*`,
        [current.jid]
      );
      await this.promptChaineTurn(session);
    }, 45000);
  }

  async handleChaineMessage(session, playerJid, playerName, text, messageKey) {
    if (!session.roundActive || session.alive.length === 0) return false;
    const current = session.alive[session.turnIndex];
    const clean = cleanJid(playerJid);
    if (clean !== current.jid) return false;

    const word = text.trim().split(/\s+/)[0] || '';
    const norm = normalizeText(word);
    const needed = normalizeText(session.currentWord).slice(-1);
    if (!/^[a-z]{3,}$/.test(norm) || !norm.startsWith(needed) || session.usedWords.has(norm)) {
      await this.gm.reactMessage(session.groupJid, messageKey, '❌');
      return true;
    }

    this.gm.clearTimers(session);
    session.usedWords.add(norm);
    session.currentWord = word.toUpperCase();
    session.turnIndex = (session.turnIndex + 1) % session.alive.length;
    await this.gm.reactMessage(session.groupJid, messageKey, '✅');
    await this.awardPoints(session, clean, playerName, 1);
    await this.promptChaineTurn(session);
    return true;
  }

  // =========================================================================
  // 36. LA BOMBE (!bombe)
  // =========================================================================
  async startBombe(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    await this.startPlayerLobby(groupJid, groupName, hostJid, hostName, hostAltJid, {
      type: 'bombe',
      minPlayers: 2,
      banner: `💣 *LA BOMBE PRÉPARÉE !*\nÉcris un mot contenant la syllabe imposée en moins de 15 secondes avant que ça explose !`,
      extra: {
        alive: [],
        turnIndex: 0,
        syllable: '',
        usedWords: new Set(),
      },
    });
  }

  async launchBombe(session) {
    session.alive = shuffle([...session.participants]);
    session.turnIndex = 0;
    session.usedWords = new Set();
    await this.promptBombeTurn(session);
  }

  async promptBombeTurn(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.alive.length <= 1) {
      const winner = session.alive[0];
      if (winner) {
        await this.awardPoints(session, winner.jid, winner.name, 4, true);
        await this.gm.sendMessage(
          session.groupJid,
          `💣🏆 *SURVIVANT(E) : ${mentionTag(winner.jid)} !* (*+4 pts*)`,
          [winner.jid]
        );
      }
      await this.gm.finishGame(session.groupJid);
      return;
    }

    session.roundActive = true;
    session.turnIndex %= session.alive.length;
    const current = session.alive[session.turnIndex];
    const [syl] = this.gm.pickFreshItems(session.groupJid, BOMBE_SYLLABLES, 1, (s) => `bo:${s}`);
    session.syllable = syl;
    this.gm.resetInactivityTimer(session, 180);

    await this.gm.sendMessage(
      session.groupJid,
      `💣 *TIC TAC…* (${session.alive.length} survivants)\n` +
        `👉 ${mentionTag(current.jid)} tient la bombe !\n` +
        `🔤 Donne un mot (min 4 lettres) contenant : *${syl}* (⏳ 45s) !`,
      [current.jid]
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive || this.gm.sessions.get(session.groupJid) !== session) return;
      session.roundActive = false;
      session.alive.splice(session.turnIndex, 1);
      await this.gm.sendMessage(
        session.groupJid,
        `💥 *BOUM !* ${mentionTag(current.jid)} a explosé !`,
        [current.jid]
      );
      await this.promptBombeTurn(session);
    }, 45000);
  }

  async handleBombeMessage(session, playerJid, playerName, text, messageKey) {
    if (!session.roundActive || session.alive.length === 0) return false;
    const current = session.alive[session.turnIndex];
    const clean = cleanJid(playerJid);
    if (clean !== current.jid) return false;

    const word = text.trim().split(/\s+/)[0] || '';
    const norm = normalizeText(word);
    const syl = normalizeText(session.syllable);
    if (!/^[a-z]{4,}$/.test(norm) || !norm.includes(syl) || session.usedWords.has(norm)) {
      await this.gm.reactMessage(session.groupJid, messageKey, '❌');
      return true;
    }

    this.gm.clearTimers(session);
    session.usedWords.add(norm);
    session.turnIndex = (session.turnIndex + 1) % session.alive.length;
    await this.gm.reactMessage(session.groupJid, messageKey, '✅');
    await this.awardPoints(session, clean, playerName, 1);
    await this.promptBombeTurn(session);
    return true;
  }

  // =========================================================================
  // 37. FINIS LES PAROLES (!paroles)
  // =========================================================================
  async startParoles(groupJid, groupName, rounds = 5) {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'paroles'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const count = Math.min(Math.max(1, rounds), Math.min(30, PAROLES_BANK.length));
    const items = this.gm.pickFreshItems(groupJid, PAROLES_BANK, count, (x) => x.id);
    const session = {
      type: 'paroles',
      status: 'waiting_ready',
      groupJid,
      groupName,
      items,
      itemIndex: 0,
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.gm.enterReadyLobby(
      session,
      `🎤 *FINIS LES PAROLES PRÉPARÉ !* (${count} chansons)\nComplète le mot ou bout de phrase manquant !`
    );
  }

  async nextParolesRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.itemIndex >= session.items.length) {
      await this.gm.finishGame(session.groupJid);
      return;
    }

    const item = session.items[session.itemIndex];
    session.roundActive = true;
    this.gm.resetInactivityTimer(session, 180);

    await this.gm.sendMessage(
      session.groupJid,
      `🎤 *FINIS LES PAROLES (${session.itemIndex + 1}/${session.items.length})*\n\n` +
        `🎶 *${item.artist} — ${item.title}*\n` +
        `${item.lyric}\n\n` +
        `👉 Complète le blanc *___* (⏳ 45s) !`
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive) return;
      session.roundActive = false;
      session.itemIndex += 1;
      await this.gm.sendMessage(session.groupJid, `⏰ Temps écoulé ! Il fallait répondre : *${item.answer}*`);
      session.nextRoundTimer = setTimeout(() => this.nextParolesRound(session), 2500);
    }, 45000);
  }

  async handleParolesGuess(session, playerJid, playerName, text, messageKey) {
    if (!session.roundActive) return false;
    const item = session.items[session.itemIndex];
    if (!item) return false;
    const matched = isAnswerMatch(text, [item.answer, ...(item.accepted || [])]);
    if (!matched) return false;

    session.roundActive = false;
    this.gm.clearTimers(session);
    session.itemIndex += 1;
    await this.gm.reactMessage(session.groupJid, messageKey, '✅');
    await this.awardPoints(session, playerJid, playerName, 2);

    await this.gm.sendMessage(
      session.groupJid,
      `🎤🎉 *BRAVO ${mentionTag(playerJid)} !* C’était bien *${item.answer}* (*+2 pts*)`,
      [playerJid]
    );
    session.nextRoundTimer = setTimeout(() => this.nextParolesRound(session), 2500);
    return true;
  }

  // =========================================================================
  // 38. DÉS MENTEURS (!des)
  // =========================================================================
  async startDes(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    await this.startPlayerLobby(groupJid, groupName, hostJid, hostName, hostAltJid, {
      type: 'des',
      minPlayers: 2,
      banner: `🎲 *DÉS MENTEURS (LIAR'S DICE) PRÉPARÉ !*\nChaque joueur reçoit 3 dés secrets en MP. Enchéris ou crie *menteur* !`,
      extra: {
        diceMap: new Map(), // jid -> number[]
        alive: [],
        turnIndex: 0,
        currentBid: null, // { qty, face, bidderJid, bidderName }
      },
    });
  }

  async launchDes(session) {
    session.alive = shuffle([...session.participants]);
    session.diceMap = new Map();
    for (const p of session.alive) {
      session.diceMap.set(p.jid, this.rollDice(3));
    }
    session.turnIndex = 0;
    await this.startDesRound(session);
  }

  rollDice(count) {
    return Array.from({ length: count }, () => Math.floor(Math.random() * 6) + 1).sort((a, b) => a - b);
  }

  async startDesRound(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    session.alive = session.alive.filter((p) => (session.diceMap.get(p.jid) || []).length > 0);
    if (session.alive.length <= 1) {
      const winner = session.alive[0];
      if (winner) {
        await this.awardPoints(session, winner.jid, winner.name, 5, true);
        await this.gm.sendMessage(
          session.groupJid,
          `🎲🏆 *ROI DU BLUFF : ${mentionTag(winner.jid)} remporte les Dés Menteurs !* (*+5 pts*)`,
          [winner.jid]
        );
      }
      await this.gm.finishGame(session.groupJid);
      return;
    }

    session.currentBid = null;
    for (const p of session.alive) {
      const dice = this.rollDice(session.diceMap.get(p.jid).length);
      session.diceMap.set(p.jid, dice);
      await this.gm.spicy.sendDM(
        p,
        `🎲 *DÉS MENTEURS (${session.groupName})*\nTes dés secrets : *${dice.map((d) => `[${d}]`).join(' ')}*`
      );
    }

    await this.promptDesTurn(session);
  }

  async promptDesTurn(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);
    session.roundActive = true;
    session.turnIndex %= session.alive.length;
    const current = session.alive[session.turnIndex];
    const totalDice = session.alive.reduce((acc, p) => acc + (session.diceMap.get(p.jid)?.length || 0), 0);
    this.gm.resetInactivityTimer(session, 180);

    const bidLine = session.currentBid
      ? `📌 Enchère actuelle : *${session.currentBid.qty} × [${session.currentBid.face}]* par *${session.currentBid.bidderName}*`
      : `📌 Aucune enchère pour l’instant.`;

    await this.gm.sendMessage(
      session.groupJid,
      `🎲 *DÉS MENTEURS* (${totalDice} dés sur la table)\n` +
        `${bidLine}\n\n` +
        `👉 ${mentionTag(current.jid)}, annonce \`<quantité> <face>\` (ex: \`3 5\`)${session.currentBid ? ' ou écris *menteur*' : ''} (⏳ 45s) !`,
      [current.jid]
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive || this.gm.sessions.get(session.groupJid) !== session) return;
      session.roundActive = false;
      const dice = session.diceMap.get(current.jid) || [];
      dice.pop();
      session.diceMap.set(current.jid, dice);
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ ${mentionTag(current.jid)} a trop hésité et perd 1 dé (${dice.length} restant(s)) !`,
        [current.jid]
      );
      await this.startDesRound(session);
    }, 45000);
  }

  async handleDesMessage(session, playerJid, playerName, text, messageKey) {
    if (!session.roundActive || session.alive.length === 0) return false;
    const current = session.alive[session.turnIndex];
    const clean = cleanJid(playerJid);
    if (clean !== current.jid) return false;

    const norm = normalizeText(text);
    if ((norm === 'menteur' || norm === 'menteuse' || norm === 'bluff') && session.currentBid) {
      this.gm.clearTimers(session);
      let realCount = 0;
      const revealLines = [];
      for (const p of session.alive) {
        const dice = session.diceMap.get(p.jid) || [];
        realCount += dice.filter((d) => d === session.currentBid.face).length;
        revealLines.push(`• ${p.name} : ${dice.map((d) => `[${d}]`).join(' ')}`);
      }

      const bidSuccess = realCount >= session.currentBid.qty;
      const loserJid = bidSuccess ? clean : session.currentBid.bidderJid;
      const loserDice = session.diceMap.get(loserJid) || [];
      loserDice.pop();
      session.diceMap.set(loserJid, loserDice);

      await this.gm.sendMessage(
        session.groupJid,
        `🎲🔍 *RÉVÉLATION !*\n` +
          `${revealLines.join('\n')}\n\n` +
          `Total réel de *[${session.currentBid.face}]* : *${realCount}* (enchère : ${session.currentBid.qty})\n` +
          `💥 ${mentionTag(loserJid)} perd 1 dé (${loserDice.length} restant(s)) !`,
        [loserJid]
      );

      session.nextRoundTimer = setTimeout(() => this.startDesRound(session), 3000);
      return true;
    }

    const match = norm.match(/^(?:enchere\s+)?(\d+)\s+(\d)$/);
    if (!match) return false;
    const qty = Number.parseInt(match[1], 10);
    const face = Number.parseInt(match[2], 10);
    if (qty < 1 || face < 1 || face > 6) return false;

    if (session.currentBid) {
      const prev = session.currentBid;
      const validHigher = qty > prev.qty || (qty === prev.qty && face > prev.face);
      if (!validHigher) {
        await this.gm.sendMessage(
          session.groupJid,
          `⚠️ Enchère trop basse ! Monte la quantité ou la face (actuel : *${prev.qty} × [${prev.face}]*).`
        );
        return true;
      }
    }

    this.gm.clearTimers(session);
    session.currentBid = { qty, face, bidderJid: clean, bidderName: playerName };
    session.turnIndex = (session.turnIndex + 1) % session.alive.length;
    await this.gm.reactMessage(session.groupJid, messageKey, '🎲');
    await this.promptDesTurn(session);
    return true;
  }

  // =========================================================================
  // 39. PIERRE-FEUILLE-CISEAUX (!pfc)
  // =========================================================================
  async startPfc(groupJid, groupName, hostJid, hostName, hostAltJid = '', opponentJid = null, opponentName = null) {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'pfc'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const cleanHost = cleanJid(hostJid);
    const cleanOpp = opponentJid ? cleanJid(opponentJid) : null;
    if (cleanOpp && cleanOpp === cleanHost) {
      await this.gm.sendMessage(groupJid, `🤨 Tu ne peux pas te défier toi-même !`);
      return;
    }

    const session = {
      type: 'pfc',
      status: 'active',
      groupJid,
      groupName,
      vsBot: !cleanOpp,
      p1: { jid: cleanHost, dmJid: cleanJid(hostAltJid || hostJid), name: hostName, wins: 0 },
      p2: cleanOpp ? { jid: cleanOpp, dmJid: cleanOpp, name: opponentName || cleanOpp.split('@')[0], wins: 0 } : null,
      botWins: 0,
      round: 1,
      choices: new Map(), // jid -> 'pierre' | 'feuille' | 'ciseaux'
      scores: new Map(),
      roundActive: true,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    this.gm.sessions.set(groupJid, session);
    this.gm.resetInactivityTimer(session, 180);

    if (session.vsBot) {
      await this.gm.sendMessage(
        groupJid,
        `🥊 *PIERRE-FEUILLE-CISEAUX vs YURI (Bo3)*\n\n` +
          `${mentionTag(cleanHost)}, choisis : *pierre* 🪨, *feuille* 📄 ou *ciseaux* ✂️ !`,
        [cleanHost]
      );
    } else {
      await this.gm.sendMessage(
        groupJid,
        `🥊 *DUEL PIERRE-FEUILLE-CISEAUX (Bo3)*\n` +
          `${mentionTag(cleanHost)} 🆚 ${mentionTag(cleanOpp)}\n\n` +
          `📩 Envoyez chacun *pierre*, *feuille* ou *ciseaux* en *MP à Yuri* (Manche 1) !`,
        [cleanHost, cleanOpp]
      );
      await this.gm.spicy.sendDM(session.p1, `🥊 *PFC (${groupName})* — Manche 1 : réponds *pierre*, *feuille* ou *ciseaux* !`);
      await this.gm.spicy.sendDM(session.p2, `🥊 *PFC (${groupName})* — Manche 1 : réponds *pierre*, *feuille* ou *ciseaux* !`);
      this.armPfcRoundTimer(session);
    }
  }

  armPfcRoundTimer(session) {
    this.gm.clearTimers(session);
    session.roundTimer = setTimeout(async () => {
      if (!this.gm.sessions.has(session.groupJid) || session.vsBot) return;
      const p1Done = session.choices.has(session.p1.jid);
      const p2Done = session.choices.has(session.p2.jid);
      if (p1Done && !p2Done) {
        await this.awardPoints(session, session.p1.jid, session.p1.name, 3);
        await this.gm.sendMessage(
          session.groupJid,
          `⏰🥊 ${mentionTag(session.p2.jid)} n’a pas répondu en MP à temps — ${mentionTag(session.p1.jid)} gagne par forfait (*+3 pts*) !`,
          [session.p1.jid, session.p2.jid]
        );
      } else if (p2Done && !p1Done) {
        await this.awardPoints(session, session.p2.jid, session.p2.name, 3);
        await this.gm.sendMessage(
          session.groupJid,
          `⏰🥊 ${mentionTag(session.p1.jid)} n’a pas répondu en MP à temps — ${mentionTag(session.p2.jid)} gagne par forfait (*+3 pts*) !`,
          [session.p1.jid, session.p2.jid]
        );
      } else {
        await this.gm.sendMessage(session.groupJid, `⏰🥊 Duel Pierre-Feuille-Ciseaux annulé (délai expiré en MP).`);
      }
      await this.gm.finishGame(session.groupJid);
    }, 45000);
  }

  parsePfcMove(text) {
    const norm = normalizeText(text);
    if (norm === 'pierre' || norm === '🪨' || norm === 'p') return 'pierre';
    if (norm === 'feuille' || norm === 'papier' || norm === '📄' || norm === 'f') return 'feuille';
    if (norm === 'ciseaux' || norm === 'ciseau' || norm === '✂️' || norm === 'c') return 'ciseaux';
    return null;
  }

  pfcWinner(m1, m2) {
    if (m1 === m2) return 0;
    if (
      (m1 === 'pierre' && m2 === 'ciseaux') ||
      (m1 === 'feuille' && m2 === 'pierre') ||
      (m1 === 'ciseaux' && m2 === 'feuille')
    ) {
      return 1;
    }
    return 2;
  }

  pfcEmoji(move) {
    return move === 'pierre' ? '🪨' : move === 'feuille' ? '📄' : '✂️';
  }

  async handlePfcMessage(session, playerJid, text, messageKey, isDM = false) {
    const clean = cleanJid(playerJid);
    const move = this.parsePfcMove(text);
    if (!move) return false;

    if (session.vsBot && !isDM) {
      if (clean !== session.p1.jid) return false;
      const moves = ['pierre', 'feuille', 'ciseaux'];
      const botMove = moves[Math.floor(Math.random() * 3)];
      const res = this.pfcWinner(move, botMove);
      if (res === 1) session.p1.wins += 1;
      else if (res === 2) session.botWins += 1;

      await this.gm.reactMessage(session.groupJid, messageKey, this.pfcEmoji(move));
      const status = `Manche ${session.round} : ${this.pfcEmoji(move)} vs ${this.pfcEmoji(botMove)} (Yuri) → Score *${session.p1.wins}-${session.botWins}*`;
      session.round += 1;

      if (session.p1.wins >= 2 || session.botWins >= 2) {
        if (session.p1.wins >= 2) {
          await this.awardPoints(session, session.p1.jid, session.p1.name, 2, true);
          await this.gm.sendMessage(session.groupJid, `${status}\n🏆 ${mentionTag(session.p1.jid)} bat Yuri (*+2 pts*) !`, [session.p1.jid]);
        } else {
          await this.gm.sendMessage(session.groupJid, `${status}\n😈 Yuri remporte le duel !`);
        }
        await this.gm.finishGame(session.groupJid);
      } else {
        await this.gm.sendMessage(session.groupJid, `${status}\n👉 Manche suivante : *pierre*, *feuille* ou *ciseaux* !`);
      }
      return true;
    }

    if (!session.vsBot && isDM) {
      const isP1 = clean === session.p1.jid || clean === session.p1.dmJid;
      const isP2 = session.p2 && (clean === session.p2.jid || clean === session.p2.dmJid);
      if (!isP1 && !isP2) return false;

      const target = isP1 ? session.p1 : session.p2;
      session.choices.set(target.jid, move);
      await this.gm.spicy.sendDM(target, `✅ Coup enregistré : ${this.pfcEmoji(move)}`);

      if (session.choices.has(session.p1.jid) && session.choices.has(session.p2.jid)) {
        this.gm.clearTimers(session);
        const m1 = session.choices.get(session.p1.jid);
        const m2 = session.choices.get(session.p2.jid);
        session.choices.clear();
        const res = this.pfcWinner(m1, m2);
        if (res === 1) session.p1.wins += 1;
        else if (res === 2) session.p2.wins += 1;

        const summary =
          `🥊 *Manche ${session.round}* : ${mentionTag(session.p1.jid)} ${this.pfcEmoji(m1)} vs ${this.pfcEmoji(m2)} ${mentionTag(session.p2.jid)}\n` +
          `📊 Score : *${session.p1.wins} - ${session.p2.wins}*`;
        session.round += 1;

        if (session.p1.wins >= 2 || session.p2.wins >= 2) {
          const winner = session.p1.wins >= 2 ? session.p1 : session.p2;
          await this.awardPoints(session, winner.jid, winner.name, 3);
          await this.gm.sendMessage(
            session.groupJid,
            `${summary}\n\n🏆 *VICTOIRE DE ${mentionTag(winner.jid)} !* (*+3 pts*)`,
            [session.p1.jid, session.p2.jid]
          );
          await this.gm.finishGame(session.groupJid);
        } else {
          await this.gm.sendMessage(
            session.groupJid,
            `${summary}\n📩 Envoyez votre coup de la manche ${session.round} en MP !`,
            [session.p1.jid, session.p2.jid]
          );
          this.armPfcRoundTimer(session);
        }
      }
      return true;
    }

    return false;
  }

  // =========================================================================
  // 40. QUITTE OU DOUBLE (!quitte [1-5]) — VRAIS POINTS (MAX 5 PTS, HARDCORE)
  // =========================================================================
  async startQuitte(groupJid, groupName, hostJid, hostName, stakeArg = '') {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'quitte'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const MAX_STAKE = 5;
    const cleanHost = cleanJid(hostJid);
    const profile = await scoreRepository.getPlayerProfile(groupJid, cleanHost);
    const balance = Math.max(0, Number(profile?.points) || 0);

    if (balance < 1) {
      await this.gm.sendMessage(
        groupJid,
        `🪙 ${mentionTag(cleanHost)}, tu as *0 pt* dans ce groupe !\n` +
          `Gagne au moins *1 pt* dans un jeu avant de miser au *Quitte ou Double*.`,
        [cleanHost]
      );
      return;
    }

    const rawStake = normalizeText(stakeArg || '');
    let stake = 1;
    if (rawStake) {
      if (['tout', 'all', 'tapis', 'max'].includes(rawStake)) {
        stake = Math.min(MAX_STAKE, balance);
      } else {
        const parsed = Number.parseInt(rawStake, 10);
        if (!Number.isFinite(parsed) || parsed < 1) {
          await this.gm.sendMessage(
            groupJid,
            `🪙 Mise invalide ! Utilisation : \`!quitte <1 à ${MAX_STAKE}>\` (ex. \`!quitte 3\` ou \`!quitte max\`).\n` +
              `💰 Ton solde actuel : *${balance} pt${balance > 1 ? 's' : ''}*.`,
            [cleanHost]
          );
          return;
        }
        if (parsed > MAX_STAKE) {
          await this.gm.sendMessage(
            groupJid,
            `🪙 ${mentionTag(cleanHost)}, la mise maximale au *Quitte ou Double* est de *${MAX_STAKE} pts* !\n` +
              `👉 Essaie \`!quitte ${Math.min(MAX_STAKE, balance)}\`.`,
            [cleanHost]
          );
          return;
        }
        stake = parsed;
      }
    }

    if (stake > balance) {
      await this.gm.sendMessage(
        groupJid,
        `🪙 ${mentionTag(cleanHost)}, tu ne peux pas miser *${stake} pts* : ton solde actuel est de *${balance} pt${balance > 1 ? 's' : ''}*.`,
        [cleanHost]
      );
      return;
    }

    // Débit immédiat de la mise (anti-triche si !stop ou abandon)
    const remaining = await scoreRepository.adjustPlayerPoints({
      groupJid,
      groupName,
      playerJid: cleanHost,
      playerName: hostName,
      delta: -stake,
    });
    if (remaining === null) {
      await this.gm.sendMessage(
        groupJid,
        `⚠️ Impossible d'engager ta mise pour le moment. Réessaie dans un instant !`
      );
      return;
    }

    // Paliers exigeants : Palier 1 = mise sécurisée (×1), Palier 2 = ×1.5, Palier 3 = ×2, Palier 4 = ×3, Palier 5 = ×5
    const multipliers = [1, 1.5, 2, 3, 5];

    // Génération infinie de questions pièges inédites via Gemini (complétées par la banque locale de 95 pièges si besoin)
    if (!this.recentQuitteAi) this.recentQuitteAi = new Map();
    const recentList = this.recentQuitteAi.get(groupJid) || [];
    let items = [];

    if (yuriBrain.isEnabled() && !process.env.NODE_TEST_CONTEXT) {
      const aiItems = await yuriBrain.generateQuitteQuestions({
        count: 5,
        avoidQuestions: recentList,
      });
      if (aiItems.length > 0) {
        items.push(...aiItems);
        const updatedRecent = [...recentList, ...aiItems.map((x) => x.q)].slice(-40);
        this.recentQuitteAi.set(groupJid, updatedRecent);
      }
    }

    if (items.length < 5) {
      const needed = 5 - items.length;
      const localItems = this.gm.pickFreshItems(groupJid, QUITTE_QUESTIONS, needed, (q, i) => `qd:${i}:${q.q}`);
      items.push(...localItems);
    }
    const session = {
      type: 'quitte',
      status: 'active',
      groupJid,
      groupName,
      player: { jid: cleanHost, name: hostName },
      items,
      multipliers,
      step: 0,
      stake,
      pot: stake,
      scores: new Map(),
      roundActive: true,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    this.gm.sessions.set(groupJid, session);
    await this.promptQuitteStep(session);
  }

  getQuittePotForStep(stake, step) {
    if (step <= 0) return stake;
    const multipliers = [1, 1.5, 2, 3, 5];
    const mult = multipliers[Math.min(step - 1, multipliers.length - 1)];
    if (step === 1) return stake;
    return Math.max(stake + 1, Math.floor(stake * mult));
  }

  async promptQuitteStep(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    if (session.step >= session.items.length) {
      await this.awardPoints(session, session.player.jid, session.player.name, session.pot, true);
      const netGain = session.pot - session.stake;
      await this.gm.sendMessage(
        session.groupJid,
        `🪙🏆 *JACKPOT MAX (×5) !* ${mentionTag(session.player.jid)} réussit les 5 questions hardcore et encaisse *${session.pot} pts* ` +
          `(*+${netGain} pts* nets sur sa mise de ${session.stake} pt${session.stake > 1 ? 's' : ''}) !`,
        [session.player.jid]
      );
      await this.gm.finishGame(session.groupJid);
      return;
    }

    const q = session.items[session.step];
    const nextPot = this.getQuittePotForStep(session.stake, session.step + 1);
    this.gm.resetInactivityTimer(session, 480);

    const cashoutHint =
      session.step < 2
        ? `_(il faut réussir au moins *2 paliers d’affilée* pour encaisser un bénéfice — \`encaisser\` te rend seulement ta mise)_`
        : `ou *encaisser* pour sécuriser *${session.pot} pts* (*+${session.pot - session.stake}* net)`;
    const nextGoalText =
      session.step === 0
        ? `valider le palier 1/5`
        : `monter à *${nextPot} pts*`;

    await this.gm.sendMessage(
      session.groupJid,
      `🪙 *QUITTE OU DOUBLE (HARDCORE) — PALIER ${session.step + 1}/5*\n` +
        `💵 Mise : *${session.stake} pt${session.stake > 1 ? 's' : ''}* (max 5) • Cagnotte : *${session.pot} pt${session.pot > 1 ? 's' : ''}* • ⏳ *20s*\n\n` +
        `👤 Joueur : ${mentionTag(session.player.jid)}\n` +
        `❓ *Vrai ou Faux :* _${q.q}_\n\n` +
        `👉 Réponds *vrai* / *faux* en *20 secondes* pour ${nextGoalText} ${cashoutHint}\n` +
        `⚠️ _Une erreur ou temps écoulé = perte de ta mise de ${session.stake} pt${session.stake > 1 ? 's' : ''} !_`,
      [session.player.jid]
    );

    session.roundTimer = setTimeout(async () => {
      if (!session.roundActive || this.gm.sessions.get(session.groupJid) !== session) return;
      session.roundActive = false;
      await this.gm.sendMessage(
        session.groupJid,
        `⏰💥 *TEMPS ÉCOULÉ (20s) !* ${q.explain}\n` +
          `${mentionTag(session.player.jid)} perd sa mise de *${session.stake} pt${session.stake > 1 ? 's' : ''}* !`,
        [session.player.jid]
      );
      await this.gm.finishGame(session.groupJid);
    }, 20_000);
  }

  async handleQuitteMessage(session, playerJid, text, messageKey) {
    if (!session.roundActive) return false;
    const clean = cleanJid(playerJid);
    if (clean !== session.player.jid) return false;

    const norm = normalizeText(text);
    if (norm === 'encaisser' || norm === 'stop' || norm === 'quitter' || norm === 'cashout') {
      await this.gm.reactMessage(session.groupJid, messageKey, '💰');
      if (session.step < 2) {
        await scoreRepository.adjustPlayerPoints({
          groupJid: session.groupJid,
          groupName: session.groupName,
          playerJid: session.player.jid,
          playerName: session.player.name,
          delta: session.stake,
        });
        await this.gm.sendMessage(
          session.groupJid,
          `🪙💰 ${mentionTag(session.player.jid)} s’arrête avant le palier 2 et récupère simplement sa mise (*${session.stake} pt${session.stake > 1 ? 's' : ''}*, 0 gain).`,
          [session.player.jid]
        );
      } else {
        await this.awardPoints(session, session.player.jid, session.player.name, session.pot, true);
        const netGain = session.pot - session.stake;
        await this.gm.sendMessage(
          session.groupJid,
          `🪙💰 ${mentionTag(session.player.jid)} joue la prudence et encaisse *${session.pot} pts* ` +
            `(*+${netGain} pt${netGain > 1 ? 's' : ''}* nets) !`,
          [session.player.jid]
        );
      }
      await this.gm.finishGame(session.groupJid);
      return true;
    }

    if (!['vrai', 'faux', 'v', 'f'].includes(norm)) return false;
    const choice = norm.startsWith('v') ? 'vrai' : 'faux';
    const current = session.items[session.step];
    if (choice === current.answer) {
      await this.gm.reactMessage(session.groupJid, messageKey, '✅');
      session.step += 1;
      session.pot = this.getQuittePotForStep(session.stake, session.step);
      const stepMsg =
        session.step === 1
          ? `🔒 Palier 1 validé ! Encore 1 bonne réponse pour débloquer ton premier bénéfice !`
          : `🔥 Cagnotte : *${session.pot} pts* (*+${session.pot - session.stake}* net) !`;
      await this.gm.sendMessage(
        session.groupJid,
        `✅ *EXACT !* ${current.explain}\n${stepMsg}`
      );
      await this.promptQuitteStep(session);
    } else {
      await this.gm.reactMessage(session.groupJid, messageKey, '💥');
      await this.gm.sendMessage(
        session.groupJid,
        `💥 *PERDU !* ${current.explain}\n` +
          `${mentionTag(session.player.jid)} perd sa mise de *${session.stake} pt${session.stake > 1 ? 's' : ''}* !`,
        [session.player.jid]
      );
      await this.gm.finishGame(session.groupJid);
    }
    return true;
  }

  // =========================================================================
  // 41. PARI DE GROUPE (!pari <mise> [roulette|des|@j1 @j2]) & DUEL À MISE 1v1 (!pari <mise> @ami / !duel <mise> @ami)
  // =========================================================================
  async startPari(groupJid, groupName, hostJid, hostName, args = [], mentionedJids = [], forceDuel = false) {
    if (!(await this.gm.ensureGameAllowed(groupJid, 'pari'))) return;
    if (!(await this.gm.ensureNoActiveGame(groupJid))) return;

    const cleanHost = cleanJid(hostJid);
    const cleanedMentions = [...new Set((mentionedJids || []).map((j) => cleanJid(j)).filter(Boolean))];

    // Analyse de la mise et du mode (ex: !pari 5, !pari 5 des, !pari 10 @Ami, !pari 10 @A @B)
    let stake = 2;
    let stakeExplicit = false;
    let mode = forceDuel ? 'vs' : 'roulette';

    for (const raw of args || []) {
      const token = String(raw || '').trim();
      if (!token || token.startsWith('@')) continue;
      const norm = normalizeText(token);
      if (/^\d+$/.test(norm)) {
        stake = Number.parseInt(norm, 10);
        stakeExplicit = true;
      } else if (!forceDuel && ['des', 'de', 'dice', 'pair', 'impair'].includes(norm)) {
        mode = 'des';
      } else if (!forceDuel && ['roulette', 'rouge', 'noir'].includes(norm)) {
        mode = 'roulette';
      }
    }

    if (cleanedMentions.length >= 2) {
      mode = 'duel';
    } else if (cleanedMentions.length === 1) {
      mode = 'vs';
    }

    if (!Number.isFinite(stake) || stake < 1 || stake > 500) {
      await this.gm.sendMessage(
        groupJid,
        `🎰 Mise invalide ! Choisis une mise entre *1* et *500 pts*.\n` +
          `Exemples : \`!pari 5\`, \`!pari 5 des\`, \`!duel 10 @Ami\` ou \`!pari 10 @Ami1 @Ami2\`.`
      );
      return;
    }

    // Mode Duel à Mise 1v1 : deux joueurs misent leurs vrais points et s'affrontent (Bo3)
    if (mode === 'vs') {
      const oppJid = cleanedMentions[0];
      if (!oppJid) {
        await this.gm.sendMessage(
          groupJid,
          `⚔️ Mentionne l'adversaire que tu veux défier !\nExemple : \`!duel 10 @Ami\` ou \`!pari 10 @Ami\`.`
        );
        return;
      }
      if (oppJid === cleanHost) {
        await this.gm.sendMessage(
          groupJid,
          `⚔️ ${mentionTag(cleanHost)}, tu ne peux pas te défier toi-même ! Mentionne un autre joueur.`,
          [cleanHost]
        );
        return;
      }
      const hostProfile = await scoreRepository.getPlayerProfile(groupJid, cleanHost);
      const hostBalance = Math.max(0, Number(hostProfile?.points) || 0);
      if (hostBalance < stake) {
        await this.gm.sendMessage(
          groupJid,
          `⚔️ ${mentionTag(cleanHost)}, tu ne peux pas miser *${stake} pts* : ton solde actuel est de *${hostBalance} pt${hostBalance > 1 ? 's' : ''}*.`,
          [cleanHost]
        );
        return;
      }

      const session = {
        type: 'pari',
        status: 'active',
        mode: 'vs',
        phase: 'challenge',
        groupJid,
        groupName,
        host: { jid: cleanHost, name: hostName },
        p1: { jid: cleanHost, name: hostName, wins: 0 },
        p2: { jid: oppJid, name: mentionTag(oppJid), wins: 0 },
        stake,
        bets: new Map(),
        resolved: false,
        roundIndex: 0,
        currentRound: null,
        scores: new Map(),
        roundActive: true,
        startedAt: new Date(),
        roundTimer: null,
        hintTimer: null,
        nextRoundTimer: null,
      };

      this.gm.sessions.set(groupJid, session);
      session.roundTimer = setTimeout(async () => {
        if (!this.gm.sessions.has(groupJid) || session.phase !== 'challenge') return;
        await this.gm.sendMessage(
          groupJid,
          `⏱️ *DÉFI EXPIRÉ* — ${mentionTag(oppJid)} n'a pas répondu à temps. Aucun point débité.`,
          [cleanHost, oppJid]
        );
        await this.gm.finishGame(groupJid);
      }, 60_000);

      await this.gm.sendMessage(
        groupJid,
        `⚔️💰 *DUEL À MISE 1V1 — CAGNOTTE : ${stake * 2} PTS !*\n\n` +
          `👤 ${mentionTag(cleanHost)} défie ${mentionTag(oppJid)} pour *${stake} pt${stake > 1 ? 's' : ''}* chacun (vrais points) !\n` +
          `🏆 Duel en *3 manches de rapidité* (Calcul, Vrai/Faux, Anagramme) — le premier à *2 manches* rafle les *${stake * 2} pts* !\n\n` +
          `👉 ${mentionTag(oppJid)}, réponds *accepter* (ou *oui*) pour relever le défi, ou *refuser* !\n` +
          `⏱️ _60 secondes pour accepter._`,
        [cleanHost, oppJid]
      );
      return;
    }

    const duelists = mode === 'duel'
      ? [
          { jid: cleanedMentions[0], label: mentionTag(cleanedMentions[0]) },
          { jid: cleanedMentions[1], label: mentionTag(cleanedMentions[1]) },
        ]
      : null;

    const options =
      mode === 'roulette'
        ? [
            { key: 'rouge', label: '🔴 Rouge', aliases: ['rouge', 'r', 'red', '1'] },
            { key: 'noir', label: '⚫ Noir', aliases: ['noir', 'n', 'black', '2'] },
          ]
        : mode === 'des'
          ? [
              { key: 'pair', label: '🎲 Pair (2,4,6,8,10,12)', aliases: ['pair', 'p', 'even', '1'] },
              { key: 'impair', label: '🎲 Impair (3,5,7,9,11)', aliases: ['impair', 'i', 'odd', '2'] },
            ]
          : [
              { key: '1', label: `⚔️ ${duelists[0].label}`, aliases: ['1', duelists[0].jid.split('@')[0]] },
              { key: '2', label: `⚔️ ${duelists[1].label}`, aliases: ['2', duelists[1].jid.split('@')[0]] },
            ];

    const session = {
      type: 'pari',
      status: 'active',
      groupJid,
      groupName,
      host: { jid: cleanHost, name: hostName },
      mode,
      stake,
      options,
      duelists,
      bets: new Map(), // jid -> { jid, name, side, order }
      betOrder: 0,
      resolved: false,
      scores: new Map(),
      roundActive: true,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    this.gm.sessions.set(groupJid, session);
    session.roundTimer = setTimeout(() => {
      this.resolvePari(session).catch((err) => console.error('Erreur resolvePari:', err));
    }, 45_000);

    const modeTitle =
      mode === 'roulette'
        ? '🎡 ROULETTE (Rouge vs Noir)'
        : mode === 'des'
          ? '🎲 DÉS (Pair vs Impair)'
          : `⚔️ PRONOSTIC DUEL (${duelists[0].label} vs ${duelists[1].label})`;

    const howToBet =
      mode === 'roulette'
        ? `👉 Écris *rouge* ou *noir* pour miser *${stake} pt${stake > 1 ? 's' : ''}* !`
        : mode === 'des'
          ? `👉 Écris *pair* ou *impair* pour miser *${stake} pt${stake > 1 ? 's' : ''}* !`
          : `👉 Écris *1* (pour ${duelists[0].label}) ou *2* (pour ${duelists[1].label}) pour miser *${stake} pt${stake > 1 ? 's' : ''}* !`;

    const mentions = [cleanHost, ...(duelists ? duelists.map((d) => d.jid) : [])];
    await this.gm.sendMessage(
      groupJid,
      `🎰 *PARI DE GROUPE — ${modeTitle}*\n` +
        `💵 Mise d'entrée : *${stake} pt${stake > 1 ? 's' : ''}*${stakeExplicit ? '' : ' _(par défaut)_'} (vrais points)\n` +
        `🏆 Les gagnants se partagent *100 % de la cagnotte* des perdants !\n\n` +
        `${howToBet}\n` +
        `⏱️ Clôture automatique dans *45s* (ou ${mentionTag(cleanHost)} tape *go* dès qu'il y a au moins 2 parieurs).`,
      [...new Set(mentions)]
    );
  }

  async refundPariBets(session) {
    if (!session || session.resolved || session.bets.size === 0) return;
    session.resolved = true;
    for (const bet of session.bets.values()) {
      await scoreRepository.adjustPlayerPoints({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: bet.jid,
        playerName: bet.name,
        delta: session.stake,
      });
    }
  }

  async handlePariMessage(session, playerJid, playerName, text, mentionedJids = [], messageKey) {
    if (!session.roundActive || session.resolved) return false;
    if (session.mode === 'vs' || session.phase === 'duel_playing') {
      return this.handlePariVsMessage(session, playerJid, playerName, text, messageKey);
    }
    const clean = cleanJid(playerJid);
    const norm = normalizeText(text);

    // L'hôte peut clôturer les paris dès qu'il y a au moins 2 parieurs
    if (clean === session.host.jid && ['go', 'lancer', 'pret', 'tirage', 'clore'].includes(norm)) {
      if (session.bets.size < 2) {
        await this.gm.sendMessage(
          session.groupJid,
          `🎰 Il faut au moins *2 parieurs* pour lancer le tirage ! (${session.bets.size}/2 actuellement)`
        );
        return true;
      }
      await this.resolvePari(session);
      return true;
    }

    // Détection du camp choisi
    let chosenOption = null;
    for (const opt of session.options) {
      if (opt.aliases.includes(norm)) {
        chosenOption = opt;
        break;
      }
    }
    if (!chosenOption && session.mode === 'duel' && mentionedJids?.length > 0) {
      const m0 = cleanJid(mentionedJids[0]);
      if (m0 === session.duelists[0].jid) chosenOption = session.options[0];
      else if (m0 === session.duelists[1].jid) chosenOption = session.options[1];
    }
    if (!chosenOption) return false;

    if (session.bets.has(clean)) {
      await this.gm.reactMessage(session.groupJid, messageKey, '⚠️');
      return true;
    }

    // Vérification du solde réel du parieur
    const profile = await scoreRepository.getPlayerProfile(session.groupJid, clean);
    const balance = Math.max(0, Number(profile?.points) || 0);
    if (balance < session.stake) {
      await this.gm.reactMessage(session.groupJid, messageKey, '❌');
      await this.gm.sendMessage(
        session.groupJid,
        `🎰 ${mentionTag(clean)}, solde insuffisant (*${balance} pt${balance > 1 ? 's' : ''}*) pour miser *${session.stake} pts* !`,
        [clean]
      );
      return true;
    }

    const after = await scoreRepository.adjustPlayerPoints({
      groupJid: session.groupJid,
      groupName: session.groupName,
      playerJid: clean,
      playerName,
      delta: -session.stake,
    });
    if (after === null) return true;

    session.betOrder += 1;
    session.bets.set(clean, {
      jid: clean,
      name: playerName,
      side: chosenOption.key,
      order: session.betOrder,
    });

    await this.gm.reactMessage(session.groupJid, messageKey, '🎟️');
    const totalPot = session.bets.size * session.stake;
    await this.gm.sendMessage(
      session.groupJid,
      `🎟️ ${mentionTag(clean)} mise *${session.stake} pt${session.stake > 1 ? 's' : ''}* sur *${chosenOption.label}* !\n` +
        `💰 Cagnotte actuelle : *${totalPot} pts* (${session.bets.size} parieur${session.bets.size > 1 ? 's' : ''}).`,
      [clean]
    );
    return true;
  }

  async resolvePari(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.resolved) return;
    this.gm.clearTimers(session);
    session.roundActive = false;

    const bettors = [...session.bets.values()].sort((a, b) => a.order - b.order);
    if (bettors.length < 2) {
      await this.refundPariBets(session);
      await this.gm.sendMessage(
        session.groupJid,
        `🎰 *PARI ANNULÉ* — Pas assez de parieurs (${bettors.length}/2 minimum).\n` +
          (bettors.length === 1 ? `💰 La mise de ${mentionTag(bettors[0].jid)} a été remboursée.` : ''),
        bettors.map((b) => b.jid)
      );
      await this.gm.finishGame(session.groupJid);
      return;
    }

    if (session.mode === 'duel') {
      const [f1, f2] = session.duelists;
      const totalPot = bettors.length * session.stake;
      session.phase = 'duel_playing';
      session.p1 = { jid: f1.jid, name: f1.label, wins: 0 };
      session.p2 = { jid: f2.jid, name: f2.label, wins: 0 };
      session.roundIndex = 0;
      session.currentRound = null;

      await this.gm.sendMessage(
        session.groupJid,
        `⚔️🔥 *PARIS CLOS ! CAGNOTTE : ${totalPot} PTS (${bettors.length} parieurs)*\n\n` +
          `*PLACE AU VRAI DUEL : ${f1.label} vs ${f2.label} !*\n` +
          `🏆 Le premier à *2 manches gagnées* (Calcul, Vrai/Faux, Anagramme) fait remporter toute la cagnotte à ses parieurs !`,
        [f1.jid, f2.jid]
      );
      await this.promptPariVsRound(session);
      return;
    }

    let winningSide = '';
    let resultHeader = '';

    if (session.mode === 'roulette') {
      const num = Math.floor(Math.random() * 36) + 1; // 1 à 36 (18 rouges, 18 noirs)
      const isRed = num % 2 === 1;
      winningSide = isRed ? 'rouge' : 'noir';
      resultHeader = `🎡 *LA ROULETTE TOURNE...*\nLa bille s'arrête sur le *${num} ${isRed ? '🔴 ROUGE' : '⚫ NOIR'}* !`;
    } else {
      const d1 = Math.floor(Math.random() * 6) + 1;
      const d2 = Math.floor(Math.random() * 6) + 1;
      const sum = d1 + d2;
      const isEven = sum % 2 === 0;
      winningSide = isEven ? 'pair' : 'impair';
      resultHeader = `🎲 *LANCER DES DÉS...*\nRésultat : *${d1} + ${d2} = ${sum}* → *${isEven ? 'PAIR' : 'IMPAIR'}* !`;
    }

    await this.settlePariBets(session, winningSide, resultHeader, []);
  }

  async settlePariBets(session, winningSide, resultHeader, extraMentions = []) {
    if (session.resolved) return;
    this.gm.clearTimers(session);
    session.resolved = true;
    session.roundActive = false;

    const bettors = [...session.bets.values()].sort((a, b) => a.order - b.order);
    const totalPot = bettors.length * session.stake;
    const winners = bettors.filter((b) => b.side === winningSide);
    const losers = bettors.filter((b) => b.side !== winningSide);
    const mentions = [...new Set([...bettors.map((b) => b.jid), ...extraMentions])];

    if (winners.length === 0) {
      for (const b of bettors) {
        await scoreRepository.adjustPlayerPoints({
          groupJid: session.groupJid,
          groupName: session.groupName,
          playerJid: b.jid,
          playerName: b.name,
          delta: session.stake,
        });
      }
      await this.gm.sendMessage(
        session.groupJid,
        `${resultHeader}\n\n😅 *PERSONNE N'A MISÉ DU BON CÔTÉ !*\n` +
          `💰 Toutes les mises (*${session.stake} pt${session.stake > 1 ? 's' : ''}* chacun) sont remboursées !`,
        mentions
      );
      await this.gm.finishGame(session.groupJid);
      return;
    }

    if (losers.length === 0) {
      for (const w of winners) {
        await this.awardPoints(session, w.jid, w.name, session.stake + 1);
      }
      await this.gm.sendMessage(
        session.groupJid,
        `${resultHeader}\n\n🔥 *CARTON PLEIN ! Tout le monde a gagné !*\n` +
          `💰 Chacun récupère sa mise (*${session.stake} pts*) + *+1 pt* offert par la maison !`,
        mentions
      );
      await this.gm.finishGame(session.groupJid);
      return;
    }

    // Partage intégral de la cagnotte (totalPot) entre les gagnants
    const baseShare = Math.floor(totalPot / winners.length);
    const remainder = totalPot % winners.length;
    const payoutLines = [];

    for (let i = 0; i < winners.length; i++) {
      const w = winners[i];
      const payout = baseShare + (i < remainder ? 1 : 0);
      const net = payout - session.stake;
      await this.awardPoints(session, w.jid, w.name, payout);
      payoutLines.push(`• ${mentionTag(w.jid)} : *+${payout} pts* _(gain net : +${net} pt${net > 1 ? 's' : ''})_`);
    }

    const loserTags = losers.map((l) => mentionTag(l.jid)).join(', ');
    await this.gm.sendMessage(
      session.groupJid,
      `${resultHeader}\n\n` +
        `💰 *CAGNOTTE TOTALE : ${totalPot} pts*\n` +
        `🏆 *Gagnants :*\n${payoutLines.join('\n')}\n\n` +
        `💸 *Perdants (-${session.stake} pt${session.stake > 1 ? 's' : ''}) :* ${loserTags}`,
      mentions
    );
    await this.gm.finishGame(session.groupJid);
  }

  buildPariVsRound(groupJid, roundIndex) {
    const kindOrder = ['calcul', 'vf', 'anagramme'];
    const kind = kindOrder[roundIndex % kindOrder.length];

    if (kind === 'calcul') {
      const a = Math.floor(Math.random() * 14) + 6;
      const b = Math.floor(Math.random() * 8) + 3;
      const c = Math.floor(Math.random() * 25) + 5;
      const add = Math.random() < 0.5;
      const answer = add ? a * b + c : a * b - c;
      const expr = `${a} × ${b} ${add ? '+' : '-'} ${c}`;
      return {
        kind: 'calcul',
        title: '🧮 CALCUL ÉCLAIR',
        prompt: `Combien font *${expr}* ?`,
        answer: String(answer),
        hint: 'Réponds juste avec le nombre !',
      };
    }

    if (kind === 'vf') {
      const [item] = this.gm.pickFreshItems(groupJid, QUITTE_QUESTIONS, 1, (q, i) => `pvs:${i}:${q.q}`);
      return {
        kind: 'vf',
        title: '⚡ VRAI OU FAUX (MORT SUBITE)',
        prompt: `_${item.q}_`,
        answer: item.answer,
        explain: item.explain,
        hint: 'Réponds *vrai* ou *faux* (une erreur donne le point à ton adversaire !).',
      };
    }

    const words = [
      'CHAMPION', 'VICTOIRE', 'CAMEROUN', 'DIAMANT', 'COURONNE', 'MYSTERE',
      'TONNERRE', 'PANTHERE', 'EQUILIBRE', 'STRATEGIE', 'TRIOMPHE', 'SOLAIRE',
      'MUSIQUE', 'PLANETE', 'LUMIERE', 'COURAGE', 'AVENIR', 'DESTIN',
    ];
    const [word] = this.gm.pickFreshItems(groupJid, words, 1, (w) => `pvsa:${w}`);
    let scrambled = word;
    for (let i = 0; i < 8 && scrambled === word; i++) {
      scrambled = shuffle(word.split('')).join('');
    }
    return {
      kind: 'anagramme',
      title: '🔤 ANAGRAMME EXPRESS',
      prompt: `Remets ces lettres dans l'ordre : *${scrambled.split('').join(' ')}*`,
      answer: word,
      hint: `Mot de ${word.length} lettres !`,
    };
  }

  async promptPariVsRound(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.resolved) return;
    this.gm.clearTimers(session);

    if (session.p1.wins >= 2 || session.p2.wins >= 2) {
      const winner = session.p1.wins >= 2 ? session.p1 : session.p2;
      const loser = winner.jid === session.p1.jid ? session.p2 : session.p1;
      await this.finishPariVs(session, winner, loser);
      return;
    }

    if (session.roundIndex >= 5) {
      if (session.p1.wins !== session.p2.wins) {
        const winner = session.p1.wins > session.p2.wins ? session.p1 : session.p2;
        const loser = winner.jid === session.p1.jid ? session.p2 : session.p1;
        await this.finishPariVs(session, winner, loser);
      } else {
        await this.refundPariBets(session);
        const tieMsg =
          session.mode === 'duel'
            ? `🤝 *ÉGALITÉ PARFAITE !* (${session.p1.wins}-${session.p2.wins})\n💰 Tous les parieurs sont intégralement remboursés !`
            : `🤝 *ÉGALITÉ PARFAITE !* (${session.p1.wins}-${session.p2.wins})\n` +
              `💰 ${mentionTag(session.p1.jid)} et ${mentionTag(session.p2.jid)} récupèrent chacun leur mise de *${session.stake} pt${session.stake > 1 ? 's' : ''}*.`;
        await this.gm.sendMessage(session.groupJid, tieMsg, [session.p1.jid, session.p2.jid]);
        await this.gm.finishGame(session.groupJid);
      }
      return;
    }

    const round = this.buildPariVsRound(session.groupJid, session.roundIndex);
    session.currentRound = round;
    session.roundActive = true;

    const roundNum = session.roundIndex + 1;
    const displayPot = session.mode === 'duel' ? session.bets.size * session.stake : session.stake * 2;
    session.roundTimer = setTimeout(async () => {
      if (!this.gm.sessions.has(session.groupJid) || session.resolved || session.currentRound !== round) return;
      session.roundActive = false;
      await this.gm.sendMessage(
        session.groupJid,
        `⏱️ *Temps écoulé !* La bonne réponse était : *${round.answer}*.\nScore inchangé : ${mentionTag(session.p1.jid)} *${session.p1.wins}* — *${session.p2.wins}* ${mentionTag(session.p2.jid)}.`,
        [session.p1.jid, session.p2.jid]
      );
      session.roundIndex += 1;
      await this.promptPariVsRound(session);
    }, 45_000);

    await this.gm.sendMessage(
      session.groupJid,
      `⚔️ *MANCHE ${roundNum} — ${round.title}*\n` +
        `📊 ${mentionTag(session.p1.jid)} *${session.p1.wins}* — *${session.p2.wins}* ${mentionTag(session.p2.jid)} • 💰 Cagnotte : *${displayPot} pts*\n\n` +
        `❓ ${round.prompt}\n` +
        `👉 _${round.hint}_ (45s — seuls les 2 duellistes jouent !)`,
      [session.p1.jid, session.p2.jid]
    );
  }

  async finishPariVs(session, winner, loser) {
    if (session.resolved) return;

    if (session.mode === 'duel') {
      const winningSide = winner.jid === session.p1.jid ? '1' : '2';
      const resultHeader =
        `⚔️🏆 *DUEL TERMINÉ !* ${mentionTag(winner.jid)} bat ${mentionTag(loser.jid)} (*${session.p1.wins}-${session.p2.wins}*) !`;
      await this.settlePariBets(session, winningSide, resultHeader, [session.p1.jid, session.p2.jid]);
      return;
    }

    this.gm.clearTimers(session);
    session.resolved = true;
    session.roundActive = false;

    const totalPot = session.stake * 2;
    await this.awardPoints(session, winner.jid, winner.name, totalPot);

    await this.gm.sendMessage(
      session.groupJid,
      `🏆⚔️ *VICTOIRE DE ${mentionTag(winner.jid)} !* (${session.p1.wins}-${session.p2.wins})\n\n` +
        `💰 ${mentionTag(winner.jid)} remporte toute la cagnotte : *+${totalPot} pts* _(gain net : +${session.stake} pt${session.stake > 1 ? 's' : ''})_ !\n` +
        `💸 ${mentionTag(loser.jid)} perd sa mise de *${session.stake} pt${session.stake > 1 ? 's' : ''}*.`,
      [winner.jid, loser.jid]
    );
    await this.gm.finishGame(session.groupJid);
  }

  async handlePariVsMessage(session, playerJid, playerName, text, messageKey) {
    const clean = cleanJid(playerJid);
    const norm = normalizeText(text);

    // Phase 1 : attente d'acceptation par l'adversaire
    if (session.phase === 'challenge') {
      if (clean === session.p1.jid && ['annuler', 'cancel', 'stop'].includes(norm)) {
        this.gm.clearTimers(session);
        session.resolved = true;
        await this.gm.sendMessage(
          session.groupJid,
          `🚫 ${mentionTag(session.p1.jid)} a annulé son défi. Aucun point débité.`,
          [session.p1.jid]
        );
        await this.gm.finishGame(session.groupJid);
        return true;
      }

      if (clean !== session.p2.jid) return false;

      if (['refuser', 'non', 'no', 'nope', 'decline', 'annuler'].includes(norm)) {
        this.gm.clearTimers(session);
        session.resolved = true;
        await this.gm.reactMessage(session.groupJid, messageKey, '❌');
        await this.gm.sendMessage(
          session.groupJid,
          `🐔 ${mentionTag(session.p2.jid)} a refusé le défi de ${mentionTag(session.p1.jid)} ! Aucun point débité.`,
          [session.p1.jid, session.p2.jid]
        );
        await this.gm.finishGame(session.groupJid);
        return true;
      }

      if (!['accepter', 'accept', 'oui', 'yes', 'ok', 'go', 'pret', 'relever', 'jeprends'].includes(norm)) {
        return false;
      }

      session.p2.name = playerName;

      // Vérifie les soldes des deux joueurs au moment exact de l'acceptation
      const [prof1, prof2] = await Promise.all([
        scoreRepository.getPlayerProfile(session.groupJid, session.p1.jid),
        scoreRepository.getPlayerProfile(session.groupJid, session.p2.jid),
      ]);
      const bal1 = Math.max(0, Number(prof1?.points) || 0);
      const bal2 = Math.max(0, Number(prof2?.points) || 0);

      if (bal1 < session.stake) {
        this.gm.clearTimers(session);
        session.resolved = true;
        await this.gm.sendMessage(
          session.groupJid,
          `⚔️ Défi annulé : ${mentionTag(session.p1.jid)} n'a plus assez de points (*${bal1}/${session.stake} pts*).`,
          [session.p1.jid]
        );
        await this.gm.finishGame(session.groupJid);
        return true;
      }
      if (bal2 < session.stake) {
        await this.gm.reactMessage(session.groupJid, messageKey, '❌');
        await this.gm.sendMessage(
          session.groupJid,
          `⚔️ ${mentionTag(session.p2.jid)}, tu n'as pas assez de points (*${bal2} pt${bal2 > 1 ? 's' : ''}*) pour suivre la mise de *${session.stake} pts* !`,
          [session.p2.jid]
        );
        return true;
      }

      // Débit immédiat des deux joueurs + enregistrement dans session.bets (pour remboursement !stop)
      const [after1, after2] = await Promise.all([
        scoreRepository.adjustPlayerPoints({
          groupJid: session.groupJid,
          groupName: session.groupName,
          playerJid: session.p1.jid,
          playerName: session.p1.name,
          delta: -session.stake,
        }),
        scoreRepository.adjustPlayerPoints({
          groupJid: session.groupJid,
          groupName: session.groupName,
          playerJid: session.p2.jid,
          playerName: session.p2.name,
          delta: -session.stake,
        }),
      ]);
      if (after1 === null || after2 === null) {
        await this.gm.sendMessage(session.groupJid, `⚠️ Erreur lors du débit des mises. Réessayez !`);
        await this.gm.finishGame(session.groupJid);
        return true;
      }

      session.bets.set(session.p1.jid, { jid: session.p1.jid, name: session.p1.name, side: '1', order: 1 });
      session.bets.set(session.p2.jid, { jid: session.p2.jid, name: session.p2.name, side: '2', order: 2 });
      session.phase = 'playing';

      await this.gm.reactMessage(session.groupJid, messageKey, '🔥');
      await this.gm.sendMessage(
        session.groupJid,
        `⚔️🔥 *DÉFI ACCEPTÉ !* ${mentionTag(session.p1.jid)} vs ${mentionTag(session.p2.jid)}\n` +
          `💰 *${session.stake * 2} pts* en jeu — Le premier à *2 manches gagnées* rafle tout !`,
        [session.p1.jid, session.p2.jid]
      );
      await this.promptPariVsRound(session);
      return true;
    }

    // Phase 2 : duel actif — seuls les 2 duellistes peuvent répondre
    if (clean !== session.p1.jid && clean !== session.p2.jid) return false;
    const cur = session.currentRound;
    if (!cur) return false;

    const responder = clean === session.p1.jid ? session.p1 : session.p2;
    const opponent = clean === session.p1.jid ? session.p2 : session.p1;
    responder.name = playerName;

    if (cur.kind === 'calcul') {
      const cleanedNum = text.trim().replace(/\s+/g, '');
      if (!/^-?\d+$/.test(cleanedNum)) return false;
      if (cleanedNum === cur.answer) {
        this.gm.clearTimers(session);
        session.roundActive = false;
        responder.wins += 1;
        await this.gm.reactMessage(session.groupJid, messageKey, '✅');
        await this.gm.sendMessage(
          session.groupJid,
          `✅ *POINT POUR ${mentionTag(responder.jid)} !* (Réponse : *${cur.answer}*)\n` +
            `📊 Score : ${mentionTag(session.p1.jid)} *${session.p1.wins}* — *${session.p2.wins}* ${mentionTag(session.p2.jid)}`,
          [session.p1.jid, session.p2.jid]
        );
        session.roundIndex += 1;
        await this.promptPariVsRound(session);
        return true;
      }
      await this.gm.reactMessage(session.groupJid, messageKey, '❌');
      return true;
    }

    if (cur.kind === 'vf') {
      if (!['vrai', 'faux', 'v', 'f'].includes(norm)) return false;
      const choice = norm.startsWith('v') ? 'vrai' : 'faux';
      this.gm.clearTimers(session);
      session.roundActive = false;
      if (choice === cur.answer) {
        responder.wins += 1;
        await this.gm.reactMessage(session.groupJid, messageKey, '✅');
        await this.gm.sendMessage(
          session.groupJid,
          `✅ *EXACT ${mentionTag(responder.jid)} !* ${cur.explain}\n` +
            `📊 Score : ${mentionTag(session.p1.jid)} *${session.p1.wins}* — *${session.p2.wins}* ${mentionTag(session.p2.jid)}`,
          [session.p1.jid, session.p2.jid]
        );
      } else {
        opponent.wins += 1;
        await this.gm.reactMessage(session.groupJid, messageKey, '💥');
        await this.gm.sendMessage(
          session.groupJid,
          `💥 *ERREUR DE ${mentionTag(responder.jid)} !* ${cur.explain}\n` +
            `Point attribué à ${mentionTag(opponent.jid)} !\n` +
            `📊 Score : ${mentionTag(session.p1.jid)} *${session.p1.wins}* — *${session.p2.wins}* ${mentionTag(session.p2.jid)}`,
          [session.p1.jid, session.p2.jid]
        );
      }
      session.roundIndex += 1;
      await this.promptPariVsRound(session);
      return true;
    }

    if (cur.kind === 'anagramme') {
      if (isAnswerMatch(text, [cur.answer])) {
        this.gm.clearTimers(session);
        session.roundActive = false;
        responder.wins += 1;
        await this.gm.reactMessage(session.groupJid, messageKey, '✅');
        await this.gm.sendMessage(
          session.groupJid,
          `✅ *TROUVÉ PAR ${mentionTag(responder.jid)} !* Le mot était *${cur.answer}*.\n` +
            `📊 Score : ${mentionTag(session.p1.jid)} *${session.p1.wins}* — *${session.p2.wins}* ${mentionTag(session.p2.jid)}`,
          [session.p1.jid, session.p2.jid]
        );
        session.roundIndex += 1;
        await this.promptPariVsRound(session);
        return true;
      }
      return false;
    }

    return false;
  }
}
