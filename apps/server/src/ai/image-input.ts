import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { relative, resolve, isAbsolute } from 'node:path';
import sharp from 'sharp';
import type Database from 'better-sqlite3';

export const maxImageBytes = 25 * 1024 * 1024;
export const maxImagePixels = 40_000_000;
/** Reference images sent to the provider are bounded; larger sources are re-encoded to WebP. */
export const maxReferenceBytes = 8 * 1024 * 1024;
export const maxReferenceSide = 2048;

const mimeByFormat: Record<string, 'image/png' | 'image/jpeg' | 'image/webp'> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
export type ImageMime = (typeof mimeByFormat)[keyof typeof mimeByFormat];
// SVG excluded: provider input must be raster pixels.
const rasterSources: Record<string, true> = {
  png: true,
  jpeg: true,
  webp: true,
  gif: true,
  avif: true,
  heif: true,
  tiff: true,
};

export class ImageValidationError extends Error {
  readonly code = 'invalid_image';
  constructor(message: string) {
    super(message);
    this.name = 'ImageValidationError';
  }
}

/** Typed denial: asset is not attached to / produced by the task, or the actor may not use it. */
export class AssetAuthorizationError extends Error {
  readonly code = 'asset_not_authorized';
  constructor(
    readonly taskId: string,
    readonly assetId: string,
    message = 'Asset is not attached to this task or produced by it.',
  ) {
    super(message);
    this.name = 'AssetAuthorizationError';
  }
}

export interface ImageInput {
  mimeType: string;
  bytes: Uint8Array;
}

export interface InspectedImage {
  bytes: Buffer;
  mimeType: ImageMime;
  width: number;
  height: number;
  byteSize: number;
  sha256: string;
}

export interface PreparedImage extends InspectedImage {
  assetId: string;
  source: 'attached' | 'task_output';
}

async function metadata(bytes: Buffer) {
  try {
    const meta = await sharp(bytes, { limitInputPixels: maxImagePixels }).metadata();
    if (!meta.width || !meta.height || !meta.format) throw new Error('missing dimensions');
    return { width: meta.width, height: meta.height, format: meta.format };
  } catch {
    throw new ImageValidationError('Data is not a decodable image within the pixel limit.');
  }
}

