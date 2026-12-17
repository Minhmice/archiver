import type Database from "better-sqlite3";

const statements = [
  `CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, brief TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', revision INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, email TEXT NOT NULL, role TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS project_members (project_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(project_id,user_id))`,
  `CREATE TABLE IF NOT EXISTS guest_actors (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS media_objects (hash TEXT PRIMARY KEY, path TEXT NOT NULL, byte_size INTEGER NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, media_hash TEXT, name TEXT NOT NULL, source_url TEXT, status TEXT NOT NULL DEFAULT 'source_only', error TEXT, uploader_id TEXT NOT NULL, width INTEGER, height INTEGER, colors TEXT NOT NULL DEFAULT '[]', tags TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS assets_project_source_idx ON assets(project_id,source_url)`,
  `CREATE TABLE IF NOT EXISTS asset_variants (id TEXT PRIMARY KEY, asset_id TEXT NOT NULL, variant TEXT NOT NULL, path TEXT NOT NULL, byte_size INTEGER NOT NULL, width INTEGER, height INTEGER, created_at TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS asset_variant_idx ON asset_variants(asset_id,variant)`,
  `CREATE TABLE IF NOT EXISTS board_items (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, asset_id TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, width REAL NOT NULL, height REAL NOT NULL, z_index INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS reactions (item_id TEXT NOT NULL, actor_id TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(item_id,actor_id,kind))`,
  `CREATE TABLE IF NOT EXISTS deletion_requests (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, item_id TEXT NOT NULL, actor_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, resolved_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS deletion_pending_idx ON deletion_requests(item_id) WHERE status='pending'`,
  `CREATE INDEX IF NOT EXISTS board_project_asset_idx ON board_items(project_id,asset_id)`,
  `CREATE TABLE IF NOT EXISTS image_processing_cache (original_hash TEXT NOT NULL, pipeline_version INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, colors TEXT NOT NULL, variants TEXT NOT NULL, PRIMARY KEY(original_hash,pipeline_version))`,
  `CREATE TABLE IF NOT EXISTS upload_queue (asset_id TEXT PRIMARY KEY, item_id TEXT NOT NULL, project_id TEXT NOT NULL, actor_id TEXT NOT NULL, guest INTEGER NOT NULL, mode TEXT NOT NULL, path TEXT NOT NULL, created_at TEXT NOT NULL, error TEXT)`,
  `CREATE INDEX IF NOT EXISTS upload_pending_idx ON upload_queue(created_at) WHERE error IS NULL`,
  `CREATE TABLE IF NOT EXISTS trash_items (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, item_id TEXT NOT NULL, snapshot TEXT NOT NULL, created_at TEXT NOT NULL, purged_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS snapshots (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS snapshot_assets (snapshot_id TEXT NOT NULL, item_id TEXT NOT NULL, snapshot TEXT NOT NULL, PRIMARY KEY(snapshot_id,item_id))`,
  `CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, actor_id TEXT NOT NULL, action TEXT NOT NULL, target_id TEXT, metadata TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ingest_jobs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, asset_id TEXT NOT NULL, url TEXT, mode TEXT NOT NULL, status TEXT NOT NULL, error TEXT, retry_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ingest_asset_idx ON ingest_jobs(asset_id)`,
  `CREATE TABLE IF NOT EXISTS share_tokens (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT, revoked_at TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS commands (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, actor_id TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS projection_events (project_id TEXT NOT NULL, sequence INTEGER NOT NULL, command_id TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(project_id,sequence))`,
  `CREATE TABLE IF NOT EXISTS workflows (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, current_branch_id TEXT, graph TEXT NOT NULL DEFAULT '{}', created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS workflows_project_updated_idx ON workflows(project_id,updated_at)`,
  `CREATE TABLE IF NOT EXISTS workflow_branches (id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id), project_id TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL, parent_branch_id TEXT, source_run_id TEXT, base_revision INTEGER NOT NULL DEFAULT 0, graph TEXT NOT NULL DEFAULT '{}', created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS workflow_branches_workflow_created_idx ON workflow_branches(workflow_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS workflow_branches_project_updated_idx ON workflow_branches(project_id,updated_at)`,
  `CREATE TABLE IF NOT EXISTS assistant_conversations (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), kind TEXT NOT NULL CHECK(kind IN ('personal','group')), owner_id TEXT REFERENCES users(id), title TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS assistant_conversations_project_updated_idx ON assistant_conversations(project_id,updated_at)`,
  `CREATE INDEX IF NOT EXISTS assistant_conversations_owner_idx ON assistant_conversations(owner_id)`,
  `CREATE TABLE IF NOT EXISTS assistant_tasks (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), conversation_id TEXT NOT NULL REFERENCES assistant_conversations(id), workflow_id TEXT REFERENCES workflows(id), branch_id TEXT REFERENCES workflow_branches(id), requested_by TEXT NOT NULL REFERENCES users(id), status TEXT NOT NULL DEFAULT 'queued', mode TEXT NOT NULL DEFAULT 'automatic', plan TEXT, plan_revision INTEGER NOT NULL DEFAULT 0, approved_plan_revision INTEGER, approved_by TEXT REFERENCES users(id), approved_at TEXT, attached_asset_ids TEXT NOT NULL DEFAULT '[]', workflow_snapshot TEXT, iteration INTEGER NOT NULL DEFAULT 0, provider_call_count INTEGER NOT NULL DEFAULT 0, stop_requested INTEGER NOT NULL DEFAULT 0 CHECK(stop_requested IN (0,1)), stop_requested_by TEXT REFERENCES users(id), stop_requested_at TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, started_at TEXT, ended_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS assistant_tasks_project_updated_idx ON assistant_tasks(project_id,updated_at)`,
  `CREATE INDEX IF NOT EXISTS assistant_tasks_status_updated_idx ON assistant_tasks(status,updated_at)`,
  `CREATE INDEX IF NOT EXISTS assistant_tasks_conversation_created_idx ON assistant_tasks(conversation_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS assistant_tasks_requested_by_idx ON assistant_tasks(requested_by)`,
  `CREATE TABLE IF NOT EXISTS assistant_task_assets (task_id TEXT NOT NULL REFERENCES assistant_tasks(id), asset_id TEXT NOT NULL REFERENCES assets(id), role TEXT, created_at TEXT NOT NULL, PRIMARY KEY(task_id,asset_id))`,
  `CREATE INDEX IF NOT EXISTS assistant_task_assets_asset_idx ON assistant_task_assets(asset_id)`,
  `CREATE TABLE IF NOT EXISTS assistant_events (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), task_id TEXT NOT NULL REFERENCES assistant_tasks(id), sequence INTEGER NOT NULL, kind TEXT NOT NULL, actor_id TEXT, payload TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS assistant_events_task_sequence_idx ON assistant_events(task_id,sequence)`,
  `CREATE INDEX IF NOT EXISTS assistant_events_task_created_idx ON assistant_events(task_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS assistant_events_project_created_idx ON assistant_events(project_id,created_at)`,
  `CREATE TABLE IF NOT EXISTS workflow_runs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), task_id TEXT REFERENCES assistant_tasks(id), workflow_id TEXT NOT NULL REFERENCES workflows(id), branch_id TEXT REFERENCES workflow_branches(id), iteration INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'queued', graph_snapshot TEXT NOT NULL, prompt_snapshot TEXT NOT NULL DEFAULT '{}', provider_requests TEXT NOT NULL DEFAULT '[]', logs TEXT NOT NULL DEFAULT '[]', requested_model TEXT, returned_model TEXT, error TEXT, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, started_at TEXT, finished_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS workflow_runs_task_created_idx ON workflow_runs(task_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS workflow_runs_project_created_idx ON workflow_runs(project_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS workflow_runs_workflow_created_idx ON workflow_runs(workflow_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS workflow_runs_status_idx ON workflow_runs(status)`,
  `CREATE TABLE IF NOT EXISTS generation_jobs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), task_id TEXT NOT NULL REFERENCES assistant_tasks(id), run_id TEXT NOT NULL REFERENCES workflow_runs(id), node_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'image', status TEXT NOT NULL DEFAULT 'pending', idempotency_key TEXT NOT NULL, payload_hash TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}', provider_state TEXT NOT NULL DEFAULT 'not_sent', provider_request_id TEXT, requested_model TEXT NOT NULL, returned_model TEXT, attempt INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT NOT NULL, lease_owner TEXT, lease_expires_at TEXT, heartbeat_at TEXT, error_code TEXT, error_message TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS generation_jobs_idempotency_idx ON generation_jobs(idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS generation_jobs_status_next_idx ON generation_jobs(status,next_attempt_at)`,
  `CREATE INDEX IF NOT EXISTS generation_jobs_task_created_idx ON generation_jobs(task_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS generation_jobs_run_idx ON generation_jobs(run_id)`,
  `CREATE INDEX IF NOT EXISTS generation_jobs_project_created_idx ON generation_jobs(project_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS generation_jobs_lease_idx ON generation_jobs(status,lease_expires_at)`,
  `CREATE TABLE IF NOT EXISTS preview_outputs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), task_id TEXT NOT NULL REFERENCES assistant_tasks(id), run_id TEXT NOT NULL REFERENCES workflow_runs(id), job_id TEXT REFERENCES generation_jobs(id), workflow_id TEXT NOT NULL REFERENCES workflows(id), branch_id TEXT REFERENCES workflow_branches(id), node_id TEXT NOT NULL, media_hash TEXT NOT NULL REFERENCES media_objects(hash), path TEXT NOT NULL, mime_type TEXT NOT NULL, byte_size INTEGER NOT NULL, width INTEGER, height INTEGER, idempotency_key TEXT NOT NULL, visibility TEXT NOT NULL DEFAULT 'project', selected INTEGER NOT NULL DEFAULT 0 CHECK(selected IN (0,1)), saved_asset_id TEXT REFERENCES assets(id), saved_by TEXT REFERENCES users(id), saved_at TEXT, model TEXT, created_at TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS preview_outputs_idempotency_idx ON preview_outputs(idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS preview_outputs_task_created_idx ON preview_outputs(task_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS preview_outputs_run_idx ON preview_outputs(run_id)`,
  `CREATE INDEX IF NOT EXISTS preview_outputs_project_created_idx ON preview_outputs(project_id,created_at)`,
  `CREATE INDEX IF NOT EXISTS preview_outputs_media_hash_idx ON preview_outputs(media_hash)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS preview_outputs_saved_asset_idx ON preview_outputs(saved_asset_id)`,
  `CREATE TABLE IF NOT EXISTS asset_lineage (asset_id TEXT PRIMARY KEY REFERENCES assets(id), project_id TEXT NOT NULL REFERENCES projects(id), preview_id TEXT REFERENCES preview_outputs(id), task_id TEXT NOT NULL REFERENCES assistant_tasks(id), run_id TEXT NOT NULL REFERENCES workflow_runs(id), workflow_id TEXT NOT NULL REFERENCES workflows(id), branch_id TEXT REFERENCES workflow_branches(id), workflow_revision INTEGER, node_id TEXT NOT NULL, parameters TEXT NOT NULL DEFAULT '{}', created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS asset_lineage_project_idx ON asset_lineage(project_id)`,
  `CREATE INDEX IF NOT EXISTS asset_lineage_task_idx ON asset_lineage(task_id)`,
  `CREATE INDEX IF NOT EXISTS asset_lineage_run_idx ON asset_lineage(run_id)`,
  `CREATE INDEX IF NOT EXISTS asset_lineage_preview_idx ON asset_lineage(preview_id)`,
  // An event cursor must also cover media-only updates that don't change projects.revision.
  `CREATE TABLE IF NOT EXISTS board_changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, item_id TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS board_changes_project ON board_changes(project_id,seq)`,
  `CREATE TRIGGER IF NOT EXISTS trim_board_changes AFTER INSERT ON board_changes WHEN NEW.seq % 256 = 0 BEGIN
    DELETE FROM board_changes WHERE seq <= NEW.seq - 4096;
  END`,
  ...['INSERT', 'UPDATE', 'DELETE'].map(event => {
    const row = event === 'DELETE' ? 'OLD' : 'NEW';
    return `CREATE TRIGGER IF NOT EXISTS board_item_${event} AFTER ${event} ON board_items BEGIN
      INSERT INTO board_changes(project_id,item_id) VALUES(${row}.project_id,${row}.id);
    END`;
  }),
  `CREATE TRIGGER IF NOT EXISTS board_media_update AFTER UPDATE OF name,tags,colors,status,error,media_hash ON assets BEGIN
    INSERT INTO board_changes(project_id,item_id) SELECT project_id,id FROM board_items WHERE project_id=NEW.project_id AND asset_id=NEW.id;
  END`,
  ...['reactions', 'deletion_requests'].flatMap(table => ['INSERT', 'UPDATE', 'DELETE'].map(event => {
    const row = event === 'DELETE' ? 'OLD' : 'NEW';
    return `CREATE TRIGGER IF NOT EXISTS board_${table}_${event} AFTER ${event} ON ${table} BEGIN
      INSERT INTO board_changes(project_id,item_id) SELECT project_id,id FROM board_items WHERE id=${row}.item_id;
    END`;
  })),
];

export function migrate(sqlite: Database.Database): void {
  sqlite.transaction(() => {
    for (const statement of statements) sqlite.exec(statement);
    const branchColumns = sqlite.prepare("PRAGMA table_info(workflow_branches)").all() as Array<{ name: string }>;
    if (!branchColumns.some((column) => column.name === "source_node_id")) sqlite.exec("ALTER TABLE workflow_branches ADD COLUMN source_node_id TEXT");
  })();
}
