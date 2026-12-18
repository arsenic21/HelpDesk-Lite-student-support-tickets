import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { setup, loginAs, validTicket, AGENT1, AGENT2, SARA, OMAR } from './helpers.js';

/** Create a fresh Open ticket as Omar and return its id. */
async function newTicket(app) {
  const omar = await loginAs(app, ...OMAR);
  const res = await omar.post('/api/tickets').send(validTicket());
  assert.equal(res.status, 201);
  return { id: res.body.id, omar };
}

describe('J3: review / update (agents only)', () => {
  test('full agent workflow: assign → reply → In Progress → Resolved → Closed', async () => {
    const { app, db } = setup();
    const { id, omar } = await newTicket(app);
    const agent = await loginAs(app, ...AGENT1);
    const agentId = db.prepare('SELECT id FROM users WHERE email = ?').get(AGENT1[0]).id;
    const before = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);

    let res = await agent.patch(`/api/tickets/${id}`).send({ assignee_id: agentId });
    assert.equal(res.status, 200);
    assert.equal(res.body.ticket.assignee_id, agentId);

    res = await agent.post(`/api/tickets/${id}/replies`).send({ body: 'We are looking into this now.' });
    assert.equal(res.status, 201);
    assert.equal(res.body.replies.at(-1).author_role, 'agent');

    for (const status of ['In Progress', 'Resolved', 'Closed']) {
      res = await agent.patch(`/api/tickets/${id}`).send({ status });
      assert.equal(res.status, 200, `move to ${status}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.ticket.status, status);
    }

    const after = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
    assert.equal(after.status, 'Closed');
    assert.ok(after.updated_at > before.updated_at, 'updated_at moved forward');
    const history = db.prepare('SELECT from_status, to_status, changed_by FROM ticket_history WHERE ticket_id = ? ORDER BY id').all(id);
    assert.deepEqual(history.map((h) => h.to_status), ['Open', 'In Progress', 'Resolved', 'Closed']);
    assert.ok(history.slice(1).every((h) => h.changed_by === agentId));

    // The student sees the same updated status and the agent reply.
    const view = await omar.get(`/api/tickets/${id}`);
    assert.equal(view.body.ticket.status, 'Closed');
    assert.ok(view.body.replies.some((r) => r.body === 'We are looking into this now.'));
  });

  test('students cannot PATCH tickets, even their own (403), and the ticket is unchanged', async () => {
    const { app, db } = setup();
    const { id, omar } = await newTicket(app);
    const res = await omar.patch(`/api/tickets/${id}`).send({ status: 'In Progress', role: 'agent' });
    assert.equal(res.status, 403);
    assert.equal(db.prepare('SELECT status FROM tickets WHERE id = ?').get(id).status, 'Open');
  });

  test('skipping a status step is rejected with 422', async () => {
    const { app } = setup();
    const { id } = await newTicket(app);
    const agent = await loginAs(app, ...AGENT1);
    for (const status of ['Resolved', 'Closed']) {
      const res = await agent.patch(`/api/tickets/${id}`).send({ status });
      assert.equal(res.status, 422);
      assert.match(res.body.error, /one step at a time/);
    }
  });

  test('moving backwards is rejected with 422', async () => {
    const { app } = setup();
    const agent = await loginAs(app, ...AGENT1);
    const resolved = (await agent.get('/api/tickets?status=Resolved')).body.tickets[0];
    const res = await agent.patch(`/api/tickets/${resolved.id}`).send({ status: 'Open' });
    assert.equal(res.status, 422);
  });

  test('closing without an agent reply is rejected with 422', async () => {
    const { app } = setup();
    const { id, omar } = await newTicket(app);
    const agent = await loginAs(app, ...AGENT1);
    // A student reply does not count.
    assert.equal((await omar.post(`/api/tickets/${id}/replies`).send({ body: 'Any update?' })).status, 201);
    assert.equal((await agent.patch(`/api/tickets/${id}`).send({ status: 'In Progress' })).status, 200);
    assert.equal((await agent.patch(`/api/tickets/${id}`).send({ status: 'Resolved' })).status, 200);
    const res = await agent.patch(`/api/tickets/${id}`).send({ status: 'Closed' });
    assert.equal(res.status, 422);
    assert.match(res.body.error, /agent has replied/);
  });

  test('starting work on an unassigned ticket assigns it to that agent', async () => {
    const { app, db } = setup();
    const { id } = await newTicket(app);
    const agent = await loginAs(app, ...AGENT2);
    const res = await agent.patch(`/api/tickets/${id}`).send({ status: 'In Progress' });
    assert.equal(res.status, 200);
    assert.equal(res.body.ticket.assignee_id, db.prepare('SELECT id FROM users WHERE email = ?').get(AGENT2[0]).id);
  });

  test('assignee must be an agent (422) and well-formed (400)', async () => {
    const { app, db } = setup();
    const { id } = await newTicket(app);
    const agent = await loginAs(app, ...AGENT1);
    const studentId = db.prepare('SELECT id FROM users WHERE email = ?').get(SARA[0]).id;
    assert.equal((await agent.patch(`/api/tickets/${id}`).send({ assignee_id: studentId })).status, 422);
    assert.equal((await agent.patch(`/api/tickets/${id}`).send({ assignee_id: 'me' })).status, 400);
    assert.equal((await agent.patch(`/api/tickets/${id}`).send({ status: 'Done' })).status, 400);
    assert.equal((await agent.patch(`/api/tickets/${id}`).send({})).status, 400);
    assert.equal((await agent.patch(`/api/tickets/${id}`).send({ assignee_id: null })).status, 200);
  });

  test('closed tickets cannot be changed or replied to (422)', async () => {
    const { app } = setup();
    const agent = await loginAs(app, ...AGENT1);
    const closed = (await agent.get('/api/tickets?status=Closed')).body.tickets[0];
    assert.equal((await agent.patch(`/api/tickets/${closed.id}`).send({ assignee_id: null })).status, 422);
    assert.equal((await agent.post(`/api/tickets/${closed.id}/replies`).send({ body: 'Hello' })).status, 422);
  });

  test("students may reply to their own ticket but not to someone else's (403); empty reply 400", async () => {
    const { app } = setup();
    const { id, omar } = await newTicket(app);
    const sara = await loginAs(app, ...SARA);
    assert.equal((await sara.post(`/api/tickets/${id}/replies`).send({ body: 'Me too!' })).status, 403);
    assert.equal((await omar.post(`/api/tickets/${id}/replies`).send({ body: '   ' })).status, 400);
    assert.equal((await omar.post(`/api/tickets/${id}/replies`).send({ body: 'Extra detail: room 3.' })).status, 201);
  });

  test('GET /api/agents is agent-only', async () => {
    const { app } = setup();
    const agent = await loginAs(app, ...AGENT1);
    const res = await agent.get('/api/agents');
    assert.equal(res.status, 200);
    assert.equal(res.body.agents.length, 2);
    const sara = await loginAs(app, ...SARA);
    assert.equal((await sara.get('/api/agents')).status, 403);
  });
});
