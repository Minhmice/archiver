import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Crosshair, ZoomIn, ZoomOut } from "lucide-react";
import type {
  EdgeId,
  NodeId,
  SocketDataType,
  WidgetValue,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeDefinition,
  WorkflowSocketDefinition,
} from "@archiver/contracts";
import { cameraToWorld, worldToScreen, zoomAt } from "../canvas/camera";
import type { Camera, Point } from "../canvas/types";
import "./nodegraph.css";

export const NODE_WIDTH = 220;
export const HEADER_HEIGHT = 32;
export const ROW_HEIGHT = 28;
const KEY_STEP = 16;
const KEY_STEP_LARGE = 64;
const NODE_STEP = 32;
const PAN_STEP = 96;

export interface SocketRef {
  nodeId: NodeId;
  slot: string;
}

export interface GraphAsset {
  assetId: string;
  name: string;
}

export type ConnectResult = { ok: true; graph: WorkflowGraph } | { ok: false; error: string };

export interface NodeGraphProps {
  graph: WorkflowGraph;
  definitions: WorkflowNodeDefinition[];
  assets?: GraphAsset[];
  readOnly?: boolean;
  initialCamera?: Camera;
  onChange: (graph: WorkflowGraph) => void;
  onAttachAsset: (assetId: string) => void;
  onBranch: (nodeId: NodeId) => void;
}

interface WidgetField {
  key: string;
  label: string;
  kind: "text" | "textarea";
}

const KNOWN_WIDGETS: Partial<Record<string, WidgetField[]>> = {
  PromptText: [{ key: "text", label: "Text", kind: "textarea" }],
  ReferenceImage: [{ key: "assetId", label: "Asset ID", kind: "text" }],
  OptionValue: [{ key: "option", label: "Option", kind: "text" }],
  Branch: [{ key: "name", label: "Branch name", kind: "text" }],
};

function findSocket(
  graph: WorkflowGraph,
  defs: Map<string, WorkflowNodeDefinition>,
  ref: SocketRef,
  direction: "input" | "output",
): WorkflowSocketDefinition | undefined {
  const node = graph.nodes.find((candidate) => candidate.id === ref.nodeId);
  const def = node && defs.get(node.type);
  return (direction === "output" ? def?.outputs : def?.inputs)?.find((socket) => socket.name === ref.slot);
}

function reaches(edges: WorkflowEdge[], from: NodeId, to: NodeId): boolean {
  const seen = new Set<NodeId>();
  const stack = [from];
  while (stack.length > 0) {
    const current = stack.pop() as NodeId;
    if (current === to) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const edge of edges) if (edge.source === current) stack.push(edge.target);
  }
  return false;
}

export function connectSockets(
  graph: WorkflowGraph,
  defs: Map<string, WorkflowNodeDefinition>,
  source: SocketRef,
  target: SocketRef,
): ConnectResult {
  const out = findSocket(graph, defs, source, "output");
  const input = findSocket(graph, defs, target, "input");
  if (!out) return { ok: false, error: `Unknown output socket ${source.slot}.` };
  if (!input) return { ok: false, error: `Unknown input socket ${target.slot}.` };
  if (out.dataType !== input.dataType) {
    return { ok: false, error: `Cannot connect ${out.dataType} output to ${input.dataType} input.` };
  }
  if (source.nodeId === target.nodeId || reaches(graph.edges, target.nodeId, source.nodeId)) {
    return { ok: false, error: "Connection would create a cycle." };
  }
  const edge: WorkflowEdge = {
    id: `edge_${source.nodeId}_${source.slot}_${target.nodeId}_${target.slot}` as EdgeId,
    source: source.nodeId,
    sourceSlot: source.slot,
    target: target.nodeId,
    targetSlot: target.slot,
  };
  const edges = graph.edges.filter((existing) => !(existing.target === target.nodeId && existing.targetSlot === target.slot));
  return { ok: true, graph: { ...graph, edges: [...edges, edge] } };
}

