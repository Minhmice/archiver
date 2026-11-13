import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import type { Actor, Board, Project, StudioEvent, StudioTask, StudioTaskDetail } from "../api";
import { AssistantPanel, type CreateTaskInput } from "./AssistantPanel";
import { PreviewGallery } from "./PreviewGallery";
import "./studio.css";

export interface StudioProps {
  actor: Actor;
  project: Project;
  board: Board | null;
  /** Called with the refreshed board after an explicit Save to Moodboard. */
  onBoard: (board: Board | null) => void;
  /** Task owner/Lead asked for a new branch; the node graph owns the actual branch creation. */
  onBranch?: (task: StudioTask) => void;
}

const POLL_MS = 4000;
const POLLED = ["queued", "running", "reviewing"];

const errText = (cause: unknown) => cause instanceof Error ? cause.message : "Something went wrong.";

export function Studio({ actor, project, board, onBoard, onBranch }: StudioProps) {
  const locked = actor.role === "client" || actor.guest;
  const [tasks, setTasks] = useState<StudioTask[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<StudioTaskDetail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const items = useMemo(() => (board?.items ?? []).filter(item => !item.deletedAt && item.status === "media_ready"), [board]);
  const names = useMemo(() => Object.fromEntries((board?.items ?? []).map(item => [item.assetId, item.name])), [board]);
  const status = detail?.task.status;

  useEffect(() => {
    if (locked) return;
    let live = true;
    api.assistantTasks(project.id).then(result => {
      if (!live) return;
      setTasks(result.tasks);
      const open = result.tasks.find(task => !(task.status === "stopped" && task.approvedPlanRevision === null));
      if (open) setActiveId(open.id);
    }).catch(cause => { if (live) setError(errText(cause)); });
    return () => { live = false; };
  }, [project.id, locked]);

  useEffect(() => {
    if (!activeId) return;
    let live = true;
    api.task(activeId).then(result => { if (live) setDetail(result); }).catch(cause => { if (live) setError(errText(cause)); });
    return () => { live = false; };
  }, [activeId]);

  useEffect(() => {
    if (!activeId || !status || !POLLED.includes(status)) return;
    const timer = setInterval(() => { api.task(activeId).then(setDetail).catch(() => undefined); }, POLL_MS);
    return () => clearInterval(timer);
  }, [activeId, status]);

  const refresh = useCallback(async () => { if (activeId) setDetail(await api.task(activeId)); }, [activeId]);

  const run = async (action: () => Promise<void>): Promise<boolean> => {
    setBusy(true); setError("");
    try { await action(); return true; } catch (cause) { setError(errText(cause)); return false; } finally { setBusy(false); }
  };

  const newTask = () => { setActiveId(null); setDetail(null); setError(""); };

  const create = (input: CreateTaskInput) => run(async () => {
    const result = await api.createAssistantTask(project.id, input);
    const events: StudioEvent[] = result.optionCards?.length
      ? [{ id: `options-${result.task.id}`, taskId: result.task.id, seq: 0, event: { kind: "options_requested", cards: result.optionCards }, createdAt: result.task.createdAt }]
      : [];
    setTasks(current => [result.task, ...current]);
    setDetail({ task: result.task, plan: result.plan, events, runs: [], previews: [] });
    setActiveId(result.task.id);
  });

  const task = detail?.task;
  const approve = () => { if (task && detail.plan) void run(async () => { await api.approvePlan(task.id, detail.plan!.revision); await refresh(); }); };
  const stop = () => { if (task) void run(async () => { await api.stopTask(task.id, undefined); await refresh(); }); };
  const resume = () => { if (task) void run(async () => { await api.resumeTask(task.id); await refresh(); }); };
  const cancel = () => { if (task) void run(async () => { await api.stopTask(task.id, "plan cancelled"); newTask(); }); };

  const save = async (ids: string[]) => {
    const failed: Record<string, string> = {};
    for (const id of ids) {
      try { await api.savePreview(project.id, id, true); } catch (cause) { failed[id] = errText(cause); }
    }
    if (Object.keys(failed).length < ids.length) {
      try { onBoard(await api.board(project.id)); await refresh(); } catch (cause) { setError(errText(cause)); }
    }
    return failed;
  };

  if (locked) return <section className="studio" aria-label="AI Studio"><p className="studio-empty" role="status">AI Studio is not available to Client accounts.</p></section>;

  return (
    <section className="studio" aria-label="AI Studio">
      <AssistantPanel
        actor={actor} archived={project.status === "archived"} items={items} tasks={tasks} detail={detail} busy={busy} error={error}
        onCreate={create} onApprove={approve} onCancel={cancel} onStop={stop} onResume={resume} onBranch={onBranch}
        onNewTask={newTask} onSelectTask={setActiveId}
      />
      <PreviewGallery
        previews={detail?.previews ?? []} runs={detail?.runs ?? []} events={detail?.events ?? []} names={names}
        mediaUrl={id => `/api/projects/${encodeURIComponent(project.id)}/previews/${encodeURIComponent(id)}/media`}
        canSave={project.status === "active"} onSave={save}
      />
    </section>
  );
}
