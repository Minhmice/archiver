import { parseHTML } from "linkedom";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import type { BoardItem } from "../api";
import { ThumbnailAtlas } from "./atlas";
import { Overview } from "./Overview";

const { window: dom, document: doc } = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window: dom, document: doc, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(doc, { oninput: null });
for (const name of ["HTMLElement", "HTMLIFrameElement", "Node", "Element", "SVGElement", "Event"] as const) {
  if (name in dom) Object.assign(globalThis, { [name]: (dom as unknown as Record<string, unknown>)[name] });
}

interface FakeContext {
  setTransform: Mock; clearRect: Mock; fillRect: Mock; beginPath: Mock; roundRect: Mock;
  fill: Mock; stroke: Mock; save: Mock; restore: Mock; clip: Mock; drawImage: Mock;
  fillText: Mock; setLineDash: Mock; fillStyle: string; strokeStyle: string;
  lineWidth: number; globalAlpha: number; filter: string; font: string;
  textAlign: string; textBaseline: string;
}
const contexts = new WeakMap<object, FakeContext>();
function context() {
  return {
    setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(),
    roundRect: vi.fn(), fill: vi.fn(), stroke: vi.fn(), save: vi.fn(), restore: vi.fn(),
    clip: vi.fn(), drawImage: vi.fn(), fillText: vi.fn(), setLineDash: vi.fn(),
    fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1, filter: "none",
    font: "", textAlign: "", textBaseline: "",
  };
}
Object.assign(dom.HTMLCanvasElement.prototype, {
  getContext() {
    let value = contexts.get(this);
    if (!value) { value = context(); contexts.set(this, value); }
    return value;
  },
});

let nextFrame = 0;
const frames = new Map<number, FrameRequestCallback>();
Object.assign(globalThis, {
  requestAnimationFrame: (callback: FrameRequestCallback) => { const id = ++nextFrame; frames.set(id, callback); return id; },
  cancelAnimationFrame: (id: number) => frames.delete(id),
});
const flushFrame = () => { const pending = [...frames.values()]; frames.clear(); for (const callback of pending) callback(0); };
// React DOM detects the browser at module load; install linkedom before importing it.
const { createRoot } = await import("react-dom/client");

