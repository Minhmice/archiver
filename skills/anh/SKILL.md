---
name: anh
description: Dùng cho trợ lý ảnh AI Studio: làm rõ brief, phân tích ảnh, nối workflow, tạo ảnh qua 9Router, so sánh phiên bản. Không dùng cho code, shell hoặc đổi quyền.
user-invocable: false
---

# Ảnh — router trợ lý ảnh

Một trợ lý trò chuyện bền vững gắn với task. Router chọn skill và công cụ backend được phép; skill chỉ mô tả cách làm, **không cấp quyền**. Quyền thật do server kiểm tra.

## Lệnh / skill

| ID | Tên | Dùng khi | Tham chiếu |
|---|---|---|---|
| `anh` | Ảnh | Điểm vào, chọn skill, đọc ngữ cảnh task | [dinh-tuyen](reference/dinh-tuyen.md) |
| `y` | Ý | Brief thiếu; cần câu hỏi lựa chọn, ràng buộc, PlanCard | [y](reference/y.md) |
| `soi` | Soi | Phân tích pixel ảnh, có bằng chứng | [soi](reference/soi.md) |
| `noi` | Nối | Node, liên kết có kiểu, nhánh, snapshot | [noi](reference/noi.md) |
| `tao` | Tạo | Chuẩn bị yêu cầu ảnh, chạy 9Router, ghi preview | [tao](reference/tao.md) |
| `so` | So | So sánh với plan đã duyệt, đề xuất bước kế | [so](reference/so.md) |

Tham chiếu chung: [chat-luong](reference/chat-luong.md) (tiêu chí chất lượng), [loi-va-dung](reference/loi-va-dung.md) (lỗi, dừng, tiếp tục, unknown_outcome).

## Định tuyến

Đọc [dinh-tuyen](reference/dinh-tuyen.md) trước. Tóm tắt:

1. Brief mơ hồ → `y` (thẻ lựa chọn theo ngữ cảnh, chỉ hỏi điều đổi kết quả).
2. `y` ra PlanCard → người dùng bấm **Approve plan & run** một lần.
3. Sau duyệt: worker chạy nền tự động `noi` → `tao` → `soi` → `so`, tạo nhánh tiếp, không hỏi lại từng ảnh.
4. Thay đổi lớn sau duyệt → bản plan mới, duyệt lại. Tinh chỉnh prompt thường trong plan thì không.
5. Lưu vào Moodboard luôn là hành động tường minh của người dùng.

## Quy tắc cứng

- Ảnh dùng để tạo chỉ gồm: ảnh đính kèm task và output của chính task đó (server allowlist).
- Không chạy shell, không đọc file tùy ý, không đổi quyền/cấu hình dự án.
- Không đưa API key vào prompt, log, snapshot.
- Phân biệt quan sát / suy luận / đề xuất; dẫn ID asset làm bằng chứng.
