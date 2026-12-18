import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { setup, loginAs, validTicket, request, AGENT1, SARA, OMAR } from './helpers.js';

/** Omar submits a fresh Open ticket; returns its id and Omar's logged-in agent. */
async function newTicket(app) {
  const omar = await loginAs(app, ...OMAR);
  const res = await omar.post('/api/tickets').send(validTicket());
  assert.equal(res.status, 201);
  return { id: res.body.id, omar };
}

const rowCount = (db, table, id) =>
  db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${table === 'tickets' ? 'id' : 'ticket_id'} = ?`).get(id).n;

describe('Delete: a student withdraws their own Open ticket', () => {
  test('owner withdraws an Open ticket: 204, and the ticket, its replies and history are gone from the database', async () => {
    const { app, db } = setup();
    const { id, omar } = await newTicket(app);
    const reply = await omar.post(`/api/tickets/${id}/replies`).send({ body: 'Never mind, it works now.' });
    assert.equal(reply.status, 201);
    assert.equal(rowCount(db, 'tickets', id), 1);
    assert.equal(rowCount(db, 'replies', id), 1);
    assert.equal(rowCount(db, 'ticket_history', id), 1);

    const res = await omar.delete(`/api/tickets/${id}`).send({});
    assert.equal(res.status, 204);
    assert.deepEqual(res.body, {}, 'no body on 204');

    // Check the stored data, not just the status code.
    assert.equal(rowCount(db, 'tickets', id), 0);
    assert.equal(rowCount(db, 'replies', id), 0, 'replies removed by ON DELETE CASCADE');
    assert.equal(rowCount(db, 'ticket_history', id), 0, 'history removed by ON DELETE CASCADE');

    // And the interface data agrees.
    assert.equal((await omar.get(`/api/tickets/${id}`)).status, 404);
    const list = await omar.get('/api/tickets');
    assert.ok(!list.body.tickets.some((t) => t.id === id));
  });

  test('business rule: a ticket that is no longer Open cannot be withdrawn (422) and is kept', async () => {
    const { app, db } = setup();
    const { id, omar } = await newTicket(app);
    const agent = await loginAs(app, ...AGENT1);
    assert.equal((await agent.patch(`/api/tickets/${id}`).send({ status: 'In Progress' })).status, 200);

    const res = await omar.delete(`/api/tickets/${id}`).send({});
    assert.equal(res.status, 422);
    assert.match(res.body.error, /Only Open tickets/);
    assert.equal(db.prepare('SELECT status FROM tickets WHERE id = ?').get(id).status, 'In Progress');
    assert.equal(rowCount(db, 'ticket_history', id), 2, 'history untouched');
  });

  test('only the owner may withdraw: other student 403, agent 403, anonymous 401; ticket unchanged', async () => {
    const { app, db } = setup();
    const { id } = await newTicket(app);
    const sara = await loginAs(app, ...SARA);
    const agent = await loginAs(app, ...AGENT1);

    assert.equal((await sara.delete(`/api/tickets/${id}`).send({})).status, 403);
    assert.equal((await agent.delete(`/api/tickets/${id}`).send({})).status, 403);
    assert.equal((await request(app).delete(`/api/tickets/${id}`).send({})).status, 401);
    assert.equal(rowCount(db, 'tickets', id), 1);
  });

  test('bad id 400, unknown id 404, non-JSON request 415 (CSRF defence)', async () => {
    const { app, db } = setup();
    const { id, omar } = await newTicket(app);
    assert.equal((await omar.delete('/api/tickets/abc').send({})).status, 400);
    assert.equal((await omar.delete('/api/tickets/99999').send({})).status, 404);
    assert.equal((await omar.delete(`/api/tickets/${id}`)).status, 415, 'DELETE without a JSON body is refused');
    assert.equal(rowCount(db, 'tickets', id), 1);
  });

  test('withdrawing a ticket frees a slot under the 5 open-ticket limit', async () => {
    const { app } = setup();
    const sara = await loginAs(app, ...SARA); // 2 unfinished tickets in the seed
    const ids = [];
    for (let i = 0; i < 3; i++) {
      const res = await sara.post('/api/tickets').send(validTicket({ title: `Extra ticket ${i + 1}` }));
      assert.equal(res.status, 201);
      ids.push(res.body.id);
    }
    assert.equal((await sara.post('/api/tickets').send(validTicket())).status, 422, '6th unfinished ticket rejected');

    assert.equal((await sara.delete(`/api/tickets/${ids[0]}`).send({})).status, 204);
    assert.equal((await sara.post('/api/tickets').send(validTicket())).status, 201, 'slot freed by the withdrawal');
  });
});
