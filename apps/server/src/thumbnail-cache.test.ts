import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, promises as fs, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import sharp from 'sharp';
import { openDatabase } from './db/client.js';
import { migrate } from './db/migrate.js';
import { storeBlob } from './ingest.js';
import { resourceBudget } from './resources.js';
import { thumbnailBatch } from './thumbnails.js';

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'vault-thumbnail-cache-'));
  const root = join(dir, 'media');
  const db = openDatabase(join(dir, 'vault.sqlite'));
  migrate(db.sqlite);
  const sql = db.sqlite;
  const asset = (id: string, project: string, path: string, size: 64 | 128 | 320 = 64) => {
    sql.prepare('INSERT INTO assets(id,project_id,name,status,uploader_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(id, project, id, 'media_ready', 'test', 'now', 'now');
    sql.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(`item-${id}`, project, id, 0, 0, 10, 10, 'now', 'now');
    sql.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,created_at) VALUES(?,?,?,?,?,?)').run(`variant-${id}`, id, `thumbnail_${size}`, path, 1, 'now');
  };
  const blob = async (bytes: Buffer, target = root) => {
    const result = await storeBlob(target, bytes);
    sql.prepare('INSERT OR IGNORE INTO media_objects(hash,path,byte_size,created_at) VALUES(?,?,?,?)').run(result.hash, result.path, result.byteSize, 'now');
    return result.path;
  };
  const batch = (project: string, ids: string[], signal = new AbortController().signal, size: 64 | 128 | 320 = 64, target = root) => thumbnailBatch(sql, target, project, ids, signal, size);
  return { dir, root, db, sql, asset, blob, batch, close: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

function frames(result: Uint8Array) {
  const bytes = Buffer.from(result.buffer, result.byteOffset, result.byteLength);
  const output: Array<{ index: number; bytes: Buffer }> = [];
  for (let offset = 0; offset < bytes.length;) {
    const index = bytes.readUInt32BE(offset);
    const size = bytes.readUInt32BE(offset + 4);
    output.push({ index, bytes: bytes.subarray(offset + 8, offset + 8 + size) });
    offset += 8 + size;
  }
  return output;
}

test('immutable reads coalesce across requests; one abort does not cancel another', { timeout: 10000 }, async t => {
  const f = fixture();
  const started = Promise.withResolvers<void>();
  const unblock = Promise.withResolvers<void>();
  let first: Promise<Uint8Array<ArrayBuffer>> | undefined;
  let second: Promise<Uint8Array<ArrayBuffer>> | undefined;
  try {
    const bytes = Buffer.from('coalesced small thumbnail');
    const path = await f.blob(bytes);
    f.asset('a', 'project', path, 320);
    f.asset('b', 'project', path, 64);
    const original = fs.open.bind(fs);
    let opens = 0;
    t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
      if (String(args[0]) === join(f.root, path)) {
        opens++;
        started.resolve();
        await unblock.promise;
      }
      return original(...args);
    });
    const controller = new AbortController();
    first = f.batch('project', ['a'], controller.signal, 320);
    await started.promise;
    second = f.batch('project', ['b', 'b']);
    await setImmediate();
    const aborted = assert.rejects(first, { name: 'AbortError' });
    controller.abort();
    await aborted;
    unblock.resolve();
    assert.deepEqual(frames(await second), [{ index: 0, bytes }, { index: 1, bytes }]);
    assert.equal(opens, 1);
  } finally {
    unblock.resolve();
    if (first) await first.catch(() => undefined);
    if (second) await second.catch(() => undefined);
    t.mock.restoreAll();
    f.close();
  }
});

test('cache is scoped, checks current placement, replacement and missing files', { timeout: 10000 }, async t => {
  if (resourceBudget().thumbnailBytes === 0) return t.skip('thumbnail cache disabled under memory pressure');
  const f = fixture();
  try {
    const bytes = await sharp({ create: { width: 3, height: 3, channels: 3, background: '#f80' } }).webp().toBuffer();
    const path = await f.blob(bytes);
    const otherRoot = join(f.dir, 'other-media');
    await f.blob(bytes, otherRoot);
    f.asset('a', 'first', path);
    f.asset('b', 'second', path);
    const original = fs.open.bind(fs);
    let opens = 0;
    t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => { opens++; return original(...args); });
    assert.deepEqual(frames(await f.batch('first', ['a'])), [{ index: 0, bytes }]);
    assert.deepEqual(frames(await f.batch('first', ['a'])), [{ index: 0, bytes }]);
    assert.equal(opens, 1);
    assert.deepEqual(frames(await f.batch('second', ['b'])), [{ index: 0, bytes }]);
    assert.deepEqual(frames(await f.batch('first', ['a'], undefined, 64, otherRoot)), [{ index: 0, bytes }]);
    assert.equal(opens, 3);
    assert.deepEqual(frames(await f.batch('first', ['b'])), []);
    f.sql.prepare('DELETE FROM board_items WHERE asset_id=?').run('a');
    assert.deepEqual(frames(await f.batch('first', ['a'])), []);
    f.sql.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('new-item', 'first', 'a', 0, 0, 10, 10, 'now', 'now');
    unlinkSync(join(f.root, path));
    assert.deepEqual(frames(await f.batch('first', ['a'])), []);
    const changed = await sharp({ create: { width: 5, height: 5, channels: 3, background: '#08f' } }).webp().toBuffer();
    writeFileSync(join(f.root, path), changed);
    assert.deepEqual(frames(await f.batch('first', ['a'])), [{ index: 0, bytes: changed }]);
    const afterMismatch = opens;
    assert.deepEqual(frames(await f.batch('first', ['a'])), [{ index: 0, bytes: changed }]);
    assert.equal(opens, afterMismatch + 1, 'hash mismatch must never enter immutable cache');
  } finally {
    t.mock.restoreAll();
    f.close();
  }
});

