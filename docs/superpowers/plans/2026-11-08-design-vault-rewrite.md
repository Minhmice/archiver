# Design Vault rewrite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the localStorage-only Next prototype with a self-hosted Vite/React moodboard, durable SQLite/media storage, authenticated team/client access, safe ingest/Figma handoff, and server-authorized realtime collaboration.

**Architecture:** Vite/React SPA talks to Node/Hono. SQLite is canonical for users, campaigns, assets, placements, commands, audit, and ingest state; media files live on disk using content-addressed paths. Hocuspocus/Yjs exposes authenticated read-only projections and awareness; persistent mutations pass through Hono and SQLite.

**Tech Stack:** Vite, React, TypeScript, Node.js, Hono, Hocuspocus, Yjs, SQLite, Drizzle ORM, better-sqlite3, Sharp, WXT MV3, Motion, optional GSAP Flip, rbush, IndexedDB.

**Spec:** `docs/superpowers/specs/2026-11-08-design-vault-rewrite-design.md`

## Global Constraints

- Clean split rewrite: Vite SPA + Node.js/Hono backend + Hocuspocus/Yjs.
- SQLite is canonical for board placement, permissions, asset metadata, audit, media references, command IDs, revisions, and projection events.
- Yjs is a server-owned realtime projection; direct client-origin persistent Yjs mutations are rejected.
- Client share links are anonymous bearer links with a chosen display name; team members use invited accounts.
- Deletion removes only the current campaign placement; physical media remains while any live/trash/checkpoint/ingest reference exists.
- Failed URL caching creates a durable source-only card with retry; it remains searchable and cannot be copied to Figma until media exists.
- Task-giver may edit brief, add references, heart, and vote only.
- No AI style search, image editing, Figma plugin, full Discord replacement, arbitrary protection bypass, or user-configurable 100-layout catalog.
- Media never uses localStorage as source of truth; extension outbox uses bounded IndexedDB and never silently evicts pending work.
- Validate auth, role, project scope, URL scheme/redirects, MIME/magic bytes, file size, decoded pixels, SVG, quotas, and rate limits server-side.
- Animation uses transform/opacity first, does not block extension ingest, and respects `prefers-reduced-motion`.

## Review Focus

- Repeated ingest must be idempotent and not create a second placement: Task 3 tests repeated keys and Task 2 tests exact hash reuse.
- Unauthorized client Yjs mutation must not alter canonical placement: Task 6 tests direct-update rejection and projection recovery.
- Failed URL after restart remains a searchable source-only card: Task 3 tests persistence and retry hydration.
- Shared CAS file survives campaign-scoped deletion: Task 4 tests trash and reference-safe retention.
- Clipboard permission/format failure is visible and actionable: Task 5 tests PNG conversion and denied/unsupported API.

---

### Task 1: Workspace foundation and server boundary

**Files:** Create `apps/web/`, `apps/server/`, `packages/contracts/src/`, `docs/runbook/local-development.md`; modify root workspace/package scripts; tests in `apps/server/src/health.test.ts` and `packages/contracts/src/contracts.test.ts`.

**Interfaces:** `GET /health -> { status: "ok"; version: string }`; shared `Role`, `ProjectId`, `AssetId`, `BoardItemId`, `IngestMode`, and command envelope types.

- [ ] Write failing health and contract tests.
- [ ] Run focused tests and verify failure from missing workspace.
- [ ] Create Vite SPA, Hono server, workspace scripts, TypeScript configs, and shared contracts.
- [ ] Run focused tests and `npm run build`; both apps build.
- [ ] Document local commands and ports.

### Task 2: SQLite schema, migrations, and media CAS

**Files:** Create `apps/server/src/db/{schema,client,migrate}.ts`, `apps/server/src/media/{cas,variants}.ts`, schema/media tests; modify dependency/config files.

**Interfaces:** `openDatabase(path: string): DatabaseHandle`; `putMedia(input: AsyncIterable<Uint8Array>, mode: IngestMode): Promise<MediaRecord>`; tables for users/sessions/invites/projects/members/assets/variants/board_items/reactions/deletion_requests/trash/snapshots/audit/ingest/share_tokens/commands/projection_events.

- [ ] Test migration, WAL/restart survival, exact hash reuse, and temp cleanup.
- [ ] Run focused tests and verify failure.
- [ ] Implement Drizzle migrations and disk CAS; SQLite stores metadata, not image bytes.
- [ ] Verify one physical CAS object can serve multiple board references.
- [ ] Check in migrations and recovery notes.

### Task 3: Auth, campaigns, ingest state machine, and HTTP commands

**Files:** Create `apps/server/src/{auth,projects,ingest,commands}/`; tests for auth, ingest, authorization; extend shared contracts.

**Interfaces:** `authorize(request, capability): Promise<Actor>`; `createIngestJob(actor, input): Promise<IngestJob>`; `executeCommand(actor, command): Promise<CommittedEvent>`; URL states `source_only | fetching | media_ready | failed`.

