import { config } from '../config.js';
import { QUIZ_CATEGORIES } from '../data/quiz.js';
import { getDailyChallenge, resolveDailyChallenge } from '../data/dailyChallenge.js';
import { fetchQuizQuestions } from '../data/triviaApi.js';
import { yuriBrain } from '../ai/yuriBrain.js';
import { RIDDLES } from '../data/riddles.js';
import { PENDU_WORDS } from '../data/penduWords.js';
import { ANAGRAM_WORDS } from '../data/anagramWords.js';
import {
  KMK_CELEBRITIES,
  KMK_FEMALE_CELEBRITIES,
  KMK_MALE_CELEBRITIES,
  MOST_LIKELY_TO,
  NEVER_HAVE_I_EVER,
  WOULD_YOU_RATHER,
} from '../data/partyGames.js';
import { formatRulesMessage } from '../data/rules.js';
import { scoreRepository } from '../db/repository.js';
import { isAnswerMatch, normalizeText, shuffle } from '../utils/normalize.js';
import { WerewolfController, getAlivePlayers } from './werewolfGame.js';
import { InfiltreController, getAliveInfiltrePlayers } from './infiltreGame.js';
import { SpicyGamesController } from './spicyGames.js';
import { FLAG_PROMPTS } from '../data/spicyGames.js';
import { TournamentController } from './tournamentGame.js';
import { NewGamesController } from './newGames.js';
import { ExtraTenGamesController } from './extraTenGames.js';

const READY_KEYWORDS = new Set([
  'pret',
  'prete',
  'prets',
  'pretes',
  'on est pret',
  'on est prets',
  'je suis pret',
  'je suis prete',
  'go',
  'ready',
  'ok',
  'oui',
  'c est bon',
  'c est parti',
  'on y va',
  'vas y',
  'lance',
  'lancer',
  'commencer',
  'demarrer',
  'start',
]);
const JOIN_KEYWORDS = new Set([
  'moi',
  'moi aussi',
  'moi je joue',
  'je joue',
  'je veux jouer',
  'je suis la',
  'present',
  'presente',
  'in',
  'rejoindre',
  'participe',
  'je participe',
]);
const VOA_NEXT_KEYWORDS = new Set(['suivant', 'fait', 'next', 'ok', 'valide', 'validee', 'termine', 'done', 'tour suivant']);
const VOA_VALIDATE_KEYWORDS = new Set([
  'valide',
  'validee',
  'valider',
  'valid',
  'je valide',
  'c est valide',
  'ok valide',
  'ok c est valide',
  'ok c est bon',
  'bien joue',
  'confirme',
  'je confirme',
  'approuve',
  'gg',
]);
const VOA_REFUSE_KEYWORDS = new Set([
  'refus',
  'refuse',
  'je refuse',
  'passe',
  'je passe',
  'passer',
  'abandon',
  'abandonne',
  'j abandonne',
  'je passe',
  'passe',
  'poule mouillee',
]);
const LOBBY_GAME_TYPES = new Set([
  'voa',
  'jenaijamais',
  'quiest',
  'kmk',
  'loupgarou',
  'infiltre',
  'cadavre',
  'motsinterdits',
  '2verites',
  'confession',
  'bouteille',
  'compatibilite',
  'chrono',
  'tournoi',
  'qpc',
  'bluff',
  'proces',
  'thermo',
  'match',
  'chaine',
  'bombe',
  'des',
]);
const HOT_GENDER_GAMES = new Set([
  'voa',
  'bouteille',
  'jenaijamais',
  'quiest',
  'kmk',
  'confession',
  'compatibilite',
  'chrono',
]);

function parseGenderWord(word) {
  const w = normalizeText(word || '');
  if (['h', 'm', 'homme', 'garcon', 'mec', 'gars', 'masculin', 'boy', 'male'].includes(w)) return 'H';
  if (['f', 'femme', 'fille', 'feminin', 'girl', 'meuf', 'femelle'].includes(w)) return 'F';
  return null;
}

function parseJoinWithGender(norm) {
  if (JOIN_KEYWORDS.has(norm)) return { isJoin: true, gender: null };
  const parts = norm.split(' ').filter(Boolean);
  if (parts.length >= 2) {
    const maybeGender = parseGenderWord(parts[parts.length - 1]);
    if (maybeGender) {
      const prefix = parts.slice(0, -1).join(' ');
      if (JOIN_KEYWORDS.has(prefix)) {
        return { isJoin: true, gender: maybeGender };
      }
    }
  }
  return { isJoin: false, gender: null };
}

function genderBadge(gender) {
  if (gender === 'H') return ' ♂️';
  if (gender === 'F') return ' ♀️';
  return ' ❓';
}

/**
 * Remplace automatiquement les formules génériques ("un membre du sexe opposé du groupe", etc.)
 * par la vraie @mention d'un joueur du sexe opposé inscrit (ou "une fille" / "un mec" si même sexe).
 */
export function personalizeVoaPrompt(rawPrompt, currentPlayer, participants = []) {
  let text = String(rawPrompt || '');
  const extraMentions = [];
  const oppGender = currentPlayer?.gender === 'H' ? 'F' : currentPlayer?.gender === 'F' ? 'H' : null;
  const oppCandidates = oppGender
    ? shuffle(participants.filter((p) => p.jid !== currentPlayer.jid && p.gender === oppGender))
    : [];
  const pickedOpp = oppCandidates[0] || null;
  const targetLabel = pickedOpp
    ? mentionTag(pickedOpp.jid)
    : oppGender === 'F'
      ? 'une fille du groupe'
      : oppGender === 'H'
        ? 'un mec du groupe'
        : 'un membre du groupe';

  const pluralLabel =
    oppGender === 'F' ? 'les filles' : oppGender === 'H' ? 'les mecs' : 'les autres membres';

  const before = text;

  // Pluriel : "les membres du sexe opposé (du groupe)" / "chez le sexe opposé"
  text = text.replace(
    /\b(?:tous\s+)?les\s+membres\s+du\s+sexe\s+oppos[eé](?:\s+(?:de\s+ce|du)\s+groupe)?\b/gi,
    pluralLabel
  );
  text = text.replace(
    /\bchez\s+le\s+sexe\s+oppos[eé]\b/gi,
    oppGender === 'F' ? 'chez les filles' : oppGender === 'H' ? 'chez les mecs' : 'chez l’autre'
  );

  // Singulier : "un/une/le membre/personne/joueur/quelqu'un du sexe opposé (du groupe)"
  const singularRegex =
    /\b(?:un|une|le|la|d['’]un|d['’]une|à\s+un|à\s+une|avec\s+un|avec\s+une|pour\s+un|pour\s+une)\s+(?:membre|personne|joueur|joueuse|participant|participante)\s+du\s+sexe\s+oppos[eé](?:\s+(?:de\s+ce|du)\s+groupe)?\b/gi;
  text = text.replace(singularRegex, (match) => {
    const lower = match.toLowerCase();
    if (lower.startsWith("d'") || lower.startsWith('d’')) return `de ${targetLabel}`;
    if (lower.startsWith('à ')) return `à ${targetLabel}`;
    if (lower.startsWith('avec ')) return `avec ${targetLabel}`;
    if (lower.startsWith('pour ')) return `pour ${targetLabel}`;
    return targetLabel;
  });

  text = text.replace(
    /\bquelqu['’]un\s+du\s+sexe\s+oppos[eé](?:\s+(?:de\s+ce|du)\s+groupe)?\b/gi,
    targetLabel
  );

  // Nettoyage de secours si une formule "(du sexe opposé)" ou "du sexe opposé" subsiste
  text = text.replace(/\s*\(du\s+sexe\s+oppos[eé]\)/gi, '');
  text = text.replace(/\s+du\s+sexe\s+oppos[eé]/gi, '');

  if (pickedOpp && text !== before && text.includes(mentionTag(pickedOpp.jid))) {
    extraMentions.push(pickedOpp.jid);
  }

  return { text: text.trim(), extraMentions };
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const MEDALS = ['🥇', '🥈', '🥉'];
const MAX_RECENT_IDS = 5000;
const NUMBER_EMOJIS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
const TTT_WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function mentionTag(jid) {
  return `@${jid.split('@')[0]}`;
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function scrambleWord(word) {
  const clean = normalizeText(word).toUpperCase().replace(/\s+/g, '');
  const chars = clean.split('');
  let scrambled = clean;
  for (let attempt = 0; attempt < 10 && scrambled === clean; attempt++) {
    scrambled = shuffle(chars).join('');
  }
  return scrambled.split('').join(' ');
}

function generateMathProblem(difficulty = 'normal') {
  if (difficulty === 'facile') {
    const isAdd = Math.random() < 0.6;
    const a = randomInt(8, 45);
    const b = randomInt(5, 35);
    if (isAdd) return { expression: `${a} + ${b}`, answer: a + b };
    const hi = Math.max(a, b);
    const lo = Math.min(a, b);
    return { expression: `${hi} - ${lo}`, answer: hi - lo };
  }

  if (difficulty === 'difficile') {
    const mode = randomInt(1, 3);
    if (mode === 1) {
      const a = randomInt(11, 24);
      const b = randomInt(6, 15);
      return { expression: `${a} × ${b}`, answer: a * b };
    }
    if (mode === 2) {
      const a = randomInt(6, 15);
      const b = randomInt(4, 12);
      const c = randomInt(10, 45);
      return { expression: `${a} × ${b} + ${c}`, answer: a * b + c };
    }
    const a = randomInt(12, 35);
    const b = randomInt(8, 25);
    const c = randomInt(2, 6);
    return { expression: `(${a} + ${b}) × ${c}`, answer: (a + b) * c };
  }

  // normal
  const mode = randomInt(1, 3);
  if (mode === 1) {
    const a = randomInt(25, 95);
    const b = randomInt(15, 85);
    return { expression: `${a} + ${b}`, answer: a + b };
  }
  if (mode === 2) {
    const a = randomInt(40, 120);
    const b = randomInt(15, a - 5);
    return { expression: `${a} - ${b}`, answer: a - b };
  }
  const a = randomInt(4, 14);
  const b = randomInt(3, 12);
  return { expression: `${a} × ${b}`, answer: a * b };
}

function renderTicTacToeBoard(board) {
  const cell = (i) => (board[i] === 'X' ? '❌' : board[i] === 'O' ? '⭕' : NUMBER_EMOJIS[i]);
  return (
    `${cell(0)}${cell(1)}${cell(2)}\n` +
    `${cell(3)}${cell(4)}${cell(5)}\n` +
    `${cell(6)}${cell(7)}${cell(8)}`
  );
}

function checkTicTacToeWinner(board) {
  for (const [a, b, c] of TTT_WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }
  if (board.every((cell) => cell !== null)) return 'DRAW';
  return null;
}

function pickBotTicTacToeMove(board) {
  const empty = board.map((v, i) => (v === null ? i : -1)).filter((i) => i !== -1);
  // 1. Gagner si possible
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'O';
    if (checkTicTacToeWinner(copy) === 'O') return idx;
  }
  // 2. Bloquer l'adversaire
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'X';
    if (checkTicTacToeWinner(copy) === 'X') return idx;
  }
  // 3. Centre, puis coins, puis reste
  if (board[4] === null) return 4;
  const corners = [0, 2, 6, 8].filter((i) => board[i] === null);
  if (corners.length > 0) return corners[randomInt(0, corners.length - 1)];
  return empty[randomInt(0, empty.length - 1)];
}

// --- Utilitaires Puissance 4 (6 lignes × 7 colonnes) ---
const C4_ROWS = 6;
const C4_COLS = 7;

function createC4Board() {
  return Array.from({ length: C4_ROWS }, () => Array(C4_COLS).fill(null));
}

function renderC4Board(board) {
  const rows = board.map((row) =>
    row.map((cell) => (cell === 'R' ? '🔴' : cell === 'Y' ? '🟡' : '⚪')).join('')
  );
  rows.push('1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣');
  return rows.join('\n');
}

function dropC4Piece(board, col, piece) {
  for (let r = C4_ROWS - 1; r >= 0; r--) {
    if (board[r][col] === null) {
      board[r][col] = piece;
      return r;
    }
  }
  return -1;
}

function checkC4Winner(board) {
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      for (const [dr, dc] of dirs) {
        let count = 1;
        for (let step = 1; step < 4; step++) {
          const nr = r + dr * step;
          const nc = c + dc * step;
          if (nr < 0 || nr >= C4_ROWS || nc < 0 || nc >= C4_COLS) break;
          if (board[nr][nc] !== piece) break;
          count += 1;
        }
        if (count === 4) return piece;
      }
    }
  }
  const hasEmpty = board[0].some((cell) => cell === null);
  return hasEmpty ? null : 'DRAW';
}

function pickBotC4Move(board) {
  const validCols = [];
  for (let c = 0; c < C4_COLS; c++) {
    if (board[0][c] === null) validCols.push(c);
  }
  // 1. Gagner immédiatement si possible
  for (const col of validCols) {
    const copy = board.map((r) => [...r]);
    dropC4Piece(copy, col, 'Y');
    if (checkC4Winner(copy) === 'Y') return col;
  }
  // 2. Bloquer l'adversaire s'il gagne au prochain coup
  for (const col of validCols) {
    const copy = board.map((r) => [...r]);
    dropC4Piece(copy, col, 'R');
    if (checkC4Winner(copy) === 'R') return col;
  }
  // 3. Priorité aux colonnes centrales
  const centerOrder = [3, 2, 4, 1, 5, 0, 6].filter((c) => validCols.includes(c));
  return centerOrder[0];
}

/**
 * Construit un indice 50/50 intelligent pour les questions API sans indice rédigé.
 */
function buildDynamicQuizHint(item) {
  if (item.hint) return item.hint;
  if (item.options && item.options.length >= 4) {
    const wrongIndices = [0, 1, 2, 3].filter((i) => i !== item.correctIndex);
    const keptWrong = shuffle(wrongIndices)[0];
    const remaining = [item.correctIndex, keptWrong].sort((a, b) => a - b);
    return (
      `Joker 50/50 ! Il ne reste que deux choix possibles :\n` +
      remaining.map((idx) => `• *${OPTION_LETTERS[idx]}.* ${item.options[idx]}`).join('\n')
    );
  }
  const ans = item.answers?.[0] || '';
  return `La réponse commence par "${ans.charAt(0).toUpperCase()}" (${ans.length} caractères).`;
}

export class GameManager {
  constructor(sendMessage, reactMessage = async () => {}, sendSticker = async () => {}, deleteMessage = async () => false) {
    this.sendMessage = sendMessage;
    this.reactMessage = reactMessage;
    this.sendSticker = sendSticker;
    this.deleteMessage = deleteMessage;
    this.sessions = new Map();
    this.dailyChallengeSessions = new Map();
    this.recentIdsByGroup = new Map();
    this.recentQuestionsLoaded = false;
    this.recentQuestionsLoading = null;
    this.recentSaveTimer = null;
    this.animatorDisabledGroups = new Set();
    this.lastStickerSentAt = new Map(); // Anti-spam : max 1 sticker auto toutes les 45s par groupe
    this.playerGenders = new Map(); // cleanJid -> 'H' | 'F'
    this.werewolf = new WerewolfController(this);
    this.infiltre = new InfiltreController(this);
    this.spicy = new SpicyGamesController(this);
    this.tournament = new TournamentController(this);
    this.newGames = new NewGamesController(this);
    this.extraGames = new ExtraTenGamesController(this);

    // Félicite automatiquement tout joueur qui franchit un nouveau niveau / grade
    scoreRepository.setLevelUpHandler((evt) => this.handlePlayerLevelUp(evt));
    // Annonce automatiquement les Succès / Badges débloqués
    scoreRepository.setAchievementUnlockHandler((evt) => this.handleAchievementUnlock(evt));
  }

  async handleAchievementUnlock({ groupJid, playerJid, achievements = [] }) {
    if (!groupJid || !playerJid || achievements.length === 0) return;
    const tag = `@${String(playerJid).split('@')[0]}`;
    const lines = achievements.map(
      (a) => `🏅 ${a.icon} *${a.title}* — _${a.desc}_ (*+${a.xpReward} XP*)`
    );
    await this.sendMessage(
      groupJid,
      `🎖️✨ *NOUVEAU${achievements.length > 1 ? 'X' : ''} SUCCÈS DÉBLOQUÉ${achievements.length > 1 ? 'S' : ''} !*\n\n` +
        `Félicitations ${tag} !\n${lines.join('\n')}\n\n` +
        `_Tape \`${config.prefix}succes\` pour voir toute ta collection ! 🔥_`,
      [playerJid]
    );
  }

  async handlePlayerLevelUp({ groupJid, playerJid, from, to, totalXp, isMajorTierUp }) {
    if (!groupJid || !playerJid || !to) return;
    const tag = `@${String(playerJid).split('@')[0]}`;
    const perkLine = to.leaguePerk?.shortPerk
      ? `\n🎁 *Avantage inédit débloqué :* ${to.leaguePerk.shortPerk}\n_${to.leaguePerk.detail}_`
      : '';
    const msg = isMajorTierUp
      ? `🏆🎉 *PROMOTION DE LIGUE !*\n\n` +
        `Incroyable ${tag} ! Tu quittes *${from.title}* et tu entres dans *${to.title}* (*Niveau ${to.level}*) ! 🔥👑\n` +
        `✨ XP total : *${totalXp} XP* • Prochain palier : *${to.xpNeeded} XP*` +
        perkLine +
        `\n\n_Respect total, tout le groupe te regarde grimper ! Tape \`!ligues\` pour voir la suite 💅✨_`
      : `🎉⬆️ *PASSAGE DE NIVEAU !*\n\n` +
        `Bravo ${tag} ! Tu viens de passer *Niveau ${to.level} — ${to.title}* ! 🔥\n` +
        `✨ XP total : *${totalXp} XP* • Prochain palier : *${to.xpNeeded} XP*\n` +
        `_Continue comme ça, tu gères ! 💪✨_`;

    await this.sendMessage(groupJid, msg, [playerJid]);
    if (isMajorTierUp) {
      this.sendMoodSticker(groupJid, 'bravo', { force: true });
    }
  }

  /**
   * Vérifie si un jeu est autorisé selon les réglages du groupe (!config jeu off <jeu>).
   */
  async ensureGameAllowed(groupJid, gameType) {
    const settings = await scoreRepository.getGroupSettings(groupJid);
    if (settings.disabledGames.includes(gameType)) {
      await this.sendMessage(
        groupJid,
        `🚫 Le jeu *${gameType}* est actuellement désactivé dans les réglages de ce groupe.`
      );
      return false;
    }
    return true;
  }

  /**
   * Met à jour les fonctions d'envoi après une reconnexion WhatsApp sans perdre les parties en cours.
   */
  setTransport(sendMessage, reactMessage = async () => {}, sendSticker = async () => {}, deleteMessage = async () => false) {
    this.sendMessage = sendMessage;
    this.reactMessage = reactMessage;
    this.sendSticker = sendSticker;
    this.deleteMessage = deleteMessage;
  }

  async sendMoodSticker(groupJid, category, { force = false } = {}) {
    try {
      const now = Date.now();
      const last = this.lastStickerSentAt.get(groupJid) || 0;
      if (!force && now - last < 45 * 1000) return;

      const buf = await scoreRepository.getRandomSticker(category);
      if (buf) {
        this.lastStickerSentAt.set(groupJid, now);
        await this.sendSticker(groupJid, buf);
      }
    } catch {}
  }

  isAnimatorEnabled(groupJid) {
    return yuriBrain.isEnabled() && !this.animatorDisabledGroups.has(groupJid);
  }

  setAnimatorEnabled(groupJid, enabled) {
    if (enabled) this.animatorDisabledGroups.delete(groupJid);
    else this.animatorDisabledGroups.add(groupJid);
  }

  async ensureRecentQuestionsLoaded() {
    if (!scoreRepository.useSupabase || this.recentQuestionsLoaded) return;
    if (this.recentQuestionsLoading) return this.recentQuestionsLoading;

    this.recentQuestionsLoading = (async () => {
      try {
        const persisted = await scoreRepository.loadRecentQuestionsMap();
        for (const [gJid, list] of Object.entries(persisted || {})) {
          if (!Array.isArray(list)) continue;
          const cur = this.getRecentIds(gJid);
          for (const id of list) {
            if (id) cur.add(id);
          }
        }
        this.recentQuestionsLoaded = true;
      } catch (err) {
        console.warn('⚠️ Chargement historique anti-répétition différé :', err?.message || err);
      } finally {
        this.recentQuestionsLoading = null;
      }
    })();

    return this.recentQuestionsLoading;
  }

  scheduleSaveRecentQuestions() {
    if (!scoreRepository.useSupabase) return;
    if (this.recentSaveTimer) return;
    this.recentSaveTimer = setTimeout(() => {
      this.recentSaveTimer = null;
      if (!scoreRepository.useSupabase) return;
      const payload = {};
      for (const [gJid, set] of this.recentIdsByGroup.entries()) {
        if (set.size > 0) {
          payload[gJid] = [...set].slice(-MAX_RECENT_IDS);
        }
      }
      scoreRepository.saveRecentQuestionsMap(payload).catch(() => {});
    }, 3500);
    this.recentSaveTimer.unref?.();
  }

  getRecentIds(groupJid) {
    if (!this.recentIdsByGroup.has(groupJid)) {
      this.recentIdsByGroup.set(groupJid, new Set());
    }
    return this.recentIdsByGroup.get(groupJid);
  }

