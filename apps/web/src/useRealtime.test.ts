import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Root } from "react-dom/client";
import type { Mock, MockInstance } from "vitest";
import type { HocuspocusProviderConfiguration } from "@hocuspocus/provider";
import { parseHTML } from "linkedom";
import * as Y from "yjs";
import Database from "better-sqlite3";
import { createRealtimeServer } from "../../server/src/realtime";
import { publishChange } from "../../server/src/board";
import { digest } from "../../server/src/auth";
import type { BoardItem } from "./api";

const providers = vi.hoisted(() => [] as Array<{ config: HocuspocusProviderConfiguration & { document: Y.Doc } }>);
vi.mock("@hocuspocus/provider", () => ({
  HocuspocusProvider: class {
    config: HocuspocusProviderConfiguration & { document: Y.Doc };
    awareness = { setLocalStateField: () => undefined };
    constructor(config: HocuspocusProviderConfiguration & { document: Y.Doc }) { this.config = config; providers.push(this); }
    destroy() { }
  },
}));

const { window: dom, document: doc } = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window: dom, document: doc, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(doc, { oninput: null });
for (const name of ["HTMLElement", "HTMLIFrameElement", "Node", "Element", "Event"] as const) {
  if (name in dom) Object.assign(globalThis, { [name]: (dom as unknown as Record<string, unknown>)[name] });
}
// React DOM must initialize after the test DOM globals are installed.
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useRealtime } = await import("./useRealtime");
const { api, ApiError } = await import("./api");

const item: BoardItem = {
  id: "item", assetId: "asset", name: "Reference", sourceUrl: null,
  status: "source_only", error: null, canRetry: false, x: 0, y: 0, width: 10, height: 10,
  zIndex: 0, revision: 0, mediaUrl: null, thumbnailUrl: null, colors: [], tags: [],
  uploaderName: "User", createdAt: "2026-01-01", placedAt: "2026-01-01", order: 1, hearts: 0, votes: 0,
  hearted: false, voted: false, pendingDelete: false, deletedAt: null, format: null, fileSize: 0,
};
const signature = (status: string, error: string | null = null) => JSON.stringify([["asset", status, error]]);
let root: Root;
let container: HTMLElement;
let refresh: Mock;
let denied: Mock;
let suspend: Mock;
let ticket: MockInstance<typeof api.realtimeToken>;

function render(projectId = "p", items: readonly BoardItem[] = [item], revision: number | undefined = 7) {
  function Harness() {
    const { users } = useRealtime(projectId, { id: "u", name: "User" }, refresh, { revision, items, onDenied: denied, onSuspend: suspend });
    return createElement("output", null, users.map(user => user.name).join(","));
  }
  act(() => root.render(createElement(Harness)));
}
function sync(provider: (typeof providers)[number], revision = 7, media = signature("source_only")) {
  act(() => {
    provider.config.document.transact(() => {
      provider.config.document.getMap("board").set("revision", revision);
      provider.config.document.getMap("board").set("media", media);
    });
    provider.config.onAuthenticated!({ scope: "readonly" });
    provider.config.onSynced!({ state: true });
  });
}
function visibility(value: "hidden" | "visible") {
  Object.defineProperty(doc, "visibilityState", { value, configurable: true });
  act(() => doc.dispatchEvent(new dom.Event("visibilitychange")));
}

beforeEach(() => {
  vi.useFakeTimers();
  providers.length = 0;
  Object.defineProperty(doc, "visibilityState", { value: "visible", configurable: true });
  container = doc.createElement("div"); doc.body.appendChild(container); root = createRoot(container);
  refresh = vi.fn(); denied = vi.fn(); suspend = vi.fn();
  ticket = vi.spyOn(api, "realtimeToken").mockResolvedValue({ token: "ticket", url: "ws://example.test", documentName: "campaign:p" });
});
afterEach(() => {
  act(() => root.unmount()); container.remove(); ticket.mockRestore(); vi.useRealTimers();
});

