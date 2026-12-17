import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import { createApp, createDatabase } from './app.js';

test('thumbnail batches enforce access, framing, and byte limits', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-thumbnails-'));
  const mediaRoot = join(dir, 'media');
  const db = createDatabase(join(dir, 'vault.sqlite'));
  const app = createApp(db, { mediaRoot, cacheRemote: false });
  const post = (path: string, body: unknown, cookie = '', vault = true) => app.request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(vault ? { 'X-Vault-Request': '1' } : {}), Cookie: cookie },
    body: JSON.stringify(body),
  });
  const stamp = new Date().toISOString();
  const insertAsset = (id: string, projectId: string, variant: 'thumbnail' | 'display' | null, bytes?: Buffer, placed = true) => {
    db.sqlite.prepare('INSERT INTO assets(id,project_id,name,status,uploader_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(id, projectId, id, 'media_ready', 'fixture', stamp, stamp);
    if (placed) db.sqlite.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(`item-${id}`, projectId, id, 0, 0, 10, 10, stamp, stamp);
    if (variant) {
      const path = `${id}.webp`;
      if (bytes) writeFileSync(join(mediaRoot, path), bytes);
      db.sqlite.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,created_at) VALUES(?,?,?,?,?,?)').run(`variant-${id}`, id, variant, path, bytes?.length ?? 1, stamp);
    }
  };
  try {
    const bootstrap = await post('/api/auth/bootstrap', { name: 'Lead', email: 'batch@test.dev', password: 'correct-horse-battery' });
    assert.equal(bootstrap.status, 200);
    const cookie = bootstrap.headers.get('set-cookie')!.split(';')[0];
    const createProject = async (name: string) => {
      const response = await post('/api/projects', { name }, cookie);
      assert.equal(response.status, 200);
      return z.object({ project: z.object({ id: z.string() }) }).parse(await response.json()).project.id;
    };
    const project = await createProject('First');
    const otherProject = await createProject('Other');
    const endpoint = `/api/projects/${project}/thumbnails`;
    const first = Buffer.from('thumbnail-one');
    const second = Buffer.from('thumbnail-two');
    insertAsset('first', project, 'thumbnail', first);
    insertAsset('second', project, 'thumbnail', second);
    insertAsset('foreign', otherProject, 'thumbnail', Buffer.from('foreign-secret'));
    insertAsset('display-only', project, 'display', Buffer.from('original-or-display'));
    insertAsset('missing-file', project, 'thumbnail');
    insertAsset('unplaced', project, 'thumbnail', Buffer.from('unplaced-secret'), false);
    insertAsset('empty', project, 'thumbnail', Buffer.alloc(0));
    db.sqlite.prepare('UPDATE asset_variants SET byte_size=? WHERE asset_id=?').run(100 * 1024 * 1024, 'missing-file');

    await t.test('returns only authorized thumbnail bytes with original request indices', async () => {
      const response = await post(endpoint, { assetIds: ['absent', 'foreign', 'first', 'display-only', 'missing-file', 'second', 'first', 'unplaced', 'empty'] }, cookie);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'application/octet-stream');
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      const expected = Buffer.concat([
        Buffer.from([0, 0, 0, 2, 0, 0, 0, first.length]), first,
        Buffer.from([0, 0, 0, 5, 0, 0, 0, second.length]), second,
        Buffer.from([0, 0, 0, 6, 0, 0, 0, first.length]), first,
      ]);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
      const empty = await post(endpoint, { assetIds: [] }, cookie);
      assert.equal(empty.status, 200);
      assert.equal((await empty.arrayBuffer()).byteLength, 0);
    });

    await t.test('requires a session, request origin marker, and project membership', async () => {
      assert.equal((await post(endpoint, { assetIds: ['first'] })).status, 401);
      assert.equal((await post(endpoint, { assetIds: ['first'] }, cookie, false)).status, 403);
      const share = await post(`/api/projects/${project}/shares`, {}, cookie);
      const token = z.object({ token: z.string() }).parse(await share.json()).token;
      const joined = await post('/api/share/join', { token, name: 'Client' });
      const guest = joined.headers.get('set-cookie')!.split(';')[0];
      assert.equal((await post(endpoint, { assetIds: ['first'] }, guest)).status, 200);
      assert.equal((await post(`/api/projects/${otherProject}/thumbnails`, { assetIds: ['foreign'] }, guest)).status, 403);
      assert.equal((await post(`/api/projects/${project}/shares/revoke`, {}, cookie)).status, 200);
      assert.equal((await post(endpoint, { assetIds: ['first'] }, guest)).status, 401);
    });

    await t.test('rejects invalid and oversized requests', async () => {
      assert.equal((await post(endpoint, { assetIds: Array(32).fill('first') }, cookie)).status, 200);
      assert.equal((await post(endpoint, { assetIds: Array(33).fill('first') }, cookie)).status, 400);
      assert.equal((await post(endpoint, { assetIds: [42] }, cookie)).status, 400);
      const tooLarge = await post(endpoint, { assetIds: ['x'.repeat(70 * 1024)] }, cookie);
      assert.equal(tooLarge.status, 413);
      assert.equal(tooLarge.headers.get('cache-control'), 'private, no-store');
    });

    await t.test('downscales aliased originals and skips corrupt images without blocking other thumbnails', async () => {
      const source = await sharp({ create: { width: 1280, height: 960, channels: 4, background: '#FF5500' } }).png().toBuffer();
      insertAsset('aliased', project, 'thumbnail', source);
      insertAsset('broken', project, 'thumbnail', Buffer.from('not an image'));
      insertAsset('display-aliased', project, 'thumbnail', source);
      const tooManyPixels = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="7000" height="7000"></svg>');
      insertAsset('huge-pixels', project, 'thumbnail', tooManyPixels);
      for (const [id, variant] of [['aliased', 'original'], ['broken', 'original'], ['display-aliased', 'display'], ['huge-pixels', 'original']] as const) {
        db.sqlite.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,created_at) VALUES(?,?,?,?,?,?)').run(`source-${id}`, id, variant, `${id}.webp`, source.length, stamp);
      }
      const response = await post(endpoint, { assetIds: ['broken', 'first', 'aliased', 'display-aliased', 'huge-pixels'] }, cookie);
      assert.equal(response.status, 200);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(bytes.readUInt32BE(0), 1);
      assert.equal(bytes.readUInt32BE(4), first.length);
      assert.deepEqual(bytes.subarray(8, 8 + first.length), first);
      let offset = 8 + first.length;
      for (const index of [2, 3]) {
        assert.equal(bytes.readUInt32BE(offset), index);
        const length = bytes.readUInt32BE(offset + 4);
        const image = bytes.subarray(offset + 8, offset + 8 + length);
        assert.notDeepEqual(image, source);
        const metadata = await sharp(image).metadata();
        assert.equal(metadata.format, 'webp');
        assert.equal(metadata.width, 640);
        assert.equal(metadata.height, 480);
        offset += 8 + length;
      }
      assert.equal(offset, bytes.length);
      const bigPath = join(mediaRoot, 'aliased.webp');
      truncateSync(bigPath, 25 * 1024 * 1024 + 1);
      assert.equal((await post(endpoint, { assetIds: ['aliased'] }, cookie)).status, 413);
    });

    await t.test('counts frame bytes and real file sizes toward an 8 MiB response cap', async () => {
      const cap = 8 * 1024 * 1024;
      insertAsset('large', project, 'thumbnail');
      const path = join(mediaRoot, 'large.webp');
      writeFileSync(path, '');
      truncateSync(path, cap - 8);
      const exact = await post(endpoint, { assetIds: ['large'] }, cookie);
      assert.equal(exact.status, 200);
      const bytes = Buffer.from(await exact.arrayBuffer());
      assert.equal(bytes.byteLength, cap);
      assert.equal(bytes.readUInt32BE(0), 0);
      assert.equal(bytes.readUInt32BE(4), cap - 8);
      assert.equal(bytes[cap - 1], 0);
      assert.equal((await post(endpoint, { assetIds: ['large', 'first'] }, cookie)).status, 413);
      truncateSync(path, cap);
      assert.equal((await post(endpoint, { assetIds: ['large'] }, cookie)).status, 413);
    });
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
