import { describe, expect, it } from "vitest";
import {
  cameraToWorld,
  fitCamera,
  findFreePlacement,
  reconcileCoordinates,
  selectVisibleItems,
  worldToScreen,
  zoomAt,
} from "./camera";
import { AirCameraMotion, type CameraScheduler } from "./cameraMotion";
import type { BoardItem, Bounds, Camera, Point, SpatialIndex } from "./types";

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

function timeline() {
  let now = 0;
  let id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, { at: number; callback: () => void }>();
  const scheduler: CameraScheduler = {
    now: () => now,
    requestFrame: (callback) => { frames.set(++id, callback); return id; },
    cancelFrame: (frame) => { frames.delete(frame); },
    setTimer: (callback, delay) => { timers.set(++id, { at: now + delay, callback }); return id; },
    clearTimer: (timer) => { timers.delete(timer); },
  };
  return {
    scheduler,
    frame(ms = 16) {
      now += ms;
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(now);
      for (const [timer, task] of timers) if (task.at <= now) { timers.delete(timer); task.callback(); }
    },
    frames: () => frames.size,
  };
}

function motion(options: { inertia?: boolean; blur?: boolean } = {}) {
  const clock = timeline();
  const current = { current: { x: 0, y: 0, zoom: 1 } };
  const renders: Array<{ camera: Camera; blur: number }> = [];
  const rests: Camera[] = [];
  const camera = new AirCameraMotion(current, (value, blur) => renders.push({ camera: value, blur }), {
    inertia: options.inertia ?? true,
    blur: options.blur ?? true,
    onRest: (value) => rests.push(value),
  }, clock.scheduler);
  return { camera, clock, current, renders, rests };
}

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

  it("zooms beyond the previous stops and rejects unsafe values without moving the anchor", () => {
    const initial = { x: 10, y: -20, zoom: 1 };
    const pointer = { x: 400, y: 240 };
    for (const factor of [0.01, 100]) {
      const next = zoomAt(initial, pointer, factor);
      expect(next.zoom).toBe(factor);
      expect(cameraToWorld(pointer, next).x).toBeCloseTo(cameraToWorld(pointer, initial).x);
      expect(cameraToWorld(pointer, next).y).toBeCloseTo(cameraToWorld(pointer, initial).y);
    }
    for (const factor of [0, -1, Number.NaN, Infinity, Number.MIN_VALUE, Number.MAX_VALUE]) {
      expect(zoomAt(initial, pointer, factor)).toEqual(initial);
    }
    expect(zoomAt(initial, { x: Infinity, y: 0 }, 2)).toEqual(initial);
    expect(zoomAt(initial, { x: Number.MAX_SAFE_INTEGER, y: 0 }, 0.01)).toEqual(initial);
  });

  it("fits world bounds into the actual viewport, including degenerate and invalid inputs", () => {
    const camera = fitCamera({ minX: 100, minY: -100, maxX: 900, maxY: 300 }, { width: 500, height: 300 }, 50);
    expect(camera).toEqual({ x: 0, y: -200, zoom: 0.5 });
    expect(worldToScreen({ x: 100, y: -100 }, camera)).toEqual({ x: 50, y: 50 });
    expect(worldToScreen({ x: 900, y: 300 }, camera)).toEqual({ x: 450, y: 250 });
    expect(fitCamera({ minX: 10, minY: 20, maxX: 10, maxY: 20 }, { width: 100, height: 80 }, 0))
      .toEqual({ x: -40, y: -20, zoom: 1 });
    expect(fitCamera({ minX: 0, minY: 0, maxX: Infinity, maxY: 10 }, { width: 100, height: 100 }))
      .toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("smooths successive wheel zooms around the anchor and goes idle", () => {
    const { camera, clock, current, rests } = motion();
    const pointer = { x: 300, y: 150 };
    camera.zoom(pointer, 2);
    camera.zoom(pointer, 2);
    expect(current.current.zoom).toBe(1);
    clock.frame();
    expect(current.current.zoom).toBeGreaterThan(1);
    expect(current.current.zoom).toBeLessThan(4);
    expect(cameraToWorld(pointer, current.current).x).toBeCloseTo(pointer.x);
    expect(cameraToWorld(pointer, current.current).y).toBeCloseTo(pointer.y);
    for (let i = 0; i < 100 && clock.frames(); i++) clock.frame();
    expect(current.current.zoom).toBe(4);
    expect(cameraToWorld(pointer, current.current)).toEqual(pointer);
    expect(clock.frames()).toBe(0);
    clock.frame(200);
    expect(rests).toEqual([current.current]);
  });

  it("batches fast pointer samples and glides at most 1.18 times the short viewport edge", () => {
    const { camera, clock, current, renders, rests } = motion();
    camera.begin({ x: 0, y: 0 }, 0);
    camera.pan({ x: 20, y: 0 }, 10);
    camera.pan({ x: 50, y: 0 }, 20);
    expect(current.current.x).toBe(-50);
    expect(renders).toHaveLength(0);
    clock.frame(20);
    expect(renders).toHaveLength(1);
    expect(renders[0].blur).toBeGreaterThan(0);
    camera.release(20, 100);
    for (let i = 0; i < 200 && clock.frames(); i++) clock.frame();
    expect(-current.current.x - 50).toBeGreaterThan(100);
    expect(-current.current.x - 50).toBeLessThanOrEqual(118);
    expect(renders.at(-1)?.blur).toBe(0);
    expect(clock.frames()).toBe(0);
    clock.frame(200);
    expect(rests).toEqual([current.current]);
  });

  it("brakes a glide without creating another one or notifying during drag", () => {
    const { camera, clock, current, rests } = motion();
    camera.begin({ x: 0, y: 0 }, 0);
    camera.pan({ x: 60, y: 0 }, 20);
    clock.frame(20);
    camera.release(20, 500);
    clock.frame(40);
    expect(camera.stop()).toBe(true);
    const stopped = current.current;
    camera.begin({ x: 10, y: 10 }, 60);
    clock.frame(200);
    expect(current.current).toEqual(stopped);
    expect(rests).toEqual([]);
    camera.release(260, 500);
    clock.frame(200);
    expect(rests).toEqual([stopped]);
    expect(camera.stop()).toBe(false);
  });

  it("does not glide after an old sample, slow drag, or pinch zoom", () => {
    const { camera, clock, current } = motion();
    camera.begin({ x: 0, y: 0 }, 0);
    camera.pan({ x: 100, y: 0 }, 20);
    camera.release(106, 500);
    clock.frame(20);
    expect(current.current.x).toBe(-100);
    expect(clock.frames()).toBe(0);
    camera.begin({ x: 0, y: 0 }, 200);
    camera.pan({ x: 0.01, y: 0 }, 300);
    camera.release(300, 500);
    clock.frame(100);
    expect(clock.frames()).toBe(0);
    camera.begin({ x: 0, y: 0 }, 400);
    camera.pan({ x: 40, y: 0 }, 420);
    camera.zoom({ x: 100, y: 100 }, 2);
    camera.release(420, 500);
    expect(camera.stop()).toBe(false);
  });

  it("respects reduced motion and immediately finishes an interrupted fly", () => {
    const { camera, clock, current, renders } = motion();
    const target = { x: 100, y: 200, zoom: 5 };
    camera.flyTo(target);
    clock.frame(100);
    expect(current.current.x).toBeGreaterThan(0);
    expect(current.current.x).toBeLessThan(target.x);
    camera.setReduced(true);
    expect(current.current).toEqual(target);
    clock.frame();
    expect(renders.at(-1)?.blur).toBe(0);
    camera.begin({ x: 0, y: 0 }, 200);
    camera.pan({ x: 80, y: 0 }, 220);
    camera.release(220, 500);
    clock.frame(100);
    expect(clock.frames()).toBe(0);
    camera.zoom({ x: 0, y: 0 }, 2);
    expect(current.current.zoom).toBe(10);
  });

  it("settles zoom when floating-point precision prevents further interpolation", () => {
    const { camera, clock, current } = motion();
    camera.jump({ x: Number.MAX_SAFE_INTEGER - 2, y: 0, zoom: 10 });
    camera.zoom({ x: 10, y: 0 }, 2);
    for (let i = 0; i < 500 && clock.frames(); i++) clock.frame();
    expect(clock.frames()).toBe(0);
    expect(Number.isFinite(current.current.x)).toBe(true);
    expect(Number.isFinite(current.current.zoom)).toBe(true);
  });

  it("halts active inertia when its preference is disabled", () => {
    const { camera, clock, current } = motion();
    camera.begin({ x: 0, y: 0 }, 0);
    camera.pan({ x: 80, y: 0 }, 20);
    camera.release(20, 500);
    clock.frame(50);
    const stopped = current.current;
    camera.setOptions({ inertia: false, blur: true });
    clock.frame(100);
    expect(current.current).toEqual(stopped);
    expect(camera.stop()).toBe(false);
  });

  it("keeps camera zoom finite through extreme fly endpoints", () => {
    const { camera, clock, current } = motion();
    camera.jump({ x: 0, y: 0, zoom: Number.EPSILON });
    camera.flyTo({ x: 1, y: -1, zoom: 1 / Number.EPSILON });
    clock.frame(210);
    expect(Number.isFinite(current.current.x)).toBe(true);
    expect(Number.isFinite(current.current.y)).toBe(true);
    expect(Number.isFinite(current.current.zoom)).toBe(true);
    expect(current.current.zoom).toBeGreaterThan(0);
    clock.frame(210);
    expect(current.current).toEqual({ x: 1, y: -1, zoom: 1 / Number.EPSILON });
  });

  it("keeps pinch zoom anchored while its midpoint moves", () => {
    const { camera, clock, current } = motion();
    camera.begin({ x: 100, y: 100 }, 0);
    camera.zoom({ x: 100, y: 100 }, 2);
    camera.pan({ x: 120, y: 130 }, 16);
    camera.release(16, 500);
    for (let i = 0; i < 100 && clock.frames(); i++) clock.frame();
    const anchor = cameraToWorld({ x: 120, y: 130 }, current.current);
    expect(anchor.x).toBeCloseTo(100);
    expect(anchor.y).toBeCloseTo(100);
  });

  it("reset terminates pointer sampling so later pan and release cannot restart it", () => {
    const { camera, clock, current, rests } = motion();
    camera.begin({ x: 0, y: 0 }, 0);
    camera.pan({ x: 80, y: 0 }, 20);
    const reset = { x: 20, y: 20, zoom: 1 };
    camera.jump(reset);
    camera.pan({ x: 120, y: 0 }, 40);
    camera.release(40, 500);
    clock.frame(16);
    clock.frame(200);
    expect(current.current).toEqual(reset);
    expect(rests).toEqual([reset]);
    expect(clock.frames()).toBe(0);
  });

  it("settles a hidden-tab motion without waiting for another animation frame", () => {
    const { camera, clock, current, renders, rests } = motion();
    camera.begin({ x: 0, y: 0 }, 0);
    camera.pan({ x: 80, y: 0 }, 20);
    camera.release(20, 500);
    camera.suspend();
    expect(clock.frames()).toBe(0);
    expect(renders.at(-1)).toEqual({ camera: current.current, blur: 0 });
    clock.frame(200);
    expect(rests).toEqual([current.current]);
  });

  it("cancels a zoom frame when stopped before its first paint", () => {
    const { camera, clock, current, renders } = motion();
    camera.zoom({ x: 50, y: 50 }, 2);
    expect(clock.frames()).toBe(1);
    expect(camera.stop()).toBe(false);
    expect(clock.frames()).toBe(0);
    clock.frame(100);
    expect(current.current).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(renders).toEqual([]);
  });

  it("releases the flight preview on interruption even with motion blur off", () => {
    const clock = timeline();
    const from = { x: 0, y: 0, zoom: 1 }, to = { x: -100, y: -50, zoom: 0.1 };
    const current = { current: from };
    const previews: Array<Camera | undefined> = [];
    const camera = new AirCameraMotion(current, (_, __, flight) => previews.push(flight?.to),
      { inertia: true, blur: false }, clock.scheduler);
    camera.flyTo(to);
    expect(previews.at(-1)).toEqual(to);
    expect(current.current).toEqual(from);
    clock.frame(80);
    expect(previews.at(-1)).toEqual(to);
    camera.stop();
    clock.frame();
    expect(previews.at(-1)).toBeUndefined();
    expect(current.current.zoom).toBeGreaterThan(to.zoom);
    camera.flyTo(to);
    clock.frame(80);
    camera.suspend();
    expect(previews.at(-1)).toBeUndefined();
    expect(clock.frames()).toBe(0);
  });

  it("stops a flight without snapping to its destination", () => {
    const { camera, clock, current, rests } = motion();
    camera.flyTo({ x: 500, y: -500, zoom: 4 });
    clock.frame(120);
    const interrupted = current.current;
    expect(interrupted.x).toBeGreaterThan(0);
    expect(interrupted.x).toBeLessThan(500);
    expect(camera.stop()).toBe(false);
    clock.frame(500);
    expect(current.current).toEqual(interrupted);
    expect(rests).toEqual([interrupted]);
    expect(clock.frames()).toBe(0);
  });

  it("rejects invalid jumps and cancels pending work on destroy", () => {
    const { camera, clock, current, renders, rests } = motion();
    camera.jump({ x: NaN, y: 1, zoom: 1 });
    camera.flyTo({ x: 0, y: Infinity, zoom: 1 });
    expect(current.current).toEqual({ x: 0, y: 0, zoom: 1 });
    camera.zoom({ x: 50, y: 50 }, 2);
    camera.destroy();
    clock.frame(500);
    expect(current.current).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(renders).toEqual([]);
    expect(rests).toEqual([]);
    expect(clock.frames()).toBe(0);
  });

  it("clears drag blur on the next idle frame without notifying rest", () => {
    const { camera, clock, renders, rests } = motion();
    camera.begin({ x: 0, y: 0 }, 0);
    camera.pan({ x: 80, y: 0 }, 16);
    clock.frame(16);
    expect(renders.at(-1)?.blur).toBeGreaterThan(0);
    clock.frame(16);
    expect(renders.at(-1)?.blur).toBe(0);
    expect(clock.frames()).toBe(0);
    clock.frame(200);
    expect(rests).toEqual([]);
  });

  it("cancels a pending idle callback when a new drag begins", () => {
    const { camera, clock, rests } = motion({ inertia: false });
    camera.jump({ x: 10, y: 0, zoom: 1 });
    camera.begin({ x: 0, y: 0 }, 0);
    clock.frame(300);
    expect(rests).toHaveLength(0);
    camera.pan({ x: 20, y: 0 }, 300);
    clock.frame(200);
    expect(rests).toHaveLength(0);
    camera.release(500, 100);
    clock.frame(200);
    expect(rests).toHaveLength(1);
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
