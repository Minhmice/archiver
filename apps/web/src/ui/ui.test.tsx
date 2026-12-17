import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Root } from "react-dom/client";
import type { Actor, BoardItem } from "../api";

const dom = await vi.hoisted(async () => {
  const { parseHTML } = await import("linkedom");
  const parsed = parseHTML("<!doctype html><html><body><div id='root'></div></body></html>");
  Object.assign(globalThis, {
    window: parsed.window, document: parsed.document, HTMLElement: parsed.window.HTMLElement, Node: parsed.window.Node,
    Element: parsed.window.Element, SVGElement: parsed.window.SVGElement, Event: parsed.window.Event, getComputedStyle: parsed.window.getComputedStyle,
  });
  Object.assign(parsed.window, { setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis) });
  Reflect.set(parsed.document, "oninput", null);
  Reflect.set(parsed.window.HTMLElement.prototype, "showModal", () => undefined);
  Reflect.set(parsed.window.HTMLElement.prototype, "close", () => undefined);
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  return parsed;
});

const mockApi = vi.hoisted(() => ({ share: vi.fn(), revokeShares: vi.fn(), invite: vi.fn() }));
vi.mock("../api", () => ({ api: mockApi }));

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { AuthScreen } = await import("./Auth");
const { Inspector } = await import("./Inspector");
const { MotionPanel, TrashPanel } = await import("./Panels");
const { ShareDialog } = await import("./Modal");

const actor: Actor = { id: "u1", name: "Mai", role: "lead", guest: false };
const item = (over: Partial<BoardItem> = {}): BoardItem => ({
  id: "b1", assetId: "a1", name: "cat.png", sourceUrl: null, status: "media_ready", error: null, canRetry: false, x: 10, y: 20, width: 100, height: 100, zIndex: 0, revision: 4,
  mediaUrl: "/m/a1?variant=display", thumbnailUrl: null, colors: [], tags: [], uploaderName: "Mai", createdAt: "2026-01-01T00:00:00Z", placedAt: "2026-01-01T00:00:00Z", order: 1, hearts: 0, votes: 0,
  hearted: false, voted: false, pendingDelete: false, deletedAt: null, format: "png", fileSize: 2048, ...over,
});

let container: HTMLElement;
let root: Root;
const all = (selector: string) => [...dom.document.querySelectorAll(selector)] as unknown as HTMLElement[];
const label = (b: HTMLElement) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim();
const button = (text: string) => all("button").find(b => label(b).startsWith(text) || (b.textContent ?? "").trim().startsWith(text));
const text = () => dom.document.body.textContent ?? "";
const mount = async (node: Parameters<Root["render"]>[0]) => { await act(async () => { root.render(node); }); };
const click = async (el: HTMLElement | undefined) => {
  if (!el) throw new Error("element missing");
  await act(async () => { el.click(); });
};
const type = async (el: HTMLElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set?.call(el, value);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
};

beforeEach(() => {
  for (const fn of Object.values(mockApi)) fn.mockReset();
  dom.document.body.innerHTML = "<div id='root'></div>";
  container = dom.document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
});
afterEach(async () => { await act(async () => { root.unmount(); }); });

describe("auth", () => {
  it("starts with empty credentials", async () => {
    await mount(createElement(AuthScreen, { mode: "login", error: "", onSubmit: async () => undefined, onMode: () => undefined }));
    const inputs = all("input");
    expect(inputs.length).toBeGreaterThan(0);
    for (const input of inputs) expect((input as HTMLInputElement).value ?? "").toBe("");
  });
});