/** Validates declared MIME, byte size, decoded format and dimensions. Detected format wins over declared MIME. */
export async function inspectImage(
  input: Uint8Array,
  declaredMime?: string | null,
  limits: { maxBytes?: number; maxPixels?: number } = {},
): Promise<InspectedImage> {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const maxBytes = limits.maxBytes ?? maxImageBytes;
  const declared = declaredMime?.split(';')[0].trim().toLowerCase();
  if (declared && !declared.startsWith('image/') && declared !== 'application/octet-stream' && declared !== 'binary/octet-stream') {
    throw new ImageValidationError(`Provider returned non-image content (${declared}).`);
  }
  if (!bytes.length) throw new ImageValidationError('Image is empty.');
  if (bytes.length > maxBytes) throw new ImageValidationError(`Image exceeds ${maxBytes} bytes.`);
  const meta = await metadata(bytes);
  const mimeType = mimeByFormat[meta.format];
  if (!mimeType) throw new ImageValidationError(`Unsupported image format: ${meta.format}.`);
  if (meta.width * meta.height > (limits.maxPixels ?? maxImagePixels)) {
    throw new ImageValidationError('Image dimensions exceed the pixel limit.');
  }
  return {
    bytes,
    mimeType,
    width: meta.width,
    height: meta.height,
    byteSize: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

export function imageDataUri(image: ImageInput) {
  const buf = Buffer.isBuffer(image.bytes) ? image.bytes : Buffer.from(image.bytes.buffer, image.bytes.byteOffset, image.bytes.byteLength);
  return `data:${image.mimeType};base64,${buf.toString('base64')}`;
}

async function boundedReference(raw: Buffer): Promise<InspectedImage> {
  const meta = await metadata(raw);
  if (!rasterSources[meta.format]) throw new ImageValidationError(`Unsupported reference format: ${meta.format}.`);
  const fits = Boolean(mimeByFormat[meta.format]) && raw.length <= maxReferenceBytes && Math.max(meta.width, meta.height) <= maxReferenceSide;
  if (fits) return inspectImage(raw);
  const shrunk = await sharp(raw, { limitInputPixels: maxImagePixels })
    .rotate()
    .resize({ width: maxReferenceSide, height: maxReferenceSide, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer();
  return inspectImage(shrunk);
}

async function readCas(mediaRoot: string, path: string) {
  const root = resolve(mediaRoot);
  const file = resolve(root, path);
  const rel = relative(root, file);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new ImageValidationError('Media path escapes the media root.');
  }
  let size: number;
  try {
    size = (await stat(file)).size;
  } catch {
    throw new ImageValidationError('Media file is not available.');
  }
  if (size > maxImageBytes) throw new ImageValidationError('Media file exceeds the size limit.');
  return readFile(file);
}

export interface PrepareOptions {
  actor?: { id: string; role: string; guest?: boolean };
}

interface TaskRow {
  project_id: string;
  requested_by: string;
  attached_asset_ids: string;
}

/**
 * Loads a reference image for generation/vision. Only assets attached to the task or previews/assets produced by the same task
 * are accepted; the task owner must still be a non-client project member, and an optional acting user must be that owner or a Lead.
 */
export async function prepareAttachedImage(
  sql: Database.Database,
  mediaRoot: string,
  taskId: string,
  assetId: string,
  options: PrepareOptions = {},
): Promise<PreparedImage> {
  const task = sql.prepare('SELECT project_id,requested_by,attached_asset_ids FROM assistant_tasks WHERE id=?').get(taskId) as TaskRow | undefined;
  if (!task) throw new AssetAuthorizationError(taskId, assetId);

  const roleOf = (userId: string) =>
    (sql.prepare('SELECT role FROM project_members WHERE project_id=? AND user_id=?').get(task.project_id, userId) as { role: string } | undefined)?.role;

  const ownerRole = roleOf(task.requested_by);
  if (!ownerRole || ownerRole === 'client') {
    throw new AssetAuthorizationError(taskId, assetId, 'Task owner may no longer use AI Studio in this project.');
  }

  const { actor } = options;
  if (actor) {
    const role = actor.guest ? undefined : roleOf(actor.id);
    if (!role || role === 'client' || (actor.id !== task.requested_by && role !== 'lead')) {
      throw new AssetAuthorizationError(taskId, assetId, 'Actor may not use this task.');
    }
  }

  let attached: unknown;
  try {
    attached = JSON.parse(task.attached_asset_ids);
  } catch {
    attached = [];
  }

  let source: PreparedImage['source'];
  let path: string | undefined;

  if (Array.isArray(attached) && attached.includes(assetId)) {
    const asset = sql.prepare('SELECT id FROM assets WHERE id=? AND project_id=?').get(assetId, task.project_id);
    if (!asset) throw new AssetAuthorizationError(taskId, assetId);
    source = 'attached';
    path = (
      sql
        .prepare(
          "SELECT path FROM asset_variants WHERE asset_id=? AND variant IN ('display','original') ORDER BY CASE variant WHEN 'display' THEN 0 ELSE 1 END LIMIT 1",
        )
        .get(assetId) as { path: string } | undefined
    )?.path;
  } else {
    const preview = sql
      .prepare('SELECT path FROM preview_outputs WHERE task_id=? AND project_id=? AND (id=? OR saved_asset_id=?)')
      .get(taskId, task.project_id, assetId, assetId) as { path: string } | undefined;
    if (!preview) throw new AssetAuthorizationError(taskId, assetId);
    source = 'task_output';
    path = preview.path;
  }

  if (!path) throw new ImageValidationError('Asset has no stored image yet.');
  const rawBytes = await readCas(mediaRoot, path);
  const reference = await boundedReference(rawBytes);
  return { ...reference, assetId, source };
}
