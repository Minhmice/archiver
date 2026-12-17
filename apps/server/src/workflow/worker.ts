import { randomUUID, createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  claimNextJob,
  getSql,
  heartbeatJob,
  reclaimExpiredJobs,
  recordAssistantEvent,
  subscribeToGenerationJobs,
  type DatabaseTarget,
  type GenerationJobRecord,
} from './queue.js';
import { topologicalOrder, resolveExecutionInputs } from './graph.js';
import {
  ProviderError,
  IMAGE_MODEL,
  type ImageGenerationRequest,
  type GeneratedImage,
  type ChatRequest,
  type ChatResult,
} from '../ai/ninerouter.js';
import {
  AssetAuthorizationError,
  prepareAttachedImage,
  type PreparedImage,
} from '../ai/image-input.js';
import { putMedia } from '../media/cas.js';
import type { WorkflowGraph, NodeId, WorkflowNode, PreviewId } from '@archiver/contracts';

export interface Clock {
  now: () => Date;
}

export interface NineRouterAdapter {
  generateImage: (request: ImageGenerationRequest) => Promise<GeneratedImage[]>;
  chat?: (request: ChatRequest) => Promise<ChatResult>;
  requestedImageModel?: string;
  requestedChatModel?: string;
}

export interface WorkerOptions {
  db: DatabaseTarget;
  workerId?: string;
  pollIntervalMs?: number;
  leaseDurationMs?: number;
  reclaimIntervalMs?: number;
  adapter?: NineRouterAdapter;
  clock?: Clock;
  mediaRoot?: string;
  onJobCompleted?: (job: GenerationJobRecord) => void;
  onJobFailed?: (job: GenerationJobRecord, error: unknown) => void;
}

export interface WorkerHandle {
  workerId: string;
  stop: () => Promise<void>;
}

interface RawRunRow {
  id: string;
  project_id: string;
  task_id: string | null;
  workflow_id: string;
  branch_id: string | null;
  iteration: number;
  status: string;
  graph_snapshot: string;
  prompt_snapshot: string;
  provider_requests: string;
  created_by: string;
}

interface TaskStatusRow {
  id: string;
  project_id: string;
  status: string;
  stop_requested: number;
  iteration: number;
  provider_call_count: number;
}

async function* bufferToAsyncIterable(buffer: Uint8Array): AsyncIterable<Uint8Array> {
  yield buffer;
}