describe("panels", () => {
  it("keeps motion previews available beside camera settings", async () => {
    await mount(createElement(MotionPanel, { settings: { inertia: true, blur: false }, onChange: vi.fn() }));
    expect(all("input[type='checkbox']")).toHaveLength(2);
    const previews = all("button").filter(b => label(b).startsWith("Preview "));
    expect(previews.length).toBeGreaterThan(1);
    expect(new Set(previews.map(label)).size).toBe(previews.length);
    const radios = all("input[type='radio']");
    expect(radios.map(r => r.getAttribute("value"))).toEqual(["Snappy", "Bouncy", "Gentle"]);
  });

  it("asks before purging, names the item, and keeps the confirmation when the purge fails", async () => {
    const onRun = vi.fn().mockRejectedValue(new Error("Image is still in a checkpoint"));
    await mount(createElement(TrashPanel, { items: [item({ deletedAt: "2026-01-02T00:00:00Z" })], canLead: true, onRun }));
    await click(button("Purge cat.png"));
    expect(onRun).not.toHaveBeenCalled();
    expect(text()).toContain("Permanently delete");
    expect(text()).toContain("cat.png");
    expect(text()).toContain("cannot be undone");
    await click(button("Delete permanently"));
    expect(onRun).toHaveBeenCalledWith("purge", { ids: ["b1"] });
    expect(all("[role='alert']").map(a => a.textContent).join(" ")).toContain("Image is still in a checkpoint");
    expect(button("Delete permanently")).toBeDefined();
  });

  it("cancelling the purge confirmation never calls onRun", async () => {
    const onRun = vi.fn().mockResolvedValue(undefined);
    await mount(createElement(TrashPanel, { items: [item({ deletedAt: "2026-01-02T00:00:00Z" })], canLead: true, onRun }));
    await click(button("Purge cat.png"));
    await click(button("Keep in trash"));
    expect(onRun).not.toHaveBeenCalled();
    expect(button("Delete permanently")).toBeUndefined();
  });
});

describe("inspector", () => {
  const props = { selected: ["b1"], actor, canEdit: true, canRetry: false, onRetry: async () => undefined, colorFilter: "", onColor: () => undefined, onRun: async () => undefined, onCopy: async () => true };

  it("places Copy PNG before the editable fields and applies a typed position", async () => {
    const onMove = vi.fn().mockResolvedValue(undefined);
    await mount(createElement(Inspector, { ...props, item: item(), onMove }));
    const order = all("button, input").map(el => el.tagName === "BUTTON" ? label(el) : el.getAttribute("type") ?? "text");
    expect(order.findIndex(value => value.startsWith("Copy PNG"))).toBeLessThan(order.findIndex(value => value === "text"));
    const [x, y] = all("form[aria-label='Position'] input");
    expect(button("Apply position")?.hasAttribute("disabled")).toBe(true);
    await type(x, "250");
    await type(y, "-40");
    await act(async () => { all("form[aria-label='Position']")[0].dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })); });
    expect(onMove).toHaveBeenCalledWith(250, -40);
  });

  it("hides position fields for read-only users or when the parent does not wire onMove", async () => {
    await mount(createElement(Inspector, { ...props, item: item(), onMove: async () => undefined, canEdit: false }));
    expect(all("form[aria-label='Position']")).toHaveLength(0);
    await mount(createElement(Inspector, { ...props, item: item() }));
    expect(all("form[aria-label='Position']")).toHaveLength(0);
  });
});

describe("share dialog", () => {
  it("offers revoke without a generated link and requires explicit confirmation", async () => {
    mockApi.revokeShares.mockResolvedValue({ ok: true });
    await mount(createElement(ShareDialog, { projectId: "p1", onClose: () => undefined }));
    expect(button("Revoke guest links")).toBeDefined();
    await click(button("Revoke guest links"));
    expect(mockApi.revokeShares).not.toHaveBeenCalled();
    expect(text()).toContain("Revoke all guest links?");
    await click(button("Revoke all links"));
    expect(mockApi.revokeShares).toHaveBeenCalledWith("p1");
    expect(all("[role='status']").map(s => s.textContent).join(" ")).toContain("revoked");
  });

  it("surfaces a failed revoke and keeps the confirmation available", async () => {
    mockApi.revokeShares.mockRejectedValue(new Error("Only leads can revoke"));
    await mount(createElement(ShareDialog, { projectId: "p1", onClose: () => undefined }));
    await click(button("Revoke guest links"));
    await click(button("Revoke all links"));
    expect(all("[role='alert']").map(a => a.textContent).join(" ")).toContain("Only leads can revoke");
    expect(button("Revoke all links")).toBeDefined();
  });
});
