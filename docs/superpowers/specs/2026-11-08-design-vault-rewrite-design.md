# Design Vault rewrite — product and architecture design

## Status

Approved by owner in conversation: “duyệt làm đi”. Architecture A and the owner-reviewed builder defaults are authorized; implementation follows the written plan and its review gate.

## Intent

Build Design Vault as a shared, project-scoped moodboard for a design team. Designers collect visual references from Pinterest, Behance, Dribbble, clipboard, and local files; the team searches and reviews them; designers select references and copy them into Figma. The tool is not a Figma management system and does not edit images.

The product must preserve the speed and openness of doom-scroll collection without becoming an unsearchable dump. It must work for designers, a team lead, a task-giver, and clients sharing a campaign. It will initially run on a personal old laptop that stays online.

## Goals

- Organize references by project/campaign.
- Save a source URL and a local cached copy when saving through the extension or a pasted URL.
- Save pasted/uploaded files directly.
- Support `normal` storage and `optimize` reference storage without losing source metadata.
- Render an infinite moodboard with varied image aspect ratios, center-out placement, pan, zoom, selection, and useful keyboard behavior.
- Search by project, source, uploader, tags, date, votes, and extracted color; no AI style search in this scope.
- Let everyone heart and vote.
- Let clients view and add; clients cannot edit layout or delete.
- Designers may request deletion; only the lead approves deletion. Client and task-giver have no deletion capability.
- Preserve deleted content in trash and support restore/version checkpoints.
- Show realtime presence and activity: who is online, uploading, voting, or approving.
- Copy a selected reference into Figma through a safe clipboard path.
- Keep media and metadata durable outside browser storage.
- Provide an extension save path that stays responsive when the server is slow or offline.
- Add premium animation without blocking ingest or damaging canvas performance.

## Non-goals

- Figma-side asset management or a Figma plugin in the first implementation.
- Editing, cropping, color correction, or versioning the image pixels.
- AI semantic/style search.
- Replacing Discord with a full chat system.
- Voice notes, WARC/Wayback archival, headless-browser scraping, or arbitrary website protection bypasses.
- A user-configurable catalog of 100 layouts.
- Production-grade multi-region scale.
- Treating cached third-party images as licensed production assets; source attribution remains visible.

## Anti-goals

- Do not use localStorage as the source of truth for image files.
- Do not silently lose uploads when quota, network, or disk fails.
- Do not let client permissions be enforced only in the UI.
- Do not make slow cinematic animation delay extension saving.
- Do not build a canvas that looks impressive but cannot find an asset again.
- Do not introduce a second storage or state convention for features that belong in SQLite or the shared document.
- Do not promise direct WebP/AVIF clipboard compatibility without a browser/Figma smoke matrix.

## Product rules

### Roles

- **Lead:** full project control; approves/rejects deletion; manages sharing and restoration.
- **Designer:** adds, arranges, hearts, votes, searches, and requests deletion.
- **Task-giver:** edits the project brief, adds references, hearts, and votes; cannot arrange images, edit tags, request deletion, create checkpoints, archive, or manage sharing.
- **Client:** sees the shared project, adds references, hearts, and votes; cannot edit layout, metadata, or delete.

Role checks apply to HTTP mutations and realtime connection/document hooks. Presence data is ephemeral and never grants authority.

### Accounts and client identity — owner decision

- Team members use accounts and lead-issued invitations. A client uses a project-scoped bearer share link and chooses a display name; a client account is not required.
- Guest display names are attribution, not verified identity. A server-issued guest ID binds reactions to that share-link session. Do not use browser fingerprints.
- Builder proposal for review: initial lead is created using a local bootstrap command; team accounts use passwords hashed with Node's scrypt, opaque server-side sessions, and single-use hashed invite tokens. This avoids requiring a mail provider on the home server. Rate limiting, CSRF protection, secure HttpOnly cookies, and session revocation are required. Extension pairing uses narrowly scoped revocable tokens rather than extracting web session credentials.

### Asset and source behavior

- A file upload is an image asset.
- A URL save stores the normalized source URL, source domain, attribution metadata when available, fetch status, and cached media if retrieval succeeds.
- **Owner decision:** a failed URL cache still creates a durable source-only board card with source link, pending/failed state, visible error, and retry action. It remains searchable; image-copy is disabled until media exists. Retry updates that card rather than creating duplicates.
- Extension capture is preferred for content the user can already access. The product must show a clear failure when a site blocks capture; it must not default to spoofed headers or protection bypass.
- `normal` keeps the source-quality file where available and generates display variants.
- `optimize` stores an optimized reference variant; the original is not implied unless the user chose to preserve it.
- Exact duplicate detection uses content hash. Perceptual duplicate detection warns; it does not silently discard user input.

