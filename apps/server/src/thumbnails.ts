import { createHash } from 'node:crypto';
import { promises as fs, type Stats } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type Database from 'better-sqlite3';
import sharp from 'sharp';
import { z } from 'zod';
import { HttpError } from './auth.js';
import { maxBytes, sizedThumbnailPath, type ThumbnailSize } from './ingest.js';
import { resourceBudget } from './resources.js';

const requestBytes = 64 * 1024;
const responseBytes = 8 * 1024 * 1024;
const pixelLimit = 40_000_000;
const input = z.object({ assetIds: z.array(z.string().min(1).max(200)).max(32), size: z.union([z.literal(64), z.literal(128), z.literal(320)]).optional() });

type Thumbnail = { id: string; path: string | null; aliased: number };
type Version = { path: string | null; aliased: number };
type Loaded = Version & { bytes: Buffer | null | typeof deferred };
type CacheEntry = { bytes: Buffer; info: Stats; priority: boolean };
type Priority = { high: boolean; promote?: () => void };

// ponytail: cache entries stop at 128 KiB; revisit if thumbnail encodings grow.
const smallThumbnailBytes = 128 * 1024;
const cacheEntryBytes = 384;
const deferred = Symbol('deferred thumbnail');
const cache = new Map<string, CacheEntry>();
let cacheBytes = 0;

// Both queues are process-wide: batches and their individual reads share a net limit.
function priorityLimit(limit: () => number) {
  let active = 0;
  type Job = { start: () => void; cancel: () => void; signal: AbortSignal };
  const waiting: [Job[], Job[]] = [[], []];
  const pump = () => {
    while (active < limit()) {
      const job = waiting[0].shift() ?? waiting[1].shift();
      if (!job) break;
      job.signal.removeEventListener('abort', job.cancel);
      if (job.signal.aborted) { job.cancel(); continue; }
      active++;
      job.start();
    }
  };
  return <T>(work: () => Promise<T>, signal: AbortSignal, priority: boolean | Priority): Promise<T> => {
    signal.throwIfAborted();
    const { promise, resolve, reject } = Promise.withResolvers<T>();
    const preference = typeof priority === 'boolean' ? undefined : priority;
    let queue = waiting[(typeof priority === 'boolean' ? priority : priority.high) ? 0 : 1];
    const promote = () => {
      const index = queue.indexOf(job);
      if (queue === waiting[1] && index !== -1) {
        queue.splice(index, 1);
        queue = waiting[0];
        queue.unshift(job);
        pump();
      }
    };
    const clearPromotion = () => { if (preference?.promote === promote) preference.promote = undefined; };
    const job: Job = {
      signal,
      cancel: () => {
        clearPromotion();
        const index = queue.indexOf(job);
        if (index !== -1) queue.splice(index, 1);
        reject(signal.reason);
      },
      start: () => {
        clearPromotion();
        void Promise.resolve().then(work).then(value => {
          active--; pump(); resolve(value);
        }, error => {
          active--; pump(); reject(error);
        });
      },
    };
    if (preference) preference.promote = promote;
    queue.push(job);
    signal.addEventListener('abort', job.cancel, { once: true });
    pump();
    return promise;
  };
}

const runBatch = priorityLimit(() => resourceBudget().batches);
const runRead = priorityLimit(() => resourceBudget().reads);
const convertThumbnail = priorityLimit(() => 1);
const inFlight = new Map<string, { promise: Promise<Buffer | null | typeof deferred>; controller: AbortController; users: number; priority: Priority }>();

function sameFile(a: Stats, b: Stats) {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}

function removeCached(key: string) {
  const entry = cache.get(key);
  if (entry) { cacheBytes -= entry.bytes.length + cacheEntryBytes + key.length * 2; cache.delete(key); }
}

function trimCache() {
  const budget = resourceBudget().thumbnailBytes;
  while (cacheBytes > budget) {
    let key: string | undefined;
    for (const [candidate, entry] of cache) {
      if (key === undefined) key = candidate;
      if (!entry.priority) { key = candidate; break; }
    }
    if (key === undefined) break;
    removeCached(key);
  }
}

