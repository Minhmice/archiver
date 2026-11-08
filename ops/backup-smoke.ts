import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { backup, restore } from './backup.js';

async function main() {
 const root = await mkdtemp(join(tmpdir(), 'archiver-backup-smoke-'));
 try {
  const sourceDb = join(root, 'source.sqlite'), sourceMedia = join(root, 'source-media'), backupDir = join(root, 'backup'), restoredDb = join(root, 'restored.sqlite'), restoredMedia = join(root, 'restored-media');
  const bytes = Buffer.from('recovery fixture media'), hash = createHash('sha256').update(bytes).digest('hex'), relativePath = join(hash.slice(0, 2), hash.slice(2));
  const sqlite = new Database(sourceDb); sqlite.exec('CREATE TABLE media_objects(hash TEXT PRIMARY KEY,path TEXT NOT NULL,byte_size INTEGER NOT NULL,created_at TEXT NOT NULL); CREATE TABLE asset_variants(asset_id TEXT NOT NULL,variant TEXT NOT NULL,path TEXT NOT NULL);'); sqlite.prepare('INSERT INTO media_objects(hash,path,byte_size,created_at) VALUES(?,?,?,?)').run(hash, relativePath, bytes.length, new Date().toISOString()); sqlite.prepare('INSERT INTO asset_variants(asset_id,variant,path) VALUES(?,?,?)').run('asset-smoke', 'display', relativePath); sqlite.close();
  await mkdir(join(sourceMedia, hash.slice(0, 2)), { recursive: true }); await writeFile(join(sourceMedia, relativePath), bytes); await backup(sourceDb, sourceMedia, backupDir); await restore(backupDir, restoredDb, restoredMedia); assert.deepEqual(await readFile(join(restoredMedia, relativePath)), bytes); const restored = new Database(restoredDb, { readonly: true }); assert.equal(restored.pragma('integrity_check', { simple: true }), 'ok'); assert.equal((restored.prepare('SELECT path FROM media_objects WHERE hash=?').get(hash) as { path: string }).path, relativePath); restored.close(); const manifest = JSON.parse(await readFile(`${restoredDb}.restore-manifest.json`, 'utf8')) as { media: Array<{ sha256: string }> }; assert.equal(manifest.media[0].sha256, hash); await assert.rejects(() => restore(backupDir, restoredDb, join(root, 'other-media')), /Refusing to overwrite/); console.log('backup smoke passed: SQLite integrity, media manifest checksum, restore no-overwrite');
 } finally { await rm(root, { recursive: true, force: true }); }
}
void main();
