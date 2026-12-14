// Connexion Postgres (Supabase). Montants en centimes.
// Sur Vercel, utiliser l'URL du « Transaction pooler » de Supabase (port 6543).
const postgresLib = require('postgres');
const postgres = postgresLib.default || postgresLib;

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL manquante : copiez la chaîne de connexion Supabase dans les variables d’environnement.');

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const sql = postgres(url, {
  prepare: false, // obligatoire avec le pooler en mode transaction de Supabase
  max: process.env.VERCEL ? 1 : 10,
  idle_timeout: 20,
  ssl: local ? false : 'require',
  onnotice: () => {},
});

module.exports = { sql };
