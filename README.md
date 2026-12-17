# Archiver

Archiver là moodboard dùng chung cho team design: gom ảnh tham chiếu vào campaign, xếp ảnh trên canvas, tìm lại theo tên/tag/màu, review cùng team và copy PNG sang Figma. Archiver giữ nguồn khi có, media cache, vị trí ảnh và quyết định của team; không chỉnh pixel hay quản lý file Figma.

**Muốn lấy riêng canvas cho project khác?** Bắt đầu ở [Hướng dẫn port canvas](docs/canvas-port.md). Lõi nằm trong [`apps/web/src/canvas/`](apps/web/src/canvas/), không phải gallery Next.js ở [`src/app/`](src/app/). Có thể thay store và media adapter để giữ pan/zoom, selection, drag, auto-layout, focus và overview mà không mang theo tài khoản, role, invite/share hay quy trình review.

## Bản đồ tài liệu

| Tài liệu | Nội dung |
|---|---|
| [Kiến trúc](docs/architecture.md) | Workspace, SQLite và media CAS, luồng command/delta/realtime, ingest, extension, AI Studio |
| [Tính năng](docs/features.md) | Luồng sử dụng, quyền truy cập, giới hạn và tính năng phụ thuộc cấu hình |
| [Canvas và motion](docs/canvas-runtime.md) | Hệ toạ độ, input, Air Glide, DOM/Canvas 2D, focus và motion UI |
| [Hiệu năng](docs/performance.md) | Culling, thumbnail atlas/worker, media variants, bộ nhớ, queues và cách kiểm tra |
| [Port canvas](docs/canvas-port.md) | File cần lấy, hợp đồng store/media, phụ thuộc cần bỏ và checklist tích hợp |
| [Runbook local và recovery](docs/runbook/local-development.md) | Bootstrap, backup/restore, quy trình vận hành và lưu ý khi triển khai |

[PRODUCT.md](PRODUCT.md) và [DESIGN.md](DESIGN.md) ghi mục tiêu sản phẩm và hệ thiết kế. `docs/research/` và `docs/superpowers/` là nghiên cứu, spec và plan lịch sử; khi có khác biệt, đọc source/tests hoặc tài liệu hiện trạng ở trên.

## Tính năng chính

- **Reference Board:** canvas vô hạn, pan/zoom/pinch, fit/reset, chọn nhiều, kéo nhóm, nudge bằng bàn phím, chỉnh toạ độ qua Inspector và xem ảnh trong Focus. **Arrange images** hiện phía trên cụm zoom khi có ít nhất hai ảnh được chọn và có quyền chỉnh sửa. Xếp theo hàng, giữ kích thước, tránh ảnh ngoài nhóm kể cả ảnh bị ẩn bởi bộ lọc; không tự xếp lại khi upload.
- **Thu thập:** upload, kéo thả, paste, URL và browser extension. `normal` giữ bản gốc khi có thể, `optimize` dùng bản reference đã tối ưu. URL có thể vẫn là source-only hoặc failed khi không cache được. Web/extension có outbox; web upload async có thêm queue xử lý phía server.
- **Tìm và bàn giao:** lọc tên/tag/màu, xem metadata, heart/vote và copy một ảnh PNG qua Clipboard API. Không có contract multi-image clipboard hay Figma plugin.
- **Team workflow:** campaign, brief, tài khoản/invite, guest share, role theo project, activity, yêu cầu xoá → duyệt → trash/restore/purge. API có thêm checkpoint và clone. Server quyết định quyền; realtime không phải write API.
- **AI Studio:** giao diện assistant/task, node graph, branch, queue và preview. Repo có adapter 9Router, nhưng entrypoint hiện không truyền adapter vào đường planner/worker; không coi việc đặt API key là đủ để chạy AI generation end-to-end.

## Kiến trúc tóm tắt

- [`apps/web`](apps/web/): React/Vite SPA. DOM culling bằng RBush ở mức xem gần; Canvas 2D thumbnail atlas cho overview mật độ cao. Hai renderer dùng chung toạ độ, selection và hit-test. Camera có inertia/flight, motion blur tuỳ chọn và reduced-motion path.
- [`apps/server`](apps/server/): một entrypoint chạy Hono HTTP API, Hocuspocus WebSocket và worker loop. SQLite WAL giữ metadata, role, revision, queue và các state bền vững. Các command HTTP cập nhật SQLite; projection realtime và awareness báo thay đổi để client đọc lại.
- **Media:** Sharp xử lý ảnh và tạo biến thể; bytes nằm trong CAS trên disk theo SHA-256, SQLite giữ tham chiếu. Purge placement không phải garbage collector cho CAS; không giả định file vật lý tự bị xoá.
- [`apps/extension`](apps/extension/): WXT Manifest V3, nút Save trên các trang được hỗ trợ, context menu và IndexedDB outbox. Save từ content script gửi URL; context menu thử lấy blob. Upload blob và lưu URL là hai đường riêng, không phải lúc nào cũng giữ cả bytes và source URL.
- [`packages/contracts`](packages/contracts/): kiểu dùng chung, đặc biệt cho AI Studio/workflow. [`ops/`](ops/) và [`scripts/`](scripts/) chứa công cụ vận hành, dev và smoke.
- [`src/app/`](src/app/) ở root là gallery Next.js riêng dùng local storage; không phải SPA/server của `npm run dev` và không phải nguồn port canvas.

