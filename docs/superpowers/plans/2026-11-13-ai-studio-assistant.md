# AI Studio Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build project-scoped AI Studio with typed image workflows, SQLite-backed background tasks, human-approved plans, iterative 9Router image generation, project vision review and explicit Moodboard save.

**Architecture:** Keep AI Studio separate from Moodboard. `@archiver/server` owns authorization, SQLite state, queue leases, 9Router calls and CAS preview files; `apps/web` renders the Studio graph and assistant panel. `ag/gemini-3.8-flash-high` handles chat/vision/tool routing and `ag/gemini-3.1-flash-image` handles generation/editing through the server-only 9Router adapter. No local GPU, Python ComfyUI runtime, ComfyUI bridge, local checkpoints, LoRA, ControlNet or sampler runtime.

**Tech Stack:** TypeScript, Hono, better-sqlite3, Drizzle schema types, SQLite WAL, Sharp/CAS media storage, React 19, Vite, existing Hocuspocus/Yjs realtime projection, 9Router OpenAI-compatible HTTP APIs, Node built-in test runner and Vitest.

**Spec:** `docs/superpowers/specs/2026-11-13-ai-studio-assistant-design.md`

## Global Constraints

- Use `https://9router.minhmice.com/v1` through server-side `Authorization: Bearer ${NINEROUTER_KEY}` only; never put the key in browser code, SQLite, prompts, skills, logs or git.
- Use requested chat model `ag/gemini-3.8-flash-high` and requested image model `ag/gemini-3.1-flash-image`; persist returned model IDs separately because the gateway may normalize model names.
- Human approves the plan once through `Approve plan & run`; automatic mode does not ask per-image approval.
- No iteration-count quota; stop only on explicit owner/Lead stop or a blocking failure. The UI must always expose Stop.
- Only task-attached assets and outputs created by the same task may enter image-generation requests; enforce this in server code, not only in prompts.
- Workflow, task, run and preview metadata belongs to the current project; SQLite is canonical; image bytes stay in disk/CAS storage.
- Preview never becomes a Moodboard asset automatically. `Save to Moodboard` is an explicit authorized action.
- Client cannot run AI Studio. Lead, Designer and Task-giver can create/run tasks; existing Task-giver layout/delete restrictions remain.
- Personal and group conversations are both supported. Task owner and Lead control a task; internal project members can observe group tasks.
- Unknown provider outcome is never blindly retried. Server restart must recover durable queued work and leased work.
- Do not delete or reset pre-existing user changes. `plan.md` is already deleted in the working tree and is outside this feature.
- Every worker owns disjoint files, skips build/lint/full tests mid-wave, and reports changed files, contracts, tests and blockers only. Terra 6.1 is integration owner on `master`; Sonnet 5.5 handles independent slices.

---

## File map and ownership

### Shared contracts

- Modify: `packages/contracts/src/index.ts` — branded workflow/task/run IDs, graph types, task states, plan/approval payloads, queue records, preview records and realtime event unions.
- Test: `packages/contracts/src/index.test.ts` — runtime-safe pure validators only if needed; typecheck remains the primary contract check.

### Server persistence and queue

- Modify: `apps/server/src/db/schema.ts` — Drizzle table declarations for workflows, branches, conversations, tasks, events, runs, jobs, previews and lineage.
- Modify: `apps/server/src/db/migrate.ts` — idempotent SQLite DDL for the new tables and indexes.
- Create: `apps/server/src/workflow/graph.ts` — graph validation, compatible socket checks, cycle detection and execution input resolution.
- Create: `apps/server/src/workflow/registry.ts` — small cloud-only node catalog and node definitions.
- Create: `apps/server/src/workflow/executor.ts` — deterministic node execution orchestration and branch snapshots.
- Create: `apps/server/src/workflow/queue.ts` — SQLite enqueue/claim/heartbeat/reclaim/stop operations.
- Create: `apps/server/src/workflow/worker.ts` — background loop, provider calls, task transitions and preview commits.
- Create: `apps/server/src/ai/ninerouter.ts` — chat/image adapter, model IDs, response normalization and provider error classification.
- Create: `apps/server/src/ai/image-input.ts` — attached-asset authorization, image encoding and bounded image input preparation.
- Create: `apps/server/src/assistant/tools.ts` — allowlisted assistant tools and Zod argument validation.
- Create: `apps/server/src/assistant/planner.ts` — plan prompt, option-card response parsing and plan revision creation.
- Create: `apps/server/src/assistant/reviewer.ts` — vision review request and observation/inference/recommendation normalization.
- Create: `apps/server/src/assistant/skills.ts` — server-readable skill manifest and router mapping to `anh`, `y`, `soi`, `noi`, `tao`, `so`.
- Create: `apps/server/src/workflow.test.ts` — graph and executor tests.
- Create: `apps/server/src/ninerouter.test.ts` — fetch-mocked adapter tests.
- Create: `apps/server/src/queue.test.ts` — durable job state and lease tests.
- Create: `apps/server/src/assistant.test.ts` — plan/tool/review validation tests.

