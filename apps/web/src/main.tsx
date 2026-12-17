import "@fontsource-variable/inter/wght.css";
import "@fontsource/jetbrains-mono/500.css";
import { lazy, StrictMode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import { createRoot } from "react-dom/client";
import { ChevronDown, FileText, Link2, PanelRight, Plus, Search, Share2, Upload, UserPlus, X } from "lucide-react";
import { api, ApiError, type Actor, type Board, type BoardItem, type BoardResponse, type IngestMode, type Project } from "./api";
import { BoardSynchronizer } from "./boardSync";
import { enqueueUpload, listUploads, removeUpload, scheduleUpload, updateUpload, type PendingUpload } from "./uploadOutbox";
import { useRealtime } from "./useRealtime";
import { cameraToWorld, findFreePlacement } from "./canvas/camera";
import { Moodboard, storedCamera } from "./canvas/Moodboard";
import { visibleSelection } from "./canvas/interaction";
import { arrangeImages } from "./canvas/layout";
import { RbushSpatialIndex } from "./canvas/spatial";
import { AuthScreen, Splash, type AuthMode } from "./ui/Auth";
import { BriefDialog, CreateDialog, InviteDialog, ShareDialog, UrlDialog } from "./ui/Modal";
import { ToastProvider, useToast } from "./ui/Toasts";
import { Inspector } from "./ui/Inspector";
import { Activity, SidePanel, TrashPanel, MotionPanel, type PanelTab } from "./ui/Panels";
import { ProjectSwitcher } from "./ui/ProjectSwitcher";
import "./styles.css";

const Studio = lazy(() => import("./studio/Studio").then(module => ({ default: module.Studio })));
type Screen = "loading" | "auth" | "app";
const noItems: BoardItem[] = [];
const errText = (error: unknown) => error instanceof Error ? error.message : "Something went wrong";

function App() {
  const [screen, setScreen] = useState<Screen>("loading");
  const [actor, setActor] = useState<Actor | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [active, setActive] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [entryToken, setEntryToken] = useState("");

  const syncRef = useRef<BoardSynchronizer | null>(null);
  const denied = useCallback(() => {
    syncRef.current?.clear();
    setActive(null); setActor(null); setProjects([]); setAuthMode("login"); setScreen("auth");
    setError("Access expired. Sign in again.");
  }, []);
  if (!syncRef.current) syncRef.current = new BoardSynchronizer(api.board, next => {
    setActive(next); setActor(next.actor); setScreen("app");
  }, cause => {
    if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) denied();
  });
  const sync = syncRef.current;
  const loadBoard = useCallback((id: string) => sync.select(id), [sync]);

  useEffect(() => {
    let alive = true;
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const invite = hash.get("invite"); const share = hash.get("share");
    if (invite || share) { setEntryToken(invite || share || ""); setAuthMode(invite ? "invite" : "share"); window.history.replaceState({}, "", window.location.pathname); }
    api.me().then(async result => {
      if (!alive) return;
      if (result.actor) {
        setActor(result.actor);
        const list = await api.projects();
        if (!alive) return;
        setProjects(list.projects);
        if (share || invite) { setScreen("auth"); return; }
        if (list.projects[0]) await loadBoard(list.projects[0].id); else setScreen("app");
      } else { setScreen("auth"); if (result.needsBootstrap) setAuthMode("bootstrap"); }
    }).catch(cause => { if (alive) { setError(errText(cause)); setScreen("auth"); } });
    return () => { alive = false; };
  }, [loadBoard]);

  const refreshProjects = async () => { const list = await api.projects(); setProjects(list.projects); return list.projects; };
  const handleAuth = async (mode: AuthMode, data: Record<string, string>) => {
    setError("");
    try {
      if (mode === "login") { const result = await api.login({ email: data.email, password: data.password }); setActor(result.actor); }
      else if (mode === "bootstrap") { const result = await api.bootstrap({ name: data.name, email: data.email, password: data.password }); setActor(result.actor); }
      else if (mode === "invite") { const result = await api.acceptInvite({ token: entryToken, name: data.name, password: data.password }); setActor(result.actor); }
      else { const result = await api.joinShare({ token: entryToken, name: data.name }); setActor(result.actor); await loadBoard(result.projectId); return; }
      const list = await refreshProjects();
      if (list[0]) await loadBoard(list[0].id); else setScreen("app");
    } catch (cause) { setError(errText(cause)); }
  };
  if (screen === "loading") return <Splash />;
  if (screen === "auth") return <AuthScreen mode={authMode} error={error} onSubmit={handleAuth} onMode={setAuthMode} />;
  return <VaultApp key={`${active?.project.id}:${actor?.id}`} actor={active?.actor ?? actor!} projects={projects} board={active} sync={sync} onProjects={setProjects} onLoad={loadBoard} onDenied={denied} />;
}

