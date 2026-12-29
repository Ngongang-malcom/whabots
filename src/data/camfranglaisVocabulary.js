import { normalizeText, shuffle } from '../utils/normalize.js';

const vocabularyItem = (term, meaning, context, example, category, usage = 'libre', aliases = []) => ({
  term,
  meaning,
  context,
  example,
  category,
  usage,
  aliases,
});

export const CAMFRANGLAIS_VOCABULARY = [
  vocabularyItem('Débrancher la joie', 'gâcher une ambiance heureuse', 'quand quelqu’un casse une fête ou un moment de célébration.', '« Laisse-nous célébrer, ne viens pas débrancher la joie. »', 'reactions'),
  vocabularyItem('Vie du poulet', 'profiter des plaisirs immédiats sans trop se soucier du lendemain', 'pour taquiner un mode de vie festif et insouciant.', '« Repas, musique, dodo : vie du poulet ! »', 'everyday'),
  vocabularyItem('Sousoualengué', 'faire quelque chose en cachette ou discrètement', 'pour un départ, un projet ou une relation préparée sans l’annoncer.', '« Il a voyagé en sousoualengué. »', 'secrets'),
  vocabularyItem('Détacher le koki', 'euphémisme grivois pour parler d’un rapport intime', 'dans une blague adulte ou un commentaire à double sens.', 'À comprendre comme une allusion sexuelle, pas comme une invitation à raconter sa vie intime.', 'adult', 'adulte'),
  vocabularyItem('Koki (emploi pour une femme)', 'emploi parfois objectifiant du mot pour désigner une femme', 'à reconnaître dans certains commentaires grivois, sans reprendre cet usage pour parler d’une personne.', 'Privilégier le nom ou le terme choisi par la personne.', 'adult', 'explication'),
  vocabularyItem('Solétiser', 'euphémisme en ligne pour parler de relations intimes', 'dans des blagues ou débats sentimentaux entre adultes.', '« Les commentaires sont encore en train de solétiser. »', 'adult', 'adulte'),
  vocabularyItem('Les spécialistes des proverbes', 'personnes qui répondent à tout par un proverbe, parfois inventé', 'pour parodier les commentaires qui concluent n’importe quel sujet par une sagesse.', '« Un proverbe inventé dit que le ndem ne prévient pas… »', 'memes'),

  vocabularyItem('Va en brousse avec ça', 'rejeter sèchement une vantardise ou un argument jugé hors sujet', 'dans un clash ou une plaisanterie sur quelqu’un qui essaie d’impressionner.', 'La citer comme une réplique virale plutôt que l’adresser sérieusement à un membre.', 'viral', 'explication', ['Pardon, décale en brousse avec ça']),
  vocabularyItem('Lire l’heure', 's’attendre à une période difficile ou à une leçon sévère', 'pour prévenir quelqu’un qu’une situation va devenir compliquée.', '« Avec ce programme, on va lire l’heure aux examens. »', 'viral'),
  vocabularyItem('Ça a déjà commencé', 'annoncer le début d’un drama, d’un buzz ou d’une grosse ambiance', 'en ouverture d’un commentaire ou quand une polémique démarre.', '« Ça a déjà commencé dans les commentaires ! »', 'viral'),
  vocabularyItem('Je ne donne pas le lait', 'dire qu’on ne plaisante pas ou qu’on ne sera pas indulgent', 'pour afficher une détermination taquine dans un défi.', '« Au quiz, je ne donne pas le lait aujourd’hui. »', 'viral'),
  vocabularyItem('Est-ce que c’est le lait ?', 'demander si quelque chose est vraiment facile ou sérieux', 'pour relever avec humour qu’un effort ou une situation n’est pas simple.', '« Trois manches d’affilée ? Est-ce que c’est le lait ? »', 'viral'),
  vocabularyItem('Remontada à la Toko Ekambi', 'retournement de situation spectaculaire', 'pour un comeback en amour, aux examens, au travail ou dans un match.', '« Mené toute la partie puis vainqueur : remontada à la Toko Ekambi ! »', 'viral'),
  vocabularyItem('Le ndok c’est le courage', 's’encourager à demander ou saisir une occasion sans honte', 'pour plaisanter sur quelqu’un qui ose réclamer sa part ou tenter sa chance.', '« Demande ta part du gâteau : le ndok c’est le courage. »', 'viral'),
  vocabularyItem('Le tchio c’est la position', 'dire que le bon emplacement aide à profiter d’une occasion', 'à propos d’une fête, d’un buffet ou d’un bon plan.', '« Au buffet, le tchio c’est la position. »', 'viral'),
  vocabularyItem('Faire le beb beb beb', 'faire la gueule, râler ou faire du tapage', 'pour chambrer gentiment une plainte exagérée.', '« Il fait le beb beb beb depuis qu’il a perdu. »', 'viral'),
  vocabularyItem('Il n’y a rien pour les pauvres ?', 'demander avec humour une part ou un petit partage', 'sous la photo d’un bon repas, d’un achat ou d’une réussite.', '« Tu as sorti le grand repas : il n’y a rien pour les pauvres ? »', 'viral'),

  vocabularyItem('Abimté', 'dire que c’est bon, suffisant ou terminé', 'mot ewondo popularisé par Tchakala VIP ; pour clore une discussion ou signaler que la limite est atteinte.', '« Abimté, on a compris le message ! »', 'music'),
  vocabularyItem('Jusqu’à la gare', 'exprimer un engagement total, jusqu’au bout', 'référence au titre de Daphné ; employée pour parler d’amour, d’amitié ou d’un projet.', '« On avance ensemble jusqu’à la gare. »', 'music'),
  vocabularyItem('Calé', 'être posé ou engagé avec la bonne personne', 'popularisée par Daphné ; pour décrire une relation stable où l’on ne cherche plus ailleurs.', '« Depuis qu’il l’a rencontrée, il est calé. »', 'music'),
  vocabularyItem('Djomba', 'personne courtisée, parfois maîtresse dans les débats sur l’infidélité', 'dans les discussions sentimentales en ligne, sans insulter ni désigner quelqu’un.', '« Le débat sur la djomba a encore repris dans les commentaires. »', 'romance'),

  vocabularyItem('Le kongossa', 'potins, rumeurs ou commérages', 'quand un scandale ou une histoire circule sur les réseaux.', '« Posez le kongossa ici, mais sans exposer de détails privés. »', 'drama'),
  vocabularyItem('Aimer les divers', 'aimer les potins et les histoires croustillantes', 'pour plaisanter sur quelqu’un qui suit tous les dramas.', '« Toi, tu aimes les divers hein ! »', 'drama'),
  vocabularyItem('Être dans le ndem', 'être dans une situation embarrassante, un problème ou un échec', 'après un revers ou quand quelqu’un se fait prendre en faute.', '« Le gars est dans le ndem total. »', 'reactions'),
  vocabularyItem('Je Wanda', 'exprimer un grand étonnement', 'face à une nouvelle incroyable ou une scène absurde.', '« Je wanda devant cette remontada ! »', 'reactions'),
  vocabularyItem('Tchoko', 'soudoyer ou dépanner avec de l’argent', 'pour parler d’un petit paiement, d’un dépannage ou d’une corruption selon le contexte.', '« Il a mis le tchoko pour accélérer le dossier. »', 'money'),
  vocabularyItem('Le gombo', 'affaire lucrative, bon plan, pourboire ou pot-de-vin selon le contexte', 'dans une discussion sur un revenu, un marché ou une opportunité.', '« Ce nouveau contrat, c’est un bon gombo. »', 'money'),
  vocabularyItem('Achouka !', 'dire « bien fait pour toi » après un retour de karma', 'pour taquiner une personne qui subit les conséquences de ses actes, sans insister si elle est blessée.', '« Tu as triché et tu as perdu : achouka ! »', 'reactions'),
  vocabularyItem('Assia !', 'exprimer du réconfort ou de la compassion', 'en réponse à une mésaventure ou une difficulté.', '« Assia, j’espère que ça va vite s’arranger. »', 'reactions'),
  vocabularyItem('Ekié !', 'interjection de surprise, d’indignation ou d’exaspération', 'devant une nouvelle choquante ou hilarante.', '« Ekié ! C’est vraiment arrivé ? »', 'reactions', 'libre', ['Ekié ! (version Mami Ton)']),
  vocabularyItem('Kai !', 'interjection de surprise ou d’agacement', 'pour réagir brièvement à une situation étonnante.', '« Kai ! Le prix a encore augmenté ? »', 'reactions'),
  vocabularyItem('Mouf', 'dire à quelqu’un de partir ou de laisser tomber', 'pour couper court à une discussion, souvent sur un ton rude.', 'À reconnaître comme une formule sèche ; Yuri ne l’emploie pas pour rabaisser un joueur.', 'clash', 'explication'),
  vocabularyItem('Penya penya', 'tout neuf, impeccable ou très beau', 'pour complimenter une tenue, une voiture ou une photo.', '« Ta tenue est penya penya ! »', 'style'),
  vocabularyItem('Yamo', 'aimer, apprécier ou valider', 'pour montrer qu’on aime une personne, une idée ou un contenu.', '« Je yamo cette ambiance ! »', 'everyday'),

  vocabularyItem('Le pays est dur', 'exprimer avec humour la résignation face aux difficultés du quotidien', 'sous une histoire de prix élevés, de galère ou d’événement improbable.', '« Les prix du marché ont encore monté : le pays est dur. »', 'reactions'),
  vocabularyItem('Le pays est fort', 's’étonner avec humour d’une situation typique ou improbable', 'sous une vidéo surprenante, une arnaque inventive ou une hausse des prix.', '« La coupure arrive au début du match : le pays est fort. »', 'reactions'),
  vocabularyItem('Ne force pas', 'dire à quelqu’un d’arrêter d’en faire trop', 'quand une personne insiste, s’incruste ou cherche trop le buzz.', '« Ne force pas avec cette histoire, on a compris. »', 'clash'),
  vocabularyItem('C’est le cinéma', 'désigner une mise en scène ou une comédie', 'pour commenter un clash qui semble organisé pour attirer des vues.', '« Leur dispute ressemble à du cinéma. »', 'drama'),
  vocabularyItem('Donner le dos', 'ignorer quelqu’un ou couper les ponts', 'pour conseiller de ne pas nourrir une provocation.', '« Laisse-le parler seul, donne-lui le dos. »', 'relationships'),
  vocabularyItem('Faire le nyanga', 'frimer, s’habiller avec style ou se mettre en valeur', 'sous une photo soignée ou pour taquiner un ami qui vient de se mettre sur son trente-et-un.', '« Tu as fait le nyanga pour la cérémonie ! »', 'style'),
  vocabularyItem('Un mbout / un mboutman', 'qualifier quelqu’un de naïf ou lent à comprendre, parfois de façon méprisante', 'dans une moquerie sur une blague ratée ou un piège évident.', 'À expliquer plutôt qu’à utiliser comme étiquette pour un joueur.', 'clash', 'explication'),
  vocabularyItem('Les mbenguistes', 'les Camerounais de la diaspora', 'avec humour dans les discussions sur la vie au pays, l’accent ou le coût de la vie à l’étranger.', '« Les mbenguistes comparent encore les prix du retour au pays. »', 'everyday'),

  vocabularyItem('Les do', 'l’argent', 'dans les discussions sur le travail, les dépenses ou la réussite.', '« On est dehors pour chercher les do. »', 'money'),
  vocabularyItem('Un kolo', 'mille francs CFA', 'pour annoncer un prix ou une petite dépense de manière codée.', '« Le sandwich coûte un kolo. »', 'money'),
  vocabularyItem('Un bâton', 'un million de francs CFA', 'pour parler d’un gros prix, d’un salaire ou d’une dépense.', '« Il a sorti deux bâtons pour cette voiture. »', 'money'),
  vocabularyItem('Être dos', 'être financièrement à l’aise', 'pour décrire quelqu’un qui a les moyens ou affiche un gros train de vie.', '« Depuis son nouveau boulot, le gars est dos. »', 'money'),
  vocabularyItem('Avoir les poches en deuil', 'être fauché', 'sur le ton de l’autodérision en fin de mois ou pour refuser une sortie.', '« Je passe mon tour, mes poches sont en deuil. »', 'money', 'libre', ['Être sec']),
  vocabularyItem('Être sec', 'être sans argent ou sans liquidités', 'pour expliquer avec humour qu’on ne peut pas payer ou sortir.', '« Je suis sec jusqu’à la fin du mois. »', 'money'),
  vocabularyItem('Faire le feyman', 'arnaquer ou afficher une richesse d’origine douteuse', 'pour plaisanter sur une dépense soudaine, sans accuser quelqu’un de fraude sans preuve.', '« Il a acheté trois téléphones d’un coup, on dirait un feyman. »', 'money', 'prudence'),
  vocabularyItem('Mouiller la barbe', 'donner un pourboire ou partager un peu d’argent après une réussite', 'pour réclamer sa part à un ami qui vient de faire un bon coup.', '« Tu as gagné le marché, il faut mouiller la barbe ! »', 'money'),
  vocabularyItem('Le bolo', 'le travail ou le boulot', 'pour parler de son emploi ou expliquer qu’on est occupé.', '« Je suis au bolo, je te réponds après. »', 'everyday'),

  vocabularyItem('Le ndolo', 'l’amour', 'dans les déclarations, les débats sentimentaux ou les conseils de couple.', '« Le ndolo, ce n’est pas la force. »', 'romance'),
  vocabularyItem('Taper le poteau', 'se faire recaler ou échouer de peu', 'après un refus amoureux, un examen ou un projet raté de justesse.', '« Il a tenté sa chance et a tapé le poteau. »', 'romance'),
  vocabularyItem('Faire le bôrô', 'draguer ou sortir de belles paroles pour séduire', 'pour commenter une approche de flirt, notamment dans les DM.', '« Il essaie de faire le bôrô dans les DM. »', 'romance'),
  vocabularyItem('Être mbindi', 'être fou amoureux ou très attaché à son/sa partenaire', 'pour taquiner gentiment quelqu’un qui est très attentionné.', '« Depuis qu’ils sont ensemble, il est mbindi. »', 'romance'),
  vocabularyItem('Taper le dos', 'tromper son/sa partenaire ou trahir un proche en cachette', 'dans un débat sur l’infidélité ou la trahison, sans lancer d’accusation personnelle.', '« Dans la série, un personnage a tapé le dos de l’autre. »', 'romance', 'prudence'),
  vocabularyItem('Un/une choco', 'personne élégante, soignée et parfois précieuse', 'pour complimenter ou taquiner le style raffiné de quelqu’un.', '« Aujourd’hui tu es choco, la tenue est propre ! »', 'style'),

  vocabularyItem('Le mboa', 'le Cameroun, le quartier ou la maison selon le contexte', 'pour parler du pays ou de chez soi avec affection.', '« Rien ne vaut l’ambiance du mboa. »', 'everyday'),
  vocabularyItem('Combi', 'ami proche, pote ou complice', 'pour interpeller un ami ou l’inviter à regarder quelque chose.', '« Mon combi, viens voir ça. »', 'everyday'),
  vocabularyItem('Waka', 'marcher, bouger, sortir ou fonctionner selon la phrase', 'pour prendre des nouvelles, proposer une sortie ou demander si quelque chose marche.', '« Ça waka ? On waka où ce soir ? »', 'everyday'),
  vocabularyItem('Faire le ngata', 'aller en prison', 'dans un commentaire sur un fait divers ou pour avertir quelqu’un des risques d’un acte illégal.', '« Continue comme ça et tu risques de faire le ngata. »', 'reactions'),
  vocabularyItem('Les bails', 'les affaires, les plans ou les histoires en cours', 'pour demander ce qui se passe ou parler des projets.', '« C’est quoi les bails du week-end ? »', 'everyday'),
  vocabularyItem('C’est comment ?', 'salutation et demande de nouvelles', 'pour lancer une conversation ou prendre la température.', '« Combi, c’est comment ? »', 'everyday'),
  vocabularyItem('On dit quoi ?', 'salutation familière ou demande de nouvelles', 'pour relancer un ami ou demander les dernières nouvelles.', '« On dit quoi depuis ? »', 'everyday'),

  vocabularyItem('C’est la magie avec toi', 'marquer une exaspération amusée face à des incohérences', 'quand quelqu’un enchaîne les excuses impossibles ou les promesses irréalistes.', 'À garder pour une taquinerie complice, pas pour humilier quelqu’un.', 'clash', 'explication'),
  vocabularyItem('Si tu es fâché, suce le courant', 'réplique vulgaire et agressive qui signifie « ton mécontentement ne changera rien »', 'dans un clash en ligne ; formule hostile à ne pas adresser à un joueur.', 'Yuri peut en expliquer le sens, mais ne la reprend pas pour attaquer quelqu’un.', 'clash', 'explication'),
  vocabularyItem('C’est la patate', 'situation brûlante, gros dossier ou pétrin', 'pour réagir à un scandale ou à une situation compliquée.', '« Avec les messages qui sortent, c’est la patate. »', 'drama'),
  vocabularyItem('Prends comme ça', 'accepter la situation telle quelle, sans autre négociation', 'pour clore une discussion ou présenter une décision ferme.', '« J’ai donné mon dernier prix, prends comme ça. »', 'reactions'),
  vocabularyItem('Ça chauffe pas', 'dire qu’on n’est pas impressionné ou que ça ne pose pas de problème', 'pour afficher son calme face à une pique ou une petite galère.', '« Il peut parler, ça chauffe pas. »', 'reactions'),
  vocabularyItem('Bois l’eau, ça va passer', 'inviter quelqu’un à se calmer, souvent avec ironie', 'quand une personne s’emporte dans un commentaire.', 'À utiliser seulement dans une taquinerie légère, pas face à une vraie détresse.', 'clash', 'prudence'),
  vocabularyItem('C’est la sorcellerie ?', 's’étonner d’une malchance répétée ou d’un comportement étrange', 'devant une situation absurde qui se répète.', '« Encore une coupure avant le match, c’est la sorcellerie ? »', 'reactions'),
  vocabularyItem('Va dormir', 'dire sèchement que quelqu’un raconte n’importe quoi ou devrait arrêter', 'dans un commentaire agressif ou une dispute en ligne.', 'À reconnaître comme une pique, sans l’utiliser pour rabaisser quelqu’un.', 'clash', 'explication'),
  vocabularyItem('Laisse le bruit', 'demander d’arrêter les paroles et de passer aux actes', 'face à des promesses ou des menaces répétées sans résultat.', '« Laisse le bruit, montre-nous le résultat. »', 'clash'),
  vocabularyItem('On va faire comment ?', 'exprimer une résignation humoristique', 'pour conclure une discussion sur une galère quotidienne.', '« Embouteillage, pluie, coupure : on va faire comment ? »', 'reactions'),

  vocabularyItem('C’est la joie de quoi qui t’anime ?', 'ramener quelqu’un sur terre avec sarcasme', 'quand une personne s’emballe ou se réjouit bruyamment d’un petit événement.', 'À citer comme une pique ironique, pas à lancer pour ridiculiser une joie sincère.', 'clash', 'prudence'),
  vocabularyItem('Moi quoi ?', 'exprimer une indifférence provocatrice', 'en réponse à une menace ou à une histoire qui ne nous concerne pas.', '« Tu veux m’impliquer là-dedans ? Moi quoi ? »', 'clash', 'prudence'),
  vocabularyItem('On saute le gombo on te donne ?', 'demander si quelqu’un attend des applaudissements pour un exploit banal', 'pour répondre à une vantardise ou à une recherche de validation.', 'À reconnaître comme une moquerie, sans viser une réussite importante ou personnelle.', 'clash', 'explication'),
  vocabularyItem('C’est même qui ici ?', 'remettre sèchement en question l’importance que prend quelqu’un', 'dans une réponse de clash à une personne qui se présente comme une autorité.', 'Formule méprisante : Yuri l’explique mais ne l’adresse pas à un membre.', 'clash', 'explication'),
  vocabularyItem('Akah dis donc, slack nous', 'dire avec agacement « lâche-nous la grappe »', 'quand quelqu’un insiste ou radote lourdement.', '« Akah dis donc, slack nous avec cette blague. »', 'clash', 'prudence'),
  vocabularyItem('On va se reposer nohr', 'exprimer un soulagement ironique quand un drama s’arrête', 'quand quelqu’un annonce qu’il quitte le groupe ou qu’une polémique se calme.', '« Le drama est fini ? On va se reposer nohr. »', 'drama'),
  vocabularyItem('Comme tu crois que tu es arrivé là', 'dégonfler l’ego de quelqu’un qui se croit supérieur', 'face à une petite réussite suivie de mépris envers les autres.', 'À utiliser comme citation de mème, pas comme attaque personnelle.', 'clash', 'explication'),
  vocabularyItem('Il fait chaud dis donc, laisse les gens', 'demander à quelqu’un de ne pas ajouter de conflit ou de polémique', 'pour calmer une dispute ou des provocations.', '« Il fait chaud dis donc, laissez les gens respirer. »', 'clash'),
  vocabularyItem('Tu as raison, prends le micro', 'laisser ironiquement parler quelqu’un qui refuse d’avoir tort', 'quand un débat tourne en rond et qu’on veut y mettre fin.', '« Tu as raison, prends le micro, moi je sors du débat. »', 'clash', 'prudence'),
  vocabularyItem('Qui t’a même demandé ?', 'réplique sèche à un conseil non sollicité', 'quand une personne se mêle de la vie privée ou donne un avis non demandé.', 'À expliquer comme une formule impolie, pas à employer pour fermer une confidence.', 'clash', 'explication'),
  vocabularyItem('Respire un peu, ça va aller', 'fausse compassion ironique pour souligner l’énervement de quelqu’un', 'en réponse à un commentaire plein de majuscules ou de colère.', 'À éviter si la personne semble réellement en détresse.', 'clash', 'prudence'),
  vocabularyItem('Le bruit pour rien', 'buzz ou dispute sans fond ni suite', 'pour commenter un clash qui finit en queue de poisson.', '« Tout ce débat pour rien : le bruit pour rien. »', 'drama'),
  vocabularyItem('Toi aussi tu parles ?', 'rappeler avec sarcasme qu’une personne n’est pas bien placée pour critiquer', 'dans un clash où l’interlocuteur a lui-même des contradictions.', 'Pique personnelle : Yuri l’explique, sans l’utiliser pour humilier un joueur.', 'clash', 'explication'),

  vocabularyItem('Il y a le bois', 'annoncer qu’on a un gros dossier ou un scandale à raconter', 'en ouverture d’un thread, d’un live ou d’une conversation de groupe ; appelle la réponse « Fends ! ».', '« Il y a le bois ! — Fends ! »', 'drama'),
  vocabularyItem('Fends !', 'répondre « raconte, on t’écoute » à l’annonce d’un dossier', 'après « il y a le bois ».', '« Il y a le bois ! — Fends ! »', 'drama'),
  vocabularyItem('Il y a le socko', 'teaser un gros dossier, un scandale ou une ambiance qui arrive', 'pour annoncer qu’il se passe quelque chose de lourd.', '« Restez connectés, il y a le socko. »', 'drama'),
  vocabularyItem('J’ai son A1', 'prétendre avoir une preuve compromettante ou connaître un secret', 'pour prévenir qu’on connaît la face cachée d’une personne.', 'Ne jamais réclamer ni diffuser de preuve privée, capture ou information personnelle.', 'privacy', 'confidentialite'),
  vocabularyItem('Ça c’est le vrai chat', 'désigner le vrai sujet croustillant ou le débat intéressant', 'sous une histoire juteuse ou un clash qui retient l’attention.', '« Le débat sur le retournement, ça c’est le vrai chat. »', 'drama'),
  vocabularyItem('Mbinda', 'euphémisme familier pour coucher avec quelqu’un', 'dans des potins ou blagues adultes, sans détailler ni exposer une personne.', 'À réserver à une discussion adulte où le sujet est bienvenu.', 'adult', 'adulte'),
  vocabularyItem('Fom', 'argot sexuel signifiant coucher avec quelqu’un', 'dans des potins ou commentaires adultes ; registre cru.', 'Yuri peut l’expliquer sans l’employer pour pousser quelqu’un à raconter sa vie intime.', 'adult', 'adulte'),
  vocabularyItem('Tapotez l’écran !', 'demander au public d’appuyer plusieurs fois sur l’écran d’un live TikTok', 'pour augmenter l’engagement et la visibilité d’un direct.', '« Si le live vous plaît, tapotez l’écran ! »', 'social'),
  vocabularyItem('Ouvrir le dossier', 'sortir des éléments pour exposer quelqu’un publiquement', 'quand un clash passe aux révélations ou aux preuves.', 'Ne pas inciter à publier des captures, vocaux ou photos privés sans accord.', 'privacy', 'confidentialite'),
  vocabularyItem('Mettre dans la bouteille', 'dire au figuré qu’une personne semble sous l’emprise de son/sa partenaire', 'pour taquiner quelqu’un qui accepte beaucoup par amour.', 'À garder comme image humoristique ; ne pas banaliser le contrôle ou une relation abusive.', 'romance', 'prudence'),
  vocabularyItem('Ne me pose pas les questions, bois le yaourt, pars !', 'dire sèchement d’arrêter l’enquête et de passer son chemin', 'pour couper court à des questions indiscrètes.', '« Ne me pose pas les questions, bois le yaourt, pars ! »', 'clash', 'prudence'),
];

