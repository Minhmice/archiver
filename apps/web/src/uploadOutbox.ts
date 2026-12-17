import type { IngestMode } from "./api";

export interface PendingUpload {
  id: string;
  actorId: string;
  projectId: string;
  file: Blob;
  name: string;
  type: string;
  mode: IngestMode;
  x: number;
  y: number;
  commandId: string;
  error: string;
  createdAt: number;
}

const MAX_FILE = 25 * 1024 * 1024;
const MAX_TOTAL = 100 * 1024 * 1024;
const DB_NAME = "archiver-upload-outbox";

const uploadTasks = new Map<string, Promise<boolean>>();
const waitingUploads: Array<() => void> = [];
let activeUploads = 0;

export function scheduleUpload(id: string, work: () => Promise<boolean>): Promise<boolean> {
  const existing = uploadTasks.get(id);
  if (existing) return existing;
  const { promise, resolve, reject } = Promise.withResolvers<boolean>();
  uploadTasks.set(id, promise);
  waitingUploads.push(() => {
    activeUploads++;
    void Promise.resolve().then(work).then(
      result => { activeUploads--; uploadTasks.delete(id); while (activeUploads < 2 && waitingUploads.length) waitingUploads.shift()!(); resolve(result); },
      error => { activeUploads--; uploadTasks.delete(id); while (activeUploads < 2 && waitingUploads.length) waitingUploads.shift()!(); reject(error); },
    );
  });
  while (activeUploads < 2 && waitingUploads.length) waitingUploads.shift()!();
  return promise;
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("uploads", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("uploads", mode);
    const request = action(transaction.objectStore("uploads"));
    let result: T;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => { db.close(); resolve(result); };
    transaction.onabort = () => { db.close(); reject(transaction.error || new Error("Upload outbox transaction aborted")); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error("Upload outbox transaction failed")); };
  });
}

export async function listUploads(actorId: string, projectId?: string): Promise<PendingUpload[]> {
  return (await transact("readonly", store => store.getAll()))
    .filter(entry => entry.actorId === actorId && (projectId === undefined || entry.projectId === projectId))
    .sort((a, b) => a.createdAt - b.createdAt);
}

export async function enqueueUpload(upload: PendingUpload): Promise<void> {
  if (upload.file.size > MAX_FILE) throw new Error("File exceeds 25 MiB limit");
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("uploads", "readwrite");
    const store = transaction.objectStore("uploads");
    const read = store.getAll();
    read.onsuccess = () => {
      const total = (read.result as PendingUpload[]).reduce((sum, entry) => sum + (entry.actorId === upload.actorId ? entry.file.size : 0), 0);
      if (total + upload.file.size > MAX_TOTAL) { transaction.abort(); reject(new Error("Upload outbox exceeds 100 MiB limit")); return; }
      store.add(upload);
    };
    read.onerror = () => { transaction.abort(); reject(read.error); };
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onabort = () => { db.close(); reject(transaction.error || new Error("Upload outbox transaction aborted")); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error("Upload outbox transaction failed")); };
  });
}

export async function updateUpload(upload: PendingUpload): Promise<void> {
  const db = await database();
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const transaction = db.transaction("uploads", "readwrite");
  const store = transaction.objectStore("uploads");
  const read = store.get(upload.id);
  read.onsuccess = () => { if (read.result) store.put(upload); };
  transaction.oncomplete = () => { db.close(); resolve(); };
  transaction.onabort = () => { db.close(); reject(transaction.error || new Error("Upload outbox transaction aborted")); };
  transaction.onerror = () => { db.close(); reject(transaction.error || new Error("Upload outbox transaction failed")); };
  return promise;
}
export async function removeUpload(id: string): Promise<void> {
  await transact("readwrite", store => store.delete(id));
}
