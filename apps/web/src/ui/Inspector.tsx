import { AnimatePresence, motion, useAnimate, useReducedMotion, type Variants } from "framer-motion";
import { ArrowBigUp, Check, Copy, ExternalLink, Heart, MousePointerClick, Trash, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Actor, BoardItem } from "../api";
import { AssetPreview } from "./AssetCard";
import { dur, ease, microSpring, springSnappy, springGentle, springBouncy, iconCrossfadeVariants } from "./motion";
import { cx } from "./util";

const rollVariants: Variants = {
  enter: (direction: number) => ({ y: direction > 0 ? "100%" : "-100%", opacity: 0 }),
  center: { y: 0, opacity: 1, transition: { duration: dur.state, ease: ease.out } },
  exit: (direction: number) => ({ y: direction > 0 ? "-100%" : "100%", opacity: 0, transition: { duration: dur.feedback, ease: ease.exit } }),
};

function RollingCount({ value }: { value: number }) {
  const previous = useRef(value);
  const direction = value >= previous.current ? 1 : -1;
  useEffect(() => {
    previous.current = value;
  }, [value]);
  return (
    <span className="roll num" aria-hidden>
      <AnimatePresence mode="popLayout" initial={false} custom={direction}>
        <motion.span key={value} custom={direction} variants={rollVariants} initial="enter" animate="center" exit="exit">
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function ReactButton({ active, count, label, icon: Icon, onClick }: { active: boolean; count: number; label: string; icon: LucideIcon; onClick: () => void }) {
  const [scope, animate] = useAnimate<HTMLSpanElement>();
  const reduced = useReducedMotion();
  const was = useRef(active);
  useEffect(() => {
    if (active && !was.current && !reduced && scope.current) {
      void animate(scope.current, { scale: 1.3 }, microSpring).then(() => scope.current && animate(scope.current, { scale: 1 }, microSpring));
    }
    was.current = active;
  }, [active, reduced, animate, scope]);
  return (
    <button type="button" className={cx("btn btn-ghost react-btn", active && "reacted")} aria-pressed={active} aria-label={`${label}, ${count}`} onClick={onClick}>
      <span ref={scope} className="react-icon">
        <Icon size={18} strokeWidth={1.75} aria-hidden />
      </span>
      <RollingCount value={count} />
    </button>
  );
}

const fade = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { duration: dur.state, ease: ease.out } },
  exit: { opacity: 0, transition: { duration: dur.exit, ease: ease.exit } },
};

interface InspectorProps {
  item: BoardItem | null;
  selected: string[];
  actor: Actor;
  canEdit: boolean;
  canRetry: boolean;
  colorFilter: string;
  onColor: (color: string) => void;
  onRun: (type: string, payload: object) => Promise<void>;
  onRetry: (assetId: string) => Promise<void>;
  onCopy: () => Promise<void>;
}

