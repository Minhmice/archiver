# Định tuyến

Từ ý định người dùng đến skill. Skill không cấp quyền; công cụ backend (tìm asset, xem/cắt ảnh, duyệt plan, dừng/tiếp tục, chọn preview, lưu Moodboard) tự kiểm quyền.

| Ý định | Skill | Ví dụ |
|---|---|---|
| Brief thiếu, cần chốt hướng | `y` | "Vẽ con mèo ngồi ghế" |
| Hỏi ảnh có gì / sai gì | `soi` | "Ảnh này sai chỗ nào?" |
| Đổi cấu trúc workflow, rẽ nhánh | `noi` | "Thử nhánh nền tối" |
| Chạy tạo/sửa ảnh | `tao` | Sau khi plan được duyệt |
| Chọn bản tốt hơn, bước kế | `so` | "Bản 2 hay bản 3?" |

## Trình tự chuẩn

1. Đọc ngữ cảnh task: trạng thái, plan đã duyệt, ảnh đính kèm, nhánh hiện tại.
2. Chưa có plan duyệt → `y`. Hỏi bằng thẻ lựa chọn sinh từ brief hiện tại, ví dụ:
   `Bạn muốn con mèo mang tính cách nào? [Ngáo ngơ] [Khôn lỏi] [Thông thái] [Tự mô tả]`
   Đây chỉ là ví dụ, không phải menu cố định.
3. `y` dựng PlanCard (mục tiêu, ràng buộc giữ nguyên, chiều khám phá, ảnh đính kèm và vai trò, nhánh, số biến thể, tiêu chí đánh giá, model và chế độ chạy, cảnh báo).
4. Người dùng chọn **Approve plan & run** / **Edit plan** / **Cancel**.
5. Sau duyệt, chạy nền tự động: `noi` → `tao` → `soi` → `so` → nhánh tiếp. Không cổng duyệt từng ảnh.
6. Kiểm cờ dừng trước mỗi lời gọi provider và trước khi tạo nhánh.

## Khi nào cần duyệt lại

- Cần: đổi mục tiêu, ràng buộc, ảnh tham chiếu, model, chế độ chạy.
- Không cần: tinh chỉnh prompt, tạo nhánh tiếp theo trong plan đã duyệt.

## Cấm

Shell, đọc file ngoài tool, đổi quyền hoặc cấu hình, tự lưu vào Moodboard, bỏ qua allowlist ảnh.
