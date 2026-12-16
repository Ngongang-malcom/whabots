import { config } from '../config.js';
import { shuffle } from '../utils/normalize.js';

const MAX_HISTORY_TURNS = 12;

/**
 * Cerveau IA de Yuri propulsé par Google Gemini (gemini-3.5-flash-lite).
 * Gère :
 * - Les discussions intelligentes avec mémoire contextuelle par groupe
 * - La génération à la volée de Quiz sur n'importe quel thème (!quizia)
 */
class YuriBrain {
  constructor() {
    /** Map<groupJid, Array<{ role: 'user' | 'model', text: string }>> */
    this.historyByGroup = new Map();
  }

  isEnabled() {
    return Boolean(config.geminiApiKey);
  }

  getHistory(groupJid) {
    if (!this.historyByGroup.has(groupJid)) {
      this.historyByGroup.set(groupJid, []);
    }
    return this.historyByGroup.get(groupJid);
  }

  clearHistory(groupJid) {
    this.historyByGroup.delete(groupJid);
  }

  buildSystemInstruction() {
    return (
      `Tu es ${config.botName}, une intelligence artificielle intégrée dans un bot WhatsApp de groupes de discussion, ` +
      `créée par ${config.ownerName}. ` +
      `Tu es brillant(e), vif/vive d'esprit, drôle, chaleureux(se) et capable de raisonner clairement sur n'importe quel sujet ` +
      `(culture, science, tech, conseils, débats, humour, Afrique et Cameroun/237). ` +
      `Règles de style WhatsApp : réponds en français naturel, concis et bien structuré (utilise *gras* et _italique_ WhatsApp, pas de tableaux Markdown), ` +
      `évite les pavés trop longs (vise 2 à 8 lignes sauf si l'utilisateur demande une explication détaillée). ` +
      `Si on te demande qui t'a créé, réponds fièrement que c'est ${config.ownerName}. ` +
      `Si quelqu'un dit s'ennuyer, tu peux rappeler qu'on peut lancer un jeu parmi les 12 disponibles avec "${config.prefix}aide".`
    );
  }

