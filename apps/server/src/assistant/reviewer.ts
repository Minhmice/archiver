import { z } from 'zod';
import type {
  AssetId,
  AssistantPlan,
  ChatModelId,
  ImageReviewResult,
  PreviewId,
  ReviewFinding,
} from '@archiver/contracts';
import type { ChatRequest, ChatResult } from '../ai/ninerouter.js';
import { AssetAuthorizationError } from '../ai/image-input.js';

export const reviewFindingSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('observation'),
    text: z.string(),
    evidenceAssetIds: z.array(z.string()).default([]),
  }),
  z.object({
    kind: z.literal('inference'),
    text: z.string(),
    evidenceAssetIds: z.array(z.string()).default([]),
  }),
  z.object({
    kind: z.literal('recommendation'),
    text: z.string(),
    evidenceAssetIds: z.array(z.string()).default([]),
    proposesNextBranch: z.boolean().optional(),
  }),
]);

export const reviewFindingsSchema = z.array(reviewFindingSchema);

export interface ChatAdapter {
  chat(request: ChatRequest): Promise<ChatResult>;
}

export interface ReviewPreviewInput {
  preview: {
    id: PreviewId;
    assetId?: AssetId;
    imageUrl?: string;
    mediaHash?: string;
  };
  plan: AssistantPlan;
  taskAttachedAssetIds: AssetId[];
  taskOutputAssetIds: AssetId[];
  comparisonAssetIds?: AssetId[];
  adapter?: ChatAdapter;
  signal?: AbortSignal;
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

export async function reviewPreview(input: ReviewPreviewInput): Promise<ImageReviewResult> {
  const {
    preview,
    plan,
    taskAttachedAssetIds,
    taskOutputAssetIds,
    comparisonAssetIds = [],
    adapter,
  } = input;

  // Enforce allowed image inputs: only task-attached or same-task outputs
  const allowedSet = new Set<string>([...taskAttachedAssetIds, ...taskOutputAssetIds]);
  for (const compId of comparisonAssetIds) {
    if (!allowedSet.has(compId)) {
      throw new AssetAuthorizationError(
        plan.taskId,
        compId,
        `Comparison asset ${compId} is neither attached to this task nor a same-task output.`,
      );
    }
  }

  let findings: ReviewFinding[] = [];
  let returnedModel: string | null = null;

  if (adapter) {
    const prompt = `Review the generated preview image '${preview.id}' against the approved plan (revision ${plan.revision}):
- Goal: ${plan.goal}
- Must keep: ${plan.mustKeep.join(', ')}
- Flexible: ${plan.flexible.join(', ')}
- Evaluation criteria: ${plan.evaluationCriteria.join(', ')}

Return JSON with "findings": an array of items where each item has:
- kind: "observation" | "inference" | "recommendation"
- text: string describing the finding
- evidenceAssetIds: string array of referenced asset IDs
- (for recommendation only) proposesNextBranch: boolean (optional)`;

    const chatRes = await adapter.chat({
      messages: [{ role: 'user', content: prompt }],
    });

    returnedModel = chatRes.returnedModel;

    if (chatRes.content) {
      const rawJson = extractJson(chatRes.content);
      const parsed = JSON.parse(rawJson) as { findings?: unknown };
      if (Array.isArray(parsed.findings)) {
        const validated = reviewFindingsSchema.parse(parsed.findings);
        findings = validated.map((f) => {
          const evidence = f.evidenceAssetIds as AssetId[];
          if (f.kind === 'recommendation') {
            return {
              kind: 'recommendation' as const,
              text: f.text,
              evidenceAssetIds: evidence,
              proposesNextBranch: f.proposesNextBranch,
            };
          }
          if (f.kind === 'inference') {
            return {
              kind: 'inference' as const,
              text: f.text,
              evidenceAssetIds: evidence,
            };
          }
          return {
            kind: 'observation' as const,
            text: f.text,
            evidenceAssetIds: evidence,
          };
        });
      }
    }
  } else {
    // Default baseline finding when no adapter is provided
    findings = [
      {
        kind: 'observation',
        text: `Preview ${preview.id} rendered for task ${plan.taskId}.`,
        evidenceAssetIds: comparisonAssetIds,
      },
    ];
  }

  return {
    previewId: preview.id,
    planRevision: plan.revision,
    findings,
    requestedModel: 'ag/gemini-3.8-flash-high' as ChatModelId,
    returnedModel,
    createdAt: new Date().toISOString(),
  };
}
