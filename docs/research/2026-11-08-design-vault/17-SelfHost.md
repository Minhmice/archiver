# SelfHost

> Nghiên cứu gốc từ subagent Gemini 3.8 Flash High. Giữ nguyên nội dung; các tuyên bố kỹ thuật, phiên bản, giấy phép, benchmark và URL chưa được xác minh độc lập. Đây không phải quyết định triển khai. Xem README.md và corrections.md.

1. **Cloudflare Tunnel Ingress cho Web App và Public Assets** — Tạo đường hầm bảo mật không cần mở port router hay dynamic IP | Giúp team và client truy cập moodboard bên ngoài mà không lộ laptop ra internet công cộng | effort S | impact 5 | Cloudflare Tunnel: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/

2. **Tailscale SSH & Subnet Routing cho Quản Trị Nội Bộ** — Thiết lập mạng VPN WireGuard mesh để SSH, debug và truy cập nội bộ máy chủ | Không phụ thuộc public ingress khi cần sửa chữa laptop, truy cập admin an toàn không lo brute-force | effort S | impact 5 | Tailscale: https://tailscale.com/

3. **Cấu Hình Cloudflare Tunnel Hỗ Trợ WebSocket Bền Vững** — Bật HTTP/2 origin và chỉnh timeout/ping-pong cho kết nối Yjs CRDT qua tunnel | Tránh bị rớt kết nối realtime moodboard khi idle quá 100s qua Cloudflare edge proxy | effort S | impact 5 | Cloudflare WebSockets: https://developers.cloudflare.com/network/websockets/

4. **Litestream WAL Streaming Backup Cho SQLite Lên S3/B2** — Stream liên tục từng transaction WAL của SQLite moodboard lên Backblaze B2/S3 theo thời gian thực | Mất điện hay cháy ổ SSD laptop cũng không mất lịch sử thẻ ảnh, RPO gần như bằng 0 | effort S | impact 5 | Litestream: https://litestream.io/

5. **Restic Snapshot Hàng Ngày Cho Thư Mục Uploads Lên Cloud** — Mã hoá, deduplicate và đồng bộ toàn bộ file ảnh gốc/tối ưu lên cloud storage qua systemd timer | Dung lượng ảnh thiết kế phình to vẫn backup tiết kiệm băng thông và có snapshot point-in-time | effort M | impact 4 | Restic: https://restic.net/

6. **systemd-logind Chống Sleep Khi Gập Màn Hình Laptop** — Cấu hình `HandleLidSwitch=ignore` và tắt hibernate/suspend trong `/etc/systemd/logind.conf` | Đảm bảo laptop gập màn hình tiết kiệm diện tích nhưng CPU/mạng vẫn hoạt động 24/7 | effort S | impact 5 | systemd-logind: https://www.freedesktop.org/software/systemd/man/latest/logind.conf.html

7. **Bật TLP / Powertop Hạn Chế Phồng Pin và Quá Nhiệt** — Giới hạn ngưỡng sạc pin ở mức 60-80% (Battery Charge Threshold) và ép CPU governor powersave | Laptop cắm sạc liên tục nhiều tháng không bị chai phồng pin, giảm nguy cơ cháy nổ | effort S | impact 4 | TLP Linux: https://linrunner.de/tlp/

8. **systemd Services với Watchdog và Auto-Restart** — Chạy app server và reverse proxy dưới systemd unit với `Restart=always` và `RestartSec=5s` | Tự động hồi sinh moodboard server ngay lập tức khi Node.js/Go crash do OOM hoặc unhandled exception | effort S | impact 4 | systemd.service: https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html

9. **Uptime Kuma Tự Giám Sát và Cảnh Báo Telegram/Discord** — Tool monitoring nhẹ tự ping app endpoint + WebSocket, đẩy thông báo qua webhook | Team lead biết ngay khi server sập, laptop mất mạng hoặc mất nguồn pin | effort S | impact 4 | Uptime Kuma: https://github.com/louislam/uptime-kuma

10. **smartd Giám Sát Sức Khỏe Ổ Cứng SSD Cũ** — Chạy SMART daemon kiểm tra chỉ số Wear Leveling, bad sectors và nhiệt độ ổ cứng định kỳ | Ổ cứng laptop cũ thường sắp hỏng; cảnh báo sớm trước khi SSD chết đột ngột gây mất dữ liệu | effort S | impact 4 | smartmontools: https://www.smartmontools.org/

11. **Btrfs Filesystem với Transparent ZSTD Compression** — Định dạng phân vùng lưu trữ ảnh bằng Btrfs kèm cờ nén `compress=zstd:3` | Tiết kiệm 20-40% dung lượng ổ đĩa laptop cũ cho metadata, json canvas và ảnh chưa tối ưu | effort M | impact 3 | Btrfs: https://btrfs.readthedocs.io/

