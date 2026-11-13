import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "./client.js";
import { migrate } from "./migrate.js";
import { putMedia } from "../media/cas.js";

test("database migration preserves committed project across restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vault-db-"));
  try {
    const path = join(dir, "vault.sqlite");
    let handle = openDatabase(path);
    migrate(handle.sqlite);
    handle.sqlite.prepare("INSERT INTO projects(id,name,created_at,updated_at) VALUES(?,?,?,?)").run("p1", "Campaign", "now", "now");
    handle.close();
    handle = openDatabase(path);
    migrate(handle.sqlite);
    assert.equal(handle.sqlite.pragma("journal_mode", { simple: true }), "wal");
    assert.equal((handle.sqlite.prepare("SELECT name FROM projects WHERE id=?").get("p1") as { name: string }).name, "Campaign");
    handle.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("AI Studio migration is idempotent and enforces queue, lineage and CAS metadata constraints", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vault-ai-db-"));
  try {
    const handle = openDatabase(join(dir, "vault.sqlite"));
    migrate(handle.sqlite);
    migrate(handle.sqlite);
    const sql = handle.sqlite;
    const tables = ["workflows", "workflow_branches", "assistant_conversations", "assistant_tasks", "assistant_task_assets", "assistant_events", "workflow_runs", "generation_jobs", "preview_outputs", "asset_lineage"];
    for (const table of tables) assert.ok(sql.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table), table);
    const indexes = (table: string) => (sql.prepare(`PRAGMA index_list(${table})`).all() as { name: string; unique: number }[]);
    for (const [table, name] of [["workflows", "workflows_project_updated_idx"], ["generation_jobs", "generation_jobs_status_next_idx"], ["assistant_events", "assistant_events_task_created_idx"], ["assistant_task_assets", "assistant_task_assets_asset_idx"], ["workflow_runs", "workflow_runs_task_created_idx"]]) assert.ok(indexes(table).some((i) => i.name === name), name);
    assert.equal(indexes("generation_jobs").find((i) => i.name === "generation_jobs_idempotency_idx")?.unique, 1);
    assert.equal(indexes("preview_outputs").find((i) => i.name === "preview_outputs_idempotency_idx")?.unique, 1);
    for (const table of tables) assert.ok(!(sql.prepare(`PRAGMA table_info(${table})`).all() as { type: string }[]).some((c) => c.type === "BLOB"), `${table} stores no BLOB`);

    const t = "now";
    sql.prepare("INSERT INTO projects(id,name,created_at,updated_at) VALUES(?,?,?,?)").run("p1", "P", t, t);
    sql.prepare("INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES(?,?,?,?,?,?)").run("u1", "a@b.c", "A", "x", "designer", t);
    sql.prepare("INSERT INTO workflows(id,project_id,name,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("w1", "p1", "W", "u1", t, t);
    sql.prepare("INSERT INTO assistant_conversations(id,project_id,kind,owner_id,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("c1", "p1", "personal", "u1", t, t);
    assert.throws(() => sql.prepare("INSERT INTO assistant_conversations(id,project_id,kind,created_at,updated_at) VALUES(?,?,?,?,?)").run("c2", "p1", "bogus", t, t), /CHECK/);
    sql.prepare("INSERT INTO assistant_tasks(id,project_id,conversation_id,workflow_id,requested_by,attached_asset_ids,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("t1", "p1", "c1", "w1", "u1", '["a1"]', t, t);
    sql.prepare("INSERT INTO workflow_runs(id,project_id,task_id,workflow_id,graph_snapshot,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("r1", "p1", "t1", "w1", "{}", "u1", t, t);
    const job = sql.prepare("INSERT INTO generation_jobs(id,project_id,task_id,run_id,node_id,idempotency_key,payload_hash,requested_model,next_attempt_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)");
    job.run("j1", "p1", "t1", "r1", "n1", "k1", "h", "ag/gemini-3.1-flash-image", t, t, t);
    assert.throws(() => job.run("j2", "p1", "t1", "r1", "n1", "k1", "h", "ag/gemini-3.1-flash-image", t, t, t), /UNIQUE/);
    assert.throws(() => sql.prepare("INSERT INTO assistant_tasks(id,project_id,conversation_id,requested_by,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("t2", "p1", "missing", "u1", t, t), /FOREIGN KEY/);
    assert.throws(() => sql.prepare("INSERT INTO preview_outputs(id,project_id,task_id,run_id,workflow_id,node_id,media_hash,path,mime_type,byte_size,idempotency_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run("o1", "p1", "t1", "r1", "w1", "n1", "nohash", "ab/cd", "image/png", 1, "pk1", t), /FOREIGN KEY/);
    sql.prepare("INSERT INTO media_objects(hash,path,byte_size,created_at) VALUES(?,?,?,?)").run("hash1", "ab/hash1", 1, t);
    sql.prepare("INSERT INTO preview_outputs(id,project_id,task_id,run_id,workflow_id,node_id,media_hash,path,mime_type,byte_size,idempotency_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run("o1", "p1", "t1", "r1", "w1", "n1", "hash1", "ab/hash1", "image/png", 1, "pk1", t);
    handle.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("content-addressed media reuses exact bytes and removes failed stream temporary files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vault-media-"));
  try {
    async function* input() { yield Buffer.from("same image bytes"); }
    const a = await putMedia(input(), "normal", dir);
    const b = await putMedia(input(), "normal", dir);
    assert.equal(a.hash, b.hash);
    assert.equal(a.path, b.path);
    assert.equal((await readFile(join(dir, a.path))).toString(), "same image bytes");
    async function* broken() { yield Buffer.from("partial"); throw new Error("disconnected"); }
    await assert.rejects(putMedia(broken(), "normal", dir), /disconnected/);
    assert.deepEqual(await readdir(join(dir, ".tmp")), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
