// Lancement en local : `npm run dev`. En production, Vercel utilise api/index.js.
const { app, tick, PORT, BASE_URL } = require('./app');
const svc = require('./services');

setInterval(() => tick().catch((err) => console.error('tâche planifiée', err.message)), 60_000);
app.listen(PORT, () => console.log(`Offrio sur ${BASE_URL} · paiements ${svc.paymentsLive() ? 'Stripe' : 'DÉMO'} · emails ${process.env.SMTP_URL ? 'SMTP' : 'DÉMO'}`));