test('mutable thumbnail paths are read again after replacement', { timeout: 10000 }, async t => {
  const f = fixture();
  try {
    await f.blob(Buffer.from('seed'));
    const path = join(f.root, 'mutable.webp');
    const originalBytes = Buffer.from('first version');
    const replacementBytes = Buffer.from('replacement version');
    writeFileSync(path, originalBytes);
    f.asset('mutable', 'project', 'mutable.webp');
    const original = fs.open.bind(fs);
    let opens = 0;
    t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => { opens++; return original(...args); });
    assert.deepEqual(frames(await f.batch('project', ['mutable'])), [{ index: 0, bytes: originalBytes }]);
    writeFileSync(path, replacementBytes);
    assert.deepEqual(frames(await f.batch('project', ['mutable'])), [{ index: 0, bytes: replacementBytes }]);
    assert.equal(opens, 2);
  } finally {
    t.mock.restoreAll();
    f.close();
  }
});

test('parallel reads recheck earlier assets when hydration or deletion races', { timeout: 10000 }, async t => {
  const f = fixture();
  const started = Promise.withResolvers<void>();
  const unblock = Promise.withResolvers<void>();
  let pending: Promise<Uint8Array<ArrayBuffer>> | undefined;
  try {
    const oldBytes = Buffer.from('old thumbnail');
    const newBytes = Buffer.from('new thumbnail');
    const slowBytes = Buffer.from('slow thumbnail');
    const oldPath = await f.blob(oldBytes);
    const newPath = await f.blob(newBytes);
    const slowPath = await f.blob(slowBytes);
    f.asset('old', 'project', oldPath);
    f.asset('slow', 'project', slowPath);
    const original = fs.open.bind(fs);
    t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
      if (String(args[0]) === join(f.root, slowPath)) { started.resolve(); await unblock.promise; }
      return original(...args);
    });
    pending = f.batch('project', ['old', 'slow', 'old']);
    await started.promise;
    f.sql.prepare("UPDATE asset_variants SET path=? WHERE asset_id='old' AND variant='thumbnail_64'").run(newPath);
    f.sql.prepare("DELETE FROM board_items WHERE asset_id='slow'").run();
    unblock.resolve();
    assert.deepEqual(frames(await pending), [{ index: 0, bytes: newBytes }, { index: 2, bytes: newBytes }]);
  } finally {
    unblock.resolve();
    if (pending) await pending.catch(() => undefined);
    t.mock.restoreAll();
    f.close();
  }
});

test('concurrent requests share the global read limit', { timeout: 10000 }, async t => {
  const f = fixture();
  const limit = resourceBudget().reads;
  const full = Promise.withResolvers<void>();
  const releases: Array<() => void> = [];
  const batches: Array<Promise<Uint8Array<ArrayBuffer>>> = [];
  let openCount = 0;
  let releaseAll = false;
  try {
    for (let i = 0; i < limit + 2; i++) {
      const path = await f.blob(Buffer.from(`global-read-${i}`));
      f.asset(`asset-${i}`, 'project', path);
    }
    const original = fs.open.bind(fs);
    t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
      openCount++;
      const gate = Promise.withResolvers<void>();
      releases.push(gate.resolve);
      if (openCount === limit) full.resolve();
      if (!releaseAll) await gate.promise;
      return original(...args);
    });
    const left = Array.from({ length: Math.ceil((limit + 2) / 2) }, (_, index) => `asset-${index}`);
    const right = Array.from({ length: Math.floor((limit + 2) / 2) }, (_, index) => `asset-${index + left.length}`);
    batches.push(f.batch('project', left), f.batch('project', right));
    await full.promise;
    await setImmediate();
    assert.equal(openCount, limit);
    releaseAll = true;
    for (const release of releases) release();
    const results = await Promise.all(batches);
    assert.deepEqual(frames(results[0]), left.map((_, index) => ({ index, bytes: Buffer.from(`global-read-${index}`) })));
    assert.deepEqual(frames(results[1]), right.map((_, index) => ({ index, bytes: Buffer.from(`global-read-${index + left.length}`) })));
  } finally {
    releaseAll = true;
    for (const release of releases) release();
    await Promise.allSettled(batches);
    t.mock.restoreAll();
    f.close();
  }
});

