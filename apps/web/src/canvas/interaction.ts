import { zoomAt } from './camera';
import type { Bounds, Camera, Point, Size } from './types';

export function visibleSelection(ids: string[], matches: ReadonlyMap<string, unknown>) {
  return ids.every(id => matches.has(id)) ? ids : ids.filter(id => matches.has(id));
}

export function dragSelection(ids: string[], id: string, shift: boolean) {
  if (ids.includes(id)) return ids;
  return shift ? [...ids, id] : [id];
}

export function clickSelection(ids: string[], id: string, shift: boolean) {
  if (!shift) return [id];
  return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
}

export function needsOverview(previous: boolean, count: number, projectedWidth: number) {
  return count > 0 && (previous ? count > 72 || projectedWidth < 112 : count > 112 || projectedWidth < 84);
}

// Keep three CSS pixels on each edge for the outer selection stroke.
export function overviewAnchor(bounds: Bounds, size: Size, zoom: number): Camera | null {
  const width = (bounds.maxX - bounds.minX) * zoom, height = (bounds.maxY - bounds.minY) * zoom;
  if (width < 0 || height < 0 || width + 6 > size.width || height + 6 > size.height) return null;
  return { x: bounds.minX - (size.width - width) / (2 * zoom), y: bounds.minY - (size.height - height) / (2 * zoom), zoom };
}

export function pinchCamera(camera: Camera, from: Point, to: Point, factor: number): Camera {
  const next = zoomAt(camera, from, factor);
  return { x: next.x + (from.x - to.x) / next.zoom, y: next.y + (from.y - to.y) / next.zoom, zoom: next.zoom };
}
