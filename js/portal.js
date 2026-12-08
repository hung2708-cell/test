/**
 * Cấu hình giải CLB: Logo & Giao diện, Nội dung thi đấu, Cloud Firebase
 */

import { PLATFORM_CONFIG } from './config.js?v=20261208-clb';
import {
  THEME_PRESETS,
  COURT_PRESETS,
  DEFAULT_LOGO,
  compressImageFile,
  slugifyVietnamese,
  applyBrandingToDOM,
} from './branding.js';
import { Icons } from './icons.js';
import {
  createSampleTournament,
  createEmptyStore,
  createCategory,
  getConfiguredFirebaseUrl,
  getConfiguredFirebaseApiKey,
  saveCustomFirebaseUrl,
  saveCustomFirebaseApiKey,
  loadFirebaseAuth,
  saveFirebaseAuth,
  firebaseAuthRequest,
} from './store.js?v=20261208-clb';
import { PICKLEBALL_CATEGORIES } from './rules.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildTournamentLinks(slug, sync) {
  const base = sync?.serverInfo?.lanUrl || `${window.location.origin}${window.location.pathname}`;
  const cleanBase = base.replace(/\?.*$/, '');
  const fbUrl = sync?.firebaseUrl || getConfiguredFirebaseUrl();
  const dbPart = fbUrl ? `&db=${encodeURIComponent(fbUrl)}` : '';
  return {
    viewer: `${cleanBase}?giai=${encodeURIComponent(slug)}${dbPart}`,
    referee: `${cleanBase}?giai=${encodeURIComponent(slug)}&login=referee${dbPart}`,
    admin: `${cleanBase}?giai=${encodeURIComponent(slug)}&login=admin${dbPart}`,
  };
}

/**
 * Branding & Theme Studio Card (embedded inside Admin Dashboard of every tournament)
 */
export function renderBrandingStudioCard(store) {
  const b = store.branding || {};
  const logoSrc = b.logoUrl || DEFAULT_LOGO;
  const activeTheme = b.themeId || 'tiger-amber';
  const activeCourt = b.courtPresetId || 'pro-blue';
  const customAccent = b.customAccent || THEME_PRESETS[activeTheme]?.accent || '#F97316';
  const plan = (b.plan || 'pro').toUpperCase();

  return `
    <section class="card" style="border-color:rgba(249,115,22,0.5);">
      <div class="section-header" style="margin-bottom:8px;">
        <h3 class="section-title" style="font-size:14px;">🎨 Logo, Tên & Giao Diện Giải</h3>
      </div>

      <div style="display:flex; align-items:center; gap:10px; margin-bottom:10px; padding:9px; border-radius:11px; background:var(--bg-surface); border:1px solid var(--border-subtle);">
        <img src="${esc(logoSrc)}" alt="Logo giải" id="brandLogoPreview" style="width:54px; height:54px; border-radius:12px; object-fit:cover; border:2px solid var(--accent-tiger); flex-shrink:0;" />
        <div style="flex:1; min-width:0;">
          <div style="font-size:12px; font-weight:800; margin-bottom:6px;">Logo giải đấu</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <label class="btn btn-primary btn-sm" style="cursor:pointer;">
              📷 Đổi Logo
              <input type="file" id="inputBrandLogoFile" accept="image/*" style="display:none;" />
            </label>
            <button class="btn btn-secondary btn-sm" id="btnResetBrandLogo">Mặc định</button>
          </div>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:8px;">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Khẩu hiệu / Phụ đề giải</label>
            <input id="inputBrandTagline" class="form-input" value="${esc(b.tagline || '')}" placeholder="Cúp Mở Rộng 2026" />
          </div>
          <div class="form-group">
            <label class="form-label">Chữ in trên Sân 2.5D / Tài trợ</label>
            <input id="inputBrandSponsor" class="form-input" value="${esc(b.sponsorText || '')}" placeholder="TÊN GIẢI / NHÀ TÀI TRỢ" />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Bộ giao diện (Theme)</label>
          <div class="swatch-grid">
            ${Object.values(THEME_PRESETS).map((t) => `
              <button type="button" class="swatch-btn ${activeTheme === t.id ? 'active' : ''}" data-brand-theme="${t.id}">
                <span class="swatch-dot" style="background:${t.accent}; border-color:${t.gold};"></span>
                <span>${esc(t.name)}</span>
              </button>
            `).join('')}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Màu mặt Sân Pickleball 2.5D</label>
          <div class="swatch-grid">
            ${Object.values(COURT_PRESETS).map((c) => `
              <button type="button" class="swatch-btn ${activeCourt === c.id ? 'active' : ''}" data-brand-court="${c.id}">
                <span class="swatch-dot" style="background:${c.courtMid}; border-color:${c.kitchenTop};"></span>
                <span>${esc(c.name)}</span>
              </button>
            `).join('')}
          </div>
        </div>

        <div class="form-row" style="align-items:end;">
          <div class="form-group">
            <label class="form-label">Màu nhấn thương hiệu tùy chỉnh</label>
            <input id="inputBrandAccent" type="color" class="form-input" style="height:38px; padding:3px;" value="${esc(customAccent)}" />
          </div>
          <button class="btn btn-emerald" id="btnSaveBranding" style="height:38px;">💾 Lưu Giao Diện</button>
        </div>
      </div>
    </section>
  `;
}

