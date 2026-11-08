# VersionTrash

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **UndoManager Scoped per User (trackedOrigins)** — Tách undo/redo stack riêng cho từng client theo Yjs transaction origin | Tránh xóa nhầm thao tác của designer khác khi cùng xếp moodboard realtime | M | 5 | Y.UndoManager: https://docs.yjs.dev/api/undo-manager

2. **Soft-Delete Tombstone với trạng thái `deleted_at`** — Đánh dấu xóa asset trong CRDT map và SQLite thay vì gỡ node tức thì | Giữ asset ID không bị gãy tham chiếu trên canvas người khác, cho phép hoàn tác tức thời | S | 5 | Litestream: https://litestream.io

3. **Pending Deletion Queue cho Lead phê duyệt** — Designer yêu cầu xóa chỉ gắn cờ `pending_delete`, chờ lead duyệt | Đảm bảo đúng luật sản phẩm: chỉ team lead được duyệt xóa asset khỏi moodboard | M | 5 | Yjs Y.Map: https://github.com/yjs/yjs

4. **Trash Bin View với bộ lọc Campaign & Designer** — Modal/drawer chứa danh sách asset đã xóa kèm metadata ai xóa, ngày xóa | Designer hoặc lead tìm lại ngay ref bị xóa nhầm mà không cần lục raw database | M | 4 | Radix UI Dialog: https://www.radix-ui.com/primitives/docs/components/dialog

5. **Retention Window Auto-purge 30 ngày (SQLite Cron/Job)** — Tự động xóa vĩnh viễn asset và file thumbnail trên laptop VPS sau 30 ngày | Giải phóng dung lượng ổ cứng giới hạn của laptop chạy 24/7, tránh phình dữ liệu rác | S | 4 | node-cron: https://github.com/node-cron/node-cron

6. **CRDT Snapshot Checkpointing (Y.snapshot)** — Lưu nhị phân state vector và delete set định kỳ vào bảng SQLite `snapshots` | Tạo checkpoint nhẹ cân phục vụ time-travel mà không tốn RAM sao chép cả asset | M | 5 | Y.Snapshot: https://docs.yjs.dev

7. **Ghost Preview khi Revert (Framer Motion Opacity Diff)** — Chiếu layer bóng mờ vị trí cũ của asset trước khi ấn nút xác nhận khôi phục | Giúp designer kiểm tra trước bố cục moodboard tại snapshot cũ mà không làm gián đoạn canvas hiện tại | M | 4 | framer-motion: https://motion.dev

8. **Selective Asset Restore từ Trash** — Khôi phục từng asset về đúng tọa độ `(x, y)` ban đầu hoặc nhảy về tâm viewport | Cho phép cứu đúng 1 reference cần thiết mà không phải rollback toàn bộ canvas | S | 5 | Yjs Y.Map: https://github.com/yjs/yjs

9. **Canvas Time-Travel Scrubbing Slider** — Thanh trượt mốc thời gian hiển thị lịch sử thay đổi board theo từng phiên làm việc | Giúp team review lại quá trình phát triển ý tưởng từ lúc doom-scroll đến khi chốt moodboard | L | 4 | Radix UI Slider: https://www.radix-ui.com/primitives/docs/components/slider

10. **Visual Bounding-Box Diffing giữa 2 Snapshot** — So sánh và tô viền xanh (thêm mới) / viền đỏ (bị xóa) trên các khối ảnh | Lead và client nhìn thấy ngay thay đổi sau một đêm designer gom ảnh mà không cần dò tay | L | 4 | jsondiffpatch: https://github.com/benjamine/jsondiffpatch

11. **Granular Action Coalescing trong Undo Stack** — Gộp nhiều vi thao tác kéo rê chuột (drag) trong 500ms thành một bước undo duy nhất | Designer bấm Ctrl+Z lùi đúng một bước di chuyển trọn vẹn thay vì nhảy giật từng pixel | S | 4 | Y.UndoManager captureTimeout: https://beta.yjs.dev/docs/api/undo-manager

