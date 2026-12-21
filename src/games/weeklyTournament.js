/**
 * Tournoi Hebdomadaire 100 % Autonome (Lundi 00h00 -> Dimanche 23h59, heure du Cameroun).
 *
 * Cycle automatique sans aucune intervention :
 * - Lundi -> Jeudi : QUALIFICATIONS (tous les jeux comptent + jeu bonus du jour ×2) -> Top 8 (ou Top 4) qualifiés
 * - Vendredi       : QUARTS / PHASE FINALE 1 (épreuve bonus Quiz & Devinettes ×2)   -> Top 4 qualifiés
 * - Samedi         : DEMI-FINALES (épreuve bonus Calcul, Pendu & Anagrammes ×2)     -> Top 2 qualifiés
 * - Dimanche       : GRANDE FINALE (tous les jeux comptent !)                       -> Couronnement Lundi 00h00 + Trophée permanent !
 */

export const SURPRISE_AI_TOPICS = [
  'Culture Pop & Cinéma',
  'Légendes du Sport Africain & Mondial',
  'Musique Afro, Rap & Stars',
  'Records, Mystères & Insolites',
  'Cuisine & Traditions du Monde',
  'Sciences, Espace & Tech',
  'Séries, Mangas & Jeux Vidéo',
  'Histoire & Grands Personnages',
];

export const DAILY_BONUS_GAMES = {
  1: {
    day: 'Lundi',
    games: ['quiz'],
    autoGame: 'quiz',
    autoArgs: ['cameroun', 'difficile', '8'],
    label: '🇨🇲 Défi Culture Cameroun & Afrique — Difficile (×2 pts tournoi)',
  },
  2: {
    day: 'Mardi',
    games: ['infiltre', 'devinette'],
    autoGame: 'infiltre',
    autoArgs: [],
    label: '🕵️‍♂️ Soirée Bluff : L’Infiltré (×2 pts tournoi)',
  },
  3: {
    day: 'Mercredi',
    games: ['devinette', 'anagramme'],
    autoGame: 'devinette_ai',
    autoArgs: ['6'],
    label: '🧠 Énigmes IA Surprise — Thème inédit (×2 pts tournoi)',
  },
  4: {
    day: 'Jeudi',
    games: ['anagramme', 'pendu'],
    autoGame: 'anagramme',
    autoArgs: ['8'],
    label: '⚡ Blitz des Mots : Anagrammes & Pendu (×2 pts tournoi)',
  },
  5: {
    day: 'Vendredi',
    games: ['loupgarou', 'quiz'],
    autoGame: 'loupgarou',
    autoArgs: [],
    label: '🐺 Nuit du Loup-Garou — Spécial Quarts (×2 pts tournoi)',
  },
  6: {
    day: 'Samedi',
    games: ['calcul', 'pendu', 'anagramme'],
    autoGame: 'calcul',
    autoArgs: ['difficile', '10'],
    label: '🧮 Raid Calcul Mental Difficile — Spécial Demis (×2 pts tournoi)',
  },
  7: {
    day: 'Dimanche',
    games: ['quiz', 'devinette', 'calcul', 'pendu', 'anagramme', 'morpion', 'puissance4', 'loupgarou', 'infiltre'],
    autoGame: 'quizia_surprise',
    autoArgs: ['10'],
    label: '🏆 GRANDE FINALE — Super Quiz IA Inédit 100 % surprise (×2)',
  },
};

const MEDALS = ['🥇', '🥈', '🥉'];

/**
 * Retourne la date et l'heure locales exactes au Cameroun (Africa/Douala, UTC+1).
 */
export function getCameroonClock(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Douala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (t) => parts.find((p) => p.type === t)?.value || '00';
  const y = get('year');
  const m = get('month');
  const d = get('day');
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  return {
    dateKey: `${y}-${m}-${d}`,
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
  };
}

/**
 * Retourne { weekKey: 'YYYY-Www', dayOfWeek: 1..7 (1=Lundi, 7=Dimanche) } en heure du Cameroun (Africa/Douala).
 */