export function bindBrandingStudioEvents({ store, outdoorMode, onSave, showToast, rerender }) {
  const b = (store.branding = store.branding || {});

  document.getElementById('inputBrandLogoFile')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      b.logoUrl = await compressImageFile(file, 240, 0.85);
      applyBrandingToDOM(store, outdoorMode);
      await onSave('Đã cập nhật Logo thương hiệu mới!');
      rerender();
    } catch (err) {
      showToast(err.message || 'Lỗi tải ảnh');
    }
  });

  document.getElementById('btnResetBrandLogo')?.addEventListener('click', async () => {
    b.logoUrl = DEFAULT_LOGO;
    applyBrandingToDOM(store, outdoorMode);
    await onSave('Đã khôi phục Logo mặc định');
    rerender();
  });

  document.querySelectorAll('[data-brand-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      b.themeId = btn.dataset.brandTheme;
      b.customAccent = '';
      applyBrandingToDOM(store, outdoorMode);
      rerender();
    });
  });

  document.querySelectorAll('[data-brand-court]').forEach((btn) => {
    btn.addEventListener('click', () => {
      b.courtPresetId = btn.dataset.brandCourt;
      rerender();
      showToast(`Đã chọn màu sân: ${COURT_PRESETS[b.courtPresetId]?.name}`);
    });
  });

  document.getElementById('inputBrandAccent')?.addEventListener('input', (e) => {
    b.customAccent = e.target.value;
    applyBrandingToDOM(store, outdoorMode);
  });

  document.getElementById('btnSaveBranding')?.addEventListener('click', async () => {
    b.tagline = document.getElementById('inputBrandTagline').value.trim();
    b.sponsorText = document.getElementById('inputBrandSponsor').value.trim();
    b.customAccent = document.getElementById('inputBrandAccent').value;
    applyBrandingToDOM(store, outdoorMode);
    await onSave('Đã lưu Thương hiệu, Logo & Giao diện mới cho toàn giải!');
    rerender();
  });
}

export const FIREBASE_RECOMMENDED_RULES = `{
  "rules": {
    "directory": {
      ".read": true,
      ".write": true
    },
    "tournaments": {
      ".read": true,
      ".write": true
    }
  }
}`;

/**
 * Cloud Firebase & Firebase Auth Configuration Modal (Admin BTC)
 */