export function Inspector({ item, selected, actor, canEdit, canRetry, colorFilter, onColor, onRun, onRetry, onCopy }: InspectorProps) {
  const [tags, setTags] = useState(item?.tags.join(", ") || "");
  const [name, setName] = useState(item?.name || "");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setTags(item?.tags.join(", ") || "");
    setName(item?.name || "");
    setCopied(false);
  }, [item?.id, item?.name, item?.tags]);
  const handleCopy = async () => {
    await onCopy();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {item ? (
        <motion.div key={item.id} className="inspector" {...fade}>
          <div className="inspect-preview">
            <motion.div
              className="inspect-preview-inner"
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1, transition: { duration: dur.overlay, ease: ease.out, delay: 0.04 } }}
              whileHover={{ scale: 1.02 }}
              transition={springGentle}
            >
              <AssetPreview item={item} />
            </motion.div>
          </div>
          <div className="inspect-heading">
            <h2>{item.name || "Untitled"}</h2>
            <div className="inspect-sub">
              {item.format ? <span className="badge">{item.format}</span> : null}
              <span className="num">{item.fileSize ? `${Math.round(item.fileSize / 1024)} KB` : "URL source"}</span>
            </div>
          </div>
          <label className="field">
            Name
            <input
              disabled={!canEdit}
              value={name}
              onChange={e => setName(e.target.value)}
              onBlur={() => {
                const value = name.trim();
                if (value && value !== item.name) void onRun("update", { id: item.id, name: value, revision: item.revision });
              }}
              onKeyDown={e => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const value = name.trim();
                if (value && value !== item.name) void onRun("update", { id: item.id, name: value, revision: item.revision });
              }}
            />
          </label>
          <label className="field">
            Tags
            <input
              disabled={!canEdit}
              value={tags}
              onChange={e => setTags(e.target.value)}
              onBlur={() => void onRun("update", { id: item.id, tags: tags.split(",").map(tag => tag.trim()).filter(Boolean), revision: item.revision })}
              placeholder="Add tags, comma separated"
            />
          </label>
          {item.colors.length ? (
            <div className="palette-block">
              <span className="field-label">Palette</span>
              <div className="palette" role="group" aria-label="Palette">
                {item.colors.map((value, index) => (
                  <motion.span
                    key={value}
                    initial={{ opacity: 0, scale: 0.6 }}
                    animate={{ opacity: 1, scale: 1, transition: { duration: dur.state, ease: ease.out, delay: Math.min(index * 0.035, 0.25) } }}
                    whileHover={{ scale: 1.15 }}
                    whileTap={{ scale: 0.9 }}
                    transition={springSnappy}
                  >
                    <button
                      type="button"
                      className="swatch"
                      style={{ background: value }}
                      aria-label={`Filter by color ${value}`}
                      aria-pressed={colorFilter === value}
                      title={value}
                      onClick={() => onColor(colorFilter === value ? "" : value)}
                    />
                  </motion.span>
                ))}
              </div>
            </div>
          ) : null}
          {item.status === "failed" ? <div role="status">
            <p>{item.error || "Asset processing failed."}</p>
            {canRetry && item.canRetry ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onRetry(item.assetId)}>Retry</button> : null}
          </div> : null}
          <div className="reaction-row">
            <ReactButton label="Heart" icon={Heart} active={item.hearted} count={item.hearts || 0} onClick={() => void onRun("react", { id: item.id, kind: "heart" })} />
            <ReactButton label="Vote" icon={ArrowBigUp} active={item.voted} count={item.votes || 0} onClick={() => void onRun("react", { id: item.id, kind: "vote" })} />
          </div>
          <div className="copy-row">
            <button type="button" className="btn btn-primary" onClick={() => void handleCopy()} disabled={!item.mediaUrl}>
              <AnimatePresence mode="wait" initial={false}>
                {copied ? (
                  <motion.span key="check" {...iconCrossfadeVariants} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Check size={18} strokeWidth={2} aria-hidden />
                    Copied
                  </motion.span>
                ) : (
                  <motion.span key="copy" {...iconCrossfadeVariants} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Copy size={18} strokeWidth={1.75} aria-hidden />
                    Copy PNG
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
            {item.mediaUrl ? (
              <a
                href={item.mediaUrl.replace(/variant=display/, 'variant=original')}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
                title="Mở ảnh gốc độ phân giải cao trong tab mới"
              >
                <ExternalLink size={18} strokeWidth={1.75} aria-hidden />
                Original
              </a>
            ) : null}
          </div>
          <div className="inspect-meta">
            <div>
              <span>Added by</span>
              <span>{item.uploaderName}</span>
            </div>
            <div>
              <span>Added on</span>
              <span className="num">{new Date(item.createdAt).toLocaleDateString()}</span>
            </div>
          </div>
          {canEdit ? (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => void onRun("request-delete", { ids: [item.id] })}>
              <Trash size={16} strokeWidth={1.75} aria-hidden />
              Request deletion
            </button>
          ) : null}
          {actor.role === "client" ? <p className="fine-print">Clients can react and add references. Editing stays with the team.</p> : null}
        </motion.div>
      ) : (
        <motion.div key="empty" className="panel-empty" {...fade}>
          <span className="panel-empty-icon">
            <MousePointerClick size={22} strokeWidth={1.75} aria-hidden />
          </span>
          <h3>{selected.length > 1 ? `${selected.length} assets selected` : "Nothing selected"}</h3>
          <p>Select an asset on canvas to inspect metadata, react, or copy it to Figma.</p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
