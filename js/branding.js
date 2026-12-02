/**
 * White-Label Branding, Theme Studio & Court Skins Engine
 * Enables every tournament tenant to customize:
 * - Logo (header, 3D coin toss front face, bracket champion crest, favicon)
 * - Tournament Name, Tagline, Sponsor strip
 * - UI Color Theme Preset + custom accent color
 * - 2.5D Pickleball Court surface & kitchen colors
 */

export const DEFAULT_LOGO = './assets/logo.jpg';

export const THEME_PRESETS = {
  'tiger-amber': {
    id: 'tiger-amber',
    name: 'Hổ Vàng Bính Dần',
    isLight: false,
    accent: '#F97316',
    gold: '#FBBF24',
    cyan: '#22D3EE',
    bgBody: '#090C12',
    bgSurface: '#121722',
    bgCard: '#181F2E',
    bgElevated: '#20293D',
    modalBg: '#121722',
    modalCard: '#1A2234',
  },
  'us-open': {
    id: 'us-open',
    name: 'US Open Pro Blue',
    isLight: false,
    accent: '#3B82F6',
    gold: '#FACC15',
    cyan: '#38BDF8',
    bgBody: '#070D1A',
    bgSurface: '#0F1A30',
    bgCard: '#152340',
    bgElevated: '#1E3156',
    modalBg: '#0F1A30',
    modalCard: '#182848',
  },
  'wimbledon-emerald': {
    id: 'wimbledon-emerald',
    name: 'Wimbledon Ngọc Lục Bảo',
    isLight: false,
    accent: '#10B981',
    gold: '#EAB308',
    cyan: '#2DD4BF',
    bgBody: '#061410',
    bgSurface: '#0C221B',
    bgCard: '#123026',
    bgElevated: '#1A4235',
    modalBg: '#0C221B',
    modalCard: '#14362B',
  },
  'crimson-arena': {
    id: 'crimson-arena',
    name: 'Đấu Trường Đỏ Crimson',
    isLight: false,
    accent: '#E11D48',
    gold: '#FB923C',
    cyan: '#38BDF8',
    bgBody: '#12080B',
    bgSurface: '#1D0F14',
    bgCard: '#29151C',
    bgElevated: '#381D27',
    modalBg: '#1D0F14',
    modalCard: '#2D1720',
  },
  'royal-violet': {
    id: 'royal-violet',
    name: 'Hoàng Gia Tím',
    isLight: false,
    accent: '#8B5CF6',
    gold: '#FBBF24',
    cyan: '#22D3EE',
    bgBody: '#0C0818',
    bgSurface: '#151029',
    bgCard: '#1E173B',
    bgElevated: '#2A2152',
    modalBg: '#151029',
    modalCard: '#221A44',
  },
  'daylight-clean': {
    id: 'daylight-clean',
    name: 'Sáng Hiện Đại',
    isLight: true,
    accent: '#EA580C',
    gold: '#D97706',
    cyan: '#0284C7',
    bgBody: '#F1F5F9',
    bgSurface: '#FFFFFF',
    bgCard: '#FFFFFF',
    bgElevated: '#E2E8F0',
    modalBg: '#FFFFFF',
    modalCard: '#F1F5F9',
  },
};

export const COURT_PRESETS = {
  'pro-blue': {
    id: 'pro-blue',
    name: 'Xanh US Open',
    apronTop: '#0F2922',
    apronBottom: '#143D33',
    courtTop: '#164E8A',
    courtMid: '#1D63B8',
    courtBottom: '#1E5CA8',
    kitchenTop: '#0E2E52',
    kitchenBottom: '#163F6E',
  },
  'emerald-ppa': {
    id: 'emerald-ppa',
    name: 'Xanh Ngọc PPA',
    apronTop: '#0F172A',
    apronBottom: '#1E293B',
    courtTop: '#065F46',
    courtMid: '#0D9488',
    courtBottom: '#0F766E',
    kitchenTop: '#064E3B',
    kitchenBottom: '#047857',
  },
  'royal-purple': {
    id: 'royal-purple',
    name: 'Tím Đấu Trường',
    apronTop: '#1E1B4B',
    apronBottom: '#312E81',
    courtTop: '#5B21B6',
    courtMid: '#7C3AED',
    courtBottom: '#6D28D9',
    kitchenTop: '#3B0764',
    kitchenBottom: '#4C1D95',
  },
  'clay-amber': {
    id: 'clay-amber',
    name: 'Đất Nện Đỏ Cam',
    apronTop: '#1C1917',
    apronBottom: '#292524',
    courtTop: '#9A3412',
    courtMid: '#C2410C',
    courtBottom: '#B45309',
    kitchenTop: '#7C2D12',
    kitchenBottom: '#92400E',
  },
  'midnight-gold': {
    id: 'midnight-gold',
    name: 'Đen Vàng VIP',
    apronTop: '#291705',
    apronBottom: '#422006',
    courtTop: '#1E293B',
    courtMid: '#334155',
    courtBottom: '#1E293B',
    kitchenTop: '#0F172A',
    kitchenBottom: '#1E293B',
  },
};

