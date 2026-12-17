import { useLayoutEffect, useRef } from "react";
import type { BoardItem } from "../api";
import type { Camera, Point } from "./types";
import { ThumbnailAtlas, type ThumbnailRequest } from "./atlas";
import { ThumbnailDecoder } from "./thumbnailDecoder";

// Always reserve 16 pages (1,024 placements); shrink pixels, not the number of images.
const compact = { tile: 32, detailPages: 1, pixels: 1_500_000 };
const balanced = { tile: 48, detailPages: 4, pixels: 3_200_000 };
const full = { tile: 56, detailPages: 8, pixels: 5_000_000 };

function heapConstrained() {
  // Optional Chromium hint only. It cannot measure GPU allocations or system RAM.
  const heap = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  return !!heap && heap.jsHeapSizeLimit > 0 && heap.usedJSHeapSize >= heap.jsHeapSizeLimit * 0.8;
}

interface OverviewProps {
  projectId: string;
  items: readonly BoardItem[];
  camera: Camera;
  targetZoom?: number;
  width: number;
  height: number;
  selected: ReadonlySet<string>;
  hoverId: string | null;
  offsets: ReadonlyMap<string, Point>;
  onDenied: () => void;
  onReady: () => void;
}

interface Runtime {
  atlas: ThumbnailAtlas | null;
  frame: number | null;
  ready: boolean;
  paused: boolean;
  disposed: boolean;
  denied: boolean;
  cachedRequests: WeakMap<BoardItem, ThumbnailRequest>;
  visible: ThumbnailRequest[];
  overscan: ThumbnailRequest[];
  requests: ThumbnailRequest[];
  lastRequests: ThumbnailRequest[];
  lastVisible: ThumbnailRequest[];
  schedule: () => void;
}

