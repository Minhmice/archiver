import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import type Database from 'better-sqlite3';
import { openDatabase } from './db/client.js';
import { migrate } from './db/migrate.js';
import {
  enqueueGenerationJob,
  claimNextJob,
  heartbeatJob,
  requestTaskStop,
  reclaimExpiredJobs,
} from './workflow/queue.js';
import {
  runWorkerOnce,
  startWorker,
  stopWorker,
  type NineRouterAdapter,
  type WorkerHandle,
} from './workflow/worker.js';
import { ProviderError, type GeneratedImage } from './ai/ninerouter.js';
import type {
  WorkflowGraph,
  WorkflowNode,
  WorkflowEdge,
  NodeId,
  EdgeId,
  ProjectId,
  WorkflowId,
  BranchId,
} from '@archiver/contracts';

interface CountRow {
  n: number;
}

interface JobRow {
  id: string;
  status: string;
  attempt: number;
  lease_owner: string | null;
  lease_expires_at: string | null;
  heartbeat_at: string | null;
  completed_at: string | null;
  returned_model: string | null;
  error_code: string | null;
  provider_state: string;
}

interface TaskRow {
  id: string;
  status: string;
  stop_requested: number;
  error: string | null;
}

interface RunRow {
  id: string;
  status: string;
  finished_at: string | null;
}

interface PreviewRow {
  id: string;
  task_id: string;
  width: number;
  height: number;
  mime_type: string;
}

interface EventRow {
  id: string;
  kind: string;
  sequence: number;
}

interface BranchRow {
  id: string;
}

function setupTestEnv() {
  const dir = mkdtempSync(join(tmpdir(), 'queue-test-'));
  const dbPath = join(dir, 'test.sqlite');
  const mediaRoot = join(dir, 'media');
  const handle = openDatabase(dbPath);
  migrate(handle.sqlite);

  const cleanup = () => {
    handle.close();
    rmSync(dir, { recursive: true, force: true });
  };

  return { dir, dbPath, mediaRoot, handle, sql: handle.sqlite, cleanup };
}

function seedBaseline(sql: Database.Database) {
  const now = new Date('2026-11-13T10:00:00.000Z').toISOString();
  sql.prepare(`
    INSERT INTO users (id, email, name, password_hash, role, created_at)
    VALUES ('u1', 'lead@studio.dev', 'Lead User', 'hash', 'lead', ?)
  `).run(now);

  sql.prepare(`
    INSERT INTO projects (id, name, brief, status, revision, created_at, updated_at)
    VALUES ('p1', 'AI Studio Project', 'Testing durable queue', 'active', 0, ?, ?)
  `).run(now, now);

  sql.prepare(`
    INSERT INTO project_members (project_id, user_id, role, created_at)
    VALUES ('p1', 'u1', 'lead', ?)
  `).run(now);

  sql.prepare(`
    INSERT INTO workflows (id, project_id, name, revision, graph, created_by, created_at, updated_at)
    VALUES ('wf1', 'p1', 'Test Workflow', 1, '{}', 'u1', ?, ?)
  `).run(now, now);

  sql.prepare(`
    INSERT INTO workflow_branches (id, workflow_id, project_id, name, graph, created_by, created_at, updated_at)
    VALUES ('b1', 'wf1', 'p1', 'main', '{}', 'u1', ?, ?)
  `).run(now, now);

  sql.prepare(`
    INSERT INTO assistant_conversations (id, project_id, kind, owner_id, title, created_at, updated_at)
    VALUES ('c1', 'p1', 'personal', 'u1', 'Session 1', ?, ?)
  `).run(now, now);

  sql.prepare(`
    INSERT INTO assistant_tasks (id, project_id, conversation_id, workflow_id, branch_id, requested_by, status, mode, created_at, updated_at)
    VALUES ('t1', 'p1', 'c1', 'wf1', 'b1', 'u1', 'queued', 'automatic', ?, ?)
  `).run(now, now);

  const simpleGraph = makeGraph({
    nodes: [
      {
        id: 'node_text' as NodeId,
        type: 'PromptText',
        position: { x: 0, y: 0 },
        widgetValues: { text: 'A cinematic photo of a mountain' },
      },
      {
        id: 'node_img' as NodeId,
        type: 'NineRouterImage',
        position: { x: 200, y: 0 },
        widgetValues: {},
      },
      {
        id: 'node_preview' as NodeId,
        type: 'Preview',
        position: { x: 400, y: 0 },
        widgetValues: {},
      },
    ],
    edges: [
      {
        id: 'e1' as EdgeId,
        source: 'node_text' as NodeId,
        sourceSlot: 'text',
        target: 'node_img' as NodeId,
        targetSlot: 'prompt',
      },
      {
        id: 'e2' as EdgeId,
        source: 'node_img' as NodeId,
        sourceSlot: 'image',
        target: 'node_preview' as NodeId,
        targetSlot: 'image',
      },
    ],
  });
  sql.prepare(`
    INSERT INTO workflow_runs (id, project_id, task_id, workflow_id, branch_id, iteration, status, graph_snapshot, created_by, created_at, updated_at)
    VALUES ('r1', 'p1', 't1', 'wf1', 'b1', 1, 'queued', ?, 'u1', ?, ?)
  `).run(JSON.stringify(simpleGraph), now, now);

  return { userId: 'u1', projectId: 'p1', workflowId: 'wf1', taskId: 't1', runId: 'r1', simpleGraph };
}

