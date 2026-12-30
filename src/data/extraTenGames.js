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
  // === SCIENCE, PHYSIQUE & BIOLOGIE (PIÈGES HARDCORE) ===
  { q: 'Une journée sur Vénus (rotation sur elle-même) est plus longue qu’une année sur Vénus (tour du Soleil).', answer: 'vrai', explain: 'Vrai ! Vénus met ~243 jours terrestres pour tourner sur elle-même contre ~225 jours pour faire le tour du Soleil.' },
  { q: 'Les requins sont plus anciens sur Terre que les arbres.', answer: 'vrai', explain: 'Vrai ! Les premiers requins datent d’environ 400 millions d’années, les arbres d’environ 350 millions d’années.' },
  { q: 'Le diamant est le seul minéral naturel composé uniquement de carbone pur.', answer: 'faux', explain: 'Faux ! Le graphite et la lonsdaléite sont aussi composés uniquement de carbone pur.' },
  { q: 'Une pieuvre possède exactement trois cœurs et neuf cerveaux.', answer: 'vrai', explain: 'Vrai ! Deux cœurs branchiaux, un cœur systémique, un cerveau central et un ganglion nerveux par bras.' },
  { q: 'Le son se propage plus vite dans l’air que dans l’eau.', answer: 'faux', explain: 'Faux ! Il va ~4,3 fois plus vite dans l’eau (~1 480 m/s) que dans l’air (~343 m/s).' },
  { q: 'À pression normale, l’eau chaude peut parfois geler plus vite que l’eau froide (effet Mpemba).', answer: 'vrai', explain: 'Vrai ! C’est l’effet Mpemba, nommé d’après l’élève tanzanien Erasto Mpemba (1963).' },
  { q: 'Le fer est le métal le plus abondant dans la croûte terrestre.', answer: 'faux', explain: 'Faux ! Dans la croûte terrestre, c’est l’aluminium (~8 %) devant le fer (~5 %).' },
  { q: 'Un être humain adulte possède moins d’os dans son corps qu’un nouveau-né.', answer: 'vrai', explain: 'Vrai ! ~270–300 os à la naissance qui fusionnent pour donner 206 os à l’âge adulte.' },
  { q: 'La planète Mercure est plus chaude en moyenne que la planète Vénus.', answer: 'faux', explain: 'Faux ! Malgré sa proximité au Soleil, Mercure n’a pas d’atmosphère : Vénus atteint ~465 °C en moyenne.' },
  { q: 'Les bananes sont naturellement légèrement radioactives à cause de leur potassium-40.', answer: 'vrai', explain: 'Vrai ! Une banane contient une trace infime et inoffensive de potassium-40 radioactif.' },
  { q: 'Le sang désoxygéné dans nos veines est réellement de couleur bleue.', answer: 'faux', explain: 'Faux ! Le sang humain est toujours rouge (rouge sombre sans oxygène) ; le bleu est une illusion optique de la peau.' },
  { q: 'En mathématiques, 1 est considéré comme un nombre premier.', answer: 'faux', explain: 'Faux ! Un nombre premier a exactement deux diviseurs distincts ; 1 n’en a qu’un seul.' },
  { q: 'Le point le plus éloigné du centre de la Terre est le sommet du Mont Everest.', answer: 'faux', explain: 'Faux ! C’est le volcan Chimborazo (Équateur) à cause du renflement équatorial de la Terre.' },
  { q: 'L’ADN humain partage environ 50 % à 60 % de gènes communs avec celui d’une banane.', answer: 'vrai', explain: 'Vrai ! Environ 50–60 % des gènes de base cellulaires sont conservés entre les humains et les plantes.' },
  { q: 'Le verre est techniquement un liquide très visqueux qui coule lentement au fil des siècles.', answer: 'faux', explain: 'Faux ! C’est un mythe tenace : le verre est un solide amorphe à température ambiante.' },
  { q: 'La lumière du Soleil met plus de 15 minutes pour atteindre la Terre.', answer: 'faux', explain: 'Faux ! Elle met environ 8 minutes et 20 secondes.' },
  { q: 'Il existe plus d’étoiles dans l’univers observable que de grains de sable sur toutes les plages de la Terre.', answer: 'vrai', explain: 'Vrai ! On estime ~10²² à 10²⁴ étoiles contre ~7,5 × 10¹⁸ grains de sable.' },
  { q: 'Les chauves-souris sont complètement aveugles.', answer: 'faux', explain: 'Faux ! Toutes les espèces de chauves-souris voient, certaines très bien en faible lumière.' },
  { q: 'La plus petite unité d’os du corps humain (l’étrier) se trouve dans l’oreille.', answer: 'vrai', explain: 'Vrai ! L’étrier mesure environ 3 millimètres.' },
  { q: 'La Grande Muraille de Chine est visible à l’œil nu depuis la Lune.', answer: 'faux', explain: 'Faux ! Les astronautes d’Apollo ont confirmé qu’elle est totalement invisible depuis la Lune.' },

  // === GÉOGRAPHIE & AFRIQUE / CAMEROUN (NIVEAU EXPERT) ===
  { q: 'L’université d’Oxford existait déjà avant la fondation de l’Empire aztèque.', answer: 'vrai', explain: 'Vrai ! Enseignement à Oxford dès 1096 ; fondation de Tenochtitlan (Aztèques) en 1325.' },
  { q: 'L’Afrique possède plus de pays que l’Asie.', answer: 'vrai', explain: 'Vrai ! L’Afrique compte 54 États reconnus par l’ONU contre 48 en Asie.' },
  { q: 'La capitale de l’Australie est Sydney.', answer: 'faux', explain: 'Faux ! C’est Canberra.' },
  { q: 'La plus longue frontière terrestre de la France se situe avec l’Espagne.', answer: 'faux', explain: 'Faux ! C’est avec le Brésil (730 km via la Guyane française).' },
  { q: 'Le lac Nyos au Cameroun est un lac de cratère volcanique qui a libéré un nuage mortel de CO₂ en 1986.', answer: 'vrai', explain: 'Vrai ! L’éruption limnique du 21 août 1986 a fait plus de 1 700 victimes.' },
  { q: 'Le Cameroun partage une frontière terrestre avec le Bénin.', answer: 'faux', explain: 'Faux ! Les 6 voisins du Cameroun sont : Nigeria, Tchad, RCA, Congo, Gabon et Guinée équatoriale.' },
  { q: 'La ville de Tombouctou se trouve au Niger.', answer: 'faux', explain: 'Faux ! Tombouctou se trouve au Mali.' },
  { q: 'Le Cameroun est devenu indépendant sous tutelle française le 1er janvier 1960, avant la plupart des autres colonies françaises d’Afrique.', answer: 'vrai', explain: 'Vrai ! Le 1er janvier 1960, premier pays d’Afrique francophone subsaharienne après la Guinée (1958).' },
  { q: 'L’Égypte possède plus de pyramides antiques que le Soudan.', answer: 'faux', explain: 'Faux ! Le Soudan (ancien royaume de Koush/Méroé) compte plus de 200 pyramides, contre ~118–138 en Égypte.' },
  { q: 'Le désert du Sahara est le plus grand désert du monde.', answer: 'faux', explain: 'Faux ! L’Antarctique (~14 millions km²) est un désert polaire plus grand que le Sahara (~9,2 millions km²).' },
  { q: 'Le fleuve Congo est le fleuve le plus profond du monde.', answer: 'vrai', explain: 'Vrai ! Il dépasse les 220 mètres de profondeur par endroits.' },
  { q: 'L’Alaska est à la fois l’État le plus à l’ouest et le plus à l’est des États-Unis.', answer: 'vrai', explain: 'Vrai ! Les îles Aléoutiennes traversent le 180e méridien, entrant dans l’hémisphère Est.' },
  { q: 'La République démocratique du Congo possède plus de fuseaux horaires que la Chine.', answer: 'vrai', explain: 'Vrai ! La RDC en a 2 (UTC+1 et UTC+2), alors que toute la Chine utilise un seul fuseau (UTC+8).' },
  { q: 'Le Cameroun compte exactement 8 régions administratives.', answer: 'faux', explain: 'Faux ! Le Cameroun compte 10 régions administratives.' },
  { q: 'Le nom « Cameroun » vient du mot portugais « Camarões » qui signifie crevettes.', answer: 'vrai', explain: 'Vrai ! Baptisé « Rio dos Camarões » par les navigateurs portugais en 1472 (le fleuve Wouri).' },
  { q: 'L’île de Madagascar est plus grande que la France métropolitaine.', answer: 'vrai', explain: 'Vrai ! ~587 000 km² pour Madagascar contre ~551 000 km² pour la France métropolitaine.' },
  { q: 'Istanbul est la capitale de la Turquie.', answer: 'faux', explain: 'Faux ! La capitale de la Turquie est Ankara.' },
  { q: 'Le Lesotho est entièrement enclavé à l’intérieur de l’Afrique du Sud.', answer: 'vrai', explain: 'Vrai ! C’est l’un des 3 seuls pays au monde entièrement enclavés dans un autre (avec Saint-Marin et le Vatican).' },
  { q: 'La mer Morte se situe en dessous du niveau de la mer.', answer: 'vrai', explain: 'Vrai ! Environ 430 mètres sous le niveau moyen des océans.' },
  { q: 'Le fleuve Nil coule du nord vers le sud.', answer: 'faux', explain: 'Faux ! Il coule du sud vers le nord pour se jeter dans la Méditerranée.' },

  // === HISTOIRE, CULTURE, SPORT & TECH (ULTRA PIÉGEUX) ===
  { q: 'Cléopâtre a vécu plus proche dans le temps de l’invention de l’iPhone que de la construction de la Grande Pyramide de Gizeh.', answer: 'vrai', explain: 'Vrai ! Pyramide ~2560 av. J.-C., Cléopâtre ~30 av. J.-C. (~2 530 ans après), iPhone en 2007 (~2 037 ans après).' },
  { q: 'Le Cameroun a été la première équipe africaine à atteindre les quarts de finale d’une Coupe du Monde de football.', answer: 'vrai', explain: 'Vrai ! En 1990 en Italie avec Roger Milla.' },
  { q: 'Roger Milla détient toujours le record du plus vieux buteur de l’histoire de la Coupe du Monde.', answer: 'vrai', explain: 'Vrai ! À 42 ans et 39 jours contre la Russie en 1994.' },
  { q: 'Napoléon Bonaparte mesurait moins d’1,55 mètre.', answer: 'faux', explain: 'Faux ! Il mesurait ~1,68–1,69 m (taille moyenne de son époque) ; le mythe vient de la confusion entre pied français et pied anglais.' },
  { q: 'Albert Einstein a reçu le prix Nobel de physique pour sa théorie de la relativité.', answer: 'faux', explain: 'Faux ! Il l’a reçu en 1921 pour son explication de l’effet photoélectrique.' },
  { q: 'Le Cameroun a remporté la médaille d’or olympique de football aux Jeux de Sydney en 2000.', answer: 'vrai', explain: 'Vrai ! Victoire aux tirs au but contre l’Espagne en finale (2-2, 5-3 tab).' },
  { q: 'Thomas Edison est l’inventeur du courant alternatif (AC).', answer: 'faux', explain: 'Faux ! Edison défendait le courant continu (DC) ; c’est Nikola Tesla qui a développé le courant alternatif polyphasé.' },
  { q: 'La Nintendo a été fondée au XIXe siècle, avant l’invention de l’avion.', answer: 'vrai', explain: 'Vrai ! Nintendo a été fondée en 1889 (cartes à jouer Hanafuda), premier vol des frères Wright en 1903.' },
  { q: 'En football, le Brésil a participé à toutes les éditions de la Coupe du Monde sans exception.', answer: 'vrai', explain: 'Vrai ! C’est le seul pays à avoir disputé toutes les Coupes du Monde depuis 1930.' },
  { q: 'Le premier message jamais envoyé sur Internet (ARPANET, 1969) était « HELLO ».', answer: 'faux', explain: 'Faux ! Ils ont tenté d’envoyer « LOGIN », mais le système a planté après « LO ».' },
  { q: 'L’Empire romain d’Orient (byzantin) n’est tombé qu’en 1453, soit 39 ans avant que Christophe Colomb atteigne l’Amérique.', answer: 'vrai', explain: 'Vrai ! Chute de Constantinople en 1453, voyage de Colomb en 1492.' },
  { q: 'Les Vikings portaient réellement des casques à cornes au combat.', answer: 'faux', explain: 'Faux ! C’est une invention théâtrale du XIXe siècle (opéras de Wagner).' },
  { q: 'Le jeu d’échecs compte plus de parties possibles différentes qu’il n’y a d’atomes dans l’univers observable.', answer: 'vrai', explain: 'Vrai ! Nombre de Shannon ~10¹²⁰ parties contre ~10⁸⁰ atomes dans l’univers observable.' },
  { q: 'Samuel Eto’o a remporté deux Ligues des Champions d’affilée avec deux clubs différents.', answer: 'vrai', explain: 'Vrai ! Avec le FC Barcelone en 2009 puis l’Inter Milan en 2010 (deux triplés consécutifs !).' },
  { q: 'La guerre de Cent Ans entre la France et l’Angleterre a duré exactement 100 ans.', answer: 'faux', explain: 'Faux ! Elle a duré 116 ans (de 1337 à 1453).' },
  { q: 'Le nom de l’algorithme « Bluetooth » vient d’un roi viking danois du Xe siècle.', answer: 'vrai', explain: 'Vrai ! Harald Blåtand (« à la dent bleue »), qui a unifié les tribus danoises.' },
  { q: 'La tour Eiffel grandit de plusieurs centimètres en été sous l’effet de la chaleur.', answer: 'vrai', explain: 'Vrai ! La dilatation thermique du fer peut l’allonger jusqu’à ~15 cm en plein été.' },
  { q: 'Le Cameroun a remporté la CAN plus de fois que l’Égypte.', answer: 'faux', explain: 'Faux ! L’Égypte détient le record (7 titres) devant le Cameroun (5 titres).' },
  { q: 'Un seul éclair est plus chaud que la surface du Soleil.', answer: 'vrai', explain: 'Vrai ! Un éclair atteint ~30 000 °C contre ~5 500 °C à la surface du Soleil.' },
  { q: 'Les diamants se forment principalement à partir de charbon compressé.', answer: 'faux', explain: 'Faux ! La grande majorité des diamants se sont formés bien avant l’apparition des plantes qui créent le charbon.' },

  // === PIÈGES DE LOGIQUE, FORMULATION & CONTRESENS PURS ===
  { q: 'Un avion s’écrase exactement sur la frontière entre le Cameroun et le Gabon : on enterre les survivants du côté camerounais.', answer: 'faux', explain: 'Piège ! On n’enterre pas des *survivants* !' },
  { q: 'Si tu doubles le 2e d’une course juste avant la ligne d’arrivée, tu termines 1er.', answer: 'faux', explain: 'Piège ! Si tu doubles le 2e, tu prends sa place… donc tu es 2e !' },
  { q: 'Un coq pond un œuf exactement sur l’arête d’un toit incliné : l’œuf roule du côté du vent.', answer: 'faux', explain: 'Piège ! Un coq ne pond pas d’œufs !' },
  { q: 'Il existe au moins un mois dans l’année qui ne comporte pas 28 jours.', answer: 'faux', explain: 'Piège ! Tous les 12 mois de l’année comportent au moins 28 jours !' },
  { q: 'Un fermier possède 17 moutons ; tous sauf 9 meurent : il lui reste exactement 8 moutons.', answer: 'faux', explain: 'Piège de lecture ! « Tous sauf 9 » veut dire qu’il lui en reste 9 !' },
  { q: 'Un train électrique roule vers le nord à 100 km/h avec un vent venant de l’est : sa fumée part vers le sud-ouest.', answer: 'faux', explain: 'Piège ! Un train électrique ne produit pas de fumée !' },
  { q: 'En divisant 30 par un demi (0,5) puis en ajoutant 10, on obtient 25.', answer: 'faux', explain: 'Piège math ! 30 ÷ 0,5 = 60, puis 60 + 10 = 70 (et non 25) !' },
  { q: 'La moitié de 2 plus 2 est égale à 2.', answer: 'faux', explain: 'Piège de priorité ! La moitié de 2 vaut 1, puis + 2 = 3 !' },
  { q: 'Il est légalement impossible pour un homme vivant au Cameroun d’épouser la sœur de sa veuve.', answer: 'vrai', explain: 'Vrai ! S’il a une veuve, c’est qu’il est déjà mort !' },
  { q: 'Un nénuphar double de surface chaque jour et couvre tout un étang en 30 jours : il couvre exactement la moitié de l’étang au 15e jour.', answer: 'faux', explain: 'Contresens classique ! Puisqu’il double chaque jour, il couvre la moitié la veille : au 29e jour !' },
  { q: 'Un escargot grimpe un mur de 10 m en montant de 3 m le jour et en glissant de 2 m la nuit : il atteint le sommet au bout de 10 jours.', answer: 'faux', explain: 'Piège ! Le 8e matin il est à 7 m, il monte de 3 m et atteint les 10 m dès le 8e jour !' },
  { q: 'À 3h15 pile sur une horloge à aiguilles, la petite aiguille et la grande aiguille sont parfaitement superposées.', answer: 'faux', explain: 'Piège ! À 3h15, l’aiguille des heures a déjà avancé d’un quart entre le 3 et le 4 (7,5° d’écart) !' },
  { q: 'Si une pièce équilibrée tombe 5 fois de suite sur Pile, la probabilité d’obtenir Face au 6e lancer est supérieure à 50 %.', answer: 'faux', explain: 'Piège probabiliste (sophisme du joueur) ! Chaque lancer est indépendant : toujours 50 % !' },
  { q: 'Le zéro (0) est un nombre pair.', answer: 'vrai', explain: 'Vrai ! 0 = 2 × 0, il est divisible par 2 sans reste.' },
  { q: 'L’année 1900 était une année bissextile (avec un 29 février).', answer: 'faux', explain: 'Piège calendaire ! Les années divisibles par 100 mais pas par 400 (comme 1900) ne sont PAS bissextiles.' },
  { q: 'Une année-lumière est une unité de mesure de temps.', answer: 'faux', explain: 'Contresens classique ! C’est une unité de DISTANCE (~9 460 milliards de km).' },
  { q: 'La fraise est botaniquement une baie, alors que la banane n’en est pas une.', answer: 'faux', explain: 'Contresens total ! C’est l’exact inverse : la banane est une baie botanique, pas la fraise !' },
  { q: 'L’arachide (cacahuète) est une noix qui pousse sur un arbre.', answer: 'faux', explain: 'Faux ! L’arachide est une légumineuse (comme le haricot) qui pousse sous terre !' },
  { q: 'L’ananas pousse en hauteur sur un grand arbre tropical.', answer: 'faux', explain: 'Contresens ! L’ananas pousse au ras du sol sur une plante herbacée.' },
  { q: 'Le koala est la plus petite espèce d’ours vivant en Australie.', answer: 'faux', explain: 'Piège ! Le koala n’est pas du tout un ours, c’est un marsupial !' },
  { q: 'Le requin-baleine est le plus grand mammifère marin du monde.', answer: 'faux', explain: 'Double piège ! C’est le plus grand *poisson* (pas un mammifère) ; le plus grand mammifère est la baleine bleue.' },
  { q: 'Les chameaux stockent de l’eau liquide dans leurs bosses pour traverser le désert.', answer: 'faux', explain: 'Mythe ! Leurs bosses contiennent de la graisse, pas de l’eau.' },
  { q: 'Contrairement aux humains, le sang des pieuvres et des araignées est réellement bleu.', answer: 'vrai', explain: 'Vrai ! Il contient de l’hémocyanine (à base de cuivre) qui le rend bleu au contact de l’oxygène.' },
  { q: 'Le pôle Nord est un continent glacé plus grand que l’Australie.', answer: 'faux', explain: 'Contresens ! Il n’y a aucune terre au pôle Nord (juste de la banquise sur l’océan Arctique) ; c’est le pôle Sud (Antarctique) qui est un continent.' },
  { q: 'La Russie possède plus de fuseaux horaires que la France.', answer: 'faux', explain: 'Piège géographique ! Avec ses territoires d’outre-mer, la France couvre 12 fuseaux horaires contre 11 pour la Russie !' },
  { q: 'Le caféier est originaire d’Amérique du Sud (Brésil / Colombie).', answer: 'faux', explain: 'Contresens ! Le café est originaire d’Afrique (Éthiopie).' },
  { q: 'Les tomates sont originaires d’Italie.', answer: 'faux', explain: 'Piège ! Elles viennent d’Amérique (Andes / Mexique) et n’ont été introduites en Europe qu’au XVIe siècle.' },
  { q: 'La bataille de Waterloo a eu lieu en France.', answer: 'faux', explain: 'Piège ! Waterloo se situe en Belgique (au sud de Bruxelles).' },
  { q: 'Le plus grand pays d’Afrique en superficie est le Nigeria.', answer: 'faux', explain: 'Contresens ! Le Nigeria est le plus peuplé, mais le plus grand en superficie est l’Algérie.' },
  { q: 'L’être humain n’utilise en réalité que 10 % de son cerveau.', answer: 'faux', explain: 'Neuromythe célèbre ! L’imagerie cérébrale montre que nous utilisons la quasi-totalité de notre cerveau.' },
  { q: 'Les poissons rouges ont une mémoire limitée à 3 secondes.', answer: 'faux', explain: 'Mythe ! Ils peuvent retenir des trajets et des signaux pendant plusieurs mois.' },
  { q: 'L’Empire ottoman existait encore lorsque Coca-Cola a été inventé.', answer: 'vrai', explain: 'Vrai ! Coca-Cola a été créé en 1886 et l’Empire ottoman n’a disparu qu’en 1922.' },
  { q: 'En français, les mots « amour », « délice » et « orgue » sont masculins au singulier mais féminins au pluriel.', answer: 'vrai', explain: 'Vrai ! Un grand amour / de folles amours ; un pur délice / de grandes délices ; un bel orgue / les grandes orgues.' },
  { q: 'Si tu inverses l’ordre des lettres du mot « RESSASSER », tu obtiens un mot différent.', answer: 'faux', explain: 'Piège ! « RESSASSER » est un palindrome : il se lit exactement pareil à l’envers !' },
  { q: 'Dans le vide absolu, un kilo de plomb tombe plus vite qu’un kilo de plumes.', answer: 'faux', explain: 'Contresens physique ! Sans résistance de l’air, tous les corps tombent exactement à la même vitesse.' },
];
