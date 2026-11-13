# Tạo — chuẩn bị yêu cầu ảnh và chạy 9Router

## Mục tiêu
Biến node/plan đã duyệt thành yêu cầu ảnh, chạy nền, ghi preview.

## Quy tắc ảnh đính kèm (allowlist)
Chỉ gửi làm tham chiếu: (a) ảnh được đính kèm tường minh vào task, và (b) output do chính task đó tạo. Server kiểm tra ở **mỗi** yêu cầu tạo ảnh; lời nhắc trong prompt không cấp quyền. Ảnh ngoài allowlist → bị từ chối, báo lỗi rõ, không bỏ ảnh âm thầm.

## Quy trình
1. Kiểm plan đã duyệt và cờ dừng chưa bật.
2. Ghép prompt từ đầu vào đã nối (`PromptCompose`); không chứa API key.
3. Gửi qua server tới 9Router; lưu ID model yêu cầu và ID model trả về riêng.
4. Chuẩn hóa kết quả (url / base64 / binary) thành file ảnh hợp lệ, kiểm kích thước.
5. Ghi preview kèm lineage (task, run, workflow snapshot, node). Preview chưa là asset Moodboard.
6. Chuyển sang `soi` để review, rồi `so`.

## Cảnh báo
Sửa ảnh tham chiếu phụ thuộc provider; nếu không hỗ trợ thì `blocked` có thông báo, không giả vờ thành công. Lỗi và dừng: xem [loi-va-dung](loi-va-dung.md).