export function createDefaultBranding(overrides = {}) {
  return {
    logoUrl: DEFAULT_LOGO,
    tagline: 'Chuẩn Luật QĐ 494/QĐ-TDTTVN',
    themeId: 'tiger-amber',
    customAccent: '', // Optional hex override
    courtPresetId: 'pro-blue',
    sponsorText: '',
    sponsors: [], // [{ name, logoUrl }]
    plan: 'pro', // 'free' | 'pro' | 'vip'
    ...overrides,
  };
}

export function getCourtColors(branding, outdoorMode = false) {
  if (outdoorMode) {
    return {
      apronTop: '#14532D',
      apronBottom: '#166534',
      courtTop: '#1D4ED8',
      courtMid: '#2563EB',
      courtBottom: '#1D4ED8',
      kitchenTop: '#0F294A',
      kitchenBottom: '#1E3A5F',
    };
  }
  const preset = COURT_PRESETS[branding?.courtPresetId] || COURT_PRESETS['pro-blue'];
  return preset;
}

/**
 * Apply tenant branding (CSS variables, title, favicon) instantaneously to the DOM.
 */
export function applyBrandingToDOM(store, outdoorMode = false) {
  if (typeof document === 'undefined') return;
  const b = store?.branding || createDefaultBranding();
  const preset = THEME_PRESETS[b.themeId] || THEME_PRESETS['tiger-amber'];
  const root = document.documentElement;
  const accent = b.customAccent && /^#[0-9a-fA-F]{6}$/.test(b.customAccent) ? b.customAccent : preset.accent;

  const useLight = outdoorMode || preset.isLight;
  document.body.classList.toggle('outdoor-mode', useLight);

  if (!useLight) {
    root.style.setProperty('--bg-body', preset.bgBody);
    root.style.setProperty('--bg-surface', preset.bgSurface);
    root.style.setProperty('--bg-card', preset.bgCard);
    root.style.setProperty('--bg-elevated', preset.bgElevated);
    root.style.setProperty('--modal-bg', preset.modalBg);
    root.style.setProperty('--modal-card', preset.modalCard);
    root.style.setProperty('--accent-gold', preset.gold);
    root.style.setProperty('--accent-cyan', preset.cyan);
  } else {
    root.style.removeProperty('--bg-body');
    root.style.removeProperty('--bg-surface');
    root.style.removeProperty('--bg-card');
    root.style.removeProperty('--bg-elevated');
    root.style.removeProperty('--modal-bg');
    root.style.removeProperty('--modal-card');
    root.style.removeProperty('--accent-gold');
    root.style.removeProperty('--accent-cyan');
  }

  root.style.setProperty('--accent-tiger', accent);
  root.style.setProperty('--modal-border', accent);

  // Update browser title & dynamic favicon
  const titleName = store?.tournamentName || 'Pickleball Tournament';
  document.title = `${titleName} — Trực Tiếp 2.5D & Trọng Tài`;

  const logoSrc = b.logoUrl || DEFAULT_LOGO;
  const headerLogo = document.querySelector('.brand-logo');
  if (headerLogo && headerLogo.getAttribute('src') !== logoSrc) {
    headerLogo.setAttribute('src', logoSrc);
  }
  const favicon = document.querySelector('link[rel="icon"]');
  if (favicon && favicon.getAttribute('href') !== logoSrc) {
    favicon.setAttribute('href', logoSrc);
  }
}

/**
 * Compress an uploaded image File into a crisp, small Data URL (WebP/JPEG ~20KB)
 * so it syncs instantaneously in Firebase Realtime Database without needing Firebase Storage!
 */
export function compressImageFile(file, maxDim = 240, quality = 0.84) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('Vui lòng chọn tệp hình ảnh (PNG, JPG, WebP)'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Ảnh không hợp lệ'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        // Preserve PNG transparency if png, else crisp webp/jpeg
        let out = '';
        if (file.type === 'image/png') {
          out = canvas.toDataURL('image/webp', quality);
          if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/png');
        } else {
          out = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(out);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Convert Vietnamese tournament name into a clean URL slug (e.g. "Giải Bính Dần 2026" -> "giai-binh-dan-2026").
 */
export function slugifyVietnamese(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || `giai-${Date.now().toString(36)}`;
}
