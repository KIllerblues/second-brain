// Logique métier : codes, montants, émission, utilisation, commandes, codes promo.
const crypto = require('node:crypto');
const { one, all, run, tx } = require('./db');

const FEE_PERCENT = Number(process.env.PLATFORM_FEE_PERCENT ?? 3.49);
const FEE_MIN = Math.round(Number(process.env.PLATFORM_FEE_MIN ?? 0.5) * 100);

// Sans 0/O/1/I/L pour éviter les erreurs de saisie au comptoir.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function randomCode() {
  const bytes = crypto.randomBytes(12);
  let s = '';
  for (let i = 0; i < 12; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}
function uniqueCode() {
  for (;;) { const c = randomCode(); if (!one('SELECT 1 FROM gift_cards WHERE code = ?', c)) return c; }
}
const normalizeCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})(.{4})$/, '$1-$2-$3');

const money = (cents, currency = 'EUR') =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format((cents || 0) / 100);
const toCents = (v) => {
  const n = Number(String(v ?? '').replace(',', '.').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};

function platformFee(total, merchant) {
  if (merchant && merchant.plan === 'abonnement') return 0;
  if (total <= 0) return 0;
  return Math.min(total, Math.max(FEE_MIN, Math.round((total * FEE_PERCENT) / 100)));
}

function addMonths(date, months) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}
const sqlDate = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

// Une carte est utilisable si active, solde > 0, non expirée.
function cardState(card) {
  if (!card) return 'introuvable';
  if (card.status === 'void') return 'annulée';
  if (card.expires_at && new Date(card.expires_at + 'Z') < new Date()) return 'expirée';
  if (card.balance <= 0) return 'utilisée';
  if (card.status === 'pending') return 'en attente';
  return 'valide';
}

function issueCard(merchant, data) {
  const code = uniqueCode();
  const expires = merchant.expiry_months > 0 ? sqlDate(addMonths(new Date(), merchant.expiry_months)) : null;
  const r = run(
    `INSERT INTO gift_cards (merchant_id, order_id, product_id, code, title, initial_amount, balance, currency, design,
      recipient_name, recipient_email, purchaser_name, purchaser_email, message, deliver_at, expires_at, complimentary, status)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'active')`,
    merchant.id, data.order_id ?? null, data.product_id ?? null, code, data.title || null,
    data.amount, data.amount, merchant.currency, data.design || 'rose',
    data.recipient_name || null, data.recipient_email || null, data.purchaser_name || null, data.purchaser_email || null,
    data.message || null, data.deliver_at || null, expires, data.complimentary ? 1 : 0,
  );
  const id = Number(r.lastInsertRowid);
  run('INSERT INTO transactions (gift_card_id, type, amount, balance_after, note) VALUES (?,?,?,?,?)',
    id, 'émission', data.amount, data.amount, data.complimentary ? 'Offert par le commerçant' : (data.order_ref ? `Commande ${data.order_ref}` : ''));
  return one('SELECT * FROM gift_cards WHERE id = ?', id);
}

// Utilisation (partielle ou totale). Retourne la carte mise à jour ou lève une erreur lisible.
function redeem(merchantId, code, amount, note = '') {
  return tx(() => {
    const card = one('SELECT * FROM gift_cards WHERE code = ? AND merchant_id = ?', normalizeCode(code), merchantId);
    const state = cardState(card);
    if (state !== 'valide') throw new Error(`Ce bon est ${state}.`);
    if (!(amount > 0)) throw new Error('Montant invalide.');
    if (amount > card.balance) throw new Error(`Solde insuffisant : il reste ${money(card.balance, card.currency)}.`);
    const balance = card.balance - amount;
    run('UPDATE gift_cards SET balance = ? WHERE id = ?', balance, card.id);
    run('INSERT INTO transactions (gift_card_id, type, amount, balance_after, note) VALUES (?,?,?,?,?)',
      card.id, 'utilisation', -amount, balance, note);
    return one('SELECT * FROM gift_cards WHERE id = ?', card.id);
  });
}

