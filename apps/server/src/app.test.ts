import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, createDatabase } from './app.js';

type Body = { project: { id: string }; token: string; board: { items: Array<{ id: string; hearts: number }> } };
test('shared clients may add and react but cannot move/delete; retry is idempotent', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-http-'));
  const db = createDatabase(join(dir, 'vault.sqlite'));
  const app = createApp(db, { mediaRoot: join(dir, 'media'), cacheRemote: false });
  const post = (path: string, data: unknown, cookie = '') => app.request(`http://localhost${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vault-Request': '1', Cookie: cookie }, body: JSON.stringify(data) });
  try {
    const bootstrap = await post('/api/auth/bootstrap', { name: 'Lead', email: 'lead@test.dev', password: 'correct-horse-battery' });
    assert.equal(bootstrap.status, 200);
    const cookie = bootstrap.headers.get('set-cookie')!.split(';')[0];
    const created = await post('/api/projects', { name: 'Campaign' }, cookie);
    assert.equal(created.status, 200);
    const createdBody = await created.json() as Body;
    const projectId = createdBody.project.id;
    const shared = await post(`/api/projects/${projectId}/shares`, {}, cookie);
    assert.equal(shared.status, 200);
    const sharedBody = await shared.json() as Body;
    const joined = await post('/api/share/join', { token: sharedBody.token, name: 'Client' });
    assert.equal(joined.status, 200);
    const guestCookie = joined.headers.get('set-cookie')!.split(';')[0];
    const request = { url: 'https://example.com/ref', mode: 'normal', commandId: 'save-1' };
    const saved = await post(`/api/projects/${projectId}/urls`, request, guestCookie);
    assert.equal(saved.status, 200);
    const savedBody = await saved.json() as Body;
    assert.equal(savedBody.board.items.length, 1);
    const itemId = savedBody.board.items[0].id;
    const duplicate = await post(`/api/projects/${projectId}/urls`, request, guestCookie);
    const duplicateBody = await duplicate.json() as Body;
    assert.equal(duplicateBody.board.items.length, 1);
    assert.equal((await post(`/api/projects/${projectId}/commands`, { commandId: 'move-1', type: 'move', payload: { items: [{ id: itemId, x: 1, y: 1, revision: 0 }] } }, guestCookie)).status, 403);
    assert.equal((await post(`/api/projects/${projectId}/commands`, { commandId: 'delete-1', type: 'request-delete', payload: { ids: [itemId] } }, guestCookie)).status, 403);
    const reaction = { commandId: 'heart-1', type: 'react', payload: { id: itemId, kind: 'heart' } };
    const first = await post(`/api/projects/${projectId}/commands`, reaction, guestCookie);
    const second = await post(`/api/projects/${projectId}/commands`, reaction, guestCookie);
    const firstBody = await first.json() as Body;
    const secondBody = await second.json() as Body;
    assert.equal(firstBody.board.items[0].hearts, 1);
    assert.equal(secondBody.board.items[0].hearts, 1);
    await post(`/api/projects/${projectId}/shares/revoke`, {}, cookie);
    assert.equal((await app.request(`http://localhost/api/projects/${projectId}/board`, { headers: { Cookie: guestCookie } })).status, 401);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
