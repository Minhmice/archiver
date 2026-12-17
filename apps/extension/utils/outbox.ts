import type { ExtensionConfig, QueueItem, SaveOutcome, SaveRequest, Send } from './types';
import { errorMessage, sendItem } from './vault';

export const MAX_ITEM_BYTES = 25 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 100 * 1024 * 1024;

export interface OutboxStore {
  all(): Promise<QueueItem[]>;
  add(item: QueueItem): Promise<void>;
  put(item: QueueItem): Promise<void>;
  remove(id: string): Promise<void>;
}

export async function enqueueItem(store: OutboxStore, item: QueueItem): Promise<void> {
  const size = item.blob?.size ?? 0;
  if (size > MAX_ITEM_BYTES) throw new Error('Image exceeds the 25 MiB limit.');
  const total = (await store.all()).reduce((sum, row) => sum + (row.blob?.size ?? 0), 0);
  if (total + size > MAX_TOTAL_BYTES) throw new Error('Save queue is full (100 MiB). Retry or remove pending saves first.');
  await store.add(item);
}

export async function deliverItem(store: OutboxStore, item: QueueItem, config: ExtensionConfig, send: Send): Promise<string | null> {
  try {
    if (!config.serverUrl || !config.token) throw new Error('Open Archiver and save your server URL and pairing token.');
    await sendItem(item, config.serverUrl, config.token, send);
  } catch (error) {
    item.attempts += 1;
    item.lastError = errorMessage(error);
    await store.put(item);
    return item.lastError;
  }
  await store.remove(item.id);
  return null;
}

export async function saveRequest(store: OutboxStore, request: SaveRequest, config: ExtensionConfig, send: Send): Promise<SaveOutcome> {
  if (!config.serverUrl || !config.token || !config.projectId) {
    return { ok: false, error: 'Open Archiver, enter your server and pairing token, and choose a project first.' };
  }
  const item: QueueItem = {
    id: crypto.randomUUID(), projectId: config.projectId, sourceUrl: request.sourceUrl ?? null,
    pageUrl: request.pageUrl ?? null, filename: request.filename ?? null, mode: config.mode,
    blob: request.blob ?? null, createdAt: Date.now(), attempts: 0, lastError: null,
  };
  try { await enqueueItem(store, item); } catch (error) { return { ok: false, error: errorMessage(error) }; }
  const error = await deliverItem(store, item, config, send);
  return { ok: true, id: item.id, status: error ? 'queued' : 'sent', error, projectName: config.projectName };
}

export async function retryAll(store: OutboxStore, config: ExtensionConfig, send: Send): Promise<number> {
  let failed = 0;
  for (const item of await store.all()) if (await deliverItem(store, item, config, send)) failed += 1;
  return failed;
}