export function openCloudAndAuthModal({ openModal, closeModal, showToast, onConnected, sync = null, onCopyText = null }) {
  const currDb = getConfiguredFirebaseUrl();
  const currKey = getConfiguredFirebaseApiKey();
  const fbUser = loadFirebaseAuth();
  const isConnectedFb = sync?.mode === 'firebase' && sync?.liveConnected;

  openModal(`
    <div class="modal-header">
      <h3>${Icons.admin(18)} Cấu Hình Cloud Firebase Real-Time</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>

    <div class="card" style="padding:9px 11px; border-color:${isConnectedFb ? 'rgba(16,185,129,0.5)' : 'rgba(245,158,11,0.45)'};">
      <div style="font-size:12px; font-weight:800; color:${isConnectedFb ? 'var(--accent-emerald)' : 'var(--accent-gold)'};">
        ${isConnectedFb
          ? '✅ Đang kết nối & đồng bộ Real-time qua Firebase Cloud!'
          : (sync?.lastError ? `⚠️ ${esc(sync.lastError)}` : '⚠️ Chưa kết nối Firebase (đang lưu cục bộ trên máy này).')}
      </div>
    </div>

    <div class="form-group">
      <label class="form-label">Bước 1: Dán Firebase Realtime Database URL (trong tab Data)</label>
      <input id="saFbUrl" class="form-input" value="${esc(currDb)}" placeholder="https://ten-du-an-default-rtdb.asia-southeast1.firebasedatabase.app" />
    </div>

    <div id="cloudTestStatus"></div>

    <div class="form-row">
      <button class="btn btn-primary btn-sm" id="btnSaveCloudCfg">🔌 Lưu & Kiểm tra kết nối</button>
      <button class="btn btn-secondary btn-sm" id="btnCopyConfigJsFromCloud">📋 Copy cho js/config.js</button>
    </div>

    <div class="card" style="padding:10px; margin-top:2px;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:6px;">
        <span style="font-size:12px; font-weight:900; color:var(--accent-cyan);">Bước 2: Dán Rules chuẩn vào Firebase → Realtime Database → Rules → Publish</span>
        <button class="btn btn-secondary btn-sm" id="btnCopyFbRules" style="padding:3px 8px; font-size:10.5px;">📋 Copy Rules</button>
      </div>
      <pre style="margin:0; padding:8px; border-radius:8px; background:var(--bg-body); font-size:10.5px; overflow-x:auto; color:var(--text-primary);">${esc(FIREBASE_RECOMMENDED_RULES)}</pre>
    </div>

    <div class="form-group">
      <label class="form-label">Firebase Web API Key (Tùy chọn nếu dùng đăng nhập Email/Password)</label>
      <input id="saFbKey" class="form-input" value="${esc(currKey)}" placeholder="AIzaSy... (có thể để trống)" />
    </div>

    ${currKey ? `
      <div class="card" style="padding:10px; margin-top:4px;">
        <div style="font-size:12.5px; font-weight:800; margin-bottom:6px;">🔐 Đăng nhập tài khoản chủ giải (Firebase Auth)</div>
        ${fbUser ? `
          <div style="font-size:12px; color:var(--accent-emerald); margin-bottom:8px;">Đang đăng nhập: <b>${esc(fbUser.email)}</b></div>
          <button class="btn btn-danger btn-sm" id="btnFbSignOut">Đăng xuất Firebase Auth</button>
        ` : `
          <div class="form-group" style="margin-bottom:6px;">
            <input id="fbEmail" type="email" class="form-input" placeholder="Email BTC / Chủ giải" />
          </div>
          <div class="form-group" style="margin-bottom:8px;">
            <input id="fbPass" type="password" class="form-input" placeholder="Mật khẩu (tối thiểu 6 ký tự)" />
          </div>
          <div class="form-row">
            <button class="btn btn-emerald btn-sm" id="btnFbSignIn">Đăng nhập</button>
            <button class="btn btn-secondary btn-sm" id="btnFbSignUp">Đăng ký mới</button>
          </div>
        `}
      </div>
    ` : ''}
  `);

  document.getElementById('btnCopyFbRules')?.addEventListener('click', () => {
    if (onCopyText) onCopyText(FIREBASE_RECOMMENDED_RULES, 'Đã copy Rules chuẩn! Dán vào tab Rules trên Firebase rồi bấm Publish.');
  });

  document.getElementById('btnCopyConfigJsFromCloud')?.addEventListener('click', () => {
    const raw = (document.getElementById('saFbUrl')?.value || '').trim().replace(/\/+$/, '');
    const snippet = `export const FIREBASE_DB_URL = "${raw || 'https://ten-du-an-default-rtdb.asia-southeast1.firebasedatabase.app'}";`;
    if (onCopyText) onCopyText(snippet, 'Đã copy dòng code! Dán vào file js/config.js trên GitHub để mọi máy tự kết nối.');
  });

  document.getElementById('btnSaveCloudCfg')?.addEventListener('click', async () => {
    const rawU = document.getElementById('saFbUrl').value.trim();
    const k = document.getElementById('saFbKey').value.trim();
    const statusBox = document.getElementById('cloudTestStatus');
    saveCustomFirebaseApiKey(k);

    if (!rawU) {
      saveCustomFirebaseUrl('');
      closeModal();
      showToast('Đã ngắt kết nối Firebase (chuyển về chế độ cục bộ)');
      await onConnected();
      return;
    }

    if (sync?.testFirebaseConnection) {
      if (statusBox) {
        statusBox.innerHTML = `<div class="validation-box" style="color:var(--accent-cyan); border-color:rgba(34,211,238,0.45);">⏳ Đang kiểm tra quyền Đọc & Ghi trên Firebase...</div>`;
      }
      const check = await sync.testFirebaseConnection(rawU);
      if (!check.ok) {
        if (statusBox) {
          statusBox.innerHTML = `<div class="validation-box error">❌ ${esc(check.error)}</div>`;
        }
        showToast('⚠️ Chưa kết nối được Firebase — xem chi tiết lỗi trong cửa sổ!');
        return;
      }
      saveCustomFirebaseUrl(check.cleanUrl);
      closeModal();
      showToast('✅ Kết nối & kiểm tra Đọc/Ghi Firebase thành công! Đang đồng bộ...');
      await onConnected();
      return;
    }

    saveCustomFirebaseUrl(rawU);
    closeModal();
    showToast('Đã lưu cấu hình Cloud! Đang đồng bộ lại...');
    await onConnected();
  });

  document.getElementById('btnFbSignOut')?.addEventListener('click', () => {
    saveFirebaseAuth(null);
    closeModal();
    showToast('Đã đăng xuất Firebase Auth');
    onConnected();
  });

  const doFbAuth = async (mode) => {
    const email = document.getElementById('fbEmail').value.trim();
    const pass = document.getElementById('fbPass').value;
    if (!email || !pass) { showToast('Nhập đủ email và mật khẩu'); return; }
    const res = await firebaseAuthRequest(mode, email, pass);
    if (res.ok) {
      closeModal();
      showToast(`Đã đăng nhập ${res.user.email}!`);
      onConnected();
    } else {
      showToast(res.error);
    }
  };

  document.getElementById('btnFbSignIn')?.addEventListener('click', () => doFbAuth('signin'));
  document.getElementById('btnFbSignUp')?.addEventListener('click', () => doFbAuth('signup'));
}

