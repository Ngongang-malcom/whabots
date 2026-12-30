import test from 'node:test';
import assert from 'node:assert/strict';
import { isAnswerMatch, normalizeText } from '../src/utils/normalize.js';
import { GameManager } from '../src/games/gameManager.js';
import {
  clearBlacklistCache,
  computePlayerLevel,
  disableGroupInCache,
  handleIncomingMessage,
  isGroupPaused,
  setRequireGroupOptIn,
} from '../src/commands/router.js';
import { yuriBrain } from '../src/ai/yuriBrain.js';
import { scoreRepository } from '../src/db/repository.js';
import { assignWerewolfRoles } from '../src/games/werewolfGame.js';
import { evaluateMotusGuess } from '../src/games/newGames.js';

// Isole les tests unitaires en mémoire (sans écrire dans la vraie base Supabase)
scoreRepository.useSupabase = false;
setRequireGroupOptIn(false);
process.env.DISABLE_REMOTE_TRIVIA = 'true';

test('normalizeText supprime les accents, la ponctuation et les majuscules', () => {
  assert.equal(normalizeText('Éléphant !'), 'elephant');
  assert.equal(normalizeText('  La   Lumière  '), 'la lumiere');
});

test('isAnswerMatch tolère les articles et les petites fautes de frappe', () => {
  assert.equal(isAnswerMatch('le sahara', ['Sahara']), true);
  assert.equal(isAnswerMatch('serviete', ['Serviette']), true);
  assert.equal(isAnswerMatch('banane', ['Serviette']), false);
});

test('Flux complet d’un quiz via GameManager et le routeur', async () => {
  const sent = [];
  const sendMessage = async (jid, text, mentions = []) => sent.push({ jid, text, mentions });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'quiz-test@g.us';
  const playerJid = '33600000001@s.whatsapp.net';

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Groupe Test',
    senderJid: playerJid,
    senderName: 'Alice',
    text: '!quiz 1',
    gameManager,
    sendMessage,
  });

  assert.equal(gameManager.hasActiveGame(groupJid), true);
  assert.equal(gameManager.sessions.get(groupJid).status, 'waiting_ready');
  assert.ok(sent.some((m) => m.text.includes('Règles') && m.text.includes('prêt')));

  // Le joueur confirme qu'il est prêt
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Groupe Test',
    senderJid: playerJid,
    senderName: 'Alice',
    text: 'prêt',
    gameManager,
    sendMessage,
  });

  assert.equal(gameManager.sessions.get(groupJid).status, 'active');
  const currentQ = gameManager.sessions.get(groupJid).items[0];
  const correctLetter = ['A', 'B', 'C', 'D'][currentQ.correctIndex];

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Groupe Test',
    senderJid: playerJid,
    senderName: 'Alice',
    text: correctLetter,
    gameManager,
    sendMessage,
  });

  assert.ok(sent.some((m) => m.text.includes('Bravo')));
  await gameManager.stopGame(groupJid);
});

test('Les choix A/B/C/D du quiz sont mélangés aléatoirement', async () => {
  const sendMessage = async () => {};
  const gameManager = new GameManager(sendMessage);
  const seenIndices = new Set();

  for (let i = 0; i < 6; i++) {
    const groupJid = `shuffle-${i}@g.us`;
    await gameManager.startQuiz(groupJid, 'Test', ['10']);
    for (const q of gameManager.sessions.get(groupJid).items) {
      seenIndices.add(q.correctIndex);
      assert.ok(q.correctIndex >= 0 && q.correctIndex < q.options.length);
    }
    await gameManager.stopGame(groupJid);
  }

  assert.ok(seenIndices.size >= 3);
});

test('Pendu : deviner le mot complet gagne la partie', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'pendu-test@g.us';
  const playerJid = '33600000002@s.whatsapp.net';

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: playerJid,
    senderName: 'Bob',
    text: '!pendu',
    gameManager,
    sendMessage,
  });

  const target = gameManager.sessions.get(groupJid).targetWord;
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: playerJid,
    senderName: 'Bob',
    text: 'go',
    gameManager,
    sendMessage,
  });

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: playerJid,
    senderName: 'Bob',
    text: target,
    gameManager,
    sendMessage,
  });

  assert.ok(sent.some((m) => m.text.includes('BRAVO')));
  assert.equal(gameManager.hasActiveGame(groupJid), false);
});

test('Anagramme & Calcul mental : réponses exactes créditent le joueur', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'speed-test@g.us';
  const playerJid = '33600000003@s.whatsapp.net';

  // Anagramme
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: playerJid,
    senderName: 'Chloe',
    text: '!anagramme 1',
    gameManager,
    sendMessage,
  });
  const word = gameManager.sessions.get(groupJid).items[0].word;
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: playerJid,
    senderName: 'Chloe',
    text: 'prêt',
    gameManager,
    sendMessage,
  });
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: playerJid,
    senderName: 'Chloe',
    text: word,
    gameManager,
    sendMessage,
  });
  assert.ok(sent.some((m) => m.text.includes('Bravo')));
  await gameManager.stopGame(groupJid);

  // Calcul mental
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: playerJid,
    senderName: 'Chloe',
    text: '!calcul 1 facile',
    gameManager,
    sendMessage,
  });
  const ans = gameManager.sessions.get(groupJid).items[0].answer;
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: playerJid,
    senderName: 'Chloe',
    text: 'go',
    gameManager,
    sendMessage,
  });
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: playerJid,
    senderName: 'Chloe',
    text: ans,
    gameManager,
    sendMessage,
  });
  assert.ok(sent.filter((m) => m.text.includes('Bravo')).length >= 2);
  await gameManager.stopGame(groupJid);
});

test('Action ou Vérité : impose au moins 2 joueurs inscrits avant de lancer', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'voa-test@g.us';
  const p1 = '33600000010@s.whatsapp.net';
  const p2 = '33600000020@s.whatsapp.net';

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: p1,
    senderName: 'P1',
    text: '!voa',
    gameManager,
    sendMessage,
  });

  // Tentative de démarrer avec 1 seul joueur -> doit refuser
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: p1,
    senderName: 'P1',
    text: 'prêt',
    gameManager,
    sendMessage,
  });
  assert.equal(gameManager.sessions.get(groupJid).status, 'waiting_ready');
  assert.ok(sent.some((m) => m.text.includes('au moins 2 joueurs')));

  // Le 2e joueur s'inscrit avec "moi"
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: p2,
    senderName: 'P2',
    text: 'moi',
    gameManager,
    sendMessage,
  });
  assert.equal(gameManager.sessions.get(groupJid).participants.length, 2);

  // Un joueur NON inscrit tente de démarrer avec "prêt" -> refusé !
  const intruder = '33600000099@s.whatsapp.net';
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: intruder,
    senderName: 'Intrus',
    text: 'prêt',
    gameManager,
    sendMessage,
  });
  assert.equal(gameManager.sessions.get(groupJid).status, 'waiting_ready');
  assert.ok(sent.at(-1).text.includes('pas inscrit'));

  // Sans déclaration de sexe (H/F), "prêt" est bloqué !
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'prêt', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid).status, 'waiting_ready');
  assert.ok(sent.at(-1).text.includes('indiquer son sexe'));

  // Les 2 joueurs déclarent leur sexe (H / F)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'H', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p2, senderName: 'P2', text: 'F', gameManager, sendMessage });

  // Maintenant "prêt" par un joueur inscrit lance la partie
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: p1,
    senderName: 'P1',
    text: 'prêt',
    gameManager,
    sendMessage,
  });
  const session = gameManager.sessions.get(groupJid);
  assert.equal(session.status, 'active');

  const activePlayer = session.participants[session.turnIndex];
  const otherPlayer = session.participants[(session.turnIndex + 1) % 2];
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: activePlayer.jid,
    senderName: activePlayer.name,
    text: 'vérité',
    gameManager,
    sendMessage,
  });
  assert.ok(sent.some((m) => m.text.includes('VÉRITÉ pour')));

  // Auto-validation interdite !
  const beforeSelf = sent.length;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: activePlayer.jid, senderName: activePlayer.name, text: 'valide', gameManager, sendMessage });
  assert.ok(sent.slice(beforeSelf).some((m) => m.text.includes("auto-valider")));
  assert.equal(session.turnNumber, 1);

  // Un AUTRE joueur valide -> passe au tour 2 sans attribuer de points
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: otherPlayer.jid, senderName: otherPlayer.name, text: 'valide', gameManager, sendMessage });
  assert.equal(session.turnNumber, 2);
  assert.equal(session.scores.size, 0);

  // Tour 2 (otherPlayer) : prend 'action' puis utilise Joker Renvoi 🔄 -> renvoie au joueur précédent (activePlayer)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: otherPlayer.jid, senderName: otherPlayer.name, text: 'action', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: otherPlayer.jid, senderName: otherPlayer.name, text: 'joker renvoi', gameManager, sendMessage });
  assert.equal(session.currentTarget.jid, activePlayer.jid);
  assert.equal(session.usedJokers.get(otherPlayer.jid), 1);

  // otherPlayer valide le défi fait par activePlayer -> passage au tour 3
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: otherPlayer.jid, senderName: otherPlayer.name, text: 'valide', gameManager, sendMessage });
  assert.equal(session.turnNumber, 3);

  // Retour au 1er joueur (qui avait choisi 'vérité' au tour 1) -> doit refuser 'vérité'
  const beforeBlock = sent.length;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: activePlayer.jid, senderName: activePlayer.name, text: 'vérité', gameManager, sendMessage });
  assert.ok(sent.slice(beforeBlock).some((m) => m.text.includes('deux fois de suite')));
  assert.equal(session.awaitingChoice, true);

  // Il prend 'action' puis utilise son Joker Bouclier 🛡️ -> esquive et passe au tour 4
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: activePlayer.jid, senderName: activePlayer.name, text: 'action', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: activePlayer.jid, senderName: activePlayer.name, text: 'joker bouclier', gameManager, sendMessage });
  assert.equal(session.turnNumber, 4);
  assert.equal(session.usedJokers.get(activePlayer.jid), 1);

  // Retour au 2e joueur -> peut reprendre 'action' et ne peut PAS réutiliser de joker (déjà utilisé)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: otherPlayer.jid, senderName: otherPlayer.name, text: 'action', gameManager, sendMessage });
  const before2ndJoker = sent.length;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: otherPlayer.jid, senderName: otherPlayer.name, text: 'joker bouclier', gameManager, sendMessage });
  assert.ok(sent.slice(before2ndJoker).some((m) => m.text.includes('déjà utilisé')));

  // activePlayer valide -> tour 5
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: activePlayer.jid, senderName: activePlayer.name, text: 'valide', gameManager, sendMessage });

  // Vérifie que le mode "hasard" alterne bien entre Vérité et Action
  let hasardVerite = 0;
  let hasardAction = 0;
  for (let i = 0; i < 4; i++) {
    const p = session.participants[session.turnIndex];
    const validator = session.participants[(session.turnIndex + 1) % 2];
    const before = sent.length;
    await handleIncomingMessage({
      chatJid: groupJid,
      groupName: 'Test',
      senderJid: p.jid,
      senderName: p.name,
      text: 'hasard',
      gameManager,
      sendMessage,
    });
    const lastMsg = sent.slice(before).map((m) => m.text).join('\n');
    if (lastMsg.includes('VÉRITÉ pour')) hasardVerite += 1;
    if (lastMsg.includes('ACTION pour')) hasardAction += 1;

    await handleIncomingMessage({
      chatJid: groupJid,
      groupName: 'Test',
      senderJid: validator.jid,
      senderName: validator.name,
      text: 'valide',
      gameManager,
      sendMessage,
    });
  }
  assert.ok(hasardVerite >= 1 && hasardAction >= 2);

  await gameManager.stopGame(groupJid);
});

test('Morpion 1v1 fonctionne après confirmation prêt', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'ttt-test@g.us';
  const p1 = '33600000010@s.whatsapp.net';
  const p2 = '33600000020@s.whatsapp.net';

  // Morpion 1v1 : P1 gagne avec 1, 2, 3
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: p1,
    senderName: 'P1',
    text: '!morpion @P2',
    mentionedJids: [p2],
    gameManager,
    sendMessage,
  });

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: p1,
    senderName: 'P1',
    text: 'prêt',
    gameManager,
    sendMessage,
  });

  const moves = [
    [p1, '1'],
    [p2, '4'],
    [p1, '2'],
    [p2, '5'],
    [p1, '3'],
  ];
  for (const [player, cell] of moves) {
    await handleIncomingMessage({
      chatJid: groupJid,
      groupName: 'Test',
      senderJid: player,
      senderName: player === p1 ? 'P1' : 'P2',
      text: cell,
      gameManager,
      sendMessage,
    });
  }

  assert.ok(sent.some((m) => m.text.includes('VICTOIRE')));
  assert.equal(gameManager.hasActiveGame(groupJid), false);
});