async function createSamplePng(): Promise<Buffer> {
  return sharp({
    create: { width: 64, height: 64, channels: 4, background: { r: 10, g: 150, b: 200, alpha: 1 } },
  }).png().toBuffer();
}

function makeGraph(params: { nodes: WorkflowNode[]; edges: WorkflowEdge[] }): WorkflowGraph {
  return {
    projectId: 'p1' as ProjectId,
    workflowId: 'wf1' as WorkflowId,
    revision: 1,
    branchId: 'b1' as BranchId,
    ...params,
  };
}

function makeMockGeneratedImage(bytes: Buffer): GeneratedImage {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return {
    bytes,
    mimeType: 'image/png',
    byteSize: bytes.byteLength,
    sha256,
    width: 64,
    height: 64,
    requestedModel: 'ag/gemini-3.1-flash-image',
    returnedModel: 'ag/gemini-3.1-flash-image',
    requestId: 'req-123',
    source: 'binary',
  };
}

test('enqueueGenerationJob inserts pending job and deduplicates by idempotencyKey', () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);

    const job1 = enqueueGenerationJob(env.sql, {
      id: 'job-1',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'node_img',
      idempotencyKey: 'idem-key-1',
      payloadHash: 'hash-1',
      payload: { prompt: 'A mountain' },
    });

    assert.equal(job1.id, 'job-1');
    assert.equal(job1.status, 'pending');
    assert.equal(job1.attempt, 0);

    // Duplicate idempotencyKey returns existing job
    const job2 = enqueueGenerationJob(env.sql, {
      id: 'job-2',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'node_img',
      idempotencyKey: 'idem-key-1',
      payloadHash: 'hash-1',
      payload: { prompt: 'Different payload' },
    });

    assert.equal(job2.id, 'job-1');
    const countRow = env.sql.prepare('SELECT COUNT(*) as n FROM generation_jobs').get() as CountRow;
    assert.equal(countRow.n, 1);
  } finally {
    env.cleanup();
  }
});

test('enqueueGenerationJob rejects enqueue when task is stopped', () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);
    requestTaskStop(env.sql, 't1', 'u1', 'User stopped');

    assert.throws(() => {
      enqueueGenerationJob(env.sql, {
        id: 'job-blocked',
        projectId: 'p1',
        taskId: 't1',
        runId: 'r1',
        nodeId: 'node_img',
        idempotencyKey: 'idem-blocked',
        payloadHash: 'hash-blocked',
      });
    }, /stopped/i);
  } finally {
    env.cleanup();
  }
});

test('claimNextJob provides transactional claim and increments attempt', () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);
    const t0 = new Date('2026-11-13T10:00:00.000Z');
    enqueueGenerationJob(env.sql, {
      id: 'job-1',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'node_img',
      idempotencyKey: 'idem-claim',
      payloadHash: 'hash-claim',
    }, t0);

    const clock = { now: () => new Date('2026-11-13T10:05:00.000Z') };
    const claimed = claimNextJob(env.sql, 'worker-a', 30000, clock.now());
    assert.ok(claimed);
    assert.equal(claimed.id, 'job-1');
    assert.equal(claimed.status, 'claimed');
    assert.equal(claimed.leaseOwner, 'worker-a');
    assert.equal(claimed.attempt, 1);

    // Second worker cannot claim already claimed job
    const claimedSecond = claimNextJob(env.sql, 'worker-b', 30000, clock.now());
    assert.equal(claimedSecond, null);
  } finally {
    env.cleanup();
  }
});