/**
 * Pickleball Categories / Events Manager Card (embedded inside Admin Dashboard)
 * Supports adding/removing: Đôi Nam, Đôi Nữ, Đôi Nam Nữ, Đơn Nam, Đơn Nữ, Đồng đội + Trình độ (4.5, 5.5, Open...)
 */
export function renderCategoriesManagerCard(store) {
  const cats = store.categories || [];
  const rowsHtml = cats.map((c) => {
    const teamCount = (store.teams || []).filter((t) => t.categoryId === c.id).length;
    const ruleStr = c.type === 'TEAM'
      ? '4 trận đôi 15đ + Đơn QĐ 21đ'
      : `${c.targetScore}đ (${c.scoringType === 'rally' ? 'Rally' : 'Side-Out'}) • ${c.bestOf === 3 ? 'Bo3' : '1 ván'}`;
    return `
      <div class="event-row" style="align-items:center; gap:8px;">
        <div style="min-width:0; flex:1;">
          <div style="font-weight:900; font-size:12.5px;">${esc(c.name)}</div>
          <div style="font-size:10.5px; color:var(--text-secondary);">${esc(ruleStr)} • ${teamCount} ${c.mode === 'singles' ? 'VĐV' : c.mode === 'doubles' ? 'cặp' : 'đội'}</div>
        </div>
        ${cats.length > 1 ? `<button class="btn btn-danger btn-sm" data-del-cat="${esc(c.id)}" title="Xóa nội dung">🗑️</button>` : ''}
      </div>
    `;
  }).join('');

  return `
    <section class="card" style="border-color:rgba(16,185,129,0.42);">
      <div class="section-header" style="margin-bottom:6px;">
        <h3 class="section-title" style="font-size:14px;">${Icons.paddle(16)} Các Nội Dung Thi Đấu Pickleball (${cats.length})</h3>
      </div>

      <div style="display:flex; flex-direction:column; gap:5px; margin-bottom:10px;">
        ${rowsHtml}
      </div>

      <div style="padding-top:8px; border-top:1px solid var(--border-subtle); display:flex; flex-direction:column; gap:6px;">
        <div style="font-size:11.5px; font-weight:800; color:var(--accent-emerald);">+ Thêm nội dung mới (Đôi Nam, Đôi Nữ, Nam Nữ, Đơn Nam, Đơn Nữ, Đồng đội)</div>
        <div class="form-row">
          <select id="addCatType" class="form-select" style="font-size:12.5px; padding:7px 9px;">
            ${PICKLEBALL_CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('')}
          </select>
          <input id="addCatLevel" class="form-input" style="font-size:12.5px; padding:7px 9px;" placeholder="Trình / Hạng (VD: 5.5, Open, 45+)" />
        </div>
        <div class="form-row">
          <select id="addCatPoints" class="form-select" style="font-size:12px; padding:7px 9px;">
            <option value="11">11 điểm (Đổi sân 6đ)</option>
            <option value="15">15 điểm (Đổi sân 8đ)</option>
            <option value="21">21 điểm (Đổi sân 11đ)</option>
          </select>
          <select id="addCatScoring" class="form-select" style="font-size:12px; padding:7px 9px;">
            <option value="sideout_1">Side-Out • 1 ván</option>
            <option value="sideout_3">Side-Out • Bo3 (3 thắng 2)</option>
            <option value="rally_1">Rally (Ăn điểm TT) • 1 ván</option>
            <option value="rally_3">Rally • Bo3 (3 thắng 2)</option>
          </select>
        </div>
        <button class="btn btn-emerald btn-sm" id="btnAddCategoryNow">+ Thêm nội dung vào giải</button>
      </div>
    </section>
  `;
}

