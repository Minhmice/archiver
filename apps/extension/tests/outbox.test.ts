import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_ITEM_BYTES, MAX_TOTAL_BYTES, retryAll, saveRequest, type OutboxStore } from '../utils/outbox';
import type { ExtensionConfig, QueueItem, Send } from '../utils/types';

const config: ExtensionConfig = { serverUrl: 'https://vault.example', token: 'tok', projectId: 'p1', projectName: 'Summer', mode: 'normal' };

function memoryStore(): OutboxStore & { rows: Map<string, QueueItem> } {
  const rows = new Map<string, QueueItem>();
  return {
    rows,
    all: async () => [...rows.values()],
    add: async item => { if (rows.has(item.id)) throw new Error('duplicate'); rows.set(item.id, structuredClone(item)); },
    put: async item => { rows.set(item.id, structuredClone(item)); },
    remove: async id => { rows.delete(id); },
  };
}

function server(plan: (call: number) => number | Error) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const send: Send = async (url, init = {}) => {
    calls.push({ url, headers: init.headers as Record<string, string> });
    const outcome = plan(calls.length);
    if (outcome instanceof Error) throw outcome;
    return new Response(JSON.stringify(outcome === 200 ? {} : { error: `status ${outcome}` }), { status: outcome });
  };
  return { calls, send };
}

test('every save after a success is sent again and names its project', async () => {
  const store = memoryStore();
  const { calls, send } = server(() => 200);
  const first = await saveRequest(store, { type: 'queue-save', sourceUrl: 'https://i.example/a.jpg' }, config, send);
  const second = await saveRequest(store, { type: 'queue-save', sourceUrl: 'https://i.example/b.jpg' }, config, send);
  assert.deepEqual([first.ok && first.status, second.ok && second.status], ['sent', 'sent']);
  assert.equal(first.ok && first.projectName, 'Summer');
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.headers['X-Vault-Request'] === '1' && call.url.endsWith('/api/projects/p1/urls')));
  assert.equal(store.rows.size, 0);
});

test('an unreachable server keeps the save in the outbox as queued with its reason', async () => {
  const store = memoryStore();
  const { send } = server(() => new TypeError('Failed to fetch'));
  const outcome = await saveRequest(store, { type: 'queue-save', sourceUrl: 'https://i.example/a.jpg', pageUrl: 'https://www.pinterest.com/pin/1/' }, config, send);
  assert.ok(outcome.ok && outcome.status === 'queued');
  assert.match(outcome.ok ? outcome.error ?? '' : '', /Could not reach the server/);
  const [row] = [...store.rows.values()];
  assert.equal(row.projectId, 'p1');
  assert.equal(row.attempts, 1);
  assert.equal(row.pageUrl, 'https://www.pinterest.com/pin/1/');
  assert.match(row.lastError ?? '', /Failed to fetch/);
});

test('retry delivers queued saves, removes them, and reports what still fails', async () => {
  const store = memoryStore();
  await saveRequest(store, { type: 'queue-save', sourceUrl: 'https://i.example/a.jpg' }, config, server(() => 503).send);
  await saveRequest(store, { type: 'queue-save', sourceUrl: 'https://i.example/b.jpg' }, config, server(() => 503).send);
  assert.equal(store.rows.size, 2);
  assert.equal(await retryAll(store, config, server(call => (call === 1 ? 200 : 409)).send), 1);
  assert.equal(store.rows.size, 1);
  assert.equal([...store.rows.values()][0].attempts, 2);
  assert.equal(await retryAll(store, config, server(() => 200).send), 0);
  assert.equal(store.rows.size, 0);
});

test('missing settings refuse the save instead of queueing it for a guessed project', async () => {
  const store = memoryStore();
  const { calls, send } = server(() => 200);
  for (const patch of [{ serverUrl: '' }, { token: '' }, { projectId: '' }]) {
    const outcome = await saveRequest(store, { type: 'queue-save', sourceUrl: 'https://i.example/a.jpg' }, { ...config, ...patch }, send);
    assert.equal(outcome.ok, false);
  }
  assert.equal(store.rows.size, 0);
  assert.equal(calls.length, 0);
});

test('queued saves are retried against the project they were saved for, not the current one', async () => {
  const store = memoryStore();
  await saveRequest(store, { type: 'queue-save', sourceUrl: 'https://i.example/a.jpg' }, config, server(() => 503).send);
  const { calls, send } = server(() => 200);
  await retryAll(store, { ...config, projectId: 'p2', projectName: 'Other' }, send);
  assert.ok(calls[0].url.endsWith('/api/projects/p1/urls'));
});

test('a retry without credentials stays queued and says why', async () => {
  const store = memoryStore();
  await saveRequest(store, { type: 'queue-save', sourceUrl: 'https://i.example/a.jpg' }, config, server(() => 503).send);
  const { calls, send } = server(() => 200);
  assert.equal(await retryAll(store, { ...config, token: '' }, send), 1);
  assert.equal(calls.length, 0);
  assert.match([...store.rows.values()][0].lastError ?? '', /pairing token/);
});

test('size limits reject without touching the outbox', async () => {
  const store = memoryStore();
  const { calls, send } = server(() => 200);
  const sized = (size: number) => ({ size }) as Blob;
  const tooBig = await saveRequest(store, { type: 'queue-save', sourceUrl: 'https://i.example/a.jpg', blob: sized(MAX_ITEM_BYTES + 1) }, config, send);
  assert.deepEqual(tooBig, { ok: false, error: 'Image exceeds the 25 MiB limit.' });
  const filler = (id: string): QueueItem => ({ id, projectId: 'p1', sourceUrl: null, pageUrl: null, filename: id, mode: 'normal', blob: sized(MAX_ITEM_BYTES), createdAt: 1, attempts: 0, lastError: null });
  for (let index = 0; index < MAX_TOTAL_BYTES / MAX_ITEM_BYTES; index += 1) store.rows.set(`f${index}`, filler(`f${index}`));
  const full = await saveRequest(store, { type: 'queue-save', sourceUrl: 'https://i.example/a.jpg', blob: sized(1) }, config, send);
  assert.equal(full.ok, false);
  assert.match(full.ok ? '' : full.error, /queue is full/);
  assert.equal(calls.length, 0);
});
