/**
 * Cấu hình Nền Tảng Thương Mại Đa Giải Đấu (White-Label SaaS)
 *
 * 1. Tùy chỉnh thông tin thương hiệu nền tảng của BẠN ở PLATFORM_CONFIG.
 * 2. Dán link Firebase Realtime Database (và tùy chọn Web API Key nếu bật đăng nhập Email/Password Firebase Auth).
 */

export const PLATFORM_CONFIG = {
  brandName: 'PICKPRO TOURNAMENT',
  tagline: 'Nền tảng Quản lý Giải đấu & Trọng tài Pickleball 2.5D',
  hotlineZalo: '09xx.xxx.xxx',
  superAdminPin: '999999', // Chủ nền tảng dùng để bật gói Pro/VIP & quản lý tất cả giải
};

// Link Firebase Realtime Database (VD: "https://pickpro-vn-default-rtdb.asia-southeast1.firebasedatabase.app")
export const FIREBASE_DB_URL = "";

// Tùy chọn cho chế độ bảo mật thương mại nâng cao (Firebase Auth Email/Password REST API)
// Lấy tại: Firebase Console -> Project Settings -> General -> Web API Key
export const FIREBASE_API_KEY = "";
