import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, createDatabase } from './app.js';
import { recordAssistantEvent } from './workflow/queue.js';

interface WorkflowBody { workflow: { id: string; revision: number; currentBranchId: string | null; graph: { branchId: string; nodes: Array<{ id: string; widgetValues: Record<string, unknown> }>; edges: unknown[] } } }
interface BranchBody { branch: { id: string; workflowId: string; name: string; parentBranchId: string | null; baseRevision: number } }

const graphWith = (text: string) => ({
  nodes: [
    { id: 'node-prompt', type: 'PromptText', position: { x: 0, y: 0 }, widgetValues: { text } },
    { id: 'node-gen', type: 'NineRouterImage', position: { x: 150, y: 0 }, widgetValues: {} },
    { id: 'node-out', type: 'Preview', position: { x: 300, y: 0 }, widgetValues: {} },
  ],
  edges: [
    { id: 'edge-1', source: 'node-prompt', sourceSlot: 'text', target: 'node-gen', targetSlot: 'prompt' },
    { id: 'edge-2', source: 'node-gen', sourceSlot: 'image', target: 'node-out', targetSlot: 'image' },
  ],
});

async function harness() {
  const dir = mkdtempSync(join(tmpdir(), 'vault-studio-'));
  const db = createDatabase(join(dir, 'vault.sqlite'));
  const app = createApp(db, { mediaRoot: join(dir, 'media'), cacheRemote: false });
  const call = (method: string, path: string, data?: unknown, cookie = '') => app.request(`http://localhost${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Vault-Request': '1', Cookie: cookie },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0];
  const lead = cookieOf(await call('POST', '/api/auth/bootstrap', { name: 'Lead', email: 'lead@vault.test', password: 'lead-passphrase' }));
  const projectA = (await (await call('POST', '/api/projects', { name: 'A' }, lead)).json() as { project: { id: string } }).project.id;
  const projectB = (await (await call('POST', '/api/projects', { name: 'B' }, lead)).json() as { project: { id: string } }).project.id;
  const invite = async (project: string, email: string, role: string) => {
    const token = (await (await call('POST', `/api/projects/${project}/invites`, { email, role }, lead)).json() as { token: string }).token;
    return cookieOf(await call('POST', '/api/invites/accept', { token, name: email, password: 'member-passphrase' }));
  };
  return {
    dir, db, app, call, lead, projectA, projectB, invite,
    share: async (project: string) => {
      const token = (await (await call('POST', `/api/projects/${project}/shares`, {}, lead)).json() as { token: string }).token;
      return cookieOf(await call('POST', '/api/share/join', { token, name: 'Client' }));
    },
    close: () => { db.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}

function pausedRequest(fetch: (request: Request) => Response | Promise<Response>, method: string, path: string, body: unknown, cookie: string) {
  const request = new Request(`http://localhost${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Vault-Request': '1', Cookie: cookie },
    body: JSON.stringify(body),
  });
  const started = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  const readBody = request.text.bind(request);
  Object.defineProperty(request, 'text', { value: async () => { started.resolve(); await gate.promise; return readBody(); } });
  return { started: started.promise, release: gate.resolve, response: Promise.resolve(fetch(request)) };
}
test('node definitions require a signed-in non-client member', async () => {
  const h = await harness();
  try {
    assert.equal((await h.call('GET', '/api/workflow-node-definitions')).status, 401);
    const client = await h.share(h.projectA);
    assert.equal((await h.call('GET', '/api/workflow-node-definitions', undefined, client)).status, 403);
    const body = await (await h.call('GET', '/api/workflow-node-definitions', undefined, h.lead)).json() as { definitions: Array<{ type: string }> };
    assert.ok(body.definitions.some(definition => definition.type === 'Branch'));
    assert.ok(body.definitions.some(definition => definition.type === 'NineRouterImage'));
  } finally { h.close(); }
});

