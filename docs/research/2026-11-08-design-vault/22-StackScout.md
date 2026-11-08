# StackScout

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

### So sánh & Đánh giá các tầng kiến trúc cốt lõi

#### 1. Canvas Engine: tldraw SDK vs Konva vs PixiJS vs Virtualized DOM
* **tldraw SDK (v3.15+)**: Đầy đủ camera, pan/zoom, undo/redo, spatial index. **Bẫy giấy phép (License Trap)**: Mã nguồn dùng giấy phép độc quyền *tldraw license*; môi trường production bắt buộc mua license key thương mại (bản hobby miễn phí chỉ cho phi thương mại + bắt buộc watermark "Made with tldraw" và phải xin cấp phép). Nặng (>500KB bundle), kiến trúc tối ưu cho vẽ vector/whiteboard tự do thay vì quản lý thẻ ảnh moodboard.
* **react-konva / Konva (v9.3+)**: MIT. Canvas 2D. Quen thuộc, dễ ghép React (`<Stage>`, `<Layer>`), sẵn drag-drop, transform, z-index. Yếu điểm: Canvas 2D tốn CPU; giật lag khi render >1.000 ảnh nếu thiếu culling; nhúng DOM thật (nút tim, vote, input đổi tên, context menu) phải xử lý dạng overlay phức tạp.
* **PixiJS (v8.6+)**: MIT. WebGL / WebGPU 2D engine. Xử lý 10.000+ sprite ảnh mượt mà 60/120fps, GPU batching, texture caching, mipmap mượt. Yếu điểm: Low-level; phải tự dựng hệ thống camera pan/zoom và tương tác UI; cần mô hình 2 lớp: PixiJS vẽ ảnh nền + React DOM overlay cho UI tương tác.
* **Virtualized DOM Canvas (CSS Transform + `rbush` + `@use-gesture/react`)**: Tối ưu nhất cho moodboard ảnh. Ảnh moodboard không cần vẽ nét hay biến dạng pixel; chúng là các thẻ tương tác (chứa thẻ tag, nút thả tim, vote, xem chi tiết, sao chép sang Figma). Dùng CSS `transform: translate3d(...) scale(...)` với `will-change: transform`. Dùng `rbush` (R-tree spatial index) loại bỏ các thẻ nằm ngoài khung nhìn (viewport culling). DOM thuần giữ độ nét chữ 100%, animation CSS mượt, bắt sự kiện chuột/clipboard native.

#### 2. Runtime & Framework: Next.js vs Vite SPA + Hono
* **Next.js 16 (App Router)**: Thừa thãi cho app này. Không hỗ trợ persistent WebSocket server trong Route Handlers (bắt buộc dựng server Node.js rời hoặc monkey-patch `server.js`). SSR/RSC vô nghĩa vì canvas moodboard là client-side SPA 100%, người dùng bắt buộc đăng nhập, zero SEO. Gánh nặng Turbopack và hydration overhead.
* **Vite 6 SPA + Hono v4 (Node.js/Bun)**: Kiến trúc chuẩn cho desktop/web app cộng tác. Vite build bundle tĩnh siêu nhẹ. Hono chạy trên Node.js hoặc Bun, kiêm REST API, RPC type-safe, và tích hợp trực tiếp WebSocket server (Hocuspocus/Yjs). Chạy trên laptop cũ tốn <80MB RAM.

#### 3. Realtime & CRDT: Hocuspocus vs y-websocket
* **Hocuspocus (v4.8+)**: MIT. WebSocket backend chuẩn production cho Yjs (từ team Tiptap). Tích hợp sẵn hook xác thực (`onAuthenticate`), phân quyền (lead được xóa, client chỉ được thêm), hook lưu dữ liệu vào SQLite (`onStoreDocument`), quản lý awareness (con trỏ chuột, ai đang upload, ai đang vote), debounce ghi đĩa tự động.
* **y-websocket**: Server tham chiếu cơ bản của Yjs. Thiếu abstraction cho auth và database persistence; tự ghép nối dễ dính race-condition làm hỏng file CRDT.

