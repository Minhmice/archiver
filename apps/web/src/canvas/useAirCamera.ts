import { useEffect, useRef, useState, type RefObject } from "react";
import { AirCameraMotion, type Flight } from "./cameraMotion";
import { isValidCamera } from "./camera";
import type { Camera } from "./types";

type Options = { inertia: boolean; blur: boolean; onRest?: (camera: Camera) => void };

export interface AirCamera extends Pick<AirCameraMotion, "jump" | "flyTo" | "zoom" | "stop" | "begin" | "pan" | "release"> {
  camera: Camera;
  current: RefObject<Camera>;
  blurPx: number;
  flight?: Flight;
}

export function useAirCamera(initial: Camera, options: Options): AirCamera {
  const seed = isValidCamera(initial) ? initial : { x: 0, y: 0, zoom: 1 };
  const current = useRef(seed);
  const [view, setView] = useState<{ camera: Camera; blur: number; flight?: Flight }>({ camera: seed, blur: 0 });
  const engine = useRef<AirCameraMotion | null>(null);
  if (!engine.current) {
    engine.current = new AirCameraMotion(current, (camera, blur, flight) => setView({ camera, blur, flight }), options);
  }
  const motion = engine.current;

  useEffect(() => { motion.setOptions(options); }, [motion, options.inertia, options.blur, options.onRest]);
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const updateMotion = () => motion.setReduced(media?.matches ?? false);
    const visibility = () => { if (document.hidden) motion.suspend(); };
    updateMotion();
    media?.addEventListener("change", updateMotion);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      media?.removeEventListener("change", updateMotion);
      document.removeEventListener("visibilitychange", visibility);
      motion.destroy();
    };
  }, [motion]);

  return {
    camera: view.camera,
    flight: view.flight,
    current,
    jump: motion.jump,
    flyTo: motion.flyTo,
    zoom: motion.zoom,
    stop: motion.stop,
    begin: motion.begin,
    pan: motion.pan,
    release: motion.release,
    blurPx: view.blur,
  };
}