function adjust(merchantId, cardId, amount, note = '') {
  return tx(() => {
    const card = one('SELECT * FROM gift_cards WHERE id = ? AND merchant_id = ?', cardId, merchantId);
    if (!card) throw new Error('Bon introuvable.');
    const balance = card.balance + amount;
    if (balance < 0) throw new Error('Le solde ne peut pas être négatif.');
    run('UPDATE gift_cards SET balance = ? WHERE id = ?', balance, card.id);
    run('INSERT INTO transactions (gift_card_id, type, amount, balance_after, note) VALUES (?,?,?,?,?)',
      card.id, amount >= 0 ? 'recharge' : 'correction', amount, balance, note);
    return one('SELECT * FROM gift_cards WHERE id = ?', card.id);
  });
}

function voidCard(merchantId, cardId, note = '') {
  return tx(() => {
    const card = one('SELECT * FROM gift_cards WHERE id = ? AND merchant_id = ?', cardId, merchantId);
    if (!card) throw new Error('Bon introuvable.');
    run("UPDATE gift_cards SET status = 'void', balance = 0 WHERE id = ?", card.id);
    run('INSERT INTO transactions (gift_card_id, type, amount, balance_after, note) VALUES (?,?,?,?,?)',
      card.id, 'annulation', -card.balance, 0, note);
  });
}

function findPromo(merchantId, code) {
  if (!code) return null;
  const p = one('SELECT * FROM promo_codes WHERE merchant_id = ? AND code = ? AND active = 1',
    merchantId, String(code).trim().toUpperCase());
  if (!p) return null;
  if (p.max_uses > 0 && p.uses >= p.max_uses) return null;
  if (p.expires_at && new Date(p.expires_at) < new Date()) return null;
  return p;
}
function discountFor(promo, subtotal) {
  if (!promo) return 0;
  const d = promo.percent_off ? Math.round((subtotal * promo.percent_off) / 100) : promo.amount_off;
  return Math.min(subtotal, Math.max(0, d));
}

// Valide la demande d'achat et calcule les montants. Ne touche pas à la base.
function quote(merchant, input) {
  const qty = Math.min(50, Math.max(1, parseInt(input.quantity, 10) || 1));
  let unit, title = null, productId = null;
  if (input.product_id) {
    const p = one('SELECT * FROM products WHERE id = ? AND merchant_id = ? AND active = 1', Number(input.product_id), merchant.id);
    if (!p) throw new Error('Cette prestation n’est plus disponible.');
    unit = p.price; title = p.title; productId = p.id;
  } else {
    unit = toCents(input.amount === 'custom' ? input.custom_amount : input.amount);
    const presets = merchant.amounts.split(',').map((a) => toCents(a));
    const custom = !presets.includes(unit);
    if (!Number.isFinite(unit) || unit <= 0) throw new Error('Choisissez un montant.');
    if (custom && !merchant.allow_custom) throw new Error('Choisissez un des montants proposés.');
    if (custom && (unit < merchant.min_amount || unit > merchant.max_amount))
      throw new Error(`Le montant doit être entre ${money(merchant.min_amount, merchant.currency)} et ${money(merchant.max_amount, merchant.currency)}.`);
  }
  const email = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
  if (!String(input.purchaser_name || '').trim()) throw new Error('Indiquez votre nom.');
  if (!email(input.purchaser_email)) throw new Error('Votre adresse email est invalide.');
  const sendTo = input.send_to === 'recipient' ? 'recipient' : 'me';
  if (sendTo === 'recipient' && !email(input.recipient_email)) throw new Error('L’adresse email du destinataire est invalide.');
  let deliverAt = null;
  if (sendTo === 'recipient' && input.deliver_on) {
    const d = new Date(`${input.deliver_on}T09:00:00`);
    if (Number.isNaN(d.getTime())) throw new Error('Date d’envoi invalide.');
    if (d > new Date()) deliverAt = sqlDate(d);
  }
  const subtotal = unit * qty;
  const promo = findPromo(merchant.id, input.promo_code);
  if (input.promo_code && !promo) throw new Error('Ce code promo n’est pas valide.');
  const discount = discountFor(promo, subtotal);
  const total = subtotal - discount;
  return {
    qty, unit, title, productId, subtotal, discount, total, promo,
    fee: platformFee(total, merchant),
    card: {
      design: String(input.design || 'rose').slice(0, 20),
      recipient_name: String(input.recipient_name || '').trim().slice(0, 80),
      recipient_email: sendTo === 'recipient' ? String(input.recipient_email).trim().toLowerCase() : null,
      message: String(input.message || '').trim().slice(0, 500),
      deliver_at: deliverAt,
    },
    purchaser_name: String(input.purchaser_name).trim().slice(0, 80),
    purchaser_email: String(input.purchaser_email).trim().toLowerCase(),
  };
}

