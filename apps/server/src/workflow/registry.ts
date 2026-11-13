import type { NodeType, WorkflowNodeDefinition } from '@archiver/contracts';

export const NODE_DEFINITIONS: Record<NodeType, WorkflowNodeDefinition> = {
  PromptText: {
    type: 'PromptText',
    inputs: [],
    outputs: [{ name: 'text', dataType: 'text' }],
  },
  ReferenceImage: {
    type: 'ReferenceImage',
    inputs: [],
    outputs: [{ name: 'image', dataType: 'image' }],
  },
  OptionValue: {
    type: 'OptionValue',
    inputs: [],
    outputs: [
      { name: 'option', dataType: 'option' },
      { name: 'text', dataType: 'text' },
    ],
  },
  PromptCompose: {
    type: 'PromptCompose',
    inputs: [
      { name: 'text', dataType: 'text', required: true },
      { name: 'option', dataType: 'option', required: false },
    ],
    outputs: [
      { name: 'prompt', dataType: 'text' },
      { name: 'text', dataType: 'text' },
    ],
  },
  NineRouterImage: {
    type: 'NineRouterImage',
    inputs: [
      { name: 'prompt', dataType: 'text', required: true },
      { name: 'reference', dataType: 'image', required: false },
    ],
    outputs: [{ name: 'image', dataType: 'image' }],
  },
  ImageReview: {
    type: 'ImageReview',
    inputs: [
      { name: 'image', dataType: 'image', required: true },
      { name: 'prompt', dataType: 'text', required: false },
    ],
    outputs: [{ name: 'review', dataType: 'review' }],
    isReview: true,
  },
  Branch: {
    type: 'Branch',
    inputs: [
      { name: 'image', dataType: 'image', required: false },
      { name: 'prompt', dataType: 'text', required: false },
      { name: 'review', dataType: 'review', required: false },
    ],
    outputs: [
      { name: 'branch', dataType: 'branch' },
      { name: 'image', dataType: 'image' },
      { name: 'prompt', dataType: 'text' },
    ],
  },
  Preview: {
    type: 'Preview',
    inputs: [{ name: 'image', dataType: 'image', required: true }],
    outputs: [],
    isOutput: true,
  },
  SaveToMoodboard: {
    type: 'SaveToMoodboard',
    inputs: [{ name: 'image', dataType: 'image', required: true }],
    outputs: [],
    isOutput: true,
  },
};

export const nodeRegistry = {
  get(type: string): WorkflowNodeDefinition | undefined {
    if (Object.prototype.hasOwnProperty.call(NODE_DEFINITIONS, type)) {
      return NODE_DEFINITIONS[type as NodeType];
    }
    return undefined;
  },
  has(type: string): boolean {
    return Object.prototype.hasOwnProperty.call(NODE_DEFINITIONS, type);
  },
  getAll(): WorkflowNodeDefinition[] {
    return Object.values(NODE_DEFINITIONS);
  },
};