test('workflow saves validate graph input and branch routes snapshot, list and switch canonical graphs', async () => {
  const h = await harness();
  try {
    const created = await (await h.call('POST', `/api/projects/${h.projectA}/workflows`, { name: 'Flow' }, h.lead)).json() as WorkflowBody;
    const wf = created.workflow;
    assert.ok(wf.graph.nodes.length > 0);
    assert.equal(wf.graph.branchId, wf.currentBranchId);
    const path = `/api/workflows/${wf.id}`;
    const save = (graph: unknown, baseRevision: number, cookie = h.lead) => h.call('PUT', path, { baseRevision, graph }, cookie);

    const duplicate = graphWith('x'); duplicate.nodes.push({ ...duplicate.nodes[0] });
    assert.equal((await save(duplicate, wf.revision)).status, 400);
    const unknownType = graphWith('x'); unknownType.nodes[0].type = 'Shell';
    assert.equal((await save(unknownType, wf.revision)).status, 400);
    const dangling = graphWith('x'); dangling.edges[0].source = 'ghost';
    assert.equal((await save(dangling, wf.revision)).status, 400);
    const badPosition = graphWith('x'); badPosition.nodes[0].position.x = 1e12;
    assert.equal((await save(badPosition, wf.revision)).status, 400);
    const badSlot = graphWith('x'); badSlot.edges[0].targetSlot = 'nope';
    assert.equal((await save(badSlot, wf.revision)).status, 400);
    assert.equal((await save({ nodes: 'x', edges: [] }, wf.revision)).status, 400);

    const saved = await (await save(graphWith('main-version'), wf.revision)).json() as WorkflowBody;
    assert.equal(saved.workflow.revision, wf.revision + 1);
    assert.equal(saved.workflow.graph.branchId, wf.currentBranchId);

    const listed = await (await h.call('GET', `${path}/branches`, undefined, h.lead)).json() as { branches: Array<{ id: string; name: string }>; currentBranchId: string };
    assert.deepEqual(listed.branches.map(branch => branch.name), ['main']);
    assert.equal(listed.currentBranchId, wf.currentBranchId);

    const create = (body: unknown, cookie = h.lead) => h.call('POST', `${path}/branches`, body, cookie);
    assert.equal((await create({ name: 'alt', baseRevision: wf.revision })).status, 409);
    assert.equal((await create({ name: 'alt', baseRevision: saved.workflow.revision, sourceNodeId: 'ghost' })).status, 400);
    assert.equal((await create({ name: '', baseRevision: saved.workflow.revision })).status, 400);
    const branch = await (await create({ name: 'alt', baseRevision: saved.workflow.revision, sourceNodeId: 'node-gen' })).json() as BranchBody;
    assert.equal(branch.branch.parentBranchId, wf.currentBranchId);
    assert.equal(branch.branch.baseRevision, saved.workflow.revision);
    assert.equal((await create({ name: 'ALT', baseRevision: saved.workflow.revision })).status, 409);
    const unchanged = await (await h.call('GET', path, undefined, h.lead)).json() as WorkflowBody;
    assert.equal(unchanged.workflow.currentBranchId, wf.currentBranchId);
    assert.equal(unchanged.workflow.revision, saved.workflow.revision);

    const switchPath = `${path}/branches/${branch.branch.id}/switch`;
    assert.equal((await h.call('POST', switchPath, { baseRevision: wf.revision }, h.lead)).status, 409);
    assert.equal((await h.call('POST', `${path}/branches/ghost/switch`, { baseRevision: saved.workflow.revision }, h.lead)).status, 404);
    const onAlt = await (await h.call('POST', switchPath, { baseRevision: saved.workflow.revision }, h.lead)).json() as WorkflowBody;
    assert.equal(onAlt.workflow.currentBranchId, branch.branch.id);
    assert.equal(onAlt.workflow.graph.branchId, branch.branch.id);
    assert.equal(onAlt.workflow.revision, saved.workflow.revision + 1);
    assert.equal(onAlt.workflow.graph.nodes[0].widgetValues.text, 'main-version');

    const altSaved = await (await save(graphWith('alt-version'), onAlt.workflow.revision)).json() as WorkflowBody;
    assert.equal(altSaved.workflow.graph.branchId, branch.branch.id);
    const mainId = wf.currentBranchId!;
    const backOnMain = await (await h.call('POST', `${path}/branches/${mainId}/switch`, { baseRevision: altSaved.workflow.revision }, h.lead)).json() as WorkflowBody;
    assert.equal(backOnMain.workflow.currentBranchId, mainId);
    assert.equal(backOnMain.workflow.graph.nodes[0].widgetValues.text, 'main-version');
    const backOnAlt = await (await h.call('POST', switchPath, { baseRevision: backOnMain.workflow.revision }, h.lead)).json() as WorkflowBody;
    assert.equal(backOnAlt.workflow.graph.nodes[0].widgetValues.text, 'alt-version');
  } finally { h.close(); }
});

