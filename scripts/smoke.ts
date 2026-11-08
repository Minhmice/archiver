import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createApp, createDatabase } from '../apps/server/src/app.js';

interface Item { id: string; assetId: string; status: string; revision: number; deletedAt: string | null; sourceUrl: string | null }
interface Board { items: Item[]; project: { revision: number } }
interface ResponseBody { board?: Board; project?: { id: string }; token?: string; checkpoints?: Array<{ id: string }>; error?: string }

async function main() {
  const directory = await mkdtemp(join(tmpdir(), 'archiver-smoke-'));
  const databasePath = join(directory, 'archiver.sqlite');
  const mediaRoot = join(directory, 'media');
  let database = createDatabase(databasePath);
  let app = createApp(database, { mediaRoot, cacheRemote: true, allowBootstrap: true });
  async function call(method: string, path: string, body?: unknown, cookie = '') {
    const response = await app.request(`http://localhost${path}`, {
      method,
      headers: { 'X-Vault-Request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return response;
  }
  async function json(method: string, path: string, body?: unknown, cookie = '') {
    const response = await call(method, path, body, cookie);
    const result = await response.json() as ResponseBody & Board;
    assert.equal(response.ok, true, `${method} ${path}: ${response.status} ${JSON.stringify(result)}`);
    return result;
  }
  try {
    const bootstrap = await call('POST', '/api/auth/bootstrap', { name: 'Smoke Lead', email: 'smoke@example.invalid', password: 'smoke-password-123' });
    assert.equal(bootstrap.status, 200);
    const leadCookie = bootstrap.headers.get('set-cookie')!.split(';')[0];
    const project = (await json('POST', '/api/projects', { name: 'Smoke project' }, leadCookie)).project!;
    const png = await sharp({ create: { width: 32, height: 24, channels: 4, background: '#1478dc' } }).png().toBuffer();
    async function upload(cookie: string, commandId: string) {
      const form = new FormData();
      form.set('file', new File([png], 'smoke.png', { type: 'image/png' }));
      form.set('mode', 'normal');
      form.set('commandId', commandId);
      const response = await app.request(`http://localhost/api/projects/${project.id}/uploads`, { method: 'POST', headers: { 'X-Vault-Request': '1', Cookie: cookie }, body: form });
      const result = await response.json() as ResponseBody;
      assert.equal(response.status, 200, JSON.stringify(result));
      assert.ok(result.board);
      return result.board;
    }
    const first = await upload(leadCookie, 'upload-1');
    assert.equal(first.items[0].status, 'media_ready');
    assert.equal((await upload(leadCookie, 'upload-1')).items[0].id, first.items[0].id);
    database.close();
    database = createDatabase(databasePath);
    app = createApp(database, { mediaRoot, cacheRemote: true, allowBootstrap: true });
    const reloaded = await json('GET', `/api/projects/${project.id}/board`, undefined, leadCookie);
    assert.equal(reloaded.items[0].id, first.items[0].id);
    const share = await json('POST', `/api/projects/${project.id}/shares`, {}, leadCookie);
    const joined = await call('POST', '/api/share/join', { token: share.token, name: 'Smoke client' });
    assert.equal(joined.status, 200);
    const clientCookie = joined.headers.get('set-cookie')!.split(';')[0];
    const clientBoard = await upload(clientCookie, 'client-upload-1');
    const clientItem = clientBoard.items.find(item => item.id !== first.items[0].id)!;
    assert.ok(clientItem);
    for (const [type, payload] of [
      ['move', { items: [{ id: clientItem.id, x: 1, y: 1, revision: clientItem.revision }] }],
      ['update', { id: clientItem.id, name: 'forbidden', revision: clientItem.revision }],
      ['request-delete', { ids: [clientItem.id] }],
    ] as const) {
      const response = await call('POST', `/api/projects/${project.id}/commands`, { commandId: `client-${type}`, type, payload }, clientCookie);
      assert.equal(response.status, 403);
    }
    const sourceResult = await json('POST', `/api/projects/${project.id}/urls`, { url: 'http://127.0.0.1:9/blocked.png', mode: 'normal', commandId: 'source-only-1' }, leadCookie);
    const source = sourceResult.board!.items.find(item => item.sourceUrl === 'http://127.0.0.1:9/blocked.png')!;
    assert.equal(source.status, 'source_only');
    const deadline = Date.now() + 3000;
    let sourceBoard = await json('GET', `/api/projects/${project.id}/board`, undefined, leadCookie);
    while (!sourceBoard.items.some(item => item.assetId === source.assetId && item.status === 'failed') && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
      sourceBoard = await json('GET', `/api/projects/${project.id}/board`, undefined, leadCookie);
    }
    assert.equal(sourceBoard.items.find(item => item.assetId === source.assetId)?.status, 'failed');
    async function command(type: string, payload: object) {
      return (await json('POST', `/api/projects/${project.id}/commands`, { commandId: crypto.randomUUID(), type, payload }, leadCookie)).board!;
    }
    await command('checkpoint', { name: 'before-trash' });
    assert.equal((await json('GET', `/api/projects/${project.id}/checkpoints`, undefined, leadCookie)).checkpoints!.length, 1);
    await command('request-delete', { ids: [clientItem.id] });
    assert.ok((await command('approve-delete', { ids: [clientItem.id] })).items.find(item => item.id === clientItem.id)?.deletedAt);
    assert.equal((await command('restore', { ids: [clientItem.id] })).items.find(item => item.id === clientItem.id)?.deletedAt, null);
    console.log('smoke passed: upload/reload/duplicate/client/source-only/trash/restore/checkpoint');
  } finally {
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
}
void main();