export async function runWorkerOnce(options: WorkerOptions): Promise<boolean> {
  const sql = getSql(options.db);
  const workerId = options.workerId ?? `worker-${randomUUID().slice(0, 8)}`;
  const clock = options.clock ?? { now: () => new Date() };
  const leaseDurationMs = options.leaseDurationMs ?? 30000;
  const mediaRoot = options.mediaRoot ?? 'data/media';

  const job = claimNextJob(sql, workerId, leaseDurationMs, clock.now());
  if (!job) {
    return false;
  }

  const nowIso = clock.now().toISOString();

  // Check if task was stopped before or right after claiming
  const taskRow = sql
    .prepare('SELECT id, project_id, status, stop_requested, iteration, provider_call_count FROM assistant_tasks WHERE id = ?')
    .get(job.taskId) as TaskStatusRow | undefined;

  if (!taskRow || taskRow.stop_requested === 1 || taskRow.status === 'stopped') {
    sql.prepare(`
      UPDATE generation_jobs
      SET status = 'cancelled',
          lease_owner = NULL,
          lease_expires_at = NULL,
          updated_at = ?
      WHERE id = ?
    `).run(nowIso, job.id);
    return true;
  }

  // Load run and graph snapshot
  const runRow = sql
    .prepare('SELECT * FROM workflow_runs WHERE id = ?')
    .get(job.runId) as RawRunRow | undefined;

  if (!runRow) {
    sql.prepare(`
      UPDATE generation_jobs
      SET status = 'failed',
          error_message = 'Workflow run not found',
          updated_at = ?
      WHERE id = ?
    `).run(nowIso, job.id);
    return true;
  }

  let graph: WorkflowGraph;
  try {
    graph = JSON.parse(runRow.graph_snapshot) as WorkflowGraph;
  } catch {
    sql.prepare(`
      UPDATE generation_jobs
      SET status = 'failed',
          error_message = 'Invalid graph snapshot JSON',
          updated_at = ?
      WHERE id = ?
    `).run(nowIso, job.id);
    return true;
  }

  // Update run and task to running
  sql.prepare(`
    UPDATE workflow_runs
    SET status = 'running',
        started_at = COALESCE(started_at, ?),
        updated_at = ?
    WHERE id = ?
  `).run(nowIso, nowIso, runRow.id);

  if (taskRow.status === 'queued' || taskRow.status === 'awaiting_approval') {
    sql.prepare(`
      UPDATE assistant_tasks
      SET status = 'running',
          started_at = COALESCE(started_at, ?),
          updated_at = ?
      WHERE id = ?
    `).run(nowIso, nowIso, taskRow.id);

    recordAssistantEvent(
      sql,
      taskRow.id,
      taskRow.project_id,
      {
        kind: 'status_changed',
        from: taskRow.status as 'queued' | 'awaiting_approval',
        to: 'running',
      },
      null,
      nowIso,
    );
  }

  const adapter: NineRouterAdapter = options.adapter ?? {
    async generateImage() {
      throw new ProviderError({
        kind: 'config',
        message: 'No NineRouterAdapter provided to worker',
        retryable: false,
      });
    },
  };

  // Heartbeat timer during processing
  const heartbeatTimer = setInterval(() => {
    heartbeatJob(sql, job.id, workerId, leaseDurationMs, clock.now());
  }, Math.max(1000, Math.floor(leaseDurationMs / 3)));

  try {
    const order = topologicalOrder(graph);
    const nodeOutputs = new Map<NodeId, Record<string, unknown>>();
    const nodeMap = new Map<NodeId, WorkflowNode>();
    for (const node of graph.nodes) {
      nodeMap.set(node.id, node);
    }

    let returnedModel = job.requestedModel;

    for (const nodeId of order) {
      const node = nodeMap.get(nodeId);
      if (!node) continue;

      // STOP FLAG CHECK before every node and provider call
      const freshTask = sql
        .prepare('SELECT stop_requested, status FROM assistant_tasks WHERE id = ?')
        .get(job.taskId) as { stop_requested: number; status: string } | undefined;

      if (freshTask && (freshTask.stop_requested === 1 || freshTask.status === 'stopped')) {
        sql.prepare(`
          UPDATE generation_jobs
          SET status = 'cancelled',
              lease_owner = NULL,
              lease_expires_at = NULL,
              updated_at = ?
          WHERE id = ?
        `).run(clock.now().toISOString(), job.id);

        sql.prepare(`
          UPDATE workflow_runs
          SET status = 'stopped',
              updated_at = ?
          WHERE id = ?
        `).run(clock.now().toISOString(), runRow.id);

        return true;
      }

      const inputs = resolveExecutionInputs(graph, nodeId, nodeOutputs);

      if (node.type === 'PromptText') {
        const text = String(inputs.text ?? '');
        nodeOutputs.set(nodeId, { text });
      } else if (node.type === 'OptionValue') {
        const option = inputs.option ?? inputs.value ?? null;
        const text = String(inputs.text ?? option ?? '');
        nodeOutputs.set(nodeId, { option, text });
      } else if (node.type === 'PromptCompose') {
        const base = String(inputs.text ?? '');
        const opt = inputs.option ? String(inputs.option) : '';
        const combined = opt ? `${base} ${opt}`.trim() : base;
        nodeOutputs.set(nodeId, { prompt: combined, text: combined });
      } else if (node.type === 'ReferenceImage') {
        const assetId = String(inputs.assetId ?? node.widgetValues.assetId ?? '');
        if (!assetId) {
          throw new AssetAuthorizationError(job.taskId, 'missing', 'ReferenceImage node missing assetId');
        }

        // Verify asset is attached to this task or is a same-task preview/output
        const attached = sql.prepare(`
          SELECT 1 FROM assistant_task_assets WHERE task_id = ? AND asset_id = ?
        `).get(job.taskId, assetId);

        const previewOwned = sql.prepare(`
          SELECT 1 FROM preview_outputs WHERE task_id = ? AND (id = ? OR saved_asset_id = ?)
        `).get(job.taskId, assetId, assetId);

        if (!attached && !previewOwned) {
          throw new AssetAuthorizationError(job.taskId, assetId, `Asset ${assetId} is not attached to task ${job.taskId}`);
        }

        const prepared = await prepareAttachedImage(sql, mediaRoot, job.taskId, assetId);
        nodeOutputs.set(nodeId, { image: prepared });
      } else if (node.type === 'NineRouterImage') {
        const prompt = String(inputs.prompt ?? '');
        const refImage = inputs.reference as PreparedImage | undefined;

        // Check stop flag immediately before provider call
        const checkBeforeCall = sql
          .prepare('SELECT stop_requested FROM assistant_tasks WHERE id = ?')
          .get(job.taskId) as { stop_requested: number } | undefined;

        if (checkBeforeCall?.stop_requested === 1) {
          sql.prepare(`
            UPDATE generation_jobs
            SET status = 'cancelled',
                lease_owner = NULL,
                lease_expires_at = NULL,
                updated_at = ?
            WHERE id = ?
          `).run(clock.now().toISOString(), job.id);
          return true;
        }

        sql.prepare(`
          UPDATE assistant_tasks
          SET provider_call_count = provider_call_count + 1,
              updated_at = ?
          WHERE id = ?
        `).run(clock.now().toISOString(), job.taskId);

        const generatedImages = await adapter.generateImage({
          prompt,
          references: refImage ? [refImage] : undefined,
        });

        const firstImage = generatedImages[0];
        if (firstImage?.returnedModel) {
          returnedModel = firstImage.returnedModel;
        }

        nodeOutputs.set(nodeId, { image: firstImage });
      } else if (node.type === 'ImageReview') {
        const checkBeforeReview = sql
          .prepare('SELECT stop_requested FROM assistant_tasks WHERE id = ?')
          .get(job.taskId) as { stop_requested: number } | undefined;

        if (checkBeforeReview?.stop_requested === 1) {
          sql.prepare(`
            UPDATE generation_jobs
            SET status = 'cancelled',
                updated_at = ?
            WHERE id = ?
          `).run(clock.now().toISOString(), job.id);
          return true;
        }

        let reviewResult = {
          observations: ['Image preview generated'],
          inferences: [],
          recommendations: [],
          evidenceAssetIds: [],
        };

        if (adapter.chat) {
          const chatRes = await adapter.chat({
            messages: [{ role: 'user', content: 'Review this generated image' }],
          });
          reviewResult = {
            observations: [chatRes.content ?? 'Review completed'],
            inferences: [],
            recommendations: [],
            evidenceAssetIds: [],
          };
        }

        nodeOutputs.set(nodeId, { review: reviewResult });
      } else if (node.type === 'Branch') {
        // STOP FLAG CHECK before creating follow-up branch
        const checkBeforeBranch = sql
          .prepare('SELECT stop_requested FROM assistant_tasks WHERE id = ?')
          .get(job.taskId) as { stop_requested: number } | undefined;

        if (checkBeforeBranch?.stop_requested === 1) {
          return true;
        }

        const branchName = String(node.widgetValues.name ?? `branch-${randomUUID().slice(0, 6)}`);
        const branchId = `b-${randomUUID().slice(0, 8)}`;
        sql.prepare(`
          INSERT INTO workflow_branches (
            id, workflow_id, project_id, name, parent_branch_id,
            source_run_id, graph, created_by, created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          branchId,
          runRow.workflow_id,
          runRow.project_id,
          branchName,
          runRow.branch_id,
          runRow.id,
          runRow.graph_snapshot,
          runRow.created_by,
          clock.now().toISOString(),
          clock.now().toISOString(),
        );

        nodeOutputs.set(nodeId, { branch: branchId });
      } else if (node.type === 'Preview') {
        const image = inputs.image as
          | { bytes?: Uint8Array; mime?: string; mimeType?: string; width?: number; height?: number; returnedModel?: string }
          | undefined;

        if (image?.bytes) {
          const mediaRecord = await putMedia(bufferToAsyncIterable(image.bytes), 'normal', mediaRoot);

          sql.prepare(`
            INSERT OR IGNORE INTO media_objects (hash, path, byte_size, created_at)
            VALUES (?, ?, ?, ?)
          `).run(mediaRecord.hash, mediaRecord.path, mediaRecord.byteSize, clock.now().toISOString());

          const previewId = `prev-${randomUUID()}`;
          const previewKey = `${job.idempotencyKey}-${nodeId}`;
          const mimeType = image.mimeType ?? image.mime ?? 'image/webp';
          const previewWidth = image.width ?? 512;
          const previewHeight = image.height ?? 512;

          sql.prepare(`
            INSERT INTO preview_outputs (
              id, project_id, task_id, run_id, job_id, workflow_id, branch_id, node_id,
              media_hash, path, mime_type, byte_size, width, height, idempotency_key,
              visibility, selected, model, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'project', 0, ?, ?)
          `).run(
            previewId,
            job.projectId,
            job.taskId,
            job.runId,
            job.id,
            runRow.workflow_id,
            runRow.branch_id,
            nodeId,
            mediaRecord.hash,
            mediaRecord.path,
            mimeType,
            mediaRecord.byteSize,
            previewWidth,
            previewHeight,
            previewKey,
            image.returnedModel ?? returnedModel,
            clock.now().toISOString(),
          );

          recordAssistantEvent(
            sql,
            job.taskId,
            job.projectId,
            {
              kind: 'preview_created',
              previewId: previewId as PreviewId,
            },
            null,
            clock.now().toISOString(),
          );
        }
      } else if (node.type === 'SaveToMoodboard') {
        // Save to Moodboard remains explicit human action; skip during automated workflow
      }
    }

    const completionTime = clock.now().toISOString();

    sql.prepare(`
      UPDATE generation_jobs
      SET status = 'completed',
          provider_state = 'succeeded',
          returned_model = ?,
          lease_owner = NULL,
          lease_expires_at = NULL,
          completed_at = ?,
          updated_at = ?
      WHERE id = ?
    `).run(returnedModel, completionTime, completionTime, job.id);

    sql.prepare(`
      UPDATE workflow_runs
      SET status = 'completed',
          returned_model = ?,
          finished_at = ?,
          updated_at = ?
      WHERE id = ?
    `).run(returnedModel, completionTime, completionTime, runRow.id);

    sql.prepare(`
      UPDATE assistant_tasks
      SET iteration = iteration + 1,
          status = 'reviewing',
          updated_at = ?
      WHERE id = ?
    `).run(completionTime, job.taskId);

    options.onJobCompleted?.({
      ...job,
      status: 'completed',
      completedAt: completionTime,
      returnedModel,
    });

    return true;
  } catch (error) {
    const errorTime = clock.now().toISOString();

    if (error instanceof ProviderError) {
      if (error.unknownOutcome) {
        sql.prepare(`
          UPDATE generation_jobs
          SET status = 'unknown_outcome',
              provider_state = 'unknown_outcome',
              error_code = ?,
              error_message = ?,
              lease_owner = NULL,
              lease_expires_at = NULL,
              updated_at = ?
          WHERE id = ?
        `).run(error.kind, error.message, errorTime, job.id);

        sql.prepare(`
          UPDATE workflow_runs
          SET status = 'unknown_outcome',
              error = ?,
              finished_at = ?,
              updated_at = ?
          WHERE id = ?
        `).run(error.message, errorTime, errorTime, runRow.id);

        sql.prepare(`
          UPDATE assistant_tasks
          SET status = 'blocked',
              error = ?,
              updated_at = ?
          WHERE id = ?
        `).run(error.message, errorTime, job.taskId);

        recordAssistantEvent(
          sql,
          job.taskId,
          job.projectId,
          {
            kind: 'error',
            error: error.toErrorInfo(),
          },
          null,
          errorTime,
        );
      } else if (
        error.kind === 'auth' ||
        error.kind === 'invalid_model' ||
        error.kind === 'permission' ||
        error.kind === 'config'
      ) {
        sql.prepare(`
          UPDATE generation_jobs
          SET status = 'failed',
              error_code = ?,
              error_message = ?,
              lease_owner = NULL,
              lease_expires_at = NULL,
              updated_at = ?
          WHERE id = ?
        `).run(error.kind, error.message, errorTime, job.id);

        sql.prepare(`
          UPDATE workflow_runs
          SET status = 'failed',
              error = ?,
              finished_at = ?,
              updated_at = ?
          WHERE id = ?
        `).run(error.message, errorTime, errorTime, runRow.id);

        sql.prepare(`
          UPDATE assistant_tasks
          SET status = 'blocked',
              error = ?,
              updated_at = ?
          WHERE id = ?
        `).run(error.message, errorTime, job.taskId);

        recordAssistantEvent(
          sql,
          job.taskId,
          job.projectId,
          {
            kind: 'error',
            error: error.toErrorInfo(),
          },
          null,
          errorTime,
        );
      } else {
        sql.prepare(`
          UPDATE generation_jobs
          SET status = 'failed',
              error_code = ?,
              error_message = ?,
              lease_owner = NULL,
              lease_expires_at = NULL,
              updated_at = ?
          WHERE id = ?
        `).run(error.kind, error.message, errorTime, job.id);

        sql.prepare(`
          UPDATE workflow_runs
          SET status = 'failed',
              error = ?,
              finished_at = ?,
              updated_at = ?
          WHERE id = ?
        `).run(error.message, errorTime, errorTime, runRow.id);

        sql.prepare(`
          UPDATE assistant_tasks
          SET status = 'failed',
              error = ?,
              updated_at = ?
          WHERE id = ?
        `).run(error.message, errorTime, job.taskId);

        recordAssistantEvent(
          sql,
          job.taskId,
          job.projectId,
          {
            kind: 'error',
            error: error.toErrorInfo(),
          },
          null,
          errorTime,
        );
      }
    } else if (error instanceof AssetAuthorizationError) {
      sql.prepare(`
        UPDATE generation_jobs
        SET status = 'failed',
            error_code = 'permission',
            error_message = ?,
            lease_owner = NULL,
            lease_expires_at = NULL,
            updated_at = ?
        WHERE id = ?
      `).run(error.message, errorTime, job.id);

      sql.prepare(`
        UPDATE workflow_runs
        SET status = 'failed',
            error = ?,
            finished_at = ?,
            updated_at = ?
        WHERE id = ?
      `).run(error.message, errorTime, errorTime, runRow.id);

      sql.prepare(`
        UPDATE assistant_tasks
        SET status = 'blocked',
            error = ?,
            updated_at = ?
        WHERE id = ?
      `).run(error.message, errorTime, job.taskId);

      recordAssistantEvent(
        sql,
        job.taskId,
        job.projectId,
        {
          kind: 'error',
          error: {
            kind: 'permission',
            message: error.message,
            retryable: false,
          },
        },
        null,
        errorTime,
      );
    } else {
      const message = error instanceof Error ? error.message : String(error);
      sql.prepare(`
        UPDATE generation_jobs
        SET status = 'failed',
            error_message = ?,
            lease_owner = NULL,
            lease_expires_at = NULL,
            updated_at = ?
        WHERE id = ?
      `).run(message, errorTime, job.id);

      sql.prepare(`
        UPDATE workflow_runs
        SET status = 'failed',
            error = ?,
            finished_at = ?,
            updated_at = ?
        WHERE id = ?
      `).run(message, errorTime, errorTime, runRow.id);

      sql.prepare(`
        UPDATE assistant_tasks
        SET status = 'failed',
            error = ?,
            updated_at = ?
        WHERE id = ?
      `).run(message, errorTime, job.taskId);
    }

    options.onJobFailed?.(job, error);
    return true;
  } finally {
    clearInterval(heartbeatTimer);
  }
}

export function startWorker(options: WorkerOptions): WorkerHandle {
  const sql = getSql(options.db);
  const workerId = options.workerId ?? `worker-${randomUUID().slice(0, 8)}`;
  const pollIntervalMs = options.pollIntervalMs ?? 1000;
  const reclaimIntervalMs = options.reclaimIntervalMs ?? 15000;
  const clock = options.clock ?? { now: () => new Date() };

  // Startup lease expiry reclaim
  reclaimExpiredJobs(sql, clock.now());

  let stopped = false;
  let running: Promise<void> | undefined;
  let wakePending = false;
  let delay = pollIntervalMs;
  let lastReclaimTime = Date.now();
  let timer: NodeJS.Timeout | undefined;
  const maxDelay = Math.max(pollIntervalMs, Math.min(pollIntervalMs * 32, reclaimIntervalMs));

  const schedule = (ms: number) => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(tick, ms);
  };
  const wake = () => {
    if (stopped) return;
    delay = pollIntervalMs;
    if (running) wakePending = true;
    else schedule(0);
  };
  const unsubscribe = subscribeToGenerationJobs(sql, wake);

  function tick() {
    timer = undefined;
    if (stopped) return;
    running = Promise.resolve().then(async () => {
      if (stopped) return;
      let worked = false;
      try {
        if (Date.now() - lastReclaimTime >= reclaimIntervalMs) {
          lastReclaimTime = Date.now();
          reclaimExpiredJobs(sql, clock.now());
        }
        worked = await runWorkerOnce({ ...options, workerId });
      } catch {
        // Worker loop catches top-level errors and continues next tick.
      } finally {
        running = undefined;
        if (!stopped) {
          if (worked || wakePending) {
            delay = pollIntervalMs;
            wakePending = false;
            schedule(0);
          } else {
            delay = Math.min(delay * 2, maxDelay);
            schedule(delay);
          }
        }
      }
    });
  }
  schedule(pollIntervalMs);

  return {
    workerId,
    async stop() {
      stopped = true;
      unsubscribe();
      clearTimeout(timer);
      await running;
    },
  };
}

export async function stopWorker(handle: WorkerHandle): Promise<void> {
  await handle.stop();
}
