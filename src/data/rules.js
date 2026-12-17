import { config } from '../config.js';

const p = config.prefix;

export const GAME_RULES = {
  quiz: {
    title: '🎯 QUIZ & CULTURE GÉNÉRALE',
    rules: [
      'Des questions à choix multiples (A, B, C, D) s’enchaînent sur des thèmes variés.',
      'Pour répondre, tape simplement la lettre (*A*, *B*, *C* ou *D*) ou la réponse complète dans le chat.',
      'Le premier joueur à trouver remporte *2 pts* (si rapide sans indice) ou *1 pt* !',
      '⚠️ *1 seule tentative par question* : en cas de mauvaise réponse (❌), tu es bloqué (🚫) jusqu’à la question suivante.',
      `Bloqué ? Tape *${p}indice* pour activer un *joker 50/50* (élimine 2 mauvaises réponses).`,
      `Commandes en jeu : *${p}indice*, *${p}skip* (passer), *${p}stop* (arrêter).`,
    ],
  },
  devinette: {
    title: '🧩 DEVINETTES',
    rules: [
      'Le bot pose une énigme : écris directement ta proposition dans le groupe (sans préfixe).',
      'Les accents, majuscules, articles (*le/la/un/une*) et petites fautes de frappe sont tolérés.',
      'Le premier à trouver gagne *2 pts* (si rapide sans indice) ou *1 pt*.',
      `Tu peux demander jusqu’à 2 indices progressifs avec *${p}indice*.`,
      `Commandes en jeu : *${p}indice*, *${p}skip*, *${p}stop*.`,
    ],
  },
  pendu: {
    title: '🪢 LE PENDU',
    rules: [
      'Un mot secret est caché par des tirets (`_ _ _ _ _`) avec son thème affiché.',
      'Tout le groupe a *6 vies* ❤️ au total pour le trouver.',
      'Propose *une seule lettre* (ex: `A`) pour gagner *+1 pt* si elle est dans le mot, ou tente directement le *mot complet* (*+2 pts* si juste, -1 vie si faux).',
      `Tape *${p}indice* pour révéler une lettre cachée.`,
    ],
  },
  anagramme: {
    title: '🔤 ANAGRAMMES EXPRESS',
    rules: [
      'Les lettres d’un mot français sont mélangées (ex: `O L C H A O T C`).',
      'Le premier joueur qui tape le bon mot dans le chat remporte *2 pts* (si rapide) ou *1 pt* !',
      'Tu as *30 secondes* par manche.',
      `Tape *${p}indice* pour voir la première et la dernière lettre du mot.`,
    ],
  },
  calcul: {
    title: '🧮 CALCUL MENTAL EXPRESS',
    rules: [
      'Le bot envoie une opération mathématique (addition, soustraction, multiplication…).',
      'Le premier joueur qui envoie le bon résultat exact gagne *2 pts* (si rapide) ou *1 pt* !',
      'Tu as *20 secondes* par calcul.',
      `Tu peux choisir le niveau au lancement : *${p}calcul facile*, *${p}calcul normal* ou *${p}calcul difficile*.`,
    ],
  },
  morpion: {
    title: '❌⭕ MORPION (TIC-TAC-TOE)',
    rules: [
      'Aligner *3 symboles identiques* (❌ ou ⭕) en ligne, en colonne ou en diagonale pour gagner.',
      'À ton tour, tape simplement le *chiffre de la case (1 à 9)* où tu veux jouer.',
      'Le gagnant remporte *+2 pts* au classement du groupe !',
      `En solo (*${p}morpion*), tu affrontes l’IA du bot. En duel (*${p}morpion @ami*), tu défies un membre du groupe.`,
    ],
  },
  puissance4: {
    title: '🔴🟡 PUISSANCE 4 (1v1 ou Solo IA)',
    rules: [
      'Aligne *4 jetons identiques* (🔴 ou 🟡) à l’horizontale, à la verticale ou en diagonale pour gagner !',
      'À ton tour, tape simplement le *numéro de la colonne (1 à 7)* : ton jeton tombe tout en bas.',
      'Le gagnant remporte *+2 pts* au classement du groupe !',
      `En duel (*${p}p4 @ami*), tu défies un membre du groupe. En solo (*${p}p4*), tu affrontes l’IA du bot.`,
    ],
  },
  voa: {
    title: '🔥 ACTION OU VÉRITÉ (Édition Hot)',
    rules: [
      'Il faut *au moins 2 joueurs* inscrits avant de lancer la partie.',
      `Pour t’inscrire, tape simplement *moi* (ou *je joue* / *${p}rejoindre*), puis *prêt* (ou *go*).`,
      'À ton tour, choisis entre *vérité*, *action* ou *hasard* (245+ questions & défis hot 18+ en base !).',
      '🚫 *Interdiction de choisir Vérité 2 fois de suite* (mais tu peux enchaîner *Action* autant de fois que tu veux 🔥).',
      'Quand une action ou vérité demande de mentionner quelqu’un du groupe, choisis une personne *du sexe opposé* !',
      '✅ *Validation par les autres* : un autre joueur doit taper *`valide`* pour confirmer le défi et passer au tour suivant (interdit de s’auto-valider !).',
      '🃏 *1 Carte Joker par joueur/partie* : *`joker renvoi`* 🔄 (renvoie au joueur précédent), *`joker cible @ami`* 🎯 (transfère à un inscrit) ou *`joker bouclier`* 🛡️ (esquive sans pénalité).',
    ],
  },
  jenaijamais: {
    title: '🍻 JE N’AI JAMAIS (Édition Hot)',
    rules: [
      'Il faut *au moins 2 joueurs* inscrits (`moi` / `je joue`) avant de taper *prêt*.',
      'Le bot envoie une affirmation (*« Je n’ai jamais… »*).',
      'Chaque joueur inscrit répond simplement *oui* (déjà fait 😈) ou *non* (jamais 😇).',
      'Dès que tout le monde a voté (ou après 45s), le bot révèle les résultats et attribue les titres *🔥 Plus chaud(e)* et *😇 Plus sage* à la fin !',
    ],
  },
  quiest: {
    title: '👀 QUI EST LE PLUS SUSCEPTIBLE DE…',
    rules: [
      'Il faut *au moins 2 joueurs* inscrits (`moi` / `je joue`) avant de taper *prêt*.',
      'Le bot pose une question sur le groupe (*« Qui est le plus susceptible de… »*).',
      'Vote pour un inscrit en tapant son *numéro* (1, 2, 3…) ou en le *@mentionnant* !',
      'Dès que tout le monde a voté (ou après 45s), le bot annonce qui a récolté le plus de voix.',
    ],
  },
  kmk: {
    title: '💋 KISS / MARRY / KILL',
    rules: [
      'Il faut *au moins 2 joueurs* inscrits (`moi` / `je joue`) avant de taper *prêt*.',
      'À chaque tour, le bot tire *3 noms* (membres inscrits du groupe, complétés si besoin) et demande au joueur actif :',
      'Qui tu *Embrasses 💋*, qui tu *Maries 💍*, et qui tu *Élimines 💀* ?',
      'Une fois le choix annoncé dans le chat, tape *suivant* (ou *fait*) pour passer au joueur suivant !',
    ],
  },
  tupreferes: {
    title: '⚖️ TU PRÉFÈRES ? (Édition Hot & Dilemmes)',
    rules: [
      'Tout le groupe peut jouer librement dès que quelqu’un tape *prêt* !',
      'Le bot propose deux choix fous ou pimentés (*A* ou *B*).',
      'Chacun vote *A* ou *B* dans le chat pendant 35 secondes (ou tapez `!skip` pour clore plus tôt).',
      'Le bot affiche les pourcentages du groupe et passe au dilemme suivant !',
    ],
  },
  loupgarou: {
    title: '🐺 LOUP-GAROU DE THIERCELIEUX',
    rules: [
      'Il faut *au moins 4 joueurs* inscrits (`moi` / `je joue`) avant qu’un inscrit tape *prêt* (idéal : 5 à 12 joueurs).',
      'Au démarrage, Yuri envoie à chacun son *rôle secret en message privé (MP)* : 🐺 Loup-Garou, 🔮 Voyante, 🧪 Sorcière, 🏹 Chasseur, 🛡️ Garde, 🧑‍🌾 Villageois.',
      '🌙 *La Nuit* : les rôles spéciaux agissent *en privé avec Yuri* (les Loups choisissent leur victime, la Voyante espionne, la Sorcière sauve ou empoisonne).',
      '☀️ *Le Jour* : Yuri annonce les morts du matin dans le groupe, tout le monde débat puis vote (`1`, `2`… ou `@mention`) pour éliminer un suspect !',
      '🏆 Le Village gagne quand tous les Loups sont éliminés ; les Loups gagnent quand ils sont aussi nombreux que les villageois (+2 pts aux vainqueurs).',
    ],
  },
};

export function formatRulesMessage(gameKey) {
  const entry = GAME_RULES[gameKey];
  if (!entry) return null;
  const bullets = entry.rules.map((line) => `• ${line}`).join('\n');
  return `📖 *Règles — ${entry.title}*\n\n${bullets}`;
}
