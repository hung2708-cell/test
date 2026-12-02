# 🏓 PickPro / Bính Dần Pickleball — Nền Tảng Thương Mại Đa Giải Đấu & Trọng Tài 2.5D

Nền tảng web SaaS White-Label (cá nhân hóa thương hiệu riêng cho từng giải đấu) tối ưu 100% cho điện thoại di động, chuẩn **Luật thi đấu Pickleball QĐ số 494/QĐ-TDTTVN (26/5/2025)**.

Chạy trực tiếp trên **GitHub Pages / Cloudflare Pages + Firebase Realtime Database** (đồng bộ Real-time giữa Admin BTC, nhiều Trọng tài sân & hàng trăm Khán giả) hoặc chạy nội bộ qua **Python Multi-Tenant Server (`server.py`)**.

---

## ✨ Tính năng Nền tảng Thương mại (Hướng B — Multi-Tenant SaaS)

### 1. Đa giải đấu (Mỗi giải 1 link thương hiệu riêng)
- **Trang chủ Nền tảng (`/`)**: Hiển thị danh sách giải đang mở/LIVE, bảng gói dịch vụ thương mại (**FREE / PRO / CLB**) và trình **Tạo Giải Đấu Mới trong 30 giây**.
- **Link riêng cho từng giải (`/?giai=<ma-giai>`)**: Tách biệt hoàn toàn dữ liệu đội, VĐV, lịch đấu, sân 2.5D, BXH & mã PIN theo từng giải (`/tournaments/<slug>`).
- **Super Admin (Chủ nền tảng — PIN mặc định `999999`)**: Nâng/hạ gói (`FREE` / `PRO` / `VIP`), khóa/mở giải, xóa giải, cấu hình Cloud Firebase & Auth.

### 2. White-Label Branding & Theme Studio (Tự đổi Logo, Tên giải & Giao diện)
- **Upload Logo riêng 1 lần**: Tự động nén ảnh gọn nhẹ (~20KB) và cập nhật tức thì ở **Header**, **Mặt đồng xu 3D tung xu**, **Cúp Vô Địch trên Sơ đồ cây**, **Trang Điều lệ** và **Favicon**.
- **6 Bộ Giao diện (Theme Presets) + Chấm màu tùy chỉnh**: *Hổ Vàng Bính Dần*, *US Open Pro Blue*, *Wimbledon Ngọc Lục Bảo*, *Đấu Trường Đỏ Crimson*, *Hoàng Gia Tím*, *Sáng Hiện Đại*.
- **5 Bộ Màu Sân Pickleball 2.5D**: Đổi màu mặt sân, vùng Bếp NVZ, viền sân và **in tên giải / Nhà tài trợ lên sân 2.5D**.

### 3. Điều hành Trọng tài 2.5D & Tự động chia nhánh Serie A / Serie B
- **Sân Pickleball 2.5D phát sáng**: Chấm vàng người giao (`GIAO #1/#2`), chấm xanh cyan người đỡ chéo sân (`ĐỠ BÓNG`), quỹ đạo bóng giao parabol 3D, khóa người giao/đỡ ngay khi bắt đầu trận.
- **Đồng xu 3D Logo giải đấu**: Đội thắng tung xu được chọn trước (Chọn Bóng / Sân Trái / Sân Phải) → đội còn lại chọn quyền còn lại.
- **Đăng ký đội hình tuần tự từng CLB một**: Chặn VĐV quá 02 trận đôi.
- **Sơ đồ cây Vòng bảng → Serie A (Nhất–Nhì) & Serie B (Ba–Tư)**: Tự chuyển đội khi kết thúc toàn bộ trận vòng bảng, tự phát hiện sân trống cho vào thi đấu ngay.
- **Tài khoản Trọng tài riêng theo từng sân**: Cấp PIN riêng hoặc dùng PIN chung (`1111`).

---

## 🌐 Triển khai Thương mại trên GitHub Pages + Firebase

1. **Tạo Firebase Realtime Database** tại [console.firebase.google.com](https://console.firebase.google.com) (khu vực `asia-southeast1` Singapore).
2. **Dán Rules bảo mật** vào tab **Rules** của Firebase Realtime Database:
   - Triển khai nhanh đa giải: dán nội dung tệp **`firebase.rules.json`**.
   - Thương mại bảo mật cao (bật thêm **Authentication → Email/Password**): dán tệp **`firebase.rules.strict.json`** và điền `FIREBASE_API_KEY` trong `js/config.js`.
3. **Cấu hình thương hiệu nền tảng của bạn trong `js/config.js`**:
   ```js
   export const PLATFORM_CONFIG = {
     brandName: 'PICKPRO TOURNAMENT',
     tagline: 'Nền tảng Quản lý Giải đấu & Trọng tài Pickleball 2.5D',
     hotlineZalo: '09xx.xxx.xxx',
     superAdminPin: '999999',
   };
   export const FIREBASE_DB_URL = "https://ten-du-an-default-rtdb.asia-southeast1.firebasedatabase.app";
   export const FIREBASE_API_KEY = ""; // Tùy chọn nếu bật Firebase Auth Email/Password
   ```
4. Upload lên GitHub và bật **Settings → Pages → Branch `main` / `(root)`**!

---

## 💻 Chạy nội bộ tại cụm sân (Wi-Fi LAN)
```bash
python3 server.py --host 0.0.0.0 --port 8765
```
Mở `http://<IP-máy-tính>:8765/` trên điện thoại Admin, Trọng tài và Khán giả.
