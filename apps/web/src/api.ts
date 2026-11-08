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
}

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

const json = (data: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(data) });

export const api = {
  me: () => request<{ actor: Actor | null; needsBootstrap: boolean }>("/me"),
  bootstrap: (data: { name: string; email: string; password: string }) => request<{ actor: Actor }>("/auth/bootstrap", json(data)),
  login: (data: { email: string; password: string }) => request<{ actor: Actor }>("/auth/login", json(data)),
  logout: () => request<{ ok: true }>("/auth/logout", json({})),
  acceptInvite: (data: { token: string; name: string; password: string }) => request<{ actor: Actor }>("/invites/accept", json(data)),
  joinShare: (data: { token: string; name: string }) => request<{ actor: Actor; projectId: string }>("/share/join", json(data)),
  projects: () => request<{ projects: Project[] }>("/projects"),
  createProject: (name: string) => request<{ project: Project }>("/projects", json({ name })),
  board: (id: string) => request<Board>(`/projects/${encodeURIComponent(id)}/board`),
  command: (projectId: string, type: string, payload: object, expectedRevision?: number) => request<{ board?: Board; project?: Project }>(`/projects/${encodeURIComponent(projectId)}/commands`, json({ commandId: crypto.randomUUID(), type, payload, ...(expectedRevision === undefined ? {} : { expectedRevision }) })),
  upload: (projectId: string, file: File, mode: IngestMode, x: number, y: number, commandId?: string) => {
    const data = new FormData();
    data.set("file", file);
    data.set("mode", mode);
    data.set("commandId", commandId || crypto.randomUUID());
    data.set("x", String(x));
    data.set("y", String(y));
    return request<{ board: Board }>(`/projects/${encodeURIComponent(projectId)}/uploads`, { method: "POST", body: data });
  },
  realtimeToken: (id: string) => request<{ token: string; url: string; documentName: string }>(`/projects/${encodeURIComponent(id)}/realtime-token`),
  originalMediaUrl: (projectId: string, assetId: string) => `/api/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(assetId)}?variant=original`,
  addUrl: (projectId: string, url: string, mode: IngestMode, x: number, y: number) => request<{ board: Board }>(`/projects/${encodeURIComponent(projectId)}/urls`, json({ url, mode, commandId: crypto.randomUUID(), x, y })),
  retryAsset: (projectId: string, assetId: string) => request<{ ok: true }>(`/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}/retry`, json({})),
  activity: (id: string) => request<{ events: ActivityEvent[] }>(`/projects/${encodeURIComponent(id)}/activity`),
  checkpoints: (id: string) => request<{ checkpoints: Checkpoint[] }>(`/projects/${encodeURIComponent(id)}/checkpoints`),
  invite: (id: string, email: string, role: Role) => request<{ token: string }>(`/projects/${encodeURIComponent(id)}/invites`, json({ email, role })),
  share: (id: string) => request<{ token: string }>(`/projects/${encodeURIComponent(id)}/shares`, json({})),
  revokeShares: (id: string) => request<{ ok: true }>(`/projects/${encodeURIComponent(id)}/shares/revoke`, json({})),
};
