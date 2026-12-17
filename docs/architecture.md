# Kiến trúc Archiver

Tài liệu này mô tả đường chạy trong source hiện tại, không phải cam kết triển khai production. [Danh mục tính năng và quyền](features.md) phân biệt UI với API; [canvas runtime](canvas-runtime.md) giải thích engine canvas; [hướng dẫn mang canvas sang ứng dụng khác](canvas-port.md) mô tả ranh giới tái sử dụng.

## Monorepo và entrypoint

- [`apps/web`](../apps/web/package.json): React/Vite SPA, Reference Board, AI Studio, client API, IndexedDB upload outbox và realtime client. Entry của UI là [`main.tsx`](../apps/web/src/main.tsx).
- [`apps/server`](../apps/server/package.json): Hono API, SQLite, ingest và xử lý ảnh, Hocuspocus, workflow/assistant worker. Entrypoint là [`index.ts`](../apps/server/src/index.ts).
- [`apps/extension`](../apps/extension/wxt.config.ts): WXT Manifest V3 extension, popup, content script, background và outbox riêng.
- [`packages/contracts`](../packages/contracts/src/index.ts): kiểu TypeScript dùng chung cho command và AI Studio; định nghĩa kiểu không tự bảo đảm runtime có tính năng tương ứng.
- [`ops`](../ops/backup.ts): bootstrap, recovery và backup/restore. [`scripts/dev.ts`](../scripts/dev.ts) khởi động web và server workspace.
- [`src/app/page.tsx`](../src/app/page.tsx) và [`src/lib/storage.ts`](../src/lib/storage.ts) là một Next UI riêng dùng localStorage/mock. `npm run dev` ở root chạy supervisor cho `apps/web` và `apps/server`, không chạy Next UI này; không gộp dữ liệu hoặc hành vi của hai UI thành một sản phẩm.

```text
Web React/Vite ──HTTP──┐
Extension MV3 ──HTTP───┼──> Hono API ──> SQLite WAL
                       │         │          ├── board, auth, commands, jobs
                       │         │          └── workflows, tasks, runs, previews
                       │         ├──> image workers ──> disk CAS
                       │         └──> workflow worker ──> adapter provider (chưa nối ở entrypoint)
Web ──WebSocket────────┴──> Hocuspocus/Yjs projection + awareness
                                    │
                                    └── tín hiệu thay đổi; web đọc lại board qua HTTP
```

[`scripts/dev.ts`](../scripts/dev.ts) đặt mặc định đường dẫn dữ liệu tương đối root, chạy API và web thành hai child process. [`apps/web/vite.config.ts`](../apps/web/vite.config.ts) proxy `/api` và `/health` tới cổng API, `/realtime` tới cổng WebSocket trong môi trường dev. [`index.ts`](../apps/server/src/index.ts) mở database, tạo API với worker loop, rồi khởi động realtime **trong cùng process server**. Cổng mặc định là API `8787`, realtime `8788` và Vite `5173`. Realtime mặc định bind `127.0.0.1`; lời gọi `serve` của API không truyền hostname và Vite dev được cấu hình `--host 0.0.0.0`, vì vậy không được suy ra cả hai chỉ nghe localhost.

## Nguồn dữ liệu và state

[`db/client.ts`](../apps/server/src/db/client.ts) mở SQLite ở chế độ WAL, bật foreign key và busy timeout; [`db/migrate.ts`](../apps/server/src/db/migrate.ts) tạo bảng, chỉ mục và trigger khi ứng dụng khởi tạo. SQLite giữ dữ liệu canonical: tài khoản, project membership, campaign/brief/status, assets, board placement, reaction, trash, checkpoint, command, audit, ingest/upload queue cùng dữ liệu AI Studio. Xem [`db/schema.ts`](../apps/server/src/db/schema.ts) và migration vì một số bảng vận hành được tạo ngoài schema khai báo.

`asset` giữ metadata, trạng thái ingest, hash và biến thể; `board_item` là placement trong một campaign với tọa độ, kích thước, z-index, revision và trạng thái xóa. Nhiều asset/variant có thể tham chiếu cùng nội dung trên đĩa. Camera, selection và bộ lọc là state client; không phải canonical board layout. Chi tiết cách render và state transient xem [canvas-runtime.md](canvas-runtime.md).

Media bytes nằm ngoài database tại `MEDIA_DIR` (mặc định `data/media`), theo hash SHA-256, chia thư mục bằng hai ký tự đầu. [`ingest.ts`](../apps/server/src/ingest.ts) và [`media/cas.ts`](../apps/server/src/media/cas.ts) ghi CAS; `media_objects` và `asset_variants` lưu metadata/path. Một DB copy không bao gồm media bytes.