### Campaign and canvas behavior

- Project and campaign denote the same entity in this implementation; no extra parent hierarchy is introduced. A campaign owns board placements, while media blobs may be deduplicated across campaigns without granting cross-campaign access.
- **Owner decision:** deletion removes only the board placement in the current campaign after lead approval. Other campaigns and their placements remain untouched. Trash retains the placement and its asset reference; physical media can be purged only when no live, trash, retained checkpoint, or pending-ingest reference needs it.
- Default placement uses center-out spiral search with collision checks. It must be deterministic enough for concurrent adds and must not overlap existing items.
- The first canvas is a virtualized DOM canvas: real HTML image cards for accessibility and native interaction, CSS transforms for camera movement, spatial indexing and viewport culling for scale. PixiJS/WebGL is an escalation path only after a measured performance failure.
- A color-arrange mode may project assets into an OKLCh-inspired radial view, but it must not overwrite canonical user positions; it is a derived view.
- Archive makes a campaign read-only while preserving reuse and clone paths.

### Collaboration and history

- Realtime presence/activity is required for the first collaborative slice.
- **Owner decision:** SQLite is canonical for board placement as well as permissions, asset metadata, audit records, and media references. Yjs is a server-owned realtime projection, not a second writable authority.
- Every persistent command carries an idempotency ID and an expected item/board revision. The server authenticates and authorizes it, validates placement, and commits SQLite plus a sequenced event in one transaction. Only committed state is projected into the campaign Yjs document and broadcast. Direct client-origin Yjs document mutations are rejected; awareness is a separate allowed channel.
- Local drag feedback may be optimistic, but rejected/conflicting commands reconcile to the committed revision. Concurrent moves of the same item return an explicit conflict rather than silently overwriting. Concurrent inserts allocate collision-checked slots serially on the server. Reconnect loads the canonical revision and resends unacknowledged idempotent commands after permission checks.
- A crash between DB commit and broadcast is repaired from the persisted event sequence or a fresh SQLite projection. Yjs documents are reconstructible; SQL and Yjs are never dual-committed as equal authorities.
- Undo is user-scoped and submitted as another authorized command with revision checks. A designer's undo cannot bypass lead approval by deleting a just-added placement. Deletion is soft first; physical media purge follows the reference and retention rules.
- Builder proposal for review: trash is retained until the lead explicitly purges it; show age/bytes and a 30-day cleanup suggestion, not automatic deletion. Named checkpoints capture placement geometry, membership, groups, and placement deletion state, not permissions or pixels. Lead restore creates a new audited revision without rewinding permissions or destroying subsequent history; missing media is reported, never silently replaced.

### Figma handoff

- Copy uses the original or highest suitable stored variant, not the viewport thumbnail.
- Detect clipboard support at runtime. Convert WebP/AVIF to PNG when required by the target browser/Figma path.
- Initial acceptance covers one selected asset copied to Figma Web/Desktop in supported browsers. Multi-image clipboard, drag-to-Figma, SVG-native paste, and plugin import are separate experiments.

## Constraints

- Current repository is a small Next.js prototype with localStorage/base64 media and CSS-column masonry. Existing UI code is disposable where it conflicts with the new design.
- Selected approach is a clean split rewrite: Vite SPA + Node.js/Hono backend + Hocuspocus/Yjs.
- Initial persistence is SQLite plus media files on the old laptop.
- Cloudflare Tunnel or equivalent secure ingress is required before external client sharing. Direct router port exposure is not part of the design.
- SQLite backup and media backup are separate obligations.
- Package versions and licenses must be checked against current documentation and lockfile at implementation time.
- The extension must remain responsive while offline or while the laptop is unavailable.
- Accessibility and `prefers-reduced-motion` are required.

## Approaches considered

### A — Clean split rewrite — selected

Vite/React SPA, Node/Hono API, Hocuspocus/Yjs realtime service, SQLite/Drizzle/better-sqlite3, disk media CAS, WXT extension.

Tradeoff: highest initial migration work, but it matches a client-only infinite canvas, persistent WebSocket collaboration, and self-hosted long-running processes without preserving Next-specific server boundaries.

### B — Keep Next and add separate realtime server

Retain current Next UI/build; add independent Hono/Hocuspocus and SQLite/media services.

Tradeoff: lower immediate UI migration risk but leaves two application architectures and Next overhead. Rejected because the current UI is a small prototype and the new product is a substantial rewrite anyway.

### C — Keep Next and defer realtime

Build durable storage and canvas first, add collaboration later.