test('workflow and branch routes enforce membership, role and archive state', async () => {
  const h = await harness();
  try {
    const wf = (await (await h.call('POST', `/api/projects/${h.projectA}/workflows`, { name: 'Flow' }, h.lead)).json() as WorkflowBody).workflow;
    const path = `/api/workflows/${wf.id}`;
    const designerA = await h.invite(h.projectA, 'a@vault.test', 'designer');
    const designerB = await h.invite(h.projectB, 'b@vault.test', 'designer');
    const client = await h.share(h.projectA);

    for (const suffix of ['', '/branches']) {
      assert.equal((await h.call('GET', `${path}${suffix}`)).status, 401);
      assert.equal((await h.call('GET', `${path}${suffix}`, undefined, designerB)).status, 404);
      assert.equal((await h.call('GET', `${path}${suffix}`, undefined, client)).status, 403);
      assert.equal((await h.call('GET', `${path}${suffix}`, undefined, designerA)).status, 200);
    }
    const body = { name: 'alt', baseRevision: wf.revision };
    assert.equal((await h.call('POST', `${path}/branches`, body, designerB)).status, 404);
    assert.equal((await h.call('POST', `${path}/branches`, body, client)).status, 403);
    assert.equal((await h.call('PUT', path, { baseRevision: wf.revision, graph: graphWith('x') }, designerB)).status, 404);
    assert.equal((await h.call('POST', `${path}/branches/${wf.currentBranchId}/switch`, { baseRevision: wf.revision }, designerB)).status, 404);

    const archived = await h.call('POST', `/api/projects/${h.projectA}/commands`, { commandId: 'archive-1', type: 'archive', payload: { archived: true } }, h.lead);
    assert.equal(archived.status, 200);
    assert.equal((await h.call('GET', `${path}/branches`, undefined, h.lead)).status, 200);
    assert.equal((await h.call('POST', `${path}/branches`, body, h.lead)).status, 409);
    assert.equal((await h.call('PUT', path, { baseRevision: wf.revision, graph: graphWith('x') }, h.lead)).status, 409);
    assert.equal((await h.call('POST', `${path}/branches/${wf.currentBranchId}/switch`, { baseRevision: wf.revision }, h.lead)).status, 409);
  } finally { h.close(); }
});

