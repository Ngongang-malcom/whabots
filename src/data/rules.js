import { config } from '../config.js';

const p = config.prefix;

export const GAME_RULES = {
  quiz: {
    title: '🎯 QUIZ & CULTURE GÉNÉRALE',
    rules: [
      'Des questions à choix multiples (A, B, C, D) s’enchaînent sur des thèmes variés.',
      'Pour répondre, tape simplement la lettre (*A*, *B*, *C* ou *D*) ou la réponse complète dans le chat.',
      'Le premier joueur à trouver remporte *2 pts* (si rapide sans indice) ou *1 pt* — et *+1 XP bonus éclair* s’il répond en moins de 5 secondes ⚡ !',
      '💀 *Mode Mort Subite* (`!quiz mortsubite` ou `!quiz ms`) : la moindre erreur t’élimine pour tout le reste de la partie !',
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
      'Jeu réservé aux adultes (18+). Il faut *au moins 2 joueurs* inscrits avant de lancer la partie.',
      `Pour t’inscrire, tape simplement *moi* (ou *je joue* / *${p}rejoindre*), puis *prêt* (ou *go*).`,
      'À ton tour, choisis entre *vérité*, *action* ou *hasard* (245+ questions & défis hot 18+ en base !).',
      '🚫 *Interdiction de choisir Vérité 2 fois de suite* (mais tu peux enchaîner *Action* autant de fois que tu veux 🔥).',
      'Quand une action ou vérité demande de mentionner quelqu’un du groupe, choisis une personne *du sexe opposé* !',
      '✅ *Vote de validation du groupe* : dès 3+ inscrits, il faut *2 validations* du groupe (`valide`) pour valider le défi (1 validation à 2 joueurs).',
      '🛡️ Tu peux taper `passe` ou `refus` à tout moment : le tour passe au joueur suivant, sans gage. Deux votes `non valide` annulent aussi le défi sans pénalité.',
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
    title: '🐺 LOUP-GAROU — COMMENT JOUER ? (Super simple !)',
    rules: [
      '🎯 *Le but :* 2 équipes secrètes ! Les *🐺 Loups* se cachent parmi les *🧑‍🌾 Villageois* et essaient d’éliminer tout le monde. Les *Villageois* doivent démasquer et éliminer tous les Loups !',
      '1️⃣ *Inscriptions :* minimum *4 joueurs* tapent `moi`, puis un inscrit tape `prêt`. Yuri envoie à chacun son *rôle secret en message privé* (garde-le secret !).',
      '2️⃣ *🌙 La Nuit (en privé) :* seuls les joueurs qui reçoivent un message privé de Yuri répondent par un *chiffre*. Les autres ne font rien et attendent le matin !',
      '3️⃣ *☀️ Le Jour (dans le groupe) :* Yuri annonce qui a été éliminé cette nuit. Tout le monde discute, accuse, bluffe… puis chacun tape le *chiffre* (ex: `2`) de la personne qu’il soupçonne !',
      '🎭 *Les rôles :* 🐺 *Loup* • 🔮 *Voyante* • 🧪 *Sorcière* • 🏹 *Chasseur* • 🛡️ *Salvateur* (dès 7 j., protège 1 personne/nuit) • 💘 *Cupidon* (dès 8 j., lie 2 amoureux à la vie à la mort) • 👧 *Petite Fille* (dès 9 j., espionne les Loups) • 🧑‍🌾 *Villageois*.',
    ],
  },
  infiltre: {
    title: '🕵️‍♂️ L’INFILTRÉ — COMMENT JOUER ? (Super simple !)',
    rules: [
      '🎯 *Le principe :* les Civils reçoivent tous le *même mot secret en MP* (ex: _Ferrari_), et *l’Infiltré* reçoit un mot proche (ex: _Lamborghini_) tout en *sachant qu’il est l’Infiltré* et qu’il doit bluffer !',
      '1️⃣ *Inscriptions :* minimum *3 joueurs* tapent `moi`, puis un inscrit tape `prêt`. Yuri envoie à chacun son mot secret en message privé !',
      '2️⃣ *🗣️ Tour des indices :* Yuri appelle chaque joueur un par un pour donner *1 indice court* (1 à 4 mots) sur son mot, sans jamais le prononcer.',
      '3️⃣ *⚖️ Débat & Vote :* Yuri récapitule tous les indices. Débattez puis votez par *chiffre* (ex: `2`) ou `@mention` pour éliminer le suspect !',
      '🏆 *Victoire :* les Civils gagnent dès que l’Infiltré est éliminé ; l’Infiltré gagne s’il survit jusqu’aux 2 derniers joueurs (+2 pts aux vainqueurs).',
    ],
  },
  confession: {
    title: '💌 CONFESSIONS ANONYMES 18+',
    rules: [
      'Jeu réservé aux adultes (18+). Il faut *au moins 3 joueurs* inscrits (`moi`) avant qu’un inscrit tape `prêt`.',
      'Yuri envoie un *message privé* à chacun : partage une confession si tu le souhaites, ou réponds `passe` (90s).',
      'Les textes sont publiés sans nom, mais un détail peut permettre de reconnaître l’auteur ; une bonne déduction le révèle. Évite les noms et détails identifiants.',
      'Chacun vote par *chiffre* ou `@mention` pour deviner qui l’a écrite (+1 pt par bonne déduction). Aucune confession n’est publiée si tu passes.',
    ],
  },
  bouteille: {
    title: '🍾 LA BOUTEILLE HOT',
    rules: [
      'Jeu réservé aux adultes (18+). Il faut *au moins 2 joueurs* inscrits (`moi`) avant de taper `prêt`.',
      'Yuri fait tourner la bouteille et désigne *un duo* (2 joueurs) + un défi ou aveu chaud à deux !',
      'Un duo peut passer sans justification ni gage. Tapez `valide` ou `suivant` pour relancer la bouteille.',
    ],
  },
  compatibilite: {
    title: '🔥 COMPATIBILITÉ AU LIT (Toutes combinaisons ♂️ × ♀️)',
    rules: [
      'Ouvert à tous les inscrits (`moi H` / `moi F`, minimum *1 Homme ♂️ + 1 Femme ♀️*) avant de taper `prêt` (ou `!compat @ami` pour un duel direct).',
      'Yuri envoie *en privé* les mêmes 5 questions chaudes (A/B/C/D) à tous les participants.',
      'Yuri mélange ensuite *toutes les combinaisons Homme × Femme possibles*, révèle le *% de compatibilité* de chaque manche et couronne le *Podium des Couples* !',
    ],
  },
  flag: {
    title: '🚦 GREEN FLAG / RED FLAG 18+',
    rules: [
      'Ouvert à tout le groupe dès que quelqu’un tape `prêt` !',
      'Yuri propose des situations chaudes ou comportements intimes.',
      'Chacun vote `green` (🟢 J’adore / ça m’excite) ou `red` (🔴 Tue-l’amour) pendant 35s !',
    ],
  },
  chrono: {
    title: '⚡ CHRONO EXPRESS HOT (Cite 3…)',
    rules: [
      'Il faut *au moins 2 joueurs* inscrits (`moi`) avant de taper `prêt`.',
      'À chaque tour, Yuri désigne un joueur qui a *25 secondes* pour citer 3 réponses chaudes dans le chat !',
      'Un autre joueur tape `valide` (✅ +1 pt) ou `rate` (❌) pour passer au joueur suivant.',
    ],
  },
  tournoi: {
    title: '🏟️ MINI-TOURNOI MULTI-JEUX (QUALIFS + DÉPARTAGES + PHASES FINALES)',
    rules: [
      'Il faut *au moins 4 joueurs* inscrits (`moi`) avant qu’un inscrit tape `prêt` (ou `go`).',
      '🟢 *Phase 1 — Qualifications Multi-Jeux (5 manches = 5 jeux différents)* : tout le monde joue sur *Quiz*, *Calcul*, *Anagramme*, *Blind Test Afro* et *Devinette* pour établir le classement !',
      '⚡ *Épreuves de Départage* : en cas d’égalité de points pour la qualification (Top 4), Yuri lance automatiquement des *manches de départage Multi-Jeux* entre les ex-æquo (zéro tirage au sort) !',
      '🔥 *Phase 2 — Duels 1v1 Multi-Jeux* : Demi-finales (#1 vs #4, #2 vs #3 en *3 pts gagnants*) → *🥉 Petite Finale (3e place)* → *🏆 Grande Finale en 4 pts gagnants* + *Départage au Plus Proche (Juste Prix FCFA)* à balle de match décisive !',
      '🏆 *Podium récompensé :* 🥇 *+3 pts & Trophée 🏟️* • 🥈 *+2 pts* • 🥉 *+1 pt* !',
    ],
  },
  blindtest: {
    title: '🎵 BLIND TEST AFRO & CAMEROUN',
    rules: [
      'Yuri envoie des paroles cultes ou un indice sur un hit Afro, Makossa, Bikutsi, Rap, Afrobeats ou Coupé-Décalé.',
      'Le premier joueur qui tape le nom de *l’Artiste* ou le *Titre* du son remporte *2 pts* (si rapide sans indice) ou *1 pt* !',
      `Tape *${p}indice* si tout le groupe sèche.`,
    ],
  },
  justeprix: {
    title: '💰 LE JUSTE PRIX 237 (en FCFA)',
    rules: [
      'Yuri présente un article du quotidien au Cameroun (marché, street-food, transport, tech…).',
      'Envoie un montant en *FCFA* dans le chat (ex: `2500`).',
      'Yuri répond en direct *📈 C’est PLUS !* ou *📉 C’est MOINS !* (et *🔥 Tu brûles !* quand tu es tout près).',
      'Le premier à tomber sur le juste prix remporte *+2 pts* !',
    ],
  },
  qpc: {
    title: '🏆 QUESTIONS POUR UN CHAMPION (4 Manches Éliminatoires)',
    rules: [
      'Il faut *au moins 2 joueurs* inscrits (`moi`) avant qu’un inscrit tape `prêt`.',
      'La compétition se joue en *4 manches à difficulté croissante* (Facile → Normal → Difficile → Face-à-Face Final).',
      '💀 À la fin de chaque manche (tant qu’il reste plus de 2 joueurs), le joueur avec le plus petit score est *éliminé* !',
      'Le survivant final remporte *+3 pts* (*+9 XP*) !',
    ],
  },
  motus: {
    title: '🟩 MOTUS EXPRESS (🟩🟨⬛)',
    rules: [
      'Un mot secret de *5 à 7 lettres* est caché, avec sa *1re lettre* et un indice révélés.',
      'Le groupe dispose de *6 essais* pour trouver le mot.',
      'À chaque mot proposé de la bonne longueur : 🟩 = bien placée, 🟨 = mal placée, ⬛ = absente.',
      'Celui qui trouve le mot exact rafle *+2 pts* (*+4 XP*) !',
    ],
  },
  bluff: {
    title: '🎭 DUEL DE BLUFF — VRAI OU FAUX',
    rules: [
      'Il faut *au moins 3 joueurs* inscrits (`moi`) avant qu’un inscrit tape `prêt`.',
      'À son tour, le joueur désigné envoie *en privé à Yuri* une affirmation sur lui en commençant par `vrai` ou `faux` (ex: `faux J’ai déjà dormi au poste`).',
      'Yuri publie l’affirmation dans le groupe : tous les autres votent *`vrai`* ou *`faux`* !',
      'Ceux qui devinent juste gagnent *+1 pt*, et si le bluffeur piège au moins la moitié des votants, il gagne *+2 pts* !',
    ],
  },
  motsinterdits: {
    title: '🚫 MOTS INTERDITS',
    rules: [
      'Il faut *au moins 2 joueurs* inscrits (`moi`) avant de taper `prêt` (5 manches par défaut, jusqu’à 30 avec `!motsinterdits 10`).',
      'Yuri envoie le *mot secret + 3 mots interdits en MP* à l’orateur du tour (jamais dans le groupe).',
      'L’orateur donne des indices dans le groupe sans prononcer de mot interdit : le premier qui devine gagne *+2 pts* et l’orateur *+1 pt* !',
    ],
  },
  emojimystere: {
    title: '🧩 EMOJI MYSTÈRE',
    rules: [
      'Yuri affiche une suite d’emojis représentant un film, une série, un artiste, un pays ou un plat (5 manches par défaut, jusqu’à 30 avec `!emojimystere 10`).',
      'Écris directement ta réponse dans le groupe pendant 45 secondes (tape `!indice` si tu bloques ou `!skip` pour passer).',
      'Le premier joueur qui trouve gagne *+2 pts* et on passe automatiquement à la manche suivante !',
    ],
  },
  cadavre: {
    title: '📖 CADAVRE EXQUIS',
    rules: [
      'Il faut *au moins 2 joueurs* inscrits (`moi`) avant qu’un inscrit tape `prêt`.',
      'Chaque joueur ajoute à son tour une phrase de 4 à 180 caractères.',
      'Yuri assemble toutes les phrases en une histoire absurde.',
      'Chaque participation rapporte *+1 pt*.',
    ],
  },
  memoire: {
    title: '🧠 MÉMOIRE EXPRESS',
    rules: [
      '5 manches par défaut (jusqu’à 30 avec `!memoire 10`) : Yuri affiche une suite d’emojis pendant 12 secondes puis la supprime automatiquement !',
      'Reproduis ensuite exactement la même suite dans l’ordre (⏳ 45s).',
      'Le premier joueur qui réussit gagne *+2 pts* et on passe à la manche suivante.',
    ],
  },
  '2verites': {
    title: '🎭 DEUX VÉRITÉS, UN MENSONGE',
    rules: [
      'Il faut *au moins 2 joueurs* inscrits (`moi`) avant de taper `prêt`. Tout le monde passe à tour de rôle !',
      'Le joueur du tour envoie ses *2 vérités + 1 mensonge en MP* à Yuri (avec `M:` devant le mensonge).',
      'Yuri mélange les 3 phrases dans le groupe et les autres votent `1`, `2` ou `3` : *+2 pts* pour ceux qui démasquent le mensonge, *+1 pt* à l’auteur par joueur piégé !',
    ],
  },
  proces: {
    title: '⚖️🔥 LE PROCÈS HOT',
    rules: [
      'Inscris-toi avec *moi* (min 2 joueurs) puis lance avec *prêt*.',
      'À chaque manche, un accusé reçoit un dossier compromettant.',
      'Le groupe vote *coupable* 🔥 ou *innocent* 😇 en 25 secondes.',
      'Si coupable : gage hot pour l’accusé (+1 pt aux accusateurs). Sinon : +2 pts à l’accusé !',
    ],
  },
  thermo: {
    title: '🌡️🔥 THERMOMÈTRE DU DÉSIR',
    rules: [
      'Inscris-toi avec *moi* (min 2 joueurs) puis lance avec *prêt*.',
      'Le Maître du Thermo choisit secrètement un niveau de *1 à 10* en MP.',
      'Les autres devinent le chiffre dans le groupe (+3 pts si exact, +2 pts au plus proche).',
    ],
  },
  match: {
    title: '💌🔥 MATCH SECRET',
    rules: [
      'Inscris-toi avec *moi* (min 3 joueurs) puis lance avec *prêt*.',
      'Chacun choisit secrètement un crush du groupe en MP.',
      'Seuls les *matchs mutuels* sont révélés publiquement (*+3 pts* chacun) !',
    ],
  },
  bac: {
    title: '🗺️ BACCALAURÉAT EXPRESS',
    rules: [
      'Yuri tire une lettre et 3 catégories.',
      'Le premier qui envoie 3 mots commençant par cette lettre (séparés par des virgules ou espaces) gagne *+2 pts*.',
    ],
  },
  chaine: {
    title: '🔗 CHAÎNE DE MOTS',
    rules: [
      'Inscris-toi avec *moi* (min 2 joueurs) puis lance avec *prêt*.',
      'Donne un mot valide commençant par la *dernière lettre* du mot précédent en moins de 20s.',
      'Pas de répétition ! Le dernier survivant gagne *+4 pts*.',
    ],
  },
  bombe: {
    title: '💣 LA BOMBE',
    rules: [
      'Inscris-toi avec *moi* (min 2 joueurs) puis lance avec *prêt*.',
      'Écris un mot d’au moins 4 lettres contenant la syllabe imposée en moins de 15s.',
      'Si le chrono explose, tu es éliminé ! Le dernier survivant gagne *+4 pts*.',
    ],
  },
  paroles: {
    title: '🎤 FINIS LES PAROLES',
    rules: [
      'Yuri affiche le début d’un refrain connu avec un blanc *___*.',
      'Le premier qui complète les paroles manquantes gagne *+2 pts*.',
    ],
  },
  des: {
    title: '🎲 DÉS MENTEURS',
    rules: [
      'Inscris-toi avec *moi* (min 2 joueurs) puis lance avec *prêt*.',
      'Chaque joueur reçoit 3 dés secrets en MP.',
      'Annonce une enchère (`<quantité> <face>`, ex: `3 5`) ou crie *menteur* !',
      'Le perdant de la confrontation perd 1 dé. Le dernier joueur en jeu gagne *+5 pts*.',
    ],
  },
  pfc: {
    title: '🥊 PIERRE-FEUILLE-CISEAUX',
    rules: [
      'Tape *!pfc* pour affronter Yuri en Bo3 dans le groupe.',
      'Ou *!pfc @ami* pour un duel en Bo3 (coups envoyés en MP à Yuri).',
    ],
  },
  quitte: {
    title: '🪙 QUITTE OU DOUBLE (HARDCORE)',
    rules: [
      'Mise entre *1 et 5 vrais points* maximum : `!quitte 3`, `!quitte 5` ou `!quitte max`.',
      '5 paliers de questions Vrai/Faux très difficiles (⏳ 20s par question) : il faut réussir *au moins 2 paliers d’affilée* pour commencer à gagner (`×1.5`, `×2`, `×3`, jusqu’à `×5` !).',
      'Écris *encaisser* pour sécuriser ta cagnotte ; une seule erreur et tu perds réellement ta mise.',
    ],
  },
  pari: {
    title: '🎰 PARI DE GROUPE & DUEL À MISE',
    rules: [
      'Table de groupe : `!pari 5` (Roulette Rouge/Noir), `!pari 5 des` (Pair/Impair) ou `!pari 5 @Ami1 @Ami2` (Pronostic Duel). Les gagnants se partagent 100 % de la cagnotte !',
      'Duel à Mise 1v1 : `!duel 10 @Ami` (ou `!pari 10 @Ami`). Les deux joueurs misent leurs vrais points et s’affrontent en 3 manches de rapidité (Calcul, Vrai/Faux, Anagramme) : le meilleur rafle toute la cagnotte !',
      'Remboursement automatique si le défi est refusé ou si la partie est annulée (`!stop`).',
    ],
  },
};

export function formatRulesMessage(gameKey) {
  const entry = GAME_RULES[gameKey];
  if (!entry) return null;
  const bullets = entry.rules.map((line) => `• ${line}`).join('\n');
  return `📖 *Règles — ${entry.title}*\n\n${bullets}`;
}
