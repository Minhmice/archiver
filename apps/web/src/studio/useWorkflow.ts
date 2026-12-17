import { useEffect, useMemo, useRef, useState } from "react";
import type { NodeId, WorkflowGraph, WorkflowNodeDefinition } from "@archiver/contracts";
import { api } from "../api";
import type { StudioBranch, StudioWorkflow } from "../api";

export const errText = (cause: unknown) => (cause instanceof Error ? cause.message : "Something went wrong.");

export interface WorkflowController {
  definitions: WorkflowNodeDefinition[];
  workflow: StudioWorkflow | null;
  graph: WorkflowGraph | null;
  dirty: boolean;
  stale: boolean;
  branches: StudioBranch[];
  currentBranchId: string | null;
  loading: boolean;
  busy: boolean;
  error: string;
  notice: string;
  change: (next: WorkflowGraph) => void;
  save: () => Promise<string | null>;
  discard: () => void;
  reload: () => Promise<void>;
  createBranch: (nodeId?: NodeId) => Promise<string | null>;
  switchBranch: (branchId: string) => Promise<string | null>;
}

interface Draft {
  graph: WorkflowGraph;
  base: number;
}

const sanitize = (graph: WorkflowGraph): WorkflowGraph => ({
  ...graph,
  nodes: Array.isArray(graph?.nodes) ? graph.nodes : [],
  edges: Array.isArray(graph?.edges) ? graph.edges : [],
});

