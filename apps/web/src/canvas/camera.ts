import type { BoardItem, Camera, Point, Size, SpatialIndex, Viewport } from "./types";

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
  const nextZoom = Math.min(4, Math.max(0.15, camera.zoom * factor));
  const before = cameraToWorld(pointer, camera);
  return {
    zoom: nextZoom,
    x: before.x - pointer.x / nextZoom,
    y: before.y - pointer.y / nextZoom,
  };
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