test('Nouveaux jeux d’ambiance : Je n’ai jamais, Qui est, KMK et Tu préfères', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'party-test@g.us';
  const p1 = '33600000011@s.whatsapp.net';
  const p2 = '33600000022@s.whatsapp.net';

  // 1. Je n'ai jamais (lobby min 2 joueurs -> votes oui/non)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: '!jnj 2', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'H', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p2, senderName: 'P2', text: 'moi F', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'prêt', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'oui', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p2, senderName: 'P2', text: 'non', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('Déjà fait')));
  await gameManager.stopGame(groupJid);

  // 2. Qui est le plus susceptible
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: '!quiest 2', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p2, senderName: 'P2', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'go', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: '1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p2, senderName: 'P2', text: '1', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('Verdict du groupe')));
  await gameManager.stopGame(groupJid);

  // 3. Kiss / Marry / Kill
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: '!kmk', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p2, senderName: 'P2', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'prêt', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('KMK — Tour 1')));
  await gameManager.stopGame(groupJid);

  // 4. Tu préfères
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: '!tp 2', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'prêt', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'A', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p2, senderName: 'P2', text: 'B', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: '!skip', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('Résultats du vote')));
  await gameManager.stopGame(groupJid);
});

test('Puissance 4 1v1 fonctionne après confirmation prêt (alignement de 4)', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'c4-test@g.us';
  const p1 = '33600000031@s.whatsapp.net';
  const p2 = '33600000032@s.whatsapp.net';

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: p1,
    senderName: 'P1',
    text: '!p4 @P2',
    mentionedJids: [p2],
    gameManager,
    sendMessage,
  });

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: p1,
    senderName: 'P1',
    text: 'prêt',
    gameManager,
    sendMessage,
  });

  // P1 empile 4 jetons en colonne 1 pendant que P2 joue en colonne 2
  const moves = [
    [p1, '1'],
    [p2, '2'],
    [p1, '1'],
    [p2, '2'],
    [p1, '1'],
    [p2, '2'],
    [p1, '1'],
  ];
  for (const [player, col] of moves) {
    await handleIncomingMessage({
      chatJid: groupJid,
      groupName: 'Test',
      senderJid: player,
      senderName: player === p1 ? 'P1' : 'P2',
      text: col,
      gameManager,
      sendMessage,
    });
  }

  assert.ok(sent.some((m) => m.text.includes('PUISSANCE 4 ! VICTOIRE')));
  assert.equal(gameManager.hasActiveGame(groupJid), false);
});

test('Réactions ❌ sur mauvaise réponse et ✅ sur bonne réponse (Quiz & Calcul)', async () => {
  const reactions = [];
  const sendMessage = async () => {};
  const reactMessage = async (jid, key, emoji) => reactions.push({ jid, key, emoji });
  const gameManager = new GameManager(sendMessage, reactMessage);
  const groupJid = 'react-test@g.us';
  const playerJid = '33600000099@s.whatsapp.net';

  // Quiz : mauvaise lettre -> ❌, le même joueur est bloqué (🚫) s'il retente, un 2e joueur gagne (✅)
  const player2Jid = '33600000098@s.whatsapp.net';
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: playerJid, senderName: 'P1', text: '!quiz 1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: playerJid, senderName: 'P1', text: 'prêt', gameManager, sendMessage });

  const q = gameManager.sessions.get(groupJid).items[0];
  const letters = ['A', 'B', 'C', 'D'];
  const wrongLetter = letters[(q.correctIndex + 1) % 4];
  const rightLetter = letters[q.correctIndex];

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: playerJid, senderName: 'P1', text: wrongLetter, messageKey: { id: 'msg-wrong' }, gameManager, sendMessage });
  assert.deepEqual(reactions.at(-1), { jid: groupJid, key: { id: 'msg-wrong' }, emoji: '❌' });

  // P1 tente maintenant la bonne réponse sur la MÊME question -> bloqué (🚫) !
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: playerJid, senderName: 'P1', text: rightLetter, messageKey: { id: 'msg-blocked' }, gameManager, sendMessage });
  assert.deepEqual(reactions.at(-1), { jid: groupJid, key: { id: 'msg-blocked' }, emoji: '🚫' });
  assert.equal(gameManager.sessions.get(groupJid).roundActive, true);

  // P2 donne la bonne réponse -> ✅ et manche gagnée
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: player2Jid, senderName: 'P2', text: rightLetter, messageKey: { id: 'msg-right' }, gameManager, sendMessage });
  assert.deepEqual(reactions.at(-1), { jid: groupJid, key: { id: 'msg-right' }, emoji: '✅' });
  assert.equal(gameManager.sessions.get(groupJid).roundActive, false);

  await gameManager.stopGame(groupJid);

  // Calcul mental : mauvais nombre -> ❌, bon nombre -> ✅
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: playerJid, senderName: 'P1', text: '!calcul 1 facile', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: playerJid, senderName: 'P1', text: 'go', gameManager, sendMessage });

  const ans = Number(gameManager.sessions.get(groupJid).items[0].answer);
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: playerJid, senderName: 'P1', text: String(ans + 1), messageKey: { id: 'calc-wrong' }, gameManager, sendMessage });
  assert.deepEqual(reactions.at(-1), { jid: groupJid, key: { id: 'calc-wrong' }, emoji: '❌' });

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: playerJid, senderName: 'P1', text: String(ans), messageKey: { id: 'calc-right' }, gameManager, sendMessage });
  assert.deepEqual(reactions.at(-1), { jid: groupJid, key: { id: 'calc-right' }, emoji: '✅' });

  await gameManager.stopGame(groupJid);
});

test('Commandes créateur : bloquées pour les autres, autorisées pour 237693048678', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'owner-test@g.us';
  const ownerJid = '237693048678@s.whatsapp.net';
  const randomJid = '237699999999@s.whatsapp.net';

  // Un joueur lambda tente !admin -> bloqué avec mention du créateur Malcolm Yoann
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: randomJid, senderName: 'Autre', text: '!admin', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('Malcolm Yoann'));

  // Le créateur (693048678) fait !admin -> accès autorisé
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: ownerJid, senderName: 'Malcom', text: '!admin', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('PANNEAU CRÉATEUR'));

  // Le créateur désactive le bot dans le groupe -> ignore les autres joueurs
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: ownerJid, senderName: 'Malcom', text: '!desactiver', gameManager, sendMessage });
  const countBefore = sent.length;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: randomJid, senderName: 'Autre', text: '!aide', gameManager, sendMessage });
  assert.equal(sent.length, countBefore);

  // Le créateur réactive le bot
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: ownerJid, senderName: 'Malcom', text: '!activer', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('de nouveau active'));

  // Taper "aide" sans préfixe envoie les 4 messages par catégorie, et "aide hot" n'envoie que la catégorie Hot
  const beforeHelpCount = sent.length;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: randomJid, senderName: 'Autre', text: 'aide', gameManager, sendMessage });
  assert.equal(sent.length - beforeHelpCount, 4);
  assert.ok(sent.at(-1).text.includes('41 JEUX'));

  const beforeFilterCount = sent.length;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: randomJid, senderName: 'Autre', text: 'aide hot', gameManager, sendMessage });
  assert.equal(sent.length - beforeFilterCount, 1);
  assert.ok(sent.at(-1).text.includes('JEUX HOT & SOIRÉE 18+'));
});

test('Avantages VIP Top 3 Groupe & Global (Seconde Chance Quiz, !montitre, 3 Jokers, Immunité #1 Global)', async () => {
  scoreRepository.memoryScores.clear();
  scoreRepository.memoryPlayers.clear();

  const sent = [];
  const reactions = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const reactMessage = async (jid, key, emoji) => reactions.push({ jid, key, emoji });
  const gameManager = new GameManager(sendMessage, reactMessage);
  const groupJid = 'vip-test@g.us';
  const kingJid = '237611111111@s.whatsapp.net';
  const rookieJid = '237622222222@s.whatsapp.net';

  // Donne 50 pts à kingJid (#1), 30 pts à viceJid (#2), 10 pts à thirdJid (#3)
  const viceJid = '237633333333@s.whatsapp.net';
  const thirdJid = '237644444444@s.whatsapp.net';
  await scoreRepository.adjustPlayerPoints({ groupJid, groupName: 'VIP Group', playerJid: kingJid, playerName: 'King', delta: 50 });
  await scoreRepository.adjustPlayerPoints({ groupJid, groupName: 'VIP Group', playerJid: viceJid, playerName: 'Vice', delta: 30 });
  await scoreRepository.adjustPlayerPoints({ groupJid, groupName: 'VIP Group', playerJid: thirdJid, playerName: 'Third', delta: 10 });

  const kingVip = await scoreRepository.getPlayerVipStatus(groupJid, kingJid);
  const viceVip = await scoreRepository.getPlayerVipStatus(groupJid, viceJid);
  const thirdVip = await scoreRepository.getPlayerVipStatus(groupJid, thirdJid);

  // Vérifie que #1, #2 et #3 ont des avantages bien différenciés
  assert.equal(kingVip.maxJokers, 3);
  assert.equal(kingVip.maxQuizSecondChances, 2);
  assert.equal(kingVip.hasHintProtection, true);

  assert.equal(viceVip.maxJokers, 1);
  assert.equal(viceVip.maxQuizSecondChances, 1);
  assert.equal(viceVip.hasHintProtection, true);

  assert.equal(thirdVip.maxJokers, 1);
  assert.equal(thirdVip.maxQuizSecondChances, 0);
  assert.equal(thirdVip.hasHintProtection, false);

  // !montitre refusé pour rookieJid (hors Top 3), accepté pour kingJid
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: rookieJid, senderName: 'Rookie', text: '!montitre Boss', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('Diamant 1') && sent.at(-1).text.includes('Top 3'));

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: kingJid, senderName: 'King', text: '!montitre Légende 237', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('Légende 237'));

  // Seconde Chance au Quiz pour Top 3 Groupe : 1re mauvaise réponse -> 🛡️ (pas bloqué), puis bonne réponse -> ✅
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: kingJid, senderName: 'King', text: '!quiz 1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: kingJid, senderName: 'King', text: 'prêt', gameManager, sendMessage });
  const q = gameManager.sessions.get(groupJid).items[0];
  const letters = ['A', 'B', 'C', 'D'];
  const wrongLetter = letters[(q.correctIndex + 1) % 4];
  const rightLetter = letters[q.correctIndex];

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: kingJid, senderName: 'King', text: wrongLetter, messageKey: { id: 'vip-w1' }, gameManager, sendMessage });
  assert.equal(reactions.at(-1).emoji, '🛡️');
  assert.equal(gameManager.sessions.get(groupJid).eliminatedThisRound.has(kingJid), false);

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: kingJid, senderName: 'King', text: rightLetter, messageKey: { id: 'vip-r1' }, gameManager, sendMessage });
  assert.equal(reactions.at(-1).emoji, '✅');
  assert.ok(sent.at(-1).text.includes('Légende 237'));
  await gameManager.stopGame(groupJid);

  // Immunité du #1 Global contre joker cible dans Action ou Vérité
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: rookieJid, senderName: 'Rookie', text: '!voa', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: rookieJid, senderName: 'Rookie', text: 'H', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: kingJid, senderName: 'King', text: 'moi F', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: rookieJid, senderName: 'Rookie', text: 'prêt', gameManager, sendMessage });
  const voaSession = gameManager.sessions.get(groupJid);
  // Force le tour sur rookieJid pour tester joker cible @kingJid
  voaSession.turnIndex = voaSession.participants.findIndex((p) => p.jid === rookieJid);
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: rookieJid, senderName: 'Rookie', text: 'action', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'VIP Group', senderJid: rookieJid, senderName: 'Rookie', text: 'joker cible @King', mentionedJids: [kingJid], messageKey: { id: 'imm-1' }, gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('IMMUNITÉ DU #1 GLOBAL'));
  assert.equal(voaSession.currentTarget.jid, rookieJid);
  await gameManager.stopGame(groupJid);
});

