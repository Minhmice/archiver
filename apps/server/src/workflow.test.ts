import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  WorkflowGraph,
  WorkflowNode,
  WorkflowEdge,
  NodeId,
  EdgeId,
  WorkflowId,
  ProjectId,
  BranchId,
  NodeType,
  GraphValidationIssue,
} from '@archiver/contracts';
import {
  validateWorkflow,
  topologicalOrder,
  resolveExecutionInputs,
} from './workflow/graph.js';
import { nodeRegistry } from './workflow/registry.js';

function makeId<T extends string>(val: string): T {
  return val as T;
}

function makeGraph(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[] = [],
): WorkflowGraph {
  return {
    projectId: makeId<ProjectId>('proj-1'),
    workflowId: makeId<WorkflowId>('wf-1'),
    revision: 1,
    branchId: makeId<BranchId>('branch-main'),
    nodes,
    edges,
  };
}

test('nodeRegistry registers exactly the 9 approved cloud-only node types', () => {
  const expectedTypes: NodeType[] = [
    'PromptText',
    'ReferenceImage',
    'OptionValue',
    'PromptCompose',
    'NineRouterImage',
    'ImageReview',
    'Branch',
    'Preview',
    'SaveToMoodboard',
  ];

  for (const type of expectedTypes) {
    const def = nodeRegistry.get(type);
    assert.ok(def, `Node type ${type} should be registered`);
    assert.equal(def.type, type);
    assert.ok(Array.isArray(def.inputs), `Inputs should be an array for ${type}`);
    assert.ok(Array.isArray(def.outputs), `Outputs should be an array for ${type}`);
  }

  // Reject ComfyUI specific nodes
  assert.equal(nodeRegistry.get('MODEL'), undefined);
  assert.equal(nodeRegistry.get('CLIP'), undefined);
  assert.equal(nodeRegistry.get('LATENT'), undefined);
  assert.equal(nodeRegistry.get('KSampler'), undefined);
  assert.equal(nodeRegistry.get('CheckpointLoader'), undefined);

  // Output and review capabilities
  assert.equal(nodeRegistry.get('Preview')?.isOutput, true);
  assert.equal(nodeRegistry.get('SaveToMoodboard')?.isOutput, true);
  assert.equal(nodeRegistry.get('PromptText')?.isOutput, undefined);
  assert.equal(nodeRegistry.get('ImageReview')?.isReview, true);
});

test('validateWorkflow accepts a valid minimal generation graph', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('n1'),
      type: 'PromptText',
      position: { x: 0, y: 0 },
      widgetValues: { text: 'high quality architecture render' },
    },
    {
      id: makeId<NodeId>('n2'),
      type: 'NineRouterImage',
      position: { x: 200, y: 0 },
      widgetValues: {},
    },
    {
      id: makeId<NodeId>('n3'),
      type: 'Preview',
      position: { x: 400, y: 0 },
      widgetValues: {},
    },
  ];

  const edges: WorkflowEdge[] = [
    {
      id: makeId<EdgeId>('e1'),
      source: makeId<NodeId>('n1'),
      sourceSlot: 'text',
      target: makeId<NodeId>('n2'),
      targetSlot: 'prompt',
    },
    {
      id: makeId<EdgeId>('e2'),
      source: makeId<NodeId>('n2'),
      sourceSlot: 'image',
      target: makeId<NodeId>('n3'),
      targetSlot: 'image',
    },
  ];

  const result = validateWorkflow(makeGraph(nodes, edges));
  assert.deepEqual(result, { ok: true });
});

test('validateWorkflow rejects unknown node types', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('n1'),
      type: 'UnknownSampler' as unknown as NodeType,
      position: { x: 0, y: 0 },
      widgetValues: {},
    },
  ];

  const result = validateWorkflow(makeGraph(nodes));
  assert.equal(result.ok, false);
  if (!result.ok) {
    const issue = result.issues.find(
      (i): i is Extract<GraphValidationIssue, { code: 'unknown_node_type' }> =>
        i.code === 'unknown_node_type',
    );
    assert.ok(issue);
    assert.equal(issue.nodeId, 'n1');
    assert.equal(issue.type, 'UnknownSampler');
  }
});