test('heartbeatJob updates heartbeat timestamp and extends lease', () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);
    const t0 = new Date('2026-11-13T09:59:00.000Z');
    enqueueGenerationJob(env.sql, {
      id: 'job-hb',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'node_img',
      idempotencyKey: 'idem-hb',
      payloadHash: 'hash-hb',
    }, t0);

    claimNextJob(env.sql, 'worker-a', 10000, new Date('2026-11-13T10:00:00.000Z'));
    const later = new Date('2026-11-13T10:00:05.000Z');
    const ok = heartbeatJob(env.sql, 'job-hb', 'worker-a', 15000, later);
    assert.equal(ok, true);

    const row = env.sql.prepare('SELECT lease_expires_at, heartbeat_at FROM generation_jobs WHERE id = ?').get('job-hb') as JobRow;
    assert.equal(row.heartbeat_at, later.toISOString());
    assert.equal(row.lease_expires_at, new Date('2026-11-13T10:00:20.000Z').toISOString());

    // Wrong worker cannot heartbeat
    const badWorker = heartbeatJob(env.sql, 'job-hb', 'worker-b', 15000, later);
    assert.equal(badWorker, false);
  } finally {
    env.cleanup();
  }
});

test('reclaimExpiredJobs resets expired leases back to pending', () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);
    const t0 = new Date('2026-11-13T09:59:00.000Z');
    enqueueGenerationJob(env.sql, {
      id: 'job-exp',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'node_img',
      idempotencyKey: 'idem-exp',
      payloadHash: 'hash-exp',
    }, t0);

    claimNextJob(env.sql, 'worker-dead', 10000, new Date('2026-11-13T10:00:00.000Z'));

    // Before expiration, reclaim does not reclaim
    const reclaimed0 = reclaimExpiredJobs(env.sql, new Date('2026-11-13T10:00:05.000Z'));
    assert.equal(reclaimed0, 0);

    // After expiration (10:00:15 > 10:00:10), reclaim resets to pending
    const reclaimed1 = reclaimExpiredJobs(env.sql, new Date('2026-11-13T10:00:15.000Z'));
    assert.equal(reclaimed1, 1);

    const row = env.sql.prepare('SELECT status, lease_owner, lease_expires_at, attempt FROM generation_jobs WHERE id = ?').get('job-exp') as JobRow;
    assert.equal(row.status, 'pending');
    assert.equal(row.lease_owner, null);
    assert.equal(row.lease_expires_at, null);
    assert.equal(row.attempt, 1);
  } finally {
    env.cleanup();
  }
});

test('stop before claim: stop flag cancels pending job and prevents claim', () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);
    enqueueGenerationJob(env.sql, {
      id: 'job-stop-early',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'node_img',
      idempotencyKey: 'idem-stop-early',
      payloadHash: 'hash-stop-early',
    });

    requestTaskStop(env.sql, 't1', 'u1', 'Stop before claim');

    const claimed = claimNextJob(env.sql, 'worker-a', 30000, new Date());
    assert.equal(claimed, null);

    const task = env.sql.prepare('SELECT status, stop_requested FROM assistant_tasks WHERE id = ?').get('t1') as TaskRow;
    assert.equal(task.status, 'stopped');
    assert.equal(task.stop_requested, 1);

    const job = env.sql.prepare('SELECT status FROM generation_jobs WHERE id = ?').get('job-stop-early') as JobRow;
    assert.equal(job.status, 'cancelled');
  } finally {
    env.cleanup();
  }
});

