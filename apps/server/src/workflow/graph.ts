import { z } from 'zod';
import type {
  WorkflowGraph,
  WorkflowNode,
  WorkflowEdge,
  NodeId,
  GraphValidation,
  GraphValidationIssue,
  WorkflowSocketDefinition,
} from '@archiver/contracts';
import { nodeRegistry } from './registry.js';

const identifier = z.string().min(1).max(200);
const slotName = z.string().min(1).max(100);
const coordinate = z.number().min(-1e7).max(1e7);

export const graphInput = z.object({
  nodes: z.array(z.object({
    id: identifier,
    type: z.string().refine((type) => nodeRegistry.has(type), 'Loại node không hợp lệ.'),
    position: z.object({ x: coordinate, y: coordinate }),
    widgetValues: z.record(z.string().max(100), z.union([z.string().max(20000), z.number(), z.boolean(), z.null()])),
  })).max(500),
  edges: z.array(z.object({ id: identifier, source: identifier, sourceSlot: slotName, target: identifier, targetSlot: slotName })).max(2000),
}).superRefine((graph, ctx) => {
  const nodeIds = new Set<string>();
  for (const node of graph.nodes) {
    if (nodeIds.has(node.id)) ctx.addIssue({ code: 'custom', message: `Node trùng ID: ${node.id}` });
    nodeIds.add(node.id);
  }
  const edgeIds = new Set<string>();
  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) ctx.addIssue({ code: 'custom', message: `Edge trùng ID: ${edge.id}` });
    edgeIds.add(edge.id);
  }
});

export function validateWorkflow(graph: WorkflowGraph): GraphValidation {
  const issues: GraphValidationIssue[] = [];
  const nodeMap = new Map<NodeId, WorkflowNode>();

  for (const node of graph.nodes) {
    nodeMap.set(node.id, node);
    if (!nodeRegistry.has(node.type)) {
      issues.push({
        code: 'unknown_node_type',
        nodeId: node.id,
        type: node.type,
      });
    }
  }

  const incomingEdgesBySlot = new Map<string, WorkflowEdge[]>();

  for (const edge of graph.edges) {
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);

    if (!sourceNode) {
      issues.push({
        code: 'missing_node',
        edgeId: edge.id,
        nodeId: edge.source,
      });
    }

    if (!targetNode) {
      issues.push({
        code: 'missing_node',
        edgeId: edge.id,
        nodeId: edge.target,
      });
    }

    if (sourceNode && targetNode) {
      const sourceDef = nodeRegistry.get(sourceNode.type);
      const targetDef = nodeRegistry.get(targetNode.type);

      let sourceSocket: WorkflowSocketDefinition | undefined;
      let targetSocket: WorkflowSocketDefinition | undefined;

      if (sourceDef) {
        sourceSocket = sourceDef.outputs.find((s) => s.name === edge.sourceSlot);
        if (!sourceSocket) {
          issues.push({
            code: 'unknown_slot',
            edgeId: edge.id,
            slot: edge.sourceSlot,
          });
        }
      }

      if (targetDef) {
        targetSocket = targetDef.inputs.find((s) => s.name === edge.targetSlot);
        if (!targetSocket) {
          issues.push({
            code: 'unknown_slot',
            edgeId: edge.id,
            slot: edge.targetSlot,
          });
        }
      }

      if (sourceSocket && targetSocket && sourceSocket.dataType !== targetSocket.dataType) {
        issues.push({
          code: 'incompatible_socket',
          edgeId: edge.id,
          from: sourceSocket.dataType,
          to: targetSocket.dataType,
        });
      }
    }

    const slotKey = `${edge.target}:${edge.targetSlot}`;
    const existing = incomingEdgesBySlot.get(slotKey) ?? [];
    existing.push(edge);
    incomingEdgesBySlot.set(slotKey, existing);
  }

  for (const [slotKey, edges] of incomingEdgesBySlot.entries()) {
    if (edges.length > 1) {
      const colonIndex = slotKey.indexOf(':');
      const targetNodeId = slotKey.slice(0, colonIndex) as NodeId;
      const targetSlot = slotKey.slice(colonIndex + 1);
      issues.push({
        code: 'duplicate_input',
        nodeId: targetNodeId,
        slot: targetSlot,
      });
    }
  }

  for (const node of graph.nodes) {
    const def = nodeRegistry.get(node.type);
    if (!def) continue;

    for (const inputSocket of def.inputs) {
      if (inputSocket.required) {
        const slotKey = `${node.id}:${inputSocket.name}`;
        const edges = incomingEdgesBySlot.get(slotKey);
        if (!edges || edges.length === 0) {
          issues.push({
            code: 'missing_required_input',
            nodeId: node.id,
            slot: inputSocket.name,
          });
        }
      }
    }
  }

  const outputNodes = graph.nodes.filter((node) => {
    const def = nodeRegistry.get(node.type);
    return def?.isOutput === true;
  });

  if (outputNodes.length === 0) {
    issues.push({ code: 'no_reachable_output' });
  } else {
    const hasReachableOutput = outputNodes.some((outNode) =>
      graph.edges.some((edge) => edge.target === outNode.id && nodeMap.has(edge.source)),
    );
    if (!hasReachableOutput && graph.nodes.length > 1) {
      issues.push({ code: 'no_reachable_output' });
    }
  }

  const inDegree = new Map<NodeId, number>();
  const adj = new Map<NodeId, NodeId[]>();

  for (const node of graph.nodes) {
    inDegree.set(node.id, 0);
    adj.set(node.id, []);
  }

  for (const edge of graph.edges) {
    if (nodeMap.has(edge.source) && nodeMap.has(edge.target)) {
      adj.get(edge.source)!.push(edge.target);
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    }
  }

  const queue: NodeId[] = [];
  for (const [nodeId, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(nodeId);
    }
  }

  let visitedCount = 0;
  while (queue.length > 0) {
    const curr = queue.shift()!;
    visitedCount++;
    for (const next of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        queue.push(next);
      }
    }
  }

  if (visitedCount < graph.nodes.length) {
    const cycleNodes: NodeId[] = [];
    for (const [nodeId, deg] of inDegree.entries()) {
      if (deg > 0) {
        cycleNodes.push(nodeId);
      }
    }
    issues.push({ code: 'cycle', nodeIds: cycleNodes });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true };
}