  rememberQuestionId(groupJid, id) {
    if (!id) return;
    const recent = this.getRecentIds(groupJid);
    // Déplace l'ID en fin de Set pour un vrai ordre LRU
    if (recent.has(id)) recent.delete(id);
    recent.add(id);
    if (recent.size > MAX_RECENT_IDS) {
      const oldest = recent.values().next().value;
      recent.delete(oldest);
    }
    this.scheduleSaveRecentQuestions();
  }

  /**
   * Tire `count` éléments inédits dans `pool` pour un groupe donné (façon paquet de cartes mélangé) :
   * - Zéro répétition tant que 100 % du paquet de CE jeu n'a pas été joué !
   * - En fin de paquet, prend d'abord toutes les dernières cartes inédites restantes, réinitialise
   *   uniquement les cartes de CE jeu (sans toucher aux autres jeux), et complète sans doublon.
   */
  pickFreshItems(groupJid, pool, count = 1, getId = (x) => x.id) {
    if (!Array.isArray(pool) || pool.length === 0 || count <= 0) return [];
    const target = Math.min(count, pool.length);
    const recent = this.getRecentIds(groupJid);
    const unseen = shuffle(pool.filter((item) => !recent.has(getId(item))));

    if (unseen.length >= target) {
      const picked = unseen.slice(0, target);
      for (const item of picked) this.rememberQuestionId(groupJid, getId(item));
      return picked;
    }

    const pickedIds = new Set(unseen.map((item) => getId(item)));
    for (const item of pool) {
      const id = getId(item);
      if (!pickedIds.has(id)) {
        recent.delete(id);
      }
    }

    const refillPool = shuffle(pool.filter((item) => !pickedIds.has(getId(item))));
    const extra = refillPool.slice(0, target - unseen.length);
    const combined = [...unseen, ...extra];
    for (const item of combined) {
      this.rememberQuestionId(groupJid, getId(item));
    }
    return combined;
  }

  hasActiveGame(groupJid) {
    return this.sessions.has(groupJid);
  }

  /**
   * Retourne un résumé clair du statut de la partie en cours (ou indique qu'il n'y en a aucune).
   */
  getGameStatusMessage(groupJid) {
    const session = this.sessions.get(groupJid);
    if (!session) {
      return {
        text: `ℹ️ *Aucune partie en cours* dans ce groupe.\n👉 Tape *aide* pour voir les 41 jeux et en lancer une !`,
        mentions: [],
      };
    }

    const LABELS = {
      voa: '🔥 Action ou Vérité 18+',
      jenaijamais: '🍻 Je n’ai jamais (Hot)',
      quiest: '👀 Qui est le plus susceptible…',
      kmk: '💋 Kiss / Marry / Kill',
      tupreferes: '⚖️ Tu préfères ? (Hot)',
      quiz: '🎯 Quiz',
      devinette: '🧩 Devinettes',
      pendu: '🪢 Le Pendu',
      anagramme: '🔤 Anagrammes Express',
      calcul: '🧮 Calcul Mental Express',
      morpion: '❌⭕ Morpion',
      p4: '🔴🟡 Puissance 4',
      puissance4: '🔴🟡 Puissance 4',
      loupgarou: '🐺 Loup-Garou',
      infiltre: '🕵️‍♂️ L’Infiltré',
      confession: '💌 Confessions Anonymes 18+',
      bouteille: '🍾 La Bouteille Hot',
      compatibilite: '🔥 Compatibilité au Lit',
      flag: '🚦 Green Flag / Red Flag 18+',
      blindtest: '🎵 Blind Test Afro',
      justeprix: '💰 Le Juste Prix 237',
      qpc: '🏆 Questions pour un Champion',
      motus: '🟩 Motus Express',
      bluff: '🎭 Duel de Bluff (Vrai/Faux)',
      motsinterdits: '🚫 Mots Interdits',
      emojimystere: '🧩 Emoji Mystère',
      cadavre: '📖 Cadavre Exquis',
      memoire: '🧠 Mémoire Express',
      '2verites': '🎭 Deux Vérités, un Mensonge',
      proces: '⚖️🔥 Le Procès Hot',
      thermo: '🌡️🔥 Thermomètre du Désir',
      match: '💌🔥 Match Secret',
      bac: '🗺️ Baccalauréat Express',
      chaine: '🔗 Chaîne de Mots',
      bombe: '💣 La Bombe',
      paroles: '🎤 Finis les Paroles',
      des: '🎲 Dés Menteurs',
      pfc: '🥊 Pierre-Feuille-Ciseaux',
      quitte: '🪙 Quitte ou Double',
      pari: '🎰 Pari de Groupe',
      chrono: '⚡ Chrono Express Hot',
      tournoi: '🏟️ Tournoi à élimination',
    };

    const title = LABELS[session.type] || `🎮 ${session.type}`;
    const elapsedSec = Math.max(0, Math.floor((Date.now() - (session.startedAt?.getTime() || Date.now())) / 1000));
    const elapsedStr = elapsedSec >= 60 ? `${Math.floor(elapsedSec / 60)} min ${elapsedSec % 60}s` : `${elapsedSec}s`;
    const mentions = new Set();
    const lines = [`📊 *STATUT DE LA PARTIE*`, `🎮 Jeu : *${title}*`];

    if (session.status === 'waiting_ready') {
      lines.push(`📍 État : *⏳ En attente de démarrage*`);
      if (Array.isArray(session.participants) && session.participants.length > 0) {
        const list = session.participants.map((p) => {
          mentions.add(p.jid);
          return mentionTag(p.jid);
        });
        lines.push(`👥 Inscrits (${session.participants.length}) : ${list.join(', ')}`);
        lines.push(`👉 Tape \`moi\` pour rejoindre ou \`prêt\` / \`go\` pour démarrer !`);
      } else {
        lines.push(`👉 Tape \`prêt\` (ou \`go\`) pour lancer la partie !`);
      }
    } else {
      lines.push(`📍 État : *🟢 En cours* (depuis *${elapsedStr}*)`);

      if (session.type === 'voa') {
        const active = session.participants?.[session.turnIndex % session.participants.length];
        const target = session.currentTarget || active;
        lines.push(`🔄 Tour : *#${session.turnNumber || 1}*`);
        if (active) {
          mentions.add(active.jid);
          if (session.awaitingChoice) {
            lines.push(`👉 En attente du choix de ${mentionTag(active.jid)} (\`vérité\`, \`action\` ou \`hasard\`)`);
          } else if (target) {
            mentions.add(target.jid);
            lines.push(`🔥 Défi en cours pour ${mentionTag(target.jid)} — un autre joueur tape \`valide\` une fois fait !`);
          }
        }
        if (Array.isArray(session.participants)) {
          const list = session.participants.map((p) => {
            mentions.add(p.jid);
            return mentionTag(p.jid);
          });
          lines.push(`👥 Joueurs (${session.participants.length}) : ${list.join(', ')}`);
        }
      } else if (session.type === 'kmk') {
        const active = session.participants?.[session.turnIndex % session.participants.length];
        lines.push(`🔄 Tour : *#${session.turnNumber || 1}*`);
        if (active) {
          mentions.add(active.jid);
          lines.push(`👉 C'est au tour de ${mentionTag(active.jid)} (puis \`suivant\`)`);
        }
      } else if (session.type === 'pendu') {
        const masked = session.targetWord
          .split('')
          .map((ch) => (session.guessedLetters.has(ch) ? ch : '_'))
          .join(' ');
        lines.push(`📂 Thème : *${session.theme}* | ❤️ Vies : *${session.lives}/6*`);
        lines.push(`🔤 Mot : \`${masked}\``);
      } else if (session.type === 'morpion') {
        const cur = session.players?.[session.turn];
        if (cur && !cur.isBot) {
          mentions.add(cur.jid);
          lines.push(`👉 Au tour de ${mentionTag(cur.jid)} (${session.turn === 'X' ? '❌' : '⭕'})`);
        }
      } else if (session.type === 'p4') {
        const cur = session.players?.[session.turn];
        if (cur && !cur.isBot) {
          mentions.add(cur.jid);
          lines.push(`👉 Au tour de ${mentionTag(cur.jid)} (${session.turn === 'R' ? '🔴' : '🟡'})`);
        }
      } else if (session.type === 'loupgarou') {
        const alive = getAlivePlayers(session);
        const phaseLabels = {
          night: `🌙 Nuit #${session.nightNumber} (Loups / Voyante / Garde en MP)`,
          witch: `🧪 Nuit #${session.nightNumber} (Tour de la Sorcière en MP)`,
          day_vote: `⚖️ Jour #${session.nightNumber} (Vote du village en cours)`,
          hunter_shot: `🏹 Tir du Chasseur en cours`,
        };
        lines.push(`📍 Phase : *${phaseLabels[session.phase] || session.phase}*`);
        lines.push(`👥 Survivants : *${alive.length}/${session.players.length}*`);
      } else if (session.type === 'infiltre') {
        const alive = getAliveInfiltrePlayers(session);
        const phaseTxt =
          session.phase === 'clues'
            ? `🗣️ Manche #${session.roundNumber} — Tour des indices`
            : `⚖️ Manche #${session.roundNumber} — Débat & Vote`;
        lines.push(`📍 Phase : *${phaseTxt}*`);
        lines.push(`👥 Survivants : *${alive.length}/${session.players.length}*`);
      } else if (Array.isArray(session.items) && session.items.length > 0) {
        const roundNum = Math.min(session.currentIndex + 1, session.items.length);
        lines.push(`🔢 Manche : *${roundNum}/${session.items.length}*`);
      }

      if (session.scores && session.scores.size > 0) {
        const top = [...session.scores.entries()]
          .sort((a, b) => b[1].points - a[1].points)
          .slice(0, 3)
          .map(([jid, st], i) => {
            mentions.add(jid);
            return `${MEDALS[i] || '•'} ${mentionTag(jid)} (*${st.points} pts*)`;
          });
        lines.push(`🏆 Scores actuels : ${top.join(' | ')}`);
      }
    }

    lines.push(`\n_Tape \`${config.prefix}stop\` pour arrêter la partie._`);
    return { text: lines.join('\n'), mentions: [...mentions] };
  }

  clearTimers(session) {
    if (session.roundTimer) {
      clearTimeout(session.roundTimer);
      session.roundTimer = null;
    }
    if (session.hintTimer) {
      clearTimeout(session.hintTimer);
      session.hintTimer = null;
    }
    if (session.nextRoundTimer) {
      clearTimeout(session.nextRoundTimer);
      session.nextRoundTimer = null;
    }
    if (session.inactivityTimer) {
      clearTimeout(session.inactivityTimer);
      session.inactivityTimer = null;
    }
  }

  async ensureNoActiveGame(groupJid) {
    if (this.sessions.has(groupJid)) {
      await this.sendMessage(
        groupJid,
        `⚠️ Une partie est déjà en cours dans ce groupe !\nTape *${config.prefix}stop* pour l'arrêter.`
      );
      return false;
    }
    await this.ensureRecentQuestionsLoaded();
    return true;
  }

  async warmDailyChallengeSession(groupJid, groupName = 'Groupe WhatsApp') {
    const today = getDailyChallenge().date;
    const winner = await scoreRepository.getDailyChallengeGroupWinner(groupJid, today);
    if (winner) {
      this.dailyChallengeSessions.delete(groupJid);
      return null;
    }
    const existing = this.dailyChallengeSessions.get(groupJid);
    if (existing && existing.date === today) return existing;
    const challenge = await resolveDailyChallenge(
      new Date(),
      scoreRepository.useSupabase ? scoreRepository.supabase : null
    );
    const session = { ...challenge, groupName };
    this.dailyChallengeSessions.set(groupJid, session);
    return session;
  }

  async startDailyChallenge(groupJid, groupName, { isAutoBroadcast = false } = {}) {
    if (this.hasActiveGame(groupJid)) {
      if (!isAutoBroadcast) {
        await this.sendMessage(
          groupJid,
          `⚠️ Termine d'abord la partie en cours avant de lancer le défi quotidien.`
        );
      }
      return false;
    }

    const today = getDailyChallenge().date;
    const existingWinner = await scoreRepository.getDailyChallengeGroupWinner(groupJid, today);
    if (existingWinner) {
      this.dailyChallengeSessions.delete(groupJid);
      if (!isAutoBroadcast) {
        await this.sendMessage(
          groupJid,
          `🔒 *Le défi quotidien d'aujourd'hui (${today}) est déjà terminé !*\n` +
            `🏆 Le point du jour a été remporté par *${existingWinner.display_name}*.\n` +
            `⏳ _Il est désactivé jusqu'à demain matin (09h00) ! Tape \`${config.prefix}defi top\` pour voir le classement._`
        );
      }
      return isAutoBroadcast; // en auto-broadcast, considère la journée déjà réglée
    }

    const challenge = await this.warmDailyChallengeSession(groupJid, groupName);
    if (!challenge) return false;
    const options = challenge.options
      .map((option, index) => `${OPTION_LETTERS[index]}. ${option}`)
      .join('\n');

    const titleLine = isAutoBroadcast
      ? `🌞📅 *DÉFI QUOTIDIEN DU JOUR (${challenge.date}) !*`
      : `🌞 *DÉFI QUOTIDIEN — ${challenge.date}*`;

    await this.sendMessage(
      groupJid,
      `${titleLine}\n\n` +
        `🎯 *${challenge.question}*\n\n${options}\n\n` +
        `⚡ *1 seul point en jeu aujourd'hui !* Le *premier* à répondre juste (*A, B, C ou D*) remporte le point du jour (+2 XP & série 🔥), puis le défi se ferme jusqu'à demain !\n` +
        `_Classement : \`${config.prefix}defi top\`_`
    );
    return true;
  }

  async handleDailyChallengeAnswer({
    groupJid,
    playerJid,
    playerName,
    text,
    messageKey = null,
  }) {
    const session = this.dailyChallengeSessions.get(groupJid);
    if (!session) return false;

    if (session.date !== getDailyChallenge().date) {
      this.dailyChallengeSessions.delete(groupJid);
      return false;
    }
    if (this.hasActiveGame(groupJid)) return false;

    const normalized = normalizeText(text);
    const letterMatch = normalized.match(/^(?:reponse|option|choix|la|le|c est|je dis)?\s*([abcd])$/);
    const selectedLetter = letterMatch?.[1]?.toUpperCase();
    const selectedOption = selectedLetter
      ? session.options[OPTION_LETTERS.indexOf(selectedLetter)]
      : session.options.find((option) => isAnswerMatch(text, [option]));
    const isRecognizedAnswer = Boolean(
      selectedOption ||
        isAnswerMatch(text, [session.options[session.correctIndex], ...(session.answers || [])])
    );
    if (!isRecognizedAnswer) return false;

    const isCorrect = selectedOption
      ? selectedOption === session.options[session.correctIndex]
      : isAnswerMatch(text, [session.options[session.correctIndex], ...(session.answers || [])]);

    if (!isCorrect) {
      await this.reactMessage(groupJid, messageKey, '❌');
      await this.sendMessage(groupJid, `❌ Pas encore ! Retente ta chance, ${mentionTag(playerJid)}.`);
      return true;
    }

    // Verrou synchrone AVANT tout await : désactive immédiatement le défi jusqu'au lendemain !
    if (!this.dailyChallengeSessions.has(groupJid)) return false;
    this.dailyChallengeSessions.delete(groupJid);

    await this.reactMessage(groupJid, messageKey, '✅');
    const result = await scoreRepository.recordDailyChallengeWin({
      groupJid,
      groupName: session.groupName,
      playerJid,
      playerName,
      challengeDate: session.date,
    });

    if (result.status === 'error') {
      await this.sendMessage(groupJid, `⚠️ Impossible d'enregistrer ton score pour le moment. Réessaie plus tard.`);
      return true;
    }
    if (result.status === 'already_closed' || result.status === 'already_completed') {
      await this.sendMessage(
        groupJid,
        `🔒 Le point du jour a déjà été attribué aujourd'hui ! Rendez-vous demain pour le prochain défi.`
      );
      return true;
    }

    const streakMsg =
      result.dailyStreak && result.dailyStreak >= 2
        ? `\n🔥 *Série quotidienne :* *${result.dailyStreak} jours d’affilée*${result.streakBonusXp ? ` (*+${result.streakBonusXp} XP bonus !*)` : ''} !`
        : '';
    const answerLabel = `${OPTION_LETTERS[session.correctIndex]}. ${session.options[session.correctIndex]}`;

    await this.sendMessage(
      groupJid,
      `🏆 *Bonne réponse, ${mentionTag(playerJid)} !* Tu remportes l'unique *point du jour* au Défi Quotidien (+2 XP).${streakMsg}\n` +
        `💡 Réponse : *${answerLabel}*\n` +
        `🔒 _Le défi quotidien est maintenant désactivé jusqu'à demain ! Tape *${config.prefix}defi top* pour le classement._`,
      [playerJid]
    );
    return true;
  }

  async showDailyChallengeLeaderboard(groupJid) {
    const today = getDailyChallenge().date;
    const [todayWinner, cumulativeRows] = await Promise.all([
      scoreRepository.getDailyChallengeGroupWinner(groupJid, today),
      scoreRepository.getDailyChallengeCumulativeLeaderboard(groupJid, 10),
    ]);
    if (cumulativeRows.length === 0) {
      await this.sendMessage(groupJid, `🏆 Personne n'a encore remporté de défi quotidien dans ce groupe. Tape *${config.prefix}defi* pour jouer !`);
      return;
    }

    const medals = ['🥇', '🥈', '🥉'];
    const lines = cumulativeRows.map(
      (row, index) =>
        `${medals[index] || `${index + 1}.`} *${row.display_name}* — *${row.points}* victoire${row.points > 1 ? 's' : ''}`
    );
    const todayBanner = todayWinner
      ? `✅ *Gagnant du jour (${today}) :* *${todayWinner.display_name}* 🔒\n\n`
      : `⏳ *Défi du jour (${today}) :* encore ouvert ! (\`${config.prefix}defi\`)\n\n`;

    await this.sendMessage(
      groupJid,
      `🏆 *CLASSEMENT DU DÉFI QUOTIDIEN*\n\n${todayBanner}${lines.join('\n')}`
    );
  }

