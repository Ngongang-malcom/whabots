export const ACHIEVEMENTS = [
  {
    id: 'first_blood',
    icon: '🩸',
    title: 'Premier Sang',
    desc: 'Marquer ton tout premier point en jeu',
    xpReward: 5,
    check: ({ totalPlays }) => totalPlays >= 1,
  },
  {
    id: 'streak_5',
    icon: '🔥',
    title: 'Main Chaude',
    desc: 'Enchaîner une série de 5 bonnes réponses consécutives',
    xpReward: 10,
    check: ({ bestStreak }) => bestStreak >= 5,
  },
  {
    id: 'streak_10',
    icon: '☄️',
    title: 'Inarrêtable',
    desc: 'Enchaîner une série de 10 bonnes réponses consécutives',
    xpReward: 25,
    check: ({ bestStreak }) => bestStreak >= 10,
  },
  {
    id: 'quiz_50',
    icon: '🎯',
    title: 'Encyclopédie Vivante',
    desc: 'Réussir 50 questions de Quiz',
    xpReward: 30,
    check: ({ quizCorrect, gameCounts }) =>
      Math.max(quizCorrect || 0, gameCounts?.quiz || 0) >= 50,
  },
  {
    id: 'riddle_25',
    icon: '🧩',
    title: 'Sphinx d’Afrique',
    desc: 'Résoudre 25 devinettes',
    xpReward: 20,
    check: ({ riddleCorrect, gameCounts }) =>
      Math.max(riddleCorrect || 0, gameCounts?.devinette || 0) >= 25,
  },
  {
    id: 'pendu_10',
    icon: '🪢',
    title: 'Bourreau des Mots',
    desc: 'Marquer 10 fois au Pendu',
    xpReward: 15,
    check: ({ gameCounts }) => (gameCounts?.pendu || 0) >= 10,
  },
  {
    id: 'werewolf_win',
    icon: '🐺',
    title: 'Survivant de la Nuit',
    desc: 'Remporter ta première partie de Loup-Garou',
    xpReward: 15,
    check: ({ gameCounts }) => (gameCounts?.loupgarou || 0) >= 1,
  },
  {
    id: 'infiltre_win',
    icon: '🕵️‍♂️',
    title: 'Agent Double',
    desc: 'Remporter ta première partie de L’Infiltré',
    xpReward: 15,
    check: ({ gameCounts }) => (gameCounts?.infiltre || 0) >= 1,
  },
  {
    id: 'tournoi_win',
    icon: '🏟️',
    title: 'Gladiateur de l’Arène',
    desc: 'Remporter un Tournoi ou un Duel 1v1',
    xpReward: 20,
    check: ({ gameCounts }) => (gameCounts?.tournoi || 0) >= 1,
  },
  {
    id: 'daily_7',
    icon: '📅',
    title: 'Fidèle du Quotidien',
    desc: 'Réussir le Défi Quotidien 7 jours d’affilée',
    xpReward: 25,
    check: ({ dailyBestStreak }) => (dailyBestStreak || 0) >= 7,
  },
  {
    id: 'new_games_explorer',
    icon: '🎵',
    title: 'Roi du Show',
    desc: 'Gagner au Blind Test, Juste Prix, Motus, QPC ou Duel de Bluff',
    xpReward: 15,
    check: ({ gameCounts }) =>
      (gameCounts?.blindtest || 0) +
        (gameCounts?.justeprix || 0) +
        (gameCounts?.motus || 0) +
        (gameCounts?.qpc || 0) +
        (gameCounts?.bluff || 0) >=
      3,
  },
  {
    id: 'veteran_100',
    icon: '👑',
    title: 'Centurion des Jeux',
    desc: 'Cumuler 100 actions gagnantes tous jeux confondus',
    xpReward: 40,
    check: ({ totalPlays }) => totalPlays >= 100,
  },
];

export function formatAchievementsMessage(playerTag, unlockedIds = []) {
  const unlockedSet = new Set(unlockedIds || []);
  const unlockedCount = ACHIEVEMENTS.filter((a) => unlockedSet.has(a.id)).length;

  const lines = ACHIEVEMENTS.map((a) => {
    const done = unlockedSet.has(a.id);
    return done
      ? `✅ ${a.icon} *${a.title}* _(+${a.xpReward} XP)_\n   _${a.desc}_`
      : `🔒 ${a.icon} *${a.title}* _(+${a.xpReward} XP)_\n   _${a.desc}_`;
  });

  return (
    `🏅 *SUCCÈS & BADGES DE ${playerTag.toUpperCase()} (${unlockedCount}/${ACHIEVEMENTS.length})*\n\n` +
    `${lines.join('\n\n')}\n\n` +
    `_Chaque succès débloqué offre un bonus d'XP permanent ! ✨_`
  );
}
