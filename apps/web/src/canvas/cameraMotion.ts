import { isValidCamera, zoomAt } from "./camera";
import type { Camera, Point } from "./types";

export type CameraScheduler = {
  now: () => number;
  requestFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (id: number) => void;
  setTimer: (callback: () => void, delay: number) => number;
  clearTimer: (id: number) => void;
};

type Options = { inertia: boolean; blur: boolean; onRest?: (camera: Camera) => void };
export type Flight = { kind: "fly"; from: Camera; to: Camera; start: number };
type Motion =
  | { kind: "zoom"; to: Camera; last: number }
  | Flight
  | { kind: "glide"; from: Camera; start: number; dx: number; dy: number; distance: number };

const scheduler: CameraScheduler = {
  now: () => performance.now(),
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (id) => cancelAnimationFrame(id),
  setTimer: (callback, delay) => window.setTimeout(callback, delay),
  clearTimer: (id) => window.clearTimeout(id),
};

// Interpolate in screen space with logarithmic zoom, preserving an anchored world point.
function mix(from: Camera, to: Camera, t: number): Camera {
  const ratio = Math.log(to.zoom / from.zoom);
  const zoom = from.zoom * Math.exp(ratio * t);
  const weight = Math.abs(ratio) < 1e-8 ? t : ((zoom - from.zoom) / zoom) * (to.zoom / (to.zoom - from.zoom));
  return { x: from.x + (to.x - from.x) * weight, y: from.y + (to.y - from.y) * weight, zoom };
}

function bezier(t: number): number {
  let parameter = t;
  for (let i = 0; i < 5; i++) {
    parameter = Math.max(0, Math.min(1, parameter - (((0.58 * parameter - 0.06) * parameter + 0.48) * parameter - t) /
      ((1.74 * parameter - 0.12) * parameter + 0.48)));
  }
  return 1 - (1 - parameter) ** 3;
}

export class AirCameraMotion {
  private motion: Motion | null = null;
  private frame: number | null = null;
  private timer: number | null = null;
  private dragging = false;
  private lastPoint: Point | null = null;
  private sample: (Point & { time: number }) | null = null;
  private velocity: Point = { x: 0, y: 0 };
  private reduced = false;
  private pendingRest = false;
  private dirty = false;
  private painted: Camera;
  private lastPaint: number;
  private blurPx = 0;

  constructor(
    private current: { current: Camera },
    private publish: (camera: Camera, blurPx: number, flight?: Flight) => void,
    private options: Options,
    private clock: CameraScheduler = scheduler,
  ) {
    this.painted = current.current;
    this.lastPaint = clock.now();
  }

  private clearTimer() {
    if (this.timer !== null) this.clock.clearTimer(this.timer);
    this.timer = null;
  }

  private rest() {
    if (this.timer !== null || !this.pendingRest || this.dragging || this.motion) return;
    this.timer = this.clock.setTimer(() => {
      this.timer = null;
      if (this.dragging || this.motion || !this.pendingRest) return;
      this.pendingRest = false;
      this.options.onRest?.(this.current.current);
    }, 150);
  }

  private request() {
    if (this.frame === null) this.frame = this.clock.requestFrame(this.tick);
  }

  private update(camera: Camera) {
    const previous = this.current.current;
    if (!isValidCamera(camera) || (camera.x === previous.x && camera.y === previous.y && camera.zoom === previous.zoom)) return;
    this.current.current = camera;
    this.pendingRest = true;
    this.clearTimer();
    this.dirty = true;
    this.request();
  }

  private tick = (now: number) => {
    this.frame = null;
    const motion = this.motion;
    if (motion?.kind === "zoom") {
      const from = this.current.current;
      const dt = Math.min(50, Math.max(1, now - motion.last));
      motion.last = now;
      const dx = Math.abs((motion.to.x - from.x) * from.zoom);
      const dy = Math.abs((motion.to.y - from.y) * from.zoom);
      const close = Math.max(dx, dy, Math.abs(Math.log(motion.to.zoom / from.zoom)) * 1024) < 0.08;
      const next = close ? motion.to : mix(from, motion.to, 1 - Math.exp(-dt / 41));
      if (close || !isValidCamera(next) || (next.x === from.x && next.y === from.y && next.zoom === from.zoom)) {
        this.motion = null;
        this.update(motion.to);
      } else this.update(next);
    } else if (motion?.kind === "fly") {
      const progress = Math.min(1, Math.max(0, (now - motion.start) / 420));
      if (progress === 1) { this.motion = null; this.dirty = true; }
      this.update(progress === 1 ? motion.to : mix(motion.from, motion.to, bezier(progress)));
    } else if (motion?.kind === "glide") {
      const remaining = Math.exp(-Math.max(0, now - motion.start) / 415);
      const next = {
        ...motion.from,
        x: motion.from.x - motion.dx * (1 - remaining) / motion.from.zoom,
        y: motion.from.y - motion.dy * (1 - remaining) / motion.from.zoom,
      };
      if (!isValidCamera(next) || remaining * motion.distance < 3) this.motion = null;
      this.update(next);
    }

    if (this.dirty || this.blurPx) {
      const camera = this.current.current;
      const dt = Math.min(50, Math.max(1, now - this.lastPaint));
      const speed = Math.hypot((camera.x - this.painted.x) * camera.zoom, (camera.y - this.painted.y) * camera.zoom,
        Math.log(camera.zoom / this.painted.zoom) * 240) * 16 / dt;
      const blur = this.options.blur && !this.reduced && (this.motion || this.dragging)
        ? Math.min(2, Math.max(0, (speed - 5) * 0.04)) : 0;
      this.publish(camera, blur, this.motion?.kind === "fly" ? this.motion : undefined);
      this.blurPx = blur;
      this.painted = camera;
      this.lastPaint = now;
      this.dirty = false;
    }
    if (this.motion || (this.dragging && this.blurPx)) this.request();
    else if (!this.dragging) this.rest();
  };

