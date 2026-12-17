import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import type { Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import type { EdgeId, NodeId, WorkflowGraph, WorkflowNode, WorkflowNodeDefinition } from "@archiver/contracts";
import { NODE_DEFINITIONS } from "../../../server/src/workflow/registry";

// No jsdom/happy-dom in the workspace; linkedom (already installed) provides a DOM for react-dom.
const { window: dom, document: doc } = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window: dom, document: doc, IS_REACT_ACT_ENVIRONMENT: true });
// React feature-detects `oninput in document`; linkedom lacks it and React would fall back to a legacy polyfill.
Object.assign(doc, { oninput: null });
for (const name of ["HTMLElement", "HTMLIFrameElement", "Node", "Element", "SVGElement", "Event"] as const) {
  if (name in dom) Object.assign(globalThis, { [name]: (dom as unknown as Record<string, unknown>)[name] });
}
dom.requestAnimationFrame ??= (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0) as unknown as number;
dom.cancelAnimationFrame ??= (id: number) => clearTimeout(id);
Object.assign(globalThis, { requestAnimationFrame: dom.requestAnimationFrame, cancelAnimationFrame: dom.cancelAnimationFrame });
Object.assign(dom.HTMLElement.prototype, { getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0 }) });

// Dynamic imports: static imports hoist above the DOM globals above, and react-dom detects `window` at module load.
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { NodeGraph, connectSockets, moveNode, NODE_WIDTH, HEADER_HEIGHT, ROW_HEIGHT } = await import("./NodeGraph");

const definitions: WorkflowNodeDefinition[] = Object.values(NODE_DEFINITIONS);
const defMap = new Map(definitions.map((def) => [def.type as string, def]));

const node = (id: string, type: WorkflowNode["type"], x = 0, y = 0, widgetValues: WorkflowNode["widgetValues"] = {}): WorkflowNode => ({
  id: id as NodeId,
  type,
  position: { x, y },
  widgetValues,
});

const makeGraph = (nodes: WorkflowNode[], edges: WorkflowGraph["edges"] = []): WorkflowGraph =>
  ({ projectId: "p1", workflowId: "w1", revision: 1, branchId: "b1", nodes, edges }) as unknown as WorkflowGraph;

const edge = (id: string, source: string, sourceSlot: string, target: string, targetSlot: string) => ({
  id: id as EdgeId,
  source: source as NodeId,
  sourceSlot,
  target: target as NodeId,
  targetSlot,
});

const baseGraph = () =>
  makeGraph([
    node("prompt", "PromptText", 0, 0, { text: "a lake" }),
    node("prompt2", "PromptText", 0, 200, { text: "a hill" }),
    node("ref", "ReferenceImage", 0, 400, { assetId: "asset-1" }),
    node("gen", "NineRouterImage", 400, 0),
    node("branch", "Branch", 800, 0, { name: "alt" }),
  ]);

let container: HTMLElement | null = null;
let root: Root | null = null;

function mount(graph: WorkflowGraph, overrides: Record<string, unknown> = {}) {
  const props = { onChange: vi.fn(), onAttachAsset: vi.fn(), onBranch: vi.fn(), ...overrides };
  container = doc.createElement("div");
  doc.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(createElement(NodeGraph, { graph, definitions, ...props } as never));
  });
  return props as { onChange: Mock; onAttachAsset: Mock; onBranch: Mock };
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function fire(target: EventTarget, type: string, props: Record<string, unknown> = {}) {
  const event = new dom.Event(type, { bubbles: true, cancelable: true });
  for (const [key, value] of Object.entries({ button: 0, clientX: 0, clientY: 0, detail: 1, ...props })) {
    Object.defineProperty(event, key, { value });
  }
  act(() => {
    target.dispatchEvent(event);
  });
}

const socket = (nodeId: string, slot: string, direction: "input" | "output") =>
  doc.querySelector(`[data-node="${nodeId}"][data-slot="${slot}"][data-direction="${direction}"]`) as HTMLElement;

const wireByPointer = (from: HTMLElement, to: HTMLElement) => {
  fire(from, "pointerdown");
  fire(to, "pointerup");
};

const wireByKeyboard = (from: HTMLElement, to: HTMLElement) => {
  fire(from, "keydown", { key: "Enter", detail: 0 });
  fire(to, "keydown", { key: "Enter", detail: 0 });
};

beforeAll(() => {
  expect(definitions.length).toBeGreaterThan(0);
});

