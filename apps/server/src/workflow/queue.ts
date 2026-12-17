import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { DatabaseHandle } from '../db/client.js';
import type { AssistantEvent, JobStatus } from '@archiver/contracts';

export type DatabaseTarget = Database.Database | DatabaseHandle;

export function getSql(target: DatabaseTarget): Database.Database {
  return 'sqlite' in target ? target.sqlite : target;
}

export interface EnqueueJobParams {
  id?: string;
  projectId: string;
  taskId: string;
  runId: string;
  nodeId: string;
  kind?: string;
  idempotencyKey: string;
  payloadHash: string;
  payload?: Record<string, unknown>;
  requestedModel?: string;
  nextAttemptAt?: string;
}

export interface GenerationJobRecord {
  id: string;
  projectId: string;
  taskId: string;
  runId: string;
  nodeId: string;
  kind: string;
  status: JobStatus;
  idempotencyKey: string;
  payloadHash: string;
  payload: Record<string, unknown>;
  providerState: string;
  providerRequestId: string | null;
  requestedModel: string;
  returnedModel: string | null;
  attempt: number;
  nextAttemptAt: string;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  heartbeatAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

interface RawJobRow {
  id: string;
  project_id: string;
  task_id: string;
  run_id: string;
  node_id: string;
  kind: string;
  status: string;
  idempotency_key: string;
  payload_hash: string;
  payload: string;
  provider_state: string;
  provider_request_id: string | null;
  requested_model: string;
  returned_model: string | null;
  attempt: number;
  next_attempt_at: string;
  lease_owner: string | null;
  lease_expires_at: string | null;
  heartbeat_at: string | null;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

function parseJobRow(row: RawJobRow): GenerationJobRecord {
  let parsedPayload: Record<string, unknown> = {};
  try {
    parsedPayload = JSON.parse(row.payload) as Record<string, unknown>;
  } catch {
    parsedPayload = {};
  }
  return {
    id: row.id,
    projectId: row.project_id,
    taskId: row.task_id,
    runId: row.run_id,
    nodeId: row.node_id,
    kind: row.kind,
    status: row.status as JobStatus,
    idempotencyKey: row.idempotency_key,
    payloadHash: row.payload_hash,
    payload: parsedPayload,
    providerState: row.provider_state,
    providerRequestId: row.provider_request_id,
    requestedModel: row.requested_model,
    returnedModel: row.returned_model,
    attempt: row.attempt,
    nextAttemptAt: row.next_attempt_at,
    leaseOwner: row.lease_owner,
    leaseExpiresAt: row.lease_expires_at,
    heartbeatAt: row.heartbeat_at,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export function recordAssistantEvent(
  sql: Database.Database,
  taskId: string,
  projectId: string,
  event: AssistantEvent,
  actorId?: string | null,
  nowIso = new Date().toISOString(),
): void {
  const nextSeqRow = sql
    .prepare('SELECT COALESCE(MAX(sequence), 0) + 1 AS seq FROM assistant_events WHERE task_id = ?')
    .get(taskId) as { seq: number };

  sql.prepare(`
    INSERT INTO assistant_events (id, project_id, task_id, sequence, kind, actor_id, payload, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    projectId,
    taskId,
    nextSeqRow.seq,
    event.kind,
    actorId ?? null,
    JSON.stringify(event),
    nowIso,
  );
}

const queueListeners = new WeakMap<Database.Database, Set<() => void>>();

export function subscribeToGenerationJobs(target: DatabaseTarget, listener: () => void): () => void {
  const sql = getSql(target);
  let listeners = queueListeners.get(sql);
  if (!listeners) {
    listeners = new Set();
    queueListeners.set(sql, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) queueListeners.delete(sql);
  };
}

export function enqueueGenerationJob(
  target: DatabaseTarget,
  params: EnqueueJobParams,
  now = new Date(),
): GenerationJobRecord {
  const sql = getSql(target);
  const nowIso = now.toISOString();

  return sql.transaction(() => {
    const task = sql
      .prepare('SELECT status, stop_requested FROM assistant_tasks WHERE id = ?')
      .get(params.taskId) as { status: string; stop_requested: number } | undefined;

    if (task && (task.stop_requested === 1 || task.status === 'stopped')) {
      throw new Error(`Cannot enqueue job for stopped task: ${params.taskId}`);
    }

    const existing = sql
      .prepare('SELECT * FROM generation_jobs WHERE idempotency_key = ?')
      .get(params.idempotencyKey) as RawJobRow | undefined;

    if (existing) {
      return parseJobRow(existing);
    }

    const jobId = params.id ?? randomUUID();
    const kind = params.kind ?? 'image';
    const payloadJson = JSON.stringify(params.payload ?? {});
    const requestedModel = params.requestedModel ?? 'ag/gemini-3.1-flash-image';
    const nextAttemptAt = params.nextAttemptAt ?? nowIso;

    sql.prepare(`
      INSERT INTO generation_jobs (
        id, project_id, task_id, run_id, node_id, kind, status,
        idempotency_key, payload_hash, payload, provider_state,
        requested_model, attempt, next_attempt_at, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, 'not_sent', ?, 0, ?, ?, ?)
    `).run(
      jobId,
      params.projectId,
      params.taskId,
      params.runId,
      params.nodeId,
      kind,
      params.idempotencyKey,
      params.payloadHash,
      payloadJson,
      requestedModel,
      nextAttemptAt,
      nowIso,
      nowIso,
    );

    const inserted = sql
      .prepare('SELECT * FROM generation_jobs WHERE id = ?')
      .get(jobId) as RawJobRow;

    // Defer notification until any enclosing synchronous transaction has finished.
    queueMicrotask(() => queueListeners.get(sql)?.forEach((listener) => listener()));
    return parseJobRow(inserted);
  })();
}

export function claimNextJob(
  target: DatabaseTarget,
  workerId: string,
  leaseDurationMs = 30000,
  now = new Date(),
): GenerationJobRecord | null {
  const sql = getSql(target);
  const nowIso = now.toISOString();
  const leaseExpiresIso = new Date(now.getTime() + leaseDurationMs).toISOString();

  return sql.transaction(() => {
    const eligible = sql.prepare(`
      SELECT j.*
      FROM generation_jobs j
      JOIN assistant_tasks t ON j.task_id = t.id
      WHERE j.status = 'pending'
        AND j.next_attempt_at <= ?
        AND t.stop_requested = 0
        AND t.status != 'stopped'
        AND t.status != 'blocked'
      ORDER BY j.created_at ASC
      LIMIT 1
    `).get(nowIso) as RawJobRow | undefined;

    if (!eligible) {
      return null;
    }

    const result = sql.prepare(`
      UPDATE generation_jobs
      SET status = 'claimed',
          attempt = attempt + 1,
          lease_owner = ?,
          lease_expires_at = ?,
          heartbeat_at = ?,
          updated_at = ?
      WHERE id = ? AND status = 'pending'
    `).run(workerId, leaseExpiresIso, nowIso, nowIso, eligible.id);

    if (result.changes === 0) {
      return null;
    }

    const updated = sql
      .prepare('SELECT * FROM generation_jobs WHERE id = ?')
      .get(eligible.id) as RawJobRow;

    return parseJobRow(updated);
  })();
}

export function heartbeatJob(
  target: DatabaseTarget,
  jobId: string,
  workerId: string,
  leaseDurationMs = 30000,
  now = new Date(),
): boolean {
  const sql = getSql(target);
  const nowIso = now.toISOString();
  const leaseExpiresIso = new Date(now.getTime() + leaseDurationMs).toISOString();

  const result = sql.prepare(`
    UPDATE generation_jobs
    SET heartbeat_at = ?,
        lease_expires_at = ?,
        updated_at = ?
    WHERE id = ? AND lease_owner = ? AND status = 'claimed'
  `).run(nowIso, leaseExpiresIso, nowIso, jobId, workerId);

  return result.changes > 0;
}

export function requestTaskStop(
  target: DatabaseTarget,
  taskId: string,
  actorId: string,
  reason?: string,
  now = new Date(),
): { ok: boolean; taskId: string } {
  const sql = getSql(target);
  const nowIso = now.toISOString();

  return sql.transaction(() => {
    const task = sql
      .prepare('SELECT project_id FROM assistant_tasks WHERE id = ?')
      .get(taskId) as { project_id: string } | undefined;

    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }

    sql.prepare(`
      UPDATE assistant_tasks
      SET stop_requested = 1,
          stop_requested_by = ?,
          stop_requested_at = ?,
          status = 'stopped',
          updated_at = ?
      WHERE id = ?
    `).run(actorId, nowIso, nowIso, taskId);

    recordAssistantEvent(
      sql,
      taskId,
      task.project_id,
      {
        kind: 'stop_requested',
        by: actorId,
      },
      actorId,
      nowIso,
    );

    sql.prepare(`
      UPDATE generation_jobs
      SET status = 'cancelled',
          updated_at = ?
      WHERE task_id = ? AND status = 'pending'
    `).run(nowIso, taskId);

    sql.prepare(`
      UPDATE workflow_runs
      SET status = 'stopped',
          updated_at = ?
      WHERE task_id = ? AND status IN ('queued', 'running')
    `).run(nowIso, taskId);

    return { ok: true, taskId };
  })();
}

export function reclaimExpiredJobs(target: DatabaseTarget, now = new Date()): number {
  const sql = getSql(target);
  const nowIso = now.toISOString();

  return sql.transaction(() => {
    const expired = sql.prepare(`
      SELECT j.id, j.task_id, t.stop_requested
      FROM generation_jobs j
      JOIN assistant_tasks t ON j.task_id = t.id
      WHERE j.status = 'claimed'
        AND j.lease_expires_at IS NOT NULL
        AND j.lease_expires_at < ?
    `).all(nowIso) as Array<{ id: string; task_id: string; stop_requested: number }>;

    let reclaimed = 0;
    for (const job of expired) {
      if (job.stop_requested === 1) {
        sql.prepare(`
          UPDATE generation_jobs
          SET status = 'cancelled',
              lease_owner = NULL,
              lease_expires_at = NULL,
              updated_at = ?
          WHERE id = ?
        `).run(nowIso, job.id);
      } else {
        sql.prepare(`
          UPDATE generation_jobs
          SET status = 'pending',
              lease_owner = NULL,
              lease_expires_at = NULL,
              next_attempt_at = ?,
              updated_at = ?
          WHERE id = ?
        `).run(nowIso, nowIso, job.id);
      }
      reclaimed++;
    }

    return reclaimed;
  })();
}