### Server integration

- Modify: `apps/server/src/app.ts` — authenticated project workflow/task/run/preview routes, role checks, PlanCard approval, task control, attached-image checks and explicit save endpoint.
- Modify: `apps/server/src/realtime.ts` — publish durable workflow/task events through the existing project realtime channel without allowing direct client mutation.
- Modify: `apps/server/src/index.ts` — start the worker with the server lifecycle and stop it cleanly.
- Modify: `apps/server/src/app.test.ts` — endpoint authorization, plan approval, task control and save tests.
- Create: `apps/server/src/workflow-routes.test.ts` — full workflow/task API module tests.
- Modify: `apps/server/package.json` — only dependencies/scripts required by the implementation; do not add a queue service.

### Skill package

- Create: `skills/anh/SKILL.md` — short router skill with frontmatter and command table, modeled on Impeccable's router/reference separation.
- Create: `skills/anh/reference/dinh-tuyen.md`
- Create: `skills/anh/reference/y.md`
- Create: `skills/anh/reference/soi.md`
- Create: `skills/anh/reference/noi.md`
- Create: `skills/anh/reference/tao.md`
- Create: `skills/anh/reference/so.md`
- Create: `skills/anh/reference/chat-luong.md`
- Create: `skills/anh/reference/loi-va-dung.md`
- Do not copy Impeccable CLI, browser automation, frontend-only references or build files.

### Web UI

- Modify: `apps/web/src/api.ts` — workflow/task/preview API methods and typed event payloads.
- Create: `apps/web/src/studio/Studio.tsx` — Studio tab shell and mode state.
- Create: `apps/web/src/studio/NodeGraph.tsx` — node cards, typed sockets, SVG edges, drag wiring and branch selection.
- Create: `apps/web/src/studio/AssistantPanel.tsx` — conversations, skill options, PlanCard, task controls and review stream.
- Create: `apps/web/src/studio/PreviewGallery.tsx` — preview cards, iteration grouping, comparison and Save to Moodboard.
- Create: `apps/web/src/studio/studio.css` — scoped Studio layout and accessible states.
- Modify: `apps/web/src/main.tsx` — only route/tab integration and Studio props; keep Moodboard behavior unchanged.
- Modify: `apps/web/src/styles.css` — only shared tab/layout tokens required by Studio.
- Create: `apps/web/src/studio/Studio.test.tsx` — PlanCard approval, options and Stop/Save interactions.
- Create: `apps/web/src/studio/NodeGraph.test.tsx` — socket compatibility, edge rendering and branch selection.
- Modify: `apps/web/package.json` — add Vitest/testing dependencies only if the existing installed toolchain cannot run the specified tests.

---

## Wave 0: integration contract lock (Terra 6.1)

### Task 0: Lock interfaces and execution boundaries

**Files:**
- Read: `docs/superpowers/specs/2026-11-13-ai-studio-assistant-design.md`
- Read: `packages/contracts/src/index.ts`
- Read: `apps/server/src/app.ts`, `apps/server/src/db/schema.ts`, `apps/server/src/db/migrate.ts`, `apps/server/src/realtime.ts`, `apps/server/src/index.ts`
- Read: `apps/web/src/api.ts`, `apps/web/src/main.tsx`
- Create: `docs/superpowers/plans/2026-11-13-ai-studio-assistant-interface-notes.md` only if an interface decision cannot fit in the task commits; otherwise record decisions in the worker handoff.

