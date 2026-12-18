import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup, request, loginAs, validTicket, AGENT1, OMAR } from './helpers.js';
import { escapeHTML } from '../public/js/dom.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('Security controls', () => {
  test('SQL injection: hostile search text is treated as data, not SQL', async () => {
    const { app, db } = setup();
    const before = db.prepare('SELECT COUNT(*) AS n FROM faqs').get().n;
    for (const q of ["' OR 1=1 --", "x'; DROP TABLE faqs; --", '%', '_']) {
      const res = await request(app).get('/api/faqs').query({ q });
      assert.equal(res.status, 200);
      assert.equal(res.body.faqs.length, 0, `"${q}" must not match everything`);
    }
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM faqs').get().n, before, 'table intact');

    const agent = await loginAs(app, ...AGENT1);
    const res = await agent.get('/api/tickets').query({ q: "' OR '1'='1" });
    assert.equal(res.status, 200);
    assert.equal(res.body.tickets.length, 0);
  });

  test('SQL injection: hostile ticket fields are stored literally', async () => {
    const { app, db } = setup();
    const omar = await loginAs(app, ...OMAR);
    const title = "Robert'); DROP TABLE tickets;--";
    const res = await omar.post('/api/tickets').send(validTicket({ title }));
    assert.equal(res.status, 201);
    assert.equal(db.prepare('SELECT title FROM tickets WHERE id = ?').get(res.body.id).title, title);
  });

  test('no server-side SQL is built by concatenating request values', () => {
    // Every dynamic query in src/ must use "?" placeholders. Look for template
    // literals that interpolate req.* values directly into SQL.
    const dir = path.join(root, 'src');
    const files = fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js'));
    for (const f of files) {
      const code = fs.readFileSync(path.join(dir, f), 'utf8');
      assert.doesNotMatch(code, /\$\{\s*req\./, `${f}: request value interpolated into a string`);
      assert.doesNotMatch(code, /(SELECT|INSERT|UPDATE|DELETE)[^`]*['"]\s*\+\s*req\./i, `${f}: concatenated SQL`);
    }
  });

  test('XSS: script in user input is returned as plain JSON text (client renders it with textContent)', async () => {
    const { app } = setup();
    const omar = await loginAs(app, ...OMAR);
    const payload = '<img src=x onerror=alert(1)><script>alert("xss")</script>';
    const created = await omar.post('/api/tickets').send(validTicket({ title: 'XSS test ticket', description: payload }));
    const res = await omar.get(`/api/tickets/${created.body.id}`);
    assert.match(res.headers['content-type'], /application\/json/);
    assert.equal(res.body.ticket.description, payload);
  });

  test('XSS: escapeHTML helper neutralises HTML special characters', () => {
    assert.equal(escapeHTML('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    assert.equal(escapeHTML(`Tom & Jerry's`), 'Tom &amp; Jerry&#39;s');
    assert.equal(escapeHTML(null), '');
  });

  test('XSS: front-end code never assigns HTML strings to the DOM', () => {
    const dir = path.join(root, 'public', 'js');
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
      const code = fs.readFileSync(path.join(dir, f), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); // ignore comments
      assert.doesNotMatch(code, /\.(innerHTML|outerHTML)\s*\+?=/, `${f} uses innerHTML/outerHTML`);
      assert.doesNotMatch(code, /insertAdjacentHTML|document\.write/, `${f} writes raw HTML`);
    }
  });

  test('security headers: CSP blocks inline script; no X-Powered-By', async () => {
    const { app } = setup();
    const res = await request(app).get('/');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-security-policy'], /script-src 'self'/);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-powered-by'], undefined);
  });

  test('unknown API routes return controlled JSON 404', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'API endpoint not found.' });
  });
});
