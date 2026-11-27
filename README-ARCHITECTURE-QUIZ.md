# Architecture du projet — ABIFA Quiz Live

Application **Next.js 16 (App Router) + React 19 + TypeScript**, déployée sur **Vercel**, avec l'état de la partie stocké dans **Upstash Redis**.

## Vue d'ensemble

```
Téléphone joueur (/play)  ──┐                         ┌── Upstash Redis (état de la partie)
Écran animateur (/host)   ──┼──►  Routes API Next.js ─┤
                            │     (app/api/*)         └── (en local : mémoire du processus)
                            └── interrogation toutes les ~1 s (état + stickers)
```

- Le **navigateur** affiche l'interface (`components/`) et interroge le serveur environ chaque seconde.
- Le **serveur** (routes `app/api/`) ne garde rien en mémoire : à chaque appel il lit/écrit dans la base via `lib/game.ts` → `lib/db.ts`. C'est obligatoire sur Vercel (fonctions éphémères, sans mémoire partagée).
- L'**animateur** pilote la partie (lancer, question suivante…) et déclenche la fin du chrono. Les joueurs ne font que répondre et réagir.

## Arborescence

```
abifa-quiz-next/
├── app/                      Pages et routes API (le « routeur » Next.js)
│   ├── layout.tsx            Cadre commun : langue fr, titre, couleur du navigateur, charge globals.css
│   ├── globals.css           Tout le style du site (couleurs, boutons, plateau animateur, stickers, podium…)
│   ├── icon.jpeg             Icône d'onglet (logo ABIFA)
│   ├── page.tsx              Page « / » : redirige simplement vers /play
│   ├── play/page.tsx         Page joueur (/play) : affiche <PlayClient />
│   ├── host/page.tsx         Page animateur (/host) : affiche <HostClient />
│   └── api/                  Routes serveur (une route = un fichier route.ts)
│       ├── join/             POST  — un joueur s'inscrit avec un pseudo, reçoit son jeton secret
│       ├── answer/           POST  — un joueur envoie sa réponse (A/B/C/D) à la question en cours
│       ├── react/            POST  — un joueur envoie un sticker (limité à 4 par seconde)
│       ├── state/            GET   — état PUBLIC du quiz, identique pour tous (mis en cache 1 s)
│       ├── reactions/        GET   — derniers stickers envoyés (mis en cache 1 s)
│       ├── time/             GET   — heure du serveur, pour synchroniser les chronos des téléphones
│       ├── tick/             POST  — filet de sécurité : clôt une question dont le temps est écoulé
│       └── host/             Routes réservées à l'animateur (cookie requis, sauf login)
│           ├── login/        POST connexion avec HOST_KEY (pose le cookie) · GET « suis-je connecté ? »
│           ├── state/        GET   — état complet pour l'animateur (nombre de réponses, liste des joueurs)
│           └── action/       POST  — commandes : start, reveal, next, kick, reset
│
├── components/               Interface (composants React, côté navigateur)
│   ├── play-client.tsx       Écran joueur : inscription, question + chrono, résultat, classement, barre de stickers
│   ├── host-client.tsx       Écran animateur : connexion, QR code, question, résultats, podium, boutons de contrôle
│   ├── hooks.tsx             Outils partagés : appels API, interrogation périodique, horloge synchronisée, récupération des stickers
│   ├── fly.tsx               Couche d'animation des stickers qui montent et remplissent l'écran
│   └── ui.tsx                Petits éléments communs : logo, pastilles, podium, lettres A/B/C/D
│
├── lib/                      Logique serveur (jamais envoyée au navigateur)
│   ├── game.ts               CŒUR DU JEU : inscription, réponses, calcul des points, passage de question, réinitialisation, stickers
│   ├── questions.ts          Les 15 questions (la bonne réponse est toujours la 1re de la liste ; le mélange est automatique)
│   ├── db.ts                 Accès aux données : Upstash Redis en ligne, mémoire locale pour les tests
│   ├── auth.ts               Sécurité de l'animateur : vérifie HOST_KEY, crée et contrôle le cookie signé (12 h)
│   └── http.ts               Aides pour les routes : réponses JSON, lecture sécurisée du corps de requête, gestion d'erreurs
│
├── public/img/logo.jpeg      Logo ABIFA affiché dans l'interface
├── next.config.mjs           Réglages Next.js : en-têtes de sécurité et politique CSP (en production)
├── vercel.json               Région des fonctions Vercel (fra1 = Francfort)
├── package.json              Dépendances et commandes (dev, build, start)
├── package-lock.json         Versions exactes installées (à conserver, utilisée par Vercel)
├── tsconfig.json             Réglages TypeScript
├── .env.example              Modèle des variables d'environnement (HOST_KEY, Upstash, durées…)
├── .gitignore                Fichiers à ne jamais envoyer sur GitHub (node_modules, .env, .next…)
├── LISEZMOI.md               Mode d'emploi : tests en local et mise en ligne sur Vercel
└── README-ARCHITECTURE.md    Ce fichier
```

