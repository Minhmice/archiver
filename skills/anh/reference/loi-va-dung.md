# Lỗi, dừng và tiếp tục

## Dừng
- Chỉ chủ task hoặc Lead dừng được. Task chạy nền tiếp tục dù đóng trình duyệt, mất mạng, đăng xuất.
- Dừng = không gửi yêu cầu mới và không tạo nhánh mới. Yêu cầu đã gửi tới 9Router có thể vẫn hoàn tất và vẫn tính phí.
- Kiểm cờ dừng trước mỗi lời gọi provider và trước khi tạo nhánh.
- Không có giới hạn vòng lặp ở mức sản phẩm; chạy đến khi người dùng dừng hoặc gặp lỗi chặn.

## Tiếp tục
**Resume** chạy lại từ trạng thái bền vững của task. Thay đổi lớn cần plan mới được duyệt.

## Lỗi
- 401/403, model không hợp lệ, tham số tool sai, lỗi quyền, provider 5xx không phục hồi → trạng thái `blocked` hoặc `failed`, hiển thị hành động khắc phục. **Không lặp vô hạn.**
- Ảnh tham chiếu không được hỗ trợ → `blocked`, nói rõ; không bỏ ảnh âm thầm.
- Ảnh ngoài allowlist → từ chối.

## unknown_outcome
Hết thời gian mà không biết provider đã xử lý chưa → ghi `unknown_outcome`. **Không gửi lại mù** để tránh nhân đôi chi phí/kết quả; báo người dùng và để họ quyết định (kiểm tra rồi resume hoặc tạo yêu cầu mới có chủ đích).

## Bảo mật
Không đưa API key vào prompt, log, snapshot. Skill không cấp quyền; server là nguồn quyền duy nhất.
