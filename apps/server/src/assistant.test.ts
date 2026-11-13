import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  AssetId,
  BranchId,
  ChatModelId,
  ConversationId,
  ImageModelId,
  PreviewId,
  ProjectId,
  Role,
  TaskId,
} from '@archiver/contracts';
import { skillManifest } from './assistant/skills.js';
import {
  buildProjectContext,
  executeAssistantTool,
} from './assistant/tools.js';
import {
  approvePlan,
  createPlan,
  isMaterialPlanChange,
  isPlanApproved,
} from './assistant/planner.js';
import { reviewPreview } from './assistant/reviewer.js';
import { AssetAuthorizationError } from './ai/image-input.js';

const mockProjectId = 'proj_1' as ProjectId;
const mockTaskId = 'task_1' as TaskId;
const mockConversationId = 'conv_1' as ConversationId;
const mockAttachedAssetId1 = 'asset_att_1' as AssetId;
const mockAttachedAssetId2 = 'asset_att_2' as AssetId;
const mockUnattachedAssetId = 'asset_unatt_3' as AssetId;
const mockPreviewId1 = 'prev_1' as PreviewId;

test('skillManifest returns 6 Vietnamese image assistant skills', () => {
  const manifest = skillManifest();
  assert.equal(manifest.length, 6);

  const ids = manifest.map((s) => s.id);
  assert.deepEqual(ids, ['anh', 'y', 'soi', 'noi', 'tao', 'so']);

  const ySkill = manifest.find((s) => s.id === 'y');
  assert.ok(ySkill);
  assert.equal(ySkill.vietnameseName, 'Ý');
  assert.ok(ySkill.referencePath.includes('y.md'));

  const soiSkill = manifest.find((s) => s.id === 'soi');
  assert.ok(soiSkill);
  assert.equal(soiSkill.vietnameseName, 'Soi');
  assert.ok(soiSkill.referencePath.includes('soi.md'));
});

test('buildProjectContext respects conversation scope and role authorization', () => {
  const baseProject = {
    id: mockProjectId,
    name: 'Brand Campaign',
    brief: 'Autumn collection visuals',
  };

  const projectAssets = [
    { id: mockAttachedAssetId1, name: 'hero.png', tags: ['autumn'] },
    { id: mockUnattachedAssetId, name: 'logo.svg', tags: ['brand'] },
  ];

  // 1. Personal conversation allows owner
  const personalContext = buildProjectContext({
    projectId: mockProjectId,
    actor: { id: 'designer_1', role: 'designer' },
    conversation: {
      id: mockConversationId,
      kind: 'personal',
      ownerId: 'designer_1',
    },
    task: {
      id: mockTaskId,
      requestedBy: 'designer_1',
      attachedAssetIds: [mockAttachedAssetId1],
    },
    project: baseProject,
    projectAssets,
  });

  assert.equal(personalContext.projectId, mockProjectId);
  assert.equal(personalContext.conversationKind, 'personal');
  assert.deepEqual(personalContext.allowedGenerationAssetIds, [mockAttachedAssetId1]);
  assert.equal(personalContext.searchableAssets.length, 2);

  // 2. Personal conversation allows lead even if not owner
  const leadContext = buildProjectContext({
    projectId: mockProjectId,
    actor: { id: 'lead_1', role: 'lead' },
    conversation: {
      id: mockConversationId,
      kind: 'personal',
      ownerId: 'designer_1',
    },
    project: baseProject,
    projectAssets,
  });
  assert.equal(leadContext.projectId, mockProjectId);

  // 3. Personal conversation denies another non-lead designer
  assert.throws(
    () =>
      buildProjectContext({
        projectId: mockProjectId,
        actor: { id: 'designer_2', role: 'designer' },
        conversation: {
          id: mockConversationId,
          kind: 'personal',
          ownerId: 'designer_1',
        },
        project: baseProject,
      }),
    /personal conversation/i,
  );

  // 4. Client role is strictly denied
  assert.throws(
    () =>
      buildProjectContext({
        projectId: mockProjectId,
        actor: { id: 'client_1', role: 'client' },
        conversation: {
          id: mockConversationId,
          kind: 'group',
          ownerId: 'designer_1',
        },
        project: baseProject,
      }),
    /client cannot use ai studio/i,
  );
});

