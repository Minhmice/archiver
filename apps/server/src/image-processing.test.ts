import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { migrate } from './db/migrate.js';
import { changedListeners } from './board.js';
import { hydrateAsset, maxBytes, saveUrl, validateUpload } from './ingest.js';

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'archiver-processing-'));
  const path = join(dir, 'db.sqlite');
  const open = () => {
    const sql = new Database(path);
    migrate(sql);
    return sql;
  };
  const sql = open();
  sql.prepare("INSERT INTO projects(id,name,created_at,updated_at) VALUES('p','Project','0','0')").run();
  for (const id of ['a', 'b', 'c', 'd', 'e']) {
    sql.prepare("INSERT INTO assets(id,project_id,name,status,uploader_id,created_at,updated_at) VALUES(?,'p',?,'source_only','user','0','0')").run(id, id);
  }
  return { dir, root: join(dir, 'media'), sql, open };
}

test('processing cache survives restart, shares optimize and normal variants, and repairs missing blobs', async () => {
  const { dir, root, sql, open } = fixture();
  let reopened: Database.Database | undefined;
  try {
    const image = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#45a9d8' } }).png().toBuffer();
    await hydrateAsset(sql, root, 'a', image, 'optimize');
    const variants = (db: Database.Database, id: string) => db.prepare('SELECT variant,path FROM asset_variants WHERE asset_id=? ORDER BY variant').all(id) as Array<{ variant: string; path: string }>;
    const initial = variants(sql, 'a');
    assert.deepEqual(initial.map(v => v.variant), ['display', 'thumbnail', 'thumbnail_128', 'thumbnail_320', 'thumbnail_64']);
    const cacheCount = sql.prepare('SELECT COUNT(*) AS count FROM image_processing_cache').get() as { count: number };
    assert.equal(cacheCount.count, 1);
    sql.close();
    reopened = open();
    await hydrateAsset(reopened, root, 'b', image, 'normal');
    const normal = variants(reopened, 'b');
    assert.deepEqual(normal.filter(v => v.variant !== 'original'), initial);
    const original = normal.find(v => v.variant === 'original')!;
    assert.deepEqual(readFileSync(join(root, original.path)), image);
    const normalAsset = reopened.prepare('SELECT media_hash FROM assets WHERE id=?').get('b') as { media_hash: string };
    assert.equal(normalAsset.media_hash, createHash('sha256').update(image).digest('hex'));
    const missing = initial.find(v => v.variant === 'thumbnail_128')!;
    unlinkSync(join(root, missing.path));
    await hydrateAsset(reopened, root, 'c', image, 'optimize');
    assert.deepEqual(variants(reopened, 'c'), initial);
    assert.ok(readFileSync(join(root, missing.path)).length > 0);
    const display = initial.find(v => v.variant === 'display')!;
    const damaged = readFileSync(join(root, display.path));
    writeFileSync(join(root, display.path), Buffer.alloc(damaged.length, 0x12));
    await hydrateAsset(reopened, root, 'd', image, 'optimize');
    assert.deepEqual(readFileSync(join(root, display.path)), damaged);
    await hydrateAsset(reopened, root, 'b', image, 'optimize');
    assert.deepEqual(variants(reopened, 'b'), normal);
    reopened.prepare('UPDATE image_processing_cache SET pipeline_version=0,width=123').run();
    await hydrateAsset(reopened, root, 'e', image, 'optimize');
    const regenerated = reopened.prepare("SELECT width,height FROM assets WHERE id='e'").get() as { width: number; height: number };
    assert.deepEqual(regenerated, { width: 900, height: 600 });
    const versions = reopened.prepare('SELECT COUNT(*) AS n FROM image_processing_cache').get() as { n: number };
    assert.equal(versions.n, 2);
  } finally {
    if (sql.open) sql.close();
    if (reopened?.open) reopened.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hydrate callbacks and media writes roll back together; retries commit once', async () => {
  const { dir, root, sql } = fixture();
  let publications = 0;
  const listener = () => { publications++; };
  changedListeners.add(listener);
  try {
    sql.exec('CREATE TABLE queue_fixture(id TEXT PRIMARY KEY); INSERT INTO queue_fixture VALUES(\'pending\')');
    const image = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#44cc88' } }).png().toBuffer();
    await assert.rejects(hydrateAsset(sql, root, 'a', image, 'normal', {
      beforeCommit: () => { sql.prepare("DELETE FROM assets WHERE id='a'").run(); },
      afterCommit: () => assert.fail('missing asset must not finalize'),
    }), (error: unknown) => typeof error === 'object' && error !== null && 'status' in error && error.status === 404);
    const beforeCommit = () => {
      assert.equal(sql.inTransaction, true);
      sql.prepare("DELETE FROM queue_fixture WHERE id='pending'").run();
    };
    const afterCommit = () => {
      assert.equal(sql.inTransaction, true);
      const asset = sql.prepare("SELECT status FROM assets WHERE id='a'").get() as { status: string };
      assert.equal(asset.status, 'media_ready');
      throw new Error('placement failed');
    };
    await assert.rejects(hydrateAsset(sql, root, 'a', image, 'normal', { beforeCommit, afterCommit }), /placement failed/);
    const pending = sql.prepare('SELECT COUNT(*) AS n FROM queue_fixture').get() as { n: number };
    const variants = sql.prepare('SELECT COUNT(*) AS n FROM asset_variants').get() as { n: number };
    const cache = sql.prepare('SELECT COUNT(*) AS n FROM image_processing_cache').get() as { n: number };
    const asset = sql.prepare("SELECT status FROM assets WHERE id='a'").get() as { status: string };
    assert.equal(pending.n, 1);
    assert.equal(variants.n, 0);
    assert.equal(cache.n, 0);
    assert.equal(asset.status, 'source_only');
    assert.equal(publications, 0);
    await hydrateAsset(sql, root, 'a', image, 'normal', { beforeCommit, afterCommit: () => assert.equal(sql.inTransaction, true) });
    const remaining = sql.prepare('SELECT COUNT(*) AS n FROM queue_fixture').get() as { n: number };
    assert.equal(remaining.n, 0);
    assert.equal(publications, 1);
    await assert.rejects(hydrateAsset(sql, root, 'missing', image, 'normal', { afterCommit: () => assert.fail('missing asset must not finalize') }), (error: unknown) => typeof error === 'object' && error !== null && 'status' in error && error.status === 404);
  } finally {
    changedListeners.delete(listener);
    sql.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('preview arrives before final commit and callback failures stop hydration', async () => {
  const { dir, root, sql } = fixture();
  try {
    const image = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#336699' } }).png().toBuffer();
    const received = Promise.withResolvers<{ path: string; width: number; height: number }>();
    const release = Promise.withResolvers<void>();
    let committed = false;
    const hydration = hydrateAsset(sql, root, 'a', image, 'normal', {
      onPreview: async (blob, width, height) => { received.resolve({ path: blob.path, width, height }); await release.promise; },
      afterCommit: () => { committed = true; },
    });
    const preview = await Promise.race([received.promise, hydration.then(() => { throw new Error('Hydration finished without a preview'); })]);
    try {
      assert.equal(preview.width, 640);
      assert.equal(preview.height, 427);
      const metadata = await sharp(join(root, preview.path)).metadata();
      assert.equal(metadata.width, preview.width);
      assert.equal(metadata.height, preview.height);
      assert.equal(committed, false);
      const status = sql.prepare("SELECT status FROM assets WHERE id='a'").get() as { status: string };
      assert.equal(status.status, 'source_only');
    } finally {
      release.resolve();
      await hydration;
    }
    assert.equal(committed, true);
    const saved = sql.prepare("SELECT path FROM asset_variants WHERE asset_id='a' AND variant='thumbnail'").get() as { path: string };
    assert.equal(saved.path, preview.path);
    let reused: string | undefined;
    await hydrateAsset(sql, root, 'b', image, 'optimize', { onPreview: async blob => { reused = blob.path; } });
    assert.equal(reused, preview.path);
    const different = await sharp({ create: { width: 120, height: 80, channels: 3, background: '#997733' } }).png().toBuffer();
    await assert.rejects(hydrateAsset(sql, root, 'c', different, 'normal', { onPreview: async () => { throw new Error('preview denied'); } }), /preview denied/);
    const denied = sql.prepare("SELECT status FROM assets WHERE id='c'").get() as { status: string };
    assert.equal(denied.status, 'source_only');
  } finally {
    sql.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('upload validation rejects malicious SVG, invalid pixels, truncated data, and oversized files', async () => {
  const png = await sharp({ create: { width: 120, height: 80, channels: 3, background: '#ff7700' } }).png().toBuffer();
  await validateUpload(png);
  await validateUpload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#ff7700"/></svg>'));
  const unsafe = [
    Buffer.alloc(0),
    Buffer.alloc(maxBytes + 1),
    Buffer.from('not an image'),
    png.subarray(0, Math.floor(png.length / 2)),
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100000" height="100000"/>'),
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>'),
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg" width="10" height="10"><s:script>alert(1)</s:script></svg>'),
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="&#x68;ttps://example.com/x.png"/></svg>'),
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><style>@import "https://example.com/x.css"</style></svg>'),
  ];
  for (const bytes of unsafe) await assert.rejects(validateUpload(bytes));
  await validateUpload(png);
});

test('animated display retains frames while concurrent duplicate processing remains idempotent', async () => {
  const { dir, root, sql } = fixture();
  try {
    const pixels = Buffer.alloc(40 * 80 * 3);
    for (let i = 0; i < pixels.length; i += 3) pixels[i < pixels.length / 2 ? i : i + 2] = 255;
    const frames = await sharp(pixels, { raw: { width: 40, height: 80, pageHeight: 40, channels: 3 } }).gif({ delay: [80, 120], loop: 0 }).toBuffer();
    const source = await sharp(frames, { animated: true }).metadata();
    assert.equal(source.pages, 2);
    await Promise.all([
      hydrateAsset(sql, root, 'a', frames, 'normal'),
      hydrateAsset(sql, root, 'b', frames, 'optimize'),
    ]);
    const display = sql.prepare("SELECT path FROM asset_variants WHERE asset_id='b' AND variant='display'").get() as { path: string };
    const output = await sharp(readFileSync(join(root, display.path)), { animated: true }).metadata();
    assert.equal(output.pages, 2);
    assert.equal(output.format, 'webp');
    const rows = sql.prepare("SELECT asset_id,variant,path FROM asset_variants WHERE asset_id IN ('a','b') AND variant != 'original' ORDER BY variant,asset_id").all() as Array<{ asset_id: string; variant: string; path: string }>;
    for (let i = 0; i < rows.length; i += 2) {
      assert.equal(rows[i].variant, rows[i + 1].variant);
      assert.equal(rows[i].path, rows[i + 1].path);
    }
    const cache = sql.prepare('SELECT COUNT(*) AS n FROM image_processing_cache').get() as { n: number };
    assert.equal(cache.n, 1);
  } finally {
    sql.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lightweight URL save does not construct a board', () => {
  const { dir, sql } = fixture();
  try {
    sql.prepare("INSERT INTO project_members(project_id,user_id,role,created_at) VALUES('p','user','lead','0')").run();
    const actor = { id: 'user', name: 'Lead', role: 'lead' as const, guest: false };
    const lightweight = saveUrl(sql, 'p', actor, { url: 'https://example.com/one.png', mode: 'normal', commandId: 'url-one' }, true);
    assert.deepEqual(lightweight.result, { ok: true });
    const legacy = saveUrl(sql, 'p', actor, { url: 'https://example.com/two.png', mode: 'normal', commandId: 'url-two' });
    assert.ok('board' in legacy.result && legacy.result.board);
    assert.equal(legacy.result.board.items.length, 2);
  } finally {
    sql.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
