import { ApiError, type Board, type BoardItem, type BoardResponse } from "./api";

const compareItems = (a: BoardItem, b: BoardItem) =>
  a.zIndex - b.zIndex || (a.placedAt < b.placedAt ? -1 : a.placedAt > b.placedAt ? 1 : 0) || a.order - b.order;

export function mergeBoard(current: Board, response: BoardResponse, requestCursor: string): Board | null {
  if (response.project.id !== current.project.id) return null;
  if (current.cursor !== requestCursor) return response.cursor === current.cursor ? current : null;
  if (!("baseCursor" in response)) return response;
  if (response.baseCursor !== current.cursor) return null;
  if (!response.items.length && !response.removed.length) {
    return { project: response.project, actor: response.actor, cursor: response.cursor, items: current.items };
  }
  const items = new Map(current.items.map(item => [item.id, item]));
  for (const id of response.removed) items.delete(id);
  for (const item of response.items) items.set(item.id, item);
  return { project: response.project, actor: response.actor, cursor: response.cursor, items: [...items.values()].sort(compareItems) };
}

export class BoardSynchronizer {
  private board: Board | null = null;
  private actorId: string | undefined;
  private projectId: string | undefined;
  private generation = 0;
  private paused = false;
  private fullRequired = false;
  private pending: "delta" | "full" | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly get: (projectId: string, since?: string) => Promise<BoardResponse>,
    private readonly publish: (board: Board) => void,
    private readonly onError: (error: unknown) => void,
  ) { }

  current() { return this.board; }
  isReady() { return !this.paused && !this.fullRequired && this.board !== null; }

  select(projectId: string): Promise<void> {
    this.generation++;
    this.projectId = projectId;
    this.board = null;
    this.paused = false;
    this.fullRequired = true;
    return this.refresh(true);
  }

  clear() {
    this.pause();
    this.projectId = undefined;
    this.actorId = undefined;
    this.board = null;
  }

  pause() {
    this.generation++;
    this.paused = true;
    this.fullRequired = true;
    this.pending = undefined;
  }

  resume(): Promise<void> {
    this.paused = false;
    return this.refresh(true);
  }

  accept(response: BoardResponse, requestCursor: string) {
    if (this.paused || !this.board || response.project.id !== this.projectId) return;
    if (response.actor.id !== this.board.actor.id) { this.pause(); this.onError(new ApiError("Board session changed; sign in again.", 401)); return; }
    if (this.fullRequired) { void this.refresh().catch(() => { }); return; }
    const next = mergeBoard(this.board, response, requestCursor);
    if (!next) { void this.refresh().catch(() => { }); return; }
    if (next !== this.board) { this.board = next; this.publish(next); }
  }

  refresh(full = false): Promise<void> {
    if (!this.projectId || this.paused) return Promise.resolve();
    if (full || this.fullRequired || !this.board) this.pending = "full";
    else if (!this.pending) this.pending = "delta";
    if (!this.running) {
      const running = this.drain();
      this.running = running;
      void running.then(
        () => { if (this.running === running) this.running = undefined; },
        () => { if (this.running === running) this.running = undefined; },
      );
    }
    return this.running;
  }

  private async drain() {
    while (this.pending && this.projectId && !this.paused) {
      const full = this.pending === "full";
      this.pending = undefined;
      const projectId = this.projectId;
      const generation = this.generation;
      const requestCursor = this.board?.cursor;
      try {
        const response = await this.get(projectId, full ? undefined : requestCursor);
        if (this.paused || generation !== this.generation || projectId !== this.projectId) continue;
        if (full && (this.pending as "delta" | "full" | undefined) === "full") continue;
        if (this.actorId && response.actor.id !== this.actorId) throw new ApiError("Board session changed; sign in again.", 401);
        if (!this.board) {
          if ("baseCursor" in response) { this.pending = "full"; continue; }
          this.board = response;
          this.actorId = response.actor.id;
          this.fullRequired = false;
          this.publish(response);
          continue;
        }
        const next = mergeBoard(this.board, response, requestCursor!);
        if (!next) {
          if (full || !this.pending) this.pending = full ? "full" : "delta";
          continue;
        }
        if (full) this.fullRequired = false;
        if (next !== this.board) { this.board = next; this.publish(next); }
      } catch (error) {
        if (!this.paused && generation === this.generation && projectId === this.projectId) {
          this.pending = undefined;
          this.onError(error);
          throw error;
        }
      }
    }
  }
}
