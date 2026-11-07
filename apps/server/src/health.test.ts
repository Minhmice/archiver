import assert from "node:assert/strict";
import test from "node:test";
import { app } from "./app.js";

test("GET /health returns service status and version", async () => {
  const response = await app.request("http://localhost/health");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok", version: "0.1.0" });
});