describe("NodeGraph rendering", () => {
  it("renders nodes and typed sockets with accessible names", () => {
    mount(baseGraph());
    const gen = doc.querySelector('[data-node-id="gen"]') as HTMLElement;
    expect(gen.getAttribute("aria-label")).toBe("NineRouterImage node gen");
    expect(gen.getAttribute("tabindex")).toBe("0");
    const prompt = socket("gen", "prompt", "input");
    expect(prompt.getAttribute("data-type")).toBe("text");
    expect(prompt.getAttribute("aria-label")).toContain("prompt input (text), required");
    expect(socket("gen", "reference", "input").getAttribute("data-type")).toBe("image");
    expect(socket("prompt", "text", "output").getAttribute("aria-label")).toContain("text output (text)");
  });

  it("draws one Bezier edge per graph edge anchored to socket positions", () => {
    const graph = { ...baseGraph(), edges: [edge("e1", "prompt", "text", "gen", "prompt")] };
    mount(graph);
    const paths = doc.querySelectorAll("path.ng-edge");
    expect(paths).toHaveLength(1);
    const path = paths[0] as Element;
    expect(path.getAttribute("data-type")).toBe("text");
    expect(path.getAttribute("aria-label")).toBe("PromptText text to NineRouterImage prompt (text)");
    const startY = HEADER_HEIGHT + ROW_HEIGHT * 0.5;
    expect(path.getAttribute("d")).toMatch(new RegExp(`^M ${NODE_WIDTH} ${startY} C `));
    expect(path.getAttribute("d")).toContain(` 400 ${startY}`);
  });

  it("applies camera transform via the shared camera helpers", () => {
    mount(baseGraph(), { initialCamera: { x: 10, y: 20, zoom: 2 } });
    expect((doc.querySelector('[data-testid="ng-world"]') as HTMLElement).getAttribute("style")).toContain("translate(-20px, -40px) scale(2)");
  });

  it("renders widget values from graph and preserves other nodes' values on edit", () => {
    const graph = baseGraph();
    const { onChange } = mount(graph);
    const input = doc.querySelector('[aria-label="ReferenceImage ref Asset ID"]') as HTMLInputElement;
    expect(input.getAttribute("value")).toBe("asset-1");
    // Bypass React's value tracker the way real typing does: set through the prototype setter.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, "asset-2");
    fire(input, "input");
    const next = onChange.mock.calls.at(-1)?.[0] as WorkflowGraph;
    expect(next.nodes.find((n) => n.id === ("ref" as NodeId))?.widgetValues).toEqual({ assetId: "asset-2" });
    expect(next.nodes.find((n) => n.id === ("prompt" as NodeId))?.widgetValues).toEqual({ text: "a lake" });
    expect(graph.nodes.find((n) => n.id === ("ref" as NodeId))?.widgetValues).toEqual({ assetId: "asset-1" });
  });
});

