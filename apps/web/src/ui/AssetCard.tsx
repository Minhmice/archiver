import { motion } from "framer-motion";
import { ImageOff, Link2, LoaderCircle } from "lucide-react";
import { useState } from "react";
import type { BoardItem } from "../api";
import { microSpring } from "./motion";
import { cx } from "./util";

export function AssetPreview({ item, variant = "display" }: { item: BoardItem; variant?: "display" | "thumbnail" }) {
 const src = variant === "display" ? (item.mediaUrl || item.thumbnailUrl) : (item.thumbnailUrl || item.mediaUrl);
 if (src) return <img src={src} alt={item.name} draggable={false} loading="lazy" decoding="async" />;
 const Icon = item.status === "fetching" ? LoaderCircle : item.status === "failed" ? ImageOff : Link2;
 return (
  <div className="asset-placeholder">
   <Icon size={20} strokeWidth={1.75} className={item.status === "fetching" ? "spin" : undefined} aria-hidden />
   <span>{item.status === "fetching" ? "Fetching" : item.status === "failed" ? "Failed" : "Source only"}</span>
  </div>
 );
}

interface AssetCardProps {
 item: BoardItem;
 selected: boolean;
 /** True only for a card that appeared after the board's first load. Read once at mount. */
 enter: boolean;
 /** Figma copy in flight: face presses to 0.98. */
 pressed: boolean;
 /** Non-zero key while the blue ring sweep plays (one sweep per key). */
 sweep: number;
 onPointerDown: (event: React.PointerEvent) => void;
 onDoubleClick: () => void;
}

/**
 * Canvas card. Only transform/opacity/box-shadow move: hover lift on the button, drop-in + press on `.asset-face`,
 * selection ring springs in (framer-motion) outside the clipped face, sweep is a one-shot CSS conic mask.
 * No layout animation, no AnimatePresence exit.
 */
export function AssetCard({ item, selected, enter, pressed, sweep, onPointerDown, onDoubleClick }: AssetCardProps) {
 const [entering] = useState(enter);
 return (
  <button
   type="button"
   className={cx("asset-card", selected && "selected", item.pendingDelete && "pending", entering && "entering", pressed && "pressed")}
   style={{ left: item.x, top: item.y, width: item.width, height: item.height, zIndex: item.zIndex }}
   aria-pressed={selected}
   aria-label={item.name || "Untitled asset"}
   onPointerDown={onPointerDown}
   onDoubleClick={onDoubleClick}
  >
   <span className="asset-face">
    <AssetPreview item={item} />
    {item.pendingDelete ? <span className="asset-badge">Pending deletion</span> : null}
   </span>
   {selected ? <motion.span className="asset-ring" aria-hidden initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={microSpring} /> : null}
   {sweep ? <span key={sweep} className="asset-sweep" aria-hidden /> : null}
  </button>
 );
}
