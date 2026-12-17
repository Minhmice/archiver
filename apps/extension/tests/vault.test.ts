import assert from 'node:assert/strict';
import test from 'node:test';
import type { QueueItem, Send } from '../utils/types';
import { endpoint, fetchProjects, sanitizeRequest, sendItem, webUrl } from '../utils/vault';

const item = (patch: Partial<QueueItem> = {}): QueueItem => ({
  id: 'cmd-1', projectId: 'p 1', sourceUrl: 'https://img.example/a.png', pageUrl: null, filename: null,
  mode: 'normal', blob: null, createdAt: 1, attempts: 0, lastError: null, ...patch,
});

function recorder(status = 200, body: unknown = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const send: Send = async (url, init = {}) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, send };
}

test('url save is a mutation carrying X-Vault-Request and bearer token', async () => {
  const { calls, send } = recorder();
  await sendItem(item(), 'https://vault.example/', 'tok', send);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://vault.example/api/projects/p%201/urls');
  assert.equal(calls[0].init.method, 'POST');
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers['X-Vault-Request'], '1');
  assert.equal(headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { url: 'https://img.example/a.png', mode: 'normal', commandId: 'cmd-1' });
});

test('upload save carries X-Vault-Request and leaves content type to FormData', async () => {
  const { calls, send } = recorder();
  await sendItem(item({ blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), filename: 'a.png' }), 'https://vault.example', 'tok', send);
  assert.equal(calls[0].url, 'https://vault.example/api/projects/p%201/uploads');
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers['X-Vault-Request'], '1');
  assert.equal('Content-Type' in headers, false);
  const form = calls[0].init.body as FormData;
  assert.equal(form.get('commandId'), 'cmd-1');
  assert.equal(form.get('mode'), 'normal');
  assert.equal((form.get('file') as File).name, 'a.png');
});

test('server error text and 401 surface as readable errors', async () => {
  await assert.rejects(sendItem(item(), 'https://vault.example', 'tok', recorder(409, { error: 'Campaign đã lưu trữ, chỉ có thể xem.' }).send), /lưu trữ/);
  await assert.rejects(sendItem(item(), 'https://vault.example', 'tok', recorder(401, {}).send), /Pairing token was rejected/);
  await assert.rejects(sendItem(item(), 'https://vault.example', 'tok', async () => { throw new TypeError('Failed to fetch'); }), /Could not reach the server: Failed to fetch/);
});

test('item without project or payload is rejected before any request', async () => {
  const { calls, send } = recorder();
  await assert.rejects(sendItem(item({ projectId: '' }), 'https://vault.example', 'tok', send), /no project/);
  await assert.rejects(sendItem(item({ sourceUrl: null }), 'https://vault.example', 'tok', send), /no image or source URL/);
  assert.equal(calls.length, 0);
});

test('project listing is a GET and drops malformed rows', async () => {
  const { calls, send } = recorder(200, { projects: [{ id: 'a', name: 'A', status: 'archived', role: 'lead', revision: 3 }, { id: 4 }, null, { id: 'b', name: 'B' }] });
  const projects = await fetchProjects('https://vault.example', 'tok', send);
  assert.equal(calls[0].url, 'https://vault.example/api/projects');
  assert.equal(calls[0].init.method, undefined);
  assert.deepEqual(projects.map(project => [project.id, project.status]), [['a', 'archived'], ['b', 'active']]);
});

test('only plain http(s) urls cross the message boundary', () => {
  assert.equal(webUrl('javascript:alert(1)'), null);
  assert.equal(webUrl('data:image/png;base64,AAAA'), null);
  assert.equal(webUrl('https://user:pw@example.com/a.png'), null);
  assert.equal(webUrl('/a.png', 'https://example.com/x/'), 'https://example.com/a.png');
  assert.throws(() => sanitizeRequest({ sourceUrl: 'blob:https://example.com/1' }), /http\(s\)/);
  assert.deepEqual(sanitizeRequest({ sourceUrl: 'https://i.example/a.jpg', pageUrl: 'ftp://nope' }), { type: 'queue-save', sourceUrl: 'https://i.example/a.jpg' });
  assert.equal(endpoint('https://a.example///', '/projects'), 'https://a.example/api/projects');
});
