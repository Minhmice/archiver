import type {
  AssetId,
  ConversationId,
  ConversationKind,
  PreviewId,
  ProjectId,
  Role,
  TaskId,
  TaskStatus,
} from '@archiver/contracts';
import type { AssistantPlan } from '@archiver/contracts';

export interface ProjectAssetMetadata {
  id: AssetId;
  name: string;
  tags?: string[];
  colors?: string[];
  width?: number | null;
  height?: number | null;
}

export interface BuildProjectContextOptions {
  projectId: ProjectId;
  actor: { id: string; role: Role };
  conversation: {
    id: ConversationId;
    kind: ConversationKind;
    ownerId: string;
  };
  task?: {
    id: TaskId;
    requestedBy: string;
    attachedAssetIds?: AssetId[];
    outputPreviewIds?: PreviewId[];
    status?: TaskStatus;
  };
  project: {
    id: ProjectId;
    name: string;
    brief?: string;
  };
  projectAssets?: ProjectAssetMetadata[];
}

export interface ProjectContext {
  projectId: ProjectId;
  projectName: string;
  projectBrief: string;
  conversationId: ConversationId;
  conversationKind: ConversationKind;
  actor: { id: string; role: Role };
  taskId?: TaskId;
  searchableAssets: ProjectAssetMetadata[];
  allowedGenerationAssetIds: AssetId[];
}

export function buildProjectContext(options: BuildProjectContextOptions): ProjectContext {
  const { actor, conversation, project, task, projectAssets = [] } = options;

  // Authorization check: Clients cannot access AI Studio
  if (actor.role === 'client') {
    throw new Error('Client cannot use AI Studio; access denied.');
  }

  // Scope check: Personal conversation is restricted to owner and lead
  if (conversation.kind === 'personal') {
    if (actor.id !== conversation.ownerId && actor.role !== 'lead') {
      throw new Error('Personal conversation scope error: only conversation owner or lead may access.');
    }
  }

  // Generation inputs are strictly task-attached assets plus same-task outputs
  const taskAttached = (task?.attachedAssetIds ?? []) as AssetId[];
  const taskOutputs = ((task?.outputPreviewIds ?? []) as unknown as AssetId[]);
  const allowedGenerationAssetIds = Array.from(new Set([...taskAttached, ...taskOutputs]));

  return {
    projectId: project.id,
    projectName: project.name,
    projectBrief: project.brief ?? '',
    conversationId: conversation.id,
    conversationKind: conversation.kind,
    actor,
    taskId: task?.id,
    searchableAssets: projectAssets,
    allowedGenerationAssetIds,
  };
}

// ---------------------------------------------------------------------------
// Tool allowlist and execution
// ---------------------------------------------------------------------------

export const ALLOWED_ASSISTANT_TOOLS: Record<string, true> = {
  search_project_assets: true,
  inspect_attached_image: true,
  inspect_asset_pixels: true,
  draft_plan: true,
  update_plan: true,
  create_workflow_branch: true,
  enqueue_generation_job: true,
  review_preview: true,
  stop_task: true,
  resume_task: true,
  get_task_history: true,
};

const FORBIDDEN_TOOL_PATTERNS = [
  /shell|bash|cmd|exec|system|eval/i,
  /read_file|write_file|delete_file|fs_/i,
  /permission|role|user_config|project_config/i,
];

export interface AssistantToolHandlers {
  searchAssets?: (query: { name?: string; tag?: string }) => Promise<unknown>;
  inspectImage?: (assetId: AssetId) => Promise<unknown>;
  draftPlan?: (args: unknown) => Promise<unknown>;
  createBranch?: (args: unknown) => Promise<unknown>;
  enqueueGeneration?: (args: { prompt: string; referenceAssetIds?: AssetId[] }) => Promise<unknown>;
  reviewPreview?: (args: unknown) => Promise<unknown>;
  stopTask?: (reason?: string) => Promise<unknown>;
  resumeTask?: () => Promise<unknown>;
  getHistory?: () => Promise<unknown>;
}

export interface AssistantToolContext {
  projectId: ProjectId;
  taskId: TaskId;
  actor: { id: string; role: Role };
  approvedPlan?: AssistantPlan | null;
  taskAttachedAssetIds?: AssetId[];
  taskOutputAssetIds?: AssetId[];
  taskStatus?: TaskStatus;
  handlers?: AssistantToolHandlers;
}

export interface ToolExecutionResult {
  ok: boolean;
  result?: unknown;
  error?: string;
  summary?: string;
}

