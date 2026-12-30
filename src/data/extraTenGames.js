/**
 * Banques de données pour les 10 nouveaux jeux (#31 à #40) :
 * - #31 Le Procès Hot (!proces)
 * - #32 Thermomètre du Désir (!thermo)
 * - #33 Match Secret (!match)
 * - #34 Baccalauréat Express (!bac)
 * - #35 Chaîne de Mots (!chaine)
 * - #36 La Bombe (!bombe)
 * - #37 Finis les Paroles (!paroles)
 * - #38 Dés Menteurs (!des)
 * - #39 Pierre-Feuille-Ciseaux (!pfc)
 * - #40 Quitte ou Double (!quitte)
 */

export const PROCES_SCENARIOS = [
  'avoir envoyé un vocal un peu trop chaud dans le mauvais groupe WhatsApp à 2h du matin.',
  'avoir liké une photo vieille de 3 ans en plein stalking nocturne.',
  'avoir ghosté quelqu’un juste après avoir promis « on se voit ce week-end sans faute ».',
  'avoir gardé le numéro de son ex enregistré sous « Livreur Pizza ».',
  'avoir fait semblant de dormir pour éviter de parler après un moment intime.',
  'avoir envoyé « Tu me manques » à trois personnes différentes le même soir.',
  'avoir regardé le téléphone de son/sa partenaire pendant qu’il/elle était sous la douche.',
  'avoir menti sur son « body count » pour paraître plus sage devant le groupe.',
  'avoir accepté un date juste pour manger gratuitement au restaurant.',
  'avoir déjà fantasmé sur un(e) ami(e) proche pendant une soirée arrosée.',
  'avoir supprimé des messages compromettants juste avant de prêter son téléphone.',
  'avoir dit « je suis déjà en route » alors qu’il/elle sortait à peine du lit.',
  'avoir préféré donner une fourchette plutôt qu’un chiffre exact sur un sujet intime.',
  'avoir imaginé un triangle amoureux fictif digne d’une série, sans vouloir le vivre en vrai.',
];

export const PROCES_GAGES = [
  'Envoie un emoji 💋 en MP à la personne que tu trouves la plus dangereusement séduisante ici.',
  'Fais un compliment ultra chaud (mais élégant) à la personne qui a voté Coupable en premier.',
  'Avoue en une phrase ton dernier mensonge amoureux ou perds 1 point de dignité devant le groupe.',
  'Écris en majuscules : « JE SUIS UN DANGER PUBLIC APRÈS MINUIT 🔥 » dans le groupe.',
  'Envoie un vocal de 5 secondes avec ta voix la plus grave/suave en disant « J’assume tout ».',
  'Change ton humeur du moment en donnant ton plus gros red flag personnel.',
];

export const THERMO_SCENARIOS = [
  'Un(e) inconnu(e) très attirant(e) te fixe droit dans les yeux et te sourit lentement en soirée.',
  'Ton crush t’envoie à 00h30 : « Tu dors ou tu es dispo pour une visite express ? ».',
  'On te propose un massage aux huiles chaudes à la bougie après une longue journée.',
  'Tu te retrouves bloqué(e) dans un ascenseur pendant 20 minutes avec la personne la plus sexy du groupe.',
  'Quelqu’un te murmure à l’oreille ce qu’il/elle aimerait te faire ce soir.',
  'Tu reçois un « T’étais incroyable hier soir… » alors que tu ne te souviens pas de tout.',
  'Un(e) ex te propose « une dernière fois, sans sentiments, juste pour le souvenir ».',
  'Tu découvres que quelqu’un du groupe a déjà fait un rêve très chaud sur toi.',
  'On te propose un jeu de strip-poker ou Action ou Vérité sans limite à deux.',
  'Tu reçois une photo très suggestive avec la légende : « Devines ce que je porte dessous… ».',
  'Ton crush te demande si tu préfères partager ton bodycount exact, une fourchette ou garder ce nombre privé.',
  'Tu peux proposer un fantasme romantique non explicite à explorer un jour, mais seulement si l’autre en a envie.',
  'Une série invente un triangle amoureux entre trois personnages fictifs et chacun doit choisir son rebondissement préféré.',
];

export const BAC_LETTERS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
];

export const BAC_CATEGORIES = [
  'Pays ou Ville',
  'Prénom',
  'Plat ou Fruit',
  'Animal',
  'Métier',
  'Artiste ou Star',
  'Objet du quotidien',
  'Marque célèbre',
];

export const CHAINE_STARTER_WORDS = [
  'PASSION',
  'CAMEROUN',
  'MYSTERE',
  'SOLEIL',
  'MUSIQUE',
  'CHOCOLAT',
  'PANTHERE',
  'VOYAGE',
  'ETOILE',
  'DIAMANT',
  'NUIT',
  'PLAGE',
  'AMOUR',
  'FLAMME',
];

export const BOMBE_SYLLABLES = [
  'MA', 'PA', 'BA', 'LA', 'RA', 'TA', 'CA', 'SA',
  'MO', 'CO', 'PO', 'SO', 'RO', 'LO', 'TO',
  'MI', 'TI', 'RI', 'LI', 'VI', 'DI',
  'CH', 'TR', 'PL', 'OU', 'ON', 'AN', 'EN', 'IN',
];

