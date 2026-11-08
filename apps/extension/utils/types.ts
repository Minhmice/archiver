export type SaveMode = 'normal' | 'optimize';

export interface ExtensionConfig {
  serverUrl: string;
  token: string;
  projectId: string;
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
