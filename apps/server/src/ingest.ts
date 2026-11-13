import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, stat, statfs, writeFile, link, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import sharp from 'sharp';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { HttpError, projectFor, requireCapability, type Actor } from './auth.js';
import { board, freePlacement, isDuplicate, publishChange, recordEvent } from './board.js';

export const maxBytes = 25 * 1024 * 1024;
const pixelLimit = 40_000_000;
sharp.concurrency(2);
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
export async function storeBlob(root: string, bytes: Buffer) {
  if (!bytes.length || bytes.length > maxBytes) throw new HttpError(413, 'Ảnh phải từ 1 byte đến 25 MiB.');
  await mkdir(root, { recursive: true }); const disk = await statfs(root); if (Number(disk.bavail) * Number(disk.bsize) < bytes.length + 100 * 1024 * 1024) throw new HttpError(507, 'Ổ đĩa sắp đầy. Không thể lưu ảnh.');
  const hash = createHash('sha256').update(bytes).digest('hex'); const relative = join(hash.slice(0, 2), hash.slice(2)); const directory = join(root, hash.slice(0, 2)); await mkdir(directory, { recursive: true }); const temp = join(directory, `.${randomUUID()}.tmp`); await writeFile(temp, bytes, { flag: 'wx' }); try { await link(temp, join(root, relative)); } catch (error) { if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) throw error; } finally { await unlink(temp); } return { hash, path: relative, byteSize: bytes.length };
}
export async function hydrateAsset(sql: Database.Database, root: string, assetId: string, bytes: Buffer, mode: 'normal' | 'optimize') {
  const metadata = await sharp(bytes, { limitInputPixels: pixelLimit, animated: true }).metadata();
  if (!metadata.width || !metadata.height || !metadata.format || !['jpeg', 'png', 'webp', 'avif', 'heif', 'gif', 'svg'].includes(metadata.format)) throw new HttpError(415, 'Định dạng ảnh không được hỗ trợ.');
  if (metadata.format === 'svg') {
    const text = bytes.toString('utf8'); if (/<\s*(script|foreignObject|iframe)|\bon\w+\s*=|(?:href|url)\s*[=(]\s*["']?\s*(?:https?:|\/\/|data:(?!image\/(?:png|jpeg|webp);base64,))/i.test(text)) throw new HttpError(415, 'SVG chứa nội dung hoạt động hoặc tài nguyên ngoài.');
  }
  const animated = (metadata.pages ?? 1) > 1;
  // normal preserves source bytes; optimize preserves animation rather than silently flattening it.
  const display = await sharp(bytes, { limitInputPixels: pixelLimit, animated }).rotate().resize({ width: 1920, height: 1920, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  const thumb = await sharp(bytes, { limitInputPixels: pixelLimit }).rotate().resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  const original = mode === 'normal' ? await storeBlob(root, bytes) : null; const optimized = await storeBlob(root, display); const thumbnail = await storeBlob(root, thumb);
  const pixel = await sharp(bytes, { limitInputPixels: pixelLimit }).rotate().resize(32, 32, { fit: 'inside' }).removeAlpha().raw().toBuffer();
  const bins = new Map<string, number>(); for (let i = 0; i + 2 < pixel.length; i += 3) { const channel = (value: number) => Math.min(255, Math.round(value / 32) * 32).toString(16).padStart(2, '0'); const color = `#${channel(pixel[i])}${channel(pixel[i + 1])}${channel(pixel[i + 2])}`; bins.set(color, (bins.get(color) ?? 0) + 1); } const colors = [...bins].sort((a, b) => b[1] - a[1]).slice(0, 5).map(entry => entry[0]);
  const source = original ?? optimized; const stamp = new Date().toISOString(); const asset = sql.prepare('SELECT project_id FROM assets WHERE id=?').get(assetId) as { project_id: string } | undefined; if (!asset) return;
  const variants = [{ kind: 'display', record: optimized, buffer: display }, { kind: 'thumbnail', record: thumbnail, buffer: thumb }, ...(original ? [{ kind: 'original', record: original, buffer: bytes }] : [])];
  sql.transaction(() => {
    for (const variant of variants) { const dimensions = variant.kind === 'thumbnail' ? { width: Math.min(640, metadata.width!), height: Math.round(Math.min(640, metadata.width!) * metadata.height! / metadata.width!) } : { width: metadata.width, height: metadata.height }; sql.prepare('INSERT OR IGNORE INTO media_objects(hash,path,byte_size,created_at) VALUES(?,?,?,?)').run(variant.record.hash, variant.record.path, variant.record.byteSize, stamp); sql.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,width,height,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(asset_id,variant) DO UPDATE SET path=excluded.path,byte_size=excluded.byte_size,width=excluded.width,height=excluded.height').run(randomUUID(), assetId, variant.kind, variant.record.path, variant.record.byteSize, dimensions.width, dimensions.height, stamp); }
    sql.prepare("UPDATE assets SET media_hash=?,status='media_ready',error=NULL,width=?,height=?,colors=?,updated_at=? WHERE id=?").run(source.hash, metadata.width, metadata.height, JSON.stringify(colors), stamp, assetId);
    sql.prepare("UPDATE ingest_jobs SET status='media_ready',error=NULL,updated_at=? WHERE asset_id=?").run(stamp, assetId);
    sql.prepare('UPDATE projects SET revision=revision+1,updated_at=? WHERE id=?').run(stamp, asset.project_id);
  })(); publishChange(asset.project_id);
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
export function saveUrl(sql: Database.Database, projectId: string, actor: Actor, raw: unknown) { const input = urlInput.parse(raw); const parsed = new URL(input.url); if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new HttpError(400, 'URL HTTP(S) hợp lệ là bắt buộc.'); const project = projectFor(sql, projectId, actor); requireCapability(project, 'add'); let assetId = ''; sql.transaction(() => { if (isDuplicate(sql, projectId, actor, input.commandId, 'url', input)) return; const stamp = new Date().toISOString(); const previous = sql.prepare('SELECT id FROM assets WHERE project_id=? AND source_url=?').get(projectId, parsed.toString()) as { id: string } | undefined; if (previous) { assetId = previous.id; } else { assetId = randomUUID(); const itemId = randomUUID(); const origin = freePlacement(sql, projectId, 320, 240, { x: input.x ?? 0, y: input.y ?? 0 }); sql.prepare('INSERT INTO assets(id,project_id,name,source_url,status,uploader_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(assetId, projectId, parsed.hostname, parsed.toString(), 'source_only', actor.id, stamp, stamp); sql.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(itemId, projectId, assetId, origin.x, origin.y, 320, 240, stamp, stamp); sql.prepare('INSERT INTO ingest_jobs(id,project_id,asset_id,url,mode,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(), projectId, assetId, parsed.toString(), input.mode, 'source_only', stamp, stamp); } recordEvent(sql, projectId, actor, input.commandId, 'url', input); })(); publishChange(projectId); return { assetId, input, result: { board: board(sql, projectId, actor) } }; }
export async function mediaBytes(sql: Database.Database, root: string, assetId: string, variant: string) { const target = variant === 'original' ? 'original' : variant === 'thumbnail' ? 'thumbnail' : 'display'; const row = sql.prepare("SELECT path FROM asset_variants WHERE asset_id=? AND variant=?").get(assetId, target) as { path: string } | undefined; const fallback = row ?? (sql.prepare("SELECT path FROM asset_variants WHERE asset_id=? AND variant='display'").get(assetId) as { path: string } | undefined) ?? (sql.prepare("SELECT path FROM asset_variants WHERE asset_id=? AND variant='original'").get(assetId) as { path: string } | undefined) ?? (sql.prepare("SELECT path FROM asset_variants WHERE asset_id=? LIMIT 1").get(assetId) as { path: string } | undefined); if (!fallback) throw new HttpError(404, 'Chưa có ảnh cache.'); const info = await stat(join(root, fallback.path)); if (info.size > maxBytes) throw new HttpError(413, 'Ảnh quá lớn.'); return readFile(join(root, fallback.path)); }
