import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import type Database from 'better-sqlite3';
import { z } from 'zod';

export type Role = 'lead' | 'designer' | 'task-giver' | 'client';
export interface Actor { id: string; name: string; role: Role; guest: boolean; projectId?: string }
export interface UserRow { id: string; name: string; email: string; password_hash: string; role: Role }
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export const roleSchema = z.enum(['lead', 'designer', 'task-giver', 'client']);
export function digest(value: string) { return createHash('sha256').update(value).digest('hex'); }
export function passwordKey(password: string, salt: string): Promise<Buffer> { return new Promise((resolve, reject) => scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key))); }
export async function encodePassword(password: string) { const salt = randomBytes(16).toString('hex'); return `${salt}:${(await passwordKey(password, salt)).toString('hex')}`; }
export async function checkPassword(password: string, encoded: string) { const [salt, hash] = encoded.split(':'); if (!salt || !hash) return false; const key = await passwordKey(password, salt); const expected = Buffer.from(hash, 'hex'); return key.length === expected.length && timingSafeEqual(key, expected); }
export function credential(request: Request) { return request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? request.headers.get('cookie')?.match(/vault_session=([^;]+)/)?.[1] ?? null; }
export function authenticate(sql: Database.Database, request: Request): Actor | null {
  const token = credential(request); if (!token) return null;
  const session = sql.prepare('SELECT user_id FROM sessions WHERE id=? AND expires_at>?').get(digest(token), new Date().toISOString()) as { user_id: string } | undefined;
  if (!session) return null;
  const user = sql.prepare('SELECT id,name,role FROM users WHERE id=?').get(session.user_id) as { id: string; name: string; role: Role } | undefined;
  if (user) return { ...user, guest: false };
  const guest = sql.prepare('SELECT g.id,g.name,g.project_id FROM guest_actors g JOIN guest_shares gs ON gs.guest_id=g.id JOIN share_tokens s ON s.id=gs.share_id WHERE g.id=? AND s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at>?)').get(session.user_id, new Date().toISOString()) as { id: string; name: string; project_id: string } | undefined;
  return guest ? { id: guest.id, name: guest.name, role: 'client', guest: true, projectId: guest.project_id } : null;
}
export function createSession(sql: Database.Database, c: Context, userId: string) { const token = randomBytes(32).toString('hex'); sql.prepare('INSERT INTO sessions(id,user_id,expires_at,created_at) VALUES(?,?,?,?)').run(digest(token), userId, new Date(Date.now() + 7 * 86400000).toISOString(), new Date().toISOString()); c.header('Set-Cookie', `vault_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${new URL(c.req.url).protocol === 'https:' ? '; Secure' : ''}`); }
export function requireActor(actor: Actor | null) { if (!actor) throw new HttpError(401, 'Đăng nhập để tiếp tục.'); return actor; }
export interface ProjectRow { id: string; name: string; brief: string; status: 'active' | 'archived'; revision: number; role: Role }
export function projectFor(sql: Database.Database, id: string, actor: Actor): ProjectRow {
  const project = sql.prepare('SELECT * FROM projects WHERE id=?').get(id) as ProjectRow | undefined;
  if (!project) throw new HttpError(404, 'Không tìm thấy campaign.');
  const member = actor.guest ? (actor.projectId === id ? { role: 'client' as const } : undefined) : sql.prepare('SELECT role FROM project_members WHERE project_id=? AND user_id=?').get(id, actor.id) as { role: Role } | undefined;
  if (!member) throw new HttpError(403, 'Không có quyền truy cập campaign.'); return { ...project, role: member.role };
}
export function requireCapability(project: ProjectRow, capability: 'add' | 'organize' | 'brief' | 'react' | 'lead') {
  if (project.status === 'archived') throw new HttpError(409, 'Campaign đã lưu trữ, chỉ có thể xem.');
  const allowed = capability === 'add' || capability === 'react' || (capability === 'organize' && ['lead', 'designer'].includes(project.role)) || (capability === 'brief' && project.role !== 'client') || (capability === 'lead' && project.role === 'lead');
  if (!allowed) throw new HttpError(403, 'Vai trò này không được phép thực hiện thao tác.');
}
export const personInput = z.object({ name: z.string().trim().min(1).max(120), email: z.email().max(254), password: z.string().min(8).max(256) });
export const loginInput = personInput.pick({ email: true, password: true });
export function bootstrapUser(sql: Database.Database, input: { name: string; email: string; passwordHash: string }) { const user = { id: randomUUID(), name: input.name, email: input.email.toLowerCase(), role: 'lead' as const }; sql.transaction(() => { const count = sql.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }; if (count.n > 0) throw new HttpError(409, 'Lead đã được tạo.'); sql.prepare('INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES(?,?,?,?,?,?)').run(user.id, user.email, user.name, input.passwordHash, user.role, new Date().toISOString()); })(); return user; }
