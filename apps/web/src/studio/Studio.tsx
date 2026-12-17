import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import type { Actor, Board, Project, StudioAnswer, StudioEvent, StudioTask, StudioTaskDetail } from "../api";
import { AssistantPanel, type CreateTaskInput } from "./AssistantPanel";
import { PreviewGallery } from "./PreviewGallery";
import { WorkflowPanel } from "./WorkflowPanel";
import { errText, useWorkflow } from "./useWorkflow";
import "./studio.css";

export interface StudioProps {
  actor: Actor;
  project: Project;
  board: Board | null;
  onRefresh: () => Promise<void>;
}

const POLL_MS = 4000;
const POLLED = ["queued", "running", "reviewing"];
const REFRESH_FAILED = "The task changed, but the latest state could not be loaded. Reload to see it.";

export function Studio(props: StudioProps) {
  if (props.actor.guest || props.project.role === "client") {
    return <section className="studio" aria-label="AI Studio"><p className="studio-empty" role="status">AI Studio is not available to Client accounts.</p></section>;
  }
  return <StudioWorkspace key={props.project.id} {...props} />;
}

function StudioWorkspace({ actor, project, board, onRefresh }: StudioProps) {
  const archived = project.status === "archived";
  const [tasks, setTasks] = useState<StudioTask[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<StudioTaskDetail | null>(null);
  const [attached, setAttached] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [syncError, setSyncError] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const detail = loaded && loaded.task.id === activeId ? loaded : null;
  const task = detail?.task;
  const status = task?.status;
  const workflow = useWorkflow(project.id, task?.workflowId ?? null, true, !archived);

  const items = useMemo(() => (board?.items ?? []).filter(item => !item.deletedAt && item.status === "media_ready"), [board]);
  const names = useMemo(() => Object.fromEntries((board?.items ?? []).map(item => [item.assetId, item.name])), [board]);
  const assets = useMemo(() => items.map(item => ({ assetId: item.assetId, name: item.name })), [items]);

  const accept = useCallback((result: StudioTaskDetail) => {
    setLoaded(result);
    setTasks(current => current.map(value => (value.id === result.task.id ? result.task : value)));
    setSyncError("");
  }, []);

  useEffect(() => {
    let live = true;
    api.assistantTasks(project.id).then(result => {
      if (!live) return;
      setTasks(result.tasks);
      const open = result.tasks.find(value => !(value.status === "stopped" && value.approvedPlanRevision === null));
      if (open) setActiveId(current => current ?? open.id);
    }).catch(cause => { if (live) setError(errText(cause)); });
    return () => { live = false; };
  }, [project.id]);

  useEffect(() => {
    if (!activeId) return;
    let live = true;
    api.task(activeId).then(result => { if (live) accept(result); }).catch(cause => {
      if (!live) return;
      setError(errText(cause));
      if (loadedRef.current?.task.id !== activeId) setActiveId(null);
    });
    return () => { live = false; };
  }, [activeId, accept]);

  useEffect(() => {
    if (!activeId || !status || !POLLED.includes(status)) return;
    let live = true;
    const timer = setInterval(() => {
      api.task(activeId).then(result => { if (live) accept(result); }).catch(() => { if (live) setSyncError("Live updates are delayed. Retrying automatically."); });
    }, POLL_MS);
    return () => { live = false; clearInterval(timer); };
  }, [activeId, status, accept]);

  const refresh = useCallback(async () => {
    if (!activeId) return;
    const result = await api.task(activeId);
    if (alive.current) accept(result);
  }, [activeId, accept]);

  const settle = async () => {
    try { await refresh(); } catch { if (alive.current) setSyncError(REFRESH_FAILED); }
  };

  const run = async (action: () => Promise<void>): Promise<boolean> => {
    setBusy(true); setError(""); setNotice("");
    try {
      await action();
      return true;
    } catch (cause) {
      if (alive.current) setError(errText(cause));
      return false;
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const newTask = () => { setActiveId(null); setError(""); setNotice(""); setSyncError(""); };

  const selectTask = (id: string) => {
    if (!id || id === activeId) return;
    setError(""); setNotice(""); setSyncError("");
    setActiveId(id);
  };

  const create = (input: CreateTaskInput) => run(async () => {
    const result = await api.createAssistantTask(project.id, { ...input, ...(workflow.workflow ? { workflowId: workflow.workflow.id } : {}) });
    if (!alive.current) return;
    const events: StudioEvent[] = result.optionCards?.length
      ? [{ id: `options-${result.task.id}`, taskId: result.task.id, seq: 0, event: { kind: "options_requested", cards: result.optionCards }, createdAt: result.task.createdAt }]
      : [];
    setTasks(current => [result.task, ...current]);
    setLoaded({ task: result.task, plan: result.plan, events, runs: [], previews: [] });
    setActiveId(result.task.id);
    setAttached([]);
    if (workflow.dirty) setNotice("The task uses the saved workflow. Unsaved graph changes were not included.");
  });

  const answer = (answers: StudioAnswer[]) => run(async () => {
    if (!task || !detail?.plan) throw new Error("There is no plan to answer.");
    try {
      const result = await api.answerTask(task.id, detail.plan.revision, answers);
      if (alive.current) {
        setLoaded(current => (current && current.task.id === result.task.id ? { ...current, task: result.task, plan: result.plan } : current));
        setTasks(current => current.map(value => (value.id === result.task.id ? result.task : value)));
      }
    } catch (cause) {
      void settle();
      throw cause;
    }
    await settle();
  });

  const approve = () => {
    if (!task || !detail?.plan) return;
    const revision = detail.plan.revision;
    void run(async () => {
      try {
        await api.approvePlan(task.id, revision);
      } catch (cause) {
        void settle();
        throw cause;
      }
      await settle();
    });
  };

  const stop = () => { if (task) void run(async () => { await api.stopTask(task.id, undefined); await settle(); }); };
  const resume = () => { if (task) void run(async () => { await api.resumeTask(task.id); await settle(); }); };
  const cancel = () => {
    if (!task) return;
    void run(async () => {
      const result = await api.stopTask(task.id, "plan cancelled");
      if (!alive.current) return;
      setTasks(current => current.map(value => (value.id === result.task.id ? result.task : value)));
      newTask();
    });
  };

  const branchTask = async () => {
    setError(""); setNotice("");
    const message = await workflow.createBranch();
    if (!alive.current) return;
    if (message) setError(message);
    else setNotice("Created a branch of this workflow. Switch to it in the Workflow panel.");
  };

  const attachAsset = (assetId: string) => {
    setError(""); setNotice("");
    const item = items.find(value => value.assetId === assetId);
    if (archived) setError("This campaign is archived. References cannot be changed.");
    else if (!item) setError("That image is not ready on the Reference Board.");
    else if (attached.includes(assetId)) setNotice(`${item.name} is already attached to the next task.`);
    else {
      setAttached(current => [...current, assetId]);
      setNotice(`Attached ${item.name} to the next task.`);
    }
  };

  const save = async (ids: string[]) => {
    const failed: Record<string, string> = {};
    for (const id of ids) {
      try { await api.savePreview(project.id, id, true); } catch (cause) { failed[id] = errText(cause); }
    }
    if (alive.current && Object.keys(failed).length < ids.length) {
      try {
        await onRefresh();
        if (alive.current) await refresh();
      } catch (cause) { if (alive.current) setError(errText(cause)); }
    }
    return failed;
  };

  return (
    <section className="studio" aria-label="AI Studio">
      <AssistantPanel
        actor={actor} projectRole={project.role} archived={archived} items={items} tasks={tasks} activeId={activeId} detail={detail} attached={attached}
        busy={busy} error={error} notice={notice} syncError={syncError}
        onAttachedChange={setAttached} onCreate={create} onAnswer={answer} onApprove={approve} onCancel={cancel} onStop={stop} onResume={resume}
        onBranch={() => void branchTask()} onNewTask={newTask} onSelectTask={selectTask}
      />
      <div className="studio-side">
        <WorkflowPanel controller={workflow} assets={assets} archived={archived} onAttachAsset={attachAsset} />
        <PreviewGallery
          previews={detail?.previews ?? []} runs={detail?.runs ?? []} events={detail?.events ?? []} names={names}
          mediaUrl={id => `/api/projects/${encodeURIComponent(project.id)}/previews/${encodeURIComponent(id)}/media`}
          canSave={!archived} onSave={save}
        />
      </div>
    </section>
  );
}
