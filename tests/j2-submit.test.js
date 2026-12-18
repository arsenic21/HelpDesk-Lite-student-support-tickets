import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, request, loginAs, validTicket, AGENT1, OMAR } from './helpers.js';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seed } from '../src/seed.js';
import { LIMITS } from '../src/constants.js';

describe('J2: create / submit a ticket', () => {
  test('valid ticket: 201 with id, saved as Open with timestamps, appears in the list', async () => {
    const { app, db } = setup();
    const omar = await loginAs(app, ...OMAR);
    const res = await omar.post('/api/tickets').send(validTicket());
    assert.equal(res.status, 201);
    assert.equal(typeof res.body.id, 'number');
    assert.equal(res.headers.location, `/api/tickets/${res.body.id}`);

    const row = db.prepare('SELECT * FROM tickets WHERE id = ?').get(res.body.id);
    assert.equal(row.status, 'Open');
    assert.equal(row.title, 'Library printer is jammed');
    assert.ok(!Number.isNaN(Date.parse(row.created_at)));
    assert.equal(row.assignee_id, null);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ticket_history WHERE ticket_id = ?').get(res.body.id).n, 1);

    const list = await omar.get('/api/tickets');
    assert.ok(list.body.tickets.some((t) => t.id === res.body.id));
  });

  test('missing fields → 400 with an error for each field', async () => {
    const { app } = setup();
    const omar = await loginAs(app, ...OMAR);
    const res = await omar.post('/api/tickets').send({});
    assert.equal(res.status, 400);
    assert.deepEqual(Object.keys(res.body.details).sort(), ['category', 'description', 'priority', 'title']);
    assert.equal(res.body.stack, undefined);
  });

  test('empty title, short title and overlong text → 400', async () => {
    const { app } = setup();
    const omar = await loginAs(app, ...OMAR);
    for (const bad of [
      { title: '   ' },
      { title: 'abcd' },                                        // 4 < TITLE_MIN
      { title: 'x'.repeat(LIMITS.TITLE_MAX + 1) },
      { description: 'too short' },                              // 9 < DESCRIPTION_MIN
      { description: 'y'.repeat(LIMITS.DESCRIPTION_MAX + 1) },
      { title: 12345 },
    ]) {
      const res = await omar.post('/api/tickets').send(validTicket(bad));
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(bad).slice(0, 60)}`);
      assert.ok(res.body.error);
    }
  });

  test('length boundaries are accepted exactly at the limits', async () => {
    const { app } = setup();
    const omar = await loginAs(app, ...OMAR);
    const res = await omar.post('/api/tickets').send(validTicket({
      title: 'x'.repeat(LIMITS.TITLE_MIN), description: 'y'.repeat(LIMITS.DESCRIPTION_MAX),
    }));
    assert.equal(res.status, 201);
  });

  test('category and priority must come from the allowed lists → 400', async () => {
    const { app } = setup();
    const omar = await loginAs(app, ...OMAR);
    const badCat = await omar.post('/api/tickets').send(validTicket({ category: 'Sports' }));
    assert.equal(badCat.status, 400);
    assert.ok(badCat.body.details.category);
    const badPri = await omar.post('/api/tickets').send(validTicket({ priority: 'Urgent' }));
    assert.equal(badPri.status, 400);
    assert.ok(badPri.body.details.priority);
  });

  test('open-ticket limit: a 6th unfinished ticket is rejected with 422', async () => {
    const { app, db } = setup();
    const omar = await loginAs(app, ...OMAR);
    const omarId = db.prepare('SELECT id FROM users WHERE email = ?').get(OMAR[0]).id;
    const countOpen = () => db.prepare("SELECT COUNT(*) AS n FROM tickets WHERE student_id = ? AND status NOT IN ('Resolved','Closed')").get(omarId).n;

    // Omar starts with 1 open ticket (plus 1 Resolved, which does not count).
    while (countOpen() < LIMITS.MAX_OPEN_TICKETS) {
      const r = await omar.post('/api/tickets').send(validTicket({ title: `Problem number ${countOpen() + 1}` }));
      assert.equal(r.status, 201);
    }
    assert.equal(countOpen(), 5);
    const sixth = await omar.post('/api/tickets').send(validTicket({ title: 'Sixth open ticket' }));
    assert.equal(sixth.status, 422);
    assert.match(sixth.body.error, /limit/i);
    assert.equal(countOpen(), 5);
  });

  test('agents cannot submit tickets (403) and anonymous users get 401', async () => {
    const { app } = setup();
    const agent = await loginAs(app, ...AGENT1);
    assert.equal((await agent.post('/api/tickets').send(validTicket())).status, 403);
    assert.equal((await request(app).post('/api/tickets').send(validTicket())).status, 401);
  });

  test('malformed JSON gives a controlled 400, no stack trace', async () => {
    const { app } = setup();
    const omar = await loginAs(app, ...OMAR);
    const res = await omar.post('/api/tickets').set('Content-Type', 'application/json').send('{"title": ');
    assert.equal(res.status, 400);
    assert.deepEqual(Object.keys(res.body), ['error']);
    assert.doesNotMatch(JSON.stringify(res.body), /at \w+ \(|node_modules/);
  });

  test('a submitted ticket survives a server restart (SQLite file persistence)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helpdesk-'));
    const file = path.join(dir, 'test.db');

    // "Server 1"
    let db = openDb(file);
    seed(db, { rounds: 4 });
    let app = createApp({ db, sessionSecret: 's' });
    const omar = await loginAs(app, ...OMAR);
    const created = await omar.post('/api/tickets').send(validTicket({ title: 'Persistence check ticket' }));
    assert.equal(created.status, 201);
    db.close();

    // "Server 2": a brand new process-level connection to the same file
    db = openDb(file);
    app = createApp({ db, sessionSecret: 's' });
    const omar2 = await loginAs(app, ...OMAR);
    const res = await omar2.get(`/api/tickets/${created.body.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.ticket.title, 'Persistence check ticket');
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
