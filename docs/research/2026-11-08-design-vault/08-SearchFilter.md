# SearchFilter

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **SQLite FTS5 Full-Text Virtual Table** — Tích hợp SQLite FTS5 với BM25 ranking và porter/unicode61 tokenizer cho title, source URL, OCR text và manual tags | Tăng tốc tìm kiếm văn bản từ khóa tức thì trên laptop cá nhân chạy 24/7 thay vì scan JavaScript RAM | effort M | impact 5 | SQLite FTS5: https://www.sqlite.org/fts5.html

2. **Canvas Spatial Dimming & Match Halo** — Giữ nguyên vị trí ảnh trên moodboard nhưng giảm opacity (0.15) cho ảnh không khớp filter, kích hoạt border phát sáng/halo cho ảnh match | Bảo toàn không gian tư duy moodboard của designer không làm vỡ bố cục canvas | effort S | impact 5 | CSS Hardware Accelerated Filter / Canvas Culling

3. **Spatial "Frame-to-Results" Mini-Viewport Camera** — Tự động tính bounding box của tất cả kết quả khớp filter và animate camera lướt tới bao trọn cụm ảnh đó | Giúp designer tìm thấy ngay vị trí các cụm ảnh liên quan trong canvas vô tận mà không phải pan zoom thủ công | effort M | impact 4 | RBush 2D Spatial Index: https://github.com/mourner/rbush

4. **cmdk Palette với Multi-entity Scopes** — Tích hợp thư viện cmdk cho lệnh Cmd+K hỗ trợ gõ prefix filter trực tiếp như `@uploader:`, `#tag:`, `site:`, `project:` | Thao tác bằng phím siêu tốc cho designer pro, chuyển đổi bộ lọc không cần nhấc tay khỏi bàn phím | effort S | impact 5 | cmdk: https://github.com/pacocoursey/cmdk

5. **Client-side In-Memory MiniSearch Index** — Tạo search index cục bộ trong memory trình duyệt cho toàn bộ metadata của board hiện hành | Cho kết quả tìm kiếm và highlight spatial theo từng phím gõ dưới 5ms, không round-trip server | effort S | impact 4 | MiniSearch: https://github.com/lucaong/minisearch

6. **Source Site Auto-extractor & Domain Filter Pills** — Tự trích xuất domain (behance.net, dribbble.com, pinterest.com, x.com) từ URL nguồn và hiển thị filter chip kèm favicon | Designer thường nhớ nguồn cảm hứng theo nền tảng quen thuộc khi doom-scroll gom tư liệu | effort S | impact 4 | URL API native + Google Favicon API: https://www.google.com/s2/favicons

7. **Vote Count Range & Hearted-by-Me Facet** — Filter theo số lượt vote tối thiểu (VD: `votes >= 3`) hoặc chỉ lọc asset được Lead/Client phê duyệt | Designer và Lead nhanh chóng cô lập nhóm reference chất lượng cao nhất để chốt concept đưa vào Figma | effort S | impact 4 | Drizzle ORM filter operators: https://orm.drizzle.team

8. **URL State Sync qua nuqs** — Đồng bộ toàn bộ trạng thái query, tag, uploader, project và view state vào URL query parameters | Giúp gửi link search/filter chính xác cho teammate hoặc client xem đúng nhóm reference được lọc | effort S | impact 4 | nuqs: https://nuqs.dev

9. **Saved Views & Smart Filter Presets** — Lưu bộ lọc phức tạp (VD: "Client Approved + Behance + Warm Palette") thành Named View ghim ở thanh điều hướng | Tiết kiệm thời gian lọc lặp đi lặp lại qua các buổi review tiến độ dự án | effort M | impact 4 | LocalStorage / SQLite table `saved_views`

10. **Quick Filter Chips Bar với Dynamic Item Counts** — Hiển thị thanh tag/domain filter hiển thị kèm số đếm thời gian thực (VD: `Typography (12)`, `Dribbble (8)`) | Tránh trường hợp designer click vào bộ lọc rỗng không có kết quả | effort S | impact 3 | SQL `COUNT(*) GROUP BY` or MiniSearch faceted counts

11. **Canvas Spatial Heatmap / Density Radar** — Hiển thị bản đồ nhiệt (minimap radar) ở góc màn hình chỉ ra mật độ các ảnh khớp bộ lọc đang phân bổ ở khu vực nào | Designer bao quát được toàn bộ moodboard rộng lớn hàng nghìn pixel mà không bị lạc | effort M | impact 3 | Canvas 2D Minimap API

