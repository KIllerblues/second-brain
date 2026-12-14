// Application Offrio (Express 5) : site vitrine, boutiques publiques, espace commerçant, webhook Stripe, tâche planifiée.
// Exportée telle quelle pour Vercel (api/index.js) et lancée en local par src/server.js.
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const QRCode = require('qrcode');
const { sql } = require('./db');
const core = require('./core');
const svc = require('./services');
const v = require('./views');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const VERCEL_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const BASE_URL = (process.env.BASE_URL || (VERCEL_URL ? `https://${VERCEL_URL}` : `http://localhost:${PORT}`)).replace(/\/$/, '');
const SECRET = process.env.SESSION_SECRET;
if (!SECRET && process.env.VERCEL) throw new Error('SESSION_SECRET manquante.');
const SESSION_SECRET = SECRET || 'secret-local-de-developpement';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const CRON_SECRET = process.env.CRON_SECRET || '';

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Webhook Stripe : corps brut, avant le parseur de formulaires.
app.post('/webhooks/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!svc.paymentsLive()) return res.sendStatus(404);
  let event;
  try { event = svc.webhookEvent(req.body, req.headers['stripe-signature']); }
  catch (err) { return res.status(400).send(`Signature invalide : ${err.message}`); }
  const obj = event.data.object;
  if ((event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') && obj.payment_status === 'paid') {
    await fulfil(Number(obj.metadata.order_id));
  }
  res.json({ received: true });
});

