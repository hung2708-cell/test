/**
 * Multi-Tenant Commercial SaaS Hub, Super Admin Portal & White-Label Branding Studio
 */

import { PLATFORM_CONFIG } from './config.js?v=20261206-v20';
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
} from './store.js?v=20261206-v20';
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
 * Render the Commercial SaaS Landing Hub (when URL has no ?giai= parameter)
 */
export function renderPlatformHub({
  container,
  directory = [],
  sync,
  superAuth,
  onOpenTournament,
  onOpenCreateWizard,
  onOpenSuperLogin,
  onSuperLogout,
  onSuperAction,
  onOpenCloudConfig,
  onCopyText,
}) {
  const fbUser = loadFirebaseAuth();
  const sorted = [...directory].sort((a, b) => (b.liveCount || 0) - (a.liveCount || 0));

  const cardsHtml = sorted.map((item) => {
    const links = buildTournamentLinks(item.slug, sync);

    return `
      <article class="hub-tour-card ${item.locked ? 'is-locked' : ''}">
        <div class="hub-tour-top">
          <img src="${esc(item.logoUrl || DEFAULT_LOGO)}" alt="Logo" class="hub-tour-logo" />
          <div style="flex:1; min-width:0;">
            <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
              <span style="font-size:14.5px; font-weight:900; color:var(--text-primary);">${esc(item.tournamentName)}</span>
              ${item.liveCount ? `<span class="badge badge-danger"><i class="live-dot"></i>${item.liveCount} LIVE</span>` : ''}
              ${item.locked ? `<span class="badge badge-danger">Đã khóa</span>` : ''}
            </div>
            <div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">
              ${item.teamCount || 0} đội/cặp • ${item.tieCount || 0} trận đấu${item.tagline ? ` • ${esc(item.tagline)}` : ''}
            </div>
          </div>
        </div>

        <div class="tie-actions" style="margin-top:8px;">
          <button class="btn btn-primary btn-sm" data-hub-open="${esc(item.slug)}" style="flex:1;">
            ${Icons.liveCourt(15)} Vào xem giải
          </button>
          <button class="btn btn-secondary btn-sm" data-hub-copy="${esc(links.viewer)}">📋 Copy link</button>
          ${superAuth.isSuperAdmin ? `
            <button class="btn btn-secondary btn-sm" data-sa-lock="${esc(item.slug)}">${item.locked ? 'Mở khóa' : 'Khóa'}</button>
            <button class="btn btn-danger btn-sm" data-sa-del="${esc(item.slug)}">Xóa</button>
          ` : ''}
        </div>
      </article>
    `;
  }).join('');

  container.innerHTML = `
    <!-- Clean Sports Portal Header -->
    <section class="hub-hero card">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
        <div style="display:flex; align-items:center; gap:10px; min-width:0;">
          <img src="${DEFAULT_LOGO}" alt="Logo" style="width:46px; height:46px; border-radius:12px; object-fit:cover; border:2px solid var(--accent-tiger); flex-shrink:0;" />
          <div style="min-width:0;">
            <h2 style="margin:0; font-size:16.5px; font-weight:950; color:var(--accent-tiger);">${esc(PLATFORM_CONFIG.brandName)}</h2>
            <div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">${esc(PLATFORM_CONFIG.tagline)}</div>
          </div>
        </div>
        <span class="badge ${sync.liveConnected ? 'badge-emerald' : 'badge-muted'}" style="flex-shrink:0;">
          ${sync.mode === 'firebase' ? '☁️ CLOUD LIVE' : sync.mode === 'server' ? '● LAN LIVE' : 'Offline'}
        </span>
      </div>

      ${!sync.liveConnected && sync.lastError ? `
        <div class="validation-box error" style="margin-top:9px; font-size:11.5px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <span>⚠️ ${esc(sync.lastError)}</span>
          ${superAuth.isSuperAdmin ? `<button class="btn btn-secondary btn-sm" id="btnHubFixCloudErr" style="padding:3px 9px; font-size:11px;">🔧 Kiểm tra Cloud</button>` : ''}
        </div>
      ` : ''}

      ${superAuth.isSuperAdmin ? `
        <div style="margin-top:10px; padding-top:10px; border-top:1px solid var(--border-subtle); display:flex; flex-direction:column; gap:7px;">
          <div class="form-row">
            <button class="btn btn-primary btn-sm" id="btnHubCreateTour">${Icons.paddle(15)} + Tạo Giải Mới</button>
            <button class="btn btn-secondary btn-sm" id="btnHubCloudConfig">${Icons.admin(15)} Cloud / Auth</button>
          </div>
          <div style="display:flex; align-items:center; justify-content:space-between; font-size:11px; color:var(--accent-emerald); font-weight:700;">
            <span>Đang đăng nhập quyền Admin hệ thống${fbUser ? ` (${esc(fbUser.email)})` : ''}</span>
            <button class="btn btn-danger btn-sm" id="btnHubSuperAdmin" style="padding:3px 8px; font-size:10.5px;">Đăng xuất</button>
          </div>
        </div>
      ` : ''}
    </section>

    <!-- Active Tournaments Directory -->
    <div class="section-header" style="margin-top:2px;">
      <h3 class="section-title">${Icons.trophy(18)} Các Giải Đấu (${sorted.length})</h3>
    </div>

    <div class="responsive-cards-grid hub-tours-grid">
      ${cardsHtml || `<div class="card" style="text-align:center; color:var(--text-secondary);">Chưa có giải đấu nào.</div>`}
    </div>
  `;

  document.getElementById('btnHubCreateTour')?.addEventListener('click', onOpenCreateWizard);
  document.getElementById('btnHubSuperAdmin')?.addEventListener('click', () => {
    if (superAuth.isSuperAdmin) onSuperLogout();
    else onOpenSuperLogin();
  });
  document.getElementById('btnHubCloudConfig')?.addEventListener('click', onOpenCloudConfig);
  document.getElementById('btnHubFixCloudErr')?.addEventListener('click', onOpenCloudConfig);

  container.querySelectorAll('[data-hub-open]').forEach((b) => {
    b.addEventListener('click', () => onOpenTournament(b.dataset.hubOpen));
  });
  container.querySelectorAll('[data-hub-copy]').forEach((b) => {
    b.addEventListener('click', () => onCopyText(b.dataset.hubCopy, 'Đã sao chép link giải đấu!'));
  });
  container.querySelectorAll('[data-sa-plan]').forEach((b) => {
    b.addEventListener('click', () => {
      const curr = b.dataset.currPlan || 'pro';
      const nextPlan = curr === 'free' ? 'pro' : curr === 'pro' ? 'vip' : 'free';
      onSuperAction(b.dataset.saPlan, 'set_plan', { plan: nextPlan });
    });
  });
  container.querySelectorAll('[data-sa-lock]').forEach((b) => {
    b.addEventListener('click', () => onSuperAction(b.dataset.saLock, 'toggle_lock'));
  });
  container.querySelectorAll('[data-sa-del]').forEach((b) => {
    b.addEventListener('click', () => onSuperAction(b.dataset.saDel, 'delete'));
  });
}

