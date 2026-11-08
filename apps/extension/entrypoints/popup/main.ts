import './style.css';
import type { ExtensionConfig, ProjectSummary, QueueSummary, SaveMode } from '../../utils/types';

const DEFAULT_CONFIG: ExtensionConfig = { serverUrl: '', token: '', projectId: '', mode: 'normal' };
const serverUrl = document.querySelector<HTMLInputElement>('#serverUrl');
const token = document.querySelector<HTMLInputElement>('#token');
const projectId = document.querySelector<HTMLSelectElement>('#projectId');
const mode = document.querySelector<HTMLSelectElement>('#mode');
const status = document.querySelector<HTMLElement>('#status');
const queue = document.querySelector<HTMLUListElement>('#queue');
const queueCount = document.querySelector<HTMLElement>('#queueCount');

function setStatus(message: string, error = false): void {
  if (!status) return;
  status.textContent = message;
  status.dataset.error = error ? 'true' : 'false';
}

async function loadConfig(): Promise<ExtensionConfig> {
  const saved = await browser.storage.local.get('config');
  return { ...DEFAULT_CONFIG, ...(saved.config as Partial<ExtensionConfig> | undefined) };
}

async function refreshProjects(): Promise<void> {
  setStatus('Loading projects…');
  const result = await browser.runtime.sendMessage({ type: 'list-projects' }) as { ok: boolean; projects?: ProjectSummary[]; error?: string };
  if (!result.ok) return setStatus(result.error || 'Could not load projects', true);
  const previous = projectId?.value;
  if (!projectId) return;
  projectId.replaceChildren(...(result.projects ?? []).map(project => {
    const option = document.createElement('option');
    option.value = project.id;
    option.textContent = `${project.name}${project.status === 'archived' ? ' (archived)' : ''}`;
    return option;
  }));
  projectId.value = (result.projects ?? []).some(project => project.id === previous) ? (previous ?? '') : (result.projects?.[0]?.id ?? '');
  setStatus(`${result.projects?.length ?? 0} projects loaded`);
}

async function saveSettings(): Promise<void> {
  const value: ExtensionConfig = { serverUrl: serverUrl?.value.trim() ?? '', token: token?.value.trim() ?? '', projectId: projectId?.value ?? '', mode: (mode?.value as SaveMode) || 'normal' };
  await browser.storage.local.set({ config: value });
  setStatus('Settings saved');
  await refreshQueue();
}

async function requestAccess(): Promise<void> {
  const server = serverUrl?.value.trim();
  if (!server) throw new Error('Enter server URL first');
  const origin = new URL(server).origin;
  if (!await browser.runtime.sendMessage({ type: 'request-server-access', serverUrl: server })) throw new Error('Server access permission was not granted');
  setStatus(`Access allowed for ${origin}`);
}

function queueLabel(item: QueueSummary): string {
  const value = item.filename || item.sourceUrl || 'Untitled save';
  return `${value} · ${item.lastError || `attempts: ${item.attempts}`}`;
}

async function refreshQueue(): Promise<void> {
  const items = await browser.runtime.sendMessage({ type: 'get-queue' }) as QueueSummary[];
  if (queueCount) queueCount.textContent = String(items.length);
  if (!queue) return;
  queue.replaceChildren(...items.map(item => {
    const row = document.createElement('li');
    row.textContent = queueLabel(item);
    const remove = document.createElement('button');
    remove.type = 'button'; remove.textContent = 'Remove';
    remove.addEventListener('click', async () => { await browser.runtime.sendMessage({ type: 'remove-queue', id: item.id }); await refreshQueue(); });
    row.append(remove);
    return row;
  }));
}

async function init(): Promise<void> {
  const value = await loadConfig();
  if (serverUrl) serverUrl.value = value.serverUrl;
  if (token) token.value = value.token;
  if (mode) mode.value = value.mode;
  await refreshQueue();
  if (value.serverUrl && value.token) await refreshProjects();
}

document.querySelector('#loadProjects')?.addEventListener('click', () => void refreshProjects());
document.querySelector('#saveSettings')?.addEventListener('click', () => void saveSettings().catch(error => setStatus(error instanceof Error ? error.message : String(error), true)));
document.querySelector('#requestAccess')?.addEventListener('click', () => void requestAccess().catch(error => setStatus(error instanceof Error ? error.message : String(error), true)));
document.querySelector('#retryQueue')?.addEventListener('click', async () => { await browser.runtime.sendMessage({ type: 'retry-queue' }); await refreshQueue(); });
void init().catch(error => setStatus(error instanceof Error ? error.message : String(error), true));
