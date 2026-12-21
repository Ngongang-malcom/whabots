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

const DIVISIONS_PER_TIER = 5;

/**
 * Calcule le niveau progressif et la division exacte d'un joueur selon ses points.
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

  const tierIdx = Math.floor((level - 1) / DIVISIONS_PER_TIER);
  let title;
  if (tierIdx < RANK_TIERS.length) {
    const subDivision = ((level - 1) % DIVISIONS_PER_TIER) + 1;
    title = `${RANK_TIERS[tierIdx]} ${subDivision}`;
  } else {
    const immortalRank = level - RANK_TIERS.length * DIVISIONS_PER_TIER;
    title = `🌌 Immortel ${immortalRank}`;
  }

  return { level, tierIdx, xpInLevel: remaining, xpNeeded, xpBar, title };
}