12. **Relative & Absolute Date Range Timeline Scrubber** — Bộ lọc ngày kết hợp preset nhanh (`Hôm nay`, `3 ngày qua`, `Tuần này`) và thanh trượt timeline chọn khoảng ngày upload | Tìm lại nhóm reference được cả team dồn dập paste trong một buổi brainstorming cụ thể | effort S | impact 3 | date-fns: https://date-fns.org

13. **Uploader & Role Avatars Filter** — Filter trực quan theo Avatar của thành viên (Lead, Designer A, Client) với badge nhận diện vai trò | Lead dễ dàng kiểm tra client đã nộp những reference nào, hoặc designer check lại ảnh mình đã lưu | effort S | impact 4 | Radix UI Avatar: https://www.radix-ui.com/primitives/docs/components/avatar

14. **Project / Campaign Switcher với Scope Isolation** — Dropdown đổi nhanh Project gán vào context tìm kiếm, hỗ trợ chế độ "All Projects" hoặc "Active Campaign" | Giữ reference tách biệt giữa các campaign thương hiệu nhưng cho phép tái sử dụng ý tưởng cũ | effort M | impact 5 | SQLite Foreign Key & Indexed Project IDs

15. **Cross-filter Combination Logic (AND / OR Toggle)** — Cho phép chuyển đổi linh hoạt giữa phép lọc giao (AND) và hợp (OR) khi chọn nhiều thẻ tag | Tăng độ chính xác khi cần lọc hẹp concept hoặc mở rộng tìm kiếm khi ý tưởng quá ít | effort S | impact 3 | URL state param `logic=and|or`

16. **Spatial Cluster Auto-Isolate Mode** — Chế độ gom các asset khớp bộ lọc lại tạm thời thành một cụm compact layout và làm mờ phần còn lại | Designer có thể xem liền kề so sánh các concept tương đồng mà không cần kéo dịch chuyển vị trí gốc của ảnh | effort L | impact 4 | Framer Motion layout animations: https://www.framer.com/motion/

17. **Client Contribution Quick-Filter** — Toggle 1-click lọc riêng tài nguyên do khách hàng upload vào board qua link chia sẻ | Designer nắm bắt ngay kỳ vọng và moodboard đầu vào do khách hàng mang tới để tiện trao đổi | effort S | impact 4 | SQL `uploader_role = 'client'`

18. **Asset Format & Aspect Ratio Filter** — Lọc theo tỷ lệ khung hình (Dọc/Portrait, Ngang/Landscape, Vuông) và định dạng file (SVG, PNG, JPG, GIF) | Designer UI/UX tìm nhanh đúng tỉ lệ banner hay mockup tương thích với layout Figma đang thiết kế | effort S | impact 3 | ExifReader / Native Image dimensions metadata

19. **Recent Searches & Filter History Dropdown** — Lưu 5 lịch sử tìm kiếm và bộ lọc gần nhất vào local storage, kích hoạt nhanh trong Cmd+K | Phục hồi nhanh luồng làm việc bị ngắt quãng giữa các buổi họp mà không cần gõ lại từ đầu | effort S | impact 3 | Web Storage API (localStorage)

20. **Canvas Match Traversal (Prev/Next Match Hotkeys)** — Phím tắt `[` và `]` hoặc `N` để zoom-pan camera nhảy lần lượt qua từng asset đang khớp filter | Duyệt nhanh từng reference được lọc trong không gian canvas giống như lật slide mà không mất ngữ cảnh | effort M | impact 4 | use-hotkeys / tldraw camera transition logic: https://github.com/jamiebuilds/tinykeys

### Top 5
- **2. Canvas Spatial Dimming & Match Halo**: Giữ nguyên không gian moodboard vô tận của designer, không làm hỏng bố cục tổng thể khi lọc.
- **1. SQLite FTS5 Full-Text Virtual Table**: Tận dụng triệt để năng lực của SQLite trên server laptop cá nhân, tìm kiếm siêu tốc metadata và URL.
- **4. cmdk Palette với Multi-entity Scopes**: Trải nghiệm Cmd+K đẳng cấp cho designer, thao tác lọc kết hợp tag/nguồn/tác giả hoàn toàn bằng bàn phím.
- **8. URL State Sync qua nuqs**: Đồng bộ toàn bộ bộ lọc lên URL, bắt buộc phải có để chia sẻ góc nhìn moodboard cho Lead và Client.
- **3. Spatial "Frame-to-Results" Mini-Viewport Camera**: Giúp người dùng ngay lập tức định vị cụm kết quả trên canvas vô tận thay vì bị lạc giữa hàng trăm ảnh.
