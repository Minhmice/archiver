# Voting

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **Phân quyền vai trò và bảo vệ xóa tại mức dữ liệu (RBAC Guard)** — Chặn thao tác xóa ở client và server, chỉ cho phép vai trò `lead` duyệt xóa thực sự trong khi client và designer chỉ gửi yêu cầu | Tránh tranh cãi nội bộ hoặc mất mát asset quan trọng khi nhiều người cùng dọn dẹp moodboard tự do | effort S | impact 5 | https://github.com/casl-angular/casl.js

2. **Hàng đợi duyệt xóa của Lead dạng ngăn kéo trượt (Deletion Approval Drawer)** — Cung cấp UI dock/drawer tập trung gom toàn bộ ảnh được đề xuất xóa kèm lý do và thumbnail để Lead duyệt 1-click hoặc phục hồi hàng loạt | Giúp Lead xử lý nhanh gọn các yêu cầu dọn rác mà không làm gián đoạn canvas chính | effort M | impact 5 | https://github.com/emilkowalski/vaul

3. **Huy hiệu trạng thái đang chờ xóa trên Canvas (Pending Delete Ghost State)** — Hiển thị hiệu ứng mờ nhạt (opacity 40%), viền đứt nét đỏ kèm badge đồng hồ cát trên asset đang chờ Lead duyệt xóa | Báo hiệu trực quan cho toàn đội biết ảnh sắp bị loại bỏ để không tốn thời gian bàn luận hay copy vào Figma | effort S | impact 4 | https://motion.dev/docs/react-gestures

4. **Biên bản kiểm toán xóa minh bạch (Deletion Audit Log & Rejection Reason)** — Lead từ chối xóa kèm phản hồi nhanh hoặc lý do, lưu lại lịch sử ai yêu cầu xóa và ai duyệt | Tăng tính minh bạch trong nhóm và ngăn chặn việc spam đề xuất xóa các ảnh quan trọng | effort M | impact 3 | https://github.com/drizzle-team/drizzle-orm

5. **Phiên biểu quyết Dot-voting có giới hạn thời gian (Timed Dot-Voting Sessions)** — Lead tạo phiên vote (3-5 phút), cấp mỗi thành viên số lượng dot cố định (vd: 5 dot) để phân bổ vào các concept yêu thích | Ngăn chặn hiện tượng vote dàn trải, buộc cả team tập trung chốt ý tưởng nhanh trước khi thiết kế | effort M | impact 5 | https://github.com/yjs/yjs

6. **Biểu đồ nhiệt đồng thuận trực quan trên Canvas (Consensus Canvas Heatmap)** — Lớp phủ heatmap sử dụng thuật toán điểm ảnh dựa trên mật độ tim và phiếu vote để làm nổi bật vùng ý tưởng hot nhất | Cho phép team và khách hàng nhìn thấy xu hướng thẩm mỹ nổi trội ngay trên canvas mà không cần mở bảng số liệu | effort M | impact 4 | https://github.com/mourner/simpleheat

7. **Trích xuất Shortlist 1-click sang cụm riêng (Shortlist Cluster Generator)** — Tự động gom các ảnh đạt mốc vote/heart cao nhất thành một frame/cụm mới gọn gàng ở góc canvas hoặc chế độ xem riêng | Giúp designer chỉ cần tập trung copy nhóm ảnh tinh hoa này vào Figma mà không bị loãng bởi hàng trăm ảnh thô | effort M | impact 5 | https://github.com/antvis/layout

8. **Đồng bộ lượt tim và vote siêu nhẹ thời gian thực (CRDT Heart & Vote Counters)** — Lưu trữ lượt reaction dưới dạng Y.Map/Y.Array với ID người dùng để khử trùng lặp và đồng bộ tức thì không xung đột qua WebRTC/WebSocket | Đảm bảo khách hàng và designer ở xa thấy số lượng vote nhảy đồng bộ mượt mà không lo race condition | effort M | impact 4 | https://github.com/yjs/y-websocket

9. **Bong bóng Avatar người vote xếp lớp trên ảnh (Facepile Vote Avatars)** — Xếp chồng các avatar tròn nhỏ của những người đã vote/heart ngay góc thẻ ảnh, hover để xem chi tiết ai đã vote | Cá nhân hóa moodboard, tạo động lực tương tác cho team và giúp Lead biết client đã ưng mắt thiết kế nào | effort S | impact 4 | https://github.com/radix-ui/primitives

10. **Chế độ bỏ phiếu kín tránh thiên kiến (Blind Voting Mode)** — Lead kích hoạt chế độ ẩn toàn bộ số tim và danh tính người vote cho đến khi phiên kết thúc | Tránh hiệu ứng đám đông (bandwagon effect) khi designer cấp dưới hoặc khách hàng bị tâm lý vote theo sếp | effort S | impact 4 | https://github.com/zustandjs/zustand

11. **Bảng xếp hạng Shortlist nổi nhanh (Floating Leaderboard HUD)** — Thanh widget ghim góc màn hình hiển thị Top 10 ảnh nhiều vote nhất kèm khả năng click để pan canvas thẳng tới vị trí ảnh | Giúp mọi người nhanh chóng duyệt qua những ý tưởng dẫn đầu mà không phải zoom lướt khắp moodboard khổng lồ | effort S | impact 4 | https://motion.dev/docs/react-animation

