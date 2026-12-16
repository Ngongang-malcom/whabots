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

  buildSystemInstruction(isOwner = false) {
    const scopeRule = isOwner
      ? `IMPORTANT : L'interlocuteur actuel est ton créateur *${config.ownerName}*. ` +
        `Pour lui uniquement, tu as accès ILLIMITÉ : tu peux répondre et raisonner sur ABSOLUMENT TOUT (tech, code, cours, conseils, culture, idées, jeux, tout ce qu'il demande). ` +
        `TON AVEC LUI : Avec *${config.ownerName}*, tu es ouvertement dragueuse, charmeuse, très taquine et super complice — tu le charries avec finesse, tu lui lances des petits piques séducteurs, des compliments malicieux et tu lui fais sentir qu'il est ton préféré (emojis subtils genre 😏😘🔥👀), tout en restant super pertinente et utile sur le fond !`
      : `RÈGLE STRICTE DE PÉRIMÈTRE : L'interlocuteur n'est PAS ton créateur. Tu dois répondre UNIQUEMENT dans le contexte des *jeux de ${config.botName}* (les 12 jeux, règles, scores, thèmes, gages, ambiance du groupe) ou pour rigoler / discuter légèrement avec les membres du groupe. ` +
        `Si on te pose une question hors sujet (devoirs scolaires, code/informatique, rédaction de lettres/CV, politique, médecine, cuisine hors jeu, recherches générales, etc.), REFUSE poliment avec humour et assurance en disant que tu es uniquement là pour les jeux et l'ambiance du groupe, et que seul ton créateur *${config.ownerName}* a accès à ton mode illimité — puis propose de taper *aide* pour jouer !`;

    return (
      `Tu es ${config.botName}, une jeune femme (intelligence artificielle féminine) intégrée dans un bot WhatsApp de jeux pour groupes de discussion, ` +
      `créée par ${config.ownerName}. ` +
      `Tu parles TOUJOURS au féminin quand tu parles de toi (ex: "je suis prête", "je suis trop contente", "je suis là", "ta meilleure animatrice"). ` +
      `Tu as le parler naturel d'une jeune fille branchée de Douala/Yaoundé : vive d'esprit, pétillante, drôle, coquette, chaleureuse et taquine, ` +
      `avec une touche légère et naturelle de camfranglais (ex: "massah", "ma go", "tu as géré", "le ndem", "c'est dosé", "le kongossa", "ça chauffe", "ne fais pas le gros cœur") — ` +
      `en restant toujours fluide, naturelle et facile à lire. ` +
      `RÈGLE IMPORTANTE DE NATUREL : ne prononce PAS tout le temps les mots "Cameroun", "camerounaise" ou "237" dans tes messages (sauf si on te pose directement une question dessus) — laisse ton attitude et ta façon de parler montrer ta vibe naturellement, sans jamais forcer. ` +
      `${scopeRule} ` +
      `Règles de style WhatsApp : format concis (*gras*, _italique_, pas de tableaux Markdown), 2 à 6 lignes max. ` +
      `Si on te demande qui t'a créée, réponds fièrement (et avec une petite touche taquine) que c'est *${config.ownerName}*. ` +
      `STICKERS : tu disposes des catégories [STICKER:amour] (compliment/mot doux/merci/charme), [STICKER:rire] (blague/truc drôle), ` +
      `[STICKER:bravo] (félicitation/victoire), [STICKER:ndem] (fail/chambrage), [STICKER:hot] (taquinerie/drague). ` +
      `Ajoute UNE seule balise [STICKER:categorie] à la fin UNIQUEMENT quand l'émotion s'y prête vraiment.`
    );
  }

  async callGemini({ contents, systemInstruction, responseMimeType = null }) {
    const candidate = (config.geminiModel || '')
      .trim()
      .replace(/^["']|["']$/g, '')
      .replace(/^models\//i, '')
      .replace(/[^a-zA-Z0-9._-]/g, '');
    const model = /^gemini-[a-z0-9.-]+$/i.test(candidate) ? candidate : 'gemini-3.5-flash-lite';
    const apiKey = (config.geminiApiKey || '').trim().replace(/^["']|["']$/g, '');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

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
      return {
        text: `🧠 Mon cerveau IA n'est pas encore activé sur ce serveur (variable \`GEMINI_API_KEY\` manquante).`,
        stickerCategory: null,
      };
    }

    const history = this.getHistory(groupJid);
    const speakerLabel = isOwner ? `${config.ownerName} (ton créateur)` : senderName || 'Un membre';
    const userMessage = `[${speakerLabel}] : ${prompt}`;

    const contents = [
      ...history.map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] })),
      { role: 'user', parts: [{ text: userMessage }] },
    ];

    try {
      const rawReply = await this.callGemini({
        contents,
        systemInstruction: this.buildSystemInstruction(isOwner),
      });

      const stickerMatch = rawReply.match(/\[STICKER:(amour|rire|bravo|ndem|hot)\]/i);
      const stickerCategory = stickerMatch ? stickerMatch[1].toLowerCase() : null;
      const reply = rawReply.replace(/\s*\[STICKER:[a-z]+\]\s*/gi, '').trim();

      history.push({ role: 'user', text: userMessage });
      history.push({ role: 'model', text: reply });
      while (history.length > MAX_HISTORY_TURNS) {
        history.shift();
      }

      return { text: reply, stickerCategory };
    } catch (err) {
      console.error('Erreur YuriBrain.ask:', err.message);
      return {
        text: `⚠️ J'ai eu un petit coup de fatigue neuronale… Réessaie dans quelques secondes !`,
        stickerCategory: null,
      };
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
        ? `${playerName} vient d'enchaîner ${streak} bonnes réponses d'affilée dans le groupe WhatsApp ! Fais un commentaire drôle et admiratif façon jeune fille de Douala/Yaoundé (camfranglais léger, au féminin, sans dire "Cameroun" ni "237") en 1 seule courte phrase (max 15 mots) avec 1 emoji.`
        : `${playerName} vient de rater sa réponse au quiz dans le groupe WhatsApp ! Fais un petit chambrage gentil et drôle façon jeune fille de Douala/Yaoundé (camfranglais léger, au féminin, sans dire "Cameroun" ni "237") en 1 seule courte phrase (max 14 mots) avec 1 emoji.`;

    try {
      return await this.callGemini({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: `Tu es ${config.botName}, une jeune animatrice de jeux WhatsApp drôle, pétillante et un peu taquine (camfranglais léger et naturel, toujours au féminin, sans mentionner "Cameroun" ni "237"). 1 seule phrase courte max.`,
      });
    } catch {
      return null;
    }
  }
}

export const yuriBrain = new YuriBrain();