export const PAROLES_BANK = [
  {
    id: 'par-1',
    artist: 'Locko',
    title: 'Sawa Romance',
    lyric: '« Je veux te faire voyager, dans mon cœur t’installer, tu es ma… ___ »',
    answer: 'Sawa Romance',
    accepted: ['sawa romance', 'romance'],
  },
  {
    id: 'par-2',
    artist: 'Charlotte Dipanda',
    title: 'Coucou',
    lyric: '« Coucou, coucou, je viens prendre de tes nouvelles, comment tu… ___ »',
    answer: 'vas',
    accepted: ['vas', 'va'],
  },
  {
    id: 'par-3',
    artist: 'Fally Ipupa',
    title: 'Eloko Oyo',
    lyric: '« Eloko oyo, eloko oyo eza na… ___ »',
    answer: 'kati',
    accepted: ['kati', 'motema'],
  },
  {
    id: 'par-4',
    artist: 'Aya Nakamura',
    title: 'Djadja',
    lyric: '« Oh Djadja, y a pas moyen Djadja, j’suis pas ta… ___ »',
    answer: 'catin',
    accepted: ['catin'],
  },
  {
    id: 'par-5',
    artist: 'Ninho',
    title: 'Lettre à une femme',
    lyric: '« J’ai écrit une lettre à une femme, parce que j’ai peur de lui… ___ »',
    answer: 'dire',
    accepted: ['dire', 'parler'],
  },
  {
    id: 'par-6',
    artist: 'Dadju',
    title: 'Reine',
    lyric: '« J’ai trouvé la reine de mon château, celle qui me rend… ___ »',
    answer: 'fou',
    accepted: ['fou', 'marteau'],
  },
  {
    id: 'par-7',
    artist: 'Magic System',
    title: 'Premier Gaou',
    lyric: '« Premier gaou n’est pas gaou oh, c’est deuxième gaou qui est… ___ »',
    answer: 'niata',
    accepted: ['niata', 'gnata'],
  },
  {
    id: 'par-8',
    artist: 'Maître Gims',
    title: 'Bella',
    lyric: '« Elle répondait au nom de Bella, les gens du coin ne voulaient pas… ___ »',
    answer: 'la laisser',
    accepted: ['la laisser', 'd elle', 'delle'],
  },
  {
    id: 'par-9',
    artist: 'Burna Boy',
    title: 'Last Last',
    lyric: '« I need Igbo and Shayo, last last na everybody go chop… ___ »',
    answer: 'breakfast',
    accepted: ['breakfast'],
  },
  {
    id: 'par-10',
    artist: 'Tayc',
    title: 'Le Temps',
    lyric: '« Le temps efface tout, même les plus belles… ___ »',
    answer: 'histoires',
    accepted: ['histoires', 'promesses'],
  },
  {
    id: 'par-11',
    artist: 'Stanley Enow',
    title: 'Hein Père',
    lyric: '« Hein Père, tu connais déjà le… ___ »',
    answer: 'mbout',
    accepted: ['mbout', 'ndem'],
  },
  {
    id: 'par-12',
    artist: 'Koffi Olomide',
    title: 'Loi',
    lyric: '« Loi, loi, loi, ndombolo ya… ___ »',
    answer: 'solo',
    accepted: ['solo'],
  },
];

export const QUITTE_QUESTIONS = [
  { q: 'Le Cameroun possède deux langues officielles : le français et l’anglais.', answer: 'vrai', explain: 'Oui, français et anglais sont les deux langues officielles du Cameroun.' },
  { q: 'Le Mont Cameroun est le plus haut sommet d’Afrique.', answer: 'faux', explain: 'Faux ! C’est le Kilimandjaro (5 895 m) ; le Mont Cameroun culmine à 4 095 m.' },
  { q: 'Douala est la capitale politique du Cameroun.', answer: 'faux', explain: 'Faux ! La capitale politique est Yaoundé ; Douala est la capitale économique.' },
  { q: 'Le fleuve Sanaga est le plus long fleuve entièrement situé au Cameroun.', answer: 'vrai', explain: 'Vrai ! La Sanaga mesure environ 918 km.' },
  { q: 'Samuel Eto’o a remporté 4 fois le Ballon d’Or africain.', answer: 'vrai', explain: 'Vrai ! En 2003, 2004, 2005 et 2010.' },
  { q: 'L’océan Atlantique borde la ville de Kribi.', answer: 'vrai', explain: 'Vrai ! Kribi est une célèbre station balnéaire sur la côte atlantique.' },
  { q: 'Un triangle équilatéral possède exactement deux côtés égaux.', answer: 'faux', explain: 'Faux ! Un triangle équilatéral a ses 3 côtés égaux.' },
  { q: 'Le Soleil est une planète.', answer: 'faux', explain: 'Faux ! Le Soleil est une étoile.' },
  { q: 'En informatique, 1 octet est composé de 8 bits.', answer: 'vrai', explain: 'Vrai ! 1 octet = 8 bits.' },
  { q: 'La monnaie utilisée au Cameroun est le Franc CFA (XAF).', answer: 'vrai', explain: 'Vrai ! Le Franc CFA (BEAC / XAF).' },
  { q: 'Le cœur humain possède 4 cavités.', answer: 'vrai', explain: 'Vrai ! Deux oreillettes et deux ventricules.' },
  { q: 'L’eau bout à 80°C au niveau de la mer.', answer: 'faux', explain: 'Faux ! Elle bout à 100°C au niveau de la mer.' },
];