12. **Cascade Soft-Delete gom cụm (Selection Grouping Delete)** — Xóa cả cụm ảnh được chọn cùng chung một `deletion_batch_id` | Khi khôi phục từ thùng rác, khôi phục nguyên cả cụm layout ban đầu chỉ bằng 1 click | S | 4 | SQLite Transactions: https://sqlite.org/lang_transaction.html

13. **Local Ephemeral Undo cho thao tác UI (Zundo/Zustand)** — Tách undo vị trí zoom/pan và chọn viewport cục bộ khỏi lịch sử canvas dữ liệu | Tránh biến thao tác cuộn màn hình thành rác lịch sử undo của board | S | 4 | Zundo: https://github.com/charkour/zundo

14. **Trash Bin Storage Quota & File Size Telemetry** — Hiển thị tổng dung lượng file đang nằm trong thùng rác và nút dọn dẹp khẩn cấp | Giúp lead kiểm soát không để laptop server cạn ổ cứng khi team quăng hàng loạt video/ảnh nặng | S | 3 | Fast-Folder-Size: https://github.com/simonewebdesign/fast-folder-size

15. **Audit Log ghi nhận người xóa và người khôi phục** — Lưu lại log user ID, timestamp, thumbnail URL vào bảng `activity_logs` | Tránh tranh cãi nội bộ khi ảnh moodboard bị mất hoặc đổi layout | S | 4 | Drizzle ORM: https://orm.drizzle.team

16. **Version Labeling & Milestone Tagging** — Cho phép đặt tên mốc lịch sử như "Moodboard Round 1 Review" hoặc "Chốt Client" | Dễ dàng tìm lại đúng concept đã trình diễn cho khách hàng thay vì mò theo timestamp | S | 4 | Yjs Y.Doc: https://github.com/yjs/yjs

17. **Client-Safe Redaction trong Time-Travel** — Ẩn các mốc draft nội bộ nháp hỏng khi client xem link chia sẻ | Giữ link client luôn sạch đẹp, bảo mật quy trình nháp nội bộ của team | M | 4 | José JWT: https://github.com/panva/jose

18. **Two-Stage Asset Deletion (Tách DB Tombstone và Disk Purge)** — Soft-delete chỉ cập nhật DB; file gốc chỉ xóa khỏi ổ cứng sau khi retention kết thúc | Đảm bảo khôi phục ảnh nguyên vẹn 100% không bị link chết hay mất dữ liệu gốc | S | 5 | Node.js fs/promises: https://nodejs.org/api/fs.html

19. **Conflict-Free Restore Re-placement (Tránh Overlap Tọa độ)** — Tự động tính toán đẩy nhẹ tọa độ nếu vị trí cũ của asset bị ảnh mới chiếm chỗ | Tránh tình trạng khôi phục ảnh bị đè lấp lên nhau khiến designer không thấy | M | 3 | rbush: https://github.com/mourner/rbush

20. **Offline-Resilient Trash Sync qua IndexedDB** — Đồng bộ trạng thái thùng rác vào IndexedDB cục bộ khi mạng chập chờn qua Cloudflare Tunnel | Designer thao tác xóa/hoàn tác mượt mà kể cả khi mạng tới laptop host bị ngắt | M | 4 | y-indexeddb: https://github.com/yjs/y-indexeddb

### Top 5
1. **1. UndoManager Scoped per User (trackedOrigins)** — Cốt lõi tránh xung đột tai hại khi nhiều designer cùng làm việc trên infinite canvas.
2. **3. Pending Deletion Queue cho Lead phê duyệt** — Ràng buộc quyền hạn sống còn theo đúng luật kinh doanh của sản phẩm: chỉ lead mới được duyệt xóa.
3. **2. Soft-Delete Tombstone với trạng thái `deleted_at`** — Bảo vệ tham chiếu dữ liệu CRDT không bị vỡ và cho phép hoàn tác tức thì.
4. **18. Two-Stage Asset Deletion (Tách DB Tombstone và Disk Purge)** — Giữ file nguyên bản trên laptop VPS phục vụ khôi phục, chỉ dọn dẹp vật lý khi hết hạn.
5. **6. CRDT Snapshot Checkpointing (Y.snapshot)** — Nền tảng kỹ thuật chuẩn Yjs để time-travel và restore canvas nhanh, nhẹ, không tốn bộ nhớ.
