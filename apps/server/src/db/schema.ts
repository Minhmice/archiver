import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const id = (name: string) => text(name).primaryKey();
const now = () => text("created_at").notNull();

export const users = sqliteTable("users", {
  id: id("id"), email: text("email").notNull().unique(), name: text("name").notNull(), passwordHash: text("password_hash").notNull(), role: text("role").notNull(), createdAt: now(),
});
export const sessions = sqliteTable("sessions", { id: id("id"), userId: text("user_id").notNull(), expiresAt: text("expires_at").notNull(), createdAt: now() });
export const invites = sqliteTable("invites", { id: id("id"), tokenHash: text("token_hash").notNull().unique(), email: text("email").notNull(), role: text("role").notNull(), expiresAt: text("expires_at").notNull(), usedAt: text("used_at"), createdAt: now() });
export const projects = sqliteTable("projects", { id: id("id"), name: text("name").notNull(), brief: text("brief").notNull().default(""), status: text("status").notNull().default("active"), revision: integer("revision").notNull().default(0), createdAt: now(), updatedAt: text("updated_at").notNull() });
export const projectMembers = sqliteTable("project_members", { projectId: text("project_id").notNull(), userId: text("user_id").notNull(), role: text("role").notNull(), createdAt: now() }, (t) => [primaryKey({ columns: [t.projectId, t.userId] })]);
export const guestActors = sqliteTable("guest_actors", { id: id("id"), projectId: text("project_id").notNull(), name: text("name").notNull(), createdAt: now() });
export const mediaObjects = sqliteTable("media_objects", { hash: text("hash").primaryKey(), path: text("path").notNull(), byteSize: integer("byte_size").notNull(), createdAt: now() });
export const assets = sqliteTable("assets", { id: id("id"), projectId: text("project_id").notNull(), mediaHash: text("media_hash"), name: text("name").notNull(), sourceUrl: text("source_url"), status: text("status").notNull().default("source_only"), error: text("error"), uploaderId: text("uploader_id").notNull(), width: integer("width"), height: integer("height"), colors: text("colors", { mode: "json" }).$type<string[]>().notNull().default([]), tags: text("tags", { mode: "json" }).$type<string[]>().notNull().default([]), createdAt: now(), updatedAt: text("updated_at").notNull() }, (t) => [uniqueIndex("assets_project_source_idx").on(t.projectId, t.sourceUrl)]);
export const assetVariants = sqliteTable("asset_variants", { id: id("id"), assetId: text("asset_id").notNull(), variant: text("variant").notNull(), path: text("path").notNull(), byteSize: integer("byte_size").notNull(), width: integer("width"), height: integer("height"), createdAt: now() }, (t) => [uniqueIndex("asset_variant_idx").on(t.assetId, t.variant)]);
export const boardItems = sqliteTable("board_items", { id: id("id"), projectId: text("project_id").notNull(), assetId: text("asset_id").notNull(), x: real("x").notNull(), y: real("y").notNull(), width: real("width").notNull(), height: real("height").notNull(), zIndex: integer("z_index").notNull().default(0), revision: integer("revision").notNull().default(0), deletedAt: text("deleted_at"), createdAt: now(), updatedAt: text("updated_at").notNull() });
export const reactions = sqliteTable("reactions", { itemId: text("item_id").notNull(), actorId: text("actor_id").notNull(), kind: text("kind").notNull(), createdAt: now() }, (t) => [primaryKey({ columns: [t.itemId, t.actorId, t.kind] })]);
export const deletionRequests = sqliteTable("deletion_requests", { id: id("id"), projectId: text("project_id").notNull(), itemId: text("item_id").notNull(), actorId: text("actor_id").notNull(), status: text("status").notNull().default("pending"), createdAt: now(), resolvedAt: text("resolved_at") });
export const trashItems = sqliteTable("trash_items", { id: id("id"), projectId: text("project_id").notNull(), itemId: text("item_id").notNull(), snapshot: text("snapshot", { mode: "json" }).$type<Record<string, unknown>>().notNull(), createdAt: now(), purgedAt: text("purged_at") });
export const snapshots = sqliteTable("snapshots", { id: id("id"), projectId: text("project_id").notNull(), name: text("name").notNull(), createdBy: text("created_by").notNull(), createdAt: now() });
export const snapshotAssets = sqliteTable("snapshot_assets", { snapshotId: text("snapshot_id").notNull(), itemId: text("item_id").notNull(), snapshot: text("snapshot", { mode: "json" }).$type<Record<string, unknown>>().notNull() }, (t) => [primaryKey({ columns: [t.snapshotId, t.itemId] })]);
export const auditLogs = sqliteTable("audit_logs", { id: id("id"), projectId: text("project_id").notNull(), actorId: text("actor_id").notNull(), action: text("action").notNull(), targetId: text("target_id"), metadata: text("metadata", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}), createdAt: now() });
export const ingestJobs = sqliteTable("ingest_jobs", { id: id("id"), projectId: text("project_id").notNull(), assetId: text("asset_id").notNull(), url: text("url"), mode: text("mode").notNull(), status: text("status").notNull(), error: text("error"), retryCount: integer("retry_count").notNull().default(0), createdAt: now(), updatedAt: text("updated_at").notNull() });
export const shareTokens = sqliteTable("share_tokens", { id: id("id"), projectId: text("project_id").notNull(), tokenHash: text("token_hash").notNull().unique(), expiresAt: text("expires_at"), revokedAt: text("revoked_at"), createdAt: now() });
export const commands = sqliteTable("commands", { id: id("id"), projectId: text("project_id").notNull(), actorId: text("actor_id").notNull(), type: text("type").notNull(), payload: text("payload", { mode: "json" }).$type<Record<string, unknown>>().notNull(), createdAt: now() });
export const projectionEvents = sqliteTable("projection_events", { projectId: text("project_id").notNull(), sequence: integer("sequence").notNull(), commandId: text("command_id").notNull(), type: text("type").notNull(), payload: text("payload", { mode: "json" }).$type<Record<string, unknown>>().notNull(), createdAt: now() }, (t) => [primaryKey({ columns: [t.projectId, t.sequence] })]);

