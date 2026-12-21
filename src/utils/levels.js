export const RANK_TIERS = [
  '🌱 Recrue',
  '🥉 Bronze',
  '🥈 Argent',
  '🥇 Or',
  '⚡ Platine',
  '💎 Diamant',
  '🔥 Élite',
  '⚔️ Maître',
  '🏆 Grand Maître',
  '👑 Légende',
];

export const LEAGUE_PERKS = [
  {
    tierIdx: 0,
    name: '🌱 Recrue',
    levels: 'Niv. 1–5',
    shortPerk: '🎯 Accès aux 25 jeux & Défi quotidien',
    detail: 'Démarre ton ascension dans tous les jeux du groupe.',
  },
  {
    tierIdx: 1,
    name: '🥉 Bronze',
    levels: 'Niv. 6–10',
    shortPerk: '🏅 Statut Bronze reconnu par Yuri',
    detail: 'Badge Bronze sur ton profil et reconnaissance de Yuri dans le groupe.',
  },
  {
    tierIdx: 2,
    name: '🥈 Argent',
    levels: 'Niv. 11–15',
    shortPerk: '💡 Indices gratuits (!indice sans perte de pts)',
    detail: 'Garde tous tes points même après avoir utilisé !indice au Quiz ou aux Devinettes.',
  },
  {
    tierIdx: 3,
    name: '🥇 Or',
    levels: 'Niv. 16–20',
    shortPerk: '🛡️ +1 Seconde Chance au Quiz',
    detail: 'Droit à une erreur supplémentaire sans être bloqué sur une question de Quiz.',
  },
  {
    tierIdx: 4,
    name: '⚡ Platine',
    levels: 'Niv. 21–25',
    shortPerk: '🃏 +1 Joker Action ou Vérité',
    detail: 'Un Joker bonus par partie pour passer ou renvoyer un gage chaud.',
  },
  {
    tierIdx: 5,
    name: '💎 Diamant',
    levels: 'Niv. 26–30',
    shortPerk: '✨ Titre personnalisé (!montitre) débloqué',
    detail: 'Choisis ton propre surnom VIP affiché partout, même hors Top 3 !',
  },
  {
    tierIdx: 6,
    name: '🔥 Élite',
    levels: 'Niv. 31–35',
    shortPerk: '⚡ Bonus Série (+1 pt tous les 3 succès d’affilée)',
    detail: 'Chaque série de 3 bonnes réponses consécutives t’offre +1 pt automatique !',
  },
  {
    tierIdx: 7,
    name: '⚔️ Maître',
    levels: 'Niv. 36–40',
    shortPerk: '🛡️ +1 Seconde Chance Quiz supplémentaire',
    detail: 'Cumule jusqu’à +2 Secondes Chances de ligue au Quiz !',
  },
  {
    tierIdx: 8,
    name: '🏆 Grand Maître',
    levels: 'Niv. 41–45',
    shortPerk: '🃏 +1 Joker Action/Vérité supplémentaire',
    detail: 'Cumule +2 Jokers de ligue en Action ou Vérité et le respect total de Yuri.',
  },
  {
    tierIdx: 9,
    name: '👑 Légende',
    levels: 'Niv. 46–50',
    shortPerk: '🔥 +1 pt bonus à chaque bonne réponse',
    detail: 'Chaque réponse gagnante te rapporte automatiquement +1 pt supplémentaire !',
  },
  {
    tierIdx: 10,
    name: '🌌 Immortel',
    levels: 'Niv. 51+ (∞)',
    shortPerk: '🌌 Immunité Joker Renvoi + +2 pts bonus par victoire',
    detail: 'Intouchable en Action/Vérité (aucun renvoi possible) + +2 pts bonus à chaque bonne réponse !',
  },
];

const DIVISIONS_PER_TIER = 5;

export function getLeagueBonusesForTier(tierIdx = 0) {
  const t = Math.max(0, Math.min(10, Number(tierIdx) || 0));
  return {
    hasHintProtection: t >= 2, // Argent+
    bonusSecondChances: (t >= 3 ? 1 : 0) + (t >= 7 ? 1 : 0), // Or (+1), Maître (+1)
    bonusJokers: (t >= 4 ? 1 : 0) + (t >= 8 ? 1 : 0), // Platine (+1), Grand Maître (+1)
    canCustomTitle: t >= 5, // Diamant+
    hasStreakBonus: t >= 6, // Élite+
    bonusPointsPerWin: t >= 10 ? 2 : t >= 9 ? 1 : 0, // Légende (+1), Immortel (+2)
    hasReturnImmunity: t >= 10, // Immortel
  };
}

/**
 * Calcule le niveau progressif, la division exacte et les avantages de ligue d'un joueur.
 * Courbe quadratique exigeante : chaque division demande nettement plus d'XP.
 */
