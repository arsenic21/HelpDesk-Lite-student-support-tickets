import { createApp } from './app.js';
import { openDb, DEFAULT_DB_FILE } from './db.js';

const PORT = Number(process.env.PORT) || 3000;
const dbFile = process.env.DB_FILE || DEFAULT_DB_FILE;
const db = openDb(dbFile);

if (!process.env.SESSION_SECRET) {
  console.warn('[helpdesk] SESSION_SECRET not set: using a random secret (everyone is logged out on restart).');
}
const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
if (userCount === 0) {
  console.warn('[helpdesk] Database is empty. Run "npm run seed" to create the demo accounts and data.');
}

const app = createApp({ db, secureCookies: process.env.NODE_ENV === 'production' });
const server = app.listen(PORT, () => {
  console.log(`[helpdesk] HelpDesk Lite running at http://localhost:${PORT}  (database: ${dbFile})`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
