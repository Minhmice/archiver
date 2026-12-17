import { describe, expect, it } from "vitest";
import { scheduleUpload } from "./uploadOutbox";

describe("upload scheduling", () => {
  it("limits active uploads to two, including retries, and deduplicates an entry", async () => {
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    const retry = Promise.withResolvers<void>();
    const started: string[] = [];
    const a = scheduleUpload("a", async () => { started.push("a"); await first.promise; return true; });
    const b = scheduleUpload("b", async () => { started.push("b"); await second.promise; return true; });
    const c = scheduleUpload("retry", async () => { started.push("retry"); await retry.promise; return true; });
    const duplicate = scheduleUpload("retry", async () => { throw new Error("duplicate upload"); });
    await Promise.resolve();
    expect(started).toEqual(["a", "b"]);
    first.resolve(); await a; await Promise.resolve(); await Promise.resolve();
    expect(started).toEqual(["a", "b", "retry"]);
    second.resolve(); retry.resolve();
    await Promise.all([b, c, duplicate]);
  });
});
