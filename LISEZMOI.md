# ABIFA Quiz Live (Next.js · Vercel)

Quiz en direct sur les **événements numériques majeurs organisés au Bénin en octobre et novembre 2026**.

- Les participants **scannent un QR code**, choisissent un **pseudo**, répondent à **15 questions** (4 propositions, une seule vraie) sur l’Africa Digital Expo, la Benin Digital & Innovation Week, le Cyber Africa Forum et l’AfriLabs Annual Gathering.
- Chaque question vaut **100, 200, 300, 400 ou 500 points (tirés au hasard)**. Bonne réponse = valeur de la question **+ bonus de rapidité jusqu'à +50 %**. Mauvaise ou pas de réponse = 0. Le gagnant a **le plus de points à la fin**.
- **Réactions en direct** : stickers (👏🔥😂😮❤️🎉💡🚀🤖🌍💪🙌) qui montent et remplissent l'écran de l'animateur et des joueurs, avec le pseudo de l'auteur.
- Ordre des questions et des propositions **mélangé à chaque partie**. Modifier les questions : `lib/questions.ts` (la bonne réponse est toujours la première de la liste `a`).

| Écran                  | Adresse                     | Pour qui                                                                                                                                                    |
| ---------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Animateur (à projeter) | `/host`                     | Code `HOST_KEY`. QR code, question, chrono, résultats, classement. Boutons : Lancer, Passer le chrono, Question suivante, Réinitialiser, exclure un pseudo. |
| Joueur (téléphone)     | `/play` (le QR code y mène) | Pseudo → réponses → stickers.                                                                                                                               |

## Pourquoi une base de données externe ?

Sur Vercel, le code tourne dans des fonctions éphémères : pas de mémoire partagée, pas de connexion permanente (donc ni WebSocket ni serveur Node qui garde la partie en mémoire). L'état du quiz est donc stocké dans **Upstash Redis** (gratuit), et les téléphones interrogent le serveur chaque seconde environ (les réponses sont mises en cache 1 s par le CDN de Vercel pour limiter les appels). Conséquence : les changements (nouvelle question, résultats, stickers) arrivent avec **1 à 2 secondes de décalage**, comme dans la plupart des quiz en ligne.

## 1. Tester en local (sans compte Upstash)

1. Node.js 20 ou plus (https://nodejs.org).
2. Dans le dossier : `npm install`
3. `npm run dev` puis ouvrez http://localhost:3000/host — code animateur par défaut en local : **abifa**.
4. Ouvrez http://localhost:3000/play dans d'autres fenêtres (navigation privée) pour simuler des joueurs. Pour aller vite : `QUESTION_SECONDS=5` (Windows PowerShell : `$env:QUESTION_SECONDS="5"; npm run dev`).
5. Le mode local garde les données en mémoire : relancer le serveur remet tout à zéro. **Ce mode ne fonctionne pas sur Vercel** (il faut Upstash).

**Test avec de vrais téléphones (même Wi-Fi)** : `npm run build`, puis (PowerShell) `$env:QUIZ_ALLOW_MEMORY="1"; npm start -- -H 0.0.0.0`. Trouvez l'IP de l'ordinateur (`ipconfig`, IPv4, ex. 192.168.1.20), ouvrez `http://192.168.1.20:3000/host` **sur l'ordinateur avec cette adresse** (pas localhost) : le QR code pointera vers la bonne adresse. Autorisez Node dans le pare-feu Windows si demandé.

## 2. Mettre en ligne sur Vercel

1. Envoyez le projet sur GitHub (sans `node_modules` ni `.env`), puis sur vercel.com : **Add New → Project → importez le dépôt**. Framework : Next.js (détecté), aucune commande à changer.
2. Dans le projet Vercel : **Storage** (ou Marketplace) → **Upstash Redis** → créez une base **gratuite**, région **Europe (ex. Frankfurt)** (la plus proche disponible pour l’Afrique de l’Ouest, à vérifier dans la liste proposée) et **connectez-la au projet**. Vercel ajoute seul les variables `KV_REST_API_URL` / `KV_REST_API_TOKEN`.
3. **Settings → Environment Variables** : ajoutez `HOST_KEY` (code animateur long et secret) pour _Production_.
4. **Redéployez** (Deployments → Redeploy) pour que les variables soient prises en compte.
5. Ouvrez `https://votre-projet.vercel.app/host`, entrez le code, puis testez avec 3 ou 4 téléphones.
6. Domaine personnalisé (ex. `quiz.abifadagoriinnovation.com`) : Settings → Domains → ajoutez-le ; Vercel indique l'enregistrement DNS (CNAME) à créer chez votre registrar.

`vercel.json` place les fonctions en région `fra1` (Francfort), proche d'Upstash Frankfurt et de l'Afrique de l'Ouest.

## Limites à connaître

- **Upstash gratuit : 500 000 commandes par mois.** Une soirée de 100 joueurs en consomme grossièrement quelques dizaines de milliers. Surveillez le tableau de bord Upstash après votre premier test. Si le cache du CDN ne se déclenchait pas, la consommation pourrait exploser : testez avant le jour J.
- **Vercel Hobby (gratuit)** : 1 000 000 d'invocations de fonctions par mois. D'après les conditions de Vercel, ce plan est destiné à un usage personnel non commercial : pour un usage d'entreprise, vérifiez les conditions ou passez en Pro.
- Une partie à la fois. « Réinitialiser » efface joueurs et scores. Notez le classement final (capture d'écran) avant de réinitialiser.
- **Ne fermez pas l'écran animateur pendant une question** : c'est lui qui déclenche la fin du chrono. Si l'écran animateur se ferme, un téléphone joueur prend le relais au bout de quelques secondes (filet de sécurité), mais mieux vaut ne pas en dépendre.
