import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { setup, request, loginAs, AGENT1, SARA, OMAR } from './helpers.js';

describe('J1: browse / discover', () => {
  test('GET /api/faqs?q=password&category=IT returns 200 JSON with matching FAQs only', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/faqs').query({ q: 'password', category: 'IT' });
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /application\/json/);
    assert.ok(res.body.faqs.length >= 1);
    for (const f of res.body.faqs) {
      assert.equal(f.category, 'IT');
      assert.match(`${f.question} ${f.answer}`.toLowerCase(), /password/);
    }
  });

  test('FAQ category filter and invalid category', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/faqs?category=Registration');
    assert.equal(res.status, 200);
    assert.ok(res.body.faqs.length >= 2);
    assert.ok(res.body.faqs.every((f) => f.category === 'Registration'));
    assert.equal((await request(app).get('/api/faqs?category=Sports')).status, 400);
  });

  test('ticket list requires login (401)', async () => {
    const { app } = setup();
    assert.equal((await request(app).get('/api/tickets')).status, 401);
  });

  test('a student sees only their own tickets', async () => {
    const { app, db } = setup();
    const sara = await loginAs(app, ...SARA);
    const res = await sara.get('/api/tickets');
    assert.equal(res.status, 200);
    const saraId = db.prepare('SELECT id FROM users WHERE email = ?').get(SARA[0]).id;
    assert.equal(res.body.tickets.length, 3);
    assert.ok(res.body.tickets.every((t) => t.student_id === saraId));
  });

  test('an agent sees the full queue', async () => {
    const { app, db } = setup();
    const agent = await loginAs(app, ...AGENT1);
    const res = await agent.get('/api/tickets');
    assert.equal(res.status, 200);
    assert.equal(res.body.tickets.length, db.prepare('SELECT COUNT(*) AS n FROM tickets').get().n);
  });

  test('GET /api/tickets?status=open&category=IT filters (status is case-insensitive)', async () => {
    const { app } = setup();
    const agent = await loginAs(app, ...AGENT1);
    const res = await agent.get('/api/tickets?status=open&category=IT');
    assert.equal(res.status, 200);
    assert.ok(res.body.tickets.length >= 1);
    assert.ok(res.body.tickets.every((t) => t.status === 'Open' && t.category === 'IT'));

    const inProg = await agent.get('/api/tickets?status=in_progress');
    assert.ok(inProg.body.tickets.every((t) => t.status === 'In Progress'));
    assert.equal((await agent.get('/api/tickets?status=banana')).status, 400);
  });

  test('keyword search on tickets', async () => {
    const { app } = setup();
    const agent = await loginAs(app, ...AGENT1);
    const res = await agent.get('/api/tickets?q=projector');
    assert.equal(res.status, 200);
    assert.equal(res.body.tickets.length, 1);
    assert.match(res.body.tickets[0].title, /Projector/);
  });

  test('GET /api/tickets/:id returns status, history and replies', async () => {
    const { app } = setup();
    const sara = await loginAs(app, ...SARA);
    const list = await sara.get('/api/tickets?status=Closed');
    const id = list.body.tickets[0].id;
    const res = await sara.get(`/api/tickets/${id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.ticket.status, 'Closed');
    assert.deepEqual(res.body.history.map((h) => h.to_status), ['Open', 'In Progress', 'Resolved', 'Closed']);
    assert.ok(res.body.replies.length >= 1);
  });

  test("a student requesting someone else's ticket gets 403; unknown id 404; bad id 400", async () => {
    const { app } = setup();
    const agent = await loginAs(app, ...AGENT1);
    const omarTicket = (await agent.get('/api/tickets?q=Wi-Fi')).body.tickets[0];

    const sara = await loginAs(app, ...SARA);
    assert.equal((await sara.get(`/api/tickets/${omarTicket.id}`)).status, 403);
    assert.equal((await sara.get('/api/tickets/9999')).status, 404);
    assert.equal((await sara.get('/api/tickets/abc')).status, 400);

    const omar = await loginAs(app, ...OMAR);
    assert.equal((await omar.get(`/api/tickets/${omarTicket.id}`)).status, 200);
  });
});
