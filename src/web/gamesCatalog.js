export const GAME_CATEGORIES = [
  { id: 'all', label: 'Tous', count: 40 },
  { id: 'hot', label: 'Hot & Soirée 18+', count: 13 },
  { id: 'culture', label: 'Culture & Mots', count: 17 },
  { id: 'bluff', label: 'Bluff & Duels', count: 10 },
];

export const GAMES_CATALOG = [
  // Hot & Soirée 18+ (13)
  { num: 1, category: 'hot', ruleKey: 'voa', name: 'Action ou Vérité 18+', cmd: 'voa', desc: 'Vote du groupe, Jokers et gages de pénalité.' },
  { num: 2, category: 'hot', ruleKey: 'jenaijamais', name: 'Je n’ai jamais (Hot)', cmd: 'jnj [nb]', desc: 'Vote oui ou non sur des aveux pimentés.' },
  { num: 3, category: 'hot', ruleKey: 'quiest', name: 'Qui est le plus susceptible…', cmd: 'qui [nb]', desc: 'Vote par numéro ou @mention.' },
  { num: 4, category: 'hot', ruleKey: 'kmk', name: 'Kiss / Marry / Kill', cmd: 'kmk', desc: 'Embrasser, marier ou éliminer parmi trois choix.' },
  { num: 5, category: 'hot', ruleKey: 'tupreferes', name: 'Tu préfères ? (Hot)', cmd: 'tp [nb]', desc: 'Dilemmes pimentés, vote A ou B.' },
  { num: 15, category: 'hot', ruleKey: 'confession', name: 'Confessions Anonymes 18+', cmd: 'confession', desc: 'Secret envoyé en MP, le groupe devine l’auteur.' },
  { num: 16, category: 'hot', ruleKey: 'bouteille', name: 'La Bouteille Hot', cmd: 'bouteille', desc: 'Tire un duo H×F pour un défi chaud à deux.' },
  { num: 17, category: 'hot', ruleKey: 'compatibilite', name: 'Compatibilité au Lit', cmd: 'compat [@ami]', desc: 'Test secret en MP et podium des duos en %.' },
  { num: 18, category: 'hot', ruleKey: 'flag', name: 'Green Flag / Red Flag 18+', cmd: 'flag [nb]', desc: 'Vote green ou red sur des comportements.' },
  { num: 19, category: 'hot', ruleKey: 'chrono', name: 'Chrono Express Hot', cmd: 'chrono', desc: 'Citer 3 réponses chaudes en 25 secondes.' },
  { num: 31, category: 'hot', ruleKey: 'proces', name: 'Le Procès Hot', cmd: 'proces', desc: 'Accusation coquine, vote Coupable ou Innocent et gage.' },
  { num: 32, category: 'hot', ruleKey: 'thermo', name: 'Thermomètre du Désir', cmd: 'thermo', desc: 'Degré d’audace secret (1 à 10) en MP à deviner.' },
  { num: 33, category: 'hot', ruleKey: 'match', name: 'Match Secret', cmd: 'match', desc: 'Crush secret en MP, seuls les matchs mutuels sont révélés.' },

  // Culture, Musique & Mots (17)
  { num: 6, category: 'culture', ruleKey: 'quiz', name: 'Quiz Afrique, Cameroun & IA', cmd: 'quiz [thème|ms]', desc: 'QCM variés, thème libre IA et mode Mort Subite.' },
  { num: 7, category: 'culture', ruleKey: 'devinette', name: 'Devinettes', cmd: 'devinette [nb]', desc: 'Énigmes chronométrées avec indices progressifs.' },
  { num: 8, category: 'culture', ruleKey: 'pendu', name: 'Le Pendu', cmd: 'pendu', desc: 'Deviner le mot lettre par lettre en 6 vies.' },
  { num: 9, category: 'culture', ruleKey: 'anagramme', name: 'Anagrammes Express', cmd: 'anagramme [nb]', desc: 'Remettre les lettres mélangées dans l’ordre.' },
  { num: 10, category: 'culture', ruleKey: 'calcul', name: 'Calcul Mental Express', cmd: 'calcul [niveau]', desc: 'Opérations rapides, le premier juste marque.' },
  { num: 21, category: 'culture', ruleKey: 'blindtest', name: 'Blind Test Afro & 237', cmd: 'blindtest [nb]', desc: 'Makossa, Bikutsi, Rap et Afrobeats à reconnaître.' },
  { num: 22, category: 'culture', ruleKey: 'justeprix', name: 'Le Juste Prix 237', cmd: 'justeprix [nb]', desc: 'Estimer le prix en FCFA avec indices Plus / Moins.' },
  { num: 23, category: 'culture', ruleKey: 'qpc', name: 'Questions pour un Champion', cmd: 'qpc', desc: '4 manches croissantes avec élimination progressive.' },
  { num: 24, category: 'culture', ruleKey: 'motus', name: 'Motus Express', cmd: 'motus', desc: 'Mot de 5 à 7 lettres en 6 essais.' },
  { num: 26, category: 'culture', ruleKey: 'motsinterdits', name: 'Mots Interdits', cmd: 'motsinterdits', desc: 'Faire deviner un mot sans prononcer les mots tabous.' },
  { num: 27, category: 'culture', ruleKey: 'emojimystere', name: 'Emoji Mystère', cmd: 'emojimystere', desc: 'Deviner un film, lieu ou expression via des emojis.' },
  { num: 29, category: 'culture', ruleKey: 'memoire', name: 'Mémoire Express', cmd: 'memoire', desc: 'Mémoriser une suite d’emojis pendant 12 secondes.' },
  { num: 30, category: 'culture', ruleKey: '2verites', name: 'Deux Vérités, un Mensonge', cmd: '2verites', desc: 'Repérer la seule affirmation fausse parmi trois.' },
  { num: 34, category: 'culture', ruleKey: 'bac', name: 'Baccalauréat Express', cmd: 'bac', desc: 'Trouver 3 mots commençant par la lettre tirée.' },
  { num: 35, category: 'culture', ruleKey: 'chaine', name: 'Chaîne de Mots', cmd: 'chaine', desc: 'Chaque mot commence par la dernière lettre du précédent.' },
  { num: 36, category: 'culture', ruleKey: 'bombe', name: 'La Bombe', cmd: 'bombe', desc: 'Trouver un mot contenant la syllabe en moins de 15s.' },
  { num: 37, category: 'culture', ruleKey: 'paroles', name: 'Finis les Paroles', cmd: 'paroles', desc: 'Compléter les paroles manquantes d’un refrain.' },

  // Bluff, Duels & Tournois (10)
  { num: 11, category: 'bluff', ruleKey: 'morpion', name: 'Morpion 1v1 ou Solo', cmd: 'morpion [@ami]', desc: 'Grille 3×3 classique en duel ou contre Yuri.' },
  { num: 12, category: 'bluff', ruleKey: 'puissance4', name: 'Puissance 4 1v1 ou Solo', cmd: 'p4 [@ami]', desc: 'Aligner 4 jetons sur la grille 7×6.' },
  { num: 13, category: 'bluff', ruleKey: 'loupgarou', name: 'Loup-Garou', cmd: 'lg', desc: 'Rôles secrets en MP (Voyante, Sorcière, Cupidon, Salvateur).' },
  { num: 14, category: 'bluff', ruleKey: 'infiltre', name: 'L’Infiltré', cmd: 'infiltre', desc: 'Mots secrets en MP, un indice chacun et vote.' },
  { num: 20, category: 'bluff', ruleKey: 'tournoi', name: 'Mini-Tournoi Multi-Jeux', cmd: 'tournoi', desc: '5 épreuves, demi-finales Bo5 et finale Bo7.' },
  { num: 25, category: 'bluff', ruleKey: 'bluff', name: 'Duel de Bluff (Vrai/Faux)', cmd: 'bluff', desc: 'Affirmation en MP, piéger le groupe pour marquer.' },
  { num: 28, category: 'bluff', ruleKey: 'cadavre', name: 'Cadavre Exquis', cmd: 'cadavre', desc: 'Écrire une histoire collective phrase par phrase.' },
  { num: 38, category: 'bluff', ruleKey: 'des', name: 'Dés Menteurs', cmd: 'des', desc: '3 dés secrets en MP, enchères et accusations.' },
  { num: 39, category: 'bluff', ruleKey: 'pfc', name: 'Pierre-Feuille-Ciseaux', cmd: 'pfc [@ami]', desc: 'Duel Bo3 contre Yuri ou un ami en MP.' },
  { num: 40, category: 'bluff', ruleKey: 'quitte', name: 'Quitte ou Double', cmd: 'quitte [mise|tout]', desc: 'Mise tes vrais points sur 5 paliers Vrai/Faux (jusqu’à ×32) ou perds ta mise.' },
];
