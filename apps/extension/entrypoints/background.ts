import { defineBackground } from 'wxt/utils/define-background';
import type { ExtensionConfig, QueueItem, QueueSummary, SaveRequest } from '../utils/types';

const DB_NAME = 'design-vault-outbox';
const STORE = 'items';
const MAX_ITEM_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
const RETRY_ALARM = 'design-vault-retry';
const DEFAULT_CONFIG: ExtensionConfig = { serverUrl: '', token: '', projectId: '', mode: 'normal' };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open save queue'));
  });
}

async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = run(tx.objectStore(STORE), tx);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Save queue operation failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Save queue transaction aborted'));
    tx.oncomplete = () => db.close();
  });
}

async function queueItems(): Promise<QueueItem[]> {
  return (await transaction('readonly', store => store.getAll())) as QueueItem[];
}

async function addToQueue(item: QueueItem): Promise<void> {
  const items = await queueItems();
  const size = item.blob?.size ?? 0;
  const total = items.reduce((sum, row) => sum + (row.blob?.size ?? 0), 0);
  if (size > MAX_ITEM_BYTES) throw new Error('Image exceeds 25 MiB limit');
  if (total + size > MAX_TOTAL_BYTES) throw new Error('Save queue is full (100 MiB). Retry or remove pending items first.');
  await transaction('readwrite', store => store.add(item));
}

async function updateQueue(item: QueueItem): Promise<void> {
  await transaction('readwrite', store => store.put(item));
}

async function removeQueue(id: string): Promise<void> {
  await transaction('readwrite', store => store.delete(id));
}

async function config(): Promise<ExtensionConfig> {
  const saved = await browser.storage.local.get('config');
  return { ...DEFAULT_CONFIG, ...(saved.config as Partial<ExtensionConfig> | undefined) };
}

function endpoint(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/api/${path.replace(/^\/+/, '')}`;
}

async function saveQueued(item: QueueItem): Promise<void> {
  const settings = await config();
  if (!settings.serverUrl || !settings.token || !settings.projectId) throw new Error('Configure server, pairing token, and project in extension settings');
  const base = settings.serverUrl.trim();
  const headers = { Authorization: `Bearer ${settings.token}` };
  let response: Response;
  if (item.blob) {
    const form = new FormData();
    form.append('file', item.blob, item.filename || 'saved-image');
    form.append('mode', item.mode);
    form.append('commandId', item.id);
    response = await fetch(endpoint(base, `projects/${encodeURIComponent(item.projectId)}/uploads`), { method: 'POST', headers, body: form });
  } else if (item.sourceUrl) {
    response = await fetch(endpoint(base, `projects/${encodeURIComponent(item.projectId)}/urls`), {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: item.sourceUrl, mode: item.mode, commandId: item.id }),
    });
  } else throw new Error('Queue entry has no image or source URL');
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(data?.error || `Save failed (${response.status})`);
  }
  await removeQueue(item.id);
}

async function retryQueue(): Promise<void> {
  for (const item of await queueItems()) {
    try {
      await saveQueued(item);
    } catch (error) {
      item.attempts += 1;
      item.lastError = error instanceof Error ? error.message : String(error);
      await updateQueue(item);
    }
  }
}

function queueSummary(item: QueueItem): QueueSummary {
  return { id: item.id, sourceUrl: item.sourceUrl, filename: item.filename, mode: item.mode, createdAt: item.createdAt, attempts: item.attempts, lastError: item.lastError };
}

async function storeSave(request: SaveRequest, tabUrl?: string): Promise<string> {
  const settings = await config();
  const item: QueueItem = {
    id: crypto.randomUUID(), projectId: settings.projectId, sourceUrl: request.sourceUrl ?? null,
    pageUrl: request.pageUrl ?? tabUrl ?? null, filename: request.filename ?? null, mode: settings.mode,
    blob: request.blob ?? null, createdAt: Date.now(), attempts: 0, lastError: null,
  };
  await addToQueue(item);
  await retryQueue();
  return item.id;
}

async function saveImage(imageUrl: string, pageUrl?: string): Promise<string> {
  let blob: Blob | undefined;
  let filename: string | undefined;
  try {
    const response = await fetch(imageUrl, { credentials: 'omit' });
    if (response.ok) {
      const candidate = await response.blob();
      if (candidate.size <= MAX_ITEM_BYTES) {
        blob = candidate;
        filename = decodeURIComponent(new URL(imageUrl).pathname.split('/').pop() || 'saved-image');
      }
    }
  } catch { /* Keep source URL when host denies image fetch. */ }
  return storeSave({ type: 'queue-save', sourceUrl: imageUrl, pageUrl, filename, ...(blob ? { blob } : {}) });
}

async function requestServerPermission(serverUrl: string): Promise<boolean> {
  const origin = new URL(serverUrl).origin;
  if (await browser.permissions.contains({ origins: [`${origin}/*`] })) return true;
  return browser.permissions.request({ origins: [`${origin}/*`] });
}
export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.create({ id: 'vault-save-link', title: 'Save link to Design Vault', contexts: ['link'] });
    browser.contextMenus.create({ id: 'vault-save-image', title: 'Save image to Design Vault', contexts: ['image'] });
    browser.alarms.create(RETRY_ALARM, { periodInMinutes: 1 });
  });
  browser.runtime.onStartup.addListener(() => {
    browser.alarms.create(RETRY_ALARM, { periodInMinutes: 1 });
    void retryQueue();
  });
  browser.alarms.onAlarm.addListener(alarm => { if (alarm.name === RETRY_ALARM) void retryQueue(); });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    const task = info.menuItemId === 'vault-save-image' && info.srcUrl
      ? saveImage(info.srcUrl, info.pageUrl ?? tab?.url)
      : info.menuItemId === 'vault-save-link' && info.linkUrl
        ? storeSave({ type: 'queue-save', sourceUrl: info.linkUrl, pageUrl: info.pageUrl ?? tab?.url })
        : Promise.resolve('');
    void task.catch(error => console.error('Design Vault save:', error));
  });
  browser.runtime.onMessage.addListener((message: unknown) => {
    const data = message as { type?: string; request?: SaveRequest; serverUrl?: string };
    if (data.type === 'request-server-access' && typeof data.serverUrl === 'string') return requestServerPermission(data.serverUrl);
    if (data.type === 'queue-save' && data.request) return storeSave(data.request).then(id => ({ ok: true, id }));
    if (data.type === 'get-queue') return queueItems().then(items => items.map(queueSummary));
    if (data.type === 'retry-queue') return retryQueue().then(() => ({ ok: true }));
    if (data.type === 'remove-queue' && typeof (message as { id?: unknown }).id === 'string') return removeQueue((message as { id: string }).id).then(() => ({ ok: true }));
    if (data.type === 'list-projects') return listProjects();
    return undefined;
  });
});

async function listProjects(): Promise<{ ok: boolean; projects?: unknown[]; error?: string }> {
  const settings = await config();
  if (!settings.serverUrl || !settings.token) return { ok: false, error: 'Set server URL and pairing token first' };
  try {
    const response = await fetch(endpoint(settings.serverUrl, 'projects'), { headers: { Authorization: `Bearer ${settings.token}` } });
    const body = await response.json() as { projects?: unknown[]; error?: string };
    if (!response.ok) return { ok: false, error: body.error || `Could not load projects (${response.status})` };
    return { ok: true, projects: body.projects ?? [] };
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
}
