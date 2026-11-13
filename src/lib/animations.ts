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

export const easeOutQuad = [0.16, 1, 0.3, 1] as const;
export const easeExitQuad = [0.4, 0, 1, 1] as const;

export const buttonPressMotion: Variants = {
  rest: { scale: 1 },
  tap: { scale: 0.96, transition: { duration: 0.08 } },
};

export const cardHoverLiftMotion: Variants = {
  rest: { y: 0, scale: 1 },
  hover: { y: -4, scale: 1.01, transition: { duration: 0.22, ease: easeOutQuad } },
  tap: { y: -1, scale: 0.995, transition: { duration: 0.08 } },
};

export const cardItemEntranceMotion: Variants = {
  hidden: { opacity: 0, y: 15, scale: 0.98 },
  visible: { opacity: 1, y: 0, scale: 1, transition: springSnappy },
  exit: { opacity: 0, scale: 0.96, transition: { duration: 0.12, ease: easeExitQuad } },
};

export const commandPaletteModalMotion: Variants = {
  hidden: { opacity: 0, scale: 0.96, y: -10 },
  visible: { opacity: 1, scale: 1, y: 0, transition: springSnappy },
  exit: { opacity: 0, scale: 0.96, y: -10, transition: { duration: 0.12, ease: easeExitQuad } },
};

export const lightboxModalMotion: Variants = {
  hidden: { opacity: 0, scale: 0.95 },
  visible: { opacity: 1, scale: 1, transition: springSnappy },
  exit: { opacity: 0, scale: 0.95, transition: { duration: 0.14, ease: easeExitQuad } },
};

export const uploadModalMotion: Variants = {
  hidden: { opacity: 0, scale: 0.95, y: 15 },
  visible: { opacity: 1, scale: 1, y: 0, transition: springSnappy },
  exit: { opacity: 0, scale: 0.95, y: 15, transition: { duration: 0.12, ease: easeExitQuad } },
};

export const fullWindowDragOverlayMotion: Variants = {
  hidden: { opacity: 0, backdropFilter: "blur(0px)" },
  visible: { opacity: 1, backdropFilter: "blur(12px)", transition: { duration: 0.18, ease: easeOutQuad } },
  exit: { opacity: 0, backdropFilter: "blur(0px)", transition: { duration: 0.14, ease: easeExitQuad } },
};

export const iconCheckmarkCrossfadeMotion: Variants = {
  initial: { opacity: 0, scale: 0.25, filter: "blur(4px)" },
  animate: { opacity: 1, scale: 1, filter: "blur(0px)", transition: { duration: 0.18, ease: easeOutQuad } },
  exit: { opacity: 0, scale: 0.25, filter: "blur(4px)", transition: { duration: 0.12, ease: easeExitQuad } },
};

export const colorSwatchBounceMotion: Variants = {
  rest: { scale: 1 },
  hover: { scale: 1.25, transition: springSnappy },
  tap: { scale: 0.9, transition: { duration: 0.08 } },
};

export const tagPillMotion: Variants = {
  rest: { scale: 1 },
  hover: { scale: 1.05, transition: springSnappy },
  tap: { scale: 0.95, transition: { duration: 0.08 } },
};

export const filterDropdownMotion: Variants = {
  hidden: { opacity: 0, y: -8, height: 0 },
  visible: { opacity: 1, y: 0, height: "auto", transition: { duration: 0.22, ease: easeOutQuad } },
  exit: { opacity: 0, y: -8, height: 0, transition: { duration: 0.15, ease: easeExitQuad } },
};

export interface DesignVaultMotionConfig {
  target: string;
  motion: Variants | Transition;
  ux: string;
}

export const designVaultMotionMap: Record<string, DesignVaultMotionConfig> = {
  cardItem: {
    target: "AssetCard.tsx",
    motion: cardItemEntranceMotion,
    ux: "Staggered spring drop-in and layout morph",
  },
  cardHover: {
    target: "AssetCard.tsx .group",
    motion: cardHoverLiftMotion,
    ux: "Card lift with deep elevation glow",
  },
  commandPalette: {
    target: "CommandPalette.tsx",
    motion: commandPaletteModalMotion,
    ux: "Spotlight entrance with backdrop blur",
  },
  lightbox: {
    target: "AssetLightbox.tsx",
    motion: lightboxModalMotion,
    ux: "Full-screen media pop with edge controls",
  },
  uploadModal: {
    target: "UploadModal.tsx",
    motion: uploadModalMotion,
    ux: "Spring scale dialog with dropzone border glow",
  },
  windowDragOverlay: {
    target: "page.tsx .fixed",
    motion: fullWindowDragOverlayMotion,
    ux: "Dashed border focus ring and pulse halo on file drag",
  },
  swatchFilter: {
    target: "FilterBar.tsx & AssetCard.tsx",
    motion: colorSwatchBounceMotion,
    ux: "Spring pop and ring glow on color tag selection",
  },
  filterExpand: {
    target: "FilterBar.tsx .showAdvanced",
    motion: filterDropdownMotion,
    ux: "Smooth drawer unfold for advanced filter controls",
  },
};

export function selectVaultAnimation(key: keyof typeof designVaultMotionMap): DesignVaultMotionConfig {
  return designVaultMotionMap[key];
}
