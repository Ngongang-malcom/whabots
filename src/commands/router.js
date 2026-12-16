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
    `╭────────────────────╮\n` +
    `   🎮 *${config.botName.toUpperCase()} — 12 JEUX*\n` +
    `╰────────────────────╯\n\n` +
    `🔥 *JEUX DE SOIRÉE & AMBIANCE (HOT)*\n\n` +
    `1️⃣ 🔥 *Action ou Vérité 18+* _(200 questions hot, min 2 joueurs)_\n` +
    `   • \`${p}voa\` (ou \`${p}1\`) — Ouvre les inscriptions (\`moi\` puis \`prêt\`)\n` +
    `   • En jeu : \`vérité\`, \`action\` ou \`hasard\` → puis \`suivant\`\n\n` +
    `2️⃣ 🍻 *Je n'ai jamais — Hot* _(40 phrases, min 2 joueurs)_\n` +
    `   • \`${p}jnj\` ou \`${p}jnj 10\` (ou \`${p}2\`) — Choisis le nb de manches (2-20)\n` +
    `   • En jeu : chacun vote \`oui\` 😈 ou \`non\` 😇\n\n` +
    `3️⃣ 👀 *Qui est le plus susceptible…* _(min 2 joueurs)_\n` +
    `   • \`${p}qui\` ou \`${p}qui 10\` (ou \`${p}3\`) — Choisis le nb de manches (2-15)\n` +
    `   • En jeu : vote par numéro (\`1\`, \`2\`…) ou \`@mention\`\n\n` +
    `4️⃣ 💋 *Kiss / Marry / Kill* _(entre membres du groupe, min 2 joueurs)_\n` +
    `   • \`${p}kmk\` (ou \`${p}4\`) — Tire 3 personnes : 💋 Embrasser, 💍 Marier, 💀 Éliminer\n\n` +
    `5️⃣ ⚖️ *Tu préfères ? — Hot & Dilemmes* _(ouvert à tout le groupe)_\n` +
    `   • \`${p}tp\` ou \`${p}tp 10\` (ou \`${p}5\`) — Vote \`A\` ou \`B\` pendant 35s\n\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🧠 *QUIZ, MOTS, MATHS & DUELS*\n\n` +
    `6️⃣ 🎯 *Quiz Culture Générale* _(milliers de questions, 11 thèmes)_\n` +
    `   • \`${p}quiz\` (ou \`${p}6\`) — 5 questions variées\n` +
    `   • \`${p}quiz 10\` — Choisir le nombre (1 à 20)\n` +
    `   • \`${p}quiz musique 5\` — Choisir un thème (\`${p}quiz categories\`)\n` +
    `   • \`${p}quiz difficile 5\` — Niveau : \`facile\`, \`normal\`, \`difficile\`\n\n` +
    `7️⃣ 🧩 *Devinettes* _(énigmes avec indices progressifs)_\n` +
    `   • \`${p}devinette\` ou \`${p}devinette 5\` (ou \`${p}7\`) — 1 à 10 manches\n\n` +
    `8️⃣ 🪢 *Le Pendu* _(mot mystère en équipe, 6 vies)_\n` +
    `   • \`${p}pendu\` (ou \`${p}8\`) — Propose une lettre ou le mot entier\n\n` +
    `9️⃣ 🔤 *Anagrammes Express* _(mots mélangés chrono 30s)_\n` +
    `   • \`${p}anagramme\` ou \`${p}anagramme 8\` (ou \`${p}9\`) — 1 à 15 manches\n\n` +
    `🔟 🧮 *Calcul Mental Express* _(course de maths 20s)_\n` +
    `   • \`${p}calcul\` ou \`${p}calcul 10\` (ou \`${p}10\`) — 1 à 15 manches\n` +
    `   • \`${p}calcul facile\` | \`${p}calcul difficile\` — Choisir le niveau\n\n` +
    `1️⃣1️⃣ ❌⭕ *Morpion (Tic-Tac-Toe)* _(grille 3×3, tape 1 à 9)_\n` +
    `   • \`${p}morpion @ami\` — Duel 1v1 contre un membre du groupe\n` +
    `   • \`${p}morpion\` (ou \`${p}11\`) — Mode solo contre l'IA du bot\n\n` +
    `1️⃣2️⃣ 🔴🟡 *Puissance 4* _(grille 6×7, aligne 4 jetons, tape 1 à 7)_\n` +
    `   • \`${p}p4 @ami\` (ou \`${p}puissance4 @ami\`) — Duel 1v1 contre un membre\n` +
    `   • \`${p}p4\` (ou \`${p}12\`) — Mode solo contre l'IA du bot\n\n` +
    `1️⃣2️⃣ 🔴🟡 *Puissance 4* _(grille 6×7, aligne 4 jetons, tape 1 à 7)_\n` +
    `   • \`${p}p4 @ami\` (ou \`${p}puissance4 @ami\`) — Duel 1v1 contre un membre\n` +
    `   • \`${p}p4\` (ou \`${p}12\`) — Mode solo contre l'IA du bot\n\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `⚙️ *COMMANDES UTILES & CLASSEMENTS*\n` +
    `• \`${p}regles <jeu>\` — Lire les règles détaillées (ex: \`${p}regles voa\`)\n` +
    `• \`moi\` — S'inscrire à un jeu de soirée • \`prêt\` / \`go\` — Démarrer\n` +
    `• \`${p}indice\` (joker 50/50) • \`${p}skip\` (passer) • \`${p}stop\` (arrêter)\n` +
    `• \`${p}top\` (groupe) • \`${p}top global\` • \`${p}profil\` (tes stats)`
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
      12: 'p4',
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
