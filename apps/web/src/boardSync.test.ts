import { describe, expect, it, vi } from "vitest";
import type { Board, BoardItem, BoardResponse } from "./api";
import { BoardSynchronizer, mergeBoard } from "./boardSync";

const actor = { id: "u", name: "User", role: "designer" as const, guest: false };
const project = { id: "p", name: "Project", brief: "", status: "active" as const, role: "designer" as const, revision: 1 };
const item = (id: string, placedAt: string, order: number, zIndex = 0): BoardItem => ({
  id, assetId: id, name: id, sourceUrl: null, status: "media_ready", error: null, canRetry: false,
  x: 0, y: 0, width: 10, height: 10, zIndex, revision: 0, mediaUrl: null, thumbnailUrl: null,
  colors: [], tags: [], uploaderName: "User", createdAt: "1900", placedAt, order,
  hearts: 0, votes: 0, hearted: false, voted: false, pendingDelete: false, deletedAt: null, format: null, fileSize: 0,
});
const board = (cursor: string, items: BoardItem[] = []): Board => ({ project, actor, cursor, items });
const delta = (baseCursor: string, cursor: string, items: BoardItem[] = [], removed: string[] = []): BoardResponse => ({
  project, actor, baseCursor, cursor, items, removed,
});

describe("board deltas", () => {
  it("merges changes and removals in placement order, not upload order", () => {
    const current = board("a", [item("old", "2026-01-01", 1), item("removed", "2026-01-02", 2)]);
    const next = mergeBoard(current, delta("a", "b", [item("later", "2026-01-01", 3), item("first", "2025-01-01", 8)], ["removed"]), "a");
    expect(next?.items.map(value => value.id)).toEqual(["first", "old", "later"]);
    expect(next?.cursor).toBe("b");
  });

  it("rejects stale bases, including an older full fallback", () => {
    const current = board("new", [item("current", "2026", 1)]);
    expect(mergeBoard(current, delta("old", "other"), "old")).toBeNull();
    expect(mergeBoard(current, board("other"), "old")).toBeNull();
    expect(mergeBoard(current, delta("old", "new"), "old")?.items[0].id).toBe("current");
  });

  it("updates media and actor metadata even when project revision does not change", () => {
    const old = item("a", "2026", 1);
    const updated = { ...old, status: "failed" as const, error: "failed" };
    const next = mergeBoard(board("a", [old]), { ...delta("a", "b", [updated]), actor: { ...actor, name: "Renamed" } }, "a");
    expect(next?.items[0].error).toBe("failed");
    expect(next?.actor.name).toBe("Renamed");
  });
});

describe("board request coordination", () => {
  it("coalesces refreshes and catches up after an out-of-order mutation", async () => {
    const pending = Promise.withResolvers<BoardResponse>();
    const get = vi.fn<(id: string, since?: string) => Promise<BoardResponse>>()
      .mockResolvedValueOnce(board("a", [item("base", "2026", 1)]))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(delta("b", "c", [item("catchup", "2026", 2)]));
    const seen: Board[] = [];
    const sync = new BoardSynchronizer(get, value => seen.push(value), () => { });
    await sync.select("p");
    const first = sync.refresh();
    const second = sync.refresh();
    const third = sync.refresh();
    sync.accept(delta("a", "b", [item("mutation", "2026", 3)]), "a");
    pending.resolve(delta("a", "old"));
    await Promise.all([first, second, third]);
    expect(get.mock.calls).toEqual([["p", undefined], ["p", "a"], ["p", "b"]]);
    expect(seen.at(-1)?.cursor).toBe("c");
    expect(seen.at(-1)?.items.map(value => value.id)).toEqual(["base", "catchup", "mutation"]);
  });

  it("discards a stale full refresh and retries a full snapshot", async () => {
    const pending = Promise.withResolvers<BoardResponse>();
    const get = vi.fn<(id: string, since?: string) => Promise<BoardResponse>>()
      .mockResolvedValueOnce(board("a"))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(board("c", [item("final", "2026", 1)]));
    const seen: Board[] = [];
    const sync = new BoardSynchronizer(get, value => seen.push(value), () => { });
    await sync.select("p");
    const reconnect = sync.refresh(true);
    sync.accept(delta("a", "b", [item("new", "2026", 1)]), "a");
    pending.resolve(board("stale"));
    await reconnect;
    expect(get.mock.calls).toEqual([["p", undefined], ["p", undefined], ["p", undefined]]);
    expect(seen.map(value => value.cursor)).toEqual(["a", "b", "c"]);
  });

  it("does not accept in-flight mutation responses until reconnect completes a full reload", async () => {
    const pending = Promise.withResolvers<BoardResponse>();
    const get = vi.fn<(id: string, since?: string) => Promise<BoardResponse>>()
      .mockResolvedValueOnce(board("a"))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(board("c", [item("confirmed", "2026", 1)]));
    const seen: Board[] = [];
    const sync = new BoardSynchronizer(get, value => seen.push(value), () => { });
    await sync.select("p");
    sync.pause();
    const resumed = sync.resume();
    sync.accept(delta("a", "b", [item("mutation", "2026", 1)]), "a");
    pending.resolve(board("old"));
    await resumed;
    expect(get.mock.calls).toEqual([["p", undefined], ["p", undefined], ["p", undefined]]);
    expect(seen.map(value => value.cursor)).toEqual(["a", "c"]);
    expect(seen.at(-1)?.items[0].id).toBe("confirmed");
  });

  it("never installs an old project's response after selecting another project", async () => {
    const pending = Promise.withResolvers<BoardResponse>();
    const other = { ...board("other"), project: { ...project, id: "other" } };
    const get = vi.fn<(id: string, since?: string) => Promise<BoardResponse>>()
      .mockReturnValueOnce(pending.promise).mockResolvedValueOnce(other);
    const seen: Board[] = [];
    const sync = new BoardSynchronizer(get, value => seen.push(value), () => { });
    const previous = sync.select("p");
    const next = sync.select("other");
    pending.resolve(board("stale"));
    await Promise.all([previous, next]);
    expect(seen.map(value => value.project.id)).toEqual(["other"]);
  });
});