export function getCameroonWeekInfo(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Douala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const y = Number(parts.find((p) => p.type === 'year')?.value || date.getUTCFullYear());
  const m = Number(parts.find((p) => p.type === 'month')?.value || date.getUTCMonth() + 1);
  const d = Number(parts.find((p) => p.type === 'day')?.value || date.getUTCDate());

  // Calcul ISO-8601 de la semaine sur la date locale du Cameroun
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = utcDate.getUTCDay() === 0 ? 7 : utcDate.getUTCDay(); // 1=Lundi .. 7=Dimanche
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayOfWeek);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utcDate - yearStart) / 86400000 + 1) / 7);
  const weekKey = `${utcDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

  return { weekKey, dayOfWeek };
}

export function getPhaseForDay(dayOfWeek) {
  if (dayOfWeek <= 4) return 'qualifications';
  if (dayOfWeek === 5) return 'quarts';
  if (dayOfWeek === 6) return 'demis';
  return 'finale';
}

export const WEEKLY_CHAMPION_PERKS_TEXT =
  `🎁 *AVANTAGES INÉDITS DU GRAND CHAMPION DE LA SEMAINE :*\n` +
  `• 👑 Badge exclusif *Champion de la Semaine* affiché dans tout le groupe\n` +
  `• 🛡️ *+1 Seconde Chance* bonus au Quiz toute la semaine suivante\n` +
  `• 🃏 *+1 Joker* bonus en Action ou Vérité\n` +
  `• 💡 *Indices gratuits* (garde +2 pts même après \`!indice\`)\n` +
  `• ✨ Titre perso (\`!montitre\`) + trophée permanent \`🏆 Champion Hebdo\` gravé à vie !`;

export function createEmptyWeeklyState(now = new Date()) {
  const { weekKey, dayOfWeek } = getCameroonWeekInfo(now);
  return {
    weekKey,
    phase: getPhaseForDay(dayOfWeek),
    startedAt: now.toISOString(),
    // Joueurs inscrits officiellement (!hebdo moi / !tournois moi) : cleanJid -> { jid, name, groupJid, registeredAt }
    registeredPlayers: {},
    // Map-like object: playerJid -> { jid, name, qualifPts, phasePts, totalPts, gamesPlayed }
    standings: {},
    // Liste des JIDs qualifiés pour la phase actuelle (vide en qualifications = tous les inscrits)
    qualifiedJids: [],
    // Groupes ayant participé cette semaine (pour les annonces automatiques)
    activeGroups: [],
    lastDaytimeDate: null,
    lastReminderDate: null,
    lastLaunchedDate: null,
    history: [],
  };
}

export function formatWeeklyStatusMessage(state, now = new Date()) {
  const { dayOfWeek } = getCameroonWeekInfo(now);
  const bonus = DAILY_BONUS_GAMES[dayOfWeek] || DAILY_BONUS_GAMES[1];

  const phaseTitles = {
    qualifications: '🟢 PHASE 1 : QUALIFICATIONS (Lundi → Jeudi)',
    quarts: '⚔️ PHASE 2 : QUARTS DE FINALE (Vendredi — Top 8)',
    demis: '🔥 PHASE 3 : DEMI-FINALES (Samedi — Top 4)',
    finale: '🏆 GRANDE FINALE (Dimanche — Top 2)',
  };

  const entries = Object.values(state.standings || {});
  const isKnockout = state.phase !== 'qualifications' && state.qualifiedJids?.length > 0;

  let ranked;
  if (isKnockout) {
    const qSet = new Set(state.qualifiedJids);
    ranked = entries
      .filter((e) => qSet.has(e.jid))
      .sort((a, b) => (b.phasePts || 0) - (a.phasePts || 0) || (b.totalPts || 0) - (a.totalPts || 0));
  } else {
    ranked = entries.sort((a, b) => (b.qualifPts || 0) - (a.qualifPts || 0) || (b.totalPts || 0) - (a.totalPts || 0));
  }

  const registeredList = Object.values(state.registeredPlayers || {});
  const registeredNames =
    registeredList.length > 0
      ? registeredList
          .slice(0, 12)
          .map((p) => p.name)
          .join(', ') + (registeredList.length > 12 ? ` (+${registeredList.length - 12})` : '')
      : '_Aucun inscrit encore — tape `!hebdo moi` pour t’inscrire !_';

  const lines =
    ranked.length > 0
      ? ranked.slice(0, 8).map((p, idx) => {
          const medal = MEDALS[idx] || `${idx + 1}.`;
          const pts = isKnockout ? p.phasePts || 0 : p.qualifPts || 0;
          const tag = isKnockout
            ? state.phase === 'finale'
              ? '👑'
              : '⚔️'
            : idx < 8
              ? '✅'
              : '•';
          return `${medal} *${p.name}* — *${pts} pts* ${tag}`;
        })
      : ['_Aucun inscrit classé pour le moment — tape `!hebdo moi` puis joue pour marquer des points !_'];

  const lastChamp = state.history?.[0];
  const histLine = lastChamp?.champion
    ? `\n\n🏛️ *Dernier champion (${lastChamp.weekKey}) :* 👑 *${lastChamp.champion.name}* (${lastChamp.champion.totalPts} pts)`
    : '';

  return (
    `🏟️ *TOURNOI HEBDOMADAIRE AUTO — ${state.weekKey}*\n` +
    `${phaseTitles[state.phase] || state.phase}\n` +
    `✨ *Bonus du jour (${bonus.day}) :* ${bonus.label}\n` +
    `⏰ *Épreuve auto du soir :* *20h30* (rappel *20h15*, heure du Cameroun)\n\n` +
    `📝 *Inscrits (${registeredList.length}) :* ${registeredNames}\n` +
    `👉 Pour participer & jouer les *duels 1v1* : tape \`!hebdo moi\` (ou \`!tournois moi\`)\n` +
    `⚔️ Lancer les duels 1v1 entre inscrits : \`!hebdo 1v1\` (ou \`!tournois 1v1\`)\n\n` +
    `📊 *${isKnockout ? 'Qualifiés en lice (Duels 1v1)' : 'Classement des Qualifications (Top 8 qualifiés)'} :*\n` +
    `${lines.join('\n')}\n\n` +
    `${WEEKLY_CHAMPION_PERKS_TEXT}\n\n` +
    `_Les joueurs inscrits s'affrontent en duels 1v1 (Quarts → Demis → Finale) pour sacrer le Champion !_` +
    histLine
  );
}
