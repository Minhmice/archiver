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
