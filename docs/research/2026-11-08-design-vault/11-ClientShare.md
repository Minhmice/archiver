# ClientShare

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **Opaque Share Token với nanoid và SHA-256 Hash trong SQLite** — Sinh token ngẫu nhiên qua nanoid (21 ký tự), chỉ lưu SHA-256 hash vào SQLite kèm project_id | Tránh brute-force và rò rỉ token qua database dump trên VPS cá nhân | Effort S | Impact 5 | https://github.com/ai/nanoid

2. **Add-only Permission Enforcement ở Server Middleware** — Middleware chỉ cho phép client role gọi POST asset, chặn tuyệt đối PUT, PATCH, DELETE | Giữ đúng luật team: client chỉ nạp thêm tư liệu, không được sửa xóa làm vỡ moodboard | Effort S | Impact 5 | https://nextjs.org/docs/app/building-your-application/routing/middleware

3. **Staging Inbox & "Client Submissions" Separate Swimlane** — Gom toàn bộ ảnh do link client nạp vào một cụm/dock riêng "Chờ duyệt", có badge đánh dấu tác giả | Ngăn moodboard bị biến thành bãi rác lộn xộn khi client upload ồ ạt nhiều ảnh xấu | Effort M | Impact 5 | https://github.com/zenoamaro/react-quill (mô hình staging container) / https://lucide.dev

4. **Kiosk Presentation Mode toàn màn hình không toolbar** — Chế độ trình chiếu ẩn toàn bộ thanh công cụ, chỉ zoom/pan và xem asset chất lượng cao theo luồng định sẵn | Client tập trung duyệt thiết kế không bị phân tâm bởi giao diện quản trị kỹ thuật | Effort M | Impact 4 | https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API

5. **Token Bucket Rate Limiting lưu trực tiếp trên SQLite** — Giới hạn số lượng upload tối đa theo share link (ví dụ: tối đa 30 ảnh/giờ hoặc 50MB/ngày) lưu ngay bảng SQLite cục bộ | Bảo vệ VPS laptop cá nhân không bị cạn kiệt dung lượng ổ cứng và nghẽn băng thông | Effort M | Impact 5 | https://github.com/animir/node-rate-limiter-flexible

6. **Tự động hết hạn Link chia sẻ (TTL / Absolute Expiry)** — Thiết lập cột `expires_at` cho mỗi share link với preset 24h, 7 ngày hoặc 30 ngày | Tránh link dự án cũ bị rò rỉ hoặc tiếp tục bị lợi dụng upload sau khi chiến dịch kết thúc | Effort S | Impact 4 | https://date-fns.org

7. **One-Time Passcode (OTP) hoặc Password Shield cho Share Link** — Cho phép đặt mật khẩu tùy chọn hash bằng Argon2id/bcrypt trước khi client truy cập link | Đảm bảo an toàn tài liệu mật cho các campaign chưa công bố của nhãn hàng lớn | Effort M | Impact 4 | https://github.com/ranisalt/node-argon2

8. **Revoke Kill-Switch 1-Click cho Team Lead** — Lead bấm nút hủy link lập tức chuyển trạng thái `revoked = 1`, vô hiệu hóa phiên truy cập realtime ngay tức thì | Chủ động kiểm soát khi lỡ gửi nhầm link hoặc chấm dứt hợp tác với khách hàng | Effort S | Impact 5 | https://github.com/yjs/y-webrtc (hoặc Yjs WebSocket provider)

9. **Client Visual Watermark & Contributor Tagging** — Gắn avatar/tên khách hàng và badge màu riêng trên từng thumbnail asset được họ upload | Giúp designer biết rõ asset nào do khách hàng ném vào để đối chiếu brief | Effort S | Impact 4 | https://tailwindcss.com

10. **Client Quick Reaction & Hearting (Không cần đăng nhập)** — Cho phép client bấm thả tim và vote 1-5 sao bằng session cookie tạm thời | Khách hàng phản hồi trực quan ngay trên moodboard mà không vướng rào cản tạo tài khoản | Effort S | Impact 5 | https://lucide.dev

11. **Auto-Compress Client Uploads (Enforce Optimize Pipeline)** — Mọi ảnh nạp từ link chia sẻ client đều bắt buộc nén thành WebP/AVIF qua Sharp trên server | Ngăn client vô tình nạp file RAW/TIFF hàng trăm megabyte làm nghẽn VPS và canvas | Effort M | Impact 4 | https://github.com/lovell/sharp

