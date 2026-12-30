import { config } from '../config.js';
import { scoreRepository } from '../db/repository.js';
import { DARES, TRUTHS } from '../data/truthOrDare.js';
import { GAME_RULES, formatRulesMessage } from '../data/rules.js';
import { getDailyChallenge } from '../data/dailyChallenge.js';
import { normalizeText } from '../utils/normalize.js';
import { yuriBrain } from '../ai/yuriBrain.js';
import { formatWeeklyStatusMessage } from '../games/weeklyTournament.js';
import { ACHIEVEMENTS, formatAchievementsMessage } from '../data/achievements.js';
import { computePlayerLevel, formatLeaguesGuideMessage } from '../utils/levels.js';

export { computePlayerLevel };

const MEDALS = ['🥇', '🥈', '🥉'];
const disabledGroups = new Set();
const enabledGroups = new Set(); // Groupes explicitement activés via !yuri on
let requireGroupOptIn = true;
let globalDisabled = false;
const dynamicOwnerJids = new Set();
const blacklistedPlayers = new Map(); // cleanJid -> { jid, altJid, reason, addedAt }
const blacklistNoticeCooldown = new Map(); // cleanJid -> timestamp
const botStartedAt = Date.now();
const OWNER_CLAIM_CODE = (process.env.OWNER_CLAIM_CODE || 'YURI237').trim().toUpperCase();

let routerStateLoaded = false;
let routerStatePromise = null;
let routerStateLastAttempt = 0;

/**
 * Garantit que les groupes activés (!yuri on), l'état de pause, le créateur et la liste noire
 * sont bien chargés depuis Supabase (avec retry automatique si Supabase avait un hoquet au boot).
 */
export async function ensureRouterStateLoaded() {
  if (!scoreRepository.useSupabase || routerStateLoaded) return;
  if (routerStatePromise) return routerStatePromise;

  const now = Date.now();
  if (now - routerStateLastAttempt < 2500) return;
  routerStateLastAttempt = now;

  routerStatePromise = (async () => {
    try {
      const state = await scoreRepository.loadRouterStateStrict();
      for (const j of state.ownerJids || []) {
        if (j) dynamicOwnerJids.add(j);
      }
      for (const entry of state.blacklist || []) {
        if (entry?.jid) blacklistedPlayers.set(entry.jid, entry);
      }
      for (const g of state.enabledGroups || []) {
        if (g) enabledGroups.add(g);
      }
      for (const g of state.disabledGroups || []) {
        if (g) disabledGroups.add(g);
      }
      globalDisabled = Boolean(state.globalDisabled);
      routerStateLoaded = true;
    } catch (err) {
      console.warn(
        `⚠️ Chargement initial état Yuri différé (${err?.message || err}) — nouvel essai automatique au prochain événement.`
      );
    } finally {
      routerStatePromise = null;
    }
  })();

  return routerStatePromise;
}

export function isBlacklistedSender(senderJid = '', senderAltJid = '') {
  if (isOwnerSender(senderJid, senderAltJid)) return false;
  const cleanSender = String(senderJid || '').replace(/:\d+@/, '@');
  const cleanAlt = String(senderAltJid || '').replace(/:\d+@/, '@');

  if (blacklistedPlayers.has(cleanSender) || (cleanAlt && blacklistedPlayers.has(cleanAlt))) {
    return true;
  }

  const senderDigits = [cleanSender, cleanAlt]
    .map((j) => j.split('@')[0].replace(/\D/g, ''))
    .filter((d) => d.length >= 9);

  for (const entry of blacklistedPlayers.values()) {
    const entryDigits = [entry.jid, entry.altJid]
      .filter(Boolean)
      .map((j) => String(j).split('@')[0].replace(/\D/g, ''))
      .filter((d) => d.length >= 9);

    for (const sd of senderDigits) {
      for (const ed of entryDigits) {
        if (sd === ed || sd.endsWith(ed) || ed.endsWith(sd)) {
          return true;
        }
      }
    }
  }
  return false;
}

export function clearBlacklistCache() {
  blacklistedPlayers.clear();
  blacklistNoticeCooldown.clear();
}

export function setRequireGroupOptIn(flag) {
  requireGroupOptIn = Boolean(flag);
}

export function enableGroupInCache(chatJid) {
  if (!chatJid) return;
  enabledGroups.add(chatJid);
  disabledGroups.delete(chatJid);
}

export function disableGroupInCache(chatJid) {
  if (!chatJid) return;
  enabledGroups.delete(chatJid);
}

export function isGroupPaused(chatJid) {
  if (globalDisabled) return true;
  if (chatJid && chatJid.endsWith('@g.us')) {
    if (disabledGroups.has(chatJid)) return true;
    if (requireGroupOptIn && !enabledGroups.has(chatJid)) return true;
  }
  return false;
}

function mentionTag(jid) {
  return `@${jid.split('@')[0]}`;
}

/**
 * Vérifie si l'expéditeur est le créateur du bot (numéro, altJID ou LID enregistré via !claim).
 */
export function isOwnerSender(senderJid = '', senderAltJid = '') {
  const cleanSender = String(senderJid || '').replace(/:\d+@/, '@');
  const cleanAlt = String(senderAltJid || '').replace(/:\d+@/, '@');

  if (dynamicOwnerJids.has(cleanSender) || (cleanAlt && dynamicOwnerJids.has(cleanAlt))) {
    return true;
  }

  const candidates = [cleanSender, cleanAlt]
    .map((j) => j.split('@')[0].replace(/\D/g, ''))
    .filter(Boolean);

  for (const cand of candidates) {
    for (const ownerNum of config.ownerNumbers) {
      if (!ownerNum) continue;
      if (cand === ownerNum || cand.endsWith(ownerNum) || ownerNum.endsWith(cand)) {
        if (Math.min(cand.length, ownerNum.length) >= 9) {
          return true;
        }
      }
    }
  }
  return false;
}