- [ ] Test lead bootstrap/invites, client add-only, task-giver limits, project scope, failed URL persistence/retry, and command idempotency.
- [ ] Run focused tests and verify failure.
- [ ] Implement scrypt sessions, hashed one-use invites, hashed share tokens/guest IDs, role matrix, campaign routes, ingest state machine, and authorized SQLite command transactions.
- [ ] Verify client cannot mutate placement/delete; task-giver cannot arrange/tag/delete; retry hydrates one card.
- [ ] Add Hono routes and actionable errors.

### Task 4: React canvas and durable board UI

**Files:** Create `apps/web/src/canvas/`, `features/assets/`, `features/projects/`, `features/trash/` and tests; modify web entry/styles.

**Interfaces:** `findFreePlacement(index: SpatialIndex, origin: Point, size: Size): Point`; `cameraToWorld`/`worldToScreen`; `selectVisibleItems(items, viewport): BoardItem[]`; `useBoardCommands()` submits server commands and never writes persistent Yjs directly.

- [ ] Test mixed-aspect center placement, no overlap, pointer-centered zoom, viewport culling, selection, and coordinate reconciliation.
- [ ] Run focused tests and verify failure.
- [ ] Implement camera, rbush index, virtualized HTML cards, paste/drop placement, detail panel, campaign switcher, trash/request actions, and reduced-motion styles.
- [ ] Browser smoke with mixed aspect ratios.
- [ ] Verify media bytes never come from localStorage and source-only cards disable copy.

### Task 5: Figma clipboard and extension outbox

**Files:** Create `apps/web/src/clipboard/` and tests; create `apps/extension/` WXT MV3 app, outbox, capture adapters; extend contracts.

**Interfaces:** `copyAssetToClipboard(asset: ClipboardAsset): Promise<CopyResult>` with feature detection and PNG conversion; `enqueueCapture(capture: Capture): Promise<OutboxEntry>`; `flushOutbox(): Promise<FlushSummary>`.

- [ ] Test PNG conversion, source-only rejection, denied clipboard, idempotent retry, and campaign/save-mode retention.
- [ ] Run focused tests and verify failure.
- [ ] Implement clipboard path and WXT extension with project switch, Shadow DOM overlay, bounded IndexedDB outbox, retries, and health badge.
- [ ] Smoke Chromium macOS/Windows × Figma Web/Desktop for one image.
- [ ] Document unsupported clipboard cases and recovery.

### Task 6: Realtime projection, presence, activity, and recovery

**Files:** Create `apps/server/src/realtime/` and tests; modify command service/contracts.

**Interfaces:** `projectCommittedEvent(event: CommittedEvent): void`; `authorizeRealtimeConnection(token, projectId): Promise<RealtimeActor>`; `recoverProjection(projectId): Promise<void>`; `publishActivity(event): void`.

- [ ] Test scoped auth, client direct-update rejection, presence expiry, committed broadcast, duplicate reconnect command, and commit-before-broadcast recovery.
- [ ] Run focused tests and verify failure.
- [ ] Implement Hocuspocus/Yjs campaign rooms, server-owned projection, awareness, activity, reconnect/revision handling, and user-scoped undo command path.
- [ ] Two-browser smoke: presence, upload activity, placement, vote, deletion request, lead approval.
- [ ] Document projection invariants and restart recovery.

### Task 7: Color retrieval, safety, backup, and motion polish

**Files:** Create `apps/server/src/color/`, `apps/web/src/features/search/`, `apps/web/src/motion/`, `ops/`, backup/self-host runbooks and tests.

**Interfaces:** `extractPalette(mediaPath): Promise<PaletteRecord>`; `searchByColor(query, tolerance, projectId): Promise<AssetId[]>`; `validateRemoteUrl(url): Promise<ValidatedUrl>`; motion tokens with reduced-motion fallbacks.

- [ ] Test color tolerance/project scope, SSRF/private redirect rejection, disk quota, recovery manifest, and reduced motion.
- [ ] Run focused tests and verify failure.
- [ ] Implement scalar SQLite color search first, URL safety, quotas, DB+media backup, supervisor/health runbook, and transform-only Motion polish. Evaluate sqlite-vec/PixiJS only after measurements.
- [ ] Run focused tests, `npm run build`, and documented local smoke.
- [ ] Record measured canvas/ingest results and dependency substitutions.

## Integration order

1. Task 1, then Task 2.
2. Task 3 after Task 2; Task 4 can begin against Task 1 contracts but integrates after Task 3.
3. Task 5 after Task 3 ingest contracts; Task 6 after Task 3 command/event contracts.
4. Task 7 after the vertical slice runs.

At most three workers; normally two. Shared contracts, dependency installation, and final integration have one owner. Workers skip builds/tests mid-flight; integration runs them after each wave.

## Verification commands

- `npm test`
- `npm run typecheck`
- `npm run build`
- `npm run smoke`

Run from the documented workspace root with isolated SQLite/media fixtures.
