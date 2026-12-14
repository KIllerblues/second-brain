# Offrio : plateforme de bons cadeaux en ligne

Un équivalent de Gift Up, en français, pour vendre des bons cadeaux sur n'importe quel site. Il sert à ta love room, et d'autres commerçants peuvent s'y inscrire et te payer une commission.

> Le nom « Offrio » est provisoire. Change-le avec la variable `BRAND_NAME`.

## Ce que fait l'application

**Pour l'acheteur (la boutique `/s/nom-de-la-boutique`)**
- Choix d'une prestation à prix fixe (par exemple « Nuit romantique avec jacuzzi ») ou d'un montant, fixe ou libre.
- 7 designs de carte, prénom du destinataire, message, et aperçu en direct.
- Le bon est reçu par l'acheteur ou envoyé au destinataire, tout de suite ou à une date choisie.
- Code promo, et jusqu'à 50 bons par commande (entreprises, CSE).
- Paiement par Stripe Checkout (carte, Apple Pay, Google Pay).
- Page du bon avec QR code, à imprimer ou à enregistrer en PDF.
- Vérification du solde en libre-service.

**Pour le commerçant (`/tableau`)**
- Tableau de bord : ventes du mois, total vendu, solde restant à honorer.
- Validation d'un bon au comptoir, avec utilisation partielle.
- Liste des bons avec recherche et filtres, export CSV compatible Excel.
- Pour chaque bon : historique, renvoi de l'email, ajustement du solde, annulation.
- Bons offerts (concours, geste commercial), sans commission.
- Prestations, codes promo, couleurs, logo, durée de validité, conditions.
- Intégration : lien direct, bouton « Offrir un bon cadeau », boutique intégrée dans une page, QR code pour les flyers.
- Connexion Stripe Connect : l'argent va directement au commerçant, et la plateforme prélève sa commission au passage.
- Journal des emails envoyés.

**Pour toi, le propriétaire de la plateforme (`/admin?token=…`)**
- Liste des commerçants, volume vendu, commissions encaissées.
- Deux formules : commission (3,49 % par défaut, minimum 0,50 €) ou abonnement (0 % de commission).

**Automatique**
- Envoi des bons programmés.
- Rappel au destinataire 30 jours avant l'expiration.

## Architecture

- **Vercel** : héberge l'application (une fonction Node.js qui fait tourner Express, `api/index.js`) et les fichiers statiques (`public/static`). Une tâche planifiée (`vercel.json`) appelle `/cron` chaque matin vers 9 h, heure de Paris : envoi des bons programmés et rappels d'expiration.
- **Supabase** : base de données Postgres. Le schéma est dans `supabase/migrations/001_offrio.sql`. La sécurité au niveau des lignes (RLS) est activée sans règle : la clé publique ne donne accès à rien, seul le serveur lit et écrit.
- **Stripe** : paiement par Stripe Checkout. Avec Stripe Connect, l'argent va directement au commerçant et la commission revient à la plateforme. Sans compte Connect, comme pour ta propre love room, l'argent arrive sur le compte de la plateforme.

## Mise en ligne (Vercel + Supabase + Stripe en mode test)

### 1. Supabase (5 min)
1. Sur supabase.com : **New project**, région **Paris (eu-west-3)**. Note le mot de passe de la base.
2. **SQL Editor > New query** : colle tout le fichier `supabase/migrations/001_offrio.sql`, puis **Run**.
3. **Project Settings > Database > Connection string > Transaction pooler** (port 6543) : copie l'URL et remplace `[YOUR-PASSWORD]` par le mot de passe. C'est la valeur de `DATABASE_URL`.

### 2. Vercel (5 min)
1. Sur vercel.com : **Add New > Project**, importe le dépôt GitHub `second-brain`.
2. **Root Directory** : `bons-cadeaux`. Framework : **Other**. Ne touche à rien d'autre.
3. **Environment Variables** : ajoute celles de `.env.example`.
   - `DATABASE_URL` : l'URL Supabase de l'étape 1.
   - `SESSION_SECRET`, `CRON_SECRET`, `ADMIN_TOKEN` : trois longues chaînes aléatoires différentes.
   - `STRIPE_SECRET_KEY` : la clé de **test** du compte immo fuel / formation (`sk_test_…`, Stripe > Développeurs > Clés API, avec « Mode test » activé).
4. **Deploy**. L'adresse du site s'affiche (par exemple `offrio-xxx.vercel.app`). Vérifie `https://…/sante` : il doit répondre `{"ok":true}`.

### 3. Webhook Stripe (3 min)
1. Stripe, en mode test : **Développeurs > Webhooks > Ajouter un endpoint**.
2. URL : `https://ton-adresse-vercel/webhooks/stripe`. Événements : `checkout.session.completed` et `checkout.session.async_payment_succeeded`.
3. Copie le secret de signature (`whsec_…`) dans la variable Vercel `STRIPE_WEBHOOK_SECRET`, puis **Redeploy**.

### 4. Tester un achat
Carte de test Stripe : `4242 4242 4242 4242`, n'importe quelle date future, n'importe quel code.

### Passer en réel plus tard
Remplace les clés `sk_test_`/`whsec_` de test par les clés réelles, active **Stripe Connect** sur le compte (nécessaire pour que d'autres commerçants soient payés directement), branche un SMTP (`SMTP_URL`) et un nom de domaine.

## Développer en local

Il faut Node 20+ et une base Postgres (le projet Supabase convient aussi).

```bash
cd bons-cadeaux
npm install
cp .env.example .env      # puis remplir DATABASE_URL au minimum
npm run dev               # http://localhost:3000
TEST_DATABASE_URL=postgres://… npm test   # ⚠ la base de test est vidée à chaque lancement
```

Sans clé Stripe ni SMTP, l'application tourne en **mode démo** : paiements simulés, emails visibles dans « Emails envoyés ».

## À valider avant d'ouvrir aux autres commerçants

- **Juridique** : CGV de la plateforme, mentions légales, politique de confidentialité (RGPD), et durée de validité minimale des bons. Fais-les vérifier par un juriste.
- **TVA** : un bon pour une seule prestation à un seul taux est un bon à usage unique, avec TVA due à la vente. Un montant libre utilisable sur des taux différents est un bon à usages multiples. C'est au commerçant de le traiter dans sa comptabilité. La commission de la plateforme est, elle, ta propre facture de service.
- **Facturation de l'abonnement à 29 €** : la formule existe dans l'application, mais le prélèvement mensuel n'est pas encore branché. Il faudra un abonnement Stripe Billing.
- **Mot de passe oublié** : pas encore disponible.

## Structure

```
api/index.js                 point d'entrée Vercel
vercel.json                  redirections et tâche planifiée quotidienne
supabase/migrations/         schéma de la base (à coller dans Supabase)
src/app.js                   routes, sessions, webhook Stripe, tâche /cron
src/core.js                  règles métier : codes, montants, émission, utilisation, commandes
src/views.js                 pages HTML et emails
src/services.js              Stripe et envoi d'emails
src/db.js                    connexion Postgres
src/server.js                lancement en local
public/static/               styles, aperçu en direct, widget à intégrer
test/                        test du parcours complet
```
