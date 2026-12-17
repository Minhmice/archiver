import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { resourceBudget } from './resources.js';
import { createUploadQueue } from './uploadQueue.js';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { openDatabase, type DatabaseHandle } from './db/client.js';
import { migrate } from './db/migrate.js';
import { authenticate, bootstrapUser, checkPassword, createSession, credential, digest, encodePassword, HttpError, loginInput, personInput, projectFor, requireActor, requireCapability, roleSchema, type Actor, type UserRow, type ProjectRow, DEV_ADMIN_EMAIL, DEV_ADMIN_PASSWORD, ensureDevAdmin } from './auth.js';
import { board, commandInput, executeCommand, freePlacement, isDuplicate, publishChange, recordEvent } from './board.js';
import { cacheUrl, hydrateAsset, maxBytes, openMedia, saveUrl, type ThumbnailSize } from './ingest.js';
import { thumbnailBatch, thumbnailRequest } from './thumbnails.js';
import { limitConcurrency } from './concurrency.js';
import { issueRealtimeTicket } from './realtime.js';
import { graphInput, validateWorkflow } from './workflow/graph.js';
import { nodeRegistry } from './workflow/registry.js';
import { enqueueGenerationJob, requestTaskStop, recordAssistantEvent } from './workflow/queue.js';
import { startWorker, stopWorker, type WorkerHandle } from './workflow/worker.js';
import { createPlan, optionCardSchema } from './assistant/planner.js';
import type { WorkflowGraph, WorkflowNode, WorkflowEdge, AssetId, TaskId, RunId, WorkflowId, BranchId, NodeId, EdgeId, ProjectId, AssistantPlan, OptionCard, OptionChoice, GraphValidationIssue } from '@archiver/contracts';