**Interfaces:**
- Define the exact contract names before dispatch: `WorkflowGraph`, `WorkflowNode`, `WorkflowEdge`, `AssistantTask`, `AssistantPlan`, `GenerationJob`, `PreviewOutput`, `WorkflowWSEvent`.
- Define route payloads for create workflow, create task, approve plan, stop/resume, enqueue run, list previews, and save preview.
- Define worker ownership: Sonnet workers may add modules and tests; only Terra modifies `app.ts`, `index.ts`, `realtime.ts`, package lock and final shared integration.

- [ ] **Step 1: Compare approved spec against current repository boundaries.**

Record only contradictions that affect implementation. Keep cloud-only scope and remove references to rejected local ComfyUI execution from active interfaces.

- [ ] **Step 2: Write the contract handoff.**

Include exact JSON field names, status transitions, authorization capabilities and event names. Do not add provider abstractions for providers not in scope.

- [ ] **Step 3: Verify the handoff against every planned file.**

Check that later tasks use the same property names and route paths. No worker starts until this handoff is stable.

- [ ] **Step 4: Commit the interface lock.**

```bash
git add docs/superpowers/plans/2026-11-13-ai-studio-assistant-interface-notes.md
git commit -m "docs: lock AI Studio implementation interfaces"
```

This is the only Wave 0 task and is a planning/integration checkpoint, not feature code.

---

## Wave 1: independent foundations (run up to three Sonnet 5.5 workers in parallel)

### Task 1: Shared contracts

**Files:**
- Modify: `packages/contracts/src/index.ts`
- Test: `packages/contracts/src/index.test.ts` if runtime validators are added

**Interfaces:** Produces the names locked by Task 0. `WorkflowGraph` contains project ID, workflow ID, revision, nodes and edges. `WorkflowNode` contains node ID, type, position and widget values. `WorkflowEdge` contains source/slot and target/slot. `AssistantTask` contains owner, project, conversation type, attached asset IDs, approved plan revision and status. `GenerationJob` contains idempotency key, task/run/node IDs, payload hash and provider state.

- [ ] **Step 1: Add branded IDs and literal unions.**

Add `NodeId`, `EdgeId`, `WorkflowId`, `TaskId`, `RunId`, `JobId`, `ConversationId`, `PreviewId`, `WorkflowStatus`, `TaskStatus`, `JobStatus`, `ConversationKind`, `SkillId` and `SocketDataType`. Keep existing role and asset brands unchanged.

- [ ] **Step 2: Add graph, plan and event interfaces.**

Represent option cards, approved plan revisions, observations/inferences/recommendations, preview outputs and server events as discriminated unions. Keep unknown provider outcome explicit.

- [ ] **Step 3: Run the contracts check.**

Run: `npm --workspace @archiver/contracts run typecheck`
Expected: exit 0.

- [ ] **Step 4: Commit only contract files.**

```bash
git add packages/contracts/src
git commit -m "feat: add AI Studio workflow contracts"
```

### Task 2: SQLite schema and migration

**Files:**
- Modify: `apps/server/src/db/schema.ts`
- Modify: `apps/server/src/db/migrate.ts`
- Test: `apps/server/src/db/storage.test.ts` or a new migration test owned by this worker

**Interfaces:** Produces tables consumed by `queue.ts`, `app.ts` and `worker.ts`. Use the current raw SQL migration style and existing SQLite transaction helper.

- [ ] **Step 1: Add Drizzle declarations.**

Add `workflows`, `workflow_branches`, `assistant_conversations`, `assistant_tasks`, `assistant_events`, `workflow_runs`, `generation_jobs`, `preview_outputs` and `asset_lineage`. Include project/task/run indexes, status indexes, unique idempotency keys and CAS path/hash fields.

- [ ] **Step 2: Add idempotent DDL.**

Create tables with foreign keys to existing project/user/asset tables where available. Add indexes for `(project_id, updated_at)`, `(status, next_attempt_at)`, `(task_id, created_at)`, and attached asset membership. Store JSON as TEXT; do not store image bytes in SQLite.

- [ ] **Step 3: Test fresh and repeated migration.**

Run the full DB test module, not one test:

```bash
npm --workspace @archiver/server exec tsx --test src/db/storage.test.ts
```

Expected: existing storage tests plus new migration assertions pass, including running `migrate()` twice.

- [ ] **Step 4: Commit schema only.**

