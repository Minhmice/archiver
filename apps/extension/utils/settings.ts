import type { ExtensionConfig, ProjectSummary, SaveMode } from './types';

export const DEFAULT_CONFIG: ExtensionConfig = { serverUrl: '', token: '', projectId: '', projectName: '', mode: 'normal' };

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

export interface SettingsInput {
  serverUrl: string;
  token: string;
  projectId: string;
  mode: string;
}

export interface ProjectChoice {
  projectId: string;
  notice: string;
}

export function isSaveMode(value: unknown): value is SaveMode {
  return value === 'normal' || value === 'optimize';
}

export function readConfig(raw: unknown): ExtensionConfig {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof ExtensionConfig, unknown>>;
  return {
    serverUrl: typeof data.serverUrl === 'string' ? data.serverUrl : '',
    token: typeof data.token === 'string' ? data.token : '',
    projectId: typeof data.projectId === 'string' ? data.projectId : '',
    projectName: typeof data.projectName === 'string' ? data.projectName : '',
    mode: isSaveMode(data.mode) ? data.mode : 'normal',
  };
}

export function normalizeServerUrl(raw: string): string {
  const value = raw.trim();
  if (!value) throw new Error('Enter the Archiver server URL.');
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('Server URL is not valid. Example: https://archiver.example.com'); }
  if (url.username || url.password) throw new Error('Remove the username and password from the server URL.');
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.includes(url.hostname));
  if (!secure) throw new Error('Use an https:// server URL. http:// is only allowed for localhost.');
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

export function originPattern(serverUrl: string): string {
  return `${new URL(serverUrl).origin}/*`;
}

export function resolveProject(projects: ProjectSummary[], preferred: string, saved: string): ProjectChoice {
  for (const id of [preferred, saved]) {
    const match = id ? projects.find(project => project.id === id) : undefined;
    if (match?.status === 'active') {
      return { projectId: match.id, notice: id === preferred || !preferred ? '' : 'The selected project is no longer available. Showing your saved project.' };
    }
  }
  const wanted = preferred || saved;
  if (!wanted) return { projectId: '', notice: '' };
  const match = projects.find(project => project.id === wanted);
  return { projectId: '', notice: match ? `${match.name} is archived. Choose another project.` : 'Your saved project is not available on this server. Choose a project.' };
}

export function validateSettings(input: SettingsInput, projects: ProjectSummary[], saved: ExtensionConfig): ExtensionConfig {
  const serverUrl = normalizeServerUrl(input.serverUrl);
  const token = input.token.trim();
  if (!token) throw new Error('Enter the pairing token from Archiver.');
  if (!isSaveMode(input.mode)) throw new Error('Choose a save mode.');
  if (!projects.length) {
    const unchanged = saved.serverUrl === serverUrl && saved.token === token && saved.projectId !== '' && saved.projectId === input.projectId;
    if (unchanged) return { ...saved, mode: input.mode };
    throw new Error('Load projects first, then choose one.');
  }
  const project = projects.find(item => item.id === input.projectId);
  if (!project) throw new Error('Choose a project.');
  if (project.status !== 'active') throw new Error('Archived projects cannot receive saves. Choose another project.');
  return { serverUrl, token, projectId: project.id, projectName: project.name, mode: input.mode };
}
