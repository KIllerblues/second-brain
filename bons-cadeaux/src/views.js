// Gabarits HTML rendus côté serveur. Toute donnée utilisateur passe par e().
const { money, cardState, FEE_PERCENT, FEE_MIN } = require('./core');

const BRAND = process.env.BRAND_NAME || 'Offrio';

const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const date = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');
const pct = (n) => String(n).replace('.', ',');

const DESIGNS = {
  rose: { label: 'Rose poudré', bg: 'linear-gradient(135deg,#f6d5d9 0%,#e8a4b0 55%,#c96479 100%)', ink: '#3a1420' },
  nuit: { label: 'Nuit d’amour', bg: 'radial-gradient(circle at 20% 20%,#7a1f3d 0%,#3b0d1f 55%,#16050c 100%)', ink: '#fde8ee' },
  or: { label: 'Or champagne', bg: 'linear-gradient(135deg,#f7ecd6 0%,#e3c78f 50%,#b98a3e 100%)', ink: '#2e2210' },
  sauge: { label: 'Sauge zen', bg: 'linear-gradient(135deg,#e6eee3 0%,#b9cdb0 55%,#7c9a72 100%)', ink: '#1f2c1b' },
  ocean: { label: 'Océan', bg: 'linear-gradient(135deg,#d9ecf2 0%,#8fc2d4 50%,#2f7f9a 100%)', ink: '#0d2a35' },
  minuit: { label: 'Minuit', bg: 'linear-gradient(135deg,#2b2d42 0%,#14151f 100%)', ink: '#f2efe9' },
  fete: { label: 'Fête', bg: 'conic-gradient(from 210deg at 70% 30%,#ffd166,#ef476f,#7b2cbf,#ffd166)', ink: '#ffffff' },
};
const design = (id) => DESIGNS[id] || DESIGNS.rose;

function cardVisual({ designId, merchant, amountLabel, title, recipient, code, small = false }) {
  const d = design(designId);
  return `<div class="gc${small ? ' gc-sm' : ''}" style="background:${d.bg};color:${d.ink}" data-gc>
    <div class="gc-top">
      ${merchant.logo_url ? `<img class="gc-logo" src="${e(merchant.logo_url)}" alt="">` : `<span class="gc-brand">${e(merchant.name)}</span>`}
      <span class="gc-kind">Bon cadeau</span>
    </div>
    <div class="gc-mid">
      <div class="gc-amount" data-gc-amount>${e(amountLabel)}</div>
      <div class="gc-title" data-gc-title>${e(title || '')}</div>
    </div>
    <div class="gc-bot">
      <span data-gc-recipient>${recipient ? 'Pour ' + e(recipient) : ''}</span>
      <span class="gc-code">${e(code || '•••• •••• ••••')}</span>
    </div>
  </div>`;
}