test('Liste noire admin : !ban bloque un joueur des jeux, !banlist l’affiche, !unban le rétablit', async () => {
  clearBlacklistCache();
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'blacklist-test@g.us';
  const ownerJid = '237693048678@s.whatsapp.net';
  const trollJid = '237699999999@s.whatsapp.net';

  // 1. Un non-admin ne peut pas bannir
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: trollJid,
    senderName: 'Troll',
    text: '!ban @owner',
    mentionedJids: [ownerJid],
    gameManager,
    sendMessage,
  });
  assert.ok(sent.at(-1).text.includes('réservée exclusivement'));

  // 2. Le créateur bannit Troll avec une raison
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: ownerJid,
    senderName: 'Malcolm Yoann',
    text: '!ban @Troll triche répétée',
    mentionedJids: [trollJid],
    gameManager,
    sendMessage,
  });
  assert.ok(sent.at(-1).text.includes('liste noire'));
  assert.ok(sent.at(-1).text.includes('triche répétée'));

  // 3. !banlist affiche Troll
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: ownerJid,
    senderName: 'Malcolm Yoann',
    text: '!banlist',
    gameManager,
    sendMessage,
  });
  assert.ok(sent.at(-1).text.includes('LISTE NOIRE'));
  assert.ok(sent.at(-1).text.includes('237699999999'));

  // 4. Troll ne peut plus lancer !quiz
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: trollJid,
    senderName: 'Troll',
    text: '!quiz 1',
    gameManager,
    sendMessage,
  });
  assert.equal(gameManager.hasActiveGame(groupJid), false);
  assert.ok(sent.at(-1).text.includes('liste noire'));

  // 5. Troll ne peut pas rejoindre une partie !voa avec "moi"
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: ownerJid,
    senderName: 'Malcolm Yoann',
    text: '!voa',
    gameManager,
    sendMessage,
  });
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: trollJid,
    senderName: 'Troll',
    text: 'moi',
    gameManager,
    sendMessage,
  });
  assert.equal(gameManager.sessions.get(groupJid).participants.length, 1);
  await gameManager.stopGame(groupJid);

  // 6. Le créateur débanne Troll -> il peut de nouveau lancer un jeu
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: ownerJid,
    senderName: 'Malcolm Yoann',
    text: '!unban @Troll',
    mentionedJids: [trollJid],
    gameManager,
    sendMessage,
  });
  assert.ok(sent.at(-1).text.includes('retiré(e)'));

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: trollJid,
    senderName: 'Troll',
    text: '!quiz 1',
    gameManager,
    sendMessage,
  });
  assert.equal(gameManager.hasActiveGame(groupJid), true);
  await gameManager.stopGame(groupJid);
  clearBlacklistCache();
});

test('Commande !partie indique s’il y a une partie en cours et son statut détaillé', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'status-test@g.us';
  const p1 = '237611111111@s.whatsapp.net';
  const p2 = '237622222222@s.whatsapp.net';

  // 1. Aucune partie en cours
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: '!partie', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('Aucune partie en cours'));

  // 2. Partie VoA en attente d'inscriptions
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: '!voa', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'H', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p2, senderName: 'P2', text: 'moi F', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: '!partie', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('Action ou Vérité'));
  assert.ok(sent.at(-1).text.includes('En attente de démarrage'));
  assert.ok(sent.at(-1).text.includes('Inscrits (2)'));

  // 3. Partie VoA démarrée
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p1, senderName: 'P1', text: 'prêt', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test', senderJid: p2, senderName: 'P2', text: '!etat', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('En cours'));
  assert.ok(sent.at(-1).text.includes('Tour : *#1*'));
  await gameManager.stopGame(groupJid);
});

test('Relations & avis tranchés de Yuri : parse [MEM:...] et répond à !avis', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'rel-test@g.us';
  const p1 = '237633333333@s.whatsapp.net';

  // Simule une réponse IA avec balise [MEM:...]
  const cleaned = yuriBrain.parseAndApplyMemoryTag(
    'Haha tu te crois malin hein ! [MEM:+2|taquin|Toujours drôle mais trop grande gueule au quiz]',
    p1,
    'Junior'
  );
  assert.equal(cleaned, 'Haha tu te crois malin hein !');

  const rel = yuriBrain.getRelationship(p1);
  assert.ok(rel);
  assert.equal(rel.affinity, 2);
  assert.equal(rel.vibe, 'taquin');
  assert.ok(rel.opinion.includes('grande gueule'));

  // !avis affiche la relation et l'avis tranché
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test',
    senderJid: p1,
    senderName: 'Junior',
    text: '!avis',
    gameManager,
    sendMessage,
  });
  assert.ok(sent.at(-1).text.includes('+2/10'));
  assert.ok(sent.at(-1).text.includes('grande gueule'));
});

test('Quiz multi-joueurs : verrou synchrone, seul le 1er joueur gagne et reçoit ✅ et les points', async () => {
  const sent = [];
  const reactions = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const reactMessage = async (jid, key, emoji) => {
    // Simule une latence réseau sur la réaction pour tester la race condition
    await new Promise((r) => setTimeout(r, 15));
    reactions.push({ jid, key, emoji });
  };
  const gameManager = new GameManager(sendMessage, reactMessage);
  const groupJid = 'quiz-race@g.us';
  const p1 = '237610000001@s.whatsapp.net';
  const p2 = '237610000002@s.whatsapp.net';
  const p3 = '237610000003@s.whatsapp.net';

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Race', senderJid: p1, senderName: 'Premier', text: '!quiz 1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Race', senderJid: p1, senderName: 'Premier', text: 'prêt', gameManager, sendMessage });

  const session = gameManager.sessions.get(groupJid);
  const correctLetter = ['A', 'B', 'C', 'D'][session.items[0].correctIndex];

  // 3 joueurs répondent juste EN MÊME TEMPS (concurrence)
  await Promise.all([
    handleIncomingMessage({ chatJid: groupJid, groupName: 'Race', senderJid: p1, senderName: 'Premier', text: correctLetter, messageKey: { id: 'm1' }, gameManager, sendMessage }),
    handleIncomingMessage({ chatJid: groupJid, groupName: 'Race', senderJid: p2, senderName: 'Deuxieme', text: correctLetter, messageKey: { id: 'm2' }, gameManager, sendMessage }),
    handleIncomingMessage({ chatJid: groupJid, groupName: 'Race', senderJid: p3, senderName: 'Troisieme', text: correctLetter, messageKey: { id: 'm3' }, gameManager, sendMessage }),
  ]);

  const greenChecks = reactions.filter((r) => r.emoji === '✅');
  assert.equal(greenChecks.length, 1);
  assert.equal(greenChecks[0].key.id, 'm1');

  const bravoMsgs = sent.filter((m) => m.text.includes('Bravo'));
  assert.equal(bravoMsgs.length, 1);
  assert.ok(bravoMsgs[0].text.includes('237610000001'));
  assert.equal(session.scores.get(p1)?.points > 0, true);
  assert.equal(session.scores.has(p2), false);
  assert.equal(session.scores.has(p3), false);

  await gameManager.stopGame(groupJid);
});

test('Loup-Garou (!lg) : min 4 joueurs, rôles en MP, nuit (Loup/Voyante/Sorcière), vote de jour et victoire Village', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'lg-test@g.us';
  const players = [
    { jid: '1001@lid', alt: '237610000011@s.whatsapp.net', name: 'Alice' },
    { jid: '1002@lid', alt: '237610000012@s.whatsapp.net', name: 'Bob' },
    { jid: '1003@lid', alt: '237610000013@s.whatsapp.net', name: 'Clara' },
    { jid: '1004@lid', alt: '237610000014@s.whatsapp.net', name: 'David' },
  ];

  // 1. Inscriptions : !lg + 3 joueurs -> refusé si < 4 joueurs
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Village', senderJid: players[0].jid, senderAltJid: players[0].alt, senderName: players[0].name, text: '!lg', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Village', senderJid: players[1].jid, senderAltJid: players[1].alt, senderName: players[1].name, text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Village', senderJid: players[2].jid, senderAltJid: players[2].alt, senderName: players[2].name, text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Village', senderJid: players[0].jid, senderAltJid: players[0].alt, senderName: players[0].name, text: 'prêt', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid).status, 'waiting_ready');
  assert.ok(sent.at(-1).text.includes('au moins 4 joueurs'));

  // 2. 4e joueur rejoint -> démarrage
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Village', senderJid: players[3].jid, senderAltJid: players[3].alt, senderName: players[3].name, text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Village', senderJid: players[0].jid, senderAltJid: players[0].alt, senderName: players[0].name, text: 'prêt', gameManager, sendMessage });

  const session = gameManager.sessions.get(groupJid);
  assert.equal(session.status, 'active');
  assert.equal(session.phase, 'night');
  assert.equal(session.players.length, 4);

  const wolf = session.players.find((p) => p.role === 'loup');
  const seer = session.players.find((p) => p.role === 'voyante');
  const witch = session.players.find((p) => p.role === 'sorciere');
  assert.ok(wolf && seer && witch);

  // 3. Nuit en MP : Loup cible 1, Voyante espionne 1 -> passe automatiquement en phase Sorcière
  await handleIncomingMessage({ chatJid: wolf.dmJid, groupName: 'DM', senderJid: wolf.dmJid, senderName: wolf.name, text: '1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: seer.dmJid, groupName: 'DM', senderJid: seer.dmJid, senderName: seer.name, text: '1', gameManager, sendMessage });
  assert.equal(session.phase, 'witch');

  // 4. Sorcière sauve la victime en MP -> personne ne meurt, on passe au vote du village !
  await handleIncomingMessage({ chatJid: witch.dmJid, groupName: 'DM', senderJid: witch.dmJid, senderName: witch.name, text: 'sauver', gameManager, sendMessage });
  assert.equal(session.phase, 'day_vote');
  assert.ok(sent.some((m) => m.text.includes('Miracle')));

  // 5. Tous les survivants votent contre le Loup dans le groupe -> Victoire du Village !
  const wolfIdx = session.dayVoteTargets.findIndex((p) => p.jid === wolf.jid) + 1;
  for (const p of session.players) {
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Village', senderJid: p.jid, senderName: p.name, text: String(wolfIdx), gameManager, sendMessage });
  }

  assert.equal(gameManager.hasActiveGame(groupJid), false);
  assert.ok(sent.some((m) => m.text.includes('VICTOIRE DU VILLAGE')));
});

test('L’Infiltré (!infiltre) : min 3 joueurs, mots en MP, indices (interdit le mot secret), vote et victoire Civils', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'infiltre-test@g.us';
  const players = [
    { jid: '2001@lid', alt: '237620000001@s.whatsapp.net', name: 'Amina' },
    { jid: '2002@lid', alt: '237620000002@s.whatsapp.net', name: 'Brice' },
    { jid: '2003@lid', alt: '237620000003@s.whatsapp.net', name: 'Cedric' },
  ];

  // 1. Inscriptions (< 3 joueurs -> bloqué)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'SpyGroup', senderJid: players[0].jid, senderAltJid: players[0].alt, senderName: players[0].name, text: '!infiltre', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'SpyGroup', senderJid: players[1].jid, senderAltJid: players[1].alt, senderName: players[1].name, text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'SpyGroup', senderJid: players[0].jid, senderAltJid: players[0].alt, senderName: players[0].name, text: 'prêt', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid).status, 'waiting_ready');

  // 2. 3e joueur rejoint -> démarrage
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'SpyGroup', senderJid: players[2].jid, senderAltJid: players[2].alt, senderName: players[2].name, text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'SpyGroup', senderJid: players[0].jid, senderAltJid: players[0].alt, senderName: players[0].name, text: 'prêt', gameManager, sendMessage });

  const session = gameManager.sessions.get(groupJid);
  assert.equal(session.status, 'active');
  assert.equal(session.phase, 'clues');
  assert.equal(session.players.length, 3);
  assert.equal(session.players.filter((p) => p.isInfiltre).length, 1);

  // 3. Le 1er joueur essaie de dire le mot secret -> refusé ! Puis donne un vrai indice
  const firstSpeaker = session.clueOrder[0];
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'SpyGroup', senderJid: firstSpeaker.jid, senderName: firstSpeaker.name, text: session.civilWord, gameManager, sendMessage });
  assert.equal(session.clueIndex, 0);

  for (const sp of session.clueOrder) {
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'SpyGroup', senderJid: sp.jid, senderName: sp.name, text: 'indice stylé', gameManager, sendMessage });
  }
  assert.equal(session.phase, 'vote');
  assert.ok(sent.some((m) => m.text.includes('RÉCAPITULATIF DES INDICES')));

  // 4. Vote contre l'Infiltré -> Victoire des Civils !
  const spy = session.players.find((p) => p.isInfiltre);
  const spyIdx = session.voteTargets.findIndex((p) => p.jid === spy.jid) + 1;
  for (const p of session.players) {
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'SpyGroup', senderJid: p.jid, senderName: p.name, text: String(spyIdx), gameManager, sendMessage });
  }

  assert.equal(gameManager.hasActiveGame(groupJid), false);
  assert.ok(sent.some((m) => m.text.includes('VICTOIRE DES CIVILS')));
});