## Mutation, revision và đồng bộ

Các thao tác board đi qua HTTP, được xác thực, kiểm tra membership và capability ở server. [`board.ts`](../apps/server/src/board.ts) thực hiện command trong SQLite transaction; `commandId` đã dùng với cùng project, actor, loại và payload là retry idempotent, còn tái sử dụng cho nội dung khác bị `409`. Command thành công ghi `commands`, tăng revision project, ghi projection event và audit log. Một số thay đổi ingest và preview tăng revision/ghi state theo đường riêng, không nên coi mọi thay đổi là một command.

`expectedRevision` có thể bảo vệ toàn project; `move` và `update` còn kiểm tra revision từng item. Xung đột trả `409` để client tải lại thay vì ghi đè im lặng. Board HTTP trả snapshot hoặc delta có cursor ký theo project, actor, role, sequence và revision. Trigger [`db/migrate.ts`](../apps/server/src/db/migrate.ts) ghi `board_changes` cho placement, metadata/media, reaction và deletion request. Cursor không hợp lệ, sau restart, khác viewer/role, ngoài cửa sổ journal hoặc delta quá lớn dẫn đến snapshot đầy đủ. [`boardSync.ts`](../apps/web/src/boardSync.ts) chỉ merge delta trên cursor nền đúng; khi không chắc thì refresh.

Realtime không phải collaborative CRDT để ghi board: [`realtime.ts`](../apps/server/src/realtime.ts) phát Yjs map chứa revision và chữ ký trạng thái media chưa sẵn sàng, cùng awareness presence; kết nối được đặt `readOnly`. Client nhận tín hiệu rồi lấy dữ liệu có phân quyền qua HTTP. Ticket realtime có scope campaign, thời hạn 10 phút và nằm trong bộ nhớ process; khi kết nối/sync hoặc khi có thay đổi server kiểm tra lại session và membership. [`useRealtime.ts`](../apps/web/src/useRealtime.ts) dừng tương tác khi tab ẩn hoặc mất đồng bộ, lấy ticket mới và refresh khi kết nối lại; quyền bị thu hồi làm client rời session. Không xem awareness là audit log hoặc nguồn dữ liệu lâu dài.

## Đường đi media

### Upload và URL

Web đưa file vào IndexedDB outbox theo actor/project với `commandId` ổn định. Khi có board và quyền đang hoạt động, client gửi async upload. Server kiểm tra quyền và giới hạn kích thước, ghi bytes staging vào `data/media/.uploads`, tạo `asset`, `board_item`, `upload_queue` và command, sau đó trả chấp nhận; worker ảnh xử lý nền, có thể phát thumbnail sớm rồi cập nhật variants/status. Quyền được kiểm tra lại trước commit; không ghi đè placement đã được di chuyển, không phục hồi item đã trash. Sau restart, queue chưa lỗi được pump lại; item lỗi giữ staging để người upload hoặc lead retry khi quyền còn hợp lệ. Xem [`uploadOutbox.ts`](../apps/web/src/uploadOutbox.ts), [`main.tsx`](../apps/web/src/main.tsx), [`app.ts`](../apps/server/src/app.ts), [`uploadQueue.ts`](../apps/server/src/uploadQueue.ts).

URL tạo source-only card và ingest job trước; server tải nền và chuyển sang `fetching`, `media_ready` hoặc `failed`. HTML có thể cung cấp `og:image`/`twitter:image`; lỗi vẫn giữ source để retry. Startup khởi chạy lại các URL job thuộc trạng thái source-only, fetching hoặc failed khi remote cache được bật. Đây không phải lời hứa truy cập được ảnh yêu cầu login hay bypass hotlink. Xem [`ingest.ts`](../apps/server/src/ingest.ts).

### Kiểm tra, xử lý và phục vụ

