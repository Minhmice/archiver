# Hiệu năng và giới hạn tài nguyên

Tài liệu này mô tả cơ chế và hằng số quan sát được trong source, không đưa ra cam kết FPS, độ trễ hay sức chứa. Chi phí thực tế phụ thuộc số placement và asset riêng, kích thước ảnh, trình duyệt, thiết bị, mạng, ổ đĩa và mức đồng thời. Hành vi camera, selection và chuyển renderer được trình bày thêm tại [canvas-runtime.md](canvas-runtime.md).

## Browser: chọn vùng và ảnh cần vẽ

[`spatial.ts`](../apps/web/src/canvas/spatial.ts) lập chỉ mục RBush cho hình chữ nhật placement; `withItems` tái sử dụng cây khi ID và hình học không đổi, nhưng map item được cập nhật để metadata mới không bị cũ. [`main.tsx`](../apps/web/src/main.tsx) lập index trên tập đã lọc và chưa xóa. [`Moodboard.tsx`](../apps/web/src/canvas/Moodboard.tsx) truy vấn viewport mở rộng 90 CSS px quy đổi sang world, rồi sắp theo thứ tự board; nếu vùng truy vấn bao toàn bộ bounds, nó dùng thẳng danh sách item. Trường hợp fit toàn board cỡ 113–1.024 item còn có thể giữ atlas cố định khi pan để không phải đổi tập ngay; đây là nhánh tối ưu, không phải cơ chế phân trang dữ liệu server.

Board gần dùng DOM card; khi số lượng hoặc kích thước biểu kiến vượt ngưỡng, overview canvas vẽ thumbnail thay thế. Ngưỡng vào/ra khác nhau để tránh nhấp nháy, còn atlas và DOM có giai đoạn handoff khi bay/zoom. [`interaction.ts`](../apps/web/src/canvas/interaction.ts), [`Moodboard.tsx`](../apps/web/src/canvas/Moodboard.tsx). Culling giảm số DOM node và các ảnh phải render, nhưng không có nghĩa là browser chỉ lưu hay chỉ lặp đúng số item nhìn thấy: tính bounds, một số nhánh overview và trạng thái board vẫn làm việc với các tập rộng hơn.

Với DOM card, cạnh lớn nhất sau khi nhân zoom và `devicePixelRatio` quyết định variant: `display` nếu cạnh >560 px hoặc item đang chọn; `thumbnail` mặc định nếu >320 và không thỏa điều kiện display; thumbnail 320 nếu >128 đến 320; thumbnail 128 nếu ≤128. Card giao viewport tải eager, phần overscan dùng lazy; ảnh dùng `decoding="async"`. [`Moodboard.tsx`](../apps/web/src/canvas/Moodboard.tsx), [`AssetCard.tsx`](../apps/web/src/ui/AssetCard.tsx). Focus fetch ảnh riêng và thử original trước; nguồn gốc có thể lớn hơn nhiều so với thumbnail. [`Focus.tsx`](../apps/web/src/canvas/Focus.tsx)

## Overview atlas, decode và vòng đời

[`Overview.tsx`](../apps/web/src/canvas/Overview.tsx) chọn budget từ `navigator.deviceMemory` nếu có, mặc định hint 4 GiB, cùng với kiểm tra heap tùy chọn của Chromium. Đây là hint, không đo tổng RAM hay GPU:

- `compact` khi device memory ≤2 GiB hoặc heap báo áp lực: tile cơ sở 32 px, 1 trang detail, ngân sách framebuffer 1.500.000 pixel.
- `balanced` cho trường hợp còn lại dưới 8 GiB: tile 48 px, 4 trang detail, framebuffer 3.200.000 pixel.
- `full` khi hint ≥8 GiB và không báo áp lực: tile 56 px, 8 trang detail, framebuffer 5.000.000 pixel.

`devicePixelRatio` cho canvas overview bị chặn bởi 2 và bởi căn bậc hai của `pixel budget / diện tích viewport`; đây là giới hạn kích thước backing store, không phải giới hạn tổng bộ nhớ GPU. Nếu heap báo áp lực khi đang chạy, budget hạ xuống compact và detail được giải phóng, nhưng atlas cơ sở hiện có được giữ để tránh tải lại ngay; tile cơ sở chỉ áp dụng budget mới khi atlas được tạo lại. Mỗi atlas cơ sở có tối đa 16 trang, mỗi trang 8×8 slot; atlas detail dùng tile 128 px và số trang theo budget. Các slot được quản lý theo asset ID/version, nên không được hiểu 1.024 slot như giới hạn placement của board hay bảo đảm mọi thumbnail luôn nằm trong cache. Khi hết chỗ, entry ít được dùng và không còn cần, hoặc overscan không ưu tiên, có thể bị thay bằng entry đang visible. [`atlas.ts`](../apps/web/src/canvas/atlas.ts)

