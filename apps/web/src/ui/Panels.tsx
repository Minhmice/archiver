import { AnimatePresence, motion, type Variants } from "framer-motion";
import { Inbox, Trash2 } from "lucide-react";
import { useRef } from "react";
import type { BoardItem } from "../api";
import { AssetPreview } from "./AssetCard";
import { dur, ease, microSpring } from "./motion";
import { cx } from "./util";

export const panelTabs = [
  { id: "inspector", label: "Inspector" },
  { id: "activity", label: "Activity" },
  { id: "trash", label: "Trash" },
] as const;
export type PanelTab = (typeof panelTabs)[number]["id"];

const pageVariants: Variants = {
  enter: (direction: number) => ({ opacity: 0, x: direction * 14 }),
  center: { opacity: 1, x: 0, transition: { duration: dur.state, ease: ease.out } },
  exit: (direction: number) => ({ opacity: 0, x: direction * -10, transition: { duration: dur.exit, ease: ease.exit } }),
};

interface SidePanelProps {
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  /** Mobile sheet state; ignored on desktop. */
  open: boolean;
  trashCount: number;
  children: React.ReactNode;
}

/** Segmented pill tabs with a sliding thumb (layoutId); page content crossfades/slides with AnimatePresence. */
export function SidePanel({ tab, onTab, open, trashCount, children }: SidePanelProps) {
  const previous = useRef(tab);
  const direction = useRef(1);
  if (previous.current !== tab) {
    const order = panelTabs.map(value => value.id);
    direction.current = order.indexOf(tab) > order.indexOf(previous.current) ? 1 : -1;
    previous.current = tab;
  }
  const move = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const at = panelTabs.findIndex(value => value.id === tab);
    const next = panelTabs[(at + (event.key === "ArrowRight" ? 1 : -1) + panelTabs.length) % panelTabs.length];
    onTab(next.id);
    document.getElementById(`panel-tab-${next.id}`)?.focus();
  };
  return (
    <aside className={cx("side-panel", open && "open")}>
      <nav className="panel-tabs" role="tablist" aria-label="Workspace details" onKeyDown={move}>
        {panelTabs.map(value => (
          <button
            key={value.id}
            id={`panel-tab-${value.id}`}
            type="button"
            role="tab"
            className="panel-tab"
            aria-selected={tab === value.id}
            aria-controls="panel-body"
            tabIndex={tab === value.id ? 0 : -1}
            onClick={() => onTab(value.id)}
          >
            {tab === value.id ? <motion.span layoutId="panel-tab-thumb" className="panel-tab-thumb" transition={microSpring} /> : null}
            {value.label}
            {value.id === "trash" && trashCount > 0 ? <span className="tab-count num">{trashCount}</span> : null}
          </button>
        ))}
      </nav>
      <div className="panel-body" id="panel-body" role="tabpanel" aria-labelledby={`panel-tab-${tab}`}>
        <AnimatePresence mode="wait" initial={false} custom={direction.current}>
          <motion.div key={tab} className="panel-page" custom={direction.current} variants={pageVariants} initial="enter" animate="center" exit="exit">
            {children}
          </motion.div>
        </AnimatePresence>
      </div>
    </aside>
  );
}

export function Activity({ events }: { events: { id: string; actorName: string; type: string; createdAt: string }[] }) {
  return (
    <div className="activity">
      <div className="panel-heading">
        <h2>Activity</h2>
        <span className="badge num">{events.length} events</span>
      </div>
      {events.length ? (
        events.map(event => (
          <div className="event" key={event.id}>
            <span className="avatar" aria-hidden>{event.actorName.slice(0, 1).toUpperCase()}</span>
            <div className="event-body">
              <strong>{event.actorName}</strong>
              <p>{event.type.replaceAll("-", " ")}</p>
            </div>
            <time className="num" dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleDateString()}</time>
          </div>
        ))
      ) : (
        <div className="panel-empty">
          <span className="panel-empty-icon">
            <Inbox size={22} strokeWidth={1.75} aria-hidden />
          </span>
          <h3>No activity yet</h3>
          <p>Changes and reactions will appear here.</p>
        </div>
      )}
    </div>
  );
}

export function TrashPanel({ items, canLead, onRun }: { items: BoardItem[]; canLead: boolean; onRun: (type: string, payload: object) => Promise<void> }) {
  return (
    <div className="trash">
      <div className="panel-heading">
        <h2>Trash</h2>
        <span className="badge num">{items.length}</span>
      </div>
      {items.length ? (
        items.map(item => (
          <div className="trash-item" key={item.id}>
            <div className="trash-thumb">
              <AssetPreview item={item} variant="thumbnail" />
            </div>
            <div className="trash-info">
              <div className="trash-name">
                <span>{item.name || "Untitled"}</span>
                {item.pendingDelete && !item.deletedAt ? <span className="badge warn">Pending</span> : null}
              </div>
              <div className="trash-actions">
                {canLead && item.pendingDelete ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onRun("approve-delete", { ids: [item.id] })}>Approve</button>
                ) : null}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void onRun("restore", { ids: [item.id] })}>Restore</button>
                {canLead && item.deletedAt ? (
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => void onRun("purge", { ids: [item.id] })}>Purge</button>
                ) : null}
              </div>
            </div>
          </div>
        ))
      ) : (
        <div className="panel-empty">
          <span className="panel-empty-icon">
            <Trash2 size={22} strokeWidth={1.75} aria-hidden />
          </span>
          <h3>Trash is empty</h3>
          <p>Deleted references wait here for lead review.</p>
        </div>
      )}
    </div>
  );
}