type AppEnv = { Variables: { actor: Actor | null } };
export interface AppOptions { mediaRoot?: string; cacheRemote?: boolean; allowBootstrap?: boolean; startWorkerLoop?: boolean; autoDevLogin?: boolean }
export function createApp(handle: DatabaseHandle, options: AppOptions = {}) {
  const sql = handle.sqlite; migrate(sql);
  if (options.autoDevLogin) { void ensureDevAdmin(sql); }
  sql.exec("CREATE TABLE IF NOT EXISTS guest_shares(guest_id TEXT PRIMARY KEY,share_id TEXT NOT NULL); CREATE TABLE IF NOT EXISTS invite_projects(invite_id TEXT PRIMARY KEY,project_id TEXT NOT NULL); CREATE TABLE IF NOT EXISTS extension_tokens(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS rate_limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,reset_at INTEGER NOT NULL);");
  const mediaRoot = resolve(options.mediaRoot ?? process.env.MEDIA_DIR ?? 'data/media'); mkdirSync(mediaRoot, { recursive: true });
  const app = new Hono<AppEnv>();
  const publicOrigin = process.env.PUBLIC_ORIGIN;
  const uploading = new Map<string, { actorId: string; projectId: string; promise: Promise<void> }>();
  const uploads = createUploadQueue(sql, mediaRoot);
  const runUpload = limitConcurrency(() => Math.min(resourceBudget().jobs, 2));
  const runRemote = limitConcurrency(() => Math.min(resourceBudget().jobs, 2));
  sql.exec('CREATE INDEX IF NOT EXISTS rate_expiry ON rate_limits(reset_at)');
  const consume = sql.prepare(`INSERT INTO rate_limits(key,count,reset_at) VALUES(@key,1,@now+60000)
    ON CONFLICT(key) DO UPDATE SET count=CASE WHEN reset_at<=@now THEN 1 ELSE count+1 END,
      reset_at=CASE WHEN reset_at<=@now THEN excluded.reset_at ELSE reset_at END
    WHERE reset_at<=@now OR count<@cap`);
  const expire = sql.prepare('DELETE FROM rate_limits WHERE rowid IN (SELECT rowid FROM rate_limits WHERE reset_at<=? LIMIT 256)');
  let nextExpiry = 0;
  const remoteIngest = new Map<string, { mode: 'normal' | 'optimize'; promise: Promise<void> }>();
  const launch = (id: string, url: string, mode: 'normal' | 'optimize') => {
    const previous = remoteIngest.get(id);
    if (previous?.mode === mode) return;
    const run = () => runRemote(() => cacheUrl(sql, mediaRoot, id, url, mode));
    const promise = previous ? previous.promise.then(run, run) : run();
    remoteIngest.set(id, { mode, promise });
    void promise.then(() => { if (remoteIngest.get(id)?.promise === promise) remoteIngest.delete(id); }, error => {
      if (remoteIngest.get(id)?.promise === promise) remoteIngest.delete(id);
      console.error('[API] Remote ingest:', error);
    });
  };
  const currentActor = (request: Request): Actor | null => {
    const actor = authenticate(sql, request);
    if (actor || !request.headers.get('authorization')) return actor;
    const token = credential(request);
    const row = sql.prepare('SELECT u.id,u.name,u.role FROM extension_tokens e JOIN users u ON e.user_id=u.id WHERE e.token_hash=? AND e.expires_at>?').get(digest(token ?? ''), new Date().toISOString()) as UserRow | undefined;
    return row ? { id: row.id, name: row.name, role: row.role, guest: false } : null;
  };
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
    const actor = currentActor(request);
    c.set('actor', actor);
    const auth = c.req.path.startsWith('/api/auth');
    const key = `${actor?.id ?? digest(request.headers.get('cookie') ?? 'anonymous')}:${auth ? 'auth' : 'api'}`;
    const now = Date.now();
    if (now >= nextExpiry) { expire.run(now); nextExpiry = now + 60_000; }
    if (!consume.run({ key, now, cap: auth ? 30 : 600 }).changes) throw new HttpError(429, 'Quá nhiều yêu cầu. Thử lại sau một phút.');
    await next();
  });
  app.get('/health', c => c.json({ status: 'ok' as const, version: '0.1.0' }));
  app.get('/api/me', async c => {
    let actor = c.get('actor');
    if (!actor && options.autoDevLogin) {
      const hostname = new URL(c.req.url).hostname;
      if (['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
        const devAdmin = await ensureDevAdmin(sql);
        createSession(sql, c, devAdmin.id);
        actor = { id: devAdmin.id, name: devAdmin.name, role: devAdmin.role, guest: false };
      }
    }
    const count = sql.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
    return c.json({ actor, needsBootstrap: count.n === 0 });
  });
  app.post('/api/auth/bootstrap', async c => {
    const hostname = new URL(c.req.url).hostname;
    if (options.allowBootstrap === false || !['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw new HttpError(403, 'Tạo lead bằng lệnh bootstrap trên máy chủ.');
    const input = personInput.parse(await c.req.json()); const user = bootstrapUser(sql, { ...input, passwordHash: await encodePassword(input.password) }); createSession(sql, c, user.id); return c.json({ actor: { id: user.id, name: user.name, role: 'lead', guest: false } });
  });
  app.post('/api/auth/login', async c => {
    const input = loginInput.parse(await c.req.json());
    const email = input.email.toLowerCase();
    if (email === DEV_ADMIN_EMAIL.toLowerCase() && input.password === DEV_ADMIN_PASSWORD) {
      const user = await ensureDevAdmin(sql);
      createSession(sql, c, user.id);
      return c.json({ actor: { id: user.id, name: user.name, role: user.role, guest: false } });
    }
    const user = sql.prepare('SELECT * FROM users WHERE email=?').get(email) as UserRow | undefined;
    if (!user || !await checkPassword(input.password, user.password_hash)) throw new HttpError(401, 'Email hoặc mật khẩu không đúng.');
    createSession(sql, c, user.id);
    return c.json({ actor: { id: user.id, name: user.name, role: user.role, guest: false } });
  });
  app.post('/api/auth/logout', c => { const token = credential(c.req.raw); if (token) sql.prepare('DELETE FROM sessions WHERE id=?').run(digest(token)); c.header('Set-Cookie', 'vault_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'); return c.json({ ok: true }); });
  app.get('/api/projects', c => { const actor = requireActor(c.get('actor')); const projects = actor.guest ? [projectFor(sql, actor.projectId!, actor)] : sql.prepare('SELECT p.id,p.name,p.brief,p.status,p.revision,m.role FROM projects p JOIN project_members m ON m.project_id=p.id WHERE m.user_id=? ORDER BY p.updated_at DESC').all(actor.id); return c.json({ projects }); });
  app.post('/api/projects', async c => { const actor = requireActor(c.get('actor')); if (actor.guest) throw new HttpError(403, 'Client không tạo campaign.'); const input = z.object({ name: z.string().trim().min(1).max(120) }).parse(await c.req.json()); const stamp = new Date().toISOString(); const id = randomUUID(); sql.transaction(() => { sql.prepare('INSERT INTO projects(id,name,created_at,updated_at) VALUES(?,?,?,?)').run(id, input.name, stamp, stamp); sql.prepare('INSERT INTO project_members(project_id,user_id,role,created_at) VALUES(?,?,?,?)').run(id, actor.id, 'lead', stamp); })(); return c.json({ project: projectFor(sql, id, actor) }); });
  app.get('/api/projects/:id/board', c => c.json(board(sql, c.req.param('id'), requireActor(c.get('actor')), c.req.query('since'))));
  app.post('/api/projects/:id/commands', async c => {
    const input = commandInput.parse(await c.req.json());
    return c.json(executeCommand(sql, c.req.param('id'), requireActor(currentActor(c.req.raw)), input, c.req.query('since')));
  });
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
  app.post('/api/projects/:id/urls', async c => {
    const raw = await c.req.json();
    const actor = requireActor(currentActor(c.req.raw)), project = c.req.param('id');
    const saved = saveUrl(sql, project, actor, raw, true);
    const snapshot = board(sql, project, actor, c.req.query('since'));
    if (saved.assetId && options.cacheRemote !== false) launch(saved.assetId, saved.input.url, saved.input.mode);
    return c.json({ board: snapshot });
  });
  app.post('/api/projects/:id/assets/:assetId/retry', c => {
    const actor = requireActor(c.get('actor')), project = c.req.param('id'), id = c.req.param('assetId');
    requireCapability(projectFor(sql, project, actor), 'add');
    if (uploads.retry(project, id, actor)) return c.json({ ok: true });
    const row = sql.prepare('SELECT a.source_url,j.mode FROM assets a JOIN ingest_jobs j ON j.asset_id=a.id WHERE a.id=? AND a.project_id=?').get(id, project) as { source_url: string; mode: 'normal' | 'optimize' } | undefined;
    if (!row) throw new HttpError(404, 'Không tìm thấy nguồn.');
    launch(id, row.source_url, row.mode);
    return c.json({ ok: true });
  });
  // Acquire the slot before parsing multipart data, not after allocating the file.
  app.post('/api/projects/:id/uploads', (c, next) => {
    requireCapability(projectFor(sql, c.req.param('id'), requireActor(c.get('actor'))), 'add');
    return runUpload(next, c.req.raw.signal);
  }, bodyLimit({ maxSize: maxBytes + 65536, onError: c => c.json({ error: 'File vượt 25 MiB.' }, 413) }), async c => {
    const actor = requireActor(currentActor(c.req.raw));
    const project = projectFor(sql, c.req.param('id'), actor); requireCapability(project, 'add');
    const form = await c.req.formData(); const file = form.get('file');
    if (!(file instanceof File) || !file.size || file.size > maxBytes) throw new HttpError(413, 'Chọn ảnh không quá 25 MiB.');
    const mode = z.enum(['normal', 'optimize']).parse(form.get('mode'));
    const commandId = z.string().min(1).max(200).parse(form.get('commandId'));
    const requested = { x: Number(form.get('x') ?? 0), y: Number(form.get('y') ?? 0) };
    if (!Number.isFinite(requested.x) || !Number.isFinite(requested.y) || Math.abs(requested.x) > 1e7 || Math.abs(requested.y) > 1e7) throw new HttpError(400, 'Vị trí không hợp lệ.');
    const since = c.req.query('since');
    const authorize = () => {
      const current = requireActor(currentActor(c.req.raw));
      if (current.id !== actor.id) throw new HttpError(409, 'Tài khoản đã thay đổi.');
      requireCapability(projectFor(sql, project.id, current), 'add');
    };
    const queued = c.req.query('async') === '1';
    if (queued && form.get('actorId') !== actor.id) throw new HttpError(409, 'Tài khoản tải lên đã thay đổi.');
    const fingerprint = { name: file.name, size: file.size, mode };
    const pending = uploading.get(commandId);
    if (pending) {
      if (pending.actorId !== actor.id || pending.projectId !== project.id) throw new HttpError(409, 'Mã thao tác đã dùng.');
      await pending.promise;
      authorize();
      if (!isDuplicate(sql, project.id, actor, commandId, 'upload', fingerprint)) throw new HttpError(409, 'Ảnh chưa được lưu.');
      return c.json({ board: board(sql, project.id, actor, since) }, queued ? 202 : 200);
    }
    if (isDuplicate(sql, project.id, actor, commandId, 'upload', fingerprint)) return c.json({ board: board(sql, project.id, actor, since) }, queued ? 202 : 200);
    const processUpload = async () => {
      if (queued) return uploads.enqueue(project.id, actor, commandId, file, mode, requested, authorize);
      const assetId = randomUUID(); const itemId = randomUUID(); const stamp = new Date().toISOString();
      const origin = freePlacement(sql, project.id, 320, 240, requested);
      sql.transaction(() => {
        sql.prepare('INSERT INTO assets(id,project_id,name,status,uploader_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(assetId, project.id, file.name, 'fetching', actor.id, stamp, stamp);
        sql.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(itemId, project.id, assetId, origin.x, origin.y, 320, 240, stamp, stamp);
      })();
      try {
        await hydrateAsset(sql, mediaRoot, assetId, Buffer.from(await file.arrayBuffer()), mode, {
          beforeCommit: authorize,
          afterCommit: () => {
            const dimensions = sql.prepare('SELECT width,height FROM assets WHERE id=?').get(assetId) as { width: number; height: number };
            const height = 320 * dimensions.height / dimensions.width;
            const location = freePlacement(sql, project.id, 320, height, origin, itemId);
            sql.prepare('UPDATE board_items SET x=?,y=?,height=? WHERE id=? AND revision=0').run(location.x, location.y, height, itemId);
            recordEvent(sql, project.id, actor, commandId, 'upload', fingerprint);
          },
        });
      } catch (error) {
        sql.transaction(() => { sql.prepare('DELETE FROM board_items WHERE id=?').run(itemId); sql.prepare('DELETE FROM asset_variants WHERE asset_id=?').run(assetId); sql.prepare('DELETE FROM assets WHERE id=?').run(assetId); })();
        throw error;
      }
    };
    const promise = processUpload(); uploading.set(commandId, { actorId: actor.id, projectId: project.id, promise });
    try { await promise; } finally { uploading.delete(commandId); }
    authorize();
    return c.json({ board: board(sql, project.id, actor, since) }, queued ? 202 : 200);
  });
  function detectImageMime(buffer: Buffer): string {
    if (buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
    if (buffer.length >= 12 && buffer.subarray(0, 4).toString('utf8') === 'RIFF' && buffer.subarray(8, 12).toString('utf8') === 'WEBP') return 'image/webp';
    if (buffer.length >= 4 && buffer.subarray(0, 4).toString('utf8') === 'GIF8') return 'image/gif';
    if (buffer.subarray(0, 100).includes(Buffer.from('<svg'))) return 'image/svg+xml';
    return 'application/octet-stream';
  }
  app.post('/api/projects/:id/thumbnails', async c => {
    c.header('Cache-Control', 'private, no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    const actor = requireActor(c.get('actor'));
    const projectId = c.req.param('id');
    projectFor(sql, projectId, actor);
    const { assetIds, size } = await thumbnailRequest(c.req.raw);
    const bytes = await thumbnailBatch(sql, mediaRoot, projectId, assetIds, c.req.raw.signal, size);
    projectFor(sql, projectId, requireActor(currentActor(c.req.raw)));
    c.header('Content-Type', 'application/octet-stream');
    return c.body(bytes);
  });
  app.get('/api/projects/:id/media/:assetId', async c => {
    const actor = requireActor(c.get('actor'));
    projectFor(sql, c.req.param('id'), actor);
    if (!sql.prepare('SELECT 1 FROM assets a JOIN board_items b ON b.asset_id=a.id WHERE a.id=? AND a.project_id=?').get(c.req.param('assetId'), c.req.param('id'))) throw new HttpError(404, 'Không tìm thấy ảnh.');
    const variant = c.req.query('variant') ?? 'display';
    const sizes = new URL(c.req.url).searchParams.getAll('size');
    if (sizes.length && (sizes.length !== 1 || variant !== 'thumbnail' || !['64', '128', '320'].includes(sizes[0]))) throw new HttpError(400, 'Kích thước thumbnail không hợp lệ.');
    const thumbnailSize = sizes.length ? Number(sizes[0]) as ThumbnailSize : undefined;
    const { header, size, body } = await openMedia(sql, mediaRoot, c.req.param('assetId'), variant, c.req.raw, thumbnailSize);
    try {
      projectFor(sql, c.req.param('id'), requireActor(currentActor(c.req.raw)));
      if (!sql.prepare('SELECT 1 FROM assets a JOIN board_items b ON b.asset_id=a.id AND b.project_id=a.project_id WHERE a.id=? AND a.project_id=?').get(c.req.param('assetId'), c.req.param('id'))) throw new HttpError(404, 'Không tìm thấy ảnh.');
    } catch (error) {
      if (body) await body.cancel();
      throw error;
    }
    c.header('Content-Type', detectImageMime(header));
    c.header('Content-Length', String(size));
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Cache-Control', 'private, no-store');
    c.header('Content-Security-Policy', "default-src 'none'; sandbox");
    if (c.req.query('download') === '1') {
      c.header('Content-Disposition', 'attachment');
    }
    return body === null ? c.body(null) : c.body(body);
  });
  if (options.cacheRemote !== false) {
    for (const job of sql.prepare("SELECT asset_id,url,mode FROM ingest_jobs WHERE status IN ('source_only','fetching','failed') AND url IS NOT NULL").all() as Array<{ asset_id: string; url: string; mode: 'normal' | 'optimize' }>) launch(job.asset_id, job.url, job.mode);
  }
  // --- AI Studio Routes ---------------------------------------------------
  function requireAISuitability(project: ProjectRow) {
    if (project.role === 'client') throw new HttpError(403, 'Client không có quyền sử dụng AI Studio.');
    if (project.status === 'archived') throw new HttpError(409, 'Campaign đã lưu trữ, chỉ có thể xem.');
  }
  function requireAIRead(project: ProjectRow) {
    if (project.role === 'client') throw new HttpError(403, 'Client không có quyền sử dụng AI Studio.');
  }
  const stagedCards = z.object({ cards: z.array(optionCardSchema) });
  const storedGraph = z.looseObject({ nodes: z.array(z.unknown()).default([]), edges: z.array(z.unknown()).default([]) });
  function pendingOptionCards(taskId: string): OptionCard[] {
    const rows = sql.prepare("SELECT kind, payload FROM assistant_events WHERE task_id = ? AND kind IN ('options_requested', 'options_answered') ORDER BY sequence ASC").all(taskId) as Array<{ kind: string; payload: string }>;
    let cards: OptionCard[] = [];
    for (const row of rows) {
      if (row.kind === 'options_answered') { cards = []; continue; }
      try {
        const parsed = stagedCards.safeParse(JSON.parse(row.payload));
        cards = parsed.success ? parsed.data.cards : [];
      } catch {
        cards = [];
      }
    }
    return cards;
  }
  function parseGraph(text: string | null | undefined) {
    let value: unknown = {};
    try { value = JSON.parse(text || '{}'); } catch { value = {}; }
    const parsed = storedGraph.safeParse(value);
    return parsed.success ? parsed.data : storedGraph.parse({});
  }
  function graphIssues(issues: GraphValidationIssue[]) {
    return issues.map(issue => {
      const { code, ...rest } = issue;
      const detail = Object.values(rest).map(String).join(',');
      return detail ? `${code}(${detail})` : code;
    }).join('; ');
  }
  function assertValidGraph(graph: unknown) {
    const typed = graph as WorkflowGraph;
    const validation = validateWorkflow(typed);
    if (!validation.ok) throw new HttpError(400, `Graph không hợp lệ: ${graphIssues(validation.issues)}`);
  }
  function assertGraphAssets(projectId: string, nodes: z.infer<typeof graphInput>['nodes']) {
    const assetInProject = sql.prepare('SELECT 1 FROM assets WHERE id = ? AND project_id = ?');
    for (const node of nodes) {
      if (node.type !== 'ReferenceImage') continue;
      const assetId = node.widgetValues.assetId;
      if (assetId === undefined || assetId === null || assetId === '') continue;
      if (typeof assetId !== 'string' || !assetInProject.get(assetId, projectId)) {
        throw new HttpError(400, `Ảnh tham chiếu không thuộc campaign: ${node.id}`);
      }
    }
  }
  function formatWorkflowRow(row: DbWorkflowRow) {
    return {
      id: row.id,
      projectId: row.project_id,
      name: row.name,
      revision: row.revision,
      currentBranchId: row.current_branch_id,
      graph: parseGraph(row.graph),
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
  function formatBranchRow(row: DbBranchRow) {
    return {
      id: row.id,
      workflowId: row.workflow_id,
      name: row.name,
      parentBranchId: row.parent_branch_id,
      sourceNodeId: row.source_node_id,
      baseRevision: row.base_revision,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
  function workflowFor(id: string, actor: Actor, write: boolean) {
    const wf = sql.prepare('SELECT * FROM workflows WHERE id = ?').get(id) as DbWorkflowRow | undefined;
    if (!wf) throw new HttpError(404, 'Không tìm thấy workflow.');
    let project: ProjectRow;
    try {
      project = projectFor(sql, wf.project_id, actor);
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) throw new HttpError(404, 'Không tìm thấy workflow.');
      throw error;
    }
    if (write) requireAISuitability(project); else requireAIRead(project);
    return { wf, project };
  }
  function createDefaultGraph(
    projectId: string,
    workflowId: string,
    branchId: string,
    options: { prompt?: string; assetId?: string } = {},
  ): WorkflowGraph {
    const nodes: WorkflowNode[] = [
      {
        id: 'node-prompt' as unknown as NodeId,
        type: 'PromptText',
        position: { x: 0, y: 0 },
        widgetValues: { text: options.prompt ?? '' },
      },
    ];
    const edges: WorkflowEdge[] = [];

    if (options.assetId) {
      nodes.push({
        id: 'node-ref' as unknown as NodeId,
        type: 'ReferenceImage',
        position: { x: 0, y: 150 },
        widgetValues: { assetId: options.assetId },
      });
    }

    nodes.push({
      id: 'node-image-gen' as unknown as NodeId,
      type: 'NineRouterImage',
      position: { x: 250, y: 0 },
      widgetValues: {},
    });

    edges.push({
      id: 'edge-prompt-to-image' as unknown as EdgeId,
      source: 'node-prompt' as unknown as NodeId,
      sourceSlot: 'text',
      target: 'node-image-gen' as unknown as NodeId,
      targetSlot: 'prompt',
    });

    if (options.assetId) {
      edges.push({
        id: 'edge-ref-to-image' as unknown as EdgeId,
        source: 'node-ref' as unknown as NodeId,
        sourceSlot: 'image',
        target: 'node-image-gen' as unknown as NodeId,
        targetSlot: 'reference',
      });
    }

    nodes.push({
      id: 'node-preview' as unknown as NodeId,
      type: 'Preview',
      position: { x: 500, y: 0 },
      widgetValues: {},
    });

    edges.push({
      id: 'edge-image-to-preview' as unknown as EdgeId,
      source: 'node-image-gen' as unknown as NodeId,
      sourceSlot: 'image',
      target: 'node-preview' as unknown as NodeId,
      targetSlot: 'image',
    });

    return {
      projectId: projectId as unknown as ProjectId,
      workflowId: workflowId as unknown as WorkflowId,
      revision: 1,
      branchId: branchId as unknown as BranchId,
      nodes,
      edges,
    };
  }

  function ensureDefaultWorkflow(
    projectId: string,
    actorId: string,
  ): { id: string; branchId: string; graph: WorkflowGraph } {
    const existingWf = sql.prepare(
      'SELECT id, current_branch_id, graph FROM workflows WHERE project_id = ? ORDER BY created_at ASC LIMIT 1'
    ).get(projectId) as { id: string; current_branch_id: string | null; graph: string } | undefined;

    if (existingWf) {
      let branchId = existingWf.current_branch_id;
      if (!branchId) {
        const existingBranch = sql.prepare(
          'SELECT id FROM workflow_branches WHERE workflow_id = ? ORDER BY created_at ASC LIMIT 1'
        ).get(existingWf.id) as { id: string } | undefined;
        branchId = existingBranch?.id ?? null;
      }
      if (!branchId) {
        branchId = randomUUID();
        const stamp = new Date().toISOString();
        const defaultBranchGraph = createDefaultGraph(projectId, existingWf.id, branchId);
        sql.prepare(
          'INSERT INTO workflow_branches(id, workflow_id, project_id, name, base_revision, graph, created_by, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(branchId, existingWf.id, projectId, 'main', 1, JSON.stringify(defaultBranchGraph), actorId, stamp, stamp);
        sql.prepare('UPDATE workflows SET current_branch_id = ? WHERE id = ?').run(branchId, existingWf.id);
      }
      let graphObj: WorkflowGraph;
      try {
        graphObj = JSON.parse(existingWf.graph) as WorkflowGraph;
      } catch {
        graphObj = createDefaultGraph(projectId, existingWf.id, branchId);
      }
      return { id: existingWf.id, branchId, graph: graphObj };
    }

    const id = randomUUID();
    const branchId = randomUUID();
    const stamp = new Date().toISOString();
    const defaultGraph = createDefaultGraph(projectId, id, branchId);

    sql.transaction(() => {
      sql.prepare(
        'INSERT INTO workflows(id, project_id, name, revision, current_branch_id, graph, created_by, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, projectId, 'Default Workflow', 1, branchId, JSON.stringify(defaultGraph), actorId, stamp, stamp);
      sql.prepare(
        'INSERT INTO workflow_branches(id, workflow_id, project_id, name, base_revision, graph, created_by, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(branchId, id, projectId, 'main', 1, JSON.stringify(defaultGraph), actorId, stamp, stamp);
    })();

    return { id, branchId, graph: defaultGraph };
  }

  app.get('/api/workflow-node-definitions', c => {
    const actor = requireActor(c.get('actor'));
    if (actor.guest || actor.role === 'client') throw new HttpError(403, 'Client không có quyền sử dụng AI Studio.');
    return c.json({ definitions: nodeRegistry.getAll() });
  });

  app.get('/api/projects/:id/workflows', c => {
    const actor = requireActor(c.get('actor'));
    const project = projectFor(sql, c.req.param('id'), actor);
    requireAIRead(project);
    const rows = sql.prepare('SELECT * FROM workflows WHERE project_id = ? ORDER BY updated_at DESC').all(project.id) as DbWorkflowRow[];
    return c.json({ workflows: rows.map(formatWorkflowRow) });
  });

  app.post('/api/projects/:id/workflows', async c => {
    const actor = requireActor(c.get('actor'));
    const input = z.object({
      name: z.string().trim().min(1).max(120),
      graph: graphInput.optional(),
    }).parse(await c.req.json());
    const project = projectFor(sql, c.req.param('id'), actor);
    requireAISuitability(project);
    const id = randomUUID();
    const branchId = randomUUID();
    const stamp = new Date().toISOString();
    const initialGraph = input.graph
      ? { workflowId: id, projectId: project.id, name: input.name, revision: 1, branchId, nodes: input.graph.nodes, edges: input.graph.edges }
      : { ...createDefaultGraph(project.id, id, branchId), name: input.name };
    if (input.graph) {
      assertGraphAssets(project.id, input.graph.nodes);
      assertValidGraph(initialGraph);
    }
    sql.transaction(() => {
      sql.prepare(
        'INSERT INTO workflows(id, project_id, name, revision, current_branch_id, graph, created_by, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, project.id, input.name, 1, branchId, JSON.stringify(initialGraph), actor.id, stamp, stamp);
      sql.prepare(
        'INSERT INTO workflow_branches(id, workflow_id, project_id, name, base_revision, graph, created_by, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(branchId, id, project.id, 'main', 1, JSON.stringify(initialGraph), actor.id, stamp, stamp);
    })();
    publishChange(project.id);
    return c.json({ workflow: formatWorkflowRow(sql.prepare('SELECT * FROM workflows WHERE id = ?').get(id) as DbWorkflowRow) });
  });

  app.get('/api/workflows/:id', c => {
    const actor = requireActor(c.get('actor'));
    const { wf } = workflowFor(c.req.param('id'), actor, false);
    return c.json({ workflow: formatWorkflowRow(wf) });
  });

  app.put('/api/workflows/:id', async c => {
    const actor = requireActor(c.get('actor'));
    const input = z.object({
      name: z.string().trim().min(1).max(120).optional(),
      baseRevision: z.number().int(),
      graph: graphInput,
    }).parse(await c.req.json());
    const { wf, project } = workflowFor(c.req.param('id'), actor, true);
    if (input.baseRevision !== wf.revision) {
      throw new HttpError(409, 'Workflow đã bị thay đổi bởi người khác. Vui lòng tải lại.');
    }
    const nextRevision = wf.revision + 1;
    const graphObj = {
      workflowId: wf.id,
      projectId: wf.project_id,
      name: input.name ?? wf.name,
      revision: nextRevision,
      branchId: wf.current_branch_id ?? 'main',
      nodes: input.graph.nodes,
      edges: input.graph.edges,
    };
    assertGraphAssets(project.id, input.graph.nodes);
    assertValidGraph(graphObj);
    const stamp = new Date().toISOString();
    sql.transaction(() => {
      const updated = sql.prepare(
        'UPDATE workflows SET name = ?, revision = ?, graph = ?, updated_at = ? WHERE id = ? AND revision = ?'
      ).run(input.name ?? wf.name, nextRevision, JSON.stringify(graphObj), stamp, wf.id, input.baseRevision);
      if (updated.changes !== 1) throw new HttpError(409, 'Workflow đã bị thay đổi bởi người khác. Vui lòng tải lại.');
      if (wf.current_branch_id) {
        sql.prepare('UPDATE workflow_branches SET graph = ?, updated_at = ? WHERE id = ? AND workflow_id = ?')
          .run(JSON.stringify(graphObj), stamp, wf.current_branch_id, wf.id);
      }
    })();
    publishChange(project.id);
    return c.json({ workflow: formatWorkflowRow(sql.prepare('SELECT * FROM workflows WHERE id = ?').get(wf.id) as DbWorkflowRow) });
  });

  app.get('/api/workflows/:id/branches', c => {
    const actor = requireActor(c.get('actor'));
    const { wf } = workflowFor(c.req.param('id'), actor, false);
    const rows = sql.prepare('SELECT * FROM workflow_branches WHERE workflow_id = ? ORDER BY created_at ASC, rowid ASC').all(wf.id) as DbBranchRow[];
    return c.json({ branches: rows.map(formatBranchRow), currentBranchId: wf.current_branch_id });
  });

  app.post('/api/workflows/:id/branches', async c => {
    const actor = requireActor(c.get('actor'));
    const input = z.object({
      name: z.string().trim().min(1).max(120),
      sourceNodeId: z.string().min(1).max(200).optional(),
      baseRevision: z.number().int(),
    }).parse(await c.req.json());
    const { wf, project } = workflowFor(c.req.param('id'), actor, true);
    if (input.baseRevision !== wf.revision) {
      throw new HttpError(409, 'Workflow đã bị thay đổi bởi người khác. Vui lòng tải lại.');
    }
    const graph = parseGraph(wf.graph);
    if (input.sourceNodeId && !graph.nodes.some(node => typeof node === 'object' && node !== null && 'id' in node && node.id === input.sourceNodeId)) {
      throw new HttpError(400, 'Node nguồn không thuộc workflow.');
    }
    if (sql.prepare('SELECT 1 FROM workflow_branches WHERE workflow_id = ? AND lower(name) = lower(?)').get(wf.id, input.name)) {
      throw new HttpError(409, 'Tên nhánh đã tồn tại.');
    }
    const branchId = randomUUID();
    const stamp = new Date().toISOString();
    sql.prepare(
      'INSERT INTO workflow_branches(id, workflow_id, project_id, name, parent_branch_id, source_node_id, base_revision, graph, created_by, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(branchId, wf.id, wf.project_id, input.name, wf.current_branch_id, input.sourceNodeId ?? null, wf.revision, JSON.stringify({ ...graph, branchId }), actor.id, stamp, stamp);
    publishChange(project.id);
    return c.json({ branch: formatBranchRow(sql.prepare('SELECT * FROM workflow_branches WHERE id = ?').get(branchId) as DbBranchRow) });
  });

  app.post('/api/workflows/:id/branches/:branchId/switch', async c => {
    const actor = requireActor(c.get('actor'));
    const input = z.object({ baseRevision: z.number().int() }).parse(await c.req.json());
    const { wf, project } = workflowFor(c.req.param('id'), actor, true);
    if (input.baseRevision !== wf.revision) {
      throw new HttpError(409, 'Workflow đã bị thay đổi bởi người khác. Vui lòng tải lại.');
    }
    const target = sql.prepare('SELECT * FROM workflow_branches WHERE id = ? AND workflow_id = ?').get(c.req.param('branchId'), wf.id) as DbBranchRow | undefined;
    if (!target) throw new HttpError(404, 'Không tìm thấy nhánh.');
    if (target.id === wf.current_branch_id) return c.json({ workflow: formatWorkflowRow(wf) });
    const stamp = new Date().toISOString();
    const nextRevision = wf.revision + 1;
    const graphObj = { ...parseGraph(target.graph), workflowId: wf.id, projectId: wf.project_id, name: wf.name, revision: nextRevision, branchId: target.id };
    sql.transaction(() => {
      const updated = sql.prepare('UPDATE workflows SET current_branch_id = ?, revision = ?, graph = ?, updated_at = ? WHERE id = ? AND revision = ?')
        .run(target.id, nextRevision, JSON.stringify(graphObj), stamp, wf.id, input.baseRevision);
      if (updated.changes !== 1) throw new HttpError(409, 'Workflow đã bị thay đổi bởi người khác. Vui lòng tải lại.');
      if (wf.current_branch_id) {
        sql.prepare('UPDATE workflow_branches SET graph = ?, updated_at = ? WHERE id = ? AND workflow_id = ?')
          .run(JSON.stringify({ ...parseGraph(wf.graph), branchId: wf.current_branch_id }), stamp, wf.current_branch_id, wf.id);
      }
    })();
    publishChange(project.id);
    return c.json({ workflow: formatWorkflowRow(sql.prepare('SELECT * FROM workflows WHERE id = ?').get(wf.id) as DbWorkflowRow) });
  });

  app.post('/api/projects/:id/assistant/tasks', async c => {
    const actor = requireActor(c.get('actor'));
    const project = projectFor(sql, c.req.param('id'), actor);
    requireAISuitability(project);
    const input = z.object({
      conversationKind: z.enum(['personal', 'group']).default('group'),
      brief: z.string().trim().min(1),
      attachedAssetIds: z.array(z.string()).default([]),
      workflowId: z.string().optional(),
    }).parse(await c.req.json());

    for (const assetId of input.attachedAssetIds) {
      const exists = sql.prepare('SELECT 1 FROM assets WHERE id = ? AND project_id = ?').get(assetId, project.id);
      if (!exists) throw new HttpError(400, `Ảnh đính kèm không hợp lệ hoặc không thuộc project: ${assetId}`);
    }

    const convId = randomUUID();
    const stamp = new Date().toISOString();
    sql.transaction(() => {
      sql.prepare(
        'INSERT INTO assistant_conversations(id, project_id, kind, owner_id, title, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)'
      ).run(convId, project.id, input.conversationKind, actor.id, input.brief.slice(0, 50), stamp, stamp);
    })();

    const taskId = randomUUID();
    const attachedAssets = input.attachedAssetIds.map(assetId => ({ assetId: assetId as any, role: 'reference' }));

    const planResult = await createPlan({
      taskId: taskId as any,
      brief: input.brief,
      attachedAssets,
      projectContext: {
        projectId: project.id as any,
        projectName: project.name,
        projectBrief: project.brief,
        allowedAssetIds: input.attachedAssetIds as any,
      },
    });

    let workflowId = input.workflowId ?? null;
    let branchId: string | null = null;
    if (workflowId) {
      const wf = sql.prepare('SELECT id, current_branch_id FROM workflows WHERE id = ? AND project_id = ?').get(workflowId, project.id) as { id: string; current_branch_id: string | null } | undefined;
      if (!wf) throw new HttpError(404, 'Không tìm thấy workflow.');
      branchId = wf.current_branch_id;
    } else {
      const def = ensureDefaultWorkflow(project.id, actor.id);
      workflowId = def.id;
      branchId = def.branchId;
    }

    sql.transaction(() => {
      sql.prepare(`
        INSERT INTO assistant_tasks(
          id, project_id, conversation_id, workflow_id, branch_id, requested_by,
          status, mode, plan, plan_revision, attached_asset_ids,
          iteration, provider_call_count, stop_requested, created_at, updated_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        taskId, project.id, convId, workflowId, branchId, actor.id,
        'planning', 'automatic', JSON.stringify(planResult.plan), planResult.plan.revision,
        JSON.stringify(input.attachedAssetIds), 0, 0, 0, stamp, stamp
      );

      for (const a of attachedAssets) {
        sql.prepare(
          'INSERT INTO assistant_task_assets(task_id, asset_id, role, created_at) VALUES(?, ?, ?, ?)'
        ).run(taskId, a.assetId, a.role, stamp);
      }

      recordAssistantEvent(sql, taskId, project.id, {
        kind: 'message',
        role: 'user',
        text: input.brief,
      }, actor.id, stamp);

      if (planResult.optionCards && planResult.optionCards.length > 0) {
        recordAssistantEvent(sql, taskId, project.id, {
          kind: 'options_requested',
          cards: planResult.optionCards,
        }, null, stamp);
      }

      recordAssistantEvent(sql, taskId, project.id, {
        kind: 'plan_created',
        plan: planResult.plan,
      }, null, stamp);
    })();

    publishChange(project.id);
    const taskRow = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(taskId) as any;
    return c.json({
      task: formatTaskRow(taskRow),
      plan: planResult.plan,
      optionCards: planResult.optionCards,
    });
  });

  app.get('/api/projects/:id/assistant/tasks', c => {
    const actor = requireActor(c.get('actor'));
    const project = projectFor(sql, c.req.param('id'), actor);
    requireAIRead(project);
    let rows: any[];
    if (project.role === 'lead') {
      rows = sql.prepare('SELECT * FROM assistant_tasks WHERE project_id = ? ORDER BY updated_at DESC').all(project.id);
    } else {
      rows = sql.prepare(`
        SELECT t.* FROM assistant_tasks t
        JOIN assistant_conversations c ON c.id = t.conversation_id
        WHERE t.project_id = ? AND (c.kind = 'group' OR t.requested_by = ?)
        ORDER BY t.updated_at DESC
      `).all(project.id, actor.id);
    }
    return c.json({ tasks: rows.map(formatTaskRow) });
  });

  app.get('/api/assistant/tasks/:id', c => {
    const actor = requireActor(c.get('actor'));
    const taskRow = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(c.req.param('id')) as any;
    if (!taskRow) throw new HttpError(404, 'Không tìm thấy task.');
    const project = projectFor(sql, taskRow.project_id, actor);
    requireAIRead(project);
    const conv = sql.prepare('SELECT * FROM assistant_conversations WHERE id = ?').get(taskRow.conversation_id) as any;
    if (conv && conv.kind === 'personal' && taskRow.requested_by !== actor.id && project.role !== 'lead') {
      throw new HttpError(403, 'Bạn không có quyền truy cập task cá nhân này.');
    }
    const events = sql.prepare('SELECT id, task_id, project_id, sequence, kind, actor_id, payload, created_at FROM assistant_events WHERE task_id = ? ORDER BY sequence ASC').all(taskRow.id) as any[];
    const runs = sql.prepare('SELECT * FROM workflow_runs WHERE task_id = ? ORDER BY iteration ASC, created_at ASC').all(taskRow.id) as any[];
    const previews = sql.prepare('SELECT * FROM preview_outputs WHERE task_id = ? ORDER BY created_at ASC').all(taskRow.id) as DbPreviewRow[];
    return c.json({
      task: formatTaskRow(taskRow),
      plan: taskRow.plan ? JSON.parse(taskRow.plan) : null,
      events: events.map(e => ({
        id: e.id,
        taskId: e.task_id,
        projectId: e.project_id,
        seq: e.sequence,
        event: { kind: e.kind, ...(typeof e.payload === 'string' ? JSON.parse(e.payload || '{}') : e.payload) },
        createdAt: e.created_at,
      })),
      runs: runs.map(formatRunRow),
      previews: previews.map(formatPreviewRow),
    });
  });

  app.post('/api/assistant/tasks/:id/plan/approve', async c => {
    const actor = requireActor(c.get('actor'));
    const input = z.object({
      planRevision: z.number().int().positive(),
    }).parse(await c.req.json());
    const taskRow = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(c.req.param('id')) as DbTaskRow | undefined;
    if (!taskRow) throw new HttpError(404, 'Không tìm thấy task.');
    const project = projectFor(sql, taskRow.project_id, actor);
    requireAISuitability(project);
    if (taskRow.requested_by !== actor.id && project.role !== 'lead') {
      throw new HttpError(403, 'Chỉ người tạo task hoặc Lead mới có quyền duyệt plan.');
    }

    const plan = taskRow.plan ? JSON.parse(taskRow.plan) : null;
    if (!plan) throw new HttpError(400, 'Task chưa có plan để duyệt.');
    if (input.planRevision !== plan.revision) {
      throw new HttpError(409, `Revision plan không khớp (hiện tại: ${plan.revision}, gửi lên: ${input.planRevision}).`);
    }
    if (taskRow.approved_plan_revision !== null || !['queued', 'planning', 'awaiting_approval'].includes(taskRow.status)) {
      throw new HttpError(409, 'Task không còn ở giai đoạn duyệt plan.');
    }
    if (taskRow.plan_revision !== plan.revision) {
      throw new HttpError(409, 'Revision plan không khớp.');
    }
    if (pendingOptionCards(taskRow.id).length > 0) {
      throw new HttpError(409, 'Cần trả lời các câu hỏi đang chờ trước khi duyệt plan.');
    }

    const stamp = new Date().toISOString();
    const runId = randomUUID();
    const jobId = randomUUID();

    sql.transaction(() => {
      const approvalUpdate = sql.prepare(`
        UPDATE assistant_tasks
        SET approved_plan_revision = ?,
            approved_by = ?,
            approved_at = ?,
            status = 'running',
            stop_requested = 0,
            updated_at = ?
        WHERE id = ? AND plan_revision = ? AND approved_plan_revision IS NULL
      `).run(input.planRevision, actor.id, stamp, stamp, taskRow.id, input.planRevision);
      if (approvalUpdate.changes !== 1) {
        throw new HttpError(409, 'Task đã được thay đổi. Tải lại rồi thử lại.');
      }

      recordAssistantEvent(sql, taskRow.id, taskRow.project_id, {
        kind: 'plan_approved',
        approval: {
          taskId: taskRow.id as any,
          planRevision: input.planRevision,
          approvedBy: actor.id,
          approvedAt: stamp,
        },
      }, actor.id, stamp);

      let workflowId = taskRow.workflow_id as string | null;
      let branchId = taskRow.branch_id as string | null;
      let graphSnapshot: WorkflowGraph | null = null;

      if (workflowId) {
        const wfRow = sql.prepare('SELECT id, current_branch_id, graph FROM workflows WHERE id = ?').get(workflowId) as { id: string; current_branch_id: string | null; graph: string } | undefined;
        if (wfRow) {
          branchId = branchId ?? wfRow.current_branch_id;
          const branchRow = branchId && branchId !== wfRow.current_branch_id
            ? sql.prepare('SELECT graph FROM workflow_branches WHERE id = ? AND workflow_id = ?').get(branchId, wfRow.id) as { graph: string } | undefined
            : undefined;
          try {
            graphSnapshot = JSON.parse(branchRow?.graph ?? wfRow.graph) as WorkflowGraph;
          } catch {
            graphSnapshot = null;
          }
        } else {
          workflowId = null;
        }
      }

      if (!workflowId) {
        const def = ensureDefaultWorkflow(taskRow.project_id, actor.id);
        workflowId = def.id;
        branchId = def.branchId;
        graphSnapshot = def.graph;
        sql.prepare('UPDATE assistant_tasks SET workflow_id = ?, branch_id = ? WHERE id = ?').run(workflowId, branchId, taskRow.id);
      }

      let attachedAssetList: string[] = [];
      try {
        attachedAssetList = typeof taskRow.attached_asset_ids === 'string'
          ? JSON.parse(taskRow.attached_asset_ids || '[]')
          : (taskRow.attached_asset_ids ?? []);
      } catch {
        attachedAssetList = [];
      }
      const planRefs = plan.references as Array<{ assetId?: string }> | undefined;
      const firstRefAssetId = planRefs?.[0]?.assetId ?? attachedAssetList[0];

      const parsedGraph = (graphSnapshot && Array.isArray(graphSnapshot.nodes) && graphSnapshot.nodes.length > 0)
        ? graphSnapshot
        : createDefaultGraph(taskRow.project_id, workflowId, branchId ?? 'main', {
          prompt: plan.goal,
          assetId: firstRefAssetId,
        });

      if (parsedGraph && Array.isArray(parsedGraph.nodes)) {
        for (const node of parsedGraph.nodes) {
          if (node.type === 'PromptText' && (!node.widgetValues?.text || node.widgetValues.text === '')) {
            node.widgetValues = { ...node.widgetValues, text: plan.goal };
          }
        }
      }

      sql.prepare(`
        INSERT INTO workflow_runs(
          id, project_id, task_id, workflow_id, branch_id, iteration,
          status, graph_snapshot, prompt_snapshot, requested_model,
          created_by, created_at, updated_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        runId, taskRow.project_id, taskRow.id, workflowId,
        branchId ?? null, 1, 'queued', JSON.stringify(parsedGraph),
        JSON.stringify({ goal: plan.goal, references: plan.references }),
        plan.imageModel ?? 'ag/gemini-3.1-flash-image', actor.id, stamp, stamp
      );

      enqueueGenerationJob(sql, {
        id: jobId,
        projectId: taskRow.project_id,
        taskId: taskRow.id,
        runId,
        nodeId: 'node-image-gen',
        kind: 'image',
        idempotencyKey: `init-${taskRow.id}-${runId}-iter1`,
        payloadHash: digest(`init-${taskRow.id}-${runId}-iter1`),
        payload: {
          goal: plan.goal,
          prompt: plan.goal,
          references: plan.references ?? [],
          imageModel: plan.imageModel,
        },
        requestedModel: plan.imageModel ?? 'ag/gemini-3.1-flash-image',
      });
    })();

    publishChange(taskRow.project_id);
    const updatedTask = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(taskRow.id) as any;
    return c.json({
      task: formatTaskRow(updatedTask),
      planApproval: {
        taskId: taskRow.id,
        planRevision: input.planRevision,
        approvedBy: actor.id,
        approvedAt: stamp,
      },
    });
  });

  app.post('/api/assistant/tasks/:id/answers', async c => {
    const actor = requireActor(c.get('actor'));
    const input = z.object({
      planRevision: z.number().int().positive(),
      answers: z.array(z.object({
        cardId: z.string().min(1).max(200),
        choiceIds: z.array(z.string().min(1).max(200)).min(1).max(50),
        freeText: z.string().max(2000).optional(),
      })).min(1).max(50),
    }).parse(await c.req.json());
    const taskRow = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(c.req.param('id')) as DbTaskRow | undefined;
    if (!taskRow) throw new HttpError(404, 'Không tìm thấy task.');
    const project = projectFor(sql, taskRow.project_id, actor);
    requireAISuitability(project);
    if (taskRow.requested_by !== actor.id && project.role !== 'lead') {
      throw new HttpError(403, 'Chỉ người tạo task hoặc Lead mới có quyền trả lời câu hỏi.');
    }
    if (taskRow.approved_plan_revision !== null || !['queued', 'planning', 'awaiting_approval'].includes(taskRow.status)) {
      throw new HttpError(409, 'Task không còn ở giai đoạn trả lời câu hỏi.');
    }
    const plan = taskRow.plan ? JSON.parse(taskRow.plan) as AssistantPlan : null;
    if (!plan) throw new HttpError(400, 'Task chưa có plan để cập nhật.');
    if (input.planRevision !== plan.revision || taskRow.plan_revision !== plan.revision) {
      throw new HttpError(409, `Revision plan không khớp (hiện tại: ${plan.revision}, gửi lên: ${input.planRevision}).`);
    }
    const cards = pendingOptionCards(taskRow.id);
    if (cards.length === 0) throw new HttpError(409, 'Không có câu hỏi nào đang chờ trả lời.');
    const byCard = new Map<string, (typeof input.answers)[number]>();
    for (const answer of input.answers) {
      if (!cards.some(card => card.id === answer.cardId)) throw new HttpError(400, `Câu hỏi không đang chờ trả lời: ${answer.cardId}`);
      if (byCard.has(answer.cardId)) throw new HttpError(400, `Câu hỏi bị trả lời nhiều lần: ${answer.cardId}`);
      byCard.set(answer.cardId, answer);
    }
    if (byCard.size !== cards.length) throw new HttpError(400, 'Cần trả lời tất cả câu hỏi đang chờ.');
    const recorded: Record<string, string[]> = {};
    const freeTexts: Record<string, string> = {};
    const summary: string[] = [];
    const criteria: string[] = [];
    for (const card of cards) {
      const answer = byCard.get(card.id)!;
      if (new Set(answer.choiceIds).size !== answer.choiceIds.length) throw new HttpError(400, `Lựa chọn bị trùng: ${card.id}`);
      const chosen: OptionChoice[] = [];
      for (const choiceId of answer.choiceIds) {
        const choice = card.choices.find(value => value.id === choiceId);
        if (!choice) throw new HttpError(400, `Lựa chọn không hợp lệ: ${choiceId}`);
        chosen.push(choice);
      }
      if (!card.multiple && chosen.length !== 1) throw new HttpError(400, `Câu hỏi chỉ nhận một lựa chọn: ${card.id}`);
      const typed = (answer.freeText ?? '').replace(/\s+/g, ' ').trim();
      const usesFreeText = chosen.some(choice => choice.freeText);
      if (usesFreeText && !typed) throw new HttpError(400, `Cần nhập nội dung tự mô tả: ${card.id}`);
      if (!usesFreeText && typed) throw new HttpError(400, `Câu hỏi không có lựa chọn tự mô tả: ${card.id}`);
      const labels = chosen.map(choice => choice.freeText ? typed : choice.label);
      recorded[card.id] = answer.choiceIds;
      if (typed) freeTexts[card.id] = typed;
      summary.push(...labels);
      criteria.push(`Phản ánh câu trả lời: ${card.question} ${labels.join(', ')}`);
    }
    const stamp = new Date().toISOString();
    const nextPlan: AssistantPlan = {
      ...plan,
      revision: plan.revision + 1,
      goal: `${plan.goal} (${summary.join(', ')})`,
      evaluationCriteria: [...new Set([...plan.evaluationCriteria, ...criteria])],
      createdAt: stamp,
    };
    sql.transaction(() => {
      const updated = sql.prepare("UPDATE assistant_tasks SET plan = ?, plan_revision = ?, updated_at = ? WHERE id = ? AND plan_revision = ? AND approved_plan_revision IS NULL AND status IN ('queued', 'planning', 'awaiting_approval')")
        .run(JSON.stringify(nextPlan), nextPlan.revision, stamp, taskRow.id, input.planRevision);
      if (updated.changes !== 1) throw new HttpError(409, 'Task đã được thay đổi. Tải lại rồi thử lại.');
      recordAssistantEvent(sql, taskRow.id, taskRow.project_id, {
        kind: 'options_answered',
        answers: recorded,
        ...(Object.keys(freeTexts).length ? { freeText: freeTexts } : {}),
      }, actor.id, stamp);
      recordAssistantEvent(sql, taskRow.id, taskRow.project_id, { kind: 'plan_created', plan: nextPlan }, actor.id, stamp);
    })();
    publishChange(taskRow.project_id);
    const updatedTask = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(taskRow.id) as DbTaskRow;
    return c.json({ task: formatTaskRow(updatedTask), plan: nextPlan });
  });

  app.post('/api/assistant/tasks/:id/stop', async c => {
    const actor = requireActor(c.get('actor'));
    const taskRow = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(c.req.param('id')) as any;
    if (!taskRow) throw new HttpError(404, 'Không tìm thấy task.');
    const project = projectFor(sql, taskRow.project_id, actor);
    requireAISuitability(project);
    if (taskRow.requested_by !== actor.id && project.role !== 'lead') {
      throw new HttpError(403, 'Chỉ người tạo task hoặc Lead mới có quyền dừng task.');
    }
    const input = z.object({ reason: z.string().optional() }).parse(await c.req.json().catch(() => ({})));
    requestTaskStop(sql, taskRow.id, actor.id, input.reason);
    publishChange(taskRow.project_id);
    const updatedTask = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(taskRow.id) as any;
    return c.json({ task: formatTaskRow(updatedTask) });
  });

  app.post('/api/assistant/tasks/:id/resume', async c => {
    const actor = requireActor(c.get('actor'));
    const taskRow = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(c.req.param('id')) as any;
    if (!taskRow) throw new HttpError(404, 'Không tìm thấy task.');
    const project = projectFor(sql, taskRow.project_id, actor);
    requireAISuitability(project);
    if (taskRow.requested_by !== actor.id && project.role !== 'lead') {
      throw new HttpError(403, 'Chỉ người tạo task hoặc Lead mới có quyền tiếp tục task.');
    }
    if (taskRow.status === 'blocked') {
      throw new HttpError(409, 'Task đang bị lỗi chặn (blocked), vui lòng kiểm tra cấu hình.');
    }
    const stamp = new Date().toISOString();
    sql.transaction(() => {
      sql.prepare(`
        UPDATE assistant_tasks
        SET status = 'running',
            stop_requested = 0,
            stop_requested_by = NULL,
            stop_requested_at = NULL,
            updated_at = ?
        WHERE id = ?
      `).run(stamp, taskRow.id);

      recordAssistantEvent(sql, taskRow.id, taskRow.project_id, {
        kind: 'resumed',
        by: actor.id,
      }, actor.id, stamp);

      const countRow = sql.prepare("SELECT COUNT(*) AS c FROM generation_jobs WHERE task_id = ? AND status IN ('pending', 'claimed')").get(taskRow.id);
      const pendingCount = countRow && typeof countRow === 'object' && 'c' in countRow && typeof countRow.c === 'number' ? countRow.c : 0;
      if (pendingCount === 0 && taskRow.approved_plan_revision) {
        const plan = taskRow.plan ? (typeof taskRow.plan === 'string' ? JSON.parse(taskRow.plan) : taskRow.plan) : null;
        const runId = randomUUID();
        let workflowId = taskRow.workflow_id as string | null;
        let branchId = taskRow.branch_id as string | null;
        if (!workflowId) {
          const def = ensureDefaultWorkflow(taskRow.project_id, actor.id);
          workflowId = def.id;
          branchId = def.branchId;
          sql.prepare('UPDATE assistant_tasks SET workflow_id = ?, branch_id = ? WHERE id = ?').run(workflowId, branchId, taskRow.id);
        }
        let graphObj: WorkflowGraph | null = null;
        const wfRow = sql.prepare('SELECT graph, current_branch_id FROM workflows WHERE id = ?').get(workflowId) as { graph: string; current_branch_id: string | null } | undefined;
        if (wfRow) {
          const branchRow = branchId && branchId !== wfRow.current_branch_id
            ? sql.prepare('SELECT graph FROM workflow_branches WHERE id = ? AND workflow_id = ?').get(branchId, workflowId) as { graph: string } | undefined
            : undefined;
          try { graphObj = JSON.parse(branchRow?.graph ?? wfRow.graph) as WorkflowGraph; } catch { graphObj = null; }
        }
        const resumeGraph = (graphObj && Array.isArray(graphObj.nodes) && graphObj.nodes.length > 0)
          ? graphObj
          : createDefaultGraph(taskRow.project_id, workflowId, branchId ?? 'main', { prompt: plan?.goal });

        sql.prepare(`
          INSERT INTO workflow_runs(
            id, project_id, task_id, workflow_id, branch_id, iteration,
            status, graph_snapshot, prompt_snapshot, requested_model,
            created_by, created_at, updated_at
          ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          runId, taskRow.project_id, taskRow.id, workflowId,
          branchId ?? null, (taskRow.iteration || 0) + 1, 'queued', JSON.stringify(resumeGraph),
          JSON.stringify({ goal: plan?.goal }), plan?.imageModel ?? 'ag/gemini-3.1-flash-image',
          actor.id, stamp, stamp
        );
        enqueueGenerationJob(sql, {
          projectId: taskRow.project_id,
          taskId: taskRow.id,
          runId,
          nodeId: 'node-image-gen',
          kind: 'image',
          idempotencyKey: `resume-${taskRow.id}-${runId}`,
          payloadHash: digest(`resume-${taskRow.id}-${runId}`),
          payload: { goal: plan?.goal, references: plan?.references ?? [] },
          requestedModel: plan?.imageModel ?? 'ag/gemini-3.1-flash-image',
        });
      }
    })();
    publishChange(taskRow.project_id);
    const updatedTask = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(taskRow.id) as any;
    return c.json({ task: formatTaskRow(updatedTask) });
  });

  app.get('/api/assistant/tasks/:id/previews', c => {
    const actor = requireActor(c.get('actor'));
    const taskRow = sql.prepare('SELECT * FROM assistant_tasks WHERE id = ?').get(c.req.param('id')) as any;
    if (!taskRow) throw new HttpError(404, 'Không tìm thấy task.');
    const project = projectFor(sql, taskRow.project_id, actor);
    requireAIRead(project);
    const rows = sql.prepare('SELECT * FROM preview_outputs WHERE task_id = ? ORDER BY created_at ASC').all(taskRow.id) as DbPreviewRow[];
    return c.json({ previews: rows.map(formatPreviewRow) });
  });
  app.get('/api/projects/:id/previews/:previewId/media', async c => {
    const actor = requireActor(c.get('actor'));
    const project = projectFor(sql, c.req.param('id'), actor);
    requireAISuitability(project);
    const preview = sql.prepare('SELECT path, mime_type FROM preview_outputs WHERE id = ? AND project_id = ?').get(c.req.param('previewId'), project.id) as { path: string; mime_type: string } | undefined;
    if (!preview) throw new HttpError(404, 'Không tìm thấy preview.');
    const fullPath = resolve(mediaRoot, preview.path);
    const file = await open(fullPath, 'r').catch(error => {
      if (error.code === 'ENOENT') throw new HttpError(404, 'File preview không tồn tại trên đĩa.');
      throw error;
    });
    try {
      const { size } = await file.stat();
      requireAISuitability(projectFor(sql, project.id, requireActor(currentActor(c.req.raw))));
      c.header('Content-Length', String(size));
      c.header('Content-Type', preview.mime_type || 'image/png');
      c.header('X-Content-Type-Options', 'nosniff');
      c.header('Cache-Control', 'private, no-store');
      c.header('Content-Security-Policy', "default-src 'none'; sandbox");
      if (c.req.method === 'HEAD' || !size) { await file.close(); return c.body(null); }
      const stream = file.createReadStream({ signal: c.req.raw.signal });
      return c.body(Readable.toWeb(stream, { strategy: { highWaterMark: 1 } }) as ReadableStream);
    } catch (error) { await file.close(); throw error; }
  });

  app.post('/api/projects/:id/previews/:previewId/save', async c => {
    const actor = requireActor(c.get('actor'));
    const project = projectFor(sql, c.req.param('id'), actor);
    requireAISuitability(project);
    requireCapability(project, 'add');

    const preview = sql.prepare('SELECT * FROM preview_outputs WHERE id = ? AND project_id = ?').get(c.req.param('previewId'), project.id) as any;
    if (!preview) throw new HttpError(404, 'Không tìm thấy preview trong project này.');
    if (preview.saved_asset_id) {
      throw new HttpError(409, 'Preview này đã được lưu vào moodboard.');
    }

    const input = z.object({
      placeOnBoard: z.boolean().default(true),
    }).parse(await c.req.json().catch(() => ({ placeOnBoard: true })));

    const stamp = new Date().toISOString();
    const assetId = randomUUID();
    let boardItemId: string | null = null;

    sql.transaction(() => {
      sql.prepare(`
        INSERT INTO assets(id, project_id, media_hash, name, status, uploader_id, width, height, created_at, updated_at)
        VALUES(?, ?, ?, ?, 'ready', ?, ?, ?, ?, ?)
      `).run(assetId, project.id, preview.media_hash, `AI Generated Preview ${preview.id.slice(0, 8)}`, actor.id, preview.width || 1024, preview.height || 1024, stamp, stamp);

      sql.prepare(`
        INSERT INTO asset_variants(id, asset_id, variant, path, byte_size, width, height, created_at)
        VALUES(?, ?, 'original', ?, ?, ?, ?, ?)
      `).run(randomUUID(), assetId, preview.path, preview.byte_size, preview.width, preview.height, stamp);
      sql.prepare(`
        INSERT INTO asset_variants(id, asset_id, variant, path, byte_size, width, height, created_at)
        VALUES(?, ?, 'display', ?, ?, ?, ?, ?)
      `).run(randomUUID(), assetId, preview.path, preview.byte_size, preview.width, preview.height, stamp);
      sql.prepare(`
        INSERT INTO asset_variants(id, asset_id, variant, path, byte_size, width, height, created_at)
        VALUES(?, ?, 'thumbnail', ?, ?, ?, ?, ?)
      `).run(randomUUID(), assetId, preview.path, preview.byte_size, preview.width, preview.height, stamp);

      if (input.placeOnBoard) {
        boardItemId = randomUUID();
        const pw = preview.width || 1024;
        const ph = preview.height || 1024;
        const height = (320 * ph) / pw;
        const origin = freePlacement(sql, project.id, 320, height);
        sql.prepare(`
          INSERT INTO board_items(id, project_id, asset_id, x, y, width, height, created_at, updated_at)
          VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(boardItemId, project.id, assetId, origin.x, origin.y, 320, height, stamp, stamp);
      }

      sql.prepare(`
        UPDATE preview_outputs
        SET saved_asset_id = ?, saved_by = ?, saved_at = ?, selected = 1
        WHERE id = ?
      `).run(assetId, actor.id, stamp, preview.id);

      sql.prepare(`
        INSERT INTO asset_lineage(
          asset_id, project_id, preview_id, task_id, run_id, workflow_id,
          branch_id, workflow_revision, node_id, parameters, created_by, created_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        assetId, project.id, preview.id, preview.task_id, preview.run_id, preview.workflow_id,
        preview.branch_id, 1, preview.node_id, JSON.stringify({ model: preview.model }), actor.id, stamp
      );

      recordAssistantEvent(sql, preview.task_id, project.id, {
        kind: 'preview_saved',
        previewId: preview.id,
        assetId: assetId as unknown as AssetId,
      }, actor.id, stamp);

      sql.prepare('UPDATE projects SET revision = revision + 1, updated_at = ? WHERE id = ?').run(stamp, project.id);
    })();

    publishChange(project.id);

    return c.json({
      assetId: assetId as unknown as AssetId,
      boardItemId,
      lineage: {
        assetId: assetId as unknown as AssetId,
        previewId: preview.id,
        taskId: preview.task_id as unknown as TaskId,
        runId: preview.run_id as unknown as RunId,
        workflowId: preview.workflow_id as unknown as WorkflowId,
        graphRevision: 1,
        nodeId: preview.node_id as unknown as NodeId,
        parameters: { model: preview.model },
        createdAt: stamp,
      },
    });
  });

  interface DbWorkflowRow {
    id: string;
    project_id: string;
    name: string;
    revision: number;
    current_branch_id: string | null;
    graph: string;
    created_by: string;
    created_at: string;
    updated_at: string;
  }

  interface DbBranchRow {
    id: string;
    workflow_id: string;
    project_id: string;
    name: string;
    parent_branch_id: string | null;
    source_node_id: string | null;
    base_revision: number;
    graph: string;
    created_at: string;
    updated_at: string;
  }

  interface DbTaskRow {
    id: string;
    project_id: string;
    conversation_id: string;
    workflow_id: string | null;
    branch_id: string | null;
    requested_by: string;
    status: string;
    mode: string;
    plan: string | null;
    plan_revision: number;
    approved_plan_revision: number | null;
    approved_by: string | null;
    approved_at: string | null;
    attached_asset_ids: string;
    iteration: number;
    provider_call_count: number;
    stop_requested: number;
    stop_requested_by: string | null;
    stop_requested_at: string | null;
    error: string | null;
    created_at: string;
    updated_at: string;
    started_at: string | null;
    ended_at: string | null;
  }

  interface DbRunRow {
    id: string;
    project_id: string;
    task_id: string | null;
    workflow_id: string;
    branch_id: string | null;
    iteration: number;
    status: string;
    graph_snapshot: string;
    prompt_snapshot: string;
    requested_model: string | null;
    returned_model: string | null;
    error: string | null;
    created_by: string;
    created_at: string;
    updated_at: string;
    started_at: string | null;
    finished_at: string | null;
  }

  interface DbPreviewRow {
    id: string;
    project_id: string;
    task_id: string;
    run_id: string;
    job_id: string | null;
    workflow_id: string;
    branch_id: string | null;
    node_id: string;
    mime_type: string;
    width: number;
    height: number;
    media_hash: string;
    input_asset_ids: string;
    selected: number;
    saved_asset_id: string | null;
    created_at: string;
  }

  function formatTaskRow(row: DbTaskRow) {
    return {
      id: row.id,
      projectId: row.project_id,
      conversationId: row.conversation_id,
      workflowId: row.workflow_id,
      branchId: row.branch_id,
      requestedBy: row.requested_by,
      status: row.status,
      mode: row.mode,
      plan: row.plan ? (typeof row.plan === 'string' ? JSON.parse(row.plan) : row.plan) : null,
      planRevision: row.plan_revision,
      approvedPlanRevision: row.approved_plan_revision,
      approvedBy: row.approved_by,
      approvedAt: row.approved_at,
      attachedAssetIds: typeof row.attached_asset_ids === 'string' ? JSON.parse(row.attached_asset_ids || '[]') : row.attached_asset_ids,
      iteration: row.iteration,
      providerCallCount: row.provider_call_count,
      stopRequested: Boolean(row.stop_requested),
      stopRequestedBy: row.stop_requested_by,
      stopRequestedAt: row.stop_requested_at,
      error: row.error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      startedAt: row.started_at,
      endedAt: row.ended_at,
    };
  }

  function formatRunRow(row: DbRunRow) {
    return {
      id: row.id,
      projectId: row.project_id,
      taskId: row.task_id,
      workflowId: row.workflow_id,
      branchId: row.branch_id,
      iteration: row.iteration,
      status: row.status,
      graphSnapshot: typeof row.graph_snapshot === 'string' ? JSON.parse(row.graph_snapshot) : row.graph_snapshot,
      promptSnapshot: typeof row.prompt_snapshot === 'string' ? JSON.parse(row.prompt_snapshot || '{}') : row.prompt_snapshot,
      requestedModel: row.requested_model,
      returnedModel: row.returned_model,
      error: row.error,
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    };
  }

  function formatPreviewRow(row: DbPreviewRow) {
    return {
      id: row.id,
      projectId: row.project_id,
      taskId: row.task_id,
      runId: row.run_id,
      jobId: row.job_id,
      workflowId: row.workflow_id,
      branchId: row.branch_id,
      nodeId: row.node_id,
      mime: row.mime_type,
      width: row.width,
      height: row.height,
      contentHash: row.media_hash,
      inputAssetIds: typeof row.input_asset_ids === 'string' ? JSON.parse(row.input_asset_ids || '[]') : (row.input_asset_ids || []),
      selected: Boolean(row.selected),
      savedAssetId: row.saved_asset_id,
      createdAt: row.created_at,
    };
  }

  let workerHandle: WorkerHandle | null = null;
  if (options.startWorkerLoop) {
    try {
      workerHandle = startWorker({ db: sql, mediaRoot });
    } catch (err) {
      console.error('[Worker] Failed to start background worker:', err);
    }
  }
  const serverApp = app as unknown as Hono<AppEnv> & { workerHandle: WorkerHandle | null; close: () => Promise<void> };
  serverApp.workerHandle = workerHandle;
  serverApp.close = async () => {
    await Promise.all([uploads.close(), workerHandle && stopWorker(workerHandle),
    Promise.allSettled([...remoteIngest.values()].map(entry => entry.promise))]);
  };
  return serverApp;
}
export function createDatabase(path = process.env.DATABASE_PATH ?? 'data/archiver.sqlite') { if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true }); return openDatabase(path); }