export function bindCategoriesManagerEvents({ store, onSave, openConfirmModal, showToast, rerender }) {
  document.getElementById('btnAddCategoryNow')?.addEventListener('click', async () => {
    const type = document.getElementById('addCatType').value;
    const level = document.getElementById('addCatLevel').value.trim();
    const pts = Number(document.getElementById('addCatPoints').value) || 11;
    const scParts = (document.getElementById('addCatScoring').value || 'sideout_1').split('_');
    const scoringType = scParts[0] || 'sideout';
    const bestOf = Number(scParts[1]) || 1;

    const newCat = createCategory({
      type,
      level,
      targetScore: type === 'TEAM' ? 15 : pts,
      scoringType: type === 'TEAM' ? 'sideout' : scoringType,
      bestOf: type === 'TEAM' ? 4 : bestOf,
    });

    store.categories = store.categories || [];
    store.categories.push(newCat);
    await onSave(`Đã thêm nội dung "${newCat.name}"!`);
    rerender();
  });

  document.querySelectorAll('[data-del-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const catId = btn.dataset.delCat;
      const catObj = (store.categories || []).find((c) => c.id === catId);
      if (!catObj) return;
      openConfirmModal({
        title: 'Xóa nội dung thi đấu',
        message: `Xóa nội dung "${catObj.name}"? Các đội và cặp đấu thuộc nội dung này cũng sẽ được ẩn khỏi danh sách.`,
        confirmLabel: 'Xóa nội dung',
        danger: true,
        onConfirm: async () => {
          store.categories = store.categories.filter((c) => c.id !== catId);
          await onSave(`Đã xóa nội dung "${catObj.name}"`);
          rerender();
        },
      });
    });
  });
}
