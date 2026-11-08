import { animate, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useRef } from "react";
import type { Camera } from "../canvas/types";

type Bezier = [number, number, number, number];

/** Same curves as the CSS custom properties in styles.css. */
export const ease: Record<"out" | "snap" | "sheet" | "exit", Bezier> = {
 out: [0.16, 1, 0.3, 1],
 snap: [0.23, 1, 0.32, 1],
 sheet: [0.32, 0.72, 0, 1],
 exit: [0.4, 0, 1, 1],
};

/** Seconds. feedback 120-150, state 200-280, overlay 320-420, focal 500-650. */
export const dur = { feedback: 0.14, state: 0.24, overlay: 0.38, focal: 0.56, exit: 0.12 } as const;

/** Micro-feedback spring only (icon pop, tab thumb). */
export const microSpring = { type: "spring", stiffness: 450, damping: 32 } as const;

/**
 * Eased camera moves. Wheel zoom and pan stay immediate and call `cancel()` first.
 * Reduced motion: jump straight to the target.
 */
export function useCameraTween(camera: Camera, setCamera: (camera: Camera) => void) {
 const reduced = useReducedMotion();
 const current = useRef(camera);
 current.current = camera;
 const running = useRef<{ stop: () => void } | null>(null);

 const cancel = useCallback(() => {
  running.current?.stop();
  running.current = null;
 }, []);

 const flyTo = useCallback((to: Camera) => {
  cancel();
  if (reduced) {
   setCamera(to);
   return;
  }
  const from = current.current;
  running.current = animate(0, 1, {
   duration: 0.45,
   ease: ease.out,
   onUpdate: t => setCamera({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, zoom: from.zoom + (to.zoom - from.zoom) * t }),
   onComplete: () => {
    running.current = null;
    setCamera(to);
   },
  });
 }, [cancel, reduced, setCamera]);

 useEffect(() => cancel, [cancel]);
 return { flyTo, cancel };
}
