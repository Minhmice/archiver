# AnimationScout

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

### Bảng danh mục công cụ, thư viện, Agent Skills & Kỹ thuật chuyển động (34 mục)

| STT | Tên & URL | Phân loại & Hoạt động | Hiệu ứng mang lại | Độ khớp Infinite Canvas | Chi phí hiệu năng (Perf Cost) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | [Motion (Framer Motion)](https://github.com/motiondivision/motion) | React Motion Lib (~26k ⭐, rất tích cực) | Vật lý Spring, gesture drag, layoutId shared element morph | Cực cao; làm card drag & inspect expand | Vừa; GPU transform/opacity, tránh re-render DOM cây lớn |
| 2 | [GSAP + Flip Plugin](https://github.com/greensock/GSAP) | Animation Engine (~19k ⭐, chuẩn công nghiệp) | Timeline cinema, FLIP transition state, lagSmoothing | Cao; morph toạ độ card giữa các view mode | Thấp; tối ưu batch DOM reads/writes siêu mượt |
| 3 | [@web-kits/motion-blur](https://github.com/raphaelsalaja/motion-blur) | DOM Motion Blur Lib (Raphael Salaja, 2026) | Vệt mờ tốc độ camera 180° shutter bằng Echo/SVG/Squeeze | Rất cao; vệt mờ khi quăng card hoặc lia canvas | Vừa; tự động tắt khi dừng, tính toán theo frame-rate |
| 4 | [next-view-transitions](https://github.com/shuding/next-view-transitions) | View Transitions API (~2k ⭐, Vercel/Shu Ding) | Chuyển trang/chế độ xem mượt bằng CSS View Transitions native | Rất cao; chuyển canvas sang masonry không giật | Cực thấp; trình duyệt snapshot compositing native |
| 5 | [@use-gesture/react](https://github.com/pmndrs/use-gesture) | Gesture Engine (~6k ⭐, Pmndrs) | Bắt pan, pinch-to-zoom, wheel delta, quán tính momentum | Cốt lõi; điều khiển camera canvas vô tận | Rất thấp; chạy ngoài React render loop với ref |
| 6 | [Lenis](https://github.com/darkroomengineering/lenis) | Smooth Scroll (~7k ⭐, active) | Lerp quán tính, đồng bộ RAF ticker cho scroll/pan | Cao; làm mượt chuyển động chuột và bàn phím | Cực thấp; chỉ can thiệp tính toán toạ độ lerp |
| 7 | [tldraw (Camera System)](https://github.com/tldraw/tldraw) | Canvas SDK (~37k ⭐, active) | Thuật toán `zoomToBounds`, `slideCamera` friction, EASINGS | Cực cao; chuẩn kiến trúc camera vô tận | Rất thấp; nội suy math thuần túy trên tick |
| 8 | [Anime.js v4](https://github.com/juliangarnier/anime) | Micro-animation Engine (~49k ⭐, v4 active) | Stagger matrix, morph path SVG, timeline phức tạp | Trung bình; dùng cho icon, heart micro-particles | Rất thấp; bundle nhẹ (<10KB) |
| 9 | [@react-spring/web](https://github.com/pmndrs/react-spring) | Physics Spring (~28k ⭐, Pmndrs) | Lò xo vật lý gián đoạn mượt (interruptible springs) | Cao; kéo thả card có khối lượng va đập | Thấp; animate trực tiếp lên DOM node qua animated components |
| 10 | [@formkit/auto-animate](https://github.com/formkit/auto-animate) | Zero-config Morph (~13k ⭐) | Tự động tween toạ độ DOM khi thêm/xóa/xếp lại | Cao; áp dụng ngay cho filter palette màu, masonry grid | Rất thấp; 1 dòng code, tự hook ResizeObserver |
| 11 | [OGL](https://github.com/oframe/ogl) | Minimal WebGL Lib (~3.5k ⭐, siêu nhẹ) | Shader background lưới, quang sai màu (chromatic aberration) | Cực cao; shader canvas vô tận 60/120fps | Cực thấp; render WebGL trực tiếp, <30KB bundle |
| 12 | [PixiJS + pixi-viewport](https://github.com/davidfig/pixi-viewport) | WebGL 2D Engine (~42k ⭐ + 1.2k ⭐) | Render hàng vạn card ảnh vô tận kèm culling và spring zoom | Rất cao; khi canvas có >500 ảnh | Siêu tối ưu; batch draw calls, không nghẽn DOM |
| 13 | [Vaul](https://github.com/emilkowalski/vaul) | Drawer Primitives (~6.5k ⭐, Emil Kowalski) | Drawer vuốt kéo iOS curve `cubic-bezier(0.32, 0.72, 0, 1)` | Cao; bảng metadata chi tiết ảnh trượt từ đáy/hông | Rất thấp; transform native, hỗ trợ threshold drag |
| 14 | [Sonner](https://github.com/emilkowalski/sonner) | Toast System (~8k ⭐, Emil Kowalski) | Toast xếp chồng, hover bung lò xo, dismiss mượt | Cao; thông báo "Đã copy vào Figma", "Đã lưu link" | Rất thấp; GPU transform |
| 15 | [cmdk](https://github.com/pacocoursey/cmdk) | Command Palette (~9k ⭐, Paco Coursey) | Hộp lệnh Cmd+K với container height morphing mượt | Cao; menu tìm kiếm màu/tag trung tâm | Rất thấp; CSS transition composited |
| 16 | [Theatre.js](https://github.com/theatre-js/theatre) | Cinematic Sequencer (~12k ⭐) | Timeline studio trực quan, keyframe đồ họa điện ảnh | Vừa; tạo cinematic camera tour cho campaign lớn | Vừa; thích hợp chạy cinematic showcase mode |
| 17 | [motion-primitives](https://github.com/ibelick/motion-primitives) | UI Kit (Ibelick, ~4k ⭐) | Text morph, dialog mở rộng từ trigger, animated tabs | Cao; nút view mode switch, thanh filter | Thấp; xây dựng trên Framer Motion |
| 18 | [Magic UI](https://github.com/magicuidesign/magicui) | Visual FX Lib (~16k ⭐) | Animated beam, grid pattern, border beam glow | Cao; hiệu ứng neon viền card khi copy sang Figma | Vừa; CSS thuần và canvas nhẹ |
| 19 | [three-html-render](https://github.com/repalash/three-html-render) | DOM-to-WebGL Texture (WebGL pipeline) | Render live DOM thành texture để áp shader biến dạng | Cao; uốn cong card ảnh khi zoom tốc độ cao | Cao; chi phí capture SVG foreignObject/HTML canvas |
| 20 | [pmndrs/maath](https://github.com/pmndrs/maath) | Math Utilities (~2.5k ⭐, Pmndrs) | `damp3`, `dampE`, `lerp` độc lập frame-rate cho camera | Cực cao; zoom canvas mượt không giật khi drop FPS | Cực thấp; math thuần túy trong RAF |
| 21 | [awesome-motion-design-agent-skills](https://github.com/frankxai/awesome-motion-design-agent-skills) | Claude Code Skills Repo (2026) | Cung cấp prompt skill điều khiển GSAP/Motion/Lottie | Cao; chuẩn hoá logic animation trong toàn bộ app | Không tốn runtime; hỗ trợ sinh code chuẩn |
| 22 | [LottieFiles/motion-design-skill](https://github.com/LottieFiles/motion-design-skill) | Agent Skill Repo (LottieFiles) | Quy tắc Disney 12 principles cho UI (staging, anticipation) | Cao; timing nhịp nhàng cho card rơi và nảy | Không tốn runtime |
| 23 | [Schoepplake/framer-motion-skill](https://github.com/Schoepplake/framer-motion-skill) | Claude Code Skill | Chuẩn hoá kiến trúc layoutId, variants, exit animation | Cao; tránh lỗi layout jump trong Next.js App Router | Không tốn runtime |
| 24 | [C-Jeril/framer-motion-skills](https://github.com/C-Jeril/framer-motion-skills) | Agent Skill Repo | Skill điều phối choreography và gesture mượt | Cao; quản lý cascade delay cho lưới ảnh | Không tốn runtime |
| 25 | [yuzhang-ai/web-animation-skill](https://github.com/yuzhang-ai/web-animation-skill) | Agent Skill Repo | Best practice 60fps, cô lập repaint, rule giảm lag | Cực cao; giữ canvas đạt chuẩn 120fps trên ProMotion | Không tốn runtime |
| 26 | [samber/cc-skills (Motion Ref)](https://github.com/samber/cc-skills) | Agent Design Token Skill | Bộ token bezier chuẩn (Emil Kowalski, Rauno, Apple, Carbon) | Cực cao; ngăn chặn motion slop (bounce bừa bãi) | Không tốn runtime |
| 27 | [raphaelsalaja/skills](https://github.com/raphaelsalaja/skills) | Motion Blur & Physics Skills | Rule bắt buộc tính toán tốc độ vật lý để render blur vệt | Cực cao; triển khai motion blur chuyên nghiệp | Không tốn runtime |
| 28 | [NovusEdge/motion-lab](https://github.com/NovusEdge/motion-lab) | Agent Skill Repo | Tinh chỉnh frame-exact loops và render micro-moments | Vừa; tối ưu các loop trạng thái realtime | Không tốn runtime |
| 29 | [SVG feGaussianBlur Directional](https://tympanus.net/codrops/2015/04/08/motion-blur-effect-svg/) | Kỹ thuật (Codrops / Lucas Bebber) | Làm mờ định hướng 1 trục `stdDeviation="x 0"` xoay theo góc | Cực cao; vệt mờ khi quăng ném ảnh trên canvas | Vừa; GPU tính toán SVG filter kernel |
| 30 | [CSS Squeeze-Blur-Stretch](https://www.raphaelsalaja.com/work/motion-blur.md) | Kỹ thuật (Raphael Salaja) | Ép `scaleX(0.0625)` + `blur(0.75px)` + kéo `scaleX(16)` | Cực cao; tạo vệt mờ vận tốc bằng pure CSS GPU | Siêu thấp; không cần SVG, 100% compositor thread |
| 31 | [Echo Accumulation Buffer](https://www.raphaelsalaja.com/work/motion-blur.md) | Kỹ thuật (Raphael Salaja / Haeberli 1990) | Nhân bản N bản sao với `plus-lighter` dọc quỹ đạo cong | Cao; mô phỏng camera 180° shutter khi ảnh bay vòng cung | Vừa; tăng N DOM nodes trong thoáng chốc |
| 32 | [WebGL Directional Blur Shader](https://luma.gl/docs/api-reference/shaders/shader-passes/motion-blur) | Kỹ thuật GLSL Shader (GPU Gems 3) | Lấy mẫu texture 16-32 điểm dọc vector vận tốc camera | Cực cao; làm mờ canvas nền khi pan/zoom cực nhanh | Thấp; xử lý song song trên fragment shader |
| 33 | [Native View Transitions API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transitions_API) | W3C Web Platform Standard | Chuyển đổi trạng thái giao diện cấp trình duyệt qua snapshot | Cực cao; morph toạ độ card từ canvas sang masonry | Cực thấp; do trình duyệt quản lý ở cấp compositor |
| 34 | [CSS linear() Spring Generator](https://linear-easing-generator.netlify.app/) | W3C CSS Easing Module Level 1 | Mô phỏng đường cong lò xo 0-JS chạy trực tiếp trên CSS engine | Cao; chuyển động thẻ, toggle, nút bấm không tốn JS | Cực thấp; 0 byte runtime JS |

---

### Các thông số đường cong Easing cụ thể & Kỹ thuật Motion Blur

#### 1. Hệ thống Easing Curves chuẩn xác (Token Block)

```css
:root {
  /* Cinematic Slow: chuyển cảnh toàn màn hình, chuyển view mode canvas -> masonry */
  --ease-cinematic: cubic-bezier(0.77, 0, 0.175, 1); /* Thời gian: 600ms - 800ms */

  /* Apple / Decelerate Snap: mở ảnh chi tiết (Inspect Modal), mở Cmd+K */
  --ease-snap-out: cubic-bezier(0.23, 1, 0.32, 1); /* Thời gian: 250ms - 350ms */

  /* iOS Sheet Curve: bảng metadata trượt từ cạnh vào, drawer */
  --ease-sheet: cubic-bezier(0.32, 0.72, 0, 1); /* Thời gian: 450ms - 500ms */

  /* Material 3 Emphasized Decelerate: card ảnh rơi/thả xuống canvas */
  --ease-drop: cubic-bezier(0.05, 0.7, 0.1, 1.0); /* Thời gian: 350ms - 400ms */

  /* Exit / Discard Curve: xóa ảnh vào thùng rác, đóng panel */
  --ease-exit: cubic-bezier(0.4, 0, 1, 1); /* Thời gian: 150ms - 200ms */
}
```

#### 2. Thông số Spring Physics chuẩn (Vật lý tương tác)

- **Canvas Zoom & Pan Settle**: `{ stiffness: 180, damping: 24, mass: 1.2 }` (êm, không nẩy dội, triệt tiêu gia tốc mượt mà).
- **Card Drag Release (Quăng thả card)**: `{ stiffness: 260, damping: 20, mass: 1 }` (nẩy nhẹ tự nhiên khi va chạm lưới).
- **Micro UI (Button Press / Heart Toggle)**: `{ stiffness: 450, damping: 32, mass: 0.8 }` (phản hồi tức thì dưới 120ms).

#### 3. Kỹ thuật Motion Blur: Chi tiết cài đặt & So sánh

##### Kỹ thuật 1: CSS Filter đơn giản (`filter: blur()`)
- **Nguyên lý**: Làm mờ đẳng hướng (isotropic) cả 4 phía.
- **Đánh giá**: Khiến đối tượng trông như bị mất nét (out of focus) hơn là chuyển động nhanh. Chỉ dùng khi zoom camera tạo chiều sâu trường ảnh (depth-of-field pulse < 2px).
```css
.canvas-zooming {
  filter: blur(1.5px);
  will-change: filter, transform;
}
```

##### Kỹ thuật 2: SVG `feGaussianBlur` theo hướng vận tốc (Directional Blur)
- **Nguyên lý**: `stdDeviation="X 0"` chỉ làm mờ theo trục X. Bọc trong div xoay theo góc chuyển động $\theta$, thẻ bên trong xoay ngược lại $-\theta$.
- **Độ lệch chuẩn**: $\sigma = \text{length} / \sqrt{12}$ (tương đương box blur của camera).
```html
<svg width="0" height="0" style="position: absolute;">
  <defs>
    <filter id="motion-blur" x="-100%" y="-50%" width="300%" height="200%">
      <feGaussianBlur id="blur-kernel" stdDeviation="8 0" />
    </filter>
  </defs>
</svg>
<div style="transform: rotate(25deg);">
  <div style="filter: url(#motion-blur); transform: rotate(-25deg);">
    <!-- Nội dung Card ảnh chuyển động -->
  </div>
</div>
```

##### Kỹ thuật 3: CSS Squeeze-Blur-Stretch (Raphael Salaja 2026)
- **Nguyên lý**: Co hẹp phần tử theo trục chuyển động về 1/16 (`scaleX(0.0625)`), áp `filter: blur(0.75px)`, sau đó kéo giãn ngược lại `scaleX(16)`. Vệt mờ tròn biến thành vệt dẹt dài 12px dọc hướng di chuyển. 100% chạy trên GPU compositor, không cần SVG DOM.
```css
.card-streak {
  transform: rotate(var(--angle)) scaleX(0.0625);
  filter: blur(0.75px);
}
.card-streak-inner {
  transform: scaleX(16) rotate(calc(-1 * var(--angle)));
}
```

##### Kỹ thuật 4: Echo / Accumulation Buffer (`mix-blend-mode: plus-lighter`)
- **Nguyên lý**: Nhân bản 8–16 bản sao với `opacity: 1/N`, đặt so le dọc theo quỹ đạo chuyển động trong khung chứa `isolation: isolate`.
- **Ưu điểm**: Tạo vệt camera shutter 180° chuẩn quang học, uốn lượn được theo đường cong (curved path).
```tsx
// isolation: isolate trên container
copies.forEach((copy, i) => {
  const f = i / (count - 1) - 0.5;
  copy.style.mixBlendMode = "plus-lighter";
  copy.style.opacity = String(1 / count);
  copy.style.transform = `translate(${f * dx}px, ${f * dy}px)`;
});
```

##### Kỹ thuật 5: WebGL Directional Shading (Fragment Shader cho Infinite Canvas)
- **Nguyên lý**: Khi camera lia với vận tốc $(v_x, v_y) > 800\text{px/s}$, fragment shader lấy mẫu 16 bước dọc vector vận tốc và tính trung bình màu. Đạt chuẩn 120fps không tốn tài nguyên DOM.
```glsl
uniform sampler2D uScene;
uniform vec2 uVelocity; // Tọa độ vận tốc chuẩn hoá
varying vec2 vUv;

void main() {
  vec4 sum = vec4(0.0);
  const int SAMPLES = 16;
  for (int i = 0; i < SAMPLES; i++) {
    float t = float(i) / float(SAMPLES - 1) - 0.5;
    vec2 offset = uVelocity * t;
    sum += texture2D(uScene, vUv + offset);
  }
  gl_FragColor = sum / float(SAMPLES);
}
```

---

### Danh sách 34 Cải tiến Chuyển động Chi tiết cho Design Vault

1. **Camera Zoom Easing tích hợp tldraw interpolation** — Thuật toán nội suy Lerp kết hợp friction damping cho chuyển động zoom/pan | Giúp canvas vô tận di chuyển như ống kính điện ảnh, không giật khấc | S | 5 | [tldraw Camera System](https://github.com/tldraw/tldraw)
2. **View Mode Morphing bằng Native View Transitions API** — Chuyển đổi trạng thái giữa Infinite Canvas và CSS Masonry không re-mount ảnh | Giữ định vị thị giác của designer khi chuyển đổi cách sắp xếp ý tưởng | M | 5 | [next-view-transitions](https://github.com/shuding/next-view-transitions)
3. **Card Throw Motion Blur bằng Squeeze-Blur-Stretch** — Vệt mờ tốc độ hướng tâm khi quăng thả card ảnh trên canvas | Tạo cảm giác trực giác vật lý cao cấp khi vứt ảnh vào moodboard | M | 4 | [@web-kits/motion-blur](https://github.com/raphaelsalaja/motion-blur)
4. **Inspect Modal Shared-Element Transition** — Mở rộng ảnh từ toạ độ canvas phóng lớn vào giữa màn hình với `layoutId` | Designer xem chi tiết mà không mất ngữ cảnh vị trí ảnh trên moodboard | S | 5 | [Motion layoutId](https://github.com/motiondivision/motion)
5. **Paste Shockwave & Drop Spring** — Hiệu ứng rơi từ scale 1.08 xuống mặt canvas kèm sóng chấn động ripple mờ ở lưới nền | Báo hiệu vị trí ảnh mới xuất hiện rõ ràng ngay tâm nhìn | S | 4 | [CSS linear() Generator](https://linear-easing-generator.netlify.app/)
6. **Smooth Pan Physics với @use-gesture & maath** — Bắt cử chỉ chuột/trackpad với quán tính phân rã mũ (exponential decay) | Canvas lướt đầm chắc, chuẩn xác trên cả trackpad Mac lẫn chuột rời | S | 5 | [@use-gesture/react](https://github.com/pmndrs/use-gesture)
7. **Dominant Color Palette Cascade Unroll** — Các hạt màu trích xuất từ ảnh bung ra so le (stagger 40ms) từ tâm ảnh | Làm nổi bật tính năng tìm kiếm bằng màu sắc đặc trưng của sản phẩm | S | 4 | [Anime.js Stagger](https://github.com/juliangarnier/anime)
8. **Heart Vote Micro-Spring & Particle Burst** — Biểu tượng tim nẩy spring quy mô 1.3 kèm 6 hạt màu bung nhẹ và tan biến | Kích thích tương tác nội bộ nhóm và ghi nhận ý kiến khách hàng | S | 4 | [Motion Springs](https://github.com/motiondivision/motion)
9. **Figma Copy Teleport Pulse** — Viền thẻ ảnh quét dải sáng xanh Figma (glow stroke) và thu nhỏ nhẹ 0.98 khi bấm Ctrl+C | Khẳng định trạng thái sẵn sàng dán vào Figma mà không cần nhìn thông báo | S | 5 | [Magic UI Border Beam](https://github.com/magicuidesign/magicui)
10. **Lead Delete Trash Vortex** — Hiệu ứng hút xoáy thu nhỏ ảnh về góc thùng rác kèm đường cong exit dốc | Tạo ranh giới thị giác rõ ràng cho hành động xoá quan trọng của trưởng nhóm | M | 3 | [GSAP Flip](https://github.com/greensock/GSAP)
11. **Client Read-Only Watermark Sheen** — Dải sáng quét gương (sheen shimmer) trên các thẻ ảnh khi client rê chuột xem | Thể hiện đẳng cấp hoàn thiện mà vẫn nhấn mạnh chế độ chỉ xem và bình chọn | S | 3 | [Magic UI](https://github.com/magicuidesign/magicui)
12. **Realtime Remote Cursor Ribbon Trail** — Đuôi vệt màu mờ dần kéo theo con trỏ của thành viên khác khi họ pan canvas | Nhận biết ai đang làm gì trên moodboard mà không gây rối mắt | M | 4 | [OGL Canvas Shaders](https://github.com/oframe/ogl)
13. **Auto-Animate Masonry Reordering** — Tự động trượt mượt các khối ảnh khi lọc theo màu hoặc gắn tag dự án | Danh sách bố cục tự sắp đặt êm ái, loại bỏ giật khung hình | S | 4 | [@formkit/auto-animate](https://github.com/formkit/auto-animate)
14. **WebGL Viewport Motion Blur Pass** — Shader làm mờ hướng vận tốc khi di chuyển camera tốc độ trên 1500px/s | Tránh hiện tượng nhấp nháy sọc viền mắt (strobing) trên màn hình 60/120Hz | L | 4 | [luma.gl Motion Blur](https://luma.gl/docs/api-reference/shaders/shader-passes/motion-blur)
15. **Stacking Toast Spring System** — Hộp thông báo lưu link/cache ảnh trồi lên từ đáy theo vật lý mở rộng của Emil Kowalski | Thông báo trạng thái hệ thống thanh lịch, không che khuất không gian làm việc | S | 4 | [Sonner](https://github.com/emilkowalski/sonner)
16. **Command Palette Height Morph** — Hộp thoại Cmd+K co giãn chiều cao theo số lượng kết quả tìm kiếm màu sắc | Thao tác tra cứu dự án tốc độ cao, giao diện không giật cục | S | 4 | [cmdk](https://github.com/pacocoursey/cmdk)
17. **Project Archive Fold & Fade** — Chiến dịch đã hoàn thành gập phẳng theo trục 3D và biến mờ vào kho lưu trữ | Tạo cảm giác đóng gói tài sản thiết kế ngăn nắp để tái sử dụng sau | M | 3 | [Theatre.js](https://github.com/theatre-js/theatre)
18. **Infinite Canvas Culling & Fade-in** — Các card ảnh ngoài viewport ẩn đi, khi lướt tới xuất hiện nhẹ bằng GPU opacity fade | Đảm bảo app duy trì 60fps trên laptop cũ làm server và client cấu hình yếu | M | 5 | [PixiJS Viewport](https://github.com/davidfig/pixi-viewport)
19. **Odometer Counter cho Số lượng Vote** — Con số lượt vote lướt cuộn dọc như đồng hồ công tơ mét cơ khí | Tạo cảm giác định lượng trực quan hấp dẫn khi nhiều người cùng bình chọn | S | 3 | [motion-number](https://github.com/emilkowalski/motion-number)
20. **Asset Metadata Drawer với iOS Curve** — Bảng thông số link nguồn và dung lượng trượt từ cạnh phải bằng bezier iOS | Designer tra cứu thông tin bản quyền và link gốc tự nhiên, liền mạch | S | 4 | [Vaul](https://github.com/emilkowalski/vaul)
21. **Agent Motion Guard: Tự động khoá Transform-only** — Cấu hình linter và skill ngăn agent viết code animate layout properties (width/height) | Bảo vệ toàn bộ codebase app không bị nghẽn giật layout thrashing | S | 5 | [yuzhang-ai/web-animation-skill](https://github.com/yuzhang-ai/web-animation-skill)
22. **Agent Deslop Timing Tokens** — Tích hợp bộ token thời gian chuẩn vào cấu hình Tailwind v4 và Framer variants | Đảm bảo chuyển động luôn đồng nhất, không bị hiệu ứng lò xo rẻ tiền | S | 4 | [samber/cc-skills](https://github.com/samber/cc-skills)
23. **Canvas Selection Marquee Ant-Trail** — Khung viền kéo chọn nhiều ảnh với nét đứt di chuyển mượt mà dạng tia laser | Phản hồi chọn hàng loạt tài nguyên để copy sang Figma nhanh chóng | S | 3 | [SVG Stroke Dashoffset](https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-dashoffset)
24. **Color Search Hue Swatch Pop** — Vòng tròn chọn màu nở to với scale lò xo khi rê chuột vào dải màu chủ đạo | Giúp việc nhắm chọn gam màu chính xác và phản hồi sống động | S | 4 | [Motion](https://github.com/motiondivision/motion)
25. **Echo Ghosting khi Kéo Thả Card** — Kỹ thuật `plus-lighter` tạo 6 bóng mờ nối đuôi ảnh khi designer kéo nhanh | Tăng cảm giác cầm nắm vật lý tự nhiên cho tài sản kỹ thuật số | M | 3 | [Echo Accumulation](https://www.raphaelsalaja.com/work/motion-blur.md)
26. **Link Cache Status Progress Ring** — Vòng tròn xoay tiến độ mượt mà khi hệ thống tải và nén bản sao ảnh dự phòng | Báo hiệu ngầm quá trình lưu trữ link chống chết link đang diễn ra trơn tru | S | 4 | [Anime.js SVG Draw](https://github.com/juliangarnier/anime)
27. **Undo Toast Progress Countdown Bar** — Thanh đếm ngược 5 giây rút ngắn đều đặn bằng linear transition trên thông báo Undo | Trưởng nhóm an tâm kiểm soát rủi ro khi xóa nhầm tài liệu | S | 4 | [Sonner](https://github.com/emilkowalski/sonner)
28. **Version History Timeline Scrubbing** — Thanh kéo lịch sử canvas cập nhật vị trí các card lướt mượt theo ngón tay | Phục hồi lại hiện trạng bảng moodboard qua các ngày trực quan | M | 4 | [GSAP Timeline](https://github.com/greensock/GSAP)
29. **Reduced Motion Graceful Fallback** — Tự động chuyển toàn bộ dịch chuyển toạ độ thành mờ dần (opacity crossfade) khi bật giảm chuyển động | Tôn trọng trợ năng và chống say xe thị giác cho người dùng nhạy cảm | S | 5 | [MDN prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion)
30. **Card Hover 3D Tilt Inertia** — Nghiêng nhẹ 3D thẻ ảnh tối đa 4 độ theo toạ độ con trỏ chuột kèm bóng đổ động | Tăng độ sâu thị giác sang trọng cho moodboard mà không tốn chi phí 3D nặng nề | S | 4 | [Motion useMotionValue](https://github.com/motiondivision/motion)
31. **Multi-Card Batch Layout Stagger** — Khi dán 10 ảnh cùng lúc, các ảnh bung từ tâm toả ra xung quanh theo hình xoắn ốc tuần tự | Tránh các ảnh mới đè bẹp lên nhau, tạo bố cục moodboard tự động đẹp mắt | M | 5 | [Popmotion Math](https://github.com/motiondivision/motion)
32. **Figma Paste-Ready Clipboard Ripple** — Nút copy phát xung ánh sáng ngọc bích khi hoàn tất chuẩn bị dữ liệu nhị phân | Tối đa hoá tốc độ thao tác chuyển giao từ moodboard sang Figma canvas | S | 4 | [CSS Keyframes](https://developer.mozilla.org/en-US/docs/Web/CSS/@keyframes)
33. **Canvas Bounds Edge Bounce** — Khi kéo canvas chạm mốc giới hạn, khung nẩy lò xo 20px rồi đàn hồi trở lại | Phản hồi ranh giới vật lý rõ ràng, không để người dùng bị lạc trong khoảng không | S | 3 | [@use-gesture/react](https://github.com/pmndrs/use-gesture)
34. **Active Campaign Switcher Curtain Morph** — Đổi giữa các campaign dự án bằng hiệu ứng rèm lướt ngang cinematic | Định vị rõ ràng ngữ cảnh dự án đang làm việc cho toàn bộ đội ngũ | M | 4 | [next-view-transitions](https://github.com/shuding/next-view-transitions)

---

### 10 Khoảnh khắc Chuyển động Đặc trưng cho Design Vault (Signature Motion Moments)

1. **The Ingest Drop & Grid Shockwave**: Khi kéo thả hoặc paste URL ảnh từ Pinterest/Dribbble vào, ảnh xuất hiện ở scale 1.10, rơi tự do và đáp xuống mặt canvas bằng curve `cubic-bezier(0.05, 0.7, 0.1, 1.0)`, lưới nền canvas phát ra một vòng sóng ripple sáng mờ bán kính 100px.
2. **Infinite Warp Pan & Speed Blur**: Designer đè phím Space lia chuột nhanh; khi vận tốc vượt 1000px/s, toàn bộ card áp dụng kỹ thuật CSS Squeeze-Blur theo góc di chuyển, triệt tiêu hoàn toàn cảm giác giật hình, dừng lại bằng lò xo damping `{ stiffness: 180, damping: 24 }`.
3. **The Fluid Morph: Canvas ↔ Masonry**: Nhấn nút đổi chế độ xem; thay vì tải lại trang, View Transitions API phối hợp `layoutId` bay từng card từ toạ độ vô tận vào các cột CSS Masonry thẳng thớm theo curve điện ảnh `cubic-bezier(0.77, 0, 0.175, 1)` trong 650ms.
4. **Inspect Focal Teleport**: Click vào một tấm ảnh; toàn bộ canvas lùi nhẹ về scale 0.96 và mờ 1.5px, tấm ảnh được chọn nở rộng ra giữa màn hình bằng Apple snap curve `cubic-bezier(0.23, 1, 0.32, 1)`, để lộ chi tiết độ phân giải gốc và đường link nguồn.
5. **Dominant Color Blossom**: Ngay khi card mở lớn, 5 đốm màu trích xuất tự động bung xoè ra dưới chân ảnh như cánh hoa (stagger delay 35ms), cho phép click ngay vào một màu để kích hoạt bộ lọc toàn bảng.
6. **Figma Beam Confirmation**: Bấm Ctrl+C; một dải sáng tím-xanh neon viền quanh khung ảnh lướt 1 vòng trong 250ms, card co nhẹ 0.98 rồi bật lại, Sonner toast xuất hiện với vệt mờ: "Sẵn sàng dán vào Figma".
7. **Heart Pulse & Odometer Cascade**: Bấm tim; icon trái tim nẩy cực nhanh scale 1.35 rồi ổn định, số lượng vote cuộn tròn theo kiểu bánh xe công tơ mét cơ khí, đồng bộ tức thì sang màn hình các đồng nghiệp khác.
8. **Client View Mode Calm Transition**: Khi link chia sẻ cho khách hàng được mở, toàn bộ các nút xoá/sửa thu nhỏ và biến mất theo `cubic-bezier(0.4, 0, 1, 1)`, giao diện chuyển sang trạng thái tĩnh lặng cao cấp với dải kính phản chiếu (glass sheen) lướt nhẹ qua ảnh.
9. **Lead Vault Deletion Vortex**: Trưởng nhóm nhấn duyệt xoá; thẻ ảnh xoay nhẹ 4 độ, co nhỏ dần vào biểu tượng thùng rác ở góc màn hình kèm sắc đỏ viền mờ trong 220ms, thanh Undo tiến độ 5 giây xuất hiện.
10. **Multi-Card Radial Bloom**: Khi dán hàng loạt 8 ảnh tham khảo từ clipboard, các ảnh không xếp đè lên nhau mà toả đều ra theo hình xoắn ốc Fibonacci từ vị trí con trỏ chuột, mỗi ảnh rơi xuống so le cách nhau 50ms tạo cảm giác như trải bài trên bàn làm việc thực thụ.

---

### Bộ công cụ Chuyển động Đề xuất (Top 5 Animation Toolkit)

1. **Motion (Framer Motion v12 / motion.dev)**: Động cơ chuyển động React toàn diện nhất, xử lý cử chỉ kéo thả, lò xo vật lý và shared element `layoutId`.
2. **next-view-transitions**: Tận dụng trực tiếp Web Platform View Transitions API trên Next.js App Router, tạo chuyển đổi view mode canvas sang grid với chi phí 0ms giật lag.
3. **@use-gesture/react**: Bắt trọn vẹn và mượt mà mọi thao tác pan, zoom, pinch với quán tính vật lý độc lập ngoài React render loop.
4. **@web-kits/motion-blur (Raphael Salaja)**: Thư viện motion blur chuẩn quang học máy ảnh đầu tiên cho web, áp dụng vệt mờ tốc độ cao cho các card ảnh quăng ném.
5. **Sonner + Vaul (Emil Kowalski Primitives)**: Bộ đôi thông báo và ngăn kéo cạnh đạt đỉnh cao về thẩm mỹ giao diện với đường cong chuẩn Apple iOS.

---

### Top 5

1. **Số 2 (View Mode Morphing bằng Native View Transitions API)** — Giải quyết triệt để bài toán chuyển đổi sống còn giữa không gian tự do (Canvas) và bố cục ngăn nắp (Masonry) mà không gây gián đoạn thị giác của designer.
2. **Số 1 (Camera Zoom Easing tích hợp tldraw interpolation)** — Kiến trúc camera là linh hồn của moodboard vô tận, giúp trải nghiệm lướt hàng nghìn ảnh đầm chắc và điện ảnh.
3. **Số 9 (Figma Copy Teleport Pulse)** — Đóng đinh phản hồi trực giác cho tác vụ quan trọng nhất của sản phẩm: lấy tài nguyên tham khảo đem sang Figma.
4. **Số 4 (Inspect Modal Shared-Element Transition)** — Giữ liền mạch ngữ cảnh vị trí tấm ảnh trên bảng khi designer cần zoom vào soi chi tiết độ nét và link nguồn.
5. **Số 21 (Agent Motion Guard: Tự động khoá Transform-only)** — Đảm bảo toàn bộ hệ thống chuyển động dày đặc luôn chạy ở 60/120fps trên GPU, ngăn ngừa hoàn toàn lỗi giật lag do nhảy layout.