12. **Focus / Spotlight Follow Presenter Mode** — Lead bật Spotlight thì toàn bộ viewport của client tự động lia theo camera của Lead | Tiện lợi tuyệt đối khi thuyết trình từ xa, client không bị lạc giữa canvas vô cực rộng lớn | Effort M | Impact 4 | https://github.com/yjs/yjs

13. **Max File Size & MIME-Type Magic Byte Validation** — Kiểm tra buffer magic byte trên Node server chặn định dạng lạ, giới hạn file < 15MB cho share link | Chặn upload file thực thi độc hại (malware, zip bomb) lên laptop làm server | Effort S | Impact 4 | https://github.com/sindresorhus/file-type

14. **Quarantine / Soft-Approve Toggle cho Team Lead** — Cài đặt "Duyệt trước khi hiện": ảnh client nạp chỉ hiện mờ với team cho đến khi lead bấm Duyệt | Giữ moodboard sạch sẽ, loại bỏ ngay rác thị giác trước khi xuất hiện trên canvas chính | Effort M | Impact 4 | https://framer.com/motion

15. **Presentation Laser Pointer & Ephemeral Cursor Trails** — Thêm con trỏ laser có vệt mờ biến mất sau 1 giây dành riêng cho buổi review với client | Tăng tương tác trực quan khi chỉ vào chi tiết thiết kế mà không để lại rác trên canvas | Effort M | Impact 3 | https://github.com/steveruizok/perfect-freehand

16. **Per-Link Quota Storage Allocation** — Giới hạn tổng dung lượng một share link được phép nạp (ví dụ tối đa 200MB cho cả campaign) | Kiểm soát tài nguyên ổ đĩa cứng hữu hạn của laptop làm VPS gia đình | Effort S | Impact 4 | https://github.com/WiseLibs/better-sqlite3

17. **Download Board Summary / Contact Sheet cho Client** — Xuất PDF hoặc PNG tổng hợp các asset được chọn trong moodboard để client gửi sếp duyệt offline | Phục vụ nghiệp vụ thực tế khi client cần báo cáo nội bộ mà không cần mở canvas phức tạp | Effort M | Impact 3 | https://github.com/Hopding/pdf-lib

18. **Presentation Slide / Frame Bookmark Sequencer** — Cho phép team tạo danh sách góc nhìn (frames) và bấm phím Space để chuyển slide trình chiếu | Biến infinite moodboard thành bài thuyết trình liền mạch, chuyên nghiệp trước khách hàng | Effort M | Impact 4 | https://motion.dev

19. **Magic Link Tự Đổi Tên Định Danh Client (Display Name Prompt)** — Khi vào link lần đầu, pop-up nhẹ yêu cầu client nhập tên ("Anh Hùng - Brand Manager") | Hiện tên rõ ràng cạnh con trỏ và asset upload thay vì chuỗi ẩn danh vô nghĩa Anonymous | Effort S | Impact 4 | https://github.com/pacocoursey/sonner

20. **Audit Log & Client Activity Timeline** — Lưu nhật ký riêng: IP/link nào đã xem, upload bao nhiêu ảnh, vote những mục nào theo dòng thời gian | Giúp team lead nắm bắt mức độ quan tâm của khách hàng và đối soát khi có tranh chấp | Effort S | Impact 3 | https://github.com/WiseLibs/better-sqlite3

### Top 5
- **2. Add-only Permission Enforcement ở Server Middleware** — Trực tiếp giải quyết đúng nguyên tắc cốt lõi của team: client chỉ nạp thêm tài liệu, tuyệt đối không được phá hỏng moodboard chung.
- **3. Staging Inbox & "Client Submissions" Separate Swimlane** — Ngăn chặn nguy cơ lớn nhất của sản phẩm: biến moodboard thành bãi rác không thể tìm kiếm khi client gửi ảnh bừa bãi.
- **5. Token Bucket Rate Limiting lưu trực tiếp trên SQLite** — Sống còn để bảo vệ phần cứng máy chủ là laptop cá nhân chạy 24/7 không bị sập vì quá tải upload hay cạn ổ cứng.
- **1. Opaque Share Token với nanoid và SHA-256 Hash trong SQLite** — Nền tảng bảo mật chuẩn chỉ cho chia sẻ link bên ngoài, không phụ thuộc dịch vụ SaaS bên thứ ba.
- **10. Client Quick Reaction & Hearting (Không cần đăng nhập)** — Đem lại trải nghiệm hợp tác mượt mà nhất cho khách hàng, kích thích tương tác duyệt ý tưởng ngay lập tức.