test('createPlan generates contextual option cards from brief without approving or enqueuing', async () => {
  const fakeAdapter = {
    async chat() {
      return {
        requestedModel: 'ag/gemini-3.8-flash-high' as ChatModelId,
        returnedModel: 'ag/gemini-3.8-flash-high',
        finishReason: 'stop',
        toolCalls: [],
        requestId: 'req_1',
        content: JSON.stringify({
          optionCards: [
            {
              id: 'mood',
              question: 'Bạn muốn phong cách mèo thế nào?',
              choices: [
                { id: 'whimsical', label: 'Ngáo ngơ' },
                { id: 'clever', label: 'Khôn lỏi' },
                { id: 'custom', label: 'Tự mô tả', freeText: true },
              ],
            },
          ],
          plan: {
            goal: 'Tạo hình chú mèo phong cách cổ điển',
            intendedUse: 'Moodboard concept visual',
            mustKeep: ['Bộ lông màu cam', 'Mắt tròn to'],
            flexible: ['Màu nền', 'Góc máy nghiêng nhẹ'],
            references: [{ assetId: mockAttachedAssetId1, role: 'style_reference' }],
            branches: [{ branchId: 'b_1', summary: 'Nhánh ánh sáng ấm' }],
            variants: [{ label: 'Warm lighting', count: 2 }],
            evaluationCriteria: ['Đúng màu lông', 'Biểu cảm tự nhiên'],
            warnings: ['Provider có thể tạo chi tiết râu mèo chưa chuẩn'],
          },
        }),
      };
    },
  };

  const result = await createPlan({
    taskId: mockTaskId,
    brief: 'Vẽ chú mèo cam ngồi ghế gỗ',
    attachedAssets: [{ assetId: mockAttachedAssetId1, role: 'style_reference' }],
    adapter: fakeAdapter,
  });

  assert.equal(result.plan.taskId, mockTaskId);
  assert.equal(result.plan.revision, 1);
  assert.equal(result.plan.goal, 'Tạo hình chú mèo phong cách cổ điển');
  assert.equal(result.plan.runMode, 'automatic');
  assert.equal(result.plan.chatModel, 'ag/gemini-3.8-flash-high');
  assert.equal(result.plan.imageModel, 'ag/gemini-3.1-flash-image');
  assert.deepEqual(result.plan.mustKeep, ['Bộ lông màu cam', 'Mắt tròn to']);
  assert.equal(result.plan.references.length, 1);

  // Option cards generated from brief, not a fixed global menu
  assert.equal(result.optionCards.length, 1);
  assert.equal(result.optionCards[0]?.id, 'mood');
  assert.ok(result.optionCards[0]?.question.includes('mèo'));
  assert.ok(result.optionCards[0]?.choices.some((c) => c.freeText === true));
});

test('plan approval is explicit; material change requires re-approval while routine refinement does not', () => {
  const initialPlan = {
    taskId: mockTaskId,
    revision: 1,
    goal: 'Cyberpunk street scene',
    intendedUse: 'Hero banner',
    mustKeep: ['Neon signage', 'Rainy reflections'],
    flexible: ['Pedestrian crowd density'],
    references: [{ assetId: mockAttachedAssetId1, role: 'color_palette' }],
    branches: [{ branchId: 'b_main' as BranchId, summary: 'Main street view' }],
    variants: [{ label: 'Default', count: 1 }],
    evaluationCriteria: ['Neon clarity', 'Puddle reflections'],
    chatModel: 'ag/gemini-3.8-flash-high' as ChatModelId,
    imageModel: 'ag/gemini-3.1-flash-image' as ImageModelId,
    runMode: 'automatic' as const,
    warnings: [],
    createdAt: new Date().toISOString(),
  };

  // 1. Single explicit approval
  const approval = approvePlan(initialPlan, 'designer_1');
  assert.equal(approval.taskId, mockTaskId);
  assert.equal(approval.planRevision, 1);
  assert.equal(approval.approvedBy, 'designer_1');
  assert.equal(isPlanApproved(initialPlan, approval), true);

  // 2. Routine refinement does not constitute material change
  const refinedRoutine = {
    ...initialPlan,
    flexible: ['Pedestrian density', 'Minor vehicle highlights'],
  };
  assert.equal(isMaterialPlanChange(initialPlan, refinedRoutine), false);

  // 3. Material changes: goal, mustKeep, references, model
  const materialChangeGoal = {
    ...initialPlan,
    goal: 'Pastel botanical garden',
  };
  assert.equal(isMaterialPlanChange(initialPlan, materialChangeGoal), true);

  const materialChangeMustKeep = {
    ...initialPlan,
    mustKeep: ['Daylight sunshine', 'No neon'],
  };
  assert.equal(isMaterialPlanChange(initialPlan, materialChangeMustKeep), true);

  const materialChangeReferences = {
    ...initialPlan,
    references: [{ assetId: mockAttachedAssetId2, role: 'color_palette' }],
  };
  assert.equal(isMaterialPlanChange(initialPlan, materialChangeReferences), true);

  // Material change creates revision 2, which is not approved under old revision 1 approval
  const revision2Plan = {
    ...initialPlan,
    revision: 2,
    goal: 'Pastel botanical garden',
  };
  assert.equal(isPlanApproved(revision2Plan, approval), false);

  // Re-approval explicitly approves revision 2
  const reApproval = approvePlan(revision2Plan, 'designer_1');
  assert.equal(reApproval.planRevision, 2);
  assert.equal(isPlanApproved(revision2Plan, reApproval), true);
});