#### 4. Database & ORM: Drizzle ORM vs Kysely
* **Drizzle ORM (v0.38+)**: Schema viết bằng TypeScript, migration tự động với `drizzle-kit`, zero runtime overhead, hỗ trợ native driver `better-sqlite3`, API quan hệ (`db.query`) nhanh và tiện.
* **Kysely (v0.27+)**: SQL query builder thuần túy, an toàn kiểu dữ liệu tuyệt đối. Tuy nhiên thiếu công cụ migration tự động và thiếu tầng quan hệ thực thể sẵn có, tốn công viết boilerplate.

#### 5. Extension Framework: WXT vs Plasmo
* **WXT (v0.21+)**: MIT. Dựa trên Vite. Tương thích Manifest V3 hoàn chỉnh, file-based entrypoints (popup, background, content scripts), HMR tức thì, đóng gói đa trình duyệt (Chrome, Firefox, Safari, Edge).
* **Plasmo**: Dự án chậm phát triển (dừng ở v0.90), nhiều lỗi tồn đọng với Manifest V3 mới và Vite.

---

### Bảng tổng hợp ~30 Thư viện & Công nghệ cốt lõi

| STT | Thư viện / Công nghệ | Phiên bản | Giấy phép | Tầng | Vai trò | Lý do phù hợp | Điểm đánh đổi | Mức độ hoàn thiện | URL |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Node.js** | v22 LTS | MIT | Runtime | Server runtime | Ổn định, hỗ trợ native SQLite, tương thích 100% C++ bindings (`sharp`, `better-sqlite3`). | Tốn RAM hơn Bun một chút. | Rất cao | https://nodejs.org |
| 2 | **Bun** | v1.2+ | MIT | Runtime (Alt) | Server runtime / Package manager | Khởi động cực nhanh, cài package tức thì, chạy script nhanh. | Hệ sinh thái native addon đôi khi cần kiểm tra kỹ tương thích. | Cao | https://bun.sh |
| 3 | **Vite** | v6.x | MIT | Frontend Tooling | Bundler & Dev server | HMR tức thì, tối ưu client-side SPA, không overhead SSR. | Không có sẵn server-side rendering (nhưng app không cần). | Rất cao | https://vite.dev |
| 4 | **Hono** | v4.7+ | MIT | Backend Framework | HTTP / RPC / WebSocket API | Siêu nhẹ, router siêu tốc, type-safe RPC client cho frontend, chạy tốt trên Node/Bun. | Ít plugin "ăn sẵn" kiểu Django/Rails, cần tự ráp linh kiện. | Cao | https://hono.dev |
| 5 | **React** | v19.x | MIT | Frontend UI | Thư viện giao diện | Khai báo UI mạch lạc, quản lý state cây DOM tốt, hệ sinh thái component khổng lồ. | Cần kỹ thuật tối ưu re-render khi viewport thay đổi liên tục. | Rất cao | https://react.dev |
| 6 | **tldraw SDK** | v3.15+ | **Proprietary** (tldraw license) | Canvas Engine | Infinite Canvas có sẵn | Đầy đủ camera pan/zoom, shape system, undo/redo. | **Giấy phép độc quyền**: Cần license trả phí trong production; watermark bắt buộc; nặng. | Cao | https://tldraw.dev |
| 7 | **PixiJS** | v8.6+ | MIT | Canvas Engine | WebGL/WebGPU 2D Renderer | Chịu tải 10.000+ sprite ảnh 60fps, quản lý GPU texture và batching cực mạnh. | Low-level, phải tự dựng UI tương tác và hệ thống chọn/kéo thả. | Rất cao | https://pixijs.com |
| 8 | **Konva (react-konva)** | v9.3+ | MIT | Canvas Engine | Canvas 2D cho React | Khai báo React component (`Stage`, `Layer`), sẵn drag-drop và transform. | Giật lag khi vượt quá vài ngàn phần tử ảnh; tương tác DOM phải overlay. | Rất cao | https://konvajs.org |
| 9 | **rbush** | v4.0+ | MIT | Spatial Indexing | Chỉ mục không gian 2D | Thuật toán R-tree 2D tính toán bounding-box cực nhanh; lọc phần tử trong viewport trong <1ms. | Chỉ tính toán tọa độ, không can thiệp việc render. | Rất cao | https://github.com/mourner/rbush |
| 10 | **@use-gesture/react** | v10.3+ | MIT | Gesture Handling | Xử lý cảm ứng & chuột | Bắt cử chỉ pan, pinch-zoom, drag với quán tính mượt mà trên cả chuột lẫn trackpad/touch. | Cần gắn kèm logic clamp tọa độ và zoom limits. | Cao | https://use-gesture.pmnd.rs |
| 11 | **Yjs** | v13.6+ | MIT | Realtime / CRDT | Mô hình đồng bộ dữ liệu | CRDT hiệu năng cao nhất JS, tự giải quyết xung đột vị trí ảnh/vote/tag, hỗ trợ offline. | Kích thước tài liệu nhị phân phình to nếu lưu quá nhiều lịch sử chỉnh sửa. | Rất cao | https://yjs.dev |
| 12 | **@hocuspocus/server** | v4.8+ | MIT | Realtime Server | WebSocket server cho Yjs | Đóng gói sẵn auth hook, lưu trữ SQLite, quản lý presence/awareness, debounced flush. | Chạy dạng tiến trình Node.js độc lập (phù hợp server 24/7). | Cao | https://tiptap.dev/docs/hocuspocus |
| 13 | **y-indexeddb** | v9.0+ | MIT | Client Persistence | Lưu trữ offline tại trình duyệt | Lưu trạng thái Yjs doc vào IndexedDB trình duyệt; mở app là thấy moodboard ngay lập tức. | Cần cơ chế dọn dẹp cache IndexedDB khi đổi máy. | Cao | https://github.com/yjs/y-indexeddb |
| 14 | **better-sqlite3** | v11.8+ | MIT | Database Driver | Driver SQLite cho Node.js | Driver SQLite nhanh nhất hệ sinh thái Node.js; đồng bộ, không overhead mạng, tận dụng SSD. | Native C++ binding (cần toolchain khi build Docker/hệ điều hành khác). | Rất cao | https://github.com/WiseLibs/better-sqlite3 |
| 15 | **Drizzle ORM** | v0.38+ | Apache-2.0 | ORM | Type-safe SQLite ORM | Định nghĩa schema TS, migration tự động (`drizzle-kit`), relational queries tiện lợi, zero runtime. | Hệ sinh thái tài liệu đang phát triển nhanh, một số cú pháp bản mới đổi nhẹ. | Cao | https://orm.drizzle.team |
| 16 | **Litestream** | v0.5.16 | Apache-2.0 | Backup & Disaster Recovery | Sao lưu liên tục SQLite | Đọc SQLite WAL stream liên tục về S3/Cloudflare R2; RPO < 1s; tự phục hồi khi crash. | Yêu cầu SQLite chạy ở chế độ WAL mode. | Cao | https://litestream.io |
| 17 | **sharp** | v0.33+ | Apache-2.0 | Image Processing | Xử lý ảnh phía server | Xử lý resize, nén WebP/AVIF, xoay chiều ảnh qua libvips nhanh gấp 4-5 lần ImageMagick. | Thư viện C binary phụ thuộc nền tảng hệ điều hành. | Rất cao | https://sharp.pixelplumbing.com |
| 18 | **colord** | v2.9+ | MIT | Color Math | Xử lý & so sánh màu sắc | Siêu nhẹ (1.7KB), có plugin tính DeltaE (CIEDE2000) so khoảng cách màu sắc chính xác theo mắt người. | Cần nạp plugin LAB và Cspace để tính DeltaE. | Cao | https://github.com/omgovich/colord |
| 19 | **extract-colors** | v4.1+ | MIT | Color Extraction | Trích xuất bảng màu ảnh | Rút trích dominant colors từ buffer ảnh; phân bổ màu hài hòa, không kén ảnh. | Chạy tốn CPU nếu nạp ảnh gốc quá to (cần resize ảnh nhỏ trước khi rút). | Cao | https://github.com/creativestudio/extract-colors |
| 20 | **blurhash** | v2.0+ | MIT | Image Placeholder | Chuỗi mã hóa mờ ảnh | Tạo chuỗi string ~30 ký tự đại diện cho ảnh; client render canvas mờ tức thì trước khi ảnh tải xong. | Cần chút CPU client để decode canvas. | Cao | https://blurha.sh |
| 21 | **Better-Auth** | v1.1+ | MIT | Authentication | Xác thực & Phân quyền | TypeScript-first, hỗ trợ SQLite/Drizzle trực tiếp, sẵn quản lý session, đa role (lead, designer, client). | Thư viện mới nổi (thay thế thế hệ Lucia/NextAuth). | Đang phát triển mạnh | https://better-auth.com |
| 22 | **WXT** | v0.21+ | MIT | Extension Framework | Khung phát triển extension | Viết extension bằng Vite + React, Manifest V3 chuẩn, HMR mượt, tự xuất manifest đa trình duyệt. | Phụ thuộc vào công cụ của bên thứ ba thay vì viết manifest chay. | Cao | https://wxt.dev |
| 23 | **Zustand** | v5.0+ | MIT | State Management | Quản lý state UI cục bộ | Tối giản, không boilerplate, lưu state bộ lọc, modal, công cụ đang chọn ngoài phạm vi CRDT. | Cần phân định rõ cái gì thuộc Zustand (UI cá nhân) và cái gì thuộc Yjs (canvas chung). | Rất cao | https://zustand.docs.pmnd.rs |
| 24 | **Motion** (Framer Motion) | v12.x | MIT | UI Animation | Hoạt ảnh giao diện | Animation layout mượt, cử chỉ kéo thả, spring physics tự nhiên, hỗ trợ React 19. | Không tối ưu cho việc điều khiển timeline hoạt ảnh phức tạp dài vài giây. | Rất cao | https://motion.dev |
| 25 | **GSAP** | v3.12+ | Standard GSAP License (free) | Canvas / Complex Animation | Hoạt họa chuyển động cao cấp | Đỉnh cao về tùy biến bezier curve, motion blur, timeline chuỗi chuyển động chậm và mượt cho agency. | Bản nâng cao có license thương mại riêng; API dạng imperative. | Rất cao | https://gsap.com |
| 26 | **Tailwind CSS** | v4.0+ | MIT | Styling | CSS Utility framework | Động cơ Oxide siêu tốc, không cần file config js, cấu hình biến CSS native, bundle cực nhỏ. | Khác biệt cấu hình so với Tailwind v3. | Cao | https://tailwindcss.com |
| 27 | **Vitest** | v3.0+ | MIT | Testing | Unit & Integration testing | Tận dụng chung cấu hình Vite, thực thi test siêu nhanh, hỗ trợ mock API và SQLite in-memory. | Không kiểm tra được toàn diện giao diện kéo thả thật trên trình duyệt. | Cao | https://vitest.dev |
| 28 | **Playwright** | v1.50+ | Apache-2.0 | E2E Testing | Kiểm thử tương tác tự động | Giả lập thao tác kéo thả ảnh, zoom canvas, thả tim, paste vào Figma, kiểm thử extension. | Chạy nặng hơn unit test; cần cài đặt headless browser. | Rất cao | https://playwright.dev |
| 29 | **Cloudflare Tunnels (cloudflared)** | 2026.x | Apache-2.0 | Networking / Tunnel | Expose laptop cá nhân | Mở đường hầm bảo mật từ laptop cá nhân ra internet không cần mở port modem, kèm SSL và CDN. | Giới hạn dung lượng tải file đơn lẻ nếu qua proxy Cloudflare miễn phí (100MB). | Rất cao | https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/ |
| 30 | **Caddy** | v2.9+ | Apache-2.0 | Reverse Proxy / Static Server | Web server & Static file serve | Tự cấp chứng chỉ HTTPS, phục vụ file ảnh tĩnh cực nhanh trực tiếp từ ổ cứng laptop, proxy sang Hono. | Cần cấu hình file `Caddyfile` chuẩn. | Rất cao | https://caddyserver.com |

