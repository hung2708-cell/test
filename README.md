# 🏓 Pickleball 1986 — Hệ Thống Giải Đấu & Trọng Tài 2.5D

Website chính thức: **https://pickleball1986.click**

## Tính năng chính
- **6 nội dung thi đấu chuẩn Pickleball**: Đôi Nam (`MD`), Đôi Nữ (`WD`), Đôi Nam Nữ (`XD`), Đơn Nam (`MS`), Đơn Nữ (`WS`), Đồng đội (`TEAM`: 4 trận đôi + Đơn QĐ 21đ Rally).
- **Sân Pickleball 2.5D tương tác**: Chấm phát sáng người giao/đỡ bóng, quỹ đạo bóng giao parabol 3D, đồng xu 3D logo giải đấu, khóa người giao/đỡ khi vào trận, tối ưu cả màn hình dọc và xoay ngang điện thoại.
- **Sơ đồ cây tự động Vòng bảng → Serie A (Nhất–Nhì) & Serie B (Ba–Tư)**: Tự chuyển đội sau khi hoàn tất bảng đấu, tự phát hiện sân trống cho vào thi đấu ngay.
- **Quản trị đa giải đấu (Quyền Admin)**: Tạo giải mới, tự tùy biến Logo, Tên giải, Bộ giao diện (6 Theme) và Màu sân 2.5D (5 kiểu sân).

## Triển khai lên `https://pickleball1986.click` (GitHub Pages + Firebase)
1. Upload toàn bộ mã nguồn (bao gồm file **`CNAME`** chứa `pickleball1986.click`) lên repository GitHub.
2. Trong repo GitHub → **Settings → Pages**:
   - **Branch**: chọn `main` / `/(root)` → **Save**.
   - **Custom domain**: nhập `pickleball1986.click` → **Save** → tick **Enforce HTTPS**.
3. Trỏ DNS tại nơi mua tên miền (hoặc Cloudflare):
   - 4 bản ghi **`A`** (`@`): `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - 1 bản ghi **`CNAME`** (`www`): `<ten-github>.github.io`
4. Dán link Firebase Realtime Database vào `js/config.js` để đồng bộ trực tiếp giữa Trọng tài và Khán giả.