Tradeoff: fastest first screen, but risks baking single-user assumptions into board state and postpones a core team requirement. Rejected for the main build; a narrow spike is still allowed if a technical uncertainty blocks implementation.

## Selected architecture

```text
Browser SPA (Vite + React)
  ├─ UI state: Zustand or local reducer
  ├─ canvas: virtualized DOM + CSS transforms + rbush
  ├─ collaboration: Yjs + awareness
  └─ extension: WXT MV3 client

Old laptop server
  ├─ Hono HTTP API
  ├─ Hocuspocus WebSocket server
  ├─ SQLite WAL: Drizzle + better-sqlite3
  ├─ media worker: Sharp with bounded concurrency
  └─ /data/media CAS files: original/optimized/thumb variants

Ingress and recovery
  ├─ Cloudflare Tunnel or Tailscale boundary
  ├─ HTTPS/WSS only
  ├─ SQLite WAL backup (Litestream candidate)
  └─ independent encrypted media backup (restic/R2 candidate)
```

The builder may choose equivalent maintained libraries when current compatibility, license, or native-addon constraints make a listed choice unsuitable. The builder must record such changes in the implementation plan.

## Data boundaries

Core relational entities:

- `users`, `sessions`, `project_members`
- `projects` / campaigns with `active|archived` state
- `assets` with optional cached-media hash (absent for source-only cards), source URL, attribution, dimensions/colors when available, uploader, timestamps, and authorized campaign associations
- `asset_variants` with original/optimized/thumb paths and byte metadata
- `board_items` with project, asset, x/y, width/height, z-order, and placement metadata
- `reactions` / votes with unique actor-target constraints
- `deletion_requests`, `trash_items`, named snapshots, and `audit_logs`
- `ingest_jobs` for retryable URL/file processing
- share tokens stored hashed, scoped to project, with expiry/revocation/capabilities

Yjs mirrors committed collaborative board state and carries separate ephemeral awareness. Durable asset metadata, permissions, audit, canonical placements, command IDs, revisions, and the projection event sequence remain in SQLite. Guest/media reads check campaign association even when two campaigns share one physical CAS blob.

## Ingest flow

1. User or extension creates an ingest request with project, save mode, source metadata, and an idempotency key.
2. Client immediately records a local outbox entry and shows a pending card.
3. Server validates role, MIME/magic bytes, file-size quota, project membership, and source fields. A URL request first commits a source-only card and durable ingest job so a fetch failure cannot lose the reference.
4. Server streams media to a temporary file, computes SHA-256, deduplicates exact content, and creates variants with bounded image-processing concurrency. A failed file upload remains in the local outbox with an actionable error rather than being reported as saved.
5. Server extracts dimensions, thumbnail hash, and dominant colors from a resized representation.
6. Server commits media metadata, source-card hydration, placement, and sequenced activity transactionally; updates the server-owned Yjs projection from committed SQLite state.
7. Client distinguishes locally queued, source-only, media-ready, failed, and server-acknowledged states. It removes queued payloads only after durable acknowledgment or explicit user discard.

### Offline outbox — builder defaults for review

- Capture both the source URL/metadata and image bytes when permitted. If bytes cannot be captured, retain the URL with a source-only label; never claim a cached image exists.
- Persist target campaign and save mode with each queued entry. A bounded IndexedDB outbox checks available browser quota; exhaustion leaves the entry visibly unsaved instead of evicting older pending entries. Pending entries have no silent time-based expiry.
- Expired credentials pause upload for re-pairing. Revoked access or an archived target remains visible for user action; no silent reassignment to a different campaign. Retries reuse the ingest idempotency key.

## Security and reliability

- Share tokens are random, stored hashed, scoped, expiring, and revocable.
- Server checks capabilities for every mutation. Client add-only means POST asset is allowed; layout mutation and delete are rejected.
- Validate magic bytes, MIME, file size, SVG content, URL scheme, and redirect policy.
- Rate-limit share links and uploads; enforce disk quota with a visible error before disk exhaustion.
- Use SQLite WAL and bounded transactions. Do not claim media durability from SQLite backup alone.
- Run server processes under a supervisor with restart and health endpoints.
- Keep the laptop admin surface on a private network/Tailscale path where possible.
- URL caching must reject private/loopback/link-local/metadata-network destinations after DNS resolution and on every redirect, allow only HTTP(S), and cap bytes, redirects, decoded pixels, and processing time. Arbitrary proxying is not permitted.
- Builder defaults for review: current stable Chromium desktop on macOS/Windows is the initial extension and clipboard target; Figma Web and Desktop are separate smoke scenarios. Store PNG/JPEG/WebP/AVIF/GIF and sanitized SVG where supported by the chosen decoder. Do not drop animation silently. Start with a visible configurable 25 MiB file cap and bounded decoder pixel limits; exact image dimensions/quality and queue concurrency belong in the implementation plan.
- Recovery documentation must separately identify the DB checkpoint, included media set, encryption-key storage, restore order, and missing-media checks. No RPO/RTO, free storage, or FPS guarantee is made without measurement.
- Uploading/cursor/selection presence is ephemeral. Accepted add, vote/heart, lead approval, restore, archive, and share/revocation actions are durable attributed events. A failed upload is not broadcast as a successful asset addition.
- Builder defaults for review: only lead archives/unarchives; archived campaigns remain visible to existing authorized clients but reject every mutation. Clone creates an active campaign with copied placements and asset references, not members, share links, reactions, audit history, or checkpoints; creator becomes lead.

