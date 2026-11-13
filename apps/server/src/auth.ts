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
export const DEV_ADMIN_EMAIL = 'trantueminh35@gmail.com';
export const DEV_ADMIN_PASSWORD = 'minh2908';
export const DEV_ADMIN_NAME = 'Tran Tue Minh';
export const SESSION_MAX_AGE_SECONDS = 315360000; // 10 năm
export const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SECONDS * 1000;

export function createSession(sql: Database.Database, c: Context, userId: string) {
  const token = randomBytes(32).toString('hex');
  sql.prepare('INSERT INTO sessions(id,user_id,expires_at,created_at) VALUES(?,?,?,?)')
    .run(digest(token), userId, new Date(Date.now() + SESSION_MAX_AGE_MS).toISOString(), new Date().toISOString());
  c.header('Set-Cookie', `vault_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}${new URL(c.req.url).protocol === 'https:' ? '; Secure' : ''}`);
}

export async function ensureDevAdmin(sql: Database.Database): Promise<UserRow> {
  const email = DEV_ADMIN_EMAIL.toLowerCase();
  const existing = sql.prepare('SELECT * FROM users WHERE email=?').get(email) as UserRow | undefined;
  if (existing) {
    if (!await checkPassword(DEV_ADMIN_PASSWORD, existing.password_hash) || existing.role !== 'lead') {
      const hash = await encodePassword(DEV_ADMIN_PASSWORD);
      sql.prepare("UPDATE users SET password_hash=?, role='lead' WHERE id=?").run(hash, existing.id);
      return { ...existing, password_hash: hash, role: 'lead' };
    }
    return existing;
  }
  const id = randomUUID();
  const hash = await encodePassword(DEV_ADMIN_PASSWORD);
  const stamp = new Date().toISOString();
  sql.transaction(() => {
    sql.prepare(`
      INSERT INTO users(id, email, name, password_hash, role, created_at)
      VALUES(?, ?, ?, ?, 'lead', ?)
      ON CONFLICT(email) DO UPDATE SET password_hash=excluded.password_hash, role='lead'
    `).run(id, email, DEV_ADMIN_NAME, hash, stamp);
    const count = sql.prepare('SELECT COUNT(*) AS n FROM projects').get() as { n: number };
    if (count.n === 0) {
      const projectId = randomUUID();
      sql.prepare('INSERT INTO projects(id,name,brief,status,revision,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
        .run(projectId, 'Default Campaign', 'Workspace thiết kế và tạo ảnh AI', 'active', 0, stamp, stamp);
      sql.prepare('INSERT INTO project_members(project_id,user_id,role,created_at) VALUES(?,?,?,?)')
        .run(projectId, id, 'lead', stamp);
    }
  })();
  return sql.prepare('SELECT * FROM users WHERE email=?').get(email) as UserRow;
}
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
