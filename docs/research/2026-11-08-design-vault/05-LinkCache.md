# LinkCache

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **MaxURL Unroller cho Pinterest/Behance/Dribbble** — Tự động chuyển URL thumbnail sang ảnh gốc full-res bằng rule engine regex từ pattern CDN phổ biến (`i.pinimg.com/736x/` -> `/originals/`, Behance `project_modules/max_1200` -> `/source/`, Dribbble `_1x.png` -> `_4x.png`) | Designer lướt web lưu ảnh thường chỉ lấy trúng thumbnail 736px, khi paste vào Figma thiết kế sẽ bị vỡ nét trầm trọng | effort M | impact 5 | https://github.com/qsniyg/maxurl

2. **In-Browser Extension Image Caching qua Canvas / Blobs** — Tiện ích mở rộng tải trực tiếp blob ảnh từ DOM qua context script bằng credential/cookie hiện tại của tab thay vì để server tải lại | Vượt qua triệt để lỗi hotlink blocks (HTTP 403 Forbidden do thiếu `Referer` hoặc chặn IP của laptop server cá nhân) | effort M | impact 5 | https://developer.chrome.com/docs/extensions/reference/api/offscreen

3. **Fallback Reverse Proxy với Spoofed Referer & User-Agent** — API route trung gian tải ảnh kèm header `Referer: <source_domain>` và rotating desktop User-Agent khi lưu link trực tiếp từ web app | Giúp tải trơn tru ảnh từ các trang có cơ chế Anti-Hotlinking khắt khe mà không bị trả về ảnh rỗng hoặc mã lỗi 403 | effort S | impact 4 | https://github.com/sindresorhus/got

4. **Trích xuất Metadata Đa Tầng qua Metascraper** — Tự động quét Open Graph, Twitter Cards, Schema.org/JSON-LD, fallback về HTML title/favicon khi paste link bài viết hoặc project | Hiển thị trọn vẹn context gốc (tên project, tác giả, mô tả chiến dịch) ngay trong bảng chi tiết ảnh khi click trên canvas | effort S | impact 4 | https://github.com/microlinkhq/metascraper

5. **Phân tích oEmbed Native cho Dribbble & Behance** — Tự động truy vấn endpoint oEmbed chuẩn của nền tảng thiết kế để lấy đúng kích thước gốc, embed player nếu là animation, và tên tác giả chính thức | Tránh phải cào HTML phức tạp và đảm bảo tính chính chủ của link nguồn | effort S | impact 3 | https://github.com/extractus/oembed-extractor

6. **Content-Addressable Storage (CAS) Dedup bằng SHA-256** — Băm hash SHA-256 dữ liệu nhị phân của ảnh tải về trước khi ghi vào ổ đĩa/SQLite để tái sử dụng cùng một file vật lý | Designer trong team cùng doom-scroll một chiến dịch sẽ lưu trùng lặp rất nhiều ảnh, giúp tiết kiệm bộ nhớ hạn chế của laptop server | effort S | impact 5 | https://github.com/sindresorhus/crypto-hash

7. **Dual-Tier Asset Storage Pipeline (`normal` vs `optimize`)** — Pipeline xử lý ảnh tự động: mode `normal` lưu file gốc nguyên bản, mode `optimize` dùng Sharp nén sang định dạng AVIF/WebP chất lượng cao | Đáp ứng đúng thiết lập người dùng đề ra trong brief, tối ưu dung lượng ổ cứng mà vẫn giữ nét căng khi paste vào Figma | effort M | impact 4 | https://github.com/lovell/sharp

8. **Tự Động Lưu Snapshot Toàn Trang WARC / Web Archive** — Lưu trữ snapshot trạng thái HTML tĩnh hoặc file WARC siêu nhẹ của trang web nguồn song song với ảnh cache | Bảo tồn toàn bộ ngữ cảnh thiết kế UI/UX khi link bài viết gốc bị chủ sở hữu đổi URL hoặc xóa bài sau này | effort L | impact 3 | https://github.com/harvard-lil/scoop

9. **Tích Hợp Wayback Machine Save API Khi Lưu Link** — Gửi request ngầm kích hoạt Internet Archive Wayback Machine lưu trữ trang nguồn ngay tại thời điểm designer bấm lưu (`https://web.archive.org/save/{url}`) | Cung cấp link dự phòng vĩnh viễn trong trường hợp portfolio của designer bị gỡ hoặc trang cá nhân ngưng hoạt động | effort S | impact 3 | https://github.com/mearman/mcp-wayback-machine

10. **Dead-Link Detection Background Worker** — Job nền định kỳ dùng HTTP `HEAD` request (hỗ trợ Exponential Backoff) để kiểm tra trạng thái sống/chết của link nguồn | Cảnh báo badge "Link đã chết" trên canvas để team biết ảnh chỉ còn bản cache duy nhất trong kho, tránh thất lạc tư liệu gốc | effort M | impact 4 | https://github.com/JustinBeckwith/linkinator

11. **One-Click Re-Fetch & Deep Link Refresh** — Nút bấm thủ công trên Asset Lightbox cho phép kéo lại toàn bộ ảnh gốc và metadata từ link nguồn khi trang đã cập nhật giao diện mới | Designer có thể chủ động update lại hình ảnh phân giải cao hơn nếu trước đó extension vô tình chỉ bắt được thumbnail | effort S | impact 3 | https://github.com/sindresorhus/got

