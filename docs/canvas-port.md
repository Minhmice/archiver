# Port canvas sang project khác

**Điểm xuất phát: [`apps/web/src/canvas/`](../apps/web/src/canvas/), không phải [`src/app/`](../src/app/) ở repo root.** Giữ renderer và input ở frontend; thay dữ liệu, media và persistence bằng adapter của project đích. Không clone toàn bộ `main.tsx` để lấy một component.

## 1. Chọn phạm vi

- **Canvas độc lập:** pan/zoom/pinch, fit/reset, thẻ ảnh, chọn nhiều, kéo nhóm, xếp ảnh và focus. Dùng ảnh và store do host sở hữu.
- **Canvas nhiều ảnh:** giữ đủ DOM culling, Canvas 2D overview, atlas và worker decode. Nếu không giữ API batch gốc, thay lớp nạp ảnh của atlas; không trỏ code nguyên bản sang server không có route tương ứng.
- **Tuỳ nhu cầu:** upload/drop/paste, tìm kiếm/lọc, inspector tối giản, copy một ảnh PNG và lưu camera theo board. Không bắt buộc giữ extension hoặc backend Archiver.
- **Bỏ phần quản trị:** đăng nhập/bootstrap, lead/designer/task-giver/client, invite/share/pairing, membership, review xoá/trash, checkpoint, reaction/activity và AI Studio. Realtime, backend và backup chỉ giữ nếu app đích có nhu cầu tương ứng. Nếu đã có quyền truy cập ở host, giữ kiểm tra phía server cho mutation và media thay vì dùng `editable` làm ranh giới bảo mật.

## 2. Bản đồ copy và thay thế

| Phần | Nguồn | Việc cần làm ở app đích |
|---|---|---|
| Toạ độ & layout | [`types.ts`](../apps/web/src/canvas/types.ts), [`camera.ts`](../apps/web/src/canvas/camera.ts), [`interaction.ts`](../apps/web/src/canvas/interaction.ts), [`layout.ts`](../apps/web/src/canvas/layout.ts), [`spatial.ts`](../apps/web/src/canvas/spatial.ts) | Dùng hệ world/CSS pixel hiện có; giữ RBush và ID ổn định. Đổi giới hạn batch/toạ độ nhất quán với store đích nếu cần. |
| Camera & input | [`cameraMotion.ts`](../apps/web/src/canvas/cameraMotion.ts), [`useAirCamera.ts`](../apps/web/src/canvas/useAirCamera.ts), [`useBoardInput.ts`](../apps/web/src/canvas/useBoardInput.ts) | Cắm callback chọn/lưu, thay `useToast` bằng notifier của host hoặc giữ [`Toasts.tsx`](../apps/web/src/ui/Toasts.tsx) cùng provider/CSS. Đổi namespace camera trong `localStorage` nếu dùng chung origin. |
| Renderer & focus | [`Moodboard.tsx`](../apps/web/src/canvas/Moodboard.tsx), [`Focus.tsx`](../apps/web/src/canvas/Focus.tsx), [`Focus.css`](../apps/web/src/canvas/Focus.css), [`AssetCard.tsx`](../apps/web/src/ui/AssetCard.tsx) | Tách import type khỏi `api.ts`, cấp URL phù hợp và thay xử lý `onDenied`. Giữ ancestor có chiều cao xác định, vị trí tương đối, viewport clip và lớp HUD trên layer ảnh. |
| CSS & motion | [`styles.css`](../apps/web/src/styles.css), [`motion.ts`](../apps/web/src/ui/motion.ts), [`util.ts`](../apps/web/src/ui/util.ts) | Mang phần canvas/asset/HUD/focus, token dùng tới, class nút, focus ring và reduced motion; không copy CSS của app shell hoặc panel không dùng. Các import runtime trực tiếp dùng React, RBush, Framer Motion và Lucide. |
| Overview | [`Overview.tsx`](../apps/web/src/canvas/Overview.tsx), [`atlas.ts`](../apps/web/src/canvas/atlas.ts), [`thumbnailDecoder.ts`](../apps/web/src/canvas/thumbnailDecoder.ts), [`thumbnail.worker.ts`](../apps/web/src/canvas/thumbnail.worker.ts) | Giữ đường build module worker, đường fallback khi worker không dùng được, quản lý fetch/bitmap/atlas theo vòng đời board. Chọn adapter media trước khi bật overview. |
| Tích hợp mẫu | [`main.tsx`](../apps/web/src/main.tsx), [`api.ts`](../apps/web/src/api.ts) | Chỉ đọc làm mẫu. Thay shell Archiver bằng adapter; không copy `BoardSynchronizer` hoặc `useRealtime` nếu host không dùng giao thức Archiver. |

### Hợp đồng tối thiểu của adapter

