import type { AssistantEvent, AssistantPlan, OptionCard, RunStatus, TaskStatus, WorkflowGraph, WorkflowNodeDefinition } from "@archiver/contracts";

export type Role = "lead" | "designer" | "task-giver" | "client";
export type IngestMode = "normal" | "optimize";

export interface Actor {
  id: string;
  name: string;
  role: Role;
  guest: boolean;
}

export interface Project {
  id: string;
  name: string;
  brief: string;
  status: "active" | "archived";
  role: Role;
  revision: number;
}

export interface BoardItem {
  id: string;
  assetId: string;
  name: string;
  sourceUrl: string | null;
  status: "source_only" | "fetching" | "media_ready" | "failed";
  error: string | null;
  canRetry: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  revision: number;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  colors: string[];
  tags: string[];
  uploaderName: string;
  createdAt: string;
  placedAt: string;
  order: number;
  hearts: number;
  votes: number;
  hearted: boolean;
  voted: boolean;
  pendingDelete: boolean;
  deletedAt: string | null;
  format: string | null;
  fileSize: number;
}

export interface Board {
  project: Project;
  items: BoardItem[];
  actor: Actor;
  cursor: string;
}

export type BoardResponse = Board | (Board & { baseCursor: string; removed: string[] });

export interface Checkpoint {
  id: string;
  name: string;
  createdAt: string;
}

export interface ActivityEvent {
  id: string;
  actorName: string;
  type: string;
  createdAt: string;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("X-Vault-Request", "1");
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api${path}`, { ...init, headers, credentials: "include" });
  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
      ? body.error
      : `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }
  return body as T;
}

const put = (data: unknown): RequestInit => ({ method: "PUT", body: JSON.stringify(data) });
const json = (data: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(data) });
const sinceQuery = (since?: string) => since === undefined ? "" : `?since=${encodeURIComponent(since)}`;

/** Server payload shapes of the AI Studio routes (see apps/server/src/app.ts formatTaskRow/formatRunRow/formatPreviewRow). */
export interface StudioWorkflow { id: string; projectId: string; name: string; revision: number; currentBranchId: string | null; graph: WorkflowGraph; createdBy: string; createdAt: string; updatedAt: string }
export interface StudioTask {
  id: string; projectId: string; conversationId: string; workflowId: string | null; branchId: string | null; requestedBy: string;
  status: TaskStatus; mode: string; plan: AssistantPlan | null; planRevision: number; approvedPlanRevision: number | null;
  attachedAssetIds: string[]; iteration: number; providerCallCount: number; stopRequested: boolean; error: string | null;
  createdAt: string; updatedAt: string;
}
export interface StudioRun { id: string; taskId: string | null; branchId: string | null; iteration: number; status: RunStatus; error: string | null; requestedModel: string | null; returnedModel: string | null }
export interface StudioPreview {
  id: string; taskId: string; runId: string; branchId: string | null; nodeId: string; mime: string; width: number; height: number;
  contentHash: string; inputAssetIds: string[]; selected: boolean; savedAssetId: string | null; createdAt: string;
}
export interface StudioEvent { id: string; taskId: string; seq: number; event: AssistantEvent; createdAt: string }
export interface StudioTaskDetail { task: StudioTask; plan: AssistantPlan | null; events: StudioEvent[]; runs: StudioRun[]; previews: StudioPreview[] }
export interface StudioBranch { id: string; workflowId: string; name: string; parentBranchId: string | null; baseRevision: number; createdAt: string; updatedAt: string }
export interface StudioAnswer { cardId: string; choiceIds: string[]; freeText?: string }