test('runWorkerOnce executes pending job to completion with preview and event', async () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);
    const t0 = new Date('2026-11-13T10:00:00.000Z');
    enqueueGenerationJob(env.sql, {
      id: 'job-work',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'node_img',
      idempotencyKey: 'idem-work',
      payloadHash: 'hash-work',
    }, t0);

    const samplePng = await createSamplePng();
    let generateCalled = false;
    const mockAdapter: NineRouterAdapter = {
      requestedImageModel: 'ag/gemini-3.1-flash-image',
      async generateImage(req) {
        generateCalled = true;
        assert.equal(req.prompt, 'A cinematic photo of a mountain');
        return [makeMockGeneratedImage(samplePng)];
      },
    };

    const handled = await runWorkerOnce({
      db: env.sql,
      workerId: 'worker-1',
      adapter: mockAdapter,
      mediaRoot: env.mediaRoot,
      clock: { now: () => new Date('2026-11-13T10:10:00.000Z') },
    });

    assert.equal(handled, true);
    assert.equal(generateCalled, true);

    const job = env.sql.prepare('SELECT status, completed_at, returned_model FROM generation_jobs WHERE id = ?').get('job-work') as JobRow;
    assert.equal(job.status, 'completed');
    assert.ok(job.completed_at);
    assert.equal(job.returned_model, 'ag/gemini-3.1-flash-image');

    const run = env.sql.prepare('SELECT status, finished_at FROM workflow_runs WHERE id = ?').get('r1') as RunRow;
    assert.equal(run.status, 'completed');
    assert.ok(run.finished_at);

    const previews = env.sql.prepare('SELECT * FROM preview_outputs WHERE task_id = ?').all('t1') as PreviewRow[];
    assert.equal(previews.length, 1);
    assert.equal(previews[0].width, 64);
    assert.equal(previews[0].height, 64);
    assert.equal(previews[0].mime_type, 'image/png');

    const events = env.sql.prepare('SELECT kind, sequence FROM assistant_events WHERE task_id = ? ORDER BY sequence ASC').all('t1') as EventRow[];
    assert.ok(events.some((e) => e.kind === 'preview_created'));
  } finally {
    env.cleanup();
  }
});

test('auth/model/permission errors become blocked without looping', async () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);
    enqueueGenerationJob(env.sql, {
      id: 'job-auth-fail',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'node_img',
      idempotencyKey: 'idem-auth',
      payloadHash: 'hash-auth',
    });

    const mockAdapter: NineRouterAdapter = {
      async generateImage() {
        throw new ProviderError({
          kind: 'auth',
          message: 'Invalid 9Router API key',
          httpStatus: 401,
          retryable: false,
        });
      },
    };

    const handled = await runWorkerOnce({
      db: env.sql,
      workerId: 'worker-1',
      adapter: mockAdapter,
      mediaRoot: env.mediaRoot,
    });

    assert.equal(handled, true);

    const job = env.sql.prepare('SELECT status, error_code FROM generation_jobs WHERE id = ?').get('job-auth-fail') as JobRow;
    assert.equal(job.status, 'failed');
    assert.equal(job.error_code, 'auth');

    const task = env.sql.prepare('SELECT status, error FROM assistant_tasks WHERE id = ?').get('t1') as TaskRow;
    assert.equal(task.status, 'blocked');
    assert.match(task.error ?? '', /Invalid 9Router API key/);

    // Second runWorkerOnce does not pick up this blocked task/job
    const secondHandled = await runWorkerOnce({
      db: env.sql,
      workerId: 'worker-1',
      adapter: mockAdapter,
      mediaRoot: env.mediaRoot,
    });
    assert.equal(secondHandled, false);
  } finally {
    env.cleanup();
  }
});

test('provider timeout with unknown outcome becomes unknown_outcome and is never retried', async () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);
    enqueueGenerationJob(env.sql, {
      id: 'job-timeout',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'node_img',
      idempotencyKey: 'idem-timeout',
      payloadHash: 'hash-timeout',
    });

    const mockAdapter: NineRouterAdapter = {
      async generateImage() {
        throw new ProviderError({
          kind: 'timeout',
          message: 'Upstream gateway timed out waiting for image generator',
          httpStatus: 504,
          retryable: false,
          unknownOutcome: true,
        });
      },
    };

    const handled = await runWorkerOnce({
      db: env.sql,
      workerId: 'worker-1',
      adapter: mockAdapter,
      mediaRoot: env.mediaRoot,
    });

    assert.equal(handled, true);

    const job = env.sql.prepare('SELECT status, provider_state FROM generation_jobs WHERE id = ?').get('job-timeout') as JobRow;
    assert.equal(job.status, 'unknown_outcome');
    assert.equal(job.provider_state, 'unknown_outcome');

    const run = env.sql.prepare('SELECT status FROM workflow_runs WHERE id = ?').get('r1') as RunRow;
    assert.equal(run.status, 'unknown_outcome');

    // reclaimExpiredJobs does NOT reclaim unknown_outcome jobs
    const reclaimed = reclaimExpiredJobs(env.sql, new Date(Date.now() + 100000));
    assert.equal(reclaimed, 0);

    // Next worker pass does not touch it
    const secondHandled = await runWorkerOnce({
      db: env.sql,
      workerId: 'worker-1',
      adapter: mockAdapter,
      mediaRoot: env.mediaRoot,
    });
    assert.equal(secondHandled, false);
  } finally {
    env.cleanup();
  }
});