```bash
git add apps/server/src/db/schema.ts apps/server/src/db/migrate.ts apps/server/src/db/storage.test.ts
git commit -m "feat: add AI Studio SQLite persistence"
```

### Task 3: 9Router adapter and image input safety

**Files:**
- Create: `apps/server/src/ai/ninerouter.ts`
- Create: `apps/server/src/ai/image-input.ts`
- Test: `apps/server/src/ninerouter.test.ts`

**Interfaces:** `NineRouterClient.chat(request): Promise<ChatResult>`, `NineRouterClient.generateImage(request): Promise<GeneratedImage[]>`, `prepareAttachedImage(sql, mediaRoot, taskId, assetId): Promise<PreparedImage>`, and `classifyProviderError(error): ProviderError`.

- [ ] **Step 1: Write fetch-mocked adapter tests.**

Cover chat text, tool calls, image base64 response, image URL response, non-image content rejection, HTTP 401/403/429/5xx classification, malformed JSON and missing environment configuration. Assert Authorization header is sent by the adapter and never returned in result objects.

- [ ] **Step 2: Implement server-only configuration.**

Read `NINEROUTER_URL` and `NINEROUTER_KEY` at request time or validated startup. Use the two fixed model IDs from the spec. Preserve requested and returned model IDs. Use documented OpenAI-compatible request shapes.

- [ ] **Step 3: Implement response normalization.**

Accept `data[].b64_json`, `data[].url` and documented binary response handling. Validate MIME, byte size and decoded image dimensions before handing bytes to CAS. Do not silently ignore an attached reference if the provider rejects it.

- [ ] **Step 4: Enforce attached-image allowlist.**

Resolve only assets in `assistant_tasks.attached_asset_ids` or outputs linked to the same task. Verify project ownership and authorized actor before reading media. Return a typed authorization error for any other asset.

- [ ] **Step 5: Run the complete adapter test file.**

Run: `npm --workspace @archiver/server exec tsx --test src/ninerouter.test.ts`
Expected: every adapter case passes.

- [ ] **Step 6: Commit adapter files.**

```bash
git add apps/server/src/ai apps/server/src/ninerouter.test.ts
git commit -m "feat: add server-side 9Router image adapter"
```

### Task 4: Skill router reference package

**Files:**
- Create: `skills/anh/SKILL.md`
- Create: `skills/anh/reference/dinh-tuyen.md`
- Create: `skills/anh/reference/y.md`
- Create: `skills/anh/reference/soi.md`
- Create: `skills/anh/reference/noi.md`
- Create: `skills/anh/reference/tao.md`
- Create: `skills/anh/reference/so.md`
- Create: `skills/anh/reference/chat-luong.md`
- Create: `skills/anh/reference/loi-va-dung.md`

**Interfaces:** Produces a manifest consumed by `assistant/skills.ts`. Skill IDs are exactly `anh`, `y`, `soi`, `noi`, `tao`, `so`.

- [ ] **Step 1: Write the router contract examples.**

Document routing from user intent to skill, contextual options, PlanCard, approval and automatic execution. Document that skills do not grant permissions.

- [ ] **Step 2: Write each focused reference.**

Keep each reference small and actionable. `soi` must separate observation, inference and recommendation. `tao` must state the attached-image rule. `loi-va-dung` must state unknown-outcome behavior and stop semantics.

- [ ] **Step 3: Check Impeccable structural parity without copying content.**

Verify `SKILL.md` has frontmatter, a command table and routing section; verify all references are linked. Do not add scripts, CLI, browser tools or external UI tooling.

- [ ] **Step 4: Commit skill docs only.**

```bash
git add skills/anh
git commit -m "docs: add Vietnamese image assistant skill router"
```

---

## Wave 2: server behavior (run up to three Sonnet 5.5 workers in parallel after Wave 1 contracts/schema are integrated)

### Task 5: Graph validation and small node registry

**Files:**
- Create: `apps/server/src/workflow/graph.ts`
- Create: `apps/server/src/workflow/registry.ts`
- Test: `apps/server/src/workflow.test.ts`

**Interfaces:** `validateWorkflow(graph): GraphValidation`, `topologicalOrder(graph): NodeId[]`, `resolveExecutionInputs(graph, nodeId, values): Record<string, unknown>`, and `nodeRegistry.get(type): NodeDefinition`.

- [ ] **Step 1: Write full graph tests.**

