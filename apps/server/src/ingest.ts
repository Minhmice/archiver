import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, stat, statfs, writeFile, link, unlink } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import sharp from 'sharp';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { HttpError, projectFor, requireCapability, type Actor } from './auth.js';
import { board, freePlacement, isDuplicate, publishChange, recordEvent } from './board.js';
import { limitConcurrency } from './concurrency.js';
import { resourceBudget } from './resources.js';
import type { ImageReply, ImageRequest, ImageResult, ImageVariantKind } from './image-worker.js';

export const maxBytes = 25 * 1024 * 1024;
const pixelLimit = 40_000_000;
export type ThumbnailSize = 64 | 128 | 320;
// Requests for the same asset share a lane and recheck disk metadata after waiting.
const backfillLanes = [limitConcurrency(1), limitConcurrency(1)];
const runLargeSource = limitConcurrency(1);
const hydrationQueues = new WeakMap<Database.Database, Map<string, Promise<void>>>();
const processingQueues = new Map<string, Promise<void>>();
const pipelineVersion = 2;
const processedKinds = ['display', 'thumbnail', 'thumbnail_64', 'thumbnail_128', 'thumbnail_320'] as const;

const cachedVariant = z.object({
  kind: z.enum(processedKinds),
  record: z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/), path: z.string(), byteSize: z.number().int().positive().max(maxBytes) }),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
type CachedVariant = z.infer<typeof cachedVariant>;
const cacheData = z.object({ width: z.number().int().positive().max(pixelLimit), height: z.number().int().positive().max(pixelLimit), colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/)).max(5), variants: z.array(z.unknown()) }).refine(value => value.width * value.height <= pixelLimit);
type CachedImage = { width: number; height: number; colors: string[]; variants: CachedVariant[] };

type PreviewCallback = (bytes: Buffer, width: number, height: number) => Promise<void>;
type StoredPreviewCallback = (blob: CachedVariant['record'], width: number, height: number) => Promise<void>;
type WorkerJob = { request: ImageRequest; resolve: (result: ImageResult | null) => void; reject: (error: Error) => void; onPreview?: PreviewCallback; preview?: Promise<Error | null> };
type WorkerSlot = { worker: Worker; job?: WorkerJob; timer?: NodeJS.Timeout; retiring: boolean };
const imageWorkers = new Set<WorkerSlot>();
const imageJobs: WorkerJob[] = [];

