import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createApp, createDatabase } from './app.js';
import { hydrateAsset, openMedia, sizedThumbnailPath } from './ingest.js';
import { thumbnailBatch } from './thumbnails.js';

test('thumbnail pyramid persists, backfills, respects access and tracks changed media', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-pyramid-'));
  const mediaRoot = join(dir, 'media');
  const db = createDatabase(join(dir, 'vault.sqlite'));
  const app = createApp(db, { mediaRoot, cacheRemote: false });
  const post = (path: string, body: unknown, cookie = '') => app.request(`http://localhost${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vault-Request': '1', Cookie: cookie }, body: JSON.stringify(body),
  });
  const get = (path: string, cookie = '') => app.request(`http://localhost${path}`, { headers: { Cookie: cookie } });
  const image = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
  const dimensions = async (bytes: Buffer, width: number, height: number) => {
    const metadata = await sharp(bytes).metadata();
    assert.equal(metadata.format, 'webp');
    assert.equal(metadata.width, width);
    assert.equal(metadata.height, height);
  };
  const frame = async (response: Response) => {
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.readUInt32BE(0), 0);
    assert.equal(bytes.readUInt32BE(4), bytes.length - 8);
    return bytes.subarray(8);
  };
  try {
    const login = await post('/api/auth/bootstrap', { name: 'Lead', email: 'pyramid@test.dev', password: 'correct-horse-battery' });
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const projectResponse = await post('/api/projects', { name: 'Pyramid' }, cookie);
    const { project: { id: project } } = await projectResponse.json() as { project: { id: string } };
    const endpoint = `/api/projects/${project}/thumbnails`;
    const url = (assetId: string, query = 'variant=thumbnail') => `/api/projects/${project}/media/${assetId}?${query}`;
    const variants = (assetId: string) => db.sqlite.prepare('SELECT variant,path,width,height FROM asset_variants WHERE asset_id=? ORDER BY variant').all(assetId) as Array<{ variant: string; path: string; width: number; height: number }>;

    const original = await image(1200, 800, '#ff3300');
    const form = new FormData();
    form.set('file', new File([new Uint8Array(original)], 'photo.png', { type: 'image/png' }));
    form.set('mode', 'normal');
    form.set('commandId', 'upload-pyramid');
    const uploaded = await app.request(`http://localhost/api/projects/${project}/uploads`, { method: 'POST', headers: { 'X-Vault-Request': '1', Cookie: cookie }, body: form });
    assert.equal(uploaded.status, 200);
    const uploadBoard = await uploaded.json() as { board: { items: Array<{ id: string; assetId: string }> } };
    const { id: itemId, assetId } = uploadBoard.board.items[0];
    assert.deepEqual(variants(assetId).map(row => row.variant), ['display', 'original', 'thumbnail', 'thumbnail_128', 'thumbnail_320', 'thumbnail_64']);
    assert.deepEqual(Buffer.from(await (await get(url(assetId, 'variant=original'), cookie)).arrayBuffer()), original);
    for (const [size, height] of [[64, 43], [128, 85], [320, 214]] as const) {
      const response = await get(url(assetId, `variant=thumbnail&size=${size}`), cookie);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      const bytes = Buffer.from(await response.arrayBuffer());
      await dimensions(bytes, size, height);
      assert.deepEqual(await frame(await post(endpoint, { assetIds: [assetId], size }, cookie)), bytes);
      const row = variants(assetId).find(entry => entry.variant === `thumbnail_${size}`)!;
      assert.equal(row.width, size);
      assert.equal(row.height, height);
      assert.deepEqual(readFileSync(join(mediaRoot, row.path)), bytes);
    }
    const legacy = Buffer.from(await (await get(url(assetId), cookie)).arrayBuffer());
    await dimensions(legacy, 640, 427);
    assert.deepEqual(await frame(await post(endpoint, { assetIds: [assetId] }, cookie)), legacy);
    const reopened = createDatabase(join(dir, 'vault.sqlite'));
    try {
      const restarted = createApp(reopened, { mediaRoot, cacheRemote: false });
      const persisted = await restarted.request(`http://localhost${url(assetId, 'variant=thumbnail&size=320')}`, { headers: { Cookie: cookie } });
      assert.equal(persisted.status, 200);
      await dimensions(Buffer.from(await persisted.arrayBuffer()), 320, 214);
    } finally { reopened.close(); }

    for (const size of [0, 1, 65, 640, -64, 64.5, '64', null]) {
      assert.equal((await post(endpoint, { assetIds: [assetId], size }, cookie)).status, 400, String(size));
    }
    for (const size of ['0', '65', '640', '-64', '64.5', 'hello', '']) {
      assert.equal((await get(url(assetId, `variant=thumbnail&size=${size}`), cookie)).status, 400, size);
    }
    assert.equal((await get(url(assetId, 'variant=display&size=320'), cookie)).status, 400);
    assert.equal((await get(url(assetId, 'variant=thumbnail&size=64&size=128'), cookie)).status, 400);
    assert.equal((await get(url(assetId, 'variant=thumbnail&size=320'))).status, 401);
    const share = await post(`/api/projects/${project}/shares`, {}, cookie);
    const { token } = await share.json() as { token: string };
    const joined = await post('/api/share/join', { token, name: 'Client' });
    const guest = joined.headers.get('set-cookie')!.split(';')[0];
    const guestMedia = await get(url(assetId, 'variant=thumbnail&size=320'), guest);
    assert.equal(guestMedia.status, 200);
    await guestMedia.body!.cancel();
    assert.equal((await post(endpoint, { assetIds: [assetId], size: 320 }, guest)).status, 200);
    const foreignProject = await post('/api/projects', { name: 'Other' }, cookie);
    const { project: { id: otherProject } } = await foreignProject.json() as { project: { id: string } };
    assert.equal((await get(`/api/projects/${otherProject}/media/${assetId}?variant=thumbnail&size=320`, guest)).status, 403);
    assert.equal((await get(`/api/projects/${otherProject}/media/${assetId}?variant=thumbnail&size=320`, cookie)).status, 404);
    const foreignBatch = await post(`/api/projects/${otherProject}/thumbnails`, { assetIds: [assetId], size: 320 }, cookie);
    assert.equal(foreignBatch.status, 200);
    assert.equal((await foreignBatch.arrayBuffer()).byteLength, 0);
    const inFlightGuest = get(url(assetId, 'variant=thumbnail&size=320'), guest);
    db.sqlite.prepare('UPDATE share_tokens SET revoked_at=? WHERE project_id=?').run(new Date().toISOString(), project);
    assert.equal((await inFlightGuest).status, 401);
    assert.equal((await post(endpoint, { assetIds: [assetId], size: 320 }, guest)).status, 401);

    const stamp = new Date().toISOString();
    const thumbnail640 = await sharp(await image(640, 960, '#00aaff')).resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    writeFileSync(join(mediaRoot, 'legacy.webp'), thumbnail640);
    db.sqlite.prepare('INSERT INTO assets(id,project_id,name,status,uploader_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('legacy', project, 'Legacy', 'media_ready', 'fixture', stamp, stamp);
    db.sqlite.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('legacy-item', project, 'legacy', 0, 0, 10, 10, stamp, stamp);
    db.sqlite.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,created_at) VALUES(?,?,?,?,?,?)').run('legacy-thumb', 'legacy', 'thumbnail', 'legacy.webp', thumbnail640.length, stamp);
    db.sqlite.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,created_at) VALUES(?,?,?,?,?,?)').run('legacy-original', 'legacy', 'original', 'missing-original.png', 1, stamp);
    const requests = Array.from({ length: 6 }, () => get(url('legacy', 'variant=thumbnail&size=128'), cookie));
    const responses = await Promise.all(requests);
    const generated = await Promise.all(responses.map(async response => { assert.equal(response.status, 200); return Buffer.from(await response.arrayBuffer()); }));
    for (const bytes of generated) { await dimensions(bytes, 85, 128); assert.deepEqual(bytes, generated[0]); }
    assert.equal(variants('legacy').filter(row => row.variant === 'thumbnail_128').length, 1);
    unlinkSync(join(mediaRoot, 'legacy.webp'));
    assert.deepEqual(await frame(await post(endpoint, { assetIds: ['legacy'], size: 128 }, cookie)), generated[0]);
    const fallback = await image(480, 240, '#bb33aa');
    writeFileSync(join(mediaRoot, 'fallback.png'), fallback);
    db.sqlite.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,created_at) VALUES(?,?,?,?,?,?)').run('legacy-display', 'legacy', 'display', 'fallback.png', fallback.length, stamp);
    const fallbackResponse = await get(url('legacy', 'variant=thumbnail&size=320'), cookie);
    assert.equal(fallbackResponse.status, 200);
    await dimensions(Buffer.from(await fallbackResponse.arrayBuffer()), 320, 160);

    db.sqlite.prepare('INSERT INTO assets(id,project_id,name,status,uploader_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('purged', project, 'Purged', 'media_ready', 'fixture', stamp, stamp);
    db.sqlite.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('purged-item', project, 'purged', 0, 0, 10, 10, stamp, stamp);
    db.sqlite.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,created_at) VALUES(?,?,?,?,?,?)').run('purged-display', 'purged', 'display', 'fallback.png', fallback.length, stamp);
    const pending = get(url('purged', 'variant=thumbnail&size=64'), cookie);
    db.sqlite.prepare('DELETE FROM board_items WHERE id=?').run('purged-item');
    assert.equal((await pending).status, 404);
    assert.equal(variants('purged').filter(row => row.variant === 'thumbnail_64').length, 0);
    assert.equal((await post(endpoint, { assetIds: ['purged'], size: 64 }, cookie)).status, 200);
    assert.equal((await (await post(endpoint, { assetIds: ['purged'], size: 64 }, cookie)).arrayBuffer()).byteLength, 0);
    const racingSource = await image(240, 480, '#ccbb11');
    writeFileSync(join(mediaRoot, 'racing.png'), racingSource);
    db.sqlite.prepare('INSERT INTO assets(id,project_id,name,status,uploader_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('racing', project, 'Racing', 'media_ready', 'fixture', stamp, stamp);
    db.sqlite.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('racing-item', project, 'racing', 0, 0, 10, 10, stamp, stamp);
    db.sqlite.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,created_at) VALUES(?,?,?,?,?,?)').run('racing-display', 'racing', 'display', 'fallback.png', fallback.length, stamp);
    const generating = sizedThumbnailPath(db.sqlite, mediaRoot, 'racing', 64, new AbortController().signal);
    db.sqlite.prepare("UPDATE asset_variants SET path=?,byte_size=? WHERE asset_id='racing' AND variant='display'").run('racing.png', racingSource.length);
    const racingPath = await generating;
    assert.ok(racingPath);
    await dimensions(readFileSync(join(mediaRoot, racingPath)), 32, 64);
    assert.equal(variants('racing').find(row => row.variant === 'thumbnail_64')!.path, racingPath);

    const small = await image(80, 160, '#00ff00');
    const urlAssetResponse = await post(`/api/projects/${project}/urls`, { url: 'https://example.com/reference.png', mode: 'normal', commandId: 'url-pyramid' }, cookie);
    const urlBoard = await urlAssetResponse.json() as { board: { items: Array<{ assetId: string; sourceUrl: string | null }> } };
    const urlAsset = urlBoard.board.items.find(item => item.sourceUrl === 'https://example.com/reference.png')!.assetId;
    await hydrateAsset(db.sqlite, mediaRoot, urlAsset, small, 'normal');
    assert.equal(variants(urlAsset).filter(row => row.variant.startsWith('thumbnail_')).length, 3);
    await dimensions(Buffer.from(await (await get(url(urlAsset, 'variant=thumbnail&size=320'), cookie)).arrayBuffer()), 80, 160);
    await dimensions(Buffer.from(await (await get(url(urlAsset, 'variant=thumbnail&size=64'), cookie)).arrayBuffer()), 32, 64);
    const before = Buffer.from(await (await get(url(assetId, 'variant=thumbnail&size=128'), cookie)).arrayBuffer());
    await hydrateAsset(db.sqlite, mediaRoot, assetId, await image(1200, 800, '#0000ff'), 'normal');
    const after = Buffer.from(await (await get(url(assetId, 'variant=thumbnail&size=128'), cookie)).arrayBuffer());
    assert.notDeepEqual(after, before);
    assert.deepEqual(await frame(await post(endpoint, { assetIds: [assetId], size: 128 }, cookie)), after);
    const replacement = await image(300, 500, '#ffaa00');
    await hydrateAsset(db.sqlite, mediaRoot, assetId, replacement, 'optimize');
    assert.deepEqual(Buffer.from(await (await get(url(assetId, 'variant=original'), cookie)).arrayBuffer()), replacement);
    const latest = Buffer.from(await (await get(url(assetId, 'variant=thumbnail&size=128'), cookie)).arrayBuffer());
    await dimensions(latest, 77, 128);
    const olderIngest = await image(1600, 1200, '#cc0000');
    const newerIngest = await image(120, 60, '#00ccff');
    await Promise.all([
      hydrateAsset(db.sqlite, mediaRoot, urlAsset, olderIngest, 'normal'),
      hydrateAsset(db.sqlite, mediaRoot, urlAsset, newerIngest, 'optimize'),
    ]);
    assert.deepEqual(Buffer.from(await (await get(url(urlAsset, 'variant=original'), cookie)).arrayBuffer()), newerIngest);
    await dimensions(Buffer.from(await (await get(url(urlAsset, 'variant=thumbnail&size=64'), cookie)).arrayBuffer()), 64, 32);

    const clone = await post(`/api/projects/${project}/commands`, { commandId: 'clone-pyramid', type: 'clone', payload: { name: 'Copy' } }, cookie);
    assert.equal(clone.status, 200);
    const cloned = await clone.json() as { project: { id: string } };
    const clonedAsset = db.sqlite.prepare('SELECT id FROM assets WHERE project_id=? AND name=?').get(cloned.project.id, 'photo.png') as { id: string };
    assert.equal(variants(clonedAsset.id).length, 6);
    const clonedResponse = await get(`/api/projects/${cloned.project.id}/media/${clonedAsset.id}?variant=thumbnail&size=128`, cookie);
    assert.deepEqual(Buffer.from(await clonedResponse.arrayBuffer()), latest);
    const replacementVariant = variants(urlAsset).find(row => row.variant === 'thumbnail_128')!;
    const replacementBytes = readFileSync(join(mediaRoot, replacementVariant.path));
    const inFlight = thumbnailBatch(db.sqlite, mediaRoot, cloned.project.id, [clonedAsset.id], new AbortController().signal, 128);
    db.sqlite.prepare("UPDATE asset_variants SET path=? WHERE asset_id=? AND variant='thumbnail_128'").run(replacementVariant.path, clonedAsset.id);
    const inFlightFrame = Buffer.from(await inFlight);
    assert.deepEqual(inFlightFrame.subarray(8), replacementBytes);
    db.sqlite.prepare("INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,created_at) VALUES(?,?,?,?,?,?)").run('racing-thumb', 'racing', 'thumbnail', 'racing.png', racingSource.length, stamp);
    db.sqlite.prepare("UPDATE asset_variants SET path=? WHERE asset_id='racing' AND variant='display'").run('racing.png');
    const oldBatch = thumbnailBatch(db.sqlite, mediaRoot, project, ['racing'], new AbortController().signal);
    const replacementThumbnail = variants(assetId).find(row => row.variant === 'thumbnail')!;
    db.sqlite.prepare("UPDATE asset_variants SET path=? WHERE asset_id='racing' AND variant='thumbnail'").run(replacementThumbnail.path);
    assert.deepEqual(Buffer.from(await oldBatch).subarray(8), readFileSync(join(mediaRoot, replacementThumbnail.path)));
    const inFlightMedia = openMedia(db.sqlite, mediaRoot, clonedAsset.id, 'thumbnail', new Request('http://localhost/'), 128);
    const latestPath = variants(assetId).find(row => row.variant === 'thumbnail_128')!.path;
    db.sqlite.prepare("UPDATE asset_variants SET path=? WHERE asset_id=? AND variant='thumbnail_128'").run(latestPath, clonedAsset.id);
    const media = await inFlightMedia;
    assert.deepEqual(Buffer.from(await new Response(media.body).arrayBuffer()), latest);
    const command = (type: string) => post(`/api/projects/${project}/commands`, { commandId: crypto.randomUUID(), type, payload: { ids: [itemId] } }, cookie);
    assert.equal((await command('approve-delete')).status, 200);
    assert.equal((await command('restore')).status, 200);
    assert.deepEqual(Buffer.from(await (await get(url(assetId, 'variant=thumbnail&size=128'), cookie)).arrayBuffer()), latest);
    assert.equal((await command('approve-delete')).status, 200);
    assert.equal((await command('purge')).status, 200);
    assert.equal((await get(url(assetId, 'variant=thumbnail&size=128'), cookie)).status, 404);
    const purgedBatch = await post(endpoint, { assetIds: [assetId], size: 128 }, cookie);
    assert.equal((await purgedBatch.arrayBuffer()).byteLength, 0);
    const retainedClone = await get(`/api/projects/${cloned.project.id}/media/${clonedAsset.id}?variant=thumbnail&size=128`, cookie);
    assert.deepEqual(Buffer.from(await retainedClone.arrayBuffer()), latest);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