- **Placement:** `id`, `x`, `y`, `width`, `height`, `revision` và thứ tự lớp. `x/y` là góc trên trái trong world; kích thước dương, hữu hạn. `id` định danh placement; `assetId` định danh media, có thể dùng lại giữa nhiều placement. Sắp `items` theo `zIndex` và thứ tự ổn định khi bằng nhau: DOM dùng CSS `z-index`, overview vẽ theo thứ tự danh sách và hit-test chọn item cuối trong các điểm trúng.
- **Media:** `name`, `status`, `mediaUrl`, `thumbnailUrl`, `assetId`; mapping thêm `sourceUrl`, `pendingDelete` hoặc metadata chỉ nếu giữ UI tương ứng. Tách type render mới bằng các trường component thật sự đọc, hoặc map đủ [`BoardItem`](../apps/web/src/api.ts) nếu giữ nguyên renderer ban đầu. Không buộc record canvas phải có actor hay role.
- **Read model:** host giữ toàn bộ placement sống và từ đó tạo danh sách đang hiển thị, `byId`, RBush và IDs được chọn. Lọc phải bỏ selection đã ẩn, không bỏ ảnh được chọn chỉ vì chúng nằm ngoài viewport. Xếp ảnh cần cả placement không lọt filter để tránh đè ảnh ẩn.
- **Write model:** host xử lý `onSelect(ids)`, `onMove([{ id, x, y, revision }])` và `onLayout()`. `onLayout` tính `arrangeImages` từ snapshot hiện tại, rồi gửi batch vào cùng đường lưu với `onMove`. `[]` không cần ghi; `null` là không tìm được chỗ, cần báo lỗi. Drag offset là preview, không phải dữ liệu lưu. Áp dụng cả batch rồi đọc lại trạng thái chuẩn; giữ revision check nếu có nhiều writer. Với app local-only, store có thể lưu cả batch vào local DB mà không cần cookie, realtime hay tài khoản.
- **Camera:** lưu riêng theo board; không ghi camera hoặc selection vào record ảnh. `settings.inertia` và `settings.blur` thuộc UI của người dùng, có thể để host cung cấp hai cờ.

### Media với và không có backend Archiver

- DOM lấy `thumbnailUrl`/`mediaUrl`; `AssetCard` nối `size=128|320` vào URL thumbnail khi chọn variant số. Nếu host dùng URL ký hoặc URL tĩnh không hỗ trợ query này, đổi sang resolver trả từng variant; không sửa URL đã ký bằng nối chuỗi. Focus gốc thay `variant=display` thành `variant=original` rồi fallback về URL display; chuyển sang resolver tương tự nếu giao thức host khác.
- Atlas gốc gọi `POST /api/projects/:projectId/thumbnails` với `{ assetIds, size }`, cookie và `X-Vault-Request`. Mỗi frame trả về có `uint32` big-endian index theo thứ tự request, `uint32` big-endian byte length, rồi bytes ảnh; item thiếu có thể không xuất hiện. Giữ protocol/abort/status nếu tái dùng [`thumbnails.ts`](../apps/server/src/thumbnails.ts), hoặc thay riêng lớp fetch trong `atlas.ts` bằng adapter blob cho host. Không nhầm `thumbnailUrl` trong key invalidation với batch request URL.
- Giữ fallback ảnh lỗi/source-only, cleanup `objectURL`, các bitmap không còn dùng và các request stale. Nếu bỏ cache biến thể, ghi rõ gánh nặng băng thông/decode; đừng gọi việc copy renderer DOM là đã port đường overview.

## 3. Trình tự bàn giao cho project đích

1. Dựng một trang fixture của host với ảnh ngang, dọc, vuông, ảnh lỗi và ít nhất hai ảnh chồng lên nhau. Xác nhận pan/zoom dưới con trỏ, chọn bằng Shift, drag nhóm, fit/reset, focus, bàn phím và touch trước khi nối ingest.
2. Nối store. Test xếp từ hai ảnh hỗn hợp, giữ size, tránh ảnh ngoài nhóm đang bị ẩn, không lưu nếu kết quả không đổi và reload vẫn ra toạ độ mới. Nếu có backend, kiểm tra revision cũ bị từ chối và không lưu nửa batch.
3. Nối media variants và atlas nếu cần. Thử mật độ khiến renderer đổi giữa DOM và overview, zoom ngược lại, đổi board trong lúc fetch/decode, máy không dùng worker, DPR khác nhau và reduced motion. Rendering không được làm mất selection hoặc đổi hit-test.
4. Nối các thao tác tuỳ chọn như upload, tìm kiếm và clipboard sau khi canvas đã chạy với store riêng. Với clipboard, chỉ giữ luồng một ảnh PNG nếu port nguyên chức năng; test trình duyệt và Figma đích nếu cần cam kết tương thích.
5. Xác nhận route canvas của app đích không cần account, invite, share, role hoặc các bảng quản trị của Archiver. Kiểm tra licence/quyền tái sử dụng code và asset trước khi đưa sang repo khác; README hiện không công bố license public.

## Kiểm tra hẹp từ repo nguồn

```sh
npm --workspace @archiver/web test -- src/canvas/camera.test.ts src/canvas/interaction.test.ts src/canvas/layout.test.ts src/canvas/spatial.test.ts
npm --workspace @archiver/web test -- src/canvas/atlas.test.tsx src/canvas/thumbnailDecoder.test.ts
npm --workspace @archiver/web run typecheck
```

Đọc tiếp: [Canvas và motion](canvas-runtime.md), [Hiệu năng](performance.md), [Kiến trúc toàn app](architecture.md). Những lệnh trên kiểm tra repo nguồn; project đích cần smoke riêng với adapter thực tế.
