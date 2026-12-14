// Serveur Offrio : site vitrine, boutiques publiques, espace commerçant, webhooks Stripe, tâches planifiées.
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const QRCode = require('qrcode');
const { one, all, run } = require('./db');
const core = require('./core');
const svc = require('./services');
const v = require('./views');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const SECRET = process.env.SESSION_SECRET || 'change-moi-en-production';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Webhook Stripe : corps brut, avant le parseur de formulaires.
app.post('/webhooks/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!svc.paymentsLive()) return res.sendStatus(404);
  let event;
  try { event = svc.webhookEvent(req.body, req.headers['stripe-signature']); }
  catch (err) { return res.status(400).send(`Signature invalide : ${err.message}`); }
  if (event.type === 'checkout.session.completed' && event.data.object.payment_status === 'paid') {
    await fulfil(Number(event.data.object.metadata.order_id));
  }
  res.json({ received: true });
});

app.use(express.urlencoded({ extended: false, limit: '50kb' }));
app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ---------- Sessions (cookie signé HMAC) ----------
const sign = (val) => `${val}.${crypto.createHmac('sha256', SECRET).update(String(val)).digest('base64url')}`;
function readCookie(req, name) {
  const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
function currentMerchant(req) {
  const raw = readCookie(req, 'sid');
  if (!raw) return null;
  const val = raw.slice(0, raw.lastIndexOf('.'));
  const expected = sign(val);
  if (raw.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(raw), Buffer.from(expected))) return null;
  return one('SELECT * FROM merchants WHERE id = ?', Number(val));
}
function login(res, id) {
  const secure = BASE_URL.startsWith('https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${encodeURIComponent(sign(id))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${secure}`);
}
const hash = (pw) => { const salt = crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`; };
const verify = (pw, stored) => {
  const [salt, h] = stored.split(':');
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), crypto.scryptSync(pw, salt, 64));
};
const auth = (req, res, next) => {
  const m = currentMerchant(req);
  if (!m) return res.redirect('/connexion');
  req.m = m; next();
};
// Protection CSRF simple : les POST du tableau de bord doivent venir de notre propre origine.
const sameOrigin = (req, res, next) => {
  const origin = req.headers.origin || req.headers.referer || '';
  if (origin && !origin.startsWith(BASE_URL) && !origin.startsWith(`${req.protocol}://${req.get('host')}`)) return res.status(403).send('Origine refusée.');
  next();
};

const slugify = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'boutique';
function freeSlug(base) {
  let s = base.length < 3 ? `${base}-shop` : base, i = 1;
  while (one('SELECT 1 FROM merchants WHERE slug = ?', s)) s = `${base}-${++i}`;
  return s;
}
const qrData = (text) => QRCode.toDataURL(text, { margin: 1, width: 300, color: { dark: '#1d1a17', light: '#ffffff' } });
const qs = (o) => '?' + new URLSearchParams(o).toString();

// ---------- Envoi des bons ----------
async function deliverCard(card, toOverride) {
  const merchant = one('SELECT * FROM merchants WHERE id = ?', card.merchant_id);
  const to = toOverride || card.recipient_email || card.purchaser_email;
  if (!to) return;
  const mail = v.giftEmail({ card, merchant, url: `${BASE_URL}/b/${card.code}` });
  await svc.sendMail({ to, ...mail, merchantId: merchant.id, cardId: card.id, replyTo: merchant.contact_email || merchant.email });
  run("UPDATE gift_cards SET delivered_at = datetime('now') WHERE id = ? AND delivered_at IS NULL", card.id);
}

async function fulfil(orderId) {
  const { order, cards, fresh } = core.completeOrder(orderId);
  if (fresh) {
    const merchant = one('SELECT * FROM merchants WHERE id = ?', order.merchant_id);
    for (const c of cards) if (!c.deliver_at) await deliverCard(c);
    const receipt = v.receiptEmail({ order, cards, merchant, baseUrl: BASE_URL });
    const sentToBuyer = cards.some((c) => !c.recipient_email);
    if (!sentToBuyer) await svc.sendMail({ to: order.purchaser_email, ...receipt, merchantId: merchant.id });
  }
  return { order, cards };
}

// ======================= Pages publiques =======================
app.get('/', (req, res) => res.send(v.landing()));
app.get('/sante', (req, res) => res.json({ ok: true }));

app.get('/inscription', (req, res) => res.send(v.authPage({ mode: 'signup', values: { plan: req.query.plan } })));
app.post('/inscription', (req, res) => {
  const { name = '', email = '', password = '', plan } = req.body;
  const values = { name, email, plan };
  const mail = email.trim().toLowerCase();
  if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return res.status(400).send(v.authPage({ mode: 'signup', error: 'Nom et email valides requis.', values }));
  if (password.length < 8) return res.status(400).send(v.authPage({ mode: 'signup', error: 'Le mot de passe doit faire au moins 8 caractères.', values }));
  if (one('SELECT 1 FROM merchants WHERE email = ?', mail)) return res.status(400).send(v.authPage({ mode: 'signup', error: 'Un compte existe déjà avec cet email.', values }));
  const r = run('INSERT INTO merchants (email, password_hash, name, slug, contact_email, plan) VALUES (?,?,?,?,?,?)',
    mail, hash(password), name.trim().slice(0, 80), freeSlug(slugify(name)), mail, plan === 'abonnement' ? 'abonnement' : 'commission');
  login(res, Number(r.lastInsertRowid));
  res.redirect('/tableau/parametres?bienvenue=1');
});

app.get('/connexion', (req, res) => res.send(v.authPage({ mode: 'login' })));
app.post('/connexion', (req, res) => {
  const m = one('SELECT * FROM merchants WHERE email = ?', String(req.body.email || '').trim().toLowerCase());
  if (!m || !verify(String(req.body.password || ''), m.password_hash))
    return res.status(401).send(v.authPage({ mode: 'login', error: 'Email ou mot de passe incorrect.', values: { email: req.body.email } }));
  login(res, m.id);
  res.redirect('/tableau');
});
app.post('/deconnexion', (req, res) => { res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0'); res.redirect('/'); });

// ---------- Boutique ----------
const shopMerchant = (req) => one('SELECT * FROM merchants WHERE slug = ?', req.params.slug);
const activeProducts = (id) => all('SELECT * FROM products WHERE merchant_id = ? AND active = 1 ORDER BY position, id', id);
const allowEmbed = (res) => res.setHeader('Content-Security-Policy', 'frame-ancestors *');

app.get('/s/:slug', (req, res) => {
  const merchant = shopMerchant(req);
  if (!merchant) return res.status(404).send(v.notFound('Cette boutique n’existe pas.'));
  allowEmbed(res);
  res.send(v.shop({ merchant, products: activeProducts(merchant.id), embed: req.query.embed === '1', cancelled: req.query.annule === '1' }));
});

app.post('/s/:slug/commande', async (req, res) => {
  const merchant = shopMerchant(req);
  if (!merchant) return res.status(404).send(v.notFound());
  const embed = req.query.embed === '1';
  let q;
  try { q = core.quote(merchant, req.body); }
  catch (err) {
    allowEmbed(res);
    return res.status(400).send(v.shop({ merchant, products: activeProducts(merchant.id), error: err.message, values: req.body, embed }));
  }
  const order = core.createOrder(merchant, q);
  if (order.total === 0) { await fulfil(order.id); return res.redirect(`/s/${merchant.slug}/merci?order=${order.reference}`); }
  if (!svc.paymentsLive()) return res.redirect(`/paiement-demo/${order.reference}`);
  try {
    const label = `${q.qty > 1 ? q.qty + ' × ' : ''}Bon cadeau ${merchant.name}${q.title ? ' · ' + q.title : ''}`;
    res.redirect(303, await svc.createCheckout({ order, merchant, baseUrl: BASE_URL, description: label }));
  } catch (err) {
    console.error('Stripe', err.message);
    res.status(502).send(v.shop({ merchant, products: activeProducts(merchant.id), error: 'Le paiement est momentanément indisponible. Réessayez dans un instant.', values: req.body, embed }));
  }
});

app.get('/paiement-demo/:ref', (req, res) => {
  if (svc.paymentsLive()) return res.sendStatus(404);
  const order = one('SELECT * FROM orders WHERE reference = ?', req.params.ref);
  if (!order) return res.status(404).send(v.notFound());
  res.send(v.demoPay({ order, merchant: one('SELECT * FROM merchants WHERE id = ?', order.merchant_id) }));
});
app.post('/paiement-demo/:ref', async (req, res) => {
  if (svc.paymentsLive()) return res.sendStatus(404);
  const order = one('SELECT * FROM orders WHERE reference = ?', req.params.ref);
  if (!order) return res.status(404).send(v.notFound());
  await fulfil(order.id);
  const merchant = one('SELECT * FROM merchants WHERE id = ?', order.merchant_id);
  res.redirect(`/s/${merchant.slug}/merci?order=${order.reference}`);
});

app.get('/s/:slug/merci', async (req, res) => {
  const merchant = shopMerchant(req);
  let order = merchant && one('SELECT * FROM orders WHERE reference = ? AND merchant_id = ?', String(req.query.order || ''), merchant.id);
  if (!order) return res.status(404).send(v.notFound('Commande introuvable.'));
  if (order.status !== 'paid' && svc.paymentsLive() && req.query.session_id === order.stripe_session_id) {
    try { if (await svc.isSessionPaid(order.stripe_session_id)) order = (await fulfil(order.id)).order; } catch (err) { console.error(err.message); }
  }
  if (order.status !== 'paid') return res.send(v.notFound('Paiement en cours de confirmation. Vous recevrez votre bon par email dans quelques minutes.'));
  res.send(v.thanks({ order, cards: all('SELECT * FROM gift_cards WHERE order_id = ?', order.id), merchant }));
});

app.get('/s/:slug/solde', (req, res) => {
  const merchant = shopMerchant(req);
  if (!merchant) return res.status(404).send(v.notFound());
  res.send(v.balancePage({ merchant }));
});
app.post('/s/:slug/solde', (req, res) => {
  const merchant = shopMerchant(req);
  if (!merchant) return res.status(404).send(v.notFound());
  const code = core.normalizeCode(req.body.code);
  const card = one('SELECT * FROM gift_cards WHERE code = ? AND merchant_id = ?', code, merchant.id);
  res.send(v.balancePage({ merchant, card, code, error: card ? null : 'Aucun bon ne correspond à ce code.' }));
});

app.get('/b/:code', async (req, res) => {
  const card = one('SELECT * FROM gift_cards WHERE code = ?', core.normalizeCode(req.params.code));
  if (!card) return res.status(404).send(v.notFound('Ce bon cadeau n’existe pas.'));
  const merchant = one('SELECT * FROM merchants WHERE id = ?', card.merchant_id);
  res.setHeader('X-Robots-Tag', 'noindex');
  res.send(v.cardPage({ card, merchant, qr: await qrData(`${BASE_URL}/b/${card.code}`) }));
});

// ======================= Espace commerçant =======================
const t = express.Router();
t.use(auth);
t.use((req, res, next) => (req.method === 'POST' ? sameOrigin(req, res, next) : next()));
const back = (res, url, params) => res.redirect(url + (params ? qs(params) : ''));
const msgs = (req) => ({ msg: req.query.ok, err: req.query.err });

t.get('/', (req, res) => res.send(v.overview({
  merchant: req.m, s: core.stats(req.m.id), baseUrl: BASE_URL, live: svc.paymentsLive(),
  recent: all('SELECT * FROM gift_cards WHERE merchant_id = ? ORDER BY id DESC LIMIT 8', req.m.id),
})));

const STATUS_SQL = {
  valide: "AND status != 'void' AND balance > 0 AND (expires_at IS NULL OR expires_at >= datetime('now'))",
  utilise: "AND status != 'void' AND balance = 0",
  expire: "AND status != 'void' AND balance > 0 AND expires_at < datetime('now')",
  annule: "AND status = 'void'",
};
t.get('/bons', (req, res) => {
  const q = String(req.query.q || '').trim();
  const status = STATUS_SQL[req.query.statut] ? req.query.statut : '';
  const like = `%${q}%`;
  const cards = all(`SELECT * FROM gift_cards WHERE merchant_id = ? ${STATUS_SQL[status] || ''}
    AND (? = '' OR code LIKE ? OR recipient_name LIKE ? OR recipient_email LIKE ? OR purchaser_name LIKE ? OR purchaser_email LIKE ?)
    ORDER BY id DESC LIMIT 500`, req.m.id, q, like, like, like, like, like);
  res.send(v.cardsList({ merchant: req.m, cards, q, status }));
});

const ownCard = (req) => one('SELECT * FROM gift_cards WHERE id = ? AND merchant_id = ?', Number(req.params.id), req.m.id);
t.get('/bons/:id', (req, res) => {
  const card = ownCard(req);
  if (!card) return res.status(404).send(v.notFound());
  res.send(v.cardDetail({
    merchant: req.m, card, ...msgs(req),
    txs: all('SELECT * FROM transactions WHERE gift_card_id = ? ORDER BY id DESC', card.id),
    order: card.order_id ? one('SELECT * FROM orders WHERE id = ?', card.order_id) : null,
  }));
});
t.post('/bons/:id/renvoyer', async (req, res) => {
  const card = ownCard(req);
  if (!card) return res.status(404).send(v.notFound());
  const to = String(req.body.to || '').trim();
  if (!to && !card.recipient_email && !card.purchaser_email) return back(res, `/tableau/bons/${card.id}`, { err: 'Indiquez une adresse email.' });
  await deliverCard(card, to || undefined);
  back(res, `/tableau/bons/${card.id}`, { ok: 'Email renvoyé.' });
});
t.post('/bons/:id/ajuster', (req, res) => {
  const raw = String(req.body.amount || '').trim();
  const sign = raw.startsWith('-') ? -1 : 1;
  const amount = core.toCents(raw);
  if (!Number.isFinite(amount) || amount === 0) return back(res, `/tableau/bons/${req.params.id}`, { err: 'Montant invalide.' });
  try { core.adjust(req.m.id, Number(req.params.id), sign * amount, 'Ajustement manuel'); back(res, `/tableau/bons/${req.params.id}`, { ok: 'Solde ajusté.' }); }
  catch (err) { back(res, `/tableau/bons/${req.params.id}`, { err: err.message }); }
});
t.post('/bons/:id/annuler', (req, res) => {
  try { core.voidCard(req.m.id, Number(req.params.id), 'Annulé par le commerçant'); back(res, `/tableau/bons/${req.params.id}`, { ok: 'Bon annulé.' }); }
  catch (err) { back(res, `/tableau/bons/${req.params.id}`, { err: err.message }); }
});

t.get('/valider', (req, res) => {
  const code = req.query.code ? core.normalizeCode(req.query.code) : '';
  const card = code ? one('SELECT * FROM gift_cards WHERE code = ? AND merchant_id = ?', code, req.m.id) : null;
  res.send(v.redeemPage({ merchant: req.m, card, code, ...msgs(req) }));
});
t.post('/valider', (req, res) => {
  const code = core.normalizeCode(req.body.code);
  const target = req.body.back ? `/tableau/bons/${Number(req.body.back)}` : '/tableau/valider';
  try {
    const card = core.redeem(req.m.id, code, core.toCents(req.body.amount), String(req.body.note || '').slice(0, 200));
    back(res, target, { ...(req.body.back ? {} : { code }), ok: `Utilisation enregistrée. Nouveau solde : ${core.money(card.balance, card.currency)}.` });
  } catch (err) { back(res, target, { ...(req.body.back ? {} : { code }), err: err.message }); }
});

t.get('/offrir', (req, res) => res.send(v.issuePage({ merchant: req.m, products: activeProducts(req.m.id), ...msgs(req) })));
t.post('/offrir', async (req, res) => {
  const b = req.body;
  let amount, title = null, productId = null;
  if (b.product_id) {
    const p = one('SELECT * FROM products WHERE id = ? AND merchant_id = ?', Number(b.product_id), req.m.id);
    if (!p) return back(res, '/tableau/offrir', { err: 'Prestation introuvable.' });
    amount = p.price; title = p.title; productId = p.id;
  } else amount = core.toCents(b.amount);
  if (!(amount > 0)) return back(res, '/tableau/offrir', { err: 'Indiquez un montant.' });
  const email = String(b.recipient_email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return back(res, '/tableau/offrir', { err: 'Email invalide.' });
  const card = core.issueCard(req.m, {
    amount, title, product_id: productId, complimentary: true, design: b.design,
    recipient_name: String(b.recipient_name || '').slice(0, 80), recipient_email: email || null,
    message: String(b.message || '').slice(0, 500), purchaser_name: req.m.name,
  });
  if (email) await deliverCard(card);
  back(res, `/tableau/bons/${card.id}`, { ok: email ? 'Bon créé et envoyé.' : 'Bon créé. Ouvrez sa page pour l’imprimer.' });
});

t.get('/prestations', (req, res) => res.send(v.productsPage({ merchant: req.m, products: all('SELECT * FROM products WHERE merchant_id = ? ORDER BY position, id', req.m.id), ...msgs(req) })));
t.post('/prestations', (req, res) => {
  const price = core.toCents(req.body.price);
  const title = String(req.body.title || '').trim().slice(0, 80);
  if (!title || !(price > 0)) return back(res, '/tableau/prestations', { err: 'Titre et prix requis.' });
  run('INSERT INTO products (merchant_id, title, description, price) VALUES (?,?,?,?)', req.m.id, title, String(req.body.description || '').slice(0, 160), price);
  back(res, '/tableau/prestations', { ok: 'Prestation ajoutée.' });
});
t.post('/prestations/:id/basculer', (req, res) => { run('UPDATE products SET active = 1 - active WHERE id = ? AND merchant_id = ?', Number(req.params.id), req.m.id); back(res, '/tableau/prestations'); });
t.post('/prestations/:id/supprimer', (req, res) => {
  const used = one('SELECT 1 FROM gift_cards WHERE product_id = ?', Number(req.params.id));
  if (used) { run('UPDATE products SET active = 0 WHERE id = ? AND merchant_id = ?', Number(req.params.id), req.m.id); return back(res, '/tableau/prestations', { ok: 'Des bons existent pour cette prestation : elle a été masquée plutôt que supprimée.' }); }
  run('DELETE FROM products WHERE id = ? AND merchant_id = ?', Number(req.params.id), req.m.id);
  back(res, '/tableau/prestations', { ok: 'Prestation supprimée.' });
});

t.get('/promos', (req, res) => res.send(v.promosPage({ merchant: req.m, promos: all('SELECT * FROM promo_codes WHERE merchant_id = ? ORDER BY id DESC', req.m.id), ...msgs(req) })));
t.post('/promos', (req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const percent = Math.min(100, Math.max(0, parseInt(req.body.percent_off, 10) || 0));
  const amountOff = percent ? 0 : Math.max(0, core.toCents(req.body.amount_off) || 0);
  if (!code || (!percent && !amountOff)) return back(res, '/tableau/promos', { err: 'Code et remise requis.' });
  try {
    run('INSERT INTO promo_codes (merchant_id, code, percent_off, amount_off, max_uses, expires_at) VALUES (?,?,?,?,?,?)',
      req.m.id, code, percent, amountOff, Math.max(0, parseInt(req.body.max_uses, 10) || 0), req.body.expires_at ? `${req.body.expires_at}T23:59:59` : null);
    back(res, '/tableau/promos', { ok: `Code ${code} créé.` });
  } catch { back(res, '/tableau/promos', { err: 'Ce code existe déjà.' }); }
});
t.post('/promos/:id/supprimer', (req, res) => { run('DELETE FROM promo_codes WHERE id = ? AND merchant_id = ?', Number(req.params.id), req.m.id); back(res, '/tableau/promos'); });

t.get('/integrer', async (req, res) => res.send(v.integratePage({ merchant: req.m, baseUrl: BASE_URL, qr: await qrData(`${BASE_URL}/s/${req.m.slug}`) })));

t.get('/emails', (req, res) => res.send(v.emailsPage({ merchant: req.m, live: Boolean(process.env.SMTP_URL), emails: all('SELECT * FROM emails WHERE merchant_id = ? ORDER BY id DESC LIMIT 200', req.m.id) })));
t.get('/emails/:id', (req, res) => {
  const m = one('SELECT * FROM emails WHERE id = ? AND merchant_id = ?', Number(req.params.id), req.m.id);
  if (!m) return res.status(404).send(v.notFound());
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src *");
  res.send(m.html);
});

t.get('/parametres', (req, res) => res.send(v.settingsPage({ merchant: req.m, live: svc.paymentsLive(), msg: req.query.bienvenue ? 'Bienvenue ! Personnalisez votre boutique puis partagez son lien.' : req.query.ok, err: req.query.err })));
t.post('/parametres', (req, res) => {
  const b = req.body;
  const slug = slugify(b.slug || req.m.slug);
  if (slug !== req.m.slug && one('SELECT 1 FROM merchants WHERE slug = ? AND id != ?', slug, req.m.id)) return back(res, '/tableau/parametres', { err: 'Cette adresse de boutique est déjà prise.' });
  const amounts = String(b.amounts || '').split(/[,;\s]+/).map((a) => core.toCents(a) / 100).filter((a) => a > 0).slice(0, 8).join(',');
  const minA = core.toCents(b.min_amount), maxA = core.toCents(b.max_amount);
  const url = (u) => (/^https?:\/\//.test(String(u || '').trim()) ? String(u).trim().slice(0, 300) : '');
  run(`UPDATE merchants SET name=?, tagline=?, slug=?, color=?, logo_url=?, website=?, contact_email=?, amounts=?, allow_custom=?,
       min_amount=?, max_amount=?, expiry_months=?, terms=? WHERE id=?`,
    String(b.name || req.m.name).trim().slice(0, 80), String(b.tagline || '').slice(0, 120), slug,
    /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : req.m.color, url(b.logo_url), url(b.website), String(b.contact_email || '').slice(0, 120),
    amounts || '50,100', b.allow_custom ? 1 : 0, minA > 0 ? minA : 1000, maxA > minA ? maxA : 100000,
    Math.min(60, Math.max(0, parseInt(b.expiry_months, 10) || 0)), String(b.terms || '').slice(0, 1000), req.m.id);
  back(res, '/tableau/parametres', { ok: 'Paramètres enregistrés.' });
});

t.get('/stripe', async (req, res) => {
  if (!svc.paymentsLive()) return back(res, '/tableau/parametres', { err: 'Stripe n’est pas configuré sur la plateforme.' });
  try { res.redirect(await svc.connectLink(req.m, BASE_URL)); }
  catch (err) { back(res, '/tableau/parametres', { err: `Stripe : ${err.message}` }); }
});

t.get('/export.csv', (req, res) => {
  const rows = all('SELECT * FROM gift_cards WHERE merchant_id = ? ORDER BY id', req.m.id);
  const cols = ['code', 'title', 'initial_amount', 'balance', 'currency', 'status', 'complimentary', 'purchaser_name', 'purchaser_email', 'recipient_name', 'recipient_email', 'created_at', 'expires_at', 'delivered_at'];
  const cell = (val, c) => {
    let s = c === 'initial_amount' || c === 'balance' ? (val / 100).toFixed(2).replace('.', ',') : String(val ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // évite l'injection de formules dans Excel
    return `"${s.replace(/"/g, '""')}"`;
  };
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="bons-${req.m.slug}.csv"`);
  res.send('﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => cell(r[c], c)).join(';'))].join('\n'));
});

app.use('/tableau', t);

// ---------- Administration plateforme ----------
app.get('/admin', (req, res) => {
  if (!ADMIN_TOKEN || req.query.token !== ADMIN_TOKEN) return res.status(404).send(v.notFound());
  const rows = all(`SELECT m.*, COALESCE(SUM(o.total),0) AS volume, COALESCE(SUM(o.platform_fee),0) AS fees
    FROM merchants m LEFT JOIN orders o ON o.merchant_id = m.id AND o.status = 'paid' GROUP BY m.id ORDER BY volume DESC`);
  const totals = one("SELECT COALESCE(SUM(total),0) AS volume, COALESCE(SUM(platform_fee),0) AS fees, COUNT(*) AS orders FROM orders WHERE status = 'paid'");
  res.send(v.adminPage({ rows, totals }));
});

app.use((req, res) => res.status(404).send(v.notFound()));
app.use((err, req, res, next) => { console.error(err); res.status(500).send(v.notFound('Une erreur est survenue.')); });

// ---------- Tâches planifiées : envois programmés, rappels d'expiration ----------
async function tick() {
  const due = all("SELECT * FROM gift_cards WHERE deliver_at IS NOT NULL AND delivered_at IS NULL AND deliver_at <= datetime('now') AND status != 'void'");
  for (const c of due) await deliverCard(c);
  const soon = all(`SELECT * FROM gift_cards WHERE reminder_sent = 0 AND status != 'void' AND balance > 0 AND expires_at IS NOT NULL
    AND expires_at BETWEEN datetime('now') AND datetime('now','+30 days') AND COALESCE(recipient_email, purchaser_email) IS NOT NULL`);
  for (const c of soon) {
    const merchant = one('SELECT * FROM merchants WHERE id = ?', c.merchant_id);
    await svc.sendMail({ to: c.recipient_email || c.purchaser_email, ...v.reminderEmail({ card: c, merchant, url: `${BASE_URL}/b/${c.code}` }), merchantId: merchant.id, cardId: c.id });
    run('UPDATE gift_cards SET reminder_sent = 1 WHERE id = ?', c.id);
  }
}

// Boutique de démonstration pour la page d'accueil.
function seedDemo() {
  if (one("SELECT 1 FROM merchants WHERE slug = 'demo'")) return;
  const r = run(`INSERT INTO merchants (email, password_hash, name, slug, tagline, color, amounts, website, terms, contact_email)
    VALUES (?,?,?,?,?,?,?,?,?,?)`, 'demo@offrio.local', hash(crypto.randomBytes(16).toString('hex')), 'La Suite Écarlate', 'demo',
    'Love room avec jacuzzi et sauna privatifs', '#b4234a', '100,150,200,300', 'https://example.com',
    'Bon valable 12 mois, sur réservation, non remboursable.', 'contact@example.com');
  const id = Number(r.lastInsertRowid);
  [['Nuit romantique avec jacuzzi', 'Arrivée 18 h, départ 11 h, bouteille de champagne', 18900],
    ['Nuit + petit-déjeuner gourmand', 'Petit-déjeuner servi en chambre', 21900],
    ['Pause détente 3 h en journée', 'Jacuzzi et sauna privatifs', 9900]].forEach(([t2, d, p], i) =>
    run('INSERT INTO products (merchant_id, title, description, price, position) VALUES (?,?,?,?,?)', id, t2, d, p, i));
}

if (require.main === module) {
  seedDemo();
  setInterval(() => tick().catch((err) => console.error('tick', err)), 60_000);
  tick().catch(() => {});
  app.listen(PORT, () => console.log(`Offrio en ligne sur ${BASE_URL} · paiements ${svc.paymentsLive() ? 'Stripe' : 'DÉMO'} · emails ${process.env.SMTP_URL ? 'SMTP' : 'DÉMO'}`));
}

module.exports = { app, tick, seedDemo, fulfil };
