import { animate, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useRef } from "react";
import type { Camera } from "../canvas/types";

type Bezier = [number, number, number, number];

export const ease: Record<"out" | "snap" | "sheet" | "exit", Bezier> = {
 out: [0.16, 1, 0.3, 1],
 snap: [0.23, 1, 0.32, 1],
 sheet: [0.32, 0.72, 0, 1],
 exit: [0.4, 0, 1, 1],
};

export const dur = { feedback: 0.14, state: 0.24, overlay: 0.38, focal: 0.56, exit: 0.12 } as const;

export const microSpring = { type: "spring", stiffness: 450, damping: 32 } as const;
export const springSnappy = { type: "spring", stiffness: 500, damping: 28 } as const;
export const springBouncy = { type: "spring", stiffness: 400, damping: 20 } as const;
export const springGentle = { type: "spring", stiffness: 260, damping: 26 } as const;
export const springCriticallyDamped = { type: "spring", stiffness: 350, damping: 35 } as const;
export const buttonPressSpring = { type: "spring", stiffness: 600, damping: 30 } as const;
export const fadeUpVariants = {
 hidden: { opacity: 0, y: 12 },
 visible: { opacity: 1, y: 0, transition: { duration: 0.24, ease: ease.out } },
 exit: { opacity: 0, y: 6, transition: { duration: 0.16, ease: ease.exit } },
};

export const scalePopVariants = {
 hidden: { opacity: 0, scale: 0.94 },
 visible: { opacity: 1, scale: 1, transition: springSnappy },
 exit: { opacity: 0, scale: 0.96, transition: { duration: 0.12 } },
};

export const sheetSlideVariants = {
 hidden: { x: "100%", opacity: 0.4 },
 visible: { x: 0, opacity: 1, transition: { duration: 0.32, ease: ease.out } },
 exit: { x: "100%", opacity: 0, transition: { duration: 0.22, ease: ease.exit } },
};

export const reactionPopVariants = {
 rest: { scale: 1 },
 hover: { scale: 1.08, transition: springSnappy },
 tap: { scale: 0.88, transition: { duration: 0.08 } },
 pop: { scale: [1, 1.25, 0.95, 1], transition: springBouncy },
};
export const reactionBounce = reactionPopVariants;

export const modalSpringVariants = {
 hidden: { opacity: 0, scale: 0.96, y: 12 },
 visible: { opacity: 1, scale: 1, y: 0, transition: springSnappy },
 exit: { opacity: 0, scale: 0.98, y: 4, transition: { duration: 0.12, ease: ease.exit } },
};

export const iconCrossfadeVariants = {
 initial: { opacity: 0, scale: 0.25, filter: "blur(4px)" },
 animate: { opacity: 1, scale: 1, filter: "blur(0px)", transition: { duration: 0.18, ease: ease.out } },
 exit: { opacity: 0, scale: 0.25, filter: "blur(4px)", transition: { duration: 0.12, ease: ease.exit } },
};

export const staggerListVariants = {
 hidden: { opacity: 0 },
 visible: {
  opacity: 1,
  transition: {
   staggerChildren: 0.06,
   delayChildren: 0.04,
  },
 },
};

export const cardHoverLiftMotion = {
 rest: { y: 0, scale: 1 },
 hover: { y: -4, scale: 1.01, transition: { duration: 0.22, ease: ease.out } },
 tap: { y: -1, scale: 0.995, transition: { duration: 0.08 } },
};

export const cardSelectionSpringMotion = springSnappy;
export const modalDialogMotion = modalSpringVariants;
export const drawerSheetMotion = sheetSlideVariants;

export const toastNotificationMotion = {
 initial: { opacity: 0, y: 20, scale: 0.96 },
 animate: { opacity: 1, y: 0, scale: 1, transition: springSnappy },
 exit: { opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.14 } },
};

export const iconCheckCrossfadeMotion = iconCrossfadeVariants;
export const reactionBounceMotion = reactionPopVariants;

export const menuDropdownMotion = {
 closed: { opacity: 0, scale: 0.95, y: -4 },
 open: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.18, ease: ease.out, staggerChildren: 0.025, delayChildren: 0.02 } },
 exit: { opacity: 0, scale: 0.97, y: -2, transition: { duration: 0.12, ease: ease.exit } },
};

export const tabIndicatorPillMotion = springSnappy;

export const buttonMechanicalPressMotion = {
 tap: { scale: 0.96, transition: { duration: 0.08 } },
};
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
