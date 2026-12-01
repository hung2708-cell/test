# 🐯 Bính Dần Pickleball — Quản Lý Giải Đấu & Trọng Tài 2.5D

Ứng dụng web PWA tối ưu cho điện thoại di động, cá nhân hóa theo **Điều lệ Giải Bính Dần Pickleball** và **Luật thi đấu Pickleball QĐ số 494/QĐ-TDTTVN (26/5/2025)**.

Chạy trực tiếp miễn phí trên **GitHub Pages** và **đồng bộ Real-time qua Firebase Realtime Database** giữa Admin BTC, nhiều Trọng tài sân và hàng trăm Khán giả cùng lúc!

---

## ✨ Tính năng nổi bật

- **Sân Pickleball 2.5D tương tác**:
  - Phối cảnh sân chuẩn **44ft × 20ft**, vùng **NVZ / Kitchen (7ft)**, lưới 3D nổi và đánh dấu ô **Chẵn (P)** / **Lẻ (T)**.
  - **Chấm vàng phát sáng (`GIAO #1 / #2`)** cho Người giao bóng và **Chấm xanh cyan phát sáng (`ĐỠ BÓNG`)** cho Người đỡ chéo sân kèm đường quỹ đạo bóng giao parabol 3D.
- **Chuẩn Luật QĐ 494 & Điều lệ Bính Dần**:
  - Đánh đôi bắt đầu **`0 - 0 - 2`**, tự động đổi vị trí trái/phải khi đội giao ghi điểm, chuyển lượt #1 → #2 → **Side-Out**, báo **Match Point**.
  - **Vòng bảng**: 4 trận đôi (Đôi Nữ → Đôi Nam → Nam Nữ 1 → Nam Nữ 2), chạm **15 điểm**, **8 điểm đổi sân**.
  - **Vòng loại trực tiếp**: 15 điểm (hòa **14-14** thắng cách biệt 2, **max 18**). Hòa **2-2** tự mở **Trận 5: Đơn quyết định 21 điểm (Rally Scoring)**, **11 điểm đổi sân**, tự động báo **đổi cặp Nam–Nam / Nữ–Nữ sau mỗi 4 điểm**.
  - **Kiểm soát đội hình tự động**: Chặn VĐV đăng ký quá **02 trận đôi**.
  - **Bảng xếp hạng đệ quy chuẩn Mục V.2**: Thắng 3đ / Hòa 2đ / Thua 1đ / Bỏ cuộc 0đ; tự động xét đối đầu trực tiếp (2 đội bằng điểm) và mini-league (≥ 3 đội bằng điểm, tự quay về xét đối đầu ngay khi tách còn 2 đội).
- **Phân quyền 3 vai trò**:
  - 👁️ **Khán giả (Mặc định)**: Chỉ xem trực tiếp sân 2.5D, lịch đấu, bảng xếp hạng & điều lệ.
  - ⚖️ **Trọng tài** *(PIN mặc định: `1111`)*: Chấm điểm 1 tay, hoàn tác, đồng hồ hội ý 60s/10s, tung xu, đổi sân, duyệt đội hình, copy biên bản Zalo.
  - 👑 **Admin BTC** *(PIN mặc định: `8888`)*: Toàn quyền quản lý đội/VĐV, tự động sinh lịch vòng tròn, tạo Bán kết từ BXH, bốc thăm, đổi PIN & sao lưu JSON.

---

## 🌐 Hướng dẫn đưa thẳng lên GitHub Pages + Đồng bộ Real-time (Firebase Miễn Phí)

### Bước 1: Tạo Firebase Realtime Database (2 phút, miễn phí)
1. Vào [console.firebase.google.com](https://console.firebase.google.com) → Đăng nhập Google → **Create a project** (đặt tên `binhdan-pickleball`).
2. Menu trái chọn **Build → Realtime Database → Create Database** → chọn khu vực **Singapore (`asia-southeast1`)** → **Start in test mode** → **Enable**.
3. Chọn tab **Rules**, dán đoạn sau rồi bấm **Publish**:
   ```json
   {
     "rules": {
       "tournament": {
         ".read": true,
         ".write": true
       }
     }
   }
   ```
4. Quay lại tab **Data**, copy đường link Database (dạng `https://binhdan-pickleball-default-rtdb.asia-southeast1.firebasedatabase.app`).

### Bước 2: Dán link Firebase vào `js/config.js`
Mở tệp `js/config.js` và dán link vừa copy vào dòng:
```js
export const FIREBASE_DB_URL = "https://binhdan-pickleball-default-rtdb.asia-southeast1.firebasedatabase.app";
```
*(Hoặc bạn có thể upload file lên GitHub trước, rồi bấm biểu tượng cây bút ✏️ sửa trực tiếp file `js/config.js` ngay trên web GitHub!)*

### Bước 3: Upload lên GitHub & Bật GitHub Pages
1. Tạo repo mới tại [github.com/new](https://github.com/new) → kéo-thả các file và thư mục `assets/`, `js/` lên (hoặc `git push`).
2. Vào **Settings → Pages** → mục **Branch** chọn **`main`** / **`/(root)`** → bấm **Save**.
3. Sau ~1 phút, link web chính thức `https://<ten-github>.github.io/<ten-repo>/` sẽ sẵn sàng!
   - Gửi link gốc cho **Khán giả** (tự động vào màn hình chỉ xem Trực tiếp 2.5D, Lịch đấu, BXH).
   - Gửi link thêm `?login=referee` cho **Trọng tài** (mở thẳng ô nhập PIN `1111`).
   - Nhấn nút `🔑 Đăng nhập` góc trên → chọn **Admin BTC** (`8888`) để quản lý toàn giải và đổi mã PIN.

---

## 💻 Chạy nội bộ tại sân qua Wi-Fi LAN (Không cần Internet / Firebase)

```bash
python3 server.py --host 0.0.0.0 --port 8765
```
Mở `http://<IP-máy-tính>:8765/` trên mọi điện thoại cùng Wi-Fi sân.
