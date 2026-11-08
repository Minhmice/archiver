# ColorSearch

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **Thuật toán trích xuất K-means clustering trên không gian màu OKLab** — Trích xuất 5 dominant colors theo cụm mật độ điểm ảnh chuẩn thị giác người thay vì Median-Cut/ColorThief cũ | Tránh bệt màu tối và sai lệch độ bão hòa khi designer tìm moodboard màu pastel/neon | M | 5 | [IanManske/Okolors](https://github.com/IanManske/Okolors)

2. **Chuyển đổi và tính khoảng cách màu DeltaE OKLab qua Culori** — Dùng không gian màu cảm nhận OKLab ($L, a, b$) để đo khoảng cách Euclid đồng nhất trực giác | Người dùng bấm chọn tone cam neon sẽ tìm thấy các ảnh cam san hô/cam đất chuẩn xác thay vì lệch sang đỏ/vàng do lỗi phi tuyến của RGB | S | 5 | [Evercoder/culori](https://github.com/Evercoder/culori)

3. **Lưu trữ vector màu 3D (L, a, b) & k-NN query trong SQLite qua sqlite-vec** — Lưu 3 tọa độ float OKLab cho mỗi dominant color và truy vấn KNN tìm ảnh tương đồng màu trong <5ms | Giúp moodboard 50,000 ảnh chạy mượt trên laptop cũ/server yếu mà không cần vector DB cồng kềnh | M | 5 | [asg017/sqlite-vec](https://github.com/asg017/sqlite-vec)

4. **Trích xuất màu nền client-side bằng Web Worker OffscreenCanvas** — Di chuyển logic decode ảnh thumbnail + quantize sang worker nền khi kéo-thả hoặc paste link | Giữ UI moodboard 60/120fps không giật khựng khi paste hàng loạt ảnh từ Dribbble/Pinterest | M | 4 | [MDN OffscreenCanvas](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas)

5. **Trích xuất Palette phân cấp theo trọng số diện tích và độ rực (Vibrancy & Weighting)** — Bóc tách bảng màu gồm: màu nền áp đảo (% coverage) + màu điểm nhấn (vibrant accent) thay vì chỉ lấy màu chiếm diện tích lớn nhất | Designer tìm kiếm "điểm nhấn cam neon" trong ảnh nền tối vẫn ra đúng asset mong muốn | M | 5 | [na-zu-nya/colorlip](https://github.com/na-zu-nya/colorlip)

6. **Color Extraction siêu tốc phía backend bằng Sharp/libvips** — Resize thumbnail 64x64 và trích xuất raw pixel buffer ngay khi lưu link/ảnh trên server VPS | Tự động sinh sẵn dominantColors ngay cả khi browser extension lưu link chạy ngầm | S | 4 | [lovell/sharp](https://github.com/lovell/sharp)

7. **Truy vấn khoảng cách màu thuần SQL không cần extension (L1/Manhattan distance trên OKLab)** — Lưu cột số nguyên `oklab_l`, `oklab_a`, `oklab_b` và query `abs(l - ?) + abs(a - ?) + abs(b - ?) < threshold` | Đảm bảo laptop yếu chạy SQLite portable không kẹt build binary native C/Rust | S | 4 | [SQLite Generated Columns](https://www.sqlite.org/gencol.html)

8. **Sắp xếp Canvas/Masonry theo đường cong Hilbert (1D Space-Filling Curve) trên OKLab** — Ánh xạ 3D tọa độ ($L, a, b$) thành số nguyên 1D qua Hilbert curve để xếp ảnh liên tục theo dải quang phổ | Chuyển moodboard hỗn độn thành dải màu gradient mượt mà như Pinterest/Cosmos khi bật Sort by Color | L | 5 | [mourner/hilbert-curve](https://github.com/mourner/hilbert-curve)

9. **Sắp xếp moodboard theo Hue-Chroma-Lightness (OKLCH Sort)** — Nhóm ảnh theo 12 cung vòng tròn màu sắc (Hue 0-360°) rồi xếp thứ tự theo độ sáng Lightness | Designer dễ dàng cô lập góc màu chiến dịch (ví dụ: góc màu Pastel Xanh mint) trên canvas vô cực | M | 4 | [culori oklch api](https://culorijs.org/api)

10. **Bánh xe màu tương tác kèm Slider bán kính dung sai (Hue/Chroma Wheel Filter)** — Bộ chọn màu interactive cho phép rê chuột và kéo tolerance radius ($\Delta E < 0.1 \rightarrow 0.3$) | Designer mở rộng hoặc thu hẹp độ gắt của bộ lọc tone màu chiến dịch tức thì | M | 4 | [meodai/color-palette-shader](https://github.com/meodai/color-palette-shader)

11. **Bảng màu tỷ lệ động dạng sọc ngang (Proportional Palette Bar)** — Hiển thị dải màu preview dưới card asset theo tỷ lệ phần trăm diện tích thực tế của từng màu | Nhìn lướt nhận diện ngay ảnh là "nền đen chữ cam" hay "nền cam chữ đen" | S | 3 | [radix-ui/primitives](https://www.radix-ui.com/)

12. **Tính toán tương phản WCAG/APCA tự động cho nhãn trên palette swatch** — Tự động đổi màu chữ hex `#000000` / `#ffffff` trên swatch và badge theo độ sáng cảm nhận OKLab | Tránh chữ mờ tịt không đọc được mã màu khi click copy sang Figma | S | 3 | [danburzo/colorjs.io](https://colorjs.io/docs/contrast)

13. **Lọc đa màu kết hợp (Multi-color Palette Query)** — Cho phép chọn 2-3 màu đồng thời với toán tử AND/OR (vd: tìm ảnh có cả Cam `#FF5500` và Xanh tím `#6366F1`) | Đáp ứng đúng nhu cầu tìm asset khớp guideline brand có palette 2-3 màu của team lead | M | 4 | [asg017/sqlite-vec knn](https://github.com/asg017/sqlite-vec/blob/main/site/features/knn.md)

14. **Một chạm copy toàn bộ Palette sang Figma qua Clipboard API** — Nút "Copy Palette" xuất định dạng SVG swatch rects hoặc CSS/JSON tokens vào clipboard | Designer paste thẳng một hàng color chips vào Figma canvas mà không cần gõ lại mã màu | S | 5 | [W3C Clipboard API](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API)

15. **Lọc ảnh Đơn sắc / Đa sắc (Monochrome vs Polychrome Filter)** — Tính độ lệch chuẩn của Hue và Chroma trung bình để gán cờ `is_monochrome` | Designer lọc nhanh ảnh chụp tối giản chỉ dùng 1 tone màu cho moodboard typography | S | 3 | [Evercoder/culori](https://culorijs.org/)

16. **Tự động gắn nhãn tên màu chuẩn ngôn ngữ thiết kế (Semantic Color Naming)** — Đối chiếu mã màu trích xuất với danh mục 1,500 tên màu chuẩn (vd: "Terracotta", "Neon Tangerine", "Slate") | Hỗ trợ tìm kiếm màu bằng text trong thanh Cmd+K mà không cần nhớ mã hex | S | 4 | [meodai/color-names](https://github.com/meodai/color-names)

17. **Tạo mảng màu thích ứng Adaptive UI Ambient Glow theo tone ảnh** — Dùng dominant color chính của asset để tạo lớp shadow/glow `oklab-mix` chậm rãi khi hover | Tăng trải nghiệm thị giác cao cấp theo brief nhưng chi phí render GPU cực thấp qua CSS variables | S | 4 | [CSS color-mix()](https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/color-mix)

18. **Lưới ảo hóa Virtualized Grid/Canvas nhóm theo Cluster màu (Color Clustering View)** — Dùng K-Means trên toàn bộ thư viện dự án gom ảnh vào 8-10 cụm màu lớn rồi render virtualized | Giải quyết triệt để vấn đề "kho ảnh rác không ai tìm" bằng cách tự động cấu trúc theo bảng màu tổng thể | L | 4 | [TanStack Virtual](https://tanstack.com/virtual/v3)

19. **Bộ lọc dải nhiệt độ màu (Warm vs Cool Balance Filter)** — Tính toán tỷ lệ tọa độ $b$ trong OKLab ($+b$ vàng ấm, $-b$ xanh lạnh) để kéo thanh trượt Mood: Ấm $\leftrightarrow$ Lạnh | Designer dễ dàng lọc ảnh cảm xúc cho chiến dịch mùa hè (nhiệt đới ấm) hoặc tech/fintech (xanh lạnh) | M | 3 | [IanManske/Okolors](https://github.com/IanManske/Okolors)

20. **Extension trích xuất màu ngay tại trình duyệt trước khi upload (Zero-lag Extension Palette)** — Dùng Canvas API siêu nhỏ trong background script của Web Extension để tính dominant color trước khi gửi payload về VPS | Giảm tải xử lý cho laptop server cũ, VPS chỉ việc insert thẳng DB | M | 4 | [Chrome Extensions Offscreen API](https://developer.chrome.com/docs/extensions/reference/offscreen/)

### Top 5
1. **Mục 1 (K-means clustering trên không gian màu OKLab)**: Cốt lõi của việc lọc màu chuẩn xác; thuật toán Median-Cut RGB cũ bỏ sót hoàn toàn các gam màu pastel và neon đặc thù của dân thiết kế.
2. **Mục 3 (Lưu vector màu 3D & k-NN query trong SQLite qua sqlite-vec)**: Biến SQLite trên máy chủ laptop cũ thành search engine màu tốc độ cực cao (<5ms) mà không cần cụm hạ tầng nặng.
3. **Mục 8 (Sắp xếp Canvas theo đường cong Hilbert trên OKLab)**: Biến kho ảnh lộn xộn thành moodboard chuyển sắc cầu vồng mượt mà, trực quan hóa toàn bộ cảm hứng của dự án.
4. **Mục 14 (Một chạm copy toàn bộ Palette sang Figma qua Clipboard)**: Đánh trúng hành vi cốt lõi của designer (chỉ dùng tool để lụm idea rồi paste thẳng sang Figma làm việc).
5. **Mục 5 (Trích xuất Palette phân cấp Vibrancy & Coverage)**: Giúp designer tìm thấy ảnh qua điểm nhấn màu (accent color) thay vì chỉ quét màu nền đơn điệu chiếm nhiều diện tích.
