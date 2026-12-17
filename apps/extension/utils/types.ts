export type SaveMode = 'normal' | 'optimize';

export interface ExtensionConfig {
  serverUrl: string;
  token: string;
  projectId: string;
  projectName: string;
  mode: SaveMode;
}

export interface ProjectSummary {
  id: string;
  name: string;
  brief: string;
  status: 'active' | 'archived';
  role: string;
  revision: number;
}

export interface QueueItem {
  id: string;
  projectId: string;
  sourceUrl: string | null;
  pageUrl: string | null;
  filename: string | null;
  mode: SaveMode;
  blob: Blob | null;
  createdAt: number;
  attempts: number;
  lastError: string | null;
}

export interface QueueSummary {
  id: string;
  sourceUrl: string | null;
  filename: string | null;
  mode: SaveMode;
  createdAt: number;
  attempts: number;
  lastError: string | null;
}

export interface SaveRequest {
  type: 'queue-save';
  sourceUrl?: string;
  pageUrl?: string;
  filename?: string;
  blob?: Blob;
}

export type SaveOutcome =
  | { ok: true; id: string; status: 'sent' | 'queued'; error: string | null; projectName: string }
  | { ok: false; error: string };

export type QueueOutcome = { ok: true; items: QueueSummary[] } | { ok: false; error: string };

export type AckOutcome = { ok: true } | { ok: false; error: string };

export type RetryOutcome = { ok: true; failed: number } | { ok: false; error: string };

export type Send = (url: string, init?: RequestInit) => Promise<Response>;

export type ExtensionMessage =
  | { type: 'queue-save'; request: SaveRequest }
  | { type: 'get-queue' }
  | { type: 'retry-queue' }
  | { type: 'remove-queue'; id: string };
