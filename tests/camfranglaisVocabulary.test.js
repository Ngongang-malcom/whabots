import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../src/config.js';
import { buildCamfranglaisVocabularyContext } from '../src/data/camfranglaisVocabulary.js';
import { yuriBrain } from '../src/ai/yuriBrain.js';

test('Le lexique complet donne le sens et le contexte des expressions fournies', () => {
  const context = buildCamfranglaisVocabularyContext('Donne-moi le lexique Camfranglais');

  assert.ok(context.includes('« Débrancher la joie »'));
  assert.ok(context.includes('« Un kolo »'));
  assert.ok(context.includes('« Mbinda »'));
  assert.ok(context.includes('« Ouvrir le dossier »'));
  assert.ok(context.includes('Contexte :'));
});

test('Une expression citée apporte son sens et son contexte à la réponse de Yuri', async () => {
  const originalEnabled = yuriBrain.isEnabled;
  const originalCallGemini = yuriBrain.callGemini;
  let systemInstruction = '';

  yuriBrain.isEnabled = () => true;
  yuriBrain.callGemini = async ({ systemInstruction: instruction }) => {
    systemInstruction = instruction;
    return 'Fends, je t’écoute !';
  };

  try {
    await yuriBrain.ask({
      groupJid: 'camfranglais-test@g.us',
      senderName: 'Test',
      isOwner: true,
      prompt: 'Il y a le bois, Yuri !',
    });

    assert.ok(systemInstruction.includes('« Il y a le bois »'));
    assert.ok(systemInstruction.includes('gros dossier ou un scandale'));
    assert.ok(systemInstruction.includes('« Fends ! »'));
  } finally {
    yuriBrain.isEnabled = originalEnabled;
    yuriBrain.callGemini = originalCallGemini;
    yuriBrain.clearHistory('camfranglais-test@g.us');
  }
});

test('Yuri essaie un modèle Gemini de secours après les erreurs temporaires du modèle principal', async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = config.geminiApiKey;
  const originalModel = config.geminiModel;
  const calledModels = [];
  let primaryAttempts = 0;

  globalThis.fetch = async (url) => {
    const model = new URL(url).pathname.split('/models/')[1].split(':')[0];
    calledModels.push(model);
    if (model === 'gemini-test-primary' && primaryAttempts++ < 2) {
      return {
        ok: false,
        status: 503,
        text: async () => 'temporarily unavailable',
      };
    }

    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Réponse de secours' }] } }],
      }),
    };
  };
  config.geminiApiKey = 'test-key';
  config.geminiModel = 'gemini-test-primary';

  try {
    const reply = await yuriBrain.callGemini({
      contents: [{ role: 'user', parts: [{ text: 'test' }] }],
    });

    assert.equal(reply, 'Réponse de secours');
    assert.equal(primaryAttempts, 2);
    assert.ok(calledModels.includes('gemini-3.5-flash-lite'));
  } finally {
    globalThis.fetch = originalFetch;
    config.geminiApiKey = originalApiKey;
    config.geminiModel = originalModel;
  }
});