const CATEGORY_CUES = {
  adult: ['sexe', 'intime', 'fantasme', 'infidelite', 'tromper'],
  romance: ['amour', 'couple', 'crush', 'drague', 'celibataire', 'copain', 'copine', 'coeur', 'ex', 'mariage', 'ndolo'],
  drama: ['drama', 'clash', 'scandale', 'potin', 'rumeur', 'buzz', 'dossier', 'kongossa', 'dispute', 'polemique'],
  everyday: ['salut', 'coucou', 'bonjour', 'bonsoir', 'sortir', 'quartier', 'ami', 'pote', 'travail', 'boulot', 'weekend', 'bouger', 'maison', 'ca va'],
  money: ['argent', 'prix', 'fcfa', 'salaire', 'payer', 'depense', 'fauche', 'cash', 'budget', 'business', 'mise', 'pari'],
  reactions: ['surpris', 'choque', 'absurde', 'bizarre', 'galere', 'probleme', 'sorcellerie', 'etonnant', 'reagir', 'perdu', 'defaite', 'rage'],
  viral: ['quiz', 'jeu', 'jeux', 'victoire', 'gagne', 'champion', 'score', 'duel', 'tournoi', 'manche', 'defi', 'match', 'comeback', 'fete', 'ambiance'],
  music: ['musique', 'son', 'chanson', 'daphne', 'amour', 'ensemble', 'fini', 'stop', 'limite'],
  style: ['tenue', 'look', 'style', 'voiture', 'photo', 'chic', 'frime', 'fete', 'ceremonie', 'beau', 'belle'],
};

