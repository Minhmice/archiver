# Archiver — Air Glide V4 trên moodboard thật

## Mục tiêu và giới hạn

Designer cần thấy đồng thời 1.000 ảnh 2K–4K (2–5 MB/ảnh), tìm một ảnh bằng vị trí rồi phóng tới ảnh đó trên máy M2 8 GiB. Giữ giao diện trắng, lưới chấm, chuyển động chọn/copy, vị trí tự do, Inspector và khả năng cộng tác hiện có. Không đưa thanh công cụ thử nghiệm hay lưới 40 × 25 vào app. Không đổi framework, quyền, AI Studio, extension, định dạng lưu ảnh hay luồng copy Figma. Không dùng ảnh mẫu trong sản phẩm.

## Approaches — lựa chọn đã chốt

- A, chỉ DOM và RBush: thay đổi ít nhưng khi thu vừa toàn bộ, culling không loại được 1.000 card. Không chọn.
- B, Canvas 2D cho toàn cảnh và DOM cho vùng gần: người dùng chọn để giữ thao tác thật khi làm việc và giảm số phần tử ở xa. Đổi lại cần đồng bộ hit-test, thứ tự, bộ nhớ và chuyển lớp. Không cần thêm renderer GPU ở bước này.

## Tương tác đã chọn

- A của bản thử là chế độ mặc định: zoom liên tục quanh con trỏ hoặc tâm hai ngón, theo độ lớn thao tác. Bỏ chặn 15%–400% và giới hạn vừa màn hình. Chỉ bảo vệ số học, tránh camera 0, vô cực, NaN và tọa độ mất độ chính xác. Có cách trở về toàn cảnh vừa vùng ảnh đang lọc, tính theo kích thước canvas thật, giữ Reset 100% và phím 1. Board trống vẫn thao tác được.
- Kéo nền rồi thả để trượt theo vận tốc gần lúc thả, giảm theo hàm mũ với hằng số thời gian 415 ms. Dùng thông số V4 làm điểm đầu: lọc vận tốc 32 ms, bỏ đà khi dừng tay trên 85 ms hoặc tốc độ dưới 0,075 px/ms, quãng trượt tối đa 1,18 lần cạnh ngắn viewport. Dừng khi còn dưới 3 px. Chạm để phanh không được chọn hay dịch ảnh. Wheel, pinch, kéo mới, reset, đổi project, ẩn tab và unmount hủy đà cũ. Không cộng đà lần hai vào trackpad.
- Một click chọn và cập nhật Inspector ngay, phóng gần với Bézier (0.16, 1, 0.3, 1) khoảng 420 ms. Phân biệt click với drag và double-click; không gửi lệnh move khi chỉ click. Shift-click giữ đa chọn, không tự bay camera. Kéo card chỉ di chuyển nhóm có quyền, không trượt; nhả mới gửi một lệnh với revision. Hủy thao tác không ghi. Pinch không được biến thành di chuyển card.
- Double-click mở B (Focus) thay vì mở sheet. Hiện ảnh đúng tỉ lệ, dùng nguồn original nếu có, display nếu không; hỗ trợ pan, zoom, đà độc lập. Esc, nút đóng hoặc double-click lần nữa trả camera và vùng chọn trước Focus, không ghi camera Focus vào project. Có lối mở bằng bàn phím, giữ focus trong hộp thoại và trả về nơi mở. Thu hồi quyền, đổi project hoặc xóa ảnh phải đóng và bỏ tài nguyên cũ. Ảnh chưa sẵn sàng vẫn chọn được và hiển thị trạng thái, không mở khung rỗng.
- Hai công tắc độc lập mặc định bật trong Motion: quán tính và motion blur. Lưu trên thiết bị; giảm chuyển động của hệ điều hành ưu tiên hơn cả hai, không tween không cần thiết. Blur nhẹ theo vận tốc, chỉ trên mặt ảnh, không trên chữ/UI, dừng phải sắc nét. Không chạy vòng vẽ khi nghỉ.

## Quyết định kỹ thuật đề xuất