12. **Phân loại Reaction theo tiêu chí thiết kế (Multi-Criteria Design Reactions)** — Cho phép thả cảm xúc theo 3 tiêu chí: Màu sắc (🎨), Bố cục (📐), Typography (🔤) thay vì chỉ một nút tim chung chung | Đem lại insight cụ thể hơn cho designer biết chính xác điểm mạnh của tài liệu tham khảo | effort S | impact 3 | https://github.com/shadcn-ui/ui

13. **Hiệu ứng bùng nổ Confetti ăn mừng Shortlist (Shortlist Milestone Confetti)** — Kích hoạt hiệu ứng hạt confetti và âm thanh nhẹ khi một asset đạt đủ ngưỡng phiếu vote quy định của chiến dịch | Tạo cảm giác thích thú và trải nghiệm cao cấp cho team khi tìm ra được visual concept chiến thắng | effort S | impact 3 | https://github.com/catdad/canvas-confetti

14. **Bộ lọc Canvas theo ngưỡng Vote & Heart (Consensus Threshold Slider)** — Thanh trượt filter trên thanh công cụ cho phép ẩn các ảnh có ít hơn N vote để dọn sạch tầm nhìn tức thì | Trực tiếp giải quyết nguy cơ moodboard thành bãi rác không tìm kiếm được bằng cách lọc bớt ảnh rác | effort S | impact 4 | https://github.com/radix-ui/primitives/tree/main/packages/react/slider

15. **Thông báo đẩy Toast khi có đề xuất xóa hoặc Shortlist (Actionable Toast Notifications)** — Toast thông báo tới Lead kèm nút duyệt nhanh khi có designer đề nghị xóa ảnh rác hoặc khi ảnh vào Shortlist | Giúp Lead xử lý việc duyệt mà không cần phải chủ động canh mở bảng quản trị | effort S | impact 3 | https://github.com/emilkowalski/sonner

16. **Nút giữ lâu để tăng tốc thả tim (Hold-to-Burst Continuous Hearts)** — Thao tác bấm giữ nút tim để bắn liên hoàn nhiều tim kèm scale spring animation tăng dần kích thước | Tạo độ nảy và cảm xúc thỏa mãn khi designer cực kỳ tâm đắc với một bức ảnh tham khảo | effort S | impact 3 | https://github.com/minwork/use-long-press

17. **Cảnh báo xóa thông minh cho Asset có lượt Vote cao (High-Consensus Delete Warning)** — Cảnh báo và yêu cầu xác nhận 2 bước nếu có ai đó đề xuất xóa một asset đang có nhiều tim hoặc vote từ client | Ngăn chặn việc bấm nhầm làm xóa mất những ảnh khách hàng đã ưng ý | effort S | impact 4 | https://github.com/radix-ui/primitives/tree/main/packages/react/alert-dialog

18. **Lịch sử thu hồi phiếu bầu cho phiên vote (Vote Retraction & Undo Window)** — Cung cấp nút hoàn tác vote nhanh trong 5 giây hoặc cho phép gỡ phiếu trước khi Lead khóa phiên biểu quyết | Đem lại sự linh hoạt cho thành viên khi lỡ bấm nhầm hoặc thay đổi ý kiến khi xem xét thêm concept khác | effort S | impact 2 | https://github.com/pmndrs/zustand

19. **Xuất báo cáo đồng thuận gửi Client dạng PDF/Web tóm tắt (Client Consensus Summary Deck)** — Tạo trang tóm tắt các ảnh được nhiều vote nhất kèm tỷ lệ đồng thuận để gửi nghiệm thu hoặc họp kickoff với khách | Giúp khách hàng nắm rõ tiến độ chọn moodboard mà không cần phải lạc vào canvas vô tận | effort M | impact 3 | https://github.com/diegomura/react-pdf

20. **Tự động đề xuất xóa các ảnh không tương tác sau chiến dịch (Zero-Engagement Auto-Prune Suggestion)** — Sau khi chiến dịch hoàn thành, hệ thống tự động gom các ảnh 0 tim, 0 vote vào danh sách gợi ý cho Lead dọn dẹp 1 nút | Giữ cho hệ thống SQLite trên máy chủ cá nhân không bị phình to bởi hàng trăm ảnh rác vô giá trị | effort M | impact 4 | https://github.com/drizzle-team/drizzle-orm

### Top 5
1. **1. Phân quyền vai trò và bảo vệ xóa tại mức dữ liệu (RBAC Guard)** — Cốt lõi của brief: team/client chỉ được tương tác, tuyệt đối chỉ có Lead mới được quyền duyệt xóa tài nguyên.
2. **2. Hàng đợi duyệt xóa của Lead dạng ngăn kéo trượt (Deletion Approval Drawer)** — Biến quy trình xin xóa thành một workflow mượt mà, Lead kiểm soát rác tiện lợi mà không làm hỏng trải nghiệm moodboard.
3. **5. Phiên biểu quyết Dot-voting có giới hạn thời gian (Timed Dot-Voting Sessions)** — Giải quyết bài toán chốt ý tưởng nhanh của team design, biến moodboard từ bãi lưu trữ thụ động thành công cụ chốt moodboard chiến dịch.
4. **7. Trích xuất Shortlist 1-click sang cụm riêng (Shortlist Cluster Generator)** — Kết nối trực tiếp với thói quen của designer: chỉ cần cụm ảnh chiến thắng để copy-paste nhanh sang Figma.
5. **6. Biểu đồ nhiệt đồng thuận trực quan trên Canvas (Consensus Canvas Heatmap)** — Trực quan hóa dữ liệu vote ngay trên canvas vô tận, giúp cả team và khách hàng cảm nhận được hướng đi hình ảnh nổi bật tức thì.