test('answers endpoint validates cards, revision and owner, then revises the plan before approval', async () => {
  const h = await harness();
  try {
    const designer = await h.invite(h.projectA, 'a@vault.test', 'designer');
    const client = await h.share(h.projectA);
    const created = await (await h.call('POST', `/api/projects/${h.projectA}/assistant/tasks`, { brief: 'Coffee logo', attachedAssetIds: [] }, h.lead)).json() as { task: { id: string }; plan: { revision: number; goal: string; evaluationCriteria: string[] } };
    const taskId = created.task.id;
    const answers = `/api/assistant/tasks/${taskId}/answers`;
    const approve = (revision: number, cookie = h.lead) => h.call('POST', `/api/assistant/tasks/${taskId}/plan/approve`, { planRevision: revision }, cookie);
    const answer = (body: unknown, cookie = h.lead) => h.call('POST', answers, body, cookie);
    const card = (choiceIds: string[], freeText?: string) => ({ planRevision: 1, answers: [{ cardId: 'style_direction', choiceIds, ...(freeText === undefined ? {} : { freeText }) }] });

    assert.equal((await approve(1)).status, 409);
    assert.equal((await answer(card(['modern']), '')).status, 401);
    assert.equal((await answer(card(['modern']), client)).status, 403);
    assert.equal((await answer(card(['modern']), designer)).status, 403);
    assert.equal((await answer({ ...card(['modern']), planRevision: 5 })).status, 409);
    assert.equal((await answer({ planRevision: 1, answers: [{ cardId: 'ghost', choiceIds: ['modern'] }] })).status, 400);
    assert.equal((await answer({ planRevision: 1, answers: [] })).status, 400);
    assert.equal((await answer(card(['ghost']))).status, 400);
    assert.equal((await answer(card(['classic', 'modern']))).status, 400);
    assert.equal((await answer(card(['custom']))).status, 400);
    assert.equal((await answer(card(['modern'], 'extra text'))).status, 400);
    assert.equal((await answer({ planRevision: 1, answers: [...card(['modern']).answers, ...card(['classic']).answers] })).status, 400);

    const ok = await answer(card(['custom'], '  warm   terracotta  '));
    assert.equal(ok.status, 200);
    const revised = await ok.json() as { task: { planRevision: number }; plan: { revision: number; goal: string; evaluationCriteria: string[] } };
    assert.equal(revised.plan.revision, 2);
    assert.equal(revised.task.planRevision, 2);
    assert.ok(revised.plan.goal.startsWith(created.plan.goal));
    assert.ok(revised.plan.goal.includes('warm terracotta'));
    assert.ok(revised.plan.evaluationCriteria.length > created.plan.evaluationCriteria.length);

    const detail = await (await h.call('GET', `/api/assistant/tasks/${taskId}`, undefined, h.lead)).json() as { plan: { revision: number }; events: Array<{ seq: number; event: { kind: string; answers?: Record<string, string[]>; plan?: { revision: number } } }> };
    assert.equal(detail.plan.revision, 2);
    const kinds = detail.events.map(entry => entry.event.kind);
    assert.ok(kinds.indexOf('options_requested') < kinds.indexOf('options_answered'));
    assert.deepEqual(detail.events.find(entry => entry.event.kind === 'options_answered')?.event.answers, { style_direction: ['custom'] });
    assert.equal(detail.events.at(-1)?.event.kind, 'plan_created');
    assert.equal(detail.events.at(-1)?.event.plan?.revision, 2);

    assert.equal((await answer(card(['modern']))).status, 409);
    assert.equal((await approve(1)).status, 409);

    recordAssistantEvent(h.db.sqlite, taskId, h.projectA, { kind: 'options_requested', cards: [{ id: 'palette', question: 'Palette?', multiple: true, choices: [{ id: 'warm', label: 'Warm' }, { id: 'cool', label: 'Cool' }] }] });
    assert.equal((await approve(2)).status, 409);
    const palette = await answer({ planRevision: 2, answers: [{ cardId: 'palette', choiceIds: ['warm', 'cool'] }] });
    assert.equal(palette.status, 200);
    const second = await palette.json() as { plan: { revision: number; goal: string } };
    assert.equal(second.plan.revision, 3);
    assert.ok(second.plan.goal.includes('Warm, Cool'));

    assert.equal((await approve(2)).status, 409);
    assert.equal((await approve(3, designer)).status, 403);
    const approved = await approve(3);
    assert.equal(approved.status, 200);
    assert.equal((await approve(3)).status, 409);
    assert.equal((await answer({ planRevision: 3, answers: [{ cardId: 'palette', choiceIds: ['warm'] }] })).status, 409);
  } finally { h.close(); }
});

test('answers are rejected on archived projects and approve runs the graph of the task branch', async () => {
  const h = await harness();
  try {
    const wf = (await (await h.call('POST', `/api/projects/${h.projectA}/workflows`, { name: 'Flow' }, h.lead)).json() as WorkflowBody).workflow;
    const path = `/api/workflows/${wf.id}`;
    const saved = (await (await h.call('PUT', path, { baseRevision: wf.revision, graph: graphWith('main-version') }, h.lead)).json() as WorkflowBody).workflow;
    const taskId = (await (await h.call('POST', `/api/projects/${h.projectA}/assistant/tasks`, { brief: 'Poster', attachedAssetIds: [], workflowId: wf.id }, h.lead)).json() as { task: { id: string; branchId: string } }).task.id;
    const branch = (await (await h.call('POST', `${path}/branches`, { name: 'alt', baseRevision: saved.revision }, h.lead)).json() as BranchBody).branch;
    const onAlt = (await (await h.call('POST', `${path}/branches/${branch.id}/switch`, { baseRevision: saved.revision }, h.lead)).json() as WorkflowBody).workflow;
    const altSaved = (await (await h.call('PUT', path, { baseRevision: onAlt.revision, graph: graphWith('alt-version') }, h.lead)).json() as WorkflowBody).workflow;
    assert.equal(altSaved.currentBranchId, branch.id);

    const answered = await h.call('POST', `/api/assistant/tasks/${taskId}/answers`, { planRevision: 1, answers: [{ cardId: 'style_direction', choiceIds: ['vibrant'] }] }, h.lead);
    assert.equal(answered.status, 200);
    const approved = await h.call('POST', `/api/assistant/tasks/${taskId}/plan/approve`, { planRevision: 2 }, h.lead);
    assert.equal(approved.status, 200);
    const run = h.db.sqlite.prepare('SELECT graph_snapshot, branch_id FROM workflow_runs WHERE task_id = ?').get(taskId) as { graph_snapshot: string; branch_id: string };
    assert.equal(run.branch_id, wf.currentBranchId);
    const snapshot = JSON.parse(run.graph_snapshot) as { nodes: Array<{ id: string; widgetValues: { text?: string } }> };
    assert.equal(snapshot.nodes.find(node => node.id === 'node-prompt')?.widgetValues.text, 'main-version');

    const other = (await (await h.call('POST', `/api/projects/${h.projectB}/assistant/tasks`, { brief: 'Banner', attachedAssetIds: [] }, h.lead)).json() as { task: { id: string } }).task.id;
    assert.equal((await h.call('POST', `/api/projects/${h.projectB}/commands`, { commandId: 'archive-b', type: 'archive', payload: { archived: true } }, h.lead)).status, 200);
    assert.equal((await h.call('POST', `/api/assistant/tasks/${other}/answers`, { planRevision: 1, answers: [{ cardId: 'style_direction', choiceIds: ['classic'] }] }, h.lead)).status, 409);
  } finally { h.close(); }
});

