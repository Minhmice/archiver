import Database from 'better-sqlite3';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, lstat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';

const MANIFEST_VERSION = 1;

type MediaReference = { path: string; references: string[]; byteSize: number; sha256: string };
type Manifest = {
 version: number;
 createdAt: string;
 dbFile: string;
 mediaDir: string;
 database: { byteSize: number; sha256: string };
 media: MediaReference[];
};

type SqliteMediaReference = { path: string; reference: string };

function usage(): never {
 console.error('Usage: npx tsx ops/backup.ts backup <db> <media> <destination>');
 console.error('       npx tsx ops/backup.ts restore <backup> <db-destination> <media-destination>');
 process.exit(2);
}

function safeRelativePath(value: string): string {
 if (!value || isAbsolute(value)) throw new Error(`Unsafe media path: ${value}`);
 const normalized = value.split(/[\\/]+/).join(sep);
 if (normalized === '..' || normalized.startsWith(`..${sep}`)) throw new Error(`Unsafe media path: ${value}`);
 return normalized;
}

function within(root: string, candidate: string): boolean {
 const rootPath = resolve(root);
 const candidatePath = resolve(candidate);
 return candidatePath === rootPath || candidatePath.startsWith(`${rootPath}${sep}`);
}

async function sha256(path: string): Promise<{ sha256: string; byteSize: number }> {
 const hash = createHash('sha256');
 let byteSize = 0;
 for await (const chunk of createReadStream(path)) {
  hash.update(chunk);
  byteSize += chunk.length;
 }
 return { sha256: hash.digest('hex'), byteSize };
}

async function assertRegularFile(path: string): Promise<void> {
 const info = await lstat(path);
 if (!info.isFile()) throw new Error(`Expected regular file: ${path}`);
}

