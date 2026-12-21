import test from 'node:test';
import assert from 'node:assert/strict';
import { getDailyChallenge } from '../src/data/dailyChallenge.js';
import { QUIZ_QUESTIONS } from '../src/data/quiz.js';
import { GameManager } from '../src/games/gameManager.js';
import { enableGroupInCache, handleIncomingMessage } from '../src/commands/router.js';
import { scoreRepository } from '../src/db/repository.js';

scoreRepository.useSupabase = false;

test('Le défi quotidien est stable pour une date et provient de la banque locale', () => {
  const date = new Date('2026-12-21T12:00:00.000Z');
  const first = getDailyChallenge(date);
  const second = getDailyChallenge(date);

  assert.equal(first.date, second.date);
  assert.equal(first.id, second.id);
  assert.ok(QUIZ_QUESTIONS.some((question) => question.id === first.id));
});

test('Le défi quotidien accepte les réponses, récompense une seule fois et classe les joueurs', async () => {
  const sent = [];
  const sendMessage = async (jid, text, mentions = []) => sent.push({ jid, text, mentions });
  const gameManager = new GameManager(sendMessage);
  const groupJid = 'daily-challenge-test@g.us';
  enableGroupInCache(groupJid);
  const playerJid = '33600000077@s.whatsapp.net';

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Défi Test',
    senderJid: playerJid,
    senderName: 'Alice',
    text: '!defi',
    gameManager,
    sendMessage,
  });

  const challenge = gameManager.dailyChallengeSessions.get(groupJid);
  assert.ok(sent.some((message) => message.text.includes('DÉFI QUOTIDIEN')));

  const wrongIndex = challenge.correctIndex === 0 ? 1 : 0;
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Défi Test',
    senderJid: playerJid,
    senderName: 'Alice',
    text: ['A', 'B', 'C', 'D'][wrongIndex],
    gameManager,
    sendMessage,
  });
  assert.ok(sent.some((message) => message.text.includes('Retente ta chance')));

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Défi Test',
    senderJid: playerJid,
    senderName: 'Alice',
    text: ['A', 'B', 'C', 'D'][challenge.correctIndex],
    gameManager,
    sendMessage,
  });

  // Dès le point du jour attribué, la session est immédiatement désactivée jusqu'au lendemain !
  assert.equal(gameManager.dailyChallengeSessions.has(groupJid), false);

  // Un second joueur qui envoie la bonne réponse après coup ne marque aucun point
  const secondPlayerJid = '33600000088@s.whatsapp.net';
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Défi Test',
    senderJid: secondPlayerJid,
    senderName: 'Bob',
    text: ['A', 'B', 'C', 'D'][challenge.correctIndex],
    gameManager,
    sendMessage,
  });

  const rows = await scoreRepository.getDailyChallengeLeaderboard(groupJid, challenge.date);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].player_jid, playerJid);
  assert.equal(rows[0].points, 1);

  // Retaper !defi le même jour indique qu'il est terminé et désactivé jusqu'à demain
  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Défi Test',
    senderJid: secondPlayerJid,
    senderName: 'Bob',
    text: '!defi',
    gameManager,
    sendMessage,
  });
  assert.ok(sent.at(-1).text.includes('déjà terminé') && sent.at(-1).text.includes('désactivé jusqu'));
  assert.equal(gameManager.dailyChallengeSessions.has(groupJid), false);

  await handleIncomingMessage({
    chatJid: groupJid,
    groupName: 'Défi Test',
    senderJid: playerJid,
    senderName: 'Alice',
    text: '!defi top',
    gameManager,
    sendMessage,
  });
  assert.ok(sent.some((message) => message.text.includes('CLASSEMENT DU DÉFI QUOTIDIEN')));

  // Vérifie le planificateur automatique du Défi Quotidien (09h00 -> 21h30 heure du Cameroun)
  await scoreRepository.saveEnabledGroups([groupJid]);
  const before9am = await scoreRepository.getDailyChallengeBroadcastPlan(new Date('2026-12-22T07:30:00+01:00'));
  assert.equal(before9am.inWindow, false);
  assert.equal(before9am.pendingGroups.length, 0);

  const at9am = await scoreRepository.getDailyChallengeBroadcastPlan(new Date('2026-12-22T09:05:00+01:00'));
  assert.equal(at9am.inWindow, true);
  assert.ok(at9am.pendingGroups.includes(groupJid));

  await scoreRepository.markDailyChallengeBroadcastSent(groupJid, at9am.dateKey);
  const afterSent = await scoreRepository.getDailyChallengeBroadcastPlan(new Date('2026-12-22T10:00:00+01:00'));
  assert.equal(afterSent.pendingGroups.includes(groupJid), false);
  assert.equal(afterSent.alreadySentGroups.includes(groupJid), true);
});
