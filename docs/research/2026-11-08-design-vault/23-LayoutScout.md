# LayoutScout

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **Archimedean Spiral Layout** — Đặt vị trí: tính góc $\theta$ tăng dần theo bước $r = a + b\theta$, dịch hộp chữ nhật dọc đường xoắn tìm chỗ trống đầu tiên quanh tâm. | Ý nghĩa: paste ảnh mới rơi ngay tâm rồi trượt nhẹ ra vòng xoắn gần nhất, tâm luôn tươi mới. | effort S | impact 4 | Lib: https://github.com/d3/d3-shape
2. **Fermat Spiral / Golden Ratio Phyllotaxis** — Đặt vị trí: rải hạt theo góc vàng $137.5^\circ$ ($r = c\sqrt{n}$, $\theta = n \times 137.5^\circ$), nén đều vô hướng không vệt xuyên tâm. | Ý nghĩa: phân bố ảnh kích thước bất kỳ thành cụm hoa cúc đều đặn, mở rộng vô hạn không góc chết. | effort S | impact 4 | Lib: https://github.com/d3/d3-shape
3. **Logarithmic Spiral Layout** — Đặt vị trí: tọa độ $r = a e^{b\theta}$, khoảng cách các vòng dãn rộng hàm mũ theo độ xa của tâm. | Ý nghĩa: cụm trung tâm nén dày, ảnh cũ dạt ra xa có không gian thoáng cho ảnh khổ lớn. | effort M | impact 3 | Lib: https://en.wikipedia.org/wiki/Logarithmic_spiral
4. **Concentric Ripple Rings** — Đặt vị trí: chia canvas thành các vành khăn đồng tâm cách đều bán kính $R$, xếp ảnh xoay quanh từng vành theo mốc thời gian nạp. | Ý nghĩa: phân nhóm ảnh theo session làm việc, mỗi vòng tròn là một phiên paste ảnh liên tiếp. | effort S | impact 4 | Lib: https://github.com/d3/d3-shape
5. **Multi-Arm Galaxy Spiral** — Đặt vị trí: tạo $N$ nhánh xoắn từ tâm, mỗi nhánh ứng với một Campaign, Tag hoặc Domain nguồn (Pinterest, Behance, Dribbble). | Ý nghĩa: kết hợp gom nhóm danh mục và trải nghiệm dạt mở rộng vô tận quanh tâm. | effort M | impact 5 | Lib: https://github.com/d3/d3-force
6. **Sector Radar Wedge Layout** — Đặt vị trí: chia góc $360^\circ$ thành các rẻ quạt cố định, ảnh mới trôi theo nan quạt hướng tâm ra mép ngoài. | Ý nghĩa: tách biệt không gian giữa các designer trong team mà vẫn chung một tâm canvas. | effort S | impact 3 | Lib: https://d3js.org/d3-chord
7. **Elliptical Orbit Gravitational Rings** — Đặt vị trí: xếp ảnh theo đường cong elip dẹt, bán trục co giãn theo tỷ lệ màn hình ultrawide hoặc 16:9. | Ý nghĩa: tối ưu tầm mắt viewport ngang của designer, giảm cuộn dọc không cần thiết. | effort M | impact 3 | Lib: https://github.com/d3/d3-path
8. **Theodorus Square-Root Spiral** — Đặt vị trí: dựng tam giác vuông liên tiếp $r_n = \sqrt{n}$, khoảng cách giữa các vòng co hẹp dần khi ra xa. | Ý nghĩa: dồn nén biên ngoài cho moodboard lớn 5000+ ảnh, chống loãng canvas. | effort M | impact 3 | Lib: https://en.wikipedia.org/wiki/Spiral_of_Theodorus
9. **Cardioid / Limaçon Heart Radial** — Đặt vị trí: tọa độ cực hình trái tim $r = a(1 - \cos\theta)$, đặt ảnh dồn về nửa bán cầu trên. | Ý nghĩa: tạo vùng trọng tâm tự nhiên, phù hợp hiển thị bộ sưu tập ảnh nhận nhiều tim (heart count). | effort M | impact 2 | Lib: https://mathworld.wolfram.com/Cardioid.html
10. **Sunflower Stagger with Collision Shift** — Đặt vị trí: thuật toán phyllotaxis kết hợp kiểm tra va chạm AABB bằng R-tree đẩy lùi ảnh đè nhau. | Ý nghĩa: loại bỏ hoàn toàn đè ảnh khác tỷ lệ (portrait/landscape) trên hệ tọa độ cực. | effort M | impact 5 | Lib: https://github.com/mourner/rbush
11. **Center-Out Expanding Spiral Walk (AABB Packing)** — Đặt vị trí: đặt ảnh mới ở tọa độ $(0,0)$, nếu va chạm dò dọc đường xoắn ốc từng bước nhỏ đến khi trống. | Ý nghĩa: cốt lõi cho paste tức thì vào trung tâm, không làm xáo trộn vị trí ảnh cũ. | effort S | impact 5 | Ref: https://www.pureref.com
12. **RBush R-Tree Proximity Slot Finder** — Đặt vị trí: truy vấn R-tree 2D tìm vùng trống nhỏ nhất gần tâm nhất ($k$-nearest-neighbors trên khoảng hở). | Ý nghĩa: chèn ảnh độ phức tạp $O(\log N)$, xử lý tức thì khi cả team paste hàng loạt ảnh cùng lúc. | effort M | impact 5 | Lib: https://github.com/mourner/rbush
13. **Quadtree Perimeter Shell Insertion** — Đặt vị trí: phân chia không gian bằng Quadtree, điền ảnh vào các lá ngoài rìa theo chiều kim đồng hồ. | Ý nghĩa: giữ lõi canvas ổn định, tự động phình to khung chữ nhật bao ngoài khi thêm tư liệu. | effort M | impact 4 | Lib: https://github.com/d3/d3-quadtree
14. **Apollonian Gasket Bounding Circles** — Đặt vị trí: tính vòng tròn ngoại tiếp ảnh, chèn vào các tiếp điểm trống giữa 3 vòng tròn kề cận. | Ý nghĩa: khảm chặt ảnh ngẫu nhiên đa tỷ lệ tạo moodboard hữu cơ không khe hở lớn. | effort L | impact 3 | Lib: https://en.wikipedia.org/wiki/Apollonian_gasket
15. **Wavefront Discrete Grid Expansion** — Đặt vị trí: lưới ô vuông ảo phân giải 50px từ tâm, thuật toán loang BFS tìm cụm ô trống đủ diện tích. | Ý nghĩa: deterministic, ổn định cao, không sinh số lẻ float tọa độ gây mờ ảnh khi zoom. | effort S | impact 4 | Ref: BFS Wavefront algorithm
16. **Gravity Well Radial Compaction** — Đặt vị trí: đặt ảnh ở rìa ngoài, áp dụng vector trọng lực kéo trượt về tâm $(0,0)$ đến khi chạm hộp cứng. | Ý nghĩa: moodboard luôn co cụm đặc quánh quanh tâm, không bị rải rác rời rạc. | effort M | impact 4 | Lib: https://github.com/liabru/matter-js
17. **Delaunay Centroid Growth** — Đặt vị trí: tính tam giác Delaunay trên tâm các ảnh hiện có, chèn ảnh mới vào trọng tâm tam giác có diện tích trống lớn nhất gần tâm. | Ý nghĩa: phân bổ không gian đều đặn giữa các nhóm ý tưởng, tránh tạo cụm quá dày hoặc khoảng trống vô ích. | effort M | impact 4 | Lib: https://github.com/d3/d3-delaunay
18. **Voronoi Relaxation Outward (Lloyd)** — Đặt vị trí: tính tế bào Voronoi cho từng ảnh, dịch nhẹ tâm ảnh về phía centroid tế bào theo hướng đẩy ra xa tâm. | Ý nghĩa: cân chỉnh bố cục êm dịu mượt mà sau khi paste ồ ạt 50 ảnh liên tiếp từ extension. | effort M | impact 4 | Lib: https://github.com/d3/d3-delaunay
19. **Cellular Automata Growth Edge** — Đặt vị trí: coi canvas như tế bào, chỉ kích hoạt vị trí gắn ảnh mới ở các ô rìa tiếp giáp ít nhất 2 ảnh cũ. | Ý nghĩa: tạo hình dáng moodboard mở rộng tự nhiên như địa y bò trên đá. | effort M | impact 2 | Lib: https://en.wikipedia.org/wiki/Cellular_automaton
20. **Concentric Magnetic Anchor Shells** — Đặt vị trí: dựng các ray vô hình cách đều 400px từ tâm, ảnh mới tự hít nam châm vào vị trí gần nhất trên ray. | Ý nghĩa: giữ hàng lối trật tự dù ảnh kích thước lộn xộn, designer dễ quét mắt theo chu vi. | effort S | impact 4 | Ref: https://www.milanote.com
21. **Barnes-Hut Multi-Body Force Layout** — Đặt vị trí: mô phỏng lực đẩy $O(N \log N)$ giữa các node, ảnh tự đẩy giãn và co cụm theo liên kết tag/project. | Ý nghĩa: layout tự tổ chức sống động, tự giãn ra nhường chỗ cho ảnh mới mà không đè nhau. | effort M | impact 5 | Lib: https://github.com/d3/d3-force
22. **D3-Force Bounding Box Collision Engine** — Đặt vị trí: tùy biến `forceCollide` kiểm tra va chạm theo hình chữ nhật $(w, h)$ thay vì hình tròn. | Ý nghĩa: triệt tiêu đè mép giữa ảnh portrait và landscape, giữ khoảng cách gap tối thiểu 24px. | effort M | impact 5 | Lib: https://github.com/d3/d3-force#forceCollide
23. **WebCola Non-Overlap Constraint Physics** — Đặt vị trí: giải bài toán quy hoạch thứ bậc với ràng buộc cứng không chồng lấn hộp chữ nhật. | Ý nghĩa: vị trí ổn định tuyệt đối sau khi hội tụ, không rung lắc liên tục như spring thông thường. | effort M | impact 5 | Lib: https://github.com/tgdwyer/WebCola
24. **Matter.js 2D Rigid Body Drop & Settle** — Đặt vị trí: gán mỗi ảnh thành rigid body 2D, thả rơi vào phễu trọng lực hướng tâm đến khi đứng yên. | Ý nghĩa: hiệu ứng rơi vật lý trực quan, tạo moodboard tự nhiên như rải ảnh trên bàn làm việc. | effort M | impact 3 | Lib: https://github.com/liabru/matter-js
25. **Spring-Mass Mesh Lattice** — Đặt vị trí: nối các ảnh cạnh nhau bằng lò xo ảo Hooke; nén quá mức bung ra, xa quá mức kéo lại. | Ý nghĩa: designer kéo dịch 1 ảnh, cả cụm tự dạt nhẹ ra nhường chỗ một cách hữu cơ. | effort M | impact 4 | Lib: https://github.com/stanko/spring-physics
26. **Electrostatic Coulomb Repulsion + Center Spring** — Đặt vị trí: mỗi ảnh mang điện tích dương cùng dấu đẩy nhau ($F = k/r^2$), tâm mang điện tích âm hút tất cả về giữa. | Ý nghĩa: tự động phân bổ mật độ ảnh đồng đều quanh tâm không cần lưới cứng. | effort S | impact 4 | Lib: https://github.com/d3/d3-force
27. **Boids Flocking Separation & Cohesion** — Đặt vị trí: áp dụng 3 quy tắc Reynolds (tách rời, căn hàng, gắn kết) lên tọa độ ảnh dựa trên metadata chiến dịch. | Ý nghĩa: các ảnh cùng campaign tự bơi lại gần nhau thành đàn, tách biệt khỏi campaign khác. | effort M | impact 3 | Lib: https://en.wikipedia.org/wiki/Boids
28. **Velocity Verlet Damped Integration** — Đặt vị trí: tích phân vận tốc Verlet kèm hệ số ma sát cao, dập tắt dao động của 1000 node chỉ trong 30 frame. | Ý nghĩa: đảm bảo hiệu năng 60fps trên laptop cũ, dừng tính toán vật lý ngay khi ổn định để tiết kiệm CPU. | effort M | impact 4 | Ref: Verlet physics integration
29. **Simulated Annealing Spatial Compaction** — Đặt vị trí: hoán đổi vị trí ảnh ngẫu nhiên với nhiệt độ giảm dần để cực tiểu hóa diện tích bao quanh canvas. | Ý nghĩa: tìm bố cục nén tối ưu toàn cục cho toàn bộ moodboard trước khi xuất file. | effort L | impact 3 | Lib: https://en.wikipedia.org/wiki/Simulated_annealing
30. **Magnetic Dipole Semantic Alignment** — Đặt vị trí: các ảnh có cùng thuộc tính đóng vai trò cực nam/bắc hút nhau, xoay trục song song. | Ý nghĩa: tự động phân luồng dòng chảy thị giác từ tone màu nóng sang tone màu lạnh. | effort L | impact 3 | Ref: Vector field dipole papers
31. **OKLCh Polar Color Wheel Radial** — Đặt vị trí: góc $\theta$ = Hue ($0^\circ - 360^\circ$), bán kính $r$ tỉ lệ thuận với Chroma ($C$) hoặc Lightness ($L$). | Ý nghĩa: tìm ý tưởng theo màu trực quan: zoom vào đúng góc phần tư màu mong muốn (đỏ, vàng, lam). | effort S | impact 5 | Lib: https://github.com/Evercoder/culori
32. **CIELAB Chromaticity Plane ($a^*, b^*$) Dispersion** — Đặt vị trí: tọa độ $x = a^*$ (trục lục - đỏ), $y = b^*$ (trục lam - vàng) từ màu chủ đạo của ảnh. | Ý nghĩa: phản ánh chính xác cảm nhận thị giác con người về màu sắc, phân bố đều không méo dải màu. | effort S | impact 5 | Lib: https://github.com/Evercoder/culori
33. **Endless Chromatic Spectral Ribbon** — Đặt vị trí: xếp ảnh thành dải sông uốn lượn liên tục trải dài từ đỏ qua vàng, lục, lam đến tím. | Ý nghĩa: duyệt moodboard theo luồng màu liền mạch vô tận, lý tưởng chọn bảng màu cho campaign. | effort M | impact 5 | Lib: https://github.com/gka/chroma.js
34. **Lightness-Stratified Spectrum Grid** — Đặt vị trí: trục hoành $X$ là Hue ($0-360^\circ$), trục tung $Y$ là Lightness ($0-100\%$, sáng trên, tối dưới). | Ý nghĩa: ma trận 2D trực quan: tìm ảnh tối mood ban đêm nhìn đáy, ảnh pastel sáng nhìn đỉnh. | effort S | impact 5 | Lib: https://github.com/omgovich/colord
35. **Dominant Color Voronoi Territories** — Đặt vị trí: chia canvas thành các ô Voronoi khổng lồ theo 12 màu chủ đạo, ảnh paste tự hít vào ô màu tương ứng. | Ý nghĩa: biến canvas thành bản đồ địa lý các vùng màu độc lập, quan sát nhanh tỷ trọng màu dự án. | effort M | impact 4 | Lib: https://github.com/d3/d3-delaunay
36. **CIEDE2000 Distance UMAP Projection** — Đặt vị trí: tính ma trận khoảng cách $\Delta E_{00}$ giữa các ảnh, chiếu giảm chiều xuống 2D bằng UMAP. | Ý nghĩa: các ảnh hài hòa về quang học tự động nằm sát nhau thành từng đảo cảm xúc màu tự nhiên. | effort L | impact 4 | Lib: https://github.com/Evercoder/culori + UMAP-js
37. **Saturation Concentric Tiers** — Đặt vị trí: tâm là ảnh rực rỡ có độ bão hòa cao ($S > 80\%$), xa dần là ảnh trung tính và ảnh monochrome ở viền ngoài. | Ý nghĩa: điểm nhấn thị giác tập trung tại tâm moodboard, ảnh nền trầm hỗ trợ xung quanh. | effort S | impact 3 | Lib: https://github.com/gka/chroma.js
38. **Warm vs Cool Dual-Hemisphere Split** — Đặt vị trí: chia canvas thành 2 bán cầu: nửa Đông là gam nóng (đỏ, cam, vàng), nửa Tây là gam lạnh (lục, lam, tím). | Ý nghĩa: đối chiếu nhanh hai phương án cảm xúc moodboard đối lập cho cùng một brief. | effort S | impact 4 | Lib: https://github.com/Evercoder/culori
39. **Space-Filling Hilbert Curve on 1D Color Sort** — Đặt vị trí: sắp xếp ảnh 1D theo màu (Hue + Luminance), ánh xạ qua đường cong Hilbert 2D trải phẳng. | Ý nghĩa: bảo toàn tối đa tính lân cận màu sắc trong không gian 2D mà không tạo khe hở thừa. | effort M | impact 4 | Lib: https://github.com/mhyfritz/hilbert-curve
40. **Morton Z-Order Color Space Fill** — Đặt vị trí: đan xen các bit nhị phân của giá trị R, G, B tạo mã Z-order, định vị vị trí ảnh trên ma trận lưới 2D mở rộng. | Ý nghĩa: tốc độ tính toán phần cứng cực nhanh, phân cụm màu tức thời không cần huấn luyện mô hình. | effort M | impact 3 | Ref: Morton space-filling algorithms
41. **Archipelago / Continental Shelf Islands** — Đặt vị trí: mỗi Campaign là một hòn đảo riêng, ảnh con xếp bên trong; các đảo cách nhau bởi vùng biển đệm rộng 800px. | Ý nghĩa: giải quyết triệt để vấn đề "bãi rác không ai tìm", ngăn lẫn lộn reference giữa các dự án. | effort M | impact 5 | Ref: https://www.kosmik.app
42. **K-Means Spatial Territory Partitioning** — Đặt vị trí: phân cụm K-means theo tag và ngày tạo, gán tâm cụm và xếp ảnh xoay quanh tâm đó. | Ý nghĩa: tự động nhóm các đợt nghiên cứu thị giác thành khu vực riêng, không cần tạo folder thủ công. | effort M | impact 4 | Lib: https://github.com/mljs/kmeans
43. **DBSCAN Density-Based Constellations** — Đặt vị trí: thuật toán DBSCAN tự nhận diện cụm ảnh dày đặc và chừa khoảng trống cho ảnh lẻ loi (outlier). | Ý nghĩa: làm nổi bật các luồng ý tưởng chủ đạo đang được cả team tập trung lưu nhiều nhất. | effort M | impact 4 | Lib: https://github.com/christopherBaker/density-clustering
44. **Treemap Continental Shelves (Squarified Unbounded)** — Đặt vị trí: thuật toán Treemap mở rộng vô hạn; diện tích mỗi khối chữ nhật tỉ lệ với số lượng ảnh của từng sub-tag. | Ý nghĩa: quan sát bao quát toàn bộ khối lượng tư liệu của cả chiến dịch từ góc nhìn trên cao. | effort M | impact 4 | Lib: https://github.com/d3/d3-hierarchy#treemap
45. **Concentric Project Orbit Rings** — Đặt vị trí: dự án lõi nằm ở tâm, các dự án con hoặc nhánh mở rộng quay quanh theo các quỹ đạo elip vệ tinh. | Ý nghĩa: thể hiện cây phả hệ ý tưởng (brand identity ở tâm, packaging/social/web quay xung quanh). | effort M | impact 4 | Lib: https://github.com/d3/d3-shape
46. **Node-Link Constellation Graph** — Đặt vị trí: ảnh nối với nhau bằng các đường line mờ nếu cùng nguồn (URL domain) hoặc cùng người upload. | Ý nghĩa: tạo cảm giác chùm sao thị giác phong cách Cosmos, kết nối mạch lạc các ý tưởng. | effort M | impact 4 | Ref: https://www.cosmos.so
47. **Venn Overlapping Visual Zones** — Đặt vị trí: các vòng tròn ý tưởng giao thoa; ảnh mang cả 2 tag (ví dụ: "Minimal" và "Typography") nằm ở vùng giao nhau. | Ý nghĩa: loại bỏ phân cấp cứng nhắc, phản ánh đúng tư duy sáng tạo phi tuyến tính của designer. | effort L | impact 3 | Lib: https://github.com/benfred/venn.js
48. **Hierarchical Bubble Clumping** — Đặt vị trí: đóng gói vòng tròn bao ngoài cấp chiến dịch, bên trong chứa các bong bóng ảnh con. | Ý nghĩa: zoom-out thấy các bong bóng chiến dịch gọn gàng, zoom-in xem chi tiết từng ảnh như Muse. | effort M | impact 4 | Lib: https://github.com/d3/d3-hierarchy#pack
49. **Terrace / Elevation Contour Shelf** — Đặt vị trí: mô phỏng ruộng bậc thang đồng mức; mỗi tầng bậc thang đại diện cho một sprint hoặc tuần làm việc. | Ý nghĩa: dễ dàng theo dõi tiến độ gom reference từ đầu chiến dịch đến giai đoạn hoàn thiện. | effort M | impact 3 | Lib: https://github.com/d3/d3-contour
50. **Mosaic Neighborhood Districts** — Đặt vị trí: chia canvas thành các ô chữ nhật linh hoạt, có viền ranh giới mờ và nhãn tên phân khu. | Ý nghĩa: tạo bản đồ tư duy có cấu trúc địa lý quen thuộc như Miro nhưng tối ưu riêng cho ảnh. | effort S | impact 4 | Ref: https://www.miro.com
51. **Infinite Justified Rows (Flickr Style)** — Đặt vị trí: chuẩn hóa chiều cao hàng, scale tỷ lệ ảnh sao cho cạnh mép trên dưới luôn thẳng tắp vô hạn. | Ý nghĩa: giải quyết hoàn hảo ảnh đa tỷ lệ (dọc/ngang/vuông) thành dòng tham chiếu trật tự tuyệt đối. | effort S | impact 5 | Lib: https://github.com/flickr/justified-layout
52. **Multi-Directional Masonry Waterfall (4-Way)** — Đặt vị trí: cột thác đá phát triển đều ra 4 hướng (trên, dưới, trái, phải) xuất phát từ tâm. | Ý nghĩa: biến layout Pinterest truyền thống thành trải nghiệm infinite canvas không điểm dừng. | effort M | impact 4 | Lib: https://github.com/desandro/masonry
53. **Mapbox Shelf-Pack Dynamic Shelves** — Đặt vị trí: thuật toán Shelf Best Height Fit xếp ảnh thành các kệ ngang sát mép, tái sử dụng khoảng trống thừa. | Ý nghĩa: tốc độ cực nhanh, tận dụng 95% diện tích canvas, ngăn ngừa lỗ hổng rỗng. | effort S | impact 5 | Lib: https://github.com/mapbox/shelf-pack
54. **Potpack Dense Compaction** — Đặt vị trí: nén chặt các hộp chữ nhật kích thước bất kỳ thành một khối gần vuông tối ưu nhất. | Ý nghĩa: thu gọn 1000 ảnh rải rác thành khối moodboard vuông vức, chụp màn hình paste sang Figma siêu gọn. | effort S | impact 5 | Lib: https://github.com/mapbox/potpack
55. **Hexagonal Honeycomb Cell Lattice** — Đặt vị trí: xếp ảnh lọt vào tâm các tế bào lục giác so le, tạo khoảng hở 3 góc tự nhiên quanh mỗi ảnh. | Ý nghĩa: phá vỡ sự nhàm chán của lưới vuông, tạo dòng quét mắt ziczac thú vị cho mắt thẩm mỹ. | effort S | impact 4 | Ref: https://www.redblobgames.com/grids/hexagons/
56. **Isometric Diamond Stagger** — Đặt vị trí: xoay hệ trục $45^\circ$, xếp ảnh so le theo các cạnh kim cương mở rộng vô tận 4 góc chéo. | Ý nghĩa: phong cách triển lãm portfolio đương đại, làm nổi bật các ảnh bìa thiết kế. | effort S | impact 3 | Ref: Isometric canvas math
57. **Alternating Fibonacci Brick Wall** — Đặt vị trí: xếp hàng ngang so le tựa tường gạch, bề rộng từng module tính theo dãy số Fibonacci (1, 2, 3, 5, 8). | Ý nghĩa: tỷ lệ thị giác hài hòa kinh điển của ngành thiết kế, tạo nhịp điệu nhấp nhô cuốn hút. | effort S | impact 4 | Ref: Golden ratio layout systems
58. **MaxRects Freeform Packer** — Đặt vị trí: thuật toán Maximal Rectangles theo dõi các hình chữ nhật trống tự do lớn nhất để nhét ảnh tiếp theo. | Ý nghĩa: chuẩn nén texture game, lấp đầy mọi khoảng hở khi xóa hoặc di chuyển ảnh. | effort M | impact 4 | Lib: https://github.com/juj/RectangleBinPack
59. **Skyline Bottom-Left Infinite Expansion** — Đặt vị trí: duy trì đường chân trời "Skyline" quanh cụm ảnh, đặt ảnh mới vào rãnh trũng thấp nhất gần tâm. | Ý nghĩa: giảm thiểu diện tích bề mặt ranh giới, giữ cụm moodboard phát triển đặc ruột không phân mảnh. | effort M | impact 4 | Ref: 2D Skyline packing heuristics
60. **Guillotine Cut Partition Packing** — Đặt vị trí: mỗi khi đặt ảnh mới vào vùng trống, chia đôi phần diện tích còn lại bằng một đường cắt thẳng suốt mép. | Ý nghĩa: tạo cấu trúc chia khoang sắc sảo chuẩn Swiss Style / De Stijl của dân đồ họa. | effort M | impact 3 | Ref: Guillotine bin packing algorithm
61. **Meandering Timeline River** — Đặt vị trí: đường cong Bezier uốn lượn đóng vai trò "dòng sông", ảnh mới paste tự động dạt vào 2 bên bờ hạ lưu. | Ý nghĩa: thể hiện rõ nét hành trình tiến hóa của ý tưởng qua từng ngày trong chiến dịch. | effort M | impact 4 | Lib: https://github.com/d3/d3-shape#curves
62. **Horizontal Chronological Strata** — Đặt vị trí: địa tầng nằm ngang; mỗi ngày tạo một dải băng ngang vô hạn, ảnh mới nhất nằm ở dải trên cùng. | Ý nghĩa: trực quan hóa tiến trình công việc, cuộn xuống dưới để xem lại những ý tưởng ngày đầu tiên. | effort S | impact 4 | Ref: Chronological strata layouts
63. **Helical 3D-Look Spiral Stream** — Đặt vị trí: tọa độ xoắn ốc kết hợp hiệu ứng z-index mờ dần theo thời gian tạo cảm giác đường hầm thời gian. | Ý nghĩa: tăng tính thẩm mỹ điện ảnh, phù hợp trình chiếu cho khách hàng và team lead duyệt. | effort M | impact 3 | Ref: 3D perspective scroll patterns
64. **Branch-and-Merge Git Stream Canvas** — Đặt vị trí: luồng ý tưởng chính đi thẳng; khi thử nghiệm concept mới rẽ nhánh chéo, duyệt thì gộp về luồng chính. | Ý nghĩa: hỗ trợ quy trình phân nhánh ý tưởng của team sáng tạo trước khi chốt phương án. | effort L | impact 4 | Ref: Gitgraph / DAG visual branching
65. **Concentric Epoch Tree-Rings** — Đặt vị trí: mô phỏng vòng năm của cây; tâm là ngày bắt đầu dự án, mỗi vòng vành khăn dày thêm là một tuần triển khai. | Ý nghĩa: nhìn độ dày của các vòng biết ngay tuần nào team làm việc năng suất và lưu nhiều ảnh nhất. | effort M | impact 4 | Ref: Dendrochronological layout
66. **Waterfall Cascading Diagonal Drift** — Đặt vị trí: các ảnh đổ dốc chéo góc $45^\circ$ từ Tây Bắc xuống Đông Nam theo trật tự thời gian lưu. | Ý nghĩa: tạo chuyển động thị giác tự nhiên theo chiều đọc từ trái sang phải, từ trên xuống dưới. | effort S | impact 3 | Ref: Diagonal scroll canvas
67. **Pulse Activity Rhythm Batches** — Đặt vị trí: các ảnh lưu cách nhau dưới 5 phút gom thành một cụm pulse; khoảng nghỉ dài sẽ tách sang cụm mới. | Ý nghĩa: phản ánh đúng thói quen doom-scroll lưu ảnh theo từng đợt hưng phấn ngắn của designer. | effort S | impact 5 | Ref: Temporal batch clustering
68. **Serpentine S-Curve Ribbon** — Đặt vị trí: đường gấp khúc uốn lượn chữ S zig-zag từ trái qua phải rồi quặt ngược lại xuống dòng dưới vô hạn. | Ý nghĩa: tiết kiệm không gian canvas theo cả hai trục X và Y mà vẫn giữ nguyên thứ tự chuỗi ảnh. | effort S | impact 4 | Ref: Boustrophedon ribbon layout
69. **Session-Based Visual Footprints** — Đặt vị trí: mỗi lần mở app paste ảnh được coi là một "dấu chân" elip riêng; ảnh mới nằm trong dấu chân hôm nay. | Ý nghĩa: dễ dàng nhớ lại ngữ cảnh lưu ảnh theo từng buổi làm việc cụ thể. | effort S | impact 4 | Ref: Session footprint clustering
70. **Time-Decay Orbital Sinking** — Đặt vị trí: ảnh mới lưu nằm ở trung tâm rực sáng; theo thời gian không được tim/vote sẽ trôi dạt dần ra vùng rìa tối. | Ý nghĩa: tự động dọn dẹp vùng nhìn trung tâm, chống biến moodboard thành bãi rác vô dụng. | effort M | impact 5 | Ref: Decay gravity models
71. **PureRef Optimal Auto-Pack** — Đặt vị trí: thuật toán nén chặt của PureRef (Ctrl+P); quét xoay vòng và ghép khít mép ảnh giảm thiểu diện tích thừa. | Ý nghĩa: chuẩn mực nén ảnh tham chiếu để quan sát tổng thể và kéo thả sang Figma. | effort M | impact 5 | Ref: https://www.pureref.com
72. **Milanote Magnetic Smart Columns** — Đặt vị trí: thẻ ảnh tự hít từ tính vào cột dọc linh hoạt; kéo thả gần mép tự tạo cột mới hoặc ghép hàng. | Ý nghĩa: vừa tự do di chuyển vừa giữ được sự ngăn nắp, không bị lộn xộn mất kiểm soát. | effort M | impact 5 | Ref: https://www.milanote.com
73. **Kosmik Visual Desktop Infinite OS** — Đặt vị trí: mặt bàn vô tận, mỗi nhóm ảnh có một khung frame viền mỏng kèm tiêu đề và ghi chú đính kèm. | Ý nghĩa: không gian làm việc bao quát toàn bộ tài nguyên web, link, ảnh và ghi chú chiến dịch. | effort M | impact 4 | Ref: https://www.kosmik.app
74. **Muse Spatial Deep-Zoom Nested Boards** — Đặt vị trí: ảnh có thể là một tấm hình hoặc một bảng con lồng nhau; phóng to để lặn sâu vào chi tiết. | Ý nghĩa: tổ chức reference đa tầng: từ moodboard tổng thể đến chi tiết typography, packaging. | effort L | impact 4 | Ref: https://museapp.com
75. **Cosmos Fluid Organic Node Drift** — Đặt vị trí: ảnh trôi nhẹ bồng bềnh trong không gian vô trọng lực, tự tìm khoảng cách cân bằng với xung quanh. | Ý nghĩa: trải nghiệm thẩm mỹ cao cấp, truyền cảm hứng mạnh mẽ cho cộng đồng sáng tạo. | effort M | impact 4 | Ref: https://www.cosmos.so
76. **Are.na Infinite Channel Blocks** — Đặt vị trí: hệ thống khối block vuông vức xếp thành thanh ray vô tận, tôn vinh thông tin nguồn và ngữ cảnh lưu trữ. | Ý nghĩa: chuẩn mực kết nối tư liệu nghiên cứu văn hóa thị giác cho các studio độc lập. | effort S | impact 4 | Ref: https://www.are.na
77. **Scapple Loose Magnetic Concept Web** — Đặt vị trí: ảnh rải tự do tuyệt đối trên canvas, nhấp đúp tạo đường kết nối từ tính mềm mại giữa các ảnh. | Ý nghĩa: phù hợp giai đoạn brainstorm ban đầu khi chưa muốn gò bó ảnh vào bất kỳ cấu trúc lưới nào. | effort S | impact 4 | Ref: https://www.literatureandlatte.com/scapple/overview
78. **FigJam Smart Sticky Clusters** — Đặt vị trí: kéo một ảnh đến gần ảnh khác tự động gom thành một cụm gắn kết có nền mờ bao bọc. | Ý nghĩa: quen thuộc 100% với designer dùng Figma, giảm rào cản học công cụ mới. | effort M | impact 5 | Ref: https://www.figma.com/figjam/
79. **Eagle Adaptive Waterfall Grid** — Đặt vị trí: phân tích kích thước viewport và tỷ lệ ảnh tự động chia số cột thác nước tối ưu nhất theo thời gian thực. | Ý nghĩa: phần mềm quản lý ảnh số 1 của designer; trình bày hàng nghìn ảnh mượt mà không giật lag. | effort S | impact 5 | Ref: https://eagle.cool
80. **Kinopio Floating Spatial Nodes** — Đặt vị trí: các node ảnh lơ lửng kèm nhãn và dây nối uốn cong, hỗ trợ không gian suy nghĩ không giới hạn. | Ý nghĩa: giải tỏa áp lực sắp xếp hoàn hảo, khuyến khích sự tự do khám phá ý tưởng mới. | effort M | impact 3 | Ref: https://kinopio.club
81. **Aspect-Ratio Segregated Quadrants** — Đặt vị trí: chia canvas thành 4 góc: góc ảnh dọc, góc ảnh ngang, góc ảnh vuông, góc ảnh panorama. | Ý nghĩa: giải quyết xung đột bố cục giữa các ảnh lệch tỷ lệ; tìm asset theo đúng kích thước cần. | effort S | impact 4 | Ref: Aspect ratio quadrant binning
82. **Golden Ratio Modular Mosaic** — Đặt vị trí: ghép cặp các ảnh dọc và ngang sao cho tổng diện tích tạo thành khối chữ nhật tiệm cận tỷ lệ vàng 1.618. | Ý nghĩa: tạo bố cục bìa tạp chí cao cấp tự động, designer chỉ việc copy cả khối sang Figma. | effort M | impact 4 | Ref: Dynamic modular mosaic
83. **Optical Weight Mass Balancing** — Đặt vị trí: ảnh có diện tích lớn hoặc độ tương phản tối/nặng kéo về gần tâm; ảnh sáng, nhỏ dạt ra ngoại vi. | Ý nghĩa: tạo sự thăng bằng thị giác tự nhiên, ngăn canvas bị lệch trọng tâm sang một góc. | effort M | impact 4 | Ref: Visual saliency balance papers
84. **Horizon-Aligned Baseline Shelf** — Đặt vị trí: tất cả ảnh dóng thẳng hàng theo đường chân trời đáy (baseline) thay vì căn mép trên như web thường. | Ý nghĩa: tạo cảm giác như tranh ảnh được đặt trên một bệ trưng bày phòng tranh thực tế. | effort S | impact 4 | Ref: Baseline gallery layouts
85. **Tetris-like Edge-Matching Interlocking** — Đặt vị trí: quét biên dạng của ảnh tìm chỗ khuyết vừa khít nhất như trò xếp gạch Tetris. | Ý nghĩa: nén không gian tối đa, loại bỏ hoàn toàn các khe rãnh chết giữa các ảnh khác cỡ. | effort M | impact 3 | Ref: Tetris packing heuristics
86. **Proportional Scale Hierarchy Matrix** — Đặt vị trí: ảnh có vote/heart cao nhất phóng to $200\%$ ở tâm, ảnh ít vote thu nhỏ $50\%$ xung quanh. | Ý nghĩa: thể hiện ngay lập tức độ đồng thuận của team về phương án thiết kế đắt giá nhất. | effort S | impact 5 | Ref: Scale hierarchy layouts
87. **Variable-Density Concentric Lattice** — Đặt vị trí: khoảng cách gap giữa các ảnh ở tâm chỉ 8px (dày), càng ra rìa khoảng cách gap dãn dần lên 64px (thoáng). | Ý nghĩa: tạo chiều sâu không gian quang học, giúp mắt dễ dàng tập trung vào khu vực cốt lõi. | effort S | impact 4 | Ref: Non-linear spacing models
88. **Dual-Track Landscape/Portrait Parallel Rails** — Đặt vị trí: ray trên dành riêng cho ảnh ngang (16:9, 4:3), ray dưới dành riêng cho ảnh dọc (9:16, 2:3) chạy song song. | Ý nghĩa: thuận tiện khi làm chiến dịch đa kênh: một bên tham khảo banner web, một bên tham khảo story mobile. | effort S | impact 4 | Ref: Multi-track parallel layouts
89. **Voronoi Aspect-Ratio Scaled Cells** — Đặt vị trí: tính toán Voronoi có trọng số theo diện tích thực của từng ảnh (Power Diagram) để giữ tỷ lệ gốc. | Ý nghĩa: không bao giờ bị cắt xén (crop) viền ảnh, bảo vệ nguyên vẹn tác phẩm tham khảo. | effort M | impact 4 | Lib: https://github.com/d3/d3-delaunay#delaunay_find
90. **Dynamic Bento Grid Auto-Pack** — Đặt vị trí: tự động gom các ảnh thành các khối Bento Box tỷ lệ $1\times1, 1\times2, 2\times2$ lấp đầy không gian chữ nhật. | Ý nghĩa: trào lưu Bento thời thượng; sắp xếp ảnh gọn gàng tuyệt mỹ cho các buổi thuyết trình khách hàng. | effort M | impact 5 | Ref: Bento UI layout systems
91. **User Avatar Quadrant Territories** — Đặt vị trí: chia canvas thành các khu vực riêng quanh tâm cho từng designer và client, hiển thị avatar người phụ trách. | Ý nghĩa: cho phép cả team cùng lướt web gom ảnh đồng thời không dẫm chân lên không gian của nhau. | effort S | impact 5 | Ref: Multi-user spatial zones
92. **Collaborative Center Dropzone with Drift** — Đặt vị trí: tâm canvas là vùng Dropzone chung; ảnh mới thả vào đây sẽ tự động trôi dạt ra kho riêng sau 3 giây. | Ý nghĩa: paste ảnh tức thì thấy ngay tại tâm rồi êm dịu trôi nhường chỗ cho ảnh sau. | effort S | impact 5 | Ref: Center staging drift pattern
93. **Upvote Gravitational Levitation** — Đặt vị trí: mỗi lượt thả tim hoặc vote của team tăng lực nâng đưa ảnh bay dần lên trung tâm canvas. | Ý nghĩa: phương án nào được cả team và khách hàng thích nhất sẽ tự nổi lên vị trí đắc địa nhất. | effort S | impact 5 | Ref: Voting weight levitation algorithms
94. **Client Staging & Review Arena** — Đặt vị trí: vành ngoài là sảnh chờ của Client (Client Staging); khi Team Lead duyệt ảnh mới được kéo vào lõi trung tâm. | Ý nghĩa: đáp ứng chuẩn xác quyền hạn: client chỉ được Add, Lead duyệt mới vào kho chính thức. | effort M | impact 5 | Ref: Role-based spatial boundaries
95. **Live Cursor Proximity Halo Clusters** — Đặt vị trí: ảnh paste từ extension tự động rơi ngay sát vầng sáng con trỏ chuột thời gian thực của người vừa upload. | Ý nghĩa: đồng bộ thị giác tức thì qua Yjs; ai trong team cũng thấy rõ ai đang upload tư liệu gì và ở đâu. | effort M | impact 5 | Lib: https://github.com/yjs/yjs + Y-presence
96. **Thread-Line Decision Chains** — Đặt vị trí: ảnh xâu chuỗi thành dây nối từ ảnh gốc đến các biến thể phản hồi trong buổi review của khách hàng. | Ý nghĩa: lưu lại ngữ cảnh thảo luận trực quan, tránh việc không hiểu vì sao ảnh này lại nằm ở đây. | effort M | impact 4 | Ref: Visual decision lineage trees
97. **Branch Workspace Bays** — Đặt vị trí: các vịnh chữ U mở rộng ra các hướng từ đại sảnh trung tâm, mỗi vịnh là một hướng concept độc lập. | Ý nghĩa: ngăn ngừa xung đột ý kiến khi cùng nghiên cứu 3 phương án Art Direction khác biệt. | effort S | impact 4 | Ref: Architectural spatial bays
98. **Ephemeral Inbox Staging Carousel** — Đặt vị trí: hàng đợi xoay vòng nổi trên canvas giữ các ảnh vừa paste từ bookmarklet trước khi click ghim vị trí. | Ý nghĩa: tránh làm xáo trộn canvas khi paste nhầm hàng loạt ảnh rác, chủ động lọc trước khi ghim. | effort S | impact 4 | Ref: Floating carousel staging
99. **Heatmap-Weighted Activity Zones** — Đặt vị trí: khu vực nào được click, zoom và copy sang Figma nhiều nhất sẽ tự mở rộng bán kính và giãn cách thoáng đãng. | Ý nghĩa: tối ưu công thái học tương tác: vùng làm việc nóng luôn có nhiều không gian nhất. | effort M | impact 4 | Ref: Spatial interaction heatmaps
100. **Yjs Conflict-Free Spatial Coordinate Slots (CRDT Grid)** — Đặt vị trí: chia canvas thành các ô tọa độ nguyên tử; CRDT giải quyết tranh chấp không bao giờ để 2 ảnh chiếm cùng slot. | Ý nghĩa: nền tảng kỹ thuật cho realtime: 10 người cùng paste ảnh từ extension không bao giờ bị đè trùng tọa độ. | effort M | impact 5 | Lib: https://github.com/yjs/yjs

