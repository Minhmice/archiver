import { ThumbnailDecoder } from "./thumbnailDecoder";

const COLUMNS = 8;
const SLOTS = COLUMNS ** 2;
const BATCH_SIZE = 32;
const CONCURRENCY = 2;
const OVERVIEW_CONCURRENCY = 4;

type State = "idle" | "loading" | "ready" | "missing" | "blocked";
export interface ThumbnailRequest { id: string; version: string }
interface Page { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; free: number[] }
interface Entry extends ThumbnailRequest {
  state: State;
  page?: Page;
  slot?: number;
  image?: Thumbnail;
  used: number;
}
interface Batch { controller: AbortController; entries: Entry[] }
export interface Thumbnail {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface AtlasOptions {
  tile?: number;
  maxPages?: number;
  decoder?: ThumbnailDecoder;
  detail?: Map<string, ThumbnailRequest>;
  seedDetail?: (request: ThumbnailRequest, image: ImageBitmap, sx: number, sy: number, width: number, height: number) => void;
  onContextLost?: () => void;
}

// Each atlas belongs to one mounted project and never stores originals or object URLs.
export class ThumbnailAtlas {
  private readonly entries = new Map<string, Entry>();
  private readonly pages: Page[] = [];
  private readonly active = new Set<Batch>();
  private wanted = new Map<string, string>();
  private priorityIds = new Set<string>();
  private disposed = false;
  private clock = 0;
  private readonly decoder: ThumbnailDecoder;
  private readonly tile: number;
  private readonly maxPages: number;

  constructor(
    private readonly projectId: string,
    private readonly onChange: () => void,
    private readonly onDenied: () => void,
    private readonly priority: readonly ThumbnailRequest[] = [],
    private readonly options: AtlasOptions = {},
  ) {
    this.decoder = options.decoder ?? new ThumbnailDecoder();
    this.tile = options.tile ?? 64;
    this.maxPages = options.maxPages ?? 16;
  }

  sync(requests: readonly ThumbnailRequest[]) {
    if (this.disposed) return;
    const wanted = new Map(requests.map(({ id, version }) => [id, version]));
    this.wanted = wanted;
    for (const [id, entry] of this.entries) {
      if (wanted.has(id) && wanted.get(id) !== entry.version) this.remove(entry);
      else if (!wanted.has(id) && entry.state !== "ready") this.entries.delete(id);
    }
    for (const [id, version] of wanted) {
      if (!this.entries.has(id)) this.entries.set(id, { id, version, state: "idle", used: 0 });
    }
    for (const batch of this.active) {
      if (!batch.entries.some(entry => this.isWanted(entry))) batch.controller.abort();
    }
    this.reprioritize();
  }

  reprioritize() {
    if (this.disposed) return;
    this.priorityIds = new Set(this.priority.map(({ id }) => id));
    // Replace nonvisible tiles first when the page budget is exhausted.
    let available = (this.maxPages - this.pages.length) * SLOTS;
    let reusable = 0;
    for (const page of this.pages) available += page.free.length;
    for (const entry of this.entries.values()) {
      if (entry.state !== "ready") continue;
      if (!this.wanted.has(entry.id)) available++;
      else if (!this.priorityIds.has(entry.id)) reusable++;
    }
    for (const { id } of this.priority) {
      const entry = this.entries.get(id);
      if (entry?.state === "blocked" && available + reusable > 0) {
        entry.state = "idle";
        if (available > 0) available--; else reusable--;
      }
    }
    for (const [id] of this.wanted) {
      const entry = this.entries.get(id);
      if (available > 0 && entry?.state === "blocked") { entry.state = "idle"; available--; }
    }
    this.pump();
  }

  get(id: string, version: string): Thumbnail | undefined {
    const entry = this.entries.get(id);
    if (!entry || entry.version !== version || entry.state !== "ready" || !entry.image) return;
    entry.used = ++this.clock;
    return entry.image;
  }

