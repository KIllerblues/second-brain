// Parcours complet en mode démo sur une vraie base Postgres :
// TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5499/offrio_test npm test
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres@127.0.0.1:5499/offrio_test';
process.env.ADMIN_TOKEN = 'secret-admin';
process.env.CRON_SECRET = 'secret-cron';
delete process.env.STRIPE_SECRET_KEY;
delete process.env.SMTP_URL;

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { sql } = require('../src/db');
const { app, tick } = require('../src/app');
const core = require('../src/core');

const one = async (q) => (await q)[0];
let base, server, cookie = '';

test.before(async () => {
  await sql.unsafe('drop table if exists emails, promo_codes, transactions, gift_cards, orders, products, merchants cascade');
  await sql.unsafe(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '001_offrio.sql'), 'utf8'));
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await sql.end(); });

const loc = (r) => decodeURIComponent(r.location.replace(/\+/g, ' '));
async function req(p, { method = 'GET', form, auth = true, headers = {} } = {}) {
  const res = await fetch(base + p, {
    method, redirect: 'manual',
    headers: { ...(form ? { 'content-type': 'application/x-www-form-urlencoded', origin: base } : {}), ...(auth && cookie ? { cookie } : {}), ...headers },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, location: res.headers.get('location'), text: await res.text() };
}

test('pages publiques', async () => {
  assert.equal((await req('/')).status, 200);
  assert.match((await req('/s/demo')).text, /Nuit romantique avec jacuzzi/);
  assert.equal((await req('/s/inconnue')).status, 404);
  assert.equal((await req('/tableau', { auth: false })).location, '/connexion');
  assert.equal((await req('/connexion', { method: 'POST', form: { email: 'demo@offrio.local', password: 'desactive' } })).status, 401);
  assert.equal((await req('/cron')).status, 401);
});

test('parcours commerçant complet', async () => {
  let r = await req('/inscription', { method: 'POST', form: { name: 'Love Room Bordeaux', email: 'test@example.com', password: 'motdepasse1' } });
  assert.equal(r.location, '/tableau/parametres?bienvenue=1');
  const m = await one(sql`select * from merchants where email = 'test@example.com'`);
  assert.equal(m.slug, 'love-room-bordeaux');

  // Un autre site ne peut pas poster dans l'espace commerçant
  r = await req('/tableau/prestations', { method: 'POST', form: { title: 'X', price: '1' }, headers: { origin: 'https://pirate.example' } });
  assert.equal(r.status, 403);

  await req('/tableau/prestations', { method: 'POST', form: { title: 'Nuit jacuzzi', price: '189' } });
  const p = await one(sql`select * from products where merchant_id = ${m.id}`);
  assert.equal(p.price, 18900);
  r = await req('/tableau/promos', { method: 'POST', form: { code: 'stvalentin', percent_off: '10', max_uses: '0' } });
  assert.match(loc(r), /STVALENTIN créé/);
  r = await req('/tableau/promos', { method: 'POST', form: { code: 'STVALENTIN', percent_off: '5' } });
  assert.match(loc(r), /existe déjà/);

  r = await req(`/s/${m.slug}/commande`, { method: 'POST', auth: false, form: {
    product_id: String(p.id), quantity: '1', design: 'nuit', recipient_name: 'Camille', message: 'Je t’aime',
    send_to: 'recipient', recipient_email: 'camille@example.com', purchaser_name: 'Alex', purchaser_email: 'alex@example.com', promo_code: 'STVALENTIN',
  } });
  assert.match(r.location, /^\/paiement-demo\/CMD-/);
  const ref = r.location.split('/').pop();
  const order = await one(sql`select * from orders where reference = ${ref}`);
  assert.equal(order.subtotal, 18900);
  assert.equal(order.discount, 1890);
  assert.equal(order.total, 17010);
  assert.equal(order.platform_fee, Math.round(17010 * core.FEE_PERCENT / 100));

  // Deux confirmations simultanées : un seul bon émis
  const [r1] = await Promise.all([
    req(`/paiement-demo/${ref}`, { method: 'POST', auth: false, form: {} }),
    req(`/paiement-demo/${ref}`, { method: 'POST', auth: false, form: {} }),
  ]);
  assert.match(r1.location, /\/merci\?order=/);
  assert.equal((await one(sql`select count(*)::int as n from gift_cards where order_id = ${order.id}`)).n, 1);
  const card = await one(sql`select * from gift_cards where order_id = ${order.id}`);
  assert.match(card.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.ok(card.delivered_at, 'bon envoyé immédiatement');
  assert.ok(await one(sql`select 1 from emails where to_addr = 'camille@example.com'`));
  assert.ok(await one(sql`select 1 from emails where to_addr = 'alex@example.com'`), 'reçu acheteur');
  assert.equal((await one(sql`select uses from promo_codes where code = 'STVALENTIN'`)).uses, 1);

  assert.match((await req(r1.location, { auth: false })).text, /camille@example.com/);
  assert.match((await req(`/b/${card.code}`, { auth: false })).text, /data:image\/png;base64/);

  // Validation partielle, puis dépassement, puis deux validations simultanées
  r = await req('/tableau/valider', { method: 'POST', form: { code: card.code.toLowerCase().replace(/-/g, ''), amount: '100', note: 'Nuit 14/02' } });
  assert.match(loc(r), /89,00/);
  r = await req('/tableau/valider', { method: 'POST', form: { code: card.code, amount: '500' } });
  assert.match(loc(r), /Solde insuffisant/);
  await Promise.all([
    req('/tableau/valider', { method: 'POST', form: { code: card.code, amount: '60' } }),
    req('/tableau/valider', { method: 'POST', form: { code: card.code, amount: '60' } }),
  ]);
  assert.equal((await one(sql`select balance from gift_cards where id = ${card.id}`)).balance, 2900, 'une seule des deux validations passe');

  const demo = await one(sql`select id from merchants where slug = 'demo'`);
  await assert.rejects(core.redeem(demo.id, card.code, 100), /introuvable/);

  assert.match((await req(`/s/${m.slug}/solde`, { method: 'POST', auth: false, form: { code: card.code } })).text, /29,00/);

  r = await req('/tableau/offrir', { method: 'POST', form: { amount: '30', recipient_name: 'Gagnant concours' } });
  assert.match(r.location, /\/tableau\/bons\/\d+/);
  assert.match((await req(r.location)).text, /Gagnant concours/);

  for (const page of ['', '/bons', '/bons?statut=valide&q=Camille', '/valider?code=' + card.code, '/offrir', '/prestations', '/promos', '/integrer', '/emails', '/parametres'])
    assert.equal((await req('/tableau' + page)).status, 200, page);
  assert.match((await req('/tableau/export.csv')).text, /Gagnant concours/);

  await req(`/tableau/bons/${card.id}/annuler`, { method: 'POST', form: {} });
  assert.equal((await one(sql`select status from gift_cards where id = ${card.id}`)).status, 'void');

  assert.equal((await req('/admin?token=mauvais', { auth: false })).status, 404);
  assert.match((await req('/admin?token=secret-admin', { auth: false })).text, /Love Room Bordeaux/);
});

test('montant libre, envoi programmé, tâche planifiée', async () => {
  const m = await one(sql`select * from merchants where slug = 'demo'`);
  await assert.rejects(core.quote(m, { amount: 'custom', custom_amount: '5', purchaser_name: 'A', purchaser_email: 'a@b.co' }), /entre/);
  await assert.rejects(core.quote(m, { amount: '100', purchaser_name: 'A', purchaser_email: 'pas-un-email' }), /email/);
  await assert.rejects(core.quote(m, { amount: '100', purchaser_name: 'A', purchaser_email: 'a@b.co', promo_code: 'FAUX' }), /promo/);

  const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const q = await core.quote(m, { amount: 'custom', custom_amount: '75,50', quantity: '3', send_to: 'recipient', recipient_email: 'x@y.fr',
    deliver_on: tomorrow, purchaser_name: 'B', purchaser_email: 'b@c.fr' });
  assert.equal(q.subtotal, 22650);
  const order = await core.createOrder(m, q);
  const { cards } = await core.completeOrder(order.id);
  assert.equal(cards.length, 3);
  assert.ok(cards.every((c) => c.deliver_at && !c.delivered_at));
  await sql`update gift_cards set deliver_at = now() - interval '1 minute' where order_id = ${order.id}`;
  const r = await req('/cron', { headers: { authorization: 'Bearer secret-cron' } });
  assert.equal(JSON.parse(r.text).delivered, 3);
});

test('rappel d’expiration et bon expiré', async () => {
  const m = await one(sql`select * from merchants where slug = 'demo'`);
  const c = await core.issueCard(m, { amount: 5000, recipient_email: 'r@e.fr' });
  await sql`update gift_cards set expires_at = now() + interval '10 days' where id = ${c.id}`;
  await tick();
  assert.equal((await one(sql`select reminder_sent from gift_cards where id = ${c.id}`)).reminder_sent, true);
  await sql`update gift_cards set expires_at = now() - interval '1 day' where id = ${c.id}`;
  await assert.rejects(core.redeem(m.id, c.code, 100), /expirée/);
});