describe("NodeGraph wiring", () => {
  it("connects compatible sockets by pointer drag", () => {
    const { onChange } = mount(baseGraph());
    wireByPointer(socket("prompt", "text", "output"), socket("gen", "prompt", "input"));
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as WorkflowGraph;
    expect(next.edges).toHaveLength(1);
    expect(next.edges[0]).toMatchObject({ source: "prompt", sourceSlot: "text", target: "gen", targetSlot: "prompt" });
  });

  it("rejects incompatible sockets before emitting and shows an error", () => {
    const { onChange } = mount(baseGraph());
    wireByPointer(socket("ref", "image", "output"), socket("gen", "prompt", "input"));
    expect(onChange).not.toHaveBeenCalled();
    expect(doc.querySelector('[role="alert"]')?.textContent).toBe("Cannot connect image output to text input.");
  });

  it("replaces the existing edge on a single-input socket", () => {
    const graph = { ...baseGraph(), edges: [edge("old", "prompt", "text", "gen", "prompt")] };
    const { onChange } = mount(graph);
    wireByPointer(socket("prompt2", "text", "output"), socket("gen", "prompt", "input"));
    const next = onChange.mock.calls[0][0] as WorkflowGraph;
    expect(next.edges).toHaveLength(1);
    expect(next.edges[0].source).toBe("prompt2");
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].source).toBe("prompt");
  });

  it("rejects cycles and self connections", () => {
    const graph = makeGraph(
      [node("c1", "PromptCompose"), node("c2", "PromptCompose", 300, 0)],
      [edge("e1", "c1", "text", "c2", "text")],
    );
    const loop = connectSockets(graph, defMap, { nodeId: "c2" as NodeId, slot: "text" }, { nodeId: "c1" as NodeId, slot: "text" });
    expect(loop).toEqual({ ok: false, error: "Connection would create a cycle." });
    const self = connectSockets(graph, defMap, { nodeId: "c1" as NodeId, slot: "text" }, { nodeId: "c1" as NodeId, slot: "text" });
    expect(self.ok).toBe(false);
  });

  it("wires with the keyboard: Enter on output then Enter on input", () => {
    const { onChange } = mount(baseGraph());
    const out = socket("prompt", "text", "output");
    fire(out, "keydown", { key: "Enter", detail: 0 });
    expect(out.getAttribute("aria-pressed")).toBe("true");
    fire(socket("gen", "prompt", "input"), "keydown", { key: "Enter", detail: 0 });
    expect((onChange.mock.calls[0][0] as WorkflowGraph).edges).toHaveLength(1);
  });

  it("activates sockets with Space and rejects incompatible keyboard wiring", () => {
    const { onChange } = mount(baseGraph());
    fire(socket("ref", "image", "output"), "keydown", { key: " ", detail: 0 });
    fire(socket("gen", "prompt", "input"), "keydown", { key: " ", detail: 0 });
    expect(onChange).not.toHaveBeenCalled();
    expect(doc.querySelector('[role="alert"]')?.textContent).toContain("Cannot connect image output to text input");
  });

  it("asks to select an output first when an input is activated alone", () => {
    const { onChange } = mount(baseGraph());
    fire(socket("gen", "prompt", "input"), "keydown", { key: "Enter", detail: 0 });
    expect(onChange).not.toHaveBeenCalled();
    expect(doc.querySelector('[role="alert"]')?.textContent).toBe("Select an output socket first.");
  });

  it("removes an input edge with Delete", () => {
    const graph = { ...baseGraph(), edges: [edge("e1", "prompt", "text", "gen", "prompt")] };
    const { onChange } = mount(graph);
    fire(socket("gen", "prompt", "input"), "keydown", { key: "Delete" });
    expect((onChange.mock.calls[0][0] as WorkflowGraph).edges).toHaveLength(0);
  });

  it("does not wire when read-only", () => {
    const { onChange } = mount(baseGraph(), { readOnly: true });
    wireByKeyboard(socket("prompt", "text", "output"), socket("gen", "prompt", "input"));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("NodeGraph node movement", () => {
  it("drags a node by its header and emits one new graph without mutating the old one", () => {
    const graph = baseGraph();
    const { onChange } = mount(graph);
    const header = doc.querySelector('[data-node-id="gen"] .ng-node-header') as HTMLElement;
    fire(header, "pointerdown", { clientX: 100, clientY: 100 });
    fire(dom, "pointermove", { clientX: 150, clientY: 130 });
    fire(dom, "pointerup", { clientX: 150, clientY: 130 });
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as WorkflowGraph;
    expect(next.nodes.find((n) => n.id === ("gen" as NodeId))?.position).toEqual({ x: 450, y: 30 });
    expect(graph.nodes.find((n) => n.id === ("gen" as NodeId))?.position).toEqual({ x: 400, y: 0 });
  });

  it("moves a focused node with arrow keys", () => {
    const { onChange } = mount(baseGraph());
    fire(doc.querySelector('[data-node-id="gen"]') as HTMLElement, "keydown", { key: "ArrowRight" });
    expect((onChange.mock.calls[0][0] as WorkflowGraph).nodes.find((n) => n.id === ("gen" as NodeId))?.position).toEqual({ x: 416, y: 0 });
  });

  it("moveNode only changes the targeted node", () => {
    const graph = baseGraph();
    const next = moveNode(graph, "gen" as NodeId, { x: 1, y: 2 });
    expect(next.nodes.filter((n, i) => n !== graph.nodes[i]).map((n) => n.id)).toEqual(["gen"]);
  });
});

describe("NodeGraph actions", () => {
  it("emits onBranch for a Branch node and leaves the graph untouched", () => {
    const graph = baseGraph();
    const snapshot = JSON.stringify(graph);
    const { onBranch, onChange } = mount(graph);
    const button = Array.from(doc.querySelectorAll("button")).find((b) => b.textContent === "Create branch from branch") as HTMLElement;
    fire(button, "click");
    expect(onBranch).toHaveBeenCalledWith("branch");
    expect(onChange).not.toHaveBeenCalled();
    expect(JSON.stringify(graph)).toBe(snapshot);
  });

  it("emits onAttachAsset for a ReferenceImage node", () => {
    const { onAttachAsset } = mount(baseGraph());
    const button = Array.from(doc.querySelectorAll("button")).find((b) => b.textContent === "Attach asset ref") as HTMLElement;
    fire(button, "click");
    expect(onAttachAsset).toHaveBeenCalledWith("asset-1");
  });

  it("shows an error state for unknown node types", () => {
    mount(makeGraph([node("x", "Mystery" as WorkflowNode["type"])]));
    expect(doc.querySelector(".ng-unknown")?.textContent).toBe("Unknown node type Mystery");
  });
});

describe("NodeGraph gesture cancellation", () => {
  const draggingNode = () => doc.querySelector('[data-node-id="gen"]') as HTMLElement;
  const startDrag = (pointerId = 1) => {
    fire(doc.querySelector('[data-node-id="gen"] .ng-node-header') as HTMLElement, "pointerdown", { clientX: 100, clientY: 100, pointerId });
    fire(dom, "pointermove", { clientX: 160, clientY: 140, pointerId });
  };

  it("shows the dragged position while the pointer is down", () => {
    mount(baseGraph());
    startDrag();
    expect(draggingNode().getAttribute("data-dragging")).toBe("true");
    expect(draggingNode().getAttribute("style")?.replace(/\s/g, "")).toContain("left:460px");
  });

  it("pointercancel rolls the node back without emitting a change", () => {
    const { onChange } = mount(baseGraph());
    startDrag();
    fire(dom, "pointercancel", { pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
    expect(draggingNode().hasAttribute("data-dragging")).toBe(false);
    expect(draggingNode().getAttribute("style")?.replace(/\s/g, "")).toContain("left:400px");
    fire(dom, "pointerup", { clientX: 160, clientY: 140, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("lostpointercapture and window blur cancel an active node drag", () => {
    const { onChange } = mount(baseGraph());
    startDrag();
    fire(dom, "lostpointercapture", { pointerId: 1 });
    expect(draggingNode().hasAttribute("data-dragging")).toBe(false);
    startDrag();
    fire(dom, "blur");
    expect(draggingNode().hasAttribute("data-dragging")).toBe(false);
    fire(dom, "pointerup", { clientX: 160, clientY: 140, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("ignores a second pointer while one gesture is active", () => {
    const { onChange } = mount(baseGraph());
    startDrag(1);
    fire(dom, "pointermove", { clientX: 500, clientY: 500, pointerId: 2 });
    fire(dom, "pointerup", { clientX: 500, clientY: 500, pointerId: 2 });
    expect(draggingNode().getAttribute("style")?.replace(/\s/g, "")).toContain("left:460px");
    expect(onChange).not.toHaveBeenCalled();
    fire(dom, "pointerup", { clientX: 160, clientY: 140, pointerId: 1 });
    expect((onChange.mock.calls[0][0] as WorkflowGraph).nodes.find((n) => n.id === ("gen" as NodeId))?.position).toEqual({ x: 460, y: 40 });
  });

  it("a click without movement selects the node and does not emit a change", () => {
    const { onChange } = mount(baseGraph());
    fire(doc.querySelector('[data-node-id="gen"] .ng-node-header') as HTMLElement, "pointerdown", { clientX: 100, clientY: 100, pointerId: 1 });
    fire(dom, "pointerup", { clientX: 100, clientY: 100, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
    expect(draggingNode().getAttribute("data-selected")).toBe("true");
  });

  it("cancels a pending pointer wire", () => {
    const { onChange } = mount(baseGraph());
    fire(socket("prompt", "text", "output"), "pointerdown", { pointerId: 1 });
    expect(doc.querySelector("path.ng-edge-pending")).not.toBeNull();
    fire(dom, "pointercancel", { pointerId: 1 });
    expect(doc.querySelector("path.ng-edge-pending")).toBeNull();
    fire(socket("gen", "prompt", "input"), "pointerup", { pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("drops an active drag when the graph turns read-only", () => {
    const graph = baseGraph();
    const { onChange } = mount(graph);
    startDrag();
    act(() => {
      root!.render(createElement(NodeGraph, { graph, definitions, readOnly: true, onChange, onAttachAsset: vi.fn(), onBranch: vi.fn() } as never));
    });
    expect(draggingNode().hasAttribute("data-dragging")).toBe(false);
    fire(dom, "pointerup", { clientX: 160, clientY: 140, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("NodeGraph non-drag controls", () => {
  const control = (label: string) => doc.querySelector(`button[aria-label="${label}"]`) as HTMLElement;
  const world = () => (doc.querySelector('[data-testid="ng-world"]') as HTMLElement).getAttribute("style") ?? "";

  it("moves the selected node with the toolbar buttons", () => {
    const { onChange } = mount(baseGraph());
    expect(control("Move node right").hasAttribute("disabled")).toBe(true);
    fire(doc.querySelector('[data-node-id="gen"] .ng-node-header') as HTMLElement, "pointerdown", { clientX: 0, clientY: 0, pointerId: 1 });
    fire(dom, "pointerup", { clientX: 0, clientY: 0, pointerId: 1 });
    expect(doc.querySelector(".ng-selected")?.textContent).toBe("NineRouterImage gen selected");
    fire(control("Move node right"), "click");
    expect((onChange.mock.calls[0][0] as WorkflowGraph).nodes.find((n) => n.id === ("gen" as NodeId))?.position).toEqual({ x: 432, y: 0 });
    fire(control("Move node down"), "click");
    expect((onChange.mock.calls[1][0] as WorkflowGraph).nodes.find((n) => n.id === ("gen" as NodeId))?.position).toEqual({ x: 400, y: 32 });
  });

  it("keeps node move controls disabled when read-only", () => {
    const { onChange } = mount(baseGraph(), { readOnly: true });
    fire(doc.querySelector('[data-node-id="gen"] .ng-node-header') as HTMLElement, "pointerdown", { clientX: 0, clientY: 0, pointerId: 1 });
    fire(dom, "pointerup", { clientX: 0, clientY: 0, pointerId: 1 });
    expect(control("Move node left").hasAttribute("disabled")).toBe(true);
    fire(control("Move node left"), "click");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("pans and zooms from buttons and keyboard without dragging", () => {
    mount(baseGraph());
    expect(world()).toContain("translate(0px, 0px) scale(1)");
    fire(control("Pan right"), "click");
    expect(world()).toContain("translate(-96px, 0px) scale(1)");
    fire(control("Pan down"), "click");
    expect(world()).toContain("translate(-96px, -96px)");
    fire(control("Zoom in"), "click");
    expect(world()).toContain("scale(1.25)");
    fire(control("Reset view"), "click");
    expect(world()).toContain("translate(0px, 0px) scale(1)");
    fire(doc.querySelector('[aria-label="Workflow node graph"]') as HTMLElement, "keydown", { key: "ArrowLeft" });
    expect(world()).toContain("translate(48px, 0px)");
  });

  it("lets read-only graphs still pan", () => {
    mount(baseGraph(), { readOnly: true });
    fire(control("Pan right"), "click");
    expect(world()).toContain("translate(-96px, 0px)");
  });
});

describe("NodeGraph board assets", () => {
  const assets = [{ assetId: "asset-1", name: "cat.png" }, { assetId: "asset-2", name: "chair.png" }];

  it("offers board images for ReferenceImage and writes the asset id", () => {
    const { onChange } = mount(baseGraph(), { assets });
    const select = doc.querySelector('select[aria-label="ReferenceImage ref Image"]') as HTMLSelectElement;
    expect(Array.from(select.querySelectorAll("option")).map((option) => option.textContent)).toEqual(["Choose a board image", "cat.png", "chair.png"]);
    const option = Array.from(select.querySelectorAll("option")).find((candidate) => candidate.getAttribute("value") === "asset-2") as unknown as { selected: boolean };
    act(() => {
      option.selected = true;
    });
    fire(select, "change");
    expect((onChange.mock.calls.at(-1)?.[0] as WorkflowGraph).nodes.find((n) => n.id === ("ref" as NodeId))?.widgetValues).toEqual({ assetId: "asset-2" });
  });

  it("keeps an unknown stored asset id selectable and labelled", () => {
    mount(makeGraph([node("ref", "ReferenceImage", 0, 0, { assetId: "gone" })]), { assets });
    expect(doc.querySelector('select[aria-label="ReferenceImage ref Image"]')?.textContent).toContain("gone (not on the board)");
  });

  it("enables Attach asset for a stored asset id even when read-only", () => {
    const { onAttachAsset } = mount(baseGraph(), { assets, readOnly: true });
    const attach = Array.from(doc.querySelectorAll("button")).find((b) => b.textContent === "Attach asset ref") as HTMLElement;
    expect(attach.hasAttribute("disabled")).toBe(false);
    fire(attach, "click");
    expect(onAttachAsset).toHaveBeenCalledWith("asset-1");
  });
});
