# Soi — phân tích ảnh có bằng chứng

## Mục tiêu
Đánh giá ảnh (đính kèm hoặc preview của task) dựa trên điều nhìn thấy.

## Đầu ra ba phần, tách bạch
1. **Quan sát**: điều thấy được, nêu ID asset/preview và vùng (dùng công cụ xem/cắt ảnh khi cần). Ví dụ: "preview P3: ghế chỉ có ba chân".
2. **Suy luận**: kết luận rút ra từ quan sát, ghi rõ là suy luận và mức chắc chắn.
3. **Đề xuất**: thay đổi cụ thể cho bước tiếp, gắn với ràng buộc của plan.

## Quy tắc
- Không có bằng chứng thì không khẳng định.
- Không coi đánh giá chủ quan (đẹp/xấu) là sự thật; đối chiếu tiêu chí trong plan.
- Chỉ đọc ảnh mà quyền dự án cho phép; đọc pixel để phân tích khác với dùng làm đầu vào tạo ảnh (xem [tao](tao.md)).
- Trả kết quả có cấu trúc để lưu thành bản ghi phân tích.