test('5 nouveaux jeux 18+ : Confessions, Bouteille, Compatibilité, Green/Red Flag et Chrono Hot', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'spicy-test@g.us';
  const p1 = { jid: '3001@lid', alt: '237630000001@s.whatsapp.net', name: 'Eva' };
  const p2 = { jid: '3002@lid', alt: '237630000002@s.whatsapp.net', name: 'Franck' };
  const p3 = { jid: '3003@lid', alt: '237630000003@s.whatsapp.net', name: 'Grace' };

  // 1. Confessions Anonymes (!confession)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderAltJid: p1.alt, senderName: p1.name, text: '!confession', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderAltJid: p1.alt, senderName: p1.name, text: 'F', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p2.jid, senderAltJid: p2.alt, senderName: p2.name, text: 'moi H', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p3.jid, senderAltJid: p3.alt, senderName: p3.name, text: 'moi F', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderAltJid: p1.alt, senderName: p1.name, text: 'prêt', gameManager, sendMessage });
  for (const p of [p1, p2, p3]) {
    await handleIncomingMessage({
      chatJid: p.alt,
      groupName: 'DM',
      senderJid: p.alt,
      senderName: p.name,
      text: p === p2 ? 'passe' : `Mon secret chaud de ${p.name}`,
      gameManager,
      sendMessage,
    });
  }
  assert.ok(sent.some((m) => m.text.includes('CONFESSION ANONYME 1/2')));
  assert.ok(sent.some((m) => m.text.includes('sans ton nom') && m.text.includes('bonne déduction')));
  assert.ok(sent.some((m) => m.text.includes('tu passes') && m.text.includes('aucun gage')));
  assert.equal(gameManager.sessions.get(groupJid).confessions.has(p2.jid), false);
  await gameManager.stopGame(groupJid);

  // 2. La Bouteille Hot (!bouteille)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderName: p1.name, text: '!bouteille', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p2.jid, senderName: p2.name, text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderName: p1.name, text: 'prêt', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('LA BOUTEILLE TOURNE')));
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p2.jid, senderName: p2.name, text: 'suivant', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('Tour #2')));
  await gameManager.stopGame(groupJid);

  // 3. Compatibilité au Lit (!compatibilite @ami) — exige 1 Homme + 1 Femme (p1=F, p2=H)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderAltJid: p1.alt, senderName: p1.name, text: '!compatibilite @Grace', mentionedJids: [p3.jid], gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderAltJid: p1.alt, senderName: p1.name, text: 'prêt', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid).status, 'waiting_ready');
  assert.ok(sent.at(-1).text.includes('Homme (♂️) et Femme (♀️)'));
  await gameManager.stopGame(groupJid);

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderAltJid: p1.alt, senderName: p1.name, text: '!compatibilite @Franck', mentionedJids: [p2.jid], gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderAltJid: p1.alt, senderName: p1.name, text: 'prêt', gameManager, sendMessage });
  for (let i = 0; i < 5; i++) {
    await handleIncomingMessage({ chatJid: p1.alt, groupName: 'DM', senderJid: p1.alt, senderName: p1.name, text: 'A', gameManager, sendMessage });
    await handleIncomingMessage({ chatJid: p2.jid, groupName: 'DM', senderJid: p2.jid, senderName: p2.name, text: 'A', gameManager, sendMessage });
  }
  assert.ok(sent.some((m) => m.text.includes('VERDICT COMPATIBILITÉ') && m.text.includes('100%')));
  assert.equal(gameManager.hasActiveGame(groupJid), false);

  // 3b. Compatibilité multi-joueurs : 1 Homme (p2) × 2 Femmes (p1, p3) -> 2 combinaisons + Podium !
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderAltJid: p1.alt, senderName: p1.name, text: '!compat', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p2.jid, senderAltJid: p2.alt, senderName: p2.name, text: 'moi H', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p3.jid, senderAltJid: p3.alt, senderName: p3.name, text: 'moi F', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderAltJid: p1.alt, senderName: p1.name, text: 'prêt', gameManager, sendMessage });
  for (let i = 0; i < 5; i++) {
    await handleIncomingMessage({ chatJid: p1.alt, groupName: 'DM', senderJid: p1.alt, senderName: p1.name, text: 'A', gameManager, sendMessage });
    await handleIncomingMessage({ chatJid: p2.alt, groupName: 'DM', senderJid: p2.alt, senderName: p2.name, text: 'A', gameManager, sendMessage });
    await handleIncomingMessage({ chatJid: p3.alt, groupName: 'DM', senderJid: p3.alt, senderName: p3.name, text: 'B', gameManager, sendMessage });
  }
  assert.ok(sent.some((m) => m.text.includes('TOUTES LES COMBINAISONS (2 manches)') && m.text.includes('PODIUM DES COUPLES')));
  assert.equal(gameManager.hasActiveGame(groupJid), false);

  // 4. Green Flag / Red Flag (!flag)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderName: p1.name, text: '!flag 3', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderName: p1.name, text: 'prêt', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('GREEN FLAG ou RED FLAG')));
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderName: p1.name, text: 'green', gameManager, sendMessage });
  await gameManager.stopGame(groupJid);

  // 5. Chrono Express Hot (!chrono)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderName: p1.name, text: '!chrono', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p2.jid, senderName: p2.name, text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hot', senderJid: p1.jid, senderName: p1.name, text: 'prêt', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('CHRONO HOT')));
  await gameManager.stopGame(groupJid);
});

test('Saisons & Trophées, Réglages par groupe (!config), Tournoi élimination & Profil complet', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'mega-test@g.us';
  const ownerJid = '237693048678@s.whatsapp.net';
  const p1 = '237640000001@s.whatsapp.net';
  const p2 = '237640000002@s.whatsapp.net';
  const p3 = '237640000003@s.whatsapp.net';
  const p4 = '237640000004@s.whatsapp.net';

  // 1. Réglages par groupe (!config) : bloquer un jeu + changer niveau & durée
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: ownerJid, senderName: 'Malcolm', text: '!config jeu off voa', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('désactivé'));
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: p1, senderName: 'P1', text: '!voa', gameManager, sendMessage });
  assert.equal(gameManager.hasActiveGame(groupJid), false);
  assert.ok(sent.at(-1).text.includes('désactivé'));
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: ownerJid, senderName: 'Malcolm', text: '!config jeu on voa', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: ownerJid, senderName: 'Malcolm', text: '!config temps quiz 50', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('50s'));

  // 2. Mini-Tournoi Multi-Jeux en 2 Phases (!tournoi, 5 joueurs -> Phase 1 Qualifs 5 jeux + Départage ex-æquo -> Phase 2 Demis Bo5 avec Départage Juste Prix à 2-2 -> Petite Finale Bo3 -> Grande Finale Bo7 -> Podium 🥇🥈🥉 !)
  const p5 = '237640000005@s.whatsapp.net';
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: p1, senderName: 'P1', text: '!tournoi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: p2, senderName: 'P2', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: p3, senderName: 'P3', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: p4, senderName: 'P4', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: p5, senderName: 'P5', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: p1, senderName: 'P1', text: 'prêt', gameManager, sendMessage });

  const tSession = gameManager.sessions.get(groupJid);
  assert.equal(tSession.type, 'tournoi');
  assert.equal(tSession.mode, 'multi');
  assert.equal(tSession.phase, 'qualif');

  const seenDisciplines = new Set();
  // Phase 1 : 5 manches sur 5 jeux différents (P1 gagne 3 pts, P2 1 pt, P3 1 pt -> P4 et P5 ex-æquo à 0 pt pour la 4e place !)
  const qualifWinners = [
    { jid: p1, name: 'P1' },
    { jid: p2, name: 'P2' },
    { jid: p3, name: 'P3' },
    { jid: p1, name: 'P1' },
    { jid: p1, name: 'P1' },
  ];
  for (let qIdx = 0; qIdx < 5; qIdx++) {
    assert.equal(tSession.phase, 'qualif');
    assert.ok(tSession.activeQuestion);
    seenDisciplines.add(tSession.activeQuestion.type);
    const w = qualifWinners[qIdx];
    await handleIncomingMessage({
      chatJid: groupJid,
      groupName: 'Mega',
      senderJid: w.jid,
      senderName: w.name,
      text: String(tSession.activeQuestion.answer),
      gameManager,
      sendMessage,
    });
    gameManager.clearTimers(tSession);
    await gameManager.tournament.sendNextQualifQuestion(tSession);
  }

  // Phase 1b : Égalité à la 4e place entre P4 et P5 -> manche de départage automatique !
  assert.equal(tSession.phase, 'qualif_tiebreak');
  assert.equal(tSession.tiebreakCandidates.length, 2);
  // P1 (déjà qualifié) ne peut pas répondre à la place des ex-æquo
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Mega',
    senderJid: p1,
    senderName: 'P1',
    text: String(tSession.activeQuestion.answer),
    gameManager,
    sendMessage,
  });
  assert.equal(tSession.tiebreakWinners.length, 0);
  // P4 remporte le départage et décroche le 4e billet !
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Mega',
    senderJid: p4,
    senderName: 'P4',
    text: String(tSession.activeQuestion.answer),
    gameManager,
    sendMessage,
  });
  gameManager.clearTimers(tSession);
  await gameManager.tournament.sendQualifTiebreakQuestion(tSession);

  // Phase 2 : Tableau 1v1 Multi-Jeux (Demi 1 #1 P1 vs #4 P4, Demi 2 #2 P2 vs #3 P3)
  assert.equal(tSession.phase, 'bracket');
  assert.equal(tSession.currentMatches.length, 2);

  // Dans la Demi 1 (objectif 3 pts), on pousse le score à 2-2 pour déclencher la manche décisive de départage Juste Prix !
  for (const scorer of [tSession.activeMatch.p1, tSession.activeMatch.p2, tSession.activeMatch.p1, tSession.activeMatch.p2]) {
    await handleIncomingMessage({
      chatJid: groupJid,
      groupName: 'Mega',
      senderJid: scorer.jid,
      senderName: scorer.name,
      text: String(tSession.activeQuestion.answer),
      gameManager,
      sendMessage,
    });
    gameManager.clearTimers(tSession);
    await gameManager.tournament.sendMatchQuestion(tSession);
  }
  assert.equal(tSession.activeMatch.s1, 2);
  assert.equal(tSession.activeMatch.s2, 2);
  assert.equal(tSession.activeQuestion.type, 'justeprix_tiebreak');
  seenDisciplines.add(tSession.activeQuestion.type);

  // P2 du duel propose un prix éloigné (+1500 FCFA), P1 du duel propose un prix très proche (+100 FCFA) -> P1 gagne 3-2 !
  const exactPrice = tSession.activeQuestion.price;
  const d1 = tSession.activeMatch.p1;
  const d2 = tSession.activeMatch.p2;
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Mega',
    senderJid: d2.jid,
    senderName: d2.name,
    text: String(exactPrice + 1500),
    gameManager,
    sendMessage,
  });
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Mega',
    senderJid: d1.jid,
    senderName: d1.name,
    text: String(exactPrice + 100),
    gameManager,
    sendMessage,
  });
  gameManager.clearTimers(tSession);
  await gameManager.tournament.startNextMatch(tSession);

  // Joue le reste des matchs (Demi 2 en 3 pts + Petite Finale en 2 pts + Grande Finale en 4 pts)
  for (let step = 0; step < 20 && gameManager.hasActiveGame(groupJid); step++) {
    const s = gameManager.sessions.get(groupJid);
    assert.ok(s && s.activeMatch && s.activeQuestion);
    seenDisciplines.add(s.activeQuestion.type);
    const duelist = s.activeMatch.p1;
    const prevS1 = s.activeMatch.s1;
    const needed = s.activeMatch.targetWins;
    await handleIncomingMessage({
      chatJid: groupJid,
      groupName: 'Mega',
      senderJid: duelist.jid,
      senderName: duelist.name,
      text: String(s.activeQuestion.answer),
      gameManager,
      sendMessage,
    });
    if (gameManager.hasActiveGame(groupJid)) {
      gameManager.clearTimers(s);
      if (prevS1 + 1 < needed) {
        await gameManager.tournament.sendMatchQuestion(s);
      } else {
        await gameManager.tournament.startNextMatch(s);
      }
    }
  }
  assert.equal(gameManager.hasActiveGame(groupJid), false);
  assert.equal(seenDisciplines.size, 6, `Les 6 épreuves Multi-Jeux + Départage doivent être jouées (vu: ${[...seenDisciplines].join(',')})`);
  assert.ok(sent.some((m) => m.text.includes('ÉPREUVE DE DÉPARTAGE')));
  assert.ok(sent.some((m) => m.text.includes('PETITE FINALE')));
  assert.ok(sent.some((m) => m.text.includes('GRAND CHAMPION DU TOURNOI') && m.text.includes('3e Place')));

  // 3. Compétition inter-groupes (!tournoi groupes)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: p1, senderName: 'P1', text: '!tournoi groupes', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('COMPÉTITION INTER-GROUPES'));

  // 4. Saisons & Trophées (!saison reset -> attribue les badges et passe en Saison 2)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: ownerJid, senderName: 'Malcolm', text: '!saison reset Saison Élite', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('CLÔTURE DE'));
  assert.ok(sent.at(-1).text.includes('Saison Élite'));

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: p1, senderName: 'P1', text: '!saison', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('SAISON ÉLITE'));

  // 5. Profil complet (!profil) inclut Saison, Jeu favori et Trophées
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Mega', senderJid: p1, senderName: 'P1', text: '!profil', gameManager, sendMessage });
  const profMsg = sent.at(-1).text;
  assert.ok(profMsg.includes('PROFIL COMPLET') || profMsg.includes("n'a pas encore de stats"));

  // 6. Changement automatique de saison au 1er du mois (heure du Cameroun)
  const st = await scoreRepository.getSeasonState();
  st.currentSeason.monthKey = '2026-11';
  const autoRes = await scoreRepository.checkAndRolloverMonthlySeason(new Date('2026-12-01T00:05:00+01:00'));
  assert.ok(autoRes && autoRes.newSeason.name.includes('Décembre 2026'));
  // Ne relance pas une 2e fois le même mois
  const secondCheck = await scoreRepository.checkAndRolloverMonthlySeason(new Date('2026-12-15T12:00:00+01:00'));
  assert.equal(secondCheck, null);
});