export function moveNode(graph: WorkflowGraph, nodeId: NodeId, position: Point): WorkflowGraph {
  return { ...graph, nodes: graph.nodes.map((node) => (node.id === nodeId ? { ...node, position: { x: position.x, y: position.y } } : node)) };
}

export function disconnectInput(graph: WorkflowGraph, target: SocketRef): WorkflowGraph {
  return { ...graph, edges: graph.edges.filter((edge) => !(edge.target === target.nodeId && edge.targetSlot === target.slot)) };
}

export function setWidgetValue(graph: WorkflowGraph, nodeId: NodeId, key: string, value: WidgetValue): WorkflowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => (node.id === nodeId ? { ...node, widgetValues: { ...node.widgetValues, [key]: value } } : node)),
  };
}

function socketAnchor(node: WorkflowNode, def: WorkflowNodeDefinition, position: Point, direction: "input" | "output", slot: string): Point | null {
  const index = (direction === "output" ? def.outputs : def.inputs).findIndex((socket) => socket.name === slot);
  if (index < 0) return null;
  return {
    x: position.x + (direction === "output" ? NODE_WIDTH : 0),
    y: position.y + HEADER_HEIGHT + ROW_HEIGHT * (index + 0.5),
  };
}

function bezier(a: Point, b: Point): string {
  const dx = Math.max(40, Math.abs(b.x - a.x) / 2);
  return `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`;
}

interface Wire {
  from: SocketRef;
  dataType: SocketDataType;
  pointer: boolean;
  pointerId?: number;
}

type Interaction =
  | { kind: "pan"; pointerId: number; startX: number; startY: number; camera: Camera }
  | { kind: "node"; pointerId: number; id: NodeId; startX: number; startY: number; origin: Point };

const capture = (element: Element, pointerId: number) => {
  try {
    element.setPointerCapture?.(pointerId);
  } catch {
    return;
  }
};

