import test from 'node:test';
import assert from 'node:assert/strict';
import { isAnswerMatch, normalizeText } from '../src/utils/normalize.js';
import { GameManager } from '../src/games/gameManager.js';
import { handleIncomingMessage } from '../src/commands/router.js';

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
  const sendMessage = async (jid, text, mentions = []) => {
    sent.push({ jid, text, mentions });
  };

  const gameManager = new GameManager(sendMessage);
  const groupJid = '123456@g.us';
  const playerJid = '33600000000@s.whatsapp.net';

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
  assert.ok(sent.some((m) => m.text.includes('NOUVEAU QUIZ LANCÉ')));

  // Récupère la bonne réponse de la question tirée au sort
  const session = gameManager.sessions.get(groupJid);
  const currentQ = session.items[0];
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

  // Arrête proprement pour ne pas laisser de timer ouvert
  await gameManager.stopGame(groupJid);
  assert.equal(gameManager.hasActiveGame(groupJid), false);

  // Vérifie le classement du groupe
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Groupe Test',
    senderJid: playerJid,
    senderName: 'Alice',
    text: '!top',
    gameManager,
    sendMessage,
  });

  assert.ok(sent.some((m) => m.text.includes('CLASSEMENT DU GROUPE')));
});

test('Les choix A/B/C/D du quiz sont mélangés aléatoirement tout en gardant la bonne réponse', async () => {
  const sendMessage = async () => {};
  const gameManager = new GameManager(sendMessage);
  const seenIndices = new Set();

  for (let i = 0; i < 6; i++) {
    const groupJid = `shuffle-${i}@g.us`;
    await gameManager.startQuiz(groupJid, 'Test', ['10']);
    const session = gameManager.sessions.get(groupJid);
    for (const q of session.items) {
      seenIndices.add(q.correctIndex);
      assert.ok(q.correctIndex >= 0 && q.correctIndex < q.options.length);
    }
    await gameManager.stopGame(groupJid);
  }

  // Sur 60 questions tirées, on doit voir au moins 3 lettres différentes (A/B/C/D)
  assert.ok(seenIndices.size >= 3, `Expected varied answer letters, got: ${[...seenIndices]}`);
});
