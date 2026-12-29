import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';
import { DARES, TRUTHS } from '../data/truthOrDare.js';
import { HOT_VOA_REFRESH_DARES, HOT_VOA_REFRESH_TRUTHS } from '../data/megaPackQuizAndVoa.js';
import { ACHIEVEMENTS } from '../data/achievements.js';
import { computePlayerLevel } from '../utils/levels.js';
import {
  DAILY_BONUS_GAMES,
  WEEKLY_CHAMPION_PERKS_TEXT,
  createEmptyWeeklyState,
  getCameroonClock,
  getCameroonWeekInfo,
  getPhaseForDay,
} from '../games/weeklyTournament.js';

// Multiplicateur d'XP par jeu : les jeux longs / stratégiques rapportent plus d'XP permanent
export const GAME_XP_MULTIPLIERS = {
  loupgarou: 3,
  infiltre: 3,
  tournoi: 3,
  qpc: 3,
  puissance4: 2,
  morpion: 2,
  confession: 2,
  defi: 2,
  motus: 2,
  bluff: 2,
  blindtest: 1,
  justeprix: 1,
};

const FRENCH_MONTHS = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

export function getCameroonMonthKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Douala',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value || String(date.getUTCFullYear());
  const month = parts.find((p) => p.type === 'month')?.value || String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatMonthlySeasonName(monthKey) {
  const [year, monthStr] = String(monthKey || '').split('-');
  const idx = Math.max(0, Math.min(11, (Number(monthStr) || 1) - 1));
  return `Saison ${FRENCH_MONTHS[idx]} ${year || ''}`.trim();
}

/**
 * Couche de persistance : utilise Supabase si configuré dans .env,
 * sinon bascule automatiquement sur un stockage en mémoire pour permettre
 * de tester le bot immédiatement sans blocage.
 */
class ScoreRepository {
  constructor() {
    this.useSupabase = Boolean(config.supabaseUrl && config.supabaseServiceRoleKey);
    this.supabase = null;

    // Fallback mémoire si Supabase n'est pas encore configuré
    this.memoryGroups = new Map();
    this.memoryPlayers = new Map();
    this.memoryScores = new Map(); // key: `${groupJid}::${playerJid}`
    this.memoryDailyChallengeScores = new Map();
    this.memoryBlacklist = []; // [{ jid, altJid, reason, addedAt }]
    this.memoryRelationships = {}; // cleanJid -> { jid, name, affinity, vibe, opinion, interactions, updatedAt }
    this.memoryDisabledGroups = []; // groupJid[]
    this.memoryEnabledGroups = []; // groupJid[] (opt-in via !yuri on)
    this.memoryGlobalDisabled = false;
    this.enabledGroupsLoaded = false;
    this.disabledGroupsLoaded = false;
    this.globalDisabledLoaded = false;
    this.memorySeasons = {
      currentSeason: {
        number: 1,
        name: formatMonthlySeasonName(getCameroonMonthKey()),
        monthKey: getCameroonMonthKey(),
        startedAt: new Date().toISOString(),
        weeklyChampions: [], // Jusqu'à 4 vainqueurs hebdo qualifiés pour la Grande Finale Mensuelle
        monthlyChampion: null, // Vainqueur Mensuel de la Saison (issu du duel des 4 champions hebdo)
        monthlyFinaleLaunched: false,
      },
      history: [],
      trophiesByPlayer: {},
    };
    this.memoryGroupSettings = {}; // groupJid -> { disabledGames, defaultDifficulty, quizSeconds, riddleSeconds }
    this.memoryPlayerGameStats = {}; // cleanJid -> { [gameType]: count }
    this.memoryWeeklyTournament = createEmptyWeeklyState();
    this.memoryWeeklyEnabledGroups = []; // groupJid[] — opt-in via !tournois on
    this.seasonsLoaded = false;
    this.groupSettingsLoaded = false;
    this.playerGameStatsLoaded = false;
    this.weeklyTournamentLoaded = false;
    this.weeklyEnabledGroupsLoaded = false;
    this.levelUpHandler = null;
    // XP permanent (jamais remis à zéro par les saisons) : cleanJid -> xp
    this.memoryPlayerXp = {};
    this.playerXpLoaded = false;
    this.playerXpLoading = null;
    this.pendingXpDeltas = {};
    this.xpSaveChain = Promise.resolve();
    this.achievementUnlockHandler = null;
    this.memoryDailyStreaks = {}; // cleanJid -> { lastDate, streak, bestStreak }
    this.dailyStreaksLoaded = false;
    this.memoryPlayerAchievements = {}; // cleanJid -> string[] (achievement ids)
    this.playerAchievementsLoaded = false;
    this.memoryDailyBroadcast = { date: null, sentGroups: [] };
    this.dailyBroadcastLoaded = false;
    this.voaCache = { verite: null, action: null, fetchedAt: 0 };
    // Caches haute performance (mode Supabase uniquement) pour réduire le temps de réponse à ~0ms
    this.knownGroupsCache = new Map(); // groupJid -> name
    this.knownPlayersCache = new Map(); // playerJid -> displayName
    this.profileCache = new Map(); // `${groupJid}::${playerJid}` -> { value, ts }
    this.vipCache = new Map(); // `${groupJid}::${playerJid}` -> { value, ts }
    this.stickerCache = { byCategory: null, all: null, fetchedAt: 0, loading: null };

    if (this.useSupabase) {
      this.supabase = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
      console.log('✅ Stockage configuré : Supabase (PostgreSQL)');
    } else {
      console.warn(
        '⚠️  SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquant dans .env — mode mémoire activé (les scores ne seront pas sauvegardés après redémarrage).'
      );
    }
  }

  getMode() {
    return this.useSupabase ? 'supabase' : 'memory';
  }

  invalidateScoreCaches(groupJid = null, playerJid = null) {
    if (!groupJid && !playerJid) {
      this.profileCache.clear();
      this.vipCache.clear();
      return;
    }
    if (groupJid && playerJid) {
      this.profileCache.delete(`${groupJid}::${playerJid}`);
    } else if (groupJid) {
      for (const k of this.profileCache.keys()) {
        if (k.startsWith(`${groupJid}::`)) this.profileCache.delete(k);
      }
    }
    // Un changement de score peut modifier le Top 3 du groupe : invalide le cache VIP de ce groupe
    if (groupJid) {
      for (const k of this.vipCache.keys()) {
        if (k.startsWith(`${groupJid}::`)) this.vipCache.delete(k);
      }
    }
    if (playerJid) {
      for (const k of this.vipCache.keys()) {
        if (k.endsWith(`::${playerJid}`)) this.vipCache.delete(k);
      }
    }
  }

  async preloadFastCaches() {
    if (!this.useSupabase) return;
    await Promise.allSettled([
      this.loadPlayerXp(),
      this.loadStickerCache(),
      this.getVoaPrompt('verite'),
      this.getVoaPrompt('action'),
      this.getSeasonState(),
      this.getWeeklyTournamentState(),
      this.loadAllGroupSettings(),
    ]);
  }

  setLevelUpHandler(handler) {
    this.levelUpHandler = typeof handler === 'function' ? handler : null;
  }

  setAchievementUnlockHandler(handler) {
    this.achievementUnlockHandler = typeof handler === 'function' ? handler : null;
  }

  async loadDailyStreaks() {
    if (this.useSupabase && !this.dailyStreaksLoaded) {
      const { data } = await this.supabase
        .from('whatsapp_auth')
        .select('value')
        .eq('key', 'bot::daily_streaks')
        .maybeSingle();
      if (data?.value && typeof data.value === 'object') {
        this.memoryDailyStreaks = data.value;
      }
      this.dailyStreaksLoaded = true;
    }
    return this.memoryDailyStreaks;
  }