test('executeAssistantTool enforces allowlist and forbids shell, file access, permissions and Save to Moodboard', async () => {
  const toolContext = {
    projectId: mockProjectId,
    taskId: mockTaskId,
    actor: { id: 'designer_1', role: 'designer' as Role },
    taskAttachedAssetIds: [mockAttachedAssetId1],
    taskOutputAssetIds: [mockPreviewId1 as unknown as AssetId],
  };

  // 1. Forbidden: shell execution
  const shellCall = await executeAssistantTool('execute_shell', { command: 'ls -la' }, toolContext);
  assert.equal(shellCall.ok, false);
  assert.match(shellCall.error ?? '', /forbidden/i);

  // 2. Forbidden: arbitrary file access
  const fileCall = await executeAssistantTool('read_file', { path: '/etc/passwd' }, toolContext);
  assert.equal(fileCall.ok, false);
  assert.match(fileCall.error ?? '', /forbidden/i);

  // 3. Forbidden: permission or config change
  const permCall = await executeAssistantTool('change_permissions', { role: 'lead' }, toolContext);
  assert.equal(permCall.ok, false);
  assert.match(permCall.error ?? '', /forbidden/i);

  // 4. Forbidden: Save to Moodboard (must be explicit user action, not assistant autonomous tool)
  const moodboardCall = await executeAssistantTool('save_to_moodboard', { previewId: 'p_1' }, toolContext);
  assert.equal(moodboardCall.ok, false);
  assert.match(moodboardCall.error ?? '', /save to moodboard/i);
});

test('executeAssistantTool enforces generation inputs are only task-attached or same-task outputs', async () => {
  const approvedPlan = {
    taskId: mockTaskId,
    revision: 1,
    goal: 'Cat portrait',
    intendedUse: 'Print',
    mustKeep: [],
    flexible: [],
    references: [{ assetId: mockAttachedAssetId1, role: 'style' }],
    branches: [],
    variants: [{ label: 'v1', count: 1 }],
    evaluationCriteria: [],
    chatModel: 'ag/gemini-3.8-flash-high' as ChatModelId,
    imageModel: 'ag/gemini-3.1-flash-image' as ImageModelId,
    runMode: 'automatic' as const,
    warnings: [],
    createdAt: new Date().toISOString(),
  };

  let enqueuedPrompt = '';
  let enqueuedRefs: AssetId[] | undefined;

  const toolContext = {
    projectId: mockProjectId,
    taskId: mockTaskId,
    actor: { id: 'designer_1', role: 'designer' as Role },
    approvedPlan,
    taskAttachedAssetIds: [mockAttachedAssetId1],
    taskOutputAssetIds: [mockPreviewId1 as unknown as AssetId],
    handlers: {
      async enqueueGeneration(args: { prompt: string; referenceAssetIds?: AssetId[] }) {
        enqueuedPrompt = args.prompt;
        enqueuedRefs = args.referenceAssetIds;
        return { jobId: 'job_1' };
      },
    },
  };

  // 1. Generation with task-attached asset succeeds
  const validGen = await executeAssistantTool(
    'enqueue_generation_job',
    { prompt: 'Fluffy cat', referenceAssetIds: [mockAttachedAssetId1] },
    toolContext,
  );
  assert.equal(validGen.ok, true);
  assert.equal(enqueuedPrompt, 'Fluffy cat');
  assert.deepEqual(enqueuedRefs, [mockAttachedAssetId1]);

  // 2. Generation with same-task output preview succeeds
  const validOutputGen = await executeAssistantTool(
    'enqueue_generation_job',
    { prompt: 'Refining cat', referenceAssetIds: [mockPreviewId1 as unknown as AssetId] },
    toolContext,
  );
  assert.equal(validOutputGen.ok, true);

  // 3. Generation with unattached project asset is REJECTED
  const invalidGen = await executeAssistantTool(
    'enqueue_generation_job',
    { prompt: 'Sneaky unattached asset', referenceAssetIds: [mockUnattachedAssetId] },
    toolContext,
  );
  assert.equal(invalidGen.ok, false);
  assert.match(invalidGen.error ?? '', /not attached/i);

  // 4. Generation rejected if plan is not approved
  const unapprovedContext = {
    ...toolContext,
    approvedPlan: null,
  };
  const unapprovedGen = await executeAssistantTool(
    'enqueue_generation_job',
    { prompt: 'No plan cat', referenceAssetIds: [mockAttachedAssetId1] },
    unapprovedContext,
  );
  assert.equal(unapprovedGen.ok, false);
  assert.match(unapprovedGen.error ?? '', /plan/i);

  // 5. Searching metadata or reading pixels for analysis allows project assets
  let searchedQuery = '';
  const searchContext = {
    ...toolContext,
    handlers: {
      ...toolContext.handlers,
      async searchAssets(query: { name?: string; tag?: string }) {
        searchedQuery = query.name ?? '';
        return [{ id: mockUnattachedAssetId, name: 'logo.svg' }];
      },
    },
  };
  const searchTool = await executeAssistantTool(
    'search_project_assets',
    { name: 'logo' },
    searchContext,
  );
  assert.equal(searchTool.ok, true);
  assert.equal(searchedQuery, 'logo');
});

