// Emails (SMTP ou mode démo) et paiements (Stripe Checkout + Stripe Connect, ou mode démo).
const nodemailer = require('nodemailer');
const { one, all, run } = require('./db');

// ---------- Emails ----------
const transport = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;
const FROM = process.env.MAIL_FROM || 'Offrio <bons@offrio.local>';

async function sendMail({ to, subject, html, merchantId = null, cardId = null, replyTo }) {
  const r = run('INSERT INTO emails (merchant_id, gift_card_id, to_addr, subject, html) VALUES (?,?,?,?,?)',
    merchantId, cardId, to, subject, html);
  const id = Number(r.lastInsertRowid);
  if (!transport) { run("UPDATE emails SET status = 'démo' WHERE id = ?", id); return; }
  try {
    await transport.sendMail({ from: FROM, to, subject, html, replyTo });
    run("UPDATE emails SET status = 'envoyé' WHERE id = ?", id);
  } catch (err) {
    run("UPDATE emails SET status = 'échec', error = ? WHERE id = ?", String(err.message).slice(0, 300), id);
  }
}

// ---------- Paiements ----------
const stripe = process.env.STRIPE_SECRET_KEY ? require('stripe')(process.env.STRIPE_SECRET_KEY) : null;
const paymentsLive = () => Boolean(stripe);

async function createCheckout({ order, merchant, baseUrl, description }) {
  const params = {
    mode: 'payment',
    customer_email: order.purchaser_email,
    client_reference_id: String(order.id),
    metadata: { order_id: String(order.id), merchant_id: String(merchant.id) },
    line_items: [{
      quantity: 1,
      price_data: { currency: order.currency.toLowerCase(), unit_amount: order.total, product_data: { name: description } },
    }],
    success_url: `${baseUrl}/s/${merchant.slug}/merci?order=${order.reference}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/s/${merchant.slug}?annule=1`,
    locale: 'fr',
  };
  // Commerçant connecté via Stripe Connect : l'argent va chez lui, la plateforme prélève sa commission.
  if (merchant.stripe_account_id) {
    params.payment_intent_data = {
      application_fee_amount: order.platform_fee,
      transfer_data: { destination: merchant.stripe_account_id },
    };
  }
  const session = await stripe.checkout.sessions.create(params);
  run('UPDATE orders SET stripe_session_id = ? WHERE id = ?', session.id, order.id);
  return session.url;
}

async function isSessionPaid(sessionId) {
  const s = await stripe.checkout.sessions.retrieve(sessionId);
  return s.payment_status === 'paid' ? Number(s.metadata.order_id) : null;
}

function webhookEvent(rawBody, signature) {
  return stripe.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
}

async function connectLink(merchant, baseUrl) {
  let accountId = merchant.stripe_account_id;
  if (!accountId) {
    const acct = await stripe.accounts.create({
      type: 'express', country: 'FR', email: merchant.email,
      business_profile: { name: merchant.name, url: merchant.website || undefined },
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    });
    accountId = acct.id;
    run('UPDATE merchants SET stripe_account_id = ? WHERE id = ?', accountId, merchant.id);
  }
  const link = await stripe.accountLinks.create({
    account: accountId, type: 'account_onboarding',
    refresh_url: `${baseUrl}/tableau/stripe`, return_url: `${baseUrl}/tableau/parametres?stripe=ok`,
  });
  return link.url;
}

module.exports = { sendMail, paymentsLive, createCheckout, isSessionPaid, webhookEvent, connectLink, stripe };