test('coalescing promotes a queued read when 64px request joins', { timeout: 10000 }, async t => {
  if (resourceBudget().batches < 3) return t.skip('three concurrent batches unavailable under memory pressure');
  const f = fixture();
  const limit = resourceBudget().reads;
  const full = Promise.withResolvers<void>();
  const sharedStarted = Promise.withResolvers<void>();
  const gates: Array<() => void> = [];
  const batches: Array<Promise<Uint8Array<ArrayBuffer>>> = [];
  let opened = 0;
  let releaseAll = false;
  try {
    const blockers: string[] = [];
    for (let i = 0; i < limit; i++) {
      const path = await f.blob(Buffer.from(`block-${i}`));
      f.asset(`block-${i}`, 'project', path, 320);
      blockers.push(`block-${i}`);
    }
    const sharedPath = await f.blob(Buffer.from('shared-queued-thumbnail'));
    f.asset('shared-low', 'project', sharedPath, 320);
    f.asset('shared-high', 'project', sharedPath, 64);
    const original = fs.open.bind(fs);
    t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
      opened++;
      const gate = Promise.withResolvers<void>();
      gates.push(gate.resolve);
      if (opened === limit) full.resolve();
      if (String(args[0]) === join(f.root, sharedPath)) sharedStarted.resolve();
      if (!releaseAll) await gate.promise;
      return original(...args);
    });
    batches.push(f.batch('project', blockers, undefined, 320));
    await full.promise;
    batches.push(f.batch('project', ['shared-low'], undefined, 320));
    await setImmediate();
    batches.push(f.batch('project', ['shared-high']));
    await setImmediate();
    gates[0]();
    await sharedStarted.promise;
    assert.equal(opened, limit + 1);
    releaseAll = true;
    for (const release of gates) release();
    const [, low, high] = await Promise.all(batches);
    assert.deepEqual(frames(low), [{ index: 0, bytes: Buffer.from('shared-queued-thumbnail') }]);
    assert.deepEqual(frames(high), [{ index: 0, bytes: Buffer.from('shared-queued-thumbnail') }]);
    assert.equal(opened, limit + 1);
  } finally {
    releaseAll = true;
    for (const release of gates) release();
    await Promise.allSettled(batches);
    t.mock.restoreAll();
    f.close();
  }
});

test('64px reads bypass queued larger reads, and aborted queued reads never open', { timeout: 10000 }, async t => {
  const f = fixture();
  const limit = resourceBudget().reads;
  const full = Promise.withResolvers<void>();
  const priorityStarted = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const gates: Array<() => void> = [];
  let closed = 0;
  let opened = 0;
  let activeStarted = 0;
  let releaseAll = false;
  let low: Promise<Uint8Array<ArrayBuffer>> | undefined;
  let high: Promise<Uint8Array<ArrayBuffer>> | undefined;
  try {
    const paths: string[] = [];
    for (let i = 0; i < limit + 4; i++) {
      const path = await f.blob(Buffer.from(`queue-thumbnail-${i}`));
      paths.push(path);
      f.asset(`low-${i}`, 'project', path, 320);
    }
    const highPath = await f.blob(Buffer.from('priority-thumbnail'));
    f.asset('high', 'project', highPath, 64);
    const original = fs.open.bind(fs);
    t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
      opened++;
      const index = ++activeStarted;
      const gate = Promise.withResolvers<void>();
      gates.push(gate.resolve);
      if (index === limit) full.resolve();
      if (String(args[0]) === join(f.root, highPath)) priorityStarted.resolve();
      if (!releaseAll) await gate.promise;
      const handle = await original(...args);
      const close = handle.close.bind(handle);
      handle.close = async () => {
        try { await close(); } finally { if (++closed === opened && releaseAll) released.resolve(); }
      };
      return handle;
    });
    const controller = new AbortController();
    low = f.batch('project', paths.map((_, index) => `low-${index}`), controller.signal, 320);
    await full.promise;
    high = f.batch('project', ['high']);
    await setImmediate();
    gates[0]();
    await priorityStarted.promise;
    assert.equal(opened, limit + 1);
    const aborted = assert.rejects(low, { name: 'AbortError' });
    controller.abort();
    await aborted;
    releaseAll = true;
    for (const release of gates) release();
    assert.deepEqual(frames(await high), [{ index: 0, bytes: Buffer.from('priority-thumbnail') }]);
    if (closed !== opened) await released.promise;
    assert.equal(opened, limit + 1);
  } finally {
    releaseAll = true;
    for (const release of gates) release();
    if (low) await low.catch(() => undefined);
    if (high) await high.catch(() => undefined);
    if (closed !== opened) await released.promise;
    t.mock.restoreAll();
    f.close();
  }
});
