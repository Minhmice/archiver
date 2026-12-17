import { motion } from "framer-motion";
import { ImageOff, Link2, LoaderCircle } from "lucide-react";
import { memo, useState } from "react";
import type { BoardItem } from "../api";
import { springSnappy } from "./motion";
import { cx } from "./util";

type PreviewVariant = "display" | "thumbnail" | 128 | 320;

export function AssetPreview({ item, variant = "display", eager = false }: { item: BoardItem; variant?: PreviewVariant; eager?: boolean }) {
 let src = variant === "display" ? (item.mediaUrl || item.thumbnailUrl) : (item.thumbnailUrl || item.mediaUrl);
 if (typeof variant === "number" && item.thumbnailUrl) {
  src = `${item.thumbnailUrl}${item.thumbnailUrl.includes("?") ? "&" : "?"}size=${variant}`;
 }
 if (src) return <img src={src} alt={item.name} draggable={false} loading={eager ? "eager" : "lazy"} decoding="async" />;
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
 enter: boolean;
 pressed: boolean;
 sweep: number;
 variant: PreviewVariant;
 eager: boolean;
}
export const AssetCard = memo(function AssetCard({ item, selected, enter, pressed, sweep, variant, eager }: AssetCardProps) {
 const [entering] = useState(enter);
 return (
  <button
   type="button"
   className={cx("asset-card", selected && "selected", item.pendingDelete && "pending", entering && "entering", pressed && "pressed")}
   style={{ left: item.x, top: item.y, width: item.width, height: item.height, zIndex: item.zIndex }}
   aria-pressed={selected}
   aria-label={item.name || "Untitled asset"}
   data-item-id={item.id}
  >
   <span className="asset-face">
    <AssetPreview item={item} variant={variant} eager={eager} />
    {item.pendingDelete ? <span className="asset-badge">Pending deletion</span> : null}
   </span>
   {selected ? <motion.span className="asset-ring" aria-hidden initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={springSnappy} /> : null}
   {sweep ? <span key={sweep} className="asset-sweep" aria-hidden /> : null}
  </button>
 );
});