function createOrder(merchant, q) {
  const reference = 'CMD-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const r = run(
    `INSERT INTO orders (merchant_id, reference, subtotal, discount, total, platform_fee, currency, purchaser_name, purchaser_email, payload, promo_code)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    merchant.id, reference, q.subtotal, q.discount, q.total, q.fee, merchant.currency,
    q.purchaser_name, q.purchaser_email,
    JSON.stringify({ qty: q.qty, unit: q.unit, title: q.title, productId: q.productId, card: q.card }),
    q.promo ? q.promo.code : null,
  );
  return one('SELECT * FROM orders WHERE id = ?', Number(r.lastInsertRowid));
}

// Idempotent : appelé par le webhook Stripe, la page de retour, ou le mode démo.
function completeOrder(orderId) {
  return tx(() => {
    const order = one('SELECT * FROM orders WHERE id = ?', orderId);
    if (!order) throw new Error('Commande introuvable.');
    if (order.status === 'paid') return { order, cards: all('SELECT * FROM gift_cards WHERE order_id = ?', order.id), fresh: false };
    const merchant = one('SELECT * FROM merchants WHERE id = ?', order.merchant_id);
    const p = JSON.parse(order.payload);
    const cards = [];
    for (let i = 0; i < p.qty; i++) {
      cards.push(issueCard(merchant, {
        ...p.card, amount: p.unit, title: p.title, product_id: p.productId, order_id: order.id, order_ref: order.reference,
        purchaser_name: order.purchaser_name, purchaser_email: order.purchaser_email,
      }));
    }
    run("UPDATE orders SET status = 'paid', paid_at = datetime('now') WHERE id = ?", order.id);
    if (order.promo_code) run('UPDATE promo_codes SET uses = uses + 1 WHERE merchant_id = ? AND code = ?', merchant.id, order.promo_code);
    return { order: one('SELECT * FROM orders WHERE id = ?', order.id), cards, fresh: true };
  });
}

function stats(merchantId) {
  const s = one(`SELECT
      COALESCE(SUM(CASE WHEN complimentary = 0 THEN initial_amount END), 0) AS sold,
      COALESCE(SUM(CASE WHEN status != 'void' THEN balance END), 0) AS outstanding,
      COUNT(*) AS count,
      COALESCE(SUM(initial_amount - balance), 0) AS used
    FROM gift_cards WHERE merchant_id = ?`, merchantId);
  const expired = one(`SELECT COALESCE(SUM(balance),0) AS v FROM gift_cards
    WHERE merchant_id = ? AND status != 'void' AND expires_at IS NOT NULL AND expires_at < datetime('now')`, merchantId).v;
  const fees = one("SELECT COALESCE(SUM(platform_fee),0) AS v FROM orders WHERE merchant_id = ? AND status = 'paid'", merchantId).v;
  const month = one(`SELECT COALESCE(SUM(total),0) AS v FROM orders WHERE merchant_id = ? AND status = 'paid'
    AND paid_at >= datetime('now','start of month')`, merchantId).v;
  return { ...s, expired, fees, month };
}

module.exports = {
  FEE_PERCENT, FEE_MIN, money, toCents, normalizeCode, randomCode, platformFee, cardState,
  issueCard, redeem, adjust, voidCard, findPromo, discountFor, quote, createOrder, completeOrder, stats, sqlDate,
};
