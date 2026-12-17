import './style.css';
import { DEFAULT_CONFIG, normalizeServerUrl, originPattern, readConfig, resolveProject, validateSettings } from '../../utils/settings';
import type { AckOutcome, ExtensionConfig, ExtensionMessage, ProjectSummary, QueueOutcome, QueueSummary, RetryOutcome } from '../../utils/types';
import { errorMessage, fetchProjects } from '../../utils/vault';

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

const form = element<HTMLFormElement>('settings');
const serverUrl = element<HTMLInputElement>('serverUrl');
const token = element<HTMLInputElement>('token');
const projectId = element<HTMLSelectElement>('projectId');
const mode = element<HTMLSelectElement>('mode');
const loadButton = element<HTMLButtonElement>('loadProjects');
const saveButton = element<HTMLButtonElement>('saveSettings');
const retryButton = element<HTMLButtonElement>('retryQueue');
const status = element<HTMLElement>('status');
const queue = element<HTMLUListElement>('queue');
const queueCount = element<HTMLElement>('queueCount');
const queueEmpty = element<HTMLElement>('queueEmpty');

let saved: ExtensionConfig = DEFAULT_CONFIG;
let projects: ProjectSummary[] = [];
let loadToken = 0;

function setStatus(message: string, error = false): void {
  status.textContent = message;
  status.dataset.error = String(error);
}

function option(value: string, label: string, disabled = false): HTMLOptionElement {
  const item = document.createElement('option');
  item.value = value;
  item.textContent = label;
  item.disabled = disabled;
  return item;
}

function matchesSaved(): boolean {
  try { return normalizeServerUrl(serverUrl.value) === saved.serverUrl && token.value.trim() === saved.token; }
  catch { return false; }
}

function renderProjects(selected: string): void {
  if (projects.length) {
    const rows = projects.map(project => option(project.id, project.status === 'archived' ? `${project.name} (archived)` : project.name, project.status === 'archived'));
    projectId.replaceChildren(option('', 'Choose a project'), ...rows);
    projectId.value = projects.some(project => project.id === selected && project.status === 'active') ? selected : '';
    return;
  }
  if (selected && saved.projectId === selected && matchesSaved()) {
    projectId.replaceChildren(option(selected, saved.projectName || 'Saved project'));
    projectId.value = selected;
    return;
  }
  projectId.replaceChildren(option('', 'Load projects first'));
}

async function sendMessage<T>(message: ExtensionMessage): Promise<T> {
  return await browser.runtime.sendMessage(message) as T;
}

async function refreshQueue(): Promise<QueueSummary[]> {
  const result = await sendMessage<QueueOutcome | undefined>({ type: 'get-queue' });
  if (!result?.ok) throw new Error(result?.error ?? 'Could not read the save queue.');
  queueCount.textContent = String(result.items.length);
  queueEmpty.hidden = result.items.length > 0;
  queue.hidden = result.items.length === 0;
  queue.replaceChildren(...result.items.map(item => {
    const row = document.createElement('li');
    const main = document.createElement('div');
    main.className = 'item-main';
    const name = document.createElement('div');
    name.className = 'item-name';
    const label = item.filename || item.sourceUrl || 'Untitled save';
    name.textContent = label;
    name.title = label;
    const meta = document.createElement('div');
    meta.className = 'item-meta';
    meta.dataset.error = String(Boolean(item.lastError));
    meta.textContent = item.lastError ? `Failed (${item.attempts}): ${item.lastError}` : 'Waiting to send';
    main.append(name, meta);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-ghost btn-row';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove ${label} from pending saves`);
    remove.addEventListener('click', () => void guard(async () => {
      const result = await sendMessage<AckOutcome | undefined>({ type: 'remove-queue', id: item.id });
      if (!result?.ok) throw new Error(result?.error ?? 'Could not remove the pending save.');
      await refreshQueue();
    }));
    row.append(main, remove);
    return row;
  }));
  return result.items;
}

async function guard(task: () => Promise<void>, ...buttons: HTMLButtonElement[]): Promise<void> {
  for (const button of buttons) button.disabled = true;
  try { await task(); }
  catch (error) { setStatus(errorMessage(error), true); }
  finally { for (const button of buttons) button.disabled = false; }
}

async function ensureAccess(url: string): Promise<void> {
  const origins = [originPattern(url)];
  if (!await browser.permissions.request({ origins })) throw new Error(`Archiver needs access to ${new URL(url).origin} to reach your server. Allow it and try again.`);
}

async function showProjects(url: string, key: string): Promise<void> {
  const current = ++loadToken;
  setStatus('Loading projects...');
  const list = await fetchProjects(url, key, (target, init) => fetch(target, { ...init, signal: AbortSignal.timeout(15_000) }));
  if (current !== loadToken) return;
  projects = list;
  const choice = resolveProject(list, projectId.value, saved.serverUrl === url ? saved.projectId : '');
  renderProjects(choice.projectId);
  if (choice.notice) return setStatus(choice.notice, !choice.projectId);
  setStatus(list.length ? `${list.length} ${list.length === 1 ? 'project' : 'projects'} loaded.` : 'This server has no projects yet. Create one in Archiver first.');
}

async function loadProjects(): Promise<void> {
  const url = normalizeServerUrl(serverUrl.value);
  const key = token.value.trim();
  if (!key) throw new Error('Enter the pairing token from Archiver.');
  await ensureAccess(url);
  await showProjects(url, key);
}

async function retryNow(prefix: string): Promise<void> {
  const result = await sendMessage<RetryOutcome | undefined>({ type: 'retry-queue' });
  const items = await refreshQueue();
  if (!result?.ok) throw new Error(result?.error ?? 'Could not retry pending saves.');
  if (result.failed) setStatus(`${prefix}${result.failed} still pending. See the reasons below.`, true);
  else if (!items.length) setStatus(`${prefix}Pending saves sent.`);
}

async function saveSettings(): Promise<void> {
  const next = validateSettings({ serverUrl: serverUrl.value, token: token.value, projectId: projectId.value, mode: mode.value }, projects, saved);
  await ensureAccess(next.serverUrl);
  await browser.storage.local.set({ config: next });
  saved = next;
  serverUrl.value = next.serverUrl;
  const message = `Saved. New saves go to ${next.projectName || 'your project'}. `;
  setStatus(message.trim());
  if ((await refreshQueue()).length) await retryNow(message);
}

async function init(): Promise<void> {
  saved = readConfig((await browser.storage.local.get('config')).config);
  serverUrl.value = saved.serverUrl;
  token.value = saved.token;
  mode.value = saved.mode;
  renderProjects(saved.projectId);
  await refreshQueue();
  if (!saved.serverUrl || !saved.token) return setStatus('Enter your server URL and pairing token, then load projects.');
  if (!await browser.permissions.contains({ origins: [originPattern(saved.serverUrl)] })) return setStatus('Choose Load projects to allow access to your server.');
  await showProjects(saved.serverUrl, saved.token);
}

function resetProjects(): void {
  loadToken += 1;
  projects = [];
  renderProjects(matchesSaved() ? saved.projectId : '');
}

serverUrl.addEventListener('input', resetProjects);
token.addEventListener('input', resetProjects);
loadButton.addEventListener('click', () => void guard(loadProjects, loadButton));
form.addEventListener('submit', event => {
  event.preventDefault();
  void guard(saveSettings, saveButton);
});
retryButton.addEventListener('click', () => void guard(() => retryNow(''), retryButton));
void init().catch(error => setStatus(errorMessage(error), true));
