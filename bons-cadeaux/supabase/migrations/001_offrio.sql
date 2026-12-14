-- Offrio : schéma de la plateforme de bons cadeaux (Supabase / Postgres).
-- À coller une fois dans Supabase > SQL Editor > New query > Run.
-- Montants en centimes. L'application se connecte avec la chaîne de connexion Postgres (rôle postgres) ;
-- la sécurité au niveau des lignes (RLS) est activée sans règle, donc la clé publique "anon" ne peut rien lire.

create table if not exists merchants (
  id integer generated always as identity primary key,
  email text not null unique,
  password_hash text not null,
  name text not null,
  slug text not null unique,
  tagline text not null default '',
  color text not null default '#b4234a',
  logo_url text not null default '',
  currency text not null default 'EUR',
  amounts text not null default '50,100,150,200',
  allow_custom boolean not null default true,
  min_amount integer not null default 2000,
  max_amount integer not null default 100000,
  expiry_months integer not null default 12,
  terms text not null default '',
  contact_email text not null default '',
  website text not null default '',
  stripe_account_id text,
  plan text not null default 'commission',
  created_at timestamptz not null default now()
);

create table if not exists products (
  id integer generated always as identity primary key,
  merchant_id integer not null references merchants(id) on delete cascade,
  title text not null,
  description text not null default '',
  price integer not null check (price > 0),
  active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists orders (
  id integer generated always as identity primary key,
  merchant_id integer not null references merchants(id) on delete cascade,
  reference text not null unique,
  stripe_session_id text,
  subtotal integer not null,
  discount integer not null default 0,
  total integer not null,
  platform_fee integer not null default 0,
  currency text not null default 'EUR',
  status text not null default 'pending',
  purchaser_name text,
  purchaser_email text,
  payload jsonb not null,
  promo_code text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create table if not exists gift_cards (
  id integer generated always as identity primary key,
  merchant_id integer not null references merchants(id) on delete cascade,
  order_id integer references orders(id),
  product_id integer references products(id),
  code text not null unique,
  title text,
  initial_amount integer not null,
  balance integer not null check (balance >= 0),
  currency text not null default 'EUR',
  design text not null default 'rose',
  recipient_name text,
  recipient_email text,
  purchaser_name text,
  purchaser_email text,
  message text,
  deliver_at timestamptz,
  delivered_at timestamptz,
  expires_at timestamptz,
  reminder_sent boolean not null default false,
  complimentary boolean not null default false,
  status text not null default 'active',
  created_at timestamptz not null default now()
);

create table if not exists transactions (
  id integer generated always as identity primary key,
  gift_card_id integer not null references gift_cards(id) on delete cascade,
  type text not null,
  amount integer not null,
  balance_after integer not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists promo_codes (
  id integer generated always as identity primary key,
  merchant_id integer not null references merchants(id) on delete cascade,
  code text not null,
  percent_off integer not null default 0,
  amount_off integer not null default 0,
  max_uses integer not null default 0,
  uses integer not null default 0,
  expires_at timestamptz,
  active boolean not null default true,
  unique (merchant_id, code)
);

create table if not exists emails (
  id integer generated always as identity primary key,
  merchant_id integer references merchants(id) on delete cascade,
  gift_card_id integer references gift_cards(id) on delete set null,
  to_addr text not null,
  subject text not null,
  html text not null,
  status text not null default 'en attente',
  error text,
  created_at timestamptz not null default now()
);

create index if not exists gift_cards_merchant_idx on gift_cards(merchant_id);
create index if not exists gift_cards_order_idx on gift_cards(order_id);
create index if not exists gift_cards_deliver_idx on gift_cards(deliver_at) where delivered_at is null;
create index if not exists orders_merchant_idx on orders(merchant_id);
create index if not exists transactions_card_idx on transactions(gift_card_id);
create index if not exists emails_merchant_idx on emails(merchant_id);

alter table merchants enable row level security;
alter table products enable row level security;
alter table orders enable row level security;
alter table gift_cards enable row level security;
alter table transactions enable row level security;
alter table promo_codes enable row level security;
alter table emails enable row level security;

-- Boutique de démonstration visible sur /s/demo (connexion impossible : mot de passe désactivé).
insert into merchants (email, password_hash, name, slug, tagline, amounts, website, terms, contact_email)
values ('demo@offrio.local', 'desactive', 'La Suite Écarlate', 'demo', 'Love room avec jacuzzi et sauna privatifs',
        '100,150,200,300', 'https://example.com', 'Bon valable 12 mois, sur réservation, non remboursable.', 'contact@example.com')
on conflict (slug) do nothing;

insert into products (merchant_id, title, description, price, position)
select m.id, p.title, p.description, p.price, p.position
from merchants m,
  (values ('Nuit romantique avec jacuzzi', 'Arrivée 18 h, départ 11 h, bouteille de champagne', 18900, 0),
          ('Nuit + petit-déjeuner gourmand', 'Petit-déjeuner servi en chambre', 21900, 1),
          ('Pause détente 3 h en journée', 'Jacuzzi et sauna privatifs', 9900, 2)) as p(title, description, price, position)
where m.slug = 'demo' and not exists (select 1 from products where merchant_id = m.id);
