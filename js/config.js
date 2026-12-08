/**
 * Cấu hình Hệ thống Giải đấu Pickleball 1986 (https://pickleball1986.click)
 */

export const PLATFORM_CONFIG = {
  brandName: 'PICKLEBALL 1986',
  tagline: 'Hệ thống Giải đấu & Trọng tài Pickleball 2.5D',
  siteUrl: 'https://pickleball1986.click',
  // Bản dùng nội bộ CLB (phi thương mại): không có Admin hệ thống / trang đa giải.
  // Chỉ còn 3 vai trò trong giải: Khán giả, Trọng tài (PIN 1111), Admin BTC (PIN 8888).
};

// Link Firebase Realtime Database (VD: "https://pickleball1986-default-rtdb.asia-southeast1.firebasedatabase.app")
export const FIREBASE_DB_URL = "https://project-8590211306391539187-default-rtdb.asia-southeast1.firebasedatabase.app";

// Tùy chọn Firebase Web API Key nếu bật đăng nhập Email/Password
export const FIREBASE_API_KEY = "";
