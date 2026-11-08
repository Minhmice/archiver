# FigmaCopy

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **Chuẩn hoá WebP/AVIF sang PNG Blob trước khi ghi Async Clipboard** — Trình duyệt và Figma Desktop/Web chỉ nhận ổn định MIME `image/png` trên clipboard OS, ghi trực tiếp WebP/AVIF sẽ throw exception hoặc Figma không paste được | Đảm bảo ảnh lưu dạng `optimize` (WebP/AVIF) vẫn copy-paste mượt vào Figma | S | 5 | [MDN ClipboardItem](https://developer.mozilla.org/en-US/docs/Web/API/ClipboardItem)

2. **Feature detection qua `ClipboardItem.supports()` trước khi ghi format** — Kiểm tra runtime trình duyệt có hỗ trợ ghi MIME type mong muốn thay vì đoán mò hoặc crash uncaught error | Tránh lỗi silent crash trên Firefox / Safari khi user bấm Ctrl+C | S | 4 | [web.dev Baseline ClipboardItem.supports](https://web.dev/blog/baseline-clipboard-item-supports)

3. **Chuyển đổi Client-side Canvas sang PNG Blob bằng `createImageBitmap` + `OffscreenCanvas`** — Giải mã ảnh WebP/AVIF/JPEG và xuất blob PNG chuẩn sRGB trong Web Worker / background thread mà không lag main canvas UI | Tránh đơ giật UI moodboard vô tận khi user copy ảnh độ phân giải lớn | M | 5 | [MDN OffscreenCanvas.convertToBlob](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas/convertToBlob)

4. **Multi-image Clipboard payload qua Multipart HTML wrapper `text/html`** — Async Clipboard không hỗ trợ mảng nhiều `image/png` trong 1 lần copy trên hầu hết OS, đóng gói nhiều thẻ `<img src="data:image/png;base64,...">` vào MIME `text/html` đồng thời cùng 1 item PNG chính | Cho phép designer chọn nhiều asset cùng lúc trên moodboard rồi Ctrl+V vào Figma tạo thành hàng loạt layer song song | M | 5 | [web.dev Async Clipboard API](https://web.dev/articles/async-clipboard)

5. **Lấy trực tiếp file gốc Full-res thay vì thumbnail preview canvas khi copy** — Hook Ctrl+C lấy asset URL gốc từ SQLite/VPS backend thay vì đọc từ HTMLImageElement đang resize nhỏ trên viewport | Designer paste vào Figma luôn có resolution sắc nét nhất để làm mockups/production | S | 5 | [Fetch API Blob](https://developer.mozilla.org/en-US/docs/Web/API/Response/blob)

6. **Hỗ trợ Copy vector `image/svg+xml` nguyên bản qua ClipboardItem** — Với file vector/logo được lưu, ghi trực tiếp `image/svg+xml` và `text/plain` code SVG vào clipboard | Figma paste vector thành native vector nodes (paths/shapes) thay vì raster ảnh vỡ hạt | S | 5 | [web.dev Copy Images to Clipboard](https://web.dev/articles/clipboard/copy-images)

7. **Dual-write Clipboard payload: song song `image/png` và `text/html`** — Tạo `new ClipboardItem({ 'image/png': pngBlob, 'text/html': htmlBlob })` trong một lần ghi | Figma ưu tiên đọc bitmap sạch trong khi các ứng dụng chat/doc khác vẫn nhận đúng thumbnail + metadata link | S | 4 | [MDN Clipboard.write](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/write)

8. **Deferred Clipboard Rendering bằng Promise-based ClipboardItem** — Truyền Promise trả về Blob vào `ClipboardItem` constructor thay vì chờ tải xong toàn bộ ảnh lớn mới gọi `navigator.clipboard.write` | Thoả mãn user-activation transient gesture window của trình duyệt, tránh bị browser block permission do tải ảnh chậm | M | 5 | [web.dev Unblocking Clipboard Access](https://web.dev/articles/async-clipboard#delayed_clipboard_rendering)

9. **Drag-and-Drop kéo file trực tiếp từ Browser vào Figma qua `DownloadURL`** — Gán `e.dataTransfer.setData("DownloadURL", "image/png:asset.png:https://...")` trong sự kiện `dragstart` | Kéo thả trực tiếp asset từ moodboard thả sang app Figma Desktop hoặc cửa sổ thư mục OS mà không cần bấm Ctrl+C | M | 4 | [Chromium DataTransfer DownloadURL](https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API/Drag_data_store)

10. **DataTransfer File Injection qua Synthetic DataTransfer `items.add(File)`** — Khi bắt đầu kéo ảnh, fetch/blob tạo `new File([blob], filename)` rồi add vào `dataTransfer.items` | Chuẩn hoá kéo thả cross-platform sang Figma Web và Figma Desktop như kéo từ file explorer | M | 4 | [MDN DataTransfer.items.add](https://developer.mozilla.org/en-US/docs/Web/API/DataTransferItemList/add)

11. **Figma Companion Plugin dùng `figma.createImage` nạp trực tiếp qua local WebSocket/HTTP** — Viết 1 plugin Figma mini kết nối local server hoặc Yjs/realtime của moodboard, click 1 nút trên web là tự sinh Frame/Images trên Figma canvas | Bỏ qua hoàn toàn giới hạn clipboard OS, paste hàng chục ảnh nguyên kích thước đúng toạ độ | L | 4 | [Figma Developer Docs createImage](https://developers.figma.com/docs/plugins/api/properties/figma-createimage)

12. **Paste Metadata & Source Link kèm ảnh qua Clipboard `text/plain` fallback** — Ghi thêm `text/plain` chứa project name và direct link lưu trữ vào clipboard bên cạnh image Blob | Khi paste sang Discord/Slack/Notion thì ra link nguồn, paste vào Figma vẫn ra ảnh chuẩn | S | 3 | [Clipboard MIME Types Explained](https://clipboardinspector.com/blog/clipboard-mime-types-explained)

13. **Cache PNG converted Blob trên trình duyệt qua Cache API** — Lưu trữ các Blob PNG đã transcode từ WebP/AVIF vào trình duyệt bằng Cache API (`caches.open('vault-clipboard-png')`) | Bấm copy lần 2 cho cùng 1 ảnh diễn ra tức thì dưới 10ms, không tốn CPU transcode lại | S | 4 | [MDN Cache API](https://developer.mozilla.org/en-US/docs/Web/API/Cache)

14. **Ghost Drag Image Preview tối ưu ergonomics khi kéo nhiều ảnh** — Tạo visual drag preview tuỳ chỉnh (hiển thị stack thẻ ảnh nhỏ gọn + badge số lượng ảnh) qua `event.dataTransfer.setDragImage` | UX chuyên nghiệp, không bị che khuất màn hình Figma khi kéo cả nhóm ảnh sang | S | 3 | [MDN DataTransfer.setDragImage](https://developer.mozilla.org/en-US/docs/Web/API/DataTransfer/setDragImage)

15. **Context Menu Native Quick Action: "Copy for Figma" với toast preview** — Menu chuột phải và phím tắt `Cmd+Shift+C` chuyên biệt hiển thị toast preview kích thước (pixel/MB) kèm trạng thái chuyển đổi PNG | Designer nhận biết rõ asset đang được copy ở độ phân giải gốc hay nén | S | 3 | [Sonner Toast Notification](https://sonner.emilkowal.ski/)

16. **Tự động gắn Color Metadata Frame vào Figma thông qua SVG Clipboard format** — Đóng gói ảnh kèm các swatch màu chủ đạo (dominant colors) thành 1 cụm SVG chứa `<image>` + các ô màu hex vector khi chọn "Copy with Palette" | Designer paste vào Figma nhận được cả ảnh lẫn palette màu phục vụ moodboard thiết kế | M | 4 | [Figma SVG Import Specs](https://help.figma.com/hc/en-us/articles/360040028034-Add-images-and-videos-to-designs)

17. **CORS Safe Fetch Proxy cho ảnh link ngoài trước khi đưa vào Clipboard** — Thêm route streaming proxy trên backend self-host VPS để đính header `Access-Control-Allow-Origin: *` khi client fetch ảnh link ngoài chuyển thành Blob | Tránh dính lỗi CORS "Tainted Canvas" làm hỏng luồng Async Clipboard write | M | 5 | [MDN Canvas CORS](https://developer.mozilla.org/en-US/docs/Web/HTML/CORS_enabled_image)

18. **Batch Zip / Multi-file Drag bridge qua File System Access API & StreamSaver** — Hỗ trợ chọn 20-50 ảnh rồi kéo thả hoặc click tạo file zip ảo streaming trực tiếp sang Figma | Tiết kiệm băng thông và bộ nhớ khi team muốn import toàn bộ campaign vào Figma một lượt | M | 3 | [StreamSaver.js](https://github.com/jimmywarting/StreamSaver.js)

19. **Keyboard Shortcuts Sync (`Cmd+C` / `Ctrl+C`) lắng nghe theo Focus Canvas** — Xử lý listener bàn phím tại level viewport moodboard, intercept event `copy` native thay vì dựa vào selection text của browser | Trải nghiệm copy ảnh diễn ra tự nhiên tương tự làm việc trong Figma native | S | 4 | [MDN Element: copy event](https://developer.mozilla.org/en-US/docs/Web/API/Element/copy_event)

20. **Figma Plugin UI Import bằng Drag-and-Drop URL bridge qua PostMessage** — Tạo plugin Figma nhận sự kiện drop HTML link hoặc ID từ moodboard rồi tự fetch arrayBuffer đưa vào `figma.createImage` | Xử lý việc kéo ảnh mượt mà từ browser trực tiếp vào cửa sổ Figma plugin mà không bị nghẽn clipboard OS | M | 4 | [Figma Plugin postMessage](https://developers.figma.com/docs/plugins/api/properties/figma-ui-postmessage)

### Top 5
1. **Mục 1 (Chuẩn hoá WebP/AVIF sang PNG Blob trước khi ghi Async Clipboard)** — Đây là chốt chặn kỹ thuật quan trọng nhất: ảnh lưu ở chế độ `optimize` (WebP/AVIF) sẽ không thể paste vào Figma nếu không transcode sang PNG blob.
2. **Mục 5 (Lấy trực tiếp file gốc Full-res thay vì thumbnail preview canvas khi copy)** — Giữ đúng cam kết chất lượng sản phẩm: designer cần lấy ý tưởng/tài liệu độ nét cao nhất vào Figma, không phải ảnh thumbnail mờ từ grid/canvas.
3. **Mục 8 (Deferred Clipboard Rendering bằng Promise-based ClipboardItem)** — Ngăn chặn trình duyệt huỷ clipboard gesture do trễ mạng khi tải ảnh từ VPS cá nhân, đảm bảo lệnh copy luôn thành công 100%.
4. **Mục 4 (Multi-image Clipboard payload qua Multipart HTML wrapper `text/html`)** — Giải quyết hành vi cốt lõi của designer: chọn gom nhiều ảnh tham khảo cho một campaign và paste cùng lúc vào Figma chỉ với một lần nhấn phím.
5. **Mục 17 (CORS Safe Fetch Proxy cho ảnh link ngoài)** — Cứu cánh luồng copy khi lưu asset từ extension/link ngoài; thiếu proxy CORS sẽ khiến canvas bị tainted và Async Clipboard API hoàn toàn tê liệt.