1. Một camera, một hệ tọa độ và một nguồn dữ liệu board. Tách cập nhật mỗi frame khỏi React của cả workspace. Gộp chuyển động theo requestAnimationFrame; lưu camera sau khi dừng, theo project, không ghi nhầm khi chuyển. Giữ camera hợp lệ khi resize và chuyển lớp. Dùng RBush hiện có, giới hạn theo viewport thật cộng vùng đệm, bỏ tìm lại tuyến tính từng card. Kéo bằng bản dịch tạm, không dựng lại index toàn bộ mỗi pointermove. Khi có xung đột, không ghi đè thay đổi từ người khác.
2. Xa: ghép thumbnail thật vào các trang atlas có giới hạn, không cấp bitmap theo diện tích toàn thế giới. Vẽ theo tọa độ, z-order và tỉ lệ contain của card, kể cả khi chồng nhau. Tìm card trên cùng bằng cùng index, giữ chọn, pending delete, trạng thái lỗi, filter và thao tác đa chọn. Có đường truy cập bàn phím và tên ảnh tương đương khi không mount nút DOM. Gần: card DOM hiện tại với thumbnail 640 px hoặc display 1920 px theo kích thước chiếu và mật độ màn hình. Giữ chuyển động ảnh động khi xem gần. Không dùng thumbnail cho clipboard. Không ghi đè layout để tạo toàn cảnh.
3. Chọn lớp theo kích thước chiếu và số card thực sự thấy, ngưỡng vào/ra khác nhau để tránh nhấp nháy. Giữ lớp cũ đến khi lớp mới vẽ được, chỉ một lớp nhận input. Chuyển lớp không làm mất pointer capture. Giữ nét khi nghỉ, tránh sao chép framebuffer toàn màn hình mỗi frame. Lựa chọn cụ thể về kích thước tile, ngưỡng và mức blur do người triển khai đo và cân chỉnh.
4. Giới hạn số fetch/decode song song; ưu tiên ảnh thấy được, tái sử dụng theo asset và phiên bản, thu hồi bitmap, URL tạm và tác vụ không còn cần. Không tải hàng nghìn original. Không đổi `private, no-store`; cache trong bộ nhớ giới hạn theo phiên và project, xóa khi mất quyền. Cập nhật đúng ảnh khi ingest xong, xóa/khôi phục hoặc realtime, bỏ kết quả trễ. Không làm mất outbox.
5. `apps/server/src/board.ts`: thay các truy vấn theo từng item bằng truy vấn theo project, tổng hợp reaction trước khi nối. Giữ thứ tự, actor, uploader/guest, reaction cá nhân, file size, yêu cầu xóa và thùng rác, không thay hợp đồng API. Dùng phân quyền server như cũ. Tránh tải lại snapshot và activity khi revision realtime đã áp dụng; không bỏ qua revision mới hay reconnect mất đồng bộ. Không thiết kế giao thức delta mới.

## Quy tắc tích hợp đề xuất sau rà soát

- Không tăng trần 600 yêu cầu/phút để nạp 1.000 thumbnail. Bổ sung đường đọc theo lô nhỏ (tối đa 32 thumbnail/lô, giới hạn byte và số lô đồng thời) qua cùng kiểm tra quyền project và asset, không trả original thay thumbnail. Không đổi endpoint ảnh đơn. Lỗi một ảnh không chặn cả lô. Trả từng kết quả theo ID, không ghi atlas vào đĩa. Thử thời gian tới lúc kéo được và lúc đủ 1.000 ảnh riêng biệt, không tính ô chờ là ảnh.
- Khi lọc, loại khỏi vùng chọn những ảnh không còn khớp; không di chuyển ảnh bị lọc. Không loại ảnh chỉ vì ngoài viewport. Shift-click chỉ đổi chọn khi nhả; Shift-drag giữ cả nhóm và thêm ảnh đang kéo nếu chưa chọn. Trên 200 ảnh vẫn được chọn nhưng không kéo, giải thích giới hạn trước khi ghi, không chia lệnh. Double-click B khi A đang chọn: hủy chuyến bay do click đầu, giữ camera trước click, đóng Focus vẫn chọn B như Inspector vừa hiển thị.
- Xóa nội dung và bộ nhớ tạm khi logout, xác nhận mất quyền hoặc hết phiên; kiểm tra lại quyền khi kết nối trở lại hoặc tab hiện lại trước khi hiển thị lại ảnh cũ. Không cấp quyền xem offline mới. Không hứa phát hiện tức thời việc thu hồi từ xa khi mất mạng.
- `fetching` và `failed` có thể phát thông báo mà revision project không đổi. Đồng bộ tín hiệu cập nhật trạng thái media với cơ chế khử trùng; không loại mọi sự kiện chỉ vì trùng revision. Kiểm tra cả hai trạng thái trên phiên thứ hai.

## Bằng chứng và nghiệm thu

- Đo trước/sau cùng máy, viewport, DPR, build, đường kéo/zoom, cache và dữ liệu. Dùng DB/media tách biệt, không sửa dữ liệu thật. Đo board 0/100/500/1.000 item, gồm bố cục thưa, chồng, ảnh dọc/ngang, ẩn/xóa và lỗi. Phân biệt benchmark metadata, ảnh tổng hợp và tải thực 1.000 file 2K–4K độc lập. Không suy ra hiệu năng thật từ mockup 32 ảnh lặp.
- Ghi thời gian đọc board, số SQL, số request và byte, heap/footprint renderer, frame time p95, FPS khi pan/zoom và khi nghỉ. Mốc phấn đấu: 55–60 FPS trên màn 60 Hz, p95 ≤18 ms, metadata 1.000 item <20 ms và ≤10 truy vấn ngoài phân quyền. Đo bộ nhớ sau nhiều vòng zoom; không tăng không giới hạn. Báo rõ nếu chưa đạt hoặc thiếu dữ liệu; không cắt hiệu ứng để đạt điểm.
- Kiểm tra tự động toán camera, đà, hit-test, chuyển lớp, quyền, tính tương đương dữ liệu; kiểm tra trình duyệt với click, double-click, phanh, pinch, shift-drag, cancel, Escape, reduced motion, đổi project, mất quyền và hai phiên realtime. Xác minh Inspector, Studio, heart/vote, duyệt xóa chỉ cho lead và copy PNG đúng độ phân giải. So ảnh chụp trước/sau ở toàn cảnh và cận cảnh.