function tableNames(sql: Database.Database): Set<string> {
 return new Set((sql.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(row => row.name));
}

function collectReferences(sql: Database.Database): SqliteMediaReference[] {
 const tables = tableNames(sql);
 const references: SqliteMediaReference[] = [];
 if (tables.has('media_objects')) {
  const rows = sql.prepare('SELECT hash,path FROM media_objects').all() as Array<{ hash: string; path: string }>;
  references.push(...rows.map(row => ({ path: row.path, reference: `media_objects:${row.hash}` })));
 }
 if (tables.has('asset_variants')) {
  const rows = sql.prepare('SELECT asset_id,variant,path FROM asset_variants').all() as Array<{ asset_id: string; variant: string; path: string }>;
  references.push(...rows.map(row => ({ path: row.path, reference: `asset_variants:${row.asset_id}:${row.variant}` })));
 }
 return references;
}

async function collectMediaManifest(sql: Database.Database, mediaRoot: string): Promise<MediaReference[]> {
 const byPath = new Map<string, { references: string[] }>();
 for (const reference of collectReferences(sql)) {
  const path = safeRelativePath(reference.path);
  const absolute = resolve(mediaRoot, path);
  if (!within(mediaRoot, absolute)) throw new Error(`Media path escapes media root: ${reference.path}`);
  const entry = byPath.get(path) ?? { references: [] };
  entry.references.push(reference.reference);
  byPath.set(path, entry);
 }
 const manifest: MediaReference[] = [];
 for (const [path, metadata] of byPath) {
  const absolute = join(mediaRoot, path);
  await assertRegularFile(absolute);
  const digest = await sha256(absolute);
  manifest.push({ path, references: metadata.references.sort(), byteSize: digest.byteSize, sha256: digest.sha256 });
 }
 return manifest.sort((a, b) => a.path.localeCompare(b.path));
}

async function copyVerified(sourcePath: string, destinationPath: string, expected: { sha256: string; byteSize: number }): Promise<void> {
 await assertRegularFile(sourcePath);
 await mkdir(dirname(destinationPath), { recursive: true });
 await copyFile(sourcePath, destinationPath);
 const actual = await sha256(destinationPath);
 if (actual.sha256 !== expected.sha256 || actual.byteSize !== expected.byteSize) throw new Error(`Checksum mismatch after copy: ${destinationPath}`);
}

export async function backup(sourceDb: string, mediaRoot: string, destination: string): Promise<void> {
 const destinationPath = resolve(destination);
 try { await stat(destinationPath); throw new Error(`Refusing to overwrite existing destination: ${destinationPath}`); } catch (error) {
  if (error instanceof Error && !('code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT')) throw error;
 }
 await assertRegularFile(sourceDb);
 const source = new Database(sourceDb, { readonly: true });
 await mkdir(dirname(destinationPath), { recursive: true });
 const staging = await mkdtemp(join(dirname(destinationPath), `.${destinationPath.split(sep).pop() ?? 'backup'}.`));
 try {
  const stagedDb = join(staging, 'db.sqlite');
  await source.backup(stagedDb);
  const snapshot = new Database(stagedDb, { readonly: true });
  let manifestMedia: MediaReference[];
  try { manifestMedia = await collectMediaManifest(snapshot, mediaRoot); } finally { snapshot.close(); }
  const stagedMedia = join(staging, 'media');
  await mkdir(stagedMedia, { recursive: true });
  for (const entry of manifestMedia) await copyVerified(join(mediaRoot, entry.path), join(stagedMedia, entry.path), entry);
  const dbDigest = await sha256(stagedDb);
  const manifest: Manifest = { version: MANIFEST_VERSION, createdAt: new Date().toISOString(), dbFile: 'db.sqlite', mediaDir: 'media', database: { byteSize: dbDigest.byteSize, sha256: dbDigest.sha256 }, media: manifestMedia };
  await writeFile(join(staging, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
  await rename(staging, destinationPath);
 } catch (error) {
  await rm(staging, { recursive: true, force: true });
  throw error;
 } finally {
  source.close();
 }
}

function parseManifest(raw: string): Manifest {
 const parsed = JSON.parse(raw) as Partial<Manifest>;
 if (parsed.version !== MANIFEST_VERSION || parsed.dbFile !== 'db.sqlite' || parsed.mediaDir !== 'media' || !parsed.database || !Array.isArray(parsed.media)) throw new Error('Unsupported or invalid backup manifest.');
 for (const entry of parsed.media) {
  if (!entry || typeof entry.path !== 'string' || typeof entry.sha256 !== 'string' || !Number.isInteger(entry.byteSize) || !Array.isArray(entry.references)) throw new Error('Invalid media manifest entry.');
  safeRelativePath(entry.path);
 }
 return parsed as Manifest;
}

function assertManifestMatchesDatabase(sql: Database.Database, manifest: Manifest): void {
 const expected = new Set(manifest.media.map(entry => entry.path));
 const actual = new Set(collectReferences(sql).map(reference => safeRelativePath(reference.path)));
 if (expected.size !== actual.size || [...expected].some(path => !actual.has(path))) throw new Error('Backup manifest does not match database media references.');
}

export async function restore(backupPath: string, destinationDb: string, destinationMedia: string): Promise<void> {
 const root = resolve(backupPath);
 const manifest = parseManifest(await readFile(join(root, 'manifest.json'), 'utf8'));
 const sourceDb = join(root, manifest.dbFile);
 await assertRegularFile(sourceDb);
 const dbDigest = await sha256(sourceDb);
 if (dbDigest.sha256 !== manifest.database.sha256 || dbDigest.byteSize !== manifest.database.byteSize) throw new Error('Backup database checksum mismatch.');
 const finalDb = resolve(destinationDb);
 const finalMedia = resolve(destinationMedia);
 for (const path of [finalDb, finalMedia]) {
  try { await stat(path); throw new Error(`Refusing to overwrite existing restore path: ${path}`); } catch (error) {
   if (error instanceof Error && !('code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT')) throw error;
  }
 }
 if (finalDb === finalMedia || within(finalDb, finalMedia) || within(finalMedia, finalDb)) throw new Error('Restore paths must be separate.');
 const parent = await mkdtemp(join(tmpdir(), 'archiver-restore-'));
 const stagedDb = join(parent, 'db.sqlite');
 const stagedMedia = join(parent, 'media');
 try {
  await copyVerified(sourceDb, stagedDb, manifest.database);
  for (const entry of manifest.media) await copyVerified(join(root, manifest.mediaDir, entry.path), join(stagedMedia, entry.path), entry);
  const restored = new Database(stagedDb, { readonly: true });
  try {
   const integrity = restored.pragma('integrity_check', { simple: true }) as string;
   if (integrity !== 'ok') throw new Error(`Restored SQLite integrity check failed: ${integrity}`);
   assertManifestMatchesDatabase(restored, manifest);
  } finally { restored.close(); }
  await mkdir(dirname(finalDb), { recursive: true });
  await mkdir(dirname(finalMedia), { recursive: true });
  await rename(stagedDb, finalDb);
  await rename(stagedMedia, finalMedia);
 } catch (error) {
  await rm(parent, { recursive: true, force: true });
  throw error;
 }
 await writeFile(`${finalDb}.restore-manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
}

async function main() {
 const [operation, ...args] = process.argv.slice(2);
 try {
  if (operation === 'backup' && args.length === 3) await backup(args[0], args[1], args[2]);
  else if (operation === 'restore' && args.length === 3) await restore(args[0], args[1], args[2]);
  else usage();
 } catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
 }
}
if (process.argv[1]?.endsWith('/backup.ts') || process.argv[1]?.endsWith('/backup.js')) void main();