export const api = {
  me: () => request<{ actor: Actor | null; needsBootstrap: boolean }>("/me"),
  bootstrap: (data: { name: string; email: string; password: string }) => request<{ actor: Actor }>("/auth/bootstrap", json(data)),
  login: (data: { email: string; password: string }) => request<{ actor: Actor }>("/auth/login", json(data)),
  logout: () => request<{ ok: true }>("/auth/logout", json({})),
  acceptInvite: (data: { token: string; name: string; password: string }) => request<{ actor: Actor }>("/invites/accept", json(data)),
  joinShare: (data: { token: string; name: string }) => request<{ actor: Actor; projectId: string }>("/share/join", json(data)),
  projects: () => request<{ projects: Project[] }>("/projects"),
  createProject: (name: string) => request<{ project: Project }>("/projects", json({ name })),
  board: (id: string, since?: string) => request<BoardResponse>(`/projects/${encodeURIComponent(id)}/board${sinceQuery(since)}`),
  command: (projectId: string, type: string, payload: object, expectedRevision?: number, since?: string) => request<{ board?: BoardResponse; project?: Project }>(`/projects/${encodeURIComponent(projectId)}/commands${sinceQuery(since)}`, json({ commandId: crypto.randomUUID(), type, payload, ...(expectedRevision === undefined ? {} : { expectedRevision }) })),
  upload: (projectId: string, file: File, mode: IngestMode, x: number, y: number, commandId?: string, since?: string, actorId?: string) => {
    const data = new FormData();
    data.set("file", file);
    data.set("mode", mode);
    data.set("commandId", commandId || crypto.randomUUID());
    data.set("x", String(x));
    data.set("y", String(y));
    if (actorId !== undefined) data.set("actorId", actorId);
    const query = new URLSearchParams();
    if (since !== undefined) query.set("since", since);
    if (actorId !== undefined) query.set("async", "1");
    return request<{ board: BoardResponse }>(`/projects/${encodeURIComponent(projectId)}/uploads${query.size ? `?${query}` : ""}`, { method: "POST", body: data });
  },
  realtimeToken: (id: string) => request<{ token: string; url: string; documentName: string }>(`/projects/${encodeURIComponent(id)}/realtime-token`),
  originalMediaUrl: (projectId: string, assetId: string) => `/api/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(assetId)}?variant=original`,
  addUrl: (projectId: string, url: string, mode: IngestMode, x: number, y: number, since?: string) => request<{ board: BoardResponse }>(`/projects/${encodeURIComponent(projectId)}/urls${sinceQuery(since)}`, json({ url, mode, commandId: crypto.randomUUID(), x, y })),
  retryAsset: (projectId: string, assetId: string) => request<{ ok: true }>(`/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/retry`, json({})),
  activity: (id: string) => request<{ events: ActivityEvent[] }>(`/projects/${encodeURIComponent(id)}/activity`),
  checkpoints: (id: string) => request<{ checkpoints: Checkpoint[] }>(`/projects/${encodeURIComponent(id)}/checkpoints`),
  invite: (id: string, email: string, role: Role) => request<{ token: string }>(`/projects/${encodeURIComponent(id)}/invites`, json({ email, role })),
  share: (id: string) => request<{ token: string }>(`/projects/${encodeURIComponent(id)}/shares`, json({})),
  revokeShares: (id: string) => request<{ ok: true }>(`/projects/${encodeURIComponent(id)}/shares/revoke`, json({})),
  workflows: (projectId: string) => request<{ workflows: StudioWorkflow[] }>(`/projects/${encodeURIComponent(projectId)}/workflows`),
  nodeDefinitions: () => request<{ definitions: WorkflowNodeDefinition[] }>("/workflow-node-definitions"),
  saveWorkflow: (workflowId: string, baseRevision: number, graph: Pick<WorkflowGraph, "nodes" | "edges">) => request<{ workflow: StudioWorkflow }>(`/workflows/${encodeURIComponent(workflowId)}`, put({ baseRevision, graph })),
  branches: (workflowId: string) => request<{ branches: StudioBranch[]; currentBranchId: string | null }>(`/workflows/${encodeURIComponent(workflowId)}/branches`),
  createBranch: (workflowId: string, data: { name: string; baseRevision: number; sourceNodeId?: string }) => request<{ branch: StudioBranch }>(`/workflows/${encodeURIComponent(workflowId)}/branches`, json(data)),
  switchBranch: (workflowId: string, branchId: string, baseRevision: number) => request<{ workflow: StudioWorkflow }>(`/workflows/${encodeURIComponent(workflowId)}/branches/${encodeURIComponent(branchId)}/switch`, json({ baseRevision })),
  assistantTasks: (projectId: string) => request<{ tasks: StudioTask[] }>(`/projects/${encodeURIComponent(projectId)}/assistant/tasks`),
  createAssistantTask: (projectId: string, data: { conversationKind: "personal" | "group"; brief: string; attachedAssetIds: string[]; workflowId?: string }) => request<{ task: StudioTask; plan: AssistantPlan; optionCards?: OptionCard[] }>(`/projects/${encodeURIComponent(projectId)}/assistant/tasks`, json(data)),
  task: (taskId: string) => request<StudioTaskDetail>(`/assistant/tasks/${encodeURIComponent(taskId)}`),
  answerTask: (taskId: string, planRevision: number, answers: StudioAnswer[]) => request<{ task: StudioTask; plan: AssistantPlan }>(`/assistant/tasks/${encodeURIComponent(taskId)}/answers`, json({ planRevision, answers })),
  approvePlan: (taskId: string, planRevision: number) => request<{ task: StudioTask }>(`/assistant/tasks/${encodeURIComponent(taskId)}/plan/approve`, json({ planRevision })),
  stopTask: (taskId: string, reason?: string) => request<{ task: StudioTask }>(`/assistant/tasks/${encodeURIComponent(taskId)}/stop`, json(reason ? { reason } : {})),
  resumeTask: (taskId: string) => request<{ task: StudioTask }>(`/assistant/tasks/${encodeURIComponent(taskId)}/resume`, json({})),
  previews: (taskId: string) => request<{ previews: StudioPreview[] }>(`/assistant/tasks/${encodeURIComponent(taskId)}/previews`),
  savePreview: (projectId: string, previewId: string, placeOnBoard = true) => request<{ assetId: string; boardItemId: string | null }>(`/projects/${encodeURIComponent(projectId)}/previews/${encodeURIComponent(previewId)}/save`, json({ placeOnBoard })),
};
