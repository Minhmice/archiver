import type { IngestMode } from "./api";

export interface PendingUpload {
  id: string;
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

export async function listUploads(): Promise<PendingUpload[]> {
  return (await transact("readonly", store => store.getAll())).sort((a, b) => a.createdAt - b.createdAt);
}

export async function enqueueUpload(upload: PendingUpload): Promise<void> {
  if (upload.file.size > MAX_FILE) throw new Error("File exceeds 25 MiB limit");
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("uploads", "readwrite");
    const store = transaction.objectStore("uploads");
    const read = store.getAll();
    read.onsuccess = () => {
      const total = (read.result as PendingUpload[]).reduce((sum, entry) => sum + entry.file.size, 0);
      if (total + upload.file.size > MAX_TOTAL) { transaction.abort(); reject(new Error("Upload outbox exceeds 100 MiB limit")); return; }
      store.add(upload);
    };
    read.onerror = () => { transaction.abort(); reject(read.error); };
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onabort = () => { db.close(); };
    transaction.onerror = () => { db.close(); reject(transaction.error || new Error("Upload outbox transaction failed")); };
  });
}

export async function updateUpload(upload: PendingUpload): Promise<void> {
  await transact("readwrite", store => store.put(upload));
}
export async function removeUpload(id: string): Promise<void> {
  await transact("readwrite", store => store.delete(id));
}