describe("realtime board synchronization", () => {
  it("skips an identical initial snapshot but refreshes each same-revision media transition", async () => {
    render(); await act(async () => { });
    const provider = providers[0]; sync(provider);
    expect(refresh).not.toHaveBeenCalled();
    act(() => provider.config.document.getMap("board").set("media", signature("fetching")));
    expect(refresh).toHaveBeenCalledTimes(1);
    act(() => provider.config.document.getMap("board").set("media", signature("fetching")));
    expect(refresh).toHaveBeenCalledTimes(1);
    act(() => provider.config.document.getMap("board").set("media", signature("failed", "Download failed")));
    expect(refresh).toHaveBeenCalledTimes(2);
    act(() => provider.config.document.getMap("board").set("media", signature("source_only")));
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it("suspends across disconnect until fresh authorization and synchronization; revocation discards access", async () => {
    render(); await act(async () => { }); sync(providers[0]);
    const pending = Promise.withResolvers<{ token: string; url: string; documentName: string }>();
    ticket.mockReturnValueOnce(pending.promise);
    act(() => {
      providers[0].config.onClose!({ event: { code: 1006, reason: "" } as CloseEvent });
      providers[0].config.onClose!({ event: { code: 1006, reason: "" } as CloseEvent });
    });
    expect(suspend).toHaveBeenLastCalledWith(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(providers).toHaveLength(1);
    await act(async () => { pending.resolve({ token: "new", url: "ws://example.test", documentName: "campaign:p" }); });
    expect(providers).toHaveLength(2);
    expect(ticket).toHaveBeenCalledTimes(2);
    expect(suspend).toHaveBeenLastCalledWith(true);
    act(() => providers[1].config.onAwarenessChange!({ states: [{ clientId: 1, user: { id: "peer", name: "Peer", color: "#fff" } }] }));
    sync(providers[1]);
    expect(suspend).toHaveBeenLastCalledWith(false);
    expect(container.textContent).toBe("Peer");
    act(() => providers[1].config.onClose!({ event: { code: 1000, reason: "Access revoked" } as CloseEvent }));
    expect(denied).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    expect(providers).toHaveLength(2);
  });

  it("keeps the board suspended after transient revalidation failure and retries once", async () => {
    render(); await act(async () => { }); sync(providers[0]);
    ticket.mockRejectedValueOnce(new Error("offline"));
    act(() => providers[0].config.onClose!({ event: { code: 1006, reason: "" } as CloseEvent }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(suspend).toHaveBeenLastCalledWith(true);
    expect(denied).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(providers).toHaveLength(2);
    expect(ticket).toHaveBeenCalledTimes(3);
    sync(providers[1]);
    expect(suspend).toHaveBeenLastCalledWith(false);
  });

  it("batches incoming revisions and cancels the pending refresh when hidden", async () => {
    render(); await act(async () => { }); sync(providers[0]);
    const board = providers[0].config.document.getMap("board");
    act(() => { board.set("revision", 8); board.set("revision", 9); });
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    expect(refresh).toHaveBeenCalledTimes(1);
    act(() => board.set("revision", 10));
    visibility("hidden");
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("skips a realtime echo when the command response has already applied that revision", async () => {
    function Harness({ revision }: { revision: number }) {
      useRealtime("p", { id: "u", name: "User" }, refresh, { revision, items: [item], onDenied: denied, onSuspend: suspend });
      return null;
    }
    await act(async () => root.render(createElement(Harness, { revision: 7 })));
    sync(providers[0]);
    act(() => providers[0].config.document.getMap("board").set("revision", 8));
    act(() => root.render(createElement(Harness, { revision: 8 })));
    await act(async () => { await vi.advanceTimersByTimeAsync(60); });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("does not resume when sync arrives before authentication", async () => {
    render(); await act(async () => { }); sync(providers[0]);
    act(() => providers[0].config.onClose!({ event: { code: 1006, reason: "" } as CloseEvent }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    const provider = providers[1];
    act(() => {
      provider.config.document.transact(() => {
        provider.config.document.getMap("board").set("revision", 7);
        provider.config.document.getMap("board").set("media", signature("source_only"));
      });
      provider.config.onSynced!({ state: true });
    });
    expect(suspend).toHaveBeenLastCalledWith(true);
    act(() => provider.config.onAuthenticated!({ scope: "readonly" }));
    expect(suspend).toHaveBeenLastCalledWith(false);
  });

  it("refreshes an initially stale same-revision media snapshot", async () => {
    render(); await act(async () => { });
    sync(providers[0], 7, signature("fetching"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("ignores a pending access check for a previous project", async () => {
    const pending = Promise.withResolvers<{ token: string; url: string; documentName: string }>();
    ticket.mockReturnValueOnce(pending.promise);
    render("old");
    render("new"); await act(async () => { });
    expect(providers).toHaveLength(1);
    await act(async () => { pending.reject(new ApiError("revoked", 403)); });
    expect(denied).not.toHaveBeenCalled();
    expect(providers).toHaveLength(1);
  });

  it("ignores a stale permission response after hiding and denies a revoked session when visible", async () => {
    const pending = Promise.withResolvers<{ token: string; url: string; documentName: string }>();
    ticket.mockReturnValueOnce(pending.promise);
    render(); visibility("hidden");
    expect(suspend).toHaveBeenLastCalledWith(true);
    await act(async () => { pending.resolve({ token: "old", url: "ws://example.test", documentName: "campaign:p" }); });
    expect(providers).toHaveLength(0);
    ticket.mockRejectedValueOnce(new ApiError("revoked", 401));
    visibility("visible"); await act(async () => { });
    expect(denied).toHaveBeenCalledTimes(1);
    expect(providers).toHaveLength(0);
  });

  it("publishes media changes without publishing duplicate same-revision snapshots", async () => {
    const sql = new Database(":memory:");
    sql.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY, revision INTEGER NOT NULL);
      CREATE TABLE assets (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, status TEXT NOT NULL, error TEXT);
      CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL);
      CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL);
      CREATE TABLE project_members (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL);
      CREATE TABLE board_items (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, asset_id TEXT NOT NULL,
        x REAL, y REAL, width REAL, height REAL, z_index INTEGER, revision INTEGER, deleted_at TEXT);
      INSERT INTO projects VALUES ('p', 7);
      INSERT INTO assets VALUES ('asset', 'p', 'source_only', NULL);
      INSERT INTO board_items VALUES ('item', 'p', 'asset', 0, 0, 10, 10, 0, 0, NULL);`);
    const realtime = createRealtimeServer(sql, 0);
    const document = await realtime.server.configuration.onLoadDocument!({ documentName: "campaign:p" } as never) as Y.Doc;
    Object.assign(document, { getConnections: () => [] });
    realtime.server.hocuspocus.documents.set("campaign:p", document as never);
    const board = document.getMap("board");
    const changes = vi.fn(); board.observe(changes);
    try {
      expect(board.get("media")).toBe(signature("source_only"));
      expect(board.has("items")).toBe(false);
      publishChange("p"); expect(changes).not.toHaveBeenCalled();
      sql.prepare("UPDATE assets SET status='fetching' WHERE id='asset'").run();
      publishChange("p"); expect(board.get("media")).toBe(signature("fetching"));
      sql.prepare("UPDATE assets SET status='failed', error='Download failed' WHERE id='asset'").run();
      publishChange("p"); expect(board.get("media")).toBe(signature("failed", "Download failed"));
      expect(changes).toHaveBeenCalledTimes(2);
      sql.exec("UPDATE projects SET revision=8 WHERE id='p'");
      publishChange("p");
      expect(board.get("revision")).toBe(8);
      expect(board.has("items")).toBe(false);
      await expect(realtime.server.configuration.beforeSync!({
        documentName: "campaign:p", document, context: { credential: "revoked" }, type: 0,
      } as never)).rejects.toMatchObject({ code: 4001, reason: "Access revoked" });
      sql.prepare("INSERT INTO users VALUES ('u', 'User', 'designer')").run();
      sql.prepare("INSERT INTO project_members VALUES ('p', 'u', 'designer')").run();
      sql.prepare("INSERT INTO sessions VALUES (?, 'u', '2999-01-01')").run(digest("valid"));
      sql.prepare("UPDATE assets SET status='fetching', error=NULL WHERE id='asset'").run();
      await realtime.server.configuration.beforeSync!({
        documentName: "campaign:p", document, context: { credential: "valid" }, type: 0,
      } as never);
      expect(board.get("media")).toBe(signature("fetching"));
    } finally {
      realtime.server.hocuspocus.documents.delete("campaign:p"); document.destroy();
      await realtime.close(); sql.close();
    }
  });
});