type DialogName = "create" | "share" | "invite" | "brief" | "url";

function VaultApp({ actor, projects, board, sync, onProjects, onLoad, onDenied }: { actor: Actor; projects: Project[]; board: Board | null; sync: BoardSynchronizer; onProjects: (projects: Project[]) => void; onLoad: (id: string) => Promise<void>; onDenied: () => void }) {
  const toast = useToast();
  const projectId = board?.project.id;
  const [initialCamera] = useState(() => storedCamera(projectId));
  const camera = useRef(initialCamera);
  const [settings, setSettings] = useState(() => {
    try { return { inertia: localStorage.getItem('archiver-inertia') !== 'off', blur: localStorage.getItem('archiver-blur') !== 'off' }; }
    catch { return { inertia: true, blur: true }; }
  });
  const [suspended, setSuspended] = useState(false);
  const [viewMode, setViewMode] = useState<"moodboard" | "studio">("moodboard");
  const [selection, setSelected] = useState<string[]>([]);
  const [mode, setMode] = useState<IngestMode>("normal");
  const [query, setQuery] = useState("");
  const [color, setColor] = useState("");
  const [tab, setTab] = useState<PanelTab>("inspector");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<{ id: string; actorName: string; type: string; createdAt: string }[]>([]);
  const [outbox, setOutbox] = useState<PendingUpload[]>([]);
  const [pressedId, setPressedId] = useState<string | null>(null);
  const [sweep, setSweep] = useState<{ id: string; n: number } | null>(null);
  const sweepSeq = useRef(0);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const dragCounter = useRef(0);
  const uploadScope = useRef(true);
  const attemptedUploads = useRef(new Set<string>());
  const localUploadTasks = useRef(new Map<string, Promise<void>>());
  useEffect(() => { uploadScope.current = true; return () => { uploadScope.current = false; }; }, []);
  useEffect(() => { attemptedUploads.current.clear(); }, [board?.project.status]);
  const fail = useCallback((cause: unknown) => { toast.show({ tone: "error", message: errText(cause) }); }, [toast]);
  const items = board?.items ?? noItems;
  const filtered = useMemo(() => items.filter(item => !item.deletedAt && (!query || `${item.name} ${item.tags.join(" ")}`.toLowerCase().includes(query.toLowerCase())) && (!color || item.colors.includes(color))), [items, query, color]);
  const byId = useMemo(() => new Map(filtered.map(item => [item.id, item])), [filtered]);
  const selected = useMemo(() => visibleSelection(selection, byId), [selection, byId]);
  useEffect(() => { if (selected !== selection) setSelected(selected); }, [selection, selected]);
  const selectedItem = selected.length === 1 ? byId.get(selected[0]) : null;
  const previousIndex = useRef<RbushSpatialIndex<BoardItem> | null>(null);
  const index = useMemo(() => {
    const next = previousIndex.current?.withItems(filtered) ?? new RbushSpatialIndex(filtered);
    previousIndex.current = next;
    return next;
  }, [filtered]);
  const role = board?.project.role ?? actor.role;
  const canAdd = board?.project.status === "active";
  const canEdit = !actor.guest && (role === "lead" || role === "designer");
  const canLead = !actor.guest && role === "lead";
  const canUseStudio = !actor.guest && role !== "client";

  const hidden = useRef(false);
  const refreshRealtime = useCallback(() => {
    void sync.refresh().then(() => { if (!hidden.current) setSuspended(false); }).catch(cause => { if (!(cause instanceof ApiError && [401, 403, 404].includes(cause.status))) fail(cause); });
  }, [sync, fail]);
  const onSuspend = useCallback((value: boolean) => {
    if (hidden.current === value) return;
    hidden.current = value;
    if (value) { attemptedUploads.current.clear(); sync.pause(); setSuspended(true); }
    else void sync.resume().then(() => { if (!hidden.current) setSuspended(false); }).catch(cause => {
      if (!(cause instanceof ApiError && [401, 403, 404].includes(cause.status))) fail(cause);
    });
  }, [sync, fail]);
  const realtime = useRealtime(projectId, actor, refreshRealtime, { revision: board?.project.revision, items, onDenied, onSuspend });
  useEffect(() => {
    if (!projectId || suspended || tab !== 'activity') return;
    let active = true;
    api.activity(projectId).then(result => { if (active) setActivity(result.events); }).catch(fail);
    return () => { active = false; };
  }, [projectId, board?.project.revision, tab, suspended, fail]);
  useEffect(() => { const paste = (event: ClipboardEvent) => { const file = [...(event.clipboardData?.files || [])][0]; if (file && board && canAdd && board.project.status === "active") { event.preventDefault(); void upload(file); } }; window.addEventListener("paste", paste); return () => window.removeEventListener("paste", paste); });
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer?.types?.includes("Files")) {
        dragCounter.current++;
        setDraggingFiles(true);
      }
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounter.current--;
      if (dragCounter.current <= 0) {
        dragCounter.current = 0;
        setDraggingFiles(false);
      }
    };
    const onDragOver = (e: DragEvent) => { e.preventDefault(); };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter.current = 0;
      setDraggingFiles(false);
      if (!board || board.project.status === "archived") return;
      const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith("image/") || f.name.endsWith(".pdf"));
      files.forEach(upload);
    };
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [board]);
  const copyToFigma = async (item: BoardItem) => {
    setPressedId(item.id);
    const pressStart = performance.now();
    try {
      await copyPng(item);
      const n = ++sweepSeq.current;
      setSweep({ id: item.id, n });
      setTimeout(() => setSweep(current => current?.n === n ? null : current), 800);
      toast.show({ id: "figma-copy", tone: "success", message: "Ready to paste in Figma" });
      return true;
    } catch (cause) { fail(cause); return false; }
    finally { setTimeout(() => setPressedId(null), Math.max(0, 160 - (performance.now() - pressStart))); }
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (suspended || document.querySelector('dialog[open]') || (event.target instanceof HTMLElement && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)))) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "c" && selectedItem) { event.preventDefault(); void copyToFigma(selectedItem); }
      if (event.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  });

  const outboxRead = useRef(0);
  const reloadOutbox = useCallback(async () => {
    if (!projectId) return;
    const ticket = ++outboxRead.current;
    const entries = await listUploads(actor.id, projectId);
    if (uploadScope.current && ticket === outboxRead.current) setOutbox(entries);
  }, [actor.id, projectId]);
  const runUpload = (entry: PendingUpload, retry = false) => {
    const pending = localUploadTasks.current.get(entry.id);
    if (pending) return pending;
    const task = scheduleUpload(entry.id, async () => {
      if (!uploadScope.current || hidden.current || entry.actorId !== actor.id || entry.projectId !== projectId) return false;
      const stored = (await listUploads(actor.id, projectId)).find(value => value.id === entry.id);
      if (!stored || (!retry && stored.error)) return true;
      if (!uploadScope.current || hidden.current) return false;
      const current = sync.current();
      if (!current || !sync.isReady() || current.actor.id !== entry.actorId || current.project.id !== entry.projectId || current.project.status !== "active") return false;
      let result: { board: BoardResponse };
      try {
        result = await api.upload(entry.projectId, new File([stored.file], stored.name, { type: stored.type }), stored.mode, stored.x, stored.y, stored.commandId, current.cursor, stored.actorId);
      } catch (cause) {
        await updateUpload({ ...stored, error: errText(cause) });
        if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) onDenied();
        return true;
      }
      await removeUpload(entry.id);
      if (uploadScope.current && !hidden.current) sync.accept(result.board, current.cursor);
      return true;
    }).then(attempted => { if (!attempted) attemptedUploads.current.delete(entry.id); }).finally(async () => {
      localUploadTasks.current.delete(entry.id);
      await reloadOutbox();
    });
    localUploadTasks.current.set(entry.id, task);
    return task;
  };
  const runUploadRef = useRef(runUpload);
  runUploadRef.current = runUpload;
  const upload = async (file: File) => {
    if (!board || board.project.status === "archived" || !canAdd || hidden.current) return;
    const point = cameraToWorld({ x: 160, y: 120 }, camera.current);
    const entry: PendingUpload = { id: crypto.randomUUID(), actorId: actor.id, projectId: board.project.id, file, name: file.name, type: file.type, mode, x: point.x, y: point.y, commandId: crypto.randomUUID(), error: "", createdAt: Date.now() };
    try { await enqueueUpload(entry); await reloadOutbox(); } catch (cause) { fail(cause); }
  };
  useEffect(() => { void reloadOutbox().catch(fail); }, [reloadOutbox, fail]);
  useEffect(() => {
    if (!suspended && board?.project.status === "active" && sync.isReady()) for (const entry of outbox) {
      if (entry.error || attemptedUploads.current.has(entry.id)) continue;
      attemptedUploads.current.add(entry.id);
      void runUploadRef.current(entry).catch(fail);
    }
  }, [outbox, suspended, board?.project.status, fail, sync]);

  const outboxToasts = useRef(new Set<string>());
  useEffect(() => {
    const ids = new Set(outbox.map(entry => entry.id));
    for (const id of outboxToasts.current) if (!ids.has(id)) toast.dismiss(id);
    outboxToasts.current = ids;
    for (const entry of outbox) toast.show({
      id: entry.id, tone: entry.error ? "error" : "info", message: `${entry.name}: ${entry.error || "Queued"}`, persist: true,
      actions: [
        { label: "Retry", onClick: () => void runUploadRef.current(entry, true).catch(fail) },
        { label: "Remove", onClick: () => void removeUpload(entry.id).then(reloadOutbox).catch(fail) },
      ],
    });
  }, [outbox, toast, reloadOutbox, fail]);
  useEffect(() => () => { for (const id of outboxToasts.current) toast.dismiss(id); }, [toast]);

  const run = async (type: string, payload: object, propagate = false) => {
    const current = sync.current();
    if (!current || !sync.isReady() || hidden.current || (current.project.status === "archived" && type !== "archive")) {
      if (propagate) throw new Error("Project is read-only or reconnecting.");
      return;
    }
    setBusy(true);
    try {
      // Reactions belong to one actor; moves already carry per-item revisions.
      const revision = type === "react" || type === "move" ? undefined : current.project.revision;
      const result = await api.command(current.project.id, type, payload, revision, current.cursor);
      if (result.board) sync.accept(result.board, current.cursor);
      if (result.project) onProjects([...projects.filter(project => project.id !== result.project!.id), result.project]);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) void sync.refresh().catch(fail);
      if (propagate) throw cause;
      fail(cause);
    } finally { setBusy(false); }
  };
  const moveSelectedTo = async (x: number, y: number) => {
    if (!selectedItem) throw new Error("Select an image first.");
    await run("move", { items: [{ id: selectedItem.id, x, y, revision: selectedItem.revision }] }, true);
  };
  const layoutSelected = async () => {
    const current = sync.current();
    if (!current || !canEdit || busy) return;
    const ids = new Set(selected);
    const group = current.items.filter(item => ids.has(item.id) && !item.deletedAt);
    const moves = arrangeImages(group, current.items);
    if (!moves) { fail(new Error('No room to arrange these images. Move the selection to an open area and try again.')); return; }
    if (!moves.length) return;
    try { await run('move', { items: moves }, true); }
    catch (cause) { fail(cause); }
  };
  const addUrl = async (url: string) => {
    const current = sync.current();
    if (!current || !sync.isReady() || hidden.current || current.project.status !== "active") throw new Error("Project is read-only or reconnecting.");
    const point = findFreePlacement(index, cameraToWorld({ x: 180, y: 140 }, camera.current), { width: 260, height: 190 });
    const result = await api.addUrl(current.project.id, url, mode, point.x, point.y, current.cursor);
    sync.accept(result.board, current.cursor);
  };
  const retryAsset = async (assetId: string) => {
    const current = sync.current();
    if (!current || !sync.isReady() || hidden.current || current.project.status !== "active") return;
    try { await api.retryAsset(current.project.id, assetId); await sync.refresh(); }
    catch (cause) { if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) onDenied(); else fail(cause); }
  };
  const createProject = async (name: string) => { try { const result = await api.createProject(name); onProjects([...projects, result.project]); await onLoad(result.project.id); setDialog(null); } catch (cause) { fail(cause); } };
  const colors = [...new Set(items.flatMap(item => item.colors))].slice(0, 8);
  const peers = useMemo(() => [...new Map(realtime.users.filter(user => user.id !== actor.id).map(user => [user.id, user])).values()], [realtime.users, actor.id]);

  if (!board) return (
    <div className="empty-workspace">
      <span className="vault-mark" aria-hidden>AV</span>
      <h1>Your vault is ready.</h1>
      <p>Create first project to begin collecting references.</p>
      <button className="btn btn-primary" onClick={() => setDialog("create")}><Plus size={18} strokeWidth={1.75} aria-hidden />Create project</button>
      {dialog === "create" ? <CreateDialog onClose={() => setDialog(null)} onCreate={createProject} /> : null}
    </div>
  );

  if (suspended) return <div className="empty-workspace" role="status">Checking project access…<button className="btn btn-secondary" onClick={() => location.reload()}>Reconnect</button></div>;
  const trashItems = items.filter(item => item.deletedAt || item.pendingDelete);
  const initial = (name: string) => name.slice(0, 1).toUpperCase();

  return <MotionConfig reducedMotion="user"><div className="app-shell">
    <header className="topbar">
      <div className="brand" aria-label="Archiver"><span className="brand-mark">A</span><span className="brand-name">Archiver</span></div>
      <ProjectSwitcher projects={projects} active={board.project} onSelect={id => void onLoad(id).catch(fail)} onCreate={() => setDialog("create")} onBrief={() => setDialog("brief")} />
      <nav className="view-mode-tabs" aria-label="Workspace">
        <button type="button" className="btn" aria-pressed={viewMode === "moodboard"} onClick={() => setViewMode("moodboard")}>Reference Board</button>
        {canUseStudio ? <button type="button" className="btn" aria-pressed={viewMode === "studio"} onClick={() => { setSheetOpen(false); setViewMode("studio"); }}>AI Studio</button> : null}
      </nav>
      <div className="top-actions">
        <button className="btn btn-ghost btn-sm project-brief" onClick={() => setDialog("brief")}><FileText size={16} strokeWidth={1.75} aria-hidden />Project brief</button>
        {board.project.status === "archived" && canLead ? <button className="btn btn-ghost btn-sm" onClick={() => void run("archive", { archived: false })}>Unarchive</button> : null}
        <button className="btn btn-ghost btn-sm" onClick={() => setDialog("share")} disabled={!canLead} aria-label="Share"><Share2 size={16} strokeWidth={1.75} aria-hidden /><span className="btn-label">Share</span></button>
        <button className="btn btn-ghost btn-sm" onClick={() => setDialog("invite")} disabled={!canLead} aria-label="Invite"><UserPlus size={16} strokeWidth={1.75} aria-hidden /><span className="btn-label">Invite</span></button>
        <div className="avatars">
          {peers.slice(0, 2).map(user => <span className="avatar peer" key={user.id} title={`${user.name} online`}>{initial(user.name)}</span>)}
          {peers.length > 2 ? <span className="avatar peer" title={peers.slice(2).map(user => user.name).join(", ")}>+{peers.length - 2}</span> : null}
          <span className="avatar self" title={actor.name}>{initial(actor.name)}</span>
        </div>
        {viewMode === "moodboard" || !canUseStudio ? <button className="icon-btn panel-toggle" aria-label="Toggle details panel" aria-controls="panel-body" aria-expanded={sheetOpen} onClick={() => setSheetOpen(open => !open)}><PanelRight size={20} strokeWidth={1.75} aria-hidden /></button> : null}
      </div>
    </header>
    {viewMode === "studio" && canUseStudio ? (
      <main className="workspace studio-workspace">
        <Suspense fallback={<span role="status">Opening AI Studio…</span>}>
          <Studio actor={actor} project={board.project} board={board} onRefresh={() => sync.refresh()} />
        </Suspense>
      </main>
    ) : (
      <>
        <div className="toolbar">
          <div className="search-pill"><Search size={16} strokeWidth={1.75} aria-hidden /><input aria-label="Search assets" placeholder="Search assets or tags" value={query} onChange={e => setQuery(e.target.value)} /></div>
          {colors.length || color ? <div className="select-pill"><select aria-label="Filter by color" value={color} onChange={e => setColor(e.target.value)}><option value="">All colors</option>{[...new Set([...colors, ...(color ? [color] : [])])].map(value => <option key={value} value={value}>{value}</option>)}</select></div> : null}
          {color ? <button className="filter-chip" onClick={() => setColor("")} aria-label={`Clear color filter ${color}`}><span className="filter-swatch" style={{ background: color }} /><span className="num">{color}</span><X size={14} strokeWidth={1.75} aria-hidden /></button> : null}
          <div className="select-pill"><select aria-label="Ingest mode" value={mode} onChange={e => setMode(e.target.value as IngestMode)}><option value="normal">Normal ingest</option><option value="optimize">Optimize on ingest</option></select></div>
          <span className="toolbar-gap" />
          {canAdd ? <details className="add-references">
            <summary className="btn btn-primary btn-sm"><Plus size={16} strokeWidth={1.75} aria-hidden />Add references<ChevronDown size={14} strokeWidth={1.75} aria-hidden /></summary>
            <div className="add-reference-actions">
              <button className="btn btn-secondary btn-sm" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); setDialog("url"); }}><Link2 size={16} strokeWidth={1.75} aria-hidden />Add from link</button>
              <label className="btn btn-primary btn-sm file-btn"><Upload size={16} strokeWidth={1.75} aria-hidden />Upload files<input type="file" multiple accept="image/*,.pdf" onChange={e => { [...(e.target.files || [])].forEach(upload); e.target.value = ""; e.target.closest("details")?.removeAttribute("open"); }} /></label>
            </div>
          </details> : null}
        </div>
        <main className="workspace">
          <Moodboard projectId={board.project.id} items={filtered} index={index} byId={byId} selected={selected}
            cameraRef={camera} settings={settings} status={realtime.status} busy={busy} pressedId={pressedId} sweep={sweep}
            editable={canEdit && board.project.status === 'active'} onDenied={onDenied}
            onSelect={ids => { setSelected(ids); if (ids.length) setTab('inspector'); }}
            onMove={moves => run('move', { items: moves })} onLayout={layoutSelected}>
            <AnimatePresence>
              {draggingFiles ? (
                <motion.div
                  className="canvas-drop-overlay"
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                >
                  <div className="canvas-drop-card">
                    <Upload size={36} strokeWidth={2} />
                    <strong>Drop files to add</strong>
                    <span>PNG, WebP, JPG, or PDF</span>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </Moodboard>
          {sheetOpen ? <div className="sheet-scrim" onClick={() => setSheetOpen(false)} aria-hidden /> : null}
          <SidePanel tab={tab} onTab={setTab} open={sheetOpen} trashCount={trashItems.length}>
            {tab === "inspector" ? <Inspector item={selectedItem ?? null} selected={selected} actor={actor} canEdit={canEdit && canAdd} canRetry={canAdd} colorFilter={color} onColor={setColor} onRun={run} onMove={moveSelectedTo} onRetry={retryAsset} onCopy={async () => selectedItem ? copyToFigma(selectedItem) : false} />
              : tab === "activity" ? <Activity events={activity} />
                : tab === "trash" ? <TrashPanel items={trashItems} canLead={canLead && canAdd} onRun={(type, payload) => run(type, payload, true)} />
                  : <MotionPanel settings={settings} onChange={value => {
                    setSettings(value);
                    try {
                      localStorage.setItem('archiver-inertia', value.inertia ? 'on' : 'off');
                      localStorage.setItem('archiver-blur', value.blur ? 'on' : 'off');
                    } catch { toast.show({ tone: 'info', message: 'Motion settings apply to this session only.' }); }
                  }} />}
          </SidePanel>
        </main>
      </>
    )}
    {dialog === "create" ? <CreateDialog onClose={() => setDialog(null)} onCreate={createProject} /> : null}
    {dialog === "share" ? <ShareDialog projectId={board.project.id} onClose={() => setDialog(null)} /> : null}
    {dialog === "invite" ? <InviteDialog projectId={board.project.id} onClose={() => setDialog(null)} /> : null}
    {dialog === "brief" ? <BriefDialog brief={board.project.brief} onClose={() => setDialog(null)} onSave={brief => { void run("brief", { brief }); setDialog(null); }} /> : null}
    {dialog === "url" ? <UrlDialog onClose={() => setDialog(null)} onAdd={addUrl} /> : null}
  </div></MotionConfig>;
}

async function copyPng(item: BoardItem) {
  if (!item.mediaUrl) throw new Error('Source image is not cached yet.');
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('This browser cannot copy images. Use Chromium over HTTPS.');
  const prepare = async () => {
    const response = await fetch(item.mediaUrl!.replace(/variant=display/, 'variant=original'), { credentials: 'include' });
    if (!response.ok) throw new Error('Could not load the original image.');
    const blob = await response.blob();
    if (blob.type === 'image/png') return blob;
    const canvas = document.createElement('canvas');
    try {
      const image = await createImageBitmap(blob);
      try {
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not create the PNG.');
        context.drawImage(image, 0, 0);
      } finally { image.close(); }
      const { promise, resolve, reject } = Promise.withResolvers<Blob>();
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG conversion failed')), 'image/png');
      return await promise;
    } finally { canvas.width = canvas.height = 0; }
  };
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': prepare() })]);
}

createRoot(document.getElementById("root")!).render(<StrictMode><ToastProvider><App /></ToastProvider></StrictMode>);
