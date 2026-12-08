# 🏓 Pickleball 1986 — Hệ Thống Giải Đấu & Trọng Tài 2.5D

Website chính thức: **https://pickleball1986.click**

> **Bản CLB đơn giản (phi thương mại):** Đã bỏ trang chủ đa giải và quyền *Admin hệ thống / Super Admin*.
> Mở web là vào thẳng giải của CLB. Chỉ còn 3 vai trò: **Khán giả** (không cần đăng nhập), **Trọng tài** (PIN mặc định `1111`), **Admin BTC** (PIN mặc định `8888`, đổi được trong tab Quản trị).

## Tính năng chính
- **6 nội dung thi đấu chuẩn Pickleball**: Đôi Nam (`MD`), Đôi Nữ (`WD`), Đôi Nam Nữ (`XD`), Đơn Nam (`MS`), Đơn Nữ (`WS`), Đồng đội (`TEAM`: 4 trận đôi + Đơn QĐ 21đ Rally).
- **Sân Pickleball 2.5D tương tác**: Chấm phát sáng người giao/đỡ bóng, quỹ đạo bóng giao parabol 3D, đồng xu 3D logo giải đấu, khóa người giao/đỡ khi vào trận, tối ưu cả màn hình dọc và xoay ngang điện thoại.
- **Sơ đồ cây tự động Vòng bảng → Serie A (Nhất–Nhì) & Serie B (Ba–Tư)**: Tự chuyển đội sau khi hoàn tất bảng đấu, tự phát hiện sân trống cho vào thi đấu ngay.
- **Quản trị đa giải đấu (Quyền Admin)**: Tạo giải mới, tự tùy biến Logo, Tên giải, Bộ giao diện (6 Theme) và Màu sân 2.5D (5 kiểu sân).

## Điểm nâng cấp tối ưu (Chịu tải 300+ người xem đồng thời)
- **Chịu tải 300+ Khán giả cùng lúc trên Firebase & Server**:
  - **Firebase Cloud (`_live.json` Delta Ticker)**: Khán giả không giữ kết nối `EventSource` cố định (không chạm trần 100 kết nối đồng thời của gói Firebase miễn phí), chỉ đồng bộ gói điểm `_live.json` siêu nhẹ (~0.4–1 KB) theo chu kỳ thông minh có giãn cách ngẫu nhiên (jitter) và tự tạm dừng khi ẩn tab trình duyệt.
  - **Máy chủ Python (`server.py`)**: Tăng hàng đợi kết nối (`backlog 512`), nén **Gzip + ETag (`304 Not Modified`)** ngay trên RAM, đẩy **SSE Delta Patch (~450B)** trực tiếp mà không gây nghẽn hàng loạt request `GET /api/state`, ghi đĩa bất đồng bộ nền.
- **Giao diện gọn, nhẹ, dễ nhìn**:
  - Rút gọn ~65% dung lượng CSS (chỉ ~11 KB sau nén Gzip), loại bỏ hiệu ứng làm mờ nặng GPU trên sân 2.5D giúp máy mát và tiết kiệm pin ngoài trời.
  - Màn hình **Khán giả** tinh gọn, rõ nét, xem nhanh sân 2.5D chỉ 1 chạm; mục **Lịch thi đấu** có ô tìm kiếm tức thì theo tên VĐV/đội/sân; mục **Quản trị** xếp gọn theo từng ngăn đóng/mở.

## Triển khai lên `https://pickleball1986.click` (GitHub Pages + Firebase)
1. Upload toàn bộ mã nguồn (bao gồm file **`CNAME`** chứa `pickleball1986.click`) lên repository GitHub.
2. Trong repo GitHub → **Settings → Pages**:
   - **Branch**: chọn `main` / `/(root)` → **Save**.
   - **Custom domain**: nhập `pickleball1986.click` → **Save** → tick **Enforce HTTPS**.
3. Trỏ DNS tại nơi mua tên miền (hoặc Cloudflare):
   - 4 bản ghi **`A`** (`@`): `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - 1 bản ghi **`CNAME`** (`www`): `<ten-github>.github.io`
4. Dán link Firebase Realtime Database vào `js/config.js` để đồng bộ trực tiếp giữa Trọng tài và Khán giả.