export function computePlayerLevel(points = 0) {
  let remaining = Math.max(0, Math.floor(Number(points) || 0));
  let level = 1;
  let xpNeeded = 20;

  while (remaining >= xpNeeded) {
    remaining -= xpNeeded;
    level += 1;
    const step = level - 1;
    xpNeeded = 20 + step * 12 + step * step * 2;
  }

  const filled = Math.max(0, Math.min(8, Math.round((remaining / xpNeeded) * 8)));
  const xpBar = `${'▓'.repeat(filled)}${'░'.repeat(8 - filled)}`;

  const rawTierIdx = Math.floor((level - 1) / DIVISIONS_PER_TIER);
  const tierIdx = Math.min(rawTierIdx, LEAGUE_PERKS.length - 1);
  let title;
  if (rawTierIdx < RANK_TIERS.length) {
    const subDivision = ((level - 1) % DIVISIONS_PER_TIER) + 1;
    title = `${RANK_TIERS[rawTierIdx]} ${subDivision}`;
  } else {
    const immortalRank = level - RANK_TIERS.length * DIVISIONS_PER_TIER;
    title = `🌌 Immortel ${immortalRank}`;
  }

  const leaguePerk = LEAGUE_PERKS[tierIdx] || LEAGUE_PERKS[0];
  const leagueBonuses = getLeagueBonusesForTier(tierIdx);

  return {
    level,
    tierIdx,
    leagueName: leaguePerk.name,
    leaguePerk,
    leagueBonuses,
    xpInLevel: remaining,
    xpNeeded,
    xpBar,
    title,
  };
}

export function getPointsForLevel(targetLevel = 1) {
  let total = 0;
  for (let lvl = 1; lvl < targetLevel; lvl++) {
    const step = lvl - 1;
    total += lvl === 1 ? 20 : 20 + step * 12 + step * step * 2;
  }
  return total;
}

export function formatLeaguesGuideMessage(
  currentTierIdx = -1,
  currentTitle = '',
  { distribution = null, totalPlayers = 0, scopeLabel = 'ce groupe' } = {}
) {
  const lines = LEAGUE_PERKS.map((p) => {
    const startLvl = p.tierIdx * DIVISIONS_PER_TIER + 1;
    const minXp = getPointsForLevel(startLvl);
    const count = distribution ? distribution.get(p.tierIdx) || 0 : null;
    const countBadge =
      count !== null && count > 0
        ? ` — *${count} joueur${count > 1 ? 's' : ''}*`
        : '';
    const marker = p.tierIdx === currentTierIdx ? ' 👈 *(TOI)*' : p.tierIdx < currentTierIdx ? ' ✅' : '';
    return `*${p.name}* _(${p.levels} • dès ${minXp} XP)_${countBadge}${marker}\n   🎁 ${p.shortPerk}`;
  });

  const headerExtra = currentTitle ? `\n📍 *Ton grade actuel :* *${currentTitle}*\n` : '\n';

  let distBlock = '';
  if (distribution && totalPlayers > 0) {
    const distLines = LEAGUE_PERKS
      .map((p) => {
        const count = distribution.get(p.tierIdx) || 0;
        if (count === 0) return null;
        const pct = Math.round((count / totalPlayers) * 100);
        const barLen = Math.max(1, Math.round((count / totalPlayers) * 8));
        return `• ${p.name} : *${count}* (${pct} %) \`${'▓'.repeat(barLen)}\``;
      })
      .filter(Boolean);
    distBlock =
      `\n\n📊 *RÉPARTITION DES LIGUES (${scopeLabel} — ${totalPlayers} joueur${totalPlayers > 1 ? 's' : ''})*\n` +
      distLines.join('\n');
  } else if (distribution) {
    distBlock = `\n\n📊 *RÉPARTITION DES LIGUES (${scopeLabel})*\n_Aucun joueur classé pour le moment._`;
  }

  return (
    `🏆 *LES 11 LIGUES & AVANTAGES INÉDITS*\n` +
    `_(Chaque ligue comprend 5 divisions : 1 → 5, et ses avantages sont CUMULATIFS !)_` +
    headerExtra +
    `\n${lines.join('\n\n')}` +
    `\n\n✨ *COMMENT GAGNER DE L'XP ?* _(XP permanent : il ne se remet JAMAIS à zéro, même aux changements de saison)_\n` +
    `• 🎯 Quiz, Devinettes, Pendu, Anagrammes, Calcul, Chrono, Blind Test, Juste Prix : *1 pt = 1 XP*\n` +
    `• ❌⭕ Morpion, 🔴🟡 Puissance 4, 💌 Confessions, 📅 Défi du jour, 🟩 Motus, 🎭 Bluff : *1 pt = 2 XP*\n` +
    `• 🐺 Loup-Garou, 🕵️ L'Infiltré, 🏟️ Tournoi, 🏆 QPC : *1 pt = 3 XP*` +
    distBlock +
    `\n\n_Tape \`!profil\` pour ta barre d'XP • \`!ligue global\` pour la répartition mondiale ! 🔥_`
  );
}
