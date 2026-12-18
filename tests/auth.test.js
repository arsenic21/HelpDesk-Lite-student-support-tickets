import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { setup, request, loginAs, SARA } from './helpers.js';

describe('Authentication and sessions', () => {
  test('students can register; password is stored as a bcrypt hash, never in plain text', async () => {
    const { app, db } = setup();
    const res = await request(app).post('/api/auth/register')
      .send({ name: 'Nour Samir', email: 'Nour@Example.edu', password: 'secret123' });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.role, 'student');
    assert.equal(res.body.user.password_hash, undefined, 'hash must never be returned');

    const row = db.prepare('SELECT * FROM users WHERE email = ?').get('nour@example.edu');
    assert.ok(row, 'email stored lower-case');
    assert.match(row.password_hash, /^\$2[aby]\$\d{2}\$/, 'bcrypt hash format');
    assert.notEqual(row.password_hash, 'secret123');
  });

  test('a role sent by the browser is ignored: registering always creates a student', async () => {
    const { app, db } = setup();
    const res = await request(app).post('/api/auth/register')
      .send({ name: 'Sneaky User', email: 'sneaky@example.edu', password: 'secret123', role: 'agent' });
    assert.equal(res.status, 201);
    assert.equal(db.prepare('SELECT role FROM users WHERE email = ?').get('sneaky@example.edu').role, 'student');
  });

  test('registration validation: 400 for bad fields, 409 for a duplicate email', async () => {
    const { app } = setup();
    const bad = await request(app).post('/api/auth/register').send({ name: 'A', email: 'nope', password: '123' });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.details.name && bad.body.details.email && bad.body.details.password);

    const dup = await request(app).post('/api/auth/register')
      .send({ name: 'Sara Again', email: 'student1@helpdesk.test', password: 'secret123' });
    assert.equal(dup.status, 409);
  });

  test('login sets an HttpOnly, SameSite session cookie', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/auth/login').send({ email: SARA[0], password: SARA[1] });
    assert.equal(res.status, 200);
    const cookie = res.headers['set-cookie'].find((c) => c.startsWith('helpdesk.sid='));
    assert.ok(cookie, 'session cookie set');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
  });

  test('wrong password gives 401 with a generic message', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/auth/login').send({ email: SARA[0], password: 'wrong-password' });
    assert.equal(res.status, 401);
    assert.equal(res.body.error, 'Incorrect email or password.');
  });

  test('GET /api/auth/me reflects the session; logout ends it', async () => {
    const { app } = setup();
    const agent = await loginAs(app, ...SARA);
    const me = await agent.get('/api/auth/me');
    assert.equal(me.body.user.email, SARA[0]);
    assert.equal(me.body.user.role, 'student');

    assert.equal((await agent.post('/api/auth/logout').send({})).status, 204);
    assert.equal((await agent.get('/api/auth/me')).body.user, null);
    assert.equal((await agent.get('/api/tickets')).status, 401);
  });

  test('state-changing requests must be JSON (CSRF defence): form posts get 415', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/auth/login').type('form').send('email=a@b.c&password=x');
    assert.equal(res.status, 415);
  });
});