export function Overview(props: OverviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  const runtime = useRef<Runtime | null>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const state: Runtime = {
      atlas: null, frame: null, ready: false, paused: false, disposed: false, denied: false,
      cachedRequests: new WeakMap(), visible: [], overscan: [], requests: [], lastRequests: [], lastVisible: [], schedule: () => { },
    };
    runtime.current = state;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
    let budget = heapConstrained() || memory <= 2 ? compact : memory >= 8 ? full : balanced;
    let decoder: ThumbnailDecoder | undefined;
    let contextLost = false;
    let lastHeapCheck = 0;
    let recoveryPending = false;
    let detail: ThumbnailAtlas | null = null;
    let detailTimer: number | undefined;
    const large = new Map<string, ThumbnailRequest>();
    const detailAtlas = () => {
      detail ??= new ThumbnailAtlas(props.projectId, state.schedule, denied, [], {
        tile: 128, maxPages: budget.detailPages, decoder, onContextLost: atlasLost,
      });
      return detail;
    };
    const releaseDetail = () => {
      clearTimeout(detailTimer);
      detail?.dispose();
      detail = null;
    };

    const clear = () => {
      if (state.frame !== null) cancelAnimationFrame(state.frame);
      state.frame = null;
      releaseDetail();
      large.clear();
      state.atlas?.dispose();
      state.atlas = null;
      decoder?.dispose();
      decoder = undefined;
      state.lastRequests = [];
      state.lastVisible = [];
      canvas.dataset.loaded = "0";
      canvas.width = 0;
      canvas.height = 0;
    };
    const denied = () => {
      if (state.disposed) return;
      state.denied = true;
      state.paused = true;
      clear();
      latest.current.onDenied();
    };
    const start = () => {
      if (state.disposed || state.denied || contextLost || document.visibilityState === "hidden" || state.atlas) return;
      state.paused = false;
      decoder = new ThumbnailDecoder();
      if (latest.current.targetZoom && latest.current.items.length > 112) decoder.warm();
      state.atlas = new ThumbnailAtlas(props.projectId, state.schedule, denied, state.visible, {
        tile: budget.tile, decoder, detail: large, onContextLost: atlasLost,
        seedDetail: (entry, bitmap, sx, sy, w, h) => detailAtlas().seed(entry, bitmap, sx, sy, w, h),
      });
      state.schedule();
    };
    const atlasLost = () => {
      if (state.disposed || state.paused) return;
      state.paused = true;
      budget = compact;
      clear();
      // Allow one recovery even on a compact device, never loop on failed allocations.
      if (!recoveryPending) {
        recoveryPending = true;
        start();
      }
    };
    const lost = () => {
      contextLost = true;
      state.paused = true;
      budget = compact;
      clear();
    };
    const restored = () => {
      contextLost = false;
      start();
    };
    let lastCamera: Camera | undefined;
    let lastDpr = 0;
    let lastReadyForDetail = 0;
    let lastItems: readonly BoardItem[] | undefined;
    const draw = () => {
      state.frame = null;
      if (state.disposed || state.paused || !state.atlas) return;
      const { items, camera, targetZoom, width, height, offsets, selected, hoverId } = latest.current;
      if (width <= 0 || height <= 0) {
        if (canvas.width || canvas.height) {
          canvas.width = canvas.height = 0;
          canvas.dataset.loaded = canvas.dataset.total = "0";
          releaseDetail();
          large.clear();
          if (budget === compact) {
            clear();
            start();
          } else state.atlas.sync([]);
          state.lastRequests = [];
          state.lastVisible = [];
          state.visible.length = state.overscan.length = state.requests.length = 0;
        }
        return;
      }
      const now = performance.now();
      if (budget !== compact && now - lastHeapCheck >= 1000) {
        lastHeapCheck = now;
        if (heapConstrained()) {
          // Keep the visible base tiles until the next mount; avoid reloading during pressure.
          budget = compact;
          releaseDetail();
        }
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(budget.pixels / (width * height)));
      const pixelsWide = Math.max(1, Math.ceil(width * dpr));
      const pixelsHigh = Math.max(1, Math.ceil(height * dpr));
      if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
      if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // The rounded-up backing store can expose a stale last row or column when translated.
      ctx.clearRect(0, 0, pixelsWide / dpr, pixelsHigh / dpr);
      const { visible, overscan, requests } = state;
      visible.length = 0;
      overscan.length = 0;
      requests.length = 0;
      large.clear();
      let readyForDetail = 0;
      let loaded = 0;
      let total = 0;
      for (const item of items) {
        if (item.deletedAt) continue;
        const point = offsets.get(item.id) ?? item;
        const x = (point.x - camera.x) * camera.zoom;
        const y = (point.y - camera.y) * camera.zoom;
        const w = item.width * camera.zoom;
        const h = item.height * camera.zoom;
        let request: ThumbnailRequest | undefined;
        let image;
        if (item.thumbnailUrl) {
          request = state.cachedRequests.get(item);
          if (!request) {
            request = { id: item.assetId, version: `${item.status}\0${item.thumbnailUrl}` };
            state.cachedRequests.set(item, request);
          }
          const inside = x < width && x + w > 0 && y < height && y + h > 0;
          (inside ? visible : overscan).push(request);
          if (inside && Math.max(item.width, item.height) * (targetZoom ?? camera.zoom) * dpr > 64 && large.size < budget.detailPages * 64) {
            large.set(request.id, request);
          }
          requests.push(request);
          total++;
          image = detail?.get(request.id, request.version) ?? state.atlas.get(request.id, request.version);
          if (image) {
            loaded++;
            if (large.has(request.id)) readyForDetail++;
          }
        }
        if (x >= width || x + w <= 0 || y >= height || y + h <= 0 || w <= 0 || h <= 0) continue;
        if (w < 45 && !selected.has(item.id) && hoverId !== item.id && !item.pendingDelete) {
          ctx.fillStyle = image ? "#ffffff" : "#eef0f3";
          ctx.fillRect(x, y, w, h);
          if (image) {
            const scale = Math.min(w / image.width, h / image.height);
            const drawWidth = image.width * scale;
            const drawHeight = image.height * scale;
            ctx.drawImage(image.canvas, image.x, image.y, image.width, image.height, x + (w - drawWidth) / 2, y + (h - drawHeight) / 2, drawWidth, drawHeight);
          }
          continue;
        }
        const radius = Math.min(16 * camera.zoom, w / 2, h / 2);
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, radius);
        ctx.fillStyle = image ? "#ffffff" : "#eef0f3";
        ctx.fill();
        ctx.save();
        ctx.clip();
        if (item.pendingDelete) { ctx.globalAlpha = 0.55; ctx.filter = "grayscale(1)"; }
        if (image) {
          const scale = Math.min(w / image.width, h / image.height);
          const drawWidth = image.width * scale;
          const drawHeight = image.height * scale;
          ctx.drawImage(image.canvas, image.x, image.y, image.width, image.height, x + (w - drawWidth) / 2, y + (h - drawHeight) / 2, drawWidth, drawHeight);
        } else if (w >= 48 && h >= 24) {
          const missing = request && state.atlas.isMissing(request.id, request.version);
          ctx.fillStyle = missing || item.status === "failed" ? "#cf202f" : "#5b616e";
          ctx.font = `${Math.min(12, Math.max(9, 12 * camera.zoom))}px Inter, sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          const label = missing || item.status === "failed" ? "Failed" : item.status === "fetching" ? "Fetching" : item.thumbnailUrl ? "Loading" : "Source only";
          ctx.fillText(label, x + w / 2, y + h / 2, Math.max(0, w - 8));
        }
        ctx.restore();
        ctx.lineWidth = 1;
        ctx.strokeStyle = "#dee1e6";
        ctx.stroke();
        if (item.pendingDelete) {
          ctx.save();
          ctx.strokeStyle = "#cf202f"; ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]); ctx.stroke();
          ctx.restore();
          if (w >= 96 && h >= 30) {
            ctx.fillStyle = "#ffffff"; ctx.fillRect(x + 5, y + 5, 86, 18);
            ctx.fillStyle = "#cf202f"; ctx.font = "10px Inter, sans-serif";
            ctx.textAlign = "left"; ctx.textBaseline = "middle";
            ctx.fillText("Pending deletion", x + 8, y + 14, 80);
          }
        }
        if (selected.has(item.id) || hoverId === item.id) {
          ctx.beginPath();
          const inset = selected.has(item.id) ? 2 : 1;
          ctx.roundRect(x - inset, y - inset, w + inset * 2, h + inset * 2, radius + inset);
          ctx.strokeStyle = selected.has(item.id) ? "#0052ff" : "#7c828a";
          ctx.lineWidth = selected.has(item.id) ? 2 : 1;
          ctx.stroke();
        }
      }
      if (loaded > 0 && loaded === total) recoveryPending = false;
      canvas.dataset.loaded = String(loaded);
      canvas.dataset.total = String(total);
      let changed = requests.length !== state.lastRequests.length;
      for (let i = 0; !changed && i < requests.length; i++) {
        const current = requests[i];
        const previous = state.lastRequests[i];
        changed = current.id !== previous.id || current.version !== previous.version;
      }
      let priorityChanged = visible.length !== state.lastVisible.length;
      for (let i = 0; !priorityChanged && i < visible.length; i++) {
        priorityChanged = visible[i].id !== state.lastVisible[i].id || visible[i].version !== state.lastVisible[i].version;
      }
      if (priorityChanged) state.lastVisible = visible.slice();
      if (changed) {
        state.lastRequests = requests.slice();
        state.atlas.sync([...visible, ...overscan]);
      } else if (priorityChanged) state.atlas.reprioritize();
      // A 64px request can finish after the camera has already settled at a closer zoom.
      if (changed || priorityChanged || camera !== lastCamera || items !== lastItems || dpr !== lastDpr || readyForDetail !== lastReadyForDetail) {
        lastReadyForDetail = readyForDetail;
        lastCamera = camera;
        lastItems = items;
        lastDpr = dpr;
        clearTimeout(detailTimer);
        // Reuse live decodes during motion; defer extra requests until zoom settles.
        detailTimer = window.setTimeout(() => {
          if (!large.size) { releaseDetail(); return; }
          // Only refetch tiles already decoded at low resolution before this zoom.
          const ready: ThumbnailRequest[] = [];
          for (const request of large.values()) {
            if (state.atlas?.get(request.id, request.version)) ready.push(request);
          }
          if (ready.length) detailAtlas().sync(ready);
        }, 160);
      }
      if (!state.ready) { state.ready = true; latest.current.onReady(); }
    };
    state.schedule = () => {
      if (!state.disposed && !state.paused && state.frame === null) state.frame = requestAnimationFrame(draw);
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") { state.paused = true; clear(); }
      else start();
    };
    const reconnect = () => {
      if (state.denied) return;
      state.paused = true;
      clear();
      start();
    };
    canvas.addEventListener("contextlost", lost);
    canvas.addEventListener("contextrestored", restored);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", reconnect);
    start();
    return () => {
      state.disposed = true;
      canvas.removeEventListener("contextlost", lost);
      canvas.removeEventListener("contextrestored", restored);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", reconnect);
      clear();
      if (runtime.current === state) runtime.current = null;
    };
  }, [props.projectId]);

  useLayoutEffect(() => { latest.current = props; });
  useLayoutEffect(() => {
    if (props.width && props.height || canvasRef.current?.width) runtime.current?.schedule();
  }, [props.projectId, props.items, props.camera, props.targetZoom, props.width, props.height, props.selected, props.hoverId, props.offsets]);

  return <canvas ref={canvasRef} aria-hidden="true" style={{ position: "absolute", inset: 0, width: props.width, height: props.height, pointerEvents: "none" }} />;
}
