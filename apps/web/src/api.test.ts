import { afterEach, expect, it, vi } from "vitest";
import { api } from "./api";

afterEach(() => vi.unstubAllGlobals());

it("sends cursor and actor with durable asynchronous uploads", async () => {
  const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ board: {} }), { status: 202, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetcher);
  const file = new File(["image"], "image.png", { type: "image/png" });
  await api.upload("project/a", file, "normal", 1, 2, "command", "opaque+/=", "actor-a");
  const [input, init] = fetcher.mock.calls[0];
  const url = new URL(String(input), "https://example.test");
  expect(url.pathname).toBe("/api/projects/project%2Fa/uploads");
  expect(url.searchParams.get("since")).toBe("opaque+/=");
  expect(url.searchParams.get("async")).toBe("1");
  expect((init?.body as FormData).get("actorId")).toBe("actor-a");
  expect((init?.body as FormData).get("commandId")).toBe("command");
});

it("keeps legacy uploads synchronous when no actor is supplied", async () => {
  const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ board: {} })));
  vi.stubGlobal("fetch", fetcher);
  await api.upload("project", new File(["x"], "x.png"), "normal", 0, 0);
  const url = new URL(String(fetcher.mock.calls[0][0]), "https://example.test");
  expect(url.searchParams.has("async")).toBe(false);
});
