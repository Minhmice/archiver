import type { DecodeRequest, DecodeResponse } from "./thumbnail.worker";

const BATCH_SIZE = 32;
type Consumer = (index: number, image: ImageBitmap, sx: number, sy: number, width: number, height: number) => void;
interface Job {
  blobs: Blob[];
  tile: number;
  signal: AbortSignal;
  consume?: Consumer;
  offset: number;
  batchId: number;
  batchSize: number;
  settled: boolean;
  abort: () => void;
  resolve: () => void;
  reject: (reason: unknown) => void;
}

// ImageBitmaps are borrowed only during consume; this decoder closes them afterwards.
export class ThumbnailDecoder {
  private worker: Worker | null = null;
  private workerDisabled = false;
  private disposed = false;
  private active: Job | null = null;
  private readonly pending: Job[] = [];
  private nextId = 0;
  private nativeDecodes = 0;
  private cancelIdle: (() => void) | undefined;

  async decode(blobs: Blob[], tile: number, signal: AbortSignal, consume: Consumer): Promise<void> {
    if (this.disposed || signal.aborted || !blobs.length) return;
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const job: Job = {
      blobs, tile, signal, consume, offset: 0, batchId: 0, batchSize: 0,
      settled: false, abort: () => this.cancel(job), resolve, reject,
    };
    signal.addEventListener("abort", job.abort, { once: true });
    this.pending.push(job);
    this.pump();
    return promise;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const job of this.pending.splice(0)) this.settle(job);
    if (this.active) this.settle(this.active);
    this.releaseWorker();
    this.active = null;
  }

  private settle(job: Job, error?: { reason: unknown }) {
    if (job.settled) return;
    job.settled = true;
    job.signal.removeEventListener("abort", job.abort);
    job.blobs = [];
    job.consume = undefined;
    if (error) job.reject(error.reason);
    else job.resolve();
  }

  private cancel(job: Job) {
    this.settle(job);
    if (this.active === job) {
      this.releaseWorker();
      this.active = null;
      this.pump();
      return;
    }
    const index = this.pending.indexOf(job);
    if (index !== -1) this.pending.splice(index, 1);
  }

  private releaseWorker() {
    this.cancelIdle?.();
    this.cancelIdle = undefined;
    this.worker?.terminate();
    this.worker = null;
  }

  private pump() {
    if (this.disposed || this.active) return;
    if (this.workerDisabled && this.nativeDecodes >= 2) return;
    const job = this.pending.shift();
    if (!job) {
      if (this.worker && !this.cancelIdle) {
        // Legacy boards can take several hundred ms to generate the next batch.
        const timer = setTimeout(() => this.releaseWorker(), 650);
        this.cancelIdle = () => clearTimeout(timer);
      }
      return;
    }
    this.cancelIdle?.();
    this.cancelIdle = undefined;
    this.active = job;
    this.send(job);
  }

  warm() {
    if (!this.disposed && !this.workerDisabled && !this.worker) {
      try {
        const worker = new Worker(new URL("./thumbnail.worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = (event: MessageEvent<DecodeResponse>) => this.receive(worker, event.data);
        worker.onerror = event => { event.preventDefault(); this.failWorker(worker); };
        worker.onmessageerror = () => this.failWorker(worker);
        this.worker = worker;
        if (!this.active) this.pump();
      } catch {
        this.workerDisabled = true;
      }
    }
  }

  private send(job: Job) {
    this.warm();
    const worker = this.worker;
    if (!worker) {
      void this.decodeNative(job);
      return;
    }
    const blobs = job.blobs.length <= BATCH_SIZE ? job.blobs : job.blobs.slice(job.offset, job.offset + BATCH_SIZE);
    job.batchId = ++this.nextId;
    job.batchSize = blobs.length;
    const request: DecodeRequest = { id: job.batchId, blobs, tile: job.tile };
    try { worker.postMessage(request); }
    catch { this.failWorker(worker); }
  }

  private receive(worker: Worker, response: DecodeResponse) {
    const job = this.active;
    if (worker !== this.worker || !job || job.batchId !== response.id) {
      response.bitmap?.close();
      return;
    }
    if (response.failed) {
      response.bitmap?.close();
      this.failWorker(worker);
      return;
    }
    try {
      if (response.bitmap) {
        for (const entry of response.entries) {
          if (job.settled) break;
          job.consume?.(job.offset + entry.index, response.bitmap, entry.sx, entry.sy, entry.width, entry.height);
        }
      }
    } catch (reason) {
      this.settle(job, { reason });
    } finally {
      response.bitmap?.close();
    }
    if (this.active !== job) return;
    if (!job.settled) {
      job.offset += job.batchSize;
      if (job.offset === job.blobs.length) this.settle(job);
    }
    if (job.settled) {
      this.active = null;
      this.pump();
    } else {
      this.send(job);
    }
  }

  private failWorker(worker: Worker) {
    if (worker !== this.worker) return;
    this.releaseWorker();
    this.workerDisabled = true;
    if (this.active && !this.active.settled) void this.decodeNative(this.active);
  }

  private async decodeNative(job: Job) {
    this.nativeDecodes++;
    try {
      while (!job.settled && job.offset < job.blobs.length) {
        const index = job.offset++;
        let image: ImageBitmap;
        try { image = await createImageBitmap(job.blobs[index]); }
        catch { continue; }
        try {
          if (!job.settled) job.consume?.(index, image, 0, 0, image.width, image.height);
        } finally { image.close(); }
      }
      this.settle(job);
    } catch (reason) {
      this.settle(job, { reason });
    } finally {
      this.nativeDecodes--;
      if (this.active === job) this.active = null;
      this.pump();
    }
  }
}
