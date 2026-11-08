# Design Vault — filtered synthesis

## Product invariant

Team campaign moodboard for designers, lead, task-giver, and clients. Save references from extension or paste/upload images. Keep source link plus cache when possible. Search primarily by campaign, source, metadata, and color. Select and copy into Figma. Client can view/add/heart/vote; client cannot edit layout or delete. Lead approves deletion. Campaigns remain reusable and can be archived. Server runs on an old laptop; SQLite is the initial DB.

## Highest-value improvements

1. **Durable media storage** — Move media out of `localStorage`; store files on disk and metadata in SQLite. Use content hashes to detect exact duplicates. Keep original/optimized/thumbnail variants without duplicating the physical source.
2. **Separate asset identity from board placement** — `assets` describes one cached file; `board_items` describes its project membership and x/y/size/z-order. Enables reuse and avoids storage duplication.
3. **Real infinite canvas foundations** — Camera transform, pointer-centered zoom, pan inertia, selection, keyboard parity, deterministic center-out placement, spatial index, viewport culling, and multi-resolution loading. Start with virtualized DOM; benchmark before escalating to PixiJS.
4. **Color retrieval** — Extract a small palette on ingest after resizing. Store a practical color representation and query by tolerance. Start with SQLite scalar columns; evaluate sqlite-vec only if measured scale needs it.
5. **Realtime presence first, shared mutation second** — Presence/activity/cursors are easy enough to add. Yjs/Hocuspocus is a candidate for shared canvas placement and snapshots, but permission checks remain server-owned.
6. **Safe deletion** — Request deletion for non-leads; lead approves. Soft-delete first, preserve placement, show trash, and delay physical purge until retention expires. Audit actor and timestamps.
7. **Extension reliability** — WXT/MV3, source-specific extractors, target-project quick switch, optimistic IndexedDB outbox, retries, and source attribution. Never block scrolling on server response.
8. **Figma handoff** — Keep stored format flexible, feature-detect clipboard types, convert to PNG for the safe path, and add a smoke matrix for browser × Figma Web/Desktop. Do not promise WebP/AVIF clipboard support.
9. **Anti-dump retrieval** — Exact/pHash duplicate warning, source/uploader/project tags, saved filter views, dim-and-halo filtering on the original canvas, stale/unused filters, and shortlist/curation later.
10. **Self-host safety** — Cloudflare Tunnel or Tailscale boundary, HTTPS, SQLite WAL, media backup separate from DB backup, automatic restart, disk quota, and health checks.
11. **Animation system** — Motion for UI gestures/shared transitions, GSAP only for complex view morphs, transform/opacity-first tokens, limited motion blur, and reduced-motion fallback. Animation is progressive polish, not canvas correctness.

## Proposed implementation boundary

### First vertical slice

- Vite/React SPA or current Next client, chosen after a measured WebSocket/server decision.
- Hono/Node API or equivalent persistent server.
- SQLite schema and migrations.
- Disk media CAS + thumbnail/optimized variant.
- Upload/paste and extension-compatible ingest endpoint.
- Campaign + board item + center-out placement.
- Virtualized infinite canvas with pan/zoom and culling.
- Basic auth/project roles and server-side add-only client sharing.
- Lead deletion queue + trash.
- Copy one asset to Figma using safe PNG clipboard path.

### Defer

AI style search, full Discord replacement, comments, voice, WARC/Wayback, Figma plugin, WebGL shader canvas, 100 user-selectable layouts, time-travel scrubber, batch multi-image clipboard, and elaborate particle effects.

## Decision still needed

Pick architecture approach before writing the design doc:

- **A — Clean split rewrite:** Vite SPA + Node/Hono + Hocuspocus/Yjs; best fit for persistent realtime, highest migration cost.
- **B — Incremental Next split:** keep current Next UI/build, add a separate Node/Hono/Hocuspocus server and SQLite/media layer; lower migration risk, retains Next overhead.
- **C — Minimal first vertical slice:** keep Next temporarily, build durable storage/canvas/API without realtime; fastest validation, delays shared editing and may create migration work.
