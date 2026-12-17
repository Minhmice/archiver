import { AnimatePresence, motion, type Variants } from "framer-motion";
import { Inbox, Trash2, Sparkles, Check, Play } from "lucide-react";
import { useRef, useState } from "react";
import type { BoardItem } from "../api";
import { AssetPreview } from "./AssetCard";
import { dur, ease, microSpring, springSnappy, springBouncy, springGentle, iconCrossfadeVariants } from "./motion";
import { projectMotionRegistry } from "./animations";
import { cx } from "./util";

export const panelTabs = [
  { id: "inspector", label: "Inspector" },
  { id: "activity", label: "Activity" },
  { id: "trash", label: "Trash" },
  { id: "motion", label: "Motion" },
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
  open: boolean;
  trashCount: number;
  children: React.ReactNode;
}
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
            {tab === value.id ? <motion.span layoutId="panel-tab-thumb" className="panel-tab-thumb" transition={springSnappy} /> : null}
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
              <AssetPreview item={item} variant={128} />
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
export function MotionPanel({ settings, onChange }: {
  settings: { inertia: boolean; blur: boolean };
  onChange: (value: { inertia: boolean; blur: boolean }) => void;
}) {
  const [selectedPreset, setSelectedPreset] = useState<string>("Snappy");
  const [activeTest, setActiveTest] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const presets = ["Snappy", "Bouncy", "Gentle"];
  const profiles = Object.entries(projectMotionRegistry);

  const triggerTest = (key: string) => {
    setActiveTest(key);
    setTimeout(() => setActiveTest(null), 1200);
  };

  const triggerCopy = (key: string) => {
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <div className="motion-panel">
      <div className="panel-heading">
        <h2>Motion Library</h2>
        <span className="badge num">{profiles.length} presets</span>
      </div>

      <fieldset className="camera-settings">
        <legend className="field-label">Canvas</legend>
        {(["inertia", "blur"] as const).map(key => (
          <label key={key}>
            {key === "inertia" ? "Inertia" : "Motion blur"}
            <input type="checkbox" checked={settings[key]} onChange={event => onChange({ ...settings, [key]: event.target.checked })} />
          </label>
        ))}
        <small>Reduce Motion on your device overrides these settings.</small>
      </fieldset>
      <div className="motion-presets-row">
        <span className="field-label">Physics Spring</span>
        <div className="palette" role="group">
          {presets.map(name => (
            <button
              key={name}
              type="button"
              className={cx("btn btn-sm", selectedPreset === name ? "btn-secondary" : "btn-ghost")}
              onClick={() => setSelectedPreset(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>

      <div className="motion-list">
        {profiles.map(([key, item]) => {
          const isTesting = activeTest === key;
          const isCopied = copiedKey === key;
          return (
            <div className="motion-item" key={key}>
              <div className="motion-header">
                <strong>{key}</strong>
                <span className="badge">{item.target}</span>
              </div>
              <p className="motion-desc">{item.uxEnhancement}</p>
              <div className="motion-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => triggerTest(key)}
                >
                  <Play size={13} strokeWidth={2} />
                  Test
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => triggerCopy(key)}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {isCopied ? (
                      <motion.span key="check" {...iconCrossfadeVariants} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <Check size={13} strokeWidth={2} />
                        Ready
                      </motion.span>
                    ) : (
                      <motion.span key="sparkle" {...iconCrossfadeVariants} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <Sparkles size={13} strokeWidth={2} />
                        Apply
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
              </div>
              {isTesting ? (
                <motion.div
                  className="motion-preview-box"
                  initial={{ scale: 0.9, opacity: 0.5 }}
                  animate={{ scale: [0.9, 1.05, 1], opacity: 1 }}
                  transition={selectedPreset === "Bouncy" ? springBouncy : selectedPreset === "Gentle" ? springGentle : springSnappy}
                >
                  <span className="motion-preview-dot" />
                  <span>Interactive physics running...</span>
                </motion.div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