export function useWorkflow(projectId: string, workflowId: string | null, enabled: boolean, canEdit: boolean): WorkflowController {
  const [definitions, setDefinitions] = useState<WorkflowNodeDefinition[]>([]);
  const [workflows, setWorkflows] = useState<StudioWorkflow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [branches, setBranches] = useState<StudioBranch[]>([]);
  const [currentBranchId, setCurrentBranchId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const projectRef = useRef(projectId);
  projectRef.current = projectId;
  const requestedRef = useRef<string | null>(null);

  const workflow = useMemo(() => {
    if (workflowId) return workflows.find(item => item.id === workflowId) ?? null;
    return [...workflows].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? null;
  }, [workflows, workflowId]);
  const workflowKey = workflow?.id ?? null;
  const draft = workflowKey ? drafts[workflowKey] : undefined;
  const graph = useMemo(() => (workflow ? draft?.graph ?? sanitize(workflow.graph) : null), [workflow, draft]);
  const stale = !!workflow && !!draft && draft.base !== workflow.revision;

  useEffect(() => {
    requestedRef.current = null;
    setDefinitions([]); setWorkflows([]); setDrafts({}); setBranches([]); setCurrentBranchId(null); setError(""); setNotice(""); setLoading(false);
    if (!enabled) return;
    let live = true;
    setLoading(true);
    Promise.all([api.nodeDefinitions(), api.workflows(projectId)])
      .then(([defs, list]) => {
        if (!live) return;
        setDefinitions(defs.definitions);
        setWorkflows(list.workflows);
      })
      .catch(cause => { if (live) setError(errText(cause)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [projectId, enabled]);

  useEffect(() => {
    if (!enabled || loading || !workflowId || workflow || requestedRef.current === workflowId) return;
    requestedRef.current = workflowId;
    const pid = projectId;
    api.workflows(pid)
      .then(list => { if (projectRef.current === pid) setWorkflows(list.workflows); })
      .catch(cause => { if (projectRef.current === pid) setError(errText(cause)); });
  }, [enabled, loading, workflowId, workflow, projectId]);

  useEffect(() => {
    setBranches([]); setCurrentBranchId(null);
    if (!workflowKey) return;
    let live = true;
    api.branches(workflowKey)
      .then(result => {
        if (!live) return;
        setBranches(result.branches);
        setCurrentBranchId(result.currentBranchId);
      })
      .catch(cause => { if (live) setError(errText(cause)); });
    return () => { live = false; };
  }, [workflowKey]);

  const act = async (task: () => Promise<void>): Promise<string | null> => {
    setBusy(true); setError(""); setNotice("");
    try { await task(); return null; } catch (cause) { const message = errText(cause); setError(message); return message; } finally { setBusy(false); }
  };

  const refreshBranches = async (id: string) => {
    const pid = projectId;
    const result = await api.branches(id);
    if (projectRef.current !== pid) return;
    setBranches(result.branches);
    setCurrentBranchId(result.currentBranchId);
  };

  const dropDraft = (id: string) => setDrafts(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));

  const change = (next: WorkflowGraph) => {
    if (!workflow || !canEdit || busy) return;
    setDrafts(current => ({ ...current, [workflow.id]: { graph: next, base: current[workflow.id]?.base ?? workflow.revision } }));
  };

  const save = () => act(async () => {
    if (!workflow || !draft) throw new Error("There are no workflow changes to save.");
    if (!canEdit) throw new Error("This campaign is archived. The workflow is read-only.");
    const pid = projectId;
    const result = await api.saveWorkflow(workflow.id, draft.base, { nodes: draft.graph.nodes, edges: draft.graph.edges });
    if (projectRef.current !== pid) return;
    setWorkflows(current => current.map(item => (item.id === result.workflow.id ? result.workflow : item)));
    dropDraft(workflow.id);
    setNotice("Workflow saved.");
  });

  const discard = () => {
    if (!workflow) return;
    setError(""); setNotice("");
    dropDraft(workflow.id);
  };

  const reload = async () => {
    const pid = projectId;
    setError(""); setNotice("");
    setBusy(true);
    try {
      const [defs, list] = await Promise.all([api.nodeDefinitions(), api.workflows(pid)]);
      if (projectRef.current !== pid) return;
      setDefinitions(defs.definitions);
      setWorkflows(list.workflows);
      if (workflowKey) await refreshBranches(workflowKey);
    } catch (cause) {
      if (projectRef.current === pid) setError(errText(cause));
    } finally {
      setBusy(false);
    }
  };

  const createBranch = (nodeId?: NodeId) => act(async () => {
    if (!workflow || !graph) throw new Error("There is no workflow to branch from.");
    if (!canEdit) throw new Error("This campaign is archived. The workflow is read-only.");
    if (draft) throw new Error("Save your workflow changes before creating a branch.");
    const node = nodeId ? graph.nodes.find(item => item.id === nodeId) : undefined;
    const label = typeof node?.widgetValues.name === "string" ? node.widgetValues.name.trim() : "";
    const pid = projectId;
    const { branch } = await api.createBranch(workflow.id, { name: label || `Branch ${branches.length + 1}`, baseRevision: workflow.revision, ...(nodeId ? { sourceNodeId: nodeId } : {}) });
    await refreshBranches(workflow.id);
    if (projectRef.current === pid) setNotice(`Created branch ${branch.name}.`);
  });

  const switchBranch = (branchId: string) => act(async () => {
    if (!workflow) throw new Error("There is no workflow to switch.");
    if (!canEdit) throw new Error("This campaign is archived. The workflow is read-only.");
    if (draft) throw new Error("Save or discard your workflow changes before switching branches.");
    if (!branchId || branchId === currentBranchId) return;
    const pid = projectId;
    const result = await api.switchBranch(workflow.id, branchId, workflow.revision);
    if (projectRef.current !== pid) return;
    setWorkflows(current => current.map(item => (item.id === result.workflow.id ? result.workflow : item)));
    await refreshBranches(workflow.id);
    if (projectRef.current === pid) setNotice(`Switched to ${branches.find(item => item.id === branchId)?.name ?? "the selected branch"}.`);
  });

  return { definitions, workflow, graph, dirty: !!draft, stale, branches, currentBranchId, loading, busy, error, notice, change, save, discard, reload, createBranch, switchBranch };
}
