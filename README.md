# 🎮 WhaBots — Bot WhatsApp de Jeux pour Groupes

Bot WhatsApp multi-groupes construit avec **Node.js**, **Baileys** (léger, sans navigateur Chrome) et **Supabase (PostgreSQL)** pour animer vos groupes avec des jeux, des quiz quotidiens, des classements et Yuri, son animatrice IA optionnelle.

## ✨ Fonctionnalités

- **40 jeux** : quiz, devinettes, pendu, anagrammes, calcul mental, morpion, Puissance 4, Loup-Garou, Infiltré, Blind Test Afro, Juste Prix 237, Motus, Dés Menteurs, jeux d'ambiance & soirée 18+ et tournois.
- **Défi quotidien (`!defi`)** : une question commune chaque jour (heure du Cameroun), une réponse récompensée par joueur et un classement du groupe (`!defi top`).
- **Quiz & Devinettes** : thèmes Afrique/Cameroun, quiz IA sur thème libre, réponses tolérant les accents et petites fautes, indices et manches chronométrées.
- **Classements & Profils** : scores persistants avec Supabase (`!top`, `!top global`, `!profil`) et classement quotidien distinct.
- **Yuri, animatrice IA optionnelle** : nécessite `GEMINI_API_KEY` pour les fonctions génératives.
- **Sessions multi-appareils** : connexion par QR code ou code d'appairage, avec stockage local ou Supabase.
- **Mode mémoire** : sans variables Supabase, le bot démarre, mais les scores ne sont pas conservés après redémarrage.

## 🚀 Installation & Démarrage

### 1. Installer les dépendances
```bash
npm install
```

### 2. Configurer `.env`
Copie `.env.example` vers `.env` :
```bash
copy .env.example .env
```
Renseigne tes clés Supabase (`SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`). `GEMINI_API_KEY` est facultative.

### 3. Créer les tables dans Supabase
Ouvre l'éditeur SQL (**SQL Editor**) de ton projet Supabase et exécute le contenu de [`supabase/schema.sql`](supabase/schema.sql). Si le bot est déjà déployé, exécute à nouveau le script pour créer la table des scores du défi quotidien.

### 4. Lancer le bot
```bash
npm start
```
Scanne le **QR Code** affiché dans le terminal depuis WhatsApp (*Appareils connectés → Connecter un appareil*), ou configure `PAIRING_PHONE_NUMBER` dans `.env` pour utiliser un code d'appairage.

## 📋 Commandes WhatsApp

| Commande | Description |
| :--- | :--- |
| `!aide` | Affiche le menu des jeux |
| `!defi` | Affiche la question du jour (répondre A/B/C/D ou par le texte) |
| `!defi top` | Affiche le classement quotidien du groupe |
| `!quiz [nb\|thème]` | Lance un quiz (ex: `!quiz`, `!quiz 10`, `!quiz science 5`) |
| `!quiz categories` | Liste les catégories disponibles |
| `!devinette [nb]` | Lance une session de devinettes (ex: `!devinette 5`) |
| `!indice` | Donne un indice pour la manche en cours |
| `!skip` | Passe la question / devinette et révèle la réponse |
| `!stop` | Arrête la partie en cours et affiche le podium |
| `!top` | Affiche le classement du groupe |
| `!top global` | Affiche le classement général tous groupes |
| `!profil` | Affiche tes statistiques dans le groupe |