- Giới hạn đầu vào là 25 MiB và 40 triệu pixel. [`image-worker.ts`](../apps/server/src/image-worker.ts) kiểm tra nội dung, decode, whitelist định dạng JPEG, PNG, WebP, AVIF/HEIF, GIF và SVG; SVG có kiểm tra nội dung hoạt động/tài nguyên ngoài. UI có thể cho chọn `.pdf`, nhưng validator hiện không liệt kê PDF là định dạng được hỗ trợ.
- Remote fetch chỉ nhận HTTP(S), không userinfo, chỉ cổng mặc định/80/443; giải DNS, từ chối các dải private, loopback, link-local và các địa chỉ không công khai theo bộ lọc, gắn địa chỉ đã chọn vào request, kiểm tra lại sau redirect, giới hạn redirect, thời gian và bytes. Đây là các rào chắn hiện có, không phải bảo đảm tuyệt đối trước mọi trường hợp SSRF. Nguồn: [`ingest.ts`](../apps/server/src/ingest.ts).
- Xử lý tạo `display`, `thumbnail`, các thumbnail 64/128/320 và palette màu. Chế độ `normal` giữ original; `optimize` không tạo original mới trừ khi đã có. Cache kết quả xử lý theo hash và phiên bản pipeline, xác minh blob cache trước khi dùng lại. Không có variant tên `optimized` riêng. Xem [`image-worker.ts`](../apps/server/src/image-worker.ts) và [`ingest.ts`](../apps/server/src/ingest.ts).
- Endpoint media kiểm tra project và board item, stream file, kiểm tra lại quyền, đặt `private, no-store`, `nosniff` và CSP sandbox; thumbnail batch cũng kiểm tra project. Xem [`app.ts`](../apps/server/src/app.ts) và [`thumbnails.ts`](../apps/server/src/thumbnails.ts).

`purge` trong command xóa placement cùng reaction/request/trash và từ chối khi placement còn nằm trong checkpoint. Nó không xóa row asset hay CAS object trong cùng thao tác; source hiện không chứng minh có garbage collector CAS tự động. Không xóa thủ công media chỉ vì một board item biến mất; xem backup, preview, variants và mọi reference trước khi xây dựng quy trình dọn dẹp. Nguồn: [`board.ts`](../apps/server/src/board.ts), [`backup.ts`](../ops/backup.ts).

## Auth và trust boundary

[`auth.ts`](../apps/server/src/auth.ts) xác thực session cookie hoặc bearer session, hash password bằng scrypt và lưu hash token; role hiệu lực được lấy từ `project_members`, guest bị giới hạn vào project của share. Share token có hạn và revoke; invite dùng một lần. Cookie là `HttpOnly`, `SameSite=Lax`, thêm `Secure` khi request là HTTPS; thời hạn session cấu hình hiện tại là 10 năm, cần xem xét theo chính sách vận hành. Extension pairing token là bearer credential riêng, hết hạn sau 30 ngày. [`app.ts`](../apps/server/src/app.ts) kiểm tra origin cho request không dùng Authorization, yêu cầu `X-Vault-Request: 1` với mutation và có rate limit. UI ẩn nút không thay thế server authorization.