Overview ưu tiên yêu cầu ảnh nằm trong viewport trước overscan. Batch tối đa 32 asset, thường tối đa 2 batch đồng thời; riêng overview với tile >32 và ≤64, ít nhất 256 request đang cần và không có detail thì có thể dùng 4 batch. Client gửi `POST /api/projects/:id/thumbnails` có credential; response là chuỗi frame `index:uint32`, `length:uint32`, bytes ảnh, hai số big-endian. Client tách batch khi nhận 413 và còn nhiều hơn một entry; ảnh thiếu hoặc decode lỗi có thể hiện placeholder. 401/403/404 kết thúc atlas và gọi luồng mất quyền. [`atlas.ts`](../apps/web/src/canvas/atlas.ts), [`thumbnails.ts`](../apps/server/src/thumbnails.ts), [`app.ts`](../apps/server/src/app.ts)

Atlas cơ sở thường yêu cầu size 64; khi cần detail có thể yêu cầu size 128 và tái sử dụng decode cho lớp detail. Yêu cầu detail bổ sung được trì hoãn 160 ms sau thay đổi camera/items để hạn chế tải khi đang chuyển động. Không đồng nhất kích thước thumbnail server với kích thước tile atlas: ảnh nguồn 64/128 được vẽ và scale vào tile ngân sách tương ứng. [`Overview.tsx`](../apps/web/src/canvas/Overview.tsx), [`atlas.ts`](../apps/web/src/canvas/atlas.ts)

[`thumbnailDecoder.ts`](../apps/web/src/canvas/thumbnailDecoder.ts) nối hàng đợi decode với worker; [`thumbnail.worker.ts`](../apps/web/src/canvas/thumbnail.worker.ts) đóng gói tối đa 32 blob/batch vào `OffscreenCanvas`, tối đa 4 lane decode trong worker, chuyển `ImageBitmap` và đóng ảnh sau khi dùng. Khi worker không tạo được hoặc lỗi, client fallback về `createImageBitmap` trên luồng chính; số native decode còn tồn tại được chặn ở 2 sau hủy. Worker rảnh bị thu hồi sau 650 ms. Abort hoặc dispose giải phóng request, bitmap và canvas; khi tab ẩn, overview xóa tài nguyên và khởi động lại khi hiện; đổi mạng online cũng khởi tạo lại. Mất context hạ xuống compact và có cơ chế khôi phục có giới hạn, không lặp vô hạn. [`Overview.tsx`](../apps/web/src/canvas/Overview.tsx), [`thumbnailDecoder.test.ts`](../apps/web/src/canvas/thumbnailDecoder.test.ts), [`atlas.test.tsx`](../apps/web/src/canvas/atlas.test.tsx)

`data-loaded` và `data-total` trên overview canvas là bộ đếm thumbnail theo danh sách item xử lý trong lần vẽ, hữu ích để quan sát trạng thái tải; chúng không phải số byte, thời gian, tổng asset của project hay bằng chứng mọi frame đã vẽ. Khi camera rời overview, atlas có thể được giữ tạm 30 giây, còn lớp atlas handoff có thể chờ decode DOM tối đa 1.500 ms. [`Moodboard.tsx`](../apps/web/src/canvas/Moodboard.tsx), [`Overview.tsx`](../apps/web/src/canvas/Overview.tsx)

## Server: đầu vào và budget

[`app.ts`](../apps/server/src/app.ts) lấy slot upload trước khi parse multipart; upload và remote ingest có limiter riêng, mỗi limiter tối đa `min(resourceBudget().jobs, 2)`. Upload có giới hạn body `25 MiB + 65.536 byte` để chứa multipart và giới hạn file thực tế 25 MiB. [`ingest.ts`](../apps/server/src/ingest.ts) giới hạn remote response cùng 25 MiB, timeout 15 giây mỗi request, tối đa ba redirect; mỗi lần tải lại kiểm tra địa chỉ public và các điều kiện URL. [`image-worker.ts`](../apps/server/src/image-worker.ts) kiểm tra định dạng/nội dung, giới hạn 40.000.000 pixel, kiểm tra SVG và decode kiểm chứng. Worker chấp nhận JPEG, PNG, WebP, AVIF, HEIF, GIF và SVG; UI có liệt kê PDF nhưng source xử lý ảnh không xác nhận hỗ trợ PDF. Các ràng buộc này vừa giới hạn tài nguyên vừa là ranh giới an toàn, không nên bỏ khi port.

