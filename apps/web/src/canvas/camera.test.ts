import { describe, expect, it } from "vitest";
import {
  cameraToWorld,
  findFreePlacement,
  reconcileCoordinates,
  selectVisibleItems,
  worldToScreen,
  zoomAt,
} from "./camera";
import type { BoardItem, Bounds, Point, SpatialIndex } from "./types";

const item = (id: string, x: number, y: number, width: number, height: number): BoardItem => ({
  id,
  x,
  y,
  width,
  height,
});

const indexOf = (items: BoardItem[]): SpatialIndex => ({
  search(bounds: Bounds) {
    return items.filter(
      (candidate) =>
        candidate.x < bounds.maxX &&
        candidate.x + candidate.width > bounds.minX &&
        candidate.y < bounds.maxY &&
        candidate.y + candidate.height > bounds.minY,
    );
  },
});

describe("canvas camera helpers", () => {
  it("round-trips screen and world coordinates", () => {
    const camera = { x: 120, y: -40, zoom: 1.5 };
    const world = { x: 80, y: 32 };
    expect(cameraToWorld(worldToScreen(world, camera), camera)).toEqual(world);
  });

  it("zooms around pointer without moving its world point", () => {
    const camera = { x: 10, y: 20, zoom: 1 };
    const pointer = { x: 400, y: 240 };
    const next = zoomAt(camera, pointer, 2);
    expect(cameraToWorld(pointer, next)).toEqual(cameraToWorld(pointer, camera));
    expect(next.zoom).toBe(2);
  });

  it("finds a gap for mixed aspect cards without overlap", () => {
    const placed = [item("wide", 0, 0, 420, 120), item("tall", 0, 150, 120, 420)];
    const placement = findFreePlacement(indexOf(placed), { x: 0, y: 0 }, { width: 260, height: 180 });
    expect(indexOf(placed).search({ minX: placement.x, minY: placement.y, maxX: placement.x + 260, maxY: placement.y + 180 })).toHaveLength(0);
  });

  it("culls items outside viewport while keeping edge intersections", () => {
    const items = [item("inside", 20, 20, 80, 80), item("edge", 95, 95, 20, 20), item("outside", 120, 120, 20, 20)];
    expect(selectVisibleItems(items, { x: 0, y: 0, width: 100, height: 100 }).map(({ id }) => id)).toEqual(["inside", "edge"]);
  });

  it("reconciles optimistic coordinates with authoritative revisions", () => {
    const local = [item("a", 10, 12, 100, 80), item("b", 30, 40, 100, 80)];
    const server = [
      { ...item("a", 40, 52, 100, 80), revision: 4 },
      { ...item("b", 30, 40, 100, 80), revision: 3 },
    ];
    expect(reconcileCoordinates(local, server)).toEqual([
      { ...local[0], x: 40, y: 52, revision: 4 },
      { ...local[1], revision: 3 },
    ]);
  });
});