test('validateWorkflow rejects edges with missing source or target nodes', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('n1'),
      type: 'PromptText',
      position: { x: 0, y: 0 },
      widgetValues: { text: 'render' },
    },
  ];

  const edges: WorkflowEdge[] = [
    {
      id: makeId<EdgeId>('e1'),
      source: makeId<NodeId>('missing-source'),
      sourceSlot: 'text',
      target: makeId<NodeId>('n1'),
      targetSlot: 'prompt',
    },
    {
      id: makeId<EdgeId>('e2'),
      source: makeId<NodeId>('n1'),
      sourceSlot: 'text',
      target: makeId<NodeId>('missing-target'),
      targetSlot: 'prompt',
    },
  ];

  const result = validateWorkflow(makeGraph(nodes, edges));
  assert.equal(result.ok, false);
  if (!result.ok) {
    const missingNodes = result.issues.filter(
      (i): i is Extract<GraphValidationIssue, { code: 'missing_node' }> =>
        i.code === 'missing_node',
    );
    assert.equal(missingNodes.length, 2);
    assert.ok(missingNodes.some((i) => i.nodeId === 'missing-source'));
    assert.ok(missingNodes.some((i) => i.nodeId === 'missing-target'));
  }
});

test('validateWorkflow rejects unknown socket slots', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('n1'),
      type: 'PromptText',
      position: { x: 0, y: 0 },
      widgetValues: {},
    },
    {
      id: makeId<NodeId>('n2'),
      type: 'NineRouterImage',
      position: { x: 200, y: 0 },
      widgetValues: {},
    },
  ];

  const edges: WorkflowEdge[] = [
    {
      id: makeId<EdgeId>('e1'),
      source: makeId<NodeId>('n1'),
      sourceSlot: 'nonexistent_source_slot',
      target: makeId<NodeId>('n2'),
      targetSlot: 'prompt',
    },
    {
      id: makeId<EdgeId>('e2'),
      source: makeId<NodeId>('n1'),
      sourceSlot: 'text',
      target: makeId<NodeId>('n2'),
      targetSlot: 'nonexistent_target_slot',
    },
  ];

  const result = validateWorkflow(makeGraph(nodes, edges));
  assert.equal(result.ok, false);
  if (!result.ok) {
    const unknownSlots = result.issues.filter(
      (i): i is Extract<GraphValidationIssue, { code: 'unknown_slot' }> =>
        i.code === 'unknown_slot',
    );
    assert.equal(unknownSlots.length, 2);
    assert.ok(unknownSlots.some((i) => i.slot === 'nonexistent_source_slot'));
    assert.ok(unknownSlots.some((i) => i.slot === 'nonexistent_target_slot'));
  }
});

test('validateWorkflow rejects incompatible socket types', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('n1'),
      type: 'ReferenceImage',
      position: { x: 0, y: 0 },
      widgetValues: {},
    },
    {
      id: makeId<NodeId>('n2'),
      type: 'NineRouterImage',
      position: { x: 200, y: 0 },
      widgetValues: {},
    },
  ];

  const edges: WorkflowEdge[] = [
    {
      id: makeId<EdgeId>('e1'),
      source: makeId<NodeId>('n1'),
      sourceSlot: 'image',
      target: makeId<NodeId>('n2'),
      targetSlot: 'prompt',
    },
  ];

  const result = validateWorkflow(makeGraph(nodes, edges));
  assert.equal(result.ok, false);
  if (!result.ok) {
    const issue = result.issues.find(
      (i): i is Extract<GraphValidationIssue, { code: 'incompatible_socket' }> =>
        i.code === 'incompatible_socket',
    );
    assert.ok(issue);
    assert.equal(issue.from, 'image');
    assert.equal(issue.to, 'text');
  }
});

