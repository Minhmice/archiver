import { defineBackground } from 'wxt/utils/define-background';
import { MAX_ITEM_BYTES, retryAll, saveRequest, type OutboxStore } from '../utils/outbox';
import { readConfig } from '../utils/settings';
import type { AckOutcome, QueueItem, QueueOutcome, QueueSummary, RetryOutcome, SaveOutcome, SaveRequest, Send } from '../utils/types';
import { errorMessage, fileName, sanitizeRequest, webUrl } from '../utils/vault';

const DB_NAME = 'design-vault-outbox';
const STORE = 'items';
const RETRY_ALARM = 'design-vault-retry';
const IMAGE_FETCH_TIMEOUT_MS = 15_000;
const SERVER_TIMEOUT_MS = 45_000;

function openDb(): Promise<IDBDatabase> {
  const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
  const request = indexedDB.open(DB_NAME, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error('Could not open the save queue.'));
  return promise;
}

async function transaction<T>(mode: IDBTransactionMode, run: (rows: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  const tx = db.transaction(STORE, mode);
  const request = run(tx.objectStore(STORE));
  tx.oncomplete = () => { db.close(); resolve(request.result); };
  tx.onabort = () => { db.close(); reject(tx.error ?? request.error ?? new Error('Save queue transaction aborted.')); };
  return promise;
}

const store: OutboxStore = {
  all: async () => (await transaction('readonly', rows => rows.getAll() as IDBRequest<QueueItem[]>)).sort((a, b) => a.createdAt - b.createdAt),
  add: async item => { await transaction('readwrite', rows => rows.add(item)); },
  put: async item => { await transaction('readwrite', rows => rows.put(item)); },
  remove: async id => { await transaction('readwrite', rows => rows.delete(id)); },
};

const send: Send = async (url, init) => {
  const { origin } = new URL(url);
  if (!await browser.permissions.contains({ origins: [`${origin}/*`] })) throw new Error(`Archiver has no access to ${origin}. Open Archiver and choose Allow access.`);
  return fetch(url, { ...init, signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) });
};

function queueSummary(item: QueueItem): QueueSummary {
  return { id: item.id, sourceUrl: item.sourceUrl, filename: item.filename, mode: item.mode, createdAt: item.createdAt, attempts: item.attempts, lastError: item.lastError };
}

async function syncBadge(failure?: string): Promise<void> {
  try {
    const pending = (await store.all()).length;
    await browser.action.setBadgeText({ text: failure ? '!' : pending ? String(pending) : '' });
    await browser.action.setBadgeBackgroundColor({ color: '#0052ff' });
    await browser.action.setTitle({ title: failure ? `Archiver: not saved. ${failure}` : pending ? `Archiver: ${pending} pending` : 'Archiver' });
  } catch { /* The badge is a hint; the popup lists the real queue. */ }
}

let retrying: Promise<number> | null = null;

function retry(): Promise<number> {
  retrying ??= (async () => retryAll(store, readConfig((await browser.storage.local.get('config')).config), send))().finally(() => { retrying = null; });
  return retrying;
}

async function perform(request: SaveRequest): Promise<SaveOutcome> {
  let outcome: SaveOutcome;
  try { outcome = await saveRequest(store, request, readConfig((await browser.storage.local.get('config')).config), send); }
  catch (error) { outcome = { ok: false, error: errorMessage(error) }; }
  await syncBadge(outcome.ok ? undefined : outcome.error);
  return outcome;
}

async function saveImage(request: SaveRequest & { sourceUrl: string }): Promise<SaveOutcome> {
  let blob: Blob | undefined;
  let filename: string | undefined;
  try {
    const response = await fetch(request.sourceUrl, { credentials: 'omit', signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS) });
    if (response.ok) {
      const candidate = await response.blob();
      if (candidate.type.startsWith('image/') && candidate.size <= MAX_ITEM_BYTES) {
        blob = candidate;
        filename = fileName(request.sourceUrl);
      }
    }
  } catch { /* Keep the source URL when the host denies the image fetch. */ }
  return perform({ ...request, ...(filename ? { filename } : {}), ...(blob ? { blob } : {}) });
}

async function respond(message: unknown, senderUrl?: string): Promise<unknown> {
  const data = (message && typeof message === 'object' ? message : {}) as { type?: unknown; request?: unknown; id?: unknown };
  try {
    if (data.type === 'queue-save') {
      const request = sanitizeRequest(data.request);
      const pageUrl = webUrl(senderUrl) ?? request.pageUrl;
      return await perform({ ...request, ...(pageUrl ? { pageUrl } : {}) });
    }
    if (data.type === 'get-queue') {
      await syncBadge();
      return { ok: true, items: (await store.all()).map(queueSummary) } satisfies QueueOutcome;
    }
    if (data.type === 'retry-queue') {
      const failed = await retry();
      await syncBadge();
      return { ok: true, failed } satisfies RetryOutcome;
    }
    if (data.type === 'remove-queue' && typeof data.id === 'string') {
      await store.remove(data.id);
      await syncBadge();
      return { ok: true } satisfies AckOutcome;
    }
  } catch (error) { return { ok: false, error: errorMessage(error) }; }
  return undefined;
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    void browser.contextMenus.removeAll().then(() => {
      browser.contextMenus.create({ id: 'vault-save-link', title: 'Save link to Archiver', contexts: ['link'] });
      browser.contextMenus.create({ id: 'vault-save-image', title: 'Save image to Archiver', contexts: ['image'] });
    });
    browser.alarms.create(RETRY_ALARM, { periodInMinutes: 1 });
  });
  browser.runtime.onStartup.addListener(() => {
    browser.alarms.create(RETRY_ALARM, { periodInMinutes: 1 });
    void retry().then(() => syncBadge());
  });
  browser.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === RETRY_ALARM) void retry().then(() => syncBadge());
  });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    const isImage = info.menuItemId === 'vault-save-image';
    const sourceUrl = webUrl(isImage ? info.srcUrl : info.menuItemId === 'vault-save-link' ? info.linkUrl : undefined);
    if (!sourceUrl) return;
    const pageUrl = webUrl(info.pageUrl ?? tab?.url);
    const request: SaveRequest & { sourceUrl: string } = { type: 'queue-save', sourceUrl, ...(pageUrl ? { pageUrl } : {}) };
    void (isImage ? saveImage(request) : perform(request));
  });
  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    const type = (message as { type?: unknown } | null)?.type;
    if (type !== 'queue-save' && type !== 'get-queue' && type !== 'retry-queue' && type !== 'remove-queue') return undefined;
    void respond(message, sender.tab?.url).then(sendResponse);
    return true;
  });
});
