# 🎮 WhaBots — Bot WhatsApp de Jeux pour Groupes

Bot WhatsApp multi-groupes construit avec **Node.js**, **Baileys** (léger, sans navigateur Chrome) et **Supabase (PostgreSQL)** pour animer vos groupes de discussion avec des **Quiz / Culture générale** et des **Devinettes**.

## ✨ Fonctionnalités

- **Quiz & Culture générale (`!quiz`)** : 7 thèmes (`culture`, `geo`, `science`, `histoire`, `pop`, `sport`, `tech`), QCM ou réponse directe, bonus de rapidité, séries (streaks), indices.
- **Devinettes (`!devinette`)** : énigmes en français avec tolérance aux fautes de frappe/accents/articles et indices progressifs.
- **Classements & Profils (`!top`, `!top global`, `!profil`)** : sauvegarde persistante par groupe et classement global dans **Supabase**.
- **Mode sans friction** : si les variables Supabase ne sont pas encore renseignées, le bot démarre quand même en mode mémoire pour tester immédiatement.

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
Renseigne tes clés Supabase (`SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`).

### 3. Créer les tables dans Supabase
Ouvre l'éditeur SQL (**SQL Editor**) de ton projet Supabase et exécute le contenu de [`supabase/schema.sql`](supabase/schema.sql).

### 4. Lancer le bot
```bash
npm start
```
Scanne le **QR Code** affiché dans le terminal depuis WhatsApp (*Appareils connectés → Connecter un appareil*), ou configure `PAIRING_PHONE_NUMBER` dans `.env` pour utiliser un code d'appairage.

## 📋 Commandes WhatsApp

| Commande | Description |
| :--- | :--- |
| `!aide` | Affiche le menu des jeux |
| `!quiz [nb\|thème]` | Lance un quiz (ex: `!quiz`, `!quiz 10`, `!quiz science 5`) |
| `!quiz categories` | Liste les catégories disponibles |
| `!devinette [nb]` | Lance une session de devinettes (ex: `!devinette 5`) |
| `!indice` | Donne un indice pour la manche en cours |
| `!skip` | Passe la question / devinette et révèle la réponse |
| `!stop` | Arrête la partie en cours et affiche le podium |
| `!top` | Affiche le classement du groupe |
| `!top global` | Affiche le classement général tous groupes |
| `!profil` | Affiche tes statistiques dans le groupe |