## Animation direction

Animation is layered after correctness:

- Motion for UI springs, gestures, shared-element inspect transitions, and reduced-motion variants.
- GSAP Flip only where a multi-card view morph genuinely needs timeline control.
- Transform/opacity first; no routine width/height/layout animation on large canvas collections.
- Candidate tokens: cinematic `cubic-bezier(0.77, 0, 0.175, 1)`, snap `cubic-bezier(0.23, 1, 0.32, 1)`, sheet `cubic-bezier(0.32, 0.72, 0, 1)`.
- Motion blur is optional and velocity-gated. It must be disabled under reduced motion and on measured slow devices.
- Signature moments: ingest placement, inspect open, Figma-copy confirmation, heart/vote pulse, and lead deletion confirmation. No animation on extension save acknowledgement beyond a tiny instant toast.

## Delivery slices

1. **Foundation:** new workspace/build, shared types, server health, SQLite migrations, disk media service, auth boundary.
2. **Durable ingest:** paste/upload/API, URL cache job, variants, dedupe, project/campaign, extension outbox contract.
3. **Canvas:** camera, center-out placement, viewport culling, selection, basic detail panel, copy-one-to-Figma.
4. **Permissions and safety:** role checks, client share, hearts/votes, deletion request/approval, trash, audit.
5. **Realtime:** Hocuspocus/Yjs campaign rooms, authenticated read-only document sync plus awareness, server-authorized SQLite commands, projection recovery, scoped undo, checkpoints.
6. **Polish:** color retrieval/arrange mode, saved filters, premium transitions, backup/deploy runbook, extension UI.

## Acceptance evidence required from builder

- New app starts locally with documented commands.
- SQLite migration creates the core schema and survives restart.
- Upload/paste survives reload and does not use localStorage for media.
- Duplicate exact file does not create a second physical media copy.
- Normal and optimize modes produce documented variants.
- Client mutation tests prove add succeeds and layout/delete mutations fail server-side.
- Non-lead deletion request and lead approval restore path work.
- Two browser sessions show presence/activity and a shared placement update.
- Canvas pan/zoom/placement works with mixed aspect ratios and preserves canonical coordinates.
- One selected asset copies through the safe clipboard path; unsupported formats show an actionable error.
- Backup and media recovery procedure is documented and exercised in a smoke scenario.
- Reduced-motion mode removes nonessential motion.
- Cached media access cannot cross campaign boundaries through guessed CAS paths, source URLs, or share tokens.
- A client cannot mutate canonical placements through a direct Yjs update, and guest name changes cannot change their server-issued actor ID.
- URL ingest failure persists the source card across restart; retry hydrates the same card.
- Projection recovery after a commit-before-broadcast crash produces the canonical SQLite board without duplicate inserts.

## Builder decisions left open

The builder may settle implementation-level details that do not change product behavior: exact folder layout, API naming, migration numbering, chosen equivalent UI primitives, queue implementation, and whether to keep a small compatibility page during the cutover. Any change to role behavior, source caching policy, data durability, Figma handoff contract, or first-slice scope must return to the owner.

## Review and execution

- Owner selected approach A and confirmed the five product decisions on accounts/client links, campaign-scoped deletion, restricted task-giver rights, source-only URL failure cards, and SQLite canonical state.
- Independent builder check ran using `9router/cx/gpt-6-luna`; remaining questions are resolved above or explicitly marked builder proposals/defaults for owner review.
- Owner approved this complete design in conversation before implementation planning. The implementation plan must now be reviewed before execution begins.
- After approval, create the implementation plan, then execute with `9router/cx/gpt-6-luna`, at most three concurrent workers (normally two). One integration owner owns shared contracts and dependency installation; independent agents own disjoint file sets and skip builds/tests mid-flight. Integration smoke and checks run after each integrated wave.
