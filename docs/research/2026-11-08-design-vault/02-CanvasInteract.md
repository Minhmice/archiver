# CanvasInteract

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **Chuẩn hoá cử chỉ Zoom/Pan theo pivot con trỏ chuột** — Tinh chỉnh ma trận biến đổi camera để vị trí con trỏ chuột trên canvas giữ nguyên tọa độ logic khi cuộn wheel hoặc pinch trackpad | Tránh cảm giác xô lệch khung hình khi zoom sâu vào chi tiết moodboard | S | 5 | [@use-gesture/react](https://github.com/pmndrs/use-gesture)

2. **Kinetic Inertia Scrolling cho Trackpad & Pan** — Thêm đà quán tính với deceleration curve mượt mà khi người dùng vuốt nhanh rồi thả tay trên trackpad hoặc chuột giữa | Tạo cảm giác lướt moodboard vô cực mượt như canvas gốc của Figma | S | 4 | [gl-matrix](https://github.com/toji/gl-matrix)

3. **Box Selection dùng cây R-Tree (Spatial Indexing)** — Kéo marquee chọn nhiều ảnh sử dụng thuật toán R-Tree để bounding box va chạm tính toán tức thì theo $O(\log N)$ | Marquee mượt 60fps khi moodboard có hàng nghìn ảnh reference | M | 5 | [rbush](https://github.com/mourner/rbush)

4. **Multi-select kết hợp Shift / Cmd (Ctrl)** — Hỗ trợ nhấp chuột thêm/bớt ảnh vào vùng chọn hiện tại hoặc kéo vùng chọn mới cộng dồn khi giữ phím Shift | Thao tác gom nhiều ảnh để chuẩn bị copy paste sang Figma tiện lợi | S | 5 | Không dùng lib ngoài (State reducer thuần)

5. **Snap-to-Grid & Dynamic Smart Alignment Guides** — Hiển thị đường kẻ gióng từ tính (màu tím/đỏ) ngang - dọc theo mép hoặc tâm khi kéo di chuyển ảnh gần các ảnh khác | Giúp designer tự động căn thẳng hàng các ảnh moodboard mà không cần chỉnh tay thủ công | M | 4 | Không dùng lib ngoài (Bounding box edge proximity logic)

6. **Relative Distance Snapping & Gap Indicators** — Hiển thị khoảng cách số và bắt dính cự ly khi kéo một ảnh vào giữa hai ảnh đã có khoảng cách đều nhau | Giữ khoảng đệm (gutter) moodboard đồng nhất, gọn mắt khi xếp cụm ý tưởng | M | 3 | Không dùng lib ngoài (Interval spacing projection algorithm)

7. **Multi-item Drag & Rigid Body Movement** — Khi đã chọn nhiều ảnh, kéo một ảnh bất kỳ trong nhóm sẽ dịch chuyển toàn bộ nhóm với cùng một delta vector $(dx, dy)$ | Gom cụm reference nhanh chóng để dọn chỗ cho các ý tưởng mới dán vào | S | 5 | Không dùng lib ngoài (Pointer capture & delta offset)

8. **Group / Visual Frame Containers** — Cho phép nhóm nhiều ảnh vào một Frame/Khung có tiêu đề đặt tên (ví dụ: "Typography", "Color Theme", "Competitors") | Phân loại layout moodboard theo chủ đề mà không làm lộn xộn canvas chung | M | 5 | [tldraw frame logic](https://github.com/tldraw/tldraw)

9. **Interactive Minimap Navigator & Viewport Frustum** — Bản đồ thu nhỏ góc màn hình hiển thị thumbnail toàn bộ moodboard và khung chữ nhật đại diện tầm nhìn hiện tại, cho phép click/kéo để dịch chuyển tức thì | Giúp bao quát vị trí các cụm ảnh lớn khi canvas mở rộng vô tận | M | 4 | [react-flow minimap](https://github.com/xyflow/xyflow)

10. **Lasso Selection Tool** — Cho phép vẽ đường bao tự do (freeform lasso) ngoài marquee box chuẩn để chọn các ảnh nằm rải rác xen kẽ | Tiện lợi cho việc bóc tách chính xác cụm ý tưởng mà không quét trúng ảnh nền xung quanh | M | 3 | Không dùng lib ngoài (Ray-casting / Point-in-polygon)

11. **Figma Hotkey Parity Map** — Đồng bộ toàn bộ phím tắt quen thuộc của Figma: Space+Drag để Pan, Z+Click để Zoom, Shift+1 Zoom to fit, Shift+2 Zoom to selection, Cmd+0 Zoom 100% | Designer dùng ngay theo phản xạ tự nhiên không cần học lại | S | 5 | [tinykeys](https://github.com/jamiebuilds/tinykeys)

12. **Native Trackpad Pinch-to-Zoom Gesture Normalization** — Chặn hành vi zoom toàn trang của trình duyệt (`event.preventDefault()` trên `wheel` với `ctrlKey = true`) và map trực tiếp vào camera zoom delta | Tránh vỡ layout trình duyệt và mang lại độ mượt touchpad tự nhiên như app native macOS | S | 5 | [@use-gesture/react](https://github.com/use-gesture/vanilla)

13. **Mobile & Tablet Touch Gestures (Two-finger pan, pinch zoom, three-finger undo)** — Nhận diện đa điểm chạm độc lập (touch pointers) hỗ trợ pan và zoom hai ngón mượt mà trên iPad/tablet | Lead và Client có thể cầm iPad duyệt moodboard và thả tim trực tiếp | M | 4 | [Hammer.js alternative: @use-gesture/react](https://github.com/pmndrs/use-gesture)

14. **Quick Auto-pack & Tidy Up Action** — Phím tắt sắp xếp nhanh các ảnh đang chọn thành lưới gọn gàng (Bin-packing / Masonry cluster) | Biến cụm ảnh dán lộn xộn ban đầu thành moodboard ngăn nắp chỉ với 1 click | M | 4 | [potpack](https://github.com/mapbox/potpack)

15. **Drag-drop Direct Reordering & Swap** — Kéo thả trực tiếp ảnh từ ngoài màn hình hoặc đổi chỗ hai ảnh kế bên bằng cách kéo đè lên nhau | Tổ chức moodboard trực quan không cần cắt dán lại vị trí | S | 4 | Không dùng lib ngoài (Pointer event drag-drop)

16. **Smooth Camera Springs & Smooth Tween Transitions** — Khi dùng phím tắt `Shift + 2` (Zoom to selection) hoặc click minimap, camera lướt tới mục tiêu bằng spring physics tự nhiên | Tránh giật hình đột ngột gây mất phương hướng cho người dùng | S | 4 | [motion (framer-motion)](https://github.com/motiondivision/motion)

17. **Multi-selection Bounding Box Transform Handles (Scale/Rotate preview)** — Hiển thị khung bao quanh nhóm ảnh đã chọn với các góc neo để thu phóng kích thước tỷ lệ trực quan | Giúp cân chỉnh tỷ trọng thị giác của ảnh điểm nhấn (hero ref) so với ảnh phụ | M | 3 | Không dùng lib ngoài (Matrix scaling on selected bounds)

18. **Spatial Quick-Jump Bookmark Shortcuts (`Cmd + 1..9`)** — Cho phép gán phím tắt nhanh cho các góc làm việc hoặc các nhóm Frame khác nhau trên moodboard | Nhảy tức thì giữa các phân khu dự án (ví dụ: Logo vs Layout vs UI) | S | 3 | Không dùng lib ngoài (Camera state bookmark map)

19. **Context-sensitive Radial Pie Menu on Right-click** — Menu tròn mở tại vị trí con trỏ chuột khi chuột phải, cung cấp thao tác nhanh: Thả tim, Copy to Figma, Group, Thêm tag màu | Giảm quãng đường di chuyển chuột của designer khi đang tập trung gom reference | M | 3 | Không dùng lib ngoài (CSS radial positioning)

20. **Proximity-based Selection Lasso Assist** — Tự động mở rộng bán kính bắt dính vùng chọn vào ảnh gần nhất khi con trỏ quét lướt qua mép | Giảm độ sai lệch khi thao tác nhanh bằng trackpad trên màn hình độ phân giải cao | S | 3 | Không dùng lib ngoài (Euclidean distance threshold)

---

### Top 5

1. **Số 1 (Chuẩn hoá cử chỉ Zoom/Pan theo pivot con trỏ chuột)** — Nền tảng cốt lõi của infinite moodboard, nếu zoom lệch tâm designer sẽ ức chế ngay lập tức.
2. **Số 11 (Figma Hotkey Parity Map)** — Designer chuyển qua lại liên tục giữa app này và Figma; cùng hệ phím tắt giúp phản xạ không bị xung đột.
3. **Số 3 (Box Selection dùng cây R-Tree)** — Thao tác quét chọn hàng loạt ảnh để copy sang Figma diễn ra liên tục; R-tree đảm bảo kéo chọn không giật lag ở quy mô lớn.
4. **Số 7 (Multi-item Drag & Rigid Body Movement)** — Thu gom và sắp đặt lại nhiều reference cùng lúc là hành vi thường xuyên nhất khi gom ý tưởng theo đợt.
5. **Số 8 (Group / Visual Frame Containers)** — Ngăn chặn tình trạng moodboard biến thành bãi rác vô định, cho phép phân chia rõ rệt các chủ đề trong một chiến dịch.
