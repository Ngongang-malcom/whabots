/**
 * Banques de questions pour les 4 nouveaux jeux d'ambiance WhatsApp :
 * - Je n'ai jamais (Hot / Soirée)
 * - Qui est le plus susceptible de…
 * - Tu préfères ? (Hot & Dilemmes)
 * - Célébrités bonus pour Kiss / Marry / Kill si seulement 2-3 joueurs inscrits
 */

export const NEVER_HAVE_I_EVER = [
  'Je n’ai jamais embrassé quelqu’un le tout premier soir.',
  'Je n’ai jamais envoyé un nude ou une photo très osée.',
  'Je n’ai jamais eu un crush secret sur quelqu’un de ce groupe.',
  'Je n’ai jamais couché avec un(e) ex après avoir juré que c’était fini.',
  'Je n’ai jamais simulé un orgasme.',
  'Je n’ai jamais fait du sexting en pleine journée au travail ou en cours.',
  'Je n’ai jamais embrassé quelqu’un juste pour rendre une autre personne jalouse.',
  'Je n’ai jamais couché avec quelqu’un dont j’avais oublié le prénom.',
  'Je n’ai jamais fait l’amour dans un lieu public ou une voiture.',
  'Je n’ai jamais fouillé dans le téléphone de mon/ma partenaire.',
  'Je n’ai jamais flirté avec deux personnes en même temps.',
  'Je n’ai jamais envoyé un message chaud à la mauvaise personne.',
  'Je n’ai jamais été surpris(e) en plein moment intime.',
  'Je n’ai jamais utilisé une appli de rencontre juste pour passer le temps.',
  'Je n’ai jamais ghosté quelqu’un après un rendez-vous.',
  'Je n’ai jamais eu un plan cul / sex friend sans sentiments.',
  'Je n’ai jamais menti sur mon nombre d’ex ou de conquêtes.',
  'Je n’ai jamais eu un rêve très chaud avec quelqu’un que je connais.',
  'Je n’ai jamais essayé les menottes, un bandeau ou un jouet intime.',
  'Je n’ai jamais fait semblant d’être ivre pour oser embrasser quelqu’un.',
  'Je n’ai jamais eu une aventure de vacances.',
  'Je n’ai jamais embrassé deux personnes différentes dans la même soirée.',
  'Je n’ai jamais stalké le/la nouvel(le) copain/copine de mon ex.',
  'Je n’ai jamais menti pour annuler un rendez-vous amoureux.',
  'Je n’ai jamais eu un faible pour un prof, un boss ou un collègue.',
  'Je n’ai jamais fait l’amour chez mes parents (ou les siens) en silence total.',
  'Je n’ai jamais regretté un message envoyé à 2h du matin.',
  'Je n’ai jamais dit "je t’aime" sans vraiment le penser.',
  'Je n’ai jamais fait un pari risqué en soirée et perdu.',
  'Je n’ai jamais eu un crush sur le/la copain/copine d’un(e) ami(e).',
  'Je n’ai jamais fait l’amour sous la douche.',
  'Je n’ai jamais regardé du contenu coquin avec mon/ma partenaire.',
  'Je n’ai jamais passé une nuit blanche à discuter avec un crush.',
  'Je n’ai jamais envoyé un vocal que j’ai supprimé dans la panique.',
  'Je n’ai jamais embrassé quelqu’un dans un ascenseur ou un cinéma.',
  'Je n’ai jamais eu un coup de foudre au premier regard.',
  'Je n’ai jamais donné un faux numéro à quelqu’un qui me draguait.',
  'Je n’ai jamais gardé un souvenir ou une photo d’un ex en secret.',
  'Je n’ai jamais fait un strip-poker ou un jeu à gages 18+.',
  'Je n’ai jamais eu envie d’embrasser quelqu’un dans cette pièce/ce groupe.',
];

export const MOST_LIKELY_TO = [
  'Qui dans ce groupe est le plus susceptible de retomber dans les bras de son ex ce week-end ?',
  'Qui est le plus susceptible d’envoyer un message très chaud à 3h du matin ?',
  'Qui est le plus susceptible de tomber amoureux(se) en moins de 48 heures ?',
  'Qui est le plus susceptible de se faire surprendre en plein moment intime ?',
  'Qui est le plus susceptible d’avoir deux crushs en même temps ?',
  'Qui est le plus susceptible de ghoster quelqu’un après un premier date ?',
  'Qui est le plus susceptible d’être le/la plus sauvage au lit alors qu’il/elle a l’air sage ?',
  'Qui est le plus susceptible de fouiller dans le téléphone de son/sa partenaire ?',
  'Qui est le plus susceptible d’embrasser un(e) inconnu(e) en soirée ?',
  'Qui est le plus susceptible de se marier en premier ?',
  'Qui est le plus susceptible de se marier à Las Vegas sur un coup de tête ?',
  'Qui est le plus susceptible de mentir sur son nombre d’ex ?',
  'Qui est le plus susceptible d’envoyer un message destiné à son crush dans ce groupe par erreur ?',
  'Qui est le plus susceptible d’avoir un(e) admirateur(trice) secret(ète) en ce moment ?',
  'Qui est le plus susceptible de craquer uniquement pour un beau physique ?',
  'Qui est le plus susceptible de pleurer devant un film romantique ?',
  'Qui est le plus susceptible de devenir millionnaire… et de ne plus répondre aux messages ?',
  'Qui est le plus susceptible de faire la plus grosse crise de jalousie ?',
  'Qui est le plus susceptible d’avoir un plan à trois un jour ?',
  'Qui est le plus susceptible de draguer le serveur ou la serveuse au restaurant ?',
  'Qui est le plus susceptible d’oublier l’anniversaire de son/sa partenaire ?',
  'Qui est le plus susceptible de stalker son ex avec un faux compte ?',
  'Qui est le plus susceptible de se remettre avec son ex juste pour le sexe ?',
  'Qui est le plus susceptible d’être encore en retard à son propre mariage ?',
  'Qui est le plus susceptible de balancer un secret du groupe par accident ?',
  'Qui est le plus susceptible de finir en couple avec quelqu’un rencontré sur Instagram ?',
  'Qui est le plus susceptible de faire un date catastrophique et d’en rire pendant 5 ans ?',
  'Qui est le plus susceptible d’être le/la plus romantique du groupe ?',
  'Qui est le plus susceptible de refuser un million d’euros pour l’amour ?',
  'Qui est le plus susceptible d’accepter un million d’euros et de quitter son/sa partenaire demain ?',
  'Qui est le plus susceptible de chanter sous la douche comme si c’était un concert ?',
  'Qui est le plus susceptible de survivre le moins longtemps sur une île déserte ?',
];

