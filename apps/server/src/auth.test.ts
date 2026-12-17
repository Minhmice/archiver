import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, createDatabase } from './app.js';
import { checkPassword, encodePassword, personInput, recoverAdminPassword } from './auth.js';

const leadInput = { name: 'Lead', email: 'lead@vault.test', password: 'first-passphrase' };

function harness() {
  const dir = mkdtempSync(join(tmpdir(), 'auth-'));
  const db = createDatabase(join(dir, 'vault.sqlite'));
  const app = createApp(db, { mediaRoot: join(dir, 'media'), cacheRemote: false });
  const post = (path: string, data: unknown, headers: Record<string, string> = {}) => app.request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Vault-Request': '1', ...headers },
    body: JSON.stringify(data),
  });
  const get = (path: string, headers: Record<string, string> = {}) => app.request(`http://localhost${path}`, { headers });
  const users = () => (db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  return { dir, db, app, post, get, users, close: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('accepts password with eight characters', () => {
  assert.equal(personInput.parse({ name: 'Minh', email: 'minh@example.test', password: 'abcd1234' }).password, 'abcd1234');
});

test('anonymous localhost request is never provisioned as admin', async () => {
  const h = harness();
  try {
    const me = await h.get('/api/me');
    assert.equal(me.status, 200);
    const body = await me.json() as { actor: unknown; needsBootstrap: boolean };
    assert.equal(body.actor, null);
    assert.equal(body.needsBootstrap, true);
    assert.equal(me.headers.get('set-cookie'), null);
    assert.equal(h.users(), 0);
    assert.equal((await h.get('/api/projects')).status, 401);
    const login = await h.post('/api/auth/login', { email: 'admin@example.test', password: 'any-password-123' });
    assert.equal(login.status, 401);
    assert.equal(login.headers.get('set-cookie'), null);
    assert.equal(h.users(), 0);
  } finally { h.close(); }
});

test('bootstrap and ordinary login still provision and authenticate the first lead', async () => {
  const h = harness();
  try {
    const boot = await h.post('/api/auth/bootstrap', leadInput);
    assert.equal(boot.status, 200);
    assert.equal((await h.post('/api/auth/bootstrap', { ...leadInput, email: 'other@vault.test' })).status, 409);
    const login = await h.post('/api/auth/login', { email: leadInput.email.toUpperCase(), password: leadInput.password });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const me = await (await h.get('/api/me', { Cookie: cookie })).json() as { actor: { role: string } | null };
    assert.equal(me.actor?.role, 'lead');
    assert.equal((await h.post('/api/auth/login', { email: leadInput.email, password: 'wrong-passphrase' })).status, 401);
  } finally { h.close(); }
});

test('local recovery rotates the lead password and revokes sessions and extension tokens without touching data', async () => {
  const h = harness();
  try {
    const boot = await h.post('/api/auth/bootstrap', leadInput);
    const oldCookie = boot.headers.get('set-cookie')!.split(';')[0];
    const project = (await (await h.post('/api/projects', { name: 'Campaign' }, { Cookie: oldCookie })).json() as { project: { id: string } }).project;
    const pairing = await (await h.post('/api/extension/pairing-token', {}, { Cookie: oldCookie })).json() as { token: string };
    assert.equal((await h.get('/api/projects', { Authorization: `Bearer ${pairing.token}` })).status, 200);
    const invite = await (await h.post(`/api/projects/${project.id}/invites`, { email: 'designer@vault.test', role: 'designer' }, { Cookie: oldCookie })).json() as { token: string };
    assert.equal((await h.post('/api/invites/accept', { token: invite.token, name: 'Designer', password: 'designer-passphrase' })).status, 200);

    assert.throws(() => recoverAdminPassword(h.db.sqlite, { email: 'missing@vault.test', passwordHash: 'x:y' }), /Không tìm thấy/);
    assert.throws(() => recoverAdminPassword(h.db.sqlite, { email: 'designer@vault.test', passwordHash: 'x:y' }), /lead/);
    assert.equal((await h.get('/api/projects', { Cookie: oldCookie })).status, 200);

    const result = recoverAdminPassword(h.db.sqlite, { email: ' LEAD@vault.test ', passwordHash: await encodePassword('second-passphrase') });
    assert.equal(result.sessions, 1);
    assert.equal(result.tokens, 1);

    assert.equal((await h.get('/api/projects', { Cookie: oldCookie })).status, 401);
    assert.equal((await h.get('/api/projects', { Authorization: `Bearer ${pairing.token}` })).status, 401);
    assert.equal((await h.post('/api/auth/login', { email: leadInput.email, password: leadInput.password })).status, 401);
    const relogin = await h.post('/api/auth/login', { email: leadInput.email, password: 'second-passphrase' });
    assert.equal(relogin.status, 200);
    const projects = await (await h.get('/api/projects', { Cookie: relogin.headers.get('set-cookie')!.split(';')[0] })).json() as { projects: Array<{ id: string }> };
    assert.deepEqual(projects.projects.map(item => item.id), [project.id]);
    assert.equal(h.users(), 2);
    const designer = h.db.sqlite.prepare('SELECT password_hash FROM users WHERE email=?').get('designer@vault.test') as { password_hash: string };
    assert.equal(await checkPassword('designer-passphrase', designer.password_hash), true);
  } finally { h.close(); }
});

test('recovery CLI reads the new password from the environment and never creates a database', () => {
  const h = harness();
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const script = join(root, 'ops', 'recover-admin.ts');
  const run = (databasePath: string, password?: string) => spawnSync(process.execPath, ['--import', 'tsx', script, databasePath, leadInput.email], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ARCHIVER_NEW_PASSWORD: password ?? '' },
  });
  try {
    h.db.sqlite.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES(?,?,?,?,?,?)').run('lead-1', leadInput.email, 'Lead', 'salt:hash', 'lead', new Date().toISOString());
    h.db.sqlite.prepare('INSERT INTO sessions(id,user_id,expires_at,created_at) VALUES(?,?,?,?)').run('session-1', 'lead-1', '2999-01-01T00:00:00.000Z', new Date().toISOString());
    const dbPath = join(h.dir, 'vault.sqlite');
    h.db.sqlite.pragma('wal_checkpoint(TRUNCATE)');
    assert.notEqual(run(dbPath, 'short').status, 0);
    const missing = run(join(h.dir, 'missing.sqlite'), 'third-passphrase');
    assert.notEqual(missing.status, 0);
    const ok = run(dbPath, 'third-passphrase');
    assert.equal(ok.status, 0, ok.stderr);
    const row = h.db.sqlite.prepare('SELECT password_hash FROM users WHERE id=?').get('lead-1') as { password_hash: string };
    assert.notEqual(row.password_hash, 'salt:hash');
    assert.equal((h.db.sqlite.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n, 0);
  } finally { h.close(); }
});