  async callGemini({ contents, systemInstruction, responseMimeType = null }) {
    const model = config.geminiModel || 'gemini-3.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

    const body = {
      contents,
      ...(systemInstruction
        ? { systemInstruction: { parts: [{ text: systemInstruction }] } }
        : {}),
      generationConfig: {
        temperature: responseMimeType === 'application/json' ? 0.8 : 0.85,
        maxOutputTokens: 700,
        ...(responseMimeType ? { responseMimeType } : {}),
      },
    };

    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });

      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join('')
          .trim();

        if (!text) {
          throw new Error('Réponse vide de Gemini.');
        }
        return text;
      }

      const errText = await res.text().catch(() => '');
      lastErr = new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 180)}`);
      if ((res.status === 503 || res.status === 429) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw lastErr;
    }

    throw lastErr;
  }

  /**
   * Répond intelligemment à un message adressé à Yuri dans un groupe ou en privé.
   */
  async ask({ groupJid, senderName, isOwner = false, prompt }) {
    if (!this.isEnabled()) {
      return `🧠 Mon cerveau IA n'est pas encore activé sur ce serveur (variable \`GEMINI_API_KEY\` manquante).`;
    }

    const history = this.getHistory(groupJid);
    const speakerLabel = isOwner ? `${config.ownerName} (ton créateur)` : senderName || 'Un membre';
    const userMessage = `[${speakerLabel}] : ${prompt}`;

    const contents = [
      ...history.map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] })),
      { role: 'user', parts: [{ text: userMessage }] },
    ];

    try {
      const reply = await this.callGemini({
        contents,
        systemInstruction: this.buildSystemInstruction(),
      });

      history.push({ role: 'user', text: userMessage });
      history.push({ role: 'model', text: reply });
      while (history.length > MAX_HISTORY_TURNS) {
        history.shift();
      }

      return reply;
    } catch (err) {
      console.error('Erreur YuriBrain.ask:', err.message);
      return `⚠️ J'ai eu un petit coup de fatigue neuronale… Réessaie dans quelques secondes !`;
    }
  }

  /**
   * Génère un lot de questions QCM inédites sur n'importe quel thème demandé par le groupe.
   */
  async generateQuiz({ topic, count = 5, difficulty = 'normal' }) {
    if (!this.isEnabled()) return [];

    const safeCount = Math.min(10, Math.max(1, Number(count) || 5));
    const instruction =
      `Tu es un créateur de quiz francophone expert. Génère exactement ${safeCount} questions QCM ` +
      `variées, factuellement exactes et amusantes en français sur le thème : "${topic}" (niveau : ${difficulty}). ` +
      `Retourne STRICTEMENT un tableau JSON d'objets au format : ` +
      `[{"question":"...","correct_answer":"...","wrong_answers":["...","...","..."],"hint":"..."}]. ` +
      `Chaque question doit avoir exactement 3 mauvaises réponses crédibles et distinctes.`;

    try {
      const raw = await this.callGemini({
        contents: [{ role: 'user', parts: [{ text: `Crée ${safeCount} questions sur : ${topic}` }] }],
        systemInstruction: instruction,
        responseMimeType: 'application/json',
      });

      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];

      const mapped = [];
      for (let i = 0; i < parsed.length; i++) {
        const item = parsed[i];
        if (!item?.question || !item?.correct_answer || !Array.isArray(item.wrong_answers) || item.wrong_answers.length < 3) {
          continue;
        }
        const options = shuffle([item.correct_answer, ...item.wrong_answers.slice(0, 3)]);
        mapped.push({
          id: `ai-${Date.now()}-${i}`,
          category: 'ia',
          categoryLabel: `🧠 IA : ${topic}`,
          difficulty,
          question: String(item.question).trim(),
          options,
          correctIndex: options.indexOf(item.correct_answer),
          answers: [String(item.correct_answer).trim()],
          hint: item.hint ? String(item.hint).trim() : null,
        });
      }
      return mapped;
    } catch (err) {
      console.error('Erreur YuriBrain.generateQuiz:', err.message);
      return [];
    }
  }

  /**
   * Génère des devinettes inédites en français sur n'importe quel thème (!devinette mangas 5).
   */
  async generateRiddles({ topic, count = 3 }) {
    if (!this.isEnabled()) return [];

    const safeCount = Math.min(10, Math.max(1, Number(count) || 3));
    const instruction =
      `Tu es un créateur de devinettes francophone malin. Génère exactement ${safeCount} devinettes ` +
      `originales et amusantes en français sur le thème : "${topic}". ` +
      `Retourne STRICTEMENT un tableau JSON au format : ` +
      `[{"riddle":"...","answers":["réponse principale","synonyme"],"hints":["indice 1","indice 2"]}].`;

    try {
      const raw = await this.callGemini({
        contents: [{ role: 'user', parts: [{ text: `Crée ${safeCount} devinettes sur : ${topic}` }] }],
        systemInstruction: instruction,
        responseMimeType: 'application/json',
      });

      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];

      return parsed
        .filter((r) => r?.riddle && Array.isArray(r.answers) && r.answers.length > 0)
        .map((r, i) => ({
          id: `ai-rid-${Date.now()}-${i}`,
          riddle: String(r.riddle).trim(),
          answers: r.answers.map((a) => String(a).trim()).filter(Boolean),
          hints: Array.isArray(r.hints) ? r.hints.map((h) => String(h).trim()).filter(Boolean) : [],
        }));
    } catch (err) {
      console.error('Erreur YuriBrain.generateRiddles:', err.message);
      return [];
    }
  }

  /**
   * Arbitre intelligent : juge si une réponse libre de joueur est un synonyme / équivalent valide d'une devinette.
   */
  async judgeRiddleAnswer({ riddle, expectedAnswers, playerGuess }) {
    if (!this.isEnabled()) return false;

    const instruction =
      `Tu es un arbitre juste pour un jeu de devinettes en français. ` +
      `Dis si la proposition du joueur signifie la même chose (synonyme, reformulation ou variante valide) ` +
      `que les réponses attendues. Réponds STRICTEMENT en JSON : {"accepted": true} ou {"accepted": false}.`;

    try {
      const raw = await this.callGemini({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Devinette : "${riddle}"\nRéponses attendues : ${expectedAnswers.join(', ')}\nProposition du joueur : "${playerGuess}"`,
              },
            ],
          },
        ],
        systemInstruction: instruction,
        responseMimeType: 'application/json',
      });
      const parsed = JSON.parse(raw);
      return Boolean(parsed?.accepted);
    } catch {
      return false;
    }
  }

  /**
   * Génère un indice sur mesure sans révéler la réponse exacte.
   */
  async generateSmartHint({ question, answer }) {
    if (!this.isEnabled()) return null;
    try {
      const text = await this.callGemini({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Question/Devinette : "${question}"\nRéponse secrète : "${answer}"\nDonne UN seul indice court (1 phrase max) qui aide sans jamais prononcer la réponse.`,
              },
            ],
          },
        ],
        systemInstruction: 'Tu donnes des indices malins et courts en français (1 phrase max, sans jamais écrire la réponse).',
      });
      return text;
    } catch {
      return null;
    }
  }

  /**
   * Mode Animateur : petite réaction drôle / chambrage léger (1 phrase courte max).
   */
  async hostQuip({ event, playerName, streak = 0 }) {
    if (!this.isEnabled()) return null;

    const prompt =
      event === 'streak'
        ? `${playerName} vient d'enchaîner ${streak} bonnes réponses d'affilée dans le groupe WhatsApp ! Fais un commentaire drôle et admiratif en 1 seule courte phrase (max 15 mots) avec 1 emoji.`
        : `${playerName} vient de rater sa réponse au quiz dans le groupe WhatsApp ! Fais un petit chambrage gentil et drôle en 1 seule courte phrase (max 14 mots) avec 1 emoji.`;

    try {
      return await this.callGemini({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: `Tu es ${config.botName}, un animateur de jeux WhatsApp drôle, chaleureux et un peu taquin (touche camerounaise/africaine légère). 1 seule phrase courte max.`,
      });
    } catch {
      return null;
    }
  }
}

export const yuriBrain = new YuriBrain();
