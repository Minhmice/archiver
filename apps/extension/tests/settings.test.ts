import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CONFIG, normalizeServerUrl, readConfig, resolveProject, validateSettings } from '../utils/settings';
import type { ExtensionConfig, ProjectSummary } from '../utils/types';

const project = (id: string, status: ProjectSummary['status'] = 'active'): ProjectSummary => ({ id, name: `Project ${id}`, brief: '', status, role: 'lead', revision: 1 });
const saved = (patch: Partial<ExtensionConfig> = {}): ExtensionConfig => ({ serverUrl: 'https://vault.example', token: 'tok', projectId: 'second', projectName: 'Project second', mode: 'optimize', ...patch });

test('reopening the popup keeps the saved project even when it is not first', () => {
  const list = [project('first'), project('second'), project('third')];
  assert.deepEqual(resolveProject(list, 'second', 'second'), { projectId: 'second', notice: '' });
  assert.deepEqual(resolveProject(list, '', 'second'), { projectId: 'second', notice: '' });
});

test('a vanished or archived saved project is never replaced by the first project', () => {
  const gone = resolveProject([project('first')], 'second', 'second');
  assert.equal(gone.projectId, '');
  assert.match(gone.notice, /not available/);
  const archived = resolveProject([project('first'), project('second', 'archived')], 'second', 'second');
  assert.equal(archived.projectId, '');
  assert.match(archived.notice, /archived/);
});

test('an explicit choice wins, and a stale choice falls back to the saved project with a notice', () => {
  const list = [project('first'), project('second')];
  assert.deepEqual(resolveProject(list, 'first', 'second'), { projectId: 'first', notice: '' });
  const stale = resolveProject(list, 'removed', 'second');
  assert.equal(stale.projectId, 'second');
  assert.match(stale.notice, /no longer available/);
});

test('nothing selected and nothing saved stays empty', () => {
  assert.deepEqual(resolveProject([project('first')], '', ''), { projectId: '', notice: '' });
});

test('stored config is coerced to a valid shape', () => {
  assert.deepEqual(readConfig(undefined), DEFAULT_CONFIG);
  assert.deepEqual(readConfig({ serverUrl: 4, token: 'x', projectId: null, mode: 'bogus' }), { ...DEFAULT_CONFIG, token: 'x' });
  assert.deepEqual(readConfig(saved()), saved());
});

test('server url must be https or loopback http, without credentials', () => {
  assert.equal(normalizeServerUrl(' https://Vault.example/base/ '), 'https://vault.example/base');
  assert.equal(normalizeServerUrl('http://localhost:8787'), 'http://localhost:8787');
  assert.throws(() => normalizeServerUrl(''), /Enter the Archiver server URL/);
  assert.throws(() => normalizeServerUrl('vault.example'), /not valid/);
  assert.throws(() => normalizeServerUrl('http://vault.example'), /https/);
  assert.throws(() => normalizeServerUrl('ftp://vault.example'), /https/);
  assert.throws(() => normalizeServerUrl('https://me:pw@vault.example'), /username and password/);
});

test('settings are only accepted for a loaded, active project', () => {
  const list = [project('first'), project('second'), project('old', 'archived')];
  const input = { serverUrl: 'https://vault.example/', token: ' tok ', projectId: 'second', mode: 'optimize' };
  assert.deepEqual(validateSettings(input, list, DEFAULT_CONFIG), saved());
  assert.throws(() => validateSettings({ ...input, projectId: '' }, list, DEFAULT_CONFIG), /Choose a project/);
  assert.throws(() => validateSettings({ ...input, projectId: 'old' }, list, DEFAULT_CONFIG), /Archived/);
  assert.throws(() => validateSettings({ ...input, projectId: 'missing' }, list, DEFAULT_CONFIG), /Choose a project/);
  assert.throws(() => validateSettings({ ...input, token: '  ' }, list, DEFAULT_CONFIG), /pairing token/);
  assert.throws(() => validateSettings({ ...input, mode: 'fast' }, list, DEFAULT_CONFIG), /save mode/);
  assert.throws(() => validateSettings({ ...input, serverUrl: 'http://vault.example' }, list, DEFAULT_CONFIG), /https/);
});

test('saving without a loaded list only keeps an unchanged saved project, never a new guess', () => {
  const input = { serverUrl: 'https://vault.example', token: 'tok', projectId: 'second', mode: 'normal' };
  assert.deepEqual(validateSettings(input, [], saved()), saved({ mode: 'normal' }));
  assert.throws(() => validateSettings({ ...input, token: 'other' }, [], saved()), /Load projects first/);
  assert.throws(() => validateSettings({ ...input, projectId: 'first' }, [], saved()), /Load projects first/);
  assert.throws(() => validateSettings(input, [], DEFAULT_CONFIG), /Load projects first/);
});