test('workflow graphs reject references to assets from another project', async () => {
  const h = await harness();
  try {
    const wf = (await (await h.call('POST', `/api/projects/${h.projectA}/workflows`, { name: 'Flow' }, h.lead)).json() as WorkflowBody).workflow;
    const saveAsset = async (projectId: string, commandId: string) => {
      const response = await h.call('POST', `/api/projects/${projectId}/urls`, { url: `https://example.test/${commandId}.png`, mode: 'normal', commandId }, h.lead);
      assert.equal(response.status, 200);
      const result = await response.json() as { board: { items: Array<{ assetId: string }> } };
      return result.board.items[0].assetId;
    };
    const own = await saveAsset(h.projectA, 'own-ref');
    const foreign = await saveAsset(h.projectB, 'foreign-ref');
    const graph = (assetId: unknown) => {
      const base = graphWith('test');
      return {
        nodes: [...base.nodes, { id: 'ref', type: 'ReferenceImage', position: { x: 0, y: 200 }, widgetValues: { assetId } }],
        edges: [...base.edges, { id: 'ref-edge', source: 'ref', sourceSlot: 'image', target: 'node-gen', targetSlot: 'reference' }],
      };
    };
    const path = `/api/workflows/${wf.id}`;
    assert.equal((await h.call('PUT', path, { baseRevision: 1, graph: graph(foreign) }, h.lead)).status, 400);
    assert.equal((await h.call('PUT', path, { baseRevision: 1, graph: graph('missing') }, h.lead)).status, 400);
    assert.equal((await h.call('PUT', path, { baseRevision: 1, graph: graph(42) }, h.lead)).status, 400);
    assert.equal((await h.call('POST', `/api/projects/${h.projectA}/workflows`, { name: 'Foreign', graph: graph(foreign) }, h.lead)).status, 400);
    assert.equal((await h.call('PUT', path, { baseRevision: 1, graph: graph(own) }, h.lead)).status, 200);
  } finally { h.close(); }
});