Cover valid graph ordering, missing source/target, duplicate single-input edge, incompatible socket types, missing required input, cycle detection, output reachability, branch snapshot independence and unknown node type.

- [ ] **Step 2: Implement typed graph validation.**

Use Kahn or DFS cycle detection. Validate from graph nodes/edges before queueing. Keep UI position/widgets separate from resolved execution inputs. Reject cloud-scope node types not in the small catalog.

- [ ] **Step 3: Implement the initial registry.**

Register `PromptText`, `ReferenceImage`, `OptionValue`, `PromptCompose`, `NineRouterImage`, `ImageReview`, `Branch`, `Preview` and `SaveToMoodboard`. Registry definitions must declare typed inputs/outputs and whether a node is output/review-capable.

- [ ] **Step 4: Run the full workflow test module.**

Run: `npm --workspace @archiver/server exec tsx --test src/workflow.test.ts`
Expected: all graph and registry tests pass.

- [ ] **Step 5: Commit graph modules.**

```bash
git add apps/server/src/workflow/graph.ts apps/server/src/workflow/registry.ts apps/server/src/workflow.test.ts
git commit -m "feat: add cloud workflow graph validation"
```

### Task 6: Durable queue and worker

**Files:**
- Create: `apps/server/src/workflow/queue.ts`
- Create: `apps/server/src/workflow/worker.ts`
- Test: `apps/server/src/queue.test.ts`

**Interfaces:** `enqueueGenerationJob`, `claimNextJob`, `heartbeatJob`, `requestTaskStop`, `reclaimExpiredJobs`, `runWorkerOnce`, and `startWorker`/`stopWorker`.

- [ ] **Step 1: Write queue lifecycle tests.**

Cover pending → claimed → completed, pending → failed, stop before claim, stop before follow-up call, lease expiry/reclaim, duplicate idempotency key, unknown provider outcome, restart recovery and no new job after stop flag.

- [ ] **Step 2: Implement SQLite leasing.**

Claim one eligible job in a transaction, set lease owner/expiry, increment attempt only for an actually claimed job, and heartbeat while calling provider. Reclaim expired leases on startup and at a bounded interval.

- [ ] **Step 3: Implement worker execution.**

Run graph nodes in topological order, call the adapter for `NineRouterImage`, call chat vision for `ImageReview`, persist preview bytes/CAS metadata and append events. Check `stop_requested` before every new provider call and before branch creation. Never blindly retry unknown provider outcome.

- [ ] **Step 4: Run the entire queue test file.**

Run: `npm --workspace @archiver/server exec tsx --test src/queue.test.ts`
Expected: all lifecycle and restart cases pass.

- [ ] **Step 5: Commit queue modules.**

```bash
git add apps/server/src/workflow/queue.ts apps/server/src/workflow/worker.ts apps/server/src/queue.test.ts
git commit -m "feat: add durable AI Studio queue worker"
```

### Task 7: Assistant tools, plans and review

**Files:**
- Create: `apps/server/src/assistant/tools.ts`
- Create: `apps/server/src/assistant/planner.ts`
- Create: `apps/server/src/assistant/reviewer.ts`
- Create: `apps/server/src/assistant/skills.ts`
- Test: `apps/server/src/assistant.test.ts`

**Interfaces:** `createPlan`, `approvePlan`, `executeAssistantTool`, `reviewPreview`, `skillManifest`, and `buildProjectContext`.

- [ ] **Step 1: Write full assistant tests.**

Cover contextual option cards, plan fields, one-time approval, material plan revision requiring reapproval, tool allowlist, project-context asset search, attached-image enforcement, observation/inference/recommendation parsing, group/personal conversation scope and forbidden shell/permission tools.

- [ ] **Step 2: Implement plan generation.**

Call chat model with project brief, allowed project context and selected attached assets. Parse structured plan/options with Zod. Do not approve or enqueue from the planning response itself.

- [ ] **Step 3: Implement allowlisted tools.**

Allow project asset metadata/search, attached image inspection, plan draft/update, workflow branch creation, generation job enqueue after approval, preview review, task stop/resume and read-only task history. Keep Save to Moodboard as an explicit authenticated user action, not an assistant autonomous tool.

- [ ] **Step 4: Implement vision review.**

