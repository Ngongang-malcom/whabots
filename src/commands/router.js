import { config } from '../config.js';
import { scoreRepository } from '../db/repository.js';
import { DARES, TRUTHS } from '../data/truthOrDare.js';
import { GAME_RULES, formatRulesMessage } from '../data/rules.js';
import { normalizeText } from '../utils/normalize.js';

const MEDALS = ['🥇', '🥈', '🥉'];

function mentionTag(jid) {
  return `@${jid.split('@')[0]}`;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function buildHelpMessage() {
  const p = config.prefix;
  return (
    `🎮 *${config.botName} — Menu des 7 Jeux*\n\n` +
    `*🎯 QUIZ (milliers de questions)*\n` +
    `• \`${p}quiz [nb|thème|niveau]\` — ex: \`${p}quiz musique 10\`\n` +
    `• \`${p}quiz categories\` — Voir les 11 thèmes\n\n` +
    `*🧩 DEVINETTES*\n` +
    `• \`${p}devinette [nb]\` — Énigmes avec indices progressifs\n\n` +
    `*🪢 LE PENDU*\n` +
    `• \`${p}pendu\` — Deviner un mot mystère lettre par lettre\n\n` +
    `*🔤 ANAGRAMMES EXPRESS*\n` +
    `• \`${p}anagramme [nb]\` — Remettre les lettres dans l'ordre\n\n` +
    `*🧮 CALCUL MENTAL*\n` +
    `• \`${p}calcul [nb|facile|difficile]\` — Course de maths rapide\n\n` +
    `*❌⭕ MORPION 1v1*\n` +
    `• \`${p}morpion @ami\` — Défier un membre du groupe\n` +
    `• \`${p}morpion\` — Jouer en solo contre le bot\n\n` +
    `*🔥 VÉRITÉ OU ACTION*\n` +
    `• \`${p}verite [@ami]\` | \`${p}action [@ami]\` | \`${p}voa [@ami]\`\n\n` +
    `*⚙️ CONTRÔLES & SCORES*\n` +
    `• \`${p}regles <jeu>\` — Lire les règles d'un jeu\n` +
    `• \`prêt\` / \`go\` — Démarrer après avoir lu les règles\n` +
    `• \`${p}indice\` • \`${p}skip\` • \`${p}stop\`\n` +
    `• \`${p}top\` • \`${p}top global\` • \`${p}profil\``
  );
}

/**
 * Routeur de commandes et de réponses de jeu.
 */
export async function handleIncomingMessage({
  chatJid,
  groupName,
  senderJid,
  senderName,
  text,
  mentionedJids = [],
  gameManager,
  sendMessage,
}) {
  const trimmed = (text || '').trim();
  if (!trimmed) return;

  const p = config.prefix;

  if (trimmed.startsWith(p)) {
    const withoutPrefix = trimmed.slice(p.length).trim();
    if (!withoutPrefix) return;

    const [rawCmd, ...args] = withoutPrefix.split(/\s+/);
    const cmd = rawCmd.toLowerCase();

    switch (cmd) {
      case 'aide':
      case 'help':
      case 'menu':
      case 'jeux':
        await sendMessage(chatJid, buildHelpMessage());
        return;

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
          voa: 'voa',
          verite: 'voa',
          action: 'voa',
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
        const started = await gameManager.confirmReady(chatJid);
        if (!started) {
          await sendMessage(chatJid, `ℹ️ Aucune partie en attente de confirmation. Lance un jeu avec *${p}aide* !`);
        }
        return;
      }

      case 'quiz':
      case 'quizz':
        await gameManager.startQuiz(chatJid, groupName, args);
        return;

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

      case 'verite':
      case 'vérité':
      case 'truth': {
        const targetJid = mentionedJids[0] || senderJid;
        await sendMessage(
          chatJid,
          `💬 *VÉRITÉ pour ${mentionTag(targetJid)} :*\n\n_${pickRandom(TRUTHS)}_`,
          [targetJid]
        );
        return;
      }

      case 'action':
      case 'dare': {
        const targetJid = mentionedJids[0] || senderJid;
        await sendMessage(
          chatJid,
          `🔥 *ACTION pour ${mentionTag(targetJid)} :*\n\n_${pickRandom(DARES)}_`,
          [targetJid]
        );
        return;
      }

      case 'voa':
      case 'cap': {
        const targetJid = mentionedJids[0] || senderJid;
        const isTruth = Math.random() < 0.5;
        const label = isTruth ? '💬 *VÉRITÉ*' : '🔥 *ACTION*';
        const prompt = isTruth ? pickRandom(TRUTHS) : pickRandom(DARES);
        await sendMessage(
          chatJid,
          `🎲 ${label} pour ${mentionTag(targetJid)} :\n\n_${prompt}_`,
          [targetJid]
        );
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

      case 'stop':
      case 'fin':
        await gameManager.stopGame(chatJid);
        return;

      case 'top':
      case 'classement':
      case 'leaderboard': {
        const isGlobal = args[0]?.toLowerCase() === 'global';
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

      case 'profil':
      case 'score':
      case 'stats': {
        const profile = await scoreRepository.getPlayerProfile(chatJid, senderJid);
        if (!profile) {
          await sendMessage(
            chatJid,
            `📊 ${mentionTag(senderJid)}, tu n'as pas encore de points dans ce groupe. Lance *${p}aide* pour jouer !`,
            [senderJid]
          );
          return;
        }

        await sendMessage(
          chatJid,
          `📊 *Profil de ${mentionTag(senderJid)}*\n\n` +
            `⭐ Points : *${profile.points}*\n` +
            `🎯 Quiz réussis : *${profile.quiz_correct}*\n` +
            `🧩 Devinettes réussies : *${profile.riddle_correct}*\n` +
            `🏆 Parties gagnées : *${profile.games_won}*\n` +
            `🔥 Série actuelle : *${profile.current_streak}* (record : *${profile.best_streak}*)`,
          [senderJid]
        );
        return;
      }

      default:
        return;
    }
  }

  if (gameManager.hasActiveGame(chatJid)) {
    await gameManager.handleAnswerAttempt({
      groupJid: chatJid,
      playerJid: senderJid,
      playerName: senderName,
      text: trimmed,
    });
  }
}