test('delayed workflow writes reject revisions changed while reading their bodies', async () => {
  const h = await harness();
  try {
    const wf = (await (await h.call('POST', `/api/projects/${h.projectA}/workflows`, { name: 'Flow' }, h.lead)).json() as WorkflowBody).workflow;
    const path = `/api/workflows/${wf.id}`;
    const save = pausedRequest(h.app.fetch, 'PUT', path, { baseRevision: 1, graph: graphWith('old') }, h.lead);
    await save.started;
    assert.equal((await h.call('PUT', path, { baseRevision: 1, graph: graphWith('new') }, h.lead)).status, 200);
    save.release();
    assert.equal((await save.response).status, 409);
    const current = (await (await h.call('GET', path, undefined, h.lead)).json() as WorkflowBody).workflow;
    assert.equal(current.revision, 2);
    assert.equal(current.graph.nodes[0].widgetValues.text, 'new');

    const create = pausedRequest(h.app.fetch, 'POST', `${path}/branches`, { name: 'old snapshot', baseRevision: 2 }, h.lead);
    await create.started;
    assert.equal((await h.call('PUT', path, { baseRevision: 2, graph: graphWith('newer') }, h.lead)).status, 200);
    create.release();
    assert.equal((await create.response).status, 409);
    const branch = (await (await h.call('POST', `${path}/branches`, { name: 'alt', baseRevision: 3 }, h.lead)).json() as BranchBody).branch;

    const switching = pausedRequest(h.app.fetch, 'POST', `${path}/branches/${branch.id}/switch`, { baseRevision: 3 }, h.lead);
    await switching.started;
    assert.equal((await h.call('PUT', path, { baseRevision: 3, graph: graphWith('latest') }, h.lead)).status, 200);
    switching.release();
    assert.equal((await switching.response).status, 409);
    const latest = (await (await h.call('GET', path, undefined, h.lead)).json() as WorkflowBody).workflow;
    assert.equal(latest.currentBranchId, wf.currentBranchId);
    assert.equal(latest.revision, 4);
    assert.equal(latest.graph.nodes[0].widgetValues.text, 'latest');
  } finally { h.close(); }
});

test('delayed answer and approval requests cannot overwrite a newer plan or queue stale work', async () => {
  const h = await harness();
  try {
    const created = await (await h.call('POST', `/api/projects/${h.projectA}/assistant/tasks`, { brief: 'Poster', attachedAssetIds: [] }, h.lead)).json() as { task: { id: string } };
    const taskId = created.task.id;
    const path = `/api/assistant/tasks/${taskId}`;
    const answer = (revision: number, cardId: string, choiceId: string) => ({ planRevision: revision, answers: [{ cardId, choiceIds: [choiceId] }] });
    const staleAnswer = pausedRequest(h.app.fetch, 'POST', `${path}/answers`, answer(1, 'style_direction', 'classic'), h.lead);
    await staleAnswer.started;
    assert.equal((await h.call('POST', `${path}/answers`, answer(1, 'style_direction', 'modern'), h.lead)).status, 200);
    staleAnswer.release();
    assert.equal((await staleAnswer.response).status, 409);

    const staleApproval = pausedRequest(h.app.fetch, 'POST', `${path}/plan/approve`, { planRevision: 2 }, h.lead);
    await staleApproval.started;
    recordAssistantEvent(h.db.sqlite, taskId, h.projectA, { kind: 'options_requested', cards: [{ id: 'palette', question: 'Palette?', choices: [{ id: 'warm', label: 'Warm' }] }] });
    assert.equal((await h.call('POST', `${path}/answers`, answer(2, 'palette', 'warm'), h.lead)).status, 200);
    staleApproval.release();
    assert.equal((await staleApproval.response).status, 409);
    const jobs = h.db.sqlite.prepare('SELECT COUNT(*) AS count FROM generation_jobs WHERE task_id = ?').get(taskId) as { count: number };
    assert.equal(jobs.count, 0);
    assert.equal((await h.call('POST', `${path}/plan/approve`, { planRevision: 3 }, h.lead)).status, 200);
    const second = await (await h.call('POST', `/api/projects/${h.projectA}/assistant/tasks`, { brief: 'Card', attachedAssetIds: [] }, h.lead)).json() as { task: { id: string } };
    const secondPath = `/api/assistant/tasks/${second.task.id}`;
    assert.equal((await h.call('POST', `${secondPath}/answers`, answer(1, 'style_direction', 'modern'), h.lead)).status, 200);
    const stalePending = pausedRequest(h.app.fetch, 'POST', `${secondPath}/plan/approve`, { planRevision: 2 }, h.lead);
    await stalePending.started;
    recordAssistantEvent(h.db.sqlite, second.task.id, h.projectA, { kind: 'options_requested', cards: [{ id: 'palette', question: 'Palette?', choices: [{ id: 'warm', label: 'Warm' }] }] });
    stalePending.release();
    assert.equal((await stalePending.response).status, 409);
    const secondJobs = h.db.sqlite.prepare('SELECT COUNT(*) AS count FROM generation_jobs WHERE task_id = ?').get(second.task.id) as { count: number };
    assert.equal(secondJobs.count, 0);
  } finally { h.close(); }
});