Send only task-attached or same-task output images. Normalize model output into observations, inferences, recommendations and evidence asset IDs. A review can propose the next branch; worker checks stop state before creating it.

- [ ] **Step 5: Run the complete assistant test module.**

Run: `npm --workspace @archiver/server exec tsx --test src/assistant.test.ts`
Expected: all planning, tools and review tests pass.

- [ ] **Step 6: Commit assistant modules.**

```bash
git add apps/server/src/assistant apps/server/src/assistant.test.ts
git commit -m "feat: add plan-approved image assistant tools"
```

---

## Wave 3: Terra integration and API (Terra 6.1 owns shared server files)

### Task 8: Authenticated workflow/task/run API

**Files:**
- Modify: `apps/server/src/app.ts`
- Modify: `apps/server/src/realtime.ts`
- Modify: `apps/server/src/index.ts`
- Test: `apps/server/src/workflow-routes.test.ts`
- Modify: `apps/server/src/app.test.ts`

**Interfaces:** Add routes under `/api/projects/:id/workflows`, `/api/projects/:id/assistant/tasks`, `/api/assistant/tasks/:id`, `/api/assistant/tasks/:id/plan/approve`, `/api/assistant/tasks/:id/stop`, `/api/assistant/tasks/:id/resume`, `/api/assistant/tasks/:id/previews`, and `/api/projects/:id/previews/:previewId/save`.

- [ ] **Step 1: Write route tests before route code.**

Use existing in-memory database/app helpers. Cover Lead/Designer/Task-giver success, Client denial, project isolation, unauthenticated denial, plan approval, stop/resume, attached asset rejection, preview listing and Save to Moodboard authorization. Run the entire route test file in red state.

- [ ] **Step 2: Implement route authorization.**

Use `requireActor`, `projectFor` and existing capability conventions. Add AI-specific capability checks without changing existing role semantics. Validate body schemas with Zod and reject stale workflow/task revisions.

- [ ] **Step 3: Implement workflow/task lifecycle routes.**

Persist user action and audit events transactionally with task/run/job rows. Approval creates the first durable generation job. Stop flips the durable stop flag and emits an event; resume creates a new eligible job only when the task is not blocked.

- [ ] **Step 4: Implement preview save.**

Verify preview belongs to project/task and is not already saved, create the asset through existing CAS/ingest conventions, create board placement only for authorized roles, and write `asset_lineage`. Do not expose raw CAS paths.

- [ ] **Step 5: Extend project realtime projection.**

Publish committed task/run/preview events to authorized project connections. Keep direct client Yjs mutation rejected; reconnecting clients fetch canonical task state from HTTP.

- [ ] **Step 6: Start and stop worker with server lifecycle.**

Start one bounded worker loop after database/media initialization. Ensure test app creation can disable the loop. On process shutdown, stop polling and release leases cleanly.

- [ ] **Step 7: Run the full server API test module.**

Run: `npm --workspace @archiver/server exec tsx --test "src/**/*.test.ts" "src/*.test.ts"`
Expected: all existing server tests and new workflow/assistant route tests pass. Fix regressions before UI work.

- [ ] **Step 8: Commit integration.**

```bash
git add apps/server/src/app.ts apps/server/src/realtime.ts apps/server/src/index.ts apps/server/src/workflow-routes.test.ts apps/server/src/app.test.ts
git commit -m "feat: expose authenticated AI Studio workflows"
```

---

## Wave 4: Studio UI (run up to three Sonnet 5.5 workers in parallel; Terra integrates `main.tsx`)

### Task 9: API client and Studio shell

**Files:**
- Modify: `apps/web/src/api.ts`
- Create: `apps/web/src/studio/Studio.tsx`
- Create: `apps/web/src/studio/AssistantPanel.tsx`
- Create: `apps/web/src/studio/PreviewGallery.tsx`
- Create: `apps/web/src/studio/studio.css`
- Test: `apps/web/src/studio/Studio.test.tsx`

**Interfaces:** API methods must match Task 8 routes: `workflows`, `createAssistantTask`, `approvePlan`, `stopTask`, `resumeTask`, `task`, `previews`, `savePreview`. Studio receives `{ actor, project, board, onBoard }` and emits only explicit save results.

- [ ] **Step 1: Write UI tests.**

Cover option selection, attached-image list, PlanCard rendering, Approve plan & run request, no per-preview approval, Stop/Resume buttons, task status rendering, provider blocked error and Save to Moodboard selection. Mock `api` at the module boundary.