---

### Các hạng mục cải tiến kiến trúc hệ thống

1. **Virtualized DOM Canvas Architecture** — Thay thế CSS masonry bằng viewport vô cực ảo hóa kết hợp transform ma trận và R-tree | Cho phép hiển thị hàng ngàn ảnh tham khảo, zoom/pan mượt mà không vỡ DOM, thao tác thả tim/vote native | M | 5 | `rbush` (https://github.com/mourner/rbush) & `@use-gesture/react` (https://use-gesture.pmnd.rs)
2. **Yjs + Hocuspocus Realtime Collaboration** — Đồng bộ vị trí ảnh, con trỏ chuột, lượt vote và thả tim theo thời gian thực | Xóa bỏ xung đột dữ liệu giữa các designer, thấy trực tiếp đồng nghiệp đang kéo thả ảnh trên board | M | 5 | `@hocuspocus/server` (https://tiptap.dev/docs/hocuspocus) & `yjs` (https://yjs.dev)
3. **SQLite Engine với Drizzle ORM trên Laptop VPS** — Chuyển đổi toàn bộ lưu trữ từ localStorage trình duyệt sang file SQLite duy nhất trên máy chủ laptop | Loại bỏ giới hạn 5MB localStorage, lưu trữ vĩnh viễn hàng trăm ngàn metadata ảnh, query siêu tốc | S | 5 | `better-sqlite3` (https://github.com/WiseLibs/better-sqlite3) & `drizzle-orm` (https://orm.drizzle.team)
4. **Litestream Continuous Replication** — Streaming các thay đổi từ SQLite WAL trực tiếp lên Cloudflare R2 / S3 | Phòng ngừa mất dữ liệu khi laptop 24/7 gặp sự cố phần cứng hoặc mất điện đột ngột với RPO < 1s | S | 4 | `litestream` (https://litestream.io)
5. **Background Pipeline Nén Ảnh & Rút Màu với Sharp & Colord** — Nén ảnh WebP kép (gốc vs tối ưu) và trích xuất vector màu chuẩn CIEDE2000 | Tải ảnh cực nhanh, tiết kiệm băng thông ổ cứng, hỗ trợ lọc ảnh chính xác theo sắc độ màu thực tế | M | 5 | `sharp` (https://sharp.pixelplumbing.com) & `colord` (https://github.com/omgovich/colord)
6. **WXT Chrome Extension Thu Thập Đa Nguồn** — Extension click-to-save lưu đồng thời link gốc và cache ảnh về máy chủ | Giải quyết triệt để lỗi link Pinterest/Behance bị chết, lưu moodboard tức thì khi lướt web | M | 4 | `wxt` (https://wxt.dev)
7. **Better-Auth Role-Based Access Control** — Phân quyền chặt chẽ theo 3 cấp: Lead (xóa/duyệt), Designer (thêm/sửa), Client (chỉ xem/thêm) | Đảm bảo khách hàng không lỡ tay xóa tài sản thiết kế, giải quyết đúng quy trình phê duyệt của team | S | 4 | `better-auth` (https://better-auth.com)
8. **Blurhash Progressive Image Loading** — Tạo chuỗi ký tự mờ đại diện và render canvas tức thì khi tải moodboard | Tránh hiện tượng giật layout và khoảng trống trắng xóa khi lướt canvas vô cực chứa nhiều ảnh | S | 3 | `blurhash` (https://blurha.sh)
9. **Cloudflare Tunnel Zero-Trust Expose** — Kết nối an toàn từ laptop đặt tại nhà ra tên miền công khai qua tunnel | Tiết kiệm chi phí thuê VPS đắt đỏ, chạy ổn định 24/7 mà không cần IP tĩnh hay mở port router | S | 4 | `cloudflared` (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)
10. **Clipboard API Export sang Figma** — Chuẩn hóa payload nhị phân khi nhấn Ctrl+C để paste trực tiếp ảnh gốc vào canvas Figma | Phục vụ đúng thói quen cốt lõi của designer: nhặt ý tưởng từ moodboard ném thẳng vào Figma làm việc | S | 4 | MDN Clipboard API (https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_Item)
11. **Vite SPA + Hono Decoupled Architecture** — Thay thế Next.js cồng kềnh bằng cặp đôi Vite SPA cho client và Hono cho API/WebSocket | Tối ưu tài nguyên laptop cũ, WebSocket kết nối vĩnh viễn không bị ngắt quãng, build siêu nhẹ | M | 4 | `hono` (https://hono.dev) & `vite` (https://vite.dev)
12. **GSAP + Motion Animation System** — Thiết lập hệ thống chuyển động với custom cubic-bezier và quán tính mượt mà | Tạo trải nghiệm thẩm mỹ cao cấp cho agency thiết kế mà không gây tụt khung hình | M | 3 | `gsap` (https://gsap.com) & `motion` (https://motion.dev)

---

### Khuyến nghị Bộ Stack Tối Ưu (Recommended Coherent Stack)

* **Client Web App**: `Vite 6` + `React 19` + `Tailwind CSS v4` + `Zustand` (UI state) + `Motion/GSAP` (animation).
* **Canvas Engine**: **Virtualized DOM Canvas** điều khiển bởi `@use-gesture/react` (pan/zoom) và `rbush` (culling không gian 2D). Thẻ ảnh dùng thẻ HTML thật chứa đầy đủ tương tác (thả tim, vote, copy Figma, menu) mà không dính bẫy bản quyền thương mại của tldraw hay hạn chế tương tác DOM của Konva/PixiJS.
* **Realtime / CRDT**: `Yjs` (client) + `@hocuspocus/server` (Node.js backend) cho presence con trỏ chuột, live upload, và đồng bộ tọa độ thẻ ảnh tức thì.
* **Server & API**: `Node.js 22 LTS` + `Hono v4` chạy REST/RPC API kết hợp WebSocket trên cùng tiến trình.
* **Database & Persistence**: `SQLite` thông qua driver `better-sqlite3` + `Drizzle ORM`. Toàn bộ metadata, campaign, tag, phân quyền lưu vào file `.sqlite`; Yjs snapshot nhị phân lưu bảng riêng.
* **Lưu trữ & Xử lý tệp tin**: Ảnh lưu trực tiếp vào thư mục đĩa cứng laptop; `sharp` tự động tạo 2 phiên bản (Original vs Optimized WebP/AVIF) kèm chuỗi `blurhash`; `extract-colors` + `colord` trích xuất dominant colors và lưu mã LAB để tính toán độ tương đồng màu (DeltaE). `Caddy` làm web server phục vụ ảnh tĩnh trực tiếp từ đĩa với caching header chuẩn.
* **Browser Extension**: `WXT` (Vite-based, React, Manifest V3). Bắt sự kiện click chuột phải hoặc kéo thả ảnh trên web, gửi stream về Hono API.
* **Xác thực (Auth)**: `Better-Auth` với adapter Drizzle/SQLite, quản lý quyền hạn (Lead: full control; Designer: upload/vote/organize; Client: view/vote/add-only).
* **Vận hành & Sao lưu**: `Cloudflare Tunnels` trỏ tên miền về laptop mà không cần IP tĩnh; `Litestream` chạy ngầm đồng bộ WAL từng giây lên Cloudflare R2 (chi phí $0).

---

### Đánh giá: Có thực sự cần Rewrite hay tiếp tục phát triển trên Next.js?

**Kết luận kỹ thuật: BẮT BUỘC NÊN REWRITE (Tách riêng Vite SPA và Backend Hono/Node.js).**

**Lý do cốt lõi:**
1. **Xung đột kiến trúc WebSocket của Next.js**: Sản phẩm đòi hỏi realtime CRDT (Yjs, Hocuspocus, presence con trỏ chuột, cập nhật lượt vote và upload đồng thời). Next.js App Router được thiết kế cho kiến trúc serverless/stateless request-response; các Route Handlers không hỗ trợ duy trì kết nối WebSocket lâu dài. Việc ép Next.js chạy WebSocket đòi hỏi viết custom `server.js`, làm mất đi toàn bộ lợi thế tối ưu hóa của Next.js và gây lỗi xung đột với Turbopack.
2. **Next.js SSR hoàn toàn lãng phí cho Infinite Moodboard**: Ứng dụng là một bảng vẽ vô cực chạy hoàn toàn ở phía client (Client-Side Rendering 100%), yêu cầu đăng nhập nội bộ, zero nhu cầu SEO. SSR của Next.js chỉ làm phức tạp hóa vòng đời ứng dụng (lỗi hydration với các thuộc tính ngẫu nhiên, tọa độ màn hình và canvas), đồng thời làm nặng dung lượng build.
3. **Mã nguồn hiện tại chỉ là prototype giao diện**: Code hiện tại trong repo chỉ gồm một vài component giao diện cơ bản (`FilterBar`, `AssetCard`, `AssetLightbox`), lưu tạm chuỗi base64 vào `localStorage` (giới hạn 5MB và sẽ crash khi lưu nhiều ảnh), chưa hề có cơ sở dữ liệu thật, chưa có backend, chưa có canvas vô cực (hiện tại chỉ là CSS-columns masonry dạng danh sách dọc).
4. **Chi phí chuyển đổi cực thấp**: Việc tái cấu trúc sang `Vite SPA + Hono` chỉ mất chưa đầy một ngày vì các component UI hiện có hoàn toàn tương thích với React 19 và Tailwind v4 trên Vite. Bắt đầu với một kiến trúc sạch (clean architecture) gồm Vite + Hono + Hocuspocus + SQLite giúp hệ thống vận hành nhẹ nhàng, tiêu tốn ít hơn 150MB RAM trên chiếc laptop cũ 24/7 và loại bỏ hoàn toàn các lỗi nghẽn kiến trúc về sau.

---

### Top 5

1. **#1. Virtualized DOM Canvas với `rbush` & `@use-gesture/react`** — Giải quyết cốt lõi hiển thị bảng moodboard vô cực mượt mà với hàng ngàn ảnh, tương tác thẻ native, không tốn phí bản quyền như tldraw SDK.
2. **#2. Yjs + Hocuspocus Realtime Collaboration** — Cung cấp hạ tầng cộng tác thời gian thực chuẩn mực cho team thiết kế, đồng bộ tức thì vị trí ảnh, cursor presence và tránh xung đột dữ liệu.
3. **#3. SQLite (`better-sqlite3`) + Drizzle ORM kết hợp Litestream** — Chuyển từ localStorage 5MB sang lưu trữ vĩnh viễn trên laptop 24/7, query siêu tốc, tự động sao lưu từng giây lên R2 chống mất dữ liệu khi mất điện.
4. **#5. Pipeline xử lý ảnh Sharp & Colord DeltaE** — Tự động nén WebP/AVIF đa chế độ và lập chỉ mục màu sắc chuẩn cảm nhận mắt người, đáp ứng đúng tính năng tìm kiếm cốt lõi của sản phẩm.
5. **#11. Chuyển đổi từ Next.js sang Vite SPA + Hono Backend** — Loại bỏ gánh nặng SSR vô nghĩa, hỗ trợ kết nối WebSocket vĩnh viễn ổn định cho Yjs và tối ưu tuyệt đối tài nguyên cho máy chủ laptop cũ.
