# Research corrections and unresolved claims

Research reports contain useful directions but also unverified or overconfident statements. Do not promote these claims into requirements without a focused check.

## Architecture

- A Next.js app can coexist with a separate persistent WebSocket process. Replacing Next.js with Vite + Hono is an option, not a demonstrated requirement. The current prototype is small, so migration cost must be weighed against preserving working UI.
- Hocuspocus/Yjs provides synchronization primitives and awareness. Application authorization still MUST be enforced in HTTP endpoints and WebSocket hooks; CRDT presence is not a permission system.
- Yjs persistence and SQLite metadata/file storage are separate concerns. Backing up SQLite does not back up `/data/uploads`; media backup needs its own strategy.
- “<100 MB RAM”, “60/120 FPS”, “<2 ms for 1,000 assets”, “RPO <1 s”, and similar numbers are hypotheses until measured on target hardware and browsers.
- `sqlite-vec` native support, availability, and query shape need a spike before making it a dependency. A normal SQLite color-distance query may be enough for the first scale.
- Package versions in reports are snapshots, not lockfile instructions. Resolve current versions from package documentation before installation.

## Clipboard and Figma

- Do not assume WebP/AVIF can be written directly to the OS clipboard and pasted into every Figma surface. The safe path is feature-detecting `ClipboardItem` support and converting to PNG when required; direct WebP/AVIF support needs a real browser/Figma smoke test.
- Multi-image clipboard payloads and synthetic `DataTransfer` behavior are not guaranteed across Figma Desktop, Figma Web, browsers, and OSes. Treat multi-copy and drag-to-Figma as separate experiments.
- A Figma plugin is optional. The product boundary remains “copy/paste destination”, not Figma-side management.

## Sources and copyright

- Fetching or caching images from Pinterest, Behance, and Dribbble can violate site terms or creator rights. Store source URL and attribution; do not imply cached copies are licensed for production use.
- Do not use rotating user agents, spoofed referers, or bypass protections as a default product feature. Prefer extension-side capture of content the user is authorized to access, with clear failure states.
- Wayback/WARC/headless scraping suggestions are not in scope for the first build.

## Product boundary

- Client sees the shared project and may add, heart, and vote; client cannot edit layout or delete. A staging presentation may be useful, but “client sees only approved sections” contradicts the owner's explicit answer and is not assumed.
- AI style search is out of scope. Color retrieval, source, project, tags, date, uploader, and vote filters are in scope candidates.
- Comments, Discord replacement, voice notes, advanced presentation, and 100-layout configurability are later candidates, not MVP requirements.
- Animation MUST NOT slow the extension save path. It also MUST respect `prefers-reduced-motion` and preserve interaction clarity.