test('Tournoi Hebdomadaire 100 % autonome (Qualifications -> Quarts -> Demis -> Finale -> Champion + Trophée)', async () => {
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'hebdo-test@g.us';

  // Initialise une semaine propre : Lundi 21 Déc 2026
  const monday = new Date('2026-12-21T10:00:00+01:00');
  const friday = new Date('2026-12-25T00:05:00+01:00');
  const saturday = new Date('2026-12-26T00:05:00+01:00');
  const sunday = new Date('2026-12-27T00:05:00+01:00');
  const nextMonday = new Date('2026-12-28T00:05:00+01:00');

  await scoreRepository.saveWeeklyTournamentState({
    weekKey: '2026-W52',
    phase: 'qualifications',
    startedAt: monday.toISOString(),
    registeredPlayers: {},
    standings: {},
    qualifiedJids: [],
    activeGroups: [],
    history: [],
  });

  // Lundi (Quiz = ×2 !) : les joueurs doivent d'abord s'inscrire pour que leurs points comptent
  const j1 = '237650000001@s.whatsapp.net';
  const j2 = '237650000002@s.whatsapp.net';
  const j3 = '237650000003@s.whatsapp.net';
  const jUnreg = '237650000099@s.whatsapp.net';

  // Un joueur non inscrit ne marque pas de points au tournoi
  const unregRes = await scoreRepository.recordWeeklyTournamentPoints({ groupJid, playerJid: jUnreg, playerName: 'Fantome', gameType: 'quiz', points: 5, now: monday });
  assert.equal(unregRes, null);

  // Inscription des 3 joueurs
  await scoreRepository.registerWeeklyPlayer({ groupJid, playerJid: j1, playerName: 'Boss', now: monday });
  await scoreRepository.registerWeeklyPlayer({ groupJid, playerJid: j2, playerName: 'Rival', now: monday });
  await scoreRepository.registerWeeklyPlayer({ groupJid, playerJid: j3, playerName: 'Outsider', now: monday });

  await scoreRepository.recordWeeklyTournamentPoints({ groupJid, playerJid: j1, playerName: 'Boss', gameType: 'quiz', points: 2, now: monday });
  await scoreRepository.recordWeeklyTournamentPoints({ groupJid, playerJid: j2, playerName: 'Rival', gameType: 'calcul', points: 2, now: monday });
  await scoreRepository.recordWeeklyTournamentPoints({ groupJid, playerJid: j3, playerName: 'Outsider', gameType: 'pendu', points: 1, now: monday });

  const st1 = await scoreRepository.getWeeklyTournamentState(monday);
  assert.equal(st1.standings[j1].qualifPts, 4); // 2 × 2 (bonus Lundi Quiz)
  assert.equal(st1.standings[j2].qualifPts, 2);

  // Passage automatique Vendredi -> Quarts
  const evFri = await scoreRepository.advanceWeeklyTournamentIfNeeded(friday);
  assert.equal(evFri?.phase, 'quarts');
  assert.equal(evFri.qualified.length, 3);

  // Vendredi : j1 & j2 marquent en Quarts
  await scoreRepository.recordWeeklyTournamentPoints({ groupJid, playerJid: j1, playerName: 'Boss', gameType: 'quiz', points: 2, now: friday });
  await scoreRepository.recordWeeklyTournamentPoints({ groupJid, playerJid: j2, playerName: 'Rival', gameType: 'devinette', points: 1, now: friday });

  // Samedi -> Demi-finales, puis Dimanche -> Grande Finale (Top 2 : j1 & j2)
  const evSat = await scoreRepository.advanceWeeklyTournamentIfNeeded(saturday);
  assert.equal(evSat?.phase, 'demis');
  await scoreRepository.recordWeeklyTournamentPoints({ groupJid, playerJid: j1, playerName: 'Boss', gameType: 'calcul', points: 2, now: saturday });
  await scoreRepository.recordWeeklyTournamentPoints({ groupJid, playerJid: j2, playerName: 'Rival', gameType: 'calcul', points: 1, now: saturday });

  const evSun = await scoreRepository.advanceWeeklyTournamentIfNeeded(sunday);
  assert.equal(evSun?.phase, 'finale');
  assert.equal(evSun.qualified.length, 2);
  await scoreRepository.recordWeeklyTournamentPoints({ groupJid, playerJid: j1, playerName: 'Boss', gameType: 'quiz', points: 2, now: sunday });

  // Lundi suivant -> Couronnement automatique de j1 + Trophée permanent + Nouvelle semaine !
  const evNewWeek = await scoreRepository.advanceWeeklyTournamentIfNeeded(nextMonday);
  assert.equal(evNewWeek?.type, 'new_week');
  assert.equal(evNewWeek?.champion?.jid, j1);
  assert.ok(evNewWeek.announcement.includes('GRAND CHAMPION DE LA SEMAINE'));

  const trophies = await scoreRepository.getPlayerTrophies(j1);
  assert.ok(trophies.some((t) => t.label.includes('Champion Hebdo')));

  // Vérifie le bulletin en journée (13h00), le rappel (20h15) et le lancement auto (20h30) uniquement si !tournois on
  await scoreRepository.recordWeeklyTournamentPoints({ groupJid, playerJid: j1, playerName: 'Boss', gameType: 'quiz', points: 1, now: nextMonday });
  const beforeOptIn = await scoreRepository.checkDailyTournamentSchedule(new Date('2026-12-28T13:05:00+01:00'));
  assert.equal(beforeOptIn, null);

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hebdo', senderJid: '237693048678@s.whatsapp.net', senderName: 'Malcolm', text: '!tournois ON', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('ACTIVÉ dans ce groupe'));

  const daytimeEv = await scoreRepository.checkDailyTournamentSchedule(new Date('2026-12-28T13:05:00+01:00'));
  assert.equal(daytimeEv?.type, 'daytime');
  assert.ok(daytimeEv.announcement.includes('AVANTAGES INÉDITS'));
  const daytimeDup = await scoreRepository.checkDailyTournamentSchedule(new Date('2026-12-28T13:20:00+01:00'));
  assert.equal(daytimeDup, null);

  const reminderEv = await scoreRepository.checkDailyTournamentSchedule(new Date('2026-12-28T20:16:00+01:00'));
  assert.equal(reminderEv?.type, 'reminder');
  const reminderDup = await scoreRepository.checkDailyTournamentSchedule(new Date('2026-12-28T20:20:00+01:00'));
  assert.equal(reminderDup, null);

  const launchEv = await scoreRepository.checkDailyTournamentSchedule(new Date('2026-12-28T20:31:00+01:00'));
  assert.equal(launchEv?.type, 'launch');
  assert.equal(launchEv?.autoGame, 'quiz');
  const launchDup = await scoreRepository.checkDailyTournamentSchedule(new Date('2026-12-28T20:40:00+01:00'));
  assert.equal(launchDup, null);

  // Vérifie inscription par commande (!hebdo moi / !tournois moi) + lancement direct des duels 1v1 (!hebdo 1v1 calcul)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hebdo', senderJid: j1, senderName: 'Boss', text: '!hebdo moi', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('INSCRIT'));
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hebdo', senderJid: j2, senderName: 'Rival', text: '!tournois moi', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('INSCRIT'));

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hebdo', senderJid: j1, senderName: 'Boss', text: '!hebdo 1v1 calcul', gameManager, sendMessage });
  assert.equal(gameManager.hasActiveGame(groupJid), true);
  const duelSession = gameManager.sessions.get(groupJid);
  assert.equal(duelSession.isWeeklyDuel, true);
  assert.ok(duelSession.activeMatch);
  while (gameManager.hasActiveGame(groupJid) && duelSession.activeMatch) {
    const needed = duelSession.activeMatch.targetWins;
    const prevPts = duelSession.activeMatch.s1;
    const duelAns = duelSession.activeQuestion.answer;
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hebdo', senderJid: duelSession.activeMatch.p1.jid, senderName: duelSession.activeMatch.p1.name, text: duelAns, gameManager, sendMessage });
    if (!gameManager.hasActiveGame(groupJid)) break;
    gameManager.clearTimers(duelSession);
    if (prevPts + 1 < needed) {
      await gameManager.tournament.sendMatchQuestion(duelSession);
    } else {
      break;
    }
  }
  assert.ok(sent.some((m) => m.text.includes('remporte le match')));
  await gameManager.stopGame(groupJid);

  // Commande !hebdo affiche le statut en temps réel
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Hebdo', senderJid: j1, senderName: 'Boss', text: '!hebdo', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('TOURNOI HEBDOMADAIRE AUTO'));
});

test('Activation obligatoire par groupe : Yuri reste silencieuse jusqu’à !Yuri on (créateur uniquement)', async () => {
  const sent = [];
  const sendMessage = async (jid, text, mentions = []) => sent.push({ jid, text, mentions });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'optin-group-test@g.us';
  const playerJid = '33600000099@s.whatsapp.net';
  const ownerJid = '237693048678@s.whatsapp.net';

  setRequireGroupOptIn(true);
  disableGroupInCache(groupJid);

  try {
    assert.equal(isGroupPaused(groupJid), true);

    // 1. Avant !Yuri on : Yuri ignore totalement les joueurs (aide, !quiz, !Yuri on par non-créateur)
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Nouveau Groupe', senderJid: playerJid, senderName: 'Paul', text: 'aide', gameManager, sendMessage });
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Nouveau Groupe', senderJid: playerJid, senderName: 'Paul', text: '!quiz 1', gameManager, sendMessage });
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Nouveau Groupe', senderJid: playerJid, senderName: 'Paul', text: '!Yuri on', gameManager, sendMessage });
    assert.equal(sent.length, 0);
    assert.equal(gameManager.hasActiveGame(groupJid), false);

    // 2. Le créateur active le groupe avec !Yuri on
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Nouveau Groupe', senderJid: ownerJid, senderName: 'Malcolm', text: '!Yuri on', gameManager, sendMessage });
    assert.equal(isGroupPaused(groupJid), false);
    assert.ok(sent.at(-1).text.includes('ACTIVE'));

    // 2b. Le créateur liste les groupes actifs via !groupe / !group (réponse détaillée envoyée en MP)
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Nouveau Groupe', senderJid: ownerJid, senderName: 'Malcolm', text: '!group', gameManager, sendMessage });
    assert.equal(sent.at(-1).jid, ownerJid);
    assert.ok(sent.at(-1).text.includes('Nouveau Groupe'));
    assert.ok(sent.at(-1).text.includes(groupJid));
    assert.ok(sent.at(-1).text.includes('Joueurs classés'));
    assert.ok(sent.at(-1).text.includes('Tournoi Hebdo'));
    assert.ok(sent.at(-1).text.includes('Niveau'));

    // 3. Maintenant les joueurs peuvent jouer normalement
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Nouveau Groupe', senderJid: playerJid, senderName: 'Paul', text: '!quiz 1', gameManager, sendMessage });
    assert.equal(gameManager.hasActiveGame(groupJid), true);

    // 4. Le créateur désactive avec !Yuri off -> coupe la partie et redevient silencieuse
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Nouveau Groupe', senderJid: ownerJid, senderName: 'Malcolm', text: '!Yuri off', gameManager, sendMessage });
    assert.equal(isGroupPaused(groupJid), true);
    assert.equal(gameManager.hasActiveGame(groupJid), false);

    const countAfterOff = sent.length;
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Nouveau Groupe', senderJid: playerJid, senderName: 'Paul', text: 'aide', gameManager, sendMessage });
    assert.equal(sent.length, countAfterOff);
  } finally {
    setRequireGroupOptIn(false);
  }

  // Vérifie que la courbe de niveaux est progressive, exigeante et découpée en divisions (Recrue 1, 2, 3...)
  const lvl1 = computePlayerLevel(0);
  const lvl2 = computePlayerLevel(25);
  const lvlMid = computePlayerLevel(150);
  const lvlHigh = computePlayerLevel(5000);
  assert.equal(lvl1.level, 1);
  assert.equal(lvl1.title, '🌱 Recrue 1');
  assert.equal(lvl2.level, 2);
  assert.equal(lvl2.title, '🌱 Recrue 2');
  assert.ok(lvlMid.level >= 3 && lvlMid.level <= 6, `150 pts ne doit pas dépasser le niveau 6 (obtenu ${lvlMid.level})`);
  assert.ok(lvlMid.xpNeeded > lvl1.xpNeeded, 'Chaque niveau doit demander plus d’XP que le précédent');
  assert.ok(lvlHigh.level >= 15 && lvlHigh.level <= 25, `5000 pts doit correspondre à un haut rang exigeant (obtenu ${lvlHigh.level})`);

  // Vérifie que Yuri félicite automatiquement le joueur quand il franchit un niveau (ex: Recrue 1 -> Recrue 2)
  const lvlUpSent = [];
  const lvlGm = new GameManager(async (jid, text, mentions = []) => lvlUpSent.push({ jid, text, mentions }));
  const lvlGroup = 'levelup-test@g.us';
  const lvlPlayer = '237699999999@s.whatsapp.net';
  await scoreRepository.recordCorrectAnswer({ groupJid: lvlGroup, groupName: 'LevelTest', playerJid: lvlPlayer, playerName: 'Star', gameType: 'quiz', points: 12 });
  assert.equal(lvlUpSent.filter((m) => m.text.includes('PASSAGE DE NIVEAU')).length, 0);
  await scoreRepository.recordCorrectAnswer({ groupJid: lvlGroup, groupName: 'LevelTest', playerJid: lvlPlayer, playerName: 'Star', gameType: 'quiz', points: 4 });
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(lvlUpSent.some((m) => m.text.includes('PASSAGE DE NIVEAU') && m.text.includes('Recrue 2')));

  // Vérifie les avantages inédits par ligue + commande !ligues
  const argentRank = computePlayerLevel(1500);
  assert.equal(argentRank.leagueBonuses.hasHintProtection, true);
  const diamantRank = computePlayerLevel(16000);
  assert.equal(diamantRank.leagueBonuses.canCustomTitle, true);
  const immortelRank = computePlayerLevel(110000);
  assert.equal(immortelRank.leagueBonuses.hasReturnImmunity, true);
  assert.equal(immortelRank.leagueBonuses.bonusPointsPerWin, 2);

  await handleIncomingMessage({ chatJid: lvlGroup, groupName: 'LevelTest', senderJid: lvlPlayer, senderName: 'Star', text: '!ligue', gameManager: lvlGm, sendMessage: async (jid, text) => lvlUpSent.push({ jid, text }) });
  assert.ok(lvlUpSent.some((m) => m.text.includes('LES 11 LIGUES & AVANTAGES INÉDITS')));
  assert.ok(lvlUpSent.some((m) => m.text.includes('RÉPARTITION DES LIGUES')));

  // XP permanent : survit à la remise à zéro des scores (changement de saison) + multiplicateur par jeu + bonus succès
  const xpPlayer = '237688888888@s.whatsapp.net';
  await scoreRepository.recordCorrectAnswer({ groupJid: lvlGroup, groupName: 'LevelTest', playerJid: xpPlayer, playerName: 'Wolf', gameType: 'loupgarou', points: 5 });
  // 5 pts × 3 (15 XP) + Succès "Premier Sang" (+5 XP) + Succès "Survivant de la Nuit" (+15 XP) = 35 XP
  const xpAfterWolf = await scoreRepository.getPlayerXp(xpPlayer);
  assert.equal(xpAfterWolf, 35);
  await scoreRepository.recordCorrectAnswer({ groupJid: lvlGroup, groupName: 'LevelTest', playerJid: xpPlayer, playerName: 'Wolf', gameType: 'quiz', points: 2 });
  assert.equal(await scoreRepository.getPlayerXp(xpPlayer), 37); // + 2 pts × 1 (Quiz)
  await scoreRepository.resetScores(null);
  assert.equal(await scoreRepository.getPlayerXp(xpPlayer), 37);
  const profileAfterReset = await scoreRepository.getPlayerProfile(lvlGroup, xpPlayer);
  assert.ok(!profileAfterReset || (profileAfterReset.points || 0) === 0);
});