12. **Docker Compose Quản Lý Stack Cùng Giới Hạn Tài Nguyên (Memory Limits)** — Đóng gói app, DB, tunnel thành docker-compose kèm `mem_limit: 1.5g` | Ngăn chặn tiến trình xử lý ảnh/Sharp ngốn cạn RAM khiến laptop cũ bị OOM treo cứng toàn hệ thống | effort M | impact 4 | Docker Compose Spec: https://docs.docker.com/compose/compose-file/deploy/#resources

13. **Local Caddy Reverse Proxy Tự Động Quản Lý TLS Nội Bộ** — Caddy đứng trước Node.js/Yjs làm SSL termination cục bộ và buffer static files | Giữ kết nối mượt, cache file ảnh tĩnh trên RAM/đĩa cục bộ trước khi chuyển vào app | effort S | impact 3 | Caddy Server: https://caddyserver.com/

14. **Logrotate và Giới Hạn journald Tránh Đầy Ổ Đĩa** — Cấu hình `SystemMaxUse=500M` trong `journald.conf` và xoay vòng log ứng dụng | Laptop dung lượng thấp không bao giờ bị sập hệ thống do file log ghi tràn disk | effort S | impact 3 | logrotate: https://github.com/logrotate/logrotate

15. **UFW Firewall và Cấm Mở Direct Port Ra Router** — Bật UFW chỉ cho phép subnet local và tailscale0, chặn toàn bộ direct inbound từ WAN | Laptop nằm sau mạng gia đình/văn phòng không bị quét cổng hay dính botnet | effort S | impact 4 | UFW: https://launchpad.net/ufw

16. **Fail2ban Giám Sát SSH và Endpoint Public** — Tự động khoá IP nếu có dấu hiệu dò pass SSH hoặc spam HTTP flood | Bảo vệ máy chủ cá nhân trước các cuộc tấn công Brute-force qua mạng nội bộ/khách | effort S | impact 3 | Fail2ban: https://www.fail2ban.org/

17. **BIOS Auto Power-On Sau Khi Mất Điện** — Kích hoạt tuỳ chọn "AC Back / Restore on AC Power Loss" trong BIOS/UEFI của laptop | Khi pin cạn rồi có điện lại, laptop tự bật máy và khởi động dịch vụ không cần người bấm nút nguồn | effort S | impact 4 | ArchWiki Wake on AC: https://wiki.archlinux.org

18. **Unattended-Upgrades Tự Động Vá Lỗi Bảo Mật OS** — Thiết lập cài đặt tự động các bản vá security của Ubuntu/Debian trong nền | Giữ máy chủ luôn an toàn trước CVE mới mà không đòi hỏi bảo trì thủ công hàng tuần | effort S | impact 3 | Debian UnattendedUpgrades: https://wiki.debian.org/UnattendedUpgrades

19. **Disk Space Alert Script Qua Telegram Bot** — Cron job chạy script `df -h` cảnh báo khi ổ cứng vượt quá 85% dung lượng | Designer gom ảnh ồ ạt dễ làm đầy ổ laptop; team lead được nhắc kịp thời dọn trash hoặc cắm thêm ổ cứng | effort S | impact 4 | curl Telegram Bot API: https://core.telegram.org/bots/api

20. **Zram / Swapfile Được Điều Chỉnh Giảm Swappiness** — Cấu hình zram nén RAM hoặc swapfile với `vm.swappiness=10` | Laptop RAM ít (4GB-8GB) không bị đơ giật khi nhiều designer cùng truy cập moodboard canvas | effort S | impact 3 | systemd-zram-generator: https://github.com/systemd/zram-generator

### Top 5
- **4. Litestream WAL Streaming Backup Cho SQLite Lên S3/B2** — Đảm bảo tính toàn vẹn dữ liệu canvas moodboard tuyệt đối trên laptop cũ có nguy cơ hỏng đĩa bất cứ lúc nào.
- **1. Cloudflare Tunnel Ingress Cho Web App và Public Assets** — Giải pháp public app ra ngoài cho designer và client an toàn nhất mà không cần IP tĩnh hay mở port NAT nguy hiểm.
- **6. systemd-logind Chống Sleep Khi Gập Màn Hình Laptop** — Điều kiện tiên quyết để biến một chiếc laptop cũ thành server 24/7 ổn định không bị gián đoạn khi gập nắp.
- **7. Bật TLP / Powertop Hạn Chế Phồng Pin và Quá Nhiệt** — Phòng chống nguy cơ an toàn cháy nổ và bảo vệ phần cứng laptop khi phải cắm sạc vận hành liên tục nhiều tháng.
- **8. systemd Services với Watchdog và Auto-Restart** — Đảm bảo độ sẵn sàng của ứng dụng, tự phục hồi tức thì khi có lỗi bộ nhớ hoặc crash mà không cần can thiệp thủ công.
