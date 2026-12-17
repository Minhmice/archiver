import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import { Inbox, Play, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BoardItem } from "../api";
import { AssetPreview } from "./AssetCard";
import { dur, ease, springBouncy, springGentle, springSnappy } from "./motion";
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

const pageFadeVariants: Variants = {
  enter: { opacity: 0 },
  center: { opacity: 1, transition: { duration: dur.state, ease: ease.out } },
  exit: { opacity: 0, transition: { duration: dur.exit, ease: ease.exit } },
};

interface SidePanelProps {
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  open: boolean;
  trashCount: number;
  children: React.ReactNode;
}
export function SidePanel({ tab, onTab, open, trashCount, children }: SidePanelProps) {
  const reduced = useReducedMotion();
  const previous = useRef(tab);
  const direction = useRef(1);
  if (previous.current !== tab) {
    const order = panelTabs.map(value => value.id);
    direction.current = order.indexOf(tab) > order.indexOf(previous.current) ? 1 : -1;
    previous.current = tab;
  }
  const move = (event: React.KeyboardEvent) => {
    const at = panelTabs.findIndex(value => value.id === tab);
    const to = event.key === "ArrowRight" ? (at + 1) % panelTabs.length
      : event.key === "ArrowLeft" ? (at - 1 + panelTabs.length) % panelTabs.length
        : event.key === "Home" ? 0
          : event.key === "End" ? panelTabs.length - 1
            : -1;
    if (to < 0) return;
    event.preventDefault();
    const next = panelTabs[to];
    onTab(next.id);
    document.getElementById(`panel-tab-${next.id}`)?.focus();
  };
  return (
    <aside className={cx("side-panel", open && "open")} aria-label="Workspace details">
      <nav className="panel-tabs" role="tablist" aria-label="Panel sections" onKeyDown={move}>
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
            {tab === value.id
              ? reduced
                ? <motion.span className="panel-tab-thumb" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: dur.feedback }} />
                : <motion.span layoutId="panel-tab-thumb" className="panel-tab-thumb" transition={springSnappy} />
              : null}
            {value.label}
            {value.id === "trash" && trashCount > 0 ? <span className="tab-count num">{trashCount}</span> : null}
          </button>
        ))}
      </nav>
      <div className="panel-body" id="panel-body" role="tabpanel" aria-labelledby={`panel-tab-${tab}`}>
        <AnimatePresence mode="wait" initial={false} custom={direction.current}>
          <motion.div key={tab} className="panel-page" custom={direction.current} variants={reduced ? pageFadeVariants : pageVariants} initial="enter" animate="center" exit="exit">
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
        <span className="badge num">{events.length} {events.length === 1 ? "event" : "events"}</span>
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
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  useEffect(() => {
    if (confirmId && !items.some(item => item.id === confirmId && item.deletedAt)) setConfirmId(null);
  }, [items, confirmId]);
  const act = async (id: string, type: string) => {
    setBusyId(id);
    setError(null);
    try {
      await onRun(type, { ids: [id] });
    } catch (cause) {
      setError({ id, message: cause instanceof Error ? cause.message : "That action failed. Try again." });
    } finally { setBusyId(null); }
  };
  const cancelConfirm = (id: string) => {
    setConfirmId(null);
    setError(null);
    setTimeout(() => document.getElementById(`purge-${id}`)?.focus(), 0);
  };
  return (
    <div className="trash">
      <div className="panel-heading">
        <h2>Trash</h2>
        <span className="badge num">{items.length}</span>
      </div>
      {items.length ? (
        items.map(item => {
          const name = item.name || "Untitled";
          const busy = busyId === item.id;
          const confirming = confirmId === item.id && !!item.deletedAt;
          return (
            <div className="trash-item" key={item.id}>
              <div className="trash-thumb">
                <AssetPreview item={item} variant={128} />
              </div>
              <div className="trash-info">
                <div className="trash-name">
                  <span>{name}</span>
                  {item.pendingDelete && !item.deletedAt ? <span className="badge warn">Pending</span> : null}
                </div>
                <div className="trash-actions">
                  {canLead && item.pendingDelete ? (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy} aria-label={`Approve deletion of ${name}`} onClick={() => void act(item.id, "approve-delete")}>Approve</button>
                  ) : null}
                  {canLead && item.deletedAt ? <button type="button" className="btn btn-ghost btn-sm" disabled={busy} aria-label={`Restore ${name}`} onClick={() => void act(item.id, "restore")}>Restore</button> : null}
                  {canLead && item.deletedAt && !confirming ? (
                    <button type="button" id={`purge-${item.id}`} className="btn btn-danger btn-sm" disabled={busy} aria-label={`Purge ${name} permanently`} onClick={() => { setError(null); setConfirmId(item.id); }}>Purge</button>
                  ) : null}
                </div>
                {confirming ? (
                  <div className="trash-confirm" role="group" aria-labelledby={`purge-title-${item.id}`} onKeyDown={event => { if (event.key === "Escape" && !busy) { event.stopPropagation(); cancelConfirm(item.id); } }}>
                    <strong id={`purge-title-${item.id}`}>Permanently delete “{name}”?</strong>
                    <p>This removes the image and its reactions from the project. It cannot be undone.</p>
                    <div className="trash-actions">
                      <button type="button" className="btn btn-secondary btn-sm" autoFocus disabled={busy} onClick={() => cancelConfirm(item.id)}>Keep in trash</button>
                      <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => void act(item.id, "purge")}>{busy ? "Deleting..." : "Delete permanently"}</button>
                    </div>
                  </div>
                ) : null}
                {error?.id === item.id ? <p className="error" role="alert">{error.message}</p> : null}
              </div>
            </div>
          );
        })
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

const presets = ["Snappy", "Bouncy", "Gentle"] as const;
type Preset = (typeof presets)[number];
const presetSpring = { Snappy: springSnappy, Bouncy: springBouncy, Gentle: springGentle } as const;

export function MotionPanel({ settings, onChange }: {
  settings: { inertia: boolean; blur: boolean };
  onChange: (value: { inertia: boolean; blur: boolean }) => void;
}) {
  const reduced = useReducedMotion();
  const [selectedPreset, setSelectedPreset] = useState<Preset>("Snappy");
  const [activeTest, setActiveTest] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const profiles = Object.entries(projectMotionRegistry);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const triggerTest = (key: string) => {
    window.clearTimeout(timer.current);
    setActiveTest(key);
    timer.current = window.setTimeout(() => setActiveTest(null), 1200);
  };

  return (
    <div className="motion-panel">
      <div className="panel-heading">
        <h2>Motion library</h2>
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

      <fieldset className="motion-presets-row">
        <legend className="field-label">Spring preset</legend>
        <div className="palette">
          {presets.map(name => (
            <label key={name} className={cx("btn btn-sm motion-preset", selectedPreset === name ? "btn-secondary" : "btn-ghost")}>
              <input type="radio" name="motion-preset" className="sr-only" value={name} checked={selectedPreset === name} onChange={() => setSelectedPreset(name)} />
              {name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="motion-list">
        {profiles.map(([key, item]) => {
          const isTesting = activeTest === key;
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
                  aria-label={`Preview ${selectedPreset} spring for ${key}`}
                  onClick={() => triggerTest(key)}
                >
                  <Play size={13} strokeWidth={2} aria-hidden />
                  Preview spring
                </button>
              </div>
              {isTesting ? (
                <motion.div
                  className="motion-preview-box"
                  role="status"
                  initial={reduced ? { opacity: 0.5 } : { scale: 0.9, opacity: 0.5 }}
                  animate={reduced ? { opacity: 1 } : { scale: [0.9, 1.05, 1], opacity: 1 }}
                  transition={reduced ? { duration: dur.state } : presetSpring[selectedPreset]}
                >
                  <span className="motion-preview-dot" aria-hidden />
                  <span>{selectedPreset} spring preview for {key}</span>
                </motion.div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