## Détail des fichiers importants

### `lib/game.ts` — le cerveau
| Fonction | Rôle |
|---|---|
| `join` | Valide le pseudo (2–16 caractères, unique), crée le joueur et son jeton secret |
| `submitAnswer` | Accepte UNE réponse par joueur et par question, uniquement pendant la fenêtre de temps |
| `hostAction('start')` | Mélange l'ordre des 15 questions **et** des 4 propositions, tire la valeur de chaque question (100/200/300/400/500), lance la question 1 |
| `reveal` (interne) | Calcule les points : valeur de la question + bonus de rapidité (jusqu'à +50 %) si bonne réponse, 0 sinon ; construit le classement |
| `hostAction('next')` | Passe à la question suivante, ou au classement final après la 15e |
| `hostAction('kick' / 'reset')` | Exclut un joueur / efface toute la partie |
| `tick` | Filet de sécurité qui clôt une question expirée si l'animateur ne l'a pas fait |
| `addReaction` / `getReactions` | Enregistre et relit les stickers |
| `getPublic` / `hostState` | Construisent l'état envoyé aux joueurs / à l'animateur |

Les transitions sont **protégées par un verrou** et **idempotentes** (les relancer deux fois ne casse rien).

### `lib/db.ts` — les données
- Une interface commune `Db` avec deux implémentations : **Upstash** (production) et **mémoire** (tests locaux uniquement, refusée sur Vercel).
- Données stockées sous le préfixe `qz:` : partie en cours (`cur`), ordre des questions (`order`), état public (`pub`), joueurs (`players`), pseudos pris (`pseudos`), réponses par question (`ans:0` à `ans:49`), stickers (`react`).

### Ce que voient les joueurs (sécurité)
- `/api/state` ne contient **jamais** la bonne réponse pendant une question : elle n'apparaît qu'à l'étape « résultats ».
- Chaque joueur a un **jeton secret** (gardé dans son navigateur). L'identifiant public (numéro) utilisé dans les classements ne permet pas de répondre à sa place.

## Déroulement d'une partie

1. **Salon** : les joueurs scannent le QR code → `/play` → `POST /api/join`. L'animateur voit la liste sur `/host`.
2. **Lancer** : bouton animateur → `action start` → question 1 (décompte « Prépare-toi » de 3 s, puis 20 s).
3. **Question** : les téléphones affichent les 4 propositions ; chaque réponse part vers `/api/answer`.
4. **Fin de question** : l'écran animateur déclenche `reveal` quand le temps est écoulé ou que tout le monde a répondu → points calculés, bonne réponse et explication affichées.
5. **Suivante** : bouton animateur → `next`… jusqu'à la 15e question, puis **podium final**.
6. **Pendant tout le jeu** : les stickers partent vers `/api/react` et reviennent via `/api/reactions` pour s'animer sur tous les écrans.

## Où modifier quoi

| Je veux… | Fichier |
|---|---|
| Changer / ajouter des questions | `lib/questions.ts` |
| Changer la durée d'une question, le décompte | variables `QUESTION_SECONDS`, `READY_SECONDS` (`.env.example`) |
| Changer les valeurs de points possibles (100–500) ou le bonus de rapidité | `lib/game.ts` (`VALUES`, et le `0.5` dans `reveal`) |
| Changer les stickers disponibles | `EMOJIS` dans `lib/game.ts` **et** dans `components/play-client.tsx` |
| Changer les couleurs, tailles, apparence | `app/globals.css` |
| Changer les textes de l'écran joueur / animateur | `components/play-client.tsx` / `components/host-client.tsx` |
| Changer le code animateur | variable `HOST_KEY` (Vercel → Settings → Environment Variables), puis redéployer |
| Changer le nombre maximum de joueurs | variable `MAX_PLAYERS` |