## Chạy local

Dùng **Node.js 22.12+** và npm theo yêu cầu dependency trong lockfile. SQLite và Sharp cần native binaries tương thích với môi trường Node.

```sh
npm ci
npm run dev
```

Mở `http://localhost:5173`. API dùng port `8787`, realtime dùng `8788`; Vite proxy `/api`, `/health`, `/realtime` trong dev. Debug riêng bằng `npm run dev:web` và `npm run dev:server`. Root dev script đặt đường dữ liệu tương đối repo; nếu chạy server riêng, đặt đường tuyệt đối cho `DATABASE_PATH` và `MEDIA_DIR` để tránh mở nhầm DB.

```sh
curl http://127.0.0.1:8787/health
```

Ở máy mới, dùng first-run bootstrap trên localhost hoặc CLI [`ops/bootstrap.ts`](ops/bootstrap.ts) trên host. Không expose route bootstrap ra Internet. Nếu không vào được tài khoản lead, xem [`ops/recover-admin.ts`](ops/recover-admin.ts) và runbook trước khi thao tác DB.

| Biến môi trường | Dùng cho |
|---|---|
| `PUBLIC_ORIGIN` | Origin web được phép; `npm run dev` mặc định `http://localhost:5173` |
| `DATABASE_PATH`, `MEDIA_DIR` | SQLite và kho media; với root dev mặc định `data/archiver.sqlite` và `data/media` |
| `PORT`, `REALTIME_PORT`, `REALTIME_ADDRESS` | Listener HTTP (`8787`) và realtime (`8788`, mặc định `127.0.0.1` cho realtime) |
| `REALTIME_PUBLIC_URL` | URL WebSocket mà browser kết nối; set WSS khi triển khai HTTPS |
| `ARCHIVER_MEMORY_MIB`, `ARCHIVER_METRICS` | Gợi ý ngân sách xử lý và bật metrics (`1`); không phải RAM ceiling cứng |
| `NINEROUTER_URL`, `NINEROUTER_KEY` | Cấu hình của adapter khi được ứng dụng truyền vào. Không đưa key vào client hoặc Git |

## Extension, deploy và dữ liệu

- **Extension:** `npm run build --workspace @archiver/extension`, load output Chrome MV3 từ `apps/extension/.output/`. Tạo pairing token trong Share, cấu hình server/project/ingest mode trong popup và cấp host permission. Kiểm tra riêng offline/retry trên Chrome; không chỉ dựa vào build.
- **Web/server:** build workspace, phục vụ `apps/web/dist` từ static host, định tuyến API và WebSocket đến listener phù hợp. Hono không phục vụ SPA trong entrypoint hiện tại. Dùng ingress HTTPS/WSS có cấu hình auth và firewall; không giả định dòng log localhost đồng nghĩa listener HTTP chỉ bind loopback.
- **Backup:** sao lưu SQLite cùng media được tham chiếu; SQLite riêng không đủ. Xử lý upload staging còn chờ/lỗi trước khi snapshot vì backup CAS không bao gồm `.uploads`. Restore vào path mới, kiểm tra checksum và integrity; xem [runbook](docs/runbook/local-development.md) cho lệnh và luồng offsite.

## Kiểm tra

```sh
npm run build --workspaces --if-present
npm run typecheck --workspaces --if-present
npm test
npx tsx scripts/smoke.ts
npx tsx ops/backup-smoke.ts
```

Đổi canvas nên chạy test hẹp trong [hướng dẫn port](docs/canvas-port.md), rồi xem bề mặt thật trên browser. Đừng coi unit tests là benchmark hoặc bằng chứng tương thích Figma. [Hiệu năng](docs/performance.md) ghi kịch bản đo riêng.

## Giới hạn và quyền sử dụng

- Clipboard phụ thuộc quyền và browser/OS/Figma đích; cần test trên môi trường sử dụng thật. UI có chỗ nhận PDF nhưng pipeline ảnh hiện không xem PDF là format hỗ trợ.
- Overview hiện dùng Canvas 2D, không có PixiJS/WebGL. Không có benchmark production công bố trong README.
- Chưa công bố license public. Xác nhận quyền tái sử dụng code và asset trước khi chuyển sang project khác; giữ source và attribution khi có thể.