export function topologicalOrder(graph: WorkflowGraph): NodeId[] {
  const nodeMap = new Map<NodeId, WorkflowNode>();
  const inDegree = new Map<NodeId, number>();
  const adj = new Map<NodeId, NodeId[]>();

  for (const node of graph.nodes) {
    nodeMap.set(node.id, node);
    inDegree.set(node.id, 0);
    adj.set(node.id, []);
  }

  for (const edge of graph.edges) {
    if (nodeMap.has(edge.source) && nodeMap.has(edge.target)) {
      adj.get(edge.source)!.push(edge.target);
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    }
  }

  const queue: NodeId[] = [];
  for (const [nodeId, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(nodeId);
    }
  }

  const order: NodeId[] = [];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    order.push(curr);
    for (const next of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        queue.push(next);
      }
    }
  }

  if (order.length < graph.nodes.length) {
    throw new Error('Workflow contains a cycle');
  }

  return order;
}

export function resolveExecutionInputs(
  graph: WorkflowGraph,
  nodeId: NodeId,
  values:
    | Record<string, Record<string, unknown>>
    | Map<string, Record<string, unknown>>,
): Record<string, unknown> {
  const node = graph.nodes.find((n) => n.id === nodeId);
  if (!node) {
    return {};
  }

  const resolved: Record<string, unknown> = { ...node.widgetValues };

  for (const edge of graph.edges) {
    if (edge.target === nodeId) {
      const sourceOutputs =
        values instanceof Map ? values.get(edge.source) : values[edge.source];
      if (sourceOutputs && Object.prototype.hasOwnProperty.call(sourceOutputs, edge.sourceSlot)) {
        resolved[edge.targetSlot] = sourceOutputs[edge.sourceSlot];
      }
    }
  }

  return resolved;
}
