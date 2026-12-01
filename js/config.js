/**
 * Cấu hình đồng bộ Real-time cho GitHub Pages (Firebase Realtime Database)
 *
 * HƯỚNG DẪN NHANH (2 phút - Miễn phí 100%):
 * 1. Vào https://console.firebase.google.com → Tạo Project → Build → Realtime Database → Create Database (chọn Singapore).
 * 2. Copy đường link Database có dạng:
 *    https://ten-du-an-default-rtdb.asia-southeast1.firebasedatabase.app
 * 3. Dán vào dòng FIREBASE_DB_URL bên dưới (có thể sửa trực tiếp trên web GitHub!)
 * 4. Để trống "" nếu chỉ muốn chạy cục bộ (localStorage) hoặc chạy bằng server.py.
 */

export const FIREBASE_DB_URL = "https://binhdan-pickleball-default-rtdb.asia-southeast1.firebasedatabase.app";
