import request from 'supertest';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seed } from '../src/seed.js';

process.env.NODE_ENV = 'test';

/** Fresh in-memory database with demo data, and an app around it. */
export function setup() {
  const db = openDb(':memory:');
  seed(db, { rounds: 4 }); // low bcrypt cost keeps tests fast
  const app = createApp({ db, sessionSecret: 'test-secret' });
  return { db, app };
}

/** A supertest agent (keeps cookies) that is logged in as the given demo user. */
export async function loginAs(app, email, password) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

export const AGENT1 = ['agent1@helpdesk.test', 'Agent123!'];
export const AGENT2 = ['agent2@helpdesk.test', 'Agent123!'];
export const SARA = ['student1@helpdesk.test', 'Student123!'];   // has 2 unfinished tickets in the seed
export const OMAR = ['student2@helpdesk.test', 'Student123!'];

export const validTicket = (overrides = {}) => ({
  title: 'Library printer is jammed',
  category: 'Facilities',
  priority: 'Low',
  description: 'The printer on the ground floor of the library shows a paper jam error.',
  ...overrides,
});

export { request };