test('stop flag is checked before every provider call', async () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);

    // Graph with two provider calls
    const multiGraph = makeGraph({
      nodes: [
        { id: 't1' as NodeId, type: 'PromptText', position: { x: 0, y: 0 }, widgetValues: { text: 'Prompt 1' } },
        { id: 'img1' as NodeId, type: 'NineRouterImage', position: { x: 100, y: 0 }, widgetValues: {} },
        { id: 't2' as NodeId, type: 'PromptText', position: { x: 200, y: 0 }, widgetValues: { text: 'Prompt 2' } },
        { id: 'img2' as NodeId, type: 'NineRouterImage', position: { x: 300, y: 0 }, widgetValues: {} },
        { id: 'prev' as NodeId, type: 'Preview', position: { x: 400, y: 0 }, widgetValues: {} },
      ],
      edges: [
        { id: 'e1' as EdgeId, source: 't1' as NodeId, sourceSlot: 'text', target: 'img1' as NodeId, targetSlot: 'prompt' },
        { id: 'e2' as EdgeId, source: 't2' as NodeId, sourceSlot: 'text', target: 'img2' as NodeId, targetSlot: 'prompt' },
        { id: 'e3' as EdgeId, source: 'img2' as NodeId, sourceSlot: 'image', target: 'prev' as NodeId, targetSlot: 'image' },
      ],
    });

    env.sql.prepare('UPDATE workflow_runs SET graph_snapshot = ? WHERE id = ?').run(JSON.stringify(multiGraph), 'r1');

    enqueueGenerationJob(env.sql, {
      id: 'job-multi',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'img1',
      idempotencyKey: 'idem-multi',
      payloadHash: 'hash-multi',
    });

    const samplePng = await createSamplePng();
    let callCount = 0;
    const mockAdapter: NineRouterAdapter = {
      async generateImage() {
        callCount++;
        if (callCount === 1) {
          // Trigger stop on task right after first call completes
          requestTaskStop(env.sql, 't1', 'u1', 'Stop after first image');
        }
        return [makeMockGeneratedImage(samplePng)];
      },
    };

    await runWorkerOnce({
      db: env.sql,
      workerId: 'worker-1',
      adapter: mockAdapter,
      mediaRoot: env.mediaRoot,
    });

    // Exactly 1 provider call was made; second provider call was aborted due to stop flag
    assert.equal(callCount, 1);

    const task = env.sql.prepare('SELECT status, stop_requested FROM assistant_tasks WHERE id = ?').get('t1') as TaskRow;
    assert.equal(task.status, 'stopped');
    assert.equal(task.stop_requested, 1);
  } finally {
    env.cleanup();
  }
});

test('stop flag is checked before creating follow-up branch', async () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);

    // Graph with Branch node
    const branchGraph = makeGraph({
      nodes: [
        { id: 't1' as NodeId, type: 'PromptText', position: { x: 0, y: 0 }, widgetValues: { text: 'Prompt' } },
        { id: 'img' as NodeId, type: 'NineRouterImage', position: { x: 100, y: 0 }, widgetValues: {} },
        { id: 'br' as NodeId, type: 'Branch', position: { x: 200, y: 0 }, widgetValues: { name: 'Follow-up branch' } },
        { id: 'prev' as NodeId, type: 'Preview', position: { x: 300, y: 0 }, widgetValues: {} },
      ],
      edges: [
        { id: 'e1' as EdgeId, source: 't1' as NodeId, sourceSlot: 'text', target: 'img' as NodeId, targetSlot: 'prompt' },
        { id: 'e2' as EdgeId, source: 'img' as NodeId, sourceSlot: 'image', target: 'br' as NodeId, targetSlot: 'image' },
        { id: 'e3' as EdgeId, source: 'img' as NodeId, sourceSlot: 'image', target: 'prev' as NodeId, targetSlot: 'image' },
      ],
    });

    env.sql.prepare('UPDATE workflow_runs SET graph_snapshot = ? WHERE id = ?').run(JSON.stringify(branchGraph), 'r1');

    enqueueGenerationJob(env.sql, {
      id: 'job-br',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'img',
      idempotencyKey: 'idem-br',
      payloadHash: 'hash-br',
    });

    const samplePng = await createSamplePng();
    const mockAdapter: NineRouterAdapter = {
      async generateImage() {
        // Request stop during generation so before Branch executes, task is stopped
        requestTaskStop(env.sql, 't1', 'u1', 'Stop before branch creation');
        return [makeMockGeneratedImage(samplePng)];
      },
    };

    await runWorkerOnce({
      db: env.sql,
      workerId: 'worker-1',
      adapter: mockAdapter,
      mediaRoot: env.mediaRoot,
    });

    // Verify branch was NOT created in workflow_branches table (only the initial 'b1' branch exists)
    const branches = env.sql.prepare('SELECT id FROM workflow_branches WHERE workflow_id = ?').all('wf1') as BranchRow[];
    assert.equal(branches.length, 1);
    assert.equal(branches[0].id, 'b1');
  } finally {
    env.cleanup();
  }
});

