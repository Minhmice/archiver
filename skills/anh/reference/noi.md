# Nối — workflow, liên kết, nhánh

## Mục tiêu
Dựng và sửa đồ thị workflow có kiểu, an toàn cho nhánh song song.

## Danh mục node (nhỏ, cố định)
`PromptText`, `ReferenceImage`, `OptionValue`, `PromptCompose`, `NineRouterImage`, `ImageReview`, `Branch`, `Preview`, `SaveToMoodboard`.
Không dùng node kiểu ComfyUI (`MODEL`, `CLIP`, `LATENT`, sampler, checkpoint).

## Quy tắc
- Chỉ nối cổng cùng kiểu; không chu trình; không thiếu đầu vào bắt buộc. Server sẽ validate trước khi xếp hàng.
- Mỗi thay đổi đáng kể tạo snapshot workflow mới.
- Không ghi đè nhánh đang hoạt động; muốn thử hướng khác thì tạo `Branch` từ nguồn bất biến.
- `ReferenceImage` chỉ trỏ tới ảnh đính kèm hoặc output cùng task.
- `SaveToMoodboard` chỉ chạy khi người dùng bấm; không tự kích hoạt.
- Task khác nhau không sửa snapshot của nhau.
