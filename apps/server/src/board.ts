import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { findPlacement, placementGap } from './placement.js';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { HttpError, projectFor, requireCapability, type Actor } from './auth.js';

export interface Placement { id: string; project_id: string; asset_id: string; x: number; y: number; width: number; height: number; z_index: number; revision: number; deleted_at: string | null; created_at: string; updated_at: string }
interface AssetRow { id: string; project_id: string; media_hash: string | null; name: string; source_url: string | null; status: string; error: string | null; uploader_id: string; width: number | null; height: number | null; colors: string; tags: string; created_at: string; updated_at: string }
export const changedListeners = new Set<(projectId: string) => void>();
export function publishChange(projectId: string) { for (const listener of changedListeners) listener(projectId); }
// A restart, different viewer/role, or expired journal window forces a full snapshot.
const cursorKey = randomBytes(32);
export function board(sql: Database.Database, projectId: string, actor: Actor, since?: string) {
  const project = projectFor(sql, projectId, actor);
  const { first, last } = sql.prepare(`SELECT COALESCE((SELECT MIN(seq) FROM board_changes),1) AS first,
    COALESCE((SELECT MAX(seq) FROM board_changes),0) AS last`).get() as { first: number; last: number };
  const token = (seq: number, revision: number) => {
    const signature = createHmac('sha256', cursorKey).update(JSON.stringify([projectId, actor.id, project.role, seq, revision])).digest('base64url');
    return `${seq}.${revision}.${signature}`;
  };
  const cursor = token(last, project.revision);
  let changed: Set<string> | undefined;
  if (since && since.length <= 100) {
    const [seq, revision] = since.split('.', 2).map(Number);
    if (seq >= first - 1 && seq <= last && revision <= project.revision && since === token(seq, revision)) {
      const entries = sql.prepare('SELECT DISTINCT item_id FROM board_changes WHERE project_id=? AND seq>? LIMIT 257')
        .all(projectId, seq) as Array<{ item_id: string }>;
      if (entries.length <= 256) changed = new Set(entries.map(row => row.item_id));
    }
  }
  const rows = changed?.size === 0 ? [] : sql.prepare(`
    SELECT b.*, b.rowid AS placement_order, a.name, a.source_url, a.status, a.error, a.media_hash, a.colors, a.tags,
      a.status='failed' AND (a.source_url IS NOT NULL OR ((a.uploader_id=@actor OR @lead) AND
        EXISTS (SELECT 1 FROM upload_queue q WHERE q.asset_id=a.id AND q.error IS NOT NULL))) AS retryable,
      a.created_at AS uploaded, COALESCE(u.name,g.name,'Thành viên') AS uploader,
      COALESCE(o.byte_size,d.byte_size,0) AS bytes,
      COUNT(*) FILTER (WHERE r.kind='heart') AS hearts, COUNT(*) FILTER (WHERE r.kind='vote') AS votes,
      COUNT(*) FILTER (WHERE r.kind='heart' AND r.actor_id=@actor) AS hearted,
      COUNT(*) FILTER (WHERE r.kind='vote' AND r.actor_id=@actor) AS voted,
      EXISTS (SELECT 1 FROM deletion_requests q WHERE q.item_id=b.id AND q.status='pending') AS pending
    FROM board_items b JOIN assets a ON a.id=b.asset_id AND a.project_id=b.project_id
    LEFT JOIN users u ON u.id=a.uploader_id LEFT JOIN guest_actors g ON g.id=a.uploader_id
    LEFT JOIN asset_variants o ON o.asset_id=a.id AND o.variant='original'
    LEFT JOIN asset_variants d ON d.asset_id=a.id AND d.variant='display'
    LEFT JOIN reactions r ON r.item_id=b.id
    WHERE b.project_id=@projectId ${changed ? 'AND b.id IN (SELECT value FROM json_each(@ids))' : ''}
    GROUP BY b.id ORDER BY b.z_index,b.created_at,b.rowid
  `).all({ projectId, actor: actor.id, lead: Number(project.role === 'lead'), ids: changed ? JSON.stringify([...changed]) : null }) as Array<Placement & Pick<AssetRow, 'name' | 'source_url' | 'status' | 'error' | 'media_hash' | 'colors' | 'tags'> & {
    placement_order: number; retryable: number;
    uploaded: string; uploader: string; bytes: number; hearts: number; votes: number; hearted: number; voted: number; pending: number;
  }>;
  const items = rows.map(row => {
    changed?.delete(row.id);
    const media = `/api/projects/${projectId}/media/${row.asset_id}?variant=`;
    const version = row.media_hash && `&v=${encodeURIComponent(row.media_hash)}`;
    return {
      id: row.id, assetId: row.asset_id, name: row.name, sourceUrl: row.source_url, status: row.status, error: row.error,
      x: row.x, y: row.y, width: row.width, height: row.height, zIndex: row.z_index, revision: row.revision,
      placedAt: row.created_at, order: row.placement_order, canRetry: Boolean(row.retryable) && project.status === 'active',
      mediaUrl: version ? `${media}display${version}` : null, thumbnailUrl: version ? `${media}thumbnail${version}` : null,
      colors: JSON.parse(row.colors) as string[], tags: JSON.parse(row.tags) as string[], uploaderName: row.uploader,
      createdAt: row.uploaded, hearts: row.hearts, votes: row.votes, hearted: Boolean(row.hearted), voted: Boolean(row.voted),
      pendingDelete: Boolean(row.pending), deletedAt: row.deleted_at, format: version ? 'image' : null, fileSize: row.bytes,
    };
  });
  return { project, items, actor: { ...actor, role: project.role }, cursor, ...(changed && { baseCursor: since, removed: [...changed] }) };
}
export function freePlacement(sql: Database.Database, projectId: string, width: number, height: number, origin = { x: 0, y: 0 }, excludeId?: string) {
  const items = sql.prepare(`SELECT x,y,width,height FROM board_items WHERE project_id=? AND deleted_at IS NULL AND id IS NOT ?
    AND ((y < ? AND y+height > ?) OR (x < ? AND x+width > ?))`).all(projectId, excludeId ?? null,
    origin.y + height + placementGap, origin.y - placementGap, origin.x + width + placementGap, origin.x - placementGap) as Array<{ x: number; y: number; width: number; height: number }>;
  return findPlacement(items, width, height, origin);
}
export function recordEvent(sql: Database.Database, projectId: string, actor: Actor, id: string, type: string, payload: unknown) {
  const existing = sql.prepare('SELECT 1 FROM commands WHERE id=?').get(id);
  if (existing) return;
  const stamp = new Date().toISOString();
  sql.prepare('INSERT INTO commands(id,project_id,actor_id,type,payload,created_at) VALUES(?,?,?,?,?,?)').run(id, projectId, actor.id, type, JSON.stringify(payload), stamp);
  sql.prepare('UPDATE projects SET revision=revision+1,updated_at=? WHERE id=?').run(stamp, projectId);
  const project = sql.prepare('SELECT revision FROM projects WHERE id=?').get(projectId) as { revision: number };
  sql.prepare('INSERT INTO projection_events(project_id,sequence,command_id,type,payload,created_at) VALUES(?,?,?,?,?,?)').run(projectId, project.revision, id, type, JSON.stringify(payload), stamp);
  sql.prepare('INSERT INTO audit_logs(id,project_id,actor_id,action,metadata,created_at) VALUES(?,?,?,?,?,?)').run(randomUUID(), projectId, actor.id, type, JSON.stringify(payload), stamp);
}
export function isDuplicate(sql: Database.Database, projectId: string, actor: Actor, id: string, type: string, payload: unknown) {
  const prior = sql.prepare('SELECT project_id,actor_id,type,payload FROM commands WHERE id=?').get(id) as { project_id: string; actor_id: string; type: string; payload: string } | undefined;
  if (!prior) return false;
  if (prior.project_id !== projectId || prior.actor_id !== actor.id || prior.type !== type || prior.payload !== JSON.stringify(payload)) throw new HttpError(409, 'Mã thao tác đã dùng cho nội dung khác.'); return true;
}
const idsInput = z.object({ ids: z.array(z.string().min(1)).min(1).max(200) });
export const commandInput = z.object({ commandId: z.string().min(1).max(200), type: z.enum(['move', 'update', 'brief', 'react', 'request-delete', 'approve-delete', 'reject-delete', 'restore', 'purge', 'archive', 'clone', 'checkpoint', 'restore-checkpoint']), expectedRevision: z.number().int().optional(), payload: z.record(z.string(), z.unknown()) });
export function executeCommand(sql: Database.Database, projectId: string, actor: Actor, input: z.infer<typeof commandInput>, since?: string) {
  let cloneId: string | undefined;
  sql.transaction(() => {
    const project = projectFor(sql, projectId, actor);
    if (isDuplicate(sql, projectId, actor, input.commandId, input.type, input.payload)) return;
    const kind = input.type;
    const capability = kind === 'react' ? 'react' : kind === 'brief' ? 'brief' : ['move', 'update', 'request-delete', 'checkpoint'].includes(kind) ? 'organize' : 'lead';
    if (kind === 'archive' && project.role === 'lead') { } else requireCapability(project, capability);
    if (project.status === 'archived' && kind !== 'archive') throw new HttpError(409, 'Campaign đã lưu trữ.');
    if (input.expectedRevision !== undefined && input.expectedRevision !== project.revision) throw new HttpError(409, 'Board đã thay đổi. Tải lại rồi thử lại.');
    const stamp = new Date().toISOString();
    const item = (id: string) => { const row = sql.prepare('SELECT * FROM board_items WHERE id=? AND project_id=?').get(id, projectId) as Placement | undefined; if (!row) throw new HttpError(404, 'Không tìm thấy ảnh trong campaign.'); return row; };
    if (kind === 'move') {
      const payload = z.object({ items: z.array(z.object({ id: z.string(), x: z.number().finite().min(-1e7).max(1e7), y: z.number().finite().min(-1e7).max(1e7), revision: z.number().int() })).min(1).max(200) }).parse(input.payload);
      for (const move of payload.items) { const current = item(move.id); if (current.deleted_at || current.revision !== move.revision) throw new HttpError(409, 'Ảnh vừa được thay đổi.'); sql.prepare('UPDATE board_items SET x=?,y=?,revision=revision+1,updated_at=? WHERE id=?').run(move.x, move.y, stamp, move.id); }
    } else if (kind === 'update') {
      const payload = z.object({ id: z.string(), name: z.string().trim().min(1).max(200).optional(), tags: z.array(z.string().trim().min(1).max(60)).max(30).optional(), revision: z.number().int() }).parse(input.payload); const current = item(payload.id); if (current.revision !== payload.revision) throw new HttpError(409, 'Ảnh vừa được thay đổi.');
      if (payload.name) sql.prepare('UPDATE assets SET name=?,updated_at=? WHERE id=?').run(payload.name, stamp, current.asset_id);
      if (payload.tags) sql.prepare('UPDATE assets SET tags=?,updated_at=? WHERE id=?').run(JSON.stringify([...new Set(payload.tags)]), stamp, current.asset_id);
      sql.prepare('UPDATE board_items SET revision=revision+1,updated_at=? WHERE id=?').run(stamp, current.id);
    } else if (kind === 'brief') {
      const p = z.object({ brief: z.string().max(12000) }).parse(input.payload); sql.prepare('UPDATE projects SET brief=? WHERE id=?').run(p.brief, projectId);
    } else if (kind === 'react') {
      const p = z.object({ id: z.string(), kind: z.enum(['heart', 'vote']) }).parse(input.payload); if (item(p.id).deleted_at) throw new HttpError(409, 'Ảnh đã trong thùng rác.'); const exists = sql.prepare('SELECT 1 FROM reactions WHERE item_id=? AND actor_id=? AND kind=?').get(p.id, actor.id, p.kind); if (exists) sql.prepare('DELETE FROM reactions WHERE item_id=? AND actor_id=? AND kind=?').run(p.id, actor.id, p.kind); else sql.prepare('INSERT INTO reactions(item_id,actor_id,kind,created_at) VALUES(?,?,?,?)').run(p.id, actor.id, p.kind, stamp);
    } else if (['request-delete', 'approve-delete', 'reject-delete', 'restore', 'purge'].includes(kind)) {
      for (const id of idsInput.parse(input.payload).ids) {
        const current = item(id);
        if (kind === 'request-delete') { if (!sql.prepare("SELECT 1 FROM deletion_requests WHERE item_id=? AND status='pending'").get(id)) sql.prepare('INSERT INTO deletion_requests(id,project_id,item_id,actor_id,status,created_at) VALUES(?,?,?,?,?,?)').run(randomUUID(), projectId, id, actor.id, 'pending', stamp); }
        if (kind === 'approve-delete' && !current.deleted_at) { sql.prepare('INSERT INTO trash_items(id,project_id,item_id,snapshot,created_at) VALUES(?,?,?,?,?)').run(randomUUID(), projectId, id, JSON.stringify(current), stamp); sql.prepare('UPDATE board_items SET deleted_at=?,revision=revision+1 WHERE id=?').run(stamp, id); }
        if (['approve-delete', 'reject-delete'].includes(kind)) sql.prepare("UPDATE deletion_requests SET status=?,resolved_at=? WHERE item_id=? AND status='pending'").run(kind === 'approve-delete' ? 'approved' : 'rejected', stamp, id);
        if (kind === 'restore') { sql.prepare('UPDATE board_items SET deleted_at=NULL,revision=revision+1 WHERE id=?').run(id); sql.prepare('DELETE FROM trash_items WHERE item_id=?').run(id); }
        if (kind === 'purge') { if (!current.deleted_at) throw new HttpError(409, 'Chỉ dọn ảnh trong thùng rác.'); const retained = sql.prepare('SELECT 1 FROM snapshot_assets WHERE item_id=?').get(id); if (retained) throw new HttpError(409, 'Ảnh còn trong checkpoint.'); sql.prepare('DELETE FROM reactions WHERE item_id=?').run(id); sql.prepare('DELETE FROM deletion_requests WHERE item_id=?').run(id); sql.prepare('DELETE FROM trash_items WHERE item_id=?').run(id); sql.prepare('DELETE FROM board_items WHERE id=?').run(id); }
      }
    } else if (kind === 'archive') {
      const p = z.object({ archived: z.boolean() }).parse(input.payload); sql.prepare('UPDATE projects SET status=? WHERE id=?').run(p.archived ? 'archived' : 'active', projectId);
    } else if (kind === 'checkpoint') {
      const p = z.object({ name: z.string().trim().min(1).max(120) }).parse(input.payload); const id = randomUUID(); sql.prepare('INSERT INTO snapshots(id,project_id,name,created_by,created_at) VALUES(?,?,?,?,?)').run(id, projectId, p.name, actor.id, stamp); for (const row of sql.prepare('SELECT * FROM board_items WHERE project_id=?').all(projectId) as Placement[]) sql.prepare('INSERT INTO snapshot_assets(snapshot_id,item_id,snapshot) VALUES(?,?,?)').run(id, row.id, JSON.stringify(row));
    } else if (kind === 'restore-checkpoint') {
      const p = z.object({ id: z.string() }).parse(input.payload); if (!sql.prepare('SELECT 1 FROM snapshots WHERE id=? AND project_id=?').get(p.id, projectId)) throw new HttpError(404, 'Checkpoint không tồn tại.'); const saved = sql.prepare('SELECT snapshot FROM snapshot_assets WHERE snapshot_id=?').all(p.id) as { snapshot: string }[]; const restored = new Set<string>(); for (const entry of saved) { const row = JSON.parse(entry.snapshot) as Placement; restored.add(row.id); sql.prepare('UPDATE board_items SET x=?,y=?,width=?,height=?,z_index=?,deleted_at=?,revision=revision+1,updated_at=? WHERE id=? AND project_id=?').run(row.x, row.y, row.width, row.height, row.z_index, row.deleted_at, stamp, row.id, projectId); } for (const row of sql.prepare('SELECT * FROM board_items WHERE project_id=? AND deleted_at IS NULL').all(projectId) as Placement[]) if (!restored.has(row.id)) { sql.prepare('INSERT INTO trash_items(id,project_id,item_id,snapshot,created_at) VALUES(?,?,?,?,?)').run(randomUUID(), projectId, row.id, JSON.stringify(row), stamp); sql.prepare('UPDATE board_items SET deleted_at=?,revision=revision+1 WHERE id=?').run(stamp, row.id); }
    } else if (kind === 'clone') {
      if (sql.prepare(`SELECT 1 FROM upload_queue q JOIN board_items b ON b.id=q.item_id
        WHERE q.project_id=? AND b.deleted_at IS NULL LIMIT 1`).get(projectId)) {
        throw new HttpError(409, 'Hoàn tất các ảnh đang tải lên trước khi nhân bản campaign.');
      }
      const p = z.object({ name: z.string().trim().min(1).max(120) }).parse(input.payload);
      cloneId = randomUUID();
      sql.prepare('INSERT INTO projects(id,name,brief,status,revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(cloneId, p.name, project.brief, 'active', 0, stamp, stamp);
      sql.prepare('INSERT INTO project_members(project_id,user_id,role,created_at) VALUES(?,?,?,?)').run(cloneId, actor.id, 'lead', stamp);
      for (const row of sql.prepare('SELECT * FROM board_items WHERE project_id=? AND deleted_at IS NULL').all(projectId) as Placement[]) {
        const asset = sql.prepare('SELECT * FROM assets WHERE id=?').get(row.asset_id) as AssetRow;
        const id = randomUUID();
        sql.prepare('INSERT INTO assets(id,project_id,media_hash,name,source_url,status,error,uploader_id,width,height,colors,tags,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, cloneId, asset.media_hash, asset.name, asset.source_url, asset.status, asset.error, actor.id, asset.width, asset.height, asset.colors, asset.tags, stamp, stamp);
        const variants = sql.prepare('SELECT variant,path,byte_size,width,height,created_at FROM asset_variants WHERE asset_id=?').all(asset.id) as Array<{ variant: string; path: string; byte_size: number; width: number | null; height: number | null; created_at: string }>;
        for (const variant of variants) sql.prepare('INSERT INTO asset_variants(id,asset_id,variant,path,byte_size,width,height,created_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(), id, variant.variant, variant.path, variant.byte_size, variant.width, variant.height, variant.created_at);
        sql.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,z_index,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(randomUUID(), cloneId, id, row.x, row.y, row.width, row.height, row.z_index, stamp, stamp);
      }
    }
    recordEvent(sql, projectId, actor, input.commandId, kind, input.payload);
  })(); publishChange(projectId);
  return cloneId ? { project: projectFor(sql, cloneId, actor) } : { board: board(sql, projectId, actor, since) };
}
