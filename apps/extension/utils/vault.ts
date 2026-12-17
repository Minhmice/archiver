import type { ProjectSummary, QueueItem, SaveRequest, Send } from './types';

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function endpoint(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/api/${path.replace(/^\/+/, '')}`;
}

export function webUrl(raw: unknown, base?: string): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const url = new URL(raw, base);
    const web = url.protocol === 'http:' || url.protocol === 'https:';
    return web && !url.username && !url.password && url.href.length <= 4096 ? url.href : null;
  } catch { return null; }
}

export function fileName(sourceUrl: string): string | undefined {
  const last = new URL(sourceUrl).pathname.split('/').filter(Boolean).pop();
  if (!last) return undefined;
  try { return decodeURIComponent(last); } catch { return last; }
}

export function sanitizeRequest(raw: unknown): SaveRequest & { sourceUrl: string } {
  const data = (raw && typeof raw === 'object' ? raw : {}) as { sourceUrl?: unknown; pageUrl?: unknown };
  const sourceUrl = webUrl(data.sourceUrl);
  if (!sourceUrl) throw new Error('Only http(s) images and links can be saved.');
  const pageUrl = webUrl(data.pageUrl);
  return { type: 'queue-save', sourceUrl, ...(pageUrl ? { pageUrl } : {}) };
}

export function parseProjects(raw: unknown): ProjectSummary[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(entry => {
    const row = entry as Partial<Record<keyof ProjectSummary, unknown>> | null;
    if (!row || typeof row.id !== 'string' || !row.id || typeof row.name !== 'string') return [];
    return [{
      id: row.id,
      name: row.name,
      brief: typeof row.brief === 'string' ? row.brief : '',
      status: row.status === 'archived' ? 'archived' as const : 'active' as const,
      role: typeof row.role === 'string' ? row.role : '',
      revision: typeof row.revision === 'number' ? row.revision : 0,
    }];
  });
}

async function call(send: Send, url: string, init: RequestInit): Promise<Response> {
  try { return await send(url, init); }
  catch (error) { throw new Error(`Could not reach the server: ${errorMessage(error)}`); }
}

async function failure(response: Response): Promise<Error> {
  if (response.status === 401) return new Error('Pairing token was rejected. Create a new one in Archiver and save it here.');
  const data = await response.json().catch(() => null) as { error?: unknown } | null;
  return new Error(typeof data?.error === 'string' && data.error ? data.error : `Request failed (${response.status})`);
}

export async function fetchProjects(serverUrl: string, token: string, send: Send): Promise<ProjectSummary[]> {
  const response = await call(send, endpoint(serverUrl, 'projects'), { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw await failure(response);
  const body = await response.json().catch(() => null) as { projects?: unknown } | null;
  return parseProjects(body?.projects);
}

export async function sendItem(item: QueueItem, serverUrl: string, token: string, send: Send): Promise<void> {
  if (!item.projectId) throw new Error('This save has no project. Remove it and save again.');
  const base = `projects/${encodeURIComponent(item.projectId)}`;
  const headers = { Authorization: `Bearer ${token}`, 'X-Vault-Request': '1' };
  let response: Response;
  if (item.blob) {
    const form = new FormData();
    form.append('file', item.blob, item.filename || 'saved-image');
    form.append('mode', item.mode);
    form.append('commandId', item.id);
    response = await call(send, endpoint(serverUrl, `${base}/uploads`), { method: 'POST', headers, body: form });
  } else if (item.sourceUrl) {
    response = await call(send, endpoint(serverUrl, `${base}/urls`), {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: item.sourceUrl, mode: item.mode, commandId: item.id }),
    });
  } else throw new Error('Queue entry has no image or source URL');
  if (!response.ok) throw await failure(response);
}