function cached(key: string, priority: boolean) {
  trimCache();
  const entry = cache.get(key);
  if (entry) {
    cache.delete(key);
    entry.priority ||= priority;
    cache.set(key, entry);
  }
  return entry;
}

function cacheThumbnail(key: string, bytes: Buffer, info: Stats, priority: boolean) {
  trimCache();
  const cost = bytes.length + cacheEntryBytes + key.length * 2;
  if (bytes.length > smallThumbnailBytes || cost > resourceBudget().thumbnailBytes) return;
  const webp = bytes.length >= 12 && bytes.readUInt32BE(0) === 0x52494646 && bytes.readUInt32BE(8) === 0x57454250;
  const png = bytes.length >= 8 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a;
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const gif = bytes.length >= 6 && bytes.readUInt32BE(0) === 0x47494638 && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61;
  if (!webp && !png && !jpeg && !gif) return;
  removeCached(key);
  cache.set(key, { bytes, info, priority });
  cacheBytes += cost;
  trimCache();
}

function sharedRead(key: string, signal: AbortSignal, priority: boolean, work: (signal: AbortSignal, priority: Priority) => Promise<Buffer | null | typeof deferred>) {
  signal.throwIfAborted();
  let entry = inFlight.get(key);
  if (!entry) {
    const controller = new AbortController();
    const preference: Priority = { high: priority };
    entry = { controller, priority: preference, promise: work(controller.signal, preference), users: 0 };
    inFlight.set(key, entry);
    const created = entry;
    void entry.promise.then(() => { if (inFlight.get(key) === created) inFlight.delete(key); }, () => { if (inFlight.get(key) === created) inFlight.delete(key); });
  } else if (priority && !entry.priority.high) {
    entry.priority.high = true;
    entry.priority.promote?.();
  }
  const current = entry;
  current.users++;
  const { promise, resolve, reject } = Promise.withResolvers<Buffer | null | typeof deferred>();
  let finished = false;
  const release = () => {
    if (finished) return false;
    finished = true;
    signal.removeEventListener('abort', onAbort);
    current.users--;
    if (!current.users && inFlight.get(key) === current) {
      inFlight.delete(key);
      current.controller.abort();
    }
    return true;
  };
  const onAbort = () => { if (release()) reject(signal.reason); };
  signal.addEventListener('abort', onAbort, { once: true });
  if (signal.aborted) onAbort();
  void current.promise.then(value => { if (release()) resolve(value); }, error => { if (release()) reject(error); });
  return promise;
}

