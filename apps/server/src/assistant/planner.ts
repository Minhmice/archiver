import { z } from 'zod';
import type {
  AssetId,
  AssistantPlan,
  BranchId,
  ChatModelId,
  ImageModelId,
  OptionCard,
  PlanApproval,
  PlanReference,
  PlanVariantRequest,
  ProjectId,
  RunMode,
  TaskId,
} from '@archiver/contracts';
import type { ChatRequest, ChatResult } from '../ai/ninerouter.js';

export const optionChoiceSchema = z.object({
  id: z.string(),
  label: z.string(),
  freeText: z.boolean().optional(),
});

export const optionCardSchema = z.object({
  id: z.string(),
  question: z.string(),
  choices: z.array(optionChoiceSchema),
  multiple: z.boolean().optional(),
});

export const planReferenceSchema = z.object({
  assetId: z.string(),
  role: z.string(),
});

export const planBranchSchema = z.object({
  branchId: z.string(),
  summary: z.string(),
});

export const planVariantSchema = z.object({
  label: z.string(),
  count: z.number().int().positive(),
});

export const assistantPlanPayloadSchema = z.object({
  goal: z.string(),
  intendedUse: z.string().default('Visual concept'),
  mustKeep: z.array(z.string()).default([]),
  flexible: z.array(z.string()).default([]),
  references: z.array(planReferenceSchema).default([]),
  branches: z.array(planBranchSchema).default([]),
  variants: z.array(planVariantSchema).default([{ label: 'Default', count: 1 }]),
  evaluationCriteria: z.array(z.string()).default([]),
  warnings: z.array(z.string()).default([]),
  chatModel: z.literal('ag/gemini-3.8-flash-high').default('ag/gemini-3.8-flash-high'),
  imageModel: z.literal('ag/gemini-3.1-flash-image').default('ag/gemini-3.1-flash-image'),
  runMode: z.literal('automatic').default('automatic'),
});

export interface ChatAdapter {
  chat(request: ChatRequest): Promise<ChatResult>;
}

export interface CreatePlanInput {
  taskId: TaskId;
  brief: string;
  attachedAssets?: Array<{ assetId: AssetId; role?: string }>;
  projectContext?: {
    projectId: ProjectId;
    projectName: string;
    projectBrief?: string;
    allowedAssetIds?: AssetId[];
  };
  previousPlan?: AssistantPlan;
  answers?: Record<string, string[]>;
  adapter?: ChatAdapter;
}

export interface CreatePlanResult {
  plan: AssistantPlan;
  optionCards: OptionCard[];
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((val, idx) => val === sortedB[idx]);
}

function referencesEqual(a: PlanReference[], b: PlanReference[]): boolean {
  if (a.length !== b.length) return false;
  const keyA = a.map((r) => `${r.assetId}:${r.role}`).sort();
  const keyB = b.map((r) => `${r.assetId}:${r.role}`).sort();
  return keyA.every((val, idx) => val === keyB[idx]);
}

export function isMaterialPlanChange(
  oldPlan: AssistantPlan,
  candidate: Partial<AssistantPlan>,
): boolean {
  if (candidate.goal !== undefined && candidate.goal !== oldPlan.goal) {
    return true;
  }
  if (candidate.mustKeep !== undefined && !arraysEqual(candidate.mustKeep, oldPlan.mustKeep)) {
    return true;
  }
  if (candidate.references !== undefined && !referencesEqual(candidate.references, oldPlan.references)) {
    return true;
  }
  if (candidate.chatModel !== undefined && candidate.chatModel !== oldPlan.chatModel) {
    return true;
  }
  if (candidate.imageModel !== undefined && candidate.imageModel !== oldPlan.imageModel) {
    return true;
  }
  if (candidate.runMode !== undefined && candidate.runMode !== oldPlan.runMode) {
    return true;
  }
  return false;
}

export function approvePlan(plan: AssistantPlan, approvedBy: string): PlanApproval {
  return {
    taskId: plan.taskId,
    planRevision: plan.revision,
    approvedBy,
    approvedAt: new Date().toISOString(),
  };
}

export function isPlanApproved(plan: AssistantPlan, approval?: PlanApproval | null): boolean {
  if (!approval) return false;
  return approval.taskId === plan.taskId && approval.planRevision === plan.revision;
}