test('reviewPreview parses observations, inferences, recommendations and evidence with Zod and enforces image source', async () => {
  const plan = {
    taskId: mockTaskId,
    revision: 1,
    goal: 'Cozy cat chair',
    intendedUse: 'Concept visual',
    mustKeep: ['Wooden chair with 4 legs', 'Orange tabby cat'],
    flexible: ['Cushion pattern'],
    references: [{ assetId: mockAttachedAssetId1, role: 'chair_ref' }],
    branches: [],
    variants: [],
    evaluationCriteria: ['Chair has 4 legs', 'Cat expression relaxed'],
    chatModel: 'ag/gemini-3.8-flash-high' as ChatModelId,
    imageModel: 'ag/gemini-3.1-flash-image' as ImageModelId,
    runMode: 'automatic' as const,
    warnings: [],
    createdAt: new Date().toISOString(),
  };

  const fakeReviewAdapter = {
    async chat() {
      return {
        requestedModel: 'ag/gemini-3.8-flash-high' as ChatModelId,
        returnedModel: 'ag/gemini-3.8-flash-high',
        finishReason: 'stop',
        toolCalls: [],
        requestId: 'req_rev_1',
        content: JSON.stringify({
          findings: [
            {
              kind: 'observation',
              text: 'The wooden chair in preview prev_1 has only 3 visible legs.',
              evidenceAssetIds: [mockAttachedAssetId1],
            },
            {
              kind: 'inference',
              text: 'The chair geometry is unstable compared to reference asset_att_1.',
              evidenceAssetIds: [mockAttachedAssetId1],
            },
            {
              kind: 'recommendation',
              text: 'Add negative prompt for missing furniture legs and branch to adjust chair perspective.',
              evidenceAssetIds: [mockAttachedAssetId1],
              proposesNextBranch: true,
            },
          ],
        }),
      };
    },
  };

  // 1. Normal review parses into observations, inferences, recommendations
  const reviewResult = await reviewPreview({
    preview: { id: mockPreviewId1 },
    plan,
    taskAttachedAssetIds: [mockAttachedAssetId1],
    taskOutputAssetIds: [mockPreviewId1 as unknown as AssetId],
    comparisonAssetIds: [mockAttachedAssetId1],
    adapter: fakeReviewAdapter,
  });

  assert.equal(reviewResult.previewId, mockPreviewId1);
  assert.equal(reviewResult.planRevision, 1);
  assert.equal(reviewResult.findings.length, 3);

  const obs = reviewResult.findings.find((f) => f.kind === 'observation');
  assert.ok(obs);
  assert.ok(obs.text.includes('3 visible legs'));
  assert.deepEqual(obs.evidenceAssetIds, [mockAttachedAssetId1]);

  const rec = reviewResult.findings.find((f) => f.kind === 'recommendation');
  assert.ok(rec);
  if (rec.kind === 'recommendation') {
    assert.equal(rec.proposesNextBranch, true);
  }

  // 2. Review comparison image must only be task-attached or same-task output
  await assert.rejects(
    async () =>
      reviewPreview({
        preview: { id: mockPreviewId1 },
        plan,
        taskAttachedAssetIds: [mockAttachedAssetId1],
        taskOutputAssetIds: [],
        comparisonAssetIds: [mockUnattachedAssetId], // Not attached!
        adapter: fakeReviewAdapter,
      }),
    AssetAuthorizationError,
  );
});
