import { config } from '../config.js';
import { scoreRepository } from '../db/repository.js';
import { normalizeText, shuffle } from '../utils/normalize.js';

export const WEREWOLF_ROLES = {
  loup: {
    id: 'loup',
    name: 'Loup-Garou',
    emoji: '🐺',
    team: 'loups',
    desc: 'Chaque nuit, tu choisis en privé une victime à dévorer avec ta meute. Le jour, bluffe pour ne pas te faire démasquer !',
  },
  voyante: {
    id: 'voyante',
    name: 'Voyante',
    emoji: '🔮',
    team: 'village',
    desc: 'Chaque nuit, tu peux espionner en privé le vrai rôle d’un joueur vivant.',
  },
  sorciere: {
    id: 'sorciere',
    name: 'Sorcière',
    emoji: '🧪',
    team: 'village',
    desc: 'Tu possèdes 1 potion de vie (sauver la victime des loups) et 1 potion de mort (éliminer un suspect) pour toute la partie.',
  },
  chasseur: {
    id: 'chasseur',
    name: 'Chasseur',
    emoji: '🏹',
    team: 'village',
    desc: 'Si tu es éliminé(e) (nuit ou jour), tu tires une dernière balle pour entraîner un autre joueur dans ta chute !',
  },
  garde: {
    id: 'garde',
    name: 'Salvateur',
    emoji: '🛡️',
    team: 'village',
    desc: 'Chaque nuit, tu protèges un joueur contre l’attaque des Loups-Garous (impossible de protéger la même personne deux nuits de suite).',
  },
  cupidon: {
    id: 'cupidon',
    name: 'Cupidon',
    emoji: '💘',
    team: 'village',
    desc: 'Lors de la 1re nuit, tu désignes en privé 2 amoureux (ex: `1 2`). Si l’un meurt, l’autre meurt immédiatement de chagrin !',
  },
  petitefille: {
    id: 'petitefille',
    name: 'Petite Fille',
    emoji: '👧',
    team: 'village',
    desc: 'Tu entrouvres les yeux la nuit : quand les Loups chassent, tu reçois en privé un indice discret sur l’un des Loups !',
  },
  villageois: {
    id: 'villageois',
    name: 'Simple Villageois',
    emoji: '🧑‍🌾',
    team: 'village',
    desc: 'Tu es dans le camp du Village ! Tu n’as rien à faire la nuit — retourne dans le groupe, repère qui ment et vote le jour pour éliminer les Loups !',
  },
};

function mentionTag(jid) {
  return `@${String(jid || '').split('@')[0]}`;
}

function cleanJid(jid) {
  return String(jid || '').replace(/:\d+@/, '@');
}

function extractDigits(jid) {
  return cleanJid(jid).split('@')[0].replace(/\D/g, '');
}