test('5 nouveaux jeux (#21-#25) + Quiz Mort Subite + Vote Groupe VoA + Nouveaux rôles Loup-Garou + Succès & Série Défi', async () => {
  const sent = [];
  const sendMessage = async (jid, text, mentions = []) => sent.push({ jid, text, mentions });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'mega-upgrade-test@g.us';
  const p1 = '237611111111@s.whatsapp.net';
  const p2 = '237622222222@s.whatsapp.net';
  const p3 = '237633333333@s.whatsapp.net';

  // 1. Blind Test Afro (!21)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: '!blindtest 1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: 'prêt', gameManager, sendMessage });
  const btSong = gameManager.sessions.get(groupJid).items[0];
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: btSong.artist.trim(), gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('Bien joué')));
  await gameManager.stopGame(groupJid);

  // 2. Le Juste Prix 237 (!22) : PLUS -> MOINS -> BINGO
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: '!justeprix 1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: 'prêt', gameManager, sendMessage });
  const jpPrice = gameManager.sessions.get(groupJid).items[0].price;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: String(Math.max(50, Math.floor(jpPrice / 2))), gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('PLUS'));
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: String(jpPrice * 2), gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('MOINS'));
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: String(jpPrice), gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('BINGO')));
  await gameManager.stopGame(groupJid);

  // 3. Motus Express (!24) : 🟩🟨⬛
  assert.equal(evaluateMotusGuess('NDOLE', 'NDOLE'), '🟩🟩🟩🟩🟩');
  assert.equal(evaluateMotusGuess('DOUALA', 'DALLAS'), '🟩🟨🟨⬛🟨⬛');
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: '!motus', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: 'prêt', gameManager, sendMessage });
  const motusTarget = gameManager.sessions.get(groupJid).targetWord;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: motusTarget, gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('MOTUS TROUVÉ')));

  // 4. Duel de Bluff — Vrai ou Faux (!25) : MP + vote du groupe
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: '!bluff', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p2, senderName: 'Bobo', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p3, senderName: 'Coco', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: 'prêt', gameManager, sendMessage });
  const bluffSession = gameManager.sessions.get(groupJid);
  const speaker = bluffSession.participants[bluffSession.speakerIndex];
  const voters = bluffSession.participants.filter((x) => x.jid !== speaker.jid);
  await handleIncomingMessage({ chatJid: speaker.jid, groupName: '', senderJid: speaker.jid, senderName: speaker.name, text: 'faux J’ai déjà voyagé sur la Lune en taxi', gameManager, sendMessage });
  assert.equal(bluffSession.phase, 'voting');
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: voters[0].jid, senderName: voters[0].name, text: 'vrai', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: voters[1].jid, senderName: voters[1].name, text: 'vrai', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('Maître du Bluff')));
  await gameManager.stopGame(groupJid);

  // 4b. Questions pour un Champion (!23) : 4 manches croissantes & éliminations
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: '!qpc', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p2, senderName: 'Bobo', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p3, senderName: 'Coco', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: 'prêt', gameManager, sendMessage });
  const qpcSession = gameManager.sessions.get(groupJid);
  assert.ok(qpcSession.activeQuestion);
  const qpcAns = ['A', 'B', 'C', 'D'][qpcSession.activeQuestion.correctIndex];
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: qpcAns, gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('Point pour')));
  await gameManager.stopGame(groupJid);

  // 5. Quiz Mort Subite + Bonus Éclair
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: '!quiz mortsubite 2', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: 'prêt', gameManager, sendMessage });
  const qSession = gameManager.sessions.get(groupJid);
  const q0 = qSession.items[0];
  const wrongLetter = ['A', 'B', 'C', 'D'][(q0.correctIndex + 1) % 4];
  const rightLetter = ['A', 'B', 'C', 'D'][q0.correctIndex];
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p2, senderName: 'Bobo', text: wrongLetter, gameManager, sendMessage });
  assert.ok(qSession.suddenDeathEliminated.has(p2));
  assert.ok(sent.some((m) => m.text.includes('MORT SUBITE')));
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: rightLetter, gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('Éclair (+1 XP)')));
  await gameManager.stopGame(groupJid);

  // 6. Action ou Vérité à 3 joueurs : vote à 2 validations + passe sans pénalité
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: '!voa', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: 'F', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p2, senderName: 'Bobo', text: 'moi H', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p3, senderName: 'Coco', text: 'moi H', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: 'prêt', gameManager, sendMessage });
  const voaSession = gameManager.sessions.get(groupJid);
  const activeVoa = voaSession.participants[voaSession.turnIndex % voaSession.participants.length];
  const othersVoa = voaSession.participants.filter((x) => x.jid !== activeVoa.jid);
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: activeVoa.jid, senderName: activeVoa.name, text: 'action', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: othersVoa[0].jid, senderName: othersVoa[0].name, text: 'valide', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('1/2'));
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: activeVoa.jid, senderName: activeVoa.name, text: 'passe', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('DÉFI PASSÉ SANS PÉNALITÉ')));
  const nextVoa = voaSession.participants[voaSession.turnIndex % voaSession.participants.length];
  const rejectors = voaSession.participants.filter((x) => x.jid !== nextVoa.jid);
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: nextVoa.jid, senderName: nextVoa.name, text: 'action', gameManager, sendMessage });
  for (const rejector of rejectors) {
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: rejector.jid, senderName: rejector.name, text: 'non valide', gameManager, sendMessage });
  }
  const skippedVoaChallenges = sent.filter((m) => m.text.includes('DÉFI PASSÉ SANS PÉNALITÉ'));
  assert.ok(skippedVoaChallenges.length >= 2);
  assert.ok(!skippedVoaChallenges.at(-1).text.includes('GAGE'));
  await gameManager.stopGame(groupJid);

  // 7. Nouveaux rôles Loup-Garou dès 7, 8, 9 joueurs + Série Défi Quotidien + !succes
  const roles9 = assignWerewolfRoles(Array.from({ length: 9 }, (_, i) => ({ jid: `p${i}@s.whatsapp.net`, name: `J${i}` }))).map((x) => x.role);
  assert.ok(roles9.includes('garde') && roles9.includes('cupidon') && roles9.includes('petitefille'));

  const s1 = await scoreRepository.updatePlayerDailyStreak(p1, '2026-12-20');
  const s2 = await scoreRepository.updatePlayerDailyStreak(p1, '2026-12-21');
  const s3 = await scoreRepository.updatePlayerDailyStreak(p1, '2026-12-22');
  assert.equal(s1.streak, 1);
  assert.equal(s2.streak, 2);
  assert.equal(s3.streak, 3);
  assert.equal(s3.bonusXp, 2);

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: p1, senderName: 'Aya', text: '!succes', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('SUCCÈS & BADGES'));

  // 8. Choc des 4 Champions Hebdo -> Grande Finale Mensuelle 1v1 -> Vainqueur Mensuel de la Saison !
  const c1 = '237670000001@s.whatsapp.net';
  const c2 = '237670000002@s.whatsapp.net';
  const c3 = '237670000003@s.whatsapp.net';
  const c4 = '237670000004@s.whatsapp.net';
  const seasonSt = await scoreRepository.getSeasonState();
  seasonSt.currentSeason.weeklyChampions = [];
  seasonSt.currentSeason.monthlyChampion = null;
  seasonSt.currentSeason.monthlyFinaleLaunched = false;
  await scoreRepository.saveSeasonState(seasonSt);

  await scoreRepository.recordSeasonWeeklyChampion({ weekKey: '2026-W49', champion: { jid: c1, name: 'Champ1', totalPts: 20 } });
  await scoreRepository.recordSeasonWeeklyChampion({ weekKey: '2026-W50', champion: { jid: c2, name: 'Champ2', totalPts: 18 } });
  // Si Champ1 gagne une 2e semaine, son dauphin Champ3 récupère le 3e ticket !
  await scoreRepository.recordSeasonWeeklyChampion({ weekKey: '2026-W51', champion: { jid: c1, name: 'Champ1', totalPts: 25 }, runnerUp: { jid: c3, name: 'Champ3', totalPts: 15 } });
  await scoreRepository.recordSeasonWeeklyChampion({ weekKey: '2026-W52', champion: { jid: c4, name: 'Champ4', totalPts: 22 } });

  const finalists = await scoreRepository.getMonthlyFinaleCompetitors(groupJid);
  assert.equal(finalists.length, 4);
  assert.deepEqual(finalists.map((f) => f.jid), [c1, c2, c3, c4]);

  // !saison affiche les 4 qualifiés de la Grande Finale Mensuelle
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: c1, senderName: 'Champ1', text: '!saison', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('QUALIFIÉS GRANDE FINALE MENSUELLE (4/4)'));

  // Lancement de la Grande Finale Mensuelle en Calcul 1v1 (!saison finale calcul) : Demi 1 (#1 vs #4), Demi 2 (#2 vs #3), Petite Finale, puis Grande Finale !
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: c1, senderName: 'Champ1', text: '!saison finale calcul', gameManager, sendMessage });
  const mfSession = gameManager.sessions.get(groupJid);
  assert.equal(mfSession.isMonthlyFinale, true);
  assert.equal(mfSession.activeMatch.p1.jid, c1);
  assert.equal(mfSession.activeMatch.p2.jid, c4);

  for (let guard = 0; guard < 25 && gameManager.hasActiveGame(groupJid); guard++) {
    const s = gameManager.sessions.get(groupJid);
    const match = s.activeMatch;
    // Fait toujours gagner c1 s'il est dans le match, sinon p1
    const chosen = match.p1.jid === c1 || match.p2.jid !== c1 ? match.p1 : match.p2;
    const prevPts = chosen.jid === match.p1.jid ? match.s1 : match.s2;
    const needed = match.targetWins;
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: chosen.jid, senderName: chosen.name, text: String(s.activeQuestion.answer), gameManager, sendMessage });
    if (!gameManager.hasActiveGame(groupJid)) break;
    gameManager.clearTimers(s);
    if (prevPts + 1 < needed) {
      await gameManager.tournament.sendMatchQuestion(s);
    } else {
      await gameManager.tournament.startNextMatch(s);
    }
  }

  const afterCrown = await scoreRepository.getSeasonState();
  assert.equal(afterCrown.currentSeason.monthlyChampion?.jid, c1);
  assert.ok(sent.some((m) => m.text.includes('GRAND VAINQUEUR MENSUEL DE LA SAISON')));
  const c1Trophies = await scoreRepository.getPlayerTrophies(c1);
  assert.ok(c1Trophies.some((t) => t.label.includes('Vainqueur Mensuel')));

  // 9. Mini-tournoi !tournoi quiz rapide (vérifie le mode spécial Quiz & mode rapide)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: c1, senderName: 'Champ1', text: '!tournoi quiz rapide', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: c2, senderName: 'Champ2', text: 'Moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: c3, senderName: 'Champ3', text: 'Moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: c4, senderName: 'Champ4', text: 'Moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: c1, senderName: 'Champ1', text: 'Go', gameManager, sendMessage });

  const quizTournoi = gameManager.sessions.get(groupJid);
  assert.ok(quizTournoi?.activeMatch);
  assert.equal(quizTournoi.activeQuestion?.type, 'quiz');
  assert.ok(sent.at(-1).text.includes('DUEL 1/2'));
  const m1Winner = quizTournoi.activeMatch.p1;
  const m1Letter = ['A', 'B', 'C', 'D'][quizTournoi.activeQuestion.correctIndex];
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Show', senderJid: m1Winner.jid, senderName: m1Winner.name, text: m1Letter, gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('remporte le match'));
  await gameManager.stopGame(groupJid);
});

