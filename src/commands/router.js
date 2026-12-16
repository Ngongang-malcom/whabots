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
    `╭──────────────────╮\n` +
    `   🎮 *${config.botName.toUpperCase()}*\n` +
    `╰──────────────────╯\n\n` +
    `🔥 *JEUX DE SOIRÉE (HOT)*\n` +
    `1️⃣ *Action ou Vérité 18+*  →  \`${p}voa\`\n` +
    `2️⃣ *Je n'ai jamais*  →  \`${p}jnj\`\n` +
    `3️⃣ *Qui est le plus…*  →  \`${p}qui\`\n` +
    `4️⃣ *Kiss / Marry / Kill*  →  \`${p}kmk\`\n` +
    `5️⃣ *Tu préfères ?*  →  \`${p}tp\`\n\n` +
    `🧠 *QUIZ, MOTS & DUELS*\n` +
    `6️⃣ *Quiz Culture G*  →  \`${p}quiz\`\n` +
    `7️⃣ *Devinettes*  →  \`${p}devinette\`\n` +
    `8️⃣ *Le Pendu*  →  \`${p}pendu\`\n` +
    `9️⃣ *Anagrammes*  →  \`${p}anagramme\`\n` +
    `🔟 *Calcul mental*  →  \`${p}calcul\`\n` +
    `1️⃣1️⃣ *Morpion 1v1 / IA*  →  \`${p}morpion\`\n\n` +
    `────────────────────\n` +
    `📌 *Commandes utiles*\n` +
    `• \`${p}regles <jeu>\` — Règles d'un jeu\n` +
    `• \`${p}quiz categories\` — 11 thèmes de quiz\n` +
    `• \`${p}top\` / \`${p}profil\` — Classement & stats\n` +
    `• \`${p}indice\` • \`${p}skip\` • \`${p}stop\`\n\n` +
    `💡 _Tape la commande ou le numéro (ex: \`${p}1\` ou \`${p}6\`) pour jouer !_`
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
    };
    const cmd = numShortcuts[rawCmd] || rawCmd.toLowerCase();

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
          jenaijamais: 'jenaijamais',
          jnj: 'jenaijamais',
          quiest: 'quiest',
          qui: 'quiest',
          kmk: 'kmk',
          tupreferes: 'tupreferes',
          tp: 'tupreferes',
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

      case 'moi':
      case 'rejoindre':
      case 'join': {
        await gameManager.joinTruthOrDare(chatJid, senderJid, senderName);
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
      mentionedJids,
    });
  }
}