- [ ] **Step 2: Add typed API calls.**

Use the existing fetch/header/cookie conventions in `apps/web/src/api.ts`. Do not put 9Router credentials in the client. Normalize server errors into existing toast-compatible errors.

- [ ] **Step 3: Implement the assistant panel.**

Render dynamic option cards, skill toggles (`Ý`, `Soi`, `Nối`, `Tạo`, `So`), attached-reference tray, PlanCard approval controls, task timeline and Stop/Resume/Create branch controls. Make status and errors accessible to keyboard/screen readers.

- [ ] **Step 4: Implement preview gallery.**

Group previews by iteration/branch, show evidence/review text and input references, allow multi-select and explicit Save to Moodboard. Never call save automatically after preview completion.

- [ ] **Step 5: Run the full Studio UI test file.**

Run: `npm --workspace @archiver/web exec vitest run src/studio/Studio.test.tsx`
Expected: all UI behavior tests pass.

- [ ] **Step 6: Commit shell files.**

```bash
git add apps/web/src/api.ts apps/web/src/studio
 git commit -m "feat: add AI Studio assistant panel"
```

### Task 10: Node graph canvas

**Files:**
- Create: `apps/web/src/studio/NodeGraph.tsx`
- Create: `apps/web/src/studio/NodeGraph.test.tsx`
- Modify: `apps/web/src/studio/studio.css`

**Interfaces:** `NodeGraph` consumes `WorkflowGraph` and registry metadata, emits `onChange(graph)`, `onAttachAsset(assetId)`, `onBranch(nodeId)`. It reuses existing camera utilities and does not mutate Moodboard board items.

- [ ] **Step 1: Write graph UI tests.**

Cover compatible socket drag, incompatible socket rejection, single-input replacement, edge rendering, node movement, branch creation and keyboard focus/activation of sockets.

- [ ] **Step 2: Implement world canvas.**

Reuse `cameraToWorld`, `worldToScreen`, `zoomAt` and the existing DOM/CSS canvas conventions. Render node cards above an SVG edge layer with typed colors and accessible labels.

- [ ] **Step 3: Implement wiring and node options.**

Render widgets from registry metadata, preserve `widgetValues`, reject invalid connections before emitting graph changes and provide a clear error state. Keep branch snapshots immutable.

- [ ] **Step 4: Run the complete NodeGraph test file.**

Run: `npm --workspace @archiver/web exec vitest run src/studio/NodeGraph.test.tsx`
Expected: all graph interaction tests pass.

- [ ] **Step 5: Commit graph files.**

```bash
git add apps/web/src/studio/NodeGraph.tsx apps/web/src/studio/NodeGraph.test.tsx apps/web/src/studio/studio.css
git commit -m "feat: add typed AI Studio node graph"
```

### Task 11: Terra tab integration and realtime refresh

**Files:**
- Modify: `apps/web/src/main.tsx`
- Modify: `apps/web/src/styles.css`
- Modify: `apps/web/src/useRealtime.ts`
- Test: full existing web test set plus Studio tests

**Interfaces:** Add `view: "moodboard" | "studio"` without changing existing Moodboard board behavior. Feed project/actor/board into `Studio`; refresh task/run/preview state from canonical HTTP after realtime events.

- [ ] **Step 1: Add tab integration tests or update the existing main test fixture.**

Cover switching Moodboard ↔ Studio, retaining active project, returning to Moodboard with board state unchanged and Client not seeing the Studio run controls.

- [ ] **Step 2: Integrate the separate Studio tab.**

Keep the existing Moodboard canvas and board commands intact. Add only navigation state, Studio rendering and project context wiring. Do not put AI nodes into board placements.

- [ ] **Step 3: Integrate realtime task events.**

On authorized event, invalidate/refetch task and preview state. Do not accept graph mutations from Yjs; send graph changes through HTTP revision-checked endpoints.

- [ ] **Step 4: Run the full web test module.**

Run: `npm --workspace @archiver/web exec vitest run`
Expected: every existing canvas/UI test and all Studio tests pass.

- [ ] **Step 5: Run the web build.**

Run: `npm --workspace @archiver/web run build`
Expected: TypeScript and Vite build exit 0.

- [ ] **Step 6: Commit integration.**

