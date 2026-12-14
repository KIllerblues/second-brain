// Emails (SMTP ou mode démo) et paiements (Stripe Checkout + Stripe Connect, ou mode démo).
const nodemailer = require('nodemailer');
const { sql } = require('./db');

// ---------- Emails ----------
const transport = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;
const FROM = process.env.MAIL_FROM || 'Offrio <bons@offrio.local>';

async function sendMail({ to, subject, html, merchantId = null, cardId = null, replyTo }) {
  const [{ id }] = await sql`insert into emails (merchant_id, gift_card_id, to_addr, subject, html, status)
    values (${merchantId}, ${cardId}, ${to}, ${subject}, ${html}, ${transport ? 'en attente' : 'démo'}) returning id`;
  if (!transport) return;
  try {
    await transport.sendMail({ from: FROM, to, subject, html, replyTo });
    await sql`update emails set status = 'envoyé' where id = ${id}`;
  } catch (err) {
    await sql`update emails set status = 'échec', error = ${String(err.message).slice(0, 300)} where id = ${id}`;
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
  await sql`update orders set stripe_session_id = ${session.id} where id = ${order.id}`;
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
    await sql`update merchants set stripe_account_id = ${accountId} where id = ${merchant.id}`;
  }
  const link = await stripe.accountLinks.create({
    account: accountId, type: 'account_onboarding',
    refresh_url: `${baseUrl}/tableau/stripe`, return_url: `${baseUrl}/tableau/parametres?stripe=ok`,
  });
  return link.url;
}

module.exports = { sendMail, paymentsLive, createCheckout, isSessionPaid, webhookEvent, connectLink, stripe };
