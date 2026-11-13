export type Role = "lead" | "designer" | "task-giver" | "client";
export type ProjectId = string & { readonly __brand: "ProjectId" };
export type AssetId = string & { readonly __brand: "AssetId" };
export type BoardItemId = string & { readonly __brand: "BoardItemId" };
export type IngestMode = "normal" | "optimize";

export interface CommandEnvelope<TType extends string = string, TPayload = unknown> {
  commandId: string;
  projectId: ProjectId;
  type: TType;
  payload: TPayload;
}

// ---------------------------------------------------------------------------
// AI Studio (cloud-only: 9Router chat + image). Types only; no runtime code.
// ---------------------------------------------------------------------------

export type NodeId = string & { readonly __brand: "NodeId" };
export type EdgeId = string & { readonly __brand: "EdgeId" };
export type WorkflowId = string & { readonly __brand: "WorkflowId" };
export type BranchId = string & { readonly __brand: "BranchId" };
export type TaskId = string & { readonly __brand: "TaskId" };
export type RunId = string & { readonly __brand: "RunId" };
export type JobId = string & { readonly __brand: "JobId" };
export type ConversationId = string & { readonly __brand: "ConversationId" };
export type PreviewId = string & { readonly __brand: "PreviewId" };
export type EventId = string & { readonly __brand: "EventId" };

/** Requested model IDs; the gateway may return a normalized ID (stored separately). */
export type ChatModelId = "ag/gemini-3.8-flash-high";
export type ImageModelId = "ag/gemini-3.1-flash-image";

export type WorkflowStatus = "draft" | "active" | "archived";
export type RunStatus = "queued" | "running" | "completed" | "failed" | "stopped" | "unknown_outcome";
/** `completed` = explicit user-ended task, never an assistant quality judgment. */
export type TaskStatus =
  | "queued"
  | "planning"
  | "awaiting_approval"
  | "running"
  | "reviewing"
  | "stopped"
  | "blocked"
  | "failed"
  | "completed";
export type JobStatus = "pending" | "claimed" | "completed" | "failed" | "unknown_outcome" | "cancelled";
/** Provider call outcome; `unknown_outcome` (e.g. timeout after send) is never retried blindly. */
export type ProviderState = "not_sent" | "sent" | "succeeded" | "failed" | "unknown_outcome";
export type ProviderErrorKind =
  | "auth"
  | "invalid_model"
  | "rate_limited"
  | "malformed_tool_args"
  | "unsupported_reference"
  | "invalid_image"
  | "provider_5xx"
  | "timeout"
  | "config"
  | "permission";
export type ConversationKind = "personal" | "group";
export type SkillId = "anh" | "y" | "soi" | "noi" | "tao" | "so";
export type RunMode = "automatic";
export type SocketDataType = "text" | "image" | "number" | "option" | "review" | "branch";
export type NodeType =
  | "PromptText"
  | "ReferenceImage"
  | "OptionValue"
  | "PromptCompose"
  | "NineRouterImage"
  | "ImageReview"
  | "Branch"
  | "Preview"
  | "SaveToMoodboard";

// --- Graph ----------------------------------------------------------------

export type WidgetValue = string | number | boolean | null;

export interface NodePosition {
  x: number;
  y: number;
}

export interface WorkflowNode {
  id: NodeId;
  type: NodeType;
  position: NodePosition;
  widgetValues: Record<string, WidgetValue>;
}

export interface WorkflowEdge {
  id: EdgeId;
  source: NodeId;
  sourceSlot: string;
  target: NodeId;
  targetSlot: string;
}

