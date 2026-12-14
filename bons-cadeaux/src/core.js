// Logique métier : codes, montants, émission, utilisation, commandes, codes promo.
const crypto = require('node:crypto');
const { sql } = require('./db');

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
const normalizeCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})(.{4})$/, '$1-$2-$3');

const money = (cents, currency = 'EUR') =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format((cents || 0) / 100);
const toCents = (v) => {
  const n = Number(String(v ?? '').replace(',', '.').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());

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

function cardState(card) {
  if (!card) return 'introuvable';
  if (card.status === 'void') return 'annulée';
  if (card.expires_at && new Date(card.expires_at) < new Date()) return 'expirée';
  if (card.balance <= 0) return 'utilisée';
  return 'valide';
}

// db : sql ou une transaction en cours.
async function issueCard(merchant, data, db = sql) {
  const expires = merchant.expiry_months > 0 ? addMonths(new Date(), merchant.expiry_months) : null;
  for (let attempt = 0; ; attempt++) {
    const code = randomCode();
    const [card] = await db`
      insert into gift_cards (merchant_id, order_id, product_id, code, title, initial_amount, balance, currency, design,
        recipient_name, recipient_email, purchaser_name, purchaser_email, message, deliver_at, expires_at, complimentary)
      values (${merchant.id}, ${data.order_id ?? null}, ${data.product_id ?? null}, ${code}, ${data.title || null},
        ${data.amount}, ${data.amount}, ${merchant.currency}, ${data.design || 'rose'},
        ${data.recipient_name || null}, ${data.recipient_email || null}, ${data.purchaser_name || null}, ${data.purchaser_email || null},
        ${data.message || null}, ${data.deliver_at || null}, ${expires}, ${Boolean(data.complimentary)})
      on conflict (code) do nothing
      returning *`;
    if (!card) { if (attempt < 5) continue; throw new Error('Impossible de générer un code unique.'); }
    await db`insert into transactions (gift_card_id, type, amount, balance_after, note)
      values (${card.id}, 'émission', ${data.amount}, ${data.amount},
        ${data.complimentary ? 'Offert par le commerçant' : (data.order_ref ? `Commande ${data.order_ref}` : '')})`;
    return card;
  }
}

// Utilisation partielle ou totale, verrouillée pour éviter deux validations simultanées.
async function redeem(merchantId, code, amount, note = '') {
  return sql.begin(async (tx) => {
    const [card] = await tx`select * from gift_cards where code = ${normalizeCode(code)} and merchant_id = ${merchantId} for update`;
    const state = cardState(card);
    if (state !== 'valide') throw new Error(`Ce bon est ${state}.`);
    if (!(amount > 0)) throw new Error('Montant invalide.');
    if (amount > card.balance) throw new Error(`Solde insuffisant : il reste ${money(card.balance, card.currency)}.`);
    const balance = card.balance - amount;
    const [updated] = await tx`update gift_cards set balance = ${balance} where id = ${card.id} returning *`;
    await tx`insert into transactions (gift_card_id, type, amount, balance_after, note) values (${card.id}, 'utilisation', ${-amount}, ${balance}, ${note})`;
    return updated;
  });
}

async function adjust(merchantId, cardId, amount, note = '') {
  return sql.begin(async (tx) => {
    const [card] = await tx`select * from gift_cards where id = ${cardId} and merchant_id = ${merchantId} for update`;
    if (!card) throw new Error('Bon introuvable.');
    if (card.status === 'void') throw new Error('Ce bon est annulé.');
    const balance = card.balance + amount;
    if (balance < 0) throw new Error('Le solde ne peut pas être négatif.');
    const [updated] = await tx`update gift_cards set balance = ${balance} where id = ${card.id} returning *`;
    await tx`insert into transactions (gift_card_id, type, amount, balance_after, note)
      values (${card.id}, ${amount >= 0 ? 'recharge' : 'correction'}, ${amount}, ${balance}, ${note})`;
    return updated;
  });
}

async function voidCard(merchantId, cardId, note = '') {
  return sql.begin(async (tx) => {
    const [card] = await tx`select * from gift_cards where id = ${cardId} and merchant_id = ${merchantId} for update`;
    if (!card) throw new Error('Bon introuvable.');
    await tx`update gift_cards set status = 'void', balance = 0 where id = ${card.id}`;
    await tx`insert into transactions (gift_card_id, type, amount, balance_after, note) values (${card.id}, 'annulation', ${-card.balance}, 0, ${note})`;
  });
}

async function findPromo(merchantId, code) {
  if (!code) return null;
  const [p] = await sql`select * from promo_codes where merchant_id = ${merchantId} and code = ${String(code).trim().toUpperCase()} and active`;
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

// Valide la demande d'achat et calcule les montants. N'écrit rien.
async function quote(merchant, input) {
  const qty = Math.min(50, Math.max(1, parseInt(input.quantity, 10) || 1));
  let unit, title = null, productId = null;
  if (input.product_id) {
    const [p] = await sql`select * from products where id = ${Number(input.product_id) || 0} and merchant_id = ${merchant.id} and active`;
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
  if (!String(input.purchaser_name || '').trim()) throw new Error('Indiquez votre nom.');
  if (!isEmail(input.purchaser_email)) throw new Error('Votre adresse email est invalide.');
  const sendTo = input.send_to === 'recipient' ? 'recipient' : 'me';
  if (sendTo === 'recipient' && !isEmail(input.recipient_email)) throw new Error('L’adresse email du destinataire est invalide.');
  let deliverAt = null;
  if (sendTo === 'recipient' && input.deliver_on) {
    // Envoi vers 9 h–10 h, heure de Paris, le jour choisi (la tâche planifiée tourne chaque matin).
    const d = new Date(`${input.deliver_on}T08:00:00Z`);
    if (Number.isNaN(d.getTime())) throw new Error('Date d’envoi invalide.');
    if (d > new Date()) deliverAt = d;
  }
  const subtotal = unit * qty;
  const promo = await findPromo(merchant.id, input.promo_code);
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
      deliver_at: deliverAt ? deliverAt.toISOString() : null,
    },
    purchaser_name: String(input.purchaser_name).trim().slice(0, 80),
    purchaser_email: String(input.purchaser_email).trim().toLowerCase(),
  };
}

async function createOrder(merchant, q) {
  const reference = 'CMD-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const payload = { qty: q.qty, unit: q.unit, title: q.title, productId: q.productId, card: q.card };
  const [order] = await sql`
    insert into orders (merchant_id, reference, subtotal, discount, total, platform_fee, currency, purchaser_name, purchaser_email, payload, promo_code)
    values (${merchant.id}, ${reference}, ${q.subtotal}, ${q.discount}, ${q.total}, ${q.fee}, ${merchant.currency},
      ${q.purchaser_name}, ${q.purchaser_email}, ${sql.json(payload)}, ${q.promo ? q.promo.code : null})
    returning *`;
  return order;
}

// Idempotent : appelé par le webhook Stripe, la page de retour, ou le mode démo, même en parallèle.
async function completeOrder(orderId) {
  return sql.begin(async (tx) => {
    const [order] = await tx`select * from orders where id = ${orderId} for update`;
    if (!order) throw new Error('Commande introuvable.');
    if (order.status === 'paid') {
      return { order, cards: await tx`select * from gift_cards where order_id = ${order.id} order by id`, fresh: false };
    }
    const [merchant] = await tx`select * from merchants where id = ${order.merchant_id}`;
    const p = order.payload;
    const cards = [];
    for (let i = 0; i < p.qty; i++) {
      cards.push(await issueCard(merchant, {
        ...p.card, amount: p.unit, title: p.title, product_id: p.productId, order_id: order.id, order_ref: order.reference,
        purchaser_name: order.purchaser_name, purchaser_email: order.purchaser_email,
      }, tx));
    }
    const [paid] = await tx`update orders set status = 'paid', paid_at = now() where id = ${order.id} returning *`;
    if (order.promo_code) await tx`update promo_codes set uses = uses + 1 where merchant_id = ${merchant.id} and code = ${order.promo_code}`;
    return { order: paid, cards, fresh: true };
  });
}

async function stats(merchantId) {
  const [s] = await sql`select
      coalesce(sum(initial_amount) filter (where not complimentary), 0)::int as sold,
      coalesce(sum(balance) filter (where status != 'void' and (expires_at is null or expires_at >= now())), 0)::int as outstanding,
      count(*)::int as count
    from gift_cards where merchant_id = ${merchantId}`;
  const [o] = await sql`select
      coalesce(sum(platform_fee), 0)::int as fees,
      coalesce(sum(total) filter (where paid_at >= date_trunc('month', now())), 0)::int as month
    from orders where merchant_id = ${merchantId} and status = 'paid'`;
  return { ...s, ...o };
}

module.exports = {
  FEE_PERCENT, FEE_MIN, money, toCents, isEmail, normalizeCode, randomCode, platformFee, cardState,
  issueCard, redeem, adjust, voidCard, findPromo, discountFor, quote, createOrder, completeOrder, stats,
};