export async function thumbnailRequest(request: Request): Promise<{ assetIds: string[]; size?: ThumbnailSize }> {
  if (Number(request.headers.get('Content-Length') ?? 0) > requestBytes) throw new HttpError(413, 'Yêu cầu thumbnail quá lớn.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'Thiếu nội dung yêu cầu.');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > requestBytes) {
        void reader.cancel().catch(() => { });
        throw new HttpError(413, 'Yêu cầu thumbnail quá lớn.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return input.parse(JSON.parse(Buffer.concat(chunks, length).toString('utf8')));
}

async function readThumbnail(root: string, projectId: string, path: string, aliased: number, hash: string | null, remaining: number, prefetch: boolean, priority: boolean, signal: AbortSignal): Promise<Buffer | null | typeof deferred> {
  const absolute = join(root, path);
  const key = hash && !aliased ? JSON.stringify([resolve(root), projectId, path]) : null;
  const read = async (readSignal: AbortSignal, preference: Priority) => runRead(async () => {
    while (true) {
      let file;
      try {
        readSignal.throwIfAborted();
        if (key && prefetch) {
          const entry = cached(key, preference.high);
          if (entry) {
            try {
              const info = await fs.stat(absolute);
              readSignal.throwIfAborted();
              if (info.isFile() && sameFile(entry.info, info)) {
                entry.priority ||= preference.high;
                trimCache();
                return entry.bytes;
              }
            } catch (error) {
              if (readSignal.aborted) throw error;
            }
            removeCached(key);
          }
        }
        file = await fs.open(absolute, 'r');
        const info = await file.stat();
        readSignal.throwIfAborted();
        if (!info.isFile() || info.size === 0) return null;
        if (aliased && info.size > maxBytes) {
          if (!sameFile(info, await fs.stat(absolute))) continue;
          throw new HttpError(413, 'Lô thumbnail vượt giới hạn byte.');
        }
        if (prefetch && (aliased || info.size > smallThumbnailBytes)) return deferred;
        if (!aliased && info.size > remaining - 8) {
          if (!sameFile(info, await fs.stat(absolute))) continue;
          throw new HttpError(413, 'Lô thumbnail vượt giới hạn byte.');
        }
        if (aliased) {
          const convert = () => sharp(absolute, { limitInputPixels: pixelLimit }).rotate().resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
          const bytes = await convertThumbnail(convert, readSignal, priority);
          readSignal.throwIfAborted();
          if (!sameFile(info, await file.stat()) || !sameFile(info, await fs.stat(absolute))) continue;
          return bytes;
        }
        const bytes = key && info.size <= smallThumbnailBytes ? Buffer.allocUnsafeSlow(info.size) : Buffer.allocUnsafe(info.size);
        let offset = 0;
        while (offset < bytes.length) {
          readSignal.throwIfAborted();
          const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
          if (!bytesRead) return null;
          offset += bytesRead;
        }
        readSignal.throwIfAborted();
        if (!sameFile(info, await file.stat()) || !sameFile(info, await fs.stat(absolute))) continue;
        if (key && prefetch && createHash('sha256').update(bytes).digest('hex') === hash) cacheThumbnail(key, bytes, info, preference.high);
        return bytes;
      } catch (error) {
        if (error instanceof HttpError || readSignal.aborted) throw error;
        return null;
      } finally {
        if (file) await file.close();
      }
    }
  }, readSignal, preference);
  return key && prefetch ? sharedRead(key, signal, priority, read) : read(signal, { high: priority });
}

export async function thumbnailBatch(sql: Database.Database, root: string, projectId: string, assetIds: string[], signal: AbortSignal, size?: ThumbnailSize): Promise<Uint8Array<ArrayBuffer>> {
  return runBatch(async () => {
    signal.throwIfAborted();
    trimCache();
    if (!assetIds.length) return new Uint8Array(new ArrayBuffer(0));
    const placeholders = assetIds.map(() => '?').join(',');
    const rows = size === undefined ? sql.prepare(`
      SELECT a.id, thumbnail.path, EXISTS (
        SELECT 1 FROM asset_variants source
        WHERE source.asset_id = a.id AND source.variant IN ('original', 'display') AND source.path = thumbnail.path
      ) AS aliased
      FROM assets a
      JOIN asset_variants thumbnail ON thumbnail.asset_id = a.id AND thumbnail.variant = 'thumbnail'
      WHERE a.project_id = ? AND a.id IN (${placeholders})
        AND EXISTS (SELECT 1 FROM board_items b WHERE b.asset_id = a.id AND b.project_id = a.project_id)
    `).all(projectId, ...assetIds) as Thumbnail[] : sql.prepare(`
      SELECT a.id, thumbnail.path, 0 AS aliased FROM assets a
      LEFT JOIN asset_variants thumbnail ON thumbnail.asset_id=a.id AND thumbnail.variant=?
      WHERE a.project_id=? AND a.id IN (${placeholders})
        AND EXISTS (SELECT 1 FROM board_items b WHERE b.asset_id=a.id AND b.project_id=a.project_id)
    `).all(`thumbnail_${size}`, projectId, ...assetIds) as Thumbnail[];
    const current = sql.prepare(`SELECT v.path, EXISTS (SELECT 1 FROM asset_variants source WHERE source.asset_id=a.id
      AND source.variant IN ('original','display') AND source.path=v.path) AS aliased
      FROM assets a JOIN asset_variants v ON v.asset_id=a.id AND v.variant=?
      WHERE a.id=? AND a.project_id=? AND EXISTS (SELECT 1 FROM board_items b WHERE b.asset_id=a.id AND b.project_id=a.project_id)`);
    const registered = sql.prepare('SELECT 1 FROM media_objects WHERE hash=? AND path=?');
    const priority = size === 64;
    const controller = new AbortController();
    const readSignal = AbortSignal.any([signal, controller.signal]);
    const variant = size === undefined ? 'thumbnail' : `thumbnail_${size}`;
    const version = (id: string): Version => {
      const fresh = current.get(variant, id, projectId) as { path: string; aliased: number } | undefined;
      return { path: fresh?.path ?? null, aliased: size === undefined ? fresh?.aliased ?? 0 : 0 };
    };
    const sameVersion = (a: Version, b: Version) => a.path === b.path && a.aliased === b.aliased;
    const load = async (id: string, initial: Version, remaining: number, prefetch: boolean): Promise<Loaded> => {
      let { path, aliased } = initial;
      while (true) {
        readSignal.throwIfAborted();
        if (size !== undefined && !path) path = await runRead(() => sizedThumbnailPath(sql, root, id, size, readSignal), readSignal, priority);
        let hash: string | null = null;
        if (path && !aliased) {
          const parts = path.split(sep);
          if (parts.length === 2 && /^[a-f0-9]{2}$/.test(parts[0]) && /^[a-f0-9]{62}$/.test(parts[1])) {
            const candidate = parts.join('');
            if (registered.get(candidate, path)) hash = candidate;
          }
        }
        try {
          const bytes = path ? await readThumbnail(root, projectId, path, aliased, hash, remaining, prefetch, priority, readSignal) : null;
          readSignal.throwIfAborted();
          const fresh = version(id);
          if (sameVersion({ path, aliased }, fresh)) return { path, aliased, bytes };
          if (!fresh.path) return { ...fresh, bytes: null };
          ({ path, aliased } = fresh);
        } catch (error) {
          readSignal.throwIfAborted();
          const fresh = version(id);
          if (sameVersion({ path, aliased }, fresh)) throw error;
          if (!fresh.path) return { ...fresh, bytes: null };
          ({ path, aliased } = fresh);
        }
      }
    };
    try {
      const byId = new Map(rows.map(row => [row.id, row]));
      const loaded = new Map<string, Loaded>();
      const pending = [...byId];
      let next = 0;
      const worker = async () => {
        while (next < pending.length) {
          const [id, row] = pending[next++];
          loaded.set(id, await load(id, row, responseBytes, true));
        }
      };
      await Promise.all(Array.from({ length: Math.min(pending.length, resourceBudget().reads) }, worker));
      while (true) {
        const frames: Array<{ index: number; bytes: Buffer }> = [];
        let length = 0;
        for (const [index, id] of assetIds.entries()) {
          readSignal.throwIfAborted();
          let item = loaded.get(id);
          if (!item) continue;
          const fresh = version(id);
          if (!sameVersion(item, fresh)) {
            item = fresh.path ? await load(id, fresh, responseBytes - length, true) : { ...fresh, bytes: null };
            loaded.set(id, item);
          }
          if (item.bytes === deferred) {
            item = await load(id, item, responseBytes - length, false);
            loaded.set(id, item);
          }
          if (!item.bytes || item.bytes === deferred) continue;
          length += 8 + item.bytes.length;
          if (length > responseBytes) throw new HttpError(413, 'Lô thumbnail vượt giới hạn byte.');
          frames.push({ index, bytes: item.bytes });
        }
        readSignal.throwIfAborted();
        if ([...loaded].some(([id, item]) => !sameVersion(item, version(id)))) continue;
        const result = new Uint8Array(new ArrayBuffer(length));
        const view = new DataView(result.buffer);
        let offset = 0;
        for (const frame of frames) {
          view.setUint32(offset, frame.index);
          view.setUint32(offset + 4, frame.bytes.length);
          result.set(frame.bytes, offset + 8);
          offset += 8 + frame.bytes.length;
        }
        return result;
      }
    } finally {
      controller.abort();
    }
  }, signal, size === 64);
}
