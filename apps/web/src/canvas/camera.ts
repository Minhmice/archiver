import type { BoardItem, Bounds, Camera, Point, Size, SpatialIndex, Viewport } from "./types";

const MIN_ZOOM = Number.EPSILON;
const MAX_ZOOM = 1 / Number.EPSILON;

export function isValidCamera(camera: Camera): boolean {
  return Number.isFinite(camera.x) && Math.abs(camera.x) <= Number.MAX_SAFE_INTEGER &&
    Number.isFinite(camera.y) && Math.abs(camera.y) <= Number.MAX_SAFE_INTEGER &&
    Number.isFinite(camera.zoom) && camera.zoom >= MIN_ZOOM && camera.zoom <= MAX_ZOOM;
}

export function worldToScreen(point: Point, camera: Camera): Point {
  return {
    x: (point.x - camera.x) * camera.zoom,
    y: (point.y - camera.y) * camera.zoom,
  };
}

export function cameraToWorld(point: Point, camera: Camera): Point {
  return {
    x: point.x / camera.zoom + camera.x,
    y: point.y / camera.zoom + camera.y,
  };
}

export function zoomAt(camera: Camera, pointer: Point, factor: number): Camera {
  if (!isValidCamera(camera) || !Number.isFinite(pointer.x) || !Number.isFinite(pointer.y) ||
    !Number.isFinite(factor) || factor <= 0 || factor === 1) return camera;
  const zoom = camera.zoom * factor;
  if (!Number.isFinite(zoom) || zoom < MIN_ZOOM || zoom > MAX_ZOOM) return camera;
  const before = cameraToWorld(pointer, camera);
  const next = { zoom, x: before.x - pointer.x / zoom, y: before.y - pointer.y / zoom };
  return isValidCamera(next) ? next : camera;
}

export function fitCamera(bounds: Bounds, size: Size, padding = 32): Camera {
  const fallback = { x: 0, y: 0, zoom: 1 };
  const { minX, minY, maxX, maxY } = bounds;
  if (![minX, minY, maxX, maxY, size.width, size.height, padding].every(Number.isFinite) ||
    maxX < minX || maxY < minY || size.width <= 0 || size.height <= 0) return fallback;
  const inset = Math.max(0, Math.min(padding, (Math.min(size.width, size.height) - 1) / 2));
  const width = maxX - minX;
  const height = maxY - minY;
  const zoom = width === 0 && height === 0 ? 1 : Math.min(
    width ? (size.width - 2 * inset) / width : Infinity,
    height ? (size.height - 2 * inset) / height : Infinity,
  );
  const camera = { x: minX + width / 2 - size.width / (2 * zoom), y: minY + height / 2 - size.height / (2 * zoom), zoom };
  return isValidCamera(camera) ? camera : fallback;
}

export function findFreePlacement(index: SpatialIndex, origin: Point, size: Size): Point {
  const gap = 24;
  const stepX = Math.max(size.width + gap, 240);
  const stepY = Math.max(size.height + gap, 180);
  for (let ring = 0; ring < 100; ring += 1) {
    const count = ring === 0 ? 1 : ring * 8;
    for (let leg = 0; leg < count; leg += 1) {
      const point = ring === 0 ? origin : { x: origin.x + Math.round(Math.cos((leg / count) * Math.PI * 2) * ring) * stepX, y: origin.y + Math.round(Math.sin((leg / count) * Math.PI * 2) * ring) * stepY };
      const collisions = index.search({ minX: point.x, minY: point.y, maxX: point.x + size.width, maxY: point.y + size.height });
      if (collisions.length === 0) return point;
    }
  }
  return origin;
}

export function selectVisibleItems(items: BoardItem[], viewport: Viewport): BoardItem[] {
  const maxX = viewport.x + viewport.width;
  const maxY = viewport.y + viewport.height;
  return items.filter(
    (item) => item.x < maxX && item.x + item.width > viewport.x && item.y < maxY && item.y + item.height > viewport.y,
  );
}

export function reconcileCoordinates<T extends BoardItem>(local: T[], server: Array<Pick<T, "id" | "x" | "y" | "revision">>): T[] {
  const authoritative = new Map(server.map((item) => [item.id, item]));
  return local.map((item) => {
    const update = authoritative.get(item.id);
    return update ? { ...item, x: update.x, y: update.y, revision: update.revision } : item;
  });
}
