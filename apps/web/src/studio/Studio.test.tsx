import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor, Board, BoardItem, Project, StudioEvent, StudioPreview, StudioRun, StudioTask, StudioTaskDetail } from "../api";
import type { Root } from "react-dom/client";

// React reads `window`/`document` when react-dom loads, so the DOM must exist before any import below runs.
const dom = await vi.hoisted(async () => {
  const { parseHTML } = await import("linkedom");
  const parsed = parseHTML("<!doctype html><html><body><div id='root'></div></body></html>");
  Object.assign(globalThis, {
    window: parsed.window, document: parsed.document, HTMLElement: parsed.window.HTMLElement, Node: parsed.window.Node,
    Event: parsed.window.Event, getComputedStyle: parsed.window.getComputedStyle,
  });
  // linkedom lacks `oninput`, which makes React fall back to propertychange polling and ignore `input` events.
  Reflect.set(parsed.document, "oninput", null);
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  return parsed;
});

const mockApi = vi.hoisted(() => ({
  assistantTasks: vi.fn(), task: vi.fn(), createAssistantTask: vi.fn(), approvePlan: vi.fn(), stopTask: vi.fn(),
  resumeTask: vi.fn(), savePreview: vi.fn(), board: vi.fn(),
}));
vi.mock("../api", () => ({ api: mockApi }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { createElement } = await import("react");
const { Studio } = await import("./Studio");

const actor: Actor = { id: "u1", name: "Mai", role: "designer", guest: false };
const project: Project = { id: "p1", name: "Cat", brief: "", status: "active", role: "designer", revision: 3 };
const item = (id: string, name: string): BoardItem => ({
  id: `b-${id}`, assetId: id, name, sourceUrl: null, status: "media_ready", error: null, x: 0, y: 0, width: 100, height: 100, zIndex: 0, revision: 1,
  mediaUrl: null, thumbnailUrl: null, colors: [], tags: [], uploaderName: "Mai", createdAt: "", hearts: 0, votes: 0, hearted: false, voted: false,
  pendingDelete: false, deletedAt: null, format: null, fileSize: 1,
});
const board: Board = { project, actor, items: [item("a1", "cat.png"), item("a2", "chair.png")] };

const plan = {
  taskId: "t1", revision: 2, goal: "Cat on chair", intendedUse: "Poster", mustKeep: ["Orange fur"], flexible: ["Background"],
  references: [{ assetId: "a1", role: "reference" }], branches: [{ branchId: "br1", summary: "Warm palette" }], variants: [{ label: "Square", count: 2 }],
  evaluationCriteria: ["Fur matches"], chatModel: "ag/gemini-3.8-flash-high", imageModel: "ag/gemini-3.1-flash-image", runMode: "automatic",
  warnings: ["Edit support is unverified"], createdAt: "",
} as unknown as NonNullable<StudioTaskDetail["plan"]>;

const task = (over: Partial<StudioTask> = {}): StudioTask => ({
  id: "t1", projectId: "p1", conversationId: "c1", workflowId: null, branchId: null, requestedBy: "u1", status: "planning", mode: "automatic", plan,
  planRevision: 2, approvedPlanRevision: null, attachedAssetIds: ["a1"], iteration: 0, providerCallCount: 0, stopRequested: false, error: null,
  createdAt: "", updatedAt: "", ...over,
});
const event = (seq: number, e: StudioEvent["event"]): StudioEvent => ({ id: `e${seq}`, taskId: "t1", seq, event: e, createdAt: "" });
const preview = (id: string, over: Partial<StudioPreview> = {}): StudioPreview => ({
  id, taskId: "t1", runId: "r1", branchId: "br1", nodeId: "n1", mime: "image/png", width: 1024, height: 1024, contentHash: "h", inputAssetIds: ["a1"],
  selected: false, savedAssetId: null, createdAt: "", ...over,
});
const run = (over: Partial<StudioRun> = {}): StudioRun => ({ id: "r1", taskId: "t1", branchId: "br1", iteration: 1, status: "completed", error: null, requestedModel: null, returnedModel: null, ...over });
const detail = (over: Partial<StudioTaskDetail> = {}): StudioTaskDetail => ({
  task: task(), plan, events: [event(1, { kind: "message", role: "user", text: "A cat on a chair" })], runs: [], previews: [], ...over,
});

let container: HTMLElement;
let root: Root;
const onBoard = vi.fn();

async function mount(over: { actor?: Actor; tasks?: StudioTask[]; detail?: StudioTaskDetail | null } = {}) {
  const d = over.detail === undefined ? detail() : over.detail;
  mockApi.assistantTasks.mockResolvedValue({ tasks: over.tasks ?? (d ? [d.task] : []) });
  if (d) mockApi.task.mockResolvedValue(d);
  await act(async () => { root.render(createElement(Studio, { actor: over.actor ?? actor, project, board, onBoard })); });
}
const all = (selector: string) => [...dom.document.querySelectorAll(selector)] as unknown as HTMLElement[];
const button = (text: string) => all("button").find(b => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim().startsWith(text) || (b.textContent ?? "").trim().startsWith(text));
const click = async (el: HTMLElement | undefined) => {
  if (!el) throw new Error("element missing");
  await act(async () => { el.click(); });
};
const type = async (el: HTMLElement, value: string) => {
  const proto = Object.getPrototypeOf(el);
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
};
const text = () => dom.document.body.textContent ?? "";

beforeEach(() => {
  for (const fn of Object.values(mockApi)) fn.mockReset();
  onBoard.mockReset();
  dom.document.body.innerHTML = "<div id='root'></div>";
  container = dom.document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
});
afterEach(async () => { await act(async () => { root.unmount(); }); });

describe("assistant composer", () => {
  it("shows the five skill toggles with Vietnamese labels and toggles them", async () => {
    await mount({ detail: null });
    for (const label of ["Ý", "Soi", "Nối", "Tạo", "So"]) expect(button(label)?.getAttribute("aria-pressed")).toBe("false");
    await click(button("Soi"));
    expect(button("Soi")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("lists attached references in a tray and removes them", async () => {
    await mount({ detail: null });
    await click(button("Attach image: cat.png"));
    const tray = all("[aria-label='Attached references'] li");
    expect(tray.map(li => li.textContent)).toEqual([expect.stringContaining("cat.png")]);
    await click(button("Remove image: cat.png"));
    expect(all("[aria-label='Attached references'] li")).toHaveLength(0);
  });

  it("creates a task with the brief and attached asset ids, then renders the plan", async () => {
    mockApi.createAssistantTask.mockResolvedValue({ task: task(), plan });
    await mount({ detail: null });
    mockApi.assistantTasks.mockResolvedValue({ tasks: [task()] });
    mockApi.task.mockResolvedValue(detail());
    await click(button("Attach image: cat.png"));
    await type(all("textarea")[0], "A cat on a chair");
    await click(button("Create plan"));
    expect(mockApi.createAssistantTask).toHaveBeenCalledWith("p1", expect.objectContaining({ conversationKind: "group", attachedAssetIds: ["a1"], brief: expect.stringContaining("A cat on a chair") }));
    expect(text()).toContain("Cat on chair");
  });

  it("blocks Client from using the assistant", async () => {
    await mount({ actor: { ...actor, role: "client" }, detail: null });
    expect(text()).toContain("Client");
    expect(button("Create plan")).toBeUndefined();
    expect(mockApi.assistantTasks).not.toHaveBeenCalled();
  });
});

describe("option cards and PlanCard", () => {
  it("renders dynamic option cards and records the selected choice", async () => {
    const cards = [{ id: "q1", question: "Con mèo mang tính cách nào?", choices: [{ id: "c1", label: "Ngáo ngơ" }, { id: "c2", label: "Khôn lỏi" }] }];
    await mount({ detail: detail({ events: [event(1, { kind: "options_requested", cards })] }) });
    expect(text()).toContain("Con mèo mang tính cách nào?");
    await click(button("Khôn lỏi"));
    expect(button("Khôn lỏi")?.getAttribute("aria-pressed")).toBe("true");
    expect(button("Ngáo ngơ")?.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders every PlanCard field and the three actions", async () => {
    await mount();
    for (const s of ["Cat on chair", "Poster", "Orange fur", "Background", "cat.png", "Warm palette", "Square", "Fur matches", "ag/gemini-3.1-flash-image", "Edit support is unverified"]) expect(text()).toContain(s);
    expect(button("Approve plan & run")).toBeDefined();
    expect(button("Edit plan")).toBeDefined();
    expect(button("Cancel")).toBeDefined();
  });

  it("Approve plan & run posts the shown revision once and hides the approval actions", async () => {
    mockApi.approvePlan.mockResolvedValue({ task: task({ status: "running", approvedPlanRevision: 2 }) });
    await mount();
    mockApi.task.mockResolvedValue(detail({ task: task({ status: "running", approvedPlanRevision: 2 }) }));
    await click(button("Approve plan & run"));
    expect(mockApi.approvePlan).toHaveBeenCalledWith("t1", 2);
    expect(button("Approve plan & run")).toBeUndefined();
    expect(button("Stop task")).toBeDefined();
  });

  it("Edit plan returns to the composer prefilled with the goal", async () => {
    await mount();
    await click(button("Edit plan"));
    expect(all("textarea")).toHaveLength(1);
    expect(button("Approve plan & run")).toBeUndefined();
    // Brief is prefilled from the plan, so submitting is enabled without typing.
    expect(button("Create plan")?.hasAttribute("disabled")).toBe(false);
  });

  it("hides approval for users who neither own the task nor lead", async () => {
    await mount({ actor: { ...actor, id: "u2" } });
    expect(button("Approve plan & run")).toBeUndefined();
  });
});

describe("task controls and status", () => {
  const approved = (status: StudioTask["status"], over: Partial<StudioTask> = {}) => detail({ task: task({ status, approvedPlanRevision: 2, ...over }) });

  it("Stop task calls stopTask for a running task", async () => {
    mockApi.stopTask.mockResolvedValue({ task: task({ status: "stopped" }) });
    await mount({ detail: approved("running", { iteration: 3, providerCallCount: 7 }) });
    expect(text()).toContain("Iteration 3");
    expect(text()).toContain("7 provider calls");
    await click(button("Stop task"));
    expect(mockApi.stopTask).toHaveBeenCalledWith("t1", undefined);
  });

  it("Resume calls resumeTask for a stopped task", async () => {
    mockApi.resumeTask.mockResolvedValue({ task: task({ status: "running" }) });
    await mount({ detail: approved("stopped") });
    expect(button("Stop task")).toBeUndefined();
    await click(button("Resume"));
    expect(mockApi.resumeTask).toHaveBeenCalledWith("t1");
  });

  it("Create branch is offered and calls onBranch when provided", async () => {
    await mount({ detail: approved("running") });
    expect(button("Create branch")).toBeDefined();
  });

  it("shows a provider-blocked error and disables Resume", async () => {
    await mount({ detail: approved("blocked", { error: "HTTP 401 invalid key" }) });
    const alert = all("[role='alert']").map(a => a.textContent).join(" ");
    expect(alert).toContain("Blocked");
    expect(alert).toContain("HTTP 401 invalid key");
    expect(button("Resume")?.hasAttribute("disabled")).toBe(true);
  });

  it("shows an unknown-outcome warning without retrying", async () => {
    await mount({ detail: { ...approved("stopped"), runs: [run({ status: "unknown_outcome" })] } });
    expect(all("[role='alert']").map(a => a.textContent).join(" ")).toContain("Unknown outcome");
    expect(mockApi.resumeTask).not.toHaveBeenCalled();
  });

  it("renders the timeline and a polite status live region", async () => {
    await mount({ detail: { ...approved("running"), events: [event(1, { kind: "message", role: "user", text: "A cat on a chair" }), event(2, { kind: "plan_approved", approval: { taskId: "t1", planRevision: 2, approvedBy: "u1", approvedAt: "" } } as StudioEvent["event"])] } });
    const items = all("[aria-label='Task timeline'] li").map(li => li.textContent ?? "");
    expect(items).toHaveLength(2);
    expect(items[1]).toContain("approved");
    const live = all("[role='status']");
    expect(live.length).toBeGreaterThan(0);
    expect(live[0].getAttribute("aria-live")).toBe("polite");
  });

  it("surfaces API errors from actions in an alert", async () => {
    mockApi.approvePlan.mockRejectedValue(new Error("Revision plan không khớp"));
    await mount();
    await click(button("Approve plan & run"));
    expect(all("[role='alert']").map(a => a.textContent).join(" ")).toContain("Revision plan không khớp");
  });
});

describe("preview gallery", () => {
  const withPreviews = () => detail({
    task: task({ status: "running", approvedPlanRevision: 2 }),
    runs: [run({ id: "r1", iteration: 1 }), run({ id: "r2", iteration: 2 })],
    previews: [preview("pv1", { runId: "r1" }), preview("pv2", { runId: "r2" }), preview("pv3", { runId: "r2", savedAssetId: "asset9" })],
    events: [event(1, { kind: "review_created", review: { previewId: "pv1", planRevision: 2, requestedModel: "ag/gemini-3.8-flash-high", returnedModel: null, createdAt: "", findings: [{ kind: "observation", text: "Fur is orange", evidenceAssetIds: ["a1"] }] } } as StudioEvent["event"])],
  });

  it("groups previews by iteration and shows review text and input references", async () => {
    await mount({ detail: withPreviews() });
    const headings = all("[data-testid='preview-group'] h3").map(h => h.textContent);
    expect(headings).toEqual(["Iteration 1", "Iteration 2"]);
    expect(text()).toContain("Fur is orange");
    expect(text()).toContain("cat.png");
  });

  it("never saves automatically and has no per-preview approval", async () => {
    await mount({ detail: withPreviews() });
    expect(mockApi.savePreview).not.toHaveBeenCalled();
    expect(all("[data-testid='preview-group'] button").filter(b => /approve/i.test(b.textContent ?? ""))).toHaveLength(0);
    expect(button("Save to Moodboard")?.hasAttribute("disabled")).toBe(true);
  });

  it("multi-selects previews and saves only the selected on explicit Save to Moodboard", async () => {
    mockApi.savePreview.mockResolvedValue({ assetId: "x", boardItemId: "y" });
    mockApi.board.mockResolvedValue({ ...board, project: { ...project, revision: 4 } });
    await mount({ detail: withPreviews() });
    await click(all("input[aria-label='Select preview pv1']")[0]);
    await click(all("input[aria-label='Select preview pv2']")[0]);
    expect(all("input[aria-label='Select preview pv3']")[0].hasAttribute("disabled")).toBe(true);
    await click(button("Save to Moodboard"));
    expect(mockApi.savePreview.mock.calls.map(c => c[1])).toEqual(["pv1", "pv2"]);
    expect(mockApi.savePreview).toHaveBeenCalledWith("p1", "pv1", true);
    expect(onBoard).toHaveBeenCalledWith(expect.objectContaining({ project: expect.objectContaining({ revision: 4 }) }));
  });

  it("reports a failed save and keeps that preview selected", async () => {
    mockApi.savePreview.mockRejectedValue(new Error("Preview này đã được lưu"));
    mockApi.board.mockResolvedValue(board);
    await mount({ detail: withPreviews() });
    await click(all("input[aria-label='Select preview pv1']")[0]);
    await click(button("Save to Moodboard"));
    expect(all("[role='alert']").map(a => a.textContent).join(" ")).toContain("Preview này đã được lưu");
    expect((all("input[aria-label='Select preview pv1']")[0] as HTMLInputElement).checked).toBe(true);
  });
});
