import { Hono } from 'hono';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { openDatabase, type DatabaseHandle } from './db/client.js';
import { migrate } from './db/migrate.js';
import { authenticate, bootstrapUser, checkPassword, createSession, credential, digest, encodePassword, HttpError, loginInput, personInput, projectFor, requireActor, requireCapability, roleSchema, type Actor, type UserRow } from './auth.js';
import { board, commandInput, executeCommand, freePlacement, isDuplicate, publishChange, recordEvent } from './board.js';
import { cacheUrl, hydrateAsset, maxBytes, mediaBytes, saveUrl } from './ingest.js';
import { issueRealtimeTicket } from './realtime.js';

type AppEnv = { Variables: { actor: Actor | null } };
export interface AppOptions { mediaRoot?: string; cacheRemote?: boolean; allowBootstrap?: boolean }
export function createApp(handle: DatabaseHandle, options: AppOptions = {}) {
  const sql = handle.sqlite; migrate(sql);
  sql.exec("CREATE TABLE IF NOT EXISTS guest_shares(guest_id TEXT PRIMARY KEY,share_id TEXT NOT NULL); CREATE TABLE IF NOT EXISTS invite_projects(invite_id TEXT PRIMARY KEY,project_id TEXT NOT NULL); CREATE TABLE IF NOT EXISTS extension_tokens(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS rate_limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,reset_at INTEGER NOT NULL);");
  const mediaRoot = resolve(options.mediaRoot ?? process.env.MEDIA_DIR ?? 'data/media'); mkdirSync(mediaRoot, { recursive: true });
  const app = new Hono<AppEnv>();
  const publicOrigin = process.env.PUBLIC_ORIGIN;
  const inflight = new Set<Promise<void>>();
  const uploading = new Map<string, { actorId: string; projectId: string; promise: Promise<void> }>();
  const launch = (job: Promise<void>) => { inflight.add(job); void job.finally(() => inflight.delete(job)); };
  app.onError((error, c) => {
    if (error instanceof HttpError) return c.json({ error: error.message }, error.status as 400 | 401 | 403 | 404 | 408 | 409 | 413 | 415 | 429 | 507);
    if (error instanceof z.ZodError) return c.json({ error: error.issues.map(issue => issue.message).join('; ') }, 400);
    if (error instanceof SyntaxError) return c.json({ error: 'JSON không hợp lệ.' }, 400);
    console.error('[API]', error); return c.json({ error: 'Máy chủ không thể hoàn tất. Vui lòng thử lại.' }, 500);
  });
  app.use('/api/*', async (c, next) => {
    const request = c.req.raw; const origin = request.headers.get('origin'); const url = new URL(request.url);
    const extension = Boolean(request.headers.get('authorization'));
    if (origin && origin !== (publicOrigin ?? url.origin) && !extension) throw new HttpError(403, 'Nguồn yêu cầu không được phép.');
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.headers.get('X-Vault-Request') !== '1') throw new HttpError(403, 'Thiếu xác thực nguồn yêu cầu.');
    if (origin && extension) { c.header('Access-Control-Allow-Origin', origin); c.header('Vary', 'Origin'); c.header('Access-Control-Allow-Headers', 'Authorization,Content-Type,X-Vault-Request'); c.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS'); }
    if (request.method === 'OPTIONS') return c.body(null, 204);
    let actor = authenticate(sql, request);
    if (!actor && extension) { const token = credential(request); const row = sql.prepare('SELECT u.id,u.name,u.role FROM extension_tokens e JOIN users u ON e.user_id=u.id WHERE e.token_hash=? AND e.expires_at>?').get(digest(token ?? ''), new Date().toISOString()) as UserRow | undefined; if (row) actor = { id: row.id, name: row.name, role: row.role, guest: false }; }
    c.set('actor', actor);
    const tokenKey = actor?.id ?? digest(request.headers.get('cookie') ?? 'anonymous'); const key = `${tokenKey}:${c.req.path.startsWith('/api/auth') ? 'auth' : 'api'}`; const existing = sql.prepare('SELECT count,reset_at FROM rate_limits WHERE key=?').get(key) as { count: number; reset_at: number } | undefined; const now = Date.now(); const limit = c.req.path.startsWith('/api/auth') ? 30 : 600;
    if (existing && existing.reset_at > now && existing.count >= limit) throw new HttpError(429, 'Quá nhiều yêu cầu. Thử lại sau một phút.');
    sql.prepare('INSERT INTO rate_limits(key,count,reset_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count,reset_at=excluded.reset_at').run(key, existing && existing.reset_at > now ? existing.count + 1 : 1, existing && existing.reset_at > now ? existing.reset_at : now + 60000);
    await next();
  });
  app.get('/health', c => c.json({ status: 'ok' as const, version: '0.1.0' }));
  app.get('/api/me', c => { const count = sql.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }; return c.json({ actor: c.get('actor'), needsBootstrap: count.n === 0 }); });
  app.post('/api/auth/bootstrap', async c => {
    const hostname = new URL(c.req.url).hostname;
    if (options.allowBootstrap === false || !['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw new HttpError(403, 'Tạo lead bằng lệnh bootstrap trên máy chủ.');
    const input = personInput.parse(await c.req.json()); const user = bootstrapUser(sql, { ...input, passwordHash: await encodePassword(input.password) }); createSession(sql, c, user.id); return c.json({ actor: { id: user.id, name: user.name, role: 'lead', guest: false } });
  });
  app.post('/api/auth/login', async c => { const input = loginInput.parse(await c.req.json()); const user = sql.prepare('SELECT * FROM users WHERE email=?').get(input.email.toLowerCase()) as UserRow | undefined; if (!user || !await checkPassword(input.password, user.password_hash)) throw new HttpError(401, 'Email hoặc mật khẩu không đúng.'); createSession(sql, c, user.id); return c.json({ actor: { id: user.id, name: user.name, role: user.role, guest: false } }); });
  app.post('/api/auth/logout', c => { const token = credential(c.req.raw); if (token) sql.prepare('DELETE FROM sessions WHERE id=?').run(digest(token)); c.header('Set-Cookie', 'vault_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'); return c.json({ ok: true }); });
  app.get('/api/projects', c => { const actor = requireActor(c.get('actor')); const projects = actor.guest ? [projectFor(sql, actor.projectId!, actor)] : sql.prepare('SELECT p.id,p.name,p.brief,p.status,p.revision,m.role FROM projects p JOIN project_members m ON m.project_id=p.id WHERE m.user_id=? ORDER BY p.updated_at DESC').all(actor.id); return c.json({ projects }); });
  app.post('/api/projects', async c => { const actor = requireActor(c.get('actor')); if (actor.guest) throw new HttpError(403, 'Client không tạo campaign.'); const input = z.object({ name: z.string().trim().min(1).max(120) }).parse(await c.req.json()); const stamp = new Date().toISOString(); const id = randomUUID(); sql.transaction(() => { sql.prepare('INSERT INTO projects(id,name,created_at,updated_at) VALUES(?,?,?,?)').run(id, input.name, stamp, stamp); sql.prepare('INSERT INTO project_members(project_id,user_id,role,created_at) VALUES(?,?,?,?)').run(id, actor.id, 'lead', stamp); })(); return c.json({ project: projectFor(sql, id, actor) }); });
  app.get('/api/projects/:id/board', c => c.json(board(sql, c.req.param('id'), requireActor(c.get('actor')))));
  app.post('/api/projects/:id/commands', async c => { const actor = requireActor(c.get('actor')); const input = commandInput.parse(await c.req.json()); return c.json(executeCommand(sql, c.req.param('id'), actor, input)); });
  app.get('/api/projects/:id/activity', c => { const actor = requireActor(c.get('actor')); projectFor(sql, c.req.param('id'), actor); const rows = sql.prepare('SELECT a.id,a.action AS type,a.created_at AS createdAt,COALESCE(u.name,g.name,\'Thành viên\') AS actorName FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id LEFT JOIN guest_actors g ON g.id=a.actor_id WHERE a.project_id=? ORDER BY a.created_at DESC LIMIT 50').all(c.req.param('id')); return c.json({ events: rows }); });
  app.get('/api/projects/:id/checkpoints', c => { projectFor(sql, c.req.param('id'), requireActor(c.get('actor'))); return c.json({ checkpoints: sql.prepare('SELECT id,name,created_at AS createdAt FROM snapshots WHERE project_id=? ORDER BY created_at DESC').all(c.req.param('id')) }); });
  app.post('/api/projects/:id/shares', async c => { const actor = requireActor(c.get('actor')); const project = projectFor(sql, c.req.param('id'), actor); requireCapability(project, 'lead'); const input = z.object({ expiresInDays: z.number().int().min(1).max(90).optional() }).parse(await c.req.json()); const token = randomBytes(32).toString('hex'); sql.prepare('INSERT INTO share_tokens(id,project_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)').run(randomUUID(), project.id, digest(token), new Date(Date.now() + (input.expiresInDays ?? 30) * 86400000).toISOString(), new Date().toISOString()); return c.json({ token }); });
  app.post('/api/projects/:id/shares/revoke', c => { const actor = requireActor(c.get('actor')); const project = projectFor(sql, c.req.param('id'), actor); requireCapability(project, 'lead'); sql.prepare('UPDATE share_tokens SET revoked_at=? WHERE project_id=?').run(new Date().toISOString(), project.id); publishChange(project.id); return c.json({ ok: true }); });
  app.post('/api/share/join', async c => { const input = z.object({ token: z.string().min(1).max(200), name: z.string().trim().min(1).max(120) }).parse(await c.req.json()); const share = sql.prepare('SELECT id,project_id FROM share_tokens WHERE token_hash=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?)').get(digest(input.token), new Date().toISOString()) as { id: string; project_id: string } | undefined; if (!share) throw new HttpError(401, 'Link đã hết hạn hoặc bị thu hồi.'); const id = randomUUID(); sql.transaction(() => { sql.prepare('INSERT INTO guest_actors(id,project_id,name,created_at) VALUES(?,?,?,?)').run(id, share.project_id, input.name, new Date().toISOString()); sql.prepare('INSERT INTO guest_shares(guest_id,share_id) VALUES(?,?)').run(id, share.id); })(); createSession(sql, c, id); return c.json({ actor: { id, name: input.name, role: 'client', guest: true }, projectId: share.project_id }); });
  app.post('/api/projects/:id/invites', async c => { const actor = requireActor(c.get('actor')); const project = projectFor(sql, c.req.param('id'), actor); requireCapability(project, 'lead'); const input = z.object({ email: z.email(), role: roleSchema.exclude(['client']) }).parse(await c.req.json()); const token = randomBytes(32).toString('hex'); const id = randomUUID(); sql.transaction(() => { sql.prepare('INSERT INTO invites(id,token_hash,email,role,expires_at,created_at) VALUES(?,?,?,?,?,?)').run(id, digest(token), input.email.toLowerCase(), input.role, new Date(Date.now() + 7 * 86400000).toISOString(), new Date().toISOString()); sql.prepare('INSERT INTO invite_projects(invite_id,project_id) VALUES(?,?)').run(id, project.id); })(); return c.json({ token }); });
  app.post('/api/invites/accept', async c => {
    const input = z.object({ token: z.string().min(1).max(200), name: z.string().trim().min(1).max(120), password: z.string().min(8).max(256) }).parse(await c.req.json());
    const invite = sql.prepare('SELECT i.*,p.project_id FROM invites i JOIN invite_projects p ON p.invite_id=i.id WHERE i.token_hash=? AND i.used_at IS NULL AND i.expires_at>?').get(digest(input.token), new Date().toISOString()) as { id: string; email: string; role: string; project_id: string } | undefined;
    if (!invite) throw new HttpError(401, 'Lời mời không hợp lệ.');
    const passwordHash = await encodePassword(input.password); const id = randomUUID();
    sql.transaction(() => {
      const fresh = sql.prepare('SELECT used_at FROM invites WHERE id=?').get(invite.id) as { used_at: string | null }; if (fresh.used_at) throw new HttpError(409, 'Lời mời đã dùng.');
      sql.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES(?,?,?,?,?,?)').run(id, invite.email, input.name, passwordHash, invite.role, new Date().toISOString());
      sql.prepare('INSERT INTO project_members(project_id,user_id,role,created_at) VALUES(?,?,?,?)').run(invite.project_id, id, invite.role, new Date().toISOString());
      sql.prepare('UPDATE invites SET used_at=? WHERE id=?').run(new Date().toISOString(), invite.id);
    })();
    createSession(sql, c, id); return c.json({ actor: { id, name: input.name, role: invite.role, guest: false } });
  });
  app.get('/api/projects/:id/realtime-token', c => { const actor = requireActor(c.get('actor')); projectFor(sql, c.req.param('id'), actor); const credentialValue = credential(c.req.raw); if (!credentialValue) throw new HttpError(401, 'Realtime session required.'); const realtimeUrl = process.env.REALTIME_PUBLIC_URL ?? `ws://${new URL(c.req.url).hostname}:${process.env.REALTIME_PORT ?? '8788'}`; return c.json({ token: issueRealtimeTicket(c.req.param('id'), credentialValue), url: realtimeUrl, documentName: `campaign:${c.req.param('id')}` }); });
  app.post('/api/extension/pairing-token', c => { const actor = requireActor(c.get('actor')); if (actor.guest) throw new HttpError(403, 'Client không thể ghép extension.'); const token = randomBytes(32).toString('hex'); sql.prepare('INSERT INTO extension_tokens(token_hash,user_id,expires_at) VALUES(?,?,?)').run(digest(token), actor.id, new Date(Date.now() + 30 * 86400000).toISOString()); return c.json({ token }); });
  app.post('/api/projects/:id/urls', async c => { const actor = requireActor(c.get('actor')); const saved = saveUrl(sql, c.req.param('id'), actor, await c.req.json()); if (saved.assetId && options.cacheRemote !== false) launch(cacheUrl(sql, mediaRoot, saved.assetId, saved.input.url, saved.input.mode)); return c.json(saved.result); });
  app.post('/api/projects/:id/assets/:assetId/retry', c => { const actor = requireActor(c.get('actor')); requireCapability(projectFor(sql, c.req.param('id'), actor), 'add'); const row = sql.prepare('SELECT a.source_url,j.mode FROM assets a JOIN ingest_jobs j ON j.asset_id=a.id WHERE a.id=? AND a.project_id=?').get(c.req.param('assetId'), c.req.param('id')) as { source_url: string; mode: 'normal' | 'optimize' } | undefined; if (!row) throw new HttpError(404, 'Không tìm thấy nguồn.'); launch(cacheUrl(sql, mediaRoot, c.req.param('assetId'), row.source_url, row.mode)); return c.json({ ok: true }); });
  app.post('/api/projects/:id/uploads', async c => {
    const actor = requireActor(c.get('actor'));
    const project = projectFor(sql, c.req.param('id'), actor); requireCapability(project, 'add');
    if (Number(c.req.header('Content-Length') ?? 0) > maxBytes + 65536) throw new HttpError(413, 'File vượt 25 MiB.');
    const form = await c.req.formData(); const file = form.get('file');
    if (!(file instanceof File) || !file.size || file.size > maxBytes) throw new HttpError(413, 'Chọn ảnh không quá 25 MiB.');
    const mode = z.enum(['normal', 'optimize']).parse(form.get('mode'));
    const commandId = z.string().min(1).max(200).parse(form.get('commandId'));
    const fingerprint = { name: file.name, size: file.size, mode };
    const pending = uploading.get(commandId);
    if (pending) {
      if (pending.actorId !== actor.id || pending.projectId !== project.id) throw new HttpError(409, 'Mã thao tác đã dùng.');
      await pending.promise;
      if (!isDuplicate(sql, project.id, actor, commandId, 'upload', fingerprint)) throw new HttpError(409, 'Ảnh chưa được lưu.');
      return c.json({ board: board(sql, project.id, actor) });
    }
    if (isDuplicate(sql, project.id, actor, commandId, 'upload', fingerprint)) return c.json({ board: board(sql, project.id, actor) });
    const processUpload = async () => {
      const assetId = randomUUID(); const itemId = randomUUID(); const stamp = new Date().toISOString();
      const requested = { x: Number(form.get('x') ?? 0), y: Number(form.get('y') ?? 0) };
      if (!Number.isFinite(requested.x) || !Number.isFinite(requested.y) || Math.abs(requested.x) > 1e7 || Math.abs(requested.y) > 1e7) throw new HttpError(400, 'Vị trí không hợp lệ.');
      const origin = freePlacement(sql, project.id, 320, 240, requested);
      sql.transaction(() => {
        sql.prepare('INSERT INTO assets(id,project_id,name,status,uploader_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(assetId, project.id, file.name, 'fetching', actor.id, stamp, stamp);
        sql.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(itemId, project.id, assetId, origin.x, origin.y, 320, 240, stamp, stamp);
      })();
      try {
        await hydrateAsset(sql, mediaRoot, assetId, Buffer.from(await file.arrayBuffer()), mode);
        sql.transaction(() => {
          requireCapability(projectFor(sql, project.id, actor), 'add');
          const dimensions = sql.prepare('SELECT width,height FROM assets WHERE id=?').get(assetId) as { width: number; height: number };
          const height = 320 * dimensions.height / dimensions.width;
          sql.prepare('DELETE FROM board_items WHERE id=?').run(itemId);
          const location = freePlacement(sql, project.id, 320, height, origin);
          sql.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(itemId, project.id, assetId, location.x, location.y, 320, height, stamp, stamp);
          recordEvent(sql, project.id, actor, commandId, 'upload', fingerprint);
        })();
      } catch (error) {
        sql.transaction(() => { sql.prepare('DELETE FROM board_items WHERE id=?').run(itemId); sql.prepare('DELETE FROM asset_variants WHERE asset_id=?').run(assetId); sql.prepare('DELETE FROM assets WHERE id=?').run(assetId); })();
        throw error;
      }
    };
    const promise = processUpload(); uploading.set(commandId, { actorId: actor.id, projectId: project.id, promise });
    try { await promise; } finally { uploading.delete(commandId); }
    publishChange(project.id); return c.json({ board: board(sql, project.id, actor) });
  });
  app.get('/api/projects/:id/media/:assetId', async c => { const actor = requireActor(c.get('actor')); projectFor(sql, c.req.param('id'), actor); if (!sql.prepare('SELECT 1 FROM assets a JOIN board_items b ON b.asset_id=a.id WHERE a.id=? AND a.project_id=?').get(c.req.param('assetId'), c.req.param('id'))) throw new HttpError(404, 'Không tìm thấy ảnh.'); const bytes = await mediaBytes(sql, mediaRoot, c.req.param('assetId'), c.req.query('variant') ?? 'display'); const original = c.req.query('variant') === 'original'; c.header('Content-Type', original ? 'application/octet-stream' : 'image/webp'); c.header('X-Content-Type-Options', 'nosniff'); c.header('Cache-Control', 'private, no-store'); c.header('Content-Security-Policy', "default-src 'none'; sandbox"); return c.body(new Uint8Array(bytes)); });
  if (options.cacheRemote !== false) {
    for (const job of sql.prepare("SELECT asset_id,url,mode FROM ingest_jobs WHERE status IN ('source_only','fetching','failed') AND url IS NOT NULL").all() as Array<{ asset_id: string; url: string; mode: 'normal' | 'optimize' }>) launch(cacheUrl(sql, mediaRoot, job.asset_id, job.url, job.mode));
  }
  return app;
}
export function createDatabase(path = process.env.DATABASE_PATH ?? 'data/archiver.sqlite') { if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true }); return openDatabase(path); }
