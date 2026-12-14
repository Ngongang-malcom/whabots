import { config } from '../config.js';
import { scoreRepository } from '../db/repository.js';

const MEDALS = ['🥇', '🥈', '🥉'];

function mentionTag(jid) {
  return `@${jid.split('@')[0]}`;
}

function buildHelpMessage() {
  const p = config.prefix;
  return (
    `🎮 *${config.botName} — Menu des Jeux*\n\n` +
    `*🎯 QUIZ & CULTURE GÉNÉRALE (milliers de questions)*\n` +
    `• \`${p}quiz\` — Lancer un quiz varié de 5 questions\n` +
    `• \`${p}quiz 10\` — Choisir le nombre de questions (1 à 20)\n` +
    `• \`${p}quiz musique 5\` — Quiz sur un thème précis\n` +
    `• \`${p}quiz difficile 5\` — Choisir la difficulté (facile/normal/difficile)\n` +
    `• \`${p}quiz categories\` — Voir les 11 thèmes disponibles\n\n` +
    `*🧩 DEVINETTES*\n` +
    `• \`${p}devinette\` — Lancer 3 devinettes\n` +
    `• \`${p}devinette 5\` — Choisir le nombre (1 à 10)\n\n` +
    `*⚙️ CONTRÔLES EN PARTIE*\n` +
    `• \`${p}indice\` — Obtenir un indice\n` +
    `• \`${p}skip\` — Passer la manche actuelle\n` +
    `• \`${p}stop\` — Arrêter la partie en cours\n\n` +
    `*🏆 SCORES & CLASSEMENT*\n` +
    `• \`${p}top\` — Classement du groupe\n` +
    `• \`${p}top global\` — Classement général tous groupes\n` +
    `• \`${p}profil\` — Tes statistiques dans ce groupe\n\n` +
    `_Astuce : Pendant une manche, tape simplement ta réponse (ou A/B/C/D) sans préfixe !_`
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
  gameManager,
  sendMessage,
}) {
  const trimmed = (text || '').trim();
  if (!trimmed) return;

  const p = config.prefix;

  // 1. Si c'est une commande (commence par le préfixe)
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

      case 'quiz':
      case 'quizz':
        await gameManager.startQuiz(chatJid, groupName, args);
        return;

      case 'devinette':
      case 'devinettes':
      case 'enigme':
        await gameManager.startRiddle(chatJid, groupName, args);
        return;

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
            `🏆 Aucun score dans ce groupe pour le moment.\nLance une partie avec *${p}quiz* ou *${p}devinette* !`
          );
          return;
        }

        const mentions = [];
        const lines = rows.map((row, idx) => {
          mentions.push(row.player_jid);
          const medal = MEDALS[idx] || `${idx + 1}.`;
          return `${medal} ${mentionTag(row.player_jid)} — *${row.points} pts* (🎯 ${row.quiz_correct} | 🧩 ${row.riddle_correct})`;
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
            `📊 ${mentionTag(senderJid)}, tu n'as pas encore de points dans ce groupe. Participe à un *${p}quiz* ou une *${p}devinette* !`,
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

  // 2. Sinon, si une partie est active dans ce groupe, on teste si c'est la bonne réponse
  if (gameManager.hasActiveGame(chatJid)) {
    await gameManager.handleAnswerAttempt({
      groupJid: chatJid,
      playerJid: senderJid,
      playerName: senderName,
      text: trimmed,
    });
  }
}
