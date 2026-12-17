import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Root } from "react-dom/client";
import type { Actor, BoardItem } from "../api";

const dom = await vi.hoisted(async () => {
  const { parseHTML } = await import("linkedom");
  const parsed = parseHTML("<!doctype html><html><body><div id='root'></div></body></html>");
  Object.assign(globalThis, { window: parsed.window, document: parsed.document, HTMLElement: parsed.window.HTMLElement, Node: parsed.window.Node, Event: parsed.window.Event, IS_REACT_ACT_ENVIRONMENT: true });
  Reflect.set(parsed.document, "oninput", null);
  return parsed;
});
// React DOM initializes only after linkedom installs browser globals.
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Inspector } = await import("./Inspector");
const actor: Actor = { id: "u", name: "User", role: "designer", guest: false };
const failed: BoardItem = {
  id: "item", assetId: "asset", name: "Photo", sourceUrl: null, status: "failed", error: "Decode failed", canRetry: true,
  x: 0, y: 0, width: 10, height: 10, zIndex: 0, revision: 0, mediaUrl: null, thumbnailUrl: null,
  colors: [], tags: [], uploaderName: "User", createdAt: "2026-01-01", placedAt: "2026-01-01", order: 1,
  hearts: 0, votes: 0, hearted: false, voted: false, pendingDelete: false, deletedAt: null, format: null, fileSize: 0,
};
let root: Root;
const onRetry = vi.fn().mockResolvedValue(undefined);
const render = async (item: BoardItem, current: Actor = actor) => {
  await act(async () => root.render(createElement(Inspector, {
    item, selected: [item.id], actor: current, canEdit: true, canRetry: true, colorFilter: "", onColor: vi.fn(), onRun: vi.fn(), onCopy: vi.fn(), onRetry,
  })));
};
const retryButton = () => [...dom.document.querySelectorAll("button")].find(button => button.textContent?.includes("Retry"));
beforeEach(() => { dom.document.body.innerHTML = "<div id='root'></div>"; root = createRoot(dom.document.getElementById("root") as unknown as HTMLElement); onRetry.mockClear(); });
afterEach(async () => { await act(async () => root.unmount()); });

it("lets the uploader retry a failed asset and displays the failure", async () => {
  await render(failed);
  expect(dom.document.body.textContent).toContain("Decode failed");
  await act(async () => retryButton()?.click());
  expect(onRetry).toHaveBeenCalledWith("asset");
});

it("only offers retry when the server authorizes it and the asset failed", async () => {
  await render({ ...failed, canRetry: false }, { ...actor, id: "other" });
  expect(retryButton()).toBeUndefined();
  await render(failed, { ...actor, id: "other", role: "lead" });
  expect(retryButton()).toBeDefined();
  await render({ ...failed, status: "media_ready", canRetry: false });
  expect(retryButton()).toBeUndefined();
});
