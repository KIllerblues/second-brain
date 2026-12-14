// Parcours complet en mode démo : inscription, prestation, achat, envoi, validation partielle, promo, export.
process.env.DATABASE_PATH = ':memory:';
process.env.ADMIN_TOKEN = 'secret-admin';
delete process.env.STRIPE_SECRET_KEY;
delete process.env.SMTP_URL;

const test = require('node:test');
const assert = require('node:assert/strict');
const { app, seedDemo, tick } = require('../src/server');
const { one, run } = require('../src/db');
const core = require('../src/core');

let base, server, cookie = '';
test.before(async () => {
  seedDemo();
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const loc = (r) => decodeURIComponent(r.location.replace(/\+/g, ' '));

async function req(path, { method = 'GET', form, auth = true } = {}) {
  const res = await fetch(base + path, {
    method, redirect: 'manual',
    headers: { ...(form ? { 'content-type': 'application/x-www-form-urlencoded', origin: base } : {}), ...(auth && cookie ? { cookie } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, location: res.headers.get('location'), text: await res.text() };
}

test('pages publiques', async () => {
  assert.equal((await req('/')).status, 200);
  const shop = await req('/s/demo');
  assert.match(shop.text, /Nuit romantique avec jacuzzi/);
  assert.equal((await req('/s/inconnue')).status, 404);
  assert.equal((await req('/tableau', { auth: false })).location, '/connexion');
});

test('parcours commerçant complet', async () => {
  let r = await req('/inscription', { method: 'POST', form: { name: 'Love Room Bordeaux', email: 'test@example.com', password: 'motdepasse1' } });
  assert.equal(r.location, '/tableau/parametres?bienvenue=1');
  const m = one('SELECT * FROM merchants WHERE email = ?', 'test@example.com');
  assert.equal(m.slug, 'love-room-bordeaux');

  r = await req('/tableau/prestations', { method: 'POST', form: { title: 'Nuit jacuzzi', price: '189' } });
  const p = one('SELECT * FROM products WHERE merchant_id = ?', m.id);
  assert.equal(p.price, 18900);
  await req('/tableau/promos', { method: 'POST', form: { code: 'stvalentin', percent_off: '10', max_uses: '0' } });

  // Achat avec envoi au destinataire et code promo
  r = await req(`/s/${m.slug}/commande`, { method: 'POST', auth: false, form: {
    product_id: String(p.id), quantity: '1', design: 'nuit', recipient_name: 'Camille', message: 'Je t’aime',
    send_to: 'recipient', recipient_email: 'camille@example.com', purchaser_name: 'Alex', purchaser_email: 'alex@example.com', promo_code: 'STVALENTIN',
  } });
  assert.match(r.location, /^\/paiement-demo\/CMD-/);
  const ref = r.location.split('/').pop();
  let order = one('SELECT * FROM orders WHERE reference = ?', ref);
  assert.equal(order.subtotal, 18900);
  assert.equal(order.discount, 1890);
  assert.equal(order.total, 17010);
  assert.equal(order.platform_fee, Math.round(17010 * core.FEE_PERCENT / 100));

  r = await req(`/paiement-demo/${ref}`, { method: 'POST', auth: false, form: {} });
  assert.match(r.location, /\/merci\?order=/);
  // Double appel : pas de double émission
  await req(`/paiement-demo/${ref}`, { method: 'POST', auth: false, form: {} });
  const cards = one('SELECT COUNT(*) AS n FROM gift_cards WHERE order_id = ?', order.id);
  assert.equal(cards.n, 1);
  const card = one('SELECT * FROM gift_cards WHERE order_id = ?', order.id);
  assert.match(card.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.ok(card.delivered_at, 'bon envoyé immédiatement');
  assert.ok(one("SELECT 1 FROM emails WHERE to_addr = 'camille@example.com'"));
  assert.ok(one("SELECT 1 FROM emails WHERE to_addr = 'alex@example.com'"), 'reçu acheteur');
  assert.equal(one("SELECT uses FROM promo_codes WHERE code = 'STVALENTIN'").uses, 1);

  const thanks = await req(r.location, { auth: false });
  assert.match(thanks.text, /camille@example.com/);
  const page = await req(`/b/${card.code}`, { auth: false });
  assert.match(page.text, /data:image\/png;base64/);

  // Validation partielle puis dépassement
  r = await req('/tableau/valider', { method: 'POST', form: { code: card.code.toLowerCase().replace(/-/g, ''), amount: '100', note: 'Nuit 14/02' } });
  assert.match(loc(r), /89,00/);
  assert.equal(one('SELECT balance FROM gift_cards WHERE id = ?', card.id).balance, 8900);
  r = await req('/tableau/valider', { method: 'POST', form: { code: card.code, amount: '500' } });
  assert.match(loc(r), /Solde insuffisant/);

  // Autre commerçant ne peut pas valider ce bon
  const demo = one("SELECT id FROM merchants WHERE slug = 'demo'");
  assert.throws(() => core.redeem(demo.id, card.code, 100), /introuvable/);

  // Solde public
  const bal = await req(`/s/${m.slug}/solde`, { method: 'POST', auth: false, form: { code: card.code } });
  assert.match(bal.text, /89,00/);

  // Bon offert sans commission
  r = await req('/tableau/offrir', { method: 'POST', form: { amount: '30', recipient_name: 'Gagnant concours' } });
  assert.match(r.location, /\/tableau\/bons\/\d+/);

  // Export CSV
  const csv = await req('/tableau/export.csv');
  assert.match(csv.text, /Gagnant concours/);

  // Annulation
  await req(`/tableau/bons/${card.id}/annuler`, { method: 'POST', form: {} });
  assert.equal(one('SELECT status FROM gift_cards WHERE id = ?', card.id).status, 'void');

  // Admin
  assert.equal((await req('/admin?token=mauvais', { auth: false })).status, 404);
  assert.match((await req('/admin?token=secret-admin', { auth: false })).text, /Love Room Bordeaux/);
});

test('montant libre, envoi programmé, validations', async () => {
  const m = one("SELECT * FROM merchants WHERE slug = 'demo'");
  assert.throws(() => core.quote(m, { amount: 'custom', custom_amount: '5', purchaser_name: 'A', purchaser_email: 'a@b.co' }), /entre/);
  assert.throws(() => core.quote(m, { amount: '100', purchaser_name: 'A', purchaser_email: 'pas-un-email' }), /email/);
  assert.throws(() => core.quote(m, { amount: '100', purchaser_name: 'A', purchaser_email: 'a@b.co', promo_code: 'FAUX' }), /promo/);

  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const q = core.quote(m, { amount: 'custom', custom_amount: '75,50', quantity: '3', send_to: 'recipient', recipient_email: 'x@y.fr',
    deliver_on: tomorrow, purchaser_name: 'B', purchaser_email: 'b@c.fr' });
  assert.equal(q.subtotal, 22650);
  const order = core.createOrder(m, q);
  const { cards } = core.completeOrder(order.id);
  assert.equal(cards.length, 3);
  assert.ok(cards.every((c) => c.deliver_at && !c.delivered_at));
  run("UPDATE gift_cards SET deliver_at = datetime('now','-1 minute') WHERE order_id = ?", order.id);
  await tick();
  assert.equal(one('SELECT COUNT(*) AS n FROM gift_cards WHERE order_id = ? AND delivered_at IS NOT NULL', order.id).n, 3);
});

test('rappel d’expiration et bon expiré', async () => {
  const m = one("SELECT * FROM merchants WHERE slug = 'demo'");
  const c = core.issueCard(m, { amount: 5000, recipient_email: 'r@e.fr' });
  run("UPDATE gift_cards SET expires_at = datetime('now','+10 days') WHERE id = ?", c.id);
  await tick();
  assert.equal(one('SELECT reminder_sent FROM gift_cards WHERE id = ?', c.id).reminder_sent, 1);
  run("UPDATE gift_cards SET expires_at = datetime('now','-1 day') WHERE id = ?", c.id);
  assert.throws(() => core.redeem(m.id, c.code, 100), /expirée/);
});
