// Usage: npm run seed   (wipes the database and loads demo data)
import { openDb, DEFAULT_DB_FILE } from '../src/db.js';
import { seed, DEMO_ACCOUNTS } from '../src/seed.js';

const file = process.env.DB_FILE || DEFAULT_DB_FILE;
const db = openDb(file);
seed(db);

const count = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n; // t is a fixed table name below
console.log(`Seeded ${file}`);
console.log(`  users: ${count('users')}, faqs: ${count('faqs')}, tickets: ${count('tickets')}, replies: ${count('replies')}`);
console.log('\nDemo logins:');
for (const a of DEMO_ACCOUNTS) console.log(`  ${a.role.padEnd(8)} ${a.email.padEnd(24)} ${a.password}`);
db.close();
