import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, createDatabase } from './app.js';
import type { TaskDetail, SavePreviewResponse } from '@archiver/contracts';

test('AI Studio workflow routes: authorization, lifecycle, and preview save', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-workflow-'));
  const db = createDatabase(join(dir, 'vault.sqlite'));
  const mediaRoot = join(dir, 'media');
  mkdirSync(mediaRoot, { recursive: true });
  const app = createApp(db, { mediaRoot, cacheRemote: false, startWorkerLoop: false });

  const post = (path: string, data: unknown, cookie = '') =>
    app.request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Vault-Request': '1', Cookie: cookie },
      body: JSON.stringify(data),
    });

  const get = (path: string, cookie = '') =>
    app.request(`http://localhost${path}`, {
      method: 'GET',
      headers: { Cookie: cookie },
    });

  const put = (path: string, data: unknown, cookie = '') =>
    app.request(`http://localhost${path}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Vault-Request': '1', Cookie: cookie },
      body: JSON.stringify(data),
    });

  try {
    // Bootstrap lead
    const bootstrap = await post('/api/auth/bootstrap', {
      name: 'Lead User',
      email: 'lead@vault.test',
      password: 'password123',
    });
    assert.equal(bootstrap.status, 200);
    const leadCookie = bootstrap.headers.get('set-cookie')!.split(';')[0];

    // Create project
    const createdProject = await post('/api/projects', { name: 'Campaign Alpha' }, leadCookie);
    assert.equal(createdProject.status, 200);
    const project = (await createdProject.json() as { project: { id: string } }).project;
    const projectId = project.id;

    // Invite designer
    const inviteDesignerRes = await post(`/api/projects/${projectId}/invites`, { email: 'designer@vault.test', role: 'designer' }, leadCookie);
    assert.equal(inviteDesignerRes.status, 200);
    const designerToken = (await inviteDesignerRes.json() as { token: string }).token;
    const acceptDesignerRes = await post('/api/invites/accept', { token: designerToken, name: 'Designer User', password: 'password123' });
    assert.equal(acceptDesignerRes.status, 200);
    const designerCookie = acceptDesignerRes.headers.get('set-cookie')!.split(';')[0];

    // Invite task-giver
    const inviteTgRes = await post(`/api/projects/${projectId}/invites`, { email: 'tg@vault.test', role: 'task-giver' }, leadCookie);
    assert.equal(inviteTgRes.status, 200);
    const tgToken = (await inviteTgRes.json() as { token: string }).token;
    const acceptTgRes = await post('/api/invites/accept', { token: tgToken, name: 'Task Giver User', password: 'password123' });
    assert.equal(acceptTgRes.status, 200);
    const tgCookie = acceptTgRes.headers.get('set-cookie')!.split(';')[0];

    // Create client via share link
    const shareRes = await post(`/api/projects/${projectId}/shares`, {}, leadCookie);
    assert.equal(shareRes.status, 200);
    const shareToken = (await shareRes.json() as { token: string }).token;
    const joinRes = await post('/api/share/join', { token: shareToken, name: 'Client User' });
    assert.equal(joinRes.status, 200);
    const clientCookie = joinRes.headers.get('set-cookie')!.split(';')[0];

    // Unauthenticated access rejected
    assert.equal((await get(`/api/projects/${projectId}/workflows`)).status, 401);
    assert.equal((await post(`/api/projects/${projectId}/workflows`, { name: 'Workflow 1' })).status, 401);

    // Client access denied (403) for all AI Studio endpoints
    assert.equal((await get(`/api/projects/${projectId}/workflows`, clientCookie)).status, 403);
    assert.equal((await post(`/api/projects/${projectId}/workflows`, { name: 'Client WF' }, clientCookie)).status, 403);
    assert.equal((await post(`/api/projects/${projectId}/assistant/tasks`, { brief: 'hi', conversationKind: 'personal', attachedAssetIds: [] }, clientCookie)).status, 403);

    // Lead, Designer, and Task-Giver can list and create workflows
    const createWfRes = await post(`/api/projects/${projectId}/workflows`, { name: 'Base Workflow' }, leadCookie);
    assert.equal(createWfRes.status, 200);
    const wf = (await createWfRes.json() as { workflow: { id: string; name: string; revision: number; currentBranchId: string } }).workflow;
    assert.equal(wf.name, 'Base Workflow');
    assert.equal(wf.revision, 1);

    // Designer can view and update workflow
    const getWfRes = await get(`/api/workflows/${wf.id}`, designerCookie);
    assert.equal(getWfRes.status, 200);

    const updateWfRes = await put(`/api/workflows/${wf.id}`, {
      baseRevision: 1,
      graph: {
        nodes: [
          { id: 'node-prompt', type: 'PromptText', position: { x: 0, y: 0 }, widgetValues: { text: 'A cat' } },
          { id: 'node-gen', type: 'NineRouterImage', position: { x: 150, y: 0 }, widgetValues: {} },
          { id: 'node-out', type: 'Preview', position: { x: 300, y: 0 }, widgetValues: {} },
        ],
        edges: [
          { id: 'edge-1', source: 'node-prompt', sourceSlot: 'text', target: 'node-gen', targetSlot: 'prompt' },
          { id: 'edge-2', source: 'node-gen', sourceSlot: 'image', target: 'node-out', targetSlot: 'image' },
        ],
      },
    }, designerCookie);
    assert.equal(updateWfRes.status, 200);
    const updatedWf = (await updateWfRes.json() as { workflow: { revision: number } }).workflow;
    assert.equal(updatedWf.revision, 2);

    // Stale revision update rejected
    const staleUpdateRes = await put(`/api/workflows/${wf.id}`, {
      baseRevision: 1,
      graph: { nodes: [], edges: [] },
    }, designerCookie);
    assert.equal(staleUpdateRes.status, 409);

    // Upload an asset to use as attached asset
    const uploadRes = await post(`/api/projects/${projectId}/urls`, { url: 'https://example.com/ref.png', mode: 'normal', commandId: 'asset-cmd-1' }, leadCookie);
    assert.equal(uploadRes.status, 200);
    const boardItems = (await uploadRes.json() as { board: { items: Array<{ assetId: string }> } }).board.items;
    const attachedAssetId = boardItems[0].assetId;

    // Task-giver can create assistant task
    const createTaskRes = await post(`/api/projects/${projectId}/assistant/tasks`, {
      conversationKind: 'group',
      brief: 'Generate cozy autumn banner',
      attachedAssetIds: [attachedAssetId],
      workflowId: wf.id,
    }, tgCookie);
    assert.equal(createTaskRes.status, 200);
    const taskData = (await createTaskRes.json() as { task: { id: string; status: string; approvedPlanRevision: number | null } }).task;
    assert.equal(taskData.status, 'planning');
    assert.equal(taskData.approvedPlanRevision, null);
    const taskId = taskData.id;

    // Attached asset validation: invalid asset ID from another project rejected
    const fakeAssetTaskRes = await post(`/api/projects/${projectId}/assistant/tasks`, {
      conversationKind: 'personal',
      brief: 'Illegal assets',
      attachedAssetIds: ['00000000-0000-0000-0000-000000000000'],
    }, designerCookie);
    assert.equal(fakeAssetTaskRes.status, 400);

    // Get task detail
    const taskDetailRes = await get(`/api/assistant/tasks/${taskId}`, designerCookie);
    assert.equal(taskDetailRes.status, 200);
    const taskDetail = (await taskDetailRes.json() as TaskDetail);
    assert.equal(taskDetail.task.id, taskId);

    // Approval is blocked while option cards are unanswered
    assert.equal((await post(`/api/assistant/tasks/${taskId}/plan/approve`, { planRevision: 1 }, leadCookie)).status, 409);
    const answerRes = await post(`/api/assistant/tasks/${taskId}/answers`, {
      planRevision: 1,
      answers: [{ cardId: 'style_direction', choiceIds: ['modern'] }],
    }, leadCookie);
    assert.equal(answerRes.status, 200);
    const answered = await answerRes.json() as { plan: { revision: number; goal: string } };
    assert.equal(answered.plan.revision, 2);
    assert.match(answered.plan.goal, /Hiện đại/);

    // Approve plan (single human approval gate)
    const approvePlanRes = await post(`/api/assistant/tasks/${taskId}/plan/approve`, {
      planRevision: 2,
    }, leadCookie);
    assert.equal(approvePlanRes.status, 200);
    const approvedTask = (await approvePlanRes.json() as { task: { status: string; approvedPlanRevision: number } }).task;
    assert.equal(approvedTask.approvedPlanRevision, 2);
    assert.equal(approvedTask.status, 'running');

    // Stop task
    const stopRes = await post(`/api/assistant/tasks/${taskId}/stop`, { reason: 'User paused' }, tgCookie);
    assert.equal(stopRes.status, 200);
    const stoppedTask = (await stopRes.json() as { task: { status: string; stopRequested: boolean } }).task;
    assert.equal(stoppedTask.status, 'stopped');
    assert.equal(stoppedTask.stopRequested, true);

    // Resume task
    const resumeRes = await post(`/api/assistant/tasks/${taskId}/resume`, {}, tgCookie);
    assert.equal(resumeRes.status, 200);
    const resumedTask = (await resumeRes.json() as { task: { status: string; stopRequested: boolean } }).task;
    assert.equal(resumedTask.status, 'running');
    assert.equal(resumedTask.stopRequested, false);

    // Insert dummy preview record directly into DB to test save preview endpoint
    const previewId = 'prev-uuid-1';
    const stamp = new Date().toISOString();
    const testHash = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const mediaRelPath = '01/23456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const fullMediaPath = join(mediaRoot, mediaRelPath);
    mkdirSync(join(mediaRoot, '01'), { recursive: true });
    // Write 1x1 png or mock bytes
    writeFileSync(fullMediaPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

    db.sqlite.prepare(
      `INSERT INTO media_objects(hash, path, byte_size, created_at) VALUES(?, ?, ?, ?)`
    ).run(testHash, mediaRelPath, 8, stamp);

    const existingRun = db.sqlite.prepare('SELECT id, branch_id FROM workflow_runs WHERE task_id = ?').get(taskId) as { id: string; branch_id: string | null };
    const validRunId = existingRun.id;
    const validBranchId = existingRun.branch_id ?? wf.currentBranchId;

    db.sqlite.prepare(
      `INSERT INTO preview_outputs(
        id, project_id, task_id, run_id, job_id, workflow_id, branch_id, node_id,
        media_hash, path, mime_type, byte_size, width, height,
        idempotency_key, visibility, selected, saved_asset_id, model, created_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      previewId, projectId, taskId, validRunId, null, wf.id, validBranchId, 'node-out',
      testHash, mediaRelPath, 'image/png', 8, 1024, 1024,
      `idemp-${previewId}`, 'project', 0, null, 'ag/gemini-3.1-flash-image', stamp
    );

    // List previews
    const listPreviewsRes = await get(`/api/assistant/tasks/${taskId}/previews`, designerCookie);
    assert.equal(listPreviewsRes.status, 200);
    const previewsData = (await listPreviewsRes.json() as { previews: Array<{ id: string }> }).previews;
    assert.equal(previewsData.length, 1);
    assert.equal(previewsData[0].id, previewId);
    const previewMedia = await get(`/api/projects/${projectId}/previews/${previewId}/media`, designerCookie);
    assert.equal(previewMedia.status, 200);
    assert.equal(previewMedia.headers.get('Content-Length'), '8');
    assert.equal(previewMedia.headers.get('Cache-Control'), 'private, no-store');
    assert.deepEqual(Buffer.from(await previewMedia.arrayBuffer()), Buffer.from('89504e470d0a1a0a', 'hex'));

    // Save preview to moodboard by Designer (place on board)
    const savePreviewRes = await post(`/api/projects/${projectId}/previews/${previewId}/save`, {
      placeOnBoard: true,
    }, designerCookie);
    assert.equal(savePreviewRes.status, 200);
    const saveResult = (await savePreviewRes.json() as SavePreviewResponse);
    assert.ok(saveResult.assetId);
    assert.ok(saveResult.boardItemId);
    assert.equal(saveResult.lineage.previewId, previewId);
    assert.equal(saveResult.lineage.taskId, taskId);

    // Verify preview output is marked as saved
    const previewAfterSave = db.sqlite.prepare('SELECT saved_asset_id FROM preview_outputs WHERE id=?').get(previewId) as { saved_asset_id: string | null };
    assert.equal(previewAfterSave.saved_asset_id, saveResult.assetId);

    // Duplicate save rejected (409)
    const dupSaveRes = await post(`/api/projects/${projectId}/previews/${previewId}/save`, {
      placeOnBoard: true,
    }, designerCookie);
    assert.equal(dupSaveRes.status, 409);

  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('AI Studio assistant task created without workflowId can approve and run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-workflow-default-'));
  const db = createDatabase(join(dir, 'vault.sqlite'));
  const mediaRoot = join(dir, 'media');
  mkdirSync(mediaRoot, { recursive: true });
  const app = createApp(db, { mediaRoot, cacheRemote: false, startWorkerLoop: false });

  const post = (path: string, data: unknown, cookie = '') =>
    app.request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Vault-Request': '1', Cookie: cookie },
      body: JSON.stringify(data),
    });

  try {
    const bootstrap = await post('/api/auth/bootstrap', {
      name: 'Lead User',
      email: 'lead@vault.test',
      password: 'password123',
    });
    assert.equal(bootstrap.status, 200);
    const leadCookie = bootstrap.headers.get('set-cookie')?.split(';')[0] ?? '';

    const createProjectRes = await post('/api/projects', { name: 'Campaign Without Custom WF' }, leadCookie);
    assert.equal(createProjectRes.status, 200);
    const projectBody = await createProjectRes.json() as { project: { id: string } };
    const projectId = projectBody.project.id;

    const createTaskRes = await post(`/api/projects/${projectId}/assistant/tasks`, {
      conversationKind: 'group',
      brief: 'Generate brand logo for coffee shop',
      attachedAssetIds: [],
    }, leadCookie);
    assert.equal(createTaskRes.status, 200);
    const taskBody = await createTaskRes.json() as { task: { id: string; status: string } };
    const taskId = taskBody.task.id;

    const answerRes = await post(`/api/assistant/tasks/${taskId}/answers`, {
      planRevision: 1,
      answers: [{ cardId: 'style_direction', choiceIds: ['classic'] }],
    }, leadCookie);
    assert.equal(answerRes.status, 200);

    const approvePlanRes = await post(`/api/assistant/tasks/${taskId}/plan/approve`, {
      planRevision: 2,
    }, leadCookie);
    assert.equal(approvePlanRes.status, 200);
    const approvedBody = await approvePlanRes.json() as { task: { status: string; approvedPlanRevision: number } };
    const approvedTask = approvedBody.task;
    assert.equal(approvedTask.status, 'running');
    assert.equal(approvedTask.approvedPlanRevision, 2);

    const runRow = db.sqlite.prepare('SELECT * FROM workflow_runs WHERE task_id = ?').get(taskId) as { workflow_id: string; graph_snapshot: string } | undefined;
    assert.ok(runRow);
    assert.ok(runRow.workflow_id);
    assert.notEqual(runRow.workflow_id, 'default-wf');
    const wfRow = db.sqlite.prepare('SELECT * FROM workflows WHERE id = ?').get(runRow.workflow_id) as { id: string } | undefined;
    assert.ok(wfRow, 'Workflow referenced by run must exist in workflows table');

    const graphObj = JSON.parse(runRow.graph_snapshot);
    assert.ok(Array.isArray(graphObj.nodes));
    assert.ok(graphObj.nodes.length > 0, 'Run graph must contain executable nodes');
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
