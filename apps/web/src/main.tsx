import "@fontsource-variable/inter/wght.css";
import "@fontsource/jetbrains-mono/500.css";
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { createRoot } from "react-dom/client";
import { Crosshair, FileText, Link2, LoaderCircle, PanelRight, Plus, Search, Share2, Upload, UserPlus, X } from "lucide-react";
import { api, type Actor, type Board, type BoardItem, type IngestMode, type Project } from "./api";
import { enqueueUpload, listUploads, removeUpload, updateUpload, type PendingUpload } from "./uploadOutbox";
import { useRealtime } from "./useRealtime";
import { cameraToWorld, zoomAt, findFreePlacement } from "./canvas/camera";
import { RbushSpatialIndex } from "./canvas/spatial";
import type { Camera, Point } from "./canvas/types";
import { AuthScreen, Splash, type AuthMode } from "./ui/Auth";
import { BriefDialog, CreateDialog, InviteDialog, ShareDialog, UrlDialog } from "./ui/Modal";
import { ToastProvider, useToast } from "./ui/Toasts";
import { AssetCard } from "./ui/AssetCard";
import { Inspector } from "./ui/Inspector";
import { Activity, SidePanel, TrashPanel, MotionPanel, type PanelTab } from "./ui/Panels";
import { ProjectSwitcher } from "./ui/ProjectSwitcher";
import { useCameraTween, springSnappy } from "./ui/motion";
import { cx } from "./ui/util";
import { Studio } from "./studio/Studio";
import "./styles.css";
type Screen = "loading" | "auth" | "app";
const emptyCamera: Camera = { x: 0, y: 0, zoom: 1 };
const errText = (error: unknown) => error instanceof Error ? error.message : "Something went wrong";

function App() {
  const [screen, setScreen] = useState<Screen>("loading");
  const [actor, setActor] = useState<Actor | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [active, setActive] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [entryToken, setEntryToken] = useState("");

  const loadBoard = useCallback(async (id: string) => {
    const board = await api.board(id);
    setActive(board); setActor(board.actor); setScreen("app");
  }, []);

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
  return <VaultApp actor={actor!} projects={projects} board={active} onBoard={setActive} onProjects={setProjects} onLoad={loadBoard} />;
}

type DialogName = "create" | "share" | "invite" | "brief" | "url";

