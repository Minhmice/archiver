import assert from "node:assert/strict";
import test from "node:test";
import { createApp, createDatabase } from "./app.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "archiver-health-"));
const database = createDatabase(join(directory, "test.sqlite"));
const app = createApp(database);

test("GET /health returns service status and version", async () => {
  const response = await app.request("http://localhost/health");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok", version: "0.1.0" });
});
