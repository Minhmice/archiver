import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { HttpError, projectFor, requireCapability, type Actor } from './auth.js';
import { freePlacement, isDuplicate, publishChange, recordEvent } from './board.js';
import { hydrateAsset, validateUpload } from './ingest.js';
import { resourceBudget } from './resources.js';

type Mode = 'normal' | 'optimize';
interface Job {
  asset_id: string; item_id: string; project_id: string; actor_id: string;
  guest: number; mode: Mode; path: string; created_at: string;
}

// The API is the sole queue owner. Workers only transform bytes; all writes stay here.
export function createUploadQueue(sql: Database.Database, root: string) {
  const directory = join(root, '.uploads');
  const active = new Map<string, Promise<void>>();
  let closing = false;
  const pending = sql.prepare('SELECT * FROM upload_queue WHERE error IS NULL ORDER BY created_at,rowid LIMIT 4');
  const remove = sql.prepare('DELETE FROM upload_queue WHERE asset_id=?');
  const placement = sql.prepare('SELECT x,y,revision,deleted_at FROM board_items WHERE id=? AND asset_id=? AND project_id=?');
  function authorize(job: Job) {
    const user = job.guest ? sql.prepare(`SELECT g.id,g.name,g.project_id AS projectId,'client' AS role FROM guest_actors g
      JOIN guest_shares gs ON gs.guest_id=g.id JOIN share_tokens s ON gs.share_id=s.id AND s.project_id=g.project_id
      WHERE g.id=? AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at>?)`).get(job.actor_id, new Date().toISOString())
      : sql.prepare('SELECT id,name,role FROM users WHERE id=?').get(job.actor_id);
    if (!user) throw new HttpError(403, 'Quyền tải lên đã bị thu hồi.');
    requireCapability(projectFor(sql, job.project_id, { ...user as Actor, guest: !!job.guest }), 'add');
    const item = placement.get(job.item_id, job.asset_id, job.project_id) as { x: number; y: number; revision: number; deleted_at: string | null } | undefined;
    if (!item) throw new HttpError(404, 'Ảnh đã được dọn khỏi board.');
    return item;
  }

  async function processJob(job: Job, staged?: Buffer) {
    const { asset_id: id, project_id: project, item_id: itemId } = job;
    const file = join(directory, job.path);
    const started = performance.now();
    if (process.env.ARCHIVER_METRICS === '1') console.info('[UploadQueue::start]', JSON.stringify({
      waitMs: Date.now() - Date.parse(job.created_at), active: active.size + 1,
    }));
    try {
      authorize(job);
      const bytes = staged ?? await readFile(file);
      await hydrateAsset(sql, root, id, bytes, job.mode, {
        onPreview: async (blob, width, height) => {
          const stamp = new Date().toISOString();
          sql.transaction(() => {
            authorize(job);
            sql.prepare('INSERT OR IGNORE INTO media_objects(hash,path,byte_size,created_at) VALUES(?,?,?,?)').run(blob.hash, blob.path, blob.byteSize, stamp);
            sql.prepare(`INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,width,height,created_at) VALUES(?,?,'thumbnail',?,?,?,?,?)
              ON CONFLICT(asset_id,variant) DO UPDATE SET path=excluded.path,byte_size=excluded.byte_size,width=excluded.width,height=excluded.height`)
              .run(randomUUID(), id, blob.path, blob.byteSize, width, height, stamp);
            sql.prepare('UPDATE assets SET media_hash=?,updated_at=? WHERE id=?').run(blob.hash, stamp, id);
            sql.prepare('UPDATE projects SET revision=revision+1,updated_at=? WHERE id=?').run(stamp, project);
          })();
          publishChange(project);
        },
        beforeCommit: () => { authorize(job); },
        afterCommit: () => {
          const item = authorize(job);
          const dimensions = sql.prepare('SELECT width,height FROM assets WHERE id=?').get(id) as { width: number; height: number };
          const height = 320 * dimensions.height / dimensions.width;
          // Never resurrect a trashed item or override an explicit move during processing.
          const point = item.revision || item.deleted_at ? item : freePlacement(sql, project, 320, height, item, itemId);
          sql.prepare('UPDATE board_items SET x=?,y=?,height=?,revision=revision+1,updated_at=? WHERE id=?')
            .run(point.x, point.y, height, new Date().toISOString(), itemId);
          remove.run(id);
        },
      });
    } catch (error) {
      const message = error instanceof HttpError ? error.message : 'Không xử lý được ảnh. Hãy thử lại.';
      const deleted = !placement.get(itemId, id, project);
      sql.transaction(() => {
        if (deleted) { remove.run(id); return; }
        sql.prepare('UPDATE upload_queue SET error=? WHERE asset_id=?').run(message, id);
        sql.prepare("UPDATE assets SET status='failed',error=? WHERE id=?").run(message, id);
      })();
      publishChange(project);
      if (!deleted) return; // Keep the staged source for an explicit retry.
    }
    if (process.env.ARCHIVER_METRICS === '1') console.info('[UploadQueue::finish]', JSON.stringify({ processingMs: performance.now() - started }));
    await rm(file, { force: true }).catch(error => console.error('[UploadQueue::cleanup]', error));
  }

  // Only reuse bytes when this upload starts immediately. Backlog and recovery stay on disk.
  function pump(stagedId?: string, staged?: Buffer) {
    if (closing) return;
    for (const job of pending.all() as Job[]) {
      if (active.size >= resourceBudget().jobs) break;
      if (active.has(job.asset_id)) continue;
      const work = processJob(job, job.asset_id === stagedId ? staged : undefined).catch(error => {
        // A queue write failure must not spin on this job; restart replays uncommitted work.
        closing = true;
        console.error('[UploadQueue::processJob]', error);
      }).finally(() => { active.delete(job.asset_id); pump(); });
      active.set(job.asset_id, work);
    }
  }

  async function enqueue(project: string, actor: Actor, commandId: string, file: File, mode: Mode,
    requested: { x: number; y: number }, reauthorize: () => void) {
    const fingerprint = { name: file.name, size: file.size, mode };
    const id = randomUUID(), itemId = randomUUID();
    const bytes = Buffer.from(await file.arrayBuffer());
    await validateUpload(bytes);
    await cleanup;
    await mkdir(directory, { recursive: true });
    const disk = await statfs(directory);
    if (Number(disk.bavail) * Number(disk.bsize) < bytes.length + 100 * 1024 * 1024) throw new HttpError(507, 'Ổ đĩa sắp đầy.');
    const path = join(directory, id);
    let committed = false;
    try {
      await writeFile(path, bytes, { flag: 'wx', mode: 0o600, flush: true });
      committed = sql.transaction(() => {
        reauthorize();
        if (closing) throw new HttpError(503, 'Hàng đợi đang dừng.');
        if (isDuplicate(sql, project, actor, commandId, 'upload', fingerprint)) return false;
        const point = freePlacement(sql, project, 320, 240, requested);
        const stamp = new Date().toISOString();
        sql.prepare("INSERT INTO assets(id,project_id,name,status,uploader_id,created_at,updated_at) VALUES(?,?,?,'fetching',?,?,?)")
          .run(id, project, file.name, actor.id, stamp, stamp);
        sql.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,created_at,updated_at) VALUES(?,?,?,?,?,320,240,?,?)')
          .run(itemId, project, id, point.x, point.y, stamp, stamp);
        sql.prepare('INSERT INTO upload_queue(asset_id,item_id,project_id,actor_id,guest,mode,path,created_at) VALUES(?,?,?,?,?,?,?,?)')
          .run(id, itemId, project, actor.id, Number(actor.guest), mode, id, stamp);
        recordEvent(sql, project, actor, commandId, 'upload', fingerprint);
        return true;
      })();
    } finally {
      if (!committed) await rm(path, { force: true });
    }
    if (committed) { publishChange(project); pump(id, bytes); }
  }

  function retry(project: string, id: string, actor: Actor) {
    const job = sql.prepare('SELECT * FROM upload_queue WHERE project_id=? AND asset_id=? AND error IS NOT NULL').get(project, id) as Job | undefined;
    if (!job) return false;
    if (actor.id !== job.actor_id) requireCapability(projectFor(sql, project, actor), 'lead');
    authorize(job);
    sql.transaction(() => {
      sql.prepare('UPDATE upload_queue SET error=NULL,created_at=? WHERE asset_id=?').run(new Date().toISOString(), id);
      sql.prepare("UPDATE assets SET status='fetching',error=NULL WHERE id=?").run(id);
    })();
    publishChange(project);
    pump();
    return true;
  }
  // A crash may leave a staged file before INSERT or after the final transaction.
  // Snapshot ownership before accepting new files; never touch another directory.
  const owned = new Set(sql.prepare('SELECT path FROM upload_queue').pluck().all());
  const cleanup = readdir(directory).then(async files => {
    for (const file of files) {
      if (!owned.has(file) && /^[a-f0-9-]{36}$/.test(file)) await rm(join(directory, file), { force: true });
    }
  }).catch(error => { if (error.code !== 'ENOENT') console.error('[UploadQueue::cleanup]', error); });
  pump();
  return { enqueue, retry, async close() { closing = true; await Promise.all([cleanup, ...active.values()]); } };
}