function VaultApp({ actor, projects, board, onBoard, onProjects, onLoad }: { actor: Actor; projects: Project[]; board: Board | null; onBoard: (board: Board | null) => void; onProjects: (projects: Project[]) => void; onLoad: (id: string) => Promise<void> }) {
  const toast = useToast();
  const [camera, setCamera] = useState<Camera>(() => { try { return board ? JSON.parse(localStorage.getItem(`archiver-camera:${board.project.id}`) || "null") || emptyCamera : emptyCamera; } catch { return emptyCamera; } });
  const [viewMode, setViewMode] = useState<"moodboard" | "studio">("moodboard");
  const [selected, setSelected] = useState<string[]>([]);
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
  const uploadBusy = useRef(new Set<string>());
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ start: Point; initial: Map<string, Point> } | null>(null);
  const panRef = useRef<{ x: number; y: number; camera: Camera } | null>(null);
  const marqueeRef = useRef<{ start: Point; current: Point } | null>(null);
  const { flyTo, cancel: cancelFly } = useCameraTween(camera, setCamera);
  const fail = useCallback((cause: unknown) => { toast.show({ tone: "error", message: errText(cause) }); }, [toast]);
  const items = board?.items || [];
  const filtered = useMemo(() => items.filter(item => !item.deletedAt && (!query || `${item.name} ${item.tags.join(" ")}`.toLowerCase().includes(query.toLowerCase())) && (!color || item.colors.includes(color))), [items, query, color]);
  const selectedItem = selected.length === 1 ? items.find(item => item.id === selected[0]) : null;
  const index = useMemo(() => new RbushSpatialIndex(filtered), [filtered]);
  const visibleItems = useMemo(() => index.search({ minX: camera.x - 600, minY: camera.y - 400, maxX: camera.x + 1800 / camera.zoom + 600, maxY: camera.y + 1000 / camera.zoom + 400 }), [index, camera]);
  const canMove = actor.role === "lead" || actor.role === "designer";
  const canAdd = true;
  const canEdit = canMove;
  const canLead = actor.role === "lead";

  const seen = useRef<{ project: string; ids: Set<string> } | null>(null);
  if (board && seen.current?.project !== board.project.id) seen.current = { project: board.project.id, ids: new Set(items.map(item => item.id)) };
  const enterIds = seen.current?.ids;
  useEffect(() => { for (const item of items) seen.current?.ids.add(item.id); }, [items]);

  const refreshRealtime = useCallback(() => { const projectId = board?.project.id; if (projectId) { void onLoad(projectId); void api.activity(projectId).then(result => setActivity(result.events)); } }, [board?.project.id, onLoad]);
  const realtime = useRealtime(board?.project.id, actor, refreshRealtime);
  useEffect(() => { if (board) { try { setCamera(JSON.parse(localStorage.getItem(`archiver-camera:${board.project.id}`) || "null") || emptyCamera); } catch { setCamera(emptyCamera); } } }, [board?.project.id]);
  useEffect(() => { if (board) localStorage.setItem(`archiver-camera:${board.project.id}`, JSON.stringify(camera)); }, [board?.project.id, camera]);
  useEffect(() => { if (board) api.activity(board.project.id).then(result => setActivity(result.events)).catch(() => undefined); }, [board?.project.id]);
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
    } catch (cause) { fail(cause); }
    finally { setTimeout(() => setPressedId(null), Math.max(0, 160 - (performance.now() - pressStart))); }
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "c" && selectedItem) { event.preventDefault(); void copyToFigma(selectedItem); }
      const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if (event.key === "1" && !event.metaKey && !event.ctrlKey && !event.altKey && !typing) flyTo(emptyCamera);
      if (event.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  });

  const runUpload = async (entry: PendingUpload) => { if (uploadBusy.current.has(entry.id)) return; uploadBusy.current.add(entry.id); try { const result = await api.upload(entry.projectId, new File([entry.file], entry.name, { type: entry.type }), entry.mode, entry.x, entry.y, entry.commandId); await removeUpload(entry.id); setOutbox(await listUploads()); if (board?.project.id === entry.projectId) onBoard(result.board); } catch (cause) { await updateUpload({ ...entry, error: errText(cause) }); setOutbox(await listUploads()); } finally { uploadBusy.current.delete(entry.id); } };
  const upload = async (file: File) => { if (!board || board.project.status === "archived" || !canAdd) return; const point = cameraToWorld({ x: 160, y: 120 }, camera); const entry: PendingUpload = { id: crypto.randomUUID(), projectId: board.project.id, file, name: file.name, type: file.type, mode, x: point.x, y: point.y, commandId: crypto.randomUUID(), error: "", createdAt: Date.now() }; try { await enqueueUpload(entry); setOutbox(await listUploads()); await runUpload(entry); } catch (cause) { fail(cause); } };
  useEffect(() => { for (const entry of outbox.filter(value => !value.error)) void runUpload(entry); }, [outbox.length]);

  const runUploadRef = useRef(runUpload);
  runUploadRef.current = runUpload;
  const outboxToasts = useRef(new Set<string>());
  useEffect(() => {
    const ids = new Set(outbox.map(entry => entry.id));
    for (const id of outboxToasts.current) if (!ids.has(id)) toast.dismiss(id);
    outboxToasts.current = ids;
    for (const entry of outbox) toast.show({
      id: entry.id, tone: entry.error ? "error" : "info", message: `${entry.name}: ${entry.error || "Queued"}`, persist: true,
      actions: [
        { label: "Retry", onClick: () => void runUploadRef.current(entry) },
        { label: "Remove", onClick: () => void removeUpload(entry.id).then(() => listUploads()).then(setOutbox) },
      ],
    });
  }, [outbox, toast]);
  useEffect(() => () => { for (const id of outboxToasts.current) toast.dismiss(id); }, [toast]);

  const run = async (type: string, payload: object) => { if (!board || board.project.status === "archived") return; setBusy(true); try { const result = await api.command(board.project.id, type, payload, board.project.revision); if (result.board) { onBoard(result.board); setSelected(selected); } if (result.project) onProjects([...projects.filter(project => project.id !== result.project!.id), result.project]); } catch (cause) { fail(cause); } finally { setBusy(false); } };
  const addUrl = async (url: string) => { if (!board || !url.trim()) return; const point = findFreePlacement(index, cameraToWorld({ x: 180, y: 140 }, camera), { width: 260, height: 190 }); try { const result = await api.addUrl(board.project.id, url.trim(), mode, point.x, point.y); onBoard(result.board); } catch (cause) { fail(cause); } };
  const pointerDown = (event: React.PointerEvent, item?: BoardItem) => { if (event.button !== 0) return; const rect = canvasRef.current!.getBoundingClientRect(); const point = cameraToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top }, camera); if (item) { const ids = event.shiftKey ? (selected.includes(item.id) ? selected.filter(id => id !== item.id) : [...selected, item.id]) : selected.includes(item.id) ? selected : [item.id]; setSelected(ids); dragRef.current = canMove ? { start: point, initial: new Map(ids.map(id => { const found = items.find(value => value.id === id)!; return [id, { x: found.x, y: found.y }]; })) } : null; } else { cancelFly(); setSelected([]); dragRef.current = null; panRef.current = { x: event.clientX, y: event.clientY, camera }; } (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId); };
  const pointerMove = (event: React.PointerEvent) => { if (panRef.current) { const pan = panRef.current; setCamera({ ...pan.camera, x: pan.camera.x - (event.clientX - pan.x) / pan.camera.zoom, y: pan.camera.y - (event.clientY - pan.y) / pan.camera.zoom }); return; } if (!dragRef.current || !board || !canEdit) return; const rect = canvasRef.current!.getBoundingClientRect(); const point = cameraToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top }, camera); const dx = point.x - dragRef.current.start.x; const dy = point.y - dragRef.current.start.y; const next = items.map(item => { const start = dragRef.current!.initial.get(item.id); return start ? { ...item, x: start.x + dx, y: start.y + dy } : item; }); onBoard({ ...board, items: next }); };
  const pointerUp = () => { panRef.current = null; if (!dragRef.current || !board || !canEdit) { dragRef.current = null; return; } const moves = selected.map(id => { const item = items.find(value => value.id === id); return item ? { id, x: item.x, y: item.y, revision: item.revision } : null; }).filter(Boolean); dragRef.current = null; if (moves.length) void run("move", { items: moves }); };
  const wheel = (event: React.WheelEvent) => { event.preventDefault(); cancelFly(); const rect = canvasRef.current!.getBoundingClientRect(); setCamera(current => zoomAt(current, { x: event.clientX - rect.left, y: event.clientY - rect.top }, event.deltaY > 0 ? 0.9 : 1.1)); };
  const createProject = async (name: string) => { try { const result = await api.createProject(name); onProjects([...projects, result.project]); await onLoad(result.project.id); setDialog(null); } catch (cause) { fail(cause); } };
  const colors = [...new Set(items.flatMap(item => item.colors))].slice(0, 8);

  if (!board) return (
    <div className="empty-workspace">
      <span className="vault-mark" aria-hidden>AV</span>
      <h1>Your vault is ready.</h1>
      <p>Create first project to begin collecting references.</p>
      <button className="btn btn-primary" onClick={() => setDialog("create")}><Plus size={18} strokeWidth={1.75} aria-hidden />Create project</button>
      {dialog === "create" ? <CreateDialog onClose={() => setDialog(null)} onCreate={createProject} /> : null}
    </div>
  );

  const dot = 24 * camera.zoom * (camera.zoom < 0.4 ? 4 : camera.zoom < 0.8 ? 2 : 1);
  const trashItems = items.filter(item => item.deletedAt || item.pendingDelete);
  const initial = (name: string) => name.slice(0, 1).toUpperCase();

  return <div className="app-shell">
    <header className="topbar">
      <ProjectSwitcher projects={projects} active={board.project.id} onSelect={id => void onLoad(id).catch(fail)} onCreate={() => setDialog("create")} />
      <div className="project-title"><strong>{board.project.name}</strong><span className="badge">{board.project.status}</span></div>
      <div className="view-mode-tabs" role="tablist" aria-label="View mode" style={{ position: "relative" }}>
        <button
          role="tab"
          aria-selected={viewMode === "moodboard"}
          className={cx("btn btn-sm", viewMode === "moodboard" ? "active" : "btn-ghost")}
          onClick={() => setViewMode("moodboard")}
          style={{ position: "relative", zIndex: 1 }}
        >
          {viewMode === "moodboard" ? <motion.span layoutId="view-mode-pill" transition={springSnappy} style={{ position: "absolute", inset: 0, borderRadius: "calc(var(--radius-sm) - 2px)", background: "var(--bg-hover)", zIndex: -1 }} /> : null}
          Moodboard
        </button>
        {actor.role !== "client" ? (
          <button
            role="tab"
            aria-selected={viewMode === "studio"}
            className={cx("btn btn-sm", viewMode === "studio" ? "active" : "btn-ghost")}
            onClick={() => setViewMode("studio")}
            style={{ position: "relative", zIndex: 1 }}
          >
            {viewMode === "studio" ? <motion.span layoutId="view-mode-pill" transition={springSnappy} style={{ position: "absolute", inset: 0, borderRadius: "calc(var(--radius-sm) - 2px)", background: "var(--bg-hover)", zIndex: -1 }} /> : null}
            AI Studio
          </button>
        ) : null}
      </div>
      <div className="top-actions">
        {board.project.status === "archived" && canLead ? <button className="btn btn-ghost btn-sm" onClick={() => void run("unarchive", {})}>Unarchive</button> : null}
        <button className="btn btn-ghost btn-sm" onClick={() => setDialog("share")} disabled={!canLead} aria-label="Share"><Share2 size={16} strokeWidth={1.75} aria-hidden /><span className="btn-label">Share</span></button>
        <button className="btn btn-ghost btn-sm" onClick={() => setDialog("invite")} disabled={!canLead} aria-label="Invite"><UserPlus size={16} strokeWidth={1.75} aria-hidden /><span className="btn-label">Invite</span></button>
        <div className="avatars">
          {realtime.users.map(user => <span className="avatar peer" key={user.id} title={`${user.name} online`}>{initial(user.name)}</span>)}
          <span className="avatar self" title={actor.name}>{initial(actor.name)}</span>
        </div>
        <button className="icon-btn panel-toggle" aria-label="Toggle details panel" aria-expanded={sheetOpen} onClick={() => setSheetOpen(open => !open)}><PanelRight size={20} strokeWidth={1.75} aria-hidden /></button>
      </div>
    </header>
    {viewMode === "studio" && actor.role !== "client" ? (
      <main className="workspace studio-workspace">
        <Studio actor={actor} project={board.project} board={board} onBoard={onBoard} />
      </main>
    ) : (
      <>
        <div className="toolbar">
          <div className="search-pill"><Search size={16} strokeWidth={1.75} aria-hidden /><input aria-label="Search assets" placeholder="Search assets or tags" value={query} onChange={e => setQuery(e.target.value)} /></div>
          {colors.length || color ? <div className="select-pill"><select aria-label="Filter by color" value={color} onChange={e => setColor(e.target.value)}><option value="">All colors</option>{[...new Set([...colors, ...(color ? [color] : [])])].map(value => <option key={value} value={value}>{value}</option>)}</select></div> : null}
          {color ? <button className="filter-chip" onClick={() => setColor("")} aria-label={`Clear color filter ${color}`}><span className="filter-swatch" style={{ background: color }} /><span className="num">{color}</span><X size={14} strokeWidth={1.75} aria-hidden /></button> : null}
          <div className="select-pill"><select aria-label="Ingest mode" value={mode} onChange={e => setMode(e.target.value as IngestMode)}><option value="normal">Normal ingest</option><option value="optimize">Optimize on ingest</option></select></div>
          <span className="toolbar-gap" />
          <label className="btn btn-secondary btn-sm file-btn"><Upload size={16} strokeWidth={1.75} aria-hidden />Add files<input type="file" multiple accept="image/*,.pdf" onChange={e => { [...(e.target.files || [])].forEach(upload); e.target.value = ""; }} /></label>
          <button className="btn btn-secondary btn-sm" onClick={() => setDialog("url")}><Link2 size={16} strokeWidth={1.75} aria-hidden />Add URL</button>
          <button className="btn btn-secondary btn-sm" onClick={() => setDialog("brief")}><FileText size={16} strokeWidth={1.75} aria-hidden />Brief</button>
        </div>
        <main className="workspace">
          <section className="canvas" ref={canvasRef} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} onWheel={wheel} style={{ cursor: dragRef.current || panRef.current ? "grabbing" : "default", backgroundSize: `${dot}px ${dot}px`, backgroundPosition: `${-camera.x * camera.zoom}px ${-camera.y * camera.zoom}px` }}>
            <div className="canvas-world" style={{ transform: `translate(${-camera.x * camera.zoom}px, ${-camera.y * camera.zoom}px) scale(${camera.zoom})` }}>
              {visibleItems.map(item => {
                const full = items.find(value => value.id === item.id);
                return full ? <AssetCard key={full.id} item={full} selected={selected.includes(full.id)} enter={!enterIds?.has(full.id)} pressed={pressedId === full.id} sweep={sweep?.id === full.id ? sweep.n : 0} onPointerDown={event => { event.stopPropagation(); pointerDown(event, full); }} onDoubleClick={() => { setTab("inspector"); setSheetOpen(true); }} /> : null;
              })}
            </div>
            <div className="canvas-hud">
              <span className="hud-stat"><span className="num">{filtered.length}</span> assets · {realtime.status}</span>
              <span className="num hud-zoom">{Math.round(camera.zoom * 100)}%</span>
              <button className="btn btn-secondary btn-sm" onClick={() => flyTo(emptyCamera)}><Crosshair size={16} strokeWidth={1.75} aria-hidden />Reset view</button>
            </div>
            {busy ? <div className="canvas-saving" role="status"><LoaderCircle className="spin" size={16} strokeWidth={1.75} aria-hidden />Saving...</div> : null}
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
          </section>
          {sheetOpen ? <div className="sheet-scrim" onClick={() => setSheetOpen(false)} aria-hidden /> : null}
          <SidePanel tab={tab} onTab={setTab} open={sheetOpen} trashCount={trashItems.length}>
            {tab === "inspector" ? <Inspector item={selectedItem ?? null} selected={selected} actor={actor} canEdit={canEdit && board.project.status === "active"} colorFilter={color} onColor={setColor} onRun={run} onCopy={async () => { if (selectedItem) await copyToFigma(selectedItem); }} />
              : tab === "activity" ? <Activity events={activity} />
                : tab === "trash" ? <TrashPanel items={trashItems} canLead={canLead} onRun={run} />
                  : <MotionPanel />}
          </SidePanel>
        </main>
      </>
    )}
    {dialog === "create" ? <CreateDialog onClose={() => setDialog(null)} onCreate={createProject} /> : null}
    {dialog === "share" ? <ShareDialog projectId={board.project.id} onClose={() => setDialog(null)} /> : null}
    {dialog === "invite" ? <InviteDialog projectId={board.project.id} onClose={() => setDialog(null)} /> : null}
    {dialog === "brief" ? <BriefDialog brief={board.project.brief} onClose={() => setDialog(null)} onSave={brief => { void run("brief", { brief }); setDialog(null); }} /> : null}
    {dialog === "url" ? <UrlDialog onClose={() => setDialog(null)} onAdd={addUrl} /> : null}
  </div>;
}

async function copyPng(item: BoardItem) {
  if (!item.mediaUrl) throw new Error('Ảnh nguồn chưa được cache.');
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('Trình duyệt chưa hỗ trợ copy ảnh. Dùng Chromium qua HTTPS.');
  const prepare = async () => {
    const response = await fetch(item.mediaUrl!.replace(/variant=display/, 'variant=original'), { credentials: 'include' });
    if (!response.ok) throw new Error('Không tải được ảnh gốc.');
    const blob = await response.blob(); const image = await createImageBitmap(blob);
    try { const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; const context = canvas.getContext('2d'); if (!context) throw new Error('Không tạo được ảnh PNG.'); context.drawImage(image, 0, 0); const { promise, resolve, reject } = Promise.withResolvers<Blob>(); canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG conversion failed')), 'image/png'); return await promise; } finally { image.close(); }
  };
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': prepare() })]);
}

createRoot(document.getElementById("root")!).render(<StrictMode><ToastProvider><App /></ToastProvider></StrictMode>);