test('Cinq nouveaux jeux (#26-#30) démarrent sans erreur et utilisent leurs commandes', async () => {
  const sent = [];
  const sendMessage = async (jid, text, mentions = []) => sent.push({ jid, text, mentions });
  const gameManager = new GameManager(sendMessage);
  const playerJid = '33600000077@s.whatsapp.net';
  const commands = [
    '!motsinterdits',
    '!emojimystere',
    '!cadavre',
    '!memoire',
    '!2verites',
  ];

  for (let i = 0; i < commands.length; i++) {
    const groupJid = `five-new-games-${i}@g.us`;
    await handleIncomingMessage({
      chatJid: groupJid,
      groupName: 'Test 30 jeux',
      senderJid: playerJid,
      senderName: 'Testeur',
      text: commands[i],
      gameManager,
      sendMessage,
    });
    assert.equal(gameManager.hasActiveGame(groupJid), true, `${commands[i]} doit créer une partie`);
    assert.ok(sent.some((m) => m.text.includes('PRÉPARÉ')), `${commands[i]} doit afficher une préparation`);
    await gameManager.stopGame(groupJid);
  }
});

test('Banques XXL enrichies + moteur anti-répétition façon paquet de cartes (zéro répétition avant fin de cycle)', async () => {
  const [qz, rd, tod, pg, sg, inf, ana, pen, ng] = await Promise.all([
    import('../src/data/quiz.js'),
    import('../src/data/riddles.js'),
    import('../src/data/truthOrDare.js'),
    import('../src/data/partyGames.js'),
    import('../src/data/spicyGames.js'),
    import('../src/data/infiltreWords.js'),
    import('../src/data/anagramWords.js'),
    import('../src/data/penduWords.js'),
    import('../src/data/newGamesData.js'),
  ]);

  assert.ok(qz.QUIZ_QUESTIONS.length >= 240, `Quiz local doit avoir >= 240 questions (${qz.QUIZ_QUESTIONS.length})`);
  assert.ok(rd.RIDDLES.length >= 260, `Devinettes doit avoir >= 260 énigmes (${rd.RIDDLES.length})`);
  assert.ok(tod.TRUTHS.length >= 110 && tod.DARES.length >= 100);
  assert.ok(pg.NEVER_HAVE_I_EVER.length >= 120);
  assert.ok(pg.MOST_LIKELY_TO.length >= 110);
  assert.ok(pg.WOULD_YOU_RATHER.length >= 90);
  assert.ok(pg.KMK_CELEBRITIES.length >= 80);
  assert.ok(sg.BOTTLE_DUO_PROMPTS.length >= 90);
  assert.ok(sg.COMPATIBILITY_QUESTIONS.length >= 55);
  assert.ok(sg.FLAG_PROMPTS.length >= 100);
  assert.ok(sg.CHRONO_PROMPTS.length >= 90);
  assert.ok(inf.INFILTRE_WORD_PAIRS.length >= 210);
  assert.ok(ana.ANAGRAM_WORDS.length >= 290);
  assert.ok(pen.PENDU_WORDS.length >= 290);
  assert.ok(ng.BLIND_TEST_SONGS.length >= 95);
  assert.ok(ng.JUSTE_PRIX_ITEMS.length >= 90);
  assert.ok(ng.MOTUS_WORDS.length >= 145);
  assert.ok(ng.VOA_PENALTY_GAGES.length >= 30);
  for (const m of ng.MOTUS_WORDS) {
    assert.match(m.word, /^[A-Z]{5,7}$/, `Mot Motus invalide: ${m.word}`);
  }

  // Vérifie le moteur pickFreshItems : 0 doublon sur tout le cycle + pas d'impact sur un autre jeu + transition propre au cycle suivant
  const gm = new GameManager(async () => {});
  const gJid = 'deck-cycle-test@g.us';
  const deckA = Array.from({ length: 12 }, (_, i) => ({ id: `A-${i + 1}` }));
  const deckB = Array.from({ length: 5 }, (_, i) => ({ id: `B-${i + 1}` }));

  gm.pickFreshItems(gJid, deckB, 3);
  const seenBCount = [...gm.getRecentIds(gJid)].filter((id) => id.startsWith('B-')).length;
  assert.equal(seenBCount, 3);

  const drawnFirstCycle = [];
  for (let round = 0; round < 2; round++) {
    drawnFirstCycle.push(...gm.pickFreshItems(gJid, deckA, 5).map((x) => x.id));
  }
  assert.equal(new Set(drawnFirstCycle).size, 10, 'Les 10 premières cartes tirées doivent toutes être uniques');

  // Il ne reste que 2 cartes inédites dans deckA : en demandant 5 cartes, on doit recevoir ces 2 inédites + 3 nouvelles sans doublon dans la manche !
  const boundaryBatch = gm.pickFreshItems(gJid, deckA, 5).map((x) => x.id);
  assert.equal(new Set(boundaryBatch).size, 5, 'Aucun doublon lors du renouvellement du paquet');
  const fullSet = new Set([...drawnFirstCycle, ...boundaryBatch]);
  assert.equal(fullSet.size, 12, '100 % des 12 cartes de deckA doivent avoir été vues avant toute répétition');

  // Et les cartes de deckB n'ont PAS été effacées lors du renouvellement de deckA !
  const remainingB = [...gm.getRecentIds(gJid)].filter((id) => id.startsWith('B-')).length;
  assert.equal(remainingB, 3);
});

test('Dix nouveaux jeux (#31-#40) démarrent, jouent et se terminent proprement', async () => {
  scoreRepository.memoryScores.clear();
  scoreRepository.memoryPlayers.clear();
  const sent = [];
  const sendMessage = async (jid, text) => sent.push({ jid, text });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'extra-ten-group@g.us';

  const p1 = '237610000001@s.whatsapp.net';
  const p2 = '237610000002@s.whatsapp.net';
  const p3 = '237610000003@s.whatsapp.net';

  // 1. Démarrage via commandes texte et raccourcis #31-#40
  const soloLobbyCmds = [
    ['!bac 1', 'bac'],
    ['!paroles 1', 'paroles'],
    ['!31', 'proces'],
    ['!32', 'thermo'],
    ['!33', 'match'],
    ['!35', 'chaine'],
    ['!36', 'bombe'],
    ['!38', 'des'],
  ];

  for (const [cmd, expectedType] of soloLobbyCmds) {
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: cmd, gameManager, sendMessage });
    assert.equal(gameManager.sessions.get(groupJid)?.type, expectedType);
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!stop', gameManager, sendMessage });
  }

  // 2. Test complet Bac Express (!bac 1)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!bac 1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  const bacSession = gameManager.sessions.get(groupJid);
  const L = bacSession.letter;
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Test40',
    senderJid: p1,
    senderName: 'Alice',
    text: `${L}alpha, ${L}bravo, ${L}charlie`,
    gameManager,
    sendMessage,
  });
  assert.ok(sent.at(-1).text.includes('BACCALAURÉAT VALIDÉ'));
  await gameManager.stopGame(groupJid);

  // 3. Test complet Quitte ou Double avec VRAIS points (!quitte [mise])
  await scoreRepository.adjustPlayerPoints({ groupJid, groupName: 'Test40', playerJid: p1, playerName: 'Alice', delta: 10 });
  const beforeProfile = await scoreRepository.getPlayerProfile(groupJid, p1);
  const startBalance = beforeProfile.points;

  // 3a. Refus si mise > 5 pts (plafond max 5 pts)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!quitte 6', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid), undefined);

  // 3b. Retrait avant palier 2 = remboursement exact sans bénéfice
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!quitte 3', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid)?.type, 'quitte');
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p1)).points, startBalance - 3);
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'encaisser', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid), undefined);
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p1)).points, startBalance);

  // 3c. 2 bonnes réponses + encaisser = gain net ×1.5 (mise 4 -> pot 6 -> +2 net)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!quitte 4', gameManager, sendMessage });
  const qSessionWin = gameManager.sessions.get(groupJid);
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: qSessionWin.items[0].answer, gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: qSessionWin.items[1].answer, gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'encaisser', gameManager, sendMessage });
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p1)).points, startBalance + 2);

  // 3d. Mauvaise réponse = perte réelle de la mise
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!quitte 5', gameManager, sendMessage });
  const qSessionLose = gameManager.sessions.get(groupJid);
  const wrongAns = qSessionLose.items[0].answer === 'vrai' ? 'faux' : 'vrai';
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: wrongAns, gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid), undefined);
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p1)).points, startBalance + 2 - 5);

  // 4. Test complet PFC vs Yuri (!pfc)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!pfc', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid)?.type, 'pfc');
  for (let i = 0; i < 20 && gameManager.sessions.get(groupJid); i++) {
    await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'pierre', gameManager, sendMessage });
  }
  if (gameManager.sessions.get(groupJid)) await gameManager.stopGame(groupJid);

  // 5. Test Match Secret en MP (!match avec 3 joueurs)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!match', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p2, senderName: 'Bob', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p3, senderName: 'Chloé', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  const matchSession = gameManager.sessions.get(groupJid);
  assert.equal(matchSession?.phase, 'collecting');
  // Alice choisit 1 (Bob), Bob choisit 1 (Alice), Chloé choisit 0 -> Match Alice x Bob !
  await gameManager.handlePrivateGameMessage({ senderJid: p1, text: '1' });
  await gameManager.handlePrivateGameMessage({ senderJid: p2, text: '1' });
  await gameManager.handlePrivateGameMessage({ senderJid: p3, text: '0' });
  assert.ok(sent.some((m) => m.jid === groupJid && m.text.includes('MATCHS SECRETS RÉVÉLÉS')));
  assert.equal(gameManager.sessions.get(groupJid), undefined);

  // 6. Test complet Procès Hot (!proces 1)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!proces 1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p2, senderName: 'Bob', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  const procSession = gameManager.sessions.get(groupJid);
  assert.equal(procSession?.phase, 'voting');
  const voterJid = procSession.accused.jid === p1 ? p2 : p1;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: voterJid, senderName: 'Votant', text: 'coupable', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('VERDICT : COUPABLE')));
  await gameManager.stopGame(groupJid);

  // 7. Test complet Thermomètre (!thermo 1)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!thermo 1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p2, senderName: 'Bob', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  const thermoSession = gameManager.sessions.get(groupJid);
  assert.equal(thermoSession?.phase, 'waiting_dm');
  await gameManager.handlePrivateGameMessage({ senderJid: thermoSession.master.jid, text: '8' });
  assert.equal(thermoSession.phase, 'guessing');
  const guesserJid = thermoSession.master.jid === p1 ? p2 : p1;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: guesserJid, senderName: 'Devineur', text: '8', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('RÉSULTAT DU THERMOMÈTRE : 8/10')));
  await gameManager.stopGame(groupJid);

  // 8. Test complet Finis les Paroles (!paroles 1)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!paroles 1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  const parSession = gameManager.sessions.get(groupJid);
  const parAnswer = parSession.items[0].answer;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: parAnswer, gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('C’était bien')));
  await gameManager.stopGame(groupJid);

  // 9. Test complet Chaîne de Mots (!chaine) & La Bombe (!bombe) & Dés Menteurs (!des)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!chaine', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p2, senderName: 'Bob', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  const chaineSession = gameManager.sessions.get(groupJid);
  const cCur = chaineSession.alive[chaineSession.turnIndex];
  const neededChar = chaineSession.currentWord.slice(-1).toLowerCase();
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: cCur.jid, senderName: cCur.name, text: `${neededChar}ababa`, gameManager, sendMessage });
  assert.equal(chaineSession.usedWords.size, 2);
  await gameManager.stopGame(groupJid);

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!bombe', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p2, senderName: 'Bob', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  const bombeSession = gameManager.sessions.get(groupJid);
  const bCur = bombeSession.alive[bombeSession.turnIndex];
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: bCur.jid, senderName: bCur.name, text: `test${bombeSession.syllable.toLowerCase()}`, gameManager, sendMessage });
  assert.equal(bombeSession.usedWords.size, 1);
  await gameManager.stopGame(groupJid);

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!des', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p2, senderName: 'Bob', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  const desSession = gameManager.sessions.get(groupJid);
  const d1 = desSession.alive[desSession.turnIndex];
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: d1.jid, senderName: d1.name, text: '2 5', gameManager, sendMessage });
  assert.equal(desSession.currentBid?.qty, 2);
  const d2 = desSession.alive[desSession.turnIndex];
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: d2.jid, senderName: d2.name, text: 'menteur', gameManager, sendMessage });
  assert.ok(sent.some((m) => m.text.includes('RÉVÉLATION !')));
  await gameManager.stopGame(groupJid);

  // 10. Vérifie que !regles fonctionne pour les nouveaux jeux
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'Test40', senderJid: p1, senderName: 'Alice', text: '!regles des', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('DÉS MENTEURS'));
});