function page({ title, body, merchant = null, bodyClass = '', head = '' }) {
  const accent = merchant?.color || '#b4234a';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/static/style.css">
<style>:root{--accent:${e(accent)}}</style>${head}
</head><body class="${bodyClass}">${body}</body></html>`;
}

const flash = (msg, kind = 'ok') => (msg ? `<div class="flash flash-${kind}">${e(msg)}</div>` : '');

// ======================= Site vitrine de la plateforme =======================
function landing() {
  const demoMerchant = { name: 'La Suite Écarlate', color: '#b4234a' };
  const body = `
<header class="nav"><a class="logo" href="/">${BRAND}<span>.</span></a>
  <nav><a href="#fonctionnement">Fonctionnement</a><a href="#fonctions">Fonctions</a><a href="#tarifs">Tarifs</a>
  <a href="/connexion">Connexion</a><a class="btn btn-sm" href="/inscription">Créer ma boutique</a></nav></header>

<section class="hero">
  <div class="hero-text">
    <p class="eyebrow">Bons cadeaux en ligne pour les indépendants</p>
    <h1>Vendez vos bons cadeaux en ligne, <em>même quand vous dormez.</em></h1>
    <p class="lead">Love room, spa, restaurant, gîte, coach, artisan&nbsp;: créez votre boutique de bons cadeaux en 5 minutes. Paiement, envoi par email et validation au comptoir, tout est inclus.</p>
    <div class="hero-cta"><a class="btn" href="/inscription">Créer ma boutique gratuitement</a><a class="btn btn-ghost" href="/s/demo">Voir une boutique démo</a></div>
    <p class="fine">Sans abonnement · ${pct(FEE_PERCENT)}&nbsp;% par bon vendu · Fonctionne sur n’importe quel site</p>
  </div>
  <div class="hero-visual">
    ${cardVisual({ designId: 'nuit', merchant: demoMerchant, amountLabel: '150,00 €', title: 'Nuit romantique avec jacuzzi', recipient: 'Camille', code: 'K7QM-2XPA-9RTD' })}
    <div class="hero-card-2">${cardVisual({ designId: 'or', merchant: { name: 'Spa Lumière' }, amountLabel: '80,00 €', title: 'Massage duo', recipient: 'Léa', small: true })}</div>
  </div>
</section>

<section class="band" id="fonctionnement"><div class="wrap">
  <h2>Trois étapes, zéro prise de tête</h2>
  <ol class="steps">
    <li><b>1. Créez votre boutique</b><span>Votre nom, vos couleurs, vos montants ou vos prestations (ex&nbsp;: «&nbsp;Nuit + petit-déjeuner&nbsp;»).</span></li>
    <li><b>2. Ajoutez-la à votre site</b><span>Un lien à partager sur Instagram, ou deux lignes de code à coller sur WordPress, Wix, Systeme.io, Shopify…</span></li>
    <li><b>3. Encaissez</b><span>Le client paie par carte, le bon part par email avec QR code, vous le validez en un clic le jour J.</span></li>
  </ol>
</div></section>

<section class="wrap" id="fonctions">
  <h2>Tout ce qu’il faut pour vendre des bons cadeaux</h2>
  <div class="features">
    ${[
      ['Boutique à votre image', 'Logo, couleur, 7 designs de cartes, message personnalisé.'],
      ['Montants ou prestations', 'Montants libres, montants fixes, ou prestations à prix fixe.'],
      ['Envoi programmé', 'Le bon arrive dans la boîte mail du destinataire le jour de son anniversaire.'],
      ['Validation au comptoir', 'Saisissez ou scannez le code, utilisez tout ou partie du solde.'],
      ['Solde partiel', 'Le client utilise 60 € aujourd’hui, garde le reste pour plus tard.'],
      ['Codes promo', 'Fête des mères, Saint-Valentin, Black Friday : –10 % en deux clics.'],
      ['Commandes en volume', 'Jusqu’à 50 bons en une commande pour les entreprises et CSE.'],
      ['Bons offerts', 'Créez des bons gratuits pour un concours, un geste commercial ou un partenaire.'],
      ['Rappels d’expiration', 'Le destinataire est relancé 30 jours avant la fin de validité.'],
      ['Export comptable', 'Export CSV des bons et des mouvements, solde restant à tout moment.'],
      ['Paiement direct', 'Avec Stripe, l’argent arrive directement sur votre compte bancaire.'],
      ['Vérification du solde', 'Vos clients consultent eux-mêmes le solde de leur bon.'],
    ].map(([t, d]) => `<div class="feature"><h3>${t}</h3><p>${d}</p></div>`).join('')}
  </div>
</section>

<section class="band band-dark"><div class="wrap usecases">
  <h2>Pensé pour les expériences</h2>
  <div class="chips">${['Love rooms', 'Spas & instituts', 'Gîtes & chambres d’hôtes', 'Restaurants', 'Escape games', 'Coachs & formateurs', 'Photographes', 'Cours & ateliers'].map((c) => `<span>${c}</span>`).join('')}</div>
  <p class="lead">Un bon cadeau, c’est un client payé d’avance, et souvent deux clients le jour J.</p>
</div></section>

<section class="wrap" id="tarifs">
  <h2>Des tarifs simples</h2>
  <div class="plans">
    <div class="plan"><h3>Commission</h3><p class="price">${pct(FEE_PERCENT)}&nbsp;%<small> par bon vendu</small></p>
      <ul><li>Aucun abonnement</li><li>Minimum ${money(FEE_MIN)} par bon</li><li>Toutes les fonctions incluses</li></ul>
      <a class="btn" href="/inscription">Commencer</a></div>
    <div class="plan plan-hl"><h3>Abonnement</h3><p class="price">29&nbsp;€<small> / mois</small></p>
      <ul><li>0&nbsp;% de commission</li><li>Idéal au-delà de 850&nbsp;€ de ventes par mois</li><li>Support prioritaire</li></ul>
      <a class="btn" href="/inscription?plan=abonnement">Choisir l’abonnement</a></div>
  </div>
  <p class="fine center">Frais bancaires Stripe en plus (environ 1,5&nbsp;% + 0,25&nbsp;€ par paiement en Europe).</p>
</section>

<section class="wrap faq">
  <h2>Questions fréquentes</h2>
  <details><summary>Faut-il un site internet ?</summary><p>Non. Votre boutique a sa propre adresse, à partager sur Instagram, Facebook, Google ou par SMS.</p></details>
  <details><summary>Quand est-ce que je reçois l’argent ?</summary><p>Avec Stripe connecté, l’argent du client arrive sur votre compte Stripe puis sur votre compte bancaire, selon le calendrier de versement Stripe.</p></details>
  <details><summary>Et si le client n’utilise pas son bon ?</summary><p>Vous choisissez la durée de validité. Le destinataire reçoit un rappel 30 jours avant l’expiration.</p></details>
  <details><summary>Comment je valide un bon ?</summary><p>Dans votre espace, rubrique «&nbsp;Valider un bon&nbsp;» : saisissez le code ou scannez le QR code avec votre téléphone, puis indiquez le montant utilisé.</p></details>
</section>

<footer class="foot"><div class="wrap"><span>${BRAND} · Bons cadeaux en ligne</span><a href="/connexion">Espace commerçant</a></div></footer>`;
  return page({ title: `${BRAND} · Vendez vos bons cadeaux en ligne`, body, bodyClass: 'site' });
}

// ======================= Authentification =======================
function authPage({ mode, error, values = {} }) {
  const signup = mode === 'signup';
  const body = `<main class="auth">
  <a class="logo" href="/">${BRAND}<span>.</span></a>
  <h1>${signup ? 'Créer ma boutique de bons cadeaux' : 'Connexion'}</h1>
  ${flash(error, 'err')}
  <form method="post" class="form">
    ${signup ? `<label>Nom de votre établissement<input name="name" required maxlength="80" value="${e(values.name)}" placeholder="La Suite Écarlate"></label>` : ''}
    <label>Email<input type="email" name="email" required value="${e(values.email)}" autocomplete="email"></label>
    <label>Mot de passe<input type="password" name="password" required minlength="8" autocomplete="${signup ? 'new-password' : 'current-password'}"></label>
    ${signup ? `<input type="hidden" name="plan" value="${e(values.plan || 'commission')}">` : ''}
    <button class="btn">${signup ? 'Créer ma boutique' : 'Se connecter'}</button>
  </form>
  <p class="fine">${signup ? 'Déjà inscrit ? <a href="/connexion">Se connecter</a>' : 'Pas encore de boutique ? <a href="/inscription">Créer un compte</a>'}</p>
</main>`;
  return page({ title: signup ? 'Inscription' : 'Connexion', body, bodyClass: 'site' });
}

// ======================= Boutique publique =======================
function shop({ merchant, products, error, values = {}, embed = false, cancelled = false }) {
  const amounts = merchant.amounts.split(',').map((a) => a.trim()).filter(Boolean);
  const v = values;
  const firstAmount = products.length ? '' : (v.amount || amounts[0] || 'custom');
  const designs = Object.entries(DESIGNS);
  const preview = cardVisual({
    designId: v.design || 'rose', merchant,
    amountLabel: products.length ? money(products[0].price, merchant.currency) : (firstAmount !== 'custom' ? money(Number(firstAmount) * 100, merchant.currency) : '—'),
    title: products.length ? products[0].title : '', recipient: v.recipient_name,
  });
  const body = `
${embed ? '' : `<header class="shop-head"><div class="wrap">
  ${merchant.logo_url ? `<img src="${e(merchant.logo_url)}" alt="" class="shop-logo">` : ''}<div><h1>${e(merchant.name)}</h1>
  <p>${e(merchant.tagline || 'Offrez un moment inoubliable')}</p></div></div></header>`}
<main class="wrap shop">
  <form method="post" action="/s/${e(merchant.slug)}/commande${embed ? '?embed=1' : ''}" class="shop-form" id="shopForm" ${embed ? 'target="_top"' : ''}>
    ${cancelled ? flash('Paiement annulé : votre commande n’a pas été débitée.', 'err') : ''}
    ${flash(error, 'err')}
    <section class="step"><h2><span>1</span> Choisissez votre cadeau</h2>
      ${products.length ? `<div class="options">${products.map((p, i) => `
        <label class="option"><input type="radio" name="product_id" value="${p.id}" data-label="${e(money(p.price, merchant.currency))}" data-title="${e(p.title)}" ${(v.product_id ? String(v.product_id) === String(p.id) : i === 0) ? 'checked' : ''}>
        <span><b>${e(p.title)}</b>${p.description ? `<small>${e(p.description)}</small>` : ''}<em>${money(p.price, merchant.currency)}</em></span></label>`).join('')}
        ${amounts.length ? `<label class="option"><input type="radio" name="product_id" value="" data-amount-mode ${v.product_id === '' ? 'checked' : ''}><span><b>Un montant au choix</b><small>Valable sur toutes les prestations</small></span></label>` : ''}
      </div>` : ''}
      <div class="amounts" data-amounts ${products.length && v.product_id !== '' ? 'hidden' : ''}>
        ${amounts.map((a) => `<label class="pill"><input type="radio" name="amount" value="${e(a)}" ${firstAmount === a || v.amount === a ? 'checked' : ''}><span>${money(Number(a) * 100, merchant.currency)}</span></label>`).join('')}
        ${merchant.allow_custom ? `<label class="pill"><input type="radio" name="amount" value="custom" ${firstAmount === 'custom' || v.amount === 'custom' ? 'checked' : ''}><span>Autre</span></label>
        <input class="custom-amount" name="custom_amount" inputmode="decimal" placeholder="Montant en €" value="${e(v.custom_amount)}" ${v.amount === 'custom' ? '' : 'hidden'}>` : ''}
      </div>
      <label class="qty">Quantité <input type="number" name="quantity" min="1" max="50" value="${e(v.quantity || 1)}"></label>
    </section>

    <section class="step"><h2><span>2</span> Personnalisez</h2>
      <div class="designs">${designs.map(([id, d], i) => `<label class="swatch" title="${e(d.label)}"><input type="radio" name="design" value="${id}" ${(v.design ? v.design === id : i === 0) ? 'checked' : ''}><span style="background:${d.bg}"></span></label>`).join('')}</div>
      <label>Prénom du destinataire<input name="recipient_name" maxlength="80" value="${e(v.recipient_name)}" placeholder="Camille"></label>
      <label>Votre message <small>(facultatif)</small><textarea name="message" maxlength="500" rows="3" placeholder="Joyeux anniversaire mon amour…">${e(v.message)}</textarea></label>
    </section>

    <section class="step"><h2><span>3</span> Envoi</h2>
      <div class="seg">
        <label><input type="radio" name="send_to" value="me" ${v.send_to !== 'recipient' ? 'checked' : ''}><span>Je le reçois pour l’offrir moi-même</span></label>
        <label><input type="radio" name="send_to" value="recipient" ${v.send_to === 'recipient' ? 'checked' : ''}><span>Envoyer directement au destinataire</span></label>
      </div>
      <div data-recipient ${v.send_to === 'recipient' ? '' : 'hidden'}>
        <label>Email du destinataire<input type="email" name="recipient_email" value="${e(v.recipient_email)}"></label>
        <label>Date d’envoi <small>(laisser vide pour envoyer tout de suite)</small><input type="date" name="deliver_on" value="${e(v.deliver_on)}" min="${new Date().toISOString().slice(0, 10)}"></label>
      </div>
      <div class="grid2">
        <label>Votre nom<input name="purchaser_name" required maxlength="80" value="${e(v.purchaser_name)}" autocomplete="name"></label>
        <label>Votre email<input type="email" name="purchaser_email" required value="${e(v.purchaser_email)}" autocomplete="email"></label>
      </div>
      <details class="promo" ${v.promo_code ? 'open' : ''}><summary>J’ai un code promo</summary><input name="promo_code" value="${e(v.promo_code)}" placeholder="CODE"></details>
    </section>
    <button class="btn btn-block">Payer et recevoir le bon</button>
    <p class="fine center">Paiement sécurisé${merchant.expiry_months ? ` · Valable ${merchant.expiry_months} mois` : ''}</p>
    ${merchant.terms ? `<details class="terms"><summary>Conditions d’utilisation</summary><p>${e(merchant.terms)}</p></details>` : ''}
  </form>
  <aside class="shop-preview"><div class="sticky">${preview}<p class="fine center">Aperçu de votre bon</p>
    ${embed ? '' : `<p class="center"><a class="fine" href="/s/${e(merchant.slug)}/solde">Vérifier le solde d’un bon</a></p>`}</div></aside>
</main>
${embed ? '' : `<footer class="foot"><div class="wrap"><span>Boutique propulsée par <a href="/">${BRAND}</a></span></div></footer>`}
<script>window.SHOP={currency:${JSON.stringify(merchant.currency)}};</script>
<script src="/static/shop.js" defer></script>`;
  return page({ title: `Bon cadeau · ${merchant.name}`, body, merchant, bodyClass: embed ? 'shop-page embed' : 'shop-page' });
}

function demoPay({ order, merchant }) {
  const body = `<main class="auth">
  <p class="eyebrow">Mode démo · aucun paiement réel</p>
  <h1>Paiement de ${money(order.total, order.currency)}</h1>
  <p>Stripe n’est pas encore configuré sur cette plateforme. En production, le client paie ici par carte bancaire, Apple Pay ou Google Pay.</p>
  <ul class="recap"><li>Sous-total<b>${money(order.subtotal, order.currency)}</b></li>
  ${order.discount ? `<li>Remise (${e(order.promo_code)})<b>−${money(order.discount, order.currency)}</b></li>` : ''}
  <li>Total<b>${money(order.total, order.currency)}</b></li></ul>
  <form method="post" action="/paiement-demo/${e(order.reference)}"><button class="btn btn-block">Simuler un paiement réussi</button></form>
  <p class="fine center"><a href="/s/${e(merchant.slug)}?annule=1">Annuler</a></p></main>`;
  return page({ title: 'Paiement', body, merchant, bodyClass: 'site' });
}

function thanks({ order, cards, merchant }) {
  const p = JSON.parse(order.payload);
  const scheduled = p.card.deliver_at;
  const toRecipient = p.card.recipient_email;
  const body = `<main class="wrap thanks">
  <p class="eyebrow">Commande ${e(order.reference)} confirmée</p>
  <h1>Merci ${e(order.purchaser_name)}&nbsp;!</h1>
  <p class="lead">${toRecipient
    ? (scheduled ? `Le bon sera envoyé à ${e(toRecipient)} le ${date(scheduled)}.` : `Le bon vient d’être envoyé à ${e(toRecipient)}.`)
    : `Votre bon vous a été envoyé à ${e(order.purchaser_email)}. Vous pouvez aussi l’imprimer dès maintenant.`}</p>
  <div class="thanks-cards">${cards.map((c) => `<a href="/b/${e(c.code)}" class="thanks-card">${cardVisual({ designId: c.design, merchant, amountLabel: money(c.initial_amount, c.currency), title: c.title, recipient: c.recipient_name, code: c.code, small: true })}<span>Voir et imprimer</span></a>`).join('')}</div>
  <p><a class="btn btn-ghost" href="/s/${e(merchant.slug)}">Offrir un autre bon</a></p></main>`;
  return page({ title: 'Merci !', body, merchant, bodyClass: 'site' });
}

function cardPage({ card, merchant, qr }) {
  const state = cardState(card);
  const body = `<main class="voucher">
  <div class="voucher-sheet">
    ${cardVisual({ designId: card.design, merchant, amountLabel: card.title && card.initial_amount === card.balance ? card.title : money(card.balance, card.currency), title: card.title ? money(card.initial_amount, card.currency) : '', recipient: card.recipient_name, code: card.code })}
    ${card.message ? `<blockquote class="message">${e(card.message)}${card.purchaser_name ? `<cite>— ${e(card.purchaser_name)}</cite>` : ''}</blockquote>` : ''}
    <div class="voucher-info">
      <div><small>Code</small><b class="mono">${e(card.code)}</b></div>
      <div><small>Solde</small><b>${money(card.balance, card.currency)}</b></div>
      <div><small>Valable jusqu’au</small><b>${card.expires_at ? date(card.expires_at) : 'Sans limite'}</b></div>
      <div><small>Statut</small><b class="state state-${state === 'valide' ? 'ok' : 'ko'}">${e(state)}</b></div>
    </div>
    <div class="voucher-qr"><img src="${qr}" alt="QR code du bon" width="132" height="132">
      <div><b>Comment l’utiliser&nbsp;?</b><p>Présentez ce bon (imprimé ou sur votre téléphone) chez ${e(merchant.name)}. ${merchant.website ? `Réservez sur <a href="${e(merchant.website)}">${e(merchant.website.replace(/^https?:\/\//, ''))}</a>.` : ''}${merchant.contact_email ? ` Contact : ${e(merchant.contact_email)}.` : ''}</p></div></div>
    ${merchant.terms ? `<p class="fine">${e(merchant.terms)}</p>` : ''}
  </div>
  <p class="noprint center"><button class="btn" onclick="print()">Imprimer / enregistrer en PDF</button></p>
</main>`;
  return page({ title: `Bon cadeau ${merchant.name}`, body, merchant, bodyClass: 'site voucher-page' });
}

function balancePage({ merchant, card, error, code }) {
  const body = `<main class="auth">
  <h1>Solde de votre bon</h1><p>${e(merchant.name)}</p>
  ${flash(error, 'err')}
  <form method="post" class="form"><label>Code du bon<input name="code" class="mono" required placeholder="XXXX-XXXX-XXXX" value="${e(code)}"></label><button class="btn">Vérifier</button></form>
  ${card ? `<div class="result"><p>Solde disponible</p><p class="big">${money(card.balance, card.currency)}</p>
    <p>Statut : <b>${e(cardState(card))}</b>${card.expires_at ? ` · valable jusqu’au ${date(card.expires_at)}` : ''}</p></div>` : ''}
  <p class="fine center"><a href="/s/${e(merchant.slug)}">Retour à la boutique</a></p></main>`;
  return page({ title: 'Solde', body, merchant, bodyClass: 'site' });
}

// ======================= Espace commerçant =======================
const NAV = [
  ['', 'Vue d’ensemble'], ['valider', 'Valider un bon'], ['bons', 'Bons vendus'], ['offrir', 'Créer un bon offert'],
  ['prestations', 'Prestations'], ['promos', 'Codes promo'], ['integrer', 'Intégrer à mon site'],
  ['emails', 'Emails envoyés'], ['parametres', 'Paramètres'],
];
function dash({ merchant, active, title, content, msg, err }) {
  const body = `<div class="dash">
  <aside class="side"><a class="logo" href="/tableau">${BRAND}<span>.</span></a>
    <p class="side-shop">${e(merchant.name)}<a href="/s/${e(merchant.slug)}" target="_blank">Voir ma boutique ↗</a></p>
    <nav>${NAV.map(([k, l]) => `<a href="/tableau${k ? '/' + k : ''}" class="${active === k ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <form method="post" action="/deconnexion"><button class="linklike">Déconnexion</button></form></aside>
  <main class="dash-main"><h1>${e(title)}</h1>${flash(msg)}${flash(err, 'err')}${content}</main></div>`;
  return page({ title: `${title} · ${BRAND}`, body, merchant, bodyClass: 'dash-page' });
}

const cardRow = (c) => `<tr><td><a class="mono" href="/tableau/bons/${c.id}">${e(c.code)}</a></td>
  <td>${e(c.title || 'Montant libre')}${c.complimentary ? ' <span class="tag">offert</span>' : ''}</td>
  <td>${e(c.recipient_name || c.purchaser_name || '—')}</td>
  <td class="num">${money(c.initial_amount, c.currency)}</td><td class="num">${money(c.balance, c.currency)}</td>
  <td><span class="state state-${cardState(c) === 'valide' ? 'ok' : 'ko'}">${e(cardState(c))}</span></td><td>${date(c.created_at)}</td></tr>`;
const cardsTable = (cards) => cards.length
  ? `<div class="table-wrap"><table><thead><tr><th>Code</th><th>Cadeau</th><th>Pour</th><th class="num">Valeur</th><th class="num">Solde</th><th>Statut</th><th>Créé le</th></tr></thead><tbody>${cards.map(cardRow).join('')}</tbody></table></div>`
  : '<p class="empty">Aucun bon pour l’instant.</p>';

function overview({ merchant, s, recent, baseUrl, live }) {
  const cur = merchant.currency;
  return dash({ merchant, active: '', title: 'Vue d’ensemble', content: `
  ${!live ? '<div class="notice"><b>Mode démo.</b> Les paiements sont simulés et les emails ne partent pas (vous les voyez dans «&nbsp;Emails envoyés&nbsp;»). Ajoutez vos clés Stripe et SMTP pour passer en réel.</div>' : ''}
  <div class="kpis">
    <div><small>Ventes ce mois</small><b>${money(s.month, cur)}</b></div>
    <div><small>Total vendu</small><b>${money(s.sold, cur)}</b></div>
    <div><small>Solde restant à honorer</small><b>${money(s.outstanding, cur)}</b></div>
    <div><small>Bons émis</small><b>${s.count}</b></div>
  </div>
  <div class="share"><div><b>Votre boutique</b><input readonly value="${e(baseUrl)}/s/${e(merchant.slug)}" onclick="this.select()"></div>
    <a class="btn btn-sm" href="/tableau/valider">Valider un bon</a></div>
  <h2>Derniers bons</h2>${cardsTable(recent)}` });
}

function cardsList({ merchant, cards, q, status }) {
  return dash({ merchant, active: 'bons', title: 'Bons vendus', content: `
  <form class="filters" method="get"><input name="q" value="${e(q)}" placeholder="Code, nom, email…">
  <select name="statut">${[['', 'Tous'], ['valide', 'Valides'], ['utilise', 'Utilisés'], ['expire', 'Expirés'], ['annule', 'Annulés']].map(([v, l]) => `<option value="${v}" ${status === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
  <button class="btn btn-sm">Filtrer</button><a class="btn btn-sm btn-ghost" href="/tableau/export.csv">Exporter CSV</a></form>
  ${cardsTable(cards)}` });
}

function cardDetail({ merchant, card, txs, order, msg, err }) {
  const st = cardState(card);
  return dash({ merchant, active: 'bons', title: `Bon ${card.code}`, msg, err, content: `
  <div class="detail">
    <div>${cardVisual({ designId: card.design, merchant, amountLabel: money(card.balance, card.currency), title: card.title, recipient: card.recipient_name, code: card.code, small: true })}
      <p><a href="/b/${e(card.code)}" target="_blank">Ouvrir la page du bon ↗</a></p></div>
    <dl class="dl">
      <dt>Statut</dt><dd><span class="state state-${st === 'valide' ? 'ok' : 'ko'}">${e(st)}</span></dd>
      <dt>Valeur initiale</dt><dd>${money(card.initial_amount, card.currency)}</dd>
      <dt>Solde</dt><dd><b>${money(card.balance, card.currency)}</b></dd>
      <dt>Expire le</dt><dd>${card.expires_at ? date(card.expires_at) : 'Jamais'}</dd>
      <dt>Acheteur</dt><dd>${e(card.purchaser_name || '—')} ${card.purchaser_email ? `&lt;${e(card.purchaser_email)}&gt;` : ''}</dd>
      <dt>Destinataire</dt><dd>${e(card.recipient_name || '—')} ${card.recipient_email ? `&lt;${e(card.recipient_email)}&gt;` : ''}</dd>
      <dt>Envoi</dt><dd>${card.delivered_at ? 'Envoyé le ' + date(card.delivered_at) : card.deliver_at ? 'Programmé le ' + date(card.deliver_at) : '—'}</dd>
      ${order ? `<dt>Commande</dt><dd>${e(order.reference)} · ${money(order.total, order.currency)}${order.discount ? ` (remise ${money(order.discount, order.currency)})` : ''}</dd>` : ''}
      ${card.message ? `<dt>Message</dt><dd>${e(card.message)}</dd>` : ''}
    </dl>
  </div>
  ${st === 'valide' ? `<form method="post" action="/tableau/valider" class="inline-form"><input type="hidden" name="code" value="${e(card.code)}"><input type="hidden" name="back" value="${card.id}">
    <label>Montant utilisé<input name="amount" inputmode="decimal" required placeholder="${(card.balance / 100).toFixed(2).replace('.', ',')}"></label>
    <label>Note<input name="note" placeholder="Nuit du 14/02"></label><button class="btn btn-sm">Utiliser</button></form>` : ''}
  <div class="actions">
    <form method="post" action="/tableau/bons/${card.id}/renvoyer"><input type="email" name="to" placeholder="Autre email (facultatif)"><button class="btn btn-sm btn-ghost">Renvoyer l’email</button></form>
    <form method="post" action="/tableau/bons/${card.id}/ajuster"><input name="amount" inputmode="decimal" placeholder="+20 ou -10" required><button class="btn btn-sm btn-ghost">Ajuster le solde</button></form>
    ${card.status !== 'void' ? `<form method="post" action="/tableau/bons/${card.id}/annuler" onsubmit="return confirm('Annuler définitivement ce bon ?')"><button class="btn btn-sm btn-danger">Annuler le bon</button></form>` : ''}
  </div>
  <h2>Historique</h2>
  <div class="table-wrap"><table><thead><tr><th>Date</th><th>Opération</th><th class="num">Montant</th><th class="num">Solde après</th><th>Note</th></tr></thead>
  <tbody>${txs.map((t) => `<tr><td>${date(t.created_at)}</td><td>${e(t.type)}</td><td class="num">${money(t.amount, card.currency)}</td><td class="num">${money(t.balance_after, card.currency)}</td><td>${e(t.note)}</td></tr>`).join('')}</tbody></table></div>` });
}

function redeemPage({ merchant, card, code, msg, err }) {
  const st = card ? cardState(card) : null;
  return dash({ merchant, active: 'valider', title: 'Valider un bon', msg, err, content: `
  <form method="get" class="redeem-search"><input name="code" class="mono big-input" placeholder="XXXX-XXXX-XXXX" value="${e(code)}" autofocus autocomplete="off">
    <button class="btn">Rechercher</button></form>
  <p class="fine">Astuce : le QR code du bon ouvre sa page. Avec votre téléphone, scannez-le puis saisissez ici le code affiché.</p>
  ${code && !card ? '<p class="empty">Aucun bon trouvé avec ce code dans votre boutique.</p>' : ''}
  ${card ? `<div class="redeem-card">
    <div><small>${e(card.title || 'Bon cadeau')} · pour ${e(card.recipient_name || card.purchaser_name || '—')}</small>
      <p class="big">${money(card.balance, card.currency)}</p>
      <p><span class="state state-${st === 'valide' ? 'ok' : 'ko'}">${e(st)}</span> · valeur initiale ${money(card.initial_amount, card.currency)}${card.expires_at ? ` · expire le ${date(card.expires_at)}` : ''}</p></div>
    ${st === 'valide' ? `<form method="post" class="inline-form"><input type="hidden" name="code" value="${e(card.code)}">
      <label>Montant à utiliser<input name="amount" inputmode="decimal" required value="${(card.balance / 100).toFixed(2).replace('.', ',')}"></label>
      <label>Note<input name="note" placeholder="Ex : nuit du 14/02"></label>
      <button class="btn">Valider l’utilisation</button></form>` : ''}
    <p><a href="/tableau/bons/${card.id}">Voir le détail et l’historique</a></p></div>` : ''}` });
}

function issuePage({ merchant, products, msg, err }) {
  return dash({ merchant, active: 'offrir', title: 'Créer un bon offert', msg, err, content: `
  <p>Pour un concours, un geste commercial, un partenaire ou un client fidèle. ${merchant.plan === 'abonnement' ? '' : 'Aucune commission n’est prélevée sur les bons offerts.'}</p>
  <form method="post" class="form narrow">
    <label>Prestation<select name="product_id"><option value="">Montant libre</option>${products.map((p) => `<option value="${p.id}">${e(p.title)} (${money(p.price, merchant.currency)})</option>`).join('')}</select></label>
    <label>Montant (si montant libre)<input name="amount" inputmode="decimal" placeholder="50"></label>
    <label>Prénom du destinataire<input name="recipient_name"></label>
    <label>Email du destinataire <small>(facultatif : sinon, imprimez le bon)</small><input type="email" name="recipient_email"></label>
    <label>Message<textarea name="message" rows="3"></textarea></label>
    <label>Design<select name="design">${Object.entries(DESIGNS).map(([k, d]) => `<option value="${k}">${d.label}</option>`).join('')}</select></label>
    <button class="btn">Créer le bon</button></form>` });
}

function productsPage({ merchant, products, msg, err }) {
  return dash({ merchant, active: 'prestations', title: 'Prestations', msg, err, content: `
  <p>Vendez des expériences à prix fixe (ex&nbsp;: «&nbsp;Nuit romantique + petit-déjeuner&nbsp;»). Elles s’affichent avant les montants libres.</p>
  ${products.length ? `<div class="table-wrap"><table><thead><tr><th>Prestation</th><th class="num">Prix</th><th>Statut</th><th></th></tr></thead><tbody>
  ${products.map((p) => `<tr><td><b>${e(p.title)}</b><br><small>${e(p.description)}</small></td><td class="num">${money(p.price, merchant.currency)}</td>
    <td>${p.active ? 'En vente' : 'Masquée'}</td><td class="row-actions">
    <form method="post" action="/tableau/prestations/${p.id}/basculer"><button class="linklike">${p.active ? 'Masquer' : 'Remettre en vente'}</button></form>
    <form method="post" action="/tableau/prestations/${p.id}/supprimer" onsubmit="return confirm('Supprimer ?')"><button class="linklike danger">Supprimer</button></form></td></tr>`).join('')}
  </tbody></table></div>` : '<p class="empty">Aucune prestation : seuls les montants libres sont proposés.</p>'}
  <h2>Ajouter une prestation</h2>
  <form method="post" class="form narrow"><label>Titre<input name="title" required maxlength="80" placeholder="Nuit romantique avec jacuzzi"></label>
  <label>Description<input name="description" maxlength="160" placeholder="Champagne, pétales de rose, départ tardif"></label>
  <label>Prix (€)<input name="price" inputmode="decimal" required placeholder="189"></label><button class="btn">Ajouter</button></form>` });
}

function promosPage({ merchant, promos, msg, err }) {
  return dash({ merchant, active: 'promos', title: 'Codes promo', msg, err, content: `
  ${promos.length ? `<div class="table-wrap"><table><thead><tr><th>Code</th><th>Remise</th><th>Utilisations</th><th>Expire</th><th></th></tr></thead><tbody>
  ${promos.map((p) => `<tr><td class="mono">${e(p.code)}</td><td>${p.percent_off ? p.percent_off + ' %' : money(p.amount_off, merchant.currency)}</td>
    <td>${p.uses}${p.max_uses ? ' / ' + p.max_uses : ''}</td><td>${p.expires_at ? e(p.expires_at) : '—'}</td>
    <td><form method="post" action="/tableau/promos/${p.id}/supprimer"><button class="linklike danger">Supprimer</button></form></td></tr>`).join('')}
  </tbody></table></div>` : '<p class="empty">Aucun code promo.</p>'}
  <h2>Nouveau code</h2>
  <form method="post" class="form narrow"><label>Code<input name="code" required maxlength="30" placeholder="STVALENTIN" style="text-transform:uppercase"></label>
  <div class="grid2"><label>Remise en %<input name="percent_off" type="number" min="0" max="100" placeholder="10"></label>
  <label>ou remise en €<input name="amount_off" inputmode="decimal" placeholder="15"></label></div>
  <div class="grid2"><label>Utilisations max <small>(0 = illimité)</small><input name="max_uses" type="number" min="0" value="0"></label>
  <label>Expire le<input type="date" name="expires_at"></label></div><button class="btn">Créer le code</button></form>` });
}

function integratePage({ merchant, baseUrl, qr }) {
  const url = `${baseUrl}/s/${merchant.slug}`;
  const btn = `<script src="${baseUrl}/static/embed.js" data-boutique="${merchant.slug}" data-texte="Offrir un bon cadeau" defer></script>`;
  const inline = `<div id="offrio-boutique"></div>\n<script src="${baseUrl}/static/embed.js" data-boutique="${merchant.slug}" data-mode="integre" defer></script>`;
  return dash({ merchant, active: 'integrer', title: 'Intégrer à mon site', content: `
  <h2>1. Le lien direct</h2><p>À mettre dans votre bio Instagram, votre fiche Google, vos SMS et vos emails.</p>
  <div class="share"><input readonly value="${e(url)}" onclick="this.select()"><a class="btn btn-sm" href="${e(url)}" target="_blank">Ouvrir</a></div>
  <h2>2. Un bouton « Offrir un bon cadeau »</h2><p>Collez ce code sur n’importe quelle page (WordPress, Wix, Webflow, Systeme.io, Shopify…). Il ouvre la boutique dans une fenêtre par-dessus votre site.</p>
  <textarea class="code" readonly rows="2" onclick="this.select()">${e(btn)}</textarea>
  <h2>3. La boutique intégrée dans la page</h2><textarea class="code" readonly rows="3" onclick="this.select()">${e(inline)}</textarea>
  <h2>4. Un QR code pour l’accueil ou vos flyers</h2><img src="${qr}" alt="QR code de la boutique" width="180" height="180" class="qr">` });
}

function emailsPage({ merchant, emails, live }) {
  return dash({ merchant, active: 'emails', title: 'Emails envoyés', content: `
  ${live ? '' : '<div class="notice">Aucun serveur SMTP configuré : les emails sont enregistrés ici sans être envoyés.</div>'}
  ${emails.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Destinataire</th><th>Objet</th><th>Statut</th><th></th></tr></thead><tbody>
  ${emails.map((m) => `<tr><td>${date(m.created_at)}</td><td>${e(m.to_addr)}</td><td>${e(m.subject)}</td><td>${e(m.status)}</td><td><a href="/tableau/emails/${m.id}" target="_blank">Voir</a></td></tr>`).join('')}
  </tbody></table></div>` : '<p class="empty">Aucun email.</p>'}` });
}

function settingsPage({ merchant, live, msg, err }) {
  const m = merchant;
  return dash({ merchant, active: 'parametres', title: 'Paramètres', msg, err, content: `
  <form method="post" class="form narrow">
    <h2>Boutique</h2>
    <label>Nom affiché<input name="name" required maxlength="80" value="${e(m.name)}"></label>
    <label>Accroche<input name="tagline" maxlength="120" value="${e(m.tagline)}" placeholder="Offrez une nuit inoubliable"></label>
    <label>Adresse de la boutique<span class="prefix">/s/<input name="slug" required pattern="[a-z0-9-]{3,40}" value="${e(m.slug)}"></span></label>
    <div class="grid2"><label>Couleur principale<input type="color" name="color" value="${e(m.color)}"></label>
    <label>Logo (URL d’image)<input name="logo_url" type="url" value="${e(m.logo_url)}" placeholder="https://…/logo.png"></label></div>
    <label>Votre site (lien de réservation)<input name="website" type="url" value="${e(m.website)}"></label>
    <label>Email de contact affiché<input name="contact_email" type="email" value="${e(m.contact_email)}"></label>
    <h2>Montants et validité</h2>
    <label>Montants proposés (en €, séparés par des virgules)<input name="amounts" value="${e(m.amounts)}"></label>
    <label class="check"><input type="checkbox" name="allow_custom" ${m.allow_custom ? 'checked' : ''}> Autoriser un montant libre</label>
    <div class="grid2"><label>Minimum (€)<input name="min_amount" inputmode="decimal" value="${m.min_amount / 100}"></label>
    <label>Maximum (€)<input name="max_amount" inputmode="decimal" value="${m.max_amount / 100}"></label></div>
    <label>Durée de validité (mois, 0 = illimitée)<input name="expiry_months" type="number" min="0" max="60" value="${m.expiry_months}"></label>
    <label>Conditions d’utilisation<textarea name="terms" rows="3" maxlength="1000" placeholder="Bon non remboursable, sur réservation, valable du dimanche au jeudi…">${e(m.terms)}</textarea></label>
    <button class="btn">Enregistrer</button>
  </form>
  <h2>Paiements</h2>
  ${live ? (m.stripe_account_id
    ? `<p>Compte Stripe connecté : <span class="mono">${e(m.stripe_account_id)}</span>. Les paiements arrivent directement chez vous.</p><p><a class="btn btn-sm btn-ghost" href="/tableau/stripe">Compléter / mettre à jour mon compte Stripe</a></p>`
    : '<p>Connectez votre compte Stripe pour recevoir l’argent directement sur votre compte bancaire.</p><p><a class="btn" href="/tableau/stripe">Connecter Stripe</a></p>')
    : '<p class="notice">Mode démo : Stripe n’est pas configuré sur la plateforme.</p>'}
  <p class="fine">Formule : <b>${m.plan === 'abonnement' ? 'Abonnement (0 % de commission)' : `Commission ${pct(FEE_PERCENT)} % par bon vendu`}</b></p>` });
}

function adminPage({ rows, totals }) {
  const body = `<main class="wrap"><h1>Administration ${BRAND}</h1>
  <div class="kpis"><div><small>Commerçants</small><b>${rows.length}</b></div><div><small>Volume vendu</small><b>${money(totals.volume)}</b></div>
  <div><small>Commissions plateforme</small><b>${money(totals.fees)}</b></div><div><small>Commandes payées</small><b>${totals.orders}</b></div></div>
  <div class="table-wrap"><table><thead><tr><th>Commerçant</th><th>Email</th><th>Formule</th><th>Stripe</th><th class="num">Ventes</th><th class="num">Commissions</th><th>Inscrit le</th></tr></thead><tbody>
  ${rows.map((r) => `<tr><td><a href="/s/${e(r.slug)}">${e(r.name)}</a></td><td>${e(r.email)}</td><td>${e(r.plan)}</td><td>${r.stripe_account_id ? 'oui' : 'non'}</td>
  <td class="num">${money(r.volume)}</td><td class="num">${money(r.fees)}</td><td>${date(r.created_at)}</td></tr>`).join('')}</tbody></table></div></main>`;
  return page({ title: 'Admin', body, bodyClass: 'site' });
}

function notFound(msg = 'Page introuvable.') {
  return page({ title: 'Introuvable', body: `<main class="auth"><h1>Oups</h1><p>${e(msg)}</p><p><a href="/">Retour à l’accueil</a></p></main>`, bodyClass: 'site' });
}

// ======================= Emails =======================
function emailShell(merchant, inner) {
  return `<!doctype html><html><body style="margin:0;background:#f5efe8;font-family:Helvetica,Arial,sans-serif;color:#1d1a17">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
  <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden">
  <tr><td style="background:${e(merchant.color)};color:#fff;padding:20px 28px;font-size:18px;font-weight:bold">${e(merchant.name)}</td></tr>
  <tr><td style="padding:28px">${inner}</td></tr></table>
  <p style="font-size:12px;color:#8a817a">Envoyé via ${BRAND}</p></td></tr></table></body></html>`;
}
const button = (href, label, color) => `<a href="${e(href)}" style="display:inline-block;background:${e(color)};color:#fff;text-decoration:none;padding:14px 24px;border-radius:999px;font-weight:bold">${label}</a>`;

function giftEmail({ card, merchant, url }) {
  const d = design(card.design);
  const value = card.title ? e(card.title) : money(card.initial_amount, card.currency);
  return {
    subject: card.recipient_name ? `${card.recipient_name}, un bon cadeau ${merchant.name} pour vous 🎁` : `Votre bon cadeau ${merchant.name}`,
    html: emailShell(merchant, `
    <p style="font-size:16px">${card.recipient_name ? `Bonjour ${e(card.recipient_name)},` : 'Bonjour,'}</p>
    <p style="font-size:16px">${card.purchaser_name && card.recipient_email ? `${e(card.purchaser_name)} vous offre` : 'Voici'} un bon cadeau chez <b>${e(merchant.name)}</b>.</p>
    <div style="background:${d.bg};color:${d.ink};border-radius:14px;padding:28px;margin:20px 0">
      <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.8">Bon cadeau</div>
      <div style="font-size:30px;font-weight:bold;margin:12px 0">${value}</div>
      <div style="font-family:monospace;font-size:18px;letter-spacing:2px">${e(card.code)}</div></div>
    ${card.message ? `<blockquote style="border-left:3px solid ${e(merchant.color)};margin:0 0 20px;padding:4px 16px;font-style:italic">${e(card.message)}</blockquote>` : ''}
    <p>${button(url, 'Voir et imprimer mon bon', merchant.color)}</p>
    <p style="font-size:13px;color:#6b635c">${card.expires_at ? `Valable jusqu’au ${date(card.expires_at)}. ` : ''}Présentez le code ou le QR code sur place.${merchant.website ? ` Réservation : ${e(merchant.website)}` : ''}</p>`),
  };
}

function receiptEmail({ order, cards, merchant, baseUrl }) {
  return {
    subject: `Confirmation de commande ${order.reference} · ${merchant.name}`,
    html: emailShell(merchant, `
    <p style="font-size:16px">Merci ${e(order.purchaser_name)} !</p>
    <p>Votre paiement de <b>${money(order.total, order.currency)}</b> est confirmé (commande ${e(order.reference)}).</p>
    <ul>${cards.map((c) => `<li><a href="${e(baseUrl)}/b/${e(c.code)}">${e(c.title || money(c.initial_amount, c.currency))} · ${e(c.code)}</a>${c.recipient_email ? ` · envoyé à ${e(c.recipient_email)}${c.deliver_at ? ' le ' + date(c.deliver_at) : ''}` : ''}</li>`).join('')}</ul>`),
  };
}

function reminderEmail({ card, merchant, url }) {
  return {
    subject: `Votre bon cadeau ${merchant.name} expire bientôt`,
    html: emailShell(merchant, `<p>Bonjour${card.recipient_name ? ' ' + e(card.recipient_name) : ''},</p>
    <p>Il vous reste <b>${money(card.balance, card.currency)}</b> sur votre bon <span style="font-family:monospace">${e(card.code)}</span>, valable jusqu’au <b>${date(card.expires_at)}</b>.</p>
    <p>${button(url, 'Voir mon bon', merchant.color)}</p>`),
  };
}

module.exports = {
  e, DESIGNS, landing, authPage, shop, demoPay, thanks, cardPage, balancePage,
  overview, cardsList, cardDetail, redeemPage, issuePage, productsPage, promosPage, integratePage, emailsPage, settingsPage,
  adminPage, notFound, giftEmail, receiptEmail, reminderEmail,
};