export interface WorkflowGraph {
  projectId: ProjectId;
  workflowId: WorkflowId;
  revision: number;
  branchId: BranchId;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface WorkflowSocketDefinition {
  name: string;
  dataType: SocketDataType;
  required?: boolean;
}

export interface WorkflowNodeDefinition {
  type: NodeType;
  inputs: WorkflowSocketDefinition[];
  outputs: WorkflowSocketDefinition[];
  /** Output-capable (e.g. Preview, SaveToMoodboard) for reachability checks. */
  isOutput?: boolean;
  /** Review-capable (calls chat vision). */
  isReview?: boolean;
}

export interface WorkflowSummary {
  id: WorkflowId;
  projectId: ProjectId;
  name: string;
  status: WorkflowStatus;
  revision: number;
  currentBranchId: BranchId;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowBranch {
  id: BranchId;
  workflowId: WorkflowId;
  parentBranchId: BranchId | null;
  /** Immutable snapshot the branch started from. */
  sourceRevision: number;
  sourceNodeId: NodeId | null;
  createdAt: string;
}

export type GraphValidationIssue =
  | { code: "missing_node"; edgeId: EdgeId; nodeId: NodeId }
  | { code: "unknown_node_type"; nodeId: NodeId; type: string }
  | { code: "unknown_slot"; edgeId: EdgeId; slot: string }
  | { code: "incompatible_socket"; edgeId: EdgeId; from: SocketDataType; to: SocketDataType }
  | { code: "duplicate_input"; nodeId: NodeId; slot: string }
  | { code: "missing_required_input"; nodeId: NodeId; slot: string }
  | { code: "cycle"; nodeIds: NodeId[] }
  | { code: "no_reachable_output" };

export type GraphValidation = { ok: true } | { ok: false; issues: GraphValidationIssue[] };

// --- Plan -----------------------------------------------------------------

export interface OptionChoice {
  id: string;
  label: string;
  /** True for a free-text "describe it yourself" choice. */
  freeText?: boolean;
}

/** Contextual question generated from the brief; never a fixed global menu. */
export interface OptionCard {
  id: string;
  question: string;
  choices: OptionChoice[];
  multiple?: boolean;
}

export interface PlanReference {
  assetId: AssetId;
  role: string;
}

export interface PlanVariantRequest {
  label: string;
  count: number;
}

export interface AssistantPlan {
  taskId: TaskId;
  revision: number;
  goal: string;
  intendedUse: string;
  mustKeep: string[];
  flexible: string[];
  references: PlanReference[];
  /** Proposed branches; each names the workflow branch it explores. */
  branches: { branchId: BranchId; summary: string }[];
  variants: PlanVariantRequest[];
  evaluationCriteria: string[];
  chatModel: ChatModelId;
  imageModel: ImageModelId;
  runMode: RunMode;
  warnings: string[];
  createdAt: string;
}

export interface PlanApproval {
  taskId: TaskId;
  planRevision: number;
  approvedBy: string;
  approvedAt: string;
}

// --- Review ---------------------------------------------------------------

export type ReviewFinding =
  | { kind: "observation"; text: string; evidenceAssetIds: AssetId[] }
  | { kind: "inference"; text: string; evidenceAssetIds: AssetId[] }
  | { kind: "recommendation"; text: string; evidenceAssetIds: AssetId[]; proposesNextBranch?: boolean };

export interface ImageReviewResult {
  previewId: PreviewId;
  /** Compared against approved plan revision. */
  planRevision: number;
  findings: ReviewFinding[];
  requestedModel: ChatModelId;
  returnedModel: string | null;
  createdAt: string;
}

// --- Task / conversation --------------------------------------------------

export interface AssistantConversation {
  id: ConversationId;
  projectId: ProjectId;
  kind: ConversationKind;
  /** Owner for personal conversations; null for project group conversation. */
  ownerId: string | null;
  createdAt: string;
}

export interface ProviderErrorInfo {
  kind: ProviderErrorKind;
  message: string;
  httpStatus?: number;
  retryable: boolean;
}

export interface AssistantTask {
  id: TaskId;
  projectId: ProjectId;
  conversationId: ConversationId;
  conversationKind: ConversationKind;
  ownerId: string;
  attachedAssetIds: AssetId[];
  workflowId: WorkflowId | null;
  branchId: BranchId | null;
  planRevision: number | null;
  approvedPlanRevision: number | null;
  status: TaskStatus;
  stopRequested: boolean;
  iteration: number;
  providerCalls: number;
  runIds: RunId[];
  /** Last blocking/failure reason, if any. */
  error: ProviderErrorInfo | null;
  createdAt: string;
  updatedAt: string;
}

// --- Run / job ------------------------------------------------------------

export interface ProviderRequestRecord {
  endpoint: "/v1/chat/completions" | "/v1/images/generations";
  requestedModel: ChatModelId | ImageModelId;
  /** Model ID echoed by gateway; may differ from requested. */
  returnedModel: string | null;
  requestId: string | null;
  state: ProviderState;
  error: ProviderErrorInfo | null;
}

export interface WorkflowRun {
  id: RunId;
  taskId: TaskId | null;
  workflowId: WorkflowId;
  branchId: BranchId;
  /** Revision of the immutable graph snapshot this run executed. */
  graphRevision: number;
  iteration: number;
  status: RunStatus;
  providerRequests: ProviderRequestRecord[];
  createdAt: string;
  finishedAt: string | null;
}

export interface GenerationJob {
  id: JobId;
  idempotencyKey: string;
  projectId: ProjectId;
  taskId: TaskId;
  runId: RunId;
  nodeId: NodeId;
  payloadHash: string;
  status: JobStatus;
  provider: ProviderRequestRecord | null;
  attempts: number;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- Preview / lineage ----------------------------------------------------

export interface PreviewOutput {
  id: PreviewId;
  projectId: ProjectId;
  taskId: TaskId;
  runId: RunId;
  workflowId: WorkflowId;
  branchId: BranchId;
  nodeId: NodeId;
  iteration: number;
  mime: string;
  width: number;
  height: number;
  /** Server-side CAS hash; raw CAS paths are never exposed. */
  contentHash: string;
  /** Input assets (attached or same-task outputs) used to generate this preview. */
  inputAssetIds: AssetId[];
  selected: boolean;
  savedAssetId: AssetId | null;
  createdAt: string;
}

export interface AssetLineage {
  assetId: AssetId;
  previewId: PreviewId;
  taskId: TaskId;
  runId: RunId;
  workflowId: WorkflowId;
  graphRevision: number;
  nodeId: NodeId;
  parameters: Record<string, WidgetValue>;
  createdAt: string;
}

// --- Events ---------------------------------------------------------------

/** Durable append-only assistant/task events. */
export type AssistantEvent =
  | { kind: "message"; role: "user" | "assistant"; text: string; skill?: SkillId }
  | { kind: "options_requested"; cards: OptionCard[] }
  | { kind: "options_answered"; answers: Record<string, string[]> }
  | { kind: "plan_created"; plan: AssistantPlan }
  | { kind: "plan_approved"; approval: PlanApproval }
  | { kind: "tool_call"; tool: string; ok: boolean; summary: string }
  | { kind: "provider_request"; jobId: JobId; request: ProviderRequestRecord }
  | { kind: "preview_created"; previewId: PreviewId }
  | { kind: "review_created"; review: ImageReviewResult }
  | { kind: "status_changed"; from: TaskStatus; to: TaskStatus }
  | { kind: "stop_requested"; by: string }
  | { kind: "resumed"; by: string }
  | { kind: "error"; error: ProviderErrorInfo }
  | { kind: "preview_saved"; previewId: PreviewId; assetId: AssetId };

export interface StoredAssistantEvent {
  id: EventId;
  taskId: TaskId;
  projectId: ProjectId;
  seq: number;
  event: AssistantEvent;
  createdAt: string;
}

/** Server to client realtime notifications; clients refetch canonical HTTP state. */
export type WorkflowWSEvent =
  | { type: "task.updated"; projectId: ProjectId; taskId: TaskId; status: TaskStatus }
  | { type: "task.event"; projectId: ProjectId; taskId: TaskId; seq: number; event: AssistantEvent }
  | { type: "run.updated"; projectId: ProjectId; taskId: TaskId | null; runId: RunId; status: RunStatus }
  | { type: "job.updated"; projectId: ProjectId; taskId: TaskId; jobId: JobId; status: JobStatus }
  | { type: "preview.created"; projectId: ProjectId; taskId: TaskId; previewId: PreviewId }
  | { type: "preview.saved"; projectId: ProjectId; previewId: PreviewId; assetId: AssetId }
  | { type: "workflow.updated"; projectId: ProjectId; workflowId: WorkflowId; revision: number };

// --- Route payloads -------------------------------------------------------

export interface CreateWorkflowRequest {
  name: string;
}

export interface UpdateWorkflowRequest {
  /** Rejected when stale. */
  baseRevision: number;
  graph: Pick<WorkflowGraph, "nodes" | "edges">;
}

export interface CreateTaskRequest {
  conversationKind: ConversationKind;
  brief: string;
  attachedAssetIds: AssetId[];
  workflowId?: WorkflowId;
}

export interface TaskMessageRequest {
  text: string;
  answers?: Record<string, string[]>;
}

export interface ApprovePlanRequest {
  planRevision: number;
}

export interface EditPlanRequest {
  baseRevision: number;
  plan: Omit<AssistantPlan, "taskId" | "revision" | "createdAt">;
}

export interface StopTaskRequest {
  reason?: string;
}

export type ResumeTaskRequest = Record<string, never>;

export interface EnqueueRunRequest {
  workflowId: WorkflowId;
  branchId: BranchId;
  baseRevision: number;
}

export interface SavePreviewRequest {
  previewId: PreviewId;
  /** Place on board; omitted = asset only. Authorization decides if allowed. */
  placeOnBoard?: boolean;
}

export interface SavePreviewResponse {
  assetId: AssetId;
  boardItemId: BoardItemId | null;
  lineage: AssetLineage;
}

export interface ListPreviewsResponse {
  previews: PreviewOutput[];
}

export interface TaskDetail {
  task: AssistantTask;
  plan: AssistantPlan | null;
  events: StoredAssistantEvent[];
  runs: WorkflowRun[];
  previews: PreviewOutput[];
}