test('Pari de Groupe (#41 !pari) : roulette, dés, pronostic duel, partage de cagnotte et remboursement !stop', async () => {
  scoreRepository.useSupabase = false;
  const sent = [];
  const sendMessage = async (jid, text, mentions = []) => {
    sent.push({ jid, text, mentions });
  };
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'group-pari-41@g.us';

  const p1 = '237611111111@s.whatsapp.net';
  const p2 = '237622222222@s.whatsapp.net';
  const p3 = '237633333333@s.whatsapp.net';

  await scoreRepository.adjustPlayerPoints({ groupJid, groupName: 'TestPari', playerJid: p1, playerName: 'Alice', delta: 20 });
  await scoreRepository.adjustPlayerPoints({ groupJid, groupName: 'TestPari', playerJid: p2, playerName: 'Bob', delta: 20 });
  await scoreRepository.adjustPlayerPoints({ groupJid, groupName: 'TestPari', playerJid: p3, playerName: 'Chloé', delta: 20 });

  // 1. Roulette (!pari 5) : Alice sur rouge, Bob sur noir -> un gagnant empoche toute la cagnotte (10 pts)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p1, senderName: 'Alice', text: '!pari 5', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid)?.type, 'pari');
  assert.equal(gameManager.sessions.get(groupJid)?.mode, 'roulette');
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p1, senderName: 'Alice', text: 'rouge', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p2, senderName: 'Bob', text: 'noir', gameManager, sendMessage });
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p1)).points, 15);
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p2)).points, 15);

  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p1, senderName: 'Alice', text: 'go', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid), undefined);
  const b1 = (await scoreRepository.getPlayerProfile(groupJid, p1)).points;
  const b2 = (await scoreRepository.getPlayerProfile(groupJid, p2)).points;
  assert.equal(b1 + b2, 40, 'La cagnotte totale doit être intégralement conservée (25 + 15 = 40)');
  assert.ok((b1 === 25 && b2 === 15) || (b1 === 15 && b2 === 25));

  // 2. Dés (!pari 3 des) + annulation !stop rembourse les parieurs
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p1, senderName: 'Alice', text: '!pari 3 des', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid)?.mode, 'des');
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p3, senderName: 'Chloé', text: 'pair', gameManager, sendMessage });
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p3)).points, 17);
  await gameManager.stopGame(groupJid);
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p3)).points, 20, '!stop doit rembourser les mises');

  // 3. Pronostic Duel (!pari 4 @Bob @Chloé) -> lance un VRAI duel Bo3 entre Bob et Chloé
  const p1BeforeDuel = (await scoreRepository.getPlayerProfile(groupJid, p1)).points;
  const p3BeforeDuel = (await scoreRepository.getPlayerProfile(groupJid, p3)).points;
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'TestPari',
    senderJid: p1,
    senderName: 'Alice',
    text: '!pari 4 @237622222222 @237633333333',
    mentionedJids: [p2, p3],
    gameManager,
    sendMessage,
  });
  const duelBetSession = gameManager.sessions.get(groupJid);
  assert.equal(duelBetSession?.mode, 'duel');
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p1, senderName: 'Alice', text: '1', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p3, senderName: 'Chloé', text: '2', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p1, senderName: 'Alice', text: 'go', gameManager, sendMessage });
  assert.equal(duelBetSession.phase, 'duel_playing');
  assert.ok(sent.some((m) => m.text.includes('PLACE AU VRAI DUEL')));

  // Bob (camp 1) bat Chloé en 2 manches réelles -> Alice (qui a parié sur 1) rafle les 8 pts (+4 net), Chloé perd 4 pts
  const dAns1 = duelBetSession.currentRound.answer;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p2, senderName: 'Bob', text: dAns1, gameManager, sendMessage });
  const dAns2 = duelBetSession.currentRound.answer;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p2, senderName: 'Bob', text: dAns2, gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid), undefined);
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p1)).points, p1BeforeDuel + 4);
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p3)).points, p3BeforeDuel - 4);

  // 4. Duel à Mise 1v1 (!duel 6 @Bob) : Bob accepte, Alice gagne 2 manches et rafle +6 pts nets à Bob
  const balAliceBefore = (await scoreRepository.getPlayerProfile(groupJid, p1)).points;
  const balBobBefore = (await scoreRepository.getPlayerProfile(groupJid, p2)).points;
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'TestPari',
    senderJid: p1,
    senderName: 'Alice',
    text: '!duel 6 @237622222222',
    mentionedJids: [p2],
    gameManager,
    sendMessage,
  });
  const vsSession = gameManager.sessions.get(groupJid);
  assert.equal(vsSession?.mode, 'vs');
  assert.equal(vsSession?.phase, 'challenge');

  // Bob accepte -> les deux sont débités de 6 pts
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p2, senderName: 'Bob', text: 'accepter', gameManager, sendMessage });
  assert.equal(vsSession.phase, 'playing');
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p1)).points, balAliceBefore - 6);
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p2)).points, balBobBefore - 6);

  // Alice gagne la manche 1 (Calcul) puis la manche 2 (Vrai/Faux)
  const ans1 = vsSession.currentRound.answer;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p1, senderName: 'Alice', text: ans1, gameManager, sendMessage });
  assert.equal(vsSession.p1.wins, 1);

  const ans2 = vsSession.currentRound.answer;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'TestPari', senderJid: p1, senderName: 'Alice', text: ans2, gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid), undefined);
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p1)).points, balAliceBefore + 6);
  assert.equal((await scoreRepository.getPlayerProfile(groupJid, p2)).points, balBobBefore - 6);
});

test('Commande !quitter : un joueur quitte une partie en cours sans arrêter le jeu pour les autres', async () => {
  scoreRepository.useSupabase = false;
  const sent = [];
  const sendMessage = async (jid, text, mentions = []) => sent.push({ jid, text, mentions });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'group-leave-test@g.us';

  const p1 = '237691111111@s.whatsapp.net';
  const p2 = '237692222222@s.whatsapp.net';
  const p3 = '237693333333@s.whatsapp.net';

  // 1. Chaîne de Mots à 3 joueurs : le joueur actif fait !quitter -> la partie continue à 2 !
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: '!chaine', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p2, senderName: 'Bob', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p3, senderName: 'Chloé', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });

  const session = gameManager.sessions.get(groupJid);
  assert.equal(session?.type, 'chaine');
  assert.equal(session.alive.length, 3);
  const leavingPlayer = session.alive[session.turnIndex];

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'LeaveTest',
    senderJid: leavingPlayer.jid,
    senderName: leavingPlayer.name,
    text: '!quitter',
    gameManager,
    sendMessage,
  });

  // La partie est toujours active avec les 2 autres joueurs !
  assert.equal(gameManager.sessions.get(groupJid)?.type, 'chaine');
  assert.equal(session.alive.length, 2);
  assert.ok(!session.alive.some((p) => p.jid === leavingPlayer.jid));

  // 1b. Un nouveau joueur (p4) rejoint la partie de Chaîne en cours via !rejoindre !
  const p4 = '237694444444@s.whatsapp.net';
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p4, senderName: 'David', text: '!rejoindre', gameManager, sendMessage });
  assert.equal(session.alive.length, 3);
  assert.ok(session.alive.some((p) => p.jid === p4));

  // 1c. L'admin peut retirer un joueur en cours (!kick @David) sans arrêter la partie, mais un non-admin est bloqué
  const ownerJid = '237693048678@s.whatsapp.net';
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: '!kick @237694444444', mentionedJids: [p4], gameManager, sendMessage });
  assert.equal(session.alive.length, 3, 'Un non-admin ne doit pas pouvoir kick');
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: ownerJid, senderName: 'Malcolm', text: '!kick @237694444444', mentionedJids: [p4], gameManager, sendMessage });
  assert.equal(session.alive.length, 2, 'L’admin doit pouvoir retirer un joueur sans arrêter la partie');
  assert.ok(!session.alive.some((p) => p.jid === p4));
  await gameManager.stopGame(groupJid);

  // 2. Jeu ouvert (!quiz) : !quitter ne ferme pas la partie
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: '!quiz 2', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p2, senderName: 'Bob', text: '!quitter', gameManager, sendMessage });
  assert.equal(gameManager.sessions.get(groupJid)?.type, 'quiz');
  await gameManager.stopGame(groupJid);

  // 3. Emoji Mystère (#27) multi-manches (!27 2) + !indice + bonne réponse + !skip
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: '!27 2', gameManager, sendMessage });
  const emSession = gameManager.sessions.get(groupJid);
  assert.equal(emSession?.type, 'emojimystere');
  assert.equal(emSession.items.length, 2);
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  assert.equal(emSession.roundActive, true);
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: '!indice', gameManager, sendMessage });
  assert.ok(sent.at(-1).text.includes('Indice Emoji Mystère'));
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: emSession.item.answer, gameManager, sendMessage });
  assert.equal(emSession.currentIndex, 1);
  assert.equal(emSession.scores.get(p1)?.points, 2);
  await gameManager.stopGame(groupJid);

  // 4. Mots Interdits (#26) : mot secret envoyé STRICTEMENT en MP à l'orateur, jamais dans le groupe !
  const beforeTabooLen = sent.length;
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: '!motsinterdits 2', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p2, senderName: 'Bob', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  const tabooSession = gameManager.sessions.get(groupJid);
  assert.equal(tabooSession?.type, 'motsinterdits');
  const dmMsgs = sent.slice(beforeTabooLen).filter((m) => m.jid === p1);
  const groupMsgs = sent.slice(beforeTabooLen).filter((m) => m.jid === groupJid);
  assert.ok(dmMsgs.some((m) => m.text.includes(tabooSession.item.word)), 'Le mot secret doit être envoyé en MP à l’orateur');
  assert.ok(!groupMsgs.some((m) => m.text.includes(tabooSession.item.word)), 'Le mot secret ne doit JAMAIS être affiché dans le groupe');

  // Bob devine directement le mot -> +2 pts Bob, +1 pt Alice (orateur)
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p2, senderName: 'Bob', text: tabooSession.item.word, gameManager, sendMessage });
  assert.equal(tabooSession.scores.get(p2)?.points, 2);
  assert.equal(tabooSession.scores.get(p1)?.points, 1);
  await gameManager.stopGame(groupJid);

  // 5. Deux Vérités, un Mensonge (#30) : Alice envoie ses 2 vérités + 1 mensonge en MP, Bob vote dans le groupe
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: '!2verites', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p2, senderName: 'Bob', text: 'moi', gameManager, sendMessage });
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p1, senderName: 'Alice', text: 'pret', gameManager, sendMessage });
  const twoSession = gameManager.sessions.get(groupJid);
  assert.equal(twoSession?.type, '2verites');
  assert.equal(twoSession.phase, 'waiting_dm');

  // Alice envoie ses 3 phrases en MP (avec M: devant le mensonge)
  await gameManager.handlePrivateGameMessage({
    senderJid: p1,
    senderAltJid: p1,
    text: "J'aime le ndolè\nJ'ai un chien\nM: Je suis allée sur la Lune",
  });
  assert.equal(twoSession.phase, 'voting');
  const rightLieVote = String(twoSession.currentRound.lieIndex + 1);
  await handleIncomingMessage({ chatJid: groupJid, groupName: 'LeaveTest', senderJid: p2, senderName: 'Bob', text: rightLieVote, gameManager, sendMessage });
  assert.equal(twoSession.scores.get(p2)?.points, 2);
  await gameManager.stopGame(groupJid);
});
