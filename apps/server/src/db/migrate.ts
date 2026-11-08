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
  `CREATE TABLE IF NOT EXISTS trash_items (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, item_id TEXT NOT NULL, snapshot TEXT NOT NULL, created_at TEXT NOT NULL, purged_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS snapshots (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS snapshot_assets (snapshot_id TEXT NOT NULL, item_id TEXT NOT NULL, snapshot TEXT NOT NULL, PRIMARY KEY(snapshot_id,item_id))`,
  `CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, actor_id TEXT NOT NULL, action TEXT NOT NULL, target_id TEXT, metadata TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ingest_jobs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, asset_id TEXT NOT NULL, url TEXT, mode TEXT NOT NULL, status TEXT NOT NULL, error TEXT, retry_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS share_tokens (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT, revoked_at TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS commands (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, actor_id TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS projection_events (project_id TEXT NOT NULL, sequence INTEGER NOT NULL, command_id TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(project_id,sequence))`,
];

export function migrate(sqlite: Database.Database): void {
  sqlite.transaction(() => {
    for (const statement of statements) sqlite.exec(statement);
  })();
}