[`resources.ts`](../apps/server/src/resources.ts) chọn capacity nhỏ nhất trong tổng bộ nhớ hệ thống, constrained memory và `ARCHIVER_MEMORY_MIB` nếu đặt số dương. Budget được lấy mẫu tối đa mỗi giây; headroom xét cả available memory và capacity trừ RSS:

- Capacity ≤1.280 MiB: `small` — 1 image job, 1 thread, cache xử lý ảnh 16 MiB, thumbnail cache 2 MiB, 2 batch và 4 read.
- Capacity >1.280 và <4.096 MiB: `medium` — 2 job, 1 thread, cache 24 MiB, thumbnail cache 6 MiB, 4 batch và 8 read.
- Capacity ≥4.096 MiB: `large` — 3 job, 2 thread, cache 32 MiB, thumbnail cache 12 MiB, 6 batch và 12 read.
- Khi headroom <192 MiB, chuyển `pressure`: 1 job, 1 thread, cache 4 MiB, thumbnail cache 0, 2 batch và 2 read. Khi đã chịu áp lực, ngưỡng giữ trạng thái là <320 MiB để tránh dao động liên tục.

Đây là cấu hình động của tiến trình, không phải tổng RAM tối đa hay cam kết không vượt ngưỡng. Image job chạy trong worker threads; worker rảnh được thu hồi sau 15 giây. Queue sao chép bytes để chuyển worker, nên giới hạn file không đồng nghĩa mỗi ảnh chỉ chiếm đúng dung lượng file trong RAM. [`ingest.ts`](../apps/server/src/ingest.ts)

Upload `async=1` có hàng đợi bền trên DB và file staging dưới media root; validation diễn ra trước khi xếp hàng. Source chờ xử lý được lưu trên đĩa, chỉ tái sử dụng buffer nếu bắt đầu ngay; khi khởi động có dọn staging mồ côi thuộc queue và phát lại job chưa lỗi. Lỗi giữ source để retry có kiểm soát; queue kiểm tra quyền lại khi xử lý và commit. Trước khi ghi staging hoặc blob, mã kiểm tra dung lượng khả dụng ít nhất bằng số byte cần ghi cộng 100 MiB; thiếu thì trả 507. Đường upload đồng bộ xử lý trực tiếp khác với đường queue. [`uploadQueue.ts`](../apps/server/src/uploadQueue.ts), [`app.ts`](../apps/server/src/app.ts), [`ingest.ts`](../apps/server/src/ingest.ts)

## Pyramid, CAS và cache thumbnail

[`image-worker.ts`](../apps/server/src/image-worker.ts) tạo WebP theo tỉ lệ `fit: inside`, không phóng ảnh nhỏ:

- `display`: cạnh tối đa 1.920 px, quality 82; ảnh động được xử lý với tùy chọn animation.
- `thumbnail`: cạnh tối đa 640 px, quality 80; ảnh preview này làm nguồn chung cho pyramid.
- `thumbnail_64`, `thumbnail_128`, `thumbnail_320`: cạnh tối đa tương ứng, quality 80. Màu đại diện được trích từ preview; mã giới hạn tối đa 5 màu.

`normal` giữ original, còn `optimize` dùng display làm nguồn chính nếu original chưa được giữ trước đó; chuyển một asset đã có original sang optimize không tự xóa original. [`ingest.ts`](../apps/server/src/ingest.ts). File và variant được lưu theo hash SHA-256, đường dẫn gồm hai ký tự đầu hash và phần còn lại; ingest kiểm tra size/hash trước khi tái sử dụng và sửa blob sai/hỏng. Bảng `image_processing_cache` gắn hash nguồn với `pipelineVersion = 2`; variant hợp lệ được chia sẻ và chỉ phần thiếu/hỏng được tạo lại. Cùng asset được serialize; cùng root/hash cũng được serialize để tránh xử lý trùng. [`ingest.ts`](../apps/server/src/ingest.ts), [`image-processing.test.ts`](../apps/server/src/image-processing.test.ts)

Asset cũ thiếu kích thước pyramid được backfill khi có yêu cầu: server thử thumbnail rồi display/original, có hai lane theo asset và chỉ một lane dùng nguồn lớn; sau khi chờ, kiểm tra lại bản hiện tại và điều kiện tồn tại trước khi commit. Điều này giảm làm trùng và tránh ghi kết quả cũ khi nguồn thay đổi, nhưng lần đọc đầu của dữ liệu cũ có thể tốn công chuyển đổi. [`ingest.ts`](../apps/server/src/ingest.ts), [`thumbnail-pyramid.test.ts`](../apps/server/src/thumbnail-pyramid.test.ts)