  isMissing(id: string, version: string) {
    const entry = this.entries.get(id);
    return entry?.version === version && entry.state === "missing";
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const { controller } of this.active) controller.abort();
    this.active.clear();
    this.entries.clear();
    this.wanted.clear();
    this.priorityIds.clear();
    if (!this.options.decoder) this.decoder.dispose();
    for (const { canvas } of this.pages) {
      if (this.options.onContextLost) canvas.removeEventListener("contextlost", this.options.onContextLost);
      canvas.width = canvas.height = 0;
    }
    this.pages.length = 0;
  }

  private isWanted(entry: Entry) {
    return !this.disposed && this.entries.get(entry.id) === entry && this.wanted.get(entry.id) === entry.version;
  }

  private remove(entry: Entry, retain = false) {
    if (entry.page && entry.slot !== undefined) {
      const x = (entry.slot % COLUMNS) * this.tile;
      const y = Math.floor(entry.slot / COLUMNS) * this.tile;
      entry.page.context.clearRect(x, y, this.tile, this.tile);
      entry.page.free.push(entry.slot);
    }
    if (retain) {
      entry.state = "blocked";
      entry.page = undefined;
      entry.slot = undefined;
      entry.image = undefined;
    } else this.entries.delete(entry.id);
  }

  private reserve(incoming: Entry): { page: Page; slot: number } | undefined {
    let page = this.pages.find(candidate => candidate.free.length > 0);
    if (!page && this.pages.length < this.maxPages) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = COLUMNS * this.tile;
      const context = canvas.getContext("2d");
      if (!context) { this.options.onContextLost?.(); return; }
      if (this.options.onContextLost) canvas.addEventListener("contextlost", this.options.onContextLost);
      page = { canvas, context, free: Array.from({ length: SLOTS }, (_, i) => SLOTS - i - 1) };
      this.pages.push(page);
    }
    if (!page) {
      let oldest: Entry | undefined;
      for (const entry of this.entries.values()) {
        const reusable = !this.wanted.has(entry.id) || (this.priorityIds.has(incoming.id) && !this.priorityIds.has(entry.id));
        if (entry.state === "ready" && reusable && (!oldest || entry.used < oldest.used)) oldest = entry;
      }
      if (!oldest) return;
      page = oldest.page;
      this.remove(oldest, this.wanted.has(oldest.id));
    }
    const slot = page?.free.pop();
    return page && slot !== undefined ? { page, slot } : undefined;
  }

  private pump() {
    // Hide network latency behind decoding, without expanding the compact or detail budgets.
    const overview = this.tile > 32 && this.tile <= 64 && this.wanted.size >= 256 && !this.options.detail?.size;
    const limit = overview ? OVERVIEW_CONCURRENCY : CONCURRENCY;
    while (!this.disposed && this.active.size < limit) {
      const entries: Entry[] = [];
      for (const { id, version } of this.priority) {
        const entry = this.entries.get(id);
        if (entry?.state === "idle" && entry.version === version && this.isWanted(entry)) {
          entry.state = "loading";
          entries.push(entry);
        }
        if (entries.length === BATCH_SIZE) break;
      }
      if (entries.length < BATCH_SIZE) {
        for (const [id] of this.wanted) {
          const entry = this.entries.get(id);
          if (entry?.state === "idle") { entry.state = "loading"; entries.push(entry); }
          if (entries.length === BATCH_SIZE) break;
        }
      }
      if (!entries.length) return;
      const batch = { entries, controller: new AbortController() };
      this.active.add(batch);
      void this.load(entries, batch.controller.signal).catch(() => {
        this.markMissing(entries);
      }).finally(() => {
        this.active.delete(batch);
        this.pump();
      });
    }
  }

  private markMissing(entries: readonly Entry[]) {
    let changed = false;
    for (const entry of entries) {
      if (this.isWanted(entry) && entry.state === "loading") { entry.state = "missing"; changed = true; }
    }
    if (changed) this.onChange();
  }

  // A detail tile can borrow the overview decode until its owner closes the bitmap.
  seed(request: ThumbnailRequest, bitmap: ImageBitmap, sx: number, sy: number, w: number, h: number) {
    if (this.disposed) return;
    const previous = this.entries.get(request.id);
    if (previous?.version === request.version) return;
    if (previous) this.remove(previous);
    const entry: Entry = { id: request.id, version: request.version, state: "idle", used: 0 };
    if (this.drawTile(entry, bitmap, sx, sy, w, h)) this.entries.set(entry.id, entry);
  }

  private drawTile(entry: Entry, bitmap: ImageBitmap, sx: number, sy: number, w: number, h: number) {
    const target = this.reserve(entry);
    if (!target) return false;
    const scale = this.tile / Math.max(w, h);
    const width = Math.max(1, Math.round(w * scale));
    const height = Math.max(1, Math.round(h * scale));
    const x = (target.slot % COLUMNS) * this.tile;
    const y = Math.floor(target.slot / COLUMNS) * this.tile;
    target.page.context.drawImage(bitmap, sx, sy, w, h, x, y, width, height);
    entry.state = "ready";
    entry.page = target.page;
    entry.slot = target.slot;
    entry.image = { canvas: target.page.canvas, x, y, width, height };
    entry.used = ++this.clock;
    return true;
  }

  private async load(input: readonly Entry[], signal: AbortSignal): Promise<void> {
    const entries = input.filter(entry => this.isWanted(entry));
    if (!entries.length || signal.aborted) return;
    const detail = this.options.detail;
    const size = this.tile > 64 || (detail?.size && entries.some(e => detail.has(e.id))) ? 128 : 64;
    const response = await fetch(`/api/projects/${encodeURIComponent(this.projectId)}/thumbnails`, {
      method: "POST", credentials: "include", signal,
      headers: { "Content-Type": "application/json", "X-Vault-Request": "1" },
      body: JSON.stringify({ assetIds: entries.map(entry => entry.id), size }),
    });
    if (signal.aborted || this.disposed) return;
    if (response.status === 401 || response.status === 403 || response.status === 404) {
      this.dispose();
      this.onDenied();
      return;
    }
    if (response.status === 413 && entries.length > 1) {
      const middle = Math.floor(entries.length / 2);
      await this.load(entries.slice(0, middle), signal);
      await this.load(entries.slice(middle), signal);
      return;
    }
    if (!response.ok) { this.markMissing(entries); return; }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (signal.aborted || this.disposed) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const parts: Entry[] = [];
    const blobs: Blob[] = [];
    const seen = new Set<number>();
    let offset = 0;
    while (offset < bytes.length) {
      if (bytes.length - offset < 8) throw new Error("Invalid thumbnail frame");
      const index = view.getUint32(offset);
      const length = view.getUint32(offset + 4);
      offset += 8;
      if (index >= entries.length || seen.has(index) || !length || length > bytes.length - offset) throw new Error("Invalid thumbnail frame");
      seen.add(index);
      if (this.isWanted(entries[index])) {
        parts.push(entries[index]);
        blobs.push(new Blob([bytes.subarray(offset, offset + length)]));
      }
      offset += length;
    }
    if (parts.length) await this.decoder.decode(blobs, size, signal, (index, bitmap, sx, sy, w, h) => {
      const entry = parts[index];
      if (signal.aborted || !this.isWanted(entry)) return;
      if (!this.drawTile(entry, bitmap, sx, sy, w, h)) { entry.state = "blocked"; return; }
      if (size === 128 && detail?.get(entry.id)?.version === entry.version) {
        this.options.seedDetail?.(entry, bitmap, sx, sy, w, h);
      }
      this.onChange();
    });
    this.markMissing(entries);
  }
}
