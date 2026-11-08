# DataLayer

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **Chuyển toàn bộ base64 sang local filesystem kèm hash-based CAS** — Lưu file ảnh tại disk thư mục theo SHA-256 (`/data/uploads/ab/cd/abcdef...`), DB chỉ lưu relative path, hash, metadata | Xóa bỏ giới hạn 5MB localStorage và chống lưu trùng khi designer kéo thả cùng reference | Effort: S | Impact: 5 | Node.js `fs/promises` + `crypto.createHash` (https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options)

2. **Drizzle ORM kết hợp better-sqlite3** — Dùng Drizzle ORM với driver better-sqlite3 thay thế JSON localStorage | Type-safe schema, zero-overhead sync query trên Node.js server, dễ migration, benchmark nhanh hơn Prisma/Kysely trên SQLite cục bộ | Effort: M | Impact: 5 | Drizzle ORM (https://orm.drizzle.team/docs/get-started-sqlite) + better-sqlite3 (https://github.com/WiseLibs/better-sqlite3)

3. **Cấu hình SQLite WAL mode & pragmas cho 24/7 laptop** — Kích hoạt `journal_mode = WAL`, `synchronous = NORMAL`, `busy_timeout = 5000`, `cache_size = -64000` | Ngăn chặn database lock khi nhiều client extension/web cùng upload và đọc canvas đồng thời | Effort: S | Impact: 5 | SQLite WAL Documentation (https://www.sqlite.org/wal.html)

4. **Persist Yjs CRDT update log vào SQLite (y-leveldb / custom SQLite persistence)** — Bảng `yjs_updates` lưu binary updates (`Uint8Array`) gom theo `doc_name`, định kỳ merge state vector | Đồng bộ realtime vị trí card trên infinite canvas đa người dùng, server crash không mất layout | Effort: M | Impact: 5 | Yjs Document Updates (https://docs.yjs.dev/api/document-updates) + y-websocket (https://github.com/yjs/y-websocket)

5. **Schema phân vùng Project & Campaign với Foreign Key Cascade** — Bảng `projects` làm root namespace, mọi `assets`, `canvas_nodes`, `tags` đều thuộc về `project_id` có index và ON DELETE CASCADE | Phục vụ trực tiếp quy trình làm việc theo Campaign của team, archive/xóa cả campaign dọn rác tức thì | Effort: S | Impact: 4 | Drizzle Relations (https://orm.drizzle.team/docs/rqb#declaring-relations)

6. **Lưu trữ Color Palette dưới dạng OKLCH/CIELAB và index 3D** — Trích xuất 3-5 dominant colors, lưu `L, a, b` dạng integer/real cột riêng hoặc vector 3D | Tìm kiếm tham chiếu theo dải màu trực quan, tính khoảng cách Delta-E chính xác hơn hex RGB hiện tại | Effort: M | Impact: 4 | Colord (https://github.com/omgovich/colord) + sqlite-vec (https://github.com/asg017/sqlite-vec)

7. **Bảng Canvas Nodes tách rời khỏi Asset Metadata** — Tách bảng `assets` (kho ảnh gốc) và `canvas_items` (`asset_id`, `project_id`, `x`, `y`, `scale`, `rotation`, `z_index`) | Một asset tái sử dụng ở nhiều board/moodboard mà không nhân bản dữ liệu, kéo thả mượt mà | Effort: S | Impact: 5 | Drizzle SQLite Schema (https://orm.drizzle.team/docs/sql-schema-declaration)

8. **Cơ chế Soft Delete hai tầng và Thùng rác (Trash Bin)** — Cột `deleted_at`, `deleted_by` trên `assets` và `canvas_items`, lead duyệt mới trigger cron hard delete sau 30 ngày | Bảo vệ tài nguyên moodboard khi thành viên vô tình ấn xóa hoặc client thao tác nhầm | Effort: S | Impact: 4 | SQLite Partial Indexes (https://www.sqlite.org/partialindex.html)

9. **Schema kiểm soát quyền và vai trò (RBAC) gọn nhẹ** — Bảng `users` (lead, designer, task-giver, client) + bảng `project_members` xác định role per-campaign | Chặn quyền xóa của client/designer ở tầng DB query, đáp ứng rule: chỉ lead duyệt xóa, client chỉ add | Effort: M | Impact: 4 | Lucia Auth / Oslo (https://lucia-auth.com/)

10. **Bảng Votes & Reactions đếm phân loại bằng composite unique key** — Bảng `reactions` (`id`, `asset_id`, `user_id`, `type`, `created_at`) với UNIQUE(`asset_id`, `user_id`, `type`) | Cho phép team thả tim, chấm điểm reference nhanh, tổng hợp score tự động bằng view hoặc trigger | Effort: S | Impact: 4 | SQLite Trigger Documentation (https://www.sqlite.org/lang_createtrigger.html)

11. **Canvas Snapshot & Version History theo block** — Bảng `canvas_versions` (`id`, `project_id`, `snapshot_json`, `created_by`, `version_number`) snapshot định kỳ hoặc khi có mốc quan trọng | Khôi phục toàn bộ vị trí layout moodboard khi xáo trộn mà không làm tăng dung lượng Yjs log vô hạn | Effort: M | Impact: 4 | Y.encodeStateAsUpdate (https://docs.yjs.dev/api/document-updates#document-updates-api)

12. **Bảng Link Cache lưu URL gốc, Wayback snapshot & Metadata** — Bảng `link_sources` (`id`, `asset_id`, `original_url`, `domain`, `http_status`, `cached_at`, `archived_url`) | Giữ xuất xứ reference Behance/Pinterest/Dribbble kể cả khi bài viết gốc bị xóa hoặc link hỏng | Effort: S | Impact: 4 | Drizzle Schema References (https://orm.drizzle.team/docs/foreign-keys)

13. **Lưu chất lượng kép: Original vs Optimized qua bảng media variants** — Bảng `asset_variants` (`asset_id`, `type` ['original', 'thumb_webp', 'blur_hash'], `file_path`, `width`, `height`, `byte_size`) | Giữ đúng chất lượng chọn lúc lưu (`normal` vs `optimize`), canvas zoom mượt nhờ thumbnail nhẹ | Effort: M | Impact: 5 | Sharp (https://github.com/lovell/sharp)

14. **BlurHash / ThumbHash lưu trực tiếp trong cột Asset** — Thêm cột `thumb_hash` VARCHAR(64) trong bảng `assets` | Render placeholder canvas tức thì trước khi ảnh từ server laptop tải xong, không giật layout | Effort: S | Impact: 4 | ThumbHash (https://github.com/evanw/thumbhash)

15. **Hệ thống Migration tự động Drizzle Kit** — Cấu hình `drizzle-kit migrate` chạy lúc khởi động server Node.js | An toàn nâng cấp cấu trúc bảng trên máy chủ laptop 24/7 mà không làm mất dữ liệu hiện hữu | Effort: S | Impact: 4 | Drizzle Kit (https://orm.drizzle.team/docs/get-started-sqlite#step-4---apply-changes-to-the-database)

16. **SQLite Full-Text Search (FTS5) cho metadata và tags** — Tạo FTS5 virtual table `assets_fts` đồng bộ tự động với bảng `assets` qua trigger | Tìm kiếm tức thì theo title, domain nguồn, note, tags của designer với tốc độ < 2ms | Effort: S | Impact: 4 | SQLite FTS5 Extension (https://www.sqlite.org/fts5.html)

17. **Cơ chế Litestream tự động sao lưu SQLite sang S3/Cloudflare R2** — Stream liên tục thay đổi WAL của SQLite lên cloud object storage miễn phí | Bảo vệ moodboard tuyệt đối tránh hư hỏng ổ cứng laptop cũ, khôi phục thảm họa trong vài giây | Effort: S | Impact: 5 | Litestream (https://github.com/benbjohnson/litestream)

18. **Lưu Ingest Queue & Tác vụ nền trong SQLite** — Bảng `ingest_jobs` (`id`, `url`, `status`, `quality_setting`, `error_message`, `retry_count`) xử lý worker nội bộ | Tránh nghẽn server laptop khi designer bulk-import hàng chục ảnh từ extension cùng một lúc | Effort: M | Impact: 4 | Better-sqlite3 transactions (https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md#transactionfunction---function)

19. **Bảng Audit Log cho hành động nhạy cảm** — Bảng `audit_logs` (`id`, `actor_id`, `action`, `target_type`, `target_id`, `created_at`) ghi vết duyệt xóa, restore | Lead theo dõi ai đã xóa/thêm ảnh, hỗ trợ giải quyết tranh chấp ý tưởng hoặc mất mát tài nguyên | Effort: S | Impact: 3 | SQLite Timestamps (https://www.sqlite.org/lang_datefunc.html)

20. **Lộ trình nâng cấp Postgres chuẩn bị sẵn (Postgres-ready schema)** — Viết schema Drizzle tuân thủ kiểu dữ liệu tiêu chuẩn (dùng integer timestamp, uuidv4/nanoid, tránh SQLite-specific hacks) | Sẵn sàng scale chuyển từ SQLite laptop sang Postgres/Supabase khi công ty cấp server riêng mà không cần viết lại ORM query | Effort: S | Impact: 3 | Drizzle Multi-dialect support (https://orm.drizzle.team/docs/overview)

---

### Top 5

- **1 (File system CAS thay base64)** — Giải quyết tận gốc lỗi tràn quota 5MB localStorage, cho phép lưu trữ hàng ngàn ảnh reference dung lượng cao.
- **2 (Drizzle ORM + better-sqlite3)** — Nền tảng type-safe, tốc độ sync cực nhanh, hỗ trợ transaction chặt chẽ thay thế hoàn toàn mock/storage.ts cũ.
- **7 (Tách Canvas Nodes khỏi Assets)** — Cốt lõi của kiến trúc infinite moodboard; cho phép 1 asset xuất hiện trên nhiều canvas/layout mà không trùng lặp data.
- **4 (Persist Yjs updates vào SQLite)** — Đảm bảo realtime multi-user mượt mà và không mất trạng thái canvas khi server laptop cũ khởi động lại.
- **17 (Litestream backup continuous)** — Yếu tố sống còn khi chạy 24/7 trên phần cứng không tin cậy (laptop cũ), tự động backup WAL lên S3/R2 zero-downtime.