Endpoint batch nhận tối đa 32 ID và size tùy chọn 64, 128 hoặc 320; body tối đa 64 KiB, response tối đa 8 MiB. Server kiểm tra quyền theo project trước và sau xử lý; response media và batch đặt `Cache-Control: private, no-store`. Các giới hạn này không loại trừ cache nội bộ tiến trình: [`thumbnails.ts`](../apps/server/src/thumbnails.ts) dùng budget động ở trên, chỉ cache entry đủ nhỏ ≤128 KiB và định dạng nhận diện được; đọc cache vẫn kiểm tra metadata file, còn khi nạp phải xác minh hash CAS đã đăng ký. Key có root/project/path; các read cùng key đang chạy được chia sẻ, ưu tiên size 64 và có thể hủy khi không còn consumer. Batch/read có hàng đợi ưu tiên process-wide; chuyển đổi thumbnail legacy aliased chỉ có một lane. Chi tiết race, invalidation và hủy nằm trong [`thumbnail-cache.test.ts`](../apps/server/src/thumbnail-cache.test.ts) và [`thumbnails.test.ts`](../apps/server/src/thumbnails.test.ts).

## Đánh đổi và quan sát

- Tile nhỏ, giảm DPR và ưu tiên viewport đổi độ nét/mật độ lấy ngân sách bộ nhớ và bớt decode; số slot hữu hạn có thể gây tải lại khi pan qua tập ảnh lớn. Không suy ra kích thước chất lượng hiển thị từ asset count.
- Pyramid và processing cache tốn thêm dung lượng lưu trữ và công tạo ban đầu để phục vụ các lần xem sau bằng ảnh nhỏ. CAS loại trùng nội dung nhưng không thay thế kiểm tra quyền project, version hoặc kiểm tra blob hỏng.
- Queue, limiter và backpressure giới hạn tài nguyên đồng thời nhưng có thể tăng thời gian chờ; thời gian queue, xử lý, render, decode và network là các đoạn khác nhau. Đừng mô tả độ trễ queue là thời gian render của canvas.
- Có thể bật metrics tiến trình bằng `ARCHIVER_METRICS=1` khi chạy server trong môi trường kiểm thử an toàn. [`index.ts`](../apps/server/src/index.ts), [`resources.ts`](../apps/server/src/resources.ts), [`uploadQueue.ts`](../apps/server/src/uploadQueue.ts). Log mỗi 10 giây gồm RSS, heap, external, jobs, pressure, CPU, block I/O, event-loop p95/max; upload có `waitMs` và `processingMs`. Đây là counter/độ trễ event loop, không phải FPS hoặc benchmark end-to-end. Không đưa cookie, URL riêng, file gốc hay nội dung dự án vào kết quả chia sẻ.

## Kiểm tra có thể lặp lại, theo phạm vi

Các lệnh sau là **đề xuất**, không phải kết quả đã chạy cho tài liệu. Chạy từ root sau khi cài dependencies của workspace; mỗi lệnh chỉ nhắm các file liên quan, không chạy toàn bộ suite.

```bash
npm --workspace @archiver/web run test -- src/canvas/spatial.test.ts src/canvas/interaction.test.ts src/canvas/camera.test.ts src/canvas/layout.test.ts
npm --workspace @archiver/web run test -- src/canvas/atlas.test.tsx src/canvas/thumbnailDecoder.test.ts
npx tsx --test apps/server/src/image-processing.test.ts apps/server/src/thumbnail-pyramid.test.ts
npx tsx --test apps/server/src/thumbnail-cache.test.ts apps/server/src/thumbnails.test.ts
```

Các test này dùng fixture/mocks để kiểm tra logic, không thay thế phép đo browser thật. Để so sánh một thay đổi cụ thể, dùng project thử nghiệm với cùng tập ảnh được phép sử dụng, cùng viewport, DPR, browser, chế độ reduced motion và budget; ghi rõ cold/warm cache, trạng thái server và số asset/placement. Lặp lại cùng thao tác fit, pan, zoom gần và zoom xa; ghi số request thumbnail, kích thước transfer, thời gian tới trạng thái hiển thị mong muốn, bộ nhớ và trace frame trên thiết bị đang đo. Đo cả trường hợp hủy, tab ẩn/hiện, thiếu quyền và mất context khi môi trường hỗ trợ; đừng kết luận thiết bị khác có cùng kết quả. Không dùng dữ liệu sản xuất hoặc credential thật trong fixture/ảnh chụp.
