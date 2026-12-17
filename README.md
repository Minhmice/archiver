# Archiver

> Không gian moodboard dùng chung cho team design: lưu reference từ web, sắp xếp theo campaign, tìm lại bằng metadata/màu sắc, review cùng team và copy ảnh sang Figma.

Archiver không phải công cụ quản lý Figma và không chỉnh sửa pixel ảnh. Figma là nơi nhận output cuối cùng; Archiver giữ ngữ cảnh, nguồn, cache, vị trí canvas và quyết định của team.

## Mục lục

- [Tổng quan](#tổng-quan)
- [Luồng làm việc](#luồng-làm-việc)
- [Quyền truy cập](#quyền-truy-cập)
- [Tính năng hiện tại](#tính-năng-hiện-tại)
- [Kiến trúc](#kiến-trúc)
- [Chạy local](#chạy-local)
- [Biến môi trường](#biến-môi-trường)
- [Extension](#browser-extension)
- [Backup và restore](#backup-và-restore)
- [Kiểm tra](#kiểm-tra)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Giới hạn hiện tại](#giới-hạn-hiện-tại)
- [Lộ trình](#lộ-trình)

## Tổng quan

Một campaign thường bắt đầu bằng việc designer doom-scroll Pinterest, Behance hoặc Dribbble. Archiver rút ngắn khoảng cách giữa lúc thấy một reference và lúc đưa nó vào Figma:

1. Lưu ảnh bằng extension, paste clipboard, kéo thả file hoặc nhập URL.
2. Chọn chế độ lưu:
   - `normal`: giữ bản gốc khi có thể, đồng thời tạo variant để hiển thị.
   - `optimize`: lưu bản reference đã nén để tiết kiệm dung lượng.
3. Ảnh xuất hiện trên infinite canvas quanh vị trí phù hợp, không chồng lên reference cũ.
4. Team có thể xem, thả tim, vote, lọc, di chuyển và review.
5. Client có thể thêm reference nhưng không thể phá layout hoặc xóa dữ liệu.
6. Designer chọn ảnh, copy bản PNG an toàn rồi paste sang Figma.

## Luồng làm việc

### Lưu từ web

Browser extension dùng Manifest V3 và WXT. Extension:

- Hiện nút Save trên ảnh ở Pinterest, Behance và Dribbble.
- Hỗ trợ context menu.
- Lưu source URL, metadata và blob ảnh khi browser cho phép.
- Giữ hàng đợi trong IndexedDB khi server tạm thời offline.
- Retry bằng `commandId` ổn định để không tạo bản sao khi request được gửi lại.
- Giới hạn 25 MiB mỗi item và 100 MiB cho outbox.
- Không bypass hotlink protection hoặc tự động giả mạo quyền truy cập website.

### Tải ảnh lên board

- Giới hạn 25 MiB mỗi ảnh và 100 MiB hàng chờ trên trình duyệt cho mỗi tài khoản. Ảnh chờ từ bản cũ không có thông tin tài khoản được giữ nguyên, không tự gửi lại.
- Sau khi máy chủ nhận ảnh, có thể tiếp tục xem board trong lúc xử lý. Nếu máy chủ khởi động lại, ảnh đã nhận sẽ được xử lý tiếp. Người tải lên hoặc trưởng nhóm có thể thử lại ảnh lỗi khi quyền tải lên còn hiệu lực.
- Hoàn tất hoặc xử lý các ảnh lỗi trong hàng chờ trước khi nhân bản campaign.

### Lưu URL

URL được lưu thành source-only card trước. Server xử lý cache ở background:

- `source_only`: có link nhưng chưa có media.
- `fetching`: đang tải/cache.
- `media_ready`: đã có variant hiển thị.
- `failed`: cache thất bại, vẫn giữ link và cho phép retry.

URL cache chặn scheme không an toàn, redirect nguy hiểm, địa chỉ private/loopback/link-local, file quá lớn và ảnh vượt giới hạn pixel.

### Canvas

Canvas dùng HTML thật thay vì bắt đầu bằng WebGL:

- CSS transform cho camera.
- Zoom theo vị trí con trỏ.
- Pan bằng pointer/trackpad.
- Multi-select và multi-drag.
- `rbush` để culling theo viewport.
- Ảnh tải lên được đặt ở chỗ trống gần điểm thả theo hàng hoặc cột, có kiểm tra va chạm.
- Thumbnail/display/original theo mức zoom và thao tác.
- Vị trí canonical nằm trong SQLite; chế độ sắp xếp dẫn xuất không ghi đè layout thủ công.

PixiJS/WebGL chỉ là phương án nâng cấp sau khi benchmark cho thấy virtualized DOM không đủ.

### Copy sang Figma

Archiver tải variant phù hợp, kiểm tra Clipboard API và chuyển đổi sang PNG khi cần. Không giả định WebP/AVIF được ghi trực tiếp vào clipboard trên mọi browser/Figma surface.

Luồng multi-image clipboard, drag-to-Figma và Figma plugin chưa phải contract hiện tại.

## Quyền truy cập

| Vai trò | Có thể làm | Không thể làm |
|---|---|---|
| Lead | Quản lý campaign, invite, share, sắp xếp, brief, heart, vote, duyệt xóa, restore, archive, checkpoint, purge | — |
| Designer | Thêm, di chuyển, cập nhật metadata, brief, heart, vote, yêu cầu xóa | Duyệt xóa, quản lý quyền |
| Task-giver | Sửa brief, thêm reference, heart, vote | Di chuyển, sửa tag, yêu cầu xóa, archive, share |
| Client | Xem, thêm reference, heart, vote | Sửa layout/metadata, xóa, duyệt xóa |

Quyền được kiểm tra ở server. UI chỉ là lớp hiển thị; client không thể gửi mutation layout/delete hợp lệ bằng cách gọi API trực tiếp.

### Authentication

- Team member dùng account và lead-issued invite.
- Client dùng project-scoped share link, nhập display name, không cần account.
- Session dùng cookie HttpOnly.
- Share token được hash, có expiry và có thể revoke.
- Bootstrap HTTP chỉ cho phép hostname localhost; deployment public dùng CLI local.

## Tính năng hiện tại

- Campaign/project switcher.
- Auth, first-run lead bootstrap, invite và guest share.
- Light UI theo `DESIGN.md`: chrome trắng, canvas xám nhạt, một màu xanh `#0052ff` cho hành động chính; animation có chủ đích (copy-to-Figma, drop-in, tab trượt, dialog/toast).
- Infinite canvas, pan, zoom, culling, selection, center-out placement.
- Upload file, paste ảnh, nhập URL.
- `normal` / `optimize` ingest.
- SQLite metadata và disk media CAS SHA-256.
- Original, optimized, display và thumbnail variants.
- Palette màu cơ bản từ ảnh để lọc.
- Search theo tên/tag và color filter.
- Inspector:
  - source URL
  - uploader
  - ngày tạo
  - dung lượng
  - màu trích xuất
  - heart/vote
  - tag/name
  - copy PNG
- Client share và add-only behavior.
- Deletion request, lead approval, trash, restore và purge.
- Named checkpoints.
- Activity feed.
- Yjs/Hocuspocus read-only projection, presence và realtime status.
- Browser extension với offline outbox.
- SQLite/media backup và restore verification.
- Reduced-motion fallback.

## Kiến trúc

```text
Browser
├── Vite + React SPA
├── UI state + camera state
├── Virtualized DOM canvas
├── Yjs awareness / read-only projection
└── WXT Manifest V3 extension

Old laptop / self-host server
├── Hono HTTP API :8787
├── Hocuspocus WebSocket :8788
├── SQLite WAL
├── Drizzle schema + better-sqlite3
├── Sharp image pipeline
└── data/media/ SHA-256 content-addressed files

External ingress
└── Cloudflare Tunnel or equivalent authenticated HTTPS/WSS boundary
```

### Source of truth

SQLite là nguồn chính cho:

- users, sessions và project membership;
- campaign/project;
- asset metadata và media references;
- board placement, revision và deletion state;
- reactions, commands, audit logs;
- ingest jobs và checkpoints.

Yjs chỉ phát projection realtime và awareness. Client không được ghi persistent Yjs state trực tiếp.

### Media storage

SQLite không chứa image bytes. File nằm trên disk theo hash:

```text
data/media/
└── ab/
    └── cdef...hashed-content
```

Exact duplicate dùng chung physical object. Campaign deletion chỉ xóa board placement; media chỉ được purge khi không còn live/trash/checkpoint/ingest reference.

## Chạy local

### Yêu cầu

- Node.js 20+.
- npm.
- SQLite-compatible native dependencies cho môi trường Node hiện tại.

### Cài dependency

```sh
npm install
```

### Chạy local

```sh
npm run dev
```

Lệnh này khởi động API tại `http://127.0.0.1:8787`, realtime tại `ws://127.0.0.1:8788` và web tại `http://localhost:5173`.

Khi cần debug riêng từng service, dùng `npm run dev:server` và `npm run dev:web` ở hai terminal.

Vite proxy `/api`, `/health` về API local và proxy WebSocket `/realtime` tới Hocuspocus.

### Kiểm tra health

```sh
curl http://127.0.0.1:8787/health
```

### Bootstrap lead

Khuyến nghị dùng CLI trên máy host:

```sh
 npx tsx ops/bootstrap.ts data/archiver.sqlite "Local Lead" lead@example.invalid 'use-a-local-password-at-least-8-chars'
```

HTTP bootstrap chỉ dành cho first-run local compatibility. Không port-forward hoặc expose endpoint này ra Internet.

## Biến môi trường

Ví dụ local:

```sh
PUBLIC_ORIGIN=http://localhost:5173
REALTIME_ADDRESS=127.0.0.1
REALTIME_PORT=8788
REALTIME_PUBLIC_URL=ws://127.0.0.1:8788
# Tùy chọn: hạ ngân sách xử lý ảnh, không phải giới hạn cứng cho bộ nhớ tiến trình.
# ARCHIVER_MEMORY_MIB=2048
# In chỉ số RAM, CPU, I/O, độ trễ event loop và thời gian chờ upload.
# ARCHIVER_METRICS=1
DATABASE_PATH=data/archiver.sqlite
MEDIA_DIR=data/media
PORT=8787
```

Deployment public:

```sh
PUBLIC_ORIGIN=https://vault.example.com
REALTIME_PUBLIC_URL=wss://realtime.vault.example.com
```

Không commit password, session token, Cloudflare credentials, restic password hoặc file `.env`.

## Browser extension

### Build

```sh
npm run build --workspace @archiver/extension
```

Output WXT nằm trong `apps/extension/.output/`. Load thư mục Chrome MV3 tương ứng trong `chrome://extensions` khi kiểm tra thủ công.

### Ghép extension

1. Đăng nhập Archiver.
2. Mở phần pairing token trong web app.
3. Copy token vào extension popup.
4. Nhập server URL và chọn campaign.
5. Chọn `normal` hoặc `optimize`.
6. Cấp host permission khi browser yêu cầu.

Extension không lưu credential trong source và không xóa queue item trước khi server xác nhận thành công.

## Backup và restore

SQLite backup và media backup là hai nghĩa vụ riêng.

### Tạo backup

```sh
npx tsx ops/backup.ts backup \
  data/archiver.sqlite \
  data/media \
  backups/archiver-$(date +%Y%m%d-%H%M%S)
```

Backup gồm:

- SQLite snapshot nhất quán.
- Manifest media được database tham chiếu.
- Byte size và SHA-256.
- Kiểm tra path traversal, file thiếu, file không regular hoặc file bị thay đổi.

### Restore

```sh
npx tsx ops/backup.ts restore \
  backups/archiver-YYYYMMDD-HHMMSS \
  /srv/archiver-restored/archiver.sqlite \
  /srv/archiver-restored/media
```

Restore:

- Chỉ ghi vào path mới.
- Từ chối overwrite.
- Chạy SQLite `integrity_check`.
- Kiểm tra media manifest/reference.
- Ghi restore manifest cạnh database.

### Offsite encryption

Dùng restic cho encrypted offsite backup. Không coi copy thường, zip thường hoặc base64 là encryption.

```sh
export RESTIC_REPOSITORY='s3:s3.amazonaws.com/example-archiver-backups'
export RESTIC_PASSWORD_FILE="$HOME/.config/archiver/restic-password"
chmod 600 "$RESTIC_PASSWORD_FILE"
restic init
restic backup backups/archiver-YYYYMMDD-HHMMSS --tag archiver
restic check
```

Test restore về path mới trước khi tin cậy backup production.

## Kiểm tra

### Build toàn workspace

```sh
npm run build --workspaces --if-present
```

### Typecheck

```sh
npm run typecheck --workspaces --if-present
```

### Test mặc định

```sh
npm test
```

### Product smoke

```sh
npx tsx scripts/smoke.ts
```

Smoke kiểm tra:

- Upload PNG thật bằng Sharp.
- Reload/reopen database.
- Duplicate command idempotency.
- Client share/add.
- Client bị từ chối move/update/delete.
- Source-only URL và failed cache state.
- Checkpoint.
- Trash/restore.

### Backup smoke

```sh
npx tsx ops/backup-smoke.ts
```

### Extension build

```sh
npm run build --workspace @archiver/extension
```

## Cấu trúc thư mục

```text
archiver/
├── apps/
│   ├── web/
│   │   ├── src/
│   │   │   ├── canvas/          # camera, placement, spatial index
│   │   │   ├── api.ts           # typed API client
│   │   │   ├── main.tsx         # app UI and canvas workflow
│   │   │   ├── uploadOutbox.ts  # IndexedDB upload queue
│   │   │   └── useRealtime.ts   # Hocuspocus awareness/projection
│   │   └── vite.config.ts
│   ├── server/
│   │   └── src/
│   │       ├── app.ts           # Hono routes and policy boundary
│   │       ├── auth.ts          # sessions, invites, roles, shares
│   │       ├── board.ts          # commands, placement, reactions, trash
│   │       ├── ingest.ts         # URL/file validation, Sharp, media cache
│   │       ├── realtime.ts       # Hocuspocus read-only projection
│   │       ├── db/               # SQLite schema, migrations, connection
│   │       └── media/            # content-addressed storage
│   └── extension/
│       ├── entrypoints/          # background, popup, content script
│       ├── utils/
│       └── wxt.config.ts
├── packages/
│   └── contracts/                # shared TypeScript primitives
├── ops/
│   ├── backup.ts
│   ├── backup-smoke.ts
│   └── bootstrap.ts
├── scripts/
│   └── smoke.ts
├── docs/
│   ├── research/                 # agent research archive
│   ├── runbook/
│   └── superpowers/
└── README.md
```

## Giới hạn hiện tại

- Clipboard path đã có safe PNG conversion nhưng compatibility matrix Figma Web/Desktop trên mọi browser/OS vẫn cần kiểm tra thủ công.
- Extension đã build production; cài và kiểm tra thủ công trên Chrome là bước vận hành riêng.
- Cloudflare Tunnel/systemd deployment cần cấu hình theo laptop thật.
- AI style search, Figma plugin, image editing, comments/chat thay Discord, WARC/Wayback và multi-region scale chưa thuộc scope.
- PixiJS/WebGL chưa được dùng mặc định; chỉ nâng cấp sau benchmark cho thấy DOM canvas không đủ.

## Lộ trình tiếp theo

1. Chạy extension thủ công trên Chrome và kiểm tra offline/retry.
2. Kiểm tra Clipboard API trên browser + Figma Web/Desktop thực tế.
3. Deploy trên laptop với systemd và Cloudflare Tunnel.
4. Chạy backup/restore định kỳ trên media volume thật.
5. Benchmark canvas với số lượng asset thật trước khi quyết định PixiJS/WebGL.
6. Chỉ sau đó mới cân nhắc comments, advanced presentation và Figma plugin.

## License

Chưa khai báo license public. Không sử dụng hoặc phân phối asset reference bên thứ ba như thể chúng đã được cấp license sản xuất; giữ source URL và attribution khi có thể.