const request = (id: string, version = "ready") => ({ id, version });
const framed = (...parts: Array<[number, number[]]>) => {
  const result = new Uint8Array(parts.reduce((size, [, bytes]) => size + 8 + bytes.length, 0));
  const view = new DataView(result.buffer);
  let offset = 0;
  for (const [index, bytes] of parts) {
    view.setUint32(offset, index); view.setUint32(offset + 4, bytes.length); result.set(bytes, offset + 8);
    offset += 8 + bytes.length;
  }
  return result;
};
const bitmap = () => ({ width: 200, height: 100, close: vi.fn() }) as unknown as ImageBitmap;
const item = (id: string, x: number, y: number): BoardItem => ({
  id, assetId: id, name: id, sourceUrl: null, status: "media_ready", error: null, canRetry: false,
  x, y, width: 100, height: 60, zIndex: 0, revision: 0, mediaUrl: `/media/${id}`,
  thumbnailUrl: `/thumbnail/${id}`, colors: [], tags: [], uploaderName: "", createdAt: "", placedAt: "", order: 1,
  hearts: 0, votes: 0, hearted: false, voted: false, pendingDelete: false, deletedAt: null,
  format: null, fileSize: 0,
});
let root: Root | null = null;
let container: HTMLElement | null = null;

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove(); root = null; container = null; frames.clear();
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe("thumbnail atlas", () => {
  it("splits oversized batches, decodes indexed frames, and skips missing images", async () => {
    const made: ImageBitmap[] = [];
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { const result = bitmap(); made.push(result); return result; }));
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      const payload: { assetIds: string[] } = JSON.parse(String(init.body));
      const ids = payload.assetIds;
      if (ids.length > 1) return new Response(null, { status: 413 });
      return new Response(ids[0] === "b" ? new Uint8Array() : framed([0, [ids[0] === "a" ? 1 : 3]]));
    });
    vi.stubGlobal("fetch", fetcher);
    const changed = vi.fn();
    const atlas = new ThumbnailAtlas("project/id", changed, vi.fn());
    const wanted = [request("a"), request("b"), request("c")];
    atlas.sync(wanted);
    await vi.waitFor(() => expect(atlas.get("c", "ready")).toBeDefined());
    const tile = atlas.get("a", "ready")!;
    expect(tile.width / tile.height).toBe(2);
    expect(atlas.get("b", "ready")).toBeUndefined();
    expect(fetcher.mock.calls[0][0]).toBe("/api/projects/project%2Fid/thumbnails");
    expect(fetcher.mock.calls[0][1]).toMatchObject({ method: "POST", credentials: "include", headers: { "Content-Type": "application/json", "X-Vault-Request": "1" } });
    expect(fetcher.mock.calls.map(([, init]) => {
      const payload: { assetIds: string[] } = JSON.parse(String(init.body));
      return payload.assetIds;
    })).toEqual([["a", "b", "c"], ["a"], ["b", "c"], ["b"], ["c"]]);
    expect(made.every(value => vi.mocked(value.close).mock.calls.length === 1)).toBe(true);
    atlas.sync(wanted);
    expect(fetcher).toHaveBeenCalledTimes(5);
    atlas.dispose();
  });

  it("closes late decodes after version change or disposal without repainting stale media", async () => {
    const decode = Promise.withResolvers<ImageBitmap>();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(framed([0, [1]]))));
    const decodeImage = vi.fn(() => decode.promise);
    vi.stubGlobal("createImageBitmap", decodeImage);
    const changed = vi.fn();
    const atlas = new ThumbnailAtlas("p", changed, vi.fn());
    atlas.sync([request("a", "old")]);
    await vi.waitFor(() => expect(decodeImage).toHaveBeenCalledOnce());
    atlas.sync([]);
    atlas.dispose();
    const result = bitmap(); decode.resolve(result);
    await vi.waitFor(() => expect(result.close).toHaveBeenCalledOnce());
    expect(atlas.get("a", "old")).toBeUndefined();
    expect(changed).not.toHaveBeenCalled();
  });

  it("stops splitting when one thumbnail exceeds the server limit", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 413 }));
    vi.stubGlobal("fetch", fetcher);
    const atlas = new ThumbnailAtlas("p", vi.fn(), vi.fn());
    atlas.sync([request("large")]);
    await vi.waitFor(() => expect(atlas.isMissing("large", "ready")).toBe(true));
    atlas.sync([request("large")]);
    expect(fetcher).toHaveBeenCalledOnce();
    atlas.dispose();
  });

  it("discards an old media version when its decode finishes after the new version", async () => {
    const oldDecode = Promise.withResolvers<ImageBitmap>();
    const stale = bitmap();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(framed([0, [1]]))));
    const decode = vi.fn().mockImplementationOnce(() => oldDecode.promise).mockImplementationOnce(async () => bitmap());
    vi.stubGlobal("createImageBitmap", decode);
    const atlas = new ThumbnailAtlas("p", vi.fn(), vi.fn());
    atlas.sync([request("a", "old")]);
    await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce());
    atlas.sync([request("a", "new")]);
    await vi.waitFor(() => expect(atlas.get("a", "new")).toBeDefined());
    oldDecode.resolve(stale);
    await vi.waitFor(() => expect(stale.close).toHaveBeenCalledOnce());
    expect(atlas.get("a", "old")).toBeUndefined();
    expect(atlas.get("a", "new")).toBeDefined();
    atlas.dispose();
  });

  it("prioritizes newly visible images when an in-flight batch finishes", async () => {
    const pending = Array.from({ length: 2 }, () => Promise.withResolvers<Response>());
    let callIndex = 0;
    const fetcher = vi.fn((_url: string, _init: RequestInit) => pending[callIndex++]?.promise ?? Promise.resolve(new Response(null)));
    vi.stubGlobal("fetch", fetcher);
    const wanted = Array.from({ length: 96 }, (_, i) => request(String(i)));
    const priority = wanted.slice(0, 32);
    const atlas = new ThumbnailAtlas("p", vi.fn(), vi.fn(), priority);
    atlas.sync(wanted);
    expect(fetcher).toHaveBeenCalledTimes(2);
    priority.splice(0, priority.length, ...wanted.slice(64));
    atlas.reprioritize();
    pending[0].resolve(new Response(null));
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    const payload: { assetIds: string[] } = JSON.parse(String(fetcher.mock.calls[2][1].body));
    expect(payload.assetIds).toEqual(wanted.slice(64).map(({ id }) => id));
    atlas.dispose();
    pending[1].resolve(new Response(null));
  });

  it("evicts overscan tiles when a full atlas needs a newly visible tile", async () => {
    const wanted = Array.from({ length: 1025 }, (_, i) => request(String(i)));
    const priority = wanted.slice(0, 1024);
    const decode = vi.fn(async () => bitmap());
    vi.stubGlobal("createImageBitmap", decode);
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const payload: { assetIds: string[] } = JSON.parse(String(init.body));
      return new Response(framed(...payload.assetIds.map((_, i) => [i, [1]] as [number, number[]])));
    }));
    const atlas = new ThumbnailAtlas("p", vi.fn(), vi.fn(), priority);
    atlas.sync(wanted);
    await vi.waitFor(() => expect(decode).toHaveBeenCalledTimes(1025));
    expect(atlas.get("1024", "ready")).toBeUndefined();
    const pages = new Set(priority.map(({ id }) => atlas.get(id, "ready")!.canvas));
    const pixels = [...pages].reduce((sum, page) => sum + page.width * page.height, 0);
    expect(pixels * 4).toBeLessThanOrEqual(16 * 1024 * 1024);
    priority.splice(0, priority.length, wanted[1024]);
    atlas.reprioritize();
    await vi.waitFor(() => expect(atlas.get("1024", "ready")).toBeDefined());
    atlas.dispose();
  });

  it("aborts and clears cached pixels when the server denies access", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap()));
    const response = Promise.withResolvers<Response>();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(framed([0, [1]])))
      .mockImplementationOnce(() => response.promise);
    vi.stubGlobal("fetch", fetcher);
    const denied = vi.fn();
    const atlas = new ThumbnailAtlas("p", vi.fn(), denied);
    atlas.sync([request("a")]);
    await vi.waitFor(() => expect(atlas.get("a", "ready")).toBeDefined());
    const page = atlas.get("a", "ready")!.canvas;
    atlas.sync([request("a"), request("b")]);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    response.resolve(new Response(null, { status: 403 }));
    await vi.waitFor(() => expect(denied).toHaveBeenCalledOnce());
    expect(atlas.get("a", "ready")).toBeUndefined();
    expect(page.width).toBe(0);
    expect(page.height).toBe(0);
  });
});