12. **Domain-Specific Extractor cho Behance Modules** — Bộ parser chuyên biệt trích xuất tuần tự toàn bộ module ảnh gốc trong 1 project Behance từ URL bài post thay vì chỉ lấy ảnh đại diện cover | Designer lưu 1 case study có thể chọn kéo toàn bộ concept art về canvas chỉ với một thao tác dán link duy nhất | effort M | impact 4 | https://github.com/jibranfawaid/behance-scraper

13. **Pinterest Pinboard Batch Importer** — Cơ chế kéo toàn bộ Pin thuộc một board bí mật hoặc public vào project tương ứng trong app thông qua URL board | Tiết kiệm hàng giờ click lưu thủ công khi designer đã có sẵn board moodboard trên tài khoản Pinterest cá nhân | effort M | impact 4 | https://github.com/omkarcloud/pinterest-scraper

14. **Phát Hiện & Cảnh Báo Bản Quyền / Chống Tải (Protected Asset Detection)** — Nhận diện watermark, header bản quyền hoặc cơ chế chặn tải (DRM/Canvas rendering) của trang nguồn và thông báo rõ cho designer | Giúp team tránh lấy nhầm nguồn asset stock có bản quyền ngặt nghèo trước khi đưa vào dự án thương mại của khách hàng | effort S | impact 3 | https://github.com/microlinkhq/metascraper

15. **Perceptual Hashing (pHash) Tránh Lưu Trùng Khác Kích Thước** — Tính toán mã băm nhận thức pHash (Blockhash hoặc dHash) để phát hiện hai link khác nhau nhưng cùng chung một tác phẩm hình ảnh | Ngăn moodboard biến thành bãi rác chứa vô số ảnh giống hệt nhau nhưng khác độ phân giải hoặc khác crop nhẹ | effort M | impact 4 | https://github.com/bencevans/screenshot-hash

16. **Tự Động Bóc Tách Bảng Màu Trực Tiếp Lúc Fetch Link** — Trích xuất 5 mã màu chủ đạo (dominant colors) ngay từ buffer ảnh vừa cache và index trực tiếp vào cơ sở dữ liệu SQLite | Phục vụ chính xác tiêu chí tìm kiếm theo màu của app mà không cần chờ tác vụ AI nặng nề | effort S | impact 5 | https://github.com/RobinHai/colorthief

17. **Cơ Chế Phục Hồi Link Chết Bằng Tự Động Tìm Snapshot Archive.org** — Khi phát hiện link nguồn trả về 404, tự động truy vấn Wayback Machine Availability API để trỏ link phụ đến snapshot gần nhất | Designer vẫn có thể nhấp chuột để xem bài viết, bài phỏng vấn và ngữ cảnh thiết kế dù website gốc đã sập | effort S | impact 4 | https://github.com/macbre/wayback-machine

18. **Auto-Clean URL Tracking & UTM Parameters** — Chuẩn hóa URL trước khi lưu bằng cách loại bỏ toàn bộ query parameters rác (`utm_*`, `ref`, `fbclid`, `si`, `s_source`) | Đảm bảo tính nhất quán của link nguồn, cải thiện độ chính xác khi đối soát trùng lặp URL và tránh dead link do token hết hạn | effort S | impact 3 | https://github.com/sindresorhus/normalize-url

19. **Headless Browser Fallback Worker cho Trang Render Bằng Client-Side JS** — Sử dụng Playwright / Puppeteer nhẹ để render trang và bóc tách ảnh gốc khi request cào HTML tĩnh bị Cloudflare hoặc Vue/React SPA chặn | Đảm bảo 100% các website portfolio cá nhân của agency hiện đại đều có thể được lưu trữ mượt mà | effort L | impact 3 | https://github.com/simonw/shot-scraper

20. **Lưu Trữ Chi Tiết Tác Giả & Source Attribution vào Metadata** — Tự động bóc tách tên artist, link profile, avatar người sáng tạo và nền tảng gốc vào schema JSON của asset | Phục vụ nhu cầu trích dẫn nguồn khi lead trình bày ý tưởng với khách hàng và bảo đảm tính minh bạch khi chuyển giao dự án | effort S | impact 4 | https://github.com/microlinkhq/metascraper

### Top 5
- **1. MaxURL Unroller cho Pinterest/Behance/Dribbble**: Thiết kế moodboard mà ảnh thumbnail bị vỡ hạt thì không thể paste trực tiếp vào Figma làm tư liệu chuẩn cho designer.
- **2. In-Browser Extension Image Caching qua Canvas / Blobs**: Cách duy nhất giải quyết triệt để vấn đề 403 Forbidden do hotlink block từ Pinterest và Behance mà không làm sập server laptop cá nhân.
- **6. Content-Addressable Storage (CAS) Dedup bằng SHA-256**: Team nhiều người cùng lướt Pinterest cho 1 chiến dịch chắc chắn sẽ lưu trùng ảnh; tránh lãng phí ổ cứng trên laptop VPS cũ chạy 24/7.
- **16. Tự Động Bóc Tách Bảng Màu Trực Tiếp Lúc Fetch Link**: Đúng trọng tâm sản phẩm vì hệ thống đã bỏ tìm kiếm AI và dùng tìm kiếm theo màu làm phương thức truy xuất chính.
- **10. Dead-Link Detection Background Worker**: Links trên mạng luôn chết theo thời gian; cảnh báo link chết giúp team yên tâm dựa vào bản cached copy và không mất dấu tư liệu.