  setOptions(options: Options) {
    const wasBlur = this.options.blur;
    this.options = options;
    if (!options.inertia && this.motion?.kind === "glide") this.stop();
    if (wasBlur && !options.blur && this.blurPx) { this.dirty = true; this.request(); }
  }

  setReduced(reduced: boolean) {
    if (this.reduced === reduced) return;
    this.reduced = reduced;
    if (!reduced) return;
    const motion = this.motion;
    this.stop();
    if (motion?.kind === "fly" || motion?.kind === "zoom") this.update(motion.to);
    if (this.blurPx) { this.dirty = true; this.request(); }
    this.rest();
  }

  stop = (): boolean => {
    const wasGliding = this.motion?.kind === "glide";
    if (this.motion?.kind === "fly") this.dirty = true;
    this.motion = null;
    this.sample = null;
    this.velocity = { x: 0, y: 0 };
    if (this.frame !== null) this.clock.cancelFrame(this.frame);
    this.frame = null;
    if (this.blurPx) this.dirty = true;
    if (this.dirty) this.request();
    this.rest();
    return wasGliding;
  };

  jump = (camera: Camera) => {
    this.dragging = false;
    this.lastPoint = null;
    this.stop();
    this.update(camera);
    this.rest();
  };

  flyTo = (camera: Camera) => {
    this.dragging = false;
    this.lastPoint = null;
    this.stop();
    if (!isValidCamera(camera)) return;
    if (this.reduced) { this.update(camera); this.rest(); return; }
    const from = this.current.current;
    if (camera.x === from.x && camera.y === from.y && camera.zoom === from.zoom) return;
    this.clearTimer();
    this.motion = { kind: "fly", from, to: camera, start: this.clock.now() };
    // Let the overview request destination tiles before the first animated frame.
    if (camera.zoom < from.zoom) this.publish(from, this.blurPx, this.motion);
    this.request();
  };

  zoom = (point: Point, factor: number) => {
    const existing = this.motion?.kind === "zoom" ? this.motion : null;
    const base = existing?.to ?? this.current.current;
    if (!existing) this.stop();
    this.sample = null;
    const target = zoomAt(base, point, factor);
    if (target === base) return;
    this.clearTimer();
    if (this.reduced) { this.motion = null; this.update(target); this.rest(); return; }
    this.motion = existing ? { ...existing, to: target } : { kind: "zoom", to: target, last: this.clock.now() };
    this.request();
  };

  begin = (point: Point, time: number) => {
    this.dragging = true;
    this.stop();
    this.clearTimer();
    this.lastPoint = point;
    this.sample = { ...point, time };
  };

  pan = (point: Point, time: number) => {
    if (!this.dragging || !this.lastPoint || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    const previous = this.lastPoint;
    this.lastPoint = point;
    const camera = this.current.current;
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    this.update({ ...camera, x: camera.x - dx / camera.zoom, y: camera.y - dy / camera.zoom });
    if (this.motion?.kind === "zoom") {
      const target = this.motion.to;
      const moved = { ...target, x: target.x - dx / target.zoom, y: target.y - dy / target.zoom };
      if (isValidCamera(moved)) this.motion.to = moved;
    }
    if (!this.sample || !Number.isFinite(time)) return;
    const dt = time - this.sample.time;
    if (dt < 1) return;
    const gain = 1 - Math.exp(-dt / 32);
    this.velocity = {
      x: this.velocity.x + gain * ((point.x - this.sample.x) / dt - this.velocity.x),
      y: this.velocity.y + gain * ((point.y - this.sample.y) / dt - this.velocity.y),
    };
    this.sample = { ...point, time };
  };

  release = (time: number, shortEdge: number) => {
    if (!this.dragging) return;
    this.dragging = false;
    this.lastPoint = null;
    const sample = this.sample;
    this.sample = null;
    const speed = Math.hypot(this.velocity.x, this.velocity.y);
    const delay = sample ? Math.max(0, time - sample.time) : Infinity;
    if (sample && this.options.inertia && !this.reduced && Number.isFinite(delay) && delay <= 85 &&
      Number.isFinite(shortEdge) && shortEdge > 0 && speed >= 0.075) {
      const rate = Math.min(1, shortEdge * 1.18 / (415 * speed)) * Math.exp(-Math.max(0, delay - 16) / 32);
      if (rate * speed >= 0.06) {
        const dx = this.velocity.x * 415 * rate;
        const dy = this.velocity.y * 415 * rate;
        const distance = speed * 415 * rate;
        if (distance >= 3) {
          this.clearTimer();
          this.motion = { kind: "glide", from: this.current.current, start: this.clock.now(), dx, dy, distance };
          this.request();
          return;
        }
      }
    }
    if (this.blurPx) { this.dirty = true; this.request(); }
    this.rest();
  };

  suspend = () => {
    this.dragging = false;
    this.lastPoint = null;
    this.stop();
    if (this.frame !== null) this.clock.cancelFrame(this.frame);
    this.frame = null;
    if (this.dirty) {
      this.publish(this.current.current, 0);
      this.painted = this.current.current;
      this.lastPaint = this.clock.now();
      this.blurPx = 0;
      this.dirty = false;
    }
  };

  destroy = () => {
    if (this.frame !== null) this.clock.cancelFrame(this.frame);
    this.frame = null;
    this.clearTimer();
    this.motion = null;
    this.dragging = false;
    this.sample = null;
    this.lastPoint = null;
    this.blurPx = 0;
    this.dirty = false;
    this.pendingRest = false;
  };
}