test('validateWorkflow rejects duplicate edges into a single-input socket', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('n1'),
      type: 'PromptText',
      position: { x: 0, y: 0 },
      widgetValues: {},
    },
    {
      id: makeId<NodeId>('n2'),
      type: 'PromptText',
      position: { x: 0, y: 100 },
      widgetValues: {},
    },
    {
      id: makeId<NodeId>('n3'),
      type: 'NineRouterImage',
      position: { x: 200, y: 0 },
      widgetValues: {},
    },
  ];

  const edges: WorkflowEdge[] = [
    {
      id: makeId<EdgeId>('e1'),
      source: makeId<NodeId>('n1'),
      sourceSlot: 'text',
      target: makeId<NodeId>('n3'),
      targetSlot: 'prompt',
    },
    {
      id: makeId<EdgeId>('e2'),
      source: makeId<NodeId>('n2'),
      sourceSlot: 'text',
      target: makeId<NodeId>('n3'),
      targetSlot: 'prompt',
    },
  ];

  const result = validateWorkflow(makeGraph(nodes, edges));
  assert.equal(result.ok, false);
  if (!result.ok) {
    const issue = result.issues.find(
      (i): i is Extract<GraphValidationIssue, { code: 'duplicate_input' }> =>
        i.code === 'duplicate_input',
    );
    assert.ok(issue);
    assert.equal(issue.nodeId, 'n3');
    assert.equal(issue.slot, 'prompt');
  }
});

test('validateWorkflow rejects missing required inputs', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('n1'),
      type: 'NineRouterImage',
      position: { x: 200, y: 0 },
      widgetValues: {},
    },
    {
      id: makeId<NodeId>('n2'),
      type: 'Preview',
      position: { x: 400, y: 0 },
      widgetValues: {},
    },
  ];

  const edges: WorkflowEdge[] = [
    {
      id: makeId<EdgeId>('e1'),
      source: makeId<NodeId>('n1'),
      sourceSlot: 'image',
      target: makeId<NodeId>('n2'),
      targetSlot: 'image',
    },
  ];

  const result = validateWorkflow(makeGraph(nodes, edges));
  assert.equal(result.ok, false);
  if (!result.ok) {
    const issue = result.issues.find(
      (i): i is Extract<GraphValidationIssue, { code: 'missing_required_input' }> =>
        i.code === 'missing_required_input',
    );
    assert.ok(issue);
    assert.equal(issue.nodeId, 'n1');
    assert.equal(issue.slot, 'prompt');
  }
});

test('validateWorkflow rejects cycles in the graph', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('n1'),
      type: 'PromptCompose',
      position: { x: 0, y: 0 },
      widgetValues: {},
    },
    {
      id: makeId<NodeId>('n2'),
      type: 'PromptCompose',
      position: { x: 200, y: 0 },
      widgetValues: {},
    },
  ];

  const edges: WorkflowEdge[] = [
    {
      id: makeId<EdgeId>('e1'),
      source: makeId<NodeId>('n1'),
      sourceSlot: 'text',
      target: makeId<NodeId>('n2'),
      targetSlot: 'text',
    },
    {
      id: makeId<EdgeId>('e2'),
      source: makeId<NodeId>('n2'),
      sourceSlot: 'text',
      target: makeId<NodeId>('n1'),
      targetSlot: 'text',
    },
  ];

  const result = validateWorkflow(makeGraph(nodes, edges));
  assert.equal(result.ok, false);
  if (!result.ok) {
    const issue = result.issues.find(
      (i): i is Extract<GraphValidationIssue, { code: 'cycle' }> =>
        i.code === 'cycle',
    );
    assert.ok(issue);
    assert.ok(Array.isArray(issue.nodeIds));
    assert.ok(issue.nodeIds.includes(makeId<NodeId>('n1')));
    assert.ok(issue.nodeIds.includes(makeId<NodeId>('n2')));
  }
});

test('validateWorkflow rejects graphs with no reachable output', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('n1'),
      type: 'PromptText',
      position: { x: 0, y: 0 },
      widgetValues: {},
    },
    {
      id: makeId<NodeId>('n2'),
      type: 'NineRouterImage',
      position: { x: 200, y: 0 },
      widgetValues: {},
    },
  ];

  const edges: WorkflowEdge[] = [
    {
      id: makeId<EdgeId>('e1'),
      source: makeId<NodeId>('n1'),
      sourceSlot: 'text',
      target: makeId<NodeId>('n2'),
      targetSlot: 'prompt',
    },
  ];

  const result = validateWorkflow(makeGraph(nodes, edges));
  assert.equal(result.ok, false);
  if (!result.ok) {
    const issue = result.issues.find((i) => i.code === 'no_reachable_output');
    assert.ok(issue);
  }
});

