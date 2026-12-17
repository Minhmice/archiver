import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor, Board, BoardItem, Project, StudioBranch, StudioEvent, StudioPreview, StudioRun, StudioTask, StudioTaskDetail, StudioWorkflow } from "../api";
import type { Root } from "react-dom/client";
import { NODE_DEFINITIONS } from "../../../server/src/workflow/registry";

const dom = await vi.hoisted(async () => {
  const { parseHTML } = await import("linkedom");
  const parsed = parseHTML("<!doctype html><html><body><div id='root'></div></body></html>");
  Object.assign(globalThis, {
    window: parsed.window, document: parsed.document, HTMLElement: parsed.window.HTMLElement, Node: parsed.window.Node,
    Event: parsed.window.Event, getComputedStyle: parsed.window.getComputedStyle,
  });
  Reflect.set(parsed.document, "oninput", null);
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Object.assign(parsed.window.HTMLElement.prototype, { getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0 }) });
  return parsed;
});

const mockApi = vi.hoisted(() => ({
  assistantTasks: vi.fn(), task: vi.fn(), createAssistantTask: vi.fn(), answerTask: vi.fn(), approvePlan: vi.fn(), stopTask: vi.fn(),
  resumeTask: vi.fn(), savePreview: vi.fn(), nodeDefinitions: vi.fn(), workflows: vi.fn(), saveWorkflow: vi.fn(),
  branches: vi.fn(), createBranch: vi.fn(), switchBranch: vi.fn(),
}));
vi.mock("../api", () => ({ api: mockApi }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { createElement } = await import("react");
const { Studio } = await import("./Studio");

const actor: Actor = { id: "u1", name: "Mai", role: "designer", guest: false };
const project: Project = { id: "p1", name: "Cat", brief: "", status: "active", role: "designer", revision: 3 };
const item = (id: string, name: string): BoardItem => ({
  id: `b-${id}`, assetId: id, name, sourceUrl: null, status: "media_ready", error: null, canRetry: false, x: 0, y: 0, width: 100, height: 100, zIndex: 0, revision: 1,
  mediaUrl: null, thumbnailUrl: null, colors: [], tags: [], uploaderName: "Mai", createdAt: "", placedAt: "", order: 1, hearts: 0, votes: 0, hearted: false, voted: false,
  pendingDelete: false, deletedAt: null, format: null, fileSize: 1,
});
const board: Board = { project, actor, cursor: "a", items: [item("a1", "cat.png"), item("a2", "chair.png")] };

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

const promptNode = { id: "prompt", type: "PromptText", position: { x: 0, y: 0 }, widgetValues: { text: "a cat" } };
const refNode = { id: "ref", type: "ReferenceImage", position: { x: 0, y: 200 }, widgetValues: { assetId: "a2" } };
const branchNode = { id: "fork", type: "Branch", position: { x: 400, y: 0 }, widgetValues: { name: "Alt" } };
const workflow = (nodes: object[] = [promptNode, refNode], over: Partial<StudioWorkflow> = {}): StudioWorkflow => ({
  id: "wf1", projectId: "p1", name: "Default", revision: 2, currentBranchId: "br1", createdBy: "u1", createdAt: "1", updatedAt: "2",
  graph: { projectId: "p1", workflowId: "wf1", revision: 2, branchId: "br1", nodes, edges: [] } as unknown as StudioWorkflow["graph"], ...over,
});
const branch = (id: string, name: string): StudioBranch => ({ id, workflowId: "wf1", name, parentBranchId: null, baseRevision: 1, createdAt: "", updatedAt: "" });

let container: HTMLElement;
let root: Root;
const onRefresh = vi.fn().mockResolvedValue(undefined);

const flush = () => act(async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, 0);
  await promise;
});

interface MountOptions { actor?: Actor; project?: Project; tasks?: StudioTask[]; detail?: StudioTaskDetail | null; workflows?: StudioWorkflow[]; branches?: StudioBranch[] }