app.use(express.urlencoded({ extended: false, limit: '50kb' }));
app.use((req, res, next) => { if (!req.body) req.body = {}; next(); });
app.use('/static', express.static(path.join(__dirname, '..', 'public', 'static'), { maxAge: '1h' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ---------- Sessions (cookie signé HMAC, sans état : adapté au serverless) ----------
const sign = (val) => `${val}.${crypto.createHmac('sha256', SESSION_SECRET).update(String(val)).digest('base64url')}`;
function readCookie(req, name) {
  const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
async function currentMerchant(req) {
  const raw = readCookie(req, 'sid');
  if (!raw || !raw.includes('.')) return null;
  const val = raw.slice(0, raw.lastIndexOf('.'));
  const expected = sign(val);
  if (raw.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(raw), Buffer.from(expected))) return null;
  const [m] = await sql`select * from merchants where id = ${Number(val) || 0}`;
  return m || null;
}
function login(res, id) {
  const secure = BASE_URL.startsWith('https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${encodeURIComponent(sign(id))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${secure}`);
}
const hash = (pw) => { const salt = crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`; };
const verify = (pw, stored) => {
  const [salt, h] = String(stored).split(':');
  if (!salt || !h || h.length !== 128) return false;
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), crypto.scryptSync(pw, salt, 64));
};
const auth = async (req, res, next) => {
  const m = await currentMerchant(req);
  if (!m) return res.redirect('/connexion');
  req.m = m; next();
};
// Protection CSRF : les POST de l'espace commerçant doivent venir de notre propre origine.
const sameOrigin = (req, res, next) => {
  const origin = req.headers.origin || req.headers.referer || '';
  const own = `${req.protocol}://${req.get('host')}`;
  if (origin && !origin.startsWith(BASE_URL) && !origin.startsWith(own)) return res.status(403).send('Origine refusée.');
  next();
};

const slugify = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'boutique';
async function freeSlug(base) {
  let s = base.length < 3 ? `${base}-shop` : base, i = 1;
  while ((await sql`select 1 from merchants where slug = ${s}`).length) s = `${base}-${++i}`;
  return s;
}
const qrData = (text) => QRCode.toDataURL(text, { margin: 1, width: 300, color: { dark: '#1d1a17', light: '#ffffff' } });
const qs = (o) => '?' + new URLSearchParams(o).toString();
const merchantById = async (id) => (await sql`select * from merchants where id = ${id}`)[0];
const merchantBySlug = async (slug) => (await sql`select * from merchants where slug = ${String(slug)}`)[0];
const activeProducts = (id) => sql`select * from products where merchant_id = ${id} and active order by position, id`;
const allowEmbed = (res) => res.setHeader('Content-Security-Policy', 'frame-ancestors *');

// ---------- Envoi des bons ----------
async function deliverCard(card, toOverride) {
  const merchant = await merchantById(card.merchant_id);
  const to = toOverride || card.recipient_email || card.purchaser_email;
  if (!to) return;
  const mail = v.giftEmail({ card, merchant, url: `${BASE_URL}/b/${card.code}` });
  await svc.sendMail({ to, ...mail, merchantId: merchant.id, cardId: card.id, replyTo: merchant.contact_email || merchant.email });
  await sql`update gift_cards set delivered_at = now() where id = ${card.id} and delivered_at is null`;
}

async function fulfil(orderId) {
  const { order, cards, fresh } = await core.completeOrder(orderId);
  if (fresh) {
    const merchant = await merchantById(order.merchant_id);
    for (const c of cards) if (!c.deliver_at) await deliverCard(c);
    // L'acheteur reçoit un reçu quand les bons partent chez le destinataire.
    if (cards.every((c) => c.recipient_email)) {
      await svc.sendMail({ to: order.purchaser_email, ...v.receiptEmail({ order, cards, merchant, baseUrl: BASE_URL }), merchantId: merchant.id });
    }
  }
  return { order, cards };
}

// Envois programmés et rappels d'expiration (appelé par la tâche planifiée Vercel).
async function tick() {
  const due = await sql`select * from gift_cards where deliver_at is not null and delivered_at is null and deliver_at <= now() and status != 'void'`;
  for (const c of due) await deliverCard(c);
  const soon = await sql`select * from gift_cards where not reminder_sent and status != 'void' and balance > 0 and expires_at is not null
    and expires_at between now() and now() + interval '30 days' and coalesce(recipient_email, purchaser_email) is not null`;
  for (const c of soon) {
    const merchant = await merchantById(c.merchant_id);
    await svc.sendMail({ to: c.recipient_email || c.purchaser_email, ...v.reminderEmail({ card: c, merchant, url: `${BASE_URL}/b/${c.code}` }), merchantId: merchant.id, cardId: c.id });
    await sql`update gift_cards set reminder_sent = true where id = ${c.id}`;
  }
  return { delivered: due.length, reminders: soon.length };
}

app.get('/cron', async (req, res) => {
  if (!CRON_SECRET || req.headers.authorization !== `Bearer ${CRON_SECRET}`) return res.sendStatus(401);
  res.json(await tick());
});

// ======================= Pages publiques =======================
app.get('/', (req, res) => res.send(v.landing()));
app.get('/sante', async (req, res) => { await sql`select 1`; res.json({ ok: true, paiements: svc.paymentsLive() ? 'stripe' : 'démo' }); });

app.get('/inscription', (req, res) => res.send(v.authPage({ mode: 'signup', values: { plan: req.query.plan } })));
app.post('/inscription', async (req, res) => {
  const { name = '', email = '', password = '', plan } = req.body;
  const values = { name, email, plan };
  const mail = email.trim().toLowerCase();
  if (!name.trim() || !core.isEmail(mail)) return res.status(400).send(v.authPage({ mode: 'signup', error: 'Nom et email valides requis.', values }));
  if (password.length < 8) return res.status(400).send(v.authPage({ mode: 'signup', error: 'Le mot de passe doit faire au moins 8 caractères.', values }));
  if ((await sql`select 1 from merchants where email = ${mail}`).length) return res.status(400).send(v.authPage({ mode: 'signup', error: 'Un compte existe déjà avec cet email.', values }));
  const [m] = await sql`insert into merchants (email, password_hash, name, slug, contact_email, plan)
    values (${mail}, ${hash(password)}, ${name.trim().slice(0, 80)}, ${await freeSlug(slugify(name))}, ${mail}, ${plan === 'abonnement' ? 'abonnement' : 'commission'})
    returning id`;
  login(res, m.id);
  res.redirect('/tableau/parametres?bienvenue=1');
});

app.get('/connexion', (req, res) => res.send(v.authPage({ mode: 'login' })));
app.post('/connexion', async (req, res) => {
  const [m] = await sql`select * from merchants where email = ${String(req.body.email || '').trim().toLowerCase()}`;
  if (!m || !verify(String(req.body.password || ''), m.password_hash))
    return res.status(401).send(v.authPage({ mode: 'login', error: 'Email ou mot de passe incorrect.', values: { email: req.body.email } }));
  login(res, m.id);
  res.redirect('/tableau');
});
app.post('/deconnexion', (req, res) => { res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0'); res.redirect('/'); });

// ---------- Boutique ----------
app.get('/s/:slug', async (req, res) => {
  const merchant = await merchantBySlug(req.params.slug);
  if (!merchant) return res.status(404).send(v.notFound('Cette boutique n’existe pas.'));
  allowEmbed(res);
  res.send(v.shop({ merchant, products: await activeProducts(merchant.id), embed: req.query.embed === '1', cancelled: req.query.annule === '1' }));
});

app.post('/s/:slug/commande', async (req, res) => {
  const merchant = await merchantBySlug(req.params.slug);
  if (!merchant) return res.status(404).send(v.notFound());
  const embed = req.query.embed === '1';
  const retry = async (error) => { allowEmbed(res); return v.shop({ merchant, products: await activeProducts(merchant.id), error, values: req.body, embed }); };
  let q;
  try { q = await core.quote(merchant, req.body); }
  catch (err) { return res.status(400).send(await retry(err.message)); }
  const order = await core.createOrder(merchant, q);
  if (order.total === 0) { await fulfil(order.id); return res.redirect(`/s/${merchant.slug}/merci?order=${order.reference}`); }
  if (!svc.paymentsLive()) return res.redirect(`/paiement-demo/${order.reference}`);
  try {
    const label = `${q.qty > 1 ? q.qty + ' × ' : ''}Bon cadeau ${merchant.name}${q.title ? ' · ' + q.title : ''}`;
    res.redirect(303, await svc.createCheckout({ order, merchant, baseUrl: BASE_URL, description: label }));
  } catch (err) {
    console.error('Stripe', err.message);
    res.status(502).send(await retry('Le paiement est momentanément indisponible. Réessayez dans un instant.'));
  }
});

const orderByRef = async (ref) => (await sql`select * from orders where reference = ${String(ref)}`)[0];
app.get('/paiement-demo/:ref', async (req, res) => {
  if (svc.paymentsLive()) return res.sendStatus(404);
  const order = await orderByRef(req.params.ref);
  if (!order) return res.status(404).send(v.notFound());
  res.send(v.demoPay({ order, merchant: await merchantById(order.merchant_id) }));
});
app.post('/paiement-demo/:ref', async (req, res) => {
  if (svc.paymentsLive()) return res.sendStatus(404);
  const order = await orderByRef(req.params.ref);
  if (!order) return res.status(404).send(v.notFound());
  await fulfil(order.id);
  const merchant = await merchantById(order.merchant_id);
  res.redirect(`/s/${merchant.slug}/merci?order=${order.reference}`);
});

app.get('/s/:slug/merci', async (req, res) => {
  const merchant = await merchantBySlug(req.params.slug);
  let order = merchant && (await sql`select * from orders where reference = ${String(req.query.order || '')} and merchant_id = ${merchant.id}`)[0];
  if (!order) return res.status(404).send(v.notFound('Commande introuvable.'));
  if (order.status !== 'paid' && svc.paymentsLive() && req.query.session_id && req.query.session_id === order.stripe_session_id) {
    try { if (await svc.isSessionPaid(order.stripe_session_id)) order = (await fulfil(order.id)).order; } catch (err) { console.error(err.message); }
  }
  if (order.status !== 'paid') return res.send(v.notFound('Paiement en cours de confirmation. Vous recevrez votre bon par email dans quelques minutes.'));
  res.send(v.thanks({ order, cards: await sql`select * from gift_cards where order_id = ${order.id} order by id`, merchant }));
});

app.get('/s/:slug/solde', async (req, res) => {
  const merchant = await merchantBySlug(req.params.slug);
  if (!merchant) return res.status(404).send(v.notFound());
  res.send(v.balancePage({ merchant }));
});
app.post('/s/:slug/solde', async (req, res) => {
  const merchant = await merchantBySlug(req.params.slug);
  if (!merchant) return res.status(404).send(v.notFound());
  const code = core.normalizeCode(req.body.code);
  const [card] = await sql`select * from gift_cards where code = ${code} and merchant_id = ${merchant.id}`;
  res.send(v.balancePage({ merchant, card, code, error: card ? null : 'Aucun bon ne correspond à ce code.' }));
});

app.get('/b/:code', async (req, res) => {
  const [card] = await sql`select * from gift_cards where code = ${core.normalizeCode(req.params.code)}`;
  if (!card) return res.status(404).send(v.notFound('Ce bon cadeau n’existe pas.'));
  res.setHeader('X-Robots-Tag', 'noindex');
  res.send(v.cardPage({ card, merchant: await merchantById(card.merchant_id), qr: await qrData(`${BASE_URL}/b/${card.code}`) }));
});

// ======================= Espace commerçant =======================
const t = express.Router();
t.use(auth);
t.use((req, res, next) => (req.method === 'POST' ? sameOrigin(req, res, next) : next()));
const back = (res, url, params) => res.redirect(url + (params ? qs(params) : ''));
const msgs = (req) => ({ msg: req.query.ok, err: req.query.err });
const id = (req) => Number(req.params.id) || 0;

t.get('/', async (req, res) => res.send(v.overview({
  merchant: req.m, s: await core.stats(req.m.id), baseUrl: BASE_URL, live: svc.paymentsLive(),
  recent: await sql`select * from gift_cards where merchant_id = ${req.m.id} order by id desc limit 8`,
})));

// Fragments construits à chaque requête (un fragment postgres.js ne se réutilise pas).
const STATUS = {
  valide: () => sql`and status != 'void' and balance > 0 and (expires_at is null or expires_at >= now())`,
  utilise: () => sql`and status != 'void' and balance = 0`,
  expire: () => sql`and status != 'void' and balance > 0 and expires_at < now()`,
  annule: () => sql`and status = 'void'`,
};
t.get('/bons', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const status = STATUS[req.query.statut] ? req.query.statut : '';
  const like = `%${q}%`;
  const cards = await sql`select * from gift_cards where merchant_id = ${req.m.id} ${status ? STATUS[status]() : sql``}
    and (${q} = '' or code ilike ${like} or recipient_name ilike ${like} or recipient_email ilike ${like} or purchaser_name ilike ${like} or purchaser_email ilike ${like})
    order by id desc limit 500`;
  res.send(v.cardsList({ merchant: req.m, cards, q, status }));
});

const ownCard = async (req) => (await sql`select * from gift_cards where id = ${id(req)} and merchant_id = ${req.m.id}`)[0];
t.get('/bons/:id', async (req, res) => {
  const card = await ownCard(req);
  if (!card) return res.status(404).send(v.notFound());
  res.send(v.cardDetail({
    merchant: req.m, card, ...msgs(req),
    txs: await sql`select * from transactions where gift_card_id = ${card.id} order by id desc`,
    order: card.order_id ? (await sql`select * from orders where id = ${card.order_id}`)[0] : null,
  }));
});
t.post('/bons/:id/renvoyer', async (req, res) => {
  const card = await ownCard(req);
  if (!card) return res.status(404).send(v.notFound());
  const to = String(req.body.to || '').trim();
  if (to && !core.isEmail(to)) return back(res, `/tableau/bons/${card.id}`, { err: 'Email invalide.' });
  if (!to && !card.recipient_email && !card.purchaser_email) return back(res, `/tableau/bons/${card.id}`, { err: 'Indiquez une adresse email.' });
  await deliverCard(card, to || undefined);
  back(res, `/tableau/bons/${card.id}`, { ok: 'Email renvoyé.' });
});
t.post('/bons/:id/ajuster', async (req, res) => {
  const raw = String(req.body.amount || '').trim();
  const amount = core.toCents(raw);
  if (!Number.isFinite(amount) || amount === 0) return back(res, `/tableau/bons/${id(req)}`, { err: 'Montant invalide.' });
  try { await core.adjust(req.m.id, id(req), (raw.startsWith('-') ? -1 : 1) * amount, 'Ajustement manuel'); back(res, `/tableau/bons/${id(req)}`, { ok: 'Solde ajusté.' }); }
  catch (err) { back(res, `/tableau/bons/${id(req)}`, { err: err.message }); }
});
t.post('/bons/:id/annuler', async (req, res) => {
  try { await core.voidCard(req.m.id, id(req), 'Annulé par le commerçant'); back(res, `/tableau/bons/${id(req)}`, { ok: 'Bon annulé.' }); }
  catch (err) { back(res, `/tableau/bons/${id(req)}`, { err: err.message }); }
});

t.get('/valider', async (req, res) => {
  const code = req.query.code ? core.normalizeCode(req.query.code) : '';
  const card = code ? (await sql`select * from gift_cards where code = ${code} and merchant_id = ${req.m.id}`)[0] : null;
  res.send(v.redeemPage({ merchant: req.m, card, code, ...msgs(req) }));
});
t.post('/valider', async (req, res) => {
  const code = core.normalizeCode(req.body.code);
  const target = req.body.back ? `/tableau/bons/${Number(req.body.back) || 0}` : '/tableau/valider';
  const keep = req.body.back ? {} : { code };
  try {
    const card = await core.redeem(req.m.id, code, core.toCents(req.body.amount), String(req.body.note || '').slice(0, 200));
    back(res, target, { ...keep, ok: `Utilisation enregistrée. Nouveau solde : ${core.money(card.balance, card.currency)}.` });
  } catch (err) { back(res, target, { ...keep, err: err.message }); }
});

t.get('/offrir', async (req, res) => res.send(v.issuePage({ merchant: req.m, products: await activeProducts(req.m.id), ...msgs(req) })));
t.post('/offrir', async (req, res) => {
  const b = req.body;
  let amount, title = null, productId = null;
  if (b.product_id) {
    const [p] = await sql`select * from products where id = ${Number(b.product_id) || 0} and merchant_id = ${req.m.id}`;
    if (!p) return back(res, '/tableau/offrir', { err: 'Prestation introuvable.' });
    amount = p.price; title = p.title; productId = p.id;
  } else amount = core.toCents(b.amount);
  if (!(amount > 0)) return back(res, '/tableau/offrir', { err: 'Indiquez un montant.' });
  const email = String(b.recipient_email || '').trim();
  if (email && !core.isEmail(email)) return back(res, '/tableau/offrir', { err: 'Email invalide.' });
  const card = await core.issueCard(req.m, {
    amount, title, product_id: productId, complimentary: true, design: b.design,
    recipient_name: String(b.recipient_name || '').slice(0, 80), recipient_email: email || null,
    message: String(b.message || '').slice(0, 500), purchaser_name: req.m.name,
  });
  if (email) await deliverCard(card);
  back(res, `/tableau/bons/${card.id}`, { ok: email ? 'Bon créé et envoyé.' : 'Bon créé. Ouvrez sa page pour l’imprimer.' });
});

t.get('/prestations', async (req, res) => res.send(v.productsPage({ merchant: req.m, products: await sql`select * from products where merchant_id = ${req.m.id} order by position, id`, ...msgs(req) })));
t.post('/prestations', async (req, res) => {
  const price = core.toCents(req.body.price);
  const title = String(req.body.title || '').trim().slice(0, 80);
  if (!title || !(price > 0)) return back(res, '/tableau/prestations', { err: 'Titre et prix requis.' });
  await sql`insert into products (merchant_id, title, description, price) values (${req.m.id}, ${title}, ${String(req.body.description || '').slice(0, 160)}, ${price})`;
  back(res, '/tableau/prestations', { ok: 'Prestation ajoutée.' });
});
t.post('/prestations/:id/basculer', async (req, res) => { await sql`update products set active = not active where id = ${id(req)} and merchant_id = ${req.m.id}`; back(res, '/tableau/prestations'); });
t.post('/prestations/:id/supprimer', async (req, res) => {
  if ((await sql`select 1 from gift_cards where product_id = ${id(req)} limit 1`).length) {
    await sql`update products set active = false where id = ${id(req)} and merchant_id = ${req.m.id}`;
    return back(res, '/tableau/prestations', { ok: 'Des bons existent pour cette prestation : elle a été masquée plutôt que supprimée.' });
  }
  await sql`delete from products where id = ${id(req)} and merchant_id = ${req.m.id}`;
  back(res, '/tableau/prestations', { ok: 'Prestation supprimée.' });
});

t.get('/promos', async (req, res) => res.send(v.promosPage({ merchant: req.m, promos: await sql`select * from promo_codes where merchant_id = ${req.m.id} order by id desc`, ...msgs(req) })));
t.post('/promos', async (req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30);
  const percent = Math.min(100, Math.max(0, parseInt(req.body.percent_off, 10) || 0));
  const amountOff = percent ? 0 : Math.max(0, core.toCents(req.body.amount_off) || 0);
  if (!code || (!percent && !amountOff)) return back(res, '/tableau/promos', { err: 'Code et remise requis.' });
  const expires = /^\d{4}-\d{2}-\d{2}$/.test(req.body.expires_at || '') ? new Date(`${req.body.expires_at}T22:59:59Z`) : null;
  const [row] = await sql`insert into promo_codes (merchant_id, code, percent_off, amount_off, max_uses, expires_at)
    values (${req.m.id}, ${code}, ${percent}, ${amountOff}, ${Math.max(0, parseInt(req.body.max_uses, 10) || 0)}, ${expires})
    on conflict (merchant_id, code) do nothing returning id`;
  back(res, '/tableau/promos', row ? { ok: `Code ${code} créé.` } : { err: 'Ce code existe déjà.' });
});
t.post('/promos/:id/supprimer', async (req, res) => { await sql`delete from promo_codes where id = ${id(req)} and merchant_id = ${req.m.id}`; back(res, '/tableau/promos'); });

t.get('/integrer', async (req, res) => res.send(v.integratePage({ merchant: req.m, baseUrl: BASE_URL, qr: await qrData(`${BASE_URL}/s/${req.m.slug}`) })));

t.get('/emails', async (req, res) => res.send(v.emailsPage({ merchant: req.m, live: Boolean(process.env.SMTP_URL), emails: await sql`select id, to_addr, subject, status, created_at from emails where merchant_id = ${req.m.id} order by id desc limit 200` })));
t.get('/emails/:id', async (req, res) => {
  const [m] = await sql`select html from emails where id = ${id(req)} and merchant_id = ${req.m.id}`;
  if (!m) return res.status(404).send(v.notFound());
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src *");
  res.send(m.html);
});

t.get('/parametres', (req, res) => res.send(v.settingsPage({ merchant: req.m, live: svc.paymentsLive(), msg: req.query.bienvenue ? 'Bienvenue ! Personnalisez votre boutique puis partagez son lien.' : req.query.ok, err: req.query.err })));
t.post('/parametres', async (req, res) => {
  const b = req.body;
  const slug = slugify(b.slug || req.m.slug);
  if (slug !== req.m.slug && (await sql`select 1 from merchants where slug = ${slug} and id != ${req.m.id}`).length) return back(res, '/tableau/parametres', { err: 'Cette adresse de boutique est déjà prise.' });
  const amounts = String(b.amounts || '').split(/[,;\s]+/).map((a) => core.toCents(a) / 100).filter((a) => a > 0).slice(0, 8).join(',');
  const minA = core.toCents(b.min_amount), maxA = core.toCents(b.max_amount);
  const url = (u) => (/^https?:\/\//.test(String(u || '').trim()) ? String(u).trim().slice(0, 300) : '');
  await sql`update merchants set
      name = ${String(b.name || req.m.name).trim().slice(0, 80)}, tagline = ${String(b.tagline || '').slice(0, 120)}, slug = ${slug},
      color = ${/^#[0-9a-f]{6}$/i.test(b.color) ? b.color : req.m.color}, logo_url = ${url(b.logo_url)}, website = ${url(b.website)},
      contact_email = ${String(b.contact_email || '').slice(0, 120)}, amounts = ${amounts || '50,100'}, allow_custom = ${Boolean(b.allow_custom)},
      min_amount = ${minA > 0 ? minA : 1000}, max_amount = ${maxA > minA ? maxA : 100000},
      expiry_months = ${Math.min(60, Math.max(0, parseInt(b.expiry_months, 10) || 0))}, terms = ${String(b.terms || '').slice(0, 1000)}
    where id = ${req.m.id}`;
  back(res, '/tableau/parametres', { ok: 'Paramètres enregistrés.' });
});

t.get('/stripe', async (req, res) => {
  if (!svc.paymentsLive()) return back(res, '/tableau/parametres', { err: 'Stripe n’est pas configuré sur la plateforme.' });
  try { res.redirect(await svc.connectLink(req.m, BASE_URL)); }
  catch (err) { back(res, '/tableau/parametres', { err: `Stripe : ${err.message}` }); }
});

t.get('/export.csv', async (req, res) => {
  const rows = await sql`select * from gift_cards where merchant_id = ${req.m.id} order by id`;
  const cols = ['code', 'title', 'initial_amount', 'balance', 'currency', 'status', 'complimentary', 'purchaser_name', 'purchaser_email', 'recipient_name', 'recipient_email', 'created_at', 'expires_at', 'delivered_at'];
  const cell = (val, c) => {
    let s = c === 'initial_amount' || c === 'balance' ? (val / 100).toFixed(2).replace('.', ',')
      : val instanceof Date ? val.toISOString().slice(0, 19).replace('T', ' ') : String(val ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // évite l'injection de formules dans Excel
    return `"${s.replace(/"/g, '""')}"`;
  };
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="bons-${req.m.slug}.csv"`);
  res.send('﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => cell(r[c], c)).join(';'))].join('\n'));
});

app.use('/tableau', t);

// ---------- Administration plateforme ----------
app.get('/admin', async (req, res) => {
  if (!ADMIN_TOKEN || req.query.token !== ADMIN_TOKEN) return res.status(404).send(v.notFound());
  const rows = await sql`select m.*, coalesce(sum(o.total), 0)::int as volume, coalesce(sum(o.platform_fee), 0)::int as fees
    from merchants m left join orders o on o.merchant_id = m.id and o.status = 'paid' group by m.id order by volume desc`;
  const [totals] = await sql`select coalesce(sum(total), 0)::int as volume, coalesce(sum(platform_fee), 0)::int as fees, count(*)::int as orders
    from orders where status = 'paid'`;
  res.send(v.adminPage({ rows, totals }));
});

app.use((req, res) => res.status(404).send(v.notFound()));
app.use((err, req, res, next) => { console.error(err); res.status(500).send(v.notFound('Une erreur est survenue. Réessayez dans un instant.')); });

module.exports = { app, tick, fulfil, PORT, BASE_URL };