function retireWorker(slot: WorkerSlot) {
  if (slot.retiring) return;
  slot.retiring = true;
  clearTimeout(slot.timer);
  void slot.worker.terminate().catch(error => failWorker(slot, error));
}
function failWorker(slot: WorkerSlot, error: Error) {
  clearTimeout(slot.timer);
  const job = slot.job;
  slot.job = undefined;
  if (job?.preview) void job.preview.then(() => job.reject(error));
  else job?.reject(error);
}
function pumpImageJobs() {
  const budget = resourceBudget();
  const limit = Math.max(1, budget.jobs);
  let active = [...imageWorkers].filter(slot => slot.job).length;
  let excess = imageWorkers.size - limit - [...imageWorkers].filter(slot => slot.retiring).length;
  for (const slot of imageWorkers) {
    if (excess <= 0) break;
    if (!slot.job && !slot.retiring) { retireWorker(slot); excess--; }
  }
  while (imageJobs.length && active < limit) {
    let slot = [...imageWorkers].find(candidate => !candidate.job && !candidate.retiring);
    if (!slot) {
      if (imageWorkers.size >= limit) break;
      const extension = import.meta.url.endsWith('.ts') ? '.ts' : '.js';
      let worker: Worker;
      try { worker = new Worker(new URL(`./image-worker${extension}`, import.meta.url)); }
      catch (error) { imageJobs.shift()!.reject(error instanceof Error ? error : new Error(String(error))); continue; }
      slot = { worker, retiring: false };
      const current = slot;
      imageWorkers.add(current);
      worker.on('message', (reply: ImageReply) => {
        const job = current.job;
        if (!job || current.retiring) return;
        if ('preview' in reply) {
          const { data, width, height } = reply.preview;
          job.preview = Promise.resolve().then(() => job.onPreview?.(Buffer.from(data.buffer, data.byteOffset, data.byteLength), width, height)).then(() => null, error => error instanceof Error ? error : new Error(String(error)));
          return;
        }
        current.job = undefined;
        const finish = (error: Error | null) => {
          if (error) job.reject(error);
          else if (reply.ok) job.resolve(reply.result);
          else if (reply.status) job.reject(new HttpError(reply.status, reply.message));
          else { const failure = new Error(reply.message); failure.stack = reply.stack; job.reject(failure); }
        };
        if (job.preview) void job.preview.then(finish);
        else finish(null);
        worker.unref();
        current.timer = setTimeout(() => retireWorker(current), 15_000);
        current.timer.unref();
        pumpImageJobs();
      });
      worker.on('error', error => { failWorker(current, error); retireWorker(current); });
      worker.on('messageerror', error => { failWorker(current, error); retireWorker(current); });
      worker.on('exit', code => {
        current.retiring = true;
        failWorker(current, new Error(`Image worker exited with code ${code}`));
        imageWorkers.delete(current);
        pumpImageJobs();
      });
    }
    if (slot.timer) { clearTimeout(slot.timer); slot.timer = undefined; }
    slot.worker.ref();
    slot.job = imageJobs.shift()!;
    slot.job.request.threads = budget.threads;
    slot.job.request.cacheMB = budget.cacheMB;
    active++;
    try {
      const request = { ...slot.job.request };
      const transfers: ArrayBuffer[] = [];
      for (const field of ['bytes', 'thumbnail'] as const) {
        const input = request[field];
        if (!input) continue;
        const copy = Uint8Array.from(input);
        request[field] = copy;
        transfers.push(copy.buffer as ArrayBuffer);
      }
      slot.worker.postMessage(request, transfers);
    } catch (error) {
      failWorker(slot, error instanceof Error ? error : new Error(String(error)));
      retireWorker(slot);
    }
  }
}
function runImageWorker(request: Omit<ImageRequest, 'threads' | 'cacheMB'>, onPreview?: PreviewCallback): Promise<ImageResult | null> {
  const { promise, resolve, reject } = Promise.withResolvers<ImageResult | null>();
  imageJobs.push({ request: { ...request, threads: 1, cacheMB: 0 }, resolve, reject, onPreview });
  pumpImageJobs();
  return promise;
}
export async function validateUpload(bytes: Buffer): Promise<void> {
  if (!bytes.length || bytes.length > maxBytes) throw new HttpError(413, 'Ảnh phải từ 1 byte đến 25 MiB.');
  await runImageWorker({ action: 'validate', bytes });
}
async function serialize(queue: Map<string, Promise<void>>, key: string, work: () => Promise<void>) {
  const previous = queue.get(key);
  const { promise, resolve } = Promise.withResolvers<void>();
  queue.set(key, promise);
  try { if (previous) await previous; await work(); }
  finally { if (queue.get(key) === promise) queue.delete(key); resolve(); }
}
const urlInput = z.object({ url: z.url().max(4096), mode: z.enum(['normal', 'optimize']), commandId: z.string().min(1).max(200), x: z.number().finite().optional(), y: z.number().finite().optional() });
export function isPublicAddress(address: string) {
  if (isIP(address) === 4) { const [a, b] = address.split('.').map(Number); return !(a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19)); }
  if (isIP(address) === 6) { const lower = address.toLowerCase(); if (lower.startsWith('::ffff:')) { const tail = lower.slice(7); if (isIP(tail) === 4) return isPublicAddress(tail); return false; } return !lower.startsWith('::') && !lower.startsWith('fc') && !lower.startsWith('fd') && !lower.startsWith('fe8') && !lower.startsWith('fe9') && !lower.startsWith('fea') && !lower.startsWith('feb') && !lower.startsWith('ff'); }
  return false;
}
export async function fetchRemote(input: string, redirects = 0): Promise<{ data: Buffer; contentType: string; url: string }> {
  if (redirects > 3) throw new HttpError(400, 'Nguồn chuyển hướng quá nhiều lần.');
  const url = new URL(input); if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port && !['80', '443'].includes(url.port)) throw new HttpError(400, 'Nguồn phải là URL HTTP(S) công khai.');
  const hostname = url.hostname.replace(/^\[|\]$/g, ''); const addresses = await lookup(hostname, { all: true }); if (!addresses.length || addresses.some(result => !isPublicAddress(result.address))) throw new HttpError(400, 'Không tải địa chỉ mạng riêng.');
  const selected = addresses[0];
  const { promise, resolve, reject } = Promise.withResolvers<{ data: Buffer; contentType: string; url: string }>();
  const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, { lookup: (_hostname, _options, callback) => { callback(null, selected.address, selected.family); }, headers: { 'User-Agent': 'DesignVault/1.0 (user-initiated reference cache)', 'Accept': 'image/*,text/html;q=0.5' }, timeout: 15000 }, response => {
    if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) { response.resume(); void fetchRemote(new URL(response.headers.location, url).toString(), redirects + 1).then(resolve, reject); return; }
    if (response.statusCode !== 200) { response.resume(); reject(new HttpError(400, `Nguồn trả HTTP ${response.statusCode}.`)); return; }
    const chunks: Buffer[] = []; let length = 0;
    response.on('data', (chunk: Buffer) => { length += chunk.length; if (length > maxBytes) { request.destroy(new HttpError(413, 'Ảnh nguồn vượt 25 MiB.')); return; } chunks.push(chunk); });
    response.on('error', reject); response.on('end', () => resolve({ data: Buffer.concat(chunks), contentType: String(response.headers['content-type'] ?? ''), url: url.toString() }));
  }); request.on('timeout', () => request.destroy(new HttpError(408, 'Nguồn không phản hồi.'))); request.on('error', reject); request.end(); return promise;
}
async function validBlob(root: string, record: { hash: string; path: string; byteSize: number }) {
  try {
    const path = join(root, record.path);
    const info = await stat(path);
    if (!info.isFile() || info.size !== record.byteSize) return false;
    const digest = createHash('sha256');
    for await (const chunk of createReadStream(path)) digest.update(chunk);
    return digest.digest('hex') === record.hash;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}
export async function storeBlob(root: string, bytes: Buffer) {
  if (!bytes.length || bytes.length > maxBytes) throw new HttpError(413, 'Ảnh phải từ 1 byte đến 25 MiB.');
  return storeHashedBlob(root, bytes, createHash('sha256').update(bytes).digest('hex'));
}
async function storeHashedBlob(root: string, bytes: Buffer, hash: string) {
  await mkdir(root, { recursive: true }); const disk = await statfs(root); if (Number(disk.bavail) * Number(disk.bsize) < bytes.length + 100 * 1024 * 1024) throw new HttpError(507, 'Ổ đĩa sắp đầy. Không thể lưu ảnh.');
  const record = { hash, path: join(hash.slice(0, 2), hash.slice(2)), byteSize: bytes.length };
  if (await validBlob(root, record)) return record;
  const directory = join(root, hash.slice(0, 2));
  await mkdir(directory, { recursive: true });
  const temp = join(directory, `.${randomUUID()}.tmp`);
  await writeFile(temp, bytes, { flag: 'wx' });
  try {
    try { await link(temp, join(root, record.path)); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (!await validBlob(root, record)) await rename(temp, join(root, record.path));
    }
  } finally {
    try { await unlink(temp); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  return record;
}
export async function sizedThumbnailPath(sql: Database.Database, root: string, assetId: string, size: ThumbnailSize, signal: AbortSignal): Promise<string | null> {
  const kind = `thumbnail_${size}`;
  const existing = () => sql.prepare(`SELECT v.path FROM asset_variants v JOIN assets a ON a.id=v.asset_id
    WHERE v.asset_id=? AND v.variant=? AND EXISTS (SELECT 1 FROM board_items b WHERE b.asset_id=a.id AND b.project_id=a.project_id)`)
    .get(assetId, kind) as { path: string } | undefined;
  const cached = existing();
  if (cached) return cached.path;
  const lane = backfillLanes[assetId.charCodeAt(assetId.length - 1) % backfillLanes.length];
  return lane(async () => {
    const sources = () => sql.prepare(`SELECT v.variant,v.path FROM asset_variants v JOIN assets a ON a.id=v.asset_id
      WHERE v.asset_id=? AND v.variant IN ('thumbnail','display','original')
        AND EXISTS (SELECT 1 FROM board_items b WHERE b.asset_id=a.id AND b.project_id=a.project_id)
      ORDER BY CASE v.variant WHEN 'thumbnail' THEN 0 WHEN 'display' THEN 1 ELSE 2 END`)
      .all(assetId) as Array<{ variant: string; path: string }>;
    while (true) {
      signal.throwIfAborted();
      const ready = existing();
      if (ready) return ready.path;
      const candidates = sources();
      const attempted = new Set<string>();
      for (const selected of candidates) {
        if (attempted.has(selected.path)) continue;
        attempted.add(selected.path);
        const path = join(root, selected.path);
        let info;
        try { info = await stat(path); } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
          throw error;
        }
        if (!info.isFile() || !info.size) continue;
        if (info.size > maxBytes) throw new HttpError(413, 'Ảnh quá lớn.');
        const convert = () => {
          signal.throwIfAborted();
          const budget = resourceBudget();
          sharp.concurrency(budget.threads);
          sharp.cache({ memory: budget.cacheMB, files: 0 });
          return sharp(path, { limitInputPixels: pixelLimit }).rotate()
            .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
        };
        const small = selected.variant === 'thumbnail' && !candidates.some(v => v !== selected && v.path === selected.path);
        let result;
        try {
          result = small ? await convert() : await runLargeSource(convert, signal);
        } catch {
          signal.throwIfAborted();
          continue;
        }
        signal.throwIfAborted();
        const blob = await storeBlob(root, result.data);
        signal.throwIfAborted();
        const committed = sql.transaction(() => {
          const current = sources();
          if (!current.length) return null;
          if (current.length !== candidates.length || current.some((row, index) => row.variant !== candidates[index].variant || row.path !== candidates[index].path)) return false;
          const stamp = new Date().toISOString();
          sql.prepare('INSERT OR IGNORE INTO media_objects(hash,path,byte_size,created_at) VALUES(?,?,?,?)').run(blob.hash, blob.path, blob.byteSize, stamp);
          sql.prepare('INSERT OR IGNORE INTO asset_variants(id,asset_id,variant,path,byte_size,width,height,created_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(), assetId, kind, blob.path, blob.byteSize, result.info.width, result.info.height, stamp);
          return existing()?.path ?? null;
        })();
        if (committed !== false) return committed;
        break;
      }
      const current = sources();
      if (current.length === candidates.length && current.every((row, index) => row.variant === candidates[index].variant && row.path === candidates[index].path)) return null;
    }
  }, signal);
}
type HydrateOptions = { beforeCommit?: () => void; afterCommit?: () => void; onPreview?: StoredPreviewCallback };
export async function hydrateAsset(sql: Database.Database, root: string, assetId: string, bytes: Buffer, mode: 'normal' | 'optimize', options?: HydrateOptions) {
  if (!bytes.length || bytes.length > maxBytes) throw new HttpError(413, 'Ảnh phải từ 1 byte đến 25 MiB.');
  let queue = hydrationQueues.get(sql);
  if (!queue) { queue = new Map(); hydrationQueues.set(sql, queue); }
  const hash = createHash('sha256').update(bytes).digest('hex');
  await serialize(queue, assetId, () => serialize(processingQueues, `${resolve(root)}:${hash}`, () => hydrateAssetContents(sql, root, assetId, bytes, hash, mode, options)));
}
async function hydrateAssetContents(sql: Database.Database, root: string, assetId: string, bytes: Buffer, hash: string, mode: 'normal' | 'optimize', options?: HydrateOptions) {
  if (!sql.prepare('SELECT 1 FROM assets WHERE id=?').get(assetId)) {
    if (options) throw new HttpError(404, 'Không tìm thấy ảnh.');
    return;
  }
  const keepOriginal = mode === 'normal' || Boolean(sql.prepare("SELECT 1 FROM asset_variants WHERE asset_id=? AND variant='original'").get(assetId));
  const row = sql.prepare('SELECT width,height,colors,variants FROM image_processing_cache WHERE original_hash=? AND pipeline_version=?').get(hash, pipelineVersion) as { width: number; height: number; colors: string; variants: string } | undefined;
  let cached: CachedImage | undefined;
  if (row) {
    try {
      const parsed = cacheData.safeParse({ width: row.width, height: row.height, colors: JSON.parse(row.colors), variants: JSON.parse(row.variants) });
      if (parsed.success) {
        const variants: CachedVariant[] = [];
        for (const entry of parsed.data.variants) {
          const variant = cachedVariant.safeParse(entry);
          if (variant.success) variants.push(variant.data);
        }
        cached = { ...parsed.data, variants };
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  const valid = new Map<ImageVariantKind, CachedVariant>();
  const verified = new Map<string, Promise<boolean>>();
  const addValid = async (variant: CachedVariant) => {
    const { record } = variant;
    if (!cached || (variant.kind === 'display' && (variant.width !== cached.width || variant.height !== cached.height))) return;
    if (variant.kind !== 'display') {
      const maxDimension = variant.kind === 'thumbnail' ? 640 : Number(variant.kind.slice('thumbnail_'.length));
      if (Math.max(variant.width, variant.height) > maxDimension) return;
    }
    if (record.path !== join(record.hash.slice(0, 2), record.hash.slice(2))) return;
    const key = `${record.hash}:${record.byteSize}`;
    let check = verified.get(key);
    if (!check) {
      check = validBlob(root, record);
      verified.set(key, check);
    }
    if (await check) valid.set(variant.kind, variant);
  };
  const onPreview = options?.onPreview;
  if (onPreview && cached) {
    for (const variant of cached.variants) {
      if (variant.kind !== 'thumbnail') continue;
      await addValid(variant);
      if (valid.has('thumbnail')) {
        await onPreview(variant.record, variant.width, variant.height);
        break;
      }
    }
  }
  for (const variant of cached?.variants ?? []) {
    if (!valid.has(variant.kind) && !(onPreview && variant.kind === 'thumbnail')) await addValid(variant);
  }
  const missing = processedKinds.filter(kind => !valid.has(kind));
  const thumbnail = valid.get('thumbnail');
  if (missing.length || !cached) {
    const publishPreview: PreviewCallback | undefined = onPreview && !thumbnail ? async (data, width, height) => {
      const record = await storeBlob(root, data);
      await onPreview(record, width, height);
      valid.set('thumbnail', { kind: 'thumbnail', record, width, height });
    } : undefined;
    const result = await runImageWorker({
      action: 'process',
      ...(!cached || missing.includes('display') || missing.includes('thumbnail') ? { bytes } : {}),
      required: [...missing],
      ...(cached ? { known: { width: cached.width, height: cached.height, colors: cached.colors } } : {}),
      ...(thumbnail && missing.some(kind => kind.startsWith('thumbnail_')) ? { thumbnail: await readFile(join(root, thumbnail.record.path)) } : {}),
      preview: Boolean(publishPreview),
    }, publishPreview);
    if (!result) throw new Error('Image worker returned no result');
    for (const variant of result.variants) {
      const data = Buffer.from(variant.data.buffer, variant.data.byteOffset, variant.data.byteLength);
      valid.set(variant.kind, { kind: variant.kind, record: await storeBlob(root, data), width: variant.width, height: variant.height });
    }
    cached = { width: result.width, height: result.height, colors: result.colors, variants: [] };
  }
  const generated = processedKinds.map(kind => {
    const variant = valid.get(kind);
    if (!variant) throw new Error(`Image worker omitted ${kind}`);
    return variant;
  });
  const original = keepOriginal ? await storeHashedBlob(root, bytes, hash) : null;
  const source = original ?? valid.get('display')!.record;
  const stamp = new Date().toISOString();
  const projectId = sql.transaction(() => {
    options?.beforeCommit?.();
    const asset = sql.prepare('SELECT project_id FROM assets WHERE id=?').get(assetId) as { project_id: string } | undefined;
    if (!asset) {
      if (options) throw new HttpError(404, 'Không tìm thấy ảnh.');
      return null;
    }
    const variants = [...generated, ...(original ? [{ kind: 'original', record: original, width: cached!.width, height: cached!.height }] : [])];
    for (const variant of variants) {
      sql.prepare('INSERT OR IGNORE INTO media_objects(hash,path,byte_size,created_at) VALUES(?,?,?,?)').run(variant.record.hash, variant.record.path, variant.record.byteSize, stamp);
      sql.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,width,height,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(asset_id,variant) DO UPDATE SET path=excluded.path,byte_size=excluded.byte_size,width=excluded.width,height=excluded.height').run(randomUUID(), assetId, variant.kind, variant.record.path, variant.record.byteSize, variant.width, variant.height, stamp);
    }
    sql.prepare('INSERT INTO image_processing_cache(original_hash,pipeline_version,width,height,colors,variants) VALUES(?,?,?,?,?,?) ON CONFLICT(original_hash,pipeline_version) DO UPDATE SET width=excluded.width,height=excluded.height,colors=excluded.colors,variants=excluded.variants').run(hash, pipelineVersion, cached!.width, cached!.height, JSON.stringify(cached!.colors), JSON.stringify(generated));
    sql.prepare("UPDATE assets SET media_hash=?,status='media_ready',error=NULL,width=?,height=?,colors=?,updated_at=? WHERE id=?").run(source.hash, cached!.width, cached!.height, JSON.stringify(cached!.colors), stamp, assetId);
    sql.prepare("UPDATE ingest_jobs SET status='media_ready',error=NULL,updated_at=? WHERE asset_id=?").run(stamp, assetId);
    sql.prepare('UPDATE projects SET revision=revision+1,updated_at=? WHERE id=?').run(stamp, asset.project_id);
    options?.afterCommit?.();
    return asset.project_id;
  })();
  if (projectId) publishChange(projectId);
}
export async function cacheUrl(sql: Database.Database, root: string, assetId: string, url: string, mode: 'normal' | 'optimize') {
  const asset = sql.prepare('SELECT project_id FROM assets WHERE id=?').get(assetId) as { project_id: string } | undefined; if (!asset) return;
  try {
    sql.prepare("UPDATE assets SET status='fetching' WHERE id=?").run(assetId); publishChange(asset.project_id);
    let response = await fetchRemote(url);
    if (response.contentType.includes('text/html')) { const html = response.data.toString('utf8'); const metas = html.match(/<meta\b[^>]*>/gi) ?? []; let image: string | undefined; for (const meta of metas) { if (/(?:property|name)\s*=\s*["'](?:og:image|twitter:image)["']/i.test(meta)) { image = meta.match(/content\s*=\s*["']([^"']+)["']/i)?.[1]; if (image) break; } } if (!image) throw new HttpError(400, 'Trang chưa cung cấp ảnh preview. Dùng extension hoặc paste ảnh.'); response = await fetchRemote(new URL(image.replace(/&amp;/g, '&'), response.url).toString()); }
    await hydrateAsset(sql, root, assetId, response.data, mode);
  } catch (error) { const message = error instanceof Error ? error.message : 'Không tải được nguồn.'; sql.prepare("UPDATE assets SET status='failed',error=?,updated_at=? WHERE id=?").run(message, new Date().toISOString(), assetId); sql.prepare("UPDATE ingest_jobs SET status='failed',error=?,updated_at=? WHERE asset_id=?").run(message, new Date().toISOString(), assetId); publishChange(asset.project_id); }
}
export function saveUrl(sql: Database.Database, projectId: string, actor: Actor, raw: unknown, lightweight = false) { const input = urlInput.parse(raw); const parsed = new URL(input.url); if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new HttpError(400, 'URL HTTP(S) hợp lệ là bắt buộc.'); const project = projectFor(sql, projectId, actor); requireCapability(project, 'add'); let assetId = ''; sql.transaction(() => { if (isDuplicate(sql, projectId, actor, input.commandId, 'url', input)) return; const stamp = new Date().toISOString(); const previous = sql.prepare('SELECT id FROM assets WHERE project_id=? AND source_url=?').get(projectId, parsed.toString()) as { id: string } | undefined; if (previous) { assetId = previous.id; } else { assetId = randomUUID(); const itemId = randomUUID(); const origin = freePlacement(sql, projectId, 320, 240, { x: input.x ?? 0, y: input.y ?? 0 }); sql.prepare('INSERT INTO assets(id,project_id,name,source_url,status,uploader_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(assetId, projectId, parsed.hostname, parsed.toString(), 'source_only', actor.id, stamp, stamp); sql.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(itemId, projectId, assetId, origin.x, origin.y, 320, 240, stamp, stamp); sql.prepare('INSERT INTO ingest_jobs(id,project_id,asset_id,url,mode,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(), projectId, assetId, parsed.toString(), input.mode, 'source_only', stamp, stamp); } recordEvent(sql, projectId, actor, input.commandId, 'url', input); })(); publishChange(projectId); return { assetId, input, result: lightweight ? { ok: true as const } : { board: board(sql, projectId, actor) } }; }
export async function openMedia(sql: Database.Database, root: string, assetId: string, variant: string, request: Request, size?: ThumbnailSize) {
  const target = variant === 'original' || variant === 'thumbnail' ? variant : 'display';
  const current = sql.prepare(size === undefined ? `SELECT path FROM asset_variants WHERE asset_id=? AND variant IN ('original','display','thumbnail')
    ORDER BY CASE variant WHEN ? THEN 0 WHEN 'display' THEN 1 WHEN 'original' THEN 2 ELSE 3 END LIMIT 1` : `SELECT v.path FROM asset_variants v JOIN assets a ON a.id=v.asset_id
    WHERE v.asset_id=? AND v.variant=? AND EXISTS (SELECT 1 FROM board_items b WHERE b.asset_id=a.id AND b.project_id=a.project_id)`);
  const kind = size === undefined ? target : `thumbnail_${size}`;
  let path = size === undefined ? (current.get(assetId, kind) as { path: string } | undefined)?.path : await sizedThumbnailPath(sql, root, assetId, size, request.signal);
  while (path) {
    const file = await open(join(root, path), 'r');
    try {
      const { size: fileSize } = await file.stat();
      if (fileSize > maxBytes) throw new HttpError(413, 'Ảnh quá lớn.');
      const { buffer, bytesRead } = await file.read({ buffer: Buffer.alloc(100), position: 0 });
      const fresh = current.get(assetId, kind) as { path: string } | undefined;
      if (fresh?.path !== path) {
        await file.close();
        path = fresh?.path;
        continue;
      }
      const header = buffer.subarray(0, bytesRead);
      if (request.method === 'HEAD' || !fileSize) {
        await file.close();
        return { header, size: fileSize, body: null };
      }
      const stream = file.createReadStream({ start: 0, end: fileSize - 1, signal: request.signal });
      // The web stream counts chunks, not bytes. Don't buffer an entire original for a slow reader.
      const body = Readable.toWeb(stream, { strategy: { highWaterMark: 1 } });
      return { header, size: fileSize, body };
    } catch (error) {
      await file.close();
      throw error;
    }
  }
  throw new HttpError(404, 'Chưa có ảnh cache.');
}
