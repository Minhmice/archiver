import { afterEach, describe, expect, it, vi } from "vitest";
import { ThumbnailDecoder } from "./thumbnailDecoder";

function bitmap(width = 200, height = 100) {
  return { width, height, close: vi.fn() } as unknown as ImageBitmap;
}

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  request: { id: number; blobs: Blob[]; tile: number } | undefined;
  terminated = false;

  constructor() { FakeWorker.instances.push(this); }
  postMessage(request: { id: number; blobs: Blob[]; tile: number }) { this.request = request; }
  terminate() { this.terminated = true; }
  reply(data: unknown) { this.onmessage?.({ data } as MessageEvent); }
  fail() { this.onerror?.({ preventDefault() { } } as ErrorEvent); }
}

afterEach(() => { FakeWorker.instances = []; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("ThumbnailDecoder", () => {
  it("skips corrupt blobs and lends original-size images in the native fallback", async () => {
    vi.stubGlobal("Worker", undefined);
    const blobs = [new Blob(["wide"]), new Blob(["corrupt"]), new Blob(["tall"])];
    const wide = bitmap(200, 100), tall = bitmap(80, 160);
    vi.stubGlobal("createImageBitmap", vi.fn(async (blob: Blob) => {
      if (blob === blobs[1]) throw new Error("corrupt");
      return blob === blobs[0] ? wide : tall;
    }));
    const seen: number[][] = [];
    const decoder = new ThumbnailDecoder();
    await decoder.decode(blobs, 64, new AbortController().signal, (index, image, sx, sy, width, height) => {
      expect(vi.mocked(image.close)).not.toHaveBeenCalled();
      seen.push([index, sx, sy, width, height]);
    });
    expect(seen).toEqual([[0, 0, 0, 200, 100], [2, 0, 0, 80, 160]]);
    expect(wide.close).toHaveBeenCalledOnce();
    expect(tall.close).toHaveBeenCalledOnce();
    decoder.dispose();
  });

  it("lets new work finish after cancellation and closes a late native decode", async () => {
    vi.stubGlobal("Worker", undefined);
    const late = Promise.withResolvers<ImageBitmap>();
    const stale = bitmap(), current = bitmap();
    const create = vi.fn().mockReturnValueOnce(late.promise).mockResolvedValueOnce(current);
    vi.stubGlobal("createImageBitmap", create);
    const decoder = new ThumbnailDecoder(), controller = new AbortController();
    const consume = vi.fn();
    const canceled = decoder.decode([new Blob(["old"])], 64, controller.signal, consume);
    const next = decoder.decode([new Blob(["new"])], 64, new AbortController().signal, consume);
    controller.abort();
    await Promise.all([canceled, next]);
    expect(create).toHaveBeenCalledTimes(2);
    expect(current.close).toHaveBeenCalledOnce();
    expect(consume).toHaveBeenCalledTimes(1);
    expect(consume.mock.calls[0][1]).toBe(current);
    late.resolve(stale);
    await vi.waitFor(() => expect(stale.close).toHaveBeenCalledOnce());
    decoder.dispose();
  });

  it("bounds pending native decodes when canceled work never resolves", async () => {
    vi.stubGlobal("Worker", undefined);
    const delayed = [Promise.withResolvers<ImageBitmap>(), Promise.withResolvers<ImageBitmap>()];
    const images = [bitmap(), bitmap(), bitmap()];
    const create = vi.fn().mockReturnValueOnce(delayed[0].promise).mockReturnValueOnce(delayed[1].promise).mockResolvedValueOnce(images[2]);
    vi.stubGlobal("createImageBitmap", create);
    const decoder = new ThumbnailDecoder();
    const first = new AbortController(), second = new AbortController();
    const a = decoder.decode([new Blob(["a"])], 64, first.signal, vi.fn());
    first.abort();
    const b = decoder.decode([new Blob(["b"])], 64, second.signal, vi.fn());
    second.abort();
    const seen: ImageBitmap[] = [];
    const c = decoder.decode([new Blob(["c"])], 64, new AbortController().signal, (_index, image) => seen.push(image));
    await Promise.all([a, b]);
    expect(create).toHaveBeenCalledTimes(2);
    delayed[0].resolve(images[0]);
    await c;
    expect(seen).toEqual([images[2]]);
    expect(images[0].close).toHaveBeenCalledOnce();
    delayed[1].resolve(images[1]);
    await vi.waitFor(() => expect(images[1].close).toHaveBeenCalledOnce());
    decoder.dispose();
  });

  it("closes the borrowed bitmap even if a consumer throws", async () => {
    vi.stubGlobal("Worker", undefined);
    const image = bitmap();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => image));
    const decoder = new ThumbnailDecoder();
    await expect(decoder.decode([new Blob(["ok"])], 64, new AbortController().signal, () => { throw new Error("consumer"); })).rejects.toThrow("consumer");
    expect(image.close).toHaveBeenCalledOnce();
    decoder.dispose();
  });

  it("closes a native decode that completes after disposal", async () => {
    vi.stubGlobal("Worker", undefined);
    const late = Promise.withResolvers<ImageBitmap>(), image = bitmap();
    vi.stubGlobal("createImageBitmap", vi.fn(() => late.promise));
    const decoder = new ThumbnailDecoder(), consume = vi.fn();
    const pending = decoder.decode([new Blob(["ok"])], 64, new AbortController().signal, consume);
    decoder.dispose();
    await pending;
    late.resolve(image);
    await vi.waitFor(() => expect(image.close).toHaveBeenCalledOnce());
    expect(consume).not.toHaveBeenCalled();
  });

  it("delivers packed rectangles and closes the shared bitmap after the last callback", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const decoder = new ThumbnailDecoder(), image = bitmap(128, 64);
    const seen: number[][] = [];
    const done = decoder.decode([new Blob(["a"]), new Blob(["b"])], 64, new AbortController().signal, (index, source, sx, sy, width, height) => {
      expect(source).toBe(image);
      expect(vi.mocked(source.close)).not.toHaveBeenCalled();
      seen.push([index, sx, sy, width, height]);
    });
    const worker = FakeWorker.instances[0];
    worker.reply({
      id: worker.request!.id, bitmap: image, entries: [
        { index: 0, sx: 0, sy: 0, width: 64, height: 32 },
        { index: 1, sx: 64, sy: 0, width: 32, height: 64 },
      ]
    });
    await done;
    expect(seen).toEqual([[0, 0, 0, 64, 32], [1, 64, 0, 32, 64]]);
    expect(image.close).toHaveBeenCalledOnce();
    decoder.dispose();
  });

  it("closes packed bitmap and propagates a consumer exception", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const decoder = new ThumbnailDecoder(), image = bitmap();
    const done = decoder.decode([new Blob(["ok"])], 64, new AbortController().signal, () => { throw new Error("consumer"); });
    const worker = FakeWorker.instances[0];
    worker.reply({ id: worker.request!.id, bitmap: image, entries: [{ index: 0, sx: 0, sy: 0, width: 64, height: 32 }] });
    await expect(done).rejects.toThrow("consumer");
    expect(image.close).toHaveBeenCalledOnce();
    decoder.dispose();
  });

  it("terminates canceled worker work without starving another caller or leaking a late result", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const decoder = new ThumbnailDecoder(), controller = new AbortController();
    const consume = vi.fn();
    const canceled = decoder.decode([new Blob(["old"])], 64, controller.signal, consume);
    const next = decoder.decode([new Blob(["new"])], 64, new AbortController().signal, consume);
    const first = FakeWorker.instances[0];
    controller.abort();
    await canceled;
    expect(first.terminated).toBe(true);
    const second = FakeWorker.instances[1], stale = bitmap(), current = bitmap();
    first.reply({ id: first.request!.id, bitmap: stale, entries: [{ index: 0, sx: 0, sy: 0, width: 64, height: 32 }] });
    second.reply({ id: second.request!.id, bitmap: current, entries: [{ index: 0, sx: 0, sy: 0, width: 64, height: 32 }] });
    await next;
    expect(stale.close).toHaveBeenCalledOnce();
    expect(current.close).toHaveBeenCalledOnce();
    expect(consume).toHaveBeenCalledTimes(1);
    expect(consume.mock.calls[0][1]).toBe(current);
    decoder.dispose();
  });

  it("falls back for asynchronous worker failures and continues queued requests", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const first = bitmap(), second = bitmap();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second));
    const decoder = new ThumbnailDecoder(), seen: ImageBitmap[] = [];
    const consume = (_index: number, image: ImageBitmap) => seen.push(image);
    const a = decoder.decode([new Blob(["a"])], 64, new AbortController().signal, consume);
    const b = decoder.decode([new Blob(["b"])], 64, new AbortController().signal, consume);
    FakeWorker.instances[0].fail();
    await Promise.all([a, b]);
    expect(seen).toEqual([first, second]);
    expect(first.close).toHaveBeenCalledOnce();
    expect(second.close).toHaveBeenCalledOnce();
    decoder.dispose();
  });

  it("falls back after worker construction is blocked", async () => {
    class BlockedWorker { constructor() { throw new Error("CSP"); } }
    vi.stubGlobal("Worker", BlockedWorker);
    const image = bitmap();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => image));
    const decoder = new ThumbnailDecoder(), seen: ImageBitmap[] = [];
    await decoder.decode([new Blob(["ok"])], 64, new AbortController().signal, (_index, source) => seen.push(source));
    expect(seen).toEqual([image]);
    expect(image.close).toHaveBeenCalledOnce();
    decoder.dispose();
  });

  it("reuses workers briefly, bounds batches, and preserves caller indices", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeWorker);
    const decoder = new ThumbnailDecoder(), seen: number[] = [];
    const blobs = Array.from({ length: 33 }, (_, index) => new Blob([String(index)]));
    const done = decoder.decode(blobs, 64, new AbortController().signal, index => seen.push(index));
    const worker = FakeWorker.instances[0];
    expect(worker.request!.blobs).toHaveLength(32);
    const first = bitmap();
    worker.reply({ id: worker.request!.id, bitmap: first, entries: [{ index: 31, sx: 0, sy: 0, width: 64, height: 32 }] });
    expect(worker.request!.blobs).toHaveLength(1);
    const second = bitmap();
    worker.reply({ id: worker.request!.id, bitmap: second, entries: [{ index: 0, sx: 0, sy: 0, width: 64, height: 32 }] });
    await done;
    expect(seen).toEqual([31, 32]);
    expect(first.close).toHaveBeenCalledOnce();
    expect(second.close).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(400);
    const next = decoder.decode([new Blob(["next"])], 64, new AbortController().signal, index => seen.push(index));
    expect(FakeWorker.instances).toHaveLength(1);
    const third = bitmap();
    worker.reply({ id: worker.request!.id, bitmap: third, entries: [{ index: 0, sx: 0, sy: 0, width: 64, height: 32 }] });
    await next;
    expect(third.close).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(400);
    expect(worker.terminated).toBe(false);
    vi.advanceTimersByTime(600);
    expect(worker.terminated).toBe(true);
    decoder.dispose();
  });

  it("settles active and queued calls on disposal without delivering late images", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const decoder = new ThumbnailDecoder(), consume = vi.fn();
    const a = decoder.decode([new Blob(["a"])], 64, new AbortController().signal, consume);
    const b = decoder.decode([new Blob(["b"])], 64, new AbortController().signal, consume);
    const worker = FakeWorker.instances[0];
    decoder.dispose();
    await Promise.all([a, b]);
    const stale = bitmap();
    worker.reply({ id: worker.request!.id, bitmap: stale, entries: [{ index: 0, sx: 0, sy: 0, width: 64, height: 32 }] });
    expect(worker.terminated).toBe(true);
    expect(stale.close).toHaveBeenCalledOnce();
    expect(consume).not.toHaveBeenCalled();
  });

  it("falls back when the worker cannot create its canvas", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const image = bitmap(), decoder = new ThumbnailDecoder(), seen: ImageBitmap[] = [];
    vi.stubGlobal("createImageBitmap", vi.fn(async () => image));
    const done = decoder.decode([new Blob(["ok"])], 64, new AbortController().signal, (_index, source) => seen.push(source));
    const worker = FakeWorker.instances[0];
    worker.reply({ id: worker.request!.id, entries: [], failed: true });
    await done;
    expect(worker.terminated).toBe(true);
    expect(seen).toEqual([image]);
    expect(image.close).toHaveBeenCalledOnce();
    decoder.dispose();
  });

  it("packs aspect-fitted images in the worker and transfers the result", async () => {
    const blobs = [new Blob(["wide"]), new Blob(["corrupt"]), new Blob(["tall"])];
    const wide = bitmap(200, 100), tall = bitmap(80, 160), packed = bitmap(128, 128);
    const draws: unknown[][] = [];
    const context = { drawImage: (...args: unknown[]) => draws.push(args), imageSmoothingQuality: "low" };
    class Canvas {
      width: number; height: number;
      constructor(width: number, height: number) { this.width = width; this.height = height; }
      getContext() { return context; }
      transferToImageBitmap() { return packed; }
    }
    const send = vi.fn();
    const scope: { onmessage?: (event: MessageEvent) => void; postMessage: typeof send } = { postMessage: send };
    vi.stubGlobal("self", scope);
    vi.stubGlobal("OffscreenCanvas", Canvas);
    const first = Promise.withResolvers<ImageBitmap>();
    vi.stubGlobal("createImageBitmap", vi.fn(async (blob: Blob) => {
      if (blob === blobs[1]) throw new Error("corrupt");
      return blob === blobs[0] ? first.promise : tall;
    }));
    vi.resetModules();
    // Worker module registers against the test's worker global at import time.
    await import("./thumbnail.worker");
    scope.onmessage!({ data: { id: 7, blobs, tile: 64 } } as MessageEvent);
    await vi.waitFor(() => expect(tall.close).toHaveBeenCalledOnce());
    expect(send).not.toHaveBeenCalled();
    first.resolve(wide);
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const [result, transfer] = send.mock.calls[0];
    expect(result).toEqual({
      id: 7, bitmap: packed, entries: expect.arrayContaining([
        { index: 0, sx: 0, sy: 0, width: 64, height: 32 },
        { index: 2, sx: 0, sy: 64, width: 32, height: 64 },
      ])
    });
    expect(result.entries).toHaveLength(2);
    expect(transfer).toEqual([packed]);
    expect(draws).toEqual([[tall, 0, 64, 32, 64], [wide, 0, 0, 64, 32]]);
    expect(wide.close).toHaveBeenCalledOnce();
    expect(tall.close).toHaveBeenCalledOnce();
  });
});
