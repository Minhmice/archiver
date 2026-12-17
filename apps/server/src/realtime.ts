import { randomBytes } from 'node:crypto';
import { Server } from '@hocuspocus/server';
import * as Y from 'yjs';
import type Database from 'better-sqlite3';
import { authenticate, digest, HttpError, projectFor, type Actor } from './auth.js';
import { changedListeners } from './board.js';

interface Ticket { projectId: string; credential: string; expires: number }
const tickets = new Map<string, Ticket>();
export function issueRealtimeTicket(projectId: string, credential: string) {
  const now = Date.now();
  for (const [key, ticket] of tickets) {
    if (ticket.expires > now) break;
    tickets.delete(key);
  }
  const token = randomBytes(32).toString('hex');
  tickets.set(digest(token), { projectId, credential, expires: now + 10 * 60_000 });
  return token;
}
export function createRealtimeServer(sql: Database.Database, port = Number(process.env.REALTIME_PORT ?? 8788)) {
  const server = new Server<{ actor: Actor; credential: string }>({
    port, address: process.env.REALTIME_ADDRESS ?? '127.0.0.1',
    async onAuthenticate({ token, documentName, connectionConfig }) { const ticket = tickets.get(digest(token)); const projectId = documentName.replace(/^campaign:/, ''); if (!ticket || ticket.expires < Date.now() || ticket.projectId !== projectId) throw new Error('Realtime ticket expired'); const actor = authenticate(sql, new Request('http://localhost', { headers: { Authorization: `Bearer ${ticket.credential}` } })); if (!actor) throw new Error('Realtime session expired'); projectFor(sql, projectId, actor); connectionConfig.readOnly = true; return { actor, credential: ticket.credential }; },
    async onLoadDocument({ documentName }) { const doc = new Y.Doc(); projectSnapshot(sql, documentName.replace(/^campaign:/, ''), doc); return doc; },
    async beforeSync({ documentName, document, context, type }) {
      if (type !== 0) return;
      const projectId = documentName.replace(/^campaign:/, '');
      const current = authenticate(sql, new Request('http://localhost', { headers: { Authorization: `Bearer ${context.credential}` } }));
      try {
        if (!current) throw new HttpError(401, 'Access revoked');
        projectFor(sql, projectId, current);
      } catch (error) {
        if (!(error instanceof HttpError) || ![401, 403, 404].includes(error.status)) throw error;
        throw Object.assign(new Error('Access revoked'), { code: 4001, reason: 'Access revoked' });
      }
      projectSnapshot(sql, projectId, document);
    },
  });
  const update = (projectId: string) => {
    const document = server.hocuspocus.documents.get(`campaign:${projectId}`);
    if (!document) return;
    for (const connection of document.getConnections()) {
      const context = connection.context as { actor: Actor; credential: string };
      const current = context?.credential ? authenticate(sql, new Request('http://localhost', { headers: { Authorization: `Bearer ${context.credential}` } })) : null;
      try {
        if (!current) throw new HttpError(401, 'Access revoked');
        projectFor(sql, projectId, current);
      } catch (error) {
        if (!(error instanceof HttpError) || ![401, 403, 404].includes(error.status)) throw error;
        connection.close({ code: 4001, reason: 'Access revoked' });
      }
    }
    projectSnapshot(sql, projectId, document);
  };
  changedListeners.add(update);
  return { server, listen: () => server.listen(port), close: async () => { changedListeners.delete(update); await server.destroy(); } };
}
function projectSnapshot(sql: Database.Database, projectId: string, doc: Y.Doc) {
  const project = sql.prepare('SELECT revision FROM projects WHERE id=?').get(projectId) as { revision: number } | undefined;
  if (!project) throw new Error('Campaign missing');
  const target = doc.getMap('board');
  const revisionChanged = target.get('revision') !== project.revision;
  const media = sql.prepare(`SELECT DISTINCT a.id, a.status, a.error
    FROM assets a JOIN board_items b ON b.asset_id=a.id AND b.project_id=a.project_id
    WHERE b.project_id=? AND a.status!='media_ready' ORDER BY a.id`).all(projectId) as Array<{ id: string; status: string; error: string | null }>;
  const mediaSignature = JSON.stringify(media.map(({ id, status, error }) => [id, status, error]));
  if (!revisionChanged && target.get('media') === mediaSignature) return;
  // Placements come from the authorized board response; realtime only signals changes.
  doc.transact(() => {
    if (revisionChanged) target.set('revision', project.revision);
    if (target.get('media') !== mediaSignature) target.set('media', mediaSignature);
  }, 'sqlite-projection');
}
