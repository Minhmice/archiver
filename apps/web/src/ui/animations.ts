import type { Variants, Transition } from "framer-motion";

export const springSnappy: Transition = {
  type: "spring",
  stiffness: 500,
  damping: 28,
};

export const springBouncy: Transition = {
  type: "spring",
  stiffness: 400,
  damping: 20,
};

export const springGentle: Transition = {
  type: "spring",
  stiffness: 260,
  damping: 26,
};

export const springCriticallyDamped: Transition = {
  type: "spring",
  stiffness: 350,
  damping: 35,
};

export const easeOutQuad = [0.16, 1, 0.3, 1] as const;
export const easeExitQuad = [0.4, 0, 1, 1] as const;

export const buttonPressAnimation: Variants = {
  rest: { scale: 1 },
  tap: { scale: 0.96, transition: { duration: 0.08 } },
};

export const iconButtonPressAnimation: Variants = {
  rest: { scale: 1 },
  tap: { scale: 0.92, transition: { duration: 0.08 } },
};

export const cardHoverLiftAnimation: Variants = {
  rest: { y: 0, scale: 1 },
  hover: { y: -4, scale: 1.01, transition: { duration: 0.22, ease: easeOutQuad } },
  tap: { y: -1, scale: 0.995, transition: { duration: 0.08 } },
};

export const cardSelectionRingAnimation: Variants = {
  hidden: { opacity: 0, scale: 0.96 },
  visible: { opacity: 1, scale: 1, transition: springSnappy },
};

export const modalDialogSpringAnimation: Variants = {
  hidden: { opacity: 0, scale: 0.96, y: 12 },
  visible: { opacity: 1, scale: 1, y: 0, transition: springSnappy },
  exit: { opacity: 0, scale: 0.98, y: 4, transition: { duration: 0.12, ease: easeExitQuad } },
};

export const drawerSheetSlideAnimation: Variants = {
  hidden: { x: "100%", opacity: 0.4 },
  visible: { x: 0, opacity: 1, transition: { duration: 0.32, ease: easeOutQuad } },
  exit: { x: "100%", opacity: 0, transition: { duration: 0.22, ease: easeExitQuad } },
};

export const toastNotificationSlideAnimation: Variants = {
  initial: { opacity: 0, y: 20, scale: 0.96 },
  animate: { opacity: 1, y: 0, scale: 1, transition: springSnappy },
  exit: { opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.14 } },
};

export const iconCheckmarkCrossfadeAnimation: Variants = {
  initial: { opacity: 0, scale: 0.25, filter: "blur(4px)" },
  animate: { opacity: 1, scale: 1, filter: "blur(0px)", transition: { duration: 0.18, ease: easeOutQuad } },
  exit: { opacity: 0, scale: 0.25, filter: "blur(4px)", transition: { duration: 0.12, ease: easeExitQuad } },
};

export const reactionPopBounceAnimation: Variants = {
  rest: { scale: 1 },
  hover: { scale: 1.08, transition: springSnappy },
  tap: { scale: 0.88, transition: { duration: 0.08 } },
  pop: { scale: [1, 1.25, 0.95, 1], transition: springBouncy },
};

export const menuDropdownStaggerAnimation: Variants = {
  closed: { opacity: 0, scale: 0.95, y: -4 },
  open: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.18, ease: easeOutQuad, staggerChildren: 0.025, delayChildren: 0.02 } },
  exit: { opacity: 0, scale: 0.97, y: -2, transition: { duration: 0.12, ease: easeExitQuad } },
};

export const tabIndicatorSlideAnimation: Transition = springSnappy;

export const canvasFileDropOverlayAnimation: Variants = {
  initial: { opacity: 0, scale: 0.98 },
  animate: { opacity: 1, scale: 1, transition: { duration: 0.18, ease: easeOutQuad } },
  exit: { opacity: 0, scale: 0.98, transition: { duration: 0.15, ease: easeExitQuad } },
};

export const nodeDragElevationAnimation: Variants = {
  dragging: {
    scale: 1.02,
    boxShadow: "0 20px 40px -10px rgba(10, 11, 13, 0.22), 0 0 0 1px rgba(255, 85, 0, 0.35)",
    transition: springSnappy,
  },
};

export const wireEdgeHoverGlowAnimation: Variants = {
  hover: {
    strokeWidth: 3.5,
    filter: "drop-shadow(0 0 4px var(--ng-socket))",
    transition: { duration: 0.18, ease: easeOutQuad },
  },
};

export const floatingCard3DAnimation = {
  card1: {
    animate: {
      rotate: [8, 7, 8],
      x: ["1%", "0%", "1%"],
      y: ["2%", "-2%", "2%"],
    },
    transition: { duration: 6, repeat: Infinity, ease: "easeInOut" },
  },
  card2: {
    animate: {
      rotate: [-8, -9, -8],
      y: [0, -4, 0],
    },
    transition: { duration: 5.2, repeat: Infinity, ease: "easeInOut", delay: 0.5 },
  },
  card3: {
    animate: {
      rotate: [3, 4, 3],
      y: [0, -5, 0],
    },
    transition: { duration: 4.8, repeat: Infinity, ease: "easeInOut", delay: 1 },
  },
};

export const splashPulseHaloAnimation: Variants = {
  animate: {
    scale: [1, 1.05, 1],
    boxShadow: [
      "0 0 0 0 rgba(255, 85, 0, 0.4)",
      "0 0 0 12px rgba(255, 85, 0, 0)",
      "0 0 0 0 rgba(255, 85, 0, 0.4)",
    ],
    transition: { duration: 2, repeat: Infinity, ease: "easeInOut" },
  },
};