  // =========================================================================
  // 1. QUIZ & CULTURE GÉNÉRALE
  // =========================================================================
  async startQuiz(groupJid, groupName, args = []) {
    if (!(await this.ensureGameAllowed(groupJid, 'quiz'))) return;
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    const groupSettings = await scoreRepository.getGroupSettings(groupJid);
    let roundCount = 5;
    let categoryFilter = null;
    let difficultyFilter =
      groupSettings.defaultDifficulty && groupSettings.defaultDifficulty !== 'normal'
        ? groupSettings.defaultDifficulty
        : null;
    let suddenDeath = false;
    const customTopicParts = [];

    for (const arg of args) {
      const clean = normalizeText(arg);
      if (/^\d+$/.test(clean)) {
        roundCount = Math.min(30, Math.max(1, Number(clean)));
      } else if (['mortsubite', 'ms', 'mort', 'suddendeath'].includes(clean)) {
        suddenDeath = true;
      } else if (QUIZ_CATEGORIES[clean] && customTopicParts.length === 0) {
        categoryFilter = clean;
      } else if (['cmr', 'cameroon', '237'].includes(clean) && customTopicParts.length === 0) {
        categoryFilter = 'cameroun';
      } else if (clean === 'pop' && customTopicParts.length === 0) {
        categoryFilter = 'cinema';
      } else if (clean === 'gaming' && customTopicParts.length === 0) {
        categoryFilter = 'tech';
      } else if (['facile', 'normal', 'moyen', 'difficile'].includes(clean)) {
        difficultyFilter = clean === 'moyen' ? 'normal' : clean;
      } else if ((clean === 'categories' || clean === 'themes') && customTopicParts.length === 0) {
        const list = Object.entries(QUIZ_CATEGORIES)
          .map(([key, label]) => `• \`${key}\` — ${label}`)
          .join('\n');
        await this.sendMessage(
          groupJid,
          `🌍 *Catégories Quiz 100 % Afrique & Cameroun :*\n\n${list}\n\n` +
            `🧠 *OU n'importe quel thème libre avec l'IA !*\n` +
            `Exemples : *${config.prefix}quiz cameroun 10*, *${config.prefix}quiz mangas 5*, *${config.prefix}quiz biologie 5*`
        );
        return;
      } else {
        customTopicParts.push(arg);
      }
    }

    // Si l'utilisateur a tapé un thème libre (ex: !quiz mangas 5, !quiz biologie 5), Yuri génère le quiz via l'IA !
    if (customTopicParts.length > 0) {
      const fullTopic = categoryFilter
        ? `${QUIZ_CATEGORIES[categoryFilter]} ${customTopicParts.join(' ')}`
        : customTopicParts.join(' ');
      await this.startAiQuiz(groupJid, groupName, [
        ...fullTopic.split(/\s+/),
        ...(difficultyFilter ? [difficultyFilter] : []),
        String(roundCount),
      ]);
      return;
    }

    const recentIds = this.getRecentIds(groupJid);
    const questions = await fetchQuizQuestions({
      count: roundCount,
      category: categoryFilter,
      difficulty: difficultyFilter,
      excludeIds: recentIds,
    });

    if (questions.length === 0) {
      await this.sendMessage(groupJid, '❌ Aucune question trouvée pour cette sélection.');
      return;
    }

    for (const q of questions) {
      this.rememberQuestionId(groupJid, q.id);
    }

    const session = {
      type: 'quiz',
      suddenDeath,
      suddenDeathEliminated: new Set(),
      status: 'waiting_ready',
      groupJid,
      groupName,
      categoryLabel: categoryFilter ? QUIZ_CATEGORIES[categoryFilter] : 'Toutes catégories',
      difficultyLabel: difficultyFilter || 'Variée',
      items: questions,
      currentIndex: 0,
      secondChanceUsed: new Map(), // playerJid -> nb de secondes chances utilisées (#1 Groupe: 2, #2 Groupe: 1)
      scores: new Map(),
      hintsUsedThisRound: 0,
      roundStartedAt: null,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    const sdBanner = suddenDeath ? `\n💀 *MODE MORT SUBITE ACTIVÉ :* 1 erreur = éliminé(e) du Quiz !` : '';
    await this.enterReadyLobby(
      session,
      `🎯 *NOUVEAU QUIZ PRÉPARÉ !*${sdBanner}\n` +
        `📂 Thème : *${session.categoryLabel}* | 🎚️ Niveau : *${session.difficultyLabel}*\n` +
        `🔢 Manches : *${questions.length}* | ⏱️ Temps : *${config.quizRoundSeconds}s*`
    );
  }

  /**
   * Lance un Quiz généré en direct par l'IA de Yuri sur N'IMPORTE QUEL thème (!quizia mangas 5).
   */
  async startAiQuiz(groupJid, groupName, args = []) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    if (!yuriBrain.isEnabled()) {
      await this.sendMessage(
        groupJid,
        `🧠 Le mode *Quiz IA* nécessite \`GEMINI_API_KEY\` sur le serveur. Utilise *${config.prefix}quiz* en attendant !`
      );
      return;
    }

    let roundCount = 5;
    let difficulty = 'normal';
    const topicParts = [];

    for (const arg of args) {
      const clean = normalizeText(arg);
      if (/^\d+$/.test(clean) && topicParts.length > 0) {
        roundCount = Math.min(30, Math.max(1, Number(clean)));
      } else if (['facile', 'normal', 'moyen', 'difficile'].includes(clean) && topicParts.length > 0) {
        difficulty = clean === 'moyen' ? 'normal' : clean;
      } else {
        topicParts.push(arg);
      }
    }

    const topic = topicParts.join(' ').trim();
    if (!topic) {
      await this.sendMessage(
        groupJid,
        `🧠 *Quiz IA sur mesure !*\nExemple : \`${config.prefix}quizia mangas 5\` ou \`${config.prefix}quizia football camerounais 8\``
      );
      return;
    }

    await this.sendMessage(
      groupJid,
      `🧠 *${config.botName}* prépare ${roundCount} question(s) inédites sur *« ${topic} »*… ⏳`
    );

    const questions = await yuriBrain.generateQuiz({ topic, count: roundCount, difficulty });
    if (questions.length === 0) {
      await this.sendMessage(
        groupJid,
        `❌ Impossible de générer un quiz sur « ${topic} » pour le moment. Réessaie dans quelques secondes !`
      );
      return;
    }

    const session = {
      type: 'quiz',
      status: 'waiting_ready',
      groupJid,
      groupName,
      categoryLabel: `🧠 IA : ${topic}`,
      difficultyLabel: difficulty,
      items: questions,
      currentIndex: 0,
      secondChanceUsed: new Map(),
      scores: new Map(),
      hintsUsedThisRound: 0,
      roundStartedAt: null,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.enterReadyLobby(
      session,
      `🧠 *QUIZ IA PRÉPARÉ PAR ${config.botName.toUpperCase()} !*\n` +
        `📂 Thème : *${topic}* | 🎚️ Niveau : *${difficulty}*\n` +
        `🔢 Manches : *${questions.length}* | ⏱️ Temps : *${config.quizRoundSeconds}s*`
    );
  }

  // =========================================================================
  // 2. DEVINETTES
  // =========================================================================
  async startRiddle(groupJid, groupName, args = []) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    let roundCount = 3;
    const topicParts = [];
    for (const arg of args) {
      if (/^\d+$/.test(arg)) {
        roundCount = Math.min(30, Math.max(1, Number(arg)));
      } else {
        topicParts.push(arg);
      }
    }

    const customTopic = topicParts.join(' ').trim();
    let riddles = [];

    if (customTopic && yuriBrain.isEnabled()) {
      await this.sendMessage(
        groupJid,
        `🧠 *${config.botName}* invente ${roundCount} devinette(s) sur *« ${customTopic} »*… ⏳`
      );
      riddles = await yuriBrain.generateRiddles({ topic: customTopic, count: roundCount });
    }

    if (riddles.length === 0) {
      riddles = this.pickFreshItems(groupJid, RIDDLES, roundCount, (r) => r.id);
    } else {
      for (const r of riddles) this.rememberQuestionId(groupJid, r.id);
    }

    const session = {
      type: 'devinette',
      status: 'waiting_ready',
      groupJid,
      groupName,
      items: riddles,
      currentIndex: 0,
      scores: new Map(),
      hintsUsedThisRound: 0,
      roundStartedAt: null,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    const topicLine = customTopic ? `\n📂 Thème IA : *${customTopic}*` : '';
    await this.enterReadyLobby(
      session,
      `🧩 *SESSION DEVINETTES PRÉPARÉE !*${topicLine}\n` +
        `🔢 Manches : *${riddles.length}* | ⏱️ Temps : *${config.riddleRoundSeconds}s*`
    );
  }

  // =========================================================================
  // 3. ANAGRAMMES (MOTS MÉLANGÉS)
  // =========================================================================
  async startAnagram(groupJid, groupName, args = []) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    let roundCount = 5;
    if (args[0] && /^\d+$/.test(args[0])) {
      roundCount = Math.min(30, Math.max(1, Number(args[0])));
    }

    const words = this.pickFreshItems(groupJid, ANAGRAM_WORDS, roundCount, (w) => `ana-${w.word}`);
    const items = words.map((entry) => ({
      word: entry.word,
      theme: entry.theme,
      scrambled: scrambleWord(entry.word),
      answers: [entry.word],
    }));

    const session = {
      type: 'anagramme',
      status: 'waiting_ready',
      groupJid,
      groupName,
      items,
      currentIndex: 0,
      scores: new Map(),
      hintsUsedThisRound: 0,
      roundStartedAt: null,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.enterReadyLobby(
      session,
      `🔤 *ANAGRAMMES EXPRESS PRÉPARÉS !*\n` +
        `🔢 Manches : *${items.length}* | ⏱️ Temps : *45s*`
    );
  }

  // =========================================================================
  // 4. CALCUL MENTAL EXPRESS
  // =========================================================================
  async startMath(groupJid, groupName, args = []) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    let roundCount = 5;
    let difficulty = 'normal';

    for (const arg of args) {
      const clean = normalizeText(arg);
      if (/^\d+$/.test(clean)) {
        roundCount = Math.min(30, Math.max(1, Number(clean)));
      } else if (['facile', 'normal', 'moyen', 'difficile'].includes(clean)) {
        difficulty = clean === 'moyen' ? 'normal' : clean;
      }
    }

    const items = Array.from({ length: roundCount }, () => {
      const prob = generateMathProblem(difficulty);
      return {
        expression: prob.expression,
        answer: String(prob.answer),
        answers: [String(prob.answer)],
      };
    });

    const session = {
      type: 'calcul',
      status: 'waiting_ready',
      groupJid,
      groupName,
      difficultyLabel: difficulty,
      items,
      currentIndex: 0,
      scores: new Map(),
      hintsUsedThisRound: 0,
      roundStartedAt: null,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.enterReadyLobby(
      session,
      `🧮 *CALCUL MENTAL EXPRESS PRÉPARÉ !*\n` +
        `🎚️ Niveau : *${difficulty}* | 🔢 Manches : *${roundCount}* | ⏱️ Temps : *45s*`
    );
  }

  // =========================================================================
  // 5. LE PENDU (HANGMAN)
  // =========================================================================
  async startHangman(groupJid, groupName) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    const [chosen] = this.pickFreshItems(groupJid, PENDU_WORDS, 1, (w) => `pen-${w.word}`);

    const cleanTarget = normalizeText(chosen.word).toUpperCase().replace(/\s+/g, '');

    const session = {
      type: 'pendu',
      status: 'waiting_ready',
      groupJid,
      groupName,
      displayWord: chosen.word,
      targetWord: cleanTarget,
      theme: chosen.theme,
      guessedLetters: new Set(),
      wrongLetters: new Set(),
      maxLives: 6,
      lives: 6,
      scores: new Map(),
      currentIndex: 1,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.enterReadyLobby(
      session,
      `🪢 *NOUVEAU PENDU PRÉPARÉ !*\n📂 Thème : *${session.theme}* | 🔤 *${session.targetWord.length} lettres* | ❤️ *6 vies*`
    );
  }

  formatHangmanState(session, header) {
    const masked = session.targetWord
      .split('')
      .map((ch) => (session.guessedLetters.has(ch) ? ch : '_'))
      .join(' ');
    const hearts = '❤️'.repeat(session.lives) + '🖤'.repeat(session.maxLives - session.lives);
    const wrong = session.wrongLetters.size > 0 ? [...session.wrongLetters].join(', ') : 'Aucune';

    return (
      `${header}\n\n` +
      `📂 Thème : *${session.theme}*\n` +
      `🔤 Mot : \`${masked}\` (${session.targetWord.length} lettres)\n` +
      `❤️ Vies : ${hearts} (${session.lives}/${session.maxLives})\n` +
      `❌ Erreurs : ${wrong}\n\n` +
      `_Propose *une lettre* (ex: A) ou le *mot complet* directement dans le chat !_`
    );
  }

  // =========================================================================
  // 6. MORPION 1v1 (TIC-TAC-TOE)
  // =========================================================================
  async startTicTacToe(groupJid, groupName, challengerJid, challengerName, opponentJid = null) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    const vsBot = !opponentJid || opponentJid === challengerJid;
    const playerO = vsBot ? 'BOT' : opponentJid;

    const session = {
      type: 'morpion',
      status: 'waiting_ready',
      groupJid,
      groupName,
      board: Array(9).fill(null),
      players: {
        X: { jid: challengerJid, name: challengerName },
        O: { jid: playerO, name: vsBot ? config.botName : playerO.split('@')[0] },
      },
      vsBot,
      turn: 'X',
      scores: new Map(),
      currentIndex: 1,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    const mentions = vsBot ? [challengerJid] : [challengerJid, playerO];
    const versusLine = vsBot
      ? `❌ ${mentionTag(challengerJid)}  🆚  ⭕ *${config.botName}*`
      : `❌ ${mentionTag(challengerJid)}  🆚  ⭕ ${mentionTag(playerO)}`;

    await this.enterReadyLobby(
      session,
      `❌⭕ *MORPION PRÉPARÉ !*\n${versusLine}`,
      mentions
    );
  }

  // =========================================================================
  // 6B. PUISSANCE 4 (1v1 OU SOLO IA)
  // =========================================================================
  async startConnectFour(groupJid, groupName, challengerJid, challengerName, opponentJid = null) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    const vsBot = !opponentJid || opponentJid === challengerJid;
    const playerY = vsBot ? 'BOT' : opponentJid;

    const session = {
      type: 'puissance4',
      status: 'waiting_ready',
      groupJid,
      groupName,
      board: createC4Board(),
      players: {
        R: { jid: challengerJid, name: challengerName },
        Y: { jid: playerY, name: vsBot ? config.botName : playerY.split('@')[0] },
      },
      vsBot,
      turn: 'R',
      scores: new Map(),
      currentIndex: 1,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    const mentions = vsBot ? [challengerJid] : [challengerJid, playerY];
    const versusLine = vsBot
      ? `🔴 ${mentionTag(challengerJid)}  🆚  🟡 *${config.botName}*`
      : `🔴 ${mentionTag(challengerJid)}  🆚  🟡 ${mentionTag(playerY)}`;

    await this.enterReadyLobby(
      session,
      `🔴🟡 *PUISSANCE 4 PRÉPARÉ !*\n${versusLine}`,
      mentions
    );
  }

  // =========================================================================
  // 8. JE N'AI JAMAIS (HOT — MIN 2 JOUEURS)
  // =========================================================================
  async startNeverHaveIEver(groupJid, groupName, hostJid, hostName, args = []) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    let roundCount = 7;
    if (args[0] && /^\d+$/.test(args[0])) {
      roundCount = Math.min(30, Math.max(2, Number(args[0])));
    }

    const pool = NEVER_HAVE_I_EVER.map((text, idx) => ({ id: `jnj-${idx}`, text }));
    const items = this.pickFreshItems(groupJid, pool, roundCount, (x) => x.id);

    const session = {
      type: 'jenaijamais',
      status: 'waiting_ready',
      groupJid,
      groupName,
      participants: [{ jid: hostJid, name: hostName }],
      items,
      currentIndex: 0,
      roundVotes: new Map(), // playerJid -> 'oui' | 'non'
      yesCounts: new Map(), // playerJid -> number
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.openMultiplayerLobby(
      session,
      `🍻 *JE N’AI JAMAIS (Hot) — INSCRIPTIONS OUVERTES !*\n🔢 Manches : *${items.length}*`,
      hostJid
    );
  }

  // =========================================================================
  // 9. QUI EST LE PLUS SUSCEPTIBLE DE… (MIN 2 JOUEURS)
  // =========================================================================
  async startMostLikelyTo(groupJid, groupName, hostJid, hostName, args = []) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    let roundCount = 6;
    if (args[0] && /^\d+$/.test(args[0])) {
      roundCount = Math.min(30, Math.max(2, Number(args[0])));
    }

    const pool = MOST_LIKELY_TO.map((text, idx) => ({ id: `qui-${idx}`, text }));
    const items = this.pickFreshItems(groupJid, pool, roundCount, (x) => x.id);

    const session = {
      type: 'quiest',
      status: 'waiting_ready',
      groupJid,
      groupName,
      participants: [{ jid: hostJid, name: hostName }],
      items,
      currentIndex: 0,
      roundVotes: new Map(), // voterJid -> targetJid
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.openMultiplayerLobby(
      session,
      `👀 *QUI EST LE PLUS SUSCEPTIBLE DE… — INSCRIPTIONS OUVERTES !*\n🔢 Manches : *${items.length}*`,
      hostJid
    );
  }

  // =========================================================================
  // 10. KISS / MARRY / KILL (MIN 2 JOUEURS)
  // =========================================================================
  async startKissMarryKill(groupJid, groupName, hostJid, hostName) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    const session = {
      type: 'kmk',
      status: 'waiting_ready',
      groupJid,
      groupName,
      participants: [{ jid: hostJid, name: hostName }],
      turnIndex: 0,
      turnNumber: 1,
      scores: new Map(),
      currentIndex: 1,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.openMultiplayerLobby(
      session,
      `💋 *KISS / MARRY / KILL — INSCRIPTIONS OUVERTES !*`,
      hostJid
    );
  }

  // =========================================================================
  // 11. TU PRÉFÈRES ? (HOT & DILEMMES — TOUT LE GROUPE)
  // =========================================================================
  async startWouldYouRather(groupJid, groupName, args = []) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    let roundCount = 5;
    if (args[0] && /^\d+$/.test(args[0])) {
      roundCount = Math.min(30, Math.max(1, Number(args[0])));
    }

    const pool = WOULD_YOU_RATHER.map((item, idx) => ({ id: `tp-${idx}`, ...item }));
    const items = this.pickFreshItems(groupJid, pool, roundCount, (x) => x.id);

    const session = {
      type: 'tupreferes',
      status: 'waiting_ready',
      groupJid,
      groupName,
      items,
      currentIndex: 0,
      roundVotes: new Map(), // playerJid -> 'A' | 'B'
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.enterReadyLobby(
      session,
      `⚖️ *TU PRÉFÈRES ? (Hot & Dilemmes) PRÉPARÉ !*\n🔢 Manches : *${items.length}* | ⏱️ Vote : *45s*`
    );
  }

  async openMultiplayerLobby(session, header, hostJid) {
    this.sessions.set(session.groupJid, session);
    this.clearTimers(session);

    const rulesBlock = formatRulesMessage(session.type) || '';

    const minP = session.minPlayers || 2;
    const isHot = HOT_GENDER_GAMES.has(session.type);
    const hasHost = Boolean(hostJid && session.participants?.length > 0);
    const hostEntry = hasHost ? session.participants[0] : null;
    if (isHot && hostEntry && !hostEntry.gender) {
      hostEntry.gender = this.playerGenders.get(hostEntry.jid) || null;
    }
    const hostBadge = isHot && hostEntry ? genderBadge(hostEntry.gender) : '';
    const joinLine = isHot
      ? `✋ *Tape \`moi H\` (homme ♂️) ou \`moi F\` (femme ♀️) pour t’inscrire !*\n` +
        (hasHost && !hostEntry?.gender ? `👉 ${mentionTag(hostJid)}, précise ton sexe en tapant *\`H\`* ou *\`F\`* !\n` : '')
      : `✋ *Tape \`moi\` (ou \`je joue\`) pour t’inscrire !*\n`;

    const rosterBlock = hasHost
      ? `👥 *Joueurs inscrits (1/${minP} min) :*\n1. ${mentionTag(hostJid)}${hostBadge}\n\n`
      : `👥 *Joueurs inscrits (0/${minP} min) :*\n_Sois le premier à taper \`moi\` !_\n\n`;

    await this.sendMessage(
      session.groupJid,
      `${header}\n\n${rulesBlock}\n\n` +
        `${rosterBlock}` +
        `━━━━━━━━━━━━━━━━━━\n` +
        `${joinLine}` +
        `🚀 *Une fois au moins ${minP} joueurs inscrits, tape \`prêt\` (ou \`go\`) pour lancer !*`,
      hasHost ? [hostJid] : []
    );

    this.resetLobbyTimer(
      session,
      600,
      `⏰ Partie annulée : pas assez de joueurs ou démarrage non confirmé (10 min d'attente).`
    );
  }

  async promptCurrentKmkPlayer(session) {
    this.resetInactivityTimer(session, 900);
    const active = session.participants[session.turnIndex % session.participants.length];
    const allOthers = session.participants.filter((p) => p.jid !== active.jid);
    const oppGender = active.gender === 'H' ? 'F' : active.gender === 'F' ? 'H' : null;
    // Uniquement des joueurs du sexe opposé (jamais du même sexe)
    const others = oppGender
      ? shuffle(allOthers.filter((p) => p.gender === oppGender))
      : shuffle(allOthers);
    const picks = [];
    const mentions = [active.jid];

    for (const o of others.slice(0, 3)) {
      picks.push(mentionTag(o.jid));
      mentions.push(o.jid);
    }

    if (picks.length < 3) {
      const celebPool =
        oppGender === 'F'
          ? KMK_FEMALE_CELEBRITIES
          : oppGender === 'H'
            ? KMK_MALE_CELEBRITIES
            : KMK_CELEBRITIES;
      const extras = this.pickFreshItems(
        session.groupJid,
        celebPool,
        3 - picks.length,
        (c) => `kmk-${oppGender || 'X'}-${c}`
      );
      for (const celeb of extras) picks.push(`⭐ ${celeb}`);
    }

    await this.sendMessage(
      session.groupJid,
      `💋 *KMK — Tour ${session.turnNumber} pour ${mentionTag(active.jid)} !*\n\n` +
        `Voici tes 3 personnes :\n` +
        `1️⃣ ${picks[0]}\n` +
        `2️⃣ ${picks[1]}\n` +
        `3️⃣ ${picks[2]}\n\n` +
        `👉 Qui tu *Embrasses 💋*, qui tu *Maries 💍* et qui tu *Élimines 💀* ?\n` +
        `_Une fois répondu, tape *\`suivant\`* pour passer au joueur suivant !_`,
      mentions
    );
  }

  async resolvePartyVoteRound(session) {
    if (!session.roundActive) return;
    session.roundActive = false;
    this.clearTimers(session);

    if (session.type === 'jenaijamais') {
      const yesPlayers = [];
      const noPlayers = [];
      for (const [jid, vote] of session.roundVotes.entries()) {
        if (vote === 'oui') {
          yesPlayers.push(jid);
          session.yesCounts.set(jid, (session.yesCounts.get(jid) || 0) + 1);
        } else {
          noPlayers.push(jid);
        }
      }
      const yesList = yesPlayers.length > 0 ? yesPlayers.map(mentionTag).join(', ') : '_Personne 😇_';
      const noList = noPlayers.length > 0 ? noPlayers.map(mentionTag).join(', ') : '_Personne 😈_';

      await this.sendMessage(
        session.groupJid,
        `📊 *Résultats de la manche :*\n` +
          `😈 *Déjà fait (${yesPlayers.length}) :* ${yesList}\n` +
          `😇 *Jamais (${noPlayers.length}) :* ${noList}`,
        [...yesPlayers, ...noPlayers]
      );
    } else if (session.type === 'quiest') {
      const tally = new Map();
      for (const targetJid of session.roundVotes.values()) {
        tally.set(targetJid, (tally.get(targetJid) || 0) + 1);
      }
      const sorted = [...tally.entries()].sort((a, b) => b[1] - a[1]);
      if (sorted.length === 0) {
        await this.sendMessage(session.groupJid, `⏰ Aucun vote reçu pour cette manche !`);
      } else {
        const mentions = sorted.map(([jid]) => jid);
        const lines = sorted.map(
          ([jid, count], idx) => `${MEDALS[idx] || '•'} ${mentionTag(jid)} — *${count} vote${count > 1 ? 's' : ''}*`
        );
        await this.sendMessage(
          session.groupJid,
          `👀 *Verdict du groupe :*\n${lines.join('\n')}`,
          mentions
        );
      }
    } else if (session.type === 'tupreferes') {
      const aVoters = [];
      const bVoters = [];
      for (const [jid, vote] of session.roundVotes.entries()) {
        if (vote === 'A') aVoters.push(jid);
        else bVoters.push(jid);
      }
      const total = aVoters.length + bVoters.length;
      const pctA = total > 0 ? Math.round((aVoters.length / total) * 100) : 0;
      const pctB = total > 0 ? 100 - pctA : 0;

      await this.sendMessage(
        session.groupJid,
        `⚖️ *Résultats du vote (${total} vote${total > 1 ? 's' : ''}) :*\n` +
          `🅰️ *${pctA}%* (${aVoters.length}) ${aVoters.length > 0 ? '— ' + aVoters.map(mentionTag).join(', ') : ''}\n` +
          `🅱️ *${pctB}%* (${bVoters.length}) ${bVoters.length > 0 ? '— ' + bVoters.map(mentionTag).join(', ') : ''}`,
        [...aVoters, ...bVoters]
      );
    }

    this.scheduleNextRound(session);
  }

  // =========================================================================
  // 13. LOUP-GAROU DE THIERCELIEUX (MIN 4 JOUEURS — RÔLES SECRETS EN MP)
  // =========================================================================
  async startWerewolf(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    if (this.hasActiveGame(groupJid)) {
      await this.sendMessage(
        groupJid,
        `⚠️ Une partie est déjà en cours ! Tape *${config.prefix}stop* pour l'arrêter.`
      );
      return;
    }

    const cleanHost = hostJid ? String(hostJid).replace(/:\d+@/, '@') : null;
    const dmJid = cleanHost ? String(hostAltJid || hostJid).replace(/:\d+@/, '@') : null;
    const session = {
      type: 'loupgarou',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 4,
      participants: cleanHost ? [{ jid: cleanHost, dmJid, name: hostName }] : [],
      players: [],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.openMultiplayerLobby(
      session,
      `🐺 *LOUP-GAROU — INSCRIPTIONS OUVERTES !* _(min 4 joueurs)_`,
      cleanHost
    );
  }

  // =========================================================================
  // 14. L'INFILTRÉ (MIN 3 JOUEURS — MOTS SECRETS EN MP, CIVILS VS INFILTRÉ)
  // =========================================================================
  async startInfiltre(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    if (this.hasActiveGame(groupJid)) {
      await this.sendMessage(
        groupJid,
        `⚠️ Une partie est déjà en cours ! Tape *${config.prefix}stop* pour l'arrêter.`
      );
      return;
    }

    const cleanHost = hostJid ? String(hostJid).replace(/:\d+@/, '@') : null;
    const dmJid = cleanHost ? String(hostAltJid || hostJid).replace(/:\d+@/, '@') : null;
    const session = {
      type: 'infiltre',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 3,
      participants: cleanHost ? [{ jid: cleanHost, dmJid, name: hostName }] : [],
      players: [],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    await this.openMultiplayerLobby(
      session,
      `🕵️‍♂️ *L’INFILTRÉ — INSCRIPTIONS OUVERTES !* _(min 3 joueurs)_`,
      cleanHost
    );
  }

  async handlePrivateGameMessage({ senderJid, senderAltJid = '', text }) {
    for (const session of this.sessions.values()) {
      if (session.status !== 'active') continue;
      if (session.type === 'loupgarou') {
        const handled = await this.werewolf.handlePrivateMessage(session, senderJid, senderAltJid, text);
        if (handled) return true;
      } else if (session.type === 'confession' || session.type === 'compatibilite') {
        const handled = await this.spicy.handlePrivateMessage(session, senderJid, senderAltJid, text);
        if (handled) return true;
      } else if (session.type === 'bluff' || session.type === '2verites') {
        const handled = await this.newGames.handlePrivateMessage(session, senderJid, senderAltJid, text);
        if (handled) return true;
      } else if (session.type === 'thermo') {
        const handled = await this.extraGames.handleThermoDM(session, senderJid, senderAltJid, text);
        if (handled) return true;
      } else if (session.type === 'match') {
        const handled = await this.extraGames.handleMatchDM(session, senderJid, senderAltJid, text);
        if (handled) return true;
      } else if (session.type === 'pfc') {
        const handled = await this.extraGames.handlePfcMessage(session, senderJid, text, null, true);
        if (handled) return true;
      }
    }
    return false;
  }

  // =========================================================================
  // 15-19. LES 5 NOUVEAUX JEUX 18+ (CONFESSION, BOUTEILLE, COMPATIBILITÉ, FLAG, CHRONO)
  // =========================================================================
  async startConfession(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    if (this.hasActiveGame(groupJid)) {
      await this.sendMessage(groupJid, `⚠️ Une partie est déjà en cours ! Tape *${config.prefix}stop* pour l'arrêter.`);
      return;
    }
    const cleanHost = String(hostJid || '').replace(/:\d+@/, '@');
    const dmJid = String(hostAltJid || hostJid || '').replace(/:\d+@/, '@');
    const session = {
      type: 'confession',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 3,
      participants: [{ jid: cleanHost, dmJid, name: hostName }],
      players: [],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };
    await this.openMultiplayerLobby(session, `💌 *CONFESSIONS ANONYMES 18+ — INSCRIPTIONS !* _(min 3 joueurs)_`, cleanHost);
  }

  async startBottle(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    if (this.hasActiveGame(groupJid)) {
      await this.sendMessage(groupJid, `⚠️ Une partie est déjà en cours ! Tape *${config.prefix}stop* pour l'arrêter.`);
      return;
    }
    const cleanHost = String(hostJid || '').replace(/:\d+@/, '@');
    const dmJid = String(hostAltJid || hostJid || '').replace(/:\d+@/, '@');
    const session = {
      type: 'bouteille',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 2,
      participants: [{ jid: cleanHost, dmJid, name: hostName }],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };
    await this.openMultiplayerLobby(session, `🍾 *LA BOUTEILLE HOT — INSCRIPTIONS !* _(min 2 joueurs)_`, cleanHost);
  }

  async startCompatibility(groupJid, groupName, hostJid, hostName, hostAltJid = '', opponentJid = null) {
    if (this.hasActiveGame(groupJid)) {
      await this.sendMessage(groupJid, `⚠️ Une partie est déjà en cours ! Tape *${config.prefix}stop* pour l'arrêter.`);
      return;
    }
    const cleanHost = String(hostJid || '').replace(/:\d+@/, '@');
    const dmJid = String(hostAltJid || hostJid || '').replace(/:\d+@/, '@');
    const participants = [{ jid: cleanHost, dmJid, name: hostName, gender: this.playerGenders.get(cleanHost) || null }];
    if (opponentJid && opponentJid !== cleanHost) {
      const cleanOpp = String(opponentJid).replace(/:\d+@/, '@');
      participants.push({
        jid: cleanOpp,
        dmJid: cleanOpp,
        name: cleanOpp.split('@')[0],
        gender: this.playerGenders.get(cleanOpp) || null,
      });
    }
    const session = {
      type: 'compatibilite',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 2,
      participants,
      players: [],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };
    if (participants.length === 2) {
      const missing = participants.filter((p) => !p.gender);
      const genderHint =
        missing.length > 0
          ? `\n👉 Précisez votre sexe (*\`H\`* ou *\`F\`*) : ${missing.map((p) => mentionTag(p.jid)).join(', ')}`
          : '';
      await this.enterReadyLobby(
        session,
        `🔥 *COMPATIBILITÉ AU LIT PRÉPARÉE !* _(duo mixte ♂️ + ♀️)_\n💑 ${mentionTag(participants[0].jid)}${genderBadge(participants[0].gender)} ❤️ ${mentionTag(participants[1].jid)}${genderBadge(participants[1].gender)}${genderHint}`,
        participants.map((p) => p.jid)
      );
    } else {
      await this.openMultiplayerLobby(session, `🔥 *COMPATIBILITÉ AU LIT — INSCRIPTIONS !* _(1 ♂️ + 1 ♀️)_`, cleanHost);
    }
  }

  async startFlagGame(groupJid, groupName, args = []) {
    if (this.hasActiveGame(groupJid)) {
      await this.sendMessage(groupJid, `⚠️ Une partie est déjà en cours ! Tape *${config.prefix}stop* pour l'arrêter.`);
      return;
    }
    const countArg = args.find((a) => /^\d+$/.test(a));
    const count = Math.min(30, Math.max(3, Number(countArg) || 6));
    await this.ensureRecentQuestionsLoaded();
    const flagPool = FLAG_PROMPTS.map((text, idx) => ({ id: `flag-${idx}`, text }));
    const items = this.pickFreshItems(groupJid, flagPool, count, (x) => x.id).map((x) => x.text);
    const session = {
      type: 'flag',
      status: 'waiting_ready',
      groupJid,
      groupName,
      items,
      currentIndex: 0,
      roundVotes: new Map(),
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };
    await this.enterReadyLobby(
      session,
      `🚦 *GREEN FLAG / RED FLAG 18+ PRÉPARÉ !*\n🔢 Manches : *${items.length}* | ⏱️ Vote : *45s*`
    );
  }

  async startChrono(groupJid, groupName, hostJid, hostName, hostAltJid = '') {
    if (this.hasActiveGame(groupJid)) {
      await this.sendMessage(groupJid, `⚠️ Une partie est déjà en cours ! Tape *${config.prefix}stop* pour l'arrêter.`);
      return;
    }
    const cleanHost = String(hostJid || '').replace(/:\d+@/, '@');
    const dmJid = String(hostAltJid || hostJid || '').replace(/:\d+@/, '@');
    const session = {
      type: 'chrono',
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 2,
      participants: [{ jid: cleanHost, dmJid, name: hostName }],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };
    await this.openMultiplayerLobby(session, `⚡ *CHRONO EXPRESS HOT — INSCRIPTIONS !* _(min 2 joueurs)_`, cleanHost);
  }

  // =========================================================================
  // 20. TOURNOI MULTI-JEUX À ÉLIMINATION DIRECTE (!tournoi [multi|quiz|calcul|rapide])
  // =========================================================================
  async startTournament(groupJid, groupName, hostJid, hostName, args = []) {
    if (!(await this.ensureGameAllowed(groupJid, 'tournoi'))) return;
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    const cleanArgs = (args || []).map((a) => normalizeText(a));
    const mode = cleanArgs.some((a) => ['calcul', 'math', 'maths'].includes(a))
      ? 'calcul'
      : cleanArgs.some((a) => ['quiz', 'quizz'].includes(a))
        ? 'quiz'
        : 'multi';
    const quickMode = cleanArgs.some((a) => ['rapide', 'express', 'court'].includes(a));
    const cleanHost = String(hostJid || '').replace(/:\d+@/, '@');

    const session = {
      type: 'tournoi',
      mode,
      quickMode,
      status: 'waiting_ready',
      groupJid,
      groupName,
      minPlayers: 4,
      participants: [{ jid: cleanHost, name: hostName }],
      scores: new Map(),
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    const modeTitle =
      mode === 'calcul'
        ? 'Calcul Mental'
        : mode === 'quiz'
          ? 'Spécial Quiz'
          : 'Multi-Jeux (5 Épreuves)';

    await this.openMultiplayerLobby(
      session,
      `🏟️ *MINI-TOURNOI ${modeTitle.toUpperCase()} — INSCRIPTIONS !* _(min 4 joueurs)_`,
      cleanHost
    );
  }

  /**
   * Lance directement un tableau de duels 1v1 entre les joueurs inscrits au Tournoi Hebdomadaire.
   */
  async startWeeklyDuels(groupJid, groupName, competitors = [], { mode = 'multi', phaseLabel = '', quickMode = false } = {}) {
    if (!(await this.ensureNoActiveGame(groupJid))) return false;
    if (!Array.isArray(competitors) || competitors.length < 2) {
      await this.sendMessage(
        groupJid,
        `⚠️ Il faut au moins *2 joueurs inscrits* au tournoi (\`!hebdo moi\`) pour lancer les duels 1v1 !`
      );
      return false;
    }

    const session = {
      type: 'tournoi',
      mode: ['calcul', 'quiz'].includes(mode) ? mode : 'multi',
      quickMode: Boolean(quickMode),
      isWeeklyDuel: true,
      weeklyPhaseLabel: phaseLabel || '',
      status: 'active',
      groupJid,
      groupName,
      minPlayers: 2,
      participants: competitors.map((c) => ({ jid: c.jid, name: c.name })),
      scores: new Map(),
      roundActive: true,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    this.sessions.set(groupJid, session);
    await this.tournament.launchTournament(session);
    return true;
  }

  /**
   * Lance la Grande Finale Mensuelle 1v1 opposant les 4 vainqueurs des Tournois Hebdomadaires de la saison.
   */
  async startMonthlyChampionsFinale(
    groupJid,
    groupName,
    competitors = [],
    { mode = 'quiz', seasonName = '' } = {}
  ) {
    if (!(await this.ensureNoActiveGame(groupJid))) return false;
    if (!Array.isArray(competitors) || competitors.length < 2) {
      await this.sendMessage(
        groupJid,
        `⚠️ Il faut au moins *2 Champions Hebdo* (ou joueurs classés cette saison) pour lancer la *Grande Finale Mensuelle* !`
      );
      return false;
    }

    const session = {
      type: 'tournoi',
      mode: ['calcul', 'quiz'].includes(mode) ? mode : 'multi',
      quickMode: false,
      isMonthlyFinale: true,
      seasonName: seasonName || 'Saison',
      status: 'active',
      groupJid,
      groupName,
      minPlayers: 2,
      participants: competitors.slice(0, 4).map((c) => ({ jid: c.jid, name: c.name })),
      scores: new Map(),
      roundActive: true,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    this.sessions.set(groupJid, session);
    await this.tournament.launchTournament(session);
    return true;
  }

  // =========================================================================
  // 7. ACTION OU VÉRITÉ (MULTI-JOUEURS HOT — MIN 2 JOUEURS)
  // =========================================================================
  async startTruthOrDare(groupJid, groupName, hostJid, hostName) {
    if (!(await this.ensureNoActiveGame(groupJid))) return;

    const session = {
      type: 'voa',
      status: 'waiting_ready',
      groupJid,
      groupName,
      participants: [{ jid: hostJid, name: hostName }],
      turnIndex: 0,
      turnNumber: 1,
      awaitingChoice: true, // true = attend "verite"/"action", false = attend validation par un autre joueur ou joker
      currentTarget: null, // { jid, name } — joueur qui doit exécuter le défi en cours (peut changer via Joker)
      previousPlayer: null, // { jid, name } — joueur du tour précédent (pour Joker Renvoi)
      currentPrompt: null, // { id, type, prompt }
      usedJokers: new Map(), // playerJid -> nb de jokers utilisés (1 normal, 2 Top 3, 3 Top 3 Groupe+Global)
      globalImmuneUsed: new Set(), // #1 Global : 1 immunité contre Joker Cible par partie
      randomBag: shuffle(['verite', 'action', 'verite', 'action']),
      lastChoiceByPlayer: new Map(), // playerJid -> 'verite' | 'action'
      scores: new Map(),
      currentIndex: 1,
      roundActive: false,
      startedAt: new Date(),
      roundTimer: null,
      hintTimer: null,
      nextRoundTimer: null,
    };

    this.sessions.set(groupJid, session);
    this.clearTimers(session);

    const rulesBlock = formatRulesMessage('voa') || '';
    const hostGender = this.playerGenders.get(hostJid) || null;
    session.participants[0].gender = hostGender;

    await this.sendMessage(
      groupJid,
      `🔥 *ACTION OU VÉRITÉ — INSCRIPTIONS OUVERTES !*\n\n` +
        `${rulesBlock}\n\n` +
        `👥 *Joueurs inscrits (1/2 min) :*\n` +
        `1. ${mentionTag(hostJid)}${genderBadge(hostGender)}\n\n` +
        `━━━━━━━━━━━━━━━━━━\n` +
        `✋ *Tape \`moi H\` (homme ♂️) ou \`moi F\` (femme ♀️) pour t’inscrire !*\n` +
        (!hostGender ? `👉 ${mentionTag(hostJid)}, précise ton sexe en tapant *\`H\`* ou *\`F\`* !\n` : '') +
        `🚀 *Une fois au moins 2 joueurs inscrits, tape \`prêt\` (ou \`go\`) pour lancer !*`,
      [hostJid]
    );

    this.resetLobbyTimer(
      session,
      600,
      `⏰ Partie d'Action ou Vérité annulée : pas assez de joueurs ou démarrage non confirmé (10 min d'attente).`
    );
  }

  async joinTruthOrDare(groupJid, playerJid, playerName, playerAltJid = '', explicitGender = null) {
    const session = this.sessions.get(groupJid);
    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    const dmJid = String(playerAltJid || clean || '').replace(/:\d+@/, '@');

    if (!session) {
      await this.sendMessage(
        groupJid,
        `ℹ️ Aucune partie en cours dans ce groupe. Tape *aide* pour en lancer une !`
      );
      return false;
    }

    // 1. Jeux ouverts à tout le groupe (pas besoin d'inscription)
    const openGames = new Set([
      'quiz', 'devinette', 'pendu', 'anagramme', 'calcul', 'blindtest', 'justeprix',
      'motus', 'emojimystere', 'memoire', 'bac', 'paroles',
      'tupreferes', 'flag',
    ]);
    if (openGames.has(session.type)) {
      await this.sendMessage(
        groupJid,
        `🎉 Bienvenue ${mentionTag(clean)} ! Ce jeu est ouvert à tout le monde : envoie directement tes réponses dans le groupe !`,
        [clean]
      );
      return true;
    }

    // 2. Jeux 1v1 ou solo déjà complets
    if (['morpion', 'puissance4', 'pfc', 'quitte'].includes(session.type)) {
      await this.sendMessage(
        groupJid,
        `ℹ️ ${mentionTag(clean)}, cette partie est un jeu solo ou 1v1 déjà en cours ! Tu pourras jouer la suivante.`,
        [clean]
      );
      return true;
    }

    // 3. Pari de groupe : il suffit de miser son camp
    if (session.type === 'pari') {
      if (session.mode === 'vs' || session.phase === 'duel_playing') {
        await this.sendMessage(
          groupJid,
          `⚔️ ${mentionTag(clean)}, le duel est déjà lancé ! Tu pourras participer au prochain pari.`,
          [clean]
        );
      } else {
        await this.sendMessage(
          groupJid,
          `🎟️ ${mentionTag(clean)}, les paris sont ouverts ! Écris simplement ton camp (*rouge*/*noir*, *pair*/*impair* ou *1*/*2*) pour entrer avec ta mise.`,
          [clean]
        );
      }
      return true;
    }

    if (!LOBBY_GAME_TYPES.has(session.type) && !Array.isArray(session.participants) && !Array.isArray(session.players) && !Array.isArray(session.alive)) {
      await this.sendMessage(
        groupJid,
        `ℹ️ Aucune partie à inscription en cours. Lance *${config.prefix}voa*, *${config.prefix}lg*, *${config.prefix}chaine* ou *${config.prefix}kmk* !`
      );
      return false;
    }

    const isHot = HOT_GENDER_GAMES.has(session.type);
    if (explicitGender) {
      this.playerGenders.set(clean, explicitGender);
    }

    if (!Array.isArray(session.participants)) session.participants = [];

    const alreadyIn =
      session.participants.some((p) => p.jid === clean) ||
      (Array.isArray(session.players) && session.players.some((p) => p.jid === clean)) ||
      (Array.isArray(session.alive) && session.alive.some((p) => p.jid === clean));

    if (alreadyIn) {
      const existing = session.participants.find((p) => p.jid === clean);
      if (isHot && explicitGender && existing) {
        existing.gender = explicitGender;
        await this.sendMessage(
          groupJid,
          `✅ ${mentionTag(clean)}, ton sexe est enregistré : *${explicitGender === 'H' ? 'Homme ♂️' : 'Femme ♀️'}* !`,
          [clean]
        );
        return true;
      }
      const total = Math.max(session.participants.length, session.players?.length || 0, session.alive?.length || 0);
      await this.sendMessage(
        groupJid,
        `ℹ️ ${mentionTag(clean)}, tu es déjà dans la partie ! (${total} joueur${total > 1 ? 's' : ''})`,
        [clean]
      );
      return true;
    }

    const resolvedGender = explicitGender || this.playerGenders.get(clean) || null;
    const newEntry = { jid: clean, dmJid, name: playerName, gender: resolvedGender };

    // Ajout dans les listes utilisées par la partie (en salle d'attente OU en cours de partie !)
    session.participants.push(newEntry);

    if (session.status === 'active') {
      if (session.type === 'loupgarou' && Array.isArray(session.players)) {
        session.players.push({ ...newEntry, role: 'villageois', alive: true });
        await this.sendMessage(
          dmJid,
          `🐺 Tu rejoins la partie de *Loup-Garou* en cours ! Ton rôle secret : *Villageois* 👨‍🌾. Démasque les loups !`
        ).catch(() => {});
      } else if (session.type === 'infiltre' && Array.isArray(session.players)) {
        session.players.push({ ...newEntry, role: 'civil', alive: true });
        if (session.civilWord) {
          await this.sendMessage(
            dmJid,
            `🕵️‍♂️ Tu rejoins *L'Infiltré* en cours ! Tu es *Civil* — ton mot secret est : *${session.civilWord}*.`
          ).catch(() => {});
        }
      } else {
        if (Array.isArray(session.players) && !session.players.some((p) => p.jid === clean)) {
          session.players.push({ ...newEntry, alive: true });
        }
        if (Array.isArray(session.alive) && !session.alive.some((p) => p.jid === clean)) {
          if (session.type === 'des') {
            const dice = [1, 2, 3].map(() => Math.floor(Math.random() * 6) + 1);
            session.alive.push({ ...newEntry, dice });
            await this.sendMessage(dmJid, `🎲 Tu rejoins *Dés Menteurs* ! Tes 3 dés secrets : *${dice.join(' - ')}*`).catch(() => {});
          } else {
            session.alive.push({ ...newEntry });
          }
        }
        if (Array.isArray(session.qualifPlayers) && !session.qualifPlayers.some((p) => p.jid === clean)) {
          session.qualifPlayers.push({ ...newEntry });
        }
      }
    }

    if (session.status === 'waiting_ready') {
      this.resetLobbyTimer(
        session,
        600,
        `⏰ Partie annulée : démarrage non confirmé après 10 min d'inactivité.`
      );
    }
    const activeList =
      session.status === 'active'
        ? (Array.isArray(session.alive) && session.alive.length > 0
            ? session.alive
            : Array.isArray(session.players) && session.players.length > 0
              ? session.players
              : session.participants)
        : session.participants;
    const count = activeList.length;
    const minP = session.minPlayers || 2;
    const missing = Math.max(0, minP - count);
    const genderAsk =
      isHot && !resolvedGender
        ? `\n👉 ${mentionTag(clean)}, précise ton sexe en tapant *\`H\`* (homme ♂️) ou *\`F\`* (femme ♀️) !`
        : '';
    const readyHint =
      count >= minP
        ? `\n🚀 Vous êtes *${count} joueurs* — un inscrit peut taper *\`prêt\`* (ou *\`go\`*) quand vous voulez commencer !`
        : `\n⏳ Encore *${missing} joueur${missing > 1 ? 's' : ''}* minimum requis (${count}/${minP}).`;

    const gameNames = {
      voa: 'Action ou Vérité',
      loupgarou: 'Loup-Garou 🐺',
      infiltre: 'L’Infiltré 🕵️‍♂️',
      confession: 'Confessions Anonymes 💌',
      bouteille: 'La Bouteille Hot 🍾',
      compatibilite: 'Compatibilité au Lit 🔥',
      chrono: 'Chrono Express Hot ⚡',
      jenaijamais: 'Je n’ai jamais',
      quiest: 'Qui est le plus susceptible',
      kmk: 'Kiss / Marry / Kill',
      qpc: 'Questions pour un Champion 🏆',
      bluff: 'Duel de Bluff 🎭',
      tournoi: 'le Tournoi 🏟️',
      chaine: 'Chaîne de Mots 🔗',
      bombe: 'La Bombe 💣',
      des: 'Dés Menteurs 🎲',
      proces: 'Le Procès Hot ⚖️',
      thermo: 'Thermomètre du Désir 🌡️',
      match: 'Match Secret 💘',
      cadavre: 'Cadavre Exquis 📖',
      motsinterdits: 'Mots Interdits 🚫',
    };
    const label = gameNames[session.type] || 'la partie';

    if (session.status === 'active') {
      await this.sendMessage(
        groupJid,
        `🎉 ${mentionTag(clean)} entre dans ${label} en cours ! (*${count} joueurs* en lice)${genderAsk}`,
        [clean]
      );
      return true;
    }

    const list = session.participants
      .map((p, idx) => `${idx + 1}. ${mentionTag(p.jid)}${isHot ? genderBadge(p.gender) : ''}`)
      .join('\n');

    await this.sendMessage(
      groupJid,
      `✅ ${mentionTag(clean)} a rejoint ${label} !\n\n` +
        `👥 *Inscrits (${count}) :*\n${list}` +
        genderAsk +
        readyHint,
      session.participants.map((p) => p.jid)
    );
    return true;
  }

  async promptCurrentVoaPlayer(session) {
    session.awaitingChoice = true;
    this.resetInactivityTimer(session, 480);

    const player = session.participants[session.turnIndex % session.participants.length];
    const mustDoAction = session.lastChoiceByPlayer?.get(player.jid) === 'verite';
    const promptLine = mustDoAction
      ? `⚠️ Tu as pris *Vérité* au tour précédent → ce tour-ci, *ACTION obligatoire* 🔥 ! Tape *action* !`
      : `👉 Choisis : tape *vérité*, *action* ou *hasard* !`;

    await this.sendMessage(
      session.groupJid,
      `🔥 *Tour ${session.turnNumber} — C’est à ${mentionTag(player.jid)} !*\n\n${promptLine}`,
      [player.jid]
    );
  }

  async handleTruthOrDareMove(session, playerJid, playerName, text, mentionedJids = [], messageKey = null) {
    const norm = normalizeText(text);

    // Permet à de nouveaux joueurs de rejoindre même en cours de partie
    if (JOIN_KEYWORDS.has(norm)) {
      return this.joinTruthOrDare(session.groupJid, playerJid, playerName);
    }

    const currentPlayer = session.participants[session.turnIndex % session.participants.length];

    if (session.awaitingChoice) {
      let chosenType = null;
      let wasRandom = false;
      if (
        norm === 'verite' ||
        norm === 'v' ||
        norm === 'truth' ||
        /^(?:je prends |une |je choisis |va pour )?verite(?:\s+(?:stp|svp|please))?$/.test(norm)
      ) {
        chosenType = 'verite';
      } else if (
        norm === 'action' ||
        norm === 'a' ||
        norm === 'dare' ||
        /^(?:je prends |une |je choisis |va pour )?action(?:\s+(?:stp|svp|please))?$/.test(norm)
      ) {
        chosenType = 'action';
      } else if (
        ['hasard', 'au hasard', 'h', 'random', 'aleatoire', 'alea', 'surprise', 'n importe'].includes(norm) ||
        /^(?:au )?hasard(?:\s+(?:stp|svp|please))?$/.test(norm)
      ) {
        wasRandom = true;
        if (!session.randomBag || session.randomBag.length === 0) {
          session.randomBag = shuffle(['verite', 'action', 'verite', 'action']);
        }
        chosenType = session.randomBag.pop();
      }

      if (!chosenType) return false;
      if (playerJid !== currentPlayer.jid) {
        await this.sendMessage(
          session.groupJid,
          `⏳ C'est au tour de ${mentionTag(currentPlayer.jid)} de choisir !`,
          [currentPlayer.jid]
        );
        return true;
      }

      // Règle : impossible de choisir Vérité deux fois de suite pour un même joueur (Action illimitée)
      const lastChoice = session.lastChoiceByPlayer?.get(playerJid);
      if (lastChoice === 'verite') {
        if (!wasRandom && chosenType === 'verite') {
          await this.sendMessage(
            session.groupJid,
            `🚫 ${mentionTag(playerJid)}, tu ne peux pas choisir *Vérité* deux fois de suite !\n👉 Tape *\`action\`* 🔥 pour ce tour !`,
            [playerJid]
          );
          return true;
        }
        chosenType = 'action';
      }

      session.lastChoiceByPlayer?.set(playerJid, chosenType);
      session.awaitingChoice = false;
      session.currentTarget = { jid: currentPlayer.jid, name: playerName || currentPlayer.name };
      session.currentApprovals = new Set();
      session.currentRejections = new Set();
      this.resetInactivityTimer(session, 480);

      const recentIds = this.getRecentIds(session.groupJid);
      const picked = await scoreRepository.getVoaPrompt(chosenType, recentIds);
      this.rememberQuestionId(session.groupJid, picked.id);

      const personalized = personalizeVoaPrompt(picked.prompt, currentPlayer, session.participants);
      session.currentPrompt = { ...picked, prompt: personalized.text };

      const vip = await scoreRepository.getPlayerVipStatus(session.groupJid, currentPlayer.jid);
      const usedCount = session.usedJokers.get(currentPlayer.jid) || 0;
      const remainingJokers = Math.max(0, vip.maxJokers - usedCount);

      const prefixRandom = wasRandom ? '🎲 *Hasard →* ' : '';
      const header =
        picked.type === 'verite'
          ? `${prefixRandom}💬 *VÉRITÉ pour ${mentionTag(currentPlayer.jid)} :*`
          : `${prefixRandom}🔥 *ACTION pour ${mentionTag(currentPlayer.jid)} :*`;

      const mentions = [...new Set([currentPlayer.jid, ...personalized.extraMentions])];

      const jokerHint =
        remainingJokers > 0
          ? `\n🃏 _Jokers restants (${remainingJokers}/${vip.maxJokers}) : \`joker renvoi\` 🔄 | \`joker cible @ami\` 🎯 | \`joker bouclier\` 🛡️_`
          : '';

      const neededVotes = session.participants.length >= 3 ? 2 : 1;
      await this.sendMessage(
        session.groupJid,
        `${header}\n\n_${personalized.text}_\n\n` +
          `✅ _Vote du groupe : *${neededVotes} autre${neededVotes > 1 ? 's' : ''} joueur${neededVotes > 1 ? 's' : ''}* doi${neededVotes > 1 ? 'vent' : 't'} taper *\`valide\`*. Tu peux passer sans gage ; deux votes *\`non valide\`* annulent aussi le défi !_` +
          jokerHint,
        mentions
      );
      return true;
    }

    // --- PHASE D'EXÉCUTION : JOKERS, VALIDATION PAR UN AUTRE JOUEUR, OU REFUS ---
    const target = session.currentTarget || currentPlayer;

    // 1. Cartes Joker (uniquement utilisables par le joueur ciblé, 1 fois par partie)
    if (norm.startsWith('joker') || norm === 'bouclier' || norm === 'renvoi') {
      if (playerJid !== target.jid) {
        await this.sendMessage(
          session.groupJid,
          `⏳ Seul ${mentionTag(target.jid)} peut utiliser un Joker sur ce défi !`,
          [target.jid]
        );
        return true;
      }

      const vip = await scoreRepository.getPlayerVipStatus(session.groupJid, playerJid);
      const usedCount = session.usedJokers.get(playerJid) || 0;
      if (usedCount >= vip.maxJokers) {
        await this.sendMessage(
          session.groupJid,
          `🚫 ${mentionTag(playerJid)}, tu as déjà utilisé ${vip.maxJokers > 1 ? `tes ${vip.maxJokers} Jokers` : 'ton unique Joker'} dans cette partie !`,
          [playerJid]
        );
        return true;
      }

      // 🛡️ Joker Bouclier : esquive sans pénalité et passe au tour suivant
      if (norm.includes('bouclier') || norm.includes('shield')) {
        session.usedJokers.set(playerJid, usedCount + 1);
        await this.reactMessage(session.groupJid, messageKey, '🛡️');
        await this.sendMessage(
          session.groupJid,
          `🛡️ *JOKER BOUCLIER activé par ${mentionTag(playerJid)} !* (${usedCount + 1}/${vip.maxJokers})\nDéfi esquivé sans pénalité — on passe au tour suivant !`,
          [playerJid]
        );
        session.previousPlayer = currentPlayer;
        session.turnIndex = (session.turnIndex + 1) % session.participants.length;
        session.turnNumber += 1;
        session.currentIndex = session.turnNumber;
        await this.promptCurrentVoaPlayer(session);
        return true;
      }

      // 🔄 Joker Renvoi : renvoie le défi au joueur précédent
      if (norm.includes('renvoi') || norm.includes('miroir')) {
        if (!session.previousPlayer || session.previousPlayer.jid === playerJid) {
          await this.sendMessage(
            session.groupJid,
            `⚠️ Impossible d'utiliser *Joker Renvoi* maintenant (aucun joueur précédent valide). Ton Joker n'est pas consommé !`
          );
          return true;
        }
        session.usedJokers.set(playerJid, usedCount + 1);
        const prevTarget = session.previousPlayer;
        session.currentTarget = prevTarget;
        this.resetInactivityTimer(session, 480);
        await this.reactMessage(session.groupJid, messageKey, '🔄');
        await this.sendMessage(
          session.groupJid,
          `🔄 *JOKER RENVOI activé par ${mentionTag(playerJid)} !* (${usedCount + 1}/${vip.maxJokers})\n\n` +
            `🔥 Le défi est renvoyé à ${mentionTag(prevTarget.jid)} :\n` +
            `_${session.currentPrompt?.prompt || ''}_\n\n` +
            `✅ _Un autre joueur tape *\`valide\`* une fois fait pour passer au tour suivant !_`,
          [playerJid, prevTarget.jid]
        );
        this.sendMoodSticker(session.groupJid, 'rire');
        return true;
      }

      // 🎯 Joker Cible @ami : transfère le défi à un autre inscrit mentionné
      if (norm.includes('cible')) {
        const chosenJid = mentionedJids.find((j) => j !== playerJid);
        const chosenParticipant = session.participants.find((p) => p.jid === chosenJid);
        if (!chosenParticipant) {
          await this.sendMessage(
            session.groupJid,
            `🎯 Mentionne un *autre joueur inscrit* ! Exemple : *\`joker cible @ami\`* (ton Joker n'est pas consommé).`
          );
          return true;
        }

        // Avantage #1 Global : Immunité 1 fois par partie contre Joker Cible !
        const targetVip = await scoreRepository.getPlayerVipStatus(
          session.groupJid,
          chosenParticipant.jid
        );
        if (targetVip.isGlobalFirst && !session.globalImmuneUsed.has(chosenParticipant.jid)) {
          session.globalImmuneUsed.add(chosenParticipant.jid);
          session.usedJokers.set(playerJid, usedCount + 1);
          await this.reactMessage(session.groupJid, messageKey, '👑');
          await this.sendMessage(
            session.groupJid,
            `👑 *IMMUNITÉ DU #1 GLOBAL !*\n` +
              `${mentionTag(chosenParticipant.jid)} (🌟 #1 Global) bloque automatiquement le *Joker Cible* de ${mentionTag(playerJid)} !\n` +
              `🔥 Le défi reste donc pour ${mentionTag(playerJid)} !`,
            [chosenParticipant.jid, playerJid]
          );
          return true;
        }

        session.usedJokers.set(playerJid, usedCount + 1);
        session.currentTarget = chosenParticipant;
        this.resetInactivityTimer(session, 480);
        await this.reactMessage(session.groupJid, messageKey, '🎯');
        await this.sendMessage(
          session.groupJid,
          `🎯 *JOKER CIBLE activé par ${mentionTag(playerJid)} !* (${usedCount + 1}/${vip.maxJokers})\n\n` +
            `🔥 Le défi est transféré à ${mentionTag(chosenParticipant.jid)} :\n` +
            `_${session.currentPrompt?.prompt || ''}_\n\n` +
            `✅ _Un autre joueur tape *\`valide\`* une fois fait pour passer au tour suivant !_`,
          [playerJid, chosenParticipant.jid]
        );
        return true;
      }

      await this.sendMessage(
        session.groupJid,
        `🃏 *Cartes Joker disponibles (1 seule par partie) :*\n` +
          `• \`joker renvoi\` 🔄 — renvoie le défi au joueur précédent\n` +
          `• \`joker cible @ami\` 🎯 — transfère le défi à un autre inscrit\n` +
          `• \`joker bouclier\` 🛡️ — esquive le défi sans pénalité`
      );
      return true;
    }

    // 2. Vote de validation par le groupe (1 voix à 2 joueurs, 2 voix dès 3+ joueurs)
    if (VOA_VALIDATE_KEYWORDS.has(norm)) {
      if (playerJid === target.jid) {
        await this.reactMessage(session.groupJid, messageKey, '🚫');
        await this.sendMessage(
          session.groupJid,
          `🚫 ${mentionTag(playerJid)}, tu ne peux pas t'auto-valider !\n👉 Le groupe peut taper *\`valide\`* pour confirmer le défi ; tu peux aussi le passer sans gage.`,
          [playerJid]
        );
        return true;
      }

      if (!session.currentApprovals) session.currentApprovals = new Set();
      session.currentApprovals.add(playerJid);
      const neededVotes = session.participants.length >= 3 ? 2 : 1;

      await this.reactMessage(session.groupJid, messageKey, '✅');
      if (session.currentApprovals.size < neededVotes) {
        await this.sendMessage(
          session.groupJid,
          `🗳️ Validation *${session.currentApprovals.size}/${neededVotes}* par ${mentionTag(playerJid)} ! Encore *1 autre joueur* doit taper *\`valide\`* pour confirmer le défi de ${mentionTag(target.jid)}.`,
          [playerJid, target.jid]
        );
        return true;
      }

      await this.sendMessage(
        session.groupJid,
        `✅ *Défi de ${mentionTag(target.jid)} validé par le groupe (${session.currentApprovals.size}/${neededVotes}) !* 🔥 On passe au tour suivant !`,
        [target.jid, ...session.currentApprovals]
      );
      if (Math.random() < 0.35) {
        this.sendMoodSticker(session.groupJid, Math.random() < 0.5 ? 'hot' : 'rire');
      }

      session.previousPlayer = currentPlayer;
      session.turnIndex = (session.turnIndex + 1) % session.participants.length;
      session.turnNumber += 1;
      session.currentIndex = session.turnNumber;
      await this.promptCurrentVoaPlayer(session);
      return true;
    }

    // 3. Refus du joueur ciblé ou rejet par le groupe : le défi est passé sans gage.
    const isGroupReject =
      playerJid !== target.jid &&
      ['non valide', 'pas valide', 'invalide', 'refuse', 'triche', 'mal fait'].includes(norm);
    const isSelfRefuse = VOA_REFUSE_KEYWORDS.has(norm) && playerJid === target.jid;

    if (isGroupReject) {
      if (!session.currentRejections) session.currentRejections = new Set();
      session.currentRejections.add(playerJid);
      const neededRejects = session.participants.length >= 3 ? 2 : 1;
      await this.reactMessage(session.groupJid, messageKey, '❌');
      if (session.currentRejections.size < neededRejects) {
        await this.sendMessage(
          session.groupJid,
          `⚠️ Contesté par ${mentionTag(playerJid)} (*${session.currentRejections.size}/${neededRejects}*) ! Un autre vote *\`non valide\`* annulera le défi sans pénalité.`,
          [playerJid, target.jid]
        );
        return true;
      }
    }

    if (isSelfRefuse || (isGroupReject && (session.currentRejections?.size || 0) >= (session.participants.length >= 3 ? 2 : 1))) {
      await this.reactMessage(session.groupJid, messageKey, '🛡️');
      await this.sendMessage(
        session.groupJid,
        `🛡️ *DÉFI PASSÉ SANS PÉNALITÉ pour ${mentionTag(target.jid)}.*\n_On enchaîne avec le joueur suivant !_`,
        [target.jid]
      );
      session.previousPlayer = currentPlayer;
      session.turnIndex = (session.turnIndex + 1) % session.participants.length;
      session.turnNumber += 1;
      session.currentIndex = session.turnNumber;
      await this.promptCurrentVoaPlayer(session);
      return true;
    }

    return false;
  }

  /**
   * Place le jeu en salle d'attente : affiche les règles et attend que le joueur dise "prêt" (ou "go").
   */
  async enterReadyLobby(session, header, mentions = []) {
    this.sessions.set(session.groupJid, session);
    this.clearTimers(session);

    const rulesBlock = formatRulesMessage(session.type) || '';

    await this.sendMessage(
      session.groupJid,
      `${header}\n\n${rulesBlock}\n\n` +
        `━━━━━━━━━━━━━━━━━━\n` +
        `✅ *Lis les règles ci-dessus, puis tape \`prêt\` (ou \`go\`) pour démarrer !*\n` +
        `_Tape *${config.prefix}stop* pour annuler._`,
      mentions
    );

    // Annulation automatique après 8 minutes minimum si personne ne confirme
    this.resetLobbyTimer(
      session,
      480,
      `⏰ Partie annulée : personne n'a confirmé être prêt (8 min). Relance quand tu veux !`
    );
  }

  resetLobbyTimer(session, seconds, cancelMessage) {
    this.clearTimers(session);
    const safeSeconds = Math.max(480, Number(seconds) || 480);
    session.roundTimer = setTimeout(async () => {
      const current = this.sessions.get(session.groupJid);
      if (!current || current.status !== 'waiting_ready') return;
      this.sessions.delete(session.groupJid);
      await this.sendMessage(session.groupJid, cancelMessage);
    }, safeSeconds * 1000);
  }

  /**
   * Démarre effectivement la partie une fois qu'un joueur confirme être prêt.
   */
  async confirmReady(groupJid, playerJid = null, rawNorm = 'pret') {
    const session = this.sessions.get(groupJid);
    if (!session || session.status !== 'waiting_ready') return false;

    const EXPLICIT_START = new Set([
      'pret', 'prete', 'prets', 'pretes', 'on est pret', 'on est prets',
      'je suis pret', 'je suis prete', 'go', 'ready', 'lance', 'lancer',
      'commencer', 'demarrer', 'start', 'c est parti', 'on y va',
    ]);

    // Un joueur non inscrit ne peut PAS démarrer une partie à inscription (VoA, JNJ, Qui est, KMK)
    if (playerJid && LOBBY_GAME_TYPES.has(session.type)) {
      const isRegistered = session.participants.some((p) => p.jid === playerJid);
      if (!isRegistered) {
        if (EXPLICIT_START.has(rawNorm)) {
          await this.sendMessage(
            groupJid,
            `🚫 ${mentionTag(playerJid)}, tu n'es pas inscrit(e) dans cette partie ! Tape *\`moi\`* d'abord pour rejoindre.`,
            [playerJid]
          );
        }
        return false;
      }
    }

    // Pour les duels 1v1 (Morpion / Puissance 4), seuls les joueurs du duel peuvent démarrer
    if (playerJid && (session.type === 'morpion' || session.type === 'puissance4')) {
      const duelJids = Object.values(session.players || {})
        .filter((pl) => pl && !pl.isBot && pl.jid)
        .map((pl) => pl.jid);
      if (duelJids.length > 0 && !duelJids.includes(playerJid)) {
        if (EXPLICIT_START.has(rawNorm)) {
          await this.sendMessage(
            groupJid,
            `🚫 ${mentionTag(playerJid)}, seuls les joueurs inscrits à ce duel peuvent le démarrer !`,
            [playerJid]
          );
        }
        return false;
      }
    }

    const minP = session.minPlayers || 2;
    if (LOBBY_GAME_TYPES.has(session.type) && session.participants.length < minP) {
      await this.sendMessage(
        groupJid,
        `⚠️ Il faut *au moins ${minP} joueurs* inscrits pour lancer ce jeu !\n` +
          `Actuellement : *${session.participants.length}/${minP} joueur${session.participants.length > 1 ? 's' : ''}* inscrit${session.participants.length > 1 ? 's' : ''}. Tapez *\`moi\`* pour rejoindre !`
      );
      return false;
    }

    // Pour les jeux hot à inscription, chaque joueur doit avoir révélé son sexe (H ou F)
    if (HOT_GENDER_GAMES.has(session.type)) {
      const missingGender = session.participants.filter((p) => !p.gender);
      if (missingGender.length > 0) {
        await this.sendMessage(
          groupJid,
          `⚠️ Avant de démarrer, chaque joueur doit indiquer son sexe pour que Yuri adapte les défis !\n` +
            `👉 En attente de *\`H\`* (homme ♂️) ou *\`F\`* (femme ♀️) : ${missingGender.map((p) => mentionTag(p.jid)).join(', ')}`,
          missingGender.map((p) => p.jid)
        );
        return false;
      }

      // Jeux en duo mixte obligatoire (1 Homme + 1 Femme minimum) : Compatibilité & La Bouteille Hot
      if (session.type === 'compatibilite' || session.type === 'bouteille') {
        const hasMan = session.participants.some((p) => p.gender === 'H');
        const hasWoman = session.participants.some((p) => p.gender === 'F');
        if (!hasMan || !hasWoman) {
          await this.sendMessage(
            groupJid,
            `🚫 Ce jeu se joue uniquement entre *Homme (♂️) et Femme (♀️)* ! Il faut au moins 1 Homme et 1 Femme inscrits pour lancer.`
          );
          return false;
        }
      }
    }

    this.clearTimers(session);
    session.status = 'active';
    session.startedAt = new Date();

    if (session.type === 'loupgarou') {
      session.roundActive = true;
      await this.werewolf.launchGame(session);
      return true;
    }

    if (session.type === 'infiltre') {
      session.roundActive = true;
      await this.infiltre.launchGame(session);
      return true;
    }

    if (session.type === 'confession') {
      session.roundActive = true;
      await this.spicy.launchConfession(session);
      return true;
    }

    if (session.type === 'bouteille') {
      session.roundActive = true;
      await this.spicy.launchBottle(session);
      return true;
    }

    if (session.type === 'compatibilite') {
      session.roundActive = true;
      await this.spicy.launchCompatibility(session);
      return true;
    }

    if (session.type === 'flag') {
      await this.spicy.sendFlagRound(session);
      return true;
    }

    if (session.type === 'chrono') {
      session.roundActive = true;
      await this.spicy.launchChrono(session);
      return true;
    }

    if (session.type === 'tournoi') {
      session.roundActive = true;
      await this.tournament.launchTournament(session);
      return true;
    }

    if (session.type === 'blindtest') {
      await this.newGames.sendBlindTestRound(session);
      return true;
    }

    if (session.type === 'justeprix') {
      await this.newGames.sendJustePrixRound(session);
      return true;
    }

    if (session.type === 'qpc') {
      session.roundActive = true;
      await this.newGames.launchQpc(session);
      return true;
    }

    if (session.type === 'motus') {
      await this.newGames.sendMotusStart(session);
      return true;
    }

    if (session.type === 'bluff') {
      session.roundActive = true;
      await this.newGames.launchBluff(session);
      return true;
    }

    if (session.type === 'cadavre') {
      await this.newGames.launchCadavre(session);
      return true;
    }

    if (session.type === 'motsinterdits') {
      await this.newGames.sendTabooRound(session);
      return true;
    }

    if (session.type === 'emojimystere') {
      await this.newGames.sendEmojiMysteryRound(session);
      return true;
    }

    if (session.type === 'memoire') {
      await this.newGames.sendMemoryRound(session);
      return true;
    }

    if (session.type === '2verites') {
      await this.newGames.sendTwoTruthsRound(session);
      return true;
    }

    if (session.type === 'proces') {
      await this.extraGames.nextProcesRound(session);
      return true;
    }
    if (session.type === 'thermo') {
      await this.extraGames.nextThermoRound(session);
      return true;
    }
    if (session.type === 'match') {
      await this.extraGames.launchMatch(session);
      return true;
    }
    if (session.type === 'bac') {
      await this.extraGames.nextBacRound(session);
      return true;
    }
    if (session.type === 'chaine') {
      await this.extraGames.launchChaine(session);
      return true;
    }
    if (session.type === 'bombe') {
      await this.extraGames.launchBombe(session);
      return true;
    }
    if (session.type === 'paroles') {
      await this.extraGames.nextParolesRound(session);
      return true;
    }
    if (session.type === 'des') {
      await this.extraGames.launchDes(session);
      return true;
    }

    if (session.type === 'voa') {
      session.roundActive = true;
      session.participants = shuffle(session.participants);
      session.turnIndex = 0;
      session.turnNumber = 1;
      const orderText = session.participants
        .map((p, i) => `${i + 1}. ${mentionTag(p.jid)}`)
        .join('\n');
      await this.sendMessage(
        groupJid,
        `🚀 *ACTION OU VÉRITÉ LANCÉ !* 🔥\n\n` +
          `🎲 *Ordre des joueurs :*\n${orderText}`,
        session.participants.map((p) => p.jid)
      );
      await this.promptCurrentVoaPlayer(session);
      return true;
    }

    if (session.type === 'kmk') {
      session.roundActive = true;
      session.participants = shuffle(session.participants);
      session.turnIndex = 0;
      session.turnNumber = 1;
      await this.sendMessage(groupJid, `🚀 *KISS / MARRY / KILL LANCÉ !* 💋💍💀`);
      await this.promptCurrentKmkPlayer(session);
      return true;
    }

    if (session.type === 'pendu') {
      session.roundActive = true;
      this.resetInactivityTimer(session, 300);
      await this.sendMessage(groupJid, this.formatHangmanState(session, '🚀 *C’EST PARTI — LE PENDU !*'));
      return true;
    }

    if (session.type === 'morpion') {
      session.roundActive = true;
      this.resetInactivityTimer(session, 300);
      const mentions = session.vsBot ? [session.players.X.jid] : [session.players.X.jid, session.players.O.jid];
      await this.sendMessage(
        groupJid,
        `🚀 *C’EST PARTI — MORPION !*\n\n` +
          `${renderTicTacToeBoard(session.board)}\n\n` +
          `👉 C'est au tour de ❌ ${mentionTag(session.players.X.jid)} — tape un chiffre de *1 à 9* !`,
        mentions
      );
      return true;
    }

    if (session.type === 'puissance4') {
      session.roundActive = true;
      this.resetInactivityTimer(session, 300);
      const mentions = session.vsBot ? [session.players.R.jid] : [session.players.R.jid, session.players.Y.jid];
      await this.sendMessage(
        groupJid,
        `🚀 *C’EST PARTI — PUISSANCE 4 !*\n\n` +
          `${renderC4Board(session.board)}\n\n` +
          `👉 C'est au tour de 🔴 ${mentionTag(session.players.R.jid)} — tape une colonne de *1 à 7* !`,
        mentions
      );
      return true;
    }

    await this.sendMessage(groupJid, '🚀 *C’est parti ! Bonne chance à tous !*');
    await this.sendCurrentRound(session);
    return true;
  }

  resetInactivityTimer(session, seconds) {
    if (session.inactivityTimer) {
      clearTimeout(session.inactivityTimer);
      session.inactivityTimer = null;
    }
    const safeSeconds = Math.max(480, Number(seconds) || 480);
    const label = `${Math.round(safeSeconds / 60)} min`;
    session.inactivityTimer = setTimeout(async () => {
      if (this.sessions.get(session.groupJid) !== session) return;
      await this.sendMessage(
        session.groupJid,
        `⏰ Partie terminée pour inactivité (${label} sans coup).`
      );
      await this.finishGame(session.groupJid, true);
    }, safeSeconds * 1000);
  }

  // =========================================================================
  // ENVOI DES MANCHES (QUIZ / DEVINETTE / ANAGRAMME / CALCUL)
  // =========================================================================
  async sendCurrentRound(session) {
    this.clearTimers(session);
    const item = session.items[session.currentIndex];
    if (!item) {
      await this.finishGame(session.groupJid);
      return;
    }

    session.hintsUsedThisRound = 0;
    session.eliminatedThisRound = new Set();
    session.roundStartedAt = Date.now();
    session.roundActive = true;

    const roundLabel = `${session.currentIndex + 1}/${session.items.length}`;

    if (session.type === 'quiz') {
      const settings = await scoreRepository.getGroupSettings(session.groupJid);
      const roundSec = Math.max(45, settings.quizSeconds || config.quizRoundSeconds);
      const catName = item.categoryLabel || QUIZ_CATEGORIES[item.category] || 'Culture générale';
      const optionsBlock = item.options
        ? '\n\n' + item.options.map((opt, idx) => `*${OPTION_LETTERS[idx]}.* ${opt}`).join('\n')
        : '';

      await this.sendMessage(
        session.groupJid,
        `❓ *Question ${roundLabel}* — _${catName} (${item.difficulty})_\n\n` +
          `*${item.question}*${optionsBlock}\n\n` +
          `⏳ Vous avez *${roundSec} secondes* !`
      );

      session.roundTimer = setTimeout(() => {
        this.handleTimeout(session.groupJid);
      }, roundSec * 1000);
      return;
    }

    if (session.type === 'devinette') {
      const settings = await scoreRepository.getGroupSettings(session.groupJid);
      const riddleSec = Math.max(45, settings.riddleSeconds || config.riddleRoundSeconds);
      await this.sendMessage(
        session.groupJid,
        `🧩 *Devinette ${roundLabel}*\n\n` +
          `_${item.riddle}_\n\n` +
          `⏳ Vous avez *${riddleSec} secondes* ! Tape *${config.prefix}indice* si vous bloquez.`
      );

      session.roundTimer = setTimeout(() => {
        this.handleTimeout(session.groupJid);
      }, riddleSec * 1000);
      return;
    }

    if (session.type === 'anagramme') {
      await this.sendMessage(
        session.groupJid,
        `🔤 *Anagramme ${roundLabel}* — _Thème : ${item.theme}_\n\n` +
          `👉 \`${item.scrambled}\`\n\n` +
          `⏳ Vous avez *30 secondes* pour retrouver le mot !`
      );

      session.roundTimer = setTimeout(() => {
        this.handleTimeout(session.groupJid);
      }, 45 * 1000);
      return;
    }

    if (session.type === 'calcul') {
      await this.sendMessage(
        session.groupJid,
        `🧮 *Calcul ${roundLabel}*\n\n` +
          `👉 *${item.expression} = ?*\n\n` +
          `⏳ Vous avez *20 secondes* !`
      );

      session.roundTimer = setTimeout(() => {
        this.handleTimeout(session.groupJid);
      }, 45 * 1000);
      return;
    }

    if (session.type === 'jenaijamais') {
      session.roundVotes = new Map();
      await this.sendMessage(
        session.groupJid,
        `🍻 *Je n'ai jamais ${roundLabel}*\n\n` +
          `🔥 _« ${item.text} »_\n\n` +
          `👉 Répondez *\`oui\`* (déjà fait 😈) ou *\`non\`* (jamais 😇) !\n` +
          `⏳ 45 secondes (ou fin dès que tous les inscrits ont voté).`
      );

      session.roundTimer = setTimeout(() => {
        this.resolvePartyVoteRound(session);
      }, 45 * 1000);
      return;
    }

    if (session.type === 'quiest') {
      session.roundVotes = new Map();
      const playerList = session.participants
        .map((p, idx) => `*${idx + 1}.* ${mentionTag(p.jid)}`)
        .join('\n');
      await this.sendMessage(
        session.groupJid,
        `👀 *Qui est le plus susceptible ${roundLabel}*\n\n` +
          `❓ *${item.text}*\n\n` +
          `${playerList}\n\n` +
          `👉 Vote en tapant le *numéro* (1-${session.participants.length}) ou *@mention* !\n` +
          `⏳ 45 secondes.`,
        session.participants.map((p) => p.jid)
      );

      session.roundTimer = setTimeout(() => {
        this.resolvePartyVoteRound(session);
      }, 45 * 1000);
      return;
    }

    if (session.type === 'tupreferes') {
      session.roundVotes = new Map();
      await this.sendMessage(
        session.groupJid,
        `⚖️ *Tu préfères ? ${roundLabel}*\n\n` +
          `🅰️ ${item.a}\n\n` +
          `*OU*\n\n` +
          `🅱️ ${item.b}\n\n` +
          `👉 Vote *\`A\`* ou *\`B\`* dans le chat ! (⏳ 45s)`
      );

      session.roundTimer = setTimeout(() => {
        this.resolvePartyVoteRound(session);
      }, 45 * 1000);
    }
  }

  // =========================================================================
  // GESTION DES RÉPONSES & COUPS DANS LE CHAT
  // =========================================================================
  async handleAnswerAttempt({
    groupJid,
    playerJid,
    playerAltJid = '',
    playerName,
    text,
    mentionedJids = [],
    messageKey = null,
  }) {
    const session = this.sessions.get(groupJid);
    if (!session) return false;

    if (session.status === 'waiting_ready') {
      const norm = normalizeText(text);
      const joinParsed = parseJoinWithGender(norm);
      if (LOBBY_GAME_TYPES.has(session.type) && joinParsed.isJoin) {
        return this.joinTruthOrDare(groupJid, playerJid, playerName, playerAltJid, joinParsed.gender);
      }
      // Déclaration du sexe (H/F) en lobby pour les jeux hot
      if (HOT_GENDER_GAMES.has(session.type)) {
        const declared = parseGenderWord(norm);
        if (declared) {
          const participant = session.participants?.find((p) => p.jid === playerJid);
          if (participant) {
            participant.gender = declared;
            this.playerGenders.set(playerJid, declared);
            await this.reactMessage(groupJid, messageKey, declared === 'H' ? '♂️' : '♀️');
            await this.sendMessage(
              groupJid,
              `✅ ${mentionTag(playerJid)} enregistré(e) comme *${declared === 'H' ? 'Homme ♂️' : 'Femme ♀️'}* !`,
              [playerJid]
            );
            return true;
          }
        }
      }
      if (READY_KEYWORDS.has(norm)) {
        return this.confirmReady(groupJid, playerJid, norm);
      }
      return false;
    }

    if (!session.roundActive) return false;

    if (session.type === 'loupgarou') {
      return this.werewolf.handleGroupMessage(session, playerJid, text, mentionedJids, messageKey);
    }

    if (session.type === 'infiltre') {
      return this.infiltre.handleGroupMessage(session, playerJid, text, mentionedJids, messageKey);
    }

    if (['confession', 'bouteille', 'compatibilite', 'flag', 'chrono'].includes(session.type)) {
      return this.spicy.handleGroupMessage(session, playerJid, playerName, text, mentionedJids, messageKey);
    }

    if (session.type === 'tournoi') {
      return this.tournament.handleGroupMessage(session, playerJid, text, messageKey);
    }

    if (session.type === 'blindtest') {
      return this.newGames.handleBlindTestGuess(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === 'justeprix') {
      return this.newGames.handleJustePrixGuess(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === 'qpc') {
      return this.newGames.handleQpcMessage(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === 'motus') {
      return this.newGames.handleMotusGuess(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === 'bluff') {
      return this.newGames.handleBluffGroupVote(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === 'motsinterdits') {
      return this.newGames.handleTabooGuess(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === 'emojimystere') {
      return this.newGames.handleEmojiMysteryGuess(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === 'cadavre') {
      return this.newGames.handleCadavreMessage(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === 'memoire') {
      return this.newGames.handleMemoryGuess(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === '2verites') {
      return this.newGames.handleTwoTruthsGuess(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === 'proces') {
      return this.extraGames.handleProcesMessage(session, playerJid, playerName, text, messageKey);
    }
    if (session.type === 'thermo') {
      return this.extraGames.handleThermoGuess(session, playerJid, playerName, text, messageKey);
    }
    if (session.type === 'bac') {
      return this.extraGames.handleBacGuess(session, playerJid, playerName, text, messageKey);
    }
    if (session.type === 'chaine') {
      return this.extraGames.handleChaineMessage(session, playerJid, playerName, text, messageKey);
    }
    if (session.type === 'bombe') {
      return this.extraGames.handleBombeMessage(session, playerJid, playerName, text, messageKey);
    }
    if (session.type === 'paroles') {
      return this.extraGames.handleParolesGuess(session, playerJid, playerName, text, messageKey);
    }
    if (session.type === 'des') {
      return this.extraGames.handleDesMessage(session, playerJid, playerName, text, messageKey);
    }
    if (session.type === 'pfc') {
      return this.extraGames.handlePfcMessage(session, playerJid, text, messageKey, false);
    }
    if (session.type === 'quitte') {
      return this.extraGames.handleQuitteMessage(session, playerJid, text, messageKey);
    }
    if (session.type === 'pari') {
      return this.extraGames.handlePariMessage(session, playerJid, playerName, text, mentionedJids, messageKey);
    }

    if (session.type === 'voa') {
      return this.handleTruthOrDareMove(session, playerJid, playerName, text, mentionedJids, messageKey);
    }

    if (session.type === 'kmk') {
      const norm = normalizeText(text);
      if (JOIN_KEYWORDS.has(norm)) return this.joinTruthOrDare(groupJid, playerJid, playerName);
      if (VOA_NEXT_KEYWORDS.has(norm)) {
        session.turnIndex = (session.turnIndex + 1) % session.participants.length;
        session.turnNumber += 1;
        session.currentIndex = session.turnNumber;
        await this.promptCurrentKmkPlayer(session);
        return true;
      }
      return false;
    }

    if (session.type === 'jenaijamais') {
      const norm = normalizeText(text);
      if (JOIN_KEYWORDS.has(norm)) return this.joinTruthOrDare(groupJid, playerJid, playerName);
      let vote = null;
      if (
        ['oui', 'deja', 'deja fait', 'oui deja', 'oui moi', 'j ai deja', 'j ai deja fait', 'o', 'yes', 'moi'].includes(norm)
      ) {
        vote = 'oui';
      } else if (['non', 'jamais', 'non jamais', 'jamais fait', 'pas moi', 'n', 'no'].includes(norm)) {
        vote = 'non';
      }
      if (!vote) return false;

      if (!session.participants.some((p) => p.jid === playerJid)) {
        session.participants.push({ jid: playerJid, name: playerName });
      }
      session.roundVotes.set(playerJid, vote);

      const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
      prev.name = playerName;
      prev.points += 1;
      prev.correct += 1;
      session.scores.set(playerJid, prev);

      if (session.roundVotes.size >= session.participants.length) {
        await this.resolvePartyVoteRound(session);
      }
      return true;
    }

    if (session.type === 'quiest') {
      const norm = normalizeText(text);
      if (JOIN_KEYWORDS.has(norm)) return this.joinTruthOrDare(groupJid, playerJid, playerName);
      let targetJid = null;
      if (mentionedJids.length > 0) {
        targetJid = mentionedJids[0];
      } else if (/^\d+$/.test(norm)) {
        const idx = Number(norm) - 1;
        if (idx >= 0 && idx < session.participants.length) {
          targetJid = session.participants[idx].jid;
        }
      }
      if (!targetJid) return false;

      if (!session.participants.some((p) => p.jid === playerJid)) {
        session.participants.push({ jid: playerJid, name: playerName });
      }
      session.roundVotes.set(playerJid, targetJid);

      const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
      prev.name = playerName;
      prev.points += 1;
      prev.correct += 1;
      session.scores.set(playerJid, prev);

      if (session.roundVotes.size >= session.participants.length) {
        await this.resolvePartyVoteRound(session);
      }
      return true;
    }

    if (session.type === 'tupreferes') {
      const norm = normalizeText(text);
      let choice = null;
      if (norm === 'a' || norm === '1' || /^(?:choix|option|je prefere|le|la|c est)\s+a$/.test(norm)) {
        choice = 'A';
      } else if (norm === 'b' || norm === '2' || /^(?:choix|option|je prefere|le|la|c est)\s+b$/.test(norm)) {
        choice = 'B';
      }
      if (!choice) return false;
      session.roundVotes.set(playerJid, choice);

      const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
      prev.name = playerName;
      prev.points += 1;
      prev.correct += 1;
      session.scores.set(playerJid, prev);
      return true;
    }

    if (session.type === 'pendu') {
      return this.handleHangmanMove(session, playerJid, playerName, text, messageKey);
    }

    if (session.type === 'morpion') {
      return this.handleTicTacToeMove(session, playerJid, playerName, text);
    }

    if (session.type === 'puissance4') {
      return this.handleConnectFourMove(session, playerJid, playerName, text);
    }

    const item = session.items?.[session.currentIndex];
    if (!item) return false;

    let isCorrect = false;
    let displayAnswer = '';
    let maxSec = config.quizRoundSeconds;
    let basePoints = 10;

    if (session.type === 'quiz') {
      const correctLetter = item.options ? OPTION_LETTERS[item.correctIndex] : null;
      const correctOptionText = item.options ? item.options[item.correctIndex] : item.answers[0];
      displayAnswer = correctLetter ? `${correctLetter}. ${correctOptionText}` : correctOptionText;

      const norm = normalizeText(text);
      const letterMatch = norm.match(/^(?:(?:reponse|option|choix|la|le|c est|je dis)\s+)?([abcd])$/);
      const pickedLetter = letterMatch ? letterMatch[1] : null;
      const isQuizAttempt =
        Boolean(pickedLetter) ||
        isAnswerMatch(text, [...(item.options || []), ...(item.answers || [])]);

      // Mode Mort Subite : un joueur éliminé ne peut plus répondre de toute la partie
      if (session.suddenDeath && session.suddenDeathEliminated?.has(playerJid)) {
        if (isQuizAttempt) {
          await this.reactMessage(groupJid, messageKey, '💀');
        }
        return false;
      }

      // Anti-triche : un joueur qui s'est déjà trompé sur cette question est bloqué jusqu'à la suivante
      if (session.eliminatedThisRound?.has(playerJid)) {
        if (isQuizAttempt) {
          await this.reactMessage(groupJid, messageKey, '🚫');
        }
        return false;
      }

      if (correctLetter && pickedLetter === correctLetter.toLowerCase()) {
        isCorrect = true;
      } else {
        const allAccepted = [...(item.answers || [])];
        if (correctOptionText) allAccepted.push(correctOptionText);
        isCorrect = isAnswerMatch(text, allAccepted);
      }
    } else if (session.type === 'devinette') {
      maxSec = config.riddleRoundSeconds;
      basePoints = 15;
      displayAnswer = item.answers[0];
      isCorrect = isAnswerMatch(text, item.answers);

      // Arbitre IA : si la comparaison stricte échoue sur une proposition courte, Yuri juge les synonymes !
      if (!isCorrect && yuriBrain.isEnabled() && process.env.DISABLE_REMOTE_TRIVIA !== 'true') {
        const normGuess = normalizeText(text);
        const words = normGuess.split(' ').filter(Boolean);
        if (words.length >= 1 && words.length <= 5 && normGuess.length >= 3 && normGuess.length <= 40) {
          isCorrect = await yuriBrain.judgeRiddleAnswer({
            riddle: item.riddle,
            expectedAnswers: item.answers,
            playerGuess: text.trim(),
          });
        }
      }
    } else if (session.type === 'anagramme') {
      maxSec = 30;
      basePoints = 12;
      displayAnswer = item.word;
      isCorrect = isAnswerMatch(text, item.answers);
    } else if (session.type === 'calcul') {
      maxSec = 20;
      basePoints = 10;
      displayAnswer = item.answer;
      isCorrect = text.trim() === item.answer;
    }

    if (!isCorrect) {
      // Réagit avec ❌ si le message ressemble clairement à une tentative de réponse erronée
      const norm = normalizeText(text);
      let isWrongAttempt = false;

      if (session.type === 'quiz') {
        const wrongOptions = (item.options || []).filter((_, idx) => idx !== item.correctIndex);
        const letterMatch = norm.match(/^(?:(?:reponse|option|choix|la|le|c est|je dis)\s+)?([abcd])$/);
        if (Boolean(letterMatch) || isAnswerMatch(text, wrongOptions)) {
          isWrongAttempt = true;
        }
      } else if (session.type === 'calcul') {
        if (/^-?\d+$/.test(text.trim())) {
          isWrongAttempt = true;
        }
      } else if (session.type === 'anagramme') {
        if (/^[a-z]{3,20}$/.test(norm)) {
          isWrongAttempt = true;
        }
      } else if (session.type === 'devinette') {
        const words = norm.split(' ').filter(Boolean);
        if (words.length >= 1 && words.length <= 4 && norm.length <= 30) {
          isWrongAttempt = true;
        }
      }

      if (isWrongAttempt) {
        if (session.type === 'quiz') {
          // En mode Mort Subite, pas de Seconde Chance : 1 erreur = éliminé de toute la partie !
          if (session.suddenDeath) {
            session.suddenDeathEliminated?.add(playerJid);
            await this.reactMessage(groupJid, messageKey, '💀');
            await this.sendMessage(
              groupJid,
              `💀 *MORT SUBITE !* Mauvaise réponse de ${mentionTag(playerJid)} — tu es *éliminé(e)* jusqu'à la fin de ce Quiz !`,
              [playerJid]
            );
            return false;
          }
          // Avantage différencié : #1 Groupe = 2 Secondes Chances, #2 Groupe = 1 Seconde Chance, #3 = 0
          const vip = await scoreRepository.getPlayerVipStatus(groupJid, playerJid);
          const usedChances = session.secondChanceUsed?.get(playerJid) || 0;
          if (vip.maxQuizSecondChances > 0 && usedChances < vip.maxQuizSecondChances) {
            session.secondChanceUsed.set(playerJid, usedChances + 1);
            await this.reactMessage(groupJid, messageKey, '🛡️');
            await this.sendMessage(
              groupJid,
              `🛡️ *Seconde Chance #${vip.groupRank}* (${usedChances + 1}/${vip.maxQuizSecondChances}) pour ${mentionTag(playerJid)} ! Tu peux retenter sur cette question.`,
              [playerJid]
            );
            return false;
          }
          session.eliminatedThisRound?.add(playerJid);
        }
        await this.reactMessage(groupJid, messageKey, '❌');

        // Mode Animateur : petit chambrage drôle (~35 % des erreurs en Quiz)
        if (
          session.type === 'quiz' &&
          this.isAnimatorEnabled(groupJid) &&
          process.env.DISABLE_REMOTE_TRIVIA !== 'true' &&
          Math.random() < 0.35
        ) {
          yuriBrain
            .hostQuip({ event: 'wrong', playerName })
            .then((quip) => {
              if (quip) this.sendMessage(groupJid, `🎙️ _${quip}_`).catch(() => {});
            })
            .catch(() => {});
        }
      }
      return false;
    }

    // Verrou synchrone AVANT tout await : garantit qu'UN SEUL joueur (le vrai 1er) gagne la manche
    if (!session.roundActive) return false;
    session.roundActive = false;
    this.clearTimers(session);

    await this.reactMessage(groupJid, messageKey, '✅');

    const vip = await scoreRepository.getPlayerVipStatus(groupJid, playerJid);
    const elapsedSec = Math.max(0.5, (Date.now() - session.roundStartedAt) / 1000);
    // Barème équilibré : max 2 pts par manche (#1 et #2 Global gardent les 2 pts même avec !indice)
    const isFast = elapsedSec <= maxSec / 2;
    const hintProtected = session.hintsUsedThisRound === 0 || vip.hasHintProtection;
    const pointsEarned = isFast && hintProtected ? 2 : 1;

    const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
    prev.name = playerName;
    prev.points += pointsEarned;
    prev.correct += 1;
    session.scores.set(playerJid, prev);

    const dbRecord = await scoreRepository.recordCorrectAnswer({
      groupJid,
      groupName: session.groupName,
      playerJid,
      playerName,
      gameType: session.type,
      points: pointsEarned,
    });

    // Bonus de rapidité éclair en Quiz (< 5 secondes -> +1 XP permanent bonus !)
    let speedBonusText = '';
    if (session.type === 'quiz' && elapsedSec < 5 && session.hintsUsedThisRound === 0) {
      const { prevXp, nextXp } = await scoreRepository.addPlayerXp(playerJid, 1);
      scoreRepository.notifyIfLevelUp({ groupJid, playerJid, playerName, prevXp, nextXp });
      speedBonusText = ' • ⚡ *Éclair (+1 XP)*';
    }

    const streakText =
      dbRecord && dbRecord.current_streak >= 3 ? ` 🔥 Série de ${dbRecord.current_streak} !` : '';
    const ptLabel = pointsEarned > 1 ? 'pts' : 'pt';
    const badgeLine = vip.badgesText ? `\n🏅 _${vip.badgesText}_` : '';

    await this.sendMessage(
      groupJid,
      `✅ *Bravo ${mentionTag(playerJid)} !*${badgeLine}\n` +
        `💡 Réponse : *${displayAnswer}*\n` +
        `⚡ Trouvé en *${elapsedSec.toFixed(1)}s* → *+${pointsEarned} ${ptLabel}*${speedBonusText}${streakText}`,
      [playerJid]
    );

    // Mode Animateur : félicitation dynamique + sticker bravo quand un joueur enchaîne une série >= 3
    if (dbRecord && dbRecord.current_streak >= 3) {
      this.sendMoodSticker(groupJid, 'bravo');
    }
    if (
      dbRecord &&
      dbRecord.current_streak >= 3 &&
      this.isAnimatorEnabled(groupJid) &&
      process.env.DISABLE_REMOTE_TRIVIA !== 'true'
    ) {
      yuriBrain
        .hostQuip({ event: 'streak', playerName, streak: dbRecord.current_streak })
        .then((quip) => {
          if (quip) this.sendMessage(groupJid, `🎙️ _${quip}_`).catch(() => {});
        })
        .catch(() => {});
    }

    this.scheduleNextRound(session);
    return true;
  }

  async handleHangmanMove(session, playerJid, playerName, text, messageKey = null) {
    const clean = normalizeText(text).toUpperCase().replace(/\s+/g, '');
    if (!clean || !/^[A-Z]+$/.test(clean)) return false;

    // 1. Tentative du mot complet
    if (clean.length > 1) {
      if (clean !== session.targetWord) {
        if (clean.length === session.targetWord.length) {
          await this.reactMessage(session.groupJid, messageKey, '❌');
          session.lives -= 1;
          this.resetInactivityTimer(session, 300);
          if (session.lives <= 0) {
            session.roundActive = false;
            this.clearTimers(session);
            await this.sendMessage(
              session.groupJid,
              `💀 *PENDU !* Plus de vies !\n💡 Le mot était : *${session.displayWord}*`
            );
            await this.finishGame(session.groupJid);
            return true;
          }
          await this.sendMessage(
            session.groupJid,
            this.formatHangmanState(session, `❌ Ce n'est pas *${clean}* ! (-1 vie)`)
          );
          return true;
        }
        return false; // Ignore les phrases normales du chat
      }

      // Mot complet trouvé ! Verrou synchrone AVANT tout await
      if (!session.roundActive) return false;
      session.roundActive = false;
      this.clearTimers(session);
      await this.reactMessage(session.groupJid, messageKey, '✅');
      const bonus = 2;
      const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
      prev.name = playerName;
      prev.points += bonus;
      prev.correct += 1;
      session.scores.set(playerJid, prev);

      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid,
        playerName,
        gameType: 'pendu',
        points: bonus,
      });

      await this.sendMessage(
        session.groupJid,
        `🎉 *BRAVO ${mentionTag(playerJid)} !* Tu as trouvé le mot *${session.displayWord}* ! (*+${bonus} pts*)`,
        [playerJid]
      );
      await this.finishGame(session.groupJid);
      return true;
    }

    // 2. Tentative d'une seule lettre
    const letter = clean;
    if (session.guessedLetters.has(letter) || session.wrongLetters.has(letter)) {
      await this.sendMessage(session.groupJid, `ℹ️ La lettre *${letter}* a déjà été essayée.`);
      return true;
    }

    this.resetInactivityTimer(session, 300);

    if (session.targetWord.includes(letter)) {
      await this.reactMessage(session.groupJid, messageKey, '✅');
      session.guessedLetters.add(letter);

      const solved = session.targetWord.split('').every((ch) => session.guessedLetters.has(ch));
      const pts = solved ? 2 : 1;
      const prev = session.scores.get(playerJid) || { name: playerName, points: 0, correct: 0 };
      prev.name = playerName;
      prev.points += pts;
      prev.correct += 1;
      session.scores.set(playerJid, prev);

      await scoreRepository.recordCorrectAnswer({
        groupJid: session.groupJid,
        groupName: session.groupName,
        playerJid,
        playerName,
        gameType: 'pendu',
        points: pts,
      });

      if (solved) {
        session.roundActive = false;
        this.clearTimers(session);
        await this.sendMessage(
          session.groupJid,
          `🎉 *MOT TROUVÉ par ${mentionTag(playerJid)} !*\n💡 Le mot était : *${session.displayWord}* (*+${pts} pts*)`,
          [playerJid]
        );
        await this.finishGame(session.groupJid);
        return true;
      }

      await this.sendMessage(
        session.groupJid,
        this.formatHangmanState(session, `✅ Bien joué ! La lettre *${letter}* est dans le mot (+${pts} pts)`)
      );
      return true;
    }

    // Mauvaise lettre
    await this.reactMessage(session.groupJid, messageKey, '❌');
    session.wrongLetters.add(letter);
    session.lives -= 1;

    if (session.lives <= 0) {
      session.roundActive = false;
      this.clearTimers(session);
      await this.sendMessage(
        session.groupJid,
        `💀 *PENDU !* La lettre *${letter}* n'était pas dans le mot.\n💡 Le mot secret était : *${session.displayWord}*`
      );
      await this.finishGame(session.groupJid);
      return true;
    }

    await this.sendMessage(
      session.groupJid,
      this.formatHangmanState(session, `❌ Non ! Pas de *${letter}* dans le mot.`)
    );
    return true;
  }

  async handleTicTacToeMove(session, playerJid, playerName, text) {
    const norm = normalizeText(text);
    const m = norm.match(/^(?:(?:case|je joue|joue|numero)\s+)?([1-9])$/);
    if (!m) return false;
    const trimmed = m[1];

    const currentPlayer = session.players[session.turn];
    if (currentPlayer.jid !== playerJid) return false;

    const idx = Number(trimmed) - 1;
    if (session.board[idx] !== null) {
      await this.sendMessage(session.groupJid, `⚠️ La case *${trimmed}* est déjà prise ! Choisis un autre chiffre.`);
      return true;
    }

    currentPlayer.name = playerName;
    session.board[idx] = session.turn;
    this.resetInactivityTimer(session, 300);

    let outcome = checkTicTacToeWinner(session.board);
    if (outcome) {
      return this.concludeTicTacToe(session, outcome);
    }

    // Si c'est contre le Bot IA, le bot joue tout de suite !
    if (session.vsBot) {
      const botMove = pickBotTicTacToeMove(session.board);
      session.board[botMove] = 'O';
      outcome = checkTicTacToeWinner(session.board);
      if (outcome) {
        return this.concludeTicTacToe(session, outcome);
      }

      await this.sendMessage(
        session.groupJid,
        `🤖 *${config.botName}* joue en case *${botMove + 1}* !\n\n` +
          `${renderTicTacToeBoard(session.board)}\n\n` +
          `👉 À toi ❌ ${mentionTag(session.players.X.jid)} (1-9) :`,
        [session.players.X.jid]
      );
      return true;
    }

    // Sinon on passe au joueur suivant (1v1)
    session.turn = session.turn === 'X' ? 'O' : 'X';
    const nextPlayer = session.players[session.turn];
    const nextSymbol = session.turn === 'X' ? '❌' : '⭕';

    await this.sendMessage(
      session.groupJid,
      `${renderTicTacToeBoard(session.board)}\n\n` +
        `👉 C'est au tour de ${nextSymbol} ${mentionTag(nextPlayer.jid)} — tape un chiffre de *1 à 9* !`,
      [nextPlayer.jid]
    );
    return true;
  }

  async concludeTicTacToe(session, outcome) {
    session.roundActive = false;
    this.clearTimers(session);

    const boardStr = renderTicTacToeBoard(session.board);

    if (outcome === 'DRAW') {
      await this.sendMessage(
        session.groupJid,
        `${boardStr}\n\n🤝 *MATCH NUL !* Belle partie !`
      );
      this.sessions.delete(session.groupJid);
      return true;
    }

    const winner = session.players[outcome];
    if (winner.jid === 'BOT') {
      await this.sendMessage(
        session.groupJid,
        `${boardStr}\n\n🤖 *${config.botName} gagne la partie !* Retente ta chance avec *${config.prefix}morpion* !`
      );
      this.sessions.delete(session.groupJid);
      return true;
    }

    const pts = 2;
    session.scores.set(winner.jid, { name: winner.name, points: pts, correct: 1 });
    await scoreRepository.recordCorrectAnswer({
      groupJid: session.groupJid,
      groupName: session.groupName,
      playerJid: winner.jid,
      playerName: winner.name,
      gameType: 'morpion',
      points: pts,
    });

    await this.sendMessage(
      session.groupJid,
      `${boardStr}\n\n🏆 *VICTOIRE de ${mentionTag(winner.jid)} !* (*+${pts} pts*)`,
      [winner.jid]
    );

    await this.finishGame(session.groupJid);
    return true;
  }

  async handleConnectFourMove(session, playerJid, playerName, text) {
    const norm = normalizeText(text);
    const m = norm.match(/^(?:(?:colonne|col|je joue|joue|numero)\s+)?([1-7])$/);
    if (!m) return false;
    const trimmed = m[1];

    const currentPlayer = session.players[session.turn];
    if (currentPlayer.jid !== playerJid) return false;

    const col = Number(trimmed) - 1;
    const row = dropC4Piece(session.board, col, session.turn);
    if (row === -1) {
      await this.sendMessage(
        session.groupJid,
        `⚠️ La colonne *${trimmed}* est pleine ! Choisis une autre colonne (1 à 7).`
      );
      return true;
    }

    currentPlayer.name = playerName;
    this.resetInactivityTimer(session, 300);

    let outcome = checkC4Winner(session.board);
    if (outcome) {
      return this.concludeConnectFour(session, outcome);
    }

    if (session.vsBot) {
      const botCol = pickBotC4Move(session.board);
      dropC4Piece(session.board, botCol, 'Y');
      outcome = checkC4Winner(session.board);
      if (outcome) {
        return this.concludeConnectFour(session, outcome);
      }

      await this.sendMessage(
        session.groupJid,
        `🤖 *${config.botName}* joue en colonne *${botCol + 1}* !\n\n` +
          `${renderC4Board(session.board)}\n\n` +
          `👉 À toi 🔴 ${mentionTag(session.players.R.jid)} (colonne 1-7) :`,
        [session.players.R.jid]
      );
      return true;
    }

    session.turn = session.turn === 'R' ? 'Y' : 'R';
    const nextPlayer = session.players[session.turn];
    const nextSymbol = session.turn === 'R' ? '🔴' : '🟡';

    await this.sendMessage(
      session.groupJid,
      `${renderC4Board(session.board)}\n\n` +
        `👉 C'est au tour de ${nextSymbol} ${mentionTag(nextPlayer.jid)} — tape une colonne de *1 à 7* !`,
      [nextPlayer.jid]
    );
    return true;
  }

  async concludeConnectFour(session, outcome) {
    session.roundActive = false;
    this.clearTimers(session);

    const boardStr = renderC4Board(session.board);

    if (outcome === 'DRAW') {
      await this.sendMessage(
        session.groupJid,
        `${boardStr}\n\n🤝 *MATCH NUL !* Grille complète !`
      );
      this.sessions.delete(session.groupJid);
      return true;
    }

    const winner = session.players[outcome];
    if (winner.jid === 'BOT') {
      await this.sendMessage(
        session.groupJid,
        `${boardStr}\n\n🤖 *${config.botName} gagne le Puissance 4 !* Retente ta chance avec *${config.prefix}p4* !`
      );
      this.sessions.delete(session.groupJid);
      return true;
    }

    const pts = 2;
    session.scores.set(winner.jid, { name: winner.name, points: pts, correct: 1 });
    await scoreRepository.recordCorrectAnswer({
      groupJid: session.groupJid,
      groupName: session.groupName,
      playerJid: winner.jid,
      playerName: winner.name,
      gameType: 'puissance4',
      points: pts,
    });

    await this.sendMessage(
      session.groupJid,
      `${boardStr}\n\n🏆 *PUISSANCE 4 ! VICTOIRE de ${mentionTag(winner.jid)} !* (*+${pts} pts*)`,
      [winner.jid]
    );

    await this.finishGame(session.groupJid);
    return true;
  }

  // =========================================================================
  // INDICES, SKIP, TIMEOUT, FIN DE PARTIE
  // =========================================================================
  async requestHint(groupJid) {
    const session = this.sessions.get(groupJid);
    if (!session || !session.roundActive) {
      await this.sendMessage(groupJid, 'ℹ️ Aucune manche active en ce moment.');
      return;
    }

    if (session.type === 'pendu') {
      const remaining = session.targetWord
        .split('')
        .filter((ch) => !session.guessedLetters.has(ch));
      if (remaining.length === 0) return;
      const revealed = remaining[0];
      session.guessedLetters.add(revealed);
      await this.sendMessage(
        session.groupJid,
        this.formatHangmanState(session, `💡 *Indice !* La lettre *${revealed}* a été révélée.`)
      );
      return;
    }

    if (session.type === 'morpion' || session.type === 'puissance4' || session.type === 'calcul' || session.type === 'justeprix' || session.type === 'qpc' || session.type === 'bluff') {
      await this.sendMessage(groupJid, 'ℹ️ Pas d’indice disponible pour ce jeu !');
      return;
    }

    if (session.type === 'motus') {
      const unrevealedIdx = session.revealedLetters.findIndex((ch) => ch === '_');
      if (unrevealedIdx === -1) {
        await this.sendMessage(groupJid, '💡 Toutes les lettres sont déjà révélées !');
        return;
      }
      session.revealedLetters[unrevealedIdx] = session.targetWord[unrevealedIdx];
      await this.sendMessage(
        groupJid,
        `💡 *Indice Motus :* \`${session.revealedLetters.join(' ')}\``
      );
      return;
    }

    if (session.type === 'blindtest') {
      const btItem = session.items[session.currentIndex];
      if (!btItem || session.hintsUsedThisRound >= 1) {
        await this.sendMessage(groupJid, '💡 L’indice de ce son a déjà été donné.');
        return;
      }
      session.hintsUsedThisRound = 1;
      await this.sendMessage(groupJid, `💡 *Indice Blind Test :* ${btItem.hint}`);
      return;
    }

    if (session.type === 'motsinterdits' && session.item) {
      await this.sendMessage(
        groupJid,
        `ℹ️ Pas d'indice automatique dans *Mots Interdits* : c'est à l'orateur de vous faire deviner !`
      );
      return;
    }

    if (session.type === 'emojimystere' && session.item) {
      if (session.hintUsed) {
        await this.sendMessage(groupJid, '💡 L’indice de cette énigme a déjà été donné.');
        return;
      }
      session.hintUsed = true;
      const firstLetter = session.item.answer.trim()[0] || '?';
      const hintLine = session.item.hint
        ? `💡 *Indice Emoji Mystère :* ${session.item.hint}\n🔤 Commence par *${firstLetter}* (${session.item.answer.length} caractères).`
        : `💡 *Indice Emoji Mystère :* Catégorie *${session.item.category}*, commence par *${firstLetter}* (${session.item.answer.length} caractères).`;
      await this.sendMessage(groupJid, hintLine);
      return;
    }

    const item = session.items[session.currentIndex];
    if (session.type === 'quiz') {
      if (session.hintsUsedThisRound >= 1) {
        await this.sendMessage(groupJid, '💡 L’indice de cette question a déjà été donné.');
        return;
      }
      session.hintsUsedThisRound = 1;
      await this.sendMessage(groupJid, `💡 *Indice :* ${buildDynamicQuizHint(item)}`);
    } else if (session.type === 'anagramme') {
      if (session.hintsUsedThisRound >= 1) {
        await this.sendMessage(groupJid, '💡 L’indice de cet anagramme a déjà été donné.');
        return;
      }
      session.hintsUsedThisRound = 1;
      const first = item.word[0];
      const last = item.word[item.word.length - 1];
      await this.sendMessage(
        groupJid,
        `💡 *Indice :* Le mot commence par *${first}* et se termine par *${last}* (${item.word.length} lettres).`
      );
    } else {
      const hints = item.hints || [];
      if (session.hintsUsedThisRound >= hints.length) {
        if (yuriBrain.isEnabled() && session.hintsUsedThisRound === hints.length) {
          const smartHint = await yuriBrain.generateSmartHint({
            question: item.riddle,
            answer: item.answers[0],
          });
          if (smartHint) {
            session.hintsUsedThisRound += 1;
            await this.sendMessage(groupJid, `💡 *Indice IA sur mesure :* ${smartHint}`);
            return;
          }
        }
        await this.sendMessage(groupJid, '💡 Tous les indices ont déjà été révélés.');
        return;
      }
      const hintText = hints[session.hintsUsedThisRound];
      session.hintsUsedThisRound += 1;
      await this.sendMessage(
        groupJid,
        `💡 *Indice ${session.hintsUsedThisRound}/${hints.length} :* ${hintText}`
      );
    }
  }

  async skipRound(groupJid) {
    const session = this.sessions.get(groupJid);
    if (!session || !session.roundActive) {
      await this.sendMessage(groupJid, 'ℹ️ Aucune manche active à passer.');
      return;
    }

    if (session.type === 'pendu') {
      await this.sendMessage(groupJid, `⏭️ Pendu annulé ! Le mot était : *${session.displayWord}*`);
      await this.finishGame(groupJid, true);
      return;
    }

    if (session.type === 'motus') {
      await this.sendMessage(groupJid, `⏭️ Motus passé ! Le mot était : *${session.targetWord}*`);
      await this.finishGame(groupJid, true);
      return;
    }

    if (session.type === 'blindtest') {
      session.roundActive = false;
      this.clearTimers(session);
      const bt = session.items[session.currentIndex];
      await this.sendMessage(groupJid, `⏭️ Son passé ! C'était : *${bt.artist} — ${bt.title}*`);
      this.newGames.scheduleBlindTestNext(session);
      return;
    }

    if (session.type === 'justeprix') {
      session.roundActive = false;
      this.clearTimers(session);
      const jp = session.items[session.currentIndex];
      await this.sendMessage(groupJid, `⏭️ Article passé ! Le prix était : *${jp.price.toLocaleString('fr-FR')} FCFA*`);
      this.newGames.scheduleJustePrixNext(session);
      return;
    }

    if (session.type === 'voa') {
      session.turnIndex = (session.turnIndex + 1) % session.participants.length;
      session.turnNumber += 1;
      session.currentIndex = session.turnNumber;
      await this.promptCurrentVoaPlayer(session);
      return;
    }

    if (session.type === 'kmk') {
      session.turnIndex = (session.turnIndex + 1) % session.participants.length;
      session.turnNumber += 1;
      session.currentIndex = session.turnNumber;
      await this.promptCurrentKmkPlayer(session);
      return;
    }

    if (['jenaijamais', 'quiest', 'tupreferes'].includes(session.type)) {
      await this.resolvePartyVoteRound(session);
      return;
    }

    if (session.type === 'motsinterdits' && session.item) {
      session.roundActive = false;
      this.clearTimers(session);
      await this.sendMessage(groupJid, `⏭️ Manche passée ! Le mot secret était : *${session.item.word}*`);
      await this.newGames.advanceTabooRound(session);
      return;
    }

    if (session.type === 'emojimystere' && session.item) {
      session.roundActive = false;
      this.clearTimers(session);
      await this.sendMessage(groupJid, `⏭️ Énigme passée ! C’était : *${session.item.answer}*`);
      await this.newGames.advanceEmojiMystery(session);
      return;
    }

    if (session.type === 'memoire') {
      session.roundActive = false;
      session.collectingAnswer = false;
      this.clearTimers(session);
      if (session.sequenceMessageKey) {
        await this.deleteMessage(groupJid, session.sequenceMessageKey).catch(() => {});
        session.sequenceMessageKey = null;
      }
      await this.sendMessage(groupJid, `⏭️ Manche passée ! La suite était : ${(session.sequence || []).join('  ')}`);
      await this.newGames.advanceMemoryRound(session);
      return;
    }

    if (session.type === '2verites') {
      if (session.phase === 'voting') {
        await this.newGames.resolveTwoTruthsRound(session);
      } else {
        this.clearTimers(session);
        session.speakerIndex += 1;
        await this.sendMessage(groupJid, `⏭️ Tour passé ! On passe au joueur suivant.`);
        await this.newGames.sendTwoTruthsRound(session);
      }
      return;
    }

    if (session.type === 'morpion') {
      await this.stopGame(groupJid);
      return;
    }

    session.roundActive = false;
    this.clearTimers(session);

    const item = session.items[session.currentIndex];
    const answerText = this.getItemDisplayAnswer(session.type, item);

    await this.sendMessage(groupJid, `⏭️ Manche passée ! La réponse était : *${answerText}*`);
    this.scheduleNextRound(session);
  }

  getItemDisplayAnswer(type, item) {
    if (type === 'quiz' && item.options) {
      return `${OPTION_LETTERS[item.correctIndex]}. ${item.options[item.correctIndex]}`;
    }
    if (type === 'anagramme') return item.word;
    if (type === 'calcul') return item.answer;
    return item.answers[0];
  }

  async handleTimeout(groupJid) {
    const session = this.sessions.get(groupJid);
    if (!session || !session.roundActive) return;

    session.roundActive = false;
    this.clearTimers(session);

    const item = session.items[session.currentIndex];
    const answerText = this.getItemDisplayAnswer(session.type, item);

    await this.sendMessage(
      groupJid,
      `⏰ *Temps écoulé !* Personne n'a trouvé.\n💡 La bonne réponse était : *${answerText}*`
    );
    this.sendMoodSticker(groupJid, 'ndem');

    this.scheduleNextRound(session);
  }

  scheduleNextRound(session) {
    session.currentIndex += 1;
    if (session.currentIndex >= session.items.length) {
      session.nextRoundTimer = setTimeout(() => {
        this.finishGame(session.groupJid);
      }, 2000);
    } else {
      session.nextRoundTimer = setTimeout(() => {
        this.sendCurrentRound(session);
      }, 3000);
    }
  }

  async stopGame(groupJid) {
    const session = this.sessions.get(groupJid);
    if (!session) {
      await this.sendMessage(groupJid, 'ℹ️ Aucune partie en cours dans ce groupe.');
      return;
    }
    await this.finishGame(groupJid, true);
  }

  /**
   * Permet à un joueur de quitter la partie en cours sans arrêter la partie pour les autres.
   */
  async leaveGame(groupJid, playerJid, playerName, { kickedByAdmin = false } = {}) {
    const session = this.sessions.get(groupJid);
    if (!session) {
      await this.sendMessage(groupJid, 'ℹ️ Aucune partie en cours dans ce groupe.');
      return;
    }

    const clean = String(playerJid || '').replace(/:\d+@/, '@');
    const tag = mentionTag(clean);
    const leaveVerb = kickedByAdmin ? 'a été retiré(e) par l’admin' : 'a quitté';
    const leaveIcon = kickedByAdmin ? '👢' : '👋';

    // 1. Jeux ouverts à tout le groupe (sans liste fixe de participants)
    const openGames = new Set([
      'quiz', 'devinette', 'pendu', 'anagramme', 'calcul', 'blindtest', 'justeprix',
      'motus', 'emojimystere', 'memoire', 'bac', 'paroles',
      'jenaijamais', 'quiest', 'tupreferes', 'flag',
    ]);
    if (openGames.has(session.type)) {
      await this.sendMessage(
        groupJid,
        `👋 ${tag}, tu peux simplement ne plus répondre : la partie continue tranquillement pour les autres !`,
        [clean]
      );
      return;
    }

    // 2. Jeux solo (Quitte ou Double, ou Morpion/P4/PFC contre Yuri)
    if (session.type === 'quitte' && session.player?.jid === clean) {
      await this.sendMessage(
        groupJid,
        `👋 ${tag} abandonne sa partie de *Quitte ou Double* (mise de *${session.stake} pt(s)* perdue).`,
        [clean]
      );
      await this.finishGame(groupJid, true);
      return;
    }

    // 3. Duel à mise 1v1 (!duel / !pari @ami) -> forfait, l'adversaire remporte la cagnotte
    if (session.type === 'pari' && session.mode === 'vs') {
      if (clean !== session.p1?.jid && clean !== session.p2?.jid) {
        await this.sendMessage(groupJid, `ℹ️ ${tag}, tu ne participes pas à ce duel.`, [clean]);
        return;
      }
      if (session.phase === 'challenge') {
        this.clearTimers(session);
        session.resolved = true;
        await this.sendMessage(groupJid, `👋 ${tag} a quitté le défi avant qu'il commence. Aucun point débité.`, [clean]);
        await this.finishGame(groupJid);
        return;
      }
      const loser = clean === session.p1.jid ? session.p1 : session.p2;
      const winner = clean === session.p1.jid ? session.p2 : session.p1;
      await this.sendMessage(groupJid, `🏳️ ${tag} abandonne le duel par forfait !`, [clean]);
      await this.extraGames.finishPariVs(session, winner, loser);
      return;
    }

    // 4. Pari de groupe (roulette / dés / pronostic duel)
    if (session.type === 'pari') {
      if (session.mode === 'duel' && session.phase === 'duel_playing' && (clean === session.p1?.jid || clean === session.p2?.jid)) {
        const loser = clean === session.p1.jid ? session.p1 : session.p2;
        const winner = clean === session.p1.jid ? session.p2 : session.p1;
        await this.sendMessage(groupJid, `🏳️ ${tag} abandonne le duel par forfait !`, [clean]);
        await this.extraGames.finishPariVs(session, winner, loser);
        return;
      }
      await this.sendMessage(
        groupJid,
        `👋 ${tag}, tu peux laisser tourner le pari : la partie continue pour le groupe (les mises déjà posées restent en jeu).`,
        [clean]
      );
      return;
    }

    // 5. Duels 1v1 (Morpion, Puissance 4, PFC)
    if (['morpion', 'puissance4', 'pfc'].includes(session.type)) {
      const p1Jid = session.p1?.jid || session.players?.X?.jid || session.players?.R?.jid;
      const p2Jid = session.p2?.jid || session.players?.O?.jid || session.players?.Y?.jid;
      if (clean !== p1Jid && clean !== p2Jid) {
        await this.sendMessage(groupJid, `ℹ️ ${tag}, tu ne participes pas à cette partie.`, [clean]);
        return;
      }
      if (session.vsBot || !p2Jid) {
        await this.sendMessage(groupJid, `👋 ${tag} a quitté la partie solo.`, [clean]);
        await this.finishGame(groupJid, true);
        return;
      }
      const winnerJid = clean === p1Jid ? p2Jid : p1Jid;
      await this.sendMessage(
        groupJid,
        `🏳️ ${tag} abandonne la partie ! 🏆 Victoire par forfait pour ${mentionTag(winnerJid)} !`,
        [clean, winnerJid]
      );
      await this.finishGame(groupJid);
      return;
    }

    // 6. Helper générique pour retirer un joueur d'une liste en préservant turnIndex
    const removeFromList = (list, adjustTurn = false) => {
      if (!Array.isArray(list)) return { removed: false, wasCurrent: false };
      const idx = list.findIndex((p) => (typeof p === 'string' ? p : p?.jid) === clean);
      if (idx === -1) return { removed: false, wasCurrent: false };
      const wasCurrent = adjustTurn && typeof session.turnIndex === 'number' && idx === session.turnIndex;
      list.splice(idx, 1);
      if (adjustTurn && typeof session.turnIndex === 'number') {
        if (idx < session.turnIndex) session.turnIndex -= 1;
        if (list.length === 0) session.turnIndex = 0;
        else if (session.turnIndex >= list.length) session.turnIndex = 0;
      }
      return { removed: true, wasCurrent };
    };

    // 7. Salle d'attente (waiting_ready)
    if (session.status === 'waiting_ready') {
      const r1 = removeFromList(session.participants, false);
      const r2 = removeFromList(session.players, false);
      const r3 = removeFromList(session.alive, false);
      const r4 = removeFromList(session.qualifPlayers, false);
      if (!r1.removed && !r2.removed && !r3.removed && !r4.removed) {
        await this.sendMessage(groupJid, `ℹ️ ${tag}, tu n'es pas inscrit(e) dans cette salle d'attente.`, [clean]);
        return;
      }
      const remaining = Math.max(
        session.participants?.length || 0,
        session.players?.length || 0,
        session.alive?.length || 0,
        session.qualifPlayers?.length || 0
      );
      await this.sendMessage(
        groupJid,
        `👋 ${tag} a quitté la salle d'attente (${remaining} inscrit${remaining > 1 ? 's' : ''} restant${remaining > 1 ? 's' : ''}).`,
        [clean]
      );
      if (remaining === 0) {
        await this.finishGame(groupJid, true);
      }
      return;
    }

    // 8. Loup-Garou : le joueur quitte le village (marqué éliminé) sans arrêter la partie
    if (session.type === 'loupgarou' && Array.isArray(session.players)) {
      const target = session.players.find((p) => p.jid === clean && p.alive);
      if (!target) {
        await this.sendMessage(groupJid, `ℹ️ ${tag}, tu n'es pas un joueur actif de cette partie.`, [clean]);
        return;
      }
      target.alive = false;
      const aliveCount = session.players.filter((p) => p.alive).length;
      await this.sendMessage(
        groupJid,
        `👋 ${tag} quitte le village en cours de partie (${aliveCount} survivant${aliveCount > 1 ? 's' : ''}). La partie continue !`,
        [clean]
      );
      if (aliveCount < 2) {
        await this.finishGame(groupJid);
      }
      return;
    }

    // 9. Jeux à élimination tour par tour (Chaîne de mots, La Bombe, Dés Menteurs)
    if (['chaine', 'bombe', 'des'].includes(session.type) && Array.isArray(session.alive)) {
      const { removed, wasCurrent } = removeFromList(session.alive, true);
      if (!removed) {
        await this.sendMessage(groupJid, `ℹ️ ${tag}, tu n'es plus dans cette partie.`, [clean]);
        return;
      }
      await this.sendMessage(
        groupJid,
        `${leaveIcon} ${tag} ${leaveVerb} de la partie (${session.alive.length} joueur${session.alive.length > 1 ? 's' : ''} restant${session.alive.length > 1 ? 's' : ''}) — on continue !`,
        [clean]
      );
      if (wasCurrent || session.alive.length <= 1) {
        this.clearTimers(session);
        if (session.type === 'chaine') await this.extraGames.promptChaineTurn(session);
        else if (session.type === 'bombe') await this.extraGames.promptBombeTurn(session);
        else if (session.type === 'des') await this.extraGames.startDesRound(session);
      }
      return;
    }

    // 10. Tous les autres jeux multi-joueurs (VoA, KMK, Bouteille, Chrono, Procès, Thermo, Match, Cadavre, Infiltré, Bluff, QPC, Tournoi, Confession, Compatibilité, Mots Interdits)
    const rPart = removeFromList(session.participants, true);
    const rPlay = removeFromList(session.players, !session.participants);
    const rAlive = removeFromList(session.alive, !session.participants && !session.players);
    const rQual = removeFromList(session.qualifPlayers, false);

    if (!rPart.removed && !rPlay.removed && !rAlive.removed && !rQual.removed) {
      await this.sendMessage(groupJid, `ℹ️ ${tag}, tu ne participes pas à la partie en cours.`, [clean]);
      return;
    }

    const activeList = session.participants || session.players || session.alive || session.qualifPlayers || [];
    const remaining = activeList.length;

    if (remaining < 2) {
      await this.sendMessage(
        groupJid,
        `👋 ${tag} a quitté la partie. Plus assez de joueurs (${remaining}) pour continuer — fin de la partie !`,
        [clean]
      );
      await this.finishGame(groupJid);
      return;
    }

    await this.sendMessage(
      groupJid,
      `${leaveIcon} ${tag} ${leaveVerb} de la partie (${remaining} joueurs restants). La partie continue sans interruption !`,
      [clean]
    );

    // Si c'était le tour du joueur qui vient de partir, on passe proprement au suivant
    if (session.type === 'voa' && session.currentTarget?.jid === clean) {
      await this.promptNextTruthOrDareTurn(groupJid);
    } else if (session.type === 'proces' && session.accused?.jid === clean) {
      this.clearTimers(session);
      await this.extraGames.nextProcesRound(session);
    } else if (session.type === 'thermo' && session.master?.jid === clean) {
      this.clearTimers(session);
      await this.extraGames.nextThermoRound(session);
    }
  }

  async finishGame(groupJid, stoppedManually = false) {
    const session = this.sessions.get(groupJid);
    if (!session) return;

    this.clearTimers(session);
    this.sessions.delete(groupJid);

    if (stoppedManually && session.type === 'pari' && !session.resolved) {
      await this.extraGames.refundPariBets(session);
      await this.sendMessage(
        groupJid,
        `🛑 *PARI ARRÊTÉ* — Toutes les mises déjà engagées ont été remboursées !`
      );
      return;
    }

    const title = stoppedManually ? '🛑 *PARTIE ARRÊTÉE*' : '🏁 *PARTIE TERMINÉE !*';

    // Pour Action ou Vérité (jeu d'ambiance sans points), message de fin propre
    if (session.type === 'voa') {
      await this.sendMessage(
        groupJid,
        `${title}\n\n🔥 Merci à tous d'avoir joué à *Action ou Vérité* ! Relancez avec *${config.prefix}voa* quand vous voulez.`
      );
      return;
    }

    // Pour Je n'ai jamais, affiche les titres spéciaux "Plus chaud" et "Plus sage"
    if (session.type === 'jenaijamais' && session.participants.length > 0) {
      const rankedYes = session.participants
        .map((p) => ({ jid: p.jid, yes: session.yesCounts.get(p.jid) || 0 }))
        .sort((a, b) => b.yes - a.yes);
      const hottest = rankedYes[0];
      const purest = rankedYes[rankedYes.length - 1];
      const mentions = [...new Set([hottest.jid, purest.jid])];
      await this.sendMessage(
        groupJid,
        `${title}\n\n` +
          `🔥 *Le/la plus chaud(e) :* ${mentionTag(hottest.jid)} (${hottest.yes} "oui")\n` +
          `😇 *Le/la plus sage :* ${mentionTag(purest.jid)} (${purest.yes} "oui")`,
        mentions
      );
      return;
    }

    const ranked = [...session.scores.entries()].sort((a, b) => b[1].points - a[1].points);

    if (ranked.length === 0) {
      await this.sendMessage(
        groupJid,
        `${title}\n\nAucun point marqué cette fois-ci. Tape *${config.prefix}aide* pour choisir un autre jeu !`
      );
      return;
    }

    const [winnerJid, winnerStats] = ranked[0];

    await scoreRepository.recordGameFinished({
      groupJid,
      groupName: session.groupName,
      gameType: session.type,
      winnerJid,
      winnerName: winnerStats.name,
      totalRounds: Math.max(1, session.currentIndex || 1),
      topScore: winnerStats.points,
      startedAt: session.startedAt,
    });

    // Pour le Morpion et Puissance 4, on a déjà annoncé la victoire juste avant
    if ((session.type === 'morpion' || session.type === 'puissance4') && !stoppedManually) return;

    const mentions = [];
    const lines = ranked.map(([jid, stats], idx) => {
      mentions.push(jid);
      const medal = MEDALS[idx] || `${idx + 1}.`;
      return `${medal} ${mentionTag(jid)} — *${stats.points} pts* (${stats.correct} bonne${stats.correct > 1 ? 's' : ''} réponse${stats.correct > 1 ? 's' : ''})`;
    });

    await this.sendMessage(
      groupJid,
      `${title}\n\n🏆 *Podium de la partie :*\n${lines.join('\n')}\n\n_Tape *${config.prefix}top* pour voir le classement général du groupe !_`,
      mentions
    );
    if (!stoppedManually) {
      this.sendMoodSticker(groupJid, 'bravo', { force: true });
    }
  }
}