function buildAdminHelpMessage() {
  const p = config.prefix;
  return (
    `👑 *Bonjour ${config.ownerName} ! — PANNEAU CRÉATEUR DE ${config.botName.toUpperCase()}*\n` +
    `_(Commandes exclusivement réservées à ${config.ownerName})_\n\n` +
    `• \`${p}yuri on\` — Activer ${config.botName} dans CE groupe (obligatoire par défaut)\n` +
    `• \`${p}yuri off\` — Désactiver ${config.botName} dans CE groupe\n` +
    `• \`${p}groupes\` — Lister tous les groupes où ${config.botName} est active (envoyé en MP)\n` +
    `• \`${p}desactiver\` / \`${p}activer\` — Mettre en pause / réactiver dans ce groupe\n` +
    `• \`${p}off\` (ou \`${p}desactiver global\`) — Désactiver ${config.botName} dans TOUS les groupes\n` +
    `• \`${p}on\` (ou \`${p}activer global\`) — Lever la pause globale (les groupes \`${p}yuri on\` reprennent)\n` +
    `• \`${p}ajout action <texte>\` — Ajouter une Action hot dans Supabase\n` +
    `• \`${p}ajout verite <texte>\` — Ajouter une Vérité hot dans Supabase\n` +
    `• \`${p}donner @joueur <pts>\` — Ajouter des points à un joueur\n` +
    `• \`${p}retirer @joueur <pts>\` — Retirer des points à un joueur\n` +
    `• \`${p}resetscores\` — Remettre à zéro les scores de ce groupe\n` +
    `• \`${p}resetscores global\` — Remettre à zéro TOUS les scores\n` +
    `• \`${p}forcerstop\` — Couper immédiatement la partie en cours\n` +
    `• \`${p}kick @joueur\` (ou \`${p}retirer @joueur\`) — Retirer un joueur de la partie en cours\n` +
    `• \`${p}ban @joueur [raison]\` — Ajouter un joueur à la liste noire\n` +
    `• \`${p}unban @joueur\` — Retirer un joueur de la liste noire\n` +
    `• \`${p}banlist\` — Voir tous les joueurs sur la liste noire\n` +
    `• \`${p}stickersave [cat]\` — Enregistrer un sticker WhatsApp\n` +
    `• \`${p}oublie\` — Effacer la mémoire IA de ce groupe\n` +
    `• \`${p}animateur on/off\` — Activer/désactiver les réactions d'animatrice\n` +
    `• \`${p}tournois on/off\` — Activer/désactiver le tournoi hebdo auto dans CE groupe\n` +
    `• \`${p}saison reset [nom]\` — Clôturer la saison, distribuer les trophées & reset scores\n` +
    `• \`${p}config jeu off/on <jeu>\` — Désactiver/activer un jeu dans ce groupe\n` +
    `• \`${p}config niveau <facile|normal|difficile>\` — Niveau par défaut du groupe\n` +
    `• \`${p}config temps quiz/devinette <sec>\` — Durée des manches du groupe\n` +
    `• \`${p}statut\` — Voir l'état technique de ${config.botName}`
  );
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function buildBannedRebuke(senderJid) {
  const tag = mentionTag(senderJid);
  return pickRandom([
    `🙄 ${tag}, go kass dis donc ! Tu es sur la *liste noire*, on ne joue pas avec toi ici.`,
    `😒 Encore toi ${tag} ? Go kass dis donc ! Tu es sur la *liste noire*, assieds-toi sur le banc en silence.`,
    `🚫 ${tag}, garde ton souffle. Tant que tu es sur la *liste noire*, tu ne touches à aucun jeu ici. Circule.`,
    `💅 Oups ${tag}, porte fermée. Les bannis de la *liste noire* n'ont pas leur mot à dire ici.`,
  ]);
}

function buildHelpMessages(filterRaw = '') {
  const p = config.prefix;
  const key = normalizeText(filterRaw || '');

  const msgHot =
    `🎮 *${config.botName.toUpperCase()} — 41 JEUX (1/4)*\n` +
    `✨ *Comment jouer ?*\n` +
    `1. Envoie le numéro ou le nom du jeu (ex: \`${p}6\` ou \`${p}quiz\`)\n` +
    `2. Tu peux ajouter un nombre, un niveau ou \`@ami\` (ex: \`${p}jnj 10\`, \`${p}calcul facile\`)\n` +
    `3. Pour arrêter une partie : \`${p}stop\`\n\n` +
    `🔥 *JEUX HOT & SOIRÉE 18+* _(13 jeux)_\n\n` +
    `• \`${p}1\` 🔥 *Action ou Vérité* (\`${p}voa\`) — Réponds vrai ou fais un défi.\n` +
    `• \`${p}2\` 🍻 *Je n'ai jamais* (\`${p}jnj\`) — Vote \`oui\` ou \`non\` _(ex: \`${p}jnj 10\` pour 10 tours)_.\n` +
    `• \`${p}3\` 👀 *Qui est le plus…* (\`${p}qui\`) — Vote pour quelqu'un _(ex: \`${p}qui 8\` pour 8 tours)_.\n` +
    `• \`${p}4\` 💋 *Kiss / Marry / Kill* (\`${p}kmk\`) — Choisis qui embrasser, marier ou éliminer.\n` +
    `• \`${p}5\` ⚖️ *Tu préfères ?* (\`${p}tp\`) — Vote \`A\` ou \`B\` _(ex: \`${p}tp 10\` pour 10 dilemmes)_.\n` +
    `• \`${p}15\` 💌 *Confessions* (\`${p}confession\`) — Envoie un secret en privé, le groupe devine qui c'est.\n` +
    `• \`${p}16\` 🍾 *La Bouteille* (\`${p}bouteille\`) — Tire deux personnes au hasard pour un défi chaud.\n` +
    `• \`${p}17\` ❤️‍🔥 *Compatibilité* (\`${p}compat\`) — Score en % _(ex: \`${p}compat @ami\` avec une personne)_.\n` +
    `• \`${p}18\` 🚦 *Green ou Red Flag* (\`${p}flag\`) — Vote \`green\` ou \`red\` _(ex: \`${p}flag 10\` pour 10 tours)_.\n` +
    `• \`${p}19\` ⚡ *Chrono Hot* (\`${p}chrono\`) — Donne 3 réponses chaudes en 45 secondes.\n` +
    `• \`${p}31\` ⚖️ *Le Procès* (\`${p}proces\`) — Le groupe juge quelqu'un et lui donne un gage.\n` +
    `• \`${p}32\` 🌡️ *Thermomètre* (\`${p}thermo\`) — Devine la note secrète (1 à 10) d'un joueur.\n` +
    `• \`${p}33\` 💘 *Match Secret* (\`${p}match\`) — Dis ton crush en privé, révélé seulement si c'est réciproque.`;

  const msgCulture =
    `🧠 *CULTURE, MUSIQUE & MOTS (2/4)* _(17 jeux)_\n` +
    `_Envoie le numéro ou la commande pour jouer !_\n\n` +
    `• \`${p}6\` 🎯 *Quiz* (\`${p}quiz\`) — Questions rapides _(ex: \`${p}quiz foot 5\` pour un thème, \`${p}quiz ms\` : 1 erreur = dehors)_.\n` +
    `• \`${p}7\` 🧩 *Devinettes* (\`${p}devinette\`) — Trouve grâce aux indices _(ex: \`${p}devinette 5\` ou \`${p}devinette mangas 5\`)_.\n` +
    `• \`${p}8\` 🪢 *Le Pendu* (\`${p}pendu\`) — Devine le mot lettre par lettre (6 vies).\n` +
    `• \`${p}9\` 🔤 *Anagrammes* (\`${p}anagramme\`) — Remets les lettres dans l'ordre _(ex: \`${p}anagramme 5\` pour 5 mots)_.\n` +
    `• \`${p}10\` 🧮 *Calcul Rapide* (\`${p}calcul\`) — Premier bon résultat gagne _(ex: \`${p}calcul facile\` ou \`${p}calcul difficile\`)_.\n` +
    `• \`${p}21\` 🎵 *Blind Test* (\`${p}blindtest\`) — Trouve le chanteur ou le titre _(ex: \`${p}blindtest 8\` pour 8 sons)_.\n` +
    `• \`${p}22\` 💰 *Le Juste Prix* (\`${p}justeprix\`) — Devine le prix en FCFA _(ex: \`${p}justeprix 5\` pour 5 objets)_.\n` +
    `• \`${p}23\` 🏆 *Champion* (\`${p}qpc\`) — 4 manches de plus en plus dures.\n` +
    `• \`${p}24\` 🟩 *Motus* (\`${p}motus\`) — Trouve le mot caché en 6 essais.\n` +
    `• \`${p}26\` 🚫 *Mots Interdits* (\`${p}motsinterdits\`) — Fais deviner un mot sans dire les mots interdits.\n` +
    `• \`${p}27\` 😎 *Emoji Mystère* (\`${p}emojimystere\`) — Devine ce que veulent dire les emojis _(ex: \`${p}emojimystere 8\` pour 8 manches)_.\n` +
    `• \`${p}29\` 🧠 *Mémoire* (\`${p}memoire\`) — Retiens les emojis avant suppression _(ex: \`${p}memoire 8\` pour 8 manches)_.\n` +
    `• \`${p}30\` 🎭 *2 Vérités, 1 Mensonge* (\`${p}2verites\`) — Chaque joueur envoie ses 3 phrases en privé, les autres devinent le mensonge.\n` +
    `• \`${p}34\` 🗺️ *Baccalauréat* (\`${p}bac\`) — 26 lettres de l'alphabet, 3 mots par manche _(ex: \`${p}bac 10\` pour 10 manches)_.\n` +
    `• \`${p}35\` 🔗 *Chaîne de Mots* (\`${p}chaine\`) — Ton mot commence par la dernière lettre du précédent.\n` +
    `• \`${p}36\` 💣 *La Bombe* (\`${p}bombe\`) — Donne vite un mot avec la syllabe avant que ça explose.\n` +
    `• \`${p}37\` 🎤 *Finis les Paroles* (\`${p}paroles\`) — Complète la chanson _(ex: \`${p}paroles 5\` pour 5 refrains)_.`;

  const msgBluffDuels =
    `⚔️ *BLUFF, DUELS & PARIS (3/4)* _(11 jeux)_\n` +
    `_Envoie le numéro ou la commande pour jouer !_\n\n` +
    `• \`${p}11\` ❌ *Morpion* (\`${p}morpion\`) — Aligne 3 symboles _(solo ou \`${p}morpion @ami\` en 1v1)_.\n` +
    `• \`${p}12\` 🔴 *Puissance 4* (\`${p}p4\`) — Aligne 4 jetons _(solo ou \`${p}p4 @ami\` en 1v1)_.\n` +
    `• \`${p}13\` 🐺 *Loup-Garou* (\`${p}lg\`) — Trouve les loups cachés dans le village (dès 4 joueurs).\n` +
    `• \`${p}14\` 🕵️ *L'Infiltré* (\`${p}infiltre\`) — Un joueur a un mot différent : démasquez-le (dès 3 joueurs).\n` +
    `• \`${p}20\` 🏟️ *Mini-Tournoi* (\`${p}tournoi\`) — Plusieurs jeux à la suite pour sacrer le champion.\n` +
    `• \`${p}25\` 🎭 *Duel de Bluff* (\`${p}bluff\`) — Invente un truc sur toi, piège le groupe.\n` +
    `• \`${p}28\` 📖 *Cadavre Exquis* (\`${p}cadavre\`) — Inventez une histoire drôle phrase par phrase.\n` +
    `• \`${p}38\` 🎲 *Dés Menteurs* (\`${p}des\`) — Bluffe sur les dés cachés des joueurs.\n` +
    `• \`${p}39\` 🥊 *Pierre-Feuille-Ciseaux* (\`${p}pfc\`) — Contre Yuri ou un ami _(ex: \`${p}pfc @ami\`)_.\n` +
    `• \`${p}40\` 🪙 *Quitte ou Double* (\`${p}quitte\`) — Mise 1 à 5 vrais points max sur des questions hardcore _(ex: \`${p}quitte 5\`)_.\n` +
    `• \`${p}41\` 🎰 *Pari & Duel* (\`${p}pari\`) — Mise tes points :\n` +
    `   _\`${p}pari 5\` (roulette) • \`${p}pari 5 des\` (dés) • \`${p}pari 5 @A @B\` (vrai duel) • \`${p}duel 5 @ami\` (1v1)_.`;

  const msgUtils =
    `⚙️ *COMMANDES UTILES (4/4)*\n\n` +
    `🎮 *Pendant un jeu* :\n` +
    `• \`moi\` ou \`${p}rejoindre\` — Entrer dans une partie (même en cours)\n` +
    `• \`prêt\` — Démarrer la partie\n` +
    `• \`${p}regles quiz\` — Lire les règles d'un jeu\n` +
    `• \`${p}indice\` • \`${p}skip\` • \`${p}quitter\` (partir sans arrêter) • \`${p}stop\`\n\n` +
    `🏆 *Tes points & ton niveau* :\n` +
    `• \`${p}defi\` — Le défi du jour\n` +
    `• \`${p}profil\` — Voir tes points, ton niveau et tes badges\n` +
    `• \`${p}top\` — Classement du groupe (\`${p}top global\` pour tout le monde)\n` +
    `• \`${p}ligue\` • \`${p}succes\` • \`${p}hebdo\` (tournoi de la semaine)\n\n` +
    `💬 *Parler à ${config.botName}* : commence ta phrase par \`Yuri, ...\`\n` +
    `💡 *Voir une seule liste* : \`aide hot\` • \`aide culture\` • \`aide bluff\` • \`aide profil\`\n` +
    `👑 _${config.botName} — 41 JEUX • Créée par *${config.ownerName}*_`;

  if (['1', 'hot', 'soiree', '18', '18+'].includes(key)) return [msgHot];
  if (['2', 'culture', 'quiz', 'mots', 'musique', 'maths'].includes(key)) return [msgCulture];
  if (['3', 'bluff', 'duel', 'duels', 'strategie', 'tournoi', 'tournois'].includes(key)) return [msgBluffDuels];
  if (['4', 'profil', 'commandes', 'commande', 'ligue', 'ligues', 'infos'].includes(key)) return [msgUtils];

  return [msgHot, msgCulture, msgBluffDuels, msgUtils];
}

async function sendCategorizedHelp(sendMessage, chatJid, filterRaw = '') {
  const messages = buildHelpMessages(filterRaw);
  for (const m of messages) {
    await sendMessage(chatJid, m);
  }
}

/**
 * Routeur de commandes et de réponses de jeu.
 */
export async function handleIncomingMessage({
  chatJid,
  groupName,
  senderJid,
  senderAltJid = '',
  senderName,
  text,
  mentionedJids = [],
  messageKey = null,
  gameManager,
  sendMessage,
  sendSticker = async () => {},
  getStickerBuffer = async () => null,
}) {
  const trimmed = (text || '').trim();
  if (!trimmed) return;

  await ensureRouterStateLoaded();

  const p = config.prefix;
  const isOwner = isOwnerSender(senderJid, senderAltJid);
  const isBanned = !isOwner && isBlacklistedSender(senderJid, senderAltJid);
  const isGroup = chatJid.endsWith('@g.us');
  const groupActive = !isGroup || !isGroupPaused(chatJid);

  // Si Yuri n'est pas activée dans ce groupe (!yuri on) ou est en pause :
  // - silence total pour tous les membres
  // - seul le créateur peut lui envoyer une commande préfixée (ex: !yuri on, !admin, !statut)
  if (!groupActive) {
    if (!isOwner || !trimmed.startsWith(p)) {
      return;
    }
  }

  // En discussion privée (MP), priorise les actions secrètes de Loup-Garou (Nuit / Sorcière / Chasseur)
  if (!chatJid.endsWith('@g.us') && !isBanned && typeof gameManager.handlePrivateGameMessage === 'function') {
    const handledDm = await gameManager.handlePrivateGameMessage({
      senderJid,
      senderAltJid,
      text: trimmed,
    });
    if (handledDm) return;
  }

  // Appel direct du bot par son nom :
  // - "Yuri" seul (ou "salut yuri") -> envoie UNIQUEMENT son sticker signature (sauf joueur banni -> remballé sèchement !)
  // - "Yuri <question>" -> déclenche le cerveau IA de Yuri !
  // Pour la liste des jeux, les joueurs écrivent "aide" ou "!aide".
  const normFull = normalizeText(trimmed);
  const unprefixedHelpMatch = normFull.match(
    /^(?:aide|menu|jeux)(?:\s+(1|2|3|4|hot|soiree|18|culture|quiz|mots|musique|maths|bluff|duel|duels|strategie|tournoi|tournois|profil|commandes|commande|ligue|ligues|infos))?$/
  );
  if (unprefixedHelpMatch) {
    if (isBanned) {
      await sendMessage(chatJid, buildBannedRebuke(senderJid), [senderJid]);
      return;
    }
    await sendCategorizedHelp(sendMessage, chatJid, unprefixedHelpMatch[1] || '');
    return;
  }

  if (normFull === 'yuri') {
    if (isBanned) {
      await sendMessage(
        chatJid,
        `🙄 ${mentionTag(senderJid)}, ne prononce même pas mon nom. Tu es sur la *liste noire*, passe ton chemin.`,
        [senderJid]
      );
      const ndem = await scoreRepository.getRandomSticker('ndem');
      if (ndem) await sendSticker(chatJid, ndem);
      return;
    }
    const yuriSticker = await scoreRepository.getRandomSticker('yuri');
    if (yuriSticker) {
      const sentOk = await sendSticker(chatJid, yuriSticker);
      if (sentOk === false) {
        await sendMessage(chatJid, `👋 Oui ? Tape *aide* pour voir les 41 jeux !`);
      }
    } else {
      await sendMessage(chatJid, `👋 Oui ? Tape *aide* pour voir les 41 jeux !`);
    }
    return;
  }

  const COMPLIMENT_REGEX =
    /\b(merci|bravo|je t aime|jetaime|t aime|taime|meilleur|meilleure|genial|geniale|incroyable|trop fort|trop forte|tu geres|t es fort|t es forte|mon coeur|mignon|mignonne|bg|boss|champion|magnifique|super|parfait|parfaite|adore|love|bisou|bisous|coeur|chouchou|cool|top)\b/i;

  // Yuri répond uniquement lorsque la phrase commence par "Yuri"
  const yuriPromptMatch = trimmed.match(/^yuri[\s,:\-?!]+(.+)$/i);

  if (yuriPromptMatch && yuriPromptMatch[1]?.trim()) {
    const hasCompliment = COMPLIMENT_REGEX.test(normFull);
    if (!yuriBrain.isEnabled() && hasCompliment && !isBanned) {
      const buf =
        (await scoreRepository.getRandomSticker('amour')) ||
        (await scoreRepository.getRandomSticker('bravo')) ||
        (await scoreRepository.getRandomSticker());
      if (buf) sendSticker(chatJid, buf).catch(() => {});
      await sendMessage(chatJid, `🥰 Merci beaucoup ${mentionTag(senderJid)} ! Tu gères aussi 🔥`, [senderJid]);
      return;
    }
    const [vip, playerStats] = !isOwner && !isBanned
      ? await Promise.all([
          scoreRepository.getPlayerVipStatus(chatJid, senderJid).catch(() => null),
          scoreRepository.getPlayerProfile(chatJid, senderJid).catch(() => null),
        ])
      : [null, null];
    const isTop1 = Boolean(vip && (vip.groupRank === 1 || vip.globalRank === 1));
    const aiRes = await yuriBrain.ask({
      groupJid: chatJid,
      senderJid,
      senderName,
      isOwner,
      isBanned,
      isTop1,
      playerStats,
      prompt: yuriPromptMatch[1].trim(),
    });
    await sendMessage(chatJid, aiRes.text);
    const chosenCat = isBanned
      ? aiRes.stickerCategory === 'ndem'
        ? 'ndem'
        : null
      : aiRes.stickerCategory || (hasCompliment ? 'amour' : null);
    if (chosenCat) {
      const buf =
        (await scoreRepository.getRandomSticker(chosenCat)) ||
        (chosenCat === 'amour' ? await scoreRepository.getRandomSticker('bravo') : null);
      if (buf) await sendSticker(chatJid, buf);
    }
    return;
  }

  if (trimmed.startsWith(p)) {
    const withoutPrefix = trimmed.slice(p.length).trim();
    if (!withoutPrefix) return;

    const [rawCmd, ...args] = withoutPrefix.split(/\s+/);
    const numShortcuts = {
      1: 'voa',
      2: 'jnj',
      3: 'qui',
      4: 'kmk',
      5: 'tp',
      6: 'quiz',
      7: 'devinette',
      8: 'pendu',
      9: 'anagramme',
      10: 'calcul',
      11: 'morpion',
      12: 'p4',
      13: 'loupgarou',
      14: 'infiltre',
      15: 'confession',
      16: 'bouteille',
      17: 'compatibilite',
      18: 'flag',
      19: 'chrono',
      20: 'tournoi',
      21: 'blindtest',
      22: 'justeprix',
      23: 'qpc',
      24: 'motus',
      25: 'bluff',
      26: 'motsinterdits',
      27: 'emojimystere',
      28: 'cadavre',
      29: 'memoire',
      30: '2verites',
      31: 'proces',
      32: 'thermo',
      33: 'match',
      34: 'bac',
      35: 'chaine',
      36: 'bombe',
      37: 'paroles',
      38: 'des',
      39: 'pfc',
      40: 'quitte',
      41: 'pari',
    };
    const cmd = numShortcuts[rawCmd] || rawCmd.toLowerCase();

    // Commande d'activation / désactivation par groupe : !yuri on / !yuri off (créateur uniquement)
    if (cmd === 'yuri' && args.length > 0) {
      const sub = normalizeText(args[0] || '');
      if (['on', 'activer', 'start', 'off', 'desactiver', 'stop'].includes(sub)) {
        if (!isOwner) {
          if (groupActive) {
            await sendMessage(
              chatJid,
              `🔒 Commande réservée exclusivement à mon créateur *${config.ownerName}*.`
            );
          }
          return;
        }
        if (!chatJid.endsWith('@g.us')) {
          await sendMessage(
            chatJid,
            `ℹ️ Utilise \`${p}yuri on\` ou \`${p}yuri off\` directement dans le groupe concerné (ou \`${p}off\` / \`${p}on\` pour la pause globale).`
          );
          return;
        }
        const enable = ['on', 'activer', 'start'].includes(sub);
        if (enable) {
          enabledGroups.add(chatJid);
          disabledGroups.delete(chatJid);
          await Promise.all([
            scoreRepository.saveEnabledGroups?.([...enabledGroups]),
            scoreRepository.saveDisabledGroups?.([...disabledGroups]),
            scoreRepository.ensureGroupName?.(chatJid, groupName),
          ]);
          await sendMessage(
            chatJid,
            `✅ Bien reçu *${config.ownerName}* ! *${config.botName}* est maintenant *ACTIVE* dans ce groupe ! 🎮✨\n` +
              `_Tape *aide* pour voir les jeux • \`${p}yuri off\` pour me désactiver ici._`
          );
        } else {
          enabledGroups.delete(chatJid);
          disabledGroups.add(chatJid);
          await Promise.all([
            scoreRepository.saveEnabledGroups?.([...enabledGroups]),
            scoreRepository.saveDisabledGroups?.([...disabledGroups]),
          ]);
          if (gameManager.hasActiveGame(chatJid)) {
            await gameManager.stopGame(chatJid);
          }
          await sendMessage(
            chatJid,
            `😴 Bien reçu *${config.ownerName}* ! *${config.botName}* est maintenant *DÉSACTIVÉE* dans ce groupe.\n` +
              `_Je resterai silencieuse ici jusqu'à \`${p}yuri on\`._`
          );
        }
        return;
      }
    }

    // Dans un groupe non activé (!yuri on pas encore fait), seul le créateur peut utiliser les commandes d'activation/admin
    const INACTIVE_GROUP_ALLOWED_CMDS = new Set([
      'claim', 'admin', 'owner', 'statut', 'botinfo',
      'groupe', 'groupes', 'group', 'groups', 'listegroupes', 'groupesactifs', 'yurigroupes',
      'activer', 'desactiver', 'désactiver', 'on', 'off', 'stopall', 'pauseglobale',
    ]);
    if (!groupActive && !INACTIVE_GROUP_ALLOWED_CMDS.has(cmd)) {
      return;
    }

    // Commande d'enregistrement du LID créateur (!claim YURI237)
    if (cmd === 'claim') {
      const code = (args[0] || '').trim().toUpperCase();
      if (code === OWNER_CLAIM_CODE) {
        const cleanSender = String(senderJid || '').replace(/:\d+@/, '@');
        dynamicOwnerJids.add(cleanSender);
        await scoreRepository.saveOwnerJid?.(cleanSender);
        await sendMessage(
          chatJid,
          `👑 Identifiant créateur enregistré de façon permanente ! *${config.botName}* te reconnaîtra désormais dans tous les groupes.\nTape \`${p}admin\` pour ouvrir ton panneau !`
        );
      } else {
        await sendMessage(chatJid, '🔒 Code créateur invalide.');
      }
      return;
    }

    if (cmd === 'createur' || cmd === 'créateur') {
      if (isOwner) {
        const extra = chatJid.endsWith('@g.us') ? '' : `\n👉 Tape \`${p}admin\` pour ouvrir ton panneau privé !`;
        await sendMessage(
          chatJid,
          `👑 Mais c'est toi mon créateur préféré *${config.ownerName}* 😏✨${extra}`
        );
      } else {
        await sendMessage(
          chatJid,
          pickRandom([
            `🙄 ${mentionTag(senderJid)}, go kass dis donc ! Mon créateur ne te regarde absolument pas — va plutôt jouer.`,
            `😒 Toujours dans le kongossa ${mentionTag(senderJid)} ? Ce qui concerne mon créateur n'est pas tes oignons. Ferme le dossier.`,
            `💅 ${mentionTag(senderJid)}, curiosité mal placée ! Tu n'as pas besoin de savoir quoi que ce soit sur mon créateur. Retourne jouer.`,
          ]),
          [senderJid]
        );
      }
      return;
    }

    // === COMMANDES EXCLUSIVES DU CRÉATEUR ===
    const ownerCommands = new Set([
      'admin',
      'owner',
      'activer',
      'desactiver',
      'désactiver',
      'off',
      'on',
      'stopall',
      'pauseglobale',
      'ajout',
      'ajouter',
      'donner',
      'retirer',
      'resetscores',
      'forcerstop',
      'kick',
      'exclure',
      'virer',
      'statut',
      'botinfo',
      'groupe',
      'groupes',
      'group',
      'groups',
      'listegroupes',
      'groupesactifs',
      'yurigroupes',
      'ban',
      'bloquer',
      'blacklist',
      'unban',
      'deban',
      'déban',
      'debloquer',
      'débloquer',
      'banlist',
      'listenoire',
    ]);

    if (ownerCommands.has(cmd)) {
      if (!isOwner) {
        await sendMessage(
          chatJid,
          `🔒 Commande réservée exclusivement à mon créateur *${config.ownerName}*.`
        );
        return;
      }

      // Vérifie si le jeu est désactivé dans les réglages de ce groupe (!config jeu off <jeu>)
    const CMD_TO_GAME = {
      quiz: 'quiz', quizz: 'quiz', quizia: 'quiz', quizai: 'quiz',
      devinette: 'devinette', devinettes: 'devinette', enigme: 'devinette',
      pendu: 'pendu', hangman: 'pendu',
      anagramme: 'anagramme', anagrammes: 'anagramme', anagram: 'anagramme', mot: 'anagramme',
      calcul: 'calcul', math: 'calcul', maths: 'calcul',
      morpion: 'morpion', tictactoe: 'morpion', ttt: 'morpion',
      puissance4: 'puissance4', p4: 'puissance4', c4: 'puissance4', connect4: 'puissance4',
      voa: 'voa', verite: 'voa', vérité: 'voa', action: 'voa', actionverite: 'voa', cap: 'voa',
      jenaijamais: 'jenaijamais', jnj: 'jenaijamais', jamais: 'jenaijamais',
      quiest: 'quiest', qui: 'quiest', susceptible: 'quiest',
      kmk: 'kmk', kissmarrykill: 'kmk',
      tupreferes: 'tupreferes', tp: 'tupreferes', dilemme: 'tupreferes',
      lg: 'loupgarou', loupgarou: 'loupgarou', loup: 'loupgarou', werewolf: 'loupgarou',
      infiltre: 'infiltre', infiltré: 'infiltre', undercover: 'infiltre', espion: 'infiltre',
      confession: 'confession', confessions: 'confession',
      bouteille: 'bouteille', bottle: 'bouteille',
      compatibilite: 'compatibilite', compatibilité: 'compatibilite', compat: 'compatibilite',
      flag: 'flag', greenflag: 'flag', redflag: 'flag',
      chrono: 'chrono', top3hot: 'chrono',
      tournoi: 'tournoi', tournois: 'tournoi', tournament: 'tournoi', bracket: 'tournoi',
      blindtest: 'blindtest', bt: 'blindtest', musique: 'blindtest',
      justeprix: 'justeprix', jp: 'justeprix', prix: 'justeprix',
      qpc: 'qpc', champion: 'qpc',
      motus: 'motus', wordle: 'motus',
      bluff: 'bluff', vraifaux: 'bluff',
      motsinterdits: 'motsinterdits', mots: 'motsinterdits', taboo: 'motsinterdits',
      emojimystere: 'emojimystere', emojimystère: 'emojimystere', emoji: 'emojimystere',
      cadavre: 'cadavre', cadavreexquis: 'cadavre',
      memoire: 'memoire', mémoire: 'memoire', memory: 'memoire',
      '2verites': '2verites', deuxverites: '2verites', mensonge: '2verites',
      proces: 'proces', procès: 'proces',
      thermo: 'thermo', thermometre: 'thermo', thermomètre: 'thermo',
      match: 'match', matchsecret: 'match',
      bac: 'bac', baccalaureat: 'bac', baccalauréat: 'bac',
      chaine: 'chaine', chainedemots: 'chaine',
      bombe: 'bombe', labombe: 'bombe',
      paroles: 'paroles', finilesparoles: 'paroles',
      des: 'des', dés: 'des', liarsdice: 'des', desmenteurs: 'des',
      pfc: 'pfc', chifoumi: 'pfc',
      quitte: 'quitte', pileouface: 'quitte', quitteoudouble: 'quitte',
      pari: 'pari', parier: 'pari', roulette: 'pari', duel: 'pari',
    };
    const requestedGame = CMD_TO_GAME[cmd];
    const tournoiSub = normalizeText(args[0] || '');
    const isTournoiMeta =
      (cmd === 'tournoi' || cmd === 'tournois') &&
      [
        'groupes', 'groupe', 'inter', 'hebdo', 'semaine', 'auto',
        'on', 'off', 'activer', 'desactiver',
        'moi', 'inscrire', 'inscription', 'join', 'rejoindre',
        'quitter', 'desinscrire', 'inscrits', 'liste',
        '1v1', 'duel', 'duels', 'match', 'matchs', 'finale', 'mensuel', 'mensuelle',
      ].includes(tournoiSub);
    if (requestedGame && !isTournoiMeta) {
      const allowed = await gameManager.ensureGameAllowed(chatJid, requestedGame);
      if (!allowed) return;
    }

    switch (cmd) {
        case 'admin':
        case 'owner': {
          const targetChat = chatJid.endsWith('@g.us')
            ? String(senderAltJid || senderJid).replace(/:\d+@/, '@')
            : chatJid;
          await sendMessage(targetChat, buildAdminHelpMessage());
          return;
        }

        case 'off':
        case 'stopall':
        case 'pauseglobale':
        case 'desactiver':
        case 'désactiver': {
          const isGlobalPause =
            cmd === 'off' ||
            cmd === 'stopall' ||
            cmd === 'pauseglobale' ||
            ['global', 'all', 'tous', 'tout'].includes(normalizeText(args[0] || ''));

          if (isGlobalPause) {
            globalDisabled = true;
            await scoreRepository.saveGlobalDisabled?.(true);
            for (const gJid of [...gameManager.sessions.keys()]) {
              const s = gameManager.sessions.get(gJid);
              if (s) gameManager.clearTimers(s);
              gameManager.sessions.delete(gJid);
            }
            await sendMessage(
              chatJid,
              `🌙 Bien reçu *${config.ownerName}* ! *${config.botName}* est maintenant *complètement désactivée dans TOUS les groupes*.`
            );
            return;
          }

          if (!chatJid.endsWith('@g.us')) {
            await sendMessage(
              chatJid,
              `ℹ️ Pour mettre un seul groupe en pause, tape \`${p}desactiver\` dans ce groupe. Pour couper Yuri partout, tape \`${p}off\`.`
            );
            return;
          }

          disabledGroups.add(chatJid);
          await scoreRepository.saveDisabledGroups?.([...disabledGroups]);
          if (gameManager.hasActiveGame(chatJid)) {
            await gameManager.stopGame(chatJid);
          }
          await sendMessage(
            chatJid,
            `😴 Bien reçu *${config.ownerName}* ! *${config.botName}* est en pause dans ce groupe (\`${p}activer\` pour reprendre).`
          );
          return;
        }

        case 'on':
        case 'activer': {
          const isGlobalResume =
            cmd === 'on' ||
            ['global', 'all', 'tous', 'tout'].includes(normalizeText(args[0] || ''));

          if (isGlobalResume) {
            globalDisabled = false;
            disabledGroups.clear();
            await Promise.all([
              scoreRepository.saveGlobalDisabled?.(false),
              scoreRepository.saveDisabledGroups?.([]),
            ]);
            await sendMessage(
              chatJid,
              `✅ Merci *${config.ownerName}* ! La pause globale est levée — *${config.botName}* reprend dans les groupes activés (\`${p}yuri on\`, actuellement *${enabledGroups.size}*). 🎮✨`
            );
            return;
          }

          if (!chatJid.endsWith('@g.us')) {
            await sendMessage(
              chatJid,
              `ℹ️ Tape \`${p}activer\` directement dans un groupe, ou \`${p}on\` pour lever la pause globale.`
            );
            return;
          }

          enabledGroups.add(chatJid);
          disabledGroups.delete(chatJid);
          await Promise.all([
            scoreRepository.saveEnabledGroups?.([...enabledGroups]),
            scoreRepository.saveDisabledGroups?.([...disabledGroups]),
            scoreRepository.ensureGroupName?.(chatJid, groupName),
          ]);
          await sendMessage(
            chatJid,
            `✅ Merci *${config.ownerName}* ! *${config.botName}* est de nouveau active dans ce groupe ! 🎮`
          );
          return;
        }

        case 'forcerstop':
          if (!gameManager.hasActiveGame(chatJid)) {
            await sendMessage(chatJid, 'ℹ️ Aucune partie active dans ce groupe.');
            return;
          }
          gameManager.clearTimers(gameManager.sessions.get(chatJid));
          gameManager.sessions.delete(chatJid);
          await sendMessage(chatJid, `🛑 Partie coupée de force par *${config.ownerName}*.`);
          return;

        case 'ajout':
        case 'ajouter': {
          const typeRaw = normalizeText(args[0] || '');
          const promptText = args.slice(1).join(' ').trim();
          if (!['action', 'verite'].includes(typeRaw) || promptText.length < 8) {
            await sendMessage(
              chatJid,
              `⚠️ Usage :\n• \`${p}ajout action <texte du défi>\`\n• \`${p}ajout verite <texte de la question>\``
            );
            return;
          }
          const res = await scoreRepository.addVoaPrompt(typeRaw, promptText);
          if (!res.ok) {
            await sendMessage(chatJid, `❌ Erreur lors de l'ajout : ${res.error}`);
            return;
          }
          await sendMessage(
            chatJid,
            `✅ Nouvelle *${typeRaw === 'action' ? 'Action' : 'Vérité'}* ajoutée en base Supabase !\n_${promptText}_`
          );
          return;
        }

        case 'kick':
        case 'exclure':
        case 'virer': {
          const targetJid = mentionedJids[0];
          if (!targetJid) {
            await sendMessage(chatJid, `⚠️ Usage : \`${p}${cmd} @joueur\``);
            return;
          }
          await gameManager.leaveGame(chatJid, targetJid, targetJid.split('@')[0], { kickedByAdmin: true });
          return;
        }

        case 'donner':
        case 'retirer': {
          const targetJid = mentionedJids[0];
          const amount = Number(args.find((a) => /^\d+$/.test(a)));
          if (cmd === 'retirer' && targetJid && (!amount || Number.isNaN(amount))) {
            await gameManager.leaveGame(chatJid, targetJid, targetJid.split('@')[0], { kickedByAdmin: true });
            return;
          }
          if (!targetJid || !amount || amount <= 0) {
            await sendMessage(chatJid, `⚠️ Usage : \`${p}${cmd} @joueur 5\``);
            return;
          }
          const delta = cmd === 'donner' ? amount : -amount;
          const nextPts = await scoreRepository.adjustPlayerPoints({
            groupJid: chatJid,
            groupName,
            playerJid: targetJid,
            playerName: targetJid.split('@')[0],
            delta,
          });
          await sendMessage(
            chatJid,
            `👑 ${cmd === 'donner' ? `+${amount}` : `-${amount}`} pt(s) pour ${mentionTag(targetJid)} → Nouveau total : *${nextPts ?? '?'} pts*`,
            [targetJid]
          );
          return;
        }

        case 'resetscores': {
          const isGlobal = normalizeText(args[0] || '') === 'global';
          const ok = await scoreRepository.resetScores(isGlobal ? null : chatJid);
          await sendMessage(
            chatJid,
            ok
              ? isGlobal
                ? '🧹 Tous les scores globaux ont été remis à zéro.'
                : '🧹 Les scores de ce groupe ont été remis à zéro.'
              : '❌ Erreur lors de la réinitialisation des scores.'
          );
          return;
        }

        case 'banlist':
        case 'listenoire': {
          const entries = [...blacklistedPlayers.values()];
          if (entries.length === 0) {
            await sendMessage(chatJid, `📋 La *liste noire* est actuellement vide ! Aucun joueur bloqué.`);
            return;
          }
          const mentions = entries.map((e) => e.jid).filter(Boolean);
          const lines = entries.map((e, idx) => {
            const reasonTxt = e.reason ? ` — _${e.reason}_` : '';
            return `${idx + 1}. ${mentionTag(e.jid)}${reasonTxt}`;
          });
          await sendMessage(
            chatJid,
            `⛔ *LISTE NOIRE DE ${config.botName.toUpperCase()} (${entries.length})*\n\n` +
              `${lines.join('\n')}\n\n` +
              `_Pour retirer un joueur : \`${p}unban @joueur\` ou \`${p}unban <numéro>\`_`,
            mentions
          );
          return;
        }

        case 'ban':
        case 'bloquer':
        case 'blacklist': {
          // `!blacklist` sans arguments affiche la liste noire
          if (cmd === 'blacklist' && mentionedJids.length === 0 && args.length === 0) {
            const entries = [...blacklistedPlayers.values()];
            if (entries.length === 0) {
              await sendMessage(chatJid, `📋 La *liste noire* est actuellement vide ! Pour ajouter quelqu'un : \`${p}ban @joueur [raison]\``);
              return;
            }
            const mentions = entries.map((e) => e.jid).filter(Boolean);
            const lines = entries.map((e, idx) => `${idx + 1}. ${mentionTag(e.jid)}${e.reason ? ` — _${e.reason}_` : ''}`);
            await sendMessage(
              chatJid,
              `⛔ *LISTE NOIRE (${entries.length})*\n\n${lines.join('\n')}\n\n_Pour retirer : \`${p}unban @joueur\`_`,
              mentions
            );
            return;
          }

          let targetJid = mentionedJids[0] ? String(mentionedJids[0]).replace(/:\d+@/, '@') : '';
          let reasonTokens = args.filter((a) => !a.startsWith('@'));
          if (!targetJid) {
            const phoneArg = args.find((a) => /^\+?\d{9,15}$/.test(a.replace(/\s+/g, '')));
            if (phoneArg) {
              const digits = phoneArg.replace(/\D/g, '');
              targetJid = `${digits}@s.whatsapp.net`;
              reasonTokens = args.filter((a) => a !== phoneArg);
            }
          }

          if (!targetJid) {
            await sendMessage(
              chatJid,
              `⚠️ Usage : \`${p}ban @joueur [raison]\` (ou \`${p}ban 2376XXXXXXXX [raison]\`)`
            );
            return;
          }

          if (isOwnerSender(targetJid)) {
            await sendMessage(chatJid, `😏 Impossible de mettre mon créateur *${config.ownerName}* sur la liste noire !`);
            return;
          }

          const reason = reasonTokens.join(' ').trim().slice(0, 120);
          blacklistedPlayers.set(targetJid, {
            jid: targetJid,
            altJid: '',
            reason,
            addedAt: new Date().toISOString(),
          });
          await scoreRepository.saveBlacklist?.([...blacklistedPlayers.values()]);

          // Si une partie avec liste de participants est en cours dans ce groupe, on l'en retire
          const activeSession = gameManager.sessions.get(chatJid);
          if (activeSession && Array.isArray(activeSession.participants)) {
            activeSession.participants = activeSession.participants.filter((pt) => pt.jid !== targetJid);
          }

          await sendMessage(
            chatJid,
            `⛔ ${mentionTag(targetJid)} a été ajouté(e) à la *liste noire* par *${config.ownerName}* !\n` +
              (reason ? `📝 Raison : _${reason}_\n` : '') +
              `🚫 Ce joueur n'est plus autorisé à jouer aux jeux de ${config.botName}.`,
            [targetJid]
          );
          return;
        }

        case 'unban':
        case 'deban':
        case 'déban':
        case 'debloquer':
        case 'débloquer': {
          let targetJid = mentionedJids[0] ? String(mentionedJids[0]).replace(/:\d+@/, '@') : '';
          if (!targetJid && args[0]) {
            const numIdx = Number(args[0]);
            const entries = [...blacklistedPlayers.values()];
            if (Number.isInteger(numIdx) && numIdx >= 1 && numIdx <= entries.length) {
              targetJid = entries[numIdx - 1].jid;
            } else {
              const digits = args[0].replace(/\D/g, '');
              if (digits.length >= 9) {
                const found = entries.find(
                  (e) =>
                    e.jid.includes(digits) ||
                    (e.altJid && e.altJid.includes(digits))
                );
                targetJid = found ? found.jid : `${digits}@s.whatsapp.net`;
              }
            }
          }

          if (!targetJid) {
            await sendMessage(
              chatJid,
              `⚠️ Usage : \`${p}unban @joueur\` (ou \`${p}unban <numéro dans !banlist>\`)`
            );
            return;
          }

          if (!blacklistedPlayers.has(targetJid)) {
            await sendMessage(
              chatJid,
              `ℹ️ ${mentionTag(targetJid)} n'est pas sur la liste noire.`,
              [targetJid]
            );
            return;
          }

          blacklistedPlayers.delete(targetJid);
          blacklistNoticeCooldown.delete(targetJid);
          await scoreRepository.saveBlacklist?.([...blacklistedPlayers.values()]);
          await sendMessage(
            chatJid,
            `✅ ${mentionTag(targetJid)} a été retiré(e) de la *liste noire* par *${config.ownerName}* ! Il/elle peut de nouveau jouer 🎮`,
            [targetJid]
          );
          return;
        }

        case 'groupe':
        case 'groupes':
        case 'group':
        case 'groups':
        case 'listegroupes':
        case 'groupesactifs':
        case 'yurigroupes': {
          const persisted = await scoreRepository.loadEnabledGroups?.().catch(() => []);
          for (const g of persisted || []) {
            if (g) enabledGroups.add(g);
          }
          const activeList = [...enabledGroups].filter((g) => !disabledGroups.has(g));
          const [detailsMap, weeklyEnabled, groupSettingsList] = await Promise.all([
            scoreRepository.getGroupsOverviewDetails?.(activeList).catch(() => new Map()),
            scoreRepository.getWeeklyEnabledGroups?.().catch(() => []),
            Promise.all(
              activeList.map((gJid) =>
                scoreRepository.getGroupSettings?.(gJid).catch(() => null)
              )
            ),
          ]);
          const weeklySet = new Set(weeklyEnabled || []);

          const targetChat = chatJid.endsWith('@g.us')
            ? String(senderAltJid || senderJid).replace(/:\d+@/, '@')
            : chatJid;

          const pauseBanner = globalDisabled
            ? `🌙 *Attention :* la pause globale (\`${p}off\`) est actuellement active.\n\n`
            : '';

          if (activeList.length === 0) {
            await sendMessage(
              targetChat,
              `👑 *GROUPES ACTIFS DE ${config.botName.toUpperCase()} (0)*\n\n` +
                pauseBanner +
                `🔇 *Aucun groupe n'est actuellement activé.*\n` +
                `_Va dans le groupe de ton choix et tape \`${p}yuri on\` pour activer ${config.botName}._`
            );
            return;
          }

          const blocks = activeList.map((gJid, idx) => {
            const d = detailsMap?.get(gJid) || {};
            const settings = groupSettingsList[idx] || {};
            const name = d.name || gJid;
            const activeSession = gameManager.sessions.get(gJid);
            const sessionPlayers =
              activeSession?.players?.length ||
              activeSession?.participants?.length ||
              activeSession?.scores?.size ||
              0;
            const sessionPhase =
              activeSession?.status === 'waiting_ready'
                ? 'inscriptions'
                : activeSession?.phase || 'en cours';
            const gameLine = activeSession
              ? `🎮 Partie : *${activeSession.type}* (${sessionPhase}, ${sessionPlayers} j.)`
              : `🎮 Partie : _Aucune en cours_`;

            const leaderLine = d.leader
              ? `👑 #1 : *${d.leader.name}* (${d.leader.points} pts)`
              : `👑 #1 : _Aucun score encore_`;

            const disabledGamesList = Array.isArray(settings.disabledGames)
              ? settings.disabledGames
              : [];
            const disabledGamesLine =
              disabledGamesList.length > 0
                ? `\n   🚫 Jeux coupés : _${disabledGamesList.join(', ')}_`
                : '';

            const animOn = gameManager.isAnimatorEnabled(gJid);
            const tournoiOn = weeklySet.has(gJid);
            const diffLabel = settings.defaultDifficulty || 'normal';

            return (
              `*${idx + 1}. ${name}*\n` +
              `   🆔 \`${gJid}\`\n` +
              `   👥 Joueurs classés : *${d.playerCount || 0}* | ⭐ Total : *${d.totalPoints || 0} pts* | 🕹️ Parties : *${d.gamesPlayed || 0}*\n` +
              `   ${leaderLine}\n` +
              `   ${gameLine}\n` +
              `   🏟️ Tournoi Hebdo : *${tournoiOn ? '🟢 ON' : '⚪ OFF'}* | 🎙️ Animateur : *${animOn ? '🟢 ON' : '🔇 OFF'}*\n` +
              `   ⚙️ Niveau : *${diffLabel}* | ⏱️ Quiz *${settings.quizSeconds || 30}s* / Devinette *${settings.riddleSeconds || 40}s*` +
              disabledGamesLine
            );
          });

          await sendMessage(
            targetChat,
            `👑 *GROUPES OÙ ${config.botName.toUpperCase()} EST ACTIVE (${activeList.length})*\n\n` +
              pauseBanner +
              `${blocks.join('\n\n')}\n\n` +
              `_Commandes : \`${p}yuri on/off\` • \`${p}tournois on/off\` • \`${p}config\`_`
          );
          return;
        }

        case 'statut':
        case 'botinfo': {
          const totalSec = Math.floor((Date.now() - botStartedAt) / 1000);
          const hrs = Math.floor(totalSec / 3600);
          const mins = Math.floor((totalSec % 3600) / 60);
          const secs = totalSec % 60;
          const uptimeStr = hrs > 0 ? `${hrs}h ${mins}m ${secs}s` : `${mins}m ${secs}s`;

          const mem = process.memoryUsage();
          const rssMb = (mem.rss / 1024 / 1024).toFixed(1);
          const heapMb = (mem.heapUsed / 1024 / 1024).toFixed(1);

          const [dbStats, stickerCounts] = await Promise.all([
            scoreRepository.getQuickStats?.().catch(() => null),
            scoreRepository.getStickerCounts?.().catch(() => ({})),
          ]);
          const totalStickers = Object.values(stickerCounts || {}).reduce((a, b) => a + b, 0);
          const stickerDetail =
            totalStickers > 0
              ? Object.entries(stickerCounts)
                  .map(([k, v]) => `${k}:${v}`)
                  .join(', ')
              : 'aucun';

          const activeGamesLines =
            gameManager.sessions.size > 0
              ? [...gameManager.sessions.values()]
                  .map((s) => {
                    const pCount = s.players?.length || s.participants?.length || s.scores?.size || 0;
                    const phaseStr = s.status === 'waiting_ready' ? 'inscriptions' : s.phase || 'en cours';
                    return `  • *${s.groupName || 'Groupe'}* → \`${s.type}\` (${phaseStr}, ${pCount} j.)`;
                  })
                  .join('\n')
              : '  • _Aucune partie active_';

          const groupEnabled = !chatJid.endsWith('@g.us') || enabledGroups.has(chatJid);
          const groupPaused = disabledGroups.has(chatJid);
          const groupStateLabel = groupPaused
            ? '😴 En pause'
            : groupEnabled
              ? '🟢 Activé (!yuri on)'
              : '🔇 Non activé (tape !yuri on)';
          const animOn = gameManager.isAnimatorEnabled(chatJid);

          const statutTarget = chatJid.endsWith('@g.us')
            ? String(senderAltJid || senderJid).replace(/:\d+@/, '@')
            : chatJid;

          await sendMessage(
            statutTarget,
            `👑 *STATUT DÉTAILLÉ — ${config.botName.toUpperCase()}*\n\n` +
              `⚙️ *SYSTÈME & SERVEUR*\n` +
              `• Uptime : *${uptimeStr}*\n` +
              `• RAM : *${rssMb} Mo* (Heap : *${heapMb} Mo*)\n` +
              `• Node.js : *${process.version}* | Stockage : *${scoreRepository.getMode()}*\n\n` +
              `🧠 *CERVEAU IA & MÉMOIRE*\n` +
              `• IA : *${yuriBrain.isEnabled() ? `🟢 Active (${config.geminiModel})` : '🔴 Désactivée'}*\n` +
              `• Mode Animateur (ici) : *${animOn ? '🎙️ Activé' : '🔇 Désactivé'}*\n` +
              `• Mémoires groupes : *${yuriBrain.historyByGroup.size}* | Relations : *${yuriBrain.relationships.size}*\n\n` +
              `🚦 *CONTRÔLE & SÉCURITÉ*\n` +
              `• Pause globale : *${globalDisabled ? '🌙 OUI (coupée partout)' : '🟢 Non'}*\n` +
              `• Ce groupe : *${groupStateLabel}* _(Activés : ${enabledGroups.size} | En pause : ${disabledGroups.size})_\n` +
              `• Liste noire : *${blacklistedPlayers.size} joueur(s)*\n\n` +
              `🎮 *PARTIES EN COURS (${gameManager.sessions.size})*\n` +
              `${activeGamesLines}\n\n` +
              `🗄️ *BASE DE DONNÉES & CONTENU*\n` +
              `• Groupes : *${dbStats?.groups ?? '?'}* | Joueurs : *${dbStats?.players ?? '?'}*\n` +
              `• Action/Vérité : *${dbStats?.voaPrompts ?? '?'}* | Quiz : *${dbStats?.quizQuestions ?? '?'}*\n` +
              `• Stickers (*${totalStickers}*) : _${stickerDetail}_\n\n` +
              `👑 *Créateur :* ${config.ownerName}`
          );
          return;
        }
      }
    }

    // Bloque toutes les commandes de jeu pour les joueurs sur la liste noire
    const GAME_BLOCKED_COMMANDS = new Set([
      'quiz', 'q', 'quizia', 'qia',
      'devinette', 'devinettes', 'riddle',
      'pendu', 'hangman',
      'anagramme', 'anagrammes', 'anagram', 'mot',
      'calcul', 'math', 'maths',
      'morpion', 'ttt', 'tictactoe',
      'p4', 'puissance4', 'connect4', 'c4',
      'voa', 'actionverite', 'actionouverite', 'truthordare', 'tod', 'action', 'verite',
      'jnj', 'jenaijamais', 'nhie',
      'qui', 'quiest', 'mlt',
      'kmk', 'kissmarrykill',
      'tp', 'tupreferes', 'wyr',
      'lg', 'loupgarou', 'loup', 'werewolf',
      'infiltre', 'infiltré', 'undercover', 'espion',
      'confession', 'confessions',
      'bouteille', 'bottle',
      'compatibilite', 'compatibilité', 'compat',
      'flag', 'greenflag', 'redflag',
      'chrono', 'top3hot',
      'tournoi', 'tournois', 'tournament', 'bracket',
      'blindtest', 'bt', 'justeprix', 'jp', 'qpc', 'champion', 'motus', 'wordle', 'bluff', 'vraifaux',
      'motsinterdits', 'mots', 'taboo', 'emojimystere', 'emoji', 'cadavre', 'cadavreexquis',
      'memoire', 'mémoire', 'memory', '2verites', 'deuxverites', 'mensonge',
      'proces', 'procès', 'thermo', 'thermometre', 'thermomètre', 'match', 'matchsecret',
      'bac', 'baccalaureat', 'baccalauréat', 'chaine', 'chainedemots', 'bombe', 'labombe',
      'paroles', 'finilesparoles', 'des', 'dés', 'liarsdice', 'desmenteurs',
      'pfc', 'chifoumi', 'quitte', 'pileouface', 'quitteoudouble',
      'pari', 'parier', 'roulette', 'duel',
      'defi', 'défi', 'quotidien', 'daily',
      'rejoindre', 'join', 'moi',
      'indice', 'hint', 'skip', 'passer', 'stop', 'arreter',
    ]);

    if (isBanned && GAME_BLOCKED_COMMANDS.has(cmd)) {
      const cleanKey = String(senderJid || '').replace(/:\d+@/, '@');
      const now = Date.now();
      const lastNotice = blacklistNoticeCooldown.get(cleanKey) || 0;
      if (now - lastNotice > 15 * 1000) {
        blacklistNoticeCooldown.set(cleanKey, now);
        await sendMessage(chatJid, buildBannedRebuke(senderJid), [senderJid]);
      }
      return;
    }

    // Vérifie si le jeu est désactivé dans les réglages de ce groupe (!config jeu off <jeu>)
    const CMD_TO_GAME = {
      quiz: 'quiz', quizz: 'quiz', quizia: 'quiz', quizai: 'quiz',
      devinette: 'devinette', devinettes: 'devinette', enigme: 'devinette',
      pendu: 'pendu', hangman: 'pendu',
      anagramme: 'anagramme', anagrammes: 'anagramme', anagram: 'anagramme', mot: 'anagramme',
      calcul: 'calcul', math: 'calcul', maths: 'calcul',
      morpion: 'morpion', tictactoe: 'morpion', ttt: 'morpion',
      puissance4: 'puissance4', p4: 'puissance4', c4: 'puissance4', connect4: 'puissance4',
      voa: 'voa', verite: 'voa', vérité: 'voa', action: 'voa', actionverite: 'voa', cap: 'voa',
      jenaijamais: 'jenaijamais', jnj: 'jenaijamais', jamais: 'jenaijamais',
      quiest: 'quiest', qui: 'quiest', susceptible: 'quiest',
      kmk: 'kmk', kissmarrykill: 'kmk',
      tupreferes: 'tupreferes', tp: 'tupreferes', dilemme: 'tupreferes',
      lg: 'loupgarou', loupgarou: 'loupgarou', loup: 'loupgarou', werewolf: 'loupgarou',
      infiltre: 'infiltre', infiltré: 'infiltre', undercover: 'infiltre', espion: 'infiltre',
      confession: 'confession', confessions: 'confession',
      bouteille: 'bouteille', bottle: 'bouteille',
      compatibilite: 'compatibilite', compatibilité: 'compatibilite', compat: 'compatibilite',
      flag: 'flag', greenflag: 'flag', redflag: 'flag',
      chrono: 'chrono', top3hot: 'chrono',
      tournoi: 'tournoi', tournois: 'tournoi', tournament: 'tournoi', bracket: 'tournoi',
      blindtest: 'blindtest', bt: 'blindtest', musique: 'blindtest',
      justeprix: 'justeprix', jp: 'justeprix', prix: 'justeprix',
      qpc: 'qpc', champion: 'qpc',
      motus: 'motus', wordle: 'motus',
      bluff: 'bluff', vraifaux: 'bluff',
    };
    const requestedGame = CMD_TO_GAME[cmd];
    const tournoiSub = normalizeText(args[0] || '');
    const isTournoiMeta =
      (cmd === 'tournoi' || cmd === 'tournois') &&
      [
        'groupes', 'groupe', 'inter', 'hebdo', 'semaine', 'auto',
        'on', 'off', 'activer', 'desactiver',
        'moi', 'inscrire', 'inscription', 'join', 'rejoindre',
        'quitter', 'desinscrire', 'inscrits', 'liste',
        '1v1', 'duel', 'duels', 'match', 'matchs', 'finale', 'mensuel', 'mensuelle',
      ].includes(tournoiSub);
    if (requestedGame && !isTournoiMeta) {
      const allowed = await gameManager.ensureGameAllowed(chatJid, requestedGame);
      if (!allowed) return;
    }

    switch (cmd) {
      case 'aide':
      case 'help':
      case 'menu':
      case 'jeux':
        await sendCategorizedHelp(sendMessage, chatJid, args[0] || '');
        return;

      case 'partie':
      case 'etat':
      case 'état':
      case 'encours':
      case 'status':
      case 'game': {
        const info = gameManager.getGameStatusMessage(chatJid);
        await sendMessage(chatJid, info.text, info.mentions);
        return;
      }

      case 'yuri': {
        const yuriSticker = await scoreRepository.getRandomSticker('yuri');
        if (yuriSticker) {
          await sendSticker(chatJid, yuriSticker);
        } else {
          await sendMessage(chatJid, `👋 Oui ? Tape *aide* pour voir les 41 jeux !`);
        }
        return;
      }

      case 'regles':
      case 'règles':
      case 'rules': {
        const key = normalizeText(args[0] || '');
        const aliasMap = {
          quiz: 'quiz',
          quizz: 'quiz',
          devinette: 'devinette',
          devinettes: 'devinette',
          pendu: 'pendu',
          hangman: 'pendu',
          anagramme: 'anagramme',
          anagrammes: 'anagramme',
          calcul: 'calcul',
          math: 'calcul',
          maths: 'calcul',
          morpion: 'morpion',
          ttt: 'morpion',
          puissance4: 'puissance4',
          p4: 'puissance4',
          c4: 'puissance4',
          voa: 'voa',
          verite: 'voa',
          action: 'voa',
          jenaijamais: 'jenaijamais',
          jnj: 'jenaijamais',
          quiest: 'quiest',
          qui: 'quiest',
          kmk: 'kmk',
          tupreferes: 'tupreferes',
          tp: 'tupreferes',
          lg: 'loupgarou',
          loup: 'loupgarou',
          loupgarou: 'loupgarou',
          werewolf: 'loupgarou',
          infiltre: 'infiltre',
          undercover: 'infiltre',
          espion: 'infiltre',
          confession: 'confession',
          confessions: 'confession',
          bouteille: 'bouteille',
          compatibilite: 'compatibilite',
          compat: 'compatibilite',
          flag: 'flag',
          chrono: 'chrono',
          tournoi: 'tournoi',
          blindtest: 'blindtest',
          bt: 'blindtest',
          justeprix: 'justeprix',
          jp: 'justeprix',
          qpc: 'qpc',
          champion: 'qpc',
          motus: 'motus',
          wordle: 'motus',
          bluff: 'bluff',
          vraifaux: 'bluff',
          motsinterdits: 'motsinterdits',
          mots: 'motsinterdits',
          taboo: 'motsinterdits',
          emojimystere: 'emojimystere',
          emoji: 'emojimystere',
          cadavre: 'cadavre',
          cadavreexquis: 'cadavre',
          memoire: 'memoire',
          mémoire: 'memoire',
          memory: 'memoire',
          '2verites': '2verites',
          deuxverites: '2verites',
          mensonge: '2verites',
          proces: 'proces',
          procès: 'proces',
          thermo: 'thermo',
          thermometre: 'thermo',
          match: 'match',
          matchsecret: 'match',
          bac: 'bac',
          baccalaureat: 'bac',
          chaine: 'chaine',
          bombe: 'bombe',
          paroles: 'paroles',
          des: 'des',
          desmenteurs: 'des',
          pfc: 'pfc',
          chifoumi: 'pfc',
          quitte: 'quitte',
          quitteoudouble: 'quitte',
          pari: 'pari',
          parier: 'pari',
          roulette: 'pari',
          duel: 'pari',
        };
        const resolved = aliasMap[key];
        if (!resolved) {
          const list = Object.keys(GAME_RULES)
            .map((k) => `\`${p}regles ${k}\``)
            .join(' • ');
          await sendMessage(
            chatJid,
            `📖 *Règles disponibles :*\n${list}\n\n_Note : les règles s'affichent aussi automatiquement quand tu lances un jeu !_`
          );
          return;
        }
        await sendMessage(chatJid, formatRulesMessage(resolved));
        return;
      }

      case 'go':
      case 'pret':
      case 'prêt':
      case 'ready': {
        if (!gameManager.hasActiveGame(chatJid)) {
          await sendMessage(chatJid, `ℹ️ Aucune partie en attente de confirmation. Lance un jeu avec *${p}aide* !`);
          return;
        }
        await gameManager.confirmReady(chatJid, senderJid, 'pret');
        return;
      }

      case 'quiz':
      case 'quizz':
        await gameManager.startQuiz(chatJid, groupName, args);
        return;

      case 'defi':
      case 'défi':
      case 'quotidien':
      case 'daily':
        if (['top', 'classement'].includes(normalizeText(args[0] || ''))) {
          await gameManager.showDailyChallengeLeaderboard(chatJid);
        } else {
          await gameManager.startDailyChallenge(chatJid, groupName);
        }
        return;

      case 'quizia':
      case 'quizai':
        await gameManager.startAiQuiz(chatJid, groupName, args);
        return;

      case 'avis':
      case 'relation':
      case 'opinion': {
        if (isBanned) {
          await sendMessage(chatJid, buildBannedRebuke(senderJid), [senderJid]);
          return;
        }
        const targetJid = (mentionedJids[0] || senderJid).replace(/:\d+@/, '@');
        if (!isOwner && isOwnerSender(targetJid)) {
          await sendMessage(
            chatJid,
            `🙄 ${mentionTag(senderJid)}, mêle-toi de tes affaires. Mon créateur ne te regarde absolument pas.`,
            [senderJid]
          );
          return;
        }
        if (isOwner && targetJid === senderJid.replace(/:\d+@/, '@')) {
          await sendMessage(
            chatJid,
            `💋 *Mon avis sur toi, ${config.ownerName} ?*\n❤️ Affinité : *∞/10* | 🔥 Statut : *Mon créateur irrésistible*\n_Tu sais déjà très bien que tu me fais complètement craquer… 😏🔥_`
          );
          return;
        }
        if (isBlacklistedSender(targetJid)) {
          const bannedRel = yuriBrain.getRelationship(targetJid);
          const vibeTxt = bannedRel?.vibe || 'Liste noire';
          const opinionTxt =
            bannedRel?.opinion ||
            "Je ne peux pas le/la voir en peinture. Banc de touche définitif.";
          await sendMessage(
            chatJid,
            `⛔ *Mon avis sur ${mentionTag(targetJid)} :*\n💢 Affinité : *-10/10* | 🚫 Statut : *${vibeTxt}*\n_« ${opinionTxt} »_`,
            [targetJid]
          );
          return;
        }

        const rel = yuriBrain.getRelationship(targetJid);
        if (!rel || !rel.opinion) {
          await sendMessage(
            chatJid,
            `👀 Je ne connais pas encore assez ${mentionTag(targetJid)} pour avoir un vrai avis tranché ! Parle-moi avec \`Yuri, ...\` ou joue quelques parties pour que je te jauge 😏`,
            [targetJid]
          );
          return;
        }

        const heart =
          rel.affinity >= 6 ? '💛' : rel.affinity >= 2 ? '😊' : rel.affinity <= -3 ? '🙄' : '👀';
        await sendMessage(
          chatJid,
          `${heart} *L'avis de ${config.botName} sur ${mentionTag(targetJid)}*\n\n` +
            `• Affinité : *${rel.affinity > 0 ? `+${rel.affinity}` : rel.affinity}/10*\n` +
            `• Relation : *${rel.vibe}*\n` +
            `• Échanges : *${rel.interactions}*\n` +
            `💬 _« ${rel.opinion} »_`,
          [targetJid]
        );
        return;
      }

      case 'ia':
      case 'ai':
      case 'ask': {
        const prompt = args.join(' ').trim();
        if (!prompt) {
          await sendMessage(
            chatJid,
            `🧠 Pose-moi une question ! Exemple : \`Yuri, explique-moi les trous noirs\` ou \`${p}ia donne une blague\``
          );
          return;
        }
        const [vip, playerStats] = !isOwner && !isBanned
          ? await Promise.all([
              scoreRepository.getPlayerVipStatus(chatJid, senderJid).catch(() => null),
              scoreRepository.getPlayerProfile(chatJid, senderJid).catch(() => null),
            ])
          : [null, null];
        const isTop1 = Boolean(vip && (vip.groupRank === 1 || vip.globalRank === 1));
        const aiRes = await yuriBrain.ask({
          groupJid: chatJid,
          senderJid,
          senderName,
          isOwner,
          isBanned,
          isTop1,
          playerStats,
          prompt,
        });
        await sendMessage(chatJid, aiRes.text);
        if (aiRes.stickerCategory) {
          const buf = await scoreRepository.getRandomSticker(aiRes.stickerCategory);
          if (buf) await sendSticker(chatJid, buf);
        }
        return;
      }

      case 'oublie':
      case 'resetia':
        if (!isOwner) {
          await sendMessage(chatJid, `🔒 Commande réservée exclusivement à l'admin.`);
          return;
        }
        yuriBrain.clearHistory(chatJid);
        await sendMessage(chatJid, `🧹 Mémoire de conversation de *${config.botName}* effacée pour ce groupe.`);
        return;

      case 'savesticker':
      case 'stickersave':
      case 'savest': {
        if (!isOwner) {
          await sendMessage(chatJid, `🔒 Commande réservée exclusivement à l'admin.`);
          return;
        }
        const rawCat = normalizeText(args[0] || 'general');
        const catAliases = {
          amour: 'amour', love: 'amour', coeur: 'amour', compliment: 'amour', merci: 'amour', doux: 'amour',
          yuri: 'yuri', salut: 'yuri', appel: 'yuri',
          choc: 'choc', choque: 'choc', surprise: 'choc', ekie: 'choc', wanda: 'choc', wtf: 'choc', quoi: 'choc',
          colere: 'colere', enerve: 'colere', rage: 'colere', furax: 'colere', fache: 'colere', mad: 'colere', angry: 'colere',
          triste: 'triste', pleure: 'triste', sad: 'triste', assia: 'triste', peine: 'triste', snif: 'triste',
          suspect: 'suspect', doute: 'suspect', louche: 'suspect', sideeye: 'suspect', sus: 'suspect', menteur: 'suspect', bluff: 'suspect',
          jaloux: 'jaloux', jalouse: 'jaloux', jalousie: 'jaloux',
          baddie: 'baddie', reine: 'baddie', boss: 'baddie', flex: 'baddie', nyanga: 'baddie', classe: 'baddie', star: 'baddie',
          malice: 'malice', taquin: 'malice', coquin: 'malice', evil: 'malice', diable: 'malice',
          fatigue: 'fatigue', dodo: 'fatigue', sommeil: 'fatigue', ennui: 'fatigue', flemme: 'fatigue', ko: 'fatigue',
        };
        const mappedCat = catAliases[rawCat] || rawCat;
        const validCats = [
          'bravo', 'ndem', 'rire', 'hot', 'amour', 'yuri', 'general',
          'choc', 'colere', 'triste', 'suspect', 'jaloux', 'baddie', 'malice', 'fatigue',
        ];
        const category = validCats.includes(mappedCat) ? mappedCat : 'general';
        const buffer = await getStickerBuffer();
        if (!buffer) {
          await sendMessage(
            chatJid,
            `🎨 *Comment enregistrer ton sticker :*\n` +
              `1️⃣ *Réponds* à n'importe quel sticker avec \`${p}stickersave ${category}\`\n` +
              `2️⃣ Ou envoie d'abord ton sticker, puis tape juste \`${p}stickersave ${category}\` !\n\n` +
              `📂 *Catégories disponibles :*\n` +
              `• Classiques : \`yuri\`, \`bravo\`, \`ndem\`, \`rire\`, \`hot\`, \`amour\`, \`general\`\n` +
              `• Nouvelles émotions : \`choc\`, \`colere\`, \`triste\`, \`suspect\`, \`jaloux\`, \`baddie\`, \`malice\`, \`fatigue\``
          );
          return;
        }
        const saved = await scoreRepository.saveSticker({
          category,
          buffer,
          addedBy: senderName,
        });
        if (!saved.ok) {
          await sendMessage(chatJid, `❌ Impossible d'enregistrer le sticker : ${saved.error}`);
          return;
        }
        await sendMessage(
          chatJid,
          `✅ Sticker enregistré dans la catégorie *${saved.category}* ! *${config.botName}* pourra maintenant le renvoyer dans les groupes 🔥 (teste avec \`${p}st ${saved.category}\`).`
        );
        return;
      }

      case 'st':
      case 'sticker': {
        const rawCat = normalizeText(args[0] || '');
        const validCats = [
          'bravo', 'ndem', 'rire', 'hot', 'amour', 'yuri', 'general',
          'choc', 'colere', 'triste', 'suspect', 'jaloux', 'baddie', 'malice', 'fatigue',
        ];
        const category = validCats.includes(rawCat) ? rawCat : null;
        const buf = await scoreRepository.getRandomSticker(category);
        if (!buf) {
          await sendMessage(
            chatJid,
            `🎨 Aucun sticker disponible${category ? ` dans *${category}*` : ''} pour l'instant !`
          );
          return;
        }
        await sendSticker(chatJid, buf);
        return;
      }

      case 'stickers': {
        const counts = await scoreRepository.getStickerCounts();
        const total = Object.values(counts).reduce((a, b) => a + b, 0);
        if (total === 0) {
          await sendMessage(
            chatJid,
            `🎨 Aucun sticker disponible pour le moment.`
          );
          return;
        }
        const lines = Object.entries(counts).map(([cat, n]) => `• \`${cat}\` : *${n}* sticker${n > 1 ? 's' : ''}`);
        await sendMessage(
          chatJid,
          `🎨 *Collection de stickers de ${config.botName} (${total} au total) :*\n\n${lines.join('\n')}\n\n_Utilise \`${p}st <catégorie>\` pour en envoyer un !_ `
        );
        return;
      }

      case 'animateur': {
        if (!isOwner) {
          await sendMessage(chatJid, `🔒 Commande réservée exclusivement à l'admin.`);
          return;
        }
        const mode = normalizeText(args[0] || '');
        if (mode === 'off' || mode === 'non' || mode === 'desactiver') {
          gameManager.setAnimatorEnabled(chatJid, false);
          await sendMessage(chatJid, `🔇 Mode *Animateur* désactivé dans ce groupe.`);
        } else if (mode === 'on' || mode === 'oui' || mode === 'activer') {
          gameManager.setAnimatorEnabled(chatJid, true);
          await sendMessage(chatJid, `🎙️ Mode *Animateur* activé ! *${config.botName}* va mettre l'ambiance pendant vos parties !`);
        } else {
          const active = gameManager.isAnimatorEnabled(chatJid);
          await sendMessage(
            chatJid,
            `🎙️ Mode *Animateur* : *${active ? 'Activé' : 'Désactivé'}*\nTape \`${p}animateur on\` ou \`${p}animateur off\`.`
          );
        }
        return;
      }

      case 'devinette':
      case 'devinettes':
      case 'enigme':
        await gameManager.startRiddle(chatJid, groupName, args);
        return;

      case 'pendu':
      case 'hangman':
        await gameManager.startHangman(chatJid, groupName);
        return;

      case 'anagramme':
      case 'anagrammes':
      case 'mot':
        await gameManager.startAnagram(chatJid, groupName, args);
        return;

      case 'calcul':
      case 'maths':
      case 'math':
        await gameManager.startMath(chatJid, groupName, args);
        return;

      case 'morpion':
      case 'tictactoe':
      case 'ttt': {
        const opponentJid = mentionedJids.find((j) => j !== senderJid) || null;
        await gameManager.startTicTacToe(chatJid, groupName, senderJid, senderName, opponentJid);
        return;
      }

      case 'puissance4':
      case 'p4':
      case 'c4':
      case 'connect4': {
        const opponentJid = mentionedJids.find((j) => j !== senderJid) || null;
        await gameManager.startConnectFour(chatJid, groupName, senderJid, senderName, opponentJid);
        return;
      }

      case 'verite':
      case 'vérité':
      case 'action':
      case 'voa':
      case 'actionverite':
      case 'cap': {
        await gameManager.startTruthOrDare(chatJid, groupName, senderJid, senderName);
        return;
      }

      case 'jenaijamais':
      case 'jnj':
      case 'jamais': {
        await gameManager.startNeverHaveIEver(chatJid, groupName, senderJid, senderName, args);
        return;
      }

      case 'quiest':
      case 'qui':
      case 'susceptible': {
        await gameManager.startMostLikelyTo(chatJid, groupName, senderJid, senderName, args);
        return;
      }

      case 'kmk':
      case 'kissmarrykill': {
        await gameManager.startKissMarryKill(chatJid, groupName, senderJid, senderName);
        return;
      }

      case 'tupreferes':
      case 'tp':
      case 'dilemme': {
        await gameManager.startWouldYouRather(chatJid, groupName, args);
        return;
      }

      case 'lg':
      case 'loupgarou':
      case 'loup':
      case 'werewolf':
        await gameManager.startWerewolf(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'infiltre':
      case 'infiltré':
      case 'undercover':
      case 'espion':
        await gameManager.startInfiltre(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'confession':
      case 'confessions':
        await gameManager.startConfession(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'bouteille':
      case 'bottle':
        await gameManager.startBottle(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'compatibilite':
      case 'compatibilité':
      case 'compat':
        await gameManager.startCompatibility(
          chatJid,
          groupName,
          senderJid,
          senderName,
          senderAltJid,
          mentionedJids[0] || null
        );
        return;

      case 'flag':
      case 'greenflag':
      case 'redflag':
        await gameManager.startFlagGame(chatJid, groupName, args);
        return;

      case 'chrono':
      case 'top3hot':
        await gameManager.startChrono(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'blindtest':
      case 'bt':
        await gameManager.newGames.startBlindTest(chatJid, groupName, args);
        return;

      case 'justeprix':
      case 'jp':
        await gameManager.newGames.startJustePrix(chatJid, groupName, args);
        return;

      case 'qpc':
      case 'champion':
        await gameManager.newGames.startQpc(chatJid, groupName, senderJid, senderName);
        return;

      case 'motus':
      case 'wordle':
        await gameManager.newGames.startMotus(chatJid, groupName);
        return;

      case 'bluff':
      case 'vraifaux':
        await gameManager.newGames.startBluff(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'motsinterdits':
      case 'mots':
      case 'taboo':
        await gameManager.newGames.startTaboo(chatJid, groupName, senderJid, senderName, senderAltJid, args[0]);
        return;

      case 'emojimystere':
      case 'emojimystère':
      case 'emoji':
        await gameManager.newGames.startEmojiMystery(chatJid, groupName, args[0]);
        return;

      case 'cadavre':
      case 'cadavreexquis':
        await gameManager.newGames.startCadavre(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'memoire':
      case 'mémoire':
      case 'memory':
        await gameManager.newGames.startMemory(chatJid, groupName, args[0]);
        return;

      case '2verites':
      case 'deuxverites':
      case 'mensonge':
        await gameManager.newGames.startTwoTruths(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'proces':
      case 'procès': {
        const rounds = Number.parseInt(args[0], 10) || 3;
        await gameManager.extraGames.startProces(chatJid, groupName, senderJid, senderName, senderAltJid, rounds);
        return;
      }

      case 'thermo':
      case 'thermometre':
      case 'thermomètre': {
        const rounds = Number.parseInt(args[0], 10) || 3;
        await gameManager.extraGames.startThermo(chatJid, groupName, senderJid, senderName, senderAltJid, rounds);
        return;
      }

      case 'match':
      case 'matchsecret':
        await gameManager.extraGames.startMatch(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'bac':
      case 'baccalaureat':
      case 'baccalauréat': {
        const rounds = Number.parseInt(args[0], 10) || 26;
        await gameManager.extraGames.startBac(chatJid, groupName, rounds);
        return;
      }

      case 'chaine':
      case 'chainedemots':
        await gameManager.extraGames.startChaine(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'bombe':
      case 'labombe':
        await gameManager.extraGames.startBombe(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'paroles':
      case 'finilesparoles': {
        const rounds = Number.parseInt(args[0], 10) || 5;
        await gameManager.extraGames.startParoles(chatJid, groupName, rounds);
        return;
      }

      case 'des':
      case 'dés':
      case 'liarsdice':
      case 'desmenteurs':
        await gameManager.extraGames.startDes(chatJid, groupName, senderJid, senderName, senderAltJid);
        return;

      case 'pfc':
      case 'chifoumi': {
        const oppJid = mentionedJids[0] || null;
        await gameManager.extraGames.startPfc(chatJid, groupName, senderJid, senderName, senderAltJid, oppJid, null);
        return;
      }

      case 'quitte':
      case 'pileouface':
      case 'quitteoudouble':
        await gameManager.extraGames.startQuitte(chatJid, groupName, senderJid, senderName, args[0]);
        return;

      case 'pari':
      case 'parier':
      case 'roulette':
        await gameManager.extraGames.startPari(chatJid, groupName, senderJid, senderName, args, mentionedJids, false);
        return;

      case 'duel':
        await gameManager.extraGames.startPari(chatJid, groupName, senderJid, senderName, args, mentionedJids, true);
        return;

      case 'succes':
      case 'succès':
      case 'badges':
      case 'badge':
      case 'achievements': {
        const targetJid = (mentionedJids[0] || senderJid).replace(/:\d+@/, '@');
        const unlocked = await scoreRepository.getPlayerAchievements(targetJid).catch(() => []);
        await sendMessage(
          chatJid,
          formatAchievementsMessage(mentionTag(targetJid), unlocked),
          [targetJid]
        );
        return;
      }

      case 'hebdo':
      case 'semaine':
      case 'championship': {
        await scoreRepository.advanceWeeklyTournamentIfNeeded();
        const sub = normalizeText(args[0] || '');

        if (['moi', 'inscrire', 'inscription', 'join', 'rejoindre'].includes(sub)) {
          const res = await scoreRepository.registerWeeklyPlayer({
            groupJid: chatJid,
            playerJid: senderJid,
            playerName: senderName,
          });
          if (res.status === 'closed') {
            await sendMessage(
              chatJid,
              `⏳ ${mentionTag(senderJid)}, les inscriptions de cette semaine sont déjà clôturées (phase *${res.phase}* en cours). Rendez-vous Lundi prochain !`,
              [senderJid]
            );
            return;
          }
          if (res.status === 'already_registered') {
            await sendMessage(
              chatJid,
              `✅ ${mentionTag(senderJid)}, tu es déjà inscrit(e) au Tournoi Hebdomadaire ! (*${res.totalRegistered}* inscrit(s) au total)\n` +
                `⚔️ Tape \`${p}hebdo 1v1\` pour lancer les duels 1v1 entre inscrits !`,
              [senderJid]
            );
            return;
          }
          await sendMessage(
            chatJid,
            `🏟️✅ ${mentionTag(senderJid)} est officiellement *INSCRIT(E)* au Tournoi Hebdomadaire ! (*${res.totalRegistered}* inscrit(s))\n` +
              `🔥 Tes points comptent maintenant pour les *Qualifications* et tu entreras dans les *duels 1v1* !\n` +
              `_Dès 2 inscrits, vous pouvez aussi lancer les duels 1v1 avec \`${p}hebdo 1v1\`._`,
            [senderJid]
          );
          return;
        }

        if (['quitter', 'desinscrire', 'leave'].includes(sub)) {
          const res = await scoreRepository.unregisterWeeklyPlayer({ playerJid: senderJid });
          await sendMessage(
            chatJid,
            res.status === 'unregistered'
              ? `👋 ${mentionTag(senderJid)} s'est désinscrit(e) du Tournoi Hebdomadaire.`
              : `ℹ️ ${mentionTag(senderJid)}, tu n'étais pas inscrit(e) au Tournoi Hebdomadaire.`,
            [senderJid]
          );
          return;
        }

        if (['inscrits', 'liste', 'joueurs'].includes(sub)) {
          const competitors = await scoreRepository.getWeeklyDuelCompetitors(chatJid);
          if (competitors.length === 0) {
            await sendMessage(
              chatJid,
              `📝 Aucun joueur inscrit pour le moment ! Tape \`${p}hebdo moi\` pour t'inscrire au tournoi et aux duels 1v1.`
            );
            return;
          }
          const lines = competitors.map((c, i) => `${i + 1}. ${mentionTag(c.jid)} (*${c.name}*)`);
          await sendMessage(
            chatJid,
            `📝 *INSCRITS AU TOURNOI HEBDOMADAIRE (${competitors.length})*\n\n` +
              `${lines.join('\n')}\n\n` +
              `⚔️ Tape \`${p}hebdo 1v1\` (ou \`${p}hebdo 1v1 calcul\`) pour lancer les duels 1v1 entre les inscrits !`,
            competitors.map((c) => c.jid)
          );
          return;
        }

        if (['finale', 'mensuel', 'mensuelle', 'champions'].includes(sub)) {
          const seasonState = await scoreRepository.getSeasonState();
          const competitors = await scoreRepository.getMonthlyFinaleCompetitors(chatJid);
          const modeArg = normalizeText(args[1] || '');
          const duelMode = ['calcul', 'math', 'maths'].includes(modeArg)
            ? 'calcul'
            : ['quiz', 'quizz'].includes(modeArg)
              ? 'quiz'
              : 'multi';
          await gameManager.startMonthlyChampionsFinale(chatJid, groupName, competitors, {
            mode: duelMode,
            seasonName: seasonState.currentSeason.name,
          });
          return;
        }

        if (['1v1', 'duel', 'duels', 'match', 'matchs'].includes(sub)) {
          const competitors = await scoreRepository.getWeeklyDuelCompetitors(chatJid);
          const modeArg = normalizeText(args[1] || '');
          const duelMode = ['calcul', 'math', 'maths'].includes(modeArg)
            ? 'calcul'
            : ['quiz', 'quizz'].includes(modeArg)
              ? 'quiz'
              : 'multi';
          const state = await scoreRepository.getWeeklyTournamentState();
          await gameManager.startWeeklyDuels(chatJid, groupName, competitors, {
            mode: duelMode,
            phaseLabel: state.phase,
          });
          return;
        }

        const state = await scoreRepository.getWeeklyTournamentState();
        await sendMessage(chatJid, formatWeeklyStatusMessage(state));
        return;
      }

      case 'tournoi':
      case 'tournois':
      case 'tournament':
      case 'bracket': {
        const sub = normalizeText(args[0] || '');
        if (['moi', 'inscrire', 'inscription', 'join', 'rejoindre'].includes(sub)) {
          await scoreRepository.advanceWeeklyTournamentIfNeeded();
          const res = await scoreRepository.registerWeeklyPlayer({
            groupJid: chatJid,
            playerJid: senderJid,
            playerName: senderName,
          });
          if (res.status === 'closed') {
            await sendMessage(
              chatJid,
              `⏳ ${mentionTag(senderJid)}, les inscriptions de cette semaine sont clôturées (phase *${res.phase}* en cours).`,
              [senderJid]
            );
            return;
          }
          await sendMessage(
            chatJid,
            res.status === 'already_registered'
              ? `✅ ${mentionTag(senderJid)}, tu es déjà inscrit(e) au tournoi ! (*${res.totalRegistered}* inscrit(s))`
              : `🏟️✅ ${mentionTag(senderJid)} est *INSCRIT(E)* au tournoi ! (*${res.totalRegistered}* inscrit(s))\n⚔️ Dès 2 inscrits, tapez \`${p}tournois 1v1\` (ou \`${p}hebdo 1v1\`) pour lancer les duels 1v1 !`,
            [senderJid]
          );
          return;
        }
        if (['quitter', 'desinscrire', 'leave'].includes(sub)) {
          const res = await scoreRepository.unregisterWeeklyPlayer({ playerJid: senderJid });
          await sendMessage(
            chatJid,
            res.status === 'unregistered'
              ? `👋 ${mentionTag(senderJid)} s'est désinscrit(e) du tournoi.`
              : `ℹ️ ${mentionTag(senderJid)}, tu n'étais pas inscrit(e).`,
            [senderJid]
          );
          return;
        }
        if (['inscrits', 'liste'].includes(sub)) {
          const competitors = await scoreRepository.getWeeklyDuelCompetitors(chatJid);
          if (competitors.length === 0) {
            await sendMessage(
              chatJid,
              `📝 Aucun joueur inscrit ! Tape \`${p}tournois moi\` (ou \`${p}hebdo moi\`) pour t'inscrire.`
            );
            return;
          }
          await sendMessage(
            chatJid,
            `📝 *INSCRITS AU TOURNOI (${competitors.length})*\n\n` +
              competitors.map((c, i) => `${i + 1}. ${mentionTag(c.jid)} (*${c.name}*)`).join('\n') +
              `\n\n⚔️ Tape \`${p}tournois 1v1\` pour lancer les duels 1v1 !`,
            competitors.map((c) => c.jid)
          );
          return;
        }
        if (['finale', 'mensuel', 'mensuelle', 'champions'].includes(sub)) {
          const seasonState = await scoreRepository.getSeasonState();
          const competitors = await scoreRepository.getMonthlyFinaleCompetitors(chatJid);
          const modeArg = normalizeText(args[1] || '');
          const duelMode = ['calcul', 'math', 'maths'].includes(modeArg)
            ? 'calcul'
            : ['quiz', 'quizz'].includes(modeArg)
              ? 'quiz'
              : 'multi';
          await gameManager.startMonthlyChampionsFinale(chatJid, groupName, competitors, {
            mode: duelMode,
            seasonName: seasonState.currentSeason.name,
          });
          return;
        }

        if (['1v1', 'duel', 'duels', 'match', 'matchs'].includes(sub)) {
          const competitors = await scoreRepository.getWeeklyDuelCompetitors(chatJid);
          const modeArg = normalizeText(args[1] || '');
          const duelMode = ['calcul', 'math', 'maths'].includes(modeArg)
            ? 'calcul'
            : ['quiz', 'quizz'].includes(modeArg)
              ? 'quiz'
              : 'multi';
          const state = await scoreRepository.getWeeklyTournamentState();
          await gameManager.startWeeklyDuels(chatJid, groupName, competitors, {
            mode: duelMode,
            phaseLabel: state.phase,
          });
          return;
        }
        if (sub === 'on' || sub === 'activer') {
          if (!isOwner) {
            await sendMessage(chatJid, `🔒 Commande réservée exclusivement à l'admin.`);
            return;
          }
          await scoreRepository.setWeeklyGroupEnabled(chatJid, true);
          const state = await scoreRepository.getWeeklyTournamentState();
          await sendMessage(
            chatJid,
            `✅ *Tournoi Hebdomadaire Automatique ACTIVÉ dans ce groupe !* 🏟️🔥\n\n` +
              `Yuri gérera désormais ici automatiquement :\n` +
              `• 📣 Point tournoi en journée (*13h00*, tag \`@tous\`)\n` +
              `• ⏰ Rappel du soir (*20h15*, tag \`@tous\`)\n` +
              `• 🚀 Lancement auto de l'épreuve du jour (*20h30*, tag \`@tous\`)\n\n` +
              formatWeeklyStatusMessage(state)
          );
          return;
        }
        if (sub === 'off' || sub === 'desactiver') {
          if (!isOwner) {
            await sendMessage(chatJid, `🔒 Commande réservée exclusivement à l'admin.`);
            return;
          }
          await scoreRepository.setWeeklyGroupEnabled(chatJid, false);
          await sendMessage(
            chatJid,
            `🔇 *Tournoi Hebdomadaire Automatique DÉSACTIVÉ dans ce groupe.* Yuri n'y enverra plus d'annonces ni de lancements automatiques.`
          );
          return;
        }
        if (sub === 'hebdo' || sub === 'semaine' || sub === 'auto') {
          await scoreRepository.advanceWeeklyTournamentIfNeeded();
          const state = await scoreRepository.getWeeklyTournamentState();
          await sendMessage(chatJid, formatWeeklyStatusMessage(state));
          return;
        }
        if (sub === 'groupes' || sub === 'groupe' || sub === 'inter') {
          const rows = await scoreRepository.getGroupCompetitionLeaderboard(10);
          if (rows.length === 0) {
            await sendMessage(chatJid, `🏟️ Aucun groupe n'a encore marqué de points pour la compétition inter-groupes !`);
            return;
          }
          const lines = rows.map((r, i) => {
            const medal = MEDALS[i] || `${i + 1}.`;
            return `${medal} *${r.group_name}* — *${r.total_points} pts* (${r.active_players} joueur${r.active_players > 1 ? 's' : ''}, record série 🔥 ${r.best_streak})`;
          });
          await sendMessage(
            chatJid,
            `🏟️ *COMPÉTITION INTER-GROUPES (Top 10)*\n\n${lines.join('\n')}`
          );
          return;
        }
        await gameManager.startTournament(chatJid, groupName, senderJid, senderName, args);
        return;
      }

      case 'saison':
      case 'season':
      case 'nouvellesaison': {
        const sub = normalizeText(args[0] || '');
        if (cmd === 'nouvellesaison' || sub === 'reset' || sub === 'nouvelle' || sub === 'new') {
          if (!isOwner) {
            await sendMessage(chatJid, `🔒 Commande réservée exclusivement à l'admin.`);
            return;
          }
          const customName =
            cmd === 'nouvellesaison' ? args.join(' ').trim() : args.slice(1).join(' ').trim();
          const res = await scoreRepository.startNewSeason(customName);
          const podium =
            res.endedSeason.globalTop3.length > 0
              ? res.endedSeason.globalTop3
                  .map((r, i) => `${MEDALS[i] || '•'} *${r.displayName}* — *${r.points} pts*`)
                  .join('\n')
              : '_Aucun score enregistré._';
          const monthlyChampLine = res.endedSeason.monthlyChampion
            ? `\n👑 *Vainqueur Mensuel de la Saison :* *${res.endedSeason.monthlyChampion.name}* !\n`
            : '';
          await sendMessage(
            chatJid,
            `🏆 *CLÔTURE DE ${res.endedSeason.name.toUpperCase()} !*\n` +
              monthlyChampLine +
              `\n👑 *Podium Global archivé :*\n${podium}\n\n` +
              `🎖️ *${res.trophiesAwarded} trophée(s)* attribués automatiquement !\n` +
              `🚀 *${res.newSeason.name}* démarre maintenant — tous les scores repartent à zéro (l'XP permanent est conservé) !`
          );
          return;
        }

        if (['finale', 'duel', 'champions', 'mensuel', 'mensuelle'].includes(sub)) {
          const seasonState = await scoreRepository.getSeasonState();
          const competitors = await scoreRepository.getMonthlyFinaleCompetitors(chatJid);
          const modeArg = normalizeText(args[1] || '');
          const duelMode = ['calcul', 'math', 'maths'].includes(modeArg)
            ? 'calcul'
            : ['quiz', 'quizz'].includes(modeArg)
              ? 'quiz'
              : 'multi';
          await gameManager.startMonthlyChampionsFinale(chatJid, groupName, competitors, {
            mode: duelMode,
            seasonName: seasonState.currentSeason.name,
          });
          return;
        }

        const state = await scoreRepository.getSeasonState();
        const cur = state.currentSeason;
        const daysActive = Math.max(
          1,
          Math.floor((Date.now() - new Date(cur.startedAt).getTime()) / (86400 * 1000)) + 1
        );

        const tickets = Array.isArray(cur.weeklyChampions) ? cur.weeklyChampions : [];
        const slotLines = [1, 2, 3, 4].map((slot) => {
          const found = tickets.find((t) => t.slot === slot);
          if (!found) return `• Semaine ${slot} : _⏳ En attente du Champion Hebdo_`;
          const note =
            found.qualifiedAs === 'dauphin'
              ? ` _(dauphin de ${found.winnerName}, double champion)_`
              : '';
          return `• Semaine ${slot} : 🎟️ *${found.name}* (*${found.totalPts} pts*)${note}`;
        });
        const monthlyStatus = cur.monthlyChampion
          ? `\n👑 *Vainqueur Mensuel de la Saison :* *${cur.monthlyChampion.name}* 🏆`
          : `\n⚔️ *Grande Finale Mensuelle :* les 4 Champions Hebdo s'affrontent en 1v1 (\`${p}saison finale\`) pour sacrer le *Vainqueur Mensuel de la Saison* !`;

        const lastHist = state.history?.[0];
        const lastMonthlyLine = lastHist?.monthlyChampion
          ? `\n👑 Vainqueur Mensuel : *${lastHist.monthlyChampion.name}*`
          : '';
        const hallBlock = lastHist?.globalTop3?.length || lastHist?.monthlyChampion
          ? `\n\n🏛️ *Hall of Fame (${lastHist.name}) :*${lastMonthlyLine}\n` +
            (lastHist.globalTop3 || [])
              .map((r, i) => `${MEDALS[i] || '•'} *${r.displayName}* (${r.points} pts)`)
              .join('\n')
          : '';

        await sendMessage(
          chatJid,
          `🗓️ *SAISON EN COURS — ${cur.name.toUpperCase()}*\n\n` +
            `• Saison n° : *#${cur.number}* (${daysActive} jour${daysActive > 1 ? 's' : ''})\n` +
            `• Renouvellement auto : *chaque 1er du mois à 00h00*\n\n` +
            `🏟️ *QUALIFIÉS GRANDE FINALE MENSUELLE (${tickets.length}/4) :*\n` +
            `${slotLines.join('\n')}\n` +
            monthlyStatus +
            hallBlock
        );
        return;
      }

      case 'trophees':
      case 'trophées':
      case 'trophee': {
        const targetJid = (mentionedJids[0] || senderJid).replace(/:\d+@/, '@');
        const trophies = await scoreRepository.getPlayerTrophies(targetJid);
        if (trophies.length === 0) {
          await sendMessage(
            chatJid,
            `🏅 ${mentionTag(targetJid)} n'a pas encore de trophée.\n_Termine dans le Top 3 d'une saison ou remporte un \`${p}tournoi\` pour débloquer des badges permanents !_`,
            [targetJid]
          );
          return;
        }
        const lines = trophies.map((t) => `${t.badge || '🏆'} *${t.label}*`);
        await sendMessage(
          chatJid,
          `🏆 *TROPHÉES & BADGES DE ${mentionTag(targetJid)} (${trophies.length})*\n\n${lines.join('\n')}`,
          [targetJid]
        );
        return;
      }

      case 'config':
      case 'reglages':
      case 'réglages': {
        const sub = normalizeText(args[0] || '');
        if (!sub) {
          const s = await scoreRepository.getGroupSettings(chatJid);
          const disabledStr = s.disabledGames.length > 0 ? s.disabledGames.join(', ') : '_Aucun (tous actifs)_';
          await sendMessage(
            chatJid,
            `⚙️ *RÉGLAGES DE CE GROUPE*\n\n` +
              `• 🎚️ Niveau par défaut : *${s.defaultDifficulty}*\n` +
              `• ⏱️ Durée manche Quiz : *${s.quizSeconds}s*\n` +
              `• ⏱️ Durée manche Devinette : *${s.riddleSeconds}s*\n` +
              `• 🚫 Jeux désactivés : ${disabledStr}`
          );
          return;
        }

        if (!isOwner) {
          await sendMessage(chatJid, `🔒 Modification des réglages réservée exclusivement à l'admin.`);
          return;
        }

        if (sub === 'reset') {
          await scoreRepository.resetGroupSettings(chatJid);
          await sendMessage(chatJid, `♻️ Réglages de ce groupe remis par défaut !`);
          return;
        }

        if (sub === 'niveau' || sub === 'difficulte' || sub === 'difficulty') {
          const lvl = normalizeText(args[1] || '');
          if (!['facile', 'normal', 'difficile'].includes(lvl)) {
            await sendMessage(chatJid, `⚠️ Usage : \`${p}config niveau facile|normal|difficile\``);
            return;
          }
          await scoreRepository.updateGroupSettings(chatJid, { defaultDifficulty: lvl });
          await sendMessage(chatJid, `✅ Niveau par défaut de ce groupe réglé sur *${lvl}* !`);
          return;
        }

        if (sub === 'temps' || sub === 'duree' || sub === 'chrono') {
          const target = normalizeText(args[1] || '');
          const secs = Number(args[2]);
          if (target === 'quiz' && secs >= 45 && secs <= 120) {
            await scoreRepository.updateGroupSettings(chatJid, { quizSeconds: secs });
            await sendMessage(chatJid, `✅ Durée des manches de *Quiz* réglée sur *${secs}s* dans ce groupe !`);
            return;
          }
          if ((target === 'devinette' || target === 'devinettes') && secs >= 45 && secs <= 120) {
            await scoreRepository.updateGroupSettings(chatJid, { riddleSeconds: secs });
            await sendMessage(chatJid, `✅ Durée des manches de *Devinettes* réglée sur *${secs}s* dans ce groupe !`);
            return;
          }
          await sendMessage(
            chatJid,
            `⚠️ Usage :\n• \`${p}config temps quiz 45\` (45-120s)\n• \`${p}config temps devinette 60\` (45-120s)`
          );
          return;
        }

        if (sub === 'jeu' || sub === 'jeux' || sub === 'game') {
          const action = normalizeText(args[1] || '');
          const rawGame = normalizeText(args[2] || '');
          const canonical = CMD_TO_GAME[rawGame] || rawGame;
          if (!['on', 'off', 'activer', 'desactiver'].includes(action) || !canonical) {
            await sendMessage(chatJid, `⚠️ Usage : \`${p}config jeu off voa\` ou \`${p}config jeu on voa\``);
            return;
          }
          const cur = await scoreRepository.getGroupSettings(chatJid);
          const set = new Set(cur.disabledGames);
          if (action === 'off' || action === 'desactiver') {
            set.add(canonical);
            await scoreRepository.updateGroupSettings(chatJid, { disabledGames: [...set] });
            await sendMessage(chatJid, `🚫 Jeu *${canonical}* désactivé dans ce groupe !`);
          } else {
            set.delete(canonical);
            await scoreRepository.updateGroupSettings(chatJid, { disabledGames: [...set] });
            await sendMessage(chatJid, `✅ Jeu *${canonical}* réactivé dans ce groupe !`);
          }
          return;
        }

        await sendMessage(
          chatJid,
          `⚠️ Options \`${p}config\` : \`jeu on/off <nom>\`, \`niveau <facile|normal|difficile>\`, \`temps quiz/devinette <sec>\`, \`reset\`.`
        );
        return;
      }

      case 'moi':
      case 'rejoindre':
      case 'join': {
        await gameManager.joinTruthOrDare(chatJid, senderJid, senderName, senderAltJid);
        return;
      }

      case 'indice':
      case 'hint':
        await gameManager.requestHint(chatJid);
        return;

      case 'skip':
      case 'passer':
      case 'reponse':
        await gameManager.skipRound(chatJid);
        return;

      case 'quitter':
      case 'leave':
      case 'sortir':
        await gameManager.leaveGame(chatJid, senderJid, senderName);
        return;

      case 'stop':
      case 'fin':
        await gameManager.stopGame(chatJid);
        return;

      case 'top':
      case 'classement':
      case 'leaderboard': {
        const subArg = args[0]?.toLowerCase();
        if (subArg === 'groupes' || subArg === 'groupe') {
          const rows = await scoreRepository.getGroupCompetitionLeaderboard(10);
          if (rows.length === 0) {
            await sendMessage(chatJid, `🏟️ Aucun groupe n'a encore marqué de points !`);
            return;
          }
          const lines = rows.map((r, i) => {
            const medal = MEDALS[i] || `${i + 1}.`;
            return `${medal} *${r.group_name}* — *${r.total_points} pts* (${r.active_players} joueur${r.active_players > 1 ? 's' : ''}, record série 🔥 ${r.best_streak})`;
          });
          await sendMessage(chatJid, `🏟️ *CLASSEMENT INTER-GROUPES (Top 10)*\n\n${lines.join('\n')}`);
          return;
        }

        const isGlobal = subArg === 'global';
        if (isGlobal) {
          const rows = await scoreRepository.getGlobalLeaderboard(10);
          if (rows.length === 0) {
            await sendMessage(chatJid, '🏆 Aucun score enregistré pour le moment. Lance un *!quiz* !');
            return;
          }
          const lines = rows.map((row, idx) => {
            const medal = MEDALS[idx] || `${idx + 1}.`;
            return `${medal} *${row.display_name}* — *${row.total_points} pts* (${row.total_games_won} victoire${row.total_games_won > 1 ? 's' : ''})`;
          });
          await sendMessage(chatJid, `🌍 *CLASSEMENT GLOBAL (Top 10)*\n\n${lines.join('\n')}`);
          return;
        }

        const rows = await scoreRepository.getGroupLeaderboard(chatJid, 10);
        if (rows.length === 0) {
          await sendMessage(
            chatJid,
            `🏆 Aucun score dans ce groupe pour le moment.\nLance une partie avec *${p}quiz*, *${p}pendu* ou *${p}morpion* !`
          );
          return;
        }

        const mentions = [];
        const lines = rows.map((row, idx) => {
          mentions.push(row.player_jid);
          const medal = MEDALS[idx] || `${idx + 1}.`;
          return `${medal} ${mentionTag(row.player_jid)} — *${row.points} pts* (🏆 ${row.games_won} victoire${row.games_won > 1 ? 's' : ''})`;
        });
        await sendMessage(
          chatJid,
          `🏆 *CLASSEMENT DU GROUPE*\n\n${lines.join('\n')}`,
          mentions
        );
        return;
      }

      case 'ligues':
      case 'ligue':
      case 'rangs':
      case 'niveaux':
      case 'grades': {
        const isGlobalScope = normalizeText(args[0] || '') === 'global';
        const myXp = await scoreRepository.getPlayerXp(senderJid);
        const cur = computePlayerLevel(myXp);

        // Répartition basée sur l'XP permanent (groupe = joueurs classés ici, global = tous les joueurs)
        let xpValues = [];
        if (isGlobalScope) {
          xpValues = (await scoreRepository.getAllPlayerXp()).map((e) => e.xp);
        } else {
          const rows = await scoreRepository.getGroupLeaderboard(chatJid, 500).catch(() => []);
          xpValues = await Promise.all((rows || []).map((r) => scoreRepository.getPlayerXp(r.player_jid)));
        }
        const distribution = new Map();
        for (const xpVal of xpValues) {
          const rank = computePlayerLevel(xpVal);
          distribution.set(rank.tierIdx, (distribution.get(rank.tierIdx) || 0) + 1);
        }
        await sendMessage(
          chatJid,
          formatLeaguesGuideMessage(cur.tierIdx, cur.title, {
            distribution,
            totalPlayers: xpValues.length,
            scopeLabel: isGlobalScope ? 'Global' : 'ce groupe',
          })
        );
        return;
      }

      case 'vip':
      case 'avantages': {
        await sendMessage(
          chatJid,
          `👑 *AVANTAGES EXCLUSIFS PAR RANG — ${config.botName.toUpperCase()}*\n\n` +
            `🏆 *TOP 3 DU GROUPE (\`${p}top\`)*\n` +
            `🥉 *#3 — 🔥 Élite du Groupe*\n` +
            `   • Badge VIP + titre perso (\`${p}montitre\`)\n` +
            `🥈 *#2 — ⚔️ Vice-Champion*\n` +
            `   • Tout du #3 + 🛡️ *1 Seconde Chance* au Quiz / partie\n` +
            `🥇 *#1 — 👑 Roi/Reine du Groupe*\n` +
            `   • Tout du #2 + 🛡️ *2 Secondes Chances* au Quiz + 🃏 *+1 Joker* Action/Vérité\n\n` +
            `🌍 *TOP 3 GLOBAL (\`${p}top global\`)*\n` +
            `🥉 *#3 Global — 🔥 #3 Global*\n` +
            `   • Aura globale dans tous les groupes + \`${p}montitre\`\n` +
            `🥈 *#2 Global — 💎 #2 Global*\n` +
            `   • Tout du #3 + 💡 *Indice sans perte de points* (garde +2 pts max)\n` +
            `🥇 *#1 Global — 🌟 #1 Global*\n` +
            `   • Tout du #2 + 🃏 *+1 Joker Global* (jusqu'à *3 Jokers* cumulés !) + 👑 *Immunité* 1×/partie contre \`joker cible\`\n\n` +
            `🎖️ *AVANTAGES DES 11 LIGUES* : tape \`${p}ligues\` pour voir les récompenses de chaque ligue (Recrue → Immortel) !`
        );
        return;
      }

      case 'montitre':
      case 'titre': {
        const vip = await scoreRepository.getPlayerVipStatus(chatJid, senderJid);
        if (!isOwner && !vip.canCustomTitle) {
          await sendMessage(
            chatJid,
            `🔒 ${mentionTag(senderJid)}, la commande \`${p}montitre\` se débloque dès la ligue *💎 Diamant 1*, ou via le *Top 3* / *Champion de la Semaine* !\nTape \`${p}ligues\` ou \`${p}vip\` pour voir tous les avantages.`,
            [senderJid]
          );
          return;
        }
        const rawTitle = args.join(' ').trim();
        if (!rawTitle) {
          await sendMessage(
            chatJid,
            `✨ Usage : \`${p}montitre Légende du 237\` (max 28 caractères, ou \`${p}montitre effacer\`).`
          );
          return;
        }
        const nextTitle = normalizeText(rawTitle) === 'effacer' ? null : rawTitle.slice(0, 28);
        await scoreRepository.setPlayerCustomTitle(senderJid, senderName, nextTitle);
        await sendMessage(
          chatJid,
          nextTitle
            ? `✨ Titre VIP enregistré pour ${mentionTag(senderJid)} : *${nextTitle}* !`
            : `🧹 Titre personnalisé effacé pour ${mentionTag(senderJid)}.`,
          [senderJid]
        );
        return;
      }

      case 'profil':
      case 'score':
      case 'stats': {
        const targetJid = (mentionedJids[0] || senderJid).replace(/:\d+@/, '@');
        const [profile, vip, trophies, favStats, seasonState, weeklyState, dailyStatus, playerXp, dailyStreakInfo, unlockedAch] = await Promise.all([
          scoreRepository.getPlayerProfile(chatJid, targetJid),
          scoreRepository.getPlayerVipStatus(chatJid, targetJid),
          scoreRepository.getPlayerTrophies(targetJid),
          scoreRepository.getPlayerFavoriteGame(targetJid),
          scoreRepository.getSeasonState(),
          scoreRepository.getWeeklyTournamentState().catch(() => null),
          scoreRepository
            .getDailyChallengeLeaderboard(chatJid, getDailyChallenge().date, 200)
            .catch(() => []),
          scoreRepository.getPlayerXp(targetJid).catch(() => 0),
          scoreRepository.getPlayerDailyStreak(targetJid).catch(() => ({ streak: 0, bestStreak: 0 })),
          scoreRepository.getPlayerAchievements(targetJid).catch(() => []),
        ]);
        if (!profile && trophies.length === 0 && favStats.totalPlays === 0 && !playerXp) {
          await sendMessage(
            chatJid,
            `📊 ${mentionTag(targetJid)} n'a pas encore de stats dans ce groupe. Lance *${p}aide* pour jouer !`,
            [targetJid]
          );
          return;
        }

        const GAME_NAMES = {
          quiz: '🎯 Quiz',
          devinette: '🧩 Devinettes',
          pendu: '🪢 Pendu',
          anagramme: '🔤 Anagrammes',
          calcul: '🧮 Calcul Mental',
          morpion: '❌⭕ Morpion',
          puissance4: '🔴🟡 Puissance 4',
          loupgarou: '🐺 Loup-Garou',
          infiltre: '🕵️‍♂️ L’Infiltré',
          confession: '💌 Confessions',
          chrono: '⚡ Chrono Hot',
          tournoi: '🏟️ Tournoi',
          defi: '📅 Défi Quotidien',
          blindtest: '🎵 Blind Test Afro',
          justeprix: '💰 Le Juste Prix 237',
          qpc: '🏆 Questions pour un Champion',
          motus: '🟩 Motus Express',
          bluff: '🎭 Duel de Bluff',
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
        };

        // Niveau progressif basé sur l'XP PERMANENT (jamais remis à zéro par les saisons)
        const pts = profile?.points ?? 0;
        const {
          level,
          xpInLevel,
          xpNeeded,
          xpBar,
          title: levelTitle,
          leaguePerk,
        } = computePlayerLevel(playerXp || 0);

        const gender = gameManager.playerGenders?.get(targetJid);
        const genderStr = gender === 'H' ? ' • ♂️ Homme' : gender === 'F' ? ' • ♀️ Femme' : '';

        // Tournoi hebdomadaire en cours
        const weeklyEntry = weeklyState?.standings?.[targetJid] || null;
        const isQualified = weeklyState?.qualifiedJids?.includes(targetJid);
        const weeklyLine = weeklyEntry
          ? `*${weeklyEntry.totalPts} pts* (${weeklyState.phase === 'qualifications' ? 'Qualifications' : isQualified ? '✅ Qualifié' : 'Éliminé'})`
          : '_Pas encore inscrit cette semaine_';

        // Défi quotidien du jour + série consécutive
        const didDaily = Array.isArray(dailyStatus) && dailyStatus.some((r) => r.player_jid === targetJid);
        const dStreakTxt =
          (dailyStreakInfo?.streak || 0) > 0
            ? ` (🔥 série *${dailyStreakInfo.streak}j*, record *${dailyStreakInfo.bestStreak}j*)`
            : '';
        const dailyLine = `${didDaily ? '✅ Validé aujourd’hui' : '⏳ Pas encore fait (`!defi`)'}${dStreakTxt}`;

        // Top 3 jeux favoris
        const topGamesText =
          favStats.breakdown?.length > 0
            ? favStats.breakdown
                .map(([g, n]) => `${GAME_NAMES[g] || g} (*${n}×*)`)
                .join(' • ')
            : '_Pas encore défini_';

        const badgeBlock = vip.badgesText ? `🏅 *Badges VIP :* ${vip.badgesText}\n` : '';
        const trophyBlock =
          trophies.length > 0
            ? trophies
                .slice(0, 5)
                .map((t) => `  • ${t.badge || '🏆'} *${t.label}*`)
                .join('\n') +
              (trophies.length > 5 ? `\n  _… et ${trophies.length - 5} autre(s) (\`${p}trophees\`)_` : '')
            : '  _Aucun trophée encore (gagne une saison ou un `!tournoi` !)_';

        const rel = yuriBrain.getRelationship(targetJid);
        const yuriBlock =
          rel && rel.opinion && !isOwnerSender(targetJid)
            ? `\n💘 *AVIS DE ${config.botName.toUpperCase()}*\n` +
              `• Relation : *${rel.vibe}* (*${rel.affinity > 0 ? `+${rel.affinity}` : rel.affinity}/10*)\n` +
              `• _« ${rel.opinion} »_\n`
            : '';

        const perksList = [
          `🛡️ *${vip.maxQuizSecondChances}* Seconde(s) Chance Quiz`,
          `🃏 *${vip.maxJokers}* Joker(s) Action/Vérité`,
          ...(vip.hasHintProtection ? ['💡 Indices sans perte de pts'] : []),
          ...(vip.isGlobalFirst ? ['👑 Immunité #1 Global'] : []),
        ].join(' • ');

        await sendMessage(
          chatJid,
          `╭────────────────────╮\n` +
            `  📊 *PROFIL COMPLET*\n` +
            `╰────────────────────╯\n` +
            `👤 *Joueur :* ${mentionTag(targetJid)}${genderStr}\n` +
            `🎖️ *Niveau ${level}* (${levelTitle}) \`[${xpBar}]\` ${xpInLevel}/${xpNeeded} XP\n` +
            `✨ *XP total (permanent) :* ${playerXp || 0} XP\n` +
            badgeBlock +
            `\n🏆 *CLASSEMENTS & COMPÉTITIONS*\n` +
            `• 🗓️ Saison : *${seasonState.currentSeason.name}*\n` +
            `• 🏠 Groupe : *${vip.groupRank ? `#${vip.groupRank}` : 'Hors Top 3'}* | 🌍 Global : *${vip.globalRank ? `#${vip.globalRank}` : 'Hors Top 3'}*\n` +
            `• 🏟️ Tournoi Hebdo : ${weeklyLine}\n` +
            `• 📅 Défi du jour : ${dailyLine}\n\n` +
            `📈 *STATISTIQUES DE PERFORMANCE*\n` +
            `• ⭐ Points : *${pts}* | 🏆 Victoires : *${profile?.games_won ?? 0}*\n` +
            `• 🔥 Série actuelle : *${profile?.current_streak ?? 0}* | 🏅 Record série : *${profile?.best_streak ?? 0}*\n` +
            `• 🎯 Quiz réussis : *${profile?.quiz_correct ?? 0}* | 🧩 Devinettes : *${profile?.riddle_correct ?? 0}*\n` +
            `• 🎮 Total actions scorées : *${favStats.totalPlays}*\n` +
            `• ❤️ *Jeux favoris :* ${topGamesText}\n\n` +
            `🏆 *VITRINE DES TROPHÉES (${trophies.length}) & SUCCÈS (${(unlockedAch || []).length}/${ACHIEVEMENTS.length})*\n` +
            `${trophyBlock}\n` +
            `  • 🎖️ Succès débloqués : *${(unlockedAch || []).length}/${ACHIEVEMENTS.length}* _(\`${p}succes\`)_\n` +
            yuriBlock +
            `\n⚡ *AVANTAGES ACTIFS*\n` +
            `• 🎁 Ligue : ${leaguePerk.shortPerk} _(\`${p}ligues\`)_\n` +
            `• ${perksList}`,
          [targetJid]
        );
        return;
      }

      default:
        return;
    }
  }

  if (gameManager.hasActiveGame(chatJid)) {
    if (isBanned) {
      const joinOrReady = ['moi', 'je joue', 'present', 'presente', 'pret', 'prete', 'go', 'participe'].includes(normFull);
      if (joinOrReady) {
        const cleanKey = String(senderJid || '').replace(/:\d+@/, '@');
        const now = Date.now();
        const lastNotice = blacklistNoticeCooldown.get(cleanKey) || 0;
        if (now - lastNotice > 15 * 1000) {
          blacklistNoticeCooldown.set(cleanKey, now);
          await sendMessage(chatJid, buildBannedRebuke(senderJid), [senderJid]);
        }
      }
      return;
    }

    await gameManager.handleAnswerAttempt({
      groupJid: chatJid,
      playerJid: senderJid,
      playerAltJid: senderAltJid,
      playerName: senderName,
      text: trimmed,
      mentionedJids,
      messageKey,
    });
  } else if (!isBanned) {
    await gameManager.handleDailyChallengeAnswer({
      groupJid: chatJid,
      playerJid: senderJid,
      playerName: senderName,
      text: trimmed,
      messageKey,
    });
  }
}