describe("overview canvas", () => {
  it("paints placeholders in draw order at absolute drag positions before handoff", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.withResolvers<Response>().promise));
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    const onReady = vi.fn();
    await act(async () => root!.render(createElement(Overview, {
      projectId: "p", items: [item("a", 15, 25), item("b", 20, 30)],
      camera: { x: 10, y: 20, zoom: 2 }, width: 400, height: 300,
      selected: new Set<string>(), hoverId: null, offsets: new Map([["a", { x: 30, y: 50 }]]),
      onDenied: vi.fn(), onReady,
    })));
    expect(onReady).not.toHaveBeenCalled();
    await act(async () => flushFrame());
    expect(onReady).toHaveBeenCalledOnce();
    const canvas = container.querySelector("canvas")!;
    expect(canvas.getAttribute("aria-hidden")).toBe("true");
    expect(canvas.style.pointerEvents).toBe("none");
    expect(canvas.dataset.loaded).toBe("0");
    expect(canvas.dataset.total).toBe("2");
    const ctx = contexts.get(canvas)!;
    expect(ctx.roundRect.mock.calls[0].slice(0, 4)).toEqual([40, 60, 200, 120]);
    expect(ctx.roundRect.mock.calls[1].slice(0, 4)).toEqual([20, 20, 200, 120]);
    expect(frames.size).toBe(0);
  });

  it("clears the last physical pixel after panning at fractional device scale", async () => {
    vi.stubGlobal("devicePixelRatio", 1.25);
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    await act(async () => root!.render(createElement(Overview, {
      projectId: "p", items: [], camera: { x: 0, y: 0, zoom: 1 }, width: 1025, height: 649,
      selected: new Set<string>(), hoverId: null, offsets: new Map(), onDenied: vi.fn(), onReady: vi.fn(),
    })));
    await act(async () => flushFrame());
    const canvas = container.querySelector("canvas")!;
    const ctx = contexts.get(canvas)!;
    const [, , width, height] = ctx.clearRect.mock.calls.at(-1)!;
    const [sx, , , sy] = ctx.setTransform.mock.calls.at(-1)!;
    expect(width * sx).toBeGreaterThanOrEqual(canvas.width);
    expect(height * sy).toBeGreaterThanOrEqual(canvas.height);
  });

  it("paints failed and pending-deletion indicators with a selection outline", async () => {
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    const failed = { ...item("bad", 0, 0), status: "failed" as const, thumbnailUrl: null, pendingDelete: true };
    await act(async () => root!.render(createElement(Overview, {
      projectId: "p", items: [failed], camera: { x: 0, y: 0, zoom: 1 }, width: 400, height: 300,
      selected: new Set(["bad"]), hoverId: null, offsets: new Map<string, { x: number; y: number }>(), onDenied: vi.fn(), onReady: vi.fn(),
    })));
    await act(async () => flushFrame());
    const ctx = contexts.get(container.querySelector("canvas")!)!;
    expect(ctx.fillText.mock.calls.map(call => call[0])).toEqual(["Failed", "Pending deletion"]);
    expect(ctx.setLineDash).toHaveBeenCalledWith([4, 3]);
    expect(ctx.stroke).toHaveBeenCalledTimes(3);
  });

  it("retains cached thumbnails across pans and draws contain at small scale", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(framed([0, [1]]))));
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap()));
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    const props = {
      projectId: "p", items: [item("a", 0, 0)], camera: { x: 0, y: 0, zoom: 0.4 },
      width: 400, height: 300, selected: new Set<string>(), hoverId: null,
      offsets: new Map<string, { x: number; y: number }>(), onDenied: vi.fn(), onReady: vi.fn(),
    };
    await act(async () => root!.render(createElement(Overview, props)));
    await act(async () => flushFrame());
    await vi.waitFor(() => expect(frames.size).toBe(1));
    await act(async () => flushFrame());
    const canvas = container.querySelector("canvas")!;
    const ctx = contexts.get(canvas)!;
    expect(canvas.dataset.loaded).toBe("1");
    expect(canvas.dataset.total).toBe("1");
    expect(ctx.roundRect).not.toHaveBeenCalled();
    const call = ctx.drawImage.mock.calls.at(-1)!;
    expect(call.slice(5)).toEqual([0, 2, 40, 20]);
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body)).size).toBe(64);
    await act(async () => root!.render(createElement(Overview, { ...props, width: 0 })));
    await act(async () => flushFrame());
    expect(canvas.width * canvas.height).toBe(0);
    await act(async () => root!.render(createElement(Overview, { ...props, camera: { x: 10, y: 0, zoom: 0.4 } })));
    await act(async () => flushFrame());
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(canvas.dataset.loaded).toBe("1");
    expect(props.onReady).toHaveBeenCalledOnce();
  });

  it("shares one cold decode between close overview and zoomed-out tiles", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(framed([0, [1]]))));
    const decoded = bitmap();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => decoded));
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    const props = {
      projectId: "p", items: [item("a", 0, 0)], camera: { x: 0, y: 0, zoom: 1 },
      width: 400, height: 300, selected: new Set<string>(), hoverId: null,
      offsets: new Map<string, { x: number; y: number }>(), onDenied: vi.fn(), onReady: vi.fn(),
    };
    await act(async () => root!.render(createElement(Overview, props)));
    await act(async () => flushFrame());
    await vi.waitFor(() => expect(decoded.close).toHaveBeenCalledOnce());
    await act(async () => flushFrame());
    const ctx = contexts.get(container.querySelector("canvas")!)!;
    const detail = ctx.drawImage.mock.calls.at(-1)!;
    expect(detail[3]).toBeGreaterThanOrEqual(100);
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body)).size).toBe(128);
    await act(async () => root!.render(createElement(Overview, { ...props, width: 0 })));
    await act(async () => flushFrame());
    expect(detail[0].width).toBe(0);
    await act(async () => root!.render(createElement(Overview, { ...props, camera: { x: 0, y: 0, zoom: 0.3 } })));
    await act(async () => flushFrame());
    expect(ctx.drawImage.mock.calls.at(-1)![3]).toBeLessThan(detail[3]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("skips intermediate detail during fit and upgrades when interrupted", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const sizes: number[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      sizes.push(JSON.parse(String(init.body)).size);
      return new Response(framed([0, [1]]));
    }));
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap()));
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    const props = {
      projectId: "p", items: [item("a", 0, 0)], camera: { x: 0, y: 0, zoom: 1 },
      width: 400, height: 300, selected: new Set<string>(), hoverId: null,
      offsets: new Map<string, { x: number; y: number }>(), onDenied: vi.fn(), onReady: vi.fn(),
    };
    await act(async () => root!.render(createElement(Overview, { ...props, targetZoom: 0.1 })));
    await vi.waitFor(() => { flushFrame(); expect(container!.querySelector('canvas')!.dataset.loaded).toBe('1'); });
    await vi.advanceTimersByTimeAsync(200);
    expect(sizes).toEqual([64]);
    await act(async () => root!.render(createElement(Overview, props)));
    await act(async () => flushFrame());
    await vi.advanceTimersByTimeAsync(200);
    expect(sizes).toEqual([64, 128]);
  });

  it("upgrades a late overview result when zoom has already settled", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pending = Promise.withResolvers<Response>();
    const sizes: number[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const { size } = JSON.parse(String(init.body));
      sizes.push(size);
      return size === 64 ? pending.promise : new Response(framed([0, [2]]));
    }));
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap()));
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    const props = {
      projectId: "p", items: [item("a", 0, 0)], camera: { x: 0, y: 0, zoom: 0.25 },
      width: 400, height: 300, selected: new Set<string>(), hoverId: null,
      offsets: new Map<string, { x: number; y: number }>(), onDenied: vi.fn(), onReady: vi.fn(),
    };
    await act(async () => root!.render(createElement(Overview, props)));
    await act(async () => flushFrame());
    await act(async () => root!.render(createElement(Overview, { ...props, camera: { x: 0, y: 0, zoom: 1 } })));
    await act(async () => flushFrame());
    await vi.advanceTimersByTimeAsync(200);
    expect(sizes).toEqual([64]);
    pending.resolve(new Response(framed([0, [1]])));
    const canvas = container.querySelector("canvas")!;
    await vi.waitFor(() => {
      flushFrame();
      expect(contexts.get(canvas)!.drawImage.mock.calls.at(-1)?.[3]).toBeGreaterThanOrEqual(100);
    });
    expect(sizes).toEqual([64, 128]);
  });

  it("recovers at lower resolution after backing store loss without losing placements", async () => {
    vi.stubGlobal("navigator", { deviceMemory: 8 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(framed([0, [1]], [1, [2]]))));
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap()));
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    await act(async () => root!.render(createElement(Overview, {
      projectId: "p", items: [item("a", 0, 0), item("b", 200, 0)],
      camera: { x: 0, y: 0, zoom: 0.3 }, width: 400, height: 300,
      selected: new Set<string>(), hoverId: null, offsets: new Map(), onDenied: vi.fn(), onReady: vi.fn(),
    })));
    const canvas = container.querySelector("canvas")!;
    const paint = async () => {
      await act(async () => flushFrame());
      await vi.waitFor(() => expect(frames.size).toBe(1));
      await act(async () => flushFrame());
      expect(canvas.dataset.loaded).toBe("2");
      return contexts.get(canvas)!.drawImage.mock.calls.at(-1)!;
    };
    const before = await paint();
    canvas.dispatchEvent(new dom.Event("contextlost"));
    expect(before[0].width).toBe(0);
    canvas.dispatchEvent(new dom.Event("contextrestored"));
    const after = await paint();
    expect(after[3]).toBeLessThan(before[3]);
    expect(after.slice(5)).toEqual(before.slice(5));
  });

  it("uses a compact atlas on a low-memory device without dropping any of 1,000 tiles", async () => {
    vi.stubGlobal("navigator", { deviceMemory: 2 });
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap()));
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const payload: { assetIds: string[] } = JSON.parse(String(init.body));
      return new Response(framed(...payload.assetIds.map((_, i) => [i, [1]] as [number, number[]])));
    }));
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    const items = Array.from({ length: 1000 }, (_, i) => item(String(i), i % 40 * 100, Math.floor(i / 40) * 60));
    await act(async () => root!.render(createElement(Overview, {
      projectId: "p", items, camera: { x: 0, y: 0, zoom: 0.1 }, width: 400, height: 200,
      selected: new Set<string>(), hoverId: null, offsets: new Map(), onDenied: vi.fn(), onReady: vi.fn(),
    })));
    const canvas = container.querySelector("canvas")!;
    await vi.waitFor(() => { flushFrame(); expect(canvas.dataset.loaded).toBe("1000"); });
    const pages = new Set<HTMLCanvasElement>(contexts.get(canvas)!.drawImage.mock.calls.map(call => call[0]));
    const bytes = [...pages].reduce((sum, page) => sum + page.width * page.height * 4, 0);
    expect(bytes).toBeLessThanOrEqual(6 * 1024 * 1024);
  });

  it("shrinks the framebuffer on a live heap warning without fetching the base tiles again", async () => {
    const clock = { now: () => 2000, memory: { usedJSHeapSize: 20, jsHeapSizeLimit: 100 } };
    vi.stubGlobal("performance", clock);
    vi.stubGlobal("navigator", { deviceMemory: 8 });
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap()));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(framed([0, [1]]))));
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    const props = {
      projectId: "p", items: [item("a", 0, 0)], camera: { x: 0, y: 0, zoom: 0.25 },
      width: 2000, height: 1200, selected: new Set<string>(), hoverId: null,
      offsets: new Map<string, { x: number; y: number }>(), onDenied: vi.fn(), onReady: vi.fn(),
    };
    await act(async () => root!.render(createElement(Overview, props)));
    await act(async () => flushFrame());
    await vi.waitFor(() => expect(frames.size).toBe(1));
    await act(async () => flushFrame());
    const canvas = container.querySelector("canvas")!;
    const pixels = canvas.width * canvas.height;
    clock.memory.usedJSHeapSize = 90;
    clock.now = () => 3500;
    await act(async () => root!.render(createElement(Overview, { ...props, camera: { ...props.camera, x: 1 } })));
    await act(async () => flushFrame());
    expect(canvas.width * canvas.height).toBeLessThan(pixels);
    expect(canvas.dataset.loaded).toBe("1");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("rejects late project results after the overview switches", async () => {
    const delayed = Promise.withResolvers<Response>();
    const fetcher = vi.fn((url: string) => url.includes("/old/") ? delayed.promise : Promise.resolve(new Response(framed([0, [2]]))));
    vi.stubGlobal("fetch", fetcher);
    const decode = vi.fn(async () => bitmap());
    vi.stubGlobal("createImageBitmap", decode);
    container = doc.createElement("div") as unknown as HTMLElement;
    doc.body.appendChild(container as never);
    root = createRoot(container);
    const onReady = vi.fn();
    const props = {
      projectId: "old", items: [item("a", 0, 0)], camera: { x: 0, y: 0, zoom: 1 }, width: 400, height: 300,
      selected: new Set<string>(), hoverId: null, offsets: new Map<string, { x: number; y: number }>(), onDenied: vi.fn(), onReady,
    };
    await act(async () => root!.render(createElement(Overview, props)));
    await act(async () => flushFrame());
    await act(async () => root!.render(createElement(Overview, { ...props, projectId: "new", items: [item("b", 0, 0)] })));
    await act(async () => flushFrame());
    await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce());
    await act(async () => flushFrame());
    expect(container.querySelector("canvas")!.dataset.loaded).toBe("1");
    delayed.resolve(new Response(framed([0, [1]])));
    await act(async () => { await delayed.promise; await Promise.resolve(); });
    expect(decode).toHaveBeenCalledOnce();
    expect(props.onDenied).not.toHaveBeenCalled();
    expect(onReady).toHaveBeenCalledTimes(2);
  });
});