test('image calls reject unauthorized assets not attached to task', async () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);

    // Insert an unattached asset
    env.sql.prepare(`
      INSERT INTO assets (id, project_id, name, status, uploader_id, created_at, updated_at)
      VALUES ('unattached-asset', 'p1', 'Unattached.png', 'media_ready', 'u1', '2026-11-13T10:00:00.000Z', '2026-11-13T10:00:00.000Z')
    `).run();

    const refGraph = makeGraph({
      nodes: [
        { id: 'ref' as NodeId, type: 'ReferenceImage', position: { x: 0, y: 0 }, widgetValues: { assetId: 'unattached-asset' } },
        { id: 't' as NodeId, type: 'PromptText', position: { x: 0, y: 50 }, widgetValues: { text: 'Prompt' } },
        { id: 'img' as NodeId, type: 'NineRouterImage', position: { x: 100, y: 0 }, widgetValues: {} },
        { id: 'prev' as NodeId, type: 'Preview', position: { x: 200, y: 0 }, widgetValues: {} },
      ],
      edges: [
        { id: 'e1' as EdgeId, source: 't' as NodeId, sourceSlot: 'text', target: 'img' as NodeId, targetSlot: 'prompt' },
        { id: 'e2' as EdgeId, source: 'ref' as NodeId, sourceSlot: 'image', target: 'img' as NodeId, targetSlot: 'reference' },
        { id: 'e3' as EdgeId, source: 'img' as NodeId, sourceSlot: 'image', target: 'prev' as NodeId, targetSlot: 'image' },
      ],
    });

    env.sql.prepare('UPDATE workflow_runs SET graph_snapshot = ? WHERE id = ?').run(JSON.stringify(refGraph), 'r1');

    enqueueGenerationJob(env.sql, {
      id: 'job-unattached',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'img',
      idempotencyKey: 'idem-unattached',
      payloadHash: 'hash-unattached',
    });

    let called = false;
    const mockAdapter: NineRouterAdapter = {
      async generateImage() {
        called = true;
        return [];
      },
    };

    await runWorkerOnce({
      db: env.sql,
      workerId: 'worker-1',
      adapter: mockAdapter,
      mediaRoot: env.mediaRoot,
    });

    // Adapter must NOT have been called with unauthorized asset!
    assert.equal(called, false);

    const task = env.sql.prepare('SELECT status, error FROM assistant_tasks WHERE id = ?').get('t1') as TaskRow;
    assert.equal(task.status, 'blocked');
    assert.match(task.error ?? '', /not attached/i);
  } finally {
    env.cleanup();
  }
});

