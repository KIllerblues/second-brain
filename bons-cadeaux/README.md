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

## Lancer en local

```bash
cd bons-cadeaux
npm install
npm start          # http://localhost:3000
npm test           # parcours complet testé automatiquement
```

Sans clés Stripe ni SMTP, l'application tourne en **mode démo** :
- les paiements sont simulés ;
- les emails ne partent pas, mais ils sont visibles dans « Emails envoyés ».

La boutique d'exemple est sur `/s/demo`.

## Passer en production

1. **Hébergement** : n'importe quel hébergeur Node.js avec un disque persistant pour la base SQLite (Render, Railway, Fly.io, un VPS…). Node 22.13 ou plus récent est requis.
2. **Configuration** : copier `.env.example` vers `.env` et remplir les valeurs. Elles doivent être chargées dans l'environnement du serveur, par exemple avec l'interface de l'hébergeur ou `node --env-file=.env src/server.js`.
3. **Stripe** :
   - activer Stripe Connect dans le tableau de bord Stripe ;
   - mettre la clé secrète dans `STRIPE_SECRET_KEY` ;
   - créer un webhook vers `https://ton-domaine/webhooks/stripe` sur l'événement `checkout.session.completed`, et mettre son secret dans `STRIPE_WEBHOOK_SECRET`.
4. **Emails** : un SMTP transactionnel (Brevo, Postmark, Mailjet…) dans `SMTP_URL`.
5. **Ta love room** : crée ton compte, ajoute tes prestations, puis colle le bouton depuis « Intégrer à mon site ».

## À valider avant d'ouvrir aux autres commerçants

- **Juridique** : CGV de la plateforme, mentions légales, politique de confidentialité (RGPD), et durée de validité minimale des bons. Fais-les vérifier par un juriste.
- **TVA** : un bon pour une seule prestation à un seul taux est un bon à usage unique, avec TVA due à la vente. Un montant libre utilisable sur des taux différents est un bon à usages multiples. C'est au commerçant de le traiter dans sa comptabilité. La commission de la plateforme est, elle, ta propre facture de service.
- **Facturation de l'abonnement à 29 €** : la formule existe dans l'application, mais le prélèvement mensuel n'est pas encore branché. Il faudra un abonnement Stripe Billing.
- **Mot de passe oublié** : pas encore disponible.

## Structure

```
src/server.js    routes, sessions, webhooks, tâches planifiées
src/core.js      règles métier : codes, montants, émission, utilisation, commandes
src/views.js     pages HTML et emails
src/services.js  Stripe et envoi d'emails
src/db.js        schéma SQLite
public/          styles, aperçu en direct, widget à intégrer
test/            test du parcours complet
```