const ts = (name: string) => text(name).notNull();
const json = <T>(name: string) => text(name, { mode: "json" }).$type<T>();

// AI Studio. JSON is stored as TEXT; image bytes live in disk/CAS, SQLite holds hash/path metadata only.
export const workflows = sqliteTable("workflows", {
  id: id("id"), projectId: text("project_id").notNull().references(() => projects.id), name: text("name").notNull(), revision: integer("revision").notNull().default(0),
  currentBranchId: text("current_branch_id"), graph: json<Record<string, unknown>>("graph").notNull().default({}),
  createdBy: text("created_by").notNull().references(() => users.id), createdAt: now(), updatedAt: ts("updated_at"),
}, (t) => [index("workflows_project_updated_idx").on(t.projectId, t.updatedAt)]);
export const workflowBranches = sqliteTable("workflow_branches", {
  id: id("id"), workflowId: text("workflow_id").notNull().references(() => workflows.id), projectId: text("project_id").notNull().references(() => projects.id), name: text("name").notNull(),
  parentBranchId: text("parent_branch_id"), sourceRunId: text("source_run_id"), sourceNodeId: text("source_node_id"), baseRevision: integer("base_revision").notNull().default(0), graph: json<Record<string, unknown>>("graph").notNull().default({}),
  createdBy: text("created_by").notNull().references(() => users.id), createdAt: now(), updatedAt: ts("updated_at"),
}, (t) => [index("workflow_branches_workflow_created_idx").on(t.workflowId, t.createdAt), index("workflow_branches_project_updated_idx").on(t.projectId, t.updatedAt)]);
export const assistantConversations = sqliteTable("assistant_conversations", {
  id: id("id"), projectId: text("project_id").notNull().references(() => projects.id), kind: text("kind").notNull(), ownerId: text("owner_id").references(() => users.id), title: text("title").notNull().default(""),
  createdAt: now(), updatedAt: ts("updated_at"),
}, (t) => [index("assistant_conversations_project_updated_idx").on(t.projectId, t.updatedAt), index("assistant_conversations_owner_idx").on(t.ownerId)]);
export const assistantTasks = sqliteTable("assistant_tasks", {
  id: id("id"), projectId: text("project_id").notNull().references(() => projects.id), conversationId: text("conversation_id").notNull().references(() => assistantConversations.id),
  workflowId: text("workflow_id").references(() => workflows.id), branchId: text("branch_id").references(() => workflowBranches.id), requestedBy: text("requested_by").notNull().references(() => users.id),
  status: text("status").notNull().default("queued"), mode: text("mode").notNull().default("automatic"),
  plan: json<Record<string, unknown>>("plan"), planRevision: integer("plan_revision").notNull().default(0), approvedPlanRevision: integer("approved_plan_revision"), approvedBy: text("approved_by").references(() => users.id), approvedAt: text("approved_at"),
  attachedAssetIds: json<string[]>("attached_asset_ids").notNull().default([]), workflowSnapshot: json<Record<string, unknown>>("workflow_snapshot"),
  iteration: integer("iteration").notNull().default(0), providerCallCount: integer("provider_call_count").notNull().default(0),
  stopRequested: integer("stop_requested").notNull().default(0), stopRequestedBy: text("stop_requested_by").references(() => users.id), stopRequestedAt: text("stop_requested_at"),
  error: text("error"), createdAt: now(), updatedAt: ts("updated_at"), startedAt: text("started_at"), endedAt: text("ended_at"),
}, (t) => [
  index("assistant_tasks_project_updated_idx").on(t.projectId, t.updatedAt), index("assistant_tasks_status_updated_idx").on(t.status, t.updatedAt),
  index("assistant_tasks_conversation_created_idx").on(t.conversationId, t.createdAt), index("assistant_tasks_requested_by_idx").on(t.requestedBy),
]);
export const assistantTaskAssets = sqliteTable("assistant_task_assets", {
  taskId: text("task_id").notNull().references(() => assistantTasks.id), assetId: text("asset_id").notNull().references(() => assets.id), role: text("role"), createdAt: now(),
}, (t) => [primaryKey({ columns: [t.taskId, t.assetId] }), index("assistant_task_assets_asset_idx").on(t.assetId)]);
export const assistantEvents = sqliteTable("assistant_events", {
  id: id("id"), projectId: text("project_id").notNull().references(() => projects.id), taskId: text("task_id").notNull().references(() => assistantTasks.id), sequence: integer("sequence").notNull(),
  kind: text("kind").notNull(), actorId: text("actor_id"), payload: json<Record<string, unknown>>("payload").notNull().default({}), createdAt: now(),
}, (t) => [uniqueIndex("assistant_events_task_sequence_idx").on(t.taskId, t.sequence), index("assistant_events_task_created_idx").on(t.taskId, t.createdAt), index("assistant_events_project_created_idx").on(t.projectId, t.createdAt)]);
export const workflowRuns = sqliteTable("workflow_runs", {
  id: id("id"), projectId: text("project_id").notNull().references(() => projects.id), taskId: text("task_id").references(() => assistantTasks.id), workflowId: text("workflow_id").notNull().references(() => workflows.id),
  branchId: text("branch_id").references(() => workflowBranches.id), iteration: integer("iteration").notNull().default(0), status: text("status").notNull().default("queued"),
  graphSnapshot: json<Record<string, unknown>>("graph_snapshot").notNull(), promptSnapshot: json<Record<string, unknown>>("prompt_snapshot").notNull().default({}),
  providerRequests: json<Record<string, unknown>[]>("provider_requests").notNull().default([]), logs: json<Record<string, unknown>[]>("logs").notNull().default([]),
  requestedModel: text("requested_model"), returnedModel: text("returned_model"), error: text("error"), createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: now(), updatedAt: ts("updated_at"), startedAt: text("started_at"), finishedAt: text("finished_at"),
}, (t) => [
  index("workflow_runs_task_created_idx").on(t.taskId, t.createdAt), index("workflow_runs_project_created_idx").on(t.projectId, t.createdAt),
  index("workflow_runs_workflow_created_idx").on(t.workflowId, t.createdAt), index("workflow_runs_status_idx").on(t.status),
]);
export const generationJobs = sqliteTable("generation_jobs", {
  id: id("id"), projectId: text("project_id").notNull().references(() => projects.id), taskId: text("task_id").notNull().references(() => assistantTasks.id), runId: text("run_id").notNull().references(() => workflowRuns.id),
  nodeId: text("node_id").notNull(), kind: text("kind").notNull().default("image"), status: text("status").notNull().default("pending"),
  idempotencyKey: text("idempotency_key").notNull(), payloadHash: text("payload_hash").notNull(), payload: json<Record<string, unknown>>("payload").notNull().default({}),
  providerState: text("provider_state").notNull().default("not_sent"), providerRequestId: text("provider_request_id"), requestedModel: text("requested_model").notNull(), returnedModel: text("returned_model"),
  attempt: integer("attempt").notNull().default(0), nextAttemptAt: text("next_attempt_at").notNull(), leaseOwner: text("lease_owner"), leaseExpiresAt: text("lease_expires_at"), heartbeatAt: text("heartbeat_at"),
  errorCode: text("error_code"), errorMessage: text("error_message"), createdAt: now(), updatedAt: ts("updated_at"), completedAt: text("completed_at"),
}, (t) => [
  uniqueIndex("generation_jobs_idempotency_idx").on(t.idempotencyKey), index("generation_jobs_status_next_idx").on(t.status, t.nextAttemptAt),
  index("generation_jobs_task_created_idx").on(t.taskId, t.createdAt), index("generation_jobs_run_idx").on(t.runId),
  index("generation_jobs_project_created_idx").on(t.projectId, t.createdAt), index("generation_jobs_lease_idx").on(t.status, t.leaseExpiresAt),
]);
export const previewOutputs = sqliteTable("preview_outputs", {
  id: id("id"), projectId: text("project_id").notNull().references(() => projects.id), taskId: text("task_id").notNull().references(() => assistantTasks.id), runId: text("run_id").notNull().references(() => workflowRuns.id),
  jobId: text("job_id").references(() => generationJobs.id), workflowId: text("workflow_id").notNull().references(() => workflows.id), branchId: text("branch_id").references(() => workflowBranches.id), nodeId: text("node_id").notNull(),
  mediaHash: text("media_hash").notNull().references(() => mediaObjects.hash), path: text("path").notNull(), mimeType: text("mime_type").notNull(), byteSize: integer("byte_size").notNull(), width: integer("width"), height: integer("height"),
  idempotencyKey: text("idempotency_key").notNull(), visibility: text("visibility").notNull().default("project"), selected: integer("selected").notNull().default(0),
  savedAssetId: text("saved_asset_id").references(() => assets.id), savedBy: text("saved_by").references(() => users.id), savedAt: text("saved_at"), model: text("model"), createdAt: now(),
}, (t) => [
  uniqueIndex("preview_outputs_idempotency_idx").on(t.idempotencyKey), index("preview_outputs_task_created_idx").on(t.taskId, t.createdAt), index("preview_outputs_run_idx").on(t.runId),
  index("preview_outputs_project_created_idx").on(t.projectId, t.createdAt), index("preview_outputs_media_hash_idx").on(t.mediaHash), uniqueIndex("preview_outputs_saved_asset_idx").on(t.savedAssetId),
]);
export const assetLineage = sqliteTable("asset_lineage", {
  assetId: text("asset_id").primaryKey().references(() => assets.id), projectId: text("project_id").notNull().references(() => projects.id), previewId: text("preview_id").references(() => previewOutputs.id),
  taskId: text("task_id").notNull().references(() => assistantTasks.id), runId: text("run_id").notNull().references(() => workflowRuns.id), workflowId: text("workflow_id").notNull().references(() => workflows.id),
  branchId: text("branch_id").references(() => workflowBranches.id), workflowRevision: integer("workflow_revision"), nodeId: text("node_id").notNull(),
  parameters: json<Record<string, unknown>>("parameters").notNull().default({}), createdBy: text("created_by").notNull().references(() => users.id), createdAt: now(),
}, (t) => [index("asset_lineage_project_idx").on(t.projectId), index("asset_lineage_task_idx").on(t.taskId), index("asset_lineage_run_idx").on(t.runId), index("asset_lineage_preview_idx").on(t.previewId)]);

export const schema = {
  users, sessions, invites, projects, projectMembers, guestActors, mediaObjects, assets, assetVariants, boardItems, reactions, deletionRequests, trashItems, snapshots, snapshotAssets, auditLogs, ingestJobs, shareTokens, commands, projectionEvents,
  workflows, workflowBranches, assistantConversations, assistantTasks, assistantTaskAssets, assistantEvents, workflowRuns, generationJobs, previewOutputs, assetLineage,
};
