import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { HttpError, projectFor, requireCapability, type Actor } from './auth.js';

export interface Placement { id: string; project_id: string; asset_id: string; x: number; y: number; width: number; height: number; z_index: number; revision: number; deleted_at: string | null; created_at: string; updated_at: string }
interface AssetRow { id: string; project_id: string; media_hash: string | null; name: string; source_url: string | null; status: string; error: string | null; uploader_id: string; width: number | null; height: number | null; colors: string; tags: string; created_at: string; updated_at: string }
export const changedListeners = new Set<(projectId: string) => void>();
export function publishChange(projectId: string) { for (const listener of changedListeners) listener(projectId); }
export function board(sql: Database.Database, projectId: string, actor: Actor) {
  const project = projectFor(sql, projectId, actor);
  const placements = sql.prepare('SELECT * FROM board_items WHERE project_id=? ORDER BY z_index,created_at').all(projectId) as Placement[];
  const items = placements.map(item => {
    const asset = sql.prepare('SELECT * FROM assets WHERE id=? AND project_id=?').get(item.asset_id, projectId) as AssetRow;
    const uploader = sql.prepare('SELECT name FROM users WHERE id=? UNION ALL SELECT name FROM guest_actors WHERE id=? LIMIT 1').get(asset.uploader_id, asset.uploader_id) as { name: string } | undefined;
    const counts = sql.prepare('SELECT kind,COUNT(*) AS count FROM reactions WHERE item_id=? GROUP BY kind').all(item.id) as Array<{ kind: string; count: number }>;
    const mine = sql.prepare('SELECT kind FROM reactions WHERE item_id=? AND actor_id=?').all(item.id, actor.id) as Array<{ kind: string }>;
    const variant = sql.prepare("SELECT byte_size FROM asset_variants WHERE asset_id=? AND variant IN ('original','display') ORDER BY CASE variant WHEN 'original' THEN 0 ELSE 1 END LIMIT 1").get(asset.id) as { byte_size: number } | undefined;
    return { id: item.id, assetId: asset.id, name: asset.name, sourceUrl: asset.source_url, status: asset.status, error: asset.error, x: item.x, y: item.y, width: item.width, height: item.height, zIndex: item.z_index, revision: item.revision, mediaUrl: asset.media_hash ? `/api/projects/${projectId}/media/${asset.id}?variant=display` : null, thumbnailUrl: asset.media_hash ? `/api/projects/${projectId}/media/${asset.id}?variant=thumbnail` : null, colors: JSON.parse(asset.colors) as string[], tags: JSON.parse(asset.tags) as string[], uploaderName: uploader?.name ?? 'Thành viên', createdAt: asset.created_at, hearts: counts.find(c => c.kind === 'heart')?.count ?? 0, votes: counts.find(c => c.kind === 'vote')?.count ?? 0, hearted: mine.some(c => c.kind === 'heart'), voted: mine.some(c => c.kind === 'vote'), pendingDelete: Boolean(sql.prepare("SELECT 1 FROM deletion_requests WHERE item_id=? AND status='pending'").get(item.id)), deletedAt: item.deleted_at, format: asset.media_hash ? 'image' : null, fileSize: variant?.byte_size ?? 0 };
  });
  return { project, items, actor: { ...actor, role: project.role } };
}
export function freePlacement(sql: Database.Database, projectId: string, width: number, height: number, origin = { x: 0, y: 0 }) {
  const items = sql.prepare('SELECT x,y,width,height FROM board_items WHERE project_id=? AND deleted_at IS NULL').all(projectId) as Array<{ x: number; y: number; width: number; height: number }>;
  for (let n = 0; n < 100000; n++) {
    const angle = n * 0.37; const radius = n === 0 ? 0 : 18 * Math.sqrt(n); const x = origin.x + Math.cos(angle) * radius; const y = origin.y + Math.sin(angle) * radius;
    if (!items.some(i => x < i.x + i.width + 24 && x + width + 24 > i.x && y < i.y + i.height + 24 && y + height + 24 > i.y)) return { x, y };
  }
  const right = items.reduce((value, item) => Math.max(value, item.x + item.width), origin.x); return { x: right + 24, y: origin.y };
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
export function executeCommand(sql: Database.Database, projectId: string, actor: Actor, input: z.infer<typeof commandInput>) {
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
    } else if (kind === 'clone') { const p = z.object({ name: z.string().trim().min(1).max(120) }).parse(input.payload); cloneId = randomUUID(); sql.prepare('INSERT INTO projects(id,name,brief,status,revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(cloneId, p.name, project.brief, 'active', 0, stamp, stamp); sql.prepare('INSERT INTO project_members(project_id,user_id,role,created_at) VALUES(?,?,?,?)').run(cloneId, actor.id, 'lead', stamp); for (const row of sql.prepare('SELECT * FROM board_items WHERE project_id=? AND deleted_at IS NULL').all(projectId) as Placement[]) { const asset = sql.prepare('SELECT * FROM assets WHERE id=?').get(row.asset_id) as AssetRow; const id = randomUUID(); sql.prepare('INSERT INTO assets(id,project_id,media_hash,name,source_url,status,error,uploader_id,width,height,colors,tags,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, cloneId, asset.media_hash, asset.name, asset.source_url, asset.status, asset.error, actor.id, asset.width, asset.height, asset.colors, asset.tags, stamp, stamp); sql.prepare('INSERT INTO asset_variants SELECT ?,?,variant,path,byte_size,width,height,created_at FROM asset_variants WHERE asset_id=?').run(randomUUID(), id, asset.id); sql.prepare('INSERT INTO board_items(id,project_id,asset_id,x,y,width,height,z_index,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(randomUUID(), cloneId, id, row.x, row.y, row.width, row.height, row.z_index, stamp, stamp); } }
    recordEvent(sql, projectId, actor, input.commandId, kind, input.payload);
  })(); publishChange(projectId);
  return cloneId ? { project: projectFor(sql, cloneId, actor) } : { board: board(sql, projectId, actor) };
}
