import { randomBytes } from 'node:crypto';
import { Server } from '@hocuspocus/server';
import * as Y from 'yjs';
import type Database from 'better-sqlite3';
import { authenticate, digest, projectFor, type Actor } from './auth.js';
import { changedListeners } from './board.js';

interface Ticket { projectId: string; credential: string; expires: number }
const tickets = new Map<string, Ticket>();
export function issueRealtimeTicket(projectId: string, credential: string) { const token = randomBytes(32).toString('hex'); tickets.set(digest(token), { projectId, credential, expires: Date.now() + 10 * 60_000 }); return token; }
export function createRealtimeServer(sql: Database.Database, port = Number(process.env.REALTIME_PORT ?? 8788)) {
  const server = new Server<{ actor: Actor; credential: string }>({
    port, address: process.env.REALTIME_ADDRESS ?? '127.0.0.1',
    async onAuthenticate({ token, documentName, connectionConfig }) { const ticket = tickets.get(digest(token)); const projectId = documentName.replace(/^campaign:/, ''); if (!ticket || ticket.expires < Date.now() || ticket.projectId !== projectId) throw new Error('Realtime ticket expired'); const actor = authenticate(sql, new Request('http://localhost', { headers: { Authorization: `Bearer ${ticket.credential}` } })); if (!actor) throw new Error('Realtime session expired'); projectFor(sql, projectId, actor); connectionConfig.readOnly = true; return { actor, credential: ticket.credential }; },
    async onLoadDocument({ documentName }) { const doc = new Y.Doc(); projectSnapshot(sql, documentName.replace(/^campaign:/, ''), doc); return doc; },
  });
  const update = (projectId: string) => {
    const document = server.hocuspocus.documents.get(`campaign:${projectId}`);
    if (!document) return;
    for (const connection of document.getConnections()) {
      const context = connection.context as { actor: Actor; credential: string };
      const current = context?.credential ? authenticate(sql, new Request('http://localhost', { headers: { Authorization: `Bearer ${context.credential}` } })) : null;
      try { if (!current) throw new Error('revoked'); projectFor(sql, projectId, current); }
      catch { connection.close({ code: 4001, reason: 'Access revoked' }); }
    }
    projectSnapshot(sql, projectId, document);
  };
  changedListeners.add(update);
  return { server, listen: () => server.listen(port), close: async () => { changedListeners.delete(update); await server.destroy(); } };
}
function projectSnapshot(sql: Database.Database, projectId: string, doc: Y.Doc) { const project = sql.prepare('SELECT revision FROM projects WHERE id=?').get(projectId) as { revision: number } | undefined; if (!project) throw new Error('Campaign missing'); const items = sql.prepare('SELECT id,asset_id AS assetId,x,y,width,height,z_index AS zIndex,revision,deleted_at AS deletedAt FROM board_items WHERE project_id=?').all(projectId); doc.transact(() => { const target = doc.getMap('board'); target.set('revision', project.revision); target.set('items', items); }, 'sqlite-projection'); }