async function mount(over: MountOptions = {}) {
  const d = over.detail === undefined ? detail() : over.detail;
  mockApi.assistantTasks.mockResolvedValue({ tasks: over.tasks ?? (d ? [d.task] : []) });
  if (d) mockApi.task.mockResolvedValue(d);
  if (over.workflows) mockApi.workflows.mockResolvedValue({ workflows: over.workflows });
  if (over.branches) mockApi.branches.mockResolvedValue({ branches: over.branches, currentBranchId: over.branches[0]?.id ?? null });
  await act(async () => { root.render(createElement(Studio, { actor: over.actor ?? actor, project: over.project ?? project, board, onRefresh })); });
  await flush();
}

const all = (selector: string) => [...dom.document.querySelectorAll(selector)] as unknown as HTMLElement[];
const button = (label: string, scope = "button") => all(scope).find(b => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim().startsWith(label) || (b.textContent ?? "").trim().startsWith(label));
const inWorkflow = (label: string) => button(label, "[aria-label='Workflow'] button");
const click = async (el: HTMLElement | undefined) => {
  if (!el) throw new Error("element missing");
  await act(async () => { el.click(); });
  await flush();
};
const type = async (el: HTMLElement, value: string) => {
  const proto = Object.getPrototypeOf(el);
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
};
const choose = async (select: HTMLElement | undefined, value: string) => {
  if (!select) throw new Error("select missing");
  const option = [...select.querySelectorAll("option")].find(candidate => candidate.getAttribute("value") === value) as unknown as { selected: boolean } | undefined;
  if (!option) throw new Error(`option ${value} missing`);
  await act(async () => {
    option.selected = true;
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
  await flush();
};
const text = () => dom.document.body.textContent ?? "";
const alerts = () => all("[role='alert']").map(a => a.textContent).join(" ");

beforeEach(() => {
  for (const fn of Object.values(mockApi)) fn.mockReset();
  mockApi.nodeDefinitions.mockResolvedValue({ definitions: Object.values(NODE_DEFINITIONS) });
  mockApi.workflows.mockResolvedValue({ workflows: [] });
  mockApi.branches.mockResolvedValue({ branches: [], currentBranchId: null });
  onRefresh.mockReset().mockResolvedValue(undefined);
  dom.document.body.innerHTML = "<div id='root'></div>";
  container = dom.document.getElementById("root") as unknown as HTMLElement;
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  vi.useRealTimers();
});

describe("assistant composer", () => {
  it("shows five skills with English labels and visible hints, and toggles them", async () => {
    await mount({ detail: null });
    for (const label of ["Brief & Plan", "Image Inspection", "Workflow & Graph", "Image Generation", "Compare & Next Steps"]) {
      expect(button(label)?.getAttribute("aria-pressed")).toBe("false");
    }
    expect(all(".studio-skill-hint").map(hint => hint.textContent)).toHaveLength(5);
    expect(text()).toContain("Inspect images at pixel level and cite evidence.");
    expect(button("Image Inspection")?.getAttribute("aria-describedby")).toBe("studio-skill-hint-soi");
    expect(button("Image Inspection")?.hasAttribute("title")).toBe(false);
    await click(button("Image Inspection"));
    expect(button("Image Inspection")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("lists attached references in a tray and removes them", async () => {
    await mount({ detail: null });
    await click(button("Attach image: cat.png"));
    const tray = all("[aria-label='Attached references'] li");
    expect(tray.map(li => li.textContent)).toEqual([expect.stringContaining("cat.png")]);
    await click(button("Remove image: cat.png"));
    expect(all("[aria-label='Attached references'] li")).toHaveLength(0);
  });

  it("creates a task keeping the user's brief text unchanged and appends only the skill hint", async () => {
    mockApi.createAssistantTask.mockResolvedValue({ task: task(), plan });
    await mount({ detail: null });
    mockApi.assistantTasks.mockResolvedValue({ tasks: [task()] });
    mockApi.task.mockResolvedValue(detail());
    await click(button("Attach image: cat.png"));
    await click(button("Image Inspection"));
    await type(all("textarea")[0], "Một con mèo trên ghế");
    await click(button("Create plan"));
    const [projectId, payload] = mockApi.createAssistantTask.mock.calls[0];
    expect(projectId).toBe("p1");
    expect(payload).toMatchObject({ conversationKind: "group", attachedAssetIds: ["a1"] });
    expect((payload.brief as string).startsWith("Một con mèo trên ghế")).toBe(true);
    expect(payload.brief).toContain("[Preferred skills: Soi (Image Inspection)]");
    expect(text()).toContain("Cat on chair");
  });

  it("uses English composer copy", async () => {
    await mount({ detail: null });
    expect(text()).toContain("Assistant");
    expect(text()).toContain("Preferred skills (optional)");
    expect(all("textarea")[0].getAttribute("placeholder")).toContain("For example");
    expect(all("[aria-label='Reference Board images']")).toHaveLength(1);
  });

  it("blocks project Clients from using the assistant", async () => {
    await mount({ project: { ...project, role: "client" }, detail: null });
    expect(text()).toContain("Client");
    expect(button("Create plan")).toBeUndefined();
    expect(mockApi.assistantTasks).not.toHaveBeenCalled();
    expect(mockApi.workflows).not.toHaveBeenCalled();
  });

  it("disables the composer and shows a notice for archived campaigns", async () => {
    await mount({ detail: null, project: { ...project, status: "archived" } });
    expect(text()).toContain("archived");
    expect(all("textarea")[0].hasAttribute("disabled")).toBe(true);
    expect(button("Create plan")?.hasAttribute("disabled")).toBe(true);
  });
});

describe("option cards and answers", () => {
  const cards = [{ id: "q1", question: "Con mèo mang tính cách nào?", choices: [{ id: "c1", label: "Ngáo ngơ" }, { id: "c2", label: "Khôn lỏi" }] }];
  const pending = () => detail({ events: [event(1, { kind: "options_requested", cards })] });
  const plan3 = { ...plan, revision: 3, goal: "Cat on chair, smart" } as typeof plan;

  it("keeps option text unchanged, records the choice and blocks approval until applied", async () => {
    await mount({ detail: pending() });
    expect(text()).toContain("Con mèo mang tính cách nào?");
    expect(button("Apply answers")?.hasAttribute("disabled")).toBe(true);
    expect(text()).toContain("Choose an answer");
    await click(button("Khôn lỏi"));
    expect(button("Khôn lỏi")?.getAttribute("aria-pressed")).toBe("true");
    expect(button("Ngáo ngơ")?.getAttribute("aria-pressed")).toBe("false");
    expect(button("Apply answers")?.hasAttribute("disabled")).toBe(false);
    expect(button("Approve plan & run")?.hasAttribute("disabled")).toBe(true);
    expect(text()).toContain("Apply your answers before approving");
  });

  it("posts explicit answers for the shown revision, then approves the new revision", async () => {
    mockApi.answerTask.mockResolvedValue({ task: task({ planRevision: 3, plan: plan3 }), plan: plan3 });
    await mount({ detail: pending() });
    mockApi.task.mockResolvedValue(detail({
      task: task({ planRevision: 3, plan: plan3 }), plan: plan3,
      events: [event(1, { kind: "options_requested", cards }), event(2, { kind: "options_answered", answers: { q1: ["c2"] } }), event(3, { kind: "plan_created", plan: plan3 })],
    }));
    await click(button("Khôn lỏi"));
    await click(button("Apply answers"));
    expect(mockApi.answerTask).toHaveBeenCalledWith("t1", 2, [{ cardId: "q1", choiceIds: ["c2"] }]);
    expect(text()).toContain("Plan · revision 3");
    expect(all("[aria-label='Assistant questions']")).toHaveLength(0);
    expect(button("Approve plan & run")?.hasAttribute("disabled")).toBe(false);
    mockApi.approvePlan.mockResolvedValue({ task: task({ status: "running", approvedPlanRevision: 3 }) });
    await click(button("Approve plan & run"));
    expect(mockApi.approvePlan).toHaveBeenCalledWith("t1", 3);
  });

  it("requires and sends free text for a describe-it-yourself choice", async () => {
    const free = [{ id: "q2", question: "Phong cách?", choices: [{ id: "f1", label: "Tự mô tả", freeText: true }] }];
    mockApi.answerTask.mockResolvedValue({ task: task({ planRevision: 3, plan: plan3 }), plan: plan3 });
    await mount({ detail: detail({ events: [event(1, { kind: "options_requested", cards: free })] }) });
    await click(button("Tự mô tả"));
    expect(button("Apply answers")?.hasAttribute("disabled")).toBe(true);
    await type(all("#free-q2")[0], "Tranh sơn dầu");
    await click(button("Apply answers"));
    expect(mockApi.answerTask).toHaveBeenCalledWith("t1", 2, [{ cardId: "q2", choiceIds: ["f1"], freeText: "Tranh sơn dầu" }]);
  });

  it("preserves answers and shows the error when applying fails", async () => {
    mockApi.answerTask.mockRejectedValue(new Error("Plan revision changed"));
    await mount({ detail: pending() });
    await click(button("Khôn lỏi"));
    await click(button("Apply answers"));
    expect(alerts()).toContain("Plan revision changed");
    expect(button("Khôn lỏi")?.getAttribute("aria-pressed")).toBe("true");
    expect(button("Apply answers")?.hasAttribute("disabled")).toBe(false);
  });

  it("does not let non-owners answer or approve", async () => {
    await mount({ actor: { ...actor, id: "u2" }, detail: pending() });
    expect(button("Apply answers")).toBeUndefined();
    expect(button("Approve plan & run")).toBeUndefined();
    expect(text()).toContain("Only the task owner or a Lead");
  });

  it("allows a project lead to answer another member's questions", async () => {
    await mount({ actor: { ...actor, id: "u2", role: "designer" }, project: { ...project, role: "lead" }, detail: pending() });
    await click(button("Khôn lỏi"));
    expect(button("Apply answers")?.hasAttribute("disabled")).toBe(false);
    expect(button("Approve plan & run")?.hasAttribute("disabled")).toBe(true);
  });

  it("does not allow a global lead to control another member's task when project role is designer", async () => {
    await mount({ actor: { ...actor, id: "u2", role: "lead" }, project: { ...project, role: "designer" }, detail: pending() });
    expect(button("Apply answers")).toBeUndefined();
    expect(button("Approve plan & run")).toBeUndefined();
  });
});

describe("plan card and task controls", () => {
  const approved = (status: StudioTask["status"], over: Partial<StudioTask> = {}) => detail({ task: task({ status, approvedPlanRevision: 2, ...over }) });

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

  it("keeps the approval error visible and re-syncs the task", async () => {
    mockApi.approvePlan.mockRejectedValue(new Error("Answer every question first"));
    await mount();
    await click(button("Approve plan & run"));
    expect(alerts()).toContain("Answer every question first");
    expect(mockApi.task.mock.calls.length).toBeGreaterThan(1);
  });

  it("Edit plan returns to the composer prefilled with the goal", async () => {
    await mount();
    await click(button("Edit plan"));
    expect(all("textarea")).toHaveLength(1);
    expect(button("Approve plan & run")).toBeUndefined();
    expect(button("Create plan")?.hasAttribute("disabled")).toBe(false);
  });

  it("hides approval for users who neither own the task nor lead", async () => {
    await mount({ actor: { ...actor, id: "u2" } });
    expect(button("Approve plan & run")).toBeUndefined();
  });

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

  it("disables task controls for archived campaigns", async () => {
    await mount({ detail: approved("running"), project: { ...project, status: "archived" } });
    expect(button("Stop task")?.hasAttribute("disabled")).toBe(true);
    expect(button("Create branch", "[aria-label='Task controls'] button")?.hasAttribute("disabled")).toBe(true);
  });

  it("shows a provider-blocked error and disables Resume", async () => {
    await mount({ detail: approved("blocked", { error: "HTTP 401 invalid key" }) });
    expect(alerts()).toContain("Blocked");
    expect(alerts()).toContain("HTTP 401 invalid key");
    expect(button("Resume")?.hasAttribute("disabled")).toBe(true);
  });

  it("shows an unknown-outcome warning without retrying", async () => {
    await mount({ detail: { ...approved("stopped"), runs: [run({ status: "unknown_outcome" })] } });
    expect(alerts()).toContain("Unknown outcome");
    expect(mockApi.resumeTask).not.toHaveBeenCalled();
  });

  it("renders the timeline and a polite status live region", async () => {
    await mount({ detail: { ...approved("running"), events: [event(1, { kind: "message", role: "user", text: "A cat on a chair" }), event(2, { kind: "plan_approved", approval: { taskId: "t1", planRevision: 2, approvedBy: "u1", approvedAt: "" } } as StudioEvent["event"])] } });
    const items = all("[aria-label='Task timeline'] li").map(li => li.textContent ?? "");
    expect(items).toHaveLength(2);
    expect(items[1]).toContain("approved");
    const live = all("[role='status']");
    expect(live[0].getAttribute("aria-live")).toBe("polite");
  });

  it("surfaces API errors from actions in an alert", async () => {
    mockApi.approvePlan.mockRejectedValue(new Error("Revision plan không khớp"));
    await mount();
    await click(button("Approve plan & run"));
    expect(alerts()).toContain("Revision plan không khớp");
  });

  it("reports a poll failure without an unhandled rejection and keeps the last task", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await mount({ detail: approved("running") });
    mockApi.task.mockRejectedValue(new Error("offline"));
    await act(async () => { vi.advanceTimersByTime(4000); });
    await flush();
    expect(text()).toContain("Live updates are delayed");
    expect(button("Stop task")).toBeDefined();
    expect(alerts()).not.toContain("offline");
  });
});

describe("task selection", () => {
  it("offers the select with a single task and returns to it after New task", async () => {
    await mount();
    expect(all("#studio-task-select")).toHaveLength(1);
    await click(button("New task"));
    expect(all("textarea")).toHaveLength(1);
    const select = all("#studio-task-select")[0];
    expect(select).toBeDefined();
    expect([...select.querySelectorAll("option")].map(option => option.getAttribute("value"))).toEqual(["", "t1"]);
    mockApi.task.mockClear();
    await choose(select, "t1");
    expect(mockApi.task).toHaveBeenCalledWith("t1");
    expect(text()).toContain("Plan · revision 2");
    expect(all("textarea")).toHaveLength(0);
  });

  it("falls back to the composer with the error when the selected task fails to load", async () => {
    const other = task({ id: "t2", plan: { ...plan, goal: "Dog on rug" } as typeof plan });
    await mount({ tasks: [task(), other] });
    mockApi.task.mockRejectedValue(new Error("Task not found"));
    await choose(all("#studio-task-select")[0], "t2");
    expect(alerts()).toContain("Task not found");
    expect(text()).not.toContain("Plan · revision");
    expect(all("textarea")).toHaveLength(1);
    expect(all("#studio-task-select")).toHaveLength(1);
  });

  it("drops the previous project's task when the project changes", async () => {
    await mount();
    expect(text()).toContain("Cat on chair");
    mockApi.assistantTasks.mockResolvedValue({ tasks: [] });
    mockApi.task.mockClear();
    await act(async () => { root.render(createElement(Studio, { actor, project: { ...project, id: "p2" }, board, onRefresh })); });
    await flush();
    expect(mockApi.assistantTasks).toHaveBeenLastCalledWith("p2");
    expect(mockApi.workflows).toHaveBeenLastCalledWith("p2");
    expect(mockApi.task).not.toHaveBeenCalled();
    expect(text()).not.toContain("Cat on chair");
    expect(all("textarea")).toHaveLength(1);
  });
});

describe("workflow graph", () => {
  it("loads node definitions and the project workflow into the graph", async () => {
    await mount({ detail: null, workflows: [workflow()], branches: [branch("br1", "main")] });
    expect(mockApi.nodeDefinitions).toHaveBeenCalled();
    expect(mockApi.workflows).toHaveBeenCalledWith("p1");
    expect(mockApi.branches).toHaveBeenCalledWith("wf1");
    expect(all("[data-node-id]").map(node => node.getAttribute("data-node-id"))).toEqual(["prompt", "ref"]);
    expect(text()).toContain("Revision 2");
  });

  it("saves edits against the loaded revision and keeps the draft when saving fails", async () => {
    await mount({ detail: null, workflows: [workflow()], branches: [branch("br1", "main")] });
    expect(inWorkflow("Save workflow")?.hasAttribute("disabled")).toBe(true);
    await type(all("textarea[aria-label='PromptText prompt Text']")[0], "a dog");
    expect(text()).toContain("Unsaved changes.");
    expect(inWorkflow("Save workflow")?.hasAttribute("disabled")).toBe(false);
    mockApi.saveWorkflow.mockRejectedValueOnce(new Error("The workflow changed. Reload it."));
    await click(inWorkflow("Save workflow"));
    expect(alerts()).toContain("The workflow changed. Reload it.");
    expect(text()).toContain("Unsaved changes.");
    mockApi.saveWorkflow.mockResolvedValue({ workflow: workflow([{ ...promptNode, widgetValues: { text: "a dog" } }, refNode], { revision: 3 }) });
    await click(inWorkflow("Save workflow"));
    expect(mockApi.saveWorkflow).toHaveBeenLastCalledWith("wf1", 2, {
      nodes: [expect.objectContaining({ id: "prompt", widgetValues: { text: "a dog" } }), expect.objectContaining({ id: "ref" })],
      edges: [],
    });
    expect(text()).toContain("Workflow saved.");
    expect(inWorkflow("Save workflow")?.hasAttribute("disabled")).toBe(true);
  });

  it("discards local edits back to the loaded graph", async () => {
    await mount({ detail: null, workflows: [workflow()], branches: [branch("br1", "main")] });
    await type(all("textarea[aria-label='PromptText prompt Text']")[0], "a dog");
    await click(inWorkflow("Discard changes"));
    expect(text()).not.toContain("Unsaved changes.");
    expect(mockApi.saveWorkflow).not.toHaveBeenCalled();
  });

  it("creates a branch from the panel and refreshes the branch list", async () => {
    mockApi.createBranch.mockResolvedValue({ branch: branch("br2", "Branch 2") });
    await mount({ detail: null, workflows: [workflow()], branches: [branch("br1", "main")] });
    mockApi.branches.mockResolvedValue({ branches: [branch("br1", "main"), branch("br2", "Branch 2")], currentBranchId: "br1" });
    await click(inWorkflow("Create branch"));
    expect(mockApi.createBranch).toHaveBeenCalledWith("wf1", { name: "Branch 2", baseRevision: 2 });
    expect(text()).toContain("Created branch Branch 2.");
    expect(all("#studio-branch option").map(option => option.textContent)).toEqual(["main", "Branch 2"]);
  });

  it("creates a branch from a Branch node using its name and node id", async () => {
    mockApi.createBranch.mockResolvedValue({ branch: branch("br2", "Alt") });
    await mount({ detail: null, workflows: [workflow([promptNode, branchNode])], branches: [branch("br1", "main")] });
    await click(button("Create branch from fork"));
    expect(mockApi.createBranch).toHaveBeenCalledWith("wf1", { name: "Alt", baseRevision: 2, sourceNodeId: "fork" });
  });

  it("creates a branch from the task controls through the same endpoint", async () => {
    mockApi.createBranch.mockResolvedValue({ branch: branch("br2", "Branch 2") });
    await mount({ detail: detail({ task: task({ status: "running", approvedPlanRevision: 2 }) }), workflows: [workflow()], branches: [branch("br1", "main")] });
    await click(button("Create branch", "[aria-label='Task controls'] button"));
    expect(mockApi.createBranch).toHaveBeenCalledWith("wf1", { name: "Branch 2", baseRevision: 2 });
    expect(text()).toContain("Created a branch of this workflow");
  });

  it("switches branches and shows the loaded graph", async () => {
    mockApi.switchBranch.mockResolvedValue({ workflow: workflow([promptNode], { revision: 3, currentBranchId: "br2" }) });
    await mount({ detail: null, workflows: [workflow()], branches: [branch("br1", "main"), branch("br2", "Alt")] });
    mockApi.branches.mockResolvedValue({ branches: [branch("br1", "main"), branch("br2", "Alt")], currentBranchId: "br2" });
    await choose(all("#studio-branch")[0], "br2");
    expect(mockApi.switchBranch).toHaveBeenCalledWith("wf1", "br2", 2);
    expect(all("[data-node-id]").map(node => node.getAttribute("data-node-id"))).toEqual(["prompt"]);
    expect(text()).toContain("Switched to Alt.");
  });

  it("blocks branch actions while the graph has unsaved edits", async () => {
    await mount({ detail: null, workflows: [workflow()], branches: [branch("br1", "main"), branch("br2", "Alt")] });
    await type(all("textarea[aria-label='PromptText prompt Text']")[0], "a dog");
    expect(inWorkflow("Create branch")?.hasAttribute("disabled")).toBe(true);
    expect(all("#studio-branch")[0].hasAttribute("disabled")).toBe(true);
    expect(text()).toContain("Save or discard your changes before creating or switching branches.");
  });

  it("attaches a graph reference image to the next task from the Reference Board", async () => {
    await mount({ detail: null, workflows: [workflow()], branches: [branch("br1", "main")] });
    const select = all("select[aria-label='ReferenceImage ref Image']")[0];
    expect([...select.querySelectorAll("option")].map(option => option.textContent)).toEqual(["Choose a board image", "cat.png", "chair.png"]);
    await click(button("Attach asset ref"));
    expect(all("[aria-label='Attached references'] li").map(li => li.textContent)).toEqual([expect.stringContaining("chair.png")]);
    expect(text()).toContain("Attached chair.png to the next task.");
  });

  it("passes the loaded workflow id when creating a task", async () => {
    mockApi.createAssistantTask.mockResolvedValue({ task: task({ workflowId: "wf1" }), plan });
    await mount({ detail: null, workflows: [workflow()], branches: [branch("br1", "main")] });
    mockApi.assistantTasks.mockResolvedValue({ tasks: [task({ workflowId: "wf1" })] });
    mockApi.task.mockResolvedValue(detail({ task: task({ workflowId: "wf1" }) }));
    await type(all("textarea")[0], "A cat");
    await click(button("Create plan"));
    expect(mockApi.createAssistantTask).toHaveBeenCalledWith("p1", expect.objectContaining({ workflowId: "wf1" }));
  });

  it("makes the graph read-only for archived campaigns", async () => {
    await mount({ detail: null, project: { ...project, status: "archived" }, workflows: [workflow()], branches: [branch("br1", "main")] });
    expect(text()).toContain("The workflow is read-only.");
    expect(inWorkflow("Create branch")?.hasAttribute("disabled")).toBe(true);
    expect(all("textarea[aria-label='PromptText prompt Text']")[0].hasAttribute("disabled")).toBe(true);
    expect(all("[data-direction='output']").every(socket => socket.hasAttribute("disabled"))).toBe(true);
  });

  it("shows a load error without crashing", async () => {
    mockApi.nodeDefinitions.mockRejectedValue(new Error("Definitions unavailable"));
    await mount({ detail: null });
    expect(alerts()).toContain("Definitions unavailable");
    expect(all("textarea")).toHaveLength(1);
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
    expect(button("Save to Reference Board")?.hasAttribute("disabled")).toBe(true);
  });

  it("multi-selects previews and saves only the selected on explicit save", async () => {
    mockApi.savePreview.mockResolvedValue({ assetId: "x", boardItemId: "y" });
    await mount({ detail: withPreviews() });
    await click(all("input[aria-label='Select preview pv1']")[0]);
    await click(all("input[aria-label='Select preview pv2']")[0]);
    expect(all("input[aria-label='Select preview pv3']")[0].hasAttribute("disabled")).toBe(true);
    await click(button("Save to Reference Board"));
    expect(mockApi.savePreview.mock.calls.map(c => c[1])).toEqual(["pv1", "pv2"]);
    expect(mockApi.savePreview).toHaveBeenCalledWith("p1", "pv1", true);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("reports a failed save and keeps that preview selected", async () => {
    mockApi.savePreview.mockRejectedValue(new Error("Preview này đã được lưu"));
    await mount({ detail: withPreviews() });
    await click(all("input[aria-label='Select preview pv1']")[0]);
    await click(button("Save to Reference Board"));
    expect(alerts()).toContain("Preview này đã được lưu");
    expect((all("input[aria-label='Select preview pv1']")[0] as HTMLInputElement).checked).toBe(true);
  });
});