```bash
git add apps/web/src/main.tsx apps/web/src/styles.css apps/web/src/useRealtime.ts
 git commit -m "feat: integrate AI Studio beside Moodboard"
```

---

## Wave 5: end-to-end hardening and verification (Terra 6.1)

### Task 12: Full integration and failure behavior

**Files:**
- Modify only files proven necessary by failing tests; no broad refactor.
- Test: `apps/server/src/workflow-routes.test.ts`, `apps/server/src/queue.test.ts`, `apps/server/src/ninerouter.test.ts`, `apps/server/src/assistant.test.ts`, all existing server tests, all web tests.

- [ ] **Step 1: Run consistency searches.**

Search every call site for route names, statuses, event discriminants, task fields, model IDs and attached-image checks. Confirm no duplicate request/response shape diverged between contracts, server and web.

- [ ] **Step 2: Run the full server suite.**

```bash
npm --workspace @archiver/server test
```

Expected: exit 0 with all existing and new server tests passing. If dependencies are absent, install from the committed lockfile before rerunning; do not weaken tests.

- [ ] **Step 3: Run the full web suite and build.**

```bash
npm --workspace @archiver/web test
npm --workspace @archiver/web run build
```

Expected: both exit 0.

- [ ] **Step 4: Run root checks.**

```bash
npm run test
npm run build
npm run lint
```

Expected: all workspaces pass. Existing unrelated `plan.md` deletion must remain untouched.

- [ ] **Step 5: Run a local provider-free end-to-end scenario.**

Use mocked `fetch` for chat/image calls: create project member, create workflow, attach one project asset, draft options, approve plan, claim job, return image bytes, persist preview, review output, stop task, save one preview to Moodboard, and assert the second unattached project asset was never included in the image request.

- [ ] **Step 6: Run a real 9Router smoke only when a rotated key is configured.**

Use one chat call and one image generation call with environment variables; never hardcode the key. Do not add the smoke key or output to the repository. Report provider result separately from deterministic tests.

- [ ] **Step 7: Review final scope.**

Confirm changed files serve AI Studio; no local ComfyUI runtime, unrelated UI redesign, hidden quota, automatic Moodboard save, client AI access or secret leakage entered the diff.

- [ ] **Step 8: Commit only after all checks pass.**

```bash
git add packages/contracts apps/server apps/web skills/anh docs/superpowers/plans/2026-11-13-ai-studio-assistant.md
git commit -m "feat: add project AI Studio assistant"
```

---

## Parallel execution protocol

- Execute on current `master`, preserving unrelated working-tree changes.
- Terra 6.1 owns Task 0, Task 8, Task 11 and Task 12 plus integration conflict resolution.
- Sonnet 5.5 workers handle Tasks 1–4 in parallel, then Tasks 5–7 in parallel, then Tasks 9–10 in parallel.
- Maximum three active workers per wave, respecting repository guidance; queue remaining independent tasks rather than overlapping shared files.
- Workers must not edit `apps/server/src/app.ts`, `apps/server/src/index.ts`, `apps/server/src/realtime.ts`, `apps/web/src/main.tsx` or lockfiles unless assigned to the Terra integration task.
- No worker runs full build/test while siblings are editing. Terra runs complete checks at wave boundaries and final hardening.
- After each wave, Terra verifies the working tree, runs consistency searches and resolves contract drift before dispatching the next wave.
- A failed test is fixed at its owning slice; tests are never narrowed or deleted to make the wave green.

## Plan self-review

- **Spec coverage:** Cloud-only models, server-only secret, SQLite queue, leases/recovery, project roles, attached-image allowlist, one-time PlanCard approval, infinite automatic iterations, stop semantics, personal/group conversations, Impeccable-like skill structure, separate Studio tab, typed graph, preview-first storage, explicit Moodboard save, lineage, provider capability gaps and full verification are covered by Tasks 1–12.
- **Incomplete-marker scan:** No step delegates an unspecified implementation; every task names files, interfaces, tests and commands.
- **Type consistency:** Task 1 defines the contract names; Tasks 2–11 consume those names. Task 0 locks route fields before workers start. Task 8 is the only task that owns shared route/integration files.
- **Scope:** No local ComfyUI runtime, provider expansion or unrelated cleanup is included. Existing Moodboard behavior is preserved and verified.
