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

Sur Vercel, le code tourne dans des fonctions éphémères : pas de mémoire partagée, pas de connexion permanente (donc ni WebSocket ni serveur Node qui garde la partie en mémoire). L'état du quiz est donc stocké dans **Supabase (PostgreSQL)**, et les téléphones interrogent le serveur chaque seconde environ (les réponses sont mises en cache 1 s par le CDN de Vercel pour limiter les appels). Conséquence : les changements (nouvelle question, résultats, stickers) arrivent avec **1 à 2 secondes de décalage**, comme dans la plupart des quiz en ligne.

## 1. Tester en local (sans compte Supabase)

1. Node.js 20 ou plus (https://nodejs.org).
2. Dans le dossier : `npm install`
3. `npm run dev` puis ouvrez http://localhost:3000/host — code animateur par défaut en local : **abifa**.
4. Ouvrez http://localhost:3000/play dans d'autres fenêtres (navigation privée) pour simuler des joueurs. Pour aller vite : `QUESTION_SECONDS=5` (Windows PowerShell : `$env:QUESTION_SECONDS="5"; npm run dev`).
5. Le mode local garde les données en mémoire : relancer le serveur remet tout à zéro. **Ce mode ne fonctionne pas sur Vercel** (il faut Supabase).

**Test avec de vrais téléphones (même Wi-Fi)** : `npm run build`, puis (PowerShell) `$env:QUIZ_ALLOW_MEMORY="1"; npm start -- -H 0.0.0.0`. Trouvez l'IP de l'ordinateur (`ipconfig`, IPv4, ex. 192.168.1.20), ouvrez `http://192.168.1.20:3000/host` **sur l'ordinateur avec cette adresse** (pas localhost) : le QR code pointera vers la bonne adresse. Autorisez Node dans le pare-feu Windows si demandé.

## 2. Mettre en ligne sur Vercel

1. Envoyez le projet sur GitHub (sans `node_modules` ni `.env`), puis sur vercel.com : **Add New → Project → importez le dépôt**. Framework : Next.js (détecté), aucune commande à changer.
2. Dans **Supabase** : créez un projet, exécutez `supabase-schema.sql` dans l'**SQL Editor**.
3. Dans le projet Vercel : **Settings → Environment Variables** :
   - `SUPABASE_URL` (ex. `https://xgtveipkvjkrqrwdjvxs.supabase.co`)
   - `SUPABASE_SERVICE_ROLE_KEY` (clé `service_role` de Supabase, cochez **Sensitive**)
   - `HOST_KEY` (code animateur long et secret) pour _Production_ et _Preview_
4. **Redéployez** (Deployments → Redeploy) pour que les variables soient prises en compte.
5. Ouvrez `https://votre-projet.vercel.app/host`, entrez le code, puis testez avec 3 ou 4 téléphones.
6. Domaine personnalisé (ex. `quiz.abifadagoriinnovation.com`) : Settings → Domains → ajoutez-le ; Vercel indique l'enregistrement DNS (CNAME) à créer chez votre registrar.

`vercel.json` place les fonctions en région `fra1` (Francfort), proche de Supabase Europe et de l'Afrique de l'Ouest.

## Limites à connaître

- **Supabase gratuit : 500 Mo DB, 50 000 MAU, 2 GB bande passante.** Une soirée de 100 joueurs consomme quelques Mo. Surveillez le tableau de bord Supabase après votre premier test.
- **Vercel Hobby (gratuit)** : 1 000 000 d'invocations de fonctions par mois. D'après les conditions de Vercel, ce plan est destiné à un usage personnel non commercial : pour un usage d'entreprise, vérifiez les conditions ou passez en Pro.
- Une partie à la fois. « Réinitialiser » efface joueurs et scores. Notez le classement final (capture d'écran) avant de réinitialiser.
- **Ne fermez pas l'écran animateur pendant une question** : c'est lui qui déclenche la fin du chrono. Si l'écran animateur se ferme, un téléphone joueur prend le relais au bout de quelques secondes (filet de sécurité), mais mieux vaut ne pas en dépendre.
- **Projet Supabase gratuit** : mis en pause après 7 jours d'inactivité. Avant votre événement, ouvrez le dashboard Supabase et cliquez **Restore** si besoin.