test('idle worker backs off and wakes promptly for an enqueue', { timeout: 1000 }, async (t) => {
  const env = setupTestEnv();
  let worker: WorkerHandle | undefined;
  try {
    seedBaseline(env.sql);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let clockReads = 0;
    const completed = Promise.withResolvers<void>();
    const image = await createSamplePng();
    worker = startWorker({
      db: env.sql,
      pollIntervalMs: 10,
      clock: { now: () => { clockReads++; return new Date(); } },
      adapter: { generateImage: async () => [makeMockGeneratedImage(image)] },
      mediaRoot: env.mediaRoot,
      onJobCompleted: () => completed.resolve(),
    });
    for (const elapsed of [10, 20, 40, 80, 10]) {
      t.mock.timers.tick(elapsed);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    }
    assert.ok(clockReads <= 7, `idle worker polled ${clockReads} times`);
    enqueueGenerationJob(env.sql, {
      id: 'job-wake', projectId: 'p1', taskId: 't1', runId: 'r1', nodeId: 'node_img',
      idempotencyKey: 'idem-wake', payloadHash: 'hash-wake',
    });
    await Promise.resolve();
    t.mock.timers.tick(1);
    await completed.promise;
    const job = env.sql.prepare('SELECT status FROM generation_jobs WHERE id = ?').get('job-wake') as JobRow;
    assert.equal(job.status, 'completed');
  } finally {
    await worker?.stop();
    env.cleanup();
  }
});

test('stopped idle worker does not claim newly enqueued jobs', async () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);
    const worker = startWorker({ db: env.sql, pollIntervalMs: 10 });
    await worker.stop();
    enqueueGenerationJob(env.sql, {
      id: 'job-after-stop', projectId: 'p1', taskId: 't1', runId: 'r1', nodeId: 'node_img',
      idempotencyKey: 'idem-after-stop', payloadHash: 'hash-after-stop',
    });
    await Promise.resolve();
    const job = env.sql.prepare('SELECT status FROM generation_jobs WHERE id = ?').get('job-after-stop') as JobRow;
    assert.equal(job.status, 'pending');
  } finally {
    env.cleanup();
  }
});

test('stopping waits for active provider before releasing its lease', async () => {
  const env = setupTestEnv();
  let worker: WorkerHandle | undefined;
  const release = Promise.withResolvers<void>();
  try {
    seedBaseline(env.sql);
    const entered = Promise.withResolvers<void>();
    const image = await createSamplePng();
    let calls = 0;
    worker = startWorker({
      db: env.sql,
      pollIntervalMs: 10,
      adapter: { async generateImage() { calls++; entered.resolve(); await release.promise; return [makeMockGeneratedImage(image)]; } },
      mediaRoot: env.mediaRoot,
    });
    enqueueGenerationJob(env.sql, {
      id: 'job-stop-active', projectId: 'p1', taskId: 't1', runId: 'r1', nodeId: 'node_img',
      idempotencyKey: 'idem-stop-active', payloadHash: 'hash-stop-active',
    });
    await entered.promise;
    let stopped = false;
    const stopping = worker.stop().then(() => { stopped = true; });
    await Promise.resolve();
    assert.equal(stopped, false);
    assert.equal(claimNextJob(env.sql, 'other-worker'), null);
    release.resolve();
    await stopping;
    assert.equal(calls, 1);
    const job = env.sql.prepare('SELECT status FROM generation_jobs WHERE id = ?').get('job-stop-active') as JobRow;
    assert.equal(job.status, 'completed');
  } finally {
    release.resolve();
    await worker?.stop();
    env.cleanup();
  }
});

test('startWorker and stopWorker lifecycle loop', async () => {
  const env = setupTestEnv();
  try {
    seedBaseline(env.sql);

    const samplePng = await createSamplePng();
    let generateCalled = false;
    const { promise: completedPromise, resolve: resolveCompleted } = Promise.withResolvers<void>();

    const mockAdapter: NineRouterAdapter = {
      async generateImage() {
        generateCalled = true;
        return [makeMockGeneratedImage(samplePng)];
      },
    };

    const worker = startWorker({
      db: env.sql,
      workerId: 'loop-worker-1',
      pollIntervalMs: 20,
      adapter: mockAdapter,
      mediaRoot: env.mediaRoot,
      onJobCompleted: () => {
        resolveCompleted();
      },
    });

    enqueueGenerationJob(env.sql, {
      id: 'job-loop',
      projectId: 'p1',
      taskId: 't1',
      runId: 'r1',
      nodeId: 'node_img',
      idempotencyKey: 'idem-loop',
      payloadHash: 'hash-loop',
    });

    await completedPromise;

    const completedJob = env.sql.prepare('SELECT status FROM generation_jobs WHERE id = ?').get('job-loop') as JobRow;
    assert.equal(completedJob?.status, 'completed');
    assert.equal(generateCalled, true);

    await stopWorker(worker);
  } finally {
    env.cleanup();
  }
});