export function NodeGraph({ graph, definitions, assets, readOnly = false, initialCamera, onChange, onAttachAsset, onBranch }: NodeGraphProps) {
  const defs = useMemo(() => new Map(definitions.map((def) => [def.type as string, def])), [definitions]);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useState<Camera>(initialCamera ?? { x: 0, y: 0, zoom: 1 });
  const [error, setError] = useState<string | null>(null);
  const [wire, setWireState] = useState<Wire | null>(null);
  const [pointer, setPointer] = useState<Point>({ x: 0, y: 0 });
  const [dragPosition, setDragPosition] = useState<{ id: NodeId; position: Point } | null>(null);
  const [selectedId, setSelectedId] = useState<NodeId | null>(null);
  const wireRef = useRef<Wire | null>(null);
  const interactionRef = useRef<Interaction | null>(null);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const graphRef = useRef(graph);
  graphRef.current = graph;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const setWire = useCallback((next: Wire | null) => {
    wireRef.current = next;
    setWireState(next);
  }, []);

  const cancelGesture = useCallback(() => {
    interactionRef.current = null;
    setDragPosition(null);
    if (wireRef.current?.pointer) setWire(null);
  }, [setWire]);

  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const rect = viewportRef.current?.getBoundingClientRect();
    return cameraToWorld({ x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) }, cameraRef.current);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      setCamera((current) => {
        const zoom = Math.min(4, Math.max(0.15, current.zoom * Math.exp(-event.deltaY * 0.0015)));
        return zoomAt(current, { x: event.clientX - rect.left, y: event.clientY - rect.top }, zoom / current.zoom);
      });
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    if (readOnly) cancelGesture();
  }, [readOnly, cancelGesture]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const active = wireRef.current;
      if (active?.pointer && active.pointerId === event.pointerId) setPointer(toWorld(event.clientX, event.clientY));
      const action = interactionRef.current;
      if (!action || action.pointerId !== event.pointerId) return;
      const zoom = cameraRef.current.zoom;
      if (action.kind === "pan") {
        setCamera({
          ...action.camera,
          x: action.camera.x - (event.clientX - action.startX) / zoom,
          y: action.camera.y - (event.clientY - action.startY) / zoom,
        });
      } else {
        setDragPosition({
          id: action.id,
          position: {
            x: Math.round(action.origin.x + (event.clientX - action.startX) / zoom),
            y: Math.round(action.origin.y + (event.clientY - action.startY) / zoom),
          },
        });
      }
    };
    const onUp = (event: PointerEvent) => {
      const action = interactionRef.current;
      if (action && action.pointerId === event.pointerId) {
        interactionRef.current = null;
        if (action.kind === "node") {
          const zoom = cameraRef.current.zoom;
          const position = {
            x: Math.round(action.origin.x + (event.clientX - action.startX) / zoom),
            y: Math.round(action.origin.y + (event.clientY - action.startY) / zoom),
          };
          setDragPosition(null);
          if (position.x !== action.origin.x || position.y !== action.origin.y) {
            onChangeRef.current(moveNode(graphRef.current, action.id, position));
          }
        }
      }
      const active = wireRef.current;
      if (active?.pointer && active.pointerId === event.pointerId) setWire(null);
    };
    const onAbort = (event: PointerEvent) => {
      const action = interactionRef.current;
      const active = wireRef.current;
      if ((action && action.pointerId === event.pointerId) || (active?.pointer && active.pointerId === event.pointerId)) cancelGesture();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onAbort);
    window.addEventListener("lostpointercapture", onAbort);
    window.addEventListener("blur", cancelGesture);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onAbort);
      window.removeEventListener("lostpointercapture", onAbort);
      window.removeEventListener("blur", cancelGesture);
    };
  }, [setWire, toWorld, cancelGesture]);

  const commit = (next: WorkflowGraph) => {
    setError(null);
    onChange(next);
  };

  const tryConnect = (target: SocketRef) => {
    const active = wireRef.current;
    setWire(null);
    if (!active || readOnly) return;
    const result = connectSockets(graph, defs, active.from, target);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    commit(result.graph);
  };

  const activateSocket = (ref: SocketRef, direction: "input" | "output", socket: WorkflowSocketDefinition) => {
    if (readOnly) return;
    const active = wireRef.current;
    if (direction === "output") {
      if (active && active.from.nodeId === ref.nodeId && active.from.slot === ref.slot) {
        setWire(null);
      } else {
        setError(null);
        setWire({ from: ref, dataType: socket.dataType, pointer: false });
      }
      return;
    }
    if (active) tryConnect(ref);
    else setError("Select an output socket first.");
  };

  const onSocketKeyDown = (event: ReactKeyboardEvent, ref: SocketRef, direction: "input" | "output", socket: WorkflowSocketDefinition) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      activateSocket(ref, direction, socket);
    } else if (event.key === "Escape") {
      setWire(null);
    } else if ((event.key === "Delete" || event.key === "Backspace") && direction === "input" && !readOnly) {
      event.preventDefault();
      commit(disconnectInput(graph, ref));
    }
  };

  const onNodeKeyDown = (event: ReactKeyboardEvent, node: WorkflowNode) => {
    if (event.target !== event.currentTarget || readOnly) return;
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    const delta: Record<string, Point> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const move = delta[event.key];
    if (!move) return;
    event.preventDefault();
    commit(moveNode(graph, node.id, { x: node.position.x + move.x, y: node.position.y + move.y }));
  };

  const panBy = (dx: number, dy: number) => {
    setCamera((current) => ({ ...current, x: current.x + dx / current.zoom, y: current.y + dy / current.zoom }));
  };

  const zoomBy = (factor: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    setCamera((current) => zoomAt(current, { x: (rect?.width ?? 0) / 2, y: (rect?.height ?? 0) / 2 }, factor));
  };

  const onViewportKeyDown = (event: ReactKeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    const step = event.shiftKey ? PAN_STEP * 2 : PAN_STEP / 2;
    const delta: Record<string, Point> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const move = delta[event.key];
    if (move) {
      event.preventDefault();
      panBy(move.x, move.y);
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomBy(1.25);
    } else if (event.key === "-") {
      event.preventDefault();
      zoomBy(0.8);
    }
  };

  const onViewportPointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0 || interactionRef.current) return;
    if ((event.target as Element).closest?.(".ng-node")) return;
    interactionRef.current = { kind: "pan", pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, camera: cameraRef.current };
    capture(event.currentTarget, event.pointerId);
    setWire(null);
  };

  const onHeaderPointerDown = (event: ReactPointerEvent, node: WorkflowNode) => {
    if (event.button !== 0) return;
    setSelectedId(node.id);
    if (readOnly || interactionRef.current) return;
    event.stopPropagation();
    interactionRef.current = { kind: "node", pointerId: event.pointerId, id: node.id, startX: event.clientX, startY: event.clientY, origin: node.position };
    capture(event.currentTarget, event.pointerId);
  };

  const positionOf = (node: WorkflowNode): Point => (dragPosition?.id === node.id ? dragPosition.position : node.position);
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const origin = worldToScreen({ x: 0, y: 0 }, camera);
  const selectedNode = selectedId ? nodeById.get(selectedId) : undefined;
  const movable = !readOnly && !!selectedNode;

  const moveSelected = (dx: number, dy: number) => {
    if (!movable || !selectedNode) return;
    commit(moveNode(graph, selectedNode.id, { x: selectedNode.position.x + dx, y: selectedNode.position.y + dy }));
  };

  const renderEdge = (edge: WorkflowEdge) => {
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    const sourceDef = source && defs.get(source.type);
    const targetDef = target && defs.get(target.type);
    if (!source || !target || !sourceDef || !targetDef) return null;
    const a = socketAnchor(source, sourceDef, positionOf(source), "output", edge.sourceSlot);
    const b = socketAnchor(target, targetDef, positionOf(target), "input", edge.targetSlot);
    const dataType = sourceDef.outputs.find((socket) => socket.name === edge.sourceSlot)?.dataType;
    if (!a || !b || !dataType) return null;
    return (
      <path
        key={edge.id}
        className="ng-edge"
        data-edge-id={edge.id}
        data-type={dataType}
        role="img"
        aria-label={`${source.type} ${edge.sourceSlot} to ${target.type} ${edge.targetSlot} (${dataType})`}
        d={bezier(a, b)}
      />
    );
  };

  const wireSource = wire ? nodeById.get(wire.from.nodeId) : undefined;
  const wireDef = wireSource && defs.get(wireSource.type);
  const wireStart = wireSource && wireDef ? socketAnchor(wireSource, wireDef, positionOf(wireSource), "output", wire!.from.slot) : null;

  const renderSocket = (node: WorkflowNode, socket: WorkflowSocketDefinition, direction: "input" | "output") => {
    const ref: SocketRef = { nodeId: node.id, slot: socket.name };
    const armed = wire?.from.nodeId === node.id && wire.from.slot === socket.name && direction === "output";
    const connected = direction === "input" && graph.edges.some((edge) => edge.target === node.id && edge.targetSlot === socket.name);
    return (
      <button
        key={`${direction}:${socket.name}`}
        type="button"
        className={`ng-socket ng-socket-${direction}`}
        data-type={socket.dataType}
        data-node={node.id}
        data-slot={socket.name}
        data-direction={direction}
        data-connected={connected || undefined}
        aria-label={`${node.type} ${node.id}: ${socket.name} ${direction} (${socket.dataType})${socket.required ? ", required" : ""}${connected ? ", connected" : ""}`}
        aria-pressed={direction === "output" ? armed : undefined}
        disabled={readOnly}
        onPointerDown={(event) => {
          event.stopPropagation();
          if (event.button !== 0 || readOnly || direction !== "output" || interactionRef.current || wireRef.current?.pointer) return;
          setError(null);
          setWire({ from: ref, dataType: socket.dataType, pointer: true, pointerId: event.pointerId });
          setPointer(toWorld(event.clientX, event.clientY));
        }}
        onPointerUp={(event) => {
          if (direction === "input" && wireRef.current?.pointer && wireRef.current.pointerId === event.pointerId) {
            event.stopPropagation();
            tryConnect(ref);
          }
        }}
        onClick={(event) => {
          if (event.detail > 0) activateSocket(ref, direction, socket);
        }}
        onKeyDown={(event) => onSocketKeyDown(event, ref, direction, socket)}
      >
        <span className="ng-socket-label">
          {socket.name}
          {socket.required ? <span aria-hidden="true">*</span> : null}
        </span>
      </button>
    );
  };

  const renderWidgets = (node: WorkflowNode) => {
    const fields = [...(KNOWN_WIDGETS[node.type] ?? [])];
    for (const key of Object.keys(node.widgetValues)) {
      if (!fields.some((field) => field.key === key)) fields.push({ key, label: key, kind: "text" });
    }
    const showAttach = node.type === "ReferenceImage";
    if (fields.length === 0 && node.type !== "Branch") return null;
    return (
      <div className="ng-widgets">
        {fields.map((field) => {
          const raw = node.widgetValues[field.key];
          const label = `${node.type} ${node.id} ${field.label}`;
          const value = raw === null || raw === undefined ? "" : String(raw);
          const change = (next: string) => {
            if (!readOnly) commit(setWidgetValue(graph, node.id, field.key, typeof raw === "number" && next !== "" && !Number.isNaN(Number(next)) ? Number(next) : next));
          };
          if (assets && node.type === "ReferenceImage" && field.key === "assetId") {
            return (
              <select
                key={field.key}
                className="ng-widget"
                aria-label={`${node.type} ${node.id} Image`}
                disabled={readOnly}
                value={value}
                onChange={(event) => change(event.target.value)}
              >
                <option value="">Choose a board image</option>
                {value && !assets.some((asset) => asset.assetId === value) ? <option value={value}>{value} (not on the board)</option> : null}
                {assets.map((asset) => (
                  <option key={asset.assetId} value={asset.assetId}>
                    {asset.name}
                  </option>
                ))}
              </select>
            );
          }
          const common = { className: "ng-widget", "aria-label": label, disabled: readOnly, value };
          return field.kind === "textarea" ? (
            <textarea key={field.key} rows={3} {...common} onChange={(event) => change(event.target.value)} />
          ) : (
            <input key={field.key} type="text" {...common} onChange={(event) => change(event.target.value)} />
          );
        })}
        {showAttach ? (
          <button
            type="button"
            className="ng-action"
            disabled={!String(node.widgetValues.assetId ?? "")}
            onClick={() => onAttachAsset(String(node.widgetValues.assetId))}
          >
            Attach asset {node.id}
          </button>
        ) : null}
        {node.type === "Branch" ? (
          <button type="button" className="ng-action" disabled={readOnly} onClick={() => onBranch(node.id)}>
            Create branch from {node.id}
          </button>
        ) : null}
      </div>
    );
  };

  const iconProps = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

  return (
    <div className="ng-root">
      <div className="ng-toolbar" role="toolbar" aria-label="Graph controls">
        <div className="ng-toolbar-group" role="group" aria-label="Pan view">
          <button type="button" className="icon-btn" aria-label="Pan left" onClick={() => panBy(-PAN_STEP, 0)}><ArrowLeft {...iconProps} /></button>
          <button type="button" className="icon-btn" aria-label="Pan up" onClick={() => panBy(0, -PAN_STEP)}><ArrowUp {...iconProps} /></button>
          <button type="button" className="icon-btn" aria-label="Pan down" onClick={() => panBy(0, PAN_STEP)}><ArrowDown {...iconProps} /></button>
          <button type="button" className="icon-btn" aria-label="Pan right" onClick={() => panBy(PAN_STEP, 0)}><ArrowRight {...iconProps} /></button>
        </div>
        <div className="ng-toolbar-group" role="group" aria-label="Zoom">
          <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => zoomBy(0.8)}><ZoomOut {...iconProps} /></button>
          <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => zoomBy(1.25)}><ZoomIn {...iconProps} /></button>
          <button type="button" className="icon-btn" aria-label="Reset view" onClick={() => setCamera(initialCamera ?? { x: 0, y: 0, zoom: 1 })}><Crosshair {...iconProps} /></button>
        </div>
        <div className="ng-toolbar-group" role="group" aria-label="Move selected node">
          <button type="button" className="icon-btn" aria-label="Move node left" disabled={!movable} onClick={() => moveSelected(-NODE_STEP, 0)}><ArrowLeft {...iconProps} /></button>
          <button type="button" className="icon-btn" aria-label="Move node up" disabled={!movable} onClick={() => moveSelected(0, -NODE_STEP)}><ArrowUp {...iconProps} /></button>
          <button type="button" className="icon-btn" aria-label="Move node down" disabled={!movable} onClick={() => moveSelected(0, NODE_STEP)}><ArrowDown {...iconProps} /></button>
          <button type="button" className="icon-btn" aria-label="Move node right" disabled={!movable} onClick={() => moveSelected(NODE_STEP, 0)}><ArrowRight {...iconProps} /></button>
        </div>
        <span className="ng-selected" role="status" aria-live="polite">
          {selectedNode ? `${selectedNode.type} ${selectedNode.id} selected` : "Select a node to move it."}
        </span>
      </div>
      {error ? (
        <div className="ng-error" role="alert">
          {error}
        </div>
      ) : null}
      <div
        ref={viewportRef}
        className="ng-viewport"
        data-readonly={readOnly || undefined}
        aria-label="Workflow node graph"
        role="application"
        tabIndex={0}
        onPointerDown={onViewportPointerDown}
        onKeyDown={onViewportKeyDown}
      >
        <div
          className="ng-world"
          data-testid="ng-world"
          style={{ transform: `translate(${origin.x}px, ${origin.y}px) scale(${camera.zoom})` }}
        >
          <svg className="ng-edges" width="1" height="1" aria-label="Workflow edges" role="group">
            {graph.edges.map(renderEdge)}
            {wire && wireStart ? <path className="ng-edge ng-edge-pending" data-type={wire.dataType} d={bezier(wireStart, wire.pointer ? pointer : wireStart)} /> : null}
          </svg>
          {graph.nodes.map((node) => {
            const def = defs.get(node.type);
            const position = positionOf(node);
            const rows = def ? Math.max(def.inputs.length, def.outputs.length) : 0;
            return (
              <div
                key={node.id}
                className="ng-node"
                role="group"
                tabIndex={0}
                data-node-id={node.id}
                data-type={node.type}
                data-dragging={dragPosition?.id === node.id || undefined}
                data-selected={selectedId === node.id || undefined}
                aria-label={`${node.type} node ${node.id}`}
                style={{ left: position.x, top: position.y, width: NODE_WIDTH }}
                onFocus={() => setSelectedId(node.id)}
                onKeyDown={(event) => onNodeKeyDown(event, node)}
              >
                <div className="ng-node-header" style={{ height: HEADER_HEIGHT }} onPointerDown={(event) => onHeaderPointerDown(event, node)}>
                  {node.type}
                </div>
                {def ? (
                  <div className="ng-rows">
                    {Array.from({ length: rows }, (_, index) => (
                      <div key={index} className="ng-row" style={{ height: ROW_HEIGHT }}>
                        <div className="ng-row-in">{def.inputs[index] ? renderSocket(node, def.inputs[index], "input") : null}</div>
                        <div className="ng-row-out">{def.outputs[index] ? renderSocket(node, def.outputs[index], "output") : null}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="ng-unknown" role="alert">
                    Unknown node type {node.type}
                  </div>
                )}
                {renderWidgets(node)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