const EXPLANATION_REQUEST = /\b(vocabulaire|lexique|camfranglais|argot|expressions?)\b/;
const MAX_CONTEXT_ENTRIES = 6;
const MAX_AMBIENT_ENTRIES = 4;
const NATURAL_AMBIENT_CATEGORIES = new Set(['everyday', 'reactions', 'viral', 'romance', 'style', 'music', 'drama']);

function phraseIsPresent(message, phrase) {
  const normalizedPhrase = normalizeText(phrase);
  return normalizedPhrase && ` ${message} `.includes(` ${normalizedPhrase} `);
}

export function buildCamfranglaisVocabularyContext(message = '') {
  const normalizedMessage = normalizeText(message);
  if (!normalizedMessage) return '';

  let selected;
  let isAmbientPalette = false;

  if (EXPLANATION_REQUEST.test(normalizedMessage)) {
    selected = CAMFRANGLAIS_VOCABULARY;
  } else {
    selected = CAMFRANGLAIS_VOCABULARY.filter((entry) =>
      [entry.term, ...entry.aliases].some((phrase) => phraseIsPresent(normalizedMessage, phrase))
    );

    if (selected.length === 0) {
      const categories = Object.entries(CATEGORY_CUES)
        .filter(([, cues]) => cues.some((cue) => phraseIsPresent(normalizedMessage, cue)))
        .map(([category]) => category);
      selected = CAMFRANGLAIS_VOCABULARY.filter((entry) => categories.includes(entry.category));
    }

    if (selected.length === 0) {
      // Palette naturelle rotative pour que Yuri puise discrètement dans ses refs sans forcer
      isAmbientPalette = true;
      const ambientPool = CAMFRANGLAIS_VOCABULARY.filter(
        (entry) => entry.usage === 'libre' && NATURAL_AMBIENT_CATEGORIES.has(entry.category)
      );
      selected = shuffle(ambientPool).slice(0, MAX_AMBIENT_ENTRIES);
    } else {
      selected = shuffle(selected).slice(0, MAX_CONTEXT_ENTRIES);
    }
  }

  if (selected.length === 0) return '';

  const entries = selected
    .map((entry) => {
      const guidance =
        entry.usage === 'explication'
          ? ' À expliquer/citer, sans viser un joueur.'
          : entry.usage === 'adulte'
            ? ' Registre adulte ; rester non explicite et ne pas pousser à la confidence.'
            : entry.usage === 'confidentialite'
              ? ' Ne pas encourager le partage de contenu privé.'
              : entry.usage === 'prudence'
                ? ' À employer avec tact, sans attaquer ni minimiser une vraie difficulté.'
                : '';
      return `• « ${entry.term} » : ${entry.meaning}. Contexte : ${entry.context} Exemple : ${entry.example}${guidance}`;
    })
    .join('\n');

  if (isAmbientPalette) {
    return (
      `PALETTE D'EXPRESSIONS OPTIONNELLES (pour ton naturel, sans excès) :\n${entries}\n` +
      `DOSAGE STRICT : tu peux glisser 0 ou 1 seule de ces expressions UNIQUEMENT si elle tombe naturellement dans ta phrase. ` +
      `Ne force JAMAIS, n'empile JAMAIS plusieurs expressions dans le même message ; si aucune ne colle au sujet, parle simplement sans en utiliser.`
    );
  }

  return (
    `RÉFÉRENCES DE CAMFRANGLAIS PERTINENTES — sens et contexte d’emploi :\n${entries}\n` +
    `DOSAGE STRICT : ne force jamais une expression — utilise au plus 1 seule ref par message uniquement si elle sonne naturelle et fluide. ` +
    `Ne présente pas une origine ou une étymologie comme vérifiée.`
  );
}