function extractJson(content: string): string {
  const trimmed = content.trim();
  const codeBlockMatch = /```(?:json)?\s*([\s\S]*?)\s*```/.exec(trimmed);
  if (codeBlockMatch?.[1]) {
    return codeBlockMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export async function createPlan(input: CreatePlanInput): Promise<CreatePlanResult> {
  const { taskId, brief, attachedAssets = [], previousPlan, adapter } = input;

  let parsedPlanPayload = {
    goal: brief,
    intendedUse: 'Visual exploration',
    mustKeep: [] as string[],
    flexible: [] as string[],
    references: attachedAssets.map((a) => ({
      assetId: a.assetId,
      role: a.role ?? 'reference',
    })),
    branches: [{ branchId: 'b_1' as BranchId, summary: 'Main exploration' }],
    variants: [{ label: 'Variant 1', count: 1 }],
    evaluationCriteria: ['Matches brief description', 'High visual fidelity'],
    warnings: [] as string[],
    chatModel: 'ag/gemini-3.8-flash-high' as ChatModelId,
    imageModel: 'ag/gemini-3.1-flash-image' as ImageModelId,
    runMode: 'automatic' as RunMode,
  };

  let generatedOptionCards: OptionCard[] = [];

  if (adapter) {
    const prompt = `You are an AI Studio planning assistant. Given this brief: "${brief}" and attached assets, produce a JSON object with:
1. "optionCards": array of contextual question cards generated from the brief (never a fixed menu; each must include a freeText option "Tự mô tả").
2. "plan": structured plan with goal, intendedUse, mustKeep, flexible, references, branches, variants, evaluationCriteria, warnings.`;

    const chatRes = await adapter.chat({
      messages: [{ role: 'user', content: prompt }],
    });

    if (chatRes.content) {
      try {
        const rawJson = extractJson(chatRes.content);
        const parsed = JSON.parse(rawJson) as {
          plan?: unknown;
          optionCards?: unknown;
        };

        if (parsed.plan) {
          const validated = assistantPlanPayloadSchema.parse(parsed.plan);
          parsedPlanPayload = {
            ...validated,
            references: validated.references.map((r) => ({
              assetId: r.assetId as AssetId,
              role: r.role,
            })),
            branches: validated.branches.map((b) => ({
              branchId: b.branchId as BranchId,
              summary: b.summary,
            })),
          };
        }

        if (Array.isArray(parsed.optionCards)) {
          generatedOptionCards = z.array(optionCardSchema).parse(parsed.optionCards);
        }
      } catch (err) {
        // Fallback to default if parsing failed
        parsedPlanPayload.warnings.push(`Model plan parsing fallback: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } else {
    // Contextual options synthesized from brief keywords
    const subject = brief.split(' ').slice(0, 4).join(' ');
    generatedOptionCards = [
      {
        id: 'style_direction',
        question: `Bạn muốn phong cách cho "${subject}" như thế nào?`,
        choices: [
          { id: 'classic', label: 'Cổ điển' },
          { id: 'modern', label: 'Hiện đại' },
          { id: 'vibrant', label: 'Rực rỡ' },
          { id: 'custom', label: 'Tự mô tả', freeText: true },
        ],
      },
    ];
  }

  // Calculate revision: if previousPlan exists, check material change
  let revision = 1;
  if (previousPlan) {
    const isMaterial = isMaterialPlanChange(previousPlan, parsedPlanPayload);
    revision = isMaterial ? previousPlan.revision + 1 : previousPlan.revision;
  }

  const plan: AssistantPlan = {
    taskId,
    revision,
    goal: parsedPlanPayload.goal,
    intendedUse: parsedPlanPayload.intendedUse,
    mustKeep: parsedPlanPayload.mustKeep,
    flexible: parsedPlanPayload.flexible,
    references: parsedPlanPayload.references as PlanReference[],
    branches: parsedPlanPayload.branches as Array<{ branchId: BranchId; summary: string }>,
    variants: parsedPlanPayload.variants as PlanVariantRequest[],
    evaluationCriteria: parsedPlanPayload.evaluationCriteria,
    chatModel: parsedPlanPayload.chatModel,
    imageModel: parsedPlanPayload.imageModel,
    runMode: parsedPlanPayload.runMode,
    warnings: parsedPlanPayload.warnings,
    createdAt: new Date().toISOString(),
  };

  // Crucial: do not approve or enqueue from the planning response itself
  return {
    plan,
    optionCards: generatedOptionCards,
  };
}