HTTP bootstrap chỉ chấp nhận hostname loopback và chỉ hoạt động khi chưa có user; ưu tiên bootstrap CLI trên host. Kiểm tra hostname không thay thế network/ingress control: không expose hay proxy route bootstrap ra Internet. Xem [`app.ts`](../apps/server/src/app.ts), [`ops/bootstrap.ts`](../ops/bootstrap.ts). Phạm vi hành động của từng role ở [features.md](features.md#quyền-theo-campaign).

## Extension và offline boundaries

Extension giữ queue IndexedDB riêng trong background; web dùng outbox riêng theo actor/project. Sau xác nhận HTTP thành công mới xóa queue entry. Extension retry theo alarm/startup hoặc lệnh người dùng; mỗi item giữ ID làm `commandId`, nhưng cấu hình server/token hiện tại được dùng khi retry, do đó cần xử lý queue cũ trước khi đổi server hay tài khoản. Lưu bằng URL hoặc blob tùy đường capture, không luôn gửi cả hai. [`background.ts`](../apps/extension/entrypoints/background.ts), [`outbox.ts`](../apps/extension/utils/outbox.ts), [`vault.ts`](../apps/extension/utils/vault.ts).

Offline ở đây là lưu hàng đợi upload/save, không phải bản sao board chỉnh sửa offline hoặc đồng bộ CRDT hai chiều. Chỉ phía server sau khi nhận file async mới có staging và phục hồi công việc sau restart; dữ liệu còn trong trình duyệt không nằm trong backup server.

## AI Studio: luồng và giới hạn kết nối thực tế

Studio có UI assistant, workflow graph và preview gallery. Task được tạo từ brief và các asset cùng project; `createPlan` hiện được gọi **không có adapter**, nên plan và câu hỏi do nhánh mặc định trong code tạo, không phải kết quả model. Người tạo hoặc lead trả lời toàn bộ câu hỏi, duyệt đúng `planRevision`; server snapshot graph và enqueue generation job. Workflow có branch, revision và kiểm tra socket, input bắt buộc, chu trình, output và reference asset cùng project. Thay đổi graph chưa save không đi vào task. Xem [`Studio.tsx`](../apps/web/src/studio/Studio.tsx), [`planner.ts`](../apps/server/src/assistant/planner.ts), [`app.ts`](../apps/server/src/app.ts), [`workflow/graph.ts`](../apps/server/src/workflow/graph.ts).

Queue và worker lưu task/event/run/job; job có idempotency key, lease và heartbeat. Worker duyệt graph theo thứ tự topo, chỉ cho `ReferenceImage` dùng asset được gắn vào task hoặc output cùng task, lưu preview vào CAS khi adapter trả ảnh. `SaveToMoodboard` không tự ghi board trong worker: lưu preview là thao tác HTTP tường minh của người dùng, có lineage. Route save hiện ghi asset status `ready`, còn UI Studio lọc reference theo `media_ready`; không giả định preview đã lưu luôn có thể chọn lại làm reference trong Studio. Studio poll task đang hoạt động qua HTTP; kiểu sự kiện WebSocket trong [`contracts`](../packages/contracts/src/index.ts) không chứng minh workflow event stream được phát ở runtime. Nguồn: [`queue.ts`](../apps/server/src/workflow/queue.ts), [`worker.ts`](../apps/server/src/workflow/worker.ts), [`Studio.tsx`](../apps/web/src/studio/Studio.tsx), [`app.ts`](../apps/server/src/app.ts).

**Giới hạn quan trọng:** [`NineRouterClient`](../apps/server/src/ai/ninerouter.ts) và adapter interface tồn tại, nhưng [`app.ts`](../apps/server/src/app.ts) khởi động worker bằng `startWorker({ db: sql, mediaRoot })` mà không cung cấp adapter. Mặc định `generateImage` ném lỗi cấu hình, task bị chặn. Chỉ đặt biến môi trường cho client không tự nối nó vào worker. Code có xử lý provider báo `unknown_outcome`, nhưng reclaim lease hết hạn đưa job đã claim về pending mà không kiểm tra `provider_state`; không cam kết exactly-once hoặc không retry sau mọi crash. `ImageReview` hiện gửi prompt text nếu có adapter chat, không chứng minh đã phân tích pixels. [Assistant tools](../apps/server/src/assistant/tools.ts), [skill manifest](../apps/server/src/assistant/skills.ts) và [bộ tài liệu skill Ảnh](../skills/anh/SKILL.md) tồn tại độc lập; không coi chúng là agent tự động đang được route runtime gọi. [`worker.ts`](../apps/server/src/workflow/worker.ts), [`queue.ts`](../apps/server/src/workflow/queue.ts).

Task list/detail áp dụng giới hạn personal theo owner hoặc lead, nhưng route preview theo task và route preview media/save hiện chỉ kiểm tra project/AI role, không kiểm tra owner conversation. Vì vậy `personal` không nên được quảng bá là ranh giới bảo mật toàn diện cho preview. [`app.ts`](../apps/server/src/app.ts).

## Vận hành và phục hồi

- Đường dẫn, cổng, origin và giới hạn tài nguyên lấy từ `DATABASE_PATH`, `MEDIA_DIR`, `PORT`, `PUBLIC_ORIGIN`, `REALTIME_ADDRESS`, `REALTIME_PORT`, `REALTIME_PUBLIC_URL`, `ARCHIVER_MEMORY_MIB` và `ARCHIVER_METRICS`. Mức memory là budget thích ứng, không phải hard process limit. Xem [`app.ts`](../apps/server/src/app.ts), [`index.ts`](../apps/server/src/index.ts), [`resources.ts`](../apps/server/src/resources.ts). [`ninerouter.ts`](../apps/server/src/ai/ninerouter.ts) đọc `NINEROUTER_KEY`/`NINEROUTER_URL` khi có client, nhưng đường server mặc định chưa khởi tạo client đó.
- [`ops/backup.ts`](../ops/backup.ts) snapshot SQLite, thu path từ `media_objects` và `asset_variants`, hash/copy/xác minh file; restore vào path mới, kiểm tra checksum, `integrity_check` và manifest/reference. Backup không tự thu staging `.uploads` trong `upload_queue`: hoàn tất hoặc xử lý queue trước snapshot nếu muốn phục hồi các upload đó. Backup không bao gồm outbox trình duyệt. Mã backup không tự cung cấp encrypted offsite storage; backup mã hóa và diễn tập restore là việc vận hành riêng.
- [`ops/recover-admin.ts`](../ops/recover-admin.ts) là recovery local cho lead; thay mật khẩu cũng xóa session và extension token của user theo [`auth.ts`](../apps/server/src/auth.ts). Không ghi credential vào source, log, tài liệu hay backup chia sẻ.
- [Runbook local và recovery](runbook/local-development.md) có mẫu một service cho HTTP, realtime và worker, cùng hướng dẫn phục vụ SPA riêng. Reverse proxy/tunnel, HTTPS/WSS, sao lưu offsite và kiểm tra khôi phục phải được triển khai và xác minh riêng.