export async function executeAssistantTool(
  toolName: string,
  args: Record<string, unknown>,
  context: AssistantToolContext,
): Promise<ToolExecutionResult> {
  // 1. Explicitly forbidden: Save to Moodboard is a user action, not an assistant tool
  if (toolName === 'save_to_moodboard') {
    return {
      ok: false,
      error: 'Save to Moodboard is an explicit user action and is forbidden as an assistant autonomous tool.',
      summary: 'Denied save_to_moodboard call',
    };
  }

  // 2. Explicitly forbidden: shell, arbitrary file access, permission/config modifications
  for (const pattern of FORBIDDEN_TOOL_PATTERNS) {
    if (pattern.test(toolName)) {
      return {
        ok: false,
        error: `Tool forbidden: execution of '${toolName}' is disallowed for security reasons.`,
        summary: `Blocked forbidden tool: ${toolName}`,
      };
    }
  }

  // 3. Must be in the allowlist
  if (!ALLOWED_ASSISTANT_TOOLS[toolName]) {
    return {
      ok: false,
      error: `Tool '${toolName}' is not in the assistant allowlist.`,
      summary: `Rejected non-allowlisted tool: ${toolName}`,
    };
  }

  // 4. Role authorization: client cannot execute assistant tools
  if (context.actor.role === 'client') {
    return {
      ok: false,
      error: 'Clients are not permitted to use AI Studio assistant tools.',
      summary: 'Client role denied',
    };
  }

  // 5. Special enforcement for enqueue_generation_job
  if (toolName === 'enqueue_generation_job') {
    if (!context.approvedPlan) {
      return {
        ok: false,
        error: 'Cannot enqueue generation job: plan has not been approved.',
        summary: 'Generation denied: plan not approved',
      };
    }

    const requestedRefs = (args.referenceAssetIds as AssetId[] | undefined) ?? [];
    const allowedRefs = new Set([
      ...(context.taskAttachedAssetIds ?? []),
      ...(context.taskOutputAssetIds ?? []),
    ]);

    for (const refId of requestedRefs) {
      if (!allowedRefs.has(refId)) {
        return {
          ok: false,
          error: `Forbidden generation reference: asset '${refId}' is not attached to this task or an output of this task.`,
          summary: `Denied unattached asset ${refId} for generation`,
        };
      }
    }

    if (context.handlers?.enqueueGeneration) {
      const res = await context.handlers.enqueueGeneration({
        prompt: String(args.prompt ?? ''),
        referenceAssetIds: requestedRefs,
      });
      return { ok: true, result: res, summary: 'Enqueued generation job' };
    }

    return { ok: true, result: { enqueued: true }, summary: 'Enqueued generation job' };
  }

  // 6. Search project assets (assistant may search metadata and thumbnails of all readable project assets)
  if (toolName === 'search_project_assets') {
    if (context.handlers?.searchAssets) {
      const res = await context.handlers.searchAssets(args as { name?: string; tag?: string });
      return { ok: true, result: res, summary: 'Searched project assets' };
    }
    return { ok: true, result: [], summary: 'Searched project assets' };
  }

  // 7. Inspect image pixels (pixel-level analysis allowed on project assets)
  if (toolName === 'inspect_asset_pixels' || toolName === 'inspect_attached_image') {
    const assetId = args.assetId as AssetId;
    if (context.handlers?.inspectImage && assetId) {
      const res = await context.handlers.inspectImage(assetId);
      return { ok: true, result: res, summary: `Inspected image ${assetId}` };
    }
    return { ok: true, result: { inspected: true }, summary: `Inspected image ${assetId}` };
  }

  // 8. Stop / resume task control
  if (toolName === 'stop_task') {
    if (context.handlers?.stopTask) {
      const res = await context.handlers.stopTask(args.reason as string | undefined);
      return { ok: true, result: res, summary: 'Task stopped' };
    }
    return { ok: true, result: { stopped: true }, summary: 'Task stopped' };
  }

  if (toolName === 'resume_task') {
    if (context.handlers?.resumeTask) {
      const res = await context.handlers.resumeTask();
      return { ok: true, result: res, summary: 'Task resumed' };
    }
    return { ok: true, result: { resumed: true }, summary: 'Task resumed' };
  }

  // 9. History / draft / branch
  if (toolName === 'get_task_history') {
    if (context.handlers?.getHistory) {
      const res = await context.handlers.getHistory();
      return { ok: true, result: res, summary: 'Retrieved task history' };
    }
    return { ok: true, result: [], summary: 'Retrieved task history' };
  }

  if (toolName === 'draft_plan' || toolName === 'update_plan') {
    if (context.handlers?.draftPlan) {
      const res = await context.handlers.draftPlan(args);
      return { ok: true, result: res, summary: 'Drafted plan' };
    }
    return { ok: true, result: args, summary: 'Drafted plan' };
  }

  if (toolName === 'create_workflow_branch') {
    if (context.handlers?.createBranch) {
      const res = await context.handlers.createBranch(args);
      return { ok: true, result: res, summary: 'Created workflow branch' };
    }
    return { ok: true, result: args, summary: 'Created workflow branch' };
  }

  return { ok: true, result: args, summary: `Executed ${toolName}` };
}
