import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, createDatabase } from './app.js';
import { personInput, DEV_ADMIN_EMAIL, DEV_ADMIN_PASSWORD, SESSION_MAX_AGE_SECONDS } from './auth.js';

test('accepts password with eight characters', () => {
  assert.equal(personInput.parse({ name: 'Minh', email: 'minh@example.test', password: 'minh2908' }).password, 'minh2908');
});

test('dev admin account trantueminh35@gmail.com logs in seamlessly with 10-year cookie', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'auth-dev-'));
  const db = createDatabase(join(dir, 'vault.sqlite'));
  const app = createApp(db, { autoDevLogin: true, cacheRemote: false });

  try {
    // 1. Auto dev login on GET /api/me from localhost
    const meRes = await app.request('http://localhost/api/me', {
      headers: { 'X-Vault-Request': '1' },
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json() as { actor: { email?: string; role: string } };
    assert.equal(meBody.actor?.role, 'lead');
    const cookieHeader = meRes.headers.get('set-cookie');
    assert.ok(cookieHeader);
    assert.ok(cookieHeader.includes(`Max-Age=${SESSION_MAX_AGE_SECONDS}`));

    // 2. Direct login with DEV_ADMIN_EMAIL and DEV_ADMIN_PASSWORD
    const loginRes = await app.request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Vault-Request': '1' },
      body: JSON.stringify({ email: DEV_ADMIN_EMAIL, password: DEV_ADMIN_PASSWORD }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json() as { actor: { role: string; name: string } };
    assert.equal(loginBody.actor.role, 'lead');
    assert.equal(loginBody.actor.name, 'Tran Tue Minh');
    const loginCookie = loginRes.headers.get('set-cookie');
    assert.ok(loginCookie);
    assert.ok(loginCookie.includes(`Max-Age=${SESSION_MAX_AGE_SECONDS}`));

    // 3. Authenticated request using the cookie
    const cookie = loginCookie.split(';')[0];
    const projectsRes = await app.request('http://localhost/api/projects', {
      headers: { Cookie: cookie, 'X-Vault-Request': '1' },
    });
    assert.equal(projectsRes.status, 200);
    const projectsBody = await projectsRes.json() as { projects: Array<{ name: string; role: string }> };
    assert.ok(projectsBody.projects.length >= 1);
    assert.equal(projectsBody.projects[0].role, 'lead');
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