export const WOULD_YOU_RATHER = [
  {
    a: 'Faire l’amour uniquement le matin au réveil pour le reste de ta vie',
    b: 'Faire l’amour uniquement dans le noir complet pour le reste de ta vie',
  },
  {
    a: 'Avoir un(e) partenaire 10/10 physiquement mais nul(le) au lit',
    b: 'Avoir un(e) partenaire 6/10 physiquement mais incroyable au lit',
  },
  {
    a: 'Que tous tes messages privés des 30 derniers jours soient lus par ce groupe',
    b: 'Que ton historique de recherche Google soit affiché en grand devant ta famille',
  },
  {
    a: 'Embrasser ton ex le plus toxique pendant 1 minute',
    b: 'Envoyer "Je pense encore à toi 🔥" au 3e contact de ta liste WhatsApp',
  },
  {
    a: 'Passer une nuit de rêve avec ton crush ultime mais ne plus jamais le/la revoir',
    b: 'Sortir 1 an avec lui/elle mais sans jamais pouvoir l’embrasser',
  },
  {
    a: 'Toujours savoir quand ton/ta partenaire ment',
    b: 'Ne jamais te faire prendre quand tu mens',
  },
  {
    a: 'Ne plus jamais faire l’amour pendant 1 an mais gagner 50 000 €',
    b: 'Avoir une vie sexuelle incroyable mais être toujours fauché(e) pendant 1 an',
  },
  {
    a: 'Être toujours celui/celle qui domine au lit',
    b: 'Être toujours celui/celle qui se laisse dominer au lit',
  },
  {
    a: 'Sortir avec quelqu’un d’extrêmement jaloux(se)',
    b: 'Sortir avec quelqu’un qui s’en fiche totalement de ce que tu fais',
  },
  {
    a: 'Te faire surprendre en plein acte par tes parents',
    b: 'Surprendre tes parents en plein acte',
  },
  {
    a: 'Ne plus jamais pouvoir embrasser personne',
    b: 'Ne plus jamais pouvoir faire de câlins à personne',
  },
  {
    a: 'Découvrir tous les secrets de ton/ta partenaire',
    b: 'Qu’il/elle découvre absolument tous tes secrets',
  },
  {
    a: 'Avoir un(e) sex friend parfait(e) mais zéro amour',
    b: 'Avoir le grand amour mais du sexe moyen toute ta vie',
  },
  {
    a: 'Faire un rendez-vous amoureux à 500 € dans un palace',
    b: 'Une nuit sauvage improvisée dans une voiture sous les étoiles',
  },
  {
    a: 'Que ton/ta partenaire soit trop bruyant(e) au lit',
    b: 'Qu’il/elle ne fasse absolument aucun bruit, comme une statue',
  },
  {
    a: 'Être riche et célèbre mais célibataire toute ta vie',
    b: 'Vivre simplement mais avec l’amour fou de ta vie',
  },
  {
    a: 'Envoyer un vocal de 10 secondes ultra chaud à ton crush maintenant',
    b: 'Ne plus utiliser WhatsApp pendant 7 jours complets',
  },
  {
    a: 'Revenir 5 ans en arrière avec tes souvenirs actuels',
    b: 'Avancer de 5 ans dans le futur avec 100 000 € sur ton compte',
  },
  {
    a: 'Toujours dire la vérité crue sans aucun filtre',
    b: 'Ne plus jamais pouvoir dire "non" à un défi',
  },
  {
    a: 'Un week-end entier enfermé(e) avec ton ex',
    b: 'Un dîner de 3 heures avec la pire personne de ton entourage',
  },
];

export const KMK_CELEBRITIES = [
  'Rihanna',
  'Beyoncé',
  'Zendaya',
  'Burna Boy',
  'Aya Nakamura',
  'Kylian Mbappé',
  'Michael B. Jordan',
  'Scarlett Johansson',
  'Drake',
  'Shakira',
  'Dadju',
  'Margot Robbie',
];