  async getPlayerDailyStreak(playerJid) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    const all = await this.loadDailyStreaks();
    return all[clean] || { lastDate: null, streak: 0, bestStreak: 0 };
  }

  async updatePlayerDailyStreak(playerJid, challengeDate) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    const all = await this.loadDailyStreaks();
    const cur = all[clean] || { lastDate: null, streak: 0, bestStreak: 0 };
    if (cur.lastDate === challengeDate) {
      return { streak: cur.streak, bestStreak: cur.bestStreak, bonusXp: 0, incremented: false };
    }

    let isConsecutive = false;
    if (cur.lastDate && challengeDate) {
      const prevUtc = new Date(`${cur.lastDate}T00:00:00Z`);
      const currUtc = new Date(`${challengeDate}T00:00:00Z`);
      const diffDays = Math.round((currUtc - prevUtc) / 86400000);
      isConsecutive = diffDays === 1;
    }

    const nextStreak = isConsecutive ? (cur.streak || 0) + 1 : 1;
    const nextBest = Math.max(cur.bestStreak || 0, nextStreak);
    all[clean] = { lastDate: challengeDate, streak: nextStreak, bestStreak: nextBest };
    this.memoryDailyStreaks = all;

    if (this.useSupabase) {
      await this.supabase
        .from('whatsapp_auth')
        .upsert({ key: 'bot::daily_streaks', value: all }, { onConflict: 'key' });
    }

    const bonusXp =
      nextStreak % 7 === 0 ? 5 : nextStreak >= 3 ? 2 : 0;
    return { streak: nextStreak, bestStreak: nextBest, bonusXp, incremented: true };
  }

  async loadPlayerAchievements() {
    if (this.useSupabase && !this.playerAchievementsLoaded) {
      const { data } = await this.supabase
        .from('whatsapp_auth')
        .select('value')
        .eq('key', 'bot::player_achievements')
        .maybeSingle();
      if (data?.value && typeof data.value === 'object') {
        this.memoryPlayerAchievements = data.value;
      }
      this.playerAchievementsLoaded = true;
    }
    return this.memoryPlayerAchievements;
  }

  async getPlayerAchievements(playerJid) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    const all = await this.loadPlayerAchievements();
    return Array.isArray(all[clean]) ? [...all[clean]] : [];
  }

  async checkAndUnlockAchievements({
    groupJid,
    playerJid,
    playerName,
    profileRow = null,
  }) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    if (!clean) return [];

    const all = await this.loadPlayerAchievements();
    const unlocked = new Set(Array.isArray(all[clean]) ? all[clean] : []);

    await this.getPlayerFavoriteGame(clean); // garantit memoryPlayerGameStats chargé
    const gameCounts = this.memoryPlayerGameStats[clean] || {};
    const totalPlays = Object.values(gameCounts).reduce((s, n) => s + (Number(n) || 0), 0);
    const dailyInfo = await this.getPlayerDailyStreak(clean);
    const row = profileRow || (groupJid ? await this.getPlayerProfile(groupJid, clean).catch(() => null) : null);

    const ctx = {
      totalPlays,
      gameCounts,
      bestStreak: row?.best_streak || 0,
      quizCorrect: row?.quiz_correct || 0,
      riddleCorrect: row?.riddle_correct || 0,
      dailyBestStreak: dailyInfo?.bestStreak || 0,
    };

    const newlyUnlocked = [];
    for (const ach of ACHIEVEMENTS) {
      if (unlocked.has(ach.id)) continue;
      if (ach.check(ctx)) {
        unlocked.add(ach.id);
        newlyUnlocked.push(ach);
      }
    }

    if (newlyUnlocked.length === 0) return [];

    all[clean] = [...unlocked];
    this.memoryPlayerAchievements = all;
    if (this.useSupabase) {
      this.supabase
        .from('whatsapp_auth')
        .upsert({ key: 'bot::player_achievements', value: all }, { onConflict: 'key' })
        .catch(() => {});
    }

    const totalBonusXp = newlyUnlocked.reduce((s, a) => s + (a.xpReward || 0), 0);
    if (totalBonusXp > 0) {
      const { prevXp, nextXp } = await this.addPlayerXp(clean, totalBonusXp);
      this.notifyIfLevelUp({ groupJid, playerJid: clean, playerName, prevXp, nextXp });
    }

    if (this.achievementUnlockHandler && groupJid) {
      Promise.resolve(
        this.achievementUnlockHandler({
          groupJid,
          playerJid: clean,
          playerName: playerName || clean.split('@')[0],
          achievements: newlyUnlocked,
        })
      ).catch(() => {});
    }
    return newlyUnlocked;
  }

  // =========================================================================
  // XP PERMANENT (NIVEAUX & LIGUES — NE SE REMET JAMAIS À ZÉRO)
  // =========================================================================
  async loadPlayerXp() {
    if (this.playerXpLoaded) return this.memoryPlayerXp;
    if (!this.useSupabase) {
      this.playerXpLoaded = true;
      return this.memoryPlayerXp;
    }
    if (this.playerXpLoading) return this.playerXpLoading;

    this.playerXpLoading = (async () => {
      try {
        const { data, error } = await this.supabase
          .from('whatsapp_auth')
          .select('value')
          .eq('key', 'bot::player_xp')
          .maybeSingle();
        if (error) return this.memoryPlayerXp; // Réessaiera au prochain appel, sans jamais écraser la base

        if (data?.value && typeof data.value === 'object' && !Array.isArray(data.value)) {
          this.memoryPlayerXp = { ...data.value };
        } else {
          // Migration unique : l'XP permanent démarre avec les points actuels pour que personne ne perde son niveau
          const rows = await this.getGlobalLeaderboard(1000).catch(() => []);
          const seeded = {};
          for (const r of rows || []) {
            const key = String(r.player_jid || '').replace(/:\d+@/, '@');
            if (key && (r.total_points || 0) > 0) seeded[key] = r.total_points;
          }
          this.memoryPlayerXp = seeded;
        }

        // Applique les gains gagnés pendant un éventuel échec de chargement
        for (const [key, delta] of Object.entries(this.pendingXpDeltas)) {
          this.memoryPlayerXp[key] = Math.max(0, (Number(this.memoryPlayerXp[key]) || 0) + delta);
        }
        this.pendingXpDeltas = {};
        this.playerXpLoaded = true;
        this.savePlayerXp();
        return this.memoryPlayerXp;
      } finally {
        this.playerXpLoading = null;
      }
    })();
    return this.playerXpLoading;
  }

  savePlayerXp() {
    if (!this.useSupabase || !this.playerXpLoaded) return this.xpSaveChain;
    this.xpSaveChain = this.xpSaveChain
      .then(() =>
        this.supabase
          .from('whatsapp_auth')
          .upsert({ key: 'bot::player_xp', value: this.memoryPlayerXp }, { onConflict: 'key' })
      )
      .then(({ error } = {}) => {
        if (error) console.error('Erreur Supabase (savePlayerXp):', error.message);
      })
      .catch(() => {});
    return this.xpSaveChain;
  }

  async getPlayerXp(playerJid) {
    await this.loadPlayerXp();
    const key = String(playerJid || '').replace(/:\d+@/, '@');
    return Number(this.memoryPlayerXp[key]) || 0;
  }

  async getAllPlayerXp() {
    await this.loadPlayerXp();
    return Object.entries(this.memoryPlayerXp)
      .map(([jid, xp]) => ({ jid, xp: Number(xp) || 0 }))
      .filter((e) => e.xp > 0);
  }

  async addPlayerXp(playerJid, delta) {
    const key = String(playerJid || '').replace(/:\d+@/, '@');
    await this.loadPlayerXp();
    const prevXp = Number(this.memoryPlayerXp[key]) || 0;
    if (!key || !delta) return { prevXp, nextXp: prevXp };

    const nextXp = Math.max(0, prevXp + Math.round(delta));
    this.memoryPlayerXp[key] = nextXp;
    if (this.playerXpLoaded) {
      this.savePlayerXp();
    } else {
      this.pendingXpDeltas[key] = (this.pendingXpDeltas[key] || 0) + (nextXp - prevXp);
    }
    return { prevXp, nextXp };
  }

  computeXpGain(gameType, earnedPoints) {
    const multiplier = GAME_XP_MULTIPLIERS[gameType] || 1;
    return Math.max(1, Math.round((Number(earnedPoints) || 0) * multiplier));
  }

  async awardGameXp({ groupJid, playerJid, playerName, gameType, earnedPoints }) {
    const gain = this.computeXpGain(gameType, earnedPoints);
    const { prevXp, nextXp } = await this.addPlayerXp(playerJid, gain);
    this.notifyIfLevelUp({ groupJid, playerJid, playerName, prevXp, nextXp });
    return { gain, prevXp, nextXp };
  }

  notifyIfLevelUp({ groupJid, playerJid, playerName, prevXp, nextXp }) {
    const prevRank = computePlayerLevel(prevXp || 0);
    const nextRank = computePlayerLevel(nextXp || 0);
    if (nextRank.level <= prevRank.level) return null;
    const event = {
      groupJid,
      playerJid,
      playerName: playerName || String(playerJid || '').split('@')[0],
      from: prevRank,
      to: nextRank,
      totalXp: nextXp,
      isMajorTierUp: nextRank.tierIdx > prevRank.tierIdx,
    };
    if (this.levelUpHandler && groupJid) {
      Promise.resolve(this.levelUpHandler(event)).catch(() => {});
    }
    return event;
  }

  async ensureGroupName(groupJid, groupName) {
    if (!groupJid || !groupJid.endsWith('@g.us')) return;
    const safeGroupName = groupName || 'Groupe WhatsApp';
    if (!this.useSupabase) {
      this.memoryGroups.set(groupJid, { jid: groupJid, name: safeGroupName });
      return;
    }
    if (this.knownGroupsCache.get(groupJid) === safeGroupName) return;
    const { error } = await this.supabase
      .from('groups')
      .upsert({ jid: groupJid, name: safeGroupName }, { onConflict: 'jid' });
    if (error) console.error('Erreur Supabase (ensureGroupName):', error.message);
    else this.knownGroupsCache.set(groupJid, safeGroupName);
  }

  async getGroupNamesByJids(groupJids = []) {
    const cleanJids = [...new Set((groupJids || []).filter(Boolean))];
    const map = new Map();
    if (cleanJids.length === 0) return map;

    if (!this.useSupabase) {
      for (const jid of cleanJids) {
        const entry = this.memoryGroups.get(jid);
        if (entry?.name) map.set(jid, entry.name);
      }
      return map;
    }

    const { data, error } = await this.supabase
      .from('groups')
      .select('jid, name')
      .in('jid', cleanJids);
    if (error || !Array.isArray(data)) return map;
    for (const row of data) {
      if (row?.jid && row?.name) map.set(row.jid, row.name);
    }
    return map;
  }

  /**
   * Retourne un résumé détaillé pour une liste de groupes (nom, nb joueurs, total pts, #1, nb parties).
   */
  async getGroupsOverviewDetails(groupJids = []) {
    const cleanJids = [...new Set((groupJids || []).filter(Boolean))];
    const details = new Map();
    for (const jid of cleanJids) {
      details.set(jid, {
        jid,
        name: null,
        playerCount: 0,
        totalPoints: 0,
        gamesPlayed: 0,
        leader: null, // { name, points }
      });
    }
    if (cleanJids.length === 0) return details;

    if (!this.useSupabase) {
      for (const jid of cleanJids) {
        const d = details.get(jid);
        const g = this.memoryGroups.get(jid);
        if (g?.name) d.name = g.name;

        const scores = [...this.memoryScores.values()]
          .filter((s) => s.group_jid === jid)
          .sort((a, b) => (b.points || 0) - (a.points || 0));
        d.playerCount = scores.length;
        d.totalPoints = scores.reduce((sum, s) => sum + (s.points || 0), 0);
        if (scores[0] && scores[0].points > 0) {
          d.leader = {
            name: this.memoryPlayers.get(scores[0].player_jid)?.display_name || scores[0].player_jid.split('@')[0],
            points: scores[0].points,
          };
        }
      }
      return details;
    }

    const [groupsRes, scoresRes, historyRes] = await Promise.all([
      this.supabase.from('groups').select('jid, name').in('jid', cleanJids),
      this.supabase
        .from('group_scores')
        .select('group_jid, player_jid, points, players(display_name)')
        .in('group_jid', cleanJids),
      this.supabase.from('game_history').select('group_jid').in('group_jid', cleanJids),
    ]);

    for (const row of groupsRes?.data || []) {
      const d = details.get(row.jid);
      if (d && row.name) d.name = row.name;
    }

    const byGroup = new Map();
    for (const row of scoresRes?.data || []) {
      if (!byGroup.has(row.group_jid)) byGroup.set(row.group_jid, []);
      byGroup.get(row.group_jid).push(row);
    }
    for (const [gJid, rows] of byGroup.entries()) {
      const d = details.get(gJid);
      if (!d) continue;
      rows.sort((a, b) => (b.points || 0) - (a.points || 0));
      d.playerCount = rows.length;
      d.totalPoints = rows.reduce((sum, r) => sum + (r.points || 0), 0);
      if (rows[0] && rows[0].points > 0) {
        d.leader = {
          name: rows[0].players?.display_name || rows[0].player_jid.split('@')[0],
          points: rows[0].points,
        };
      }
    }

    for (const row of historyRes?.data || []) {
      const d = details.get(row.group_jid);
      if (d) d.gamesPlayed += 1;
    }

    return details;
  }

  async ensureGroupAndPlayer(groupJid, groupName, playerJid, playerName) {
    const safeGroupName = groupName || 'Groupe WhatsApp';
    const safePlayerName = playerName || playerJid.split('@')[0];

    if (!this.useSupabase) {
      this.memoryGroups.set(groupJid, { jid: groupJid, name: safeGroupName });
      this.memoryPlayers.set(playerJid, { jid: playerJid, display_name: safePlayerName });
      return;
    }

    const tasks = [];
    if (this.knownGroupsCache.get(groupJid) !== safeGroupName) {
      tasks.push(
        this.supabase
          .from('groups')
          .upsert({ jid: groupJid, name: safeGroupName }, { onConflict: 'jid' })
          .then(({ error }) => {
            if (error) console.error('Erreur Supabase (groups upsert):', error.message);
            else this.knownGroupsCache.set(groupJid, safeGroupName);
          })
      );
    }
    if (this.knownPlayersCache.get(playerJid) !== safePlayerName) {
      tasks.push(
        this.supabase
          .from('players')
          .upsert({ jid: playerJid, display_name: safePlayerName }, { onConflict: 'jid' })
          .then(({ error }) => {
            if (error) console.error('Erreur Supabase (players upsert):', error.message);
            else this.knownPlayersCache.set(playerJid, safePlayerName);
          })
      );
    }
    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }

  /**
   * Enregistre une bonne réponse et met à jour les points + streak du joueur dans le groupe.
   */
  async recordCorrectAnswer({ groupJid, groupName, playerJid, playerName, gameType, points }) {
    const isQuiz = gameType === 'quiz';
    const isRiddle = gameType === 'devinette';

    if (!this.useSupabase) {
      await this.ensureGroupAndPlayer(groupJid, groupName, playerJid, playerName);
      const rankBefore = computePlayerLevel(await this.getPlayerXp(playerJid));
      const winBonus = rankBefore.leagueBonuses.bonusPointsPerWin || 0;
      const key = `${groupJid}::${playerJid}`;
      const existing = this.memoryScores.get(key) || {
        group_jid: groupJid,
        player_jid: playerJid,
        points: 0,
        quiz_correct: 0,
        riddle_correct: 0,
        games_won: 0,
        current_streak: 0,
        best_streak: 0,
      };

      const prevPoints = existing.points || 0;
      const nextStreak = existing.current_streak + 1;
      const streakBonus = rankBefore.leagueBonuses.hasStreakBonus && nextStreak % 3 === 0 ? 1 : 0;
      const earnedPoints = points + streakBonus + winBonus;
      const nextPoints = prevPoints + earnedPoints;
      const updated = {
        ...existing,
        points: nextPoints,
        quiz_correct: existing.quiz_correct + (isQuiz ? 1 : 0),
        riddle_correct: existing.riddle_correct + (isRiddle ? 1 : 0),
        current_streak: nextStreak,
        best_streak: Math.max(existing.best_streak, nextStreak),
      };
      this.memoryScores.set(key, updated);
      await this.trackPlayerGameActivity(playerJid, gameType).catch(() => {});
      this.recordWeeklyTournamentPoints({ groupJid, playerJid, playerName, gameType, points }).catch(() => {});
      await this.awardGameXp({ groupJid, playerJid, playerName, gameType, earnedPoints });
      await this.checkAndUnlockAchievements({ groupJid, playerJid, playerName, profileRow: updated }).catch(() => {});
      return updated;
    }

    // Mode Supabase haute vitesse : parallélise ensureGroupAndPlayer + lecture XP + lecture score existant
    const [, playerXp, { data: existing, error: fetchError }] = await Promise.all([
      this.ensureGroupAndPlayer(groupJid, groupName, playerJid, playerName),
      this.getPlayerXp(playerJid),
      this.supabase
        .from('group_scores')
        .select('*')
        .eq('group_jid', groupJid)
        .eq('player_jid', playerJid)
        .maybeSingle(),
    ]);

    if (fetchError) {
      console.error('Erreur Supabase (fetch group_scores):', fetchError.message);
      return null;
    }

    const rankBefore = computePlayerLevel(playerXp);
    const winBonus = rankBefore.leagueBonuses.bonusPointsPerWin || 0;
    const prevPoints = existing?.points || 0;
    const currentStreak = (existing?.current_streak || 0) + 1;
    const streakBonus = rankBefore.leagueBonuses.hasStreakBonus && currentStreak % 3 === 0 ? 1 : 0;
    const earnedPoints = points + streakBonus + winBonus;
    const nextPoints = prevPoints + earnedPoints;
    const payload = {
      group_jid: groupJid,
      player_jid: playerJid,
      points: nextPoints,
      quiz_correct: (existing?.quiz_correct || 0) + (isQuiz ? 1 : 0),
      riddle_correct: (existing?.riddle_correct || 0) + (isRiddle ? 1 : 0),
      games_won: existing?.games_won || 0,
      current_streak: currentStreak,
      best_streak: Math.max(existing?.best_streak || 0, currentStreak),
    };

    const { data, error: upsertError } = await this.supabase
      .from('group_scores')
      .upsert(payload, { onConflict: 'group_jid,player_jid' })
      .select()
      .single();

    if (upsertError) {
      console.error('Erreur Supabase (upsert group_scores):', upsertError.message);
      return null;
    }

    this.invalidateScoreCaches(groupJid, playerJid);
    // XP mis à jour en mémoire immédiatement (0ms) ; activités, hebdo et succès tournent en arrière-plan sans bloquer la réponse WhatsApp !
    await this.awardGameXp({ groupJid, playerJid, playerName, gameType, earnedPoints });
    Promise.all([
      this.trackPlayerGameActivity(playerJid, gameType),
      this.recordWeeklyTournamentPoints({ groupJid, playerJid, playerName, gameType, points }),
      this.checkAndUnlockAchievements({ groupJid, playerJid, playerName, profileRow: data }),
    ]).catch(() => {});
    return data;
  }

  /**
   * Enregistre la fin d'une partie et crédite une victoire au gagnant.
   */
  async recordGameFinished({
    groupJid,
    groupName,
    gameType,
    winnerJid,
    winnerName,
    totalRounds,
    topScore,
    startedAt,
  }) {
    if (winnerJid) {
      await this.ensureGroupAndPlayer(groupJid, groupName, winnerJid, winnerName);
    }

    if (!this.useSupabase) {
      if (winnerJid) {
        const key = `${groupJid}::${winnerJid}`;
        const existing = this.memoryScores.get(key);
        if (existing) {
          existing.games_won += 1;
          this.memoryScores.set(key, existing);
        }
      }
      return;
    }

    if (winnerJid) {
      const { data: existing } = await this.supabase
        .from('group_scores')
        .select('games_won')
        .eq('group_jid', groupJid)
        .eq('player_jid', winnerJid)
        .maybeSingle();

      if (existing) {
        await this.supabase
          .from('group_scores')
          .update({ games_won: existing.games_won + 1 })
          .eq('group_jid', groupJid)
          .eq('player_jid', winnerJid);
      }
    }

    const { error } = await this.supabase.from('game_history').insert({
      group_jid: groupJid,
      game_type: gameType,
      winner_jid: winnerJid || null,
      total_rounds: totalRounds,
      top_score: topScore,
      started_at: startedAt.toISOString(),
      ended_at: new Date().toISOString(),
    });

    if (error) {
      console.error('Erreur Supabase (insert game_history):', error.message);
    }
    this.invalidateScoreCaches(groupJid, winnerJid);
  }

  async getGroupLeaderboard(groupJid, limit = 10) {
    if (!this.useSupabase) {
      return [...this.memoryScores.values()]
        .filter((s) => s.group_jid === groupJid)
        .sort((a, b) => b.points - a.points)
        .slice(0, limit)
        .map((s) => ({
          ...s,
          display_name: this.memoryPlayers.get(s.player_jid)?.display_name || s.player_jid.split('@')[0],
        }));
    }

    const { data, error } = await this.supabase
      .from('group_scores')
      .select('player_jid, points, quiz_correct, riddle_correct, games_won, best_streak, players(display_name)')
      .eq('group_jid', groupJid)
      .order('points', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Erreur Supabase (getGroupLeaderboard):', error.message);
      return [];
    }

    return (data || []).map((row) => ({
      player_jid: row.player_jid,
      display_name: row.players?.display_name || row.player_jid.split('@')[0],
      points: row.points,
      quiz_correct: row.quiz_correct,
      riddle_correct: row.riddle_correct,
      games_won: row.games_won,
      best_streak: row.best_streak,
    }));
  }

  async getDailyChallengeGroupWinner(groupJid, challengeDate) {
    const rows = await this.getDailyChallengeLeaderboard(groupJid, challengeDate, 1);
    return rows[0] || null;
  }

  async getDailyChallengeCumulativeLeaderboard(groupJid, limit = 10) {
    if (!this.useSupabase) {
      const agg = new Map();
      for (const row of this.memoryDailyChallengeScores.values()) {
        if (row.group_jid !== groupJid) continue;
        const cur = agg.get(row.player_jid) || {
          player_jid: row.player_jid,
          display_name: row.display_name || row.player_jid.split('@')[0],
          points: 0,
        };
        cur.points += row.points || 1;
        agg.set(row.player_jid, cur);
      }
      return [...agg.values()].sort((a, b) => b.points - a.points).slice(0, limit);
    }

    const { data, error } = await this.supabase
      .from('daily_challenge_scores')
      .select('player_jid, points, players(display_name)')
      .eq('group_jid', groupJid);
    if (error || !Array.isArray(data)) return [];

    const agg = new Map();
    for (const row of data) {
      const cur = agg.get(row.player_jid) || {
        player_jid: row.player_jid,
        display_name: row.players?.display_name || row.player_jid.split('@')[0],
        points: 0,
      };
      cur.points += row.points || 1;
      agg.set(row.player_jid, cur);
    }
    return [...agg.values()].sort((a, b) => b.points - a.points).slice(0, limit);
  }

  async recordDailyChallengeWin({
    groupJid,
    groupName,
    playerJid,
    playerName,
    challengeDate,
  }) {
    await this.ensureGroupAndPlayer(groupJid, groupName, playerJid, playerName);

    // 1 seul gagnant du point du jour par groupe et par date !
    const existingWinner = await this.getDailyChallengeGroupWinner(groupJid, challengeDate);
    if (existingWinner) {
      return { status: 'already_closed', winner: existingWinner };
    }

    const key = `${groupJid}::${challengeDate}::${playerJid}`;

    if (!this.useSupabase) {
      if (this.memoryDailyChallengeScores.has(key)) {
        return { status: 'already_completed' };
      }
      this.memoryDailyChallengeScores.set(key, {
        group_jid: groupJid,
        challenge_date: challengeDate,
        player_jid: playerJid,
        points: 1,
        correct_at: new Date().toISOString(),
        display_name: playerName || playerJid.split('@')[0],
      });
      await this.trackPlayerGameActivity(playerJid, 'defi').catch(() => {});
      const streakInfo = await this.updatePlayerDailyStreak(playerJid, challengeDate);
      await this.awardGameXp({ groupJid, playerJid, playerName, gameType: 'defi', earnedPoints: 1 });
      if (streakInfo.bonusXp > 0) {
        const { prevXp, nextXp } = await this.addPlayerXp(playerJid, streakInfo.bonusXp);
        this.notifyIfLevelUp({ groupJid, playerJid, playerName, prevXp, nextXp });
      }
      await this.checkAndUnlockAchievements({ groupJid, playerJid, playerName }).catch(() => {});
      return {
        status: 'recorded',
        dailyStreak: streakInfo.streak,
        bestDailyStreak: streakInfo.bestStreak,
        streakBonusXp: streakInfo.bonusXp,
      };
    }

    const { data, error } = await this.supabase
      .from('daily_challenge_scores')
      .upsert(
        {
          group_jid: groupJid,
          challenge_date: challengeDate,
          player_jid: playerJid,
          points: 1,
        },
        { onConflict: 'group_jid,challenge_date,player_jid', ignoreDuplicates: true }
      )
      .select('player_jid')
      .maybeSingle();

    if (error) {
      console.error('Erreur Supabase (recordDailyChallengeWin):', error.message);
      return { status: 'error' };
    }
    if (data) {
      await this.trackPlayerGameActivity(playerJid, 'defi').catch(() => {});
      const streakInfo = await this.updatePlayerDailyStreak(playerJid, challengeDate);
      await this.awardGameXp({ groupJid, playerJid, playerName, gameType: 'defi', earnedPoints: 1 });
      if (streakInfo.bonusXp > 0) {
        const { prevXp, nextXp } = await this.addPlayerXp(playerJid, streakInfo.bonusXp);
        this.notifyIfLevelUp({ groupJid, playerJid, playerName, prevXp, nextXp });
      }
      await this.checkAndUnlockAchievements({ groupJid, playerJid, playerName }).catch(() => {});
      return {
        status: 'recorded',
        dailyStreak: streakInfo.streak,
        bestDailyStreak: streakInfo.bestStreak,
        streakBonusXp: streakInfo.bonusXp,
      };
    }
    return { status: 'already_completed' };
  }

  /**
   * Planificateur automatique du Défi Quotidien (dès 09h00 jusqu'à 21h30 heure du Cameroun).
   * Retourne { dateKey, pendingGroups, alreadySentGroups } parmi les groupes actifs (!Yuri on).
   */
  async getDailyChallengeBroadcastPlan(now = new Date()) {
    const { dateKey, totalMinutes } = getCameroonClock(now);
    const START_MIN = 9 * 60; // 09h00 Africa/Douala
    const END_MIN = 21 * 60 + 30; // 21h30 Africa/Douala

    if (this.useSupabase && !this.dailyBroadcastLoaded) {
      const { data } = await this.supabase
        .from('whatsapp_auth')
        .select('value')
        .eq('key', 'bot::daily_challenge_broadcasts')
        .maybeSingle();
      if (data?.value && typeof data.value === 'object') {
        this.memoryDailyBroadcast = {
          date: data.value.date || null,
          sentGroups: Array.isArray(data.value.sentGroups) ? data.value.sentGroups : [],
        };
      }
      this.dailyBroadcastLoaded = true;
    }

    if (this.memoryDailyBroadcast.date !== dateKey) {
      this.memoryDailyBroadcast = { date: dateKey, sentGroups: [] };
      if (this.useSupabase) {
        await this.supabase
          .from('whatsapp_auth')
          .upsert({ key: 'bot::daily_challenge_broadcasts', value: this.memoryDailyBroadcast }, { onConflict: 'key' });
      }
    }

    const enabledGroups = (await this.loadEnabledGroups()).filter((g) => g && g.endsWith('@g.us'));
    const sentSet = new Set(this.memoryDailyBroadcast.sentGroups);
    const alreadySentGroups = enabledGroups.filter((g) => sentSet.has(g));

    if (totalMinutes < START_MIN || totalMinutes > END_MIN) {
      return { dateKey, inWindow: false, pendingGroups: [], alreadySentGroups };
    }

    const pendingGroups = enabledGroups.filter((g) => !sentSet.has(g));
    return { dateKey, inWindow: true, pendingGroups, alreadySentGroups };
  }

  async markDailyChallengeBroadcastSent(groupJid, dateKey) {
    if (!groupJid) return;
    if (this.memoryDailyBroadcast.date !== dateKey) {
      this.memoryDailyBroadcast = { date: dateKey, sentGroups: [] };
    }
    if (!this.memoryDailyBroadcast.sentGroups.includes(groupJid)) {
      this.memoryDailyBroadcast.sentGroups.push(groupJid);
      if (this.useSupabase) {
        await this.supabase
          .from('whatsapp_auth')
          .upsert({ key: 'bot::daily_challenge_broadcasts', value: this.memoryDailyBroadcast }, { onConflict: 'key' });
      }
    }
  }

  async getDailyChallengeLeaderboard(groupJid, challengeDate, limit = 10) {
    if (!this.useSupabase) {
      return [...this.memoryDailyChallengeScores.values()]
        .filter((row) => row.group_jid === groupJid && row.challenge_date === challengeDate)
        .sort((a, b) => b.points - a.points || a.correct_at.localeCompare(b.correct_at))
        .slice(0, limit);
    }

    const { data, error } = await this.supabase
      .from('daily_challenge_scores')
      .select('player_jid, points, correct_at, players(display_name)')
      .eq('group_jid', groupJid)
      .eq('challenge_date', challengeDate)
      .order('points', { ascending: false })
      .order('correct_at', { ascending: true })
      .limit(limit);

    if (error) {
      console.error('Erreur Supabase (getDailyChallengeLeaderboard):', error.message);
      return [];
    }

    return (data || []).map((row) => ({
      ...row,
      display_name: row.players?.display_name || row.player_jid.split('@')[0],
    }));
  }

  async getGlobalLeaderboard(limit = 10) {
    if (!this.useSupabase) {
      const totals = new Map();
      for (const score of this.memoryScores.values()) {
        const prev = totals.get(score.player_jid) || {
          player_jid: score.player_jid,
          display_name: this.memoryPlayers.get(score.player_jid)?.display_name || score.player_jid.split('@')[0],
          total_points: 0,
          total_quiz_correct: 0,
          total_riddle_correct: 0,
          total_games_won: 0,
          best_streak: 0,
        };
        prev.total_points += score.points;
        prev.total_quiz_correct += score.quiz_correct;
        prev.total_riddle_correct += score.riddle_correct;
        prev.total_games_won += score.games_won;
        prev.best_streak = Math.max(prev.best_streak, score.best_streak);
        totals.set(score.player_jid, prev);
      }
      return [...totals.values()]
        .sort((a, b) => b.total_points - a.total_points)
        .slice(0, limit);
    }

    const { data, error } = await this.supabase
      .from('global_leaderboard')
      .select('*')
      .order('total_points', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Erreur Supabase (getGlobalLeaderboard):', error.message);
      return [];
    }

    return data || [];
  }

  async getPlayerProfile(groupJid, playerJid) {
    if (!this.useSupabase) {
      const key = `${groupJid}::${playerJid}`;
      const score = this.memoryScores.get(key);
      if (!score) return null;
      return {
        ...score,
        display_name: this.memoryPlayers.get(playerJid)?.display_name || playerJid.split('@')[0],
      };
    }

    const cacheKey = `${groupJid}::${playerJid}`;
    const cached = this.profileCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 30_000) {
      return cached.value;
    }

    const { data, error } = await this.supabase
      .from('group_scores')
      .select('*, players(display_name, custom_title)')
      .eq('group_jid', groupJid)
      .eq('player_jid', playerJid)
      .maybeSingle();

    if (error) {
      console.error('Erreur Supabase (getPlayerProfile):', error.message);
      return null;
    }

    if (!data) {
      this.profileCache.set(cacheKey, { value: null, ts: Date.now() });
      return null;
    }
    const profile = {
      ...data,
      display_name: data.players?.display_name || playerJid.split('@')[0],
      custom_title: data.players?.custom_title || null,
    };
    this.profileCache.set(cacheKey, { value: profile, ts: Date.now() });
    return profile;
  }

  /**
   * Charge et sauvegarde l'historique persistant des questions déjà posées par groupe (bot::recent_questions)
   * afin qu'un redémarrage serveur ne fasse JAMAIS retomber les mêmes questions.
   */
  async loadRecentQuestionsMap() {
    if (!this.useSupabase) return {};
    const { data, error } = await this.supabase
      .from('whatsapp_auth')
      .select('value')
      .eq('key', 'bot::recent_questions')
      .maybeSingle();

    if (error || !data?.value || typeof data.value !== 'object' || Array.isArray(data.value)) {
      return {};
    }
    return data.value;
  }

  async saveRecentQuestionsMap(mapObj) {
    if (!this.useSupabase || !mapObj || typeof mapObj !== 'object') return;
    await this.supabase
      .from('whatsapp_auth')
      .upsert({ key: 'bot::recent_questions', value: mapObj }, { onConflict: 'key' });
  }

  /**
   * Tire une question Action ou Vérité (hot) depuis la table Supabase `voa_prompts`
   * en évitant 100 % des questions déjà posées jusqu'à épuisement complet du paquet (puis nouveau cycle mélangé !).
   */
  async getVoaPrompt(type, excludeIds = new Set()) {
    const safeType = type === 'action' ? 'action' : 'verite';
    const refreshPrompts = safeType === 'action' ? HOT_VOA_REFRESH_DARES : HOT_VOA_REFRESH_TRUTHS;
    const supplementalRows = refreshPrompts.map((prompt, idx) => ({
      id: `voa-refresh-${safeType}-${idx}`,
      type: safeType,
      prompt,
    }));

    if (this.useSupabase) {
      const now = Date.now();
      let rows =
        this.voaCache[safeType] && now - this.voaCache.fetchedAt < 10 * 60 * 1000
          ? this.voaCache[safeType]
          : null;

      if (!rows) {
        const { data, error } = await this.supabase
          .from('voa_prompts')
          .select('id, type, prompt')
          .eq('type', safeType);

        if (!error && Array.isArray(data) && data.length > 0) {
          rows = data;
          this.voaCache[safeType] = data;
          this.voaCache.fetchedAt = now;
        } else if (error) {
          console.error('Erreur Supabase (getVoaPrompt):', error.message);
        }
      }

      if (Array.isArray(rows) && rows.length > 0) {
        const storedPrompts = new Set(rows.map((row) => row.prompt));
        rows = [...rows, ...supplementalRows.filter((row) => !storedPrompts.has(row.prompt))];
        this.voaCache[safeType] = rows;
        let unseen = rows.filter((row) => !excludeIds.has(`voa-${row.id}`));
        // Fin complète du paquet pour ce type : réinitialise uniquement les IDs de ce paquet !
        if (unseen.length === 0) {
          if (excludeIds instanceof Set) {
            for (const row of rows) excludeIds.delete(`voa-${row.id}`);
          }
          unseen = rows;
        }
        const chosen = unseen[Math.floor(Math.random() * unseen.length)];
        return { id: `voa-${chosen.id}`, type: chosen.type, prompt: chosen.prompt };
      }
    }

    // Fallback local (tests unitaires / mode mémoire)
    const fallbackList = safeType === 'action' ? DARES : TRUTHS;
    const mapped = fallbackList.map((prompt, idx) => ({
      id: `voa-local-${safeType}-${idx}`,
      type: safeType,
      prompt,
    }));
    let unseen = mapped.filter((row) => !excludeIds.has(row.id));
    if (unseen.length === 0) {
      if (excludeIds instanceof Set) {
        for (const row of mapped) excludeIds.delete(row.id);
      }
      unseen = mapped;
    }
    return unseen[Math.floor(Math.random() * unseen.length)];
  }

  /**
   * Ajoute une nouvelle Action ou Vérité directement dans Supabase (`voa_prompts`).
   */
  async addVoaPrompt(type, prompt) {
    const safeType = type === 'action' ? 'action' : 'verite';
    const cleanPrompt = (prompt || '').trim();
    if (!cleanPrompt) return { ok: false, error: 'Texte vide.' };

    this.voaCache[safeType] = null;

    if (!this.useSupabase) {
      if (safeType === 'action') DARES.push(cleanPrompt);
      else TRUTHS.push(cleanPrompt);
      return { ok: true };
    }

    const { error } = await this.supabase
      .from('voa_prompts')
      .insert({ type: safeType, intensity: 'hot', prompt: cleanPrompt });

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  }

  /**
   * Remet à zéro les scores d'un groupe (ou de tous les groupes si groupJid === null).
   */
  async resetScores(groupJid = null) {
    if (!this.useSupabase) {
      if (!groupJid) {
        this.memoryScores.clear();
      } else {
        for (const key of this.memoryScores.keys()) {
          if (key.startsWith(`${groupJid}::`)) this.memoryScores.delete(key);
        }
      }
      return true;
    }

    let query = this.supabase.from('group_scores').delete();
    if (groupJid) query = query.eq('group_jid', groupJid);
    else query = query.neq('group_jid', '');

    const { error } = await query;
    if (error) {
      console.error('Erreur Supabase (resetScores):', error.message);
      return false;
    }
    this.invalidateScoreCaches(groupJid, null);
    return true;
  }

  /**
   * Ajoute ou retire des points à un joueur dans un groupe (commande créateur).
   */
  async adjustPlayerPoints({ groupJid, groupName, playerJid, playerName, delta }) {
    await this.ensureGroupAndPlayer(groupJid, groupName, playerJid, playerName);

    if (!this.useSupabase) {
      const key = `${groupJid}::${playerJid}`;
      const existing = this.memoryScores.get(key) || {
        group_jid: groupJid,
        player_jid: playerJid,
        points: 0,
        quiz_correct: 0,
        riddle_correct: 0,
        games_won: 0,
        current_streak: 0,
        best_streak: 0,
      };
      existing.points = Math.max(0, existing.points + delta);
      this.memoryScores.set(key, existing);
      return existing.points;
    }

    const { data: existing } = await this.supabase
      .from('group_scores')
      .select('points')
      .eq('group_jid', groupJid)
      .eq('player_jid', playerJid)
      .maybeSingle();

    const nextPoints = Math.max(0, (existing?.points || 0) + delta);
    const { error } = await this.supabase
      .from('group_scores')
      .upsert(
        { group_jid: groupJid, player_jid: playerJid, points: nextPoints },
        { onConflict: 'group_jid,player_jid' }
      );

    if (error) {
      console.error('Erreur Supabase (adjustPlayerPoints):', error.message);
      return null;
    }
    this.invalidateScoreCaches(groupJid, playerJid);
    return nextPoints;
  }

  /**
   * Charge la liste des JIDs/LIDs créateurs enregistrés dans Supabase.
   */
  async loadOwnerJids() {
    if (!this.useSupabase) return [];
    const { data, error } = await this.supabase
      .from('whatsapp_auth')
      .select('value')
      .eq('key', 'bot::owner_jids')
      .maybeSingle();

    if (error || !data || !Array.isArray(data.value)) return [];
    return data.value;
  }

  /**
   * Enregistre un JID/LID créateur dans Supabase de façon permanente.
   */
  async saveOwnerJid(jid) {
    if (!jid) return;
    const clean = String(jid).replace(/:\d+@/, '@');
    if (!this.useSupabase) return;

    const current = await this.loadOwnerJids();
    if (current.includes(clean)) return;
    const next = [...current, clean];

    await this.supabase
      .from('whatsapp_auth')
      .upsert({ key: 'bot::owner_jids', value: next }, { onConflict: 'key' });
  }

  /**
   * Charge la liste noire des joueurs bannis depuis Supabase (ou mémoire en mode local/test).
   */
  async loadBlacklist() {
    if (!this.useSupabase) return [...this.memoryBlacklist];
    const { data, error } = await this.supabase
      .from('whatsapp_auth')
      .select('value')
      .eq('key', 'bot::blacklist')
      .maybeSingle();

    if (error || !data || !Array.isArray(data.value)) return [];
    return data.value;
  }

  /**
   * Sauvegarde la liste noire des joueurs bannis dans Supabase de façon permanente.
   */
  async saveBlacklist(entries) {
    const cleanList = Array.isArray(entries) ? entries : [];
    this.memoryBlacklist = cleanList;
    if (!this.useSupabase) return;

    await this.supabase
      .from('whatsapp_auth')
      .upsert({ key: 'bot::blacklist', value: cleanList }, { onConflict: 'key' });
  }

  /**
   * Charge les relations et avis de Yuri sur chaque membre depuis Supabase.
   */
  async loadRelationships() {
    if (!this.useSupabase) return { ...this.memoryRelationships };
    const { data, error } = await this.supabase
      .from('whatsapp_auth')
      .select('value')
      .eq('key', 'bot::relationships')
      .maybeSingle();

    if (error || !data || typeof data.value !== 'object' || Array.isArray(data.value)) return {};
    return data.value;
  }

  /**
   * Sauvegarde les relations et avis de Yuri dans Supabase de façon permanente.
   */
  async saveRelationships(mapObj) {
    const cleanObj = mapObj && typeof mapObj === 'object' ? mapObj : {};
    this.memoryRelationships = cleanObj;
    if (!this.useSupabase) return;

    await this.supabase
      .from('whatsapp_auth')
      .upsert({ key: 'bot::relationships', value: cleanObj }, { onConflict: 'key' });
  }

  /**
   * Charge d'un seul coup tout l'état critique du routeur depuis Supabase.
   * LÈVE une erreur en cas de panne réseau Supabase (ne retourne jamais [] par erreur !).
   */
  async loadRouterStateStrict() {
    if (!this.useSupabase) {
      return {
        ownerJids: [],
        blacklist: [...this.memoryBlacklist],
        enabledGroups: [...this.memoryEnabledGroups],
        disabledGroups: [...this.memoryDisabledGroups],
        globalDisabled: Boolean(this.memoryGlobalDisabled),
      };
    }

    const keys = [
      'bot::owner_jids',
      'bot::blacklist',
      'bot::enabled_groups',
      'bot::disabled_groups',
      'bot::global_disabled',
    ];
    const { data, error } = await this.supabase
      .from('whatsapp_auth')
      .select('key, value')
      .in('key', keys);

    if (error) {
      throw new Error(error.message);
    }

    const byKey = new Map((data || []).map((r) => [r.key, r.value]));
    const ownerJids = Array.isArray(byKey.get('bot::owner_jids')) ? byKey.get('bot::owner_jids') : [];
    const blacklist = Array.isArray(byKey.get('bot::blacklist')) ? byKey.get('bot::blacklist') : [];
    const enabledGroups = (Array.isArray(byKey.get('bot::enabled_groups')) ? byKey.get('bot::enabled_groups') : [])
      .filter((g) => typeof g === 'string' && g.endsWith('@g.us'));
    const disabledGroups = (Array.isArray(byKey.get('bot::disabled_groups')) ? byKey.get('bot::disabled_groups') : [])
      .filter((g) => typeof g === 'string' && g.endsWith('@g.us'));
    const gdRaw = byKey.get('bot::global_disabled');
    const globalDisabled = Boolean(gdRaw === true || gdRaw?.disabled === true);

    this.memoryBlacklist = blacklist;
    this.memoryEnabledGroups = enabledGroups;
    this.memoryDisabledGroups = disabledGroups;
    this.memoryGlobalDisabled = globalDisabled;
    this.enabledGroupsLoaded = true;
    this.disabledGroupsLoaded = true;
    this.globalDisabledLoaded = true;

    return { ownerJids, blacklist, enabledGroups, disabledGroups, globalDisabled };
  }

  /**
   * Charge les groupes explicitement activés (!yuri on) depuis Supabase.
   * En cas de micro-coupure réseau, conserve toujours le dernier cache mémoire connu plutôt que de renvoyer [].
   */
  async loadEnabledGroups() {
    if (!this.useSupabase) return [...this.memoryEnabledGroups];
    const { data, error } = await this.supabase
      .from('whatsapp_auth')
      .select('value')
      .eq('key', 'bot::enabled_groups')
      .maybeSingle();

    if (error) {
      console.warn('⚠️ Supabase (loadEnabledGroups) erreur temporaire, conservation du cache :', error.message);
      return [...this.memoryEnabledGroups];
    }
    const list = Array.isArray(data?.value)
      ? data.value.filter((g) => typeof g === 'string' && g.endsWith('@g.us'))
      : [];
    this.memoryEnabledGroups = list;
    this.enabledGroupsLoaded = true;
    return [...list];
  }

  /**
   * Sauvegarde les groupes activés (!yuri on) dans Supabase de façon permanente.
   */
  async saveEnabledGroups(groupJids) {
    const list = (Array.isArray(groupJids) ? groupJids : []).filter(
      (g) => typeof g === 'string' && g.endsWith('@g.us')
    );
    this.memoryEnabledGroups = list;
    this.enabledGroupsLoaded = true;
    if (!this.useSupabase) return;

    await this.supabase
      .from('whatsapp_auth')
      .upsert({ key: 'bot::enabled_groups', value: list }, { onConflict: 'key' });
  }

  /**
   * Charge les groupes où Yuri est désactivée (!desactiver) depuis Supabase.
   */
  async loadDisabledGroups() {
    if (!this.useSupabase) return [...this.memoryDisabledGroups];
    const { data, error } = await this.supabase
      .from('whatsapp_auth')
      .select('value')
      .eq('key', 'bot::disabled_groups')
      .maybeSingle();

    if (error) {
      console.warn('⚠️ Supabase (loadDisabledGroups) erreur temporaire, conservation du cache :', error.message);
      return [...this.memoryDisabledGroups];
    }
    const list = Array.isArray(data?.value)
      ? data.value.filter((g) => typeof g === 'string' && g.endsWith('@g.us'))
      : [];
    this.memoryDisabledGroups = list;
    this.disabledGroupsLoaded = true;
    return [...list];
  }

  /**
   * Sauvegarde les groupes en pause dans Supabase de façon permanente.
   */
  async saveDisabledGroups(groupJids) {
    const list = (Array.isArray(groupJids) ? groupJids : []).filter(
      (g) => typeof g === 'string' && g.endsWith('@g.us')
    );
    this.memoryDisabledGroups = list;
    this.disabledGroupsLoaded = true;
    if (!this.useSupabase) return;

    await this.supabase
      .from('whatsapp_auth')
      .upsert({ key: 'bot::disabled_groups', value: list }, { onConflict: 'key' });
  }

  /**
   * Charge l'état de pause globale (!off / !desactiver global) depuis Supabase.
   */
  async loadGlobalDisabled() {
    if (!this.useSupabase) return Boolean(this.memoryGlobalDisabled);
    const { data, error } = await this.supabase
      .from('whatsapp_auth')
      .select('value')
      .eq('key', 'bot::global_disabled')
      .maybeSingle();

    if (error) {
      console.warn('⚠️ Supabase (loadGlobalDisabled) erreur temporaire, conservation du cache :', error.message);
      return Boolean(this.memoryGlobalDisabled);
    }
    const flag = Boolean(data?.value === true || data?.value?.disabled === true);
    this.memoryGlobalDisabled = flag;
    this.globalDisabledLoaded = true;
    return flag;
  }

  /**
   * Sauvegarde l'état de pause globale dans Supabase de façon permanente.
   */
  async saveGlobalDisabled(disabled) {
    const flag = Boolean(disabled);
    this.memoryGlobalDisabled = flag;
    if (!this.useSupabase) return;

    await this.supabase
      .from('whatsapp_auth')
      .upsert({ key: 'bot::global_disabled', value: { disabled: flag } }, { onConflict: 'key' });
  }

  /**
   * Statistiques globales rapides pour le panneau !statut de l'admin.
   */
  async getQuickStats() {
    if (!this.useSupabase) {
      return {
        groups: this.memoryGroups.size,
        players: this.memoryPlayers.size,
        voaPrompts: DARES.length + TRUTHS.length,
        quizQuestions: 0,
      };
    }

    const [groupsRes, playersRes, voaRes, quizRes] = await Promise.all([
      this.supabase.from('groups').select('*', { count: 'exact', head: true }),
      this.supabase.from('players').select('*', { count: 'exact', head: true }),
      this.supabase.from('voa_prompts').select('*', { count: 'exact', head: true }),
      this.supabase.from('quiz_questions').select('*', { count: 'exact', head: true }),
    ]);

    return {
      groups: groupsRes.count ?? 0,
      players: playersRes.count ?? 0,
      voaPrompts: voaRes.count ?? 0,
      quizQuestions: quizRes.count ?? 0,
    };
  }

  // =========================================================================
  // SAISONS & TROPHÉES
  // =========================================================================
  async getSeasonState() {
    if (this.useSupabase && !this.seasonsLoaded) {
      const { data, error } = await this.supabase
        .from('whatsapp_auth')
        .select('value')
        .eq('key', 'bot::seasons')
        .maybeSingle();
      if (!error && data?.value && typeof data.value === 'object') {
        const loadedCur = data.value.currentSeason || this.memorySeasons.currentSeason;
        this.memorySeasons = {
          currentSeason: {
            ...loadedCur,
            weeklyChampions: Array.isArray(loadedCur.weeklyChampions) ? loadedCur.weeklyChampions : [],
            monthlyChampion: loadedCur.monthlyChampion || null,
            monthlyFinaleLaunched: Boolean(loadedCur.monthlyFinaleLaunched),
          },
          history: Array.isArray(data.value.history) ? data.value.history : [],
          trophiesByPlayer: data.value.trophiesByPlayer || {},
        };
      }
      this.seasonsLoaded = true;
    }
    if (!Array.isArray(this.memorySeasons.currentSeason.weeklyChampions)) {
      this.memorySeasons.currentSeason.weeklyChampions = [];
    }
    return this.memorySeasons;
  }

  async saveSeasonState(state) {
    this.memorySeasons = state;
    if (!this.useSupabase) return;
    await this.supabase
      .from('whatsapp_auth')
      .upsert({ key: 'bot::seasons', value: state }, { onConflict: 'key' });
  }

  async awardTrophy(playerJid, trophy) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    if (!clean || !trophy) return;
    const state = await this.getSeasonState();
    if (!state.trophiesByPlayer[clean]) state.trophiesByPlayer[clean] = [];
    state.trophiesByPlayer[clean].push({
      ...trophy,
      awardedAt: new Date().toISOString(),
    });
    await this.saveSeasonState(state);
  }

  async getPlayerTrophies(playerJid) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    const state = await this.getSeasonState();
    return state.trophiesByPlayer[clean] || [];
  }

  /**
   * Enregistre le champion d'un tournoi hebdomadaire parmi les 4 qualifiés de la Grande Finale Mensuelle.
   * Si ce joueur a déjà un ticket ce mois-ci, qualifie son dauphin (#2 de la semaine) pour garantir 4 finalistes distincts.
   */
  async recordSeasonWeeklyChampion({ weekKey, champion, runnerUp = null }) {
    if (!champion?.jid) return null;
    const state = await this.getSeasonState();
    const list = Array.isArray(state.currentSeason.weeklyChampions)
      ? state.currentSeason.weeklyChampions
      : [];
    if (list.some((w) => w.weekKey === weekKey)) return list;

    const existingJids = new Set(list.map((w) => w.jid));
    const cleanChampJid = String(champion.jid).replace(/:\d+@/, '@');
    const cleanRunnerJid = runnerUp?.jid ? String(runnerUp.jid).replace(/:\d+@/, '@') : null;

    let ticketHolder = {
      jid: cleanChampJid,
      name: champion.name || cleanChampJid.split('@')[0],
      totalPts: champion.totalPts || 0,
      qualifiedAs: 'champion',
    };

    if (existingJids.has(cleanChampJid) && cleanRunnerJid && !existingJids.has(cleanRunnerJid)) {
      ticketHolder = {
        jid: cleanRunnerJid,
        name: runnerUp.name || cleanRunnerJid.split('@')[0],
        totalPts: runnerUp.totalPts || 0,
        qualifiedAs: 'dauphin',
      };
    }

    const nextSlot = list.length + 1;
    if (nextSlot <= 4) {
      list.push({
        slot: nextSlot,
        weekKey,
        winnerJid: cleanChampJid,
        winnerName: champion.name || cleanChampJid.split('@')[0],
        jid: ticketHolder.jid,
        name: ticketHolder.name,
        totalPts: ticketHolder.totalPts,
        qualifiedAs: ticketHolder.qualifiedAs,
      });
      state.currentSeason.weeklyChampions = list;
      await this.saveSeasonState(state);
    }
    return list;
  }

  /**
   * Retourne les 4 finalistes (ou 2 minimum) pour la Grande Finale Mensuelle de la Saison.
   * Priorise les vainqueurs des 4 tournois hebdo, complétés au besoin par le classement de la saison.
   */
  async getMonthlyFinaleCompetitors(groupJid = null) {
    const state = await this.getSeasonState();
    const weeklyTickets = state.currentSeason.weeklyChampions || [];
    const seen = new Set();
    const competitors = [];

    for (const w of weeklyTickets) {
      if (w?.jid && !seen.has(w.jid) && competitors.length < 4) {
        seen.add(w.jid);
        competitors.push({
          jid: w.jid,
          name: w.name,
          label: `Champion Semaine ${w.slot}`,
        });
      }
    }

    if (competitors.length < 4) {
      const fallbackRows = groupJid
        ? await this.getGroupLeaderboard(groupJid, 10).catch(() => [])
        : await this.getGlobalLeaderboard(10).catch(() => []);
      for (const r of fallbackRows || []) {
        const clean = String(r.player_jid || '').replace(/:\d+@/, '@');
        const pts = r.points ?? r.total_points ?? 0;
        if (clean && pts > 0 && !seen.has(clean) && competitors.length < 4) {
          seen.add(clean);
          competitors.push({
            jid: clean,
            name: r.display_name || clean.split('@')[0],
            label: 'Repêché Classement Saison',
          });
        }
      }
    }

    return competitors;
  }

  /**
   * Couronne officiellement le Vainqueur Mensuel de la Saison (gagnant du choc des 4 Champions Hebdo).
   */
  async crownMonthlySeasonChampion({ jid, name }) {
    const clean = String(jid || '').replace(/:\d+@/, '@');
    if (!clean) return null;

    const state = await this.getSeasonState();
    const seasonName = state.currentSeason.name;
    const champObj = {
      jid: clean,
      name: name || clean.split('@')[0],
      seasonNumber: state.currentSeason.number,
      seasonName,
      crownedAt: new Date().toISOString(),
    };

    state.currentSeason.monthlyChampion = champObj;
    if (!state.trophiesByPlayer[clean]) state.trophiesByPlayer[clean] = [];
    const label = `Vainqueur Mensuel — ${seasonName}`;
    if (!state.trophiesByPlayer[clean].some((t) => t.label === label)) {
      state.trophiesByPlayer[clean].push({
        badge: '👑',
        label,
        seasonNumber: state.currentSeason.number,
        scope: 'monthly_champion',
        rank: 1,
        awardedAt: champObj.crownedAt,
      });
    }
    await this.saveSeasonState(state);

    const { prevXp, nextXp } = await this.addPlayerXp(clean, 25);
    this.notifyIfLevelUp({ groupJid: null, playerJid: clean, playerName: champObj.name, prevXp, nextXp });
    return champObj;
  }

  /**
   * Planification dédiée de la Grande Finale Mensuelle pour que 4 semaines + Finale Mensuelle
   * tiennent TOUJOURS proprement dans 1 mois (28, 29, 30 ou 31 jours), sans collision avec un 5e tournoi hebdo :
   * - Si on est le dernier jour du mois dès 19h50 et qu'il n'y a encore que 3 Champions Hebdo, clôture anticipativement
   *   la Semaine 4 en cours pour qualifier son leader comme 4e Champion (4/4) !
   * - Le jour de la Grande Finale Mensuelle : bulletin 13h00, rappel 20h15, lancement 1v1 à 20h30 (avant le reset de 00h00 le 1er) !
   */
  async checkMonthlyChampionsFinaleSchedule(now = new Date()) {
    const state = await this.getSeasonState();
    const cur = state.currentSeason;
    if (cur.monthlyChampion) return null;

    const { totalMinutes, dateKey } = getCameroonClock(now);
    const tomorrowMonthKey = getCameroonMonthKey(new Date(now.getTime() + 24 * 3600 * 1000));
    const isLastDayOfMonth = tomorrowMonthKey !== (cur.monthKey || getCameroonMonthKey(now));

    let tickets = cur.weeklyChampions || [];

    // Clôture anticipée de la Semaine 4 le dernier soir du mois (dès 19h50) si la semaine déborde sur le mois suivant
    if (isLastDayOfMonth && tickets.length < 4 && totalMinutes >= 19 * 60 + 50) {
      const wState = await this.getWeeklyTournamentState(now);
      const ranked = Object.values(wState.standings || {})
        .filter((e) => (e.totalPts || 0) > 0)
        .sort((a, b) => (b.phasePts || 0) - (a.phasePts || 0) || (b.totalPts || 0) - (a.totalPts || 0));
      if (ranked[0]) {
        tickets =
          (await this.recordSeasonWeeklyChampion({
            weekKey: `${wState.weekKey}-cloture`,
            champion: ranked[0],
            runnerUp: ranked[1] || null,
          })) || tickets;
      }
    }

    const isFinaleDay = tickets.length >= 4 || (isLastDayOfMonth && tickets.length >= 1);
    if (!isFinaleDay) return null;

    const enabledGroups = (await this.getWeeklyEnabledGroups()).filter((g) => g && g.endsWith('@g.us'));
    if (enabledGroups.length === 0) return null;

    const competitors = await this.getMonthlyFinaleCompetitors();
    if (competitors.length < 2) return null;

    const listTxt = competitors
      .map((c, idx) => `${idx + 1}. *${c.name}* _(${c.label})_`)
      .join('\n');

    // 1. Bulletin Grande Finale Mensuelle à 13h00
    if (totalMinutes >= 13 * 60 && totalMinutes < 20 * 60 && cur.monthlyFinaleDaytimeDate !== dateKey) {
      cur.monthlyFinaleDaytimeDate = dateKey;
      await this.saveSeasonState(state);
      return {
        type: 'monthly_finale_daytime',
        seasonName: cur.name,
        competitors,
        targetGroups: enabledGroups,
        announcement:
          `📣👑 *JOUR DE GRANDE FINALE MENSUELLE — ${cur.name.toUpperCase()} !*\n\n` +
          `Les *4 Tournois Hebdomadaires* ont livré leurs champions ! Ce soir à *20h30*, ils s'affrontent en *1v1* pour le titre suprême de *VAINQUEUR MENSUEL DE LA SAISON* :\n\n` +
          `${listTxt}\n\n` +
          `⏰ Rappel à *20h15* • Coup d'envoi des duels 1v1 à *20h30* ! 🔥`,
      };
    }

    // 2. Rappel à 20h15
    if (totalMinutes >= 20 * 60 + 15 && totalMinutes < 20 * 60 + 30 && cur.monthlyFinaleReminderDate !== dateKey) {
      cur.monthlyFinaleReminderDate = dateKey;
      await this.saveSeasonState(state);
      return {
        type: 'monthly_finale_reminder',
        seasonName: cur.name,
        competitors,
        targetGroups: enabledGroups,
        announcement:
          `⏰👑 *GRANDE FINALE MENSUELLE DANS 15 MINUTES (20h30) !*\n\n` +
          `Les Champions Hebdomadaires entrent dans l'arène 1v1 pour couronner le *Vainqueur Mensuel de la ${cur.name}* !\n\n` +
          `${listTxt}`,
      };
    }

    // 3. Lancement officiel des Duels 1v1 à 20h30 (fenêtre 20h30 -> 21h15)
    if (totalMinutes >= 20 * 60 + 30 && totalMinutes <= 21 * 60 + 15 && !cur.monthlyFinaleLaunched) {
      cur.monthlyFinaleLaunched = true;
      cur.monthlyFinaleDate = dateKey;
      await this.saveSeasonState(state);
      return {
        type: 'monthly_finale_launch',
        seasonName: cur.name,
        competitors,
        targetGroups: enabledGroups,
        announcement:
          `👑🔥 *GRANDE FINALE MENSUELLE DE LA ${cur.name.toUpperCase()} !*\n\n` +
          `Les vainqueurs des Tournois Hebdomadaires s'affrontent maintenant en *1v1 élimination directe* pour sacrer le *VAINQUEUR MENSUEL DE LA SAISON* !\n\n` +
          `⚔️ *Les Champions en lice :*\n${listTxt}\n\n` +
          `🏆 *À la clé :* Titre suprême de *Vainqueur Mensuel de la Saison*, Trophée *👑*, *+25 XP permanents* et avantages VIP toute la saison suivante !`,
      };
    }

    return null;
  }

  /**
   * Clôture la saison en cours, attribue les trophées au Top 3 Global + Top 3 par groupe,
   * archive le Hall of Fame, et remet les scores à zéro pour la nouvelle saison.
   */
  async startNewSeason(customName = '') {
    const state = await this.getSeasonState();
    const ended = state.currentSeason;

    // Si aucun Vainqueur Mensuel n'a encore été couronné via le duel 1v1, départage parmi les Champions Hebdo
    if (!ended.monthlyChampion && Array.isArray(ended.weeklyChampions) && ended.weeklyChampions.length > 0) {
      const counts = new Map();
      for (const w of ended.weeklyChampions) {
        const key = w.winnerJid || w.jid;
        const cur = counts.get(key) || { jid: key, name: w.winnerName || w.name, wins: 0, pts: 0 };
        cur.wins += 1;
        cur.pts += w.totalPts || 0;
        counts.set(key, cur);
      }
      const bestWeekly = [...counts.values()].sort((a, b) => b.wins - a.wins || b.pts - a.pts)[0];
      if (bestWeekly) {
        await this.crownMonthlySeasonChampion({ jid: bestWeekly.jid, name: bestWeekly.name });
      }
    }

    const globalTop3 = (await this.getGlobalLeaderboard(3)).filter((r) => r.total_points > 0);
    const globalBadges = [
      { badge: '👑', label: `Champion Global ${ended.name}` },
      { badge: '🥈', label: `Vice-Champion Global ${ended.name}` },
      { badge: '🥉', label: `3e Global ${ended.name}` },
    ];

    for (let i = 0; i < globalTop3.length; i++) {
      const r = globalTop3[i];
      const b = globalBadges[i];
      const clean = String(r.player_jid).replace(/:\d+@/, '@');
      if (!state.trophiesByPlayer[clean]) state.trophiesByPlayer[clean] = [];
      state.trophiesByPlayer[clean].push({
        badge: b.badge,
        label: b.label,
        seasonNumber: ended.number,
        scope: 'global',
        rank: i + 1,
        points: r.total_points,
        awardedAt: new Date().toISOString(),
      });
    }

    const groupJids = new Set();
    if (!this.useSupabase) {
      for (const s of this.memoryScores.values()) {
        if (s.points > 0) groupJids.add(s.group_jid);
      }
    } else {
      const { data } = await this.supabase.from('groups').select('jid');
      for (const row of data || []) groupJids.add(row.jid);
    }

    let groupAwarded = 0;
    for (const gJid of groupJids) {
      const top = (await this.getGroupLeaderboard(gJid, 3)).filter((r) => r.points > 0);
      const grpBadges = [
        { badge: '🏆', label: `#1 Groupe (${ended.name})` },
        { badge: '🥈', label: `#2 Groupe (${ended.name})` },
        { badge: '🥉', label: `#3 Groupe (${ended.name})` },
      ];
      for (let i = 0; i < top.length; i++) {
        const clean = String(top[i].player_jid).replace(/:\d+@/, '@');
        if (!state.trophiesByPlayer[clean]) state.trophiesByPlayer[clean] = [];
        state.trophiesByPlayer[clean].push({
          badge: grpBadges[i].badge,
          label: grpBadges[i].label,
          seasonNumber: ended.number,
          scope: 'group',
          rank: i + 1,
          points: top[i].points,
          awardedAt: new Date().toISOString(),
        });
        groupAwarded += 1;
      }
    }

    const archived = {
      ...ended,
      endedAt: new Date().toISOString(),
      globalTop3: globalTop3.map((r, i) => ({
        rank: i + 1,
        playerJid: r.player_jid,
        displayName: r.display_name,
        points: r.total_points,
      })),
    };

    const nextNum = (ended.number || 1) + 1;
    const monthKey = getCameroonMonthKey();
    state.history = [archived, ...(state.history || [])].slice(0, 20);
    state.currentSeason = {
      number: nextNum,
      name: (customName || '').trim() || formatMonthlySeasonName(monthKey),
      monthKey,
      startedAt: new Date().toISOString(),
      weeklyChampions: [],
      monthlyChampion: null,
      monthlyFinaleLaunched: false,
    };

    await this.saveSeasonState(state);
    await this.resetScores(null);

    return {
      endedSeason: archived,
      newSeason: state.currentSeason,
      trophiesAwarded: globalTop3.length + groupAwarded,
    };
  }

  /**
   * Vérifie si on est passé au 1er d'un nouveau mois (heure du Cameroun, Africa/Douala).
   * Si oui, clôture automatiquement la saison précédente, distribue les trophées et lance la nouvelle !
   */
  async checkAndRolloverMonthlySeason(now = new Date()) {
    const state = await this.getSeasonState();
    const currentMonthKey = getCameroonMonthKey(now);

    if (!state.currentSeason.monthKey) {
      state.currentSeason.monthKey = currentMonthKey;
      await this.saveSeasonState(state);
      return null;
    }

    if (state.currentSeason.monthKey !== currentMonthKey) {
      return this.startNewSeason(formatMonthlySeasonName(currentMonthKey));
    }
    return null;
  }

  // =========================================================================
  // RÉGLAGES PAR GROUPE (!config)
  // =========================================================================
  async loadAllGroupSettings() {
    if (this.useSupabase && !this.groupSettingsLoaded) {
      const { data, error } = await this.supabase
        .from('whatsapp_auth')
        .select('value')
        .eq('key', 'bot::group_settings')
        .maybeSingle();
      if (!error && data?.value && typeof data.value === 'object') {
        this.memoryGroupSettings = data.value;
      }
      this.groupSettingsLoaded = true;
    }
    return this.memoryGroupSettings;
  }

  async getGroupSettings(groupJid) {
    const all = await this.loadAllGroupSettings();
    const custom = all[groupJid] || {};
    return {
      disabledGames: Array.isArray(custom.disabledGames) ? custom.disabledGames : [],
      defaultDifficulty: custom.defaultDifficulty || 'normal',
      quizSeconds: Number(custom.quizSeconds) || config.quizRoundSeconds,
      riddleSeconds: Number(custom.riddleSeconds) || config.riddleRoundSeconds,
    };
  }

  async updateGroupSettings(groupJid, patch) {
    const all = await this.loadAllGroupSettings();
    const current = await this.getGroupSettings(groupJid);
    all[groupJid] = { ...current, ...patch };
    this.memoryGroupSettings = all;
    if (this.useSupabase) {
      await this.supabase
        .from('whatsapp_auth')
        .upsert({ key: 'bot::group_settings', value: all }, { onConflict: 'key' });
    }
    return all[groupJid];
  }

  async resetGroupSettings(groupJid) {
    const all = await this.loadAllGroupSettings();
    delete all[groupJid];
    this.memoryGroupSettings = all;
    if (this.useSupabase) {
      await this.supabase
        .from('whatsapp_auth')
        .upsert({ key: 'bot::group_settings', value: all }, { onConflict: 'key' });
    }
    return this.getGroupSettings(groupJid);
  }

  // =========================================================================
  // COMPÉTITION INTER-GROUPES (!tournoi groupes / !top groupes)
  // =========================================================================
  async getGroupCompetitionLeaderboard(limit = 10) {
    if (!this.useSupabase) {
      const agg = new Map();
      for (const s of this.memoryScores.values()) {
        if (s.points <= 0) continue;
        const cur = agg.get(s.group_jid) || {
          group_jid: s.group_jid,
          group_name: this.memoryGroups.get(s.group_jid)?.name || 'Groupe WhatsApp',
          total_points: 0,
          active_players: 0,
          best_streak: 0,
        };
        cur.total_points += s.points;
        cur.active_players += 1;
        cur.best_streak = Math.max(cur.best_streak, s.best_streak || 0);
        agg.set(s.group_jid, cur);
      }
      return [...agg.values()]
        .sort((a, b) => b.total_points - a.total_points)
        .slice(0, limit);
    }

    const [{ data: scores, error: err1 }, { data: groups }] = await Promise.all([
      this.supabase.from('group_scores').select('group_jid, points, best_streak'),
      this.supabase.from('groups').select('jid, name'),
    ]);
    if (err1 || !scores) return [];

    const nameByJid = new Map((groups || []).map((g) => [g.jid, g.name]));
    const agg = new Map();
    for (const s of scores) {
      if (!s.points || s.points <= 0) continue;
      const cur = agg.get(s.group_jid) || {
        group_jid: s.group_jid,
        group_name: nameByJid.get(s.group_jid) || 'Groupe WhatsApp',
        total_points: 0,
        active_players: 0,
        best_streak: 0,
      };
      cur.total_points += s.points;
      cur.active_players += 1;
      cur.best_streak = Math.max(cur.best_streak, s.best_streak || 0);
      agg.set(s.group_jid, cur);
    }
    return [...agg.values()]
      .sort((a, b) => b.total_points - a.total_points)
      .slice(0, limit);
  }

  // =========================================================================
  // JEUX FAVORIS & STATS DÉTAILLÉES PAR JOUEUR
  // =========================================================================
  async trackPlayerGameActivity(playerJid, gameType) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    if (!clean || !gameType) return;
    if (this.useSupabase && !this.playerGameStatsLoaded) {
      const { data } = await this.supabase
        .from('whatsapp_auth')
        .select('value')
        .eq('key', 'bot::player_game_stats')
        .maybeSingle();
      if (data?.value && typeof data.value === 'object') {
        this.memoryPlayerGameStats = data.value;
      }
      this.playerGameStatsLoaded = true;
    }
    if (!this.memoryPlayerGameStats[clean]) this.memoryPlayerGameStats[clean] = {};
    this.memoryPlayerGameStats[clean][gameType] =
      (this.memoryPlayerGameStats[clean][gameType] || 0) + 1;

    if (this.useSupabase) {
      this.supabase
        .from('whatsapp_auth')
        .upsert({ key: 'bot::player_game_stats', value: this.memoryPlayerGameStats }, { onConflict: 'key' })
        .then(() => {})
        .catch(() => {});
    }
  }

  async getPlayerFavoriteGame(playerJid) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    if (this.useSupabase && !this.playerGameStatsLoaded) {
      const { data } = await this.supabase
        .from('whatsapp_auth')
        .select('value')
        .eq('key', 'bot::player_game_stats')
        .maybeSingle();
      if (data?.value && typeof data.value === 'object') {
        this.memoryPlayerGameStats = data.value;
      }
      this.playerGameStatsLoaded = true;
    }
    const counts = this.memoryPlayerGameStats[clean] || {};
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const totalPlays = entries.reduce((sum, [, n]) => sum + n, 0);
    if (entries.length === 0) return { favorite: null, count: 0, totalPlays: 0, breakdown: [] };
    return {
      favorite: entries[0][0],
      count: entries[0][1],
      totalPlays,
      breakdown: entries.slice(0, 3),
    };
  }

  // =========================================================================
  // TOURNOI HEBDOMADAIRE 100 % AUTONOME (LUNDI -> DIMANCHE, MULTI-JEUX)
  // =========================================================================
  async getWeeklyTournamentState(now = new Date()) {
    if (this.useSupabase && !this.weeklyTournamentLoaded) {
      const { data, error } = await this.supabase
        .from('whatsapp_auth')
        .select('value')
        .eq('key', 'bot::weekly_tournament')
        .maybeSingle();
      if (!error && data?.value && typeof data.value === 'object') {
        this.memoryWeeklyTournament = data.value;
      }
      this.weeklyTournamentLoaded = true;
    }
    if (!this.memoryWeeklyTournament?.weekKey) {
      this.memoryWeeklyTournament = createEmptyWeeklyState(now);
    }
    return this.memoryWeeklyTournament;
  }

  async saveWeeklyTournamentState(state) {
    this.memoryWeeklyTournament = state;
    if (!this.useSupabase) return;
    await this.supabase
      .from('whatsapp_auth')
      .upsert({ key: 'bot::weekly_tournament', value: state }, { onConflict: 'key' });
  }

  async getWeeklyEnabledGroups() {
    if (this.useSupabase && !this.weeklyEnabledGroupsLoaded) {
      const { data, error } = await this.supabase
        .from('whatsapp_auth')
        .select('value')
        .eq('key', 'bot::weekly_tournament_groups')
        .maybeSingle();
      if (!error && Array.isArray(data?.value)) {
        this.memoryWeeklyEnabledGroups = data.value;
      }
      this.weeklyEnabledGroupsLoaded = true;
    }
    return [...this.memoryWeeklyEnabledGroups];
  }

  async setWeeklyGroupEnabled(groupJid, enabled) {
    const list = await this.getWeeklyEnabledGroups();
    const set = new Set(list);
    if (enabled) set.add(groupJid);
    else set.delete(groupJid);
    this.memoryWeeklyEnabledGroups = [...set];
    if (this.useSupabase) {
      await this.supabase
        .from('whatsapp_auth')
        .upsert(
          { key: 'bot::weekly_tournament_groups', value: this.memoryWeeklyEnabledGroups },
          { onConflict: 'key' }
        );
    }
    return this.memoryWeeklyEnabledGroups;
  }

  async registerWeeklyPlayer({ groupJid, playerJid, playerName, now = new Date() }) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    if (!clean) return { status: 'invalid' };

    const state = await this.getWeeklyTournamentState(now);
    if (!state.registeredPlayers || typeof state.registeredPlayers !== 'object') {
      state.registeredPlayers = {};
    }

    if (state.registeredPlayers[clean]) {
      state.registeredPlayers[clean].name = playerName || state.registeredPlayers[clean].name;
      if (groupJid && groupJid.endsWith('@g.us')) {
        state.registeredPlayers[clean].groupJid = groupJid;
      }
      await this.saveWeeklyTournamentState(state);
      return {
        status: 'already_registered',
        totalRegistered: Object.keys(state.registeredPlayers).length,
        state,
      };
    }

    const totalInGroup = Object.values(state.registeredPlayers).filter(
      (p) => !groupJid || p.groupJid === groupJid
    ).length;
    if (state.phase !== 'qualifications' && (state.qualifiedJids?.length || 0) >= 2 && totalInGroup >= 2) {
      return {
        status: 'closed',
        phase: state.phase,
        totalRegistered: Object.keys(state.registeredPlayers).length,
        state,
      };
    }

    const safeName = playerName || clean.split('@')[0];
    state.registeredPlayers[clean] = {
      jid: clean,
      name: safeName,
      groupJid: groupJid || null,
      registeredAt: now.toISOString(),
    };
    if (!state.standings[clean]) {
      state.standings[clean] = {
        jid: clean,
        name: safeName,
        qualifPts: 0,
        phasePts: 0,
        totalPts: 0,
        gamesPlayed: 0,
      };
    }
    if (groupJid && groupJid.endsWith('@g.us') && !state.activeGroups.includes(groupJid)) {
      state.activeGroups = [...state.activeGroups, groupJid].slice(-25);
    }

    await this.saveWeeklyTournamentState(state);
    return {
      status: 'registered',
      totalRegistered: Object.keys(state.registeredPlayers).length,
      state,
    };
  }

  async unregisterWeeklyPlayer({ playerJid, now = new Date() }) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    const state = await this.getWeeklyTournamentState(now);
    if (!state.registeredPlayers?.[clean]) {
      return { status: 'not_registered', state };
    }
    delete state.registeredPlayers[clean];
    state.qualifiedJids = (state.qualifiedJids || []).filter((j) => j !== clean);
    await this.saveWeeklyTournamentState(state);
    return {
      status: 'unregistered',
      totalRegistered: Object.keys(state.registeredPlayers).length,
      state,
    };
  }

  async getWeeklyDuelCompetitors(groupJid, now = new Date()) {
    const state = await this.getWeeklyTournamentState(now);
    const registered = Object.values(state.registeredPlayers || {}).filter(
      (p) => !groupJid || !p.groupJid || p.groupJid === groupJid
    );
    if (registered.length === 0) return [];

    const byPtsDesc = (a, b) => {
      const sa = state.standings?.[a.jid]?.totalPts || 0;
      const sb = state.standings?.[b.jid]?.totalPts || 0;
      return sb - sa;
    };

    if (state.phase !== 'qualifications' && (state.qualifiedJids?.length || 0) >= 2) {
      const qSet = new Set(state.qualifiedJids);
      const qualifiedInGroup = registered.filter((p) => qSet.has(p.jid)).sort(byPtsDesc);
      if (qualifiedInGroup.length >= 2) {
        return qualifiedInGroup.map((p) => ({ jid: p.jid, name: p.name }));
      }
    }

    return registered.sort(byPtsDesc).map((p) => ({ jid: p.jid, name: p.name }));
  }

  async recordWeeklyTournamentPoints({
    groupJid,
    playerJid,
    playerName,
    gameType,
    points = 1,
    now = new Date(),
  }) {
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    if (!clean || !points || points <= 0) return null;

    const state = await this.getWeeklyTournamentState(now);
    // Seuls les joueurs inscrits (!hebdo moi / !tournois moi) marquent des points au Tournoi Hebdomadaire
    if (!state.registeredPlayers?.[clean]) return null;

    const { dayOfWeek } = getCameroonWeekInfo(now);
    const bonusInfo = DAILY_BONUS_GAMES[dayOfWeek] || DAILY_BONUS_GAMES[1];
    const multiplier = bonusInfo.games.includes(gameType) ? 2 : 1;
    const earned = points * multiplier;

    if (groupJid && groupJid.endsWith('@g.us') && !state.activeGroups.includes(groupJid)) {
      state.activeGroups = [...state.activeGroups, groupJid].slice(-25);
    }

    const entry = state.standings[clean] || {
      jid: clean,
      name: playerName || clean.split('@')[0],
      qualifPts: 0,
      phasePts: 0,
      totalPts: 0,
      gamesPlayed: 0,
    };
    entry.name = playerName || entry.name;
    entry.gamesPlayed += 1;

    if (state.phase === 'qualifications') {
      entry.qualifPts += earned;
      entry.totalPts += earned;
    } else if (state.qualifiedJids.includes(clean)) {
      entry.phasePts += earned;
      entry.totalPts += earned;
    }

    state.standings[clean] = entry;
    await this.saveWeeklyTournamentState(state);
    return entry;
  }

  /**
   * Fait avancer automatiquement le tournoi hebdomadaire selon le jour/semaine (heure du Cameroun) :
   * - Passage de phase (Qualifications -> Quarts -> Demi-finales -> Finale)
   * - Clôture de la semaine (Lundi 00h00) : couronnement + trophée permanent + nouvelle semaine !
   * Retourne { announcement, targetGroups } si un événement vient de se produire, sinon null.
   */
  async advanceWeeklyTournamentIfNeeded(now = new Date()) {
    const state = await this.getWeeklyTournamentState(now);
    const { weekKey, dayOfWeek } = getCameroonWeekInfo(now);
    const expectedPhase = getPhaseForDay(dayOfWeek);
    const targetGroups = [...(state.activeGroups || [])];

    // 1. Nouvelle semaine -> clôture & couronnement du Champion de la semaine terminée !
    if (state.weekKey !== weekKey) {
      const entries = Object.values(state.standings || {});
      const qSet = new Set(state.qualifiedJids || []);
      const finalists =
        qSet.size > 0
          ? entries.filter((e) => qSet.has(e.jid))
          : entries;
      const ranked = finalists.sort(
        (a, b) => (b.phasePts || 0) - (a.phasePts || 0) || (b.totalPts || 0) - (a.totalPts || 0)
      );
      const champion = ranked[0] || null;
      const runnerUp = ranked[1] || null;
      const endedWeekKey = state.weekKey;
      let seasonTickets = [];

      if (champion && champion.totalPts > 0) {
        await this.awardTrophy(champion.jid, {
          badge: '🏆',
          label: `Champion Hebdo (${endedWeekKey})`,
          scope: 'weekly',
          rank: 1,
          points: champion.totalPts,
        });
        seasonTickets =
          (await this.recordSeasonWeeklyChampion({
            weekKey: endedWeekKey,
            champion,
            runnerUp: runnerUp && runnerUp.totalPts > 0 ? runnerUp : null,
          })) || [];
      }

      const nextState = createEmptyWeeklyState(now);
      nextState.history = [
        {
          weekKey: endedWeekKey,
          champion: champion
            ? { jid: champion.jid, name: champion.name, totalPts: champion.totalPts }
            : null,
          endedAt: now.toISOString(),
        },
        ...(state.history || []),
      ].slice(0, 15);

      await this.saveWeeklyTournamentState(nextState);

      const ticketLine =
        champion && seasonTickets.length > 0
          ? `\n🎟️ *Qualification Finale Mensuelle (${seasonTickets.length}/4) :* les 4 Champions Hebdo s'affronteront en 1v1 pour sacrer le *Vainqueur Mensuel de la Saison* !`
          : '';

      const announcement = champion
        ? `🏆🎉 *FIN DU TOURNOI HEBDOMADAIRE (${endedWeekKey}) !*\n\n` +
          `👑 *GRAND CHAMPION DE LA SEMAINE :* *${champion.name}* (*${champion.totalPts} pts*) !\n` +
          `🎖️ Il/elle remporte le trophée permanent *🏆 Champion Hebdo (${endedWeekKey})* !${ticketLine}\n\n` +
          `🚀 *Nouvelle semaine (${weekKey}) lancée automatiquement !* Les *Qualifications* (Lundi → Jeudi) sont ouvertes — tape \`!hebdo moi\` pour t'inscrire !`
        : `🚀 *NOUVEAU TOURNOI HEBDOMADAIRE (${weekKey}) LANCÉ !*\nLes *Qualifications* (Lundi → Jeudi) sont ouvertes — tape \`!hebdo moi\` pour t'inscrire !`;

      return { type: 'new_week', champion, announcement, targetGroups };
    }

    // 2. Changement de phase dans la même semaine (Qualifications -> Quarts -> Demis -> Finale)
    const PHASE_ORDER = ['qualifications', 'quarts', 'demis', 'finale'];
    const curIdx = PHASE_ORDER.indexOf(state.phase);
    const expIdx = PHASE_ORDER.indexOf(expectedPhase);

    if (expIdx > curIdx) {
      const entries = Object.values(state.standings || {});
      const prevPool =
        state.phase === 'qualifications'
          ? entries
          : entries.filter((e) => state.qualifiedJids.includes(e.jid));

      const sorted = prevPool.sort((a, b) =>
        state.phase === 'qualifications'
          ? (b.qualifPts || 0) - (a.qualifPts || 0) || (b.totalPts || 0) - (a.totalPts || 0)
          : (b.phasePts || 0) - (a.phasePts || 0) || (b.totalPts || 0) - (a.totalPts || 0)
      );

      const cutSize = expectedPhase === 'quarts' ? 8 : expectedPhase === 'demis' ? 4 : 2;
      const qualified = sorted.slice(0, Math.min(cutSize, sorted.length));
      state.qualifiedJids = qualified.map((p) => p.jid);
      state.phase = expectedPhase;
      for (const p of Object.values(state.standings)) {
        p.phasePts = 0; // Remet à 0 les points de la nouvelle phase
      }

      await this.saveWeeklyTournamentState(state);

      const labels = {
        quarts: '⚔️ QUARTS DE FINALE (Vendredi)',
        demis: '🔥 DEMI-FINALES (Samedi)',
        finale: '🏆 GRANDE FINALE (Dimanche)',
      };
      const namesList =
        qualified.length > 0
          ? qualified.map((p, i) => `${i + 1}. *${p.name}*`).join('\n')
          : '_Aucun qualifié encore_';

      const announcement =
        `🏟️ *TOURNOI HEBDO (${state.weekKey}) — PASSAGE EN ${labels[expectedPhase]} !*\n\n` +
        `✅ *Qualifiés (${qualified.length}) :*\n${namesList}\n\n` +
        `👉 Jouez aux jeux du groupe aujourd'hui pour avancer ! Tape \`!hebdo\` pour voir le classement.`;

      return { type: 'phase_change', phase: expectedPhase, qualified, announcement, targetGroups };
    }

    return null;
  }

  /**
   * Vérifie s'il est l'heure du rappel (20h15) ou du lancement automatique de l'épreuve du jour (20h30, heure du Cameroun).
   * Retourne { type: 'reminder' | 'launch', announcement, autoGame, autoArgs, targetGroups } ou null.
   */
  async checkDailyTournamentSchedule(now = new Date()) {
    const state = await this.getWeeklyTournamentState(now);
    const { dateKey, totalMinutes } = getCameroonClock(now);
    const { dayOfWeek } = getCameroonWeekInfo(now);
    const bonus = DAILY_BONUS_GAMES[dayOfWeek] || DAILY_BONUS_GAMES[1];

    // Si les 4 Champions Hebdo du mois sont déjà réunis (phase de Grande Finale Mensuelle en fin de mois),
    // on coupe le 5e tournoi hebdo parasite pour laisser toute la scène à la Grande Finale Mensuelle !
    const seasonState = await this.getSeasonState().catch(() => null);
    const seasonCur = seasonState?.currentSeason;
    const tomorrowMonthKey = getCameroonMonthKey(new Date(now.getTime() + 24 * 3600 * 1000));
    const isLastDayOfMonth =
      seasonCur && tomorrowMonthKey !== (seasonCur.monthKey || getCameroonMonthKey(now));
    if (
      seasonCur &&
      !seasonCur.monthlyChampion &&
      ((seasonCur.weeklyChampions?.length || 0) >= 4 ||
        (isLastDayOfMonth && (seasonCur.weeklyChampions?.length || 0) >= 1))
    ) {
      return null;
    }

    // Uniquement les groupes explicitement activés par l'admin via !tournois on
    const enabledGroups = await this.getWeeklyEnabledGroups();
    const targetGroups = enabledGroups.filter((g) => g && g.endsWith('@g.us'));
    if (targetGroups.length === 0) return null;

    // 1. Bulletin d'information en journée dès 13h00 (rattrapage auto jusqu'à 20h00 si non envoyé aujourd'hui)
    const DAYTIME_START = 13 * 60;
    const DAYTIME_END = 20 * 60;
    const REMINDER_START = 20 * 60 + 15;
    const LAUNCH_START = 20 * 60 + 30;
    const LAUNCH_END = 20 * 60 + 55;

    if (
      totalMinutes >= DAYTIME_START &&
      totalMinutes < DAYTIME_END &&
      state.lastDaytimeDate !== dateKey
    ) {
      state.lastDaytimeDate = dateKey;
      await this.saveWeeklyTournamentState(state);

      const phaseInfo = {
        qualifications: '🟢 *Qualifications (Lundi → Jeudi)* — Le Top 8 passe en Quarts Vendredi !',
        quarts: '⚔️ *Quarts de Finale (Vendredi)* — Le Top 4 file en Demi-finales demain !',
        demis: '🔥 *Demi-finales (Samedi)* — Le Top 2 s’affronte en Grande Finale demain !',
        finale: '🏆 *GRANDE FINALE (Dimanche)* — Dernier soir pour sacrer le Grand Champion !',
      };

      const registeredCount = Object.keys(state.registeredPlayers || {}).length;
      const top3 = Object.values(state.standings || {})
        .filter((p) => state.registeredPlayers?.[p.jid])
        .sort((a, b) => (b.totalPts || 0) - (a.totalPts || 0))
        .slice(0, 3);
      const leaderBlock =
        top3.length > 0
          ? `\n📊 *En tête actuellement :*\n` +
            top3.map((p, i) => `${['🥇', '🥈', '🥉'][i]} *${p.name}* (${p.totalPts} pts)`).join('\n') +
            `\n`
          : '';

      return {
        type: 'daytime',
        targetGroups,
        announcement:
          `📣🏟️ *POINT TOURNOI HEBDOMADAIRE (${state.weekKey})*\n\n` +
          `📍 *Phase actuelle :* ${phaseInfo[state.phase] || state.phase}\n` +
          `📝 *Inscrits :* *${registeredCount} joueur(s)* — tape \`!hebdo moi\` (ou \`!tournois moi\`) pour t'inscrire et participer aux *duels 1v1* !\n` +
          `🗓️ *Déroulement :* Lun–Jeu Qualifs (Top 8) → Ven Quarts 1v1 (Top 4) → Sam Demis 1v1 (Top 2) → Dim Finale 1v1 !\n` +
          `✨ *Épreuve officielle ce soir (${bonus.day}) :* ${bonus.label}\n` +
          `⏰ *Rendez-vous :* rappel à *20h15*, lancement automatique à *20h30* !\n` +
          `${leaderBlock}\n` +
          `${WEEKLY_CHAMPION_PERKS_TEXT}\n\n` +
          `👉 _Tape \`!hebdo moi\` pour t'inscrire ou \`!hebdo\` pour le classement ! 🔥_`,
      };
    }

    // 2. Rappel automatique à 20h15 (fenêtre 20h15 -> 20h28)

    if (
      totalMinutes >= REMINDER_START &&
      totalMinutes < LAUNCH_START &&
      state.lastReminderDate !== dateKey
    ) {
      state.lastReminderDate = dateKey;
      await this.saveWeeklyTournamentState(state);
      const registeredCount = Object.keys(state.registeredPlayers || {}).length;
      return {
        type: 'reminder',
        targetGroups,
        announcement:
          `⏰ *RAPPEL TOURNOI HEBDOMADAIRE (${state.weekKey}) — DANS 15 MINUTES !*\n\n` +
          `🏟️ Rendez-vous à *20h30* pile : je lance automatiquement l'épreuve officielle du soir !\n` +
          `✨ *Épreuve de ce ${bonus.day} :* ${bonus.label}\n` +
          `📝 *Inscrits :* *${registeredCount} joueur(s)* — pas encore inscrit(e) ? Tape \`!hebdo moi\` maintenant pour entrer dans les *duels 1v1* ! 🔥`,
      };
    }

    // 3. Lancement automatique de l'épreuve du jour à 20h30 (fenêtre 20h30 -> 20h55)
    if (
      totalMinutes >= LAUNCH_START &&
      totalMinutes <= LAUNCH_END &&
      state.lastLaunchedDate !== dateKey
    ) {
      state.lastLaunchedDate = dateKey;
      await this.saveWeeklyTournamentState(state);
      const isKnockoutDay = state.phase !== 'qualifications';
      const phaseLabels = {
        quarts: 'Quarts de Finale 1v1',
        demis: 'Demi-finales 1v1',
        finale: 'Grande Finale 1v1',
      };
      return {
        type: 'launch',
        targetGroups,
        autoGame: bonus.autoGame,
        autoArgs: bonus.autoArgs,
        prefer1v1Duels: isKnockoutDay,
        phaseLabel: phaseLabels[state.phase] || '',
        announcement: isKnockoutDay
          ? `🚨⚔️ *DUELS 1v1 — ${phaseLabels[state.phase]?.toUpperCase() || 'TOURNOI HEBDO'} (${state.weekKey}) !*\n\n` +
            `🎯 Les joueurs inscrits s'affrontent maintenant en *1v1 à élimination directe* pour départager le gagnant !\n` +
            `🔥 Que le meilleur gagne !`
          : `🚨🏟️ *C'EST L'HEURE DU TOURNOI HEBDOMADAIRE (${state.weekKey}) !*\n\n` +
            `✨ *Épreuve officielle de ce ${bonus.day} :* ${bonus.label}\n` +
            `📝 Pas encore inscrit(e) ? Tape \`!hebdo moi\` pour que tes points comptent et entrer dans les *duels 1v1* !\n` +
            `🔥 Je lance la partie maintenant — tapez *\`prêt\`* dès que vous êtes là !`,
      };
    }

    return null;
  }

  /**
   * Calcule le statut VIP d'un joueur (Top 3 Groupe + Top 3 Global + titre personnalisé).
   */
  async getPlayerVipStatus(groupJid, playerJid) {
    const cacheKey = `${groupJid}::${playerJid}`;
    if (this.useSupabase) {
      const cached = this.vipCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < 45_000) {
        return cached.value;
      }
    }

    const [groupTop, globalTop, playerProfile, playerXp, weeklyState, seasonState] = await Promise.all([
      this.getGroupLeaderboard(groupJid, 3),
      this.getGlobalLeaderboard(3),
      this.getPlayerProfile(groupJid, playerJid).catch(() => null),
      this.getPlayerXp(playerJid),
      this.getWeeklyTournamentState().catch(() => null),
      this.getSeasonState().catch(() => null),
    ]);

    const league = computePlayerLevel(playerXp);
    const lb = league.leagueBonuses;

    const groupIdx = groupTop.findIndex((r) => r.player_jid === playerJid && r.points > 0);
    const globalIdx = globalTop.findIndex((r) => r.player_jid === playerJid && r.total_points > 0);

    const groupRank = groupIdx >= 0 ? groupIdx + 1 : null;
    const globalRank = globalIdx >= 0 ? globalIdx + 1 : null;
    const isGroupTop3 = groupRank !== null;
    const isGlobalTop3 = globalRank !== null;
    const isGlobalFirst = globalRank === 1 || lb.hasReturnImmunity;

    let customTitle = null;
    if (!this.useSupabase) {
      customTitle = this.memoryPlayers.get(playerJid)?.custom_title || null;
    } else if (playerProfile && 'custom_title' in playerProfile) {
      customTitle = playerProfile.custom_title || null;
    } else {
      const { data } = await this.supabase
        .from('players')
        .select('custom_title')
        .eq('jid', playerJid)
        .maybeSingle();
      customTitle = data?.custom_title || null;
    }
    const cleanPlayer = String(playerJid || '').replace(/:\d+@/, '@');
    const isWeeklyChampion = Boolean(
      weeklyState?.history?.[0]?.champion?.jid &&
        String(weeklyState.history[0].champion.jid).replace(/:\d+@/, '@') === cleanPlayer
    );
    const reigningMonthlyJid =
      seasonState?.currentSeason?.monthlyChampion?.jid ||
      seasonState?.history?.[0]?.monthlyChampion?.jid ||
      null;
    const isMonthlyChampion = Boolean(
      reigningMonthlyJid && String(reigningMonthlyJid).replace(/:\d+@/, '@') === cleanPlayer
    );
    const canCustomTitle =
      isGroupTop3 || isGlobalTop3 || isWeeklyChampion || isMonthlyChampion || lb.canCustomTitle;

    const groupBadges = { 1: '👑 Roi/Reine du Groupe', 2: '⚔️ Vice-Champion', 3: '🔥 Élite du Groupe' };
    const globalBadges = { 1: '🌟 #1 Global', 2: '💎 #2 Global', 3: '🔥 #3 Global' };

    const badges = [];
    if (isMonthlyChampion) badges.push('👑 Vainqueur Mensuel de la Saison');
    if (isWeeklyChampion) badges.push('🏟️ Champion de la Semaine');
    if (globalRank) badges.push(globalBadges[globalRank]);
    if (groupRank) badges.push(groupBadges[groupRank]);
    if (league.tierIdx >= 1) badges.push(league.title);
    if (customTitle && canCustomTitle) badges.push(`✨ ${customTitle}`);

    // Avantages cumulés : Rang Top 3 + Vainqueur Mensuel + Champion Hebdo + Ligue du joueur :
    const maxQuizSecondChances =
      (groupRank === 1 ? 2 : groupRank === 2 ? 1 : 0) +
      (isMonthlyChampion ? 2 : 0) +
      (isWeeklyChampion ? 1 : 0) +
      lb.bonusSecondChances;
    const hasHintProtection =
      globalRank === 1 || globalRank === 2 || isWeeklyChampion || isMonthlyChampion || lb.hasHintProtection;
    const maxJokers =
      1 +
      (groupRank === 1 ? 1 : 0) +
      (globalRank === 1 ? 1 : 0) +
      (isMonthlyChampion ? 1 : 0) +
      (isWeeklyChampion ? 1 : 0) +
      lb.bonusJokers;

    const result = {
      groupRank,
      globalRank,
      isGroupTop3: isGroupTop3 || isWeeklyChampion || isMonthlyChampion,
      isGlobalTop3,
      isGlobalFirst: isGlobalFirst || isMonthlyChampion,
      isWeeklyChampion,
      isMonthlyChampion,
      canCustomTitle,
      league,
      customTitle,
      badges,
      badgesText: badges.join(' • '),
      maxQuizSecondChances,
      hasHintProtection,
      maxJokers,
    };
    if (this.useSupabase) {
      this.vipCache.set(cacheKey, { value: result, ts: Date.now() });
    }
    return result;
  }

  async setPlayerCustomTitle(playerJid, playerName, title) {
    const cleanTitle = title ? title.trim().slice(0, 28) : null;
    if (!this.useSupabase) {
      const existing = this.memoryPlayers.get(playerJid) || {
        jid: playerJid,
        display_name: playerName || playerJid.split('@')[0],
      };
      existing.custom_title = cleanTitle;
      this.memoryPlayers.set(playerJid, existing);
      return true;
    }

    const { error } = await this.supabase
      .from('players')
      .upsert(
        {
          jid: playerJid,
          display_name: playerName || playerJid.split('@')[0],
          custom_title: cleanTitle,
        },
        { onConflict: 'jid' }
      );

    if (error) {
      console.error('Erreur Supabase (setPlayerCustomTitle):', error.message);
      return false;
    }
    this.invalidateScoreCaches(null, playerJid);
    return true;
  }

  /**
   * Sauvegarde un sticker WhatsApp (.webp Buffer) dans Supabase (`bot_stickers`).
   */
  async saveSticker({ category = 'general', buffer, addedBy = '' }) {
    const allowed = new Set([
      'bravo', 'ndem', 'rire', 'hot', 'amour', 'yuri', 'general',
      'choc', 'colere', 'triste', 'suspect', 'jaloux', 'baddie', 'malice', 'fatigue',
    ]);
    const safeCat = allowed.has(category) ? category : 'general';
    const webpBase64 = Buffer.from(buffer).toString('base64');

    if (!this.useSupabase) {
      if (!this.memoryStickers) this.memoryStickers = [];
      this.memoryStickers.push({ id: this.memoryStickers.length + 1, category: safeCat, webp_base64: webpBase64 });
      return { ok: true, category: safeCat };
    }

    const { error } = await this.supabase
      .from('bot_stickers')
      .insert({ category: safeCat, webp_base64: webpBase64, added_by: addedBy || null });

    if (error) {
      console.error('Erreur Supabase (saveSticker):', error.message);
      return { ok: false, error: error.message };
    }
    // Met immédiatement à jour le cache mémoire des stickers sans re-télécharger la table
    if (this.stickerCache.byCategory) {
      const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
      if (!this.stickerCache.byCategory.has(safeCat)) {
        this.stickerCache.byCategory.set(safeCat, []);
      }
      this.stickerCache.byCategory.get(safeCat).push(buf);
      this.stickerCache.all.push(buf);
    }
    return { ok: true, category: safeCat };
  }

  async loadStickerCache() {
    if (!this.useSupabase) return null;
    const now = Date.now();
    if (this.stickerCache.byCategory && now - this.stickerCache.fetchedAt < 30 * 60 * 1000) {
      return this.stickerCache;
    }
    if (this.stickerCache.loading) return this.stickerCache.loading;

    this.stickerCache.loading = (async () => {
      try {
        const { data, error } = await this.supabase
          .from('bot_stickers')
          .select('category, webp_base64');
        if (error || !Array.isArray(data)) return this.stickerCache;
        const byCat = new Map();
        const all = [];
        for (const row of data) {
          if (!row?.webp_base64) continue;
          const buf = Buffer.from(row.webp_base64, 'base64');
          const cat = row.category || 'general';
          if (!byCat.has(cat)) byCat.set(cat, []);
          byCat.get(cat).push(buf);
          all.push(buf);
        }
        this.stickerCache.byCategory = byCat;
        this.stickerCache.all = all;
        this.stickerCache.fetchedAt = Date.now();
        return this.stickerCache;
      } finally {
        this.stickerCache.loading = null;
      }
    })();
    return this.stickerCache.loading;
  }

  /**
   * Récupère un sticker aléatoire d'une catégorie donnée en < 1ms via le cache mémoire.
   */
  async getRandomSticker(category = null) {
    if (!this.useSupabase) {
      const list = (this.memoryStickers || []).filter((s) => !category || s.category === category);
      if (list.length === 0) return null;
      const chosen = list[Math.floor(Math.random() * list.length)];
      return Buffer.from(chosen.webp_base64, 'base64');
    }

    const cache = await this.loadStickerCache();
    const list = category ? cache?.byCategory?.get(category) : cache?.all;
    if (!Array.isArray(list) || list.length === 0) return null;
    return list[Math.floor(Math.random() * list.length)];
  }

  /**
   * Compte les stickers sauvegardés par catégorie.
   */
  async getStickerCounts() {
    if (!this.useSupabase) {
      const counts = {};
      for (const s of this.memoryStickers || []) {
        counts[s.category] = (counts[s.category] || 0) + 1;
      }
      return counts;
    }

    const { data, error } = await this.supabase.from('bot_stickers').select('category');
    if (error || !Array.isArray(data)) return {};
    const counts = {};
    for (const row of data) {
      counts[row.category] = (counts[row.category] || 0) + 1;
    }
    return counts;
  }
}

export const scoreRepository = new ScoreRepository();