test('topologicalOrder returns nodes in dependency order', () => {
  const nodes: WorkflowNode[] = [
    { id: makeId<NodeId>('out'), type: 'Preview', position: { x: 400, y: 0 }, widgetValues: {} },
    { id: makeId<NodeId>('img'), type: 'NineRouterImage', position: { x: 200, y: 0 }, widgetValues: {} },
    { id: makeId<NodeId>('src'), type: 'PromptText', position: { x: 0, y: 0 }, widgetValues: {} },
  ];

  const edges: WorkflowEdge[] = [
    { id: makeId<EdgeId>('e1'), source: makeId<NodeId>('src'), sourceSlot: 'text', target: makeId<NodeId>('img'), targetSlot: 'prompt' },
    { id: makeId<EdgeId>('e2'), source: makeId<NodeId>('img'), sourceSlot: 'image', target: makeId<NodeId>('out'), targetSlot: 'image' },
  ];

  const order = topologicalOrder(makeGraph(nodes, edges));
  assert.deepEqual(order, ['src', 'img', 'out']);
});

test('topologicalOrder throws on cycle', () => {
  const nodes: WorkflowNode[] = [
    { id: makeId<NodeId>('n1'), type: 'PromptCompose', position: { x: 0, y: 0 }, widgetValues: {} },
    { id: makeId<NodeId>('n2'), type: 'PromptCompose', position: { x: 200, y: 0 }, widgetValues: {} },
  ];

  const edges: WorkflowEdge[] = [
    { id: makeId<EdgeId>('e1'), source: makeId<NodeId>('n1'), sourceSlot: 'text', target: makeId<NodeId>('n2'), targetSlot: 'text' },
    { id: makeId<EdgeId>('e2'), source: makeId<NodeId>('n2'), sourceSlot: 'text', target: makeId<NodeId>('n1'), targetSlot: 'text' },
  ];

  assert.throws(() => topologicalOrder(makeGraph(nodes, edges)), /cycle/i);
});

test('resolveExecutionInputs resolves widget values and upstream socket values', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('compose'),
      type: 'PromptCompose',
      position: { x: 200, y: 0 },
      widgetValues: { separator: ', ' },
    },
  ];

  const edges: WorkflowEdge[] = [
    {
      id: makeId<EdgeId>('e1'),
      source: makeId<NodeId>('prompt1'),
      sourceSlot: 'text',
      target: makeId<NodeId>('compose'),
      targetSlot: 'text',
    },
  ];

  const graph = makeGraph(nodes, edges);

  const previousOutputs = {
    prompt1: { text: 'modern minimalist kitchen' },
  };

  const inputs = resolveExecutionInputs(graph, makeId<NodeId>('compose'), previousOutputs);
  assert.deepEqual(inputs, {
    separator: ', ',
    text: 'modern minimalist kitchen',
  });
});

test('resolveExecutionInputs works with Map-based previous outputs', () => {
  const nodes: WorkflowNode[] = [
    {
      id: makeId<NodeId>('target'),
      type: 'Preview',
      position: { x: 200, y: 0 },
      widgetValues: {},
    },
  ];

  const edges: WorkflowEdge[] = [
    {
      id: makeId<EdgeId>('e1'),
      source: makeId<NodeId>('source'),
      sourceSlot: 'image',
      target: makeId<NodeId>('target'),
      targetSlot: 'image',
    },
  ];

  const graph = makeGraph(nodes, edges);
  const previousOutputs = new Map<string, Record<string, unknown>>([
    ['source', { image: { url: 'data:image/png;base64,...' } }],
  ]);

  const inputs = resolveExecutionInputs(graph, makeId<NodeId>('target'), previousOutputs);
  assert.deepEqual(inputs, {
    image: { url: 'data:image/png;base64,...' },
  });
});

test('branch snapshot independence: altering a copy does not mutate original graph', () => {
  const originalGraph = makeGraph(
    [
      { id: makeId<NodeId>('n1'), type: 'PromptText', position: { x: 0, y: 0 }, widgetValues: { text: 'v1' } },
    ],
    [],
  );

  const branchGraph: WorkflowGraph = {
    ...originalGraph,
    branchId: makeId<BranchId>('branch-2'),
    revision: 2,
    nodes: originalGraph.nodes.map((n) => ({ ...n, widgetValues: { ...n.widgetValues } })),
    edges: [...originalGraph.edges],
  };

  branchGraph.nodes[0].widgetValues.text = 'v2 mutated';
  assert.equal(originalGraph.nodes[0].widgetValues.text, 'v1');
});