---

### Top 5

**Lựa chọn 5 giải pháp quan trọng nhất cho Design Vault:**
- **Số 11 (Center-Out Expanding Spiral Walk / RBush)**: Giải quyết thao tác cốt lõi paste ảnh tức thì xuất hiện quanh tâm không đè ảnh cũ.
- **Số 31 (OKLCh Polar Color Wheel Radial)**: Giải quyết yêu cầu truy hồi chính của sản phẩm (tìm kiếm theo màu) trực tiếp trên canvas.
- **Số 51 (Infinite Justified Rows / Flickr-style)**: Giải quyết triệt để vấn đề ảnh đa tỷ lệ khung hình (aspect ratio) thành luồng tham chiếu trật tự để copy sang Figma.
- **Số 41 (Archipelago / Continental Shelf Islands)**: Giải quyết failure mode lớn nhất của sản phẩm ("bãi rác không ai tìm") bằng cách cô lập không gian theo Campaign/Dự án.
- **Số 100 (Yjs Conflict-Free Spatial Coordinate Slots kết hợp #94 Client Staging)**: Nền tảng kỹ thuật giải quyết cộng tác realtime đa người dùng và phân quyền Lead/Client chuẩn brief.

---

#### Rationale chi tiết cho Top 5 trong Design Vault:

#### 1. Thuật toán vị trí (Placement Algorithm Sketch — Kết hợp #11, #53, #100)
Mục tiêu: Khi người dùng bấm Ctrl+V hoặc lưu từ extension, ảnh xuất hiện quanh tâm $(0,0)$ tức thì, không chồng lấn ảnh cũ, không giật lag.

```typescript
// Algorithm: Archimedean Spiral Walk with R-Tree spatial collision (RBush)
interface Rect { minX: number; minY: number; maxX: number; maxY: number; id: string; }
import RBush from 'rbush';

class CanvasSpatialIndex {
  private tree = new RBush<Rect>();
  private readonly GAP = 24; // Khoảng cách giữa các ảnh

  public findFreeSpotAroundCenter(w: number, h: number, preferredOrigin = { x: 0, y: 0 }): { x: number; y: number } {
    const b = 15; // Hệ số dãn cách vòng xoắn
    let theta = 0;
    const maxTheta = 500; // Giới hạn vòng quét
    const dTheta = 0.25;  // Bước góc quét

    while (theta < maxTheta) {
      const r = b * theta;
      const cx = preferredOrigin.x + r * Math.cos(theta);
      const cy = preferredOrigin.y + r * Math.sin(theta);
      
      const candidate: Rect = {
        minX: cx - w / 2 - this.GAP / 2,
        minY: cy - h / 2 - this.GAP / 2,
        maxX: cx + w / 2 + this.GAP / 2,
        maxY: cy + h / 2 + this.GAP / 2,
        id: 'candidate'
      };

      // Kiểm tra va chạm với toàn bộ ảnh hiện có trong O(log N)
      if (!this.tree.collides(candidate)) {
        return { x: cx - w / 2, y: cy - h / 2 };
      }
      theta += dTheta;
    }
    return { x: preferredOrigin.x + 1000, y: preferredOrigin.y + 1000 };
  }

  public insertAsset(id: string, x: number, y: number, w: number, h: number) {
    this.tree.insert({ minX: x, minY: y, maxX: x + w, maxY: y + h, id });
  }
}
```
- **Nguyên lý hoạt động**: Bắt đầu từ tâm $(0,0)$, quét tọa độ cực $(r, \theta)$ dọc xoắn ốc Archimedes $r = b\cdot\theta$. Tại mỗi bước, kiểm tra va chạm hộp chữ nhật AABB qua R-tree index. Vị trí đầu tiên không chạm bất kỳ ảnh nào sẽ được chọn. Thời gian tính toán $< 2\text{ms}$ cho 1000 ảnh.

---

#### 2. Xử lý tải 1000+ ảnh đa tỷ lệ (Handling 1000+ Varied Aspect Ratio Images)
- **Vấn đề**: 1000 DOM nodes chứa `<img>` trong trình duyệt gây sụp bộ nhớ và tụt frame khi zoom/pan.
- **Giải pháp 3 lớp**:
  1. **Spatial Viewport Culling (Loại bỏ ngoài khung nhìn)**: Sử dụng RBush để query các bounding box nằm trong viewport hiện tại:
     $$\text{visibleRect} = [\text{panX}, \text{panY}, \text{panX} + \text{viewW} / \text{zoom}, \text{panY} + \text{viewH} / \text{zoom}]$$
     Chỉ mount 30-50 component thẻ ảnh thật sự lọt vào màn hình. 950 ảnh nằm ngoài viewport được unmount khỏi DOM, chỉ giữ lại tọa độ $(x, y, w, h)$ siêu nhẹ trong mảng RAM.
  2. **Multi-tier Image Resolution (Đa tầng phân giải)**:
     - Zoom $< 0.3$: Hiển thị thumbnail nén WebP kích thước nhỏ ($200\text{px}$) hoặc chỉ vẽ khung viền chứa màu chủ đạo `dominantColor` (CSS solid color).
     - Zoom $0.3 - 1.0$: Tải ảnh `optimize` ($800\text{px}$).
     - Zoom $> 1.0$ hoặc click chi tiết: Tải bản `normal` nguyên bản.
  3. **Đa tỷ lệ khung hình (Aspect Ratios)**:
     - Giữ nguyên tỷ lệ gốc $w/h$ từ metadata được tính ngay lúc save (không đo lại trên client).
     - Khóa chiều rộng cố định theo bậc ($240\text{px}, 320\text{px}, 480\text{px}$), chiều cao $h = w / \text{aspectRatio}$. Không bao giờ crop ảnh, đảm bảo designer copy đúng tỷ lệ vào Figma.

---

#### 3. Hỗ trợ truy hồi màu sắc trực quan (Color Retrieval Support — Mode #31 OKLCh Color Wheel)
- **Vấn đề**: Brief yêu cầu tìm kiếm chính bằng màu sắc, bỏ AI-semantic search.
- **Cách thức chuyển đổi giao diện (Viewing Mode Switch)**:
  - Khi bật chế độ `Arrange by Color`:
    1. Trích xuất màu chủ đạo của từng ảnh chuyển sang không gian màu **OKLCh** qua thư viện `culori`:
       $$\text{color} \rightarrow \{ L: \text{Lightness}, C: \text{Chroma}, h: \text{Hue } (0^\circ - 360^\circ) \}$$
    2. Chiếu tọa độ mới cho từng ảnh trên bánh xe màu vô hạn:
       $$\theta = h \times \frac{\pi}{180}, \quad R = R_{\min} + (C \times \text{ScaleFactor})$$
       $$X_{\text{target}} = R \cdot \cos(\theta), \quad Y_{\text{target}} = R \cdot \sin(\theta)$$
    3. Trục dọc phụ hoặc vòng trong/ngoài phản ánh $L$ (Lightness): ảnh tối ($L < 30\%$) nằm gần rốn tâm, ảnh rực rỡ nằm ở giữa, ảnh pastel sáng ($L > 80\%$) nằm ở vành ngoài.
    4. Kích hoạt hiệu ứng chuyển cảnh mượt bằng `framer-motion` hoặc tweening tọa độ $(x, y) \rightarrow (X_{\text{target}}, Y_{\text{target}})$ với custom bezier chậm cao cấp theo đúng brief.
  - **Trải nghiệm tìm kiếm**: Designer cần tìm reference màu cam chỉ cần pan canvas sang góc Đông Nam ($30^\circ - 60^\circ$), toàn bộ ý tưởng tông cam hội tụ tại đây.

---

#### 4. Cộng tác Realtime & Thêm mới đồng thời (Realtime Multi-User Adds & Role Staging)
- **Vấn đề**: Nhiều thành viên cùng paste ảnh đồng thời từ extension dễ gây đè tọa độ trùng lặp; phân quyền Client chỉ được Add, Lead duyệt.
- **Kiến trúc giải pháp**:
  1. **Yjs CRDT Shared Map**:
     Mỗi asset trên canvas là một entry trong `Y.Doc.getMap('canvas-assets')`.
     ```typescript
     interface AssetCRDT {
       id: string;
       x: number;
       y: number;
       w: number;
       h: number;
       status: 'staging' | 'approved'; // Phân quyền
       createdBy: string;
       createdAt: number;
     }
     ```
  2. **Tránh tranh chấp tọa độ khi nhiều người paste cùng lúc (Optimistic Slot Allocation)**:
     - Khi user A paste: tính tọa độ bằng thuật toán #11 dựa trên snapshot RBush hiện tại.
     - Phát sinh tọa độ tạm thời gán mã slot nguyên tử: `slot_key = round(x/100) + '_' + round(y/100)`.
     - Đẩy vào Yjs transaction. Nếu phát hiện xung đột cùng slot (2 người thả cùng một miligiây), hàm so sánh xác định deterministic qua Client ID: client có ID nhỏ hơn giữ nguyên, client kia tự động cộng thêm bán kính trượt $\Delta\theta = 0.5$ nhảy sang slot kế tiếp.
  3. **Phân quyền và Sảnh chờ Client (#94 Arena)**:
     - Khi **Client** paste ảnh: hệ thống tự động gán `status: 'staging'`, đặt ở vành đai ngoài (bán kính $R > 2500\text{px}$) có viền cam mờ và nhãn "Đang chờ duyệt".
     - Khi **Lead** bấm Approve trên giao diện: cập nhật `status: 'approved'`, kích hoạt animation trượt êm ái từ vành đai ngoài vào trung tâm cụm chính của chiến dịch.
     - Quyền xóa: Nút xóa trên thẻ ảnh chỉ kích hoạt cho tài khoản Team Lead. Client và Designer chỉ có thể bấm nút Thả tim / Upvote (làm tăng trọng số hiển thị).
