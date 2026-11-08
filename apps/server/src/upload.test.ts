import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { createApp, createDatabase } from './app.js';
test('real upload survives reload, idempotent retry reuses placement, and trash restoration retains image', async () => {
 const dir = mkdtempSync(join(tmpdir(), 'vault-image-')); const db = createDatabase(join(dir, 'test.sqlite')); const app = createApp(db, { mediaRoot: join(dir, 'media'), cacheRemote: false });
 const post = (path: string, body: unknown, cookie = '') => app.request(`http://localhost${path}`, { method: 'POST', headers: { 'X-Vault-Request': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) });
 try {
  const boot = await post('/api/auth/bootstrap', { name: 'Lead', email: 'test@studio.dev', password: 'strong-password-for-test' }); assert.equal(boot.status, 200); const cookie = boot.headers.get('set-cookie')!.split(';')[0];
  const created = await post('/api/projects', { name: 'Campaign' }, cookie); const createdBody = await created.json() as { project: { id: string } }; const pid = createdBody.project.id;
  const png = await sharp({ create: { width: 240, height: 400, channels: 4, background: '#ff5500' } }).png().toBuffer();
  async function upload() { const form = new FormData(); form.set('file', new File([png], 'reference.png', { type: 'image/png' })); form.set('mode', 'normal'); form.set('commandId', 'image-retry'); return app.request(`http://localhost/api/projects/${pid}/uploads`, { method: 'POST', headers: { Cookie: cookie, 'X-Vault-Request': '1' }, body: form }); }
  const first = await upload(); assert.equal(first.status, 200); const one = await first.json() as { board: { items: Array<{ id: string; assetId: string; mediaUrl: string; status: string }> } };
  const second = await upload(); assert.equal(second.status, 200); const two = await second.json() as typeof one; assert.equal(two.board.items.length, 1); assert.equal(two.board.items[0].id, one.board.items[0].id); assert.equal(one.board.items[0].status, 'media_ready');
  const media = await app.request(`http://localhost${one.board.items[0].mediaUrl}`, { headers: { Cookie: cookie } }); assert.equal(media.status, 200); assert.ok((await media.arrayBuffer()).byteLength > 0);
  const command = (type: string) => post(`/api/projects/${pid}/commands`, { commandId: crypto.randomUUID(), type, payload: { ids: [one.board.items[0].id] } }, cookie);
  assert.equal((await command('approve-delete')).status, 200); assert.equal((await command('restore')).status, 200);
  const original = await app.request(`http://localhost/api/projects/${pid}/media/${one.board.items[0].assetId}?variant=original`, { headers: { Cookie: cookie } }); assert.equal(original.status, 200); assert.deepEqual(Buffer.from(await original.arrayBuffer()), png);
 } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