/**
 * Create New Commercial White-Label Tournament Wizard Modal
 */
export function openCreateTournamentModal({ openModal, closeModal, showToast, onCreate }) {
  let draftName = '';
  let draftSlug = '';
  let slugEditedManually = false;
  let draftLogo = DEFAULT_LOGO;
  let draftTheme = 'us-open';
  let draftCourt = 'pro-blue';
  let draftSponsor = '';
  let draftAdminPin = '8888';
  let draftRefPin = '1111';
  let draftSeedMode = 'empty'; // 'empty' | 'sample'
  let draftSelectedCats = ['MD', 'WD', 'XD', 'MS', 'WS'];
  let draftTargetScore = 11;
  let draftScoringType = 'sideout';
  let draftBestOf = 1;

  const draw = () => {
    const catChipsHtml = PICKLEBALL_CATEGORIES.map((c) => {
      const checked = draftSelectedCats.includes(c.id);
      return `
        <button type="button" class="swatch-btn ${checked ? 'active' : ''}" data-toggle-cat="${c.id}">
          <span style="font-weight:900; color:${checked ? 'var(--accent-gold)' : 'var(--text-muted)'};">${checked ? '✓' : '+'}</span>
          <span>${esc(c.shortLabel)}</span>
        </button>
      `;
    }).join('');
    const themeSwatches = Object.values(THEME_PRESETS).map((t) => `
      <button type="button" class="swatch-btn ${draftTheme === t.id ? 'active' : ''}" data-pick-theme="${t.id}">
        <span class="swatch-dot" style="background:${t.accent}; border-color:${t.gold};"></span>
        <span>${esc(t.name)}</span>
      </button>
    `).join('');

    const courtSwatches = Object.values(COURT_PRESETS).map((c) => `
      <button type="button" class="swatch-btn ${draftCourt === c.id ? 'active' : ''}" data-pick-court="${c.id}">
        <span class="swatch-dot" style="background:${c.courtMid}; border-color:${c.kitchenTop};"></span>
        <span>${esc(c.name)}</span>
      </button>
    `).join('');

    openModal(`
      <div class="modal-header">
        <h3>${Icons.paddle(18)} Tạo Giải Đấu Thương Hiệu Riêng</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>

      <div style="display:flex; align-items:center; gap:12px; padding:10px; border-radius:12px; background:var(--modal-card); border:1px solid var(--border-subtle);">
        <img src="${esc(draftLogo)}" alt="Logo preview" style="width:58px; height:58px; border-radius:14px; object-fit:cover; border:2px solid var(--accent-tiger); flex-shrink:0;" />
        <div style="flex:1; min-width:0;">
          <div style="font-size:12.5px; font-weight:800; margin-bottom:6px;">Logo Giải Đấu / CLB</div>
          <label class="btn btn-secondary btn-sm" style="display:inline-flex; cursor:pointer;">
            📷 Tải ảnh Logo
            <input type="file" id="newTourLogoFile" accept="image/*" style="display:none;" />
          </label>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Tên giải đấu *</label>
        <input id="newTourName" class="form-input" value="${esc(draftName)}" placeholder="VD: Cúp Pickleball Doanh Nhân 2026" />
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Mã link giải (?giai=...)</label>
          <input id="newTourSlug" class="form-input" value="${esc(draftSlug)}" placeholder="cup-doanh-nhan-2026" />
        </div>
        <div class="form-group">
          <label class="form-label">Nhà tài trợ / Khẩu hiệu sân</label>
          <input id="newTourSponsor" class="form-input" value="${esc(draftSponsor)}" placeholder="VD: TÀI TRỢ BỞI ABC" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Chọn Bộ Giao Diện (Theme)</label>
        <div class="swatch-grid">${themeSwatches}</div>
      </div>

      <div class="form-group">
        <label class="form-label">Chọn Màu Sân 2.5D</label>
        <div class="swatch-grid">${courtSwatches}</div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">PIN Trọng tài</label>
          <input id="newTourRefPin" class="form-input" value="${esc(draftRefPin)}" />
        </div>
        <div class="form-group">
          <label class="form-label">PIN Admin BTC</label>
          <input id="newTourAdminPin" class="form-input" value="${esc(draftAdminPin)}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Chọn các Nội dung Pickleball tổ chức trong giải</label>
        <div class="swatch-grid">${catChipsHtml}</div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Điểm chạm & Thể thức</label>
          <select id="newTourTarget" class="form-select">
            <option value="11" ${draftTargetScore === 11 ? 'selected' : ''}>11 điểm (Đổi sân 6đ)</option>
            <option value="15" ${draftTargetScore === 15 ? 'selected' : ''}>15 điểm (Đổi sân 8đ)</option>
            <option value="21" ${draftTargetScore === 21 ? 'selected' : ''}>21 điểm (Đổi sân 11đ)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Cách tính điểm & Số ván</label>
          <select id="newTourScoring" class="form-select">
            <option value="sideout_1" ${draftScoringType === 'sideout' && draftBestOf === 1 ? 'selected' : ''}>Side-Out • 1 ván</option>
            <option value="sideout_3" ${draftScoringType === 'sideout' && draftBestOf === 3 ? 'selected' : ''}>Side-Out • Bo3 (3 thắng 2)</option>
            <option value="rally_1" ${draftScoringType === 'rally' && draftBestOf === 1 ? 'selected' : ''}>Rally (Ăn điểm TT) • 1 ván</option>
            <option value="rally_3" ${draftScoringType === 'rally' && draftBestOf === 3 ? 'selected' : ''}>Rally • Bo3 (3 thắng 2)</option>
          </select>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Dữ liệu khởi tạo</label>
        <select id="newTourSeed" class="form-select">
          <option value="empty" ${draftSeedMode === 'empty' ? 'selected' : ''}>Giải mới theo các nội dung đã chọn</option>
          <option value="sample" ${draftSeedMode === 'sample' ? 'selected' : ''}>Nạp sẵn 8 đội mẫu Đồng đội (Test nhanh Serie A/B)</option>
        </select>
      </div>

      <button class="btn btn-emerald" id="btnConfirmCreateTour">🚀 Khởi tạo giải đấu ngay</button>
    `);

    const syncInputs = () => {
      draftName = document.getElementById('newTourName').value.trim();
      draftSlug = document.getElementById('newTourSlug').value.trim();
      draftSponsor = document.getElementById('newTourSponsor').value.trim();
      draftRefPin = document.getElementById('newTourRefPin').value.trim() || '1111';
      draftAdminPin = document.getElementById('newTourAdminPin').value.trim() || '8888';
      draftSeedMode = document.getElementById('newTourSeed').value;
      draftTargetScore = Number(document.getElementById('newTourTarget').value) || 11;
      const scVal = (document.getElementById('newTourScoring').value || 'sideout_1').split('_');
      draftScoringType = scVal[0] || 'sideout';
      draftBestOf = Number(scVal[1]) || 1;
    };

    document.querySelectorAll('[data-toggle-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncInputs();
        const code = btn.dataset.toggleCat;
        if (draftSelectedCats.includes(code)) {
          if (draftSelectedCats.length > 1) {
            draftSelectedCats = draftSelectedCats.filter((x) => x !== code);
          } else {
            showToast('Cần chọn ít nhất 1 nội dung thi đấu!');
            return;
          }
        } else {
          draftSelectedCats.push(code);
        }
        draw();
      });
    });

    document.getElementById('newTourName')?.addEventListener('input', (e) => {
      draftName = e.target.value;
      if (!slugEditedManually) {
        draftSlug = slugifyVietnamese(draftName);
        const slugInput = document.getElementById('newTourSlug');
        if (slugInput) slugInput.value = draftSlug;
      }
    });

    document.getElementById('newTourSlug')?.addEventListener('input', (e) => {
      slugEditedManually = true;
      draftSlug = slugifyVietnamese(e.target.value);
    });

    document.getElementById('newTourLogoFile')?.addEventListener('change', async (e) => {
      syncInputs();
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        draftLogo = await compressImageFile(file, 240, 0.85);
        draw();
        showToast('Đã tải & nén gọn Logo giải!');
      } catch (err) {
        showToast(err.message || 'Lỗi tải ảnh');
      }
    });

    document.querySelectorAll('[data-pick-theme]').forEach((b) => {
      b.addEventListener('click', () => {
        syncInputs();
        draftTheme = b.dataset.pickTheme;
        draw();
      });
    });

    document.querySelectorAll('[data-pick-court]').forEach((b) => {
      b.addEventListener('click', () => {
        syncInputs();
        draftCourt = b.dataset.pickCourt;
        draw();
      });
    });

    document.getElementById('btnConfirmCreateTour')?.addEventListener('click', async () => {
      syncInputs();
      if (!draftName) {
        showToast('Vui lòng nhập tên giải đấu!');
        return;
      }
      const slug = slugifyVietnamese(draftSlug || draftName);
      const fbUser = loadFirebaseAuth();
      const branding = {
        logoUrl: draftLogo,
        tagline: 'Chuẩn Luật QĐ 494/QĐ-TDTTVN',
        themeId: draftTheme,
        courtPresetId: draftCourt,
        sponsorText: draftSponsor || draftName,
        plan: 'pro',
      };

      let newState;
      const builtCats = draftSelectedCats.map((code) =>
        createCategory({
          id: `cat_${code.toLowerCase()}`,
          type: code,
          targetScore: code === 'TEAM' ? 15 : draftTargetScore,
          scoringType: code === 'TEAM' ? 'sideout' : draftScoringType,
          bestOf: code === 'TEAM' ? 4 : draftBestOf,
        })
      );

      if (draftSeedMode === 'sample') {
        newState = createSampleTournament(slug);
        newState.tournamentName = draftName;
        newState.branding = branding;
        newState.pins = { adminPin: draftAdminPin, refereePin: draftRefPin };
        newState.ownerUid = fbUser?.uid || '';
        newState.ownerEmail = fbUser?.email || '';
      } else {
        newState = createEmptyStore({
          slug,
          tournamentName: draftName,
          branding,
          categories: builtCats,
          adminPin: draftAdminPin,
          refereePin: draftRefPin,
          ownerUid: fbUser?.uid || '',
          ownerEmail: fbUser?.email || '',
        });
      }

      closeModal();
      await onCreate(slug, newState);
    });
  };

  draw();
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
 * Cloud Firebase & Firebase Auth Configuration Modal (for Super Admin)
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