export function matchWerewolfPlayer(players, senderJid, senderAltJid = '') {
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
 * Distribue les rôles équilibrés selon le nombre de joueurs (4 à 16+).
 */
export function assignWerewolfRoles(participants) {
  const n = participants.length;
  const deck = [];

  if (n <= 4) {
    deck.push('loup', 'voyante', 'sorciere', 'villageois');
  } else if (n === 5) {
    deck.push('loup', 'voyante', 'sorciere', 'chasseur', 'villageois');
  } else if (n === 6) {
    deck.push('loup', 'loup', 'voyante', 'sorciere', 'chasseur', 'villageois');
  } else if (n === 7) {
    deck.push('loup', 'loup', 'voyante', 'sorciere', 'chasseur', 'garde', 'villageois');
  } else if (n === 8) {
    deck.push('loup', 'loup', 'voyante', 'sorciere', 'chasseur', 'garde', 'cupidon', 'villageois');
  } else if (n <= 10) {
    deck.push('loup', 'loup', 'voyante', 'sorciere', 'chasseur', 'garde', 'cupidon', 'petitefille');
    while (deck.length < n) deck.push('villageois');
  } else {
    deck.push('loup', 'loup', 'loup', 'voyante', 'sorciere', 'chasseur', 'garde', 'cupidon', 'petitefille');
    while (deck.length < n) deck.push('villageois');
  }

  const shuffledRoles = shuffle(deck);
  return participants.map((p, idx) => ({
    jid: cleanJid(p.jid),
    dmJid: cleanJid(p.dmJid || p.jid),
    name: p.name || cleanJid(p.jid).split('@')[0],
    role: shuffledRoles[idx],
    alive: true,
  }));
}

export function getAlivePlayers(session) {
  return session.players.filter((p) => p.alive);
}

export function checkWerewolfWinner(session) {
  const alive = getAlivePlayers(session);
  // Victoire spéciale du Couple (Loup + Villageois amoureux seuls survivants)
  if (
    alive.length === 2 &&
    Array.isArray(session.lovers) &&
    session.lovers.length === 2 &&
    alive.every((p) => session.lovers.includes(p.jid)) &&
    alive.some((p) => p.role === 'loup') &&
    alive.some((p) => p.role !== 'loup')
  ) {
    return 'couple';
  }

  const wolves = alive.filter((p) => p.role === 'loup');
  const villagers = alive.filter((p) => p.role !== 'loup');

  if (wolves.length === 0) return 'village';
  if (wolves.length >= villagers.length) return 'loups';
  return null;
}

/**
 * Contrôleur complet d'une partie de Loup-Garou, attaché au GameManager.
 */
export class WerewolfController {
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

  async launchGame(session) {
    session.players = assignWerewolfRoles(session.participants);
    session.nightNumber = 0;
    session.phase = 'starting';
    session.witchPotions = { heal: true, poison: true };
    session.lastGuardedJid = null;
    session.lovers = []; // [jid1, jid2] désignés par Cupidon à la Nuit 1
    session.nightActions = {};
    session.dayVotes = new Map();
    session.pendingHunter = null;
    session.afterHunterNext = null;

    const wolves = session.players.filter((p) => p.role === 'loup');
    const roleCounts = new Map();
    for (const p of session.players) {
      roleCounts.set(p.role, (roleCounts.get(p.role) || 0) + 1);
    }
    const composition = [...roleCounts.entries()]
      .map(([r, count]) => `${WEREWOLF_ROLES[r].emoji} ${count}× ${WEREWOLF_ROLES[r].name}`)
      .join(' • ');

    await this.gm.sendMessage(
      session.groupJid,
      `🐺 *LOUP-GAROU LANCÉ !* (${session.players.length} joueurs)\n\n` +
        `🎭 *Composition du village :*\n${composition}\n\n` +
        `📩 *Je viens d'envoyer à chacun son rôle secret en message privé !*\n` +
        `_Ne montrez votre rôle à personne… La première nuit tombe dans un instant 🌙_`,
      session.players.map((p) => p.jid)
    );

    // Envoie les rôles secrets en privé
    for (const p of session.players) {
      const info = WEREWOLF_ROLES[p.role];
      let packLine = '';
      if (p.role === 'loup' && wolves.length > 1) {
        const allies = wolves
          .filter((w) => w.jid !== p.jid)
          .map((w) => `*${w.name}*`)
          .join(', ');
        packLine = `\n🐺 *Ta meute :* ${allies}`;
      }
      await this.sendDM(
        p,
        `🎭 *LOUP-GAROU (${session.groupName})*\n\n` +
          `Ton rôle secret est : ${info.emoji} *${info.name.toUpperCase()}*\n` +
          `_${info.desc}_${packLine}\n\n` +
          `🤫 _Garde-le secret et attends mes instructions pour la nuit !_`
      );
    }

    await this.startNight(session);
  }

  async startNight(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    session.nightNumber += 1;
    session.phase = 'night';
    session.nightActions = {
      wolfVotes: new Map(), // wolfJid -> targetJid
      seerTarget: null,
      guardTarget: null,
      cupidDone: session.nightNumber > 1,
      witchDecision: null, // { type: 'heal' | 'poison' | 'pass', targetJid? }
    };

    const alive = getAlivePlayers(session);
    const wolves = alive.filter((p) => p.role === 'loup');
    const seer = alive.find((p) => p.role === 'voyante');
    const guard = alive.find((p) => p.role === 'garde');
    const cupid = session.nightNumber === 1 ? alive.find((p) => p.role === 'cupidon') : null;

    const numberedTargets = (list) =>
      list.map((p, idx) => `*${idx + 1}.* ${p.name}`).join('\n');

    session.nightLists = {
      wolfTargets: alive.filter((p) => p.role !== 'loup'),
      seerTargets: seer ? alive.filter((p) => p.jid !== seer.jid) : [],
      guardTargets: guard ? alive.filter((p) => p.jid !== session.lastGuardedJid) : [],
      cupidTargets: cupid ? [...alive] : [],
    };

    await this.gm.sendMessage(
      session.groupJid,
      `🌙 *NUIT #${session.nightNumber} — Le village s'endort…*\n\n` +
        `📩 Les joueurs avec un pouvoir secret (🐺 Loups${seer ? ', 🔮 Voyante' : ''}${guard ? ', 🛡️ Salvateur' : ''}${cupid ? ', 💘 Cupidon' : ''}) viennent de recevoir un *message privé* : répondez juste par un chiffre !\n` +
        `😴 _Si tu n'as rien reçu en privé de ${config.botName}, tu n'as rien à faire : attends simplement le matin !_ (⏳ 55s)`
    );

    // 1. Loups-Garous en MP
    for (const w of wolves) {
      await this.sendDM(
        w,
        `🌙 *NUIT #${session.nightNumber} — À toi de chasser 🐺 !*\n` +
          `Qui veux-tu dévorer cette nuit ? Réponds par le *numéro* :\n\n` +
          `${numberedTargets(session.nightLists.wolfTargets)}`
      );
    }

    // 2. Voyante en MP
    if (seer && session.nightLists.seerTargets.length > 0) {
      await this.sendDM(
        seer,
        `🔮 *NUIT #${session.nightNumber} — Voyante !*\n` +
          `De qui veux-tu découvrir le vrai rôle ? Réponds par le *numéro* :\n\n` +
          `${numberedTargets(session.nightLists.seerTargets)}`
      );
    }

    // 3. Salvateur (Garde) en MP
    if (guard && session.nightLists.guardTargets.length > 0) {
      await this.sendDM(
        guard,
        `🛡️ *NUIT #${session.nightNumber} — Salvateur !*\n` +
          `Qui veux-tu protéger cette nuit ? Réponds par le *numéro* :\n\n` +
          `${numberedTargets(session.nightLists.guardTargets)}`
      );
    }

    // 4. Cupidon (Nuit 1 uniquement) en MP
    if (cupid && session.nightLists.cupidTargets.length >= 2) {
      await this.sendDM(
        cupid,
        `💘 *NUIT #1 — Cupidon !*\n` +
          `Choisis *2 joueurs* à unir par les flèches de l'amour en envoyant leurs *2 numéros séparés par un espace* (ex: \`1 3\`) :\n\n` +
          `${numberedTargets(session.nightLists.cupidTargets)}`
      );
    }

    session.roundTimer = setTimeout(() => {
      this.finishMainNightPhase(session);
    }, 55 * 1000);
  }

  checkIfMainNightComplete(session) {
    if (session.phase !== 'night') return false;
    const alive = getAlivePlayers(session);
    const wolves = alive.filter((p) => p.role === 'loup');
    const seer = alive.find((p) => p.role === 'voyante');
    const guard = alive.find((p) => p.role === 'garde');
    const cupid = session.nightNumber === 1 ? alive.find((p) => p.role === 'cupidon') : null;

    const wolvesDone = wolves.every((w) => session.nightActions.wolfVotes.has(w.jid));
    const seerDone = !seer || session.nightLists.seerTargets.length === 0 || Boolean(session.nightActions.seerTarget);
    const guardDone = !guard || session.nightLists.guardTargets.length === 0 || Boolean(session.nightActions.guardTarget);
    const cupidDone = !cupid || Boolean(session.nightActions.cupidDone);

    return wolvesDone && seerDone && guardDone && cupidDone;
  }

  computeWolfTarget(session) {
    const counts = new Map();
    for (const targetJid of session.nightActions.wolfVotes.values()) {
      counts.set(targetJid, (counts.get(targetJid) || 0) + 1);
    }
    if (counts.size === 0) return null;
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return sorted[0][0];
  }

  async finishMainNightPhase(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'night') return;
    this.gm.clearTimers(session);

    const guardTarget = session.nightActions.guardTarget || null;
    session.lastGuardedJid = guardTarget;

    let wolfVictimJid = this.computeWolfTarget(session);

    // Petite Fille : reçoit un indice discret en MP sur l'un des Loups vivants !
    const littleGirl = getAlivePlayers(session).find((p) => p.role === 'petitefille');
    const aliveWolves = getAlivePlayers(session).filter((p) => p.role === 'loup');
    if (littleGirl && aliveWolves.length > 0 && wolfVictimJid) {
      const spiedWolf = aliveWolves[Math.floor(Math.random() * aliveWolves.length)];
      const initial = (spiedWolf.name || '?').trim().charAt(0).toUpperCase();
      await this.sendDM(
        littleGirl,
        `👧 *Espionnage nocturne (Petite Fille) :*\n` +
          `Tu as aperçu une ombre rôder dans la nuit… Le prénom/pseudo de l'un des Loups commence par la lettre *« ${initial} »* ! 🤫`
      );
    }

    if (wolfVictimJid && wolfVictimJid === guardTarget) {
      wolfVictimJid = null; // Protégé par le Garde !
    }
    session.nightActions.resolvedWolfVictim = wolfVictimJid;

    // Si la Sorcière est vivante et a encore au moins une potion -> phase Sorcière (35s)
    const witch = getAlivePlayers(session).find((p) => p.role === 'sorciere');
    const hasPotion = session.witchPotions.heal || session.witchPotions.poison;
    if (witch && hasPotion) {
      session.phase = 'witch';
      const victimPlayer = wolfVictimJid
        ? session.players.find((p) => p.jid === wolfVictimJid)
        : null;
      const poisonTargets = getAlivePlayers(session).filter((p) => p.jid !== witch.jid);
      session.nightLists.poisonTargets = poisonTargets;

      const lines = [`🧪 *NUIT #${session.nightNumber} — Sorcière, réveille-toi !*\n`];
      if (victimPlayer) {
        lines.push(`🐺 Les Loups ont attaqué *${victimPlayer.name}* cette nuit.`);
      } else {
        lines.push(`✨ Personne n'a été attaqué (ou le Garde a bloqué l'attaque).`);
      }
      lines.push('');
      if (session.witchPotions.heal && victimPlayer) {
        lines.push(`💚 Tape *\`sauver\`* pour utiliser ta potion de vie sur *${victimPlayer.name}*`);
      }
      if (session.witchPotions.poison && poisonTargets.length > 0) {
        lines.push(`☠️ Tape *\`tuer <numéro>\`* pour empoisonner quelqu'un :`);
        lines.push(poisonTargets.map((p, i) => `  *${i + 1}.* ${p.name}`).join('\n'));
      }
      lines.push(`⏭️ Ou tape *\`rien\`* pour garder tes potions. (⏳ 35s)`);

      await this.sendDM(witch, lines.join('\n'));

      session.roundTimer = setTimeout(() => {
        this.resolveNight(session);
      }, 35 * 1000);
      return;
    }

    await this.resolveNight(session);
  }

  async applyLoverHeartbreak(session, newlyDeadPlayers) {
    if (!Array.isArray(session.lovers) || session.lovers.length !== 2) return [];
    const heartbreakVictims = [];
    for (const dead of [...newlyDeadPlayers]) {
      if (session.lovers.includes(dead.jid)) {
        const partnerJid = session.lovers.find((j) => j !== dead.jid);
        const partner = session.players.find((p) => p.jid === partnerJid && p.alive);
        if (partner) {
          partner.alive = false;
          heartbreakVictims.push({ partner, lostLove: dead });
          newlyDeadPlayers.push(partner);
        }
      }
    }
    for (const { partner, lostLove } of heartbreakVictims) {
      const r = WEREWOLF_ROLES[partner.role];
      await this.gm.sendMessage(
        session.groupJid,
        `💔 *DRAME AMOUREUX !* Fou/folle de chagrin après la mort de ${mentionTag(lostLove.jid)}, son âme sœur ${mentionTag(partner.jid)} meurt à son tour !\n` +
          `🎭 Son rôle était : ${r.emoji} *${r.name.toUpperCase()}* !`,
        [lostLove.jid, partner.jid]
      );
    }
    return heartbreakVictims.map((h) => h.partner);
  }

  async resolveNight(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    if (session.phase !== 'night' && session.phase !== 'witch') return;
    this.gm.clearTimers(session);

    const deadTonight = [];
    let wolfVictimJid = session.nightActions.resolvedWolfVictim || null;
    const wd = session.nightActions.witchDecision;

    if (wd?.type === 'heal' && session.witchPotions.heal && wolfVictimJid) {
      session.witchPotions.heal = false;
      wolfVictimJid = null;
    }
    if (wolfVictimJid) deadTonight.push(wolfVictimJid);

    if (wd?.type === 'poison' && session.witchPotions.poison && wd.targetJid) {
      session.witchPotions.poison = false;
      if (!deadTonight.includes(wd.targetJid)) deadTonight.push(wd.targetJid);
    }

    const diedPlayers = [];
    for (const jid of deadTonight) {
      const p = session.players.find((pl) => pl.jid === jid && pl.alive);
      if (p) {
        p.alive = false;
        diedPlayers.push(p);
      }
    }

    if (diedPlayers.length === 0) {
      await this.gm.sendMessage(
        session.groupJid,
        `☀️ *MATIN #${session.nightNumber} — Le soleil se lève !*\n\n` +
          `✨ *Miracle !* Personne n'est mort cette nuit !`
      );
    } else {
      const deathLines = diedPlayers.map((p) => {
        const r = WEREWOLF_ROLES[p.role];
        return `💀 ${mentionTag(p.jid)} a été éliminé(e) cette nuit — c'était ${r.emoji} *${r.name}* !`;
      });
      await this.gm.sendMessage(
        session.groupJid,
        `☀️ *MATIN #${session.nightNumber} — Le village se réveille sous le choc…*\n\n` +
          `${deathLines.join('\n')}`,
        diedPlayers.map((p) => p.jid)
      );
      await this.applyLoverHeartbreak(session, diedPlayers);
    }

    const deadHunter = diedPlayers.find((p) => p.role === 'chasseur');
    if (deadHunter) {
      await this.triggerHunterShot(session, deadHunter, 'day_vote');
      return;
    }

    const winner = checkWerewolfWinner(session);
    if (winner) {
      await this.concludeGame(session, winner);
      return;
    }

    await this.startDayVote(session);
  }

  async triggerHunterShot(session, hunter, nextPhase) {
    const targets = getAlivePlayers(session);
    if (targets.length === 0) {
      const winner = checkWerewolfWinner(session);
      if (winner) return this.concludeGame(session, winner);
      return nextPhase === 'night' ? this.startNight(session) : this.startDayVote(session);
    }

    session.phase = 'hunter_shot';
    session.pendingHunter = hunter;
    session.afterHunterNext = nextPhase;
    session.hunterTargets = targets;

    const list = targets.map((p, i) => `*${i + 1}.* ${mentionTag(p.jid)}`).join('\n');
    await this.gm.sendMessage(
      session.groupJid,
      `🏹 *DERNIER SOUFFLE DU CHASSEUR (${mentionTag(hunter.jid)}) !*\n` +
        `Avant de mourir, choisis qui tu entraînes avec toi en tapant son *numéro* (ou \`@mention\`) :\n\n` +
        `${list}\n\n⏳ 40 secondes !`,
      [hunter.jid, ...targets.map((t) => t.jid)]
    );

    session.roundTimer = setTimeout(async () => {
      if (session.phase !== 'hunter_shot') return;
      await this.gm.sendMessage(
        session.groupJid,
        `⏰ Le Chasseur n'a pas tiré à temps !`
      );
      await this.continueAfterHunter(session);
    }, 40 * 1000);
  }

  async continueAfterHunter(session) {
    this.gm.clearTimers(session);
    const next = session.afterHunterNext;
    session.pendingHunter = null;
    session.afterHunterNext = null;

    const winner = checkWerewolfWinner(session);
    if (winner) {
      await this.concludeGame(session, winner);
      return;
    }
    if (next === 'night') {
      await this.startNight(session);
    } else {
      await this.startDayVote(session);
    }
  }

  async startDayVote(session) {
    if (!this.gm.sessions.has(session.groupJid)) return;
    this.gm.clearTimers(session);

    session.phase = 'day_vote';
    session.dayVotes = new Map();
    const alive = getAlivePlayers(session);
    session.dayVoteTargets = alive;

    const list = alive.map((p, idx) => `*${idx + 1}.* ${mentionTag(p.jid)}`).join('\n');
    await this.gm.sendMessage(
      session.groupJid,
      `⚖️ *VOTE DU VILLAGE — JOUR #${session.nightNumber}*\n` +
        `Discutez pour deviner qui est le Loup, puis votez pour éliminer un suspect !\n\n` +
        `${list}\n\n` +
        `👉 *Comment voter :* tape juste le *chiffre* de ton suspect (ex: \`2\`), ou *\`passer\`* pour ne voter contre personne.\n` +
        `⏳ *90 secondes* (se termine dès que tous les survivants ont voté).`,
      alive.map((p) => p.jid)
    );

    session.roundTimer = setTimeout(() => {
      this.resolveDayVote(session);
    }, 90 * 1000);
  }

  async resolveDayVote(session) {
    if (!this.gm.sessions.has(session.groupJid) || session.phase !== 'day_vote') return;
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
        `⚖️ *Verdict du village :* ${isTie ? 'Égalité parfaite !' : 'Aucun vote décisif !'}\n` +
          `Personne n'est éliminé aujourd'hui. La nuit va bientôt tomber…`
      );
      await this.startNight(session);
      return;
    }

    const [eliminatedJid, voteCount] = sorted[0];
    const victim = session.players.find((p) => p.jid === eliminatedJid && p.alive);
    if (!victim) {
      await this.startNight(session);
      return;
    }

    victim.alive = false;
    const r = WEREWOLF_ROLES[victim.role];
    await this.gm.sendMessage(
      session.groupJid,
      `🔥 *VERDICT DU VILLAGE !*\n\n` +
        `${mentionTag(victim.jid)} est éliminé(e) avec *${voteCount} vote${voteCount > 1 ? 's' : ''}* !\n` +
        `🎭 Son vrai rôle était : ${r.emoji} *${r.name.toUpperCase()}* !`,
      [victim.jid]
    );
    const dayDead = [victim];
    await this.applyLoverHeartbreak(session, dayDead);

    const deadHunter = dayDead.find((p) => p.role === 'chasseur');
    if (deadHunter) {
      await this.triggerHunterShot(session, deadHunter, 'night');
      return;
    }

    const winner = checkWerewolfWinner(session);
    if (winner) {
      await this.concludeGame(session, winner);
      return;
    }

    await this.startNight(session);
  }

  async handlePrivateMessage(session, senderJid, senderAltJid, text) {
    const player = matchWerewolfPlayer(session.players, senderJid, senderAltJid);
    if (!player) return false;

    const norm = normalizeText(text);

    // Chasseur en MP (si jamais il répond en MP)
    if (session.phase === 'hunter_shot' && session.pendingHunter?.jid === player.jid) {
      return this.processHunterInput(session, player, norm, []);
    }

    if (!player.alive) {
      await this.sendDM(player, `💀 Tu es éliminé(e) dans cette partie — regarde la suite en silence !`);
      return true;
    }

    // Phase NUIT : Cupidon / Loup / Voyante / Salvateur
    if (session.phase === 'night') {
      if (player.role === 'cupidon' && session.nightNumber === 1) {
        if (session.nightActions.cupidDone) {
          await this.sendDM(player, `💘 Tu as déjà uni les deux amoureux !`);
          return true;
        }
        const pairMatch = norm.match(/^(?:amour\s+)?(\d+)[\s,;/-]+(\d+)$/);
        if (!pairMatch) {
          await this.sendDM(player, `💘 Envoie *2 numéros différents* séparés par un espace (ex: \`1 2\`).`);
          return true;
        }
        const i1 = Number(pairMatch[1]) - 1;
        const i2 = Number(pairMatch[2]) - 1;
        const t1 = session.nightLists.cupidTargets?.[i1];
        const t2 = session.nightLists.cupidTargets?.[i2];
        if (!t1 || !t2 || i1 === i2) {
          await this.sendDM(player, `⚠️ Choisis 2 numéros valides et différents entre 1 et ${session.nightLists.cupidTargets.length} !`);
          return true;
        }
        session.lovers = [t1.jid, t2.jid];
        session.nightActions.cupidDone = true;
        await this.sendDM(player, `💘 Flèches tirées ! *${t1.name}* et *${t2.name}* sont désormais liés par l'amour.`);
        await this.sendDM(
          t1,
          `💘 *Coup de foudre !* Cupidon t'a uni(e) secrètement à *${t2.name}* !\n_Protège-le/la à tout prix : si l'un de vous meurt, l'autre meurt de chagrin !_`
        );
        await this.sendDM(
          t2,
          `💘 *Coup de foudre !* Cupidon t'a uni(e) secrètement à *${t1.name}* !\n_Protège-le/la à tout prix : si l'un de vous meurt, l'autre meurt de chagrin !_`
        );
        if (this.checkIfMainNightComplete(session)) {
          await this.finishMainNightPhase(session);
        }
        return true;
      }

      const numMatch = norm.match(/^(?:(?:numero|choix|vote)\s+)?(\d+)$/);
      if (!numMatch) return false;
      const idx = Number(numMatch[1]) - 1;

      if (player.role === 'loup') {
        const target = session.nightLists.wolfTargets?.[idx];
        if (!target) {
          await this.sendDM(player, `⚠️ Numéro invalide ! Choisis entre 1 et ${session.nightLists.wolfTargets.length}.`);
          return true;
        }
        session.nightActions.wolfVotes.set(player.jid, target.jid);
        await this.sendDM(player, `🐺 Choix enregistré : tu cibles *${target.name}* cette nuit !`);
        if (this.checkIfMainNightComplete(session)) {
          await this.finishMainNightPhase(session);
        }
        return true;
      }

      if (player.role === 'voyante') {
        if (session.nightActions.seerTarget) {
          await this.sendDM(player, `🔮 Tu as déjà utilisé ta vision cette nuit !`);
          return true;
        }
        const target = session.nightLists.seerTargets?.[idx];
        if (!target) {
          await this.sendDM(player, `⚠️ Numéro invalide ! Choisis entre 1 et ${session.nightLists.seerTargets.length}.`);
          return true;
        }
        session.nightActions.seerTarget = target.jid;
        const r = WEREWOLF_ROLES[target.role];
        await this.sendDM(
          player,
          `🔮 *Vision nocturne :* *${target.name}* est ${r.emoji} *${r.name.toUpperCase()}* !`
        );
        if (this.checkIfMainNightComplete(session)) {
          await this.finishMainNightPhase(session);
        }
        return true;
      }

      if (player.role === 'garde') {
        if (session.nightActions.guardTarget) {
          await this.sendDM(player, `🛡️ Tu as déjà choisi qui protéger cette nuit !`);
          return true;
        }
        const target = session.nightLists.guardTargets?.[idx];
        if (!target) {
          await this.sendDM(player, `⚠️ Numéro invalide ! Choisis entre 1 et ${session.nightLists.guardTargets.length}.`);
          return true;
        }
        session.nightActions.guardTarget = target.jid;
        await this.sendDM(player, `🛡️ Tu protèges *${target.name}* cette nuit !`);
        if (this.checkIfMainNightComplete(session)) {
          await this.finishMainNightPhase(session);
        }
        return true;
      }

      return false;
    }

    // Phase SORCIÈRE en MP
    if (session.phase === 'witch' && player.role === 'sorciere') {
      if (['rien', 'passer', 'non', 'skip'].includes(norm)) {
        session.nightActions.witchDecision = { type: 'pass' };
        await this.sendDM(player, `🧪 Compris ! Tu gardes tes potions pour plus tard.`);
        await this.resolveNight(session);
        return true;
      }

      if (['sauver', 'sauve', 'soigner', 'vie', 'heal'].includes(norm)) {
        if (!session.witchPotions.heal || !session.nightActions.resolvedWolfVictim) {
          await this.sendDM(player, `⚠️ Impossible d'utiliser la potion de vie maintenant.`);
          return true;
        }
        session.nightActions.witchDecision = { type: 'heal' };
        await this.sendDM(player, `💚 Potion de vie utilisée ! La victime est sauvée cette nuit.`);
        await this.resolveNight(session);
        return true;
      }

      const poisonMatch = norm.match(/^(?:tuer|poison|empoisonner|mort)\s+(\d+)$/);
      if (poisonMatch) {
        if (!session.witchPotions.poison) {
          await this.sendDM(player, `⚠️ Tu as déjà utilisé ta potion de mort !`);
          return true;
        }
        const idx = Number(poisonMatch[1]) - 1;
        const target = session.nightLists.poisonTargets?.[idx];
        if (!target) {
          await this.sendDM(player, `⚠️ Numéro invalide !`);
          return true;
        }
        session.nightActions.witchDecision = { type: 'poison', targetJid: target.jid };
        await this.sendDM(player, `☠️ Potion de mort utilisée sur *${target.name}* !`);
        await this.resolveNight(session);
        return true;
      }
    }

    return false;
  }

  async processHunterInput(session, hunter, norm, mentionedJids) {
    let target = null;
    if (mentionedJids.length > 0) {
      target = session.hunterTargets.find((p) => p.jid === cleanJid(mentionedJids[0]));
    } else {
      const m = norm.match(/^(?:(?:tirer|tuer|numero)\s+)?(\d+)$/);
      if (m) target = session.hunterTargets[Number(m[1]) - 1];
    }
    if (!target) return false;

    target.alive = false;
    const r = WEREWOLF_ROLES[target.role];
    await this.gm.sendMessage(
      session.groupJid,
      `💥 *PAN !* Le Chasseur ${mentionTag(hunter.jid)} emporte ${mentionTag(target.jid)} dans sa chute !\n` +
        `🎭 C'était ${r.emoji} *${r.name.toUpperCase()}* !`,
      [hunter.jid, target.jid]
    );
    await this.applyLoverHeartbreak(session, [target]);
    await this.continueAfterHunter(session);
    return true;
  }

  async handleGroupMessage(session, playerJid, text, mentionedJids = [], messageKey = null) {
    const cleanSender = cleanJid(playerJid);
    const norm = normalizeText(text);

    // Phase tir du Chasseur dans le groupe
    if (session.phase === 'hunter_shot' && session.pendingHunter?.jid === cleanSender) {
      return this.processHunterInput(session, session.pendingHunter, norm, mentionedJids);
    }

    // Phase vote du village
    if (session.phase === 'day_vote') {
      const voter = session.players.find((p) => p.jid === cleanSender && p.alive);
      if (!voter) return false;

      if (['passer', 'blanc', 'vote blanc', 'skip', 'personne'].includes(norm)) {
        session.dayVotes.set(voter.jid, 'SKIP');
        await this.gm.reactMessage(session.groupJid, messageKey, '✅');
        if (session.dayVotes.size >= getAlivePlayers(session).length) {
          await this.resolveDayVote(session);
        }
        return true;
      }

      let target = null;
      if (mentionedJids.length > 0) {
        target = session.dayVoteTargets.find((p) => p.jid === cleanJid(mentionedJids[0]));
      } else {
        const m = norm.match(/^(?:(?:vote|voter|numero)\s+)?(\d+)$/);
        if (m) target = session.dayVoteTargets[Number(m[1]) - 1];
      }

      if (!target) return false;
      session.dayVotes.set(voter.jid, target.jid);
      await this.gm.reactMessage(session.groupJid, messageKey, '✅');

      if (session.dayVotes.size >= getAlivePlayers(session).length) {
        await this.resolveDayVote(session);
      }
      return true;
    }

    return false;
  }

  async concludeGame(session, winnerTeam) {
    this.gm.clearTimers(session);
    this.gm.sessions.delete(session.groupJid);

    const winners =
      winnerTeam === 'couple'
        ? session.players.filter((p) => session.lovers?.includes(p.jid))
        : session.players.filter((p) =>
            winnerTeam === 'loups' ? p.role === 'loup' : p.role !== 'loup'
          );

    // +2 pts pour chaque joueur de l'équipe gagnante (respecte le barème max 2 pts)
    for (const w of winners) {
      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid: w.jid,
        playerName: w.name,
        gameType: 'loupgarou',
        points: 2,
      });
    }

    const revealLines = session.players.map((p) => {
      const r = WEREWOLF_ROLES[p.role];
      const loveIcon = session.lovers?.includes(p.jid) ? ' 💘' : '';
      return `${p.alive ? '🟢' : '💀'} ${mentionTag(p.jid)} — ${r.emoji} *${r.name}*${loveIcon}`;
    });

    const headline =
      winnerTeam === 'couple'
        ? `💘🔥 *VICTOIRE DU COUPLE MAUDIT !*\nL'amour a triomphé de tout le village et de la meute !`
        : winnerTeam === 'loups'
          ? `🐺🔥 *VICTOIRE DES LOUPS-GAROUS !*\nLes Loups ont pris le contrôle du village !`
          : `🎉☀️ *VICTOIRE DU VILLAGE !*\nTous les Loups-Garous ont été démasqués !`;

    await this.gm.sendMessage(
      session.groupJid,
      `${headline}\n\n` +
        `🎭 *Révélation des rôles :*\n${revealLines.join('\n')}\n\n` +
        `🏆 *+2 pts* pour chaque vainqueur !`,
      session.players.map((p) => p.jid)
    );
    this.gm.sendMoodSticker(session.groupJid, 'bravo', { force: true });
  }
}
