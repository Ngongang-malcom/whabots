import { config } from '../config.js';

const p = config.prefix;

export const GAME_RULES = {
  quiz: {
    title: '🎯 QUIZ & CULTURE GÉNÉRALE',
    rules: [
      'Des questions à choix multiples (A, B, C, D) s’enchaînent sur des thèmes variés.',
      'Pour répondre, tape simplement la lettre (*A*, *B*, *C* ou *D*) ou la réponse complète dans le chat.',
      'Le premier joueur à trouver remporte *10 pts + un bonus de rapidité* (jusqu’à +5 pts) !',
      `Bloqué ? Tape *${p}indice* pour activer un *joker 50/50* (élimine 2 mauvaises réponses).`,
      `Commandes en jeu : *${p}indice*, *${p}skip* (passer), *${p}stop* (arrêter).`,
    ],
  },
  devinette: {
    title: '🧩 DEVINETTES',
    rules: [
      'Le bot pose une énigme : écris directement ta proposition dans le groupe (sans préfixe).',
      'Les accents, majuscules, articles (*le/la/un/une*) et petites fautes de frappe sont tolérés.',
      'Le premier à trouver gagne *15 pts + bonus de rapidité*.',
      `Tu peux demander jusqu’à 2 indices progressifs avec *${p}indice*.`,
      `Commandes en jeu : *${p}indice*, *${p}skip*, *${p}stop*.`,
    ],
  },
  pendu: {
    title: '🪢 LE PENDU',
    rules: [
      'Un mot secret est caché par des tirets (`_ _ _ _ _`) avec son thème affiché.',
      'Tout le groupe a *6 vies* ❤️ au total pour le trouver.',
      'Propose *une seule lettre* (ex: `A`) pour gagner *+3 pts* si elle est dans le mot, ou tente directement le *mot complet* (*+20 pts* si juste, -1 vie si faux).',
      `Tape *${p}indice* pour révéler une lettre cachée.`,
    ],
  },
  anagramme: {
    title: '🔤 ANAGRAMMES EXPRESS',
    rules: [
      'Les lettres d’un mot français sont mélangées (ex: `O L C H A O T C`).',
      'Le premier joueur qui tape le bon mot dans le chat remporte *12 pts + bonus de rapidité* !',
      'Tu as *30 secondes* par manche.',
      `Tape *${p}indice* pour voir la première et la dernière lettre du mot.`,
    ],
  },
  calcul: {
    title: '🧮 CALCUL MENTAL EXPRESS',
    rules: [
      'Le bot envoie une opération mathématique (addition, soustraction, multiplication…).',
      'Le premier joueur qui envoie le bon résultat exact gagne *10 pts + bonus de rapidité* !',
      'Tu as *20 secondes* par calcul.',
      `Tu peux choisir le niveau au lancement : *${p}calcul facile*, *${p}calcul normal* ou *${p}calcul difficile*.`,
    ],
  },
  morpion: {
    title: '❌⭕ MORPION (TIC-TAC-TOE)',
    rules: [
      'Aligner *3 symboles identiques* (❌ ou ⭕) en ligne, en colonne ou en diagonale pour gagner.',
      'À ton tour, tape simplement le *chiffre de la case (1 à 9)* où tu veux jouer.',
      'Le gagnant remporte *+25 pts* au classement du groupe !',
      `En solo (*${p}morpion*), tu affrontes l’IA du bot. En duel (*${p}morpion @ami*), tu défies un membre du groupe.`,
    ],
  },
  voa: {
    title: '🔥 ACTION OU VÉRITÉ (Édition Hot)',
    rules: [
      'Il faut *au moins 2 joueurs* inscrits avant de lancer la partie.',
      `Pour t’inscrire, tape simplement *moi* (ou *je joue* / *${p}rejoindre*).`,
      'Une fois tous les joueurs inscrits, tape *prêt* (ou *go*) pour commencer !',
      'À ton tour, choisis entre *vérité*, *action* ou *hasard* (200 questions hot 18+ en base de données !).',
      `Une fois le défi fait ou la vérité avouée, tape *suivant* (ou *fait*) pour passer au joueur suivant, ou *${p}stop* pour arrêter.`,
    ],
  },
};

export function formatRulesMessage(gameKey) {
  const entry = GAME_RULES[gameKey];
  if (!entry) return null;
  const bullets = entry.rules.map((line) => `• ${line}`).join('\n');
  return `📖 *Règles — ${entry.title}*\n\n${bullets}`;
}
