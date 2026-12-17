import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { createApp, createDatabase } from './app.js';
import { digest } from './auth.js';
import { migrate } from './db/migrate.js';

test('queued upload validates ownership and bytes, survives lost acknowledgement, then exposes one original', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-outbox-'));
  const db = createDatabase(join(dir, 'db'));
  const app = createApp(db, { mediaRoot: dir, cacheRemote: false });
  const headers = { Cookie: 'vault_session=test', 'X-Vault-Request': '1' };
  const base = 'http://localhost/api/projects/p';
  try {
    db.sqlite.exec(`INSERT INTO projects(id,name,created_at,updated_at) VALUES('p','Board','0','0');
      INSERT INTO users VALUES('u','u@test.dev','User','disabled','designer','0');
      INSERT INTO project_members VALUES('p','u','designer','0')`);
    db.sqlite.prepare("INSERT INTO sessions VALUES(?,'u','2099','0')").run(digest('test'));
    const png = await sharp({ create: { width: 400, height: 200, channels: 3, background: '#ff5500' } }).png().toBuffer();
    const before = await (await app.request(`${base}/board`, { headers })).json() as { cursor: string };
    const upload = (actorId: string, bytes = png) => {
      const form = new FormData();
      form.set('file', new File([new Uint8Array(bytes)], 'image.png'));
      form.set('mode', 'normal'); form.set('commandId', 'queued'); form.set('actorId', actorId);
      return app.request(`${base}/uploads?async=1&since=${before.cursor}`, { method: 'POST', body: form, headers });
    };
    assert.equal((await upload('another')).status, 409);
    assert.equal((await upload('u', Buffer.from('invalid'))).status, 415);
    assert.equal(db.sqlite.prepare('SELECT 1 FROM assets').get(), undefined);
    const responses = await Promise.all([upload('u'), upload('u')]);
    for (const response of responses) {
      assert.equal(response.status, 202);
      const { board } = await response.json() as { board: { baseCursor: string; items: { id: string }[] } };
      assert.equal(board.baseCursor, before.cursor);
      assert.equal(board.items.length, 1);
    }
    await app.close();
    assert.deepEqual(db.sqlite.prepare('SELECT status,width,height FROM assets').all(), [{ status: 'media_ready', width: 400, height: 200 }]);
    assert.deepEqual(db.sqlite.prepare('SELECT width,height FROM board_items').all(), [{ width: 320, height: 160 }]);
    const original = db.sqlite.prepare("SELECT path FROM asset_variants WHERE variant='original'").get() as { path: string };
    assert.deepEqual(readFileSync(join(dir, original.path)), png);
    assert.deepEqual(readdirSync(join(dir, '.uploads')), []);
  } finally { await app.close(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('restart resumes staged jobs, preserves moved items and stops revoked uploads until authorized retry', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-recover-'));
  const db = createDatabase(join(dir, 'db'));
  const sql = db.sqlite;
  try {
    migrate(sql);
    sql.exec(`INSERT INTO projects(id,name,created_at,updated_at) VALUES('p','Board','0','0');
      INSERT INTO users VALUES('u','u@test.dev','User','disabled','designer','0'),('v','v@test.dev','Other','disabled','designer','0');
      INSERT INTO project_members VALUES('p','u','designer','0');`);
    mkdirSync(join(dir, '.uploads'));
    writeFileSync(join(dir, '.uploads', crypto.randomUUID()), 'orphan');
    const png = await sharp({ create: { width: 60, height: 90, channels: 3, background: '#ff5500' } }).png().toBuffer();
    for (const actor of ['u', 'v']) {
      sql.prepare("INSERT INTO assets(id,project_id,name,status,uploader_id,created_at,updated_at) VALUES(?,'p','Photo','fetching',?,'0','0')").run(actor, actor);
      sql.prepare("INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,revision,created_at,updated_at) VALUES(?,'p',?,123,42,320,240,1,'0','0')").run(actor, actor);
      sql.prepare("INSERT INTO upload_queue VALUES(?,?,'p',?,0,'normal',?,'0',NULL)").run(actor, actor, actor, actor);
      sql.prepare("INSERT INTO sessions VALUES(?,?,'2099','0')").run(digest(actor), actor);
      writeFileSync(join(dir, '.uploads', actor), png);
    }
    const app = createApp(db, { mediaRoot: dir, cacheRemote: false });
    // A drained shutdown leaves jobs that exceed the active budget for the next start.
    await app.close();
    const next = createApp(db, { mediaRoot: dir, cacheRemote: false });
    await next.close();
    const recovered = sql.prepare('SELECT id,status FROM assets ORDER BY id').all();
    assert.deepEqual(recovered, [{ id: 'u', status: 'media_ready' }, { id: 'v', status: 'failed' }]);
    assert.deepEqual(sql.prepare("SELECT x,y,height FROM board_items WHERE id='u'").get(), { x: 123, y: 42, height: 480 });
    assert.deepEqual(readdirSync(join(dir, '.uploads')), ['v']);
    sql.exec("INSERT INTO project_members VALUES('p','v','designer','0')");
    const resumed = createApp(db, { mediaRoot: dir, cacheRemote: false });
    const retry = (actor: string) => resumed.request('http://localhost/api/projects/p/assets/v/retry', { method: 'POST', headers: { Cookie: `vault_session=${actor}`, 'X-Vault-Request': '1' } });
    try {
      assert.equal((await retry('u')).status, 403);
      assert.equal((await retry('v')).status, 200);
    } finally { await resumed.close(); }
    assert.deepEqual(sql.prepare("SELECT status FROM assets WHERE id='v'").get(), { status: 'media_ready' });
    assert.deepEqual(readdirSync(join(dir, '.uploads')), []);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('real upload survives reload, idempotent retry reuses placement, and trash restoration retains image', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-image-')); const db = createDatabase(join(dir, 'test.sqlite')); const app = createApp(db, { mediaRoot: join(dir, 'media'), cacheRemote: false });
  const post = (path: string, body: unknown, cookie = '') => app.request(`http://localhost${path}`, { method: 'POST', headers: { 'X-Vault-Request': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) });
  try {
    const boot = await post('/api/auth/bootstrap', { name: 'Lead', email: 'test@studio.dev', password: 'strong-password-for-test' }); assert.equal(boot.status, 200); const cookie = boot.headers.get('set-cookie')!.split(';')[0];
    const created = await post('/api/projects', { name: 'Campaign' }, cookie); const createdBody = await created.json() as { project: { id: string } }; const pid = createdBody.project.id;
    const png = await sharp({ create: { width: 240, height: 400, channels: 4, background: '#ff5500' } }).png().toBuffer();
    async function upload() { const form = new FormData(); form.set('file', new File([png], 'reference.png', { type: 'image/png' })); form.set('mode', 'normal'); form.set('commandId', 'image-retry'); return app.request(`http://localhost/api/projects/${pid}/uploads`, { method: 'POST', headers: { Cookie: cookie, 'X-Vault-Request': '1' }, body: form }); }
    const first = await upload(); assert.equal(first.status, 200); const one = await first.json() as { board: { items: Array<{ id: string; assetId: string; mediaUrl: string; status: string }> } };
    const second = await upload(); assert.equal(second.status, 200); const two = await second.json() as typeof one; assert.equal(two.board.items.length, 1); assert.equal(two.board.items[0].id, one.board.items[0].id); assert.equal(one.board.items[0].status, 'media_ready');
    const media = await app.request(`http://localhost${one.board.items[0].mediaUrl}`, { headers: { Cookie: cookie } }); assert.equal(media.status, 200); assert.ok((await media.arrayBuffer()).byteLength > 0);
    const download = await app.request(`http://localhost/api/projects/${pid}/media/${one.board.items[0].assetId}?variant=original&download=1`, { headers: { Cookie: cookie } });
    assert.equal(download.headers.get('Content-Type'), 'image/png');
    assert.equal(download.headers.get('Content-Length'), String(png.length));
    assert.equal(download.headers.get('Content-Disposition'), 'attachment');
    assert.equal(download.headers.get('Cache-Control'), 'private, no-store');
    await download.body!.cancel();
    const head = await app.request(`http://localhost/api/projects/${pid}/media/${one.board.items[0].assetId}?variant=original`, { method: 'HEAD', headers: { Cookie: cookie } });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('Content-Length'), String(png.length));
    assert.equal(head.body, null);
    const command = (type: string) => post(`/api/projects/${pid}/commands`, { commandId: crypto.randomUUID(), type, payload: { ids: [one.board.items[0].id] } }, cookie);
    assert.equal((await command('approve-delete')).status, 200); assert.equal((await command('restore')).status, 200);
    const original = await app.request(`http://localhost/api/projects/${pid}/media/${one.board.items[0].assetId}?variant=original`, { headers: { Cookie: cookie } }); assert.equal(original.status, 200); assert.deepEqual(Buffer.from(await original.arrayBuffer()), png);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
