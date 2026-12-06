/**
 * Main Application Controller — Giải Bính Dần Pickleball
 * 3-Role Architecture:
 *  1. Khán giả (viewer — mặc định): Chỉ xem trực tiếp sân 2.5D, lịch đấu, BXH & điều lệ (real-time SSE)
 *  2. Trọng tài (referee — PIN 1111): Điều hành chấm điểm trận đấu trên điện thoại & duyệt đội hình
 *  3. Admin BTC (admin — PIN 8888): Quản trị toàn bộ giải đấu, đội/VĐV, lịch vòng tròn, bốc thăm, cài đặt PIN
 */

import {
  MATCH_SLOTS,
  scorePoint,
  recordFault,
  switchCourtEnds,
  swapTeamPlayers,
  setStartingServer,
  callTimeout,
  declareForfeit,
  undoLastAction,
  resetMatchState,
  getScoreCallout,
  getCourtPositions,
  getMatchPointTeam,
  validateTeamLineup,
} from './rules.js';

import { summarizeTie, computeGroupStandings } from './standings.js';
import { renderCourt25D } from './court25d.js?v=20261206-v20';
import { renderBracketView, syncBracketProgression, getCourtAvailability } from './bracket.js?v=20261206-v20';
import { Icons } from './icons.js';
import { SoundFX } from './sound.js';
import {
  DEFAULT_LOGO,
  applyBrandingToDOM,
  createDefaultBranding,
} from './branding.js';
import {
  PLATFORM_CONFIG,
  FIREBASE_DB_URL,
} from './config.js?v=20261206-v20';
import {
  renderPlatformHub,
  openCreateTournamentModal,
  renderBrandingStudioCard,
  bindBrandingStudioEvents,
  renderCategoriesManagerCard,
  bindCategoriesManagerEvents,
  openCloudAndAuthModal,
  buildTournamentLinks,
} from './portal.js?v=20261206-v20';
import {
  downloadAthleteTemplateExcel,
  parseAthleteExcelFile,
  exportTournamentExcel,
} from './excel.js?v=20261206-v20';
import {
  DEFAULT_DEMO_SLUG,
  getSlugFromUrl,
  loadLocalTournament,
  normalizeStore,
  loadLocalPrefs,
  saveLocalPrefs,
  loadAuthSession,
  saveAuthSession,
  loadSuperAdminSession,
  saveSuperAdminSession,
  createSampleTournament,
  createEmptyStore,
  createTie,
  generateRoundRobinTies,
  uid,
  SyncClient,
  getConfiguredFirebaseUrl,
  saveCustomFirebaseUrl,
} from './store.js?v=20261206-v20';

// ==================== GLOBAL APP STATE ====================
let currentSlug = getSlugFromUrl(); // '' -> Platform SaaS Hub; '<slug>' -> Tenant Tournament
let viewMode = currentSlug ? 'tournament' : 'hub';
let directoryList = [];
let store = currentSlug
  ? normalizeStore(loadLocalTournament(currentSlug) || createSampleTournament(currentSlug), currentSlug)
  : createSampleTournament(DEFAULT_DEMO_SLUG);
let prefs = loadLocalPrefs();
let auth = loadAuthSession(currentSlug || DEFAULT_DEMO_SLUG); // { role: 'viewer' | 'referee' | 'admin', pin: '' }
let superAuth = loadSuperAdminSession();

const ROLE_TABS = {
  viewer: [
    { id: 'live', icon: () => Icons.liveCourt(21), label: 'Trực tiếp' },
    { id: 'schedule', icon: () => Icons.paddle(21), label: 'Lịch đấu' },
    { id: 'standings', icon: () => Icons.bracket(20), label: 'BXH & Sơ đồ' },
    { id: 'rules', icon: () => Icons.rules(20), label: 'Điều lệ' },
  ],
  referee: [
    { id: 'referee', icon: () => Icons.whistle(21), label: 'Bắt trận' },
    { id: 'schedule', icon: () => Icons.paddle(21), label: 'Lịch sân' },
    { id: 'standings', icon: () => Icons.bracket(20), label: 'BXH & Cây' },
    { id: 'rules', icon: () => Icons.rules(20), label: 'Điều lệ' },
  ],
  admin: [
    { id: 'admin', icon: () => Icons.admin(21), label: 'Quản trị' },
    { id: 'referee', icon: () => Icons.whistle(21), label: 'Trọng tài' },
    { id: 'schedule', icon: () => Icons.paddle(21), label: 'Lịch & Sân' },
    { id: 'standings', icon: () => Icons.bracket(20), label: 'BXH & Cây' },
    { id: 'teams', icon: () => Icons.teams(21), label: 'Đội & VĐV' },
  ],
};

let activeTab = ROLE_TABS[auth.role][0].id;
let standingsSubTab = 'table'; // 'table' | 'bracket'
let bracketSeriesFilter = 'all'; // 'all' | 'A' | 'B'
let activeCategoryId = ''; // Active Pickleball event/category filter
let scheduleFilter = 'all'; // 'all' | 'live' | 'group' | 'knockout'
let scheduleTeamFilter = '';
let scheduleSearchQuery = '';
const openAdminPanels = new Set();
let rafRenderId = 0;
let pendingRemoteRender = false;
let showEventLog = false;
let timerInterval = null;
let wakeLock = null;

// DOM refs
const mainEl = document.getElementById('mainContent');
const bottomNavEl = document.getElementById('bottomNav');
const modalRoot = document.getElementById('modalRoot');
const toastEl = document.getElementById('toast');
const btnOutdoor = document.getElementById('btnOutdoorToggle');
const btnSound = document.getElementById('btnSoundToggle');
const btnRoleAuth = document.getElementById('btnRoleAuth');
const headerTitleEl = document.getElementById('headerTitle');
const headerSubEl = document.getElementById('headerSub');
const headerLogoEl = document.querySelector('.brand-logo');
const liveSyncBadgeEl = document.getElementById('liveSyncBadge');

function isUserTypingInMain() {
  const el = document.activeElement;
  if (!el || !mainEl.contains(el)) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function scheduleRemoteRender() {
  if (rafRenderId) return;
  rafRenderId = requestAnimationFrame(() => {
    rafRenderId = 0;
    if (viewMode !== 'tournament') return;
    renderHeader();
    if (!modalRoot.classList.contains('hidden')) return;
    if (isUserTypingInMain()) {
      pendingRemoteRender = true;
      return;
    }
    pendingRemoteRender = false;
    render();
  });
}

mainEl?.addEventListener('focusout', () => {
  if (pendingRemoteRender && !isUserTypingInMain()) {
    pendingRemoteRender = false;
    scheduleRemoteRender();
  }
});

// Live Sync Client (Coalesced rAF rendering for 300+ viewers)
const sync = new SyncClient((remoteState, meta = {}) => {
  store = remoteState;
  if (viewMode === 'tournament') {
    if (!meta?.isDelta) {
      applyBrandingToDOM(store, Boolean(prefs.outdoorMode));
    }
    scheduleRemoteRender();
  }
});

// ==================== HELPERS ====================
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isAdmin() {
  return auth.role === 'admin';
}

function isRefereeOrAdmin() {
  return auth.role === 'referee' || auth.role === 'admin';
}

function getTournamentInfo() {
  if (!store.tournamentInfo || typeof store.tournamentInfo !== 'object') {
    store.tournamentInfo = {
      subtitle: '',
      dateText: '',
      location: '',
      organizer: '',
      contact: '',
      description: '',
      logoUrl: '',
      bannerUrl: '',
      gallery: [],
    };
  }
  if (!Array.isArray(store.tournamentInfo.gallery)) {
    store.tournamentInfo.gallery = [];
  }
  return store.tournamentInfo;
}

function getTournamentLogo() {
  const brandLogo = store.branding?.logoUrl;
  const custom = brandLogo || getTournamentInfo().logoUrl;
  return custom && String(custom).trim() ? custom : DEFAULT_LOGO;
}

function getCourtsList() {
  const base = Array.isArray(store.courts) && store.courts.length
    ? [...store.courts]
    : ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'];
  // Also include any extra court name already assigned on a tie
  (store.ties || []).forEach((t) => {
    if (t.courtName && !base.includes(t.courtName)) {
      base.push(t.courtName);
    }
  });
  return base;
}

function getRefereesList() {
  if (!Array.isArray(store.referees)) store.referees = [];
  return store.referees;
}

function getCategoriesList() {
  if (Array.isArray(store.categories) && store.categories.length) return store.categories;
  return [{ id: 'cat_team', type: 'TEAM', name: 'Đồng đội (4 Đôi + Đơn QĐ)', shortLabel: 'Đồng đội', mode: 'team', targetScore: 15, switchAtScore: 8, scoringType: 'sideout', bestOf: 4 }];
}

function getActiveCategory() {
  const cats = getCategoriesList();
  let found = cats.find((c) => c.id === activeCategoryId);
  if (!found) {
    found = cats[0];
    activeCategoryId = found.id;
  }
  return found;
}

function getCategoryOfTie(tie) {
  const cats = getCategoriesList();
  return cats.find((c) => c.id === tie?.categoryId) || cats[0];
}

function renderCategorySwitcherHtml() {
  const cats = getCategoriesList();
  if (cats.length <= 1) return '';
  const active = getActiveCategory();
  return `
    <div class="live-courts-strip" style="padding-bottom:2px; gap:6px;">
      ${cats.map((c) => `
        <button class="pill-tab ${c.id === active.id ? 'active' : ''}" data-switch-cat="${esc(c.id)}" style="flex:0 0 auto; white-space:nowrap;">
          ${esc(c.name)}
        </button>
      `).join('')}
    </div>
  `;
}

function bindCategorySwitcher(container) {
  container.querySelectorAll('[data-switch-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategoryId = btn.dataset.switchCat;
      render();
    });
  });
}

function compressImageFile(file, { maxW = 960, maxH = 720, quality = 0.78 } = {}) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc file ảnh'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Định dạng ảnh không hợp lệ'));
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        const ratio = Math.min(1, maxW / w, maxH / h);
        w = Math.max(1, Math.round(w * ratio));
        h = Math.max(1, Math.round(h * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        try {
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function openImageLightboxModal(url, caption = '') {
  openModal(`
    <div class="modal-header">
      <h3>🖼️ ${esc(caption || 'Hình ảnh giải đấu')}</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <div class="lightbox-frame">
      <img src="${esc(url)}" alt="${esc(caption || 'Ảnh giải đấu')}" class="lightbox-img" />
    </div>
    ${caption ? `<div style="font-size:12.5px; color:var(--text-secondary); text-align:center; font-weight:700;">${esc(caption)}</div>` : ''}
    <button class="btn btn-secondary btn-sm" data-close-modal>Đóng ảnh</button>
  `, 'modal-wide-landscape');
}

function renderTournamentShowcaseHtml(compact = false) {
  const info = getTournamentInfo();
  const hasBanner = Boolean(info.bannerUrl && info.bannerUrl.trim());
  const hasGallery = Array.isArray(info.gallery) && info.gallery.length > 0;
  const hasMeta = Boolean(info.dateText || info.location || info.organizer || info.contact || info.description);
  if (!hasBanner && !hasGallery && !hasMeta) return '';

  const metaItems = [
    info.dateText ? `<div class="tour-meta-pill">📅 <span>${esc(info.dateText)}</span></div>` : '',
    info.location ? `<div class="tour-meta-pill">📍 <span>${esc(info.location)}</span></div>` : '',
    info.organizer ? `<div class="tour-meta-pill">🏆 <span>${esc(info.organizer)}</span></div>` : '',
    info.contact ? `<div class="tour-meta-pill">📞 <span>${esc(info.contact)}</span></div>` : '',
  ].filter(Boolean).join('');

  const galleryHtml = hasGallery ? `
    <div class="tour-gallery-grid ${compact ? 'compact' : ''}">
      ${info.gallery.map((img, idx) => `
        <button type="button" class="tour-gallery-item" data-lightbox-url="${esc(img.url)}" data-lightbox-cap="${esc(img.caption || `Ảnh giải #${idx + 1}`)}">
          <img src="${esc(img.url)}" alt="${esc(img.caption || 'Ảnh giải đấu')}" loading="lazy" />
          ${img.caption ? `<span class="tour-gallery-cap">${esc(img.caption)}</span>` : ''}
        </button>
      `).join('')}
    </div>
  ` : '';

  return `
    <section class="card tour-showcase-card">
      ${hasBanner ? `
        <button type="button" class="tour-banner-btn" data-lightbox-url="${esc(info.bannerUrl)}" data-lightbox-cap="${esc(store.tournamentName)}">
          <img src="${esc(info.bannerUrl)}" alt="Banner ${esc(store.tournamentName)}" class="tour-banner-img" />
        </button>
      ` : ''}
      <div class="tour-showcase-head">
        <img src="${esc(getTournamentLogo())}" alt="Logo" class="tour-showcase-logo" />
        <div style="min-width:0; flex:1;">
          <div class="tour-showcase-title">${esc(store.tournamentName)}</div>
          ${info.subtitle ? `<div class="tour-showcase-sub">${esc(info.subtitle)}</div>` : ''}
        </div>
      </div>
      ${metaItems ? `<div class="tour-meta-grid">${metaItems}</div>` : ''}
      ${info.description ? `<div class="tour-desc-box">${esc(info.description)}</div>` : ''}
      ${galleryHtml}
    </section>
  `;
}

function bindLightboxTriggers(container) {
  container.querySelectorAll('[data-lightbox-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openImageLightboxModal(btn.dataset.lightboxUrl, btn.dataset.lightboxCap || '');
    });
  });
}

function getTeam(id) {
  return store.teams.find((t) => t.id === id) || { id, name: 'Đội ?', shortName: 'Đội ?', color: '#94a3b8', players: [] };
}

function getActiveTie() {
  if (!store.ties.length) return null;
  let tie = store.ties.find((t) => t.id === prefs.activeTieId);
  if (!tie) {
    // Prefer a live tie first
    tie = store.ties.find((t) => t.matches.some((m) => m.status === 'live')) || store.ties[0];
    prefs.activeTieId = tie.id;
    saveLocalPrefs(prefs);
  }
  return tie;
}

function getLiveMatchesList() {
  const list = [];
  store.ties.forEach((tie) => {
    const sum = summarizeTie(tie);
    tie.matches.forEach((m, idx) => {
      if (idx === 4 && !sum.needsDecider) return;
      if (m.status === 'live') {
        list.push({ tie, matchIdx: idx, match: m, tieSum: sum });
      }
    });
  });
  return list;
}

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2500);
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (_) {}
}

function closeModal() {
  clearInterval(timerInterval);
  timerInterval = null;
  modalRoot.classList.add('hidden');
  modalRoot.innerHTML = '';
}

function openModal(html, extraClass = '') {
  modalRoot.innerHTML = `<div class="modal-sheet ${extraClass}">${html}</div>`;
  modalRoot.classList.remove('hidden');
  modalRoot.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', closeModal);
  });
}

/**
 * Unified App-Styled Confirmation Popup (replaces native browser confirm())
 */
function openConfirmModal({
  title = 'Xác nhận thao tác',
  message = '',
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  danger = false,
  onConfirm,
}) {
  openModal(`
    <div class="modal-header">
      <h3>${danger ? Icons.flag(18) : Icons.admin(18)} ${esc(title)}</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <p style="margin:0; font-size:13px; color:var(--text-secondary); line-height:1.5;">${esc(message)}</p>
    <div class="form-row">
      <button class="btn btn-secondary" data-close-modal>${esc(cancelLabel)}</button>
      <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="btnConfirmModalOk">${esc(confirmLabel)}</button>
    </div>
  `);
  document.getElementById('btnConfirmModalOk')?.addEventListener('click', async () => {
    closeModal();
    if (onConfirm) await onConfirm();
  });
}

/**
 * PIN-Protected Confirmation Popup (matching Obsidian + Tiger Amber UI)
 * Prevents accidental resets of match scores or tournament data.
 */
function openPinProtectedConfirmModal({
  title = 'Xác nhận bằng mã PIN',
  message = '',
  confirmLabel = 'Xác nhận đặt lại',
  cancelLabel = 'Hủy bỏ',
  allowRefereePin = false,
  requireSuperAdmin = false,
  onConfirm,
}) {
  const hintText = requireSuperAdmin
    ? 'Nhập mã PIN Admin hệ thống để xác nhận xóa vĩnh viễn.'
    : allowRefereePin
    ? (auth.role === 'referee' && auth.referee?.pin
        ? `Nhập mã PIN của ${auth.referee.name} (hoặc PIN Admin BTC) để xác nhận tránh bấm nhầm.`
        : 'Nhập mã PIN Trọng tài hoặc PIN Admin BTC để xác nhận tránh bấm nhầm.')
    : 'Nhập mã PIN Admin BTC để xác nhận thao tác đặt lại dữ liệu này.';

  openModal(`
    <div class="modal-header">
      <h3>${Icons.key(18)} ${esc(title)}</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <div class="pin-protect-warning">
      <span class="badge badge-danger" style="align-self:flex-start;">🔐 Bảo vệ chống bấm nhầm</span>
      <p style="margin:0; font-size:12.5px; color:var(--text-primary); line-height:1.45;">${esc(message)}</p>
    </div>
    <div class="form-group">
      <label class="form-label">${esc(hintText)}</label>
      <input id="inputProtectedResetPin" type="password" inputmode="numeric" maxlength="10" class="form-input pin-input" placeholder="••••" autofocus />
    </div>
    <div id="protectedResetPinErr"></div>
    <div class="form-row">
      <button class="btn btn-secondary" data-close-modal>${esc(cancelLabel)}</button>
      <button class="btn btn-danger" id="btnProtectedResetOk">${esc(confirmLabel)}</button>
    </div>
  `);

  const inp = document.getElementById('inputProtectedResetPin');
  const errSlot = document.getElementById('protectedResetPinErr');
  setTimeout(() => inp?.focus(), 60);

  const shakeError = (errMsg) => {
    if (errSlot) errSlot.innerHTML = `<div class="validation-box error">${esc(errMsg)}</div>`;
    SoundFX.fault();
    const sheet = modalRoot.querySelector('.modal-sheet');
    if (sheet) {
      sheet.classList.remove('shake-error');
      void sheet.offsetWidth;
      sheet.classList.add('shake-error');
    }
    if (inp) {
      inp.classList.remove('input-error');
      void inp.offsetWidth;
      inp.classList.add('input-error');
      inp.select();
      inp.focus();
    }
  };

  inp?.addEventListener('input', () => inp.classList.remove('input-error'));

  const submit = async () => {
    const pin = (inp?.value || '').trim();
    if (!pin) {
      shakeError('Vui lòng nhập mã PIN xác nhận!');
      return;
    }

    let ok = false;
    const slug = currentSlug || DEFAULT_DEMO_SLUG;
    if (requireSuperAdmin) {
      const r = await sync.verifyPin('superadmin', pin, store, slug);
      ok = Boolean(r.ok);
    } else {
      const adminCheck = await sync.verifyPin('admin', pin, store, slug);
      if (adminCheck.ok) {
        ok = true;
      } else if (allowRefereePin) {
        if (auth.role === 'referee' && auth.referee?.pin) {
          ok = pin === String(auth.referee.pin);
        } else {
          const refCheck = await sync.verifyPin('referee', pin, store, slug);
          ok = Boolean(refCheck.ok);
        }
      }
    }

    if (!ok) {
      shakeError('Sai mã PIN xác nhận! Thao tác đã bị hủy để tránh bấm nhầm.');
      return;
    }

    closeModal();
    if (onConfirm) await onConfirm();
  };

  document.getElementById('btnProtectedResetOk')?.addEventListener('click', submit);
  inp?.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
}

/**
 * Run automatic Group -> Serie A/B & Semi -> Final progression after match/tie finishes.
 */
async function checkAndRunAutoProgression() {
  const { createdTies } = syncBracketProgression(store);
  if (!createdTies.length) return;

  await commitFullState('');
  render();

  const namesHtml = createdTies.map((t) => {
    const tA = getTeam(t.teamAId);
    const tB = getTeam(t.teamBId);
    return `
      <div class="event-row" style="align-items:center;">
        <span><b>${esc(t.roundLabel)}</b>: ${esc(tA.shortName)} vs ${esc(tB.shortName)}</span>
        <span class="badge badge-emerald">${esc(t.courtName)}</span>
      </div>
    `;
  }).join('');

  openModal(`
    <div class="modal-header">
      <h3>${Icons.bracket(19)} Tự Động Chuyển Nhánh Serie A & B!</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <p style="margin:0; font-size:12.5px; color:var(--text-secondary);">
      Trận đấu vừa kết thúc đã hoàn tất vòng đấu! Hệ thống tự động chuyển đội và bố trí sân trống sẵn sàng thi đấu ngay:
    </p>
    <div style="display:flex; flex-direction:column; gap:5px;">
      ${namesHtml}
    </div>
    <div class="form-row">
      <button class="btn btn-secondary" data-close-modal>Đóng</button>
      <button class="btn btn-primary" id="btnGotoNewBracket">${Icons.bracket(15)} Xem Sơ đồ cây</button>
    </div>
  `);

  document.getElementById('btnGotoNewBracket')?.addEventListener('click', () => {
    closeModal();
    standingsSubTab = 'bracket';
    switchTab('standings');
  });
}

/**
 * Popup to confirm free court and immediately start a ready Serie A / Serie B match.
 */
function openStartBracketMatchModal(tie) {
  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  const { allCourts, freeCourts } = getCourtAvailability(store);
  let selectedCourt = freeCourts.includes(tie.courtName) ? tie.courtName : (freeCourts[0] || tie.courtName || allCourts[0]);

  const draw = () => {
    openModal(`
      <div class="modal-header">
        <h3>${Icons.whistle(19)} Vào Thi Đấu — ${esc(tie.roundLabel)}</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>
      <div class="card" style="text-align:center; padding:10px;">
        <div style="font-size:14px; font-weight:900;">
          <span style="color:${teamA.color}">${esc(teamA.shortName)}</span>
          <span style="color:var(--text-muted); margin:0 6px;">VS</span>
          <span style="color:${teamB.color}">${esc(teamB.shortName)}</span>
        </div>
        <div style="font-size:11.5px; color:var(--text-secondary); margin-top:3px;">
          Đủ 2 đội sau khi kết thúc vòng trước • Thể thức Loại trực tiếp (15đ, 14-14 max 18, 2-2 Đơn QĐ 21đ)
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Chọn sân thi đấu (${freeCourts.length} sân đang trống):</label>
        <div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:6px;">
          ${allCourts.map((c) => {
            const isFree = freeCourts.includes(c);
            const isSel = selectedCourt === c;
            return `
              <button class="coin-choice-btn ${isSel ? 'active' : ''}" data-pick-court="${esc(c)}" style="flex-direction:row; justify-content:space-between; padding:9px 10px;">
                <span>${esc(c)}</span>
                <span class="badge ${isFree ? 'badge-emerald' : 'badge-danger'}" style="font-size:9.5px;">${isFree ? 'Trống' : 'Đang đấu'}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
      <div class="form-row">
        <button class="btn btn-secondary" id="btnStartWithLineup">📝 Đăng ký đội hình trước</button>
        <button class="btn btn-emerald" id="btnStartNowOnCourt">${Icons.whistle(15)} Vào sân ngay</button>
      </div>
    `);

    modalRoot.querySelectorAll('[data-pick-court]').forEach((b) => {
      b.addEventListener('click', () => {
        selectedCourt = b.dataset.pickCourt;
        draw();
      });
    });

    const launchTie = async (openLineupAfter = false) => {
      tie.courtName = selectedCourt;
      prefs.activeTieId = tie.id;
      prefs.activeMatchIdx = 0;
      saveLocalPrefs(prefs);
      closeModal();
      await commitFullState(`Đã đưa trận vào ${selectedCourt}!`);
      switchTab('referee');
      if (openLineupAfter) openLineupModal(tie);
    };

    document.getElementById('btnStartNowOnCourt')?.addEventListener('click', () => launchTie(false));
    document.getElementById('btnStartWithLineup')?.addEventListener('click', () => launchTie(true));
  };

  draw();
}

modalRoot.addEventListener('click', (e) => {
  if (e.target === modalRoot) closeModal();
});

async function commitFullState(successToast = '') {
  const res = await sync.pushFullState(store, auth.pin);
  if (res && res.ok === false) {
    showToast(`⚠️ ${res.error || 'Không thể lưu lên máy chủ'}`);
    return false;
  }
  if (successToast) showToast(successToast);
  return true;
}

async function commitMatchChange(tie, matchIdx) {
  const res = await sync.pushMatchUpdate(tie.id, matchIdx, tie.matches[matchIdx], store, auth.pin);
  if (res && res.ok === false) {
    showToast(`⚠️ ${res.error || 'Lỗi đồng bộ điểm số'}`);
  }
}

async function commitLineupChange(tie) {
  const res = await sync.pushLineupUpdate(tie, store, auth.pin);
  if (res && res.ok === false) {
    showToast(`⚠️ ${res.error || 'Lỗi lưu đội hình'}`);
  }
}

// ==================== HEADER & ROLE NAVIGATION ====================
function applyPreferences() {
  if (viewMode === 'tournament') {
    applyBrandingToDOM(store, Boolean(prefs.outdoorMode));
  } else {
    applyBrandingToDOM(
      { tournamentName: PLATFORM_CONFIG.brandName, branding: createDefaultBranding() },
      Boolean(prefs.outdoorMode)
    );
  }
  btnOutdoor.classList.toggle('active', Boolean(prefs.outdoorMode));
  btnOutdoor.innerHTML = Icons.sun(17);
  SoundFX.enabled = prefs.soundEnabled !== false;
  btnSound.classList.toggle('active', SoundFX.enabled);
  btnSound.innerHTML = Icons.volume(SoundFX.enabled, 17);
}

function renderHeader() {
  if (viewMode === 'hub') {
    headerTitleEl.textContent = PLATFORM_CONFIG.brandName;
    headerSubEl.textContent = PLATFORM_CONFIG.tagline;
    if (headerLogoEl) headerLogoEl.src = DEFAULT_LOGO;
    liveSyncBadgeEl.classList.toggle('hidden', !sync.liveConnected);
    if (sync.liveConnected) {
      liveSyncBadgeEl.textContent = sync.mode === 'firebase' ? '● CLOUD' : '● SERVER';
    }
    btnRoleAuth.classList.remove('role-admin', 'role-referee');
    if (superAuth.isSuperAdmin) {
      btnRoleAuth.classList.add('role-admin');
      btnRoleAuth.innerHTML = `${Icons.admin(15)}<span class="lbl">Admin</span>`;
    } else {
      btnRoleAuth.innerHTML = `${Icons.key(15)}<span class="lbl">Admin</span>`;
    }
    btnSound.classList.add('hidden');
    return;
  }

  headerTitleEl.textContent = store.tournamentName || 'GIẢI PICKLEBALL';
  if (headerLogoEl) {
    const logoSrc = getTournamentLogo();
    if (headerLogoEl.getAttribute('src') !== logoSrc) {
      headerLogoEl.src = logoSrc;
    }
  }
  liveSyncBadgeEl.classList.toggle('hidden', !sync.liveConnected);
  if (sync.liveConnected) {
    const vCount = sync.mode === 'server' && sync.onlineViewers > 1 ? ` • ${sync.onlineViewers}` : '';
    liveSyncBadgeEl.textContent = `● LIVE${vCount}`;
  }

  btnRoleAuth.classList.remove('role-admin', 'role-referee');
  if (auth.role === 'admin') {
    headerSubEl.textContent = 'Quản trị BTC • Toàn quyền quản lý';
    btnRoleAuth.classList.add('role-admin');
    btnRoleAuth.innerHTML = `${Icons.admin(16)}<span class="lbl">Admin</span>`;
    btnSound.classList.remove('hidden');
  } else if (auth.role === 'referee') {
    const refObj = auth.referee;
    if (refObj && refObj.name) {
      headerSubEl.textContent = `${refObj.name}${refObj.court ? ` • ${refObj.court}` : ''}`;
      const shortLbl = refObj.court || 'Trọng tài';
      btnRoleAuth.innerHTML = `${Icons.whistle(16)}<span class="lbl">${esc(shortLbl)}</span>`;
    } else {
      headerSubEl.textContent = 'Trọng tài • Điều hành trận đấu';
      btnRoleAuth.innerHTML = `${Icons.whistle(16)}<span class="lbl">Trọng tài</span>`;
    }
    btnRoleAuth.classList.add('role-referee');
    btnSound.classList.remove('hidden');
  } else {
    const subInfo = store.branding?.tagline || getTournamentInfo().subtitle;
    headerSubEl.textContent = subInfo || 'Khán giả • Trực tiếp đa sân, Lịch & Sơ đồ';
    btnRoleAuth.innerHTML = `${Icons.key(15)}<span class="lbl">Đăng nhập</span>`;
    btnSound.classList.add('hidden');
  }
}

function renderBottomNav() {
  if (viewMode === 'hub') {
    bottomNavEl.classList.add('hidden');
    return;
  }
  bottomNavEl.classList.remove('hidden');
  const tabs = ROLE_TABS[auth.role] || ROLE_TABS.viewer;
  if (!tabs.some((t) => t.id === activeTab)) {
    activeTab = tabs[0].id;
  }
  bottomNavEl.classList.toggle('cols-5', tabs.length === 5);
  bottomNavEl.innerHTML = tabs.map((t) => `
    <button class="nav-item ${activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">
      <span class="nav-icon">${typeof t.icon === 'function' ? t.icon() : t.icon}</span>
      <span class="nav-label">${t.label}</span>
    </button>
  `).join('');

  bottomNavEl.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
}

function matchesCourtName(tieCourtName, targetCourt) {
  if (!targetCourt) return true;
  const a = String(tieCourtName || '').trim().toLowerCase();
  const b = String(targetCourt || '').trim().toLowerCase();
  if (!a || !b) return false;
  return (
    a === b ||
    a.startsWith(`${b} `) ||
    a.startsWith(`${b}(`) ||
    a.startsWith(`${b}-`) ||
    a.startsWith(`${b}:`)
  );
}

function getLockedRefereeCourt() {
  if (auth.role !== 'referee') return null;
  const c = String(auth.referee?.court || '').trim();
  if (!c || c === 'Tất cả sân') return null;
  return c;
}

function isTieAllowedForCurrentReferee(tie) {
  const locked = getLockedRefereeCourt();
  if (!locked) return true;
  return matchesCourtName(tie?.courtName, locked);
}

function pickTieForCourt(courtName) {
  if (!courtName) return null;
  const courtTies = store.ties.filter((t) => matchesCourtName(t.courtName, courtName));
  if (!courtTies.length) return null;
  const liveTie = courtTies.find((t) => t.matches.some((m) => m.status === 'live'));
  if (liveTie) return liveTie;
  const pendingTie = courtTies.find((t) => !summarizeTie(t).completed);
  return pendingTie || courtTies[0];
}

function setRole(newRole, pin = '', referee = null) {
  auth = { role: newRole, pin, referee: newRole === 'referee' ? (referee || null) : null };
  saveAuthSession(currentSlug || DEFAULT_DEMO_SLUG, auth);
  activeTab = ROLE_TABS[newRole][0].id;

  // Auto-select assigned court's active tie when an individual referee signs in
  if (newRole === 'referee' && referee?.court && referee.court !== 'Tất cả sân') {
    const matchedTie = pickTieForCourt(referee.court);
    if (matchedTie) {
      prefs.activeTieId = matchedTie.id;
      const liveIdx = matchedTie.matches.findIndex((m) => m.status === 'live');
      const readyIdx = matchedTie.matches.findIndex((m) => m.status !== 'finished');
      prefs.activeMatchIdx = liveIdx !== -1 ? liveIdx : (readyIdx !== -1 ? readyIdx : 0);
      saveLocalPrefs(prefs);
    }
  }

  if (sync.liveConnected) {
    sync.startSSE(pin, newRole);
  }
  renderHeader();
  renderBottomNav();
  render();
}

// ==================== ROLE LOGIN / LOGOUT MODAL ====================
function openAuthModal(defaultRole = 'referee') {
  if (auth.role !== 'viewer') {
    const refObj = auth.referee;
    const roleLabel = auth.role === 'admin'
      ? 'Admin BTC (Toàn quyền)'
      : refObj?.name
      ? `${refObj.name}${refObj.court ? ` • Phụ trách ${refObj.court}` : ''}`
      : 'Trọng tài sân (PIN chung)';
    openModal(`
      <div class="modal-header">
        <h3>${auth.role === 'admin' ? Icons.admin(18) : Icons.whistle(18)} Phiên Làm Việc Hiện Tại</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>
      <div class="card" style="text-align:center;">
        <div style="color:${auth.role === 'admin' ? 'var(--accent-tiger)' : 'var(--accent-cyan)'};">${auth.role === 'admin' ? Icons.admin(34) : Icons.whistle(34)}</div>
        <div style="font-weight:900; font-size:15.5px; margin-top:6px;">${esc(roleLabel)}</div>
        <div style="font-size:12px; color:var(--text-secondary); margin-top:3px;">
          ${sync.liveConnected ? 'Đang đồng bộ trực tiếp với máy chủ giải' : 'Chế độ lưu cục bộ trên thiết bị'}
        </div>
      </div>
      <div class="form-row">
        <button class="btn btn-secondary" id="btnSwitchOtherRole">${Icons.swap(15)} Đổi vai trò / Sân khác</button>
        <button class="btn btn-danger" id="btnLogoutViewer">${Icons.liveCourt(15)} Về Khán giả</button>
      </div>
    `);
    document.getElementById('btnLogoutViewer')?.addEventListener('click', () => {
      setRole('viewer', '', null);
      closeModal();
      showToast('Đã chuyển về chế độ Khán giả (chỉ xem)');
    });
    document.getElementById('btnSwitchOtherRole')?.addEventListener('click', () => {
      const nextDefault = auth.role === 'admin' ? 'referee' : 'admin';
      openPinLoginModal(nextDefault);
    });
    return;
  }
  openPinLoginModal(defaultRole);
}

function triggerPinModalShake(errMsg) {
  const sheet = modalRoot.querySelector('.modal-sheet');
  const errSlot = document.getElementById('pinErrorSlot');
  const pinInput = document.getElementById('inputRolePin');

  if (errSlot) {
    errSlot.innerHTML = `<div class="validation-box error">${esc(errMsg)}</div>`;
  }

  SoundFX.fault();

  if (sheet) {
    sheet.classList.remove('shake-error');
    // Force layout reflow so repeated wrong PIN attempts always re-trigger animation
    void sheet.offsetWidth;
    sheet.classList.add('shake-error');
    const clearShake = () => {
      sheet.classList.remove('shake-error');
      sheet.removeEventListener('animationend', clearShake);
    };
    sheet.addEventListener('animationend', clearShake);
  }

  if (pinInput) {
    pinInput.classList.remove('input-error');
    void pinInput.offsetWidth;
    pinInput.classList.add('input-error');
    pinInput.select();
    pinInput.focus();
  }
}

function openPinLoginModal(initialRole = 'referee', refHintId = '') {
  let selectedRole = initialRole;
  const hintedRef = refHintId ? getRefereesList().find((r) => r.id === refHintId) : null;

  const draw = () => {
    const activeRefs = getRefereesList().filter((r) => r.active !== false);
    const hintBanner = selectedRole === 'referee' && hintedRef ? `
      <div class="card" style="padding:8px 10px; border-color:rgba(34,211,238,0.45); display:flex; align-items:center; justify-content:space-between; gap:8px;">
        <div style="font-size:12px; font-weight:800;">
          👋 Xin chào <span style="color:var(--accent-cyan);">${esc(hintedRef.name)}</span>
        </div>
        ${hintedRef.court ? `<span class="badge badge-cyan">${esc(hintedRef.court)}</span>` : ''}
      </div>
    ` : '';

    openModal(`
      <div class="modal-header">
        <h3>${Icons.key(18)} Đăng Nhập Ban Tổ Chức / Trọng Tài</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>
      <p style="margin:0; font-size:12.5px; color:var(--text-secondary);">
        Khán giả không cần đăng nhập để xem trực tiếp, lịch đấu, bảng xếp hạng & sơ đồ cây. Chọn vai trò điều hành:
      </p>

      <div class="role-choice-grid">
        <button class="role-choice-card ${selectedRole === 'referee' ? 'selected' : ''}" id="pickRoleRef">
          <span style="color:var(--accent-cyan);">${Icons.whistle(28)}</span>
          <span style="font-weight:900; font-size:13.5px;">Trọng tài</span>
          <span style="font-size:11px; color:var(--text-secondary);">Chấm điểm sân 2.5D</span>
        </button>
        <button class="role-choice-card ${selectedRole === 'admin' ? 'selected' : ''}" id="pickRoleAdmin">
          <span style="color:var(--accent-tiger);">${Icons.admin(28)}</span>
          <span style="font-weight:900; font-size:13.5px;">Admin BTC</span>
          <span style="font-size:11px; color:var(--text-secondary);">Quản lý toàn giải</span>
        </button>
      </div>

      ${hintBanner}

      <div class="form-group">
        <label class="form-label">Nhập mã PIN ${selectedRole === 'admin' ? 'Admin BTC' : 'Trọng tài (PIN riêng hoặc PIN chung)'}</label>
        <input id="inputRolePin" type="password" inputmode="numeric" maxlength="8" class="form-input pin-input" placeholder="••••" autofocus />
      </div>

      <div id="pinErrorSlot"></div>

      <button class="btn btn-primary" id="btnSubmitPin">Đăng nhập ${selectedRole === 'admin' ? 'Admin' : 'Trọng tài'}</button>

      <div style="font-size:11px; color:var(--text-muted); text-align:center;">
        ${selectedRole === 'referee'
          ? `Hỗ trợ PIN Trọng tài chung (mặc định <b>1111</b>) hoặc PIN riêng của <b>${activeRefs.length}</b> trọng tài sân.`
          : `Mặc định Admin BTC: <b>8888</b> (có thể đổi trong mục Quản trị)`}
      </div>
    `);

    const pinInput = document.getElementById('inputRolePin');
    setTimeout(() => pinInput?.focus(), 60);

    document.getElementById('pickRoleRef')?.addEventListener('click', () => { selectedRole = 'referee'; draw(); });
    document.getElementById('pickRoleAdmin')?.addEventListener('click', () => { selectedRole = 'admin'; draw(); });
    pinInput?.addEventListener('input', () => {
      pinInput.classList.remove('input-error');
    });

    const doSubmit = async () => {
      const pin = pinInput.value.trim();
      if (!pin) {
        triggerPinModalShake('Vui lòng nhập mã PIN!');
        return;
      }
      const res = await sync.verifyPin(selectedRole, pin, store);
      if (res.ok) {
        setRole(selectedRole, pin, res.referee || null);
        closeModal();
        if (selectedRole === 'admin') {
          showToast('👑 Đăng nhập Admin BTC thành công!');
        } else if (res.referee?.name) {
          showToast(`⚖️ Xin chào ${res.referee.name}${res.referee.court ? ` (${res.referee.court})` : ''}!`);
        } else {
          showToast('⚖️ Đăng nhập Trọng tài thành công!');
        }
      } else {
        triggerPinModalShake(res.error || 'Sai mã PIN! Vui lòng thử lại.');
      }
    };

    document.getElementById('btnSubmitPin')?.addEventListener('click', doSubmit);
    pinInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSubmit(); });
  };

  draw();
}

// ==================== MATCH REPORT COPY (ZALO) ====================
function buildTieReportText(tie) {
  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  const sum = summarizeTie(tie);
  const lines = [
    `🏆 ${store.tournamentName}`,
    `📍 ${tie.roundLabel} | ${tie.courtName}`,
    `⚔️ ${teamA.name} (${sum.winsA}) - (${sum.winsB}) ${teamB.name}`,
  ];
  if (sum.forfeitBy) {
    const fTeam = sum.forfeitBy === 'A' ? teamA.shortName : teamB.shortName;
    lines.push(`🏳️ ${fTeam} bỏ cuộc (Xử thắng 4-0, các trận 15-0)`);
  } else {
    for (let i = 0; i < 4; i++) {
      const m = tie.matches[i];
      const slot = MATCH_SLOTS[i];
      const st = m.status === 'finished' ? `${m.scoreA}-${m.scoreB}` : m.status === 'live' ? `Đang đấu ${m.scoreA}-${m.scoreB}` : 'Chưa đấu';
      lines.push(`• ${slot.shortLabel}: ${m.playersA.join('/')} vs ${m.playersB.join('/')} → ${st}`);
    }
    if (sum.needsDecider) {
      const m5 = tie.matches[4];
      const st5 = m5.status === 'finished' ? `${m5.scoreA}-${m5.scoreB}` : `Đang đấu ${m5.scoreA}-${m5.scoreB}`;
      lines.push(`🔥 Đơn QĐ (21đ): ${st5}`);
    }
  }
  return lines.join('\n');
}

function copyText(text, successMsg = 'Đã sao chép!') {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(successMsg)).catch(() => fallbackCopy(text, successMsg));
  } else {
    fallbackCopy(text, successMsg);
  }
}

function fallbackCopy(text, successMsg) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  showToast(successMsg);
}

// ==================== SHARED SCOREBOARD + 2.5D COURT COMPONENT ====================
function renderScoreboardSection(tie, mIdx, readOnly = false) {
  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  const tieSum = summarizeTie(tie);
  const isTeamTie = !tie.formatType || tie.formatType === 'TEAM';
  const cat = getCategoryOfTie(tie);
  const match = tie.matches[mIdx] || tie.matches[0];
  const slotLabel = isTeamTie
    ? (MATCH_SLOTS[mIdx]?.label || 'Trận đấu')
    : `${cat.name}${tie.bestOf === 3 ? ` • Ván ${mIdx + 1}` : ''}`;
  const pos = getCourtPositions(match);
  const callout = getScoreCallout(match);
  const mpTeam = getMatchPointTeam(match);

  const leftKey = match.leftSideTeam;
  const rightKey = leftKey === 'A' ? 'B' : 'A';
  const leftTeam = leftKey === 'A' ? teamA : teamB;
  const rightTeam = rightKey === 'A' ? teamA : teamB;
  const leftScore = leftKey === 'A' ? match.scoreA : match.scoreB;
  const rightScore = rightKey === 'A' ? match.scoreA : match.scoreB;
  const leftTimeouts = match.timeoutsLeft[leftKey] ?? 2;
  const rightTimeouts = match.timeoutsLeft[rightKey] ?? 2;
  const isDoubles = match.mode === 'doubles';
  const isDoublesSideout = isDoubles && match.scoringType === 'sideout';

  const ruleText = match.mode === 'singles_decider'
    ? 'Đơn QĐ • 21đ Rally • Đổi cặp 4đ • Đổi sân 11đ'
    : `${match.targetScore}đ ${match.scoringType === 'rally' ? 'Rally' : 'Side-Out'}${match.winByTwo ? ` (cách biệt 2, max ${match.maxScore})` : ''} • Đổi sân ${match.switchAtScore}đ`;

  const renderTimeoutDots = (leftCount) =>
    [0, 1].map((i) => `<span class="to-dot ${i < leftCount ? '' : 'used'}"></span>`).join('');

  let rotationStripHtml = '';
  if (match.mode === 'singles_decider') {
    const totalPts = match.scoreA + match.scoreB;
    const ptsInCycle = totalPts % 4;
    const pA = match.singlesOrderA[pos.pairIdx] || { name: 'VĐV A', gender: 'M' };
    const pB = match.singlesOrderB[pos.pairIdx] || { name: 'VĐV B', gender: 'M' };
    const orderLen = Math.max(1, Math.min(match.singlesOrderA.length, match.singlesOrderB.length));
    const nextIdx = (pos.pairIdx + 1) % orderLen;
    const nA = match.singlesOrderA[nextIdx];
    const nB = match.singlesOrderB[nextIdx];
    const genderBadge = pA.gender === 'F' ? 'Nữ gặp Nữ' : 'Nam gặp Nam';
    const pips = [0, 1, 2, 3].map((i) => `<span class="rot-pip ${i < ptsInCycle ? 'filled' : ''}"></span>`).join('');

    rotationStripHtml = `
      <div class="rotation-strip">
        <div class="rotation-info">
          <span class="rotation-title">LƯỢT CẶP #${pos.pairIdx + 1} (${genderBadge}) • Tiếp: ${esc(nA?.name || '')} vs ${esc(nB?.name || '')}</span>
          <span class="rotation-pair">${esc(pA.name)} ⚔️ ${esc(pB.name)}</span>
        </div>
        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:3px;">
          <span style="font-size:10px; font-weight:800; color:var(--text-secondary);">${ptsInCycle}/4 điểm</span>
          <div class="rotation-pips">${pips}</div>
        </div>
      </div>
    `;
  }

  const liveBadge = match.status === 'live'
    ? `<span class="badge badge-danger"><i class="live-dot"></i>ĐANG ĐẤU</span>`
    : match.status === 'finished'
    ? `<span class="badge badge-emerald">KẾT THÚC</span>`
    : `<span class="badge badge-muted">CHỜ BẮT ĐẦU</span>`;

  const subCenterText = isTeamTie
    ? `Tỷ số Đội: ${tieSum.winsA} - ${tieSum.winsB}`
    : tie.bestOf === 3
    ? `Ván: ${tieSum.winsA} - ${tieSum.winsB}`
    : esc(tie.roundLabel || cat.shortLabel);

  return `
    <section class="scoreboard-card">
      <div class="scoreboard-meta">
        <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
          <span class="badge badge-amber">${esc(slotLabel)}</span>
          ${readOnly ? liveBadge : ''}
        </div>
        <span class="rule-chip">${ruleText}</span>
      </div>

      <div class="scoreboard-grid">
        <div class="team-score-col ${match.servingTeam === leftKey ? 'is-serving' : ''}">
          <span class="team-side-tag">Sân Trái</span>
          <span class="team-score-name" style="color:${leftTeam.color}">${esc(leftTeam.shortName)}</span>
          <div class="score-number">${leftScore}</div>
          <span class="team-serve-status ${match.servingTeam === leftKey ? 'serving' : 'receiving'}">
            ${match.servingTeam === leftKey ? `${Icons.pickleball(12)} ${isDoublesSideout ? `GIAO #${match.serverNumber}` : 'GIAO'}` : 'ĐỠ BÓNG'}
          </span>
          <div class="timeout-dots" title="Hội ý còn lại">
            <span>Hội ý:</span> ${renderTimeoutDots(leftTimeouts)}
          </div>
        </div>

        <div class="callout-center">
          <span class="callout-label">Tỷ số gọi</span>
          <div class="callout-value">${callout}</div>
          ${mpTeam ? `<span class="match-point-badge">MATCH POINT</span>` : `<span style="font-size:10.5px; font-weight:800; color:var(--text-secondary);">${subCenterText}</span>`}
        </div>

        <div class="team-score-col ${match.servingTeam === rightKey ? 'is-serving' : ''}">
          <span class="team-side-tag">Sân Phải</span>
          <span class="team-score-name" style="color:${rightTeam.color}">${esc(rightTeam.shortName)}</span>
          <div class="score-number">${rightScore}</div>
          <span class="team-serve-status ${match.servingTeam === rightKey ? 'serving' : 'receiving'}">
            ${match.servingTeam === rightKey ? `${Icons.pickleball(12)} ${isDoublesSideout ? `GIAO #${match.serverNumber}` : 'GIAO'}` : 'ĐỠ BÓNG'}
          </span>
          <div class="timeout-dots" title="Hội ý còn lại">
            <span>Hội ý:</span> ${renderTimeoutDots(rightTimeouts)}
          </div>
        </div>
      </div>

      ${rotationStripHtml}
    </section>
  `;
}

// ==================== VIEW: SPECTATOR MULTI-MATCH LIVE BOARD (READ-ONLY) ====================
function renderSpectatorLiveView() {
  const activeCat = getActiveCategory();
  const multiCat = getCategoriesList().length > 1;
  const scopedTies = multiCat
    ? store.ties.filter((t) => !t.categoryId || t.categoryId === activeCat.id)
    : store.ties;

  if (!store.ties.length) {
    mainEl.innerHTML = `
      <div class="card" style="text-align:center; padding:32px 16px;">
        <div style="font-size:40px;">🎾</div>
        <h3 style="margin:8px 0 6px;">Giải đấu sắp khởi tranh</h3>
        <p style="font-size:13px; color:var(--text-secondary); margin:0;">
          BTC đang cập nhật lịch thi đấu. Khán giả vui lòng quay lại sau ít phút!
        </p>
      </div>
      ${renderTournamentShowcaseHtml(true)}
    `;
    bindLightboxTriggers(mainEl);
    return;
  }

  // Collect ALL currently live matches across all courts (filtered by category if multi-cat)
  const liveItems = getLiveMatchesList().filter(
    (item) => !multiCat || !item.tie.categoryId || item.tie.categoryId === activeCat.id
  );
  const upcomingTies = scopedTies
    .filter((t) => !summarizeTie(t).completed && !t.matches.some((m) => m.status === 'live'))
    .slice(0, 6);
  const finishedTies = scopedTies
    .filter((t) => summarizeTie(t).completed)
    .slice(0, 6);

  const renderSpecLiveCard = (item) => {
    const { tie, matchIdx, match, tieSum } = item;
    const teamA = getTeam(tie.teamAId);
    const teamB = getTeam(tie.teamBId);
    const isTeamTie = !tie.formatType || tie.formatType === 'TEAM';
    const cat = getCategoryOfTie(tie);
    const slotLabel = isTeamTie
      ? (MATCH_SLOTS[matchIdx]?.shortLabel || `Trận ${matchIdx + 1}`)
      : (tie.bestOf === 3 ? `Ván ${matchIdx + 1}` : cat.shortLabel);
    const callout = getScoreCallout(match);
    const mpTeam = getMatchPointTeam(match);
    const isServeA = match.servingTeam === 'A';
    const isServeB = match.servingTeam === 'B';
    const serveTag = match.mode === 'doubles' && match.scoringType === 'sideout'
      ? `GIAO #${match.serverNumber}`
      : 'GIAO BÓNG';

    let subStripHtml = '';
    if (isTeamTie) {
      const visible = tieSum.needsDecider ? MATCH_SLOTS : MATCH_SLOTS.slice(0, 4);
      subStripHtml = `
        <div class="spec-sub-strip">
          ${visible.map((sl, i) => {
            const mm = tie.matches[i];
            const isCur = i === matchIdx;
            const sc = mm.status === 'live' || mm.status === 'finished' ? `${mm.scoreA}-${mm.scoreB}` : '—';
            return `<span class="spec-sub-pill ${isCur ? 'is-live' : ''} ${mm.status === 'finished' ? 'is-done' : ''}">${esc(i === 4 ? 'Đơn QĐ' : sl.shortLabel)}: <b>${sc}</b></span>`;
          }).join('')}
        </div>
      `;
    } else if (tie.bestOf === 3) {
      subStripHtml = `
        <div class="spec-sub-strip">
          ${[0, 1, 2].map((i) => {
            const mm = tie.matches[i];
            if (!mm) return '';
            const sc = mm.status === 'live' || mm.status === 'finished' ? `${mm.scoreA}-${mm.scoreB}` : '—';
            return `<span class="spec-sub-pill ${i === matchIdx ? 'is-live' : ''} ${mm.status === 'finished' ? 'is-done' : ''}">Ván ${i + 1}: <b>${sc}</b></span>`;
          }).join('')}
        </div>
      `;
    }

    return `
      <article class="spec-live-card">
        <div class="slc-head">
          <div class="slc-head-left">
            <span class="badge badge-danger"><i class="live-dot"></i>LIVE • ${esc(tie.courtName)}</span>
            <span class="slc-round">${esc(tie.roundLabel)}</span>
          </div>
          <span class="badge badge-amber">${esc(slotLabel)}</span>
        </div>

        <div class="slc-board">
          <div class="slc-side ${isServeA ? 'is-serving' : ''}">
            <div class="slc-team-name" style="color:${teamA.color}">
              <span class="team-dot" style="background:${teamA.color}"></span>
              <span>${esc(teamA.shortName)}</span>
            </div>
            <div class="slc-score">${match.scoreA}</div>
            <div class="slc-players">${esc((match.playersA || []).join(' / '))}</div>
            <div class="slc-serve-slot">
              ${isServeA ? `<span class="slc-serve-pill">${Icons.pickleball(11)} ${serveTag}</span>` : `<span class="slc-recv-pill">Đỡ bóng</span>`}
            </div>
          </div>

          <div class="slc-center">
            <div class="slc-callout-lbl">TỶ SỐ</div>
            <div class="slc-callout">${esc(callout)}</div>
            ${isTeamTie || tie.bestOf === 3 ? `<div class="slc-tie-score">${isTeamTie ? 'Đội' : 'Ván'}: <b>${tieSum.winsA} - ${tieSum.winsB}</b></div>` : ''}
            ${mpTeam ? `<span class="badge badge-amber" style="font-size:9px; padding:2px 6px;">⚡ MATCH POINT</span>` : ''}
          </div>

          <div class="slc-side ${isServeB ? 'is-serving' : ''}">
            <div class="slc-team-name" style="color:${teamB.color}">
              <span class="team-dot" style="background:${teamB.color}"></span>
              <span>${esc(teamB.shortName)}</span>
            </div>
            <div class="slc-score">${match.scoreB}</div>
            <div class="slc-players">${esc((match.playersB || []).join(' / '))}</div>
            <div class="slc-serve-slot">
              ${isServeB ? `<span class="slc-serve-pill">${Icons.pickleball(11)} ${serveTag}</span>` : `<span class="slc-recv-pill">Đỡ bóng</span>`}
            </div>
          </div>
        </div>

        ${subStripHtml}

        <div class="slc-foot">
          <span class="slc-last-event">${match.events?.[0] ? esc(match.events[0].text) : 'Đang thi đấu trực tiếp'}</span>
          <div class="slc-foot-btns">
            <button class="btn btn-secondary btn-sm slc-log-btn" data-spec-court-tie="${tie.id}" data-spec-court-idx="${matchIdx}">
              👁️ Sân 2.5D
            </button>
            <button class="btn btn-secondary btn-sm slc-log-btn" data-spec-log-tie="${tie.id}" data-spec-log-idx="${matchIdx}">
              ${Icons.log(13)} Nhật ký (${match.events?.length || 0})
            </button>
          </div>
        </div>
      </article>
    `;
  };

  const renderCompactTieMini = (tie, isFinished = false) => {
    const tA = getTeam(tie.teamAId);
    const tB = getTeam(tie.teamBId);
    const sum = summarizeTie(tie);
    const isTeamTie = !tie.formatType || tie.formatType === 'TEAM';
    const scoreStr = isTeamTie || tie.bestOf === 3
      ? `${sum.winsA} - ${sum.winsB}`
      : `${tie.matches?.[0]?.scoreA || 0} - ${tie.matches?.[0]?.scoreB || 0}`;
    return `
      <div class="spec-mini-tie" data-spec-open-tie="${tie.id}">
        <div class="smt-meta">
          <span>${esc(tie.roundLabel)} • <b>${esc(tie.courtName)}</b></span>
          <span class="badge ${isFinished ? 'badge-emerald' : 'badge-muted'}" style="font-size:9.5px;">${isFinished ? 'Hoàn tất' : 'Chờ đấu'}</span>
        </div>
        <div class="smt-row">
          <div class="smt-team">
            <span class="team-dot" style="background:${tA.color}"></span>
            <span>${esc(tA.shortName)}</span>
          </div>
          <div class="smt-score">${isFinished ? scoreStr : 'VS'}</div>
          <div class="smt-team right">
            <span>${esc(tB.shortName)}</span>
            <span class="team-dot" style="background:${tB.color}"></span>
          </div>
        </div>
      </div>
    `;
  };

  const doneCount = scopedTies.filter((t) => summarizeTie(t).completed).length;

  mainEl.innerHTML = `
    ${renderCategorySwitcherHtml()}

    <div class="spec-summary-bar">
      <div class="spec-summary-stats">
        <span>${liveItems.length ? `<i class="live-dot"></i><b>${liveItems.length}</b> sân đang đấu` : '🏟️ Tạm nghỉ giữa lượt'}</span>
        <span>•</span>
        <span>Hoàn tất: <b>${doneCount}/${scopedTies.length}</b> trận</span>
      </div>
      ${sync.liveConnected ? `<span class="badge badge-emerald">Tự cập nhật</span>` : ''}
    </div>

    ${liveItems.length ? `
      <div class="spec-live-grid">
        ${liveItems.map(renderSpecLiveCard).join('')}
      </div>
    ` : `
      <div class="card" style="text-align:center; padding:22px 14px;">
        <div style="font-size:26px;">🎾</div>
        <div style="font-weight:800; font-size:14px; margin-top:4px;">Hiện chưa có sân nào đang đánh trực tiếp</div>
        <div style="font-size:12px; color:var(--text-secondary); margin-top:3px;">
          Tỷ số trực tiếp sẽ tự động hiển thị ngay khi trọng tài bắt đầu trận đấu.
        </div>
      </div>
    `}

    ${upcomingTies.length ? `
      <section class="card">
        <div class="section-header" style="margin-bottom:8px;">
          <h3 class="section-title" style="font-size:13.5px;">⏳ Sắp Thi Đấu (${upcomingTies.length})</h3>
          <button class="btn btn-secondary btn-sm" id="btnSpecMoreUpcoming">Tất cả lịch →</button>
        </div>
        <div class="spec-mini-grid">
          ${upcomingTies.map((t) => renderCompactTieMini(t, false)).join('')}
        </div>
      </section>
    ` : ''}

    ${finishedTies.length ? `
      <section class="card">
        <div class="section-header" style="margin-bottom:8px;">
          <h3 class="section-title" style="font-size:13.5px;">✅ Kết Quả Gần Nhất (${finishedTies.length})</h3>
          <button class="btn btn-secondary btn-sm" id="btnSpecMoreResults">BXH & Sơ đồ →</button>
        </div>
        <div class="spec-mini-grid">
          ${finishedTies.map((t) => renderCompactTieMini(t, true)).join('')}
        </div>
      </section>
    ` : ''}

    ${renderTournamentShowcaseHtml(true)}
  `;

  bindCategorySwitcher(mainEl);
  bindLightboxTriggers(mainEl);

  document.getElementById('btnSpecMoreUpcoming')?.addEventListener('click', () => switchTab('schedule'));
  document.getElementById('btnSpecMoreResults')?.addEventListener('click', () => {
    standingsSubTab = 'bracket';
    switchTab('standings');
  });

  mainEl.querySelectorAll('[data-spec-court-tie]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = store.ties.find((x) => x.id === btn.dataset.specCourtTie);
      if (t) openQuickCourtWatchModal(t, Number(btn.dataset.specCourtIdx || 0));
    });
  });

  mainEl.querySelectorAll('[data-spec-log-tie]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = store.ties.find((x) => x.id === btn.dataset.specLogTie);
      if (t) openEventLogModal(t, Number(btn.dataset.specLogIdx || 0), true);
    });
  });

  mainEl.querySelectorAll('[data-spec-open-tie]').forEach((card) => {
    card.addEventListener('click', () => {
      const t = store.ties.find((x) => x.id === card.dataset.specOpenTie);
      if (t) openSpectatorTieDetailModal(t);
    });
  });
}

/**
 * Clean Read-Only Scoreboard Summary Popup for Spectators (scores + players + sub-matches, no 2.5D clutter)
 */
function openSpectatorTieDetailModal(tie) {
  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  const sum = summarizeTie(tie);
  const isTeam = !tie.formatType || tie.formatType === 'TEAM';
  const slotsCount = isTeam ? (sum.needsDecider ? 5 : 4) : (tie.matches?.length || 1);

  const rowsHtml = Array.from({ length: slotsCount }).map((_, idx) => {
    const m = tie.matches[idx];
    if (!m) return '';
    const lbl = isTeam ? (MATCH_SLOTS[idx]?.label || `Trận ${idx + 1}`) : `Ván ${idx + 1}`;
    const isLive = m.status === 'live';
    const isFin = m.status === 'finished';
    return `
      <div class="card" style="padding:9px 10px; ${isLive ? 'border-color:rgba(239,68,68,0.6);' : ''}">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">
          <span style="font-size:11.5px; font-weight:900; color:${isLive ? '#f87171' : 'var(--accent-gold)'};">${isLive ? '🔴 ' : ''}${esc(lbl)}</span>
          <span style="font-size:15px; font-weight:950; font-variant-numeric:tabular-nums;">${isLive || isFin ? `${m.scoreA} - ${m.scoreB}` : 'Chưa đấu'}</span>
        </div>
        <div style="display:flex; justify-content:space-between; gap:8px; font-size:11.5px; color:var(--text-secondary);">
          <span style="color:${teamA.color}; font-weight:700;">${esc((m.playersA || []).join(' / '))}</span>
          <span style="color:${teamB.color}; font-weight:700; text-align:right;">${esc((m.playersB || []).join(' / '))}</span>
        </div>
      </div>
    `;
  }).join('');

  openModal(`
    <div class="modal-header">
      <h3>${Icons.trophy(18)} ${esc(tie.roundLabel)} • ${esc(tie.courtName)}</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <div class="card" style="text-align:center; padding:10px;">
      <div style="display:flex; align-items:center; justify-content:center; gap:10px; font-size:16px; font-weight:950;">
        <span style="color:${teamA.color}">${esc(teamA.shortName)}</span>
        <span style="color:var(--accent-gold); font-size:20px;">${isTeam || tie.bestOf === 3 ? `${sum.winsA} - ${sum.winsB}` : `${tie.matches?.[0]?.scoreA || 0} - ${tie.matches?.[0]?.scoreB || 0}`}</span>
        <span style="color:${teamB.color}">${esc(teamB.shortName)}</span>
      </div>
    </div>
    <div style="display:flex; flex-direction:column; gap:7px; max-height:48dvh; overflow-y:auto;">
      ${rowsHtml}
    </div>
    <div class="form-row">
      <button class="btn btn-secondary btn-sm" id="btnSpecDetailCopy">📋 Copy tỷ số</button>
      <button class="btn btn-primary btn-sm" data-close-modal>Đóng</button>
    </div>
  `);

  document.getElementById('btnSpecDetailCopy')?.addEventListener('click', () => copyText(buildTieReportText(tie), 'Đã sao chép kết quả!'));
}

// ==================== VIEW: MOBILE REFEREE CONSOLE (REFEREE & ADMIN) ====================
function renderRefereeView() {
  if (!isRefereeOrAdmin()) {
    renderSpectatorLiveView();
    return;
  }

  const lockedCourt = getLockedRefereeCourt();
  const allowedTies = lockedCourt
    ? store.ties.filter((t) => matchesCourtName(t.courtName, lockedCourt))
    : store.ties;

  let tie = getActiveTie();
  if (lockedCourt && (!tie || !matchesCourtName(tie.courtName, lockedCourt))) {
    const picked = pickTieForCourt(lockedCourt);
    if (picked) {
      tie = picked;
      prefs.activeTieId = picked.id;
      const liveIdx = picked.matches.findIndex((m) => m.status === 'live');
      const readyIdx = picked.matches.findIndex((m) => m.status !== 'finished');
      prefs.activeMatchIdx = liveIdx !== -1 ? liveIdx : (readyIdx !== -1 ? readyIdx : 0);
      saveLocalPrefs(prefs);
    } else {
      tie = null;
    }
  }

  if (!tie) {
    mainEl.innerHTML = `
      <div class="card" style="text-align:center; padding:28px 16px;">
        <div style="font-size:38px;">${lockedCourt ? '🔒' : '⚖️'}</div>
        <h3 style="margin:8px 0 6px;">${lockedCourt ? `Chưa có trận nào trên ${esc(lockedCourt)}` : 'Chưa có trận đấu nào'}</h3>
        <p style="font-size:13px; color:var(--text-secondary); margin:0 0 14px;">
          ${lockedCourt
            ? `Tài khoản <b>${esc(auth.referee?.name || 'Trọng tài')}</b> được phân công cố định tại <b>${esc(lockedCourt)}</b>. Các sân khác đã được khóa để tránh bấm nhầm.`
            : 'Admin BTC cần tạo đội và lịch thi đấu trước khi trọng tài điều hành.'}
        </p>
        ${lockedCourt
          ? `<button class="btn btn-secondary" id="btnGoSchedFromLockedRef">📋 Xem lịch tất cả sân (chỉ xem)</button>`
          : (isAdmin() ? `<button class="btn btn-primary" id="btnGoAdminFromRef">Đến Quản trị BTC</button>` : '')}
      </div>
    `;
    document.getElementById('btnGoAdminFromRef')?.addEventListener('click', () => switchTab('admin'));
    document.getElementById('btnGoSchedFromLockedRef')?.addEventListener('click', () => switchTab('schedule'));
    return;
  }

  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  const tieSum = summarizeTie(tie);
  const isTeamTie = !tie.formatType || tie.formatType === 'TEAM';

  const maxSlots = isTeamTie ? (tieSum.needsDecider ? 5 : 4) : (tie.matches?.length || 1);
  if (prefs.activeMatchIdx >= maxSlots) prefs.activeMatchIdx = 0;
  const mIdx = prefs.activeMatchIdx;
  const match = tie.matches[mIdx] || tie.matches[0];
  const pos = getCourtPositions(match);

  const leftKey = match.leftSideTeam;
  const rightKey = leftKey === 'A' ? 'B' : 'A';
  const leftTeam = leftKey === 'A' ? teamA : teamB;
  const rightTeam = rightKey === 'A' ? teamA : teamB;

  const isDoubles = match.mode === 'doubles';
  const isSideoutMode = match.scoringType !== 'rally';
  const servingTeamObj = match.servingTeam === 'A' ? teamA : teamB;
  const isPreMatch = match.status === 'ready' && match.scoreA === 0 && match.scoreB === 0;

  const tieOptions = allowedTies.map((t) => {
    const tA = getTeam(t.teamAId);
    const tB = getTeam(t.teamBId);
    const s = summarizeTie(t);
    const cLabel = getCategoryOfTie(t)?.shortLabel || '';
    const scoreTxt = (!t.formatType || t.formatType === 'TEAM' || t.bestOf === 3)
      ? `${s.winsA}-${s.winsB}`
      : `${t.matches?.[0]?.scoreA || 0}-${t.matches?.[0]?.scoreB || 0}`;
    return `<option value="${t.id}" ${t.id === tie.id ? 'selected' : ''}>${esc(t.courtName)} • ${cLabel ? `[${esc(cLabel)}] ` : ''}${esc(tA.shortName)} ${scoreTxt} ${esc(tB.shortName)}</option>`;
  }).join('');

  let slotPillsHtml = '';
  let slotStripClass = 'match-slots-strip';
  if (isTeamTie) {
    const visibleSlots = tieSum.needsDecider ? MATCH_SLOTS : MATCH_SLOTS.slice(0, 4);
    if (tieSum.needsDecider) slotStripClass += ' has-decider';
    slotPillsHtml = visibleSlots.map((sl, idx) => {
      const m = tie.matches[idx];
      const isAct = idx === mIdx;
      const isFin = m.status === 'finished';
      const isDec = idx === 4;
      const scoreStr = isFin || m.status === 'live' ? `${m.scoreA}-${m.scoreB}` : '—';
      return `
        <button class="slot-pill ${isAct ? 'active' : ''} ${isFin ? 'finished' : ''} ${isDec ? 'decider-pill' : ''}" data-slot-idx="${idx}">
          <span>${isDec ? '🔥 Đơn QĐ' : esc(sl.shortLabel)}</span>
          <span class="slot-score">${scoreStr}</span>
        </button>
      `;
    }).join('');
  } else if (tie.bestOf === 3) {
    slotStripClass = 'match-slots-strip cols-3';
    slotPillsHtml = [0, 1, 2].map((idx) => {
      const m = tie.matches[idx];
      if (!m) return '';
      const isAct = idx === mIdx;
      const isFin = m.status === 'finished';
      const scoreStr = isFin || m.status === 'live' ? `${m.scoreA}-${m.scoreB}` : '—';
      return `
        <button class="slot-pill ${isAct ? 'active' : ''} ${isFin ? 'finished' : ''}" data-slot-idx="${idx}">
          <span>Ván ${idx + 1}</span>
          <span class="slot-score">${scoreStr}</span>
        </button>
      `;
    }).join('');
  }

  let alertsHtml = '';
  if (match.pendingCourtSwitch && match.status !== 'finished') {
    alertsHtml += `
      <div class="alert-banner alert-switch">
        <div>🔄 CHẠM ${match.switchAtScore} ĐIỂM — ĐỔI SÂN!</div>
        <button class="btn btn-primary btn-sm" id="btnConfirmSwitch">Đổi sân ngay</button>
      </div>
    `;
  }
  if (match.pendingRotationAlert && match.status !== 'finished') {
    const ra = match.pendingRotationAlert;
    alertsHtml += `
      <div class="alert-banner alert-rotation">
        <div>⚡ ĐỦ 4 ĐIỂM (${ra.totalPoints}đ) — ĐỔI CẶP: ${esc(ra.nameA)} vs ${esc(ra.nameB)} (${ra.genderLabel})</div>
        <button class="btn btn-secondary btn-sm" id="btnDismissRot">OK</button>
      </div>
    `;
  }
  if (match.status === 'finished') {
    const winTeam = match.winner === 'A' ? teamA : teamB;
    const nextUnfinished = tieSum.completed
      ? -1
      : tie.matches.findIndex((m, i) => i < maxSlots && m.status !== 'finished');
    const nextLbl = isTeamTie ? (MATCH_SLOTS[nextUnfinished]?.shortLabel || '') : `Ván ${nextUnfinished + 1}`;
    alertsHtml += `
      <div class="alert-banner alert-finished">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
          <span>🏆 KẾT THÚC: ${esc(winTeam.shortName)} thắng ${match.scoreA}-${match.scoreB}</span>
          ${isTeamTie || tie.bestOf === 3 ? `<span class="badge badge-emerald">${isTeamTie ? 'Đội' : 'Ván'}: ${tieSum.winsA}-${tieSum.winsB}</span>` : ''}
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:4px;">
          <button class="btn btn-secondary btn-sm" id="btnCopyMatchReport">📋 Copy Zalo</button>
          ${nextUnfinished !== -1 ? `<button class="btn btn-primary btn-sm" id="btnNextMatch" data-next="${nextUnfinished}">Sang ${esc(nextLbl)} →</button>` : ''}
        </div>
      </div>
    `;
  }

  const courtSvg = renderCourt25D({
    matchState: match,
    teamA,
    teamB,
    outdoorMode: Boolean(prefs.outdoorMode),
    branding: store.branding,
    tournamentName: store.tournamentName,
  });

  const faultSubLabel = !isSideoutMode
    ? ''
    : isDoubles && match.serverNumber === 1
    ? 'Chuyển Người Giao #2'
    : 'Đổi Giao Bóng (Side-Out)';

  const allCourts = getCourtsList();
  const refsList = getRefereesList().filter((r) => r.active !== false);
  const myAssignedCourt = lockedCourt || '';

  const refLockBannerHtml = lockedCourt ? `
    <div class="ref-lock-banner">
      <span>🔒 Phụ trách cố định: <b>${esc(lockedCourt)}</b>${auth.referee?.name ? ` • ${esc(auth.referee.name)}` : ''}</span>
      <span class="badge badge-cyan" style="font-size:9.5px;">Đã khóa sân khác</span>
    </div>
  ` : '';

  const refCourtsBarHtml = `
    <div class="ref-courts-bar" aria-label="Chuyển nhanh theo sân">
      ${allCourts.map((cName) => {
        const courtTie = pickTieForCourt(cName);
        const isLiveCourt = Boolean(courtTie && courtTie.matches.some((m) => m.status === 'live'));
        const isCurrentCourt = matchesCourtName(tie.courtName, cName);
        const isMine = myAssignedCourt && matchesCourtName(cName, myAssignedCourt);
        const isLockedOut = Boolean(lockedCourt && !isMine);
        const assignedRef = refsList.find((r) => matchesCourtName(r.court, cName));
        const shortRef = assignedRef ? assignedRef.name.replace(/^TT\.\s*/i, '') : '';
        return `
          <button class="ref-court-pill ${isCurrentCourt ? 'active' : ''} ${isLiveCourt ? 'is-live' : ''} ${isMine ? 'is-mine' : ''} ${isLockedOut ? 'is-locked-court' : ''}" data-ref-court="${esc(cName)}" data-locked-court="${isLockedOut ? '1' : '0'}" title="${esc(cName)}${isLockedOut ? ' (Đã khóa - khác sân phụ trách)' : (shortRef ? ` • ${esc(shortRef)}` : '')}">
            <span class="rcp-top">
              ${isLockedOut ? '🔒 ' : (isLiveCourt ? '<i class="live-dot"></i>' : '')}${esc(cName)}${isMine ? ' ★' : ''}
            </span>
            ${isLockedOut
              ? `<span class="rcp-ref">Đã khóa</span>`
              : (shortRef ? `<span class="rcp-ref">${esc(shortRef)}</span>` : `<span class="rcp-ref">${courtTie ? 'Có lịch' : 'Trống'}</span>`)}
          </button>
        `;
      }).join('')}
    </div>
  `;

  mainEl.innerHTML = `
    <div class="play-grid-shell ref-grid-shell">
      <div class="play-area-top">
        ${refLockBannerHtml}
        ${refCourtsBarHtml}

        <div class="tie-selector-bar">
          <select id="selectActiveTie" class="tie-select" aria-label="Chọn cặp đối đầu">${tieOptions}</select>
          ${isTeamTie ? `<button id="btnOpenLineupFromRef" class="btn btn-secondary btn-sm">${Icons.teams(14)} Đội hình</button>` : ''}
        </div>

        ${slotPillsHtml ? `<div class="${slotStripClass}">${slotPillsHtml}</div>` : ''}

        ${renderScoreboardSection(tie, mIdx, false)}

        ${alertsHtml}
      </div>

      <section class="court-stage-card play-area-court">
        <div class="court-svg-wrap">${courtSvg}</div>
        <div class="court-legend-bar">
          <span><i class="legend-dot server"></i>Giao: <b>${esc(pos.server.name)}</b> (${pos.serveBox === 'right' ? 'Chẵn' : 'Lẻ'})</span>
          <span><i class="legend-dot receiver"></i>Đỡ: <b>${esc(pos.receiver.name)}</b></span>
        </div>
        <div class="court-quick-tools">
          ${isPreMatch ? `
            <button class="mini-chip-btn" id="btnCoinToss" style="border-color:rgba(251,191,36,0.55); color:var(--accent-gold);">${Icons.coin(14)} Tung xu Hổ</button>
            ${isDoubles ? `
              <button class="mini-chip-btn" id="btnSwapLeft">${Icons.swap(13)} ${esc(leftTeam.shortName)}</button>
              <button class="mini-chip-btn" id="btnSwapRight">${Icons.swap(13)} ${esc(rightTeam.shortName)}</button>
            ` : ''}
            <button class="mini-chip-btn" id="btnManualFlip">${Icons.swap(13)} Lật sân</button>
            <button class="mini-chip-btn" id="btnSwitchFirstServer">${Icons.pickleball(13)} Đổi giao</button>
          ` : `
            <span class="locked-setup-pill">
              ${Icons.key(12)} Đã khóa người giao & đỡ (Chỉ chỉnh trước khi thi đấu)
            </span>
          `}
        </div>
      </section>

      <div class="play-area-actions">
        ${isSideoutMode ? `
          <div class="ref-primary-controls">
            <button class="ref-big-btn btn-score-point" id="btnScorePoint" ${match.status === 'finished' ? 'disabled' : ''}>
              <span class="big-main">+1 ĐIỂM</span>
              <span class="big-sub">Đang giao: ${esc(servingTeamObj.shortName)}</span>
            </button>
            <button class="ref-big-btn btn-record-fault" id="btnRecordFault" ${match.status === 'finished' ? 'disabled' : ''}>
              <span class="big-main">LỖI / MẤT GIAO</span>
              <span class="big-sub">→ ${faultSubLabel}</span>
            </button>
          </div>
        ` : `
          <div class="ref-primary-controls rally-mode">
            <button class="ref-big-btn btn-rally-left" id="btnRallyLeft" ${match.status === 'finished' ? 'disabled' : ''}>
              <span class="big-main">+1 ${esc(leftTeam.shortName)}</span>
              <span class="big-sub">Sân Trái (Ăn điểm TT)</span>
            </button>
            <button class="ref-big-btn btn-rally-right" id="btnRallyRight" ${match.status === 'finished' ? 'disabled' : ''}>
              <span class="big-main">+1 ${esc(rightTeam.shortName)}</span>
              <span class="big-sub">Sân Phải (Ăn điểm TT)</span>
            </button>
          </div>
        `}

        <div class="ref-utility-grid">
          <button class="util-btn" id="btnUndo" ${!match.history?.length ? 'disabled' : ''}>
            <span class="u-ico">${Icons.undo(17)}</span>
            <span>Hoàn tác (${match.history?.length || 0})</span>
          </button>
          <button class="util-btn" id="btnTimeoutModal">
            <span class="u-ico">${Icons.timer(17)}</span>
            <span>Hội ý / 10s</span>
          </button>
          <button class="util-btn" id="btnForfeitMatch" ${match.status === 'finished' ? 'disabled' : ''}>
            <span class="u-ico">${Icons.flag(16)}</span>
            <span>Bỏ cuộc</span>
          </button>
          <button class="util-btn" id="btnToggleLog">
            <span class="u-ico">${Icons.log(16)}</span>
            <span>Nhật ký (${match.events?.length || 0})</span>
          </button>
        </div>
      </div>
    </div>
  `;

  const updateMatch = async (newState) => {
    if (!isTieAllowedForCurrentReferee(tie)) {
      SoundFX.fault();
      showToast(`🔒 Bạn chỉ được điều hành ${getLockedRefereeCourt()}!`);
      return;
    }
    const wasFinished = tie.matches[mIdx].status === 'finished';
    if (auth.referee?.name && (!tie.refereeName || tie.refereeName === 'Trọng tài sân')) {
      tie.refereeName = auth.referee.name;
    }
    tie.matches[mIdx] = newState;
    render();
    await commitMatchChange(tie, mIdx);
    if (!wasFinished && newState.status === 'finished') {
      await checkAndRunAutoProgression();
    }
  };

  mainEl.querySelectorAll('[data-ref-court]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cName = btn.dataset.refCourt;
      if (btn.dataset.lockedCourt === '1') {
        SoundFX.fault();
        showToast(`🔒 Bạn chỉ điều hành ${lockedCourt} — đã khóa ${cName} tránh bấm nhầm!`);
        return;
      }
      const picked = pickTieForCourt(cName);
      if (!picked) {
        showToast(`${cName} hiện chưa có cặp đấu nào được xếp lịch`);
        return;
      }
      prefs.activeTieId = picked.id;
      const liveIdx = picked.matches.findIndex((m) => m.status === 'live');
      const readyIdx = picked.matches.findIndex((m) => m.status !== 'finished');
      prefs.activeMatchIdx = liveIdx !== -1 ? liveIdx : (readyIdx !== -1 ? readyIdx : 0);
      saveLocalPrefs(prefs);
      render();
      showToast(`Đã chuyển sang ${cName}`);
    });
  });

  document.getElementById('selectActiveTie')?.addEventListener('change', (e) => {
    prefs.activeTieId = e.target.value;
    prefs.activeMatchIdx = 0;
    saveLocalPrefs(prefs);
    render();
  });

  document.getElementById('btnOpenLineupFromRef')?.addEventListener('click', () => openLineupModal(tie));

  mainEl.querySelectorAll('[data-slot-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      prefs.activeMatchIdx = Number(btn.dataset.slotIdx);
      saveLocalPrefs(prefs);
      render();
    });
  });

  document.getElementById('btnScorePoint')?.addEventListener('click', () => {
    requestWakeLock();
    const prevSwitch = match.pendingCourtSwitch;
    const next = scorePoint(match);
    if (next.status === 'finished') SoundFX.whistle();
    else if (next.pendingCourtSwitch && !prevSwitch) SoundFX.switchEnds();
    else SoundFX.point();
    updateMatch(next);
  });

  document.getElementById('btnRecordFault')?.addEventListener('click', () => {
    requestWakeLock();
    const wasSecond = match.serverNumber === 2;
    const next = recordFault(match);
    if (wasSecond) SoundFX.sideout();
    else SoundFX.fault();
    updateMatch(next);
  });

  document.getElementById('btnRallyLeft')?.addEventListener('click', () => {
    requestWakeLock();
    const next = scorePoint(match, leftKey);
    if (next.status === 'finished') SoundFX.whistle();
    else if (next.pendingCourtSwitch || next.pendingRotationAlert) SoundFX.switchEnds();
    else SoundFX.point();
    updateMatch(next);
  });

  document.getElementById('btnRallyRight')?.addEventListener('click', () => {
    requestWakeLock();
    const next = scorePoint(match, rightKey);
    if (next.status === 'finished') SoundFX.whistle();
    else if (next.pendingCourtSwitch || next.pendingRotationAlert) SoundFX.switchEnds();
    else SoundFX.point();
    updateMatch(next);
  });

  document.getElementById('btnConfirmSwitch')?.addEventListener('click', () => {
    SoundFX.switchEnds();
    updateMatch(switchCourtEnds(match, true));
    showToast(`Đã đổi sân tại ${match.switchAtScore} điểm!`);
  });

  document.getElementById('btnDismissRot')?.addEventListener('click', () => {
    match.pendingRotationAlert = null;
    updateMatch(match);
  });

  document.getElementById('btnSwapLeft')?.addEventListener('click', () => { SoundFX.undo(); updateMatch(swapTeamPlayers(match, leftKey)); });
  document.getElementById('btnSwapRight')?.addEventListener('click', () => { SoundFX.undo(); updateMatch(swapTeamPlayers(match, rightKey)); });
  document.getElementById('btnManualFlip')?.addEventListener('click', () => { SoundFX.undo(); updateMatch(switchCourtEnds(match, false)); });

  document.getElementById('btnSwitchFirstServer')?.addEventListener('click', () => {
    SoundFX.undo();
    const nextFirst = match.servingTeam === 'A' ? 'B' : 'A';
    updateMatch(setStartingServer(match, nextFirst));
    showToast(`Đội ${(nextFirst === 'A' ? teamA : teamB).shortName} giao bóng trước`);
  });

  document.getElementById('btnCoinToss')?.addEventListener('click', () => openCoinTossModal(tie, mIdx));
  document.getElementById('btnUndo')?.addEventListener('click', () => { SoundFX.undo(); updateMatch(undoLastAction(match)); });
  document.getElementById('btnTimeoutModal')?.addEventListener('click', () => openTimerModal(tie, mIdx));
  document.getElementById('btnForfeitMatch')?.addEventListener('click', () => openForfeitModal(tie, mIdx));
  document.getElementById('btnToggleLog')?.addEventListener('click', () => openEventLogModal(tie, mIdx, false));
  document.getElementById('btnCopyMatchReport')?.addEventListener('click', () => copyText(buildTieReportText(tie), 'Đã sao chép biên bản Zalo!'));

  document.getElementById('btnNextMatch')?.addEventListener('click', (e) => {
    prefs.activeMatchIdx = Number(e.currentTarget.dataset.next);
    saveLocalPrefs(prefs);
    render();
  });
}

/**
 * Unified App-Styled Event Log & Match Actions Popup
 */
function openEventLogModal(tie, mIdx, readOnly = false) {
  const match = tie.matches[mIdx];
  const slot = MATCH_SLOTS[mIdx];

  openModal(`
    <div class="modal-header">
      <h3>${Icons.log(18)} Nhật Ký — ${esc(slot.shortLabel)}</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <div class="event-log-list" style="max-height:46dvh;">
      ${match.events.length ? match.events.map((ev) => `
        <div class="event-row">
          <span>${esc(ev.text)}</span>
          <span class="event-time">${esc(ev.time)}</span>
        </div>
      `).join('') : `<div style="font-size:12.5px; color:var(--text-muted); text-align:center; padding:12px;">Chưa có diễn biến nào. Trận đấu bắt đầu ở 0 - 0 - 2.</div>`}
    </div>
    <div class="form-row">
      <button class="btn btn-secondary btn-sm" id="btnCopyLogPopupZalo">${Icons.log(14)} Copy biên bản Zalo</button>
      ${!readOnly ? `<button class="btn btn-danger btn-sm" id="btnResetMatchPopup">${Icons.key(14)} Đặt lại 0-0</button>` : `<button class="btn btn-primary btn-sm" data-close-modal>Đóng</button>`}
    </div>
  `);

  document.getElementById('btnCopyLogPopupZalo')?.addEventListener('click', () => copyText(buildTieReportText(tie), 'Đã sao chép biên bản Zalo!'));
  document.getElementById('btnResetMatchPopup')?.addEventListener('click', () => {
    if (!isTieAllowedForCurrentReferee(tie)) {
      showToast(`🔒 Bạn chỉ có quyền thao tác trên ${getLockedRefereeCourt()}!`);
      return;
    }
    openPinProtectedConfirmModal({
      title: 'Đặt lại tỷ số về 0 - 0',
      message: `Xác nhận nhập mật khẩu PIN để đặt lại toàn bộ tỷ số & diễn biến của trận ${slot.shortLabel} (${match.scoreA}-${match.scoreB}) về 0 - 0.`,
      confirmLabel: 'Xác nhận Reset 0-0',
      allowRefereePin: true,
      onConfirm: async () => {
        SoundFX.undo();
        tie.matches[mIdx] = resetMatchState(tie.matches[mIdx]);
        render();
        await commitMatchChange(tie, mIdx);
        showToast('Đã đặt lại trận đấu về 0-0');
      },
    });
  });
}

// ==================== EXCEL IMPORT / TEMPLATE / EXPORT ====================
async function handleDownloadExcelTemplate() {
  const activeCat = getActiveCategory();
  showToast('Đang tạo file mẫu Excel...');
  try {
    const res = await downloadAthleteTemplateExcel(activeCat);
    showToast(`✅ Đã tải file mẫu: ${res.filename}`);
  } catch (err) {
    showToast(`⚠️ Lỗi tạo file mẫu: ${err?.message || err}`);
  }
}

async function handleExportTournamentExcel() {
  showToast('Đang xuất file Excel quản lý giải (4 sheet)...');
  try {
    const res = await exportTournamentExcel(store);
    showToast(`✅ Đã xuất file: ${res.filename}`);
  } catch (err) {
    showToast(`⚠️ Lỗi xuất Excel: ${err?.message || err}`);
  }
}

function openExcelImportModal() {
  const activeCat = getActiveCategory();
  const allCats = getCategoriesList();
  let parsedData = null; // { entries, totalPlayers, warnings, fileName }
  let importMode = 'append'; // 'append' | 'replace'
  let errText = '';

  const draw = () => {
    const previewHtml = parsedData ? `
      <div class="card" style="padding:10px; border-color:rgba(16,185,129,0.45);">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap; margin-bottom:7px;">
          <span style="font-weight:900; font-size:12.5px; color:var(--accent-emerald);">✅ Đọc file thành công: ${esc(parsedData.fileName)}</span>
          <div style="display:flex; gap:5px;">
            <span class="badge badge-cyan">${parsedData.entries.length} đội/cặp</span>
            <span class="badge badge-amber">${parsedData.totalPlayers} VĐV</span>
          </div>
        </div>
        <div class="excel-preview-wrap">
          <table class="excel-preview-table">
            <thead>
              <tr>
                <th>Bảng</th>
                <th>Đội / Cặp</th>
                <th>VĐV (${parsedData.totalPlayers})</th>
              </tr>
            </thead>
            <tbody>
              ${parsedData.entries.slice(0, 10).map((e) => `
                <tr>
                  <td><b>${esc(e.group)}</b></td>
                  <td><b>${esc(e.name)}</b></td>
                  <td>${esc((e.players || []).map((p) => `${p.name} (${p.gender === 'F' ? 'Nữ' : 'Nam'})`).join(', '))}</td>
                </tr>
              `).join('')}
              ${parsedData.entries.length > 10 ? `
                <tr><td colspan="3" style="text-align:center; color:var(--text-muted);">... và ${parsedData.entries.length - 10} đội/cặp khác</td></tr>
              ` : ''}
            </tbody>
          </table>
        </div>
        ${parsedData.warnings?.length ? `
          <div style="font-size:11px; color:var(--accent-gold); margin-top:6px;">
            ⚠️ Lưu ý: ${esc(parsedData.warnings.slice(0, 3).join(' • '))}
          </div>
        ` : ''}
        <div class="form-group" style="margin-top:8px;">
          <label class="form-label">Chế độ nhập dữ liệu</label>
          <select id="selExcelImportMode" class="form-select">
            <option value="append" ${importMode === 'append' ? 'selected' : ''}>➕ Thêm nối tiếp vào danh sách hiện có</option>
            <option value="replace" ${importMode === 'replace' ? 'selected' : ''}>🔄 Thay thế toàn bộ danh sách của nội dung "${esc(activeCat.shortLabel)}"</option>
          </select>
        </div>
      </div>
    ` : '';

    openModal(`
      <div class="modal-header">
        <h3>📊 Import Danh Sách VĐV Từ Excel</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>
      <div style="font-size:12px; color:var(--text-secondary); line-height:1.45;">
        Nội dung đang chọn: <b style="color:var(--accent-tiger);">${esc(activeCat.name)}</b>. Hỗ trợ định dạng <b>.xlsx, .xls, .csv</b> (tự động nhận diện cột tiếng Việt).
      </div>
      <div class="form-row">
        <button class="btn btn-secondary btn-sm" id="btnModalDownloadTpl">📥 Bước 1: Tải file mẫu (.xlsx)</button>
        <button class="btn btn-primary btn-sm" id="btnModalPickExcel">📂 Bước 2: Chọn file Excel</button>
      </div>
      <input type="file" id="inputExcelUpload" accept=".xlsx,.xls,.csv" style="display:none;" />
      ${errText ? `<div class="validation-box error">${esc(errText)}</div>` : ''}
      ${previewHtml}
      <div class="form-row">
        <button class="btn btn-secondary" data-close-modal>Đóng</button>
        ${parsedData ? `<button class="btn btn-emerald" id="btnConfirmExcelImport">✅ Nhập ${parsedData.entries.length} đội/cặp</button>` : ''}
      </div>
    `);

    document.getElementById('btnModalDownloadTpl')?.addEventListener('click', handleDownloadExcelTemplate);
    document.getElementById('btnModalPickExcel')?.addEventListener('click', () => {
      document.getElementById('inputExcelUpload')?.click();
    });
    document.getElementById('selExcelImportMode')?.addEventListener('change', (e) => {
      importMode = e.target.value;
    });
    document.getElementById('inputExcelUpload')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      errText = '';
      try {
        const res = await parseAthleteExcelFile(file, activeCat, allCats);
        parsedData = { ...res, fileName: file.name };
        SoundFX.point();
      } catch (err) {
        parsedData = null;
        errText = err?.message || 'Không đọc được file Excel!';
        SoundFX.fault();
      }
      draw();
    });

    document.getElementById('btnConfirmExcelImport')?.addEventListener('click', async () => {
      if (!parsedData?.entries?.length) return;
      const runImport = async () => {
        if (importMode === 'replace') {
          const targetCatIds = new Set(parsedData.entries.map((x) => x.categoryId || activeCat.id));
          store.teams = store.teams.filter((t) => !targetCatIds.has(t.categoryId || activeCat.id));
        }
        store.teams.push(...parsedData.entries);
        closeModal();
        await commitFullState(`✅ Đã import ${parsedData.entries.length} đội/cặp (${parsedData.totalPlayers} VĐV) từ Excel!`);
        render();
      };

      if (importMode === 'replace') {
        openPinProtectedConfirmModal({
          title: 'Xác nhận thay thế danh sách VĐV',
          message: `Thay thế toàn bộ danh sách cũ bằng ${parsedData.entries.length} đội/cặp (${parsedData.totalPlayers} VĐV) từ file "${parsedData.fileName}"?`,
          confirmLabel: 'Xác nhận thay thế',
          allowRefereePin: false,
          onConfirm: runImport,
        });
      } else {
        await runImport();
      }
    });
  };

  draw();
}

// ==================== LIVE MULTI-COURT MATCH MONITOR ====================
function buildMatchMonitorInnerHtml(compact = false) {
  const courts = getCourtsList();
  const refs = getRefereesList().filter((r) => r.active !== false);
  const totalTies = store.ties.length;
  const completedTies = store.ties.filter((t) => summarizeTie(t).completed).length;
  const liveTies = store.ties.filter((t) => t.matches.some((m) => m.status === 'live'));
  const pendingTies = store.ties.filter((t) => !summarizeTie(t).completed && !t.matches.some((m) => m.status === 'live'));
  const pct = totalTies ? Math.round((completedTies / totalTies) * 100) : 0;

  const courtCardsHtml = courts.map((cName) => {
    const assignedRef = refs.find((r) => matchesCourtName(r.court, cName));
    const courtTies = store.ties.filter((t) => matchesCourtName(t.courtName, cName));
    const liveTie = courtTies.find((t) => t.matches.some((m) => m.status === 'live'));
    const nextQueuedTie = !liveTie ? courtTies.find((t) => !summarizeTie(t).completed) : null;

    if (liveTie) {
      const mIdx = liveTie.matches.findIndex((m) => m.status === 'live');
      const m = liveTie.matches[mIdx] || liveTie.matches[0];
      const tA = getTeam(liveTie.teamAId);
      const tB = getTeam(liveTie.teamBId);
      const sum = summarizeTie(liveTie);
      const pos = getCourtPositions(m);
      const mp = getMatchPointTeam(m);
      const isTeam = !liveTie.formatType || liveTie.formatType === 'TEAM';
      const slotLbl = isTeam ? (MATCH_SLOTS[mIdx]?.shortLabel || `T${mIdx + 1}`) : (liveTie.bestOf === 3 ? `Ván ${mIdx + 1}` : getCategoryOfTie(liveTie).shortLabel);
      const canRefThis = isAdmin() || (auth.role === 'referee' && isTieAllowedForCurrentReferee(liveTie));

      return `
        <div class="monitor-court-card is-live">
          <div class="mcc-head">
            <span class="mcc-court">${esc(cName)}</span>
            <span class="badge badge-danger"><i class="live-dot"></i>ĐANG ĐẤU</span>
          </div>
          <div class="mcc-meta">
            <span>${esc(liveTie.roundLabel)} • ${esc(slotLbl)}</span>
            <span>⚖️ ${esc(assignedRef?.name || liveTie.refereeName || 'Chưa gán TT')}</span>
          </div>
          <div class="mcc-score-row">
            <div class="mcc-team">
              <span class="team-dot" style="background:${tA.color}"></span>
              <span>${esc(tA.shortName)}</span>
            </div>
            <div class="mcc-score-num">
              ${m.scoreA} - ${m.scoreB}
              ${isTeam || liveTie.bestOf === 3 ? `<small>(${sum.winsA}-${sum.winsB})</small>` : ''}
            </div>
            <div class="mcc-team right">
              <span>${esc(tB.shortName)}</span>
              <span class="team-dot" style="background:${tB.color}"></span>
            </div>
          </div>
          <div class="mcc-serve-line">
            <span>🟡 Giao: <b>${esc(pos.server.name)}</b></span>
            ${mp ? `<span class="badge badge-amber" style="font-size:9px; padding:1px 5px;">⚡ MATCH POINT</span>` : `<span>🔵 Đỡ: ${esc(pos.receiver.name)}</span>`}
          </div>
          <div class="mcc-actions">
            <button class="btn btn-secondary btn-sm" data-mon-watch="${liveTie.id}" data-mon-idx="${mIdx}">👁️ Xem 2.5D</button>
            ${canRefThis ? `<button class="btn btn-primary btn-sm" data-mon-ref="${liveTie.id}" data-mon-idx="${mIdx}">⚖️ Vào bắt</button>` : ''}
          </div>
        </div>
      `;
    }

    const qA = nextQueuedTie ? getTeam(nextQueuedTie.teamAId) : null;
    const qB = nextQueuedTie ? getTeam(nextQueuedTie.teamBId) : null;
    return `
      <div class="monitor-court-card is-free">
        <div class="mcc-head">
          <span class="mcc-court">${esc(cName)}</span>
          <span class="badge badge-emerald">🟢 SÂN TRỐNG</span>
        </div>
        <div class="mcc-meta">
          <span>⚖️ ${esc(assignedRef?.name || 'Chưa gán trọng tài')}</span>
          <span>${courtTies.filter((t) => summarizeTie(t).completed).length}/${courtTies.length} xong</span>
        </div>
        <div class="mcc-free-body">
          ${nextQueuedTie ? `
            <div style="font-size:11.5px; color:var(--text-secondary);">Trận kế tiếp trên sân:</div>
            <div style="font-size:12.5px; font-weight:900; margin-top:2px;">
              <span style="color:${qA.color}">${esc(qA.shortName)}</span> vs <span style="color:${qB.color}">${esc(qB.shortName)}</span>
            </div>
          ` : `
            <div style="font-size:12px; color:var(--text-muted);">
              ${pendingTies.length ? `Còn ${pendingTies.length} trận chờ trong giải có thể đưa vào sân này.` : 'Sân đã hoàn tất lịch thi đấu.'}
            </div>
          `}
        </div>
        <div class="mcc-actions">
          ${isAdmin() && (nextQueuedTie || pendingTies.length)
            ? `<button class="btn btn-emerald btn-sm" data-mon-assign="${esc(cName)}" style="flex:1;">▶ Đưa trận vào sân</button>`
            : (nextQueuedTie && auth.role === 'referee' && isTieAllowedForCurrentReferee(nextQueuedTie)
              ? `<button class="btn btn-primary btn-sm" data-mon-ref="${nextQueuedTie.id}" data-mon-idx="0" style="flex:1;">⚖️ Bắt trận kế</button>`
              : `<span style="font-size:11px; color:var(--text-muted); font-weight:700;">Sẵn sàng điều phối</span>`)}
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="monitor-progress-wrap">
      <div class="monitor-progress-top">
        <span>Tiến độ giải: <b>${completedTies}/${totalTies}</b> cặp (${pct}%)</span>
        <span>🔴 ${liveTies.length} sân LIVE • ⏳ ${pendingTies.length} chờ</span>
      </div>
      <div class="monitor-progress-bar">
        <div class="monitor-progress-fill" style="width:${pct}%;"></div>
      </div>
    </div>
    <div class="monitor-court-grid ${compact ? 'is-compact' : ''}">
      ${courtCardsHtml}
    </div>
  `;
}

function bindMatchMonitorEvents(containerEl, onCloseBeforeNav = null) {
  containerEl.querySelectorAll('[data-mon-watch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tie = store.ties.find((t) => t.id === btn.dataset.monWatch);
      const mIdx = Number(btn.dataset.monIdx || 0);
      if (tie) openQuickCourtWatchModal(tie, mIdx);
    });
  });

  containerEl.querySelectorAll('[data-mon-ref]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tie = store.ties.find((t) => t.id === btn.dataset.monRef);
      if (!tie) return;
      if (!isTieAllowedForCurrentReferee(tie)) {
        showToast(`🔒 Bạn chỉ được bắt trận tại ${getLockedRefereeCourt()}!`);
        return;
      }
      prefs.activeTieId = tie.id;
      prefs.activeMatchIdx = Number(btn.dataset.monIdx || 0);
      saveLocalPrefs(prefs);
      if (onCloseBeforeNav) onCloseBeforeNav();
      switchTab('referee');
    });
  });

  containerEl.querySelectorAll('[data-mon-assign]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openAssignMatchToCourtModal(btn.dataset.monAssign);
    });
  });
}

function openLiveMonitorModal() {
  openModal(`
    <div class="modal-header">
      <h3>📡 Theo Dõi Trận Đấu Đa Sân (${getCourtsList().length} sân)</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <div id="liveMonitorModalBody">
      ${buildMatchMonitorInnerHtml(true)}
    </div>
    <div class="form-row">
      ${isAdmin() ? `<button class="btn btn-emerald btn-sm" id="btnMonitorExportExcel">📊 Xuất Excel quản lý</button>` : ''}
      <button class="btn btn-secondary btn-sm" data-close-modal>Đóng</button>
    </div>
  `, 'modal-wide-landscape');

  const body = document.getElementById('liveMonitorModalBody');
  if (body) bindMatchMonitorEvents(body, closeModal);
  document.getElementById('btnMonitorExportExcel')?.addEventListener('click', handleExportTournamentExcel);
}

function openQuickCourtWatchModal(tie, initialIdx = -1) {
  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  const sum = summarizeTie(tie);
  const isTeam = !tie.formatType || tie.formatType === 'TEAM';
  const maxSlots = isTeam ? (sum.needsDecider ? 5 : 4) : (tie.matches?.length || 1);
  let mIdx = initialIdx >= 0 && initialIdx < maxSlots
    ? initialIdx
    : Math.max(0, tie.matches.findIndex((m) => m.status === 'live'));

  const draw = () => {
    const match = tie.matches[mIdx] || tie.matches[0];
    const pos = getCourtPositions(match);
    const courtSvg = renderCourt25D({
      matchState: match,
      teamA,
      teamB,
      outdoorMode: Boolean(prefs.outdoorMode),
      branding: store.branding,
      tournamentName: store.tournamentName,
    });
    const slotBtns = maxSlots > 1 ? `
      <div class="match-slots-strip" style="grid-template-columns:repeat(${maxSlots}, 1fr);">
        ${Array.from({ length: maxSlots }).map((_, i) => {
          const mm = tie.matches[i];
          const lbl = isTeam ? (MATCH_SLOTS[i]?.shortLabel || `T${i + 1}`) : `Ván ${i + 1}`;
          return `
            <button class="slot-pill ${i === mIdx ? 'active' : ''} ${mm?.status === 'finished' ? 'finished' : ''}" data-qw-slot="${i}">
              <span>${esc(lbl)}</span>
              <span class="slot-score">${mm?.status === 'ready' && mm.scoreA === 0 && mm.scoreB === 0 ? '—' : `${mm.scoreA}-${mm.scoreB}`}</span>
            </button>
          `;
        }).join('')}
      </div>
    ` : '';

    openModal(`
      <div class="modal-header">
        <h3>👁️ ${esc(tie.courtName)} — ${esc(teamA.shortName)} vs ${esc(teamB.shortName)}</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>
      ${slotBtns}
      ${renderScoreboardSection(tie, mIdx, true)}
      <div class="court-svg-wrap" style="max-height:240px;">${courtSvg}</div>
      <div class="court-legend-bar" style="justify-content:center;">
        <span><i class="legend-dot server"></i>Giao: <b>${esc(pos.server.name)}</b></span>
        <span><i class="legend-dot receiver"></i>Đỡ: <b>${esc(pos.receiver.name)}</b></span>
      </div>
      <div class="form-row">
        <button class="btn btn-secondary btn-sm" id="btnQwCopyZalo">📋 Copy Zalo</button>
        <button class="btn btn-primary btn-sm" data-close-modal>Đóng</button>
      </div>
    `, 'modal-wide-landscape');

    modalRoot.querySelectorAll('[data-qw-slot]').forEach((b) => {
      b.addEventListener('click', () => { mIdx = Number(b.dataset.qwSlot); draw(); });
    });
    document.getElementById('btnQwCopyZalo')?.addEventListener('click', () => copyText(buildTieReportText(tie), 'Đã copy biên bản Zalo!'));
  };

  draw();
}

function openAssignMatchToCourtModal(courtName) {
  const refs = getRefereesList().filter((r) => r.active !== false);
  const courtRef = refs.find((r) => matchesCourtName(r.court, courtName));
  const candidates = store.ties
    .filter((t) => !summarizeTie(t).completed && !t.matches.some((m) => m.status === 'live'))
    .sort((a, b) => {
      const aMatch = matchesCourtName(a.courtName, courtName) ? 0 : 1;
      const bMatch = matchesCourtName(b.courtName, courtName) ? 0 : 1;
      return aMatch - bMatch;
    });

  if (!candidates.length) {
    showToast('Hiện không còn trận chờ nào để đưa vào sân!');
    return;
  }

  openModal(`
    <div class="modal-header">
      <h3>▶ Đưa Trận Vào ${esc(courtName)}</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <p style="margin:0; font-size:12px; color:var(--text-secondary);">
      Chọn trận chờ bên dưới để gán ngay vào <b>${esc(courtName)}</b>${courtRef ? ` (Trọng tài: <b>${esc(courtRef.name)}</b>)` : ''}:
    </p>
    <div style="display:flex; flex-direction:column; gap:7px; max-height:52dvh; overflow-y:auto;">
      ${candidates.map((t) => {
        const tA = getTeam(t.teamAId);
        const tB = getTeam(t.teamBId);
        const cat = getCategoryOfTie(t);
        const isAlreadyHere = matchesCourtName(t.courtName, courtName);
        return `
          <div class="ref-admin-row">
            <div style="min-width:0; flex:1;">
              <div style="font-size:11px; color:var(--text-secondary); font-weight:700;">
                [${esc(cat.shortLabel)}] ${esc(t.roundLabel)} • ${isAlreadyHere ? `<b style="color:var(--accent-emerald);">${esc(t.courtName)}</b>` : esc(t.courtName)}
              </div>
              <div style="font-weight:900; font-size:13px; margin-top:2px;">
                <span style="color:${tA.color}">${esc(tA.shortName)}</span> vs <span style="color:${tB.color}">${esc(tB.shortName)}</span>
              </div>
            </div>
            <button class="btn btn-emerald btn-sm" data-pick-assign-tie="${t.id}">Vào sân</button>
          </div>
        `;
      }).join('')}
    </div>
  `);

  modalRoot.querySelectorAll('[data-pick-assign-tie]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const tie = store.ties.find((t) => t.id === btn.dataset.pickAssignTie);
      if (!tie) return;
      tie.courtName = courtName;
      if (courtRef?.name) tie.refereeName = courtRef.name;
      prefs.activeTieId = tie.id;
      const nextUnfin = tie.matches.findIndex((m) => m.status !== 'finished');
      prefs.activeMatchIdx = nextUnfin !== -1 ? nextUnfin : 0;
      saveLocalPrefs(prefs);
      closeModal();
      await commitFullState(`Đã điều phối trận vào ${courtName}!`);
      render();
    });
  });
}

// ==================== VIEW: ADMIN CONTROL CENTER ====================
function renderAdminDashboard() {
  if (!isAdmin()) {
    switchTab('live');
    return;
  }

  const liveCount = getLiveMatchesList().length;
  const completedTies = store.ties.filter((t) => summarizeTie(t).completed).length;
  const totalPlayers = store.teams.reduce((sum, t) => sum + (t.players?.length || 0), 0);

  const slug = currentSlug || store.slug || DEFAULT_DEMO_SLUG;
  const links = buildTournamentLinks(slug, sync);
  const activeFbUrl = sync.firebaseUrl || getConfiguredFirebaseUrl();
  const viewerUrl = links.viewer;
  const refereeUrl = links.referee;
  const pins = store.pins || { adminPin: '8888', refereePin: '1111' };

  const syncStatusBadge = sync.mode === 'firebase'
    ? `<span class="badge badge-emerald">☁️ Firebase Real-time</span>`
    : sync.mode === 'server'
    ? `<span class="badge badge-emerald">● LAN Real-time</span>`
    : `<span class="badge badge-amber">Lưu cục bộ (Chưa bật Cloud)</span>`;

  const accAttr = (key) => (openAdminPanels.has(key) ? 'open' : '');

  mainEl.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">${Icons.admin(18)} Quản Trị Giải (${esc(slug)})</h2>
      <div style="display:flex; gap:5px; align-items:center;">
        <button class="btn btn-secondary btn-sm" id="btnBackToPlatformHub">🏠 Tất cả giải</button>
        ${syncStatusBadge}
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-num">${store.teams.length}</div>
        <div class="kpi-lbl">Đội tham dự</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-num">${totalPlayers}</div>
        <div class="kpi-lbl">VĐV</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-num" style="color:#ef4444;">${liveCount}</div>
        <div class="kpi-lbl">Trận LIVE</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-num" style="color:#10b981;">${completedTies}/${store.ties.length}</div>
        <div class="kpi-lbl">Cặp xong</div>
      </div>
    </div>

    <!-- Live Multi-Court Match Monitor -->
    <section class="card" id="adminMatchMonitorCard" style="border-color:rgba(249,115,22,0.4);">
      <div class="section-header" style="margin-bottom:8px;">
        <h3 class="section-title" style="font-size:14px;">📡 Theo Dõi & Điều Phối Sân (${getCourtsList().length} sân)</h3>
        <button class="btn btn-secondary btn-sm" id="btnAdminMonitorFullscreen">🔍 Mở rộng</button>
      </div>
      ${buildMatchMonitorInnerHtml(false)}
    </section>

    <!-- Quick Share & Tournament Automation (Always Visible & Compact) -->
    <section class="card">
      <h3 class="section-title" style="margin-bottom:8px; font-size:14px;">📲 Chia Sẻ Nhanh & Tạo Lịch Đấu</h3>
      <div class="form-row" style="margin-bottom:8px;">
        <div class="share-link-box">
          <span class="share-link-text" title="${esc(viewerUrl)}">👁️ ${esc(viewerUrl)}</span>
          <button class="btn btn-primary btn-sm" id="btnCopyViewerLink">Copy Khán giả</button>
        </div>
        <div class="share-link-box">
          <span class="share-link-text" title="${esc(refereeUrl)}">⚖️ ${esc(refereeUrl)}</span>
          <button class="btn btn-secondary btn-sm" id="btnCopyRefLink">Copy Trọng tài</button>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:7px;">
        <button class="btn btn-primary btn-sm" id="btnAutoRoundRobin">🔄 Tạo lịch Vòng tròn</button>
        <button class="btn btn-emerald btn-sm" id="btnAutoSemisAdmin">🏆 Tạo Bán kết từ BXH</button>
        <button class="btn btn-secondary btn-sm" id="btnAdminNewTie">+ Tạo cặp đấu lẻ</button>
        <button class="btn btn-secondary btn-sm" id="btnAdminManageRules">📜 Xem Điều lệ</button>
      </div>
    </section>

    <!-- Collapsible Admin Configuration Panels -->
    <div class="admin-panels-grid">
      <details class="admin-accordion" data-admin-acc="courts" ${accAttr('courts')}>
        <summary><span>⚖️ Tổ Trọng Tài (${getRefereesList().length}) & Sân Đấu (${getCourtsList().length})</span></summary>
        <div class="admin-accordion-body">
          <div style="display:flex; justify-content:flex-end; margin-bottom:8px;">
            <button class="btn btn-primary btn-sm" id="btnAddReferee">+ Thêm trọng tài</button>
          </div>
          <div style="margin-bottom:10px;">
            <div class="form-label" style="margin-bottom:5px;">🏟️ Danh sách sân thi đấu:</div>
            <div class="court-chips-wrap">
              ${(() => {
                const { allCourts, busyCourts } = getCourtAvailability(store);
                return allCourts.map((c) => {
                  const isBusy = busyCourts.includes(c);
                  return `
                    <span class="court-admin-chip ${isBusy ? 'is-busy' : ''}">
                      <span>${isBusy ? '🔴 ' : '🟢 '}${esc(c)}</span>
                      ${allCourts.length > 1 ? `<button type="button" class="court-chip-del" data-del-court="${esc(c)}" title="Xóa ${esc(c)}">×</button>` : ''}
                    </span>
                  `;
                }).join('');
              })()}
            </div>
            <div style="display:flex; gap:6px; margin-top:7px;">
              <input id="inputNewCourtName" class="form-input" placeholder="VD: Sân ${getCourtsList().length + 1}" />
              <button class="btn btn-secondary btn-sm" id="btnAddCourt" style="white-space:nowrap;">+ Thêm sân</button>
            </div>
          </div>

          <div class="form-label" style="margin-bottom:5px;">👨‍⚖️ Danh sách Trọng tài:</div>
          <div class="ref-admin-list">
            ${getRefereesList().length ? getRefereesList().map((ref) => {
              const isAct = ref.active !== false;
              return `
                <div class="ref-admin-row ${isAct ? '' : 'is-disabled'}">
                  <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                      <span style="font-weight:800; font-size:13px;">${esc(ref.name)}</span>
                      <span class="badge badge-cyan">${esc(ref.court || 'Tất cả sân')}</span>
                      ${!isAct ? '<span class="badge badge-danger">Tạm khóa</span>' : ''}
                    </div>
                    <div style="font-size:11px; color:var(--text-secondary); margin-top:2px;">
                      PIN: <b style="color:var(--accent-gold);">${esc(ref.pin || '—')}</b>${ref.phone ? ` • 📞 ${esc(ref.phone)}` : ''}
                    </div>
                  </div>
                  <div style="display:flex; gap:4px; flex-shrink:0;">
                    <button class="btn btn-secondary btn-sm" data-copy-ref-personal="${esc(ref.id)}" title="Copy link">📋</button>
                    <button class="btn btn-secondary btn-sm" data-edit-ref="${esc(ref.id)}" title="Sửa">✏️</button>
                    <button class="btn btn-danger btn-sm" data-del-ref="${esc(ref.id)}" title="Xóa">🗑️</button>
                  </div>
                </div>
              `;
            }).join('') : `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:10px;">Chưa có trọng tài riêng. Nhấn "+ Thêm trọng tài" để phân công theo sân.</div>`}
          </div>
        </div>
      </details>

      <details class="admin-accordion" data-admin-acc="excel" ${accAttr('excel')}>
        <summary><span>📊 Nhập / Xuất Danh Sách VĐV Excel (.xlsx)</span></summary>
        <div class="admin-accordion-body">
          <div style="font-size:12px; color:var(--text-secondary); margin-bottom:8px;">
            Nội dung đang chọn: <b>${esc(getActiveCategory().shortLabel)}</b>. Hỗ trợ tải file mẫu, import hàng loạt VĐV hoặc xuất báo cáo 4 sheet.
          </div>
          <div class="excel-quick-bar">
            <button class="btn btn-secondary btn-sm" id="btnAdminExcelTemplate">📥 Tạo file mẫu</button>
            <button class="btn btn-primary btn-sm" id="btnAdminExcelImport">📤 Import VĐV</button>
            <button class="btn btn-emerald btn-sm" id="btnAdminExcelExport">📊 Xuất Excel (4 sheet)</button>
          </div>
        </div>
      </details>

      <details class="admin-accordion" data-admin-acc="cats" ${accAttr('cats')}>
        <summary><span>${Icons.paddle(16)} Nội Dung Thi Đấu (${getCategoriesList().length})</span></summary>
        <div class="admin-accordion-body">
          ${renderCategoriesManagerCard(store)}
        </div>
      </details>

      <details class="admin-accordion" data-admin-acc="brand" ${accAttr('brand')}>
        <summary><span>🎨 Logo, Thương Hiệu & Màu Sân 2.5D</span></summary>
        <div class="admin-accordion-body">
          ${renderBrandingStudioCard(store)}
        </div>
      </details>

      <details class="admin-accordion" data-admin-acc="media" ${accAttr('media')}>
        <summary><span>🖼️ Thông Tin, Banner & Thư Viện Ảnh</span></summary>
        <div class="admin-accordion-body">
          ${(() => {
            const info = getTournamentInfo();
            const galleryCount = (info.gallery || []).length;
            return `
              <div class="admin-media-summary" style="margin-bottom:8px;">
                <img src="${esc(getTournamentLogo())}" alt="Logo" class="admin-media-logo" />
                <div style="min-width:0; flex:1; display:flex; flex-direction:column; gap:3px;">
                  <div style="font-weight:800; font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(store.tournamentName)}</div>
                  <div style="font-size:11.5px; color:var(--text-secondary);">
                    ${info.dateText ? `📅 ${esc(info.dateText)}` : 'Chưa đặt ngày giờ'}${info.location ? ` • 📍 ${esc(info.location)}` : ''}
                  </div>
                  <div style="display:flex; gap:5px; flex-wrap:wrap; margin-top:2px;">
                    <span class="badge ${info.bannerUrl ? 'badge-emerald' : 'badge-muted'}">${info.bannerUrl ? '✓ Có Banner' : 'Chưa có Banner'}</span>
                    <span class="badge badge-amber">🖼️ ${galleryCount} ảnh</span>
                  </div>
                </div>
              </div>
              <button class="btn btn-primary btn-sm" id="btnOpenTourMedia" style="width:100%;">✏️ Chỉnh sửa thông tin & Tải ảnh</button>
            `;
          })()}
        </div>
      </details>

      <details class="admin-accordion" data-admin-acc="settings" ${accAttr('settings')}>
        <summary><span>☁️ Cloud Firebase, Mã PIN & Sao Lưu</span></summary>
        <div class="admin-accordion-body" style="display:flex; flex-direction:column; gap:12px;">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
              <span class="form-label">☁️ Link Firebase Realtime Database URL</span>
              <button class="btn btn-secondary btn-sm" id="btnFirebaseGuide" style="padding:3px 8px; font-size:11px;">❓ Hướng dẫn</button>
            </div>
            <input id="inputFirebaseUrl" class="form-input" value="${esc(activeFbUrl)}" placeholder="https://...-default-rtdb.asia-southeast1.firebasedatabase.app" style="margin-bottom:6px;" />
            <div class="form-row">
              <button class="btn btn-primary btn-sm" id="btnConnectFirebase">🔌 Kết nối Cloud</button>
              <button class="btn btn-secondary btn-sm" id="btnCopyConfigSnippet">📋 Copy config.js</button>
            </div>
          </div>

          <div style="border-top:1px solid var(--border-subtle); padding-top:10px; display:flex; flex-direction:column; gap:7px;">
            <div class="form-group">
              <label class="form-label">Tên giải đấu</label>
              <input id="setTourName" class="form-input" value="${esc(store.tournamentName)}" />
            </div>
            <div class="form-group">
              <label class="form-label">Thông tin bóng thi đấu</label>
              <input id="setBallInfo" class="form-input" value="${esc(store.ballInfo || '')}" />
            </div>
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">PIN Trọng tài</label>
                <input id="setRefPin" class="form-input" value="${esc(pins.refereePin)}" />
              </div>
              <div class="form-group">
                <label class="form-label">PIN Admin BTC</label>
                <input id="setAdminPin" class="form-input" value="${esc(pins.adminPin)}" />
              </div>
            </div>
            <button class="btn btn-emerald btn-sm" id="btnSaveSettings">💾 Lưu cài đặt & PIN</button>
          </div>

          <div style="border-top:1px solid var(--border-subtle); padding-top:10px; display:grid; grid-template-columns:1fr 1fr; gap:7px;">
            <button class="btn btn-secondary btn-sm" id="btnExportJson">⬇️ Xuất JSON</button>
            <button class="btn btn-secondary btn-sm" id="btnImportJson">⬆️ Nhập JSON</button>
            <button class="btn btn-secondary btn-sm" id="btnLoadSample">🔐 Nạp giải mẫu</button>
            <button class="btn btn-danger btn-sm" id="btnClearAll">🔐 Reset giải trống</button>
            <input type="file" id="fileImportJson" accept=".json" style="display:none;" />
          </div>
        </div>
      </details>
    </div>
  `;

  mainEl.querySelectorAll('details[data-admin-acc]').forEach((det) => {
    det.addEventListener('toggle', () => {
      const k = det.dataset.adminAcc;
      if (det.open) openAdminPanels.add(k);
      else openAdminPanels.delete(k);
    });
  });

  document.getElementById('btnBackToPlatformHub')?.addEventListener('click', () => openPlatformHubView(true));

  const monitorCardEl = document.getElementById('adminMatchMonitorCard');
  if (monitorCardEl) bindMatchMonitorEvents(monitorCardEl);
  document.getElementById('btnAdminMonitorFullscreen')?.addEventListener('click', openLiveMonitorModal);
  document.getElementById('btnAdminExcelTemplate')?.addEventListener('click', handleDownloadExcelTemplate);
  document.getElementById('btnAdminExcelImport')?.addEventListener('click', openExcelImportModal);
  document.getElementById('btnAdminExcelExport')?.addEventListener('click', handleExportTournamentExcel);

  bindBrandingStudioEvents({
    store,
    outdoorMode: Boolean(prefs.outdoorMode),
    onSave: async (msg) => {
      if (store.branding?.logoUrl) {
        getTournamentInfo().logoUrl = store.branding.logoUrl;
      }
      if (store.branding?.tagline) {
        getTournamentInfo().subtitle = store.branding.tagline;
      }
      await commitFullState(msg);
      renderHeader();
    },
    showToast,
    rerender: () => {
      renderHeader();
      render();
    },
  });

  bindCategoriesManagerEvents({
    store,
    onSave: async (msg) => { await commitFullState(msg); },
    openConfirmModal,
    showToast,
    rerender: () => render(),
  });

  document.getElementById('btnCopyViewerLink')?.addEventListener('click', () => copyText(viewerUrl, 'Đã copy link Khán giả!'));
  document.getElementById('btnCopyRefLink')?.addEventListener('click', () => copyText(refereeUrl, 'Đã copy link Trọng tài!'));

  document.getElementById('btnConnectFirebase')?.addEventListener('click', async () => {
    const rawUrl = document.getElementById('inputFirebaseUrl').value.trim();
    if (!rawUrl) {
      saveCustomFirebaseUrl('');
      sync.firebaseUrl = '';
      sync.mode = 'local';
      sync.liveConnected = false;
      sync.disconnect();
      renderHeader();
      render();
      showToast('Đã ngắt kết nối Firebase (chế độ lưu cục bộ)');
      return;
    }
    showToast('Đang kiểm tra kết nối Đọc & Ghi Firebase...');
    const check = await sync.testFirebaseConnection(rawUrl);
    if (!check.ok) {
      showToast(`⚠️ ${check.error}`);
      openCloudAndAuthModal({
        openModal,
        closeModal,
        showToast,
        sync,
        onCopyText: copyText,
        onConnected: async () => {
          const urlSaved = getConfiguredFirebaseUrl();
          if (urlSaved) {
            const r = await sync.connectFirebaseTournament(urlSaved, currentSlug || DEFAULT_DEMO_SLUG, store, auth.role);
            if (r.liveConnected && r.state) store = r.state;
          }
          renderHeader();
          render();
        },
      });
      return;
    }
    const res = await sync.connectFirebaseTournament(check.cleanUrl, currentSlug || DEFAULT_DEMO_SLUG, store, auth.role);
    if (res.liveConnected) {
      saveCustomFirebaseUrl(check.cleanUrl);
      if (res.state) store = res.state;
      renderHeader();
      render();
      showToast('✅ Kết nối & Đồng bộ Firebase Real-time thành công!');
    } else {
      showToast(`⚠️ ${res.error || 'Không kết nối được Firebase'}`);
    }
  });

  document.getElementById('btnCopyConfigSnippet')?.addEventListener('click', () => {
    const u = document.getElementById('inputFirebaseUrl').value.trim() || 'https://ten-du-an-default-rtdb.asia-southeast1.firebasedatabase.app';
    const code = `export const FIREBASE_DB_URL = "${u.replace(/\/+$/, '')}";`;
    copyText(code, 'Đã copy dòng code! Dán vào file js/config.js trên GitHub.');
  });

  document.getElementById('btnFirebaseGuide')?.addEventListener('click', () => {
    openModal(`
      <div class="modal-header">
        <h3>☁️ Tạo Firebase Miễn Phí (2 phút)</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>
      <ol class="reg-list" style="font-size:12.5px;">
        <li>Vào <b>console.firebase.google.com</b> → Đăng nhập Google → bấm <b>Create a project</b> (đặt tên <code>binhdan-pickleball</code>).</li>
        <li>Ở menu bên trái chọn <b>Build → Realtime Database → Create Database</b> → chọn khu vực <b>Singapore (asia-southeast1)</b> → chọn <b>Start in test mode</b>.</li>
        <li>Vào tab <b>Rules</b> của Realtime Database, dán đoạn Rules chuẩn bên dưới rồi bấm <b>Publish</b>:
          <pre style="background:var(--bg-body); padding:8px; border-radius:8px; overflow-x:auto; font-size:11px; margin:6px 0;">{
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
}</pre>
          <button class="btn btn-secondary btn-sm" id="btnCopyRulesFromGuide" style="margin-top:4px;">📋 Copy đoạn Rules chuẩn</button>
        </li>
        <li>Quay lại tab <b>Data</b>, copy đường link Database (dạng <code>https://...-default-rtdb.asia-southeast1.firebasedatabase.app</code>) và dán vào file <b>js/config.js</b> trên GitHub (hoặc dán thẳng vào ô Firebase trong tab Quản trị này)!</li>
      </ol>
      <button class="btn btn-primary" data-close-modal>Đã hiểu</button>
    `);
    document.getElementById('btnCopyRulesFromGuide')?.addEventListener('click', () => {
      copyText(`{\n  "rules": {\n    "directory": {\n      ".read": true,\n      ".write": true\n    },\n    "tournaments": {\n      ".read": true,\n      ".write": true\n    }\n  }\n}`, 'Đã copy Rules chuẩn! Dán vào tab Rules trên Firebase rồi bấm Publish.');
    });
  });

  document.getElementById('btnOpenTourMedia')?.addEventListener('click', openTournamentMediaModal);
  document.getElementById('btnAddReferee')?.addEventListener('click', () => openRefereeEditorModal(null));

  document.getElementById('btnAddCourt')?.addEventListener('click', async () => {
    const inp = document.getElementById('inputNewCourtName');
    const courts = getCourtsList();
    const raw = (inp?.value || '').trim() || `Sân ${courts.length + 1}`;
    if (courts.some((c) => c.toLowerCase() === raw.toLowerCase())) {
      showToast(`"${raw}" đã tồn tại!`);
      return;
    }
    store.courts = [...courts, raw];
    await commitFullState(`Đã thêm ${raw}!`);
    render();
  });

  mainEl.querySelectorAll('[data-del-court]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cName = btn.dataset.delCourt;
      openConfirmModal({
        title: 'Xóa sân khỏi danh sách',
        message: `Xóa "${cName}" khỏi danh sách sân thi đấu? Các trận đã xếp lịch vẫn giữ nguyên dữ liệu.`,
        confirmLabel: 'Xóa sân',
        danger: true,
        onConfirm: async () => {
          store.courts = getCourtsList().filter((c) => c !== cName);
          if (!store.courts.length) store.courts = ['Sân 1'];
          await commitFullState(`Đã xóa ${cName}`);
          render();
        },
      });
    });
  });

  mainEl.querySelectorAll('[data-copy-ref-personal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ref = getRefereesList().find((r) => r.id === btn.dataset.copyRefPersonal);
      if (!ref) return;
      const sep = links.referee.includes('?') ? '&' : '?';
      const personalUrl = `${links.referee}${sep}ref=${encodeURIComponent(ref.id)}`;
      const lockNote = ref.court && ref.court !== 'Tất cả sân'
        ? `🔒 Khóa cố định: ${ref.court} (tránh bấm nhầm sân khác)`
        : 'Trọng tài lưu động (Tất cả sân)';
      const msg = `⚖️ Mời ${ref.name} điều hành ${ref.court || 'sân thi đấu'} — ${store.tournamentName}\n${lockNote}\n🔗 Link: ${personalUrl}\n🔑 Mã PIN riêng: ${ref.pin}`;
      copyText(msg, `Đã copy link & PIN cho ${ref.name}!`);
    });
  });

  mainEl.querySelectorAll('[data-edit-ref]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ref = getRefereesList().find((r) => r.id === btn.dataset.editRef);
      if (ref) openRefereeEditorModal(ref);
    });
  });

  mainEl.querySelectorAll('[data-del-ref]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ref = getRefereesList().find((r) => r.id === btn.dataset.delRef);
      if (!ref) return;
      openConfirmModal({
        title: 'Xóa trọng tài',
        message: `Xóa "${ref.name}" (${ref.court || 'Tất cả sân'}) khỏi tổ trọng tài?`,
        confirmLabel: 'Xóa trọng tài',
        danger: true,
        onConfirm: async () => {
          store.referees = getRefereesList().filter((r) => r.id !== ref.id);
          await commitFullState(`Đã xóa ${ref.name}`);
          render();
        },
      });
    });
  });

  document.getElementById('btnAutoRoundRobin')?.addEventListener('click', async () => {
    const cats = getCategoriesList();
    let totalAdded = 0;
    for (const cat of cats) {
      const added = generateRoundRobinTies(store.teams, store.ties, getCourtsList(), getRefereesList(), cat);
      if (added.length) {
        store.ties.push(...added);
        totalAdded += added.length;
      }
    }
    if (!totalAdded) {
      showToast('Tất cả các cặp đấu vòng tròn của các nội dung đã được tạo đầy đủ!');
      return;
    }
    await commitFullState(`Đã tự động tạo thêm ${totalAdded} trận vòng bảng!`);
    render();
  });

  document.getElementById('btnAutoSemisAdmin')?.addEventListener('click', generateSemiFinalsFromStandings);
  document.getElementById('btnAdminNewTie')?.addEventListener('click', openCreateTieModal);
  document.getElementById('btnAdminManageRules')?.addEventListener('click', () => {
    activeTab = 'rules';
    render();
  });

  document.getElementById('btnSaveSettings')?.addEventListener('click', async () => {
    const newName = document.getElementById('setTourName').value.trim();
    const newBall = document.getElementById('setBallInfo').value.trim();
    const newRefPin = document.getElementById('setRefPin').value.trim();
    const newAdminPin = document.getElementById('setAdminPin').value.trim();
    if (!newRefPin || !newAdminPin) {
      showToast('Mã PIN không được để trống!');
      return;
    }
    store.tournamentName = newName || 'GIẢI BÍNH DẦN PICKLEBALL';
    store.ballInfo = newBall;
    store.pins = { refereePin: newRefPin, adminPin: newAdminPin };
    const ok = await commitFullState('Đã lưu cài đặt giải đấu & mã PIN!');
    if (ok) {
      auth.pin = newAdminPin;
      saveAuthSession(currentSlug || DEFAULT_DEMO_SLUG, auth);
      renderHeader();
    }
  });

  document.getElementById('btnExportJson')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `binhdan-pickleball-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Đã tải file sao lưu JSON!');
  });

  document.getElementById('btnImportJson')?.addEventListener('click', () => document.getElementById('fileImportJson').click());

  document.getElementById('fileImportJson')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (parsed && Array.isArray(parsed.teams) && Array.isArray(parsed.ties)) {
          store = normalizeStore(parsed);
          await commitFullState('Đã nhập dữ liệu giải thành công!');
          renderHeader();
          render();
        } else {
          showToast('File JSON không đúng định dạng!');
        }
      } catch (_) {
        showToast('Lỗi đọc file JSON!');
      }
    };
    reader.readAsText(file);
  });

  document.getElementById('btnLoadSample')?.addEventListener('click', () => {
    openPinProtectedConfirmModal({
      title: 'Khôi phục dữ liệu giải mẫu',
      message: 'Khôi phục giải mẫu 8 đội (Bảng A & B → Serie A & Serie B)? Toàn bộ dữ liệu đội & tỷ số hiện tại sẽ bị thay thế!',
      confirmLabel: 'Xác nhận nạp giải mẫu',
      allowRefereePin: false,
      onConfirm: async () => {
        const currentPins = store.pins || { adminPin: '8888', refereePin: '1111' };
        const slugKeep = currentSlug || store.slug || DEFAULT_DEMO_SLUG;
        store = createSampleTournament(slugKeep);
        store.pins = currentPins;
        prefs.activeTieId = 'tie_a1';
        prefs.activeMatchIdx = 3;
        saveLocalPrefs(prefs);
        await commitFullState('Đã nạp dữ liệu giải mẫu 8 đội!');
        render();
      },
    });
  });

  document.getElementById('btnClearAll')?.addEventListener('click', () => {
    openPinProtectedConfirmModal({
      title: 'Reset & Tạo giải mới trống',
      message: 'Xóa toàn bộ đội, VĐV và lịch thi đấu hiện tại để khởi tạo giải mới từ đầu? Không thể hoàn tác nếu chưa sao lưu!',
      confirmLabel: 'Xác nhận Reset giải',
      allowRefereePin: false,
      onConfirm: async () => {
        const currentPins = store.pins || { adminPin: '8888', refereePin: '1111' };
        const slugKeep = currentSlug || store.slug || DEFAULT_DEMO_SLUG;
        store = createEmptyStore(slugKeep);
        store.pins = currentPins;
        await commitFullState('Đã reset và tạo giải mới trống!');
        render();
      },
    });
  });
}

function normSearchText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

// ==================== VIEW: SCHEDULE & TIES (ADAPTS BY ROLE!) ====================
function renderScheduleView() {
  const activeCat = getActiveCategory();
  const multiCat = getCategoriesList().length > 1;
  const catTeams = multiCat ? store.teams.filter((t) => !t.categoryId || t.categoryId === activeCat.id) : store.teams;
  const lockedCourt = getLockedRefereeCourt();

  const teamFilterOpts = `<option value="">Tất cả đội (${catTeams.length})</option>` + catTeams.map(
    (t) => `<option value="${t.id}" ${scheduleTeamFilter === t.id ? 'selected' : ''}>${esc(t.name)} (Bảng ${esc(t.group)})</option>`
  ).join('');

  const filterTiesList = () => {
    const q = normSearchText(scheduleSearchQuery);
    return store.ties.filter((t) => {
      if (multiCat && t.categoryId && t.categoryId !== activeCat.id) return false;
      if (scheduleFilter === 'mycourt' && lockedCourt && !matchesCourtName(t.courtName, lockedCourt)) return false;
      if (scheduleFilter === 'live' && !t.matches.some((m) => m.status === 'live')) return false;
      if ((scheduleFilter === 'group' || scheduleFilter === 'knockout') && t.stage !== scheduleFilter) return false;
      if (scheduleTeamFilter && t.teamAId !== scheduleTeamFilter && t.teamBId !== scheduleTeamFilter) return false;
      if (q) {
        const tA = getTeam(t.teamAId);
        const tB = getTeam(t.teamBId);
        const pNames = (t.matches || [])
          .flatMap((m) => [...(m.playersA || []), ...(m.playersB || [])])
          .join(' ');
        const hay = normSearchText(`${tA.name} ${tA.shortName} ${tB.name} ${tB.shortName} ${t.courtName} ${t.roundLabel} ${pNames}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  };

  const buildTieCardHtml = (tie) => {
    const teamA = getTeam(tie.teamAId);
    const teamB = getTeam(tie.teamBId);
    const sum = summarizeTie(tie);
    const isTeamTie = !tie.formatType || tie.formatType === 'TEAM';
    const cat = getCategoryOfTie(tie);
    const hasLive = tie.matches.some((m) => m.status === 'live');
    const isCurrent = tie.id === prefs.activeTieId;

    let statusBadge = `<span class="badge badge-muted">Chờ đấu</span>`;
    if (sum.forfeitBy) statusBadge = `<span class="badge badge-danger">Bỏ cuộc</span>`;
    else if (sum.completed) statusBadge = `<span class="badge badge-emerald">Hoàn tất</span>`;
    else if (hasLive) statusBadge = `<span class="badge badge-danger"><i class="live-dot"></i>ĐANG ĐẤU</span>`;
    else if (sum.needsDecider) statusBadge = `<span class="badge badge-amber">🔥 Hòa 2-2 → Đơn QĐ</span>`;
    else if (sum.finishedCount > 0) statusBadge = `<span class="badge badge-cyan">Đang diễn ra</span>`;

    let subMatchesHtml = '';
    if (isTeamTie) {
      subMatchesHtml = MATCH_SLOTS.slice(0, 4).map((slot, idx) => {
        const m = tie.matches[idx];
        const isLiveSub = m.status === 'live';
        const sc = m.status === 'finished' || isLiveSub
          ? `<b style="${isLiveSub ? 'color:#f87171;' : ''}">${isLiveSub ? '🔴 ' : ''}${m.scoreA}-${m.scoreB}</b>`
          : '<span style="color:var(--text-muted)">—</span>';
        return `<div class="submatch-mini"><span>${esc(slot.shortLabel)}</span>${sc}</div>`;
      }).join('') + (sum.needsDecider ? `
        <div class="submatch-mini decider-mini">
          <span>🔥 Trận 5: Đơn QĐ (21đ Rally)</span>
          <b>${tie.matches[4].status === 'live' ? '🔴 ' : ''}${tie.matches[4].scoreA}-${tie.matches[4].scoreB}</b>
        </div>
      ` : '');
    } else if (tie.bestOf === 3) {
      subMatchesHtml = tie.matches.slice(0, 3).map((m, idx) => {
        const isLiveSub = m.status === 'live';
        const sc = m.status === 'finished' || isLiveSub ? `<b>${m.scoreA}-${m.scoreB}</b>` : '<span style="color:var(--text-muted)">—</span>';
        return `<div class="submatch-mini"><span>Ván ${idx + 1}</span>${sc}</div>`;
      }).join('');
    }

    const centerScoreStr = isTeamTie || tie.bestOf === 3
      ? `${sum.winsA} - ${sum.winsB}`
      : `${tie.matches?.[0]?.scoreA || 0} - ${tie.matches?.[0]?.scoreB || 0}`;

    let actionsHtml = '';
    if (auth.role === 'viewer') {
      actionsHtml = `
        <button class="btn btn-secondary btn-sm" data-watch-tie="${tie.id}" style="flex:1;">📋 Chi tiết tỷ số</button>
        <button class="btn btn-secondary btn-sm" data-watch-readonly-tie="${tie.id}">👁️ Sân 2.5D</button>
      `;
    } else if (auth.role === 'referee') {
      const canOfficiate = isTieAllowedForCurrentReferee(tie);
      if (canOfficiate) {
        actionsHtml = `
          <button class="btn btn-primary btn-sm" data-officiate="${tie.id}">⚖️ Bắt trận</button>
          ${isTeamTie ? `<button class="btn btn-secondary btn-sm" data-lineup="${tie.id}">📝 Đội hình</button>` : ''}
          <button class="btn btn-secondary btn-sm" data-copy-tie="${tie.id}">📋 Zalo</button>
        `;
      } else {
        actionsHtml = `
          <button class="btn btn-secondary btn-sm" data-watch-readonly-tie="${tie.id}" style="flex:1;">🔒 Sân khác • 👁️ Chỉ xem</button>
          <button class="btn btn-secondary btn-sm" data-copy-tie="${tie.id}">📋 Zalo</button>
        `;
      }
    } else {
      actionsHtml = `
        <button class="btn btn-primary btn-sm" data-officiate="${tie.id}">⚖️ Bắt trận</button>
        ${isTeamTie ? `<button class="btn btn-secondary btn-sm" data-lineup="${tie.id}">📝 Đội hình</button>` : ''}
        <button class="btn btn-secondary btn-sm" data-edit-tie="${tie.id}">✏️ Sân/TT</button>
        <button class="btn btn-secondary btn-sm" data-copy-tie="${tie.id}">📋 Zalo</button>
        <button class="btn btn-danger btn-sm" data-forfeit-tie="${tie.id}">🏳️ Bỏ cuộc</button>
        <button class="btn btn-secondary btn-sm" data-delete-tie="${tie.id}" title="Xóa cặp đấu">🗑️</button>
      `;
    }

    return `
      <article class="tie-card ${isCurrent ? 'is-active-tie' : ''}">
        <div class="tie-head">
          <span>${multiCat ? `[${esc(cat.shortLabel)}] ` : ''}${esc(tie.roundLabel)} • <b>${esc(tie.courtName)}</b>${isRefereeOrAdmin() && tie.refereeName ? ` • ${esc(tie.refereeName)}` : ''}</span>
          ${statusBadge}
        </div>
        <div class="tie-versus">
          <div class="tie-team-box">
            <span class="team-dot" style="background:${teamA.color}"></span>
            <span>${esc(teamA.shortName)}</span>
          </div>
          <div class="tie-big-score">${centerScoreStr}</div>
          <div class="tie-team-box right">
            <span>${esc(teamB.shortName)}</span>
            <span class="team-dot" style="background:${teamB.color}"></span>
          </div>
        </div>
        ${subMatchesHtml ? `<div class="submatch-mini-grid">${subMatchesHtml}</div>` : ''}
        <div class="tie-actions">${actionsHtml}</div>
      </article>
    `;
  };

  const renderCardsSlotHtml = (list) =>
    list.length
      ? `<div class="responsive-cards-grid ties-grid">${list.map(buildTieCardHtml).join('')}</div>`
      : `<div class="card" style="text-align:center; color:var(--text-secondary);">Không tìm thấy trận đấu phù hợp.</div>`;

  const bindScheduleCardsEvents = (rootEl) => {
    rootEl.querySelectorAll('[data-watch-tie]').forEach((b) => {
      b.addEventListener('click', () => {
        const tie = store.ties.find((t) => t.id === b.dataset.watchTie);
        if (tie) openSpectatorTieDetailModal(tie);
      });
    });

    rootEl.querySelectorAll('[data-officiate]').forEach((b) => {
      b.addEventListener('click', () => {
        const tie = store.ties.find((t) => t.id === b.dataset.officiate);
        if (!tie) return;
        if (!isTieAllowedForCurrentReferee(tie)) {
          SoundFX.fault();
          showToast(`🔒 Tài khoản của bạn chỉ bắt trận tại ${getLockedRefereeCourt()}!`);
          return;
        }
        prefs.activeTieId = tie.id;
        const sum = summarizeTie(tie);
        const liveIdx = tie.matches.findIndex((m) => m.status === 'live');
        const nextUnfin = tie.matches.findIndex((m, i) => (i < 4 || sum.needsDecider) && m.status !== 'finished');
        prefs.activeMatchIdx = liveIdx !== -1 ? liveIdx : (nextUnfin !== -1 ? nextUnfin : 0);
        saveLocalPrefs(prefs);
        switchTab('referee');
      });
    });

    rootEl.querySelectorAll('[data-watch-readonly-tie]').forEach((b) => {
      b.addEventListener('click', () => {
        const tie = store.ties.find((t) => t.id === b.dataset.watchReadonlyTie);
        if (tie) openQuickCourtWatchModal(tie);
      });
    });

    rootEl.querySelectorAll('[data-lineup]').forEach((b) => {
      b.addEventListener('click', () => {
        const tie = store.ties.find((t) => t.id === b.dataset.lineup);
        if (!tie) return;
        if (!isTieAllowedForCurrentReferee(tie)) {
          SoundFX.fault();
          showToast(`🔒 Tài khoản của bạn chỉ chỉnh đội hình tại ${getLockedRefereeCourt()}!`);
          return;
        }
        openLineupModal(tie);
      });
    });

    rootEl.querySelectorAll('[data-edit-tie]').forEach((b) => {
      b.addEventListener('click', () => {
        const tie = store.ties.find((t) => t.id === b.dataset.editTie);
        if (tie) openEditTieMetaModal(tie);
      });
    });

    rootEl.querySelectorAll('[data-copy-tie]').forEach((b) => {
      b.addEventListener('click', () => {
        const tie = store.ties.find((t) => t.id === b.dataset.copyTie);
        if (tie) copyText(buildTieReportText(tie), 'Đã sao chép kết quả Zalo!');
      });
    });

    rootEl.querySelectorAll('[data-forfeit-tie]').forEach((b) => {
      b.addEventListener('click', () => {
        const tie = store.ties.find((t) => t.id === b.dataset.forfeitTie);
        if (tie) openTeamForfeitModal(tie);
      });
    });

    rootEl.querySelectorAll('[data-delete-tie]').forEach((b) => {
      b.addEventListener('click', () => {
        const targetId = b.dataset.deleteTie;
        openConfirmModal({
          title: 'Xóa cặp đấu',
          message: 'Bạn có chắc chắn muốn xóa lượt đối đầu này khỏi lịch thi đấu?',
          confirmLabel: 'Xóa cặp đấu',
          danger: true,
          onConfirm: async () => {
            store.ties = store.ties.filter((t) => t.id !== targetId);
            if (prefs.activeTieId === targetId) {
              prefs.activeTieId = store.ties[0]?.id || null;
              saveLocalPrefs(prefs);
            }
            await commitFullState('Đã xóa cặp đấu');
            render();
          },
        });
      });
    });
  };

  const filtered = filterTiesList();

  mainEl.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">${Icons.paddle(19)} ${isAdmin() ? 'Quản Lý Lịch & Sân' : 'Lịch Thi Đấu'} (<span id="scheduleCountVal">${filtered.length}</span>)</h2>
      <div style="display:flex; gap:5px; flex-wrap:wrap;">
        ${isRefereeOrAdmin() ? `<button class="btn btn-secondary btn-sm" id="btnOpenLiveMonitorFromSched">📡 Theo dõi sân</button>` : ''}
        <button class="btn btn-secondary btn-sm" id="btnQuickBracketFromSched">${Icons.bracket(14)} Sơ đồ cây</button>
        ${isAdmin() ? `<button class="btn btn-primary btn-sm" id="btnAddTie">+ Tạo cặp</button>` : ''}
      </div>
    </div>

    ${renderCategorySwitcherHtml()}

    ${lockedCourt ? `
      <div class="ref-lock-banner" style="margin-bottom:2px;">
        <span>🔒 Bạn phụ trách cố định <b>${esc(lockedCourt)}</b> — Các sân khác chỉ xem</span>
        <button class="btn btn-secondary btn-sm" id="btnFilterMyCourtQuick" style="padding:3px 8px; font-size:10.5px;">🎯 Chỉ ${esc(lockedCourt)}</button>
      </div>
    ` : ''}

    <div class="schedule-toolbar">
      <div class="filter-pills">
        <button class="pill-tab ${scheduleFilter === 'all' ? 'active' : ''}" data-filter="all">Tất cả</button>
        ${lockedCourt ? `<button class="pill-tab ${scheduleFilter === 'mycourt' ? 'active' : ''}" data-filter="mycourt">🎯 ${esc(lockedCourt)}</button>` : ''}
        <button class="pill-tab ${scheduleFilter === 'live' ? 'active' : ''}" data-filter="live">🔴 Đang đấu</button>
        <button class="pill-tab ${scheduleFilter === 'group' ? 'active' : ''}" data-filter="group">Vòng bảng</button>
        <button class="pill-tab ${scheduleFilter === 'knockout' ? 'active' : ''}" data-filter="knockout">Loại TT</button>
      </div>

      <div class="schedule-search-row">
        <input id="inputScheduleSearch" type="search" class="form-input" style="padding:7px 10px; font-size:12.5px;" value="${esc(scheduleSearchQuery)}" placeholder="🔍 Tìm tên VĐV, đội hoặc sân..." />
        <select id="selectTeamFilter" class="form-select" style="padding:7px 10px; font-size:12.5px;">
          ${teamFilterOpts}
        </select>
      </div>
    </div>

    <div id="scheduleCardsSlot">${renderCardsSlotHtml(filtered)}</div>
  `;

  bindCategorySwitcher(mainEl);
  const slotEl = document.getElementById('scheduleCardsSlot');
  if (slotEl) bindScheduleCardsEvents(slotEl);

  document.getElementById('inputScheduleSearch')?.addEventListener('input', (e) => {
    scheduleSearchQuery = e.target.value;
    const nextList = filterTiesList();
    const countEl = document.getElementById('scheduleCountVal');
    if (countEl) countEl.textContent = String(nextList.length);
    if (slotEl) {
      slotEl.innerHTML = renderCardsSlotHtml(nextList);
      bindScheduleCardsEvents(slotEl);
    }
  });

  document.getElementById('btnFilterMyCourtQuick')?.addEventListener('click', () => {
    scheduleFilter = scheduleFilter === 'mycourt' ? 'all' : 'mycourt';
    render();
  });
  document.getElementById('btnOpenLiveMonitorFromSched')?.addEventListener('click', openLiveMonitorModal);
  document.getElementById('btnAddTie')?.addEventListener('click', openCreateTieModal);
  document.getElementById('btnQuickBracketFromSched')?.addEventListener('click', () => {
    standingsSubTab = 'bracket';
    switchTab('standings');
  });
  document.getElementById('selectTeamFilter')?.addEventListener('change', (e) => {
    scheduleTeamFilter = e.target.value;
    render();
  });

  mainEl.querySelectorAll('[data-filter]').forEach((b) => {
    b.addEventListener('click', () => { scheduleFilter = b.dataset.filter; render(); });
  });
}

// ==================== VIEW: STANDINGS (ADAPTS BY ROLE!) ====================
async function generateSemiFinalsFromStandings() {
  const uniqueGroups = [...new Set(store.teams.map((t) => t.group))].sort();
  if (uniqueGroups.length < 2) {
    showToast('Cần ít nhất 2 bảng đấu để tạo Bán kết!');
    return;
  }
  const gA = computeGroupStandings(store.teams.filter((t) => t.group === uniqueGroups[0]), store.ties, store.drawOrder);
  const gB = computeGroupStandings(store.teams.filter((t) => t.group === uniqueGroups[1]), store.ties, store.drawOrder);
  if (gA.length < 2 || gB.length < 2) {
    showToast('Cần tối thiểu 2 đội ở mỗi bảng!');
    return;
  }
  const sf1 = createTie({
    stage: 'knockout',
    roundLabel: `Bán kết 1 (Nhất ${uniqueGroups[0]} vs Nhì ${uniqueGroups[1]})`,
    group: 'KO',
    courtName: 'Sân 1',
    teamAId: gA[0].team.id,
    teamBId: gB[1].team.id,
    teamA: gA[0].team,
    teamB: gB[1].team,
  });
  const sf2 = createTie({
    stage: 'knockout',
    roundLabel: `Bán kết 2 (Nhất ${uniqueGroups[1]} vs Nhì ${uniqueGroups[0]})`,
    group: 'KO',
    courtName: 'Sân 2',
    teamAId: gB[0].team.id,
    teamBId: gA[1].team.id,
    teamA: gB[0].team,
    teamB: gA[1].team,
  });
  store.ties.unshift(sf2, sf1);
  await commitFullState('Đã tạo 2 cặp Bán kết (Loại trực tiếp) từ BXH!');
  scheduleFilter = 'knockout';
  switchTab('schedule');
}

function renderStandingsView() {
  const activeCat = getActiveCategory();
  const multiCat = getCategoriesList().length > 1;
  const scopedTeams = multiCat
    ? store.teams.filter((t) => !t.categoryId || t.categoryId === activeCat.id)
    : store.teams;
  const uniqueGroups = [...new Set(scopedTeams.map((t) => t.group))].sort();

  const subTabsHtml = `
    ${renderCategorySwitcherHtml()}
    <div class="segmented-tabs">
      <button class="seg-btn ${standingsSubTab === 'table' ? 'active' : ''}" id="btnSubTabTable">
        ${Icons.trophy(16)} Bảng xếp hạng
      </button>
      <button class="seg-btn ${standingsSubTab === 'bracket' ? 'active' : ''}" id="btnSubTabBracket">
        ${Icons.bracket(16)} Sơ đồ cây
      </button>
    </div>
  `;

  if (standingsSubTab === 'bracket') {
    mainEl.innerHTML = `
      ${subTabsHtml}
      ${renderBracketView({
        store,
        canStartMatch: isRefereeOrAdmin(),
        seriesFilter: bracketSeriesFilter,
        categoryId: multiCat ? activeCat.id : null,
      })}
    `;

    bindCategorySwitcher(mainEl);
    document.getElementById('btnSubTabTable')?.addEventListener('click', () => { standingsSubTab = 'table'; render(); });
    document.getElementById('btnSubTabBracket')?.addEventListener('click', () => { standingsSubTab = 'bracket'; render(); });

    mainEl.querySelectorAll('[data-series-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        bracketSeriesFilter = btn.dataset.seriesFilter;
        render();
      });
    });

    mainEl.querySelectorAll('[data-start-bracket-tie]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const tie = store.ties.find((t) => t.id === btn.dataset.startBracketTie);
        if (tie) openStartBracketMatchModal(tie);
      });
    });

    mainEl.querySelectorAll('[data-bracket-tie]').forEach((nodeEl) => {
      nodeEl.addEventListener('click', () => {
        const tieId = nodeEl.dataset.bracketTie;
        const tie = store.ties.find((t) => t.id === tieId);
        if (!tie) return;
        const sum = summarizeTie(tie);
        const isLive = tie.matches.some((m) => m.status === 'live');
        if (isRefereeOrAdmin() && !isLive && !sum.completed && sum.finishedCount === 0) {
          openStartBracketMatchModal(tie);
          return;
        }
        if (!isRefereeOrAdmin()) {
          openSpectatorTieDetailModal(tie);
          return;
        }
        prefs.activeTieId = tie.id;
        const liveIdx = tie.matches.findIndex((m) => m.status === 'live');
        const nextUnfin = tie.matches.findIndex((m, i) => (i < 4 || sum.needsDecider) && m.status !== 'finished');
        prefs.activeMatchIdx = liveIdx !== -1 ? liveIdx : (nextUnfin !== -1 ? nextUnfin : 0);
        saveLocalPrefs(prefs);
        switchTab('referee');
      });
    });
    return;
  }

  const tablesHtml = uniqueGroups.map((g) => {
    const gTeams = scopedTeams.filter((t) => t.group === g);
    const rows = computeGroupStandings(gTeams, store.ties, store.drawOrder || {}, multiCat ? activeCat.id : null);

    return `
      <section class="card">
        <div class="section-header">
          <h3 class="section-title">${Icons.trophy(17)} Bảng ${esc(g)}</h3>
          ${isAdmin() ? `<button class="btn btn-secondary btn-sm" data-draw-group="${esc(g)}">🎲 Bốc thăm</button>` : `<span class="badge badge-amber">1-2: Serie A • 3-4: Serie B</span>`}
        </div>
        <div class="standings-table-wrap">
          <table class="standings-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Đội</th>
                <th>Tr</th>
                <th>T-H-B</th>
                <th>Hiệp</th>
                <th>Điểm</th>
                <th>ĐIỂM</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td><span class="rank-badge ${r.rank <= 4 ? `rank-${r.rank}` : ''}">${r.rank}</span></td>
                  <td>
                    <div style="display:flex; align-items:center; gap:6px; font-weight:800;">
                      <span class="team-dot" style="background:${r.team.color}"></span>
                      <span>${esc(r.team.shortName)}</span>
                    </div>
                    ${r.tieBreakNote ? `<span class="tiebreak-note">↳ ${esc(r.tieBreakNote)}</span>` : ''}
                  </td>
                  <td>${r.played}</td>
                  <td>${r.won}-${r.drawn}-${r.lost}${r.forfeited ? ` <span style="color:var(--accent-danger)">(BC:${r.forfeited})</span>` : ''}</td>
                  <td>${r.setDiff > 0 ? '+' : ''}${r.setDiff} <span style="font-size:10px; color:var(--text-muted)">(${r.setsWon}-${r.setsLost})</span></td>
                  <td>${r.ptsDiff > 0 ? '+' : ''}${r.ptsDiff}</td>
                  <td class="pts-cell">${r.tablePoints}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }).join('');

  mainEl.innerHTML = `
    ${subTabsHtml}

    <div class="section-header">
      <h2 class="section-title">${Icons.trophy(18)} Bảng Xếp Hạng Vòng Bảng</h2>
      ${isAdmin() && uniqueGroups.length >= 2 ? `<button class="btn btn-primary btn-sm" id="btnGenSemis">⚡ Tạo Bán kết</button>` : ''}
    </div>

    <div class="card" style="font-size:11.5px; color:var(--text-secondary); padding:9px 11px;">
      <b>Điều lệ V.2:</b> Thắng <b>3đ</b> • Hòa <b>2đ</b> • Thua <b>1đ</b> • Bỏ cuộc <b>0đ</b>.
      2 đội bằng điểm xét <b>Đối đầu trực tiếp</b>; ≥3 đội bằng điểm xét Mini-league (HS hiệp → HS điểm → Bốc thăm; tách còn 2 đội xét ngay Đối đầu trực tiếp).
    </div>

    ${tablesHtml ? `<div class="responsive-cards-grid standings-grid">${tablesHtml}</div>` : `<div class="card" style="text-align:center; color:var(--text-secondary);">Chưa có bảng đấu nào.</div>`}
  `;

  bindCategorySwitcher(mainEl);
  document.getElementById('btnSubTabTable')?.addEventListener('click', () => { standingsSubTab = 'table'; render(); });
  document.getElementById('btnSubTabBracket')?.addEventListener('click', () => { standingsSubTab = 'bracket'; render(); });

  if (isAdmin()) {
    mainEl.querySelectorAll('[data-draw-group]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const g = btn.dataset.drawGroup;
        const gTeams = store.teams.filter((t) => t.group === g);
        const shuffled = [...gTeams].sort(() => Math.random() - 0.5);
        store.drawOrder = store.drawOrder || {};
        shuffled.forEach((t, idx) => { store.drawOrder[t.id] = idx + 1; });
        await commitFullState(`Đã bốc thăm ngẫu nhiên thứ tự phụ Bảng ${g}!`);
        render();
      });
    });
    document.getElementById('btnGenSemis')?.addEventListener('click', generateSemiFinalsFromStandings);
  }
}

async function generateFinalAndThirdFromSemis() {
  const koTies = store.ties.filter((t) => t.stage === 'knockout');
  const sf1 = koTies.find((t) => (t.roundLabel || '').toLowerCase().includes('bán kết 1')) || koTies[0];
  const sf2 = koTies.find((t) => (t.roundLabel || '').toLowerCase().includes('bán kết 2')) || koTies[1];
  if (!sf1 || !sf2) {
    showToast('Cần có đủ 2 trận Bán kết trước!');
    return;
  }
  const s1 = summarizeTie(sf1);
  const s2 = summarizeTie(sf2);
  if (!s1.winner || !s2.winner) {
    showToast('Chờ cả 2 trận Bán kết hoàn tất để tạo Chung kết!');
    return;
  }
  const win1 = getTeam(s1.winner === 'A' ? sf1.teamAId : sf1.teamBId);
  const lose1 = getTeam(s1.winner === 'A' ? sf1.teamBId : sf1.teamAId);
  const win2 = getTeam(s2.winner === 'A' ? sf2.teamAId : sf2.teamBId);
  const lose2 = getTeam(s2.winner === 'A' ? sf2.teamBId : sf2.teamAId);

  const finalTie = createTie({
    stage: 'knockout',
    roundLabel: 'Chung kết',
    group: 'KO',
    courtName: 'Sân 1 (Trung tâm)',
    teamAId: win1.id,
    teamBId: win2.id,
    teamA: win1,
    teamB: win2,
  });
  const thirdTie = createTie({
    stage: 'knockout',
    roundLabel: 'Tranh Hạng 3',
    group: 'KO',
    courtName: 'Sân 2',
    teamAId: lose1.id,
    teamBId: lose2.id,
    teamA: lose1,
    teamB: lose2,
  });
  store.ties.unshift(finalTie, thirdTie);
  await commitFullState('Đã tạo trận Chung kết & Tranh Hạng 3 trên Sơ đồ cây!');
  render();
}

// ==================== VIEW: TEAMS & ATHLETES (ADMIN ONLY) ====================
function renderTeamsView() {
  if (!isAdmin()) {
    switchTab('live');
    return;
  }

  const activeCat = getActiveCategory();
  const multiCat = getCategoriesList().length > 1;
  const scopedTeams = multiCat
    ? store.teams.filter((t) => !t.categoryId || t.categoryId === activeCat.id)
    : store.teams;
  const unitLabel = activeCat.mode === 'singles' ? 'VĐV Đơn' : activeCat.mode === 'doubles' ? 'Cặp VĐV' : 'Đội CLB';

  const teamsHtml = scopedTeams.map((t) => {
    const mCount = t.players.filter((p) => p.gender === 'M').length;
    const fCount = t.players.filter((p) => p.gender === 'F').length;
    return `
      <article class="card">
        <div class="section-header">
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="team-dot" style="background:${t.color}; width:12px; height:12px;"></span>
            <div>
              <div style="font-weight:900; font-size:14px;">${esc(t.name)}</div>
              <div style="font-size:11.5px; color:var(--text-secondary);">Bảng ${esc(t.group)}${t.captain ? ` • ${esc(t.captain)}` : ''} • ${mCount} Nam, ${fCount} Nữ</div>
            </div>
          </div>
          <div style="display:flex; gap:5px;">
            <button class="btn btn-secondary btn-sm" data-edit-team="${t.id}">✏️ Sửa</button>
            <button class="btn btn-danger btn-sm" data-del-team="${t.id}">🗑️</button>
          </div>
        </div>
        <div class="player-chips">
          ${t.players.map((p) => `
            <span class="player-chip">
              <span class="gender-tag gender-${p.gender}">${p.gender === 'M' ? 'Nam' : 'Nữ'}</span>
              <span>${esc(p.name)}</span>
            </span>
          `).join('')}
        </div>
      </article>
    `;
  }).join('');

  mainEl.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">${Icons.teams(18)} ${esc(unitLabel)} — ${esc(activeCat.shortLabel)} (${scopedTeams.length})</h2>
      <button class="btn btn-primary btn-sm" id="btnNewTeam">+ Thêm ${esc(unitLabel)}</button>
    </div>

    ${renderCategorySwitcherHtml()}

    <div class="excel-quick-bar">
      <button class="btn btn-secondary btn-sm" id="btnTeamsDownloadTpl">📥 File mẫu Excel</button>
      <button class="btn btn-primary btn-sm" id="btnTeamsImportExcel">📤 Import Excel</button>
      <button class="btn btn-emerald btn-sm" id="btnTeamsExportExcel">📊 Xuất Excel</button>
    </div>

    ${teamsHtml ? `<div class="responsive-cards-grid teams-grid">${teamsHtml}</div>` : `<div class="card" style="text-align:center; color:var(--text-secondary);">Chưa có ${esc(unitLabel)} nào cho nội dung <b>${esc(activeCat.name)}</b>. Nhấn "+ Thêm ${esc(unitLabel)}" hoặc "📤 Import Excel" để nhập nhanh!</div>`}
  `;

  bindCategorySwitcher(mainEl);
  document.getElementById('btnTeamsDownloadTpl')?.addEventListener('click', handleDownloadExcelTemplate);
  document.getElementById('btnTeamsImportExcel')?.addEventListener('click', openExcelImportModal);
  document.getElementById('btnTeamsExportExcel')?.addEventListener('click', handleExportTournamentExcel);
  document.getElementById('btnNewTeam')?.addEventListener('click', () => openTeamEditorModal(null));
  mainEl.querySelectorAll('[data-edit-team]').forEach((b) => {
    b.addEventListener('click', () => {
      const team = store.teams.find((t) => t.id === b.dataset.editTeam);
      if (team) openTeamEditorModal(team);
    });
  });
  mainEl.querySelectorAll('[data-del-team]').forEach((b) => {
    b.addEventListener('click', () => {
      const teamId = b.dataset.delTeam;
      const tObj = getTeam(teamId);
      openConfirmModal({
        title: 'Xóa đội khỏi giải',
        message: `Bạn có chắc muốn xóa đội "${tObj.name}" khỏi danh sách giải đấu?`,
        confirmLabel: 'Xóa đội',
        danger: true,
        onConfirm: async () => {
          store.teams = store.teams.filter((t) => t.id !== teamId);
          await commitFullState('Đã xóa đội');
          render();
        },
      });
    });
  });
}

// ==================== VIEW: OFFICIAL REGULATIONS ====================
function renderRulesView() {
  const showcaseHtml = renderTournamentShowcaseHtml(false);
  mainEl.innerHTML = `
    ${showcaseHtml || `
      <section class="card" style="display:flex; align-items:center; gap:12px;">
        <img src="${esc(getTournamentLogo())}" alt="Logo Giải" style="width:60px; height:60px; border-radius:14px; border:2px solid var(--accent-tiger); object-fit:cover;" />
        <div>
          <h2 style="margin:0; font-size:15.5px; color:var(--accent-tiger);">ĐIỀU LỆ ${esc(store.tournamentName)}</h2>
          <p style="margin:3px 0 0; font-size:12px; color:var(--text-secondary);">
            Luật Pickleball theo QĐ số 494/QĐ-TDTTVN (26/5/2025) • ${esc(store.ballInfo || 'Bóng thi đấu BTC công bố')}.
          </p>
        </div>
      </section>
    `}

    <div class="responsive-cards-grid rules-grid">
    <section class="card">
      <div style="font-size:12px; color:var(--text-secondary); margin-bottom:6px;">
        ⚖️ Áp dụng Luật Pickleball theo QĐ số 494/QĐ-TDTTVN (26/5/2025) • Bóng thi đấu: <b style="color:var(--text-primary);">${esc(store.ballInfo || 'BTC công bố')}</b>
      </div>
      <h3 class="section-title">V.1. Thể thức thi đấu đồng đội (4 trận đôi)</h3>
      <ul class="reg-list">
        <li>Mỗi lượt đối đầu gồm <span class="reg-highlight">04 trận đôi</span>: <b>Trận 1: Đôi Nữ</b> → <b>Trận 2: Đôi Nam</b> → <b>Trận 3: Đôi Nam Nữ 1</b> → <b>Trận 4: Đôi Nam Nữ 2</b>.</li>
        <li>Mỗi VĐV được đăng ký <span class="reg-highlight">tối đa không quá 02 trận</span>.</li>
        <li><b>Vòng bảng:</b> 04 trận đôi, mỗi trận <span class="reg-highlight">chạm 15 điểm, 08 điểm đổi sân</span>.</li>
        <li><b>Vòng loại trực tiếp:</b> 04 trận đôi, chạm 15 điểm, 08 điểm đổi sân (hòa <span class="reg-highlight">14-14</span> thắng cách biệt 2 điểm, <span class="reg-highlight">tối đa 18 điểm</span>).</li>
        <li><b>Trận Đơn quyết định (khi hòa 2-2 ở Loại trực tiếp):</b> <span class="reg-highlight">21 điểm ăn điểm trực tiếp (Rally Scoring)</span>, Nam gặp Nam, Nữ gặp Nữ, <span class="reg-highlight">mỗi cặp 04 điểm, 11 điểm đổi sân</span>.</li>
      </ul>
    </section>

    <section class="card">
      <h3 class="section-title">V.2. Cách tính điểm & Xếp hạng Vòng bảng</h3>
      <ul class="reg-list">
        <li><b>Thắng trận:</b> <span class="reg-highlight">03 điểm</span> | <b>Hòa (2-2):</b> <span class="reg-highlight">02 điểm</span> | <b>Thua:</b> <span class="reg-highlight">01 điểm</span> | <b>Bỏ cuộc:</b> <span class="reg-highlight">0 điểm</span>.</li>
        <li>Đôi bỏ cuộc tính thua <b>0-15</b>; Đội bỏ cuộc tính thua <b>0-4</b> (4 trận 0-15).</li>
        <li><b>2 đội bằng điểm:</b> Xét kết quả <b>đối đầu trực tiếp</b>.</li>
        <li><b>≥ 3 đội bằng điểm</b> (chỉ xét kết quả trực tiếp giữa nhóm các đội bằng điểm nhau):
          <br>1. Hiệu số hiệp thắng – hiệp thua • 2. Hiệu số điểm thắng – điểm thua • 3. Bốc thăm.
          <br><span class="reg-highlight">Quy tắc đặc biệt:</span> Nếu tách chỉ số phụ còn lại 02 đội bằng nhau → bỏ qua các chỉ số phụ tiếp theo và xét ngay <b>đối đầu trực tiếp</b> giữa 2 đội đó.
        </li>
      </ul>
    </section>

    <section class="card">
      <h3 class="section-title">VII. Hướng dẫn xem Sân 2.5D chuẩn QĐ 494</h3>
      <ul class="reg-list">
        <li><b>Chấm vàng phát sáng (GIAO #1/#2):</b> VĐV đang giao bóng từ ô Chẵn (Phải) hoặc Lẻ (Trái).</li>
        <li><b>Chấm xanh cyan phát sáng (ĐỠ BÓNG):</b> VĐV đỡ bóng đứng chéo sân đối diện.</li>
        <li><b>Khởi đầu trận đôi:</b> Đọc tỷ số <span class="reg-highlight">0 - 0 - 2</span> (đội giao đầu có 1 lượt giao trước khi Side-Out).</li>
      </ul>
    </section>
    </div>
  `;
  bindLightboxTriggers(mainEl);
}

// ==================== MODALS (TIMER, COIN, FORFEIT, LINEUP, TIE, TEAM) ====================
function openTimerModal(tie, mIdx) {
  const match = tie.matches[mIdx];
  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  let remaining = 60;

  const drawTimer = () => {
    const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
    const secs = String(remaining % 60).padStart(2, '0');
    const el = document.getElementById('liveTimerVal');
    if (el) el.textContent = `${mins}:${secs}`;
  };

  const startCountdown = (seconds) => {
    clearInterval(timerInterval);
    remaining = seconds;
    drawTimer();
    timerInterval = setInterval(() => {
      remaining -= 1;
      drawTimer();
      if (remaining <= 0) {
        clearInterval(timerInterval);
        SoundFX.whistle();
        showToast('⏰ Hết giờ! Mời VĐV vào sân!');
      }
    }, 1000);
  };

  openModal(`
    <div class="modal-header">
      <h3>${Icons.timer(18)} Đồng Hồ Trọng Tài & Hội Ý</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <div class="timer-display" id="liveTimerVal">01:00</div>
    <div class="form-row">
      <button class="btn btn-primary" id="btnToA" ${(match.timeoutsLeft.A || 0) <= 0 ? 'disabled' : ''}>
        Hội ý ${esc(teamA.shortName)} (còn ${match.timeoutsLeft.A})
      </button>
      <button class="btn btn-primary" id="btnToB" ${(match.timeoutsLeft.B || 0) <= 0 ? 'disabled' : ''}>
        Hội ý ${esc(teamB.shortName)} (còn ${match.timeoutsLeft.B})
      </button>
    </div>
    <div class="form-row">
      <button class="btn btn-secondary" id="btnTimer10s">⚡ 10 giây giao bóng</button>
      <button class="btn btn-secondary" id="btnTimer60s">⏱️ 60s chuẩn</button>
    </div>
    <div class="form-row">
      <button class="btn btn-emerald" id="btnWhistleNow">📣 Thổi còi</button>
      <button class="btn btn-danger" id="btnStopTimer">⏹ Dừng</button>
    </div>
  `);

  document.getElementById('btnToA')?.addEventListener('click', async () => {
    tie.matches[mIdx] = callTimeout(tie.matches[mIdx], 'A');
    SoundFX.whistle();
    startCountdown(60);
    document.getElementById('btnToA').disabled = true;
    await commitMatchChange(tie, mIdx);
    showToast(`${teamA.shortName} xin hội ý 60 giây`);
  });

  document.getElementById('btnToB')?.addEventListener('click', async () => {
    tie.matches[mIdx] = callTimeout(tie.matches[mIdx], 'B');
    SoundFX.whistle();
    startCountdown(60);
    document.getElementById('btnToB').disabled = true;
    await commitMatchChange(tie, mIdx);
    showToast(`${teamB.shortName} xin hội ý 60 giây`);
  });

  document.getElementById('btnTimer10s')?.addEventListener('click', () => startCountdown(10));
  document.getElementById('btnTimer60s')?.addEventListener('click', () => startCountdown(60));
  document.getElementById('btnWhistleNow')?.addEventListener('click', () => SoundFX.whistle());
  document.getElementById('btnStopTimer')?.addEventListener('click', () => clearInterval(timerInterval));
}

function openCoinTossModal(tie, mIdx) {
  if (!isTieAllowedForCurrentReferee(tie)) {
    showToast(`🔒 Bạn chỉ được thao tác trên ${getLockedRefereeCourt()}!`);
    return;
  }
  const m = tie.matches[mIdx];
  if (m.status !== 'ready' || m.scoreA > 0 || m.scoreB > 0) {
    showToast('Đã vào thi đấu — Đã khóa tung xu & chọn người giao/đỡ!');
    return;
  }
  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);

  // State machine for official Pickleball coin toss
  // phase: 'ready' | 'spinning' | 'winner_pick' | 'loser_pick' | 'confirm'
  let phase = 'ready';
  let tigerTeam = 'A'; // Which team holds the Tiger Logo face (the other holds Pickleball face)
  let landedFace = 'tiger'; // 'tiger' | 'ball'
  let winnerKey = null; // 'A' | 'B'
  let loserKey = null;
  let winnerChoice = null; // 'serve' | 'left' | 'right'
  let chosenLeftTeam = tie.matches[mIdx].leftSideTeam || 'A';
  let chosenServingTeam = tie.matches[mIdx].servingTeam || 'A';

  const getTeamObj = (k) => (k === 'A' ? teamA : teamB);

  const renderCoinModal = () => {
    const ballTeam = tigerTeam === 'A' ? 'B' : 'A';
    const winnerObj = winnerKey ? getTeamObj(winnerKey) : null;
    const loserObj = loserKey ? getTeamObj(loserKey) : null;

    let coinClass = '';
    if (phase === 'spinning') {
      coinClass = landedFace === 'tiger' ? 'spinning-tiger' : 'spinning-ball';
    } else if (phase !== 'ready' && landedFace === 'ball') {
      coinClass = 'show-ball';
    }

    let stepContentHtml = '';
    if (phase === 'ready') {
      stepContentHtml = `
        <div class="coin-step-box">
          <div style="font-size:12px; color:var(--text-secondary); text-align:center;">
            Phân mặt đồng xu trước khi tung (nhấn nút giữa để đổi mặt):
          </div>
          <div class="coin-mapping-row">
            <div class="coin-team-pill">
              <div style="font-size:10px; color:var(--accent-gold);">MẶT HỔ BÍNH DẦN</div>
              <div style="color:${getTeamObj(tigerTeam).color}; margin-top:2px;">${esc(getTeamObj(tigerTeam).shortName)}</div>
            </div>
            <button class="btn btn-secondary btn-sm" id="btnSwapCoinFace" title="Đổi mặt chọn">${Icons.swap(15)}</button>
            <div class="coin-team-pill">
              <div style="font-size:10px; color:var(--accent-cyan);">MẶT BÓNG PICK</div>
              <div style="color:${getTeamObj(ballTeam).color}; margin-top:2px;">${esc(getTeamObj(ballTeam).shortName)}</div>
            </div>
          </div>
          <button class="btn btn-primary" id="btnSpinTigerCoin" style="padding:12px; font-size:14.5px;">
            ${Icons.coin(18)} TUNG ĐỒNG XU CON HỔ
          </button>
        </div>
      `;
    } else if (phase === 'spinning') {
      stepContentHtml = `
        <div class="coin-step-box" style="text-align:center; padding:16px;">
          <div style="font-size:14px; font-weight:900; color:var(--accent-gold);">Đang tung đồng xu Hổ Bính Dần...</div>
          <div style="font-size:11.5px; color:var(--text-secondary);">Đội thắng sẽ được quyền chọn trước!</div>
        </div>
      `;
    } else if (phase === 'winner_pick') {
      stepContentHtml = `
        <div class="coin-step-box">
          <div style="text-align:center;">
            <span class="badge badge-amber">KẾT QUẢ: ${landedFace === 'tiger' ? 'MẶT HỔ BÍNH DẦN' : 'MẶT BÓNG PICKLEBALL'}</span>
            <div style="font-size:16px; font-weight:950; color:${winnerObj.color}; margin-top:6px;">
              ${esc(winnerObj.shortName)} THẮNG TUNG XU — CHỌN TRƯỚC!
            </div>
            <div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">
              Bước 1/2: Chọn <b>Giao bóng trước</b> hoặc chọn <b>Sân Trái / Sân Phải</b>:
            </div>
          </div>
          <div class="coin-choice-grid-3">
            <button class="coin-choice-btn" id="btnPickLeft">
              <span style="font-size:18px;">⬅️</span>
              <span>Chọn Sân Trái</span>
            </button>
            <button class="coin-choice-btn" id="btnPickBall" style="border-color:rgba(251,191,36,0.55);">
              <span style="color:var(--accent-gold);">${Icons.pickleball(22)}</span>
              <span>Chọn Bóng (Giao trước)</span>
            </button>
            <button class="coin-choice-btn" id="btnPickRight">
              <span style="font-size:18px;">➡️</span>
              <span>Chọn Sân Phải</span>
            </button>
          </div>
          <button class="btn btn-secondary btn-sm" id="btnRetossCoin">🔄 Tung lại đồng xu</button>
        </div>
      `;
    } else if (phase === 'loser_pick') {
      const winnerPickedCourt = winnerChoice === 'left' || winnerChoice === 'right';
      stepContentHtml = `
        <div class="coin-step-box">
          <div style="text-align:center;">
            <span class="badge badge-emerald">
              ${esc(winnerObj.shortName)} đã chọn: ${winnerChoice === 'serve' ? 'Giao bóng trước' : winnerChoice === 'left' ? 'Sân Trái' : 'Sân Phải'}
            </span>
            <div style="font-size:15px; font-weight:900; color:${loserObj.color}; margin-top:6px;">
              Bước 2/2: ${esc(loserObj.shortName)} chọn phần còn lại
            </div>
          </div>
          ${winnerPickedCourt ? `
            <div class="form-row">
              <button class="coin-choice-btn" id="btnLoserServe" style="border-color:rgba(251,191,36,0.55);">
                <span style="color:var(--accent-gold);">${Icons.pickleball(22)}</span>
                <span>${esc(loserObj.shortName)} Giao trước</span>
              </button>
              <button class="coin-choice-btn" id="btnLoserReceive">
                <span style="color:var(--accent-cyan);">${Icons.paddle(22)}</span>
                <span>${esc(loserObj.shortName)} Đỡ trước</span>
              </button>
            </div>
          ` : `
            <div class="form-row">
              <button class="coin-choice-btn" id="btnLoserLeft">
                <span style="font-size:18px;">⬅️</span>
                <span>${esc(loserObj.shortName)} Sân Trái</span>
              </button>
              <button class="coin-choice-btn" id="btnLoserRight">
                <span style="font-size:18px;">➡️</span>
                <span>${esc(loserObj.shortName)} Sân Phải</span>
              </button>
            </div>
          `}
          <button class="btn btn-secondary btn-sm" id="btnBackWinnerPick">← Chọn lại cho ${esc(winnerObj.shortName)}</button>
        </div>
      `;
    } else if (phase === 'confirm') {
      const leftTeamObj = getTeamObj(chosenLeftTeam);
      const rightTeamObj = getTeamObj(chosenLeftTeam === 'A' ? 'B' : 'A');
      const serveTeamObj = getTeamObj(chosenServingTeam);
      stepContentHtml = `
        <div class="coin-step-box">
          <div style="text-align:center; font-size:13.5px; font-weight:900; color:var(--accent-emerald);">
            ✅ Hoàn tất chọn sân & quyền giao bóng!
          </div>
          <div class="coin-summary-bar">
            <div>⬅️ Sân Trái: <span style="color:${leftTeamObj.color}">${esc(leftTeamObj.shortName)}</span></div>
            <div style="text-align:right;">Sân Phải: <span style="color:${rightTeamObj.color}">${esc(rightTeamObj.shortName)}</span> ➡️</div>
          </div>
          <div style="text-align:center; padding:8px; border-radius:10px; background:rgba(245,158,11,0.16); border:1px solid rgba(251,191,36,0.45); font-size:12.5px; font-weight:900;">
            ${Icons.pickleball(16)} Giao bóng trước (0-0-2): <span style="color:${serveTeamObj.color}">${esc(serveTeamObj.shortName)}</span>
          </div>
          <div class="form-row">
            <button class="btn btn-secondary btn-sm" id="btnBackWinnerPick">← Sửa lại</button>
            <button class="btn btn-emerald" id="btnApplyCoinResult">Áp dụng lên Sân 2.5D</button>
          </div>
        </div>
      `;
    }

    openModal(`
      <div class="modal-header">
        <h3>${Icons.coin(20)} Bốc Thăm Đồng Xu Hổ Bính Dần</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>

      <div class="coin-modal-grid">
        <div class="coin-stage">
          <div class="coin-3d-viewport">
            <div class="tiger-coin-3d ${coinClass}" id="tigerCoin3D">
              <div class="coin-face coin-face-front">
                <img src="${esc(getTournamentLogo())}" alt="Mặt Logo Giải" />
              </div>
              <div class="coin-face coin-face-back">
                ${Icons.pickleball(44)}
                <span class="coin-back-title">BÍNH DẦN</span>
              </div>
            </div>
          </div>
          <div style="font-size:11px; font-weight:800; color:var(--text-secondary); text-align:center;">
            Mặt trước: Logo Hổ • Mặt sau: Bóng Pickleball
          </div>
        </div>

        ${stepContentHtml}
      </div>
    `, 'modal-wide-landscape');

    // Bind handlers per phase
    document.getElementById('btnSwapCoinFace')?.addEventListener('click', () => {
      tigerTeam = tigerTeam === 'A' ? 'B' : 'A';
      SoundFX.undo();
      renderCoinModal();
    });

    document.getElementById('btnSpinTigerCoin')?.addEventListener('click', () => {
      landedFace = Math.random() < 0.5 ? 'tiger' : 'ball';
      winnerKey = landedFace === 'tiger' ? tigerTeam : (tigerTeam === 'A' ? 'B' : 'A');
      loserKey = winnerKey === 'A' ? 'B' : 'A';
      phase = 'spinning';
      SoundFX.coinSpin();
      renderCoinModal();

      setTimeout(() => {
        if (modalRoot.classList.contains('hidden')) return;
        phase = 'winner_pick';
        SoundFX.coinLand();
        renderCoinModal();
      }, 1260);
    });

    document.getElementById('btnRetossCoin')?.addEventListener('click', () => {
      phase = 'ready';
      winnerChoice = null;
      renderCoinModal();
    });

    document.getElementById('btnBackWinnerPick')?.addEventListener('click', () => {
      phase = 'winner_pick';
      winnerChoice = null;
      renderCoinModal();
    });

    // Step 2: Winner picks first
    document.getElementById('btnPickBall')?.addEventListener('click', () => {
      winnerChoice = 'serve';
      chosenServingTeam = winnerKey;
      phase = 'loser_pick';
      SoundFX.point();
      renderCoinModal();
    });

    document.getElementById('btnPickLeft')?.addEventListener('click', () => {
      winnerChoice = 'left';
      chosenLeftTeam = winnerKey;
      phase = 'loser_pick';
      SoundFX.point();
      renderCoinModal();
    });

    document.getElementById('btnPickRight')?.addEventListener('click', () => {
      winnerChoice = 'right';
      chosenLeftTeam = loserKey; // Winner on Right => Loser on Left
      phase = 'loser_pick';
      SoundFX.point();
      renderCoinModal();
    });

    // Step 3: Loser picks remaining right
    document.getElementById('btnLoserServe')?.addEventListener('click', () => {
      chosenServingTeam = loserKey;
      phase = 'confirm';
      SoundFX.point();
      renderCoinModal();
    });

    document.getElementById('btnLoserReceive')?.addEventListener('click', () => {
      chosenServingTeam = winnerKey;
      phase = 'confirm';
      SoundFX.point();
      renderCoinModal();
    });

    document.getElementById('btnLoserLeft')?.addEventListener('click', () => {
      chosenLeftTeam = loserKey;
      phase = 'confirm';
      SoundFX.point();
      renderCoinModal();
    });

    document.getElementById('btnLoserRight')?.addEventListener('click', () => {
      chosenLeftTeam = winnerKey; // Loser on Right => Winner on Left
      phase = 'confirm';
      SoundFX.point();
      renderCoinModal();
    });

    document.getElementById('btnApplyCoinResult')?.addEventListener('click', async () => {
      let nextMatch = tie.matches[mIdx];
      nextMatch = {
        ...nextMatch,
        leftSideTeam: chosenLeftTeam,
      };
      if (nextMatch.scoreA === 0 && nextMatch.scoreB === 0) {
        nextMatch = setStartingServer(nextMatch, chosenServingTeam);
      } else {
        nextMatch.servingTeam = chosenServingTeam;
      }
      nextMatch.events = [
        {
          time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          type: 'setup',
          callout: getScoreCallout(nextMatch),
          text: `Tung xu Hổ: ${getTeamObj(winnerKey).shortName} thắng • Sân trái: ${getTeamObj(chosenLeftTeam).shortName} • Giao trước: ${getTeamObj(chosenServingTeam).shortName}`,
        },
        ...(nextMatch.events || []),
      ];
      tie.matches[mIdx] = nextMatch;
      SoundFX.whistle();
      closeModal();
      render();
      await commitMatchChange(tie, mIdx);
      showToast(`Đã áp dụng tung xu: ${getTeamObj(chosenServingTeam).shortName} giao trước!`);
    });
  };

  renderCoinModal();
}

function openForfeitModal(tie, mIdx) {
  if (!isTieAllowedForCurrentReferee(tie)) {
    showToast(`🔒 Bạn chỉ được thao tác trên ${getLockedRefereeCourt()}!`);
    return;
  }
  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  const pts = mIdx === 4 ? 21 : 15;

  openModal(`
    <div class="modal-header">
      <h3>${Icons.flag(18)} Xử Thắng Bỏ Cuộc (${pts}-0)</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <p style="margin:0; font-size:13px; color:var(--text-secondary);">
      Điều lệ mục V.2: Đôi gặp đôi bỏ cuộc được tính thắng <b>${pts}-0</b>. Chọn đôi bỏ cuộc:
    </p>
    <div class="form-row">
      <button class="btn btn-danger" id="btnForfeitA">${esc(teamA.shortName)} bỏ cuộc</button>
      <button class="btn btn-danger" id="btnForfeitB">${esc(teamB.shortName)} bỏ cuộc</button>
    </div>
  `);

  document.getElementById('btnForfeitA')?.addEventListener('click', async () => {
    tie.matches[mIdx] = declareForfeit(tie.matches[mIdx], 'A');
    SoundFX.whistle();
    closeModal();
    render();
    await commitMatchChange(tie, mIdx);
    showToast(`Đã xử ${teamB.shortName} thắng ${pts}-0`);
    await checkAndRunAutoProgression();
  });

  document.getElementById('btnForfeitB')?.addEventListener('click', async () => {
    tie.matches[mIdx] = declareForfeit(tie.matches[mIdx], 'B');
    SoundFX.whistle();
    closeModal();
    render();
    await commitMatchChange(tie, mIdx);
    showToast(`Đã xử ${teamA.shortName} thắng ${pts}-0`);
    await checkAndRunAutoProgression();
  });
}

function openLineupModal(tie) {
  if (!isTieAllowedForCurrentReferee(tie)) {
    showToast(`🔒 Bạn chỉ được chỉnh đội hình trên ${getLockedRefereeCourt()}!`);
    return;
  }
  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);

  const draftA = JSON.parse(JSON.stringify(tie.lineupA));
  const draftB = JSON.parse(JSON.stringify(tie.lineupB));
  const draftSinglesA = JSON.parse(JSON.stringify(tie.singlesOrderA || []));
  const draftSinglesB = JSON.parse(JSON.stringify(tie.singlesOrderB || []));
  // Sequential Club-by-Club Wizard: step = 1 (CLB A) -> step = 2 (CLB B)
  let step = 1;

  const renderModalBody = () => {
    const isStep1 = step === 1;
    const team = isStep1 ? teamA : teamB;
    const draft = isStep1 ? draftA : draftB;
    const singlesDraft = isStep1 ? draftSinglesA : draftSinglesB;
    const val = validateTeamLineup(draft, team.players);

    const buildPlayerOptions = (gender, selectedId) => {
      const filtered = team.players.filter((p) => !gender || p.gender === gender);
      return `<option value="">-- Chọn VĐV --</option>` + filtered.map((p) => {
        const used = val.counts[p.id] || 0;
        const tag = used >= 2 ? ` [${used}/2 MAX]` : ` [${used}/2]`;
        return `<option value="${p.id}" ${p.id === selectedId ? 'selected' : ''}>${esc(p.name)} (${p.gender === 'M' ? 'Nam' : 'Nữ'})${tag}</option>`;
      }).join('');
    };

    const doublesRows = MATCH_SLOTS.slice(0, 4).map((slot, idx) => {
      const [g1, g2] = slot.genderRule;
      return `
        <div class="card" style="padding:9px;">
          <div style="font-size:12px; font-weight:800; margin-bottom:6px; color:var(--accent-tiger);">${esc(slot.label)}</div>
          <div class="form-row">
            <select class="form-select" data-slot="${idx}" data-pos="0">${buildPlayerOptions(g1, draft[idx]?.[0] || '')}</select>
            <select class="form-select" data-slot="${idx}" data-pos="1">${buildPlayerOptions(g2, draft[idx]?.[1] || '')}</select>
          </div>
        </div>
      `;
    }).join('');

    const singlesSection = tie.stage === 'knockout' ? `
      <div class="card" style="padding:10px; border-color:rgba(251,191,36,0.45);">
        <div style="font-size:12px; font-weight:800; color:var(--accent-gold); margin-bottom:6px;">
          Thứ tự Đơn QĐ 21đ của ${esc(team.shortName)} (mỗi cặp 4đ, Nam-Nam / Nữ-Nữ)
        </div>
        ${[0, 1, 2, 3].map((i) => {
          const reqGender = i % 2 === 0 ? 'M' : 'F';
          const currId = singlesDraft[i]?.id || '';
          const opts = team.players.filter((p) => p.gender === reqGender).map((p) =>
            `<option value="${p.id}" ${p.id === currId ? 'selected' : ''}>${esc(p.name)}</option>`
          ).join('');
          return `
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;">
              <span class="badge ${reqGender === 'M' ? 'badge-cyan' : 'badge-amber'}" style="min-width:72px; justify-content:center;">Lượt ${i + 1} (${reqGender === 'M' ? 'Nam' : 'Nữ'})</span>
              <select class="form-select" data-singles-idx="${i}">${opts}</select>
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    openModal(`
      <div class="modal-header">
        <h3>${Icons.teams(18)} Đăng Ký Đội Hình — Bước ${step}/2</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>

      <!-- 2-Step Club-by-Club Progress Bar -->
      <div class="wizard-stepper">
        <div class="wizard-step-pill ${isStep1 ? 'active' : 'done'}">
          <span>${isStep1 ? '1.' : '✓'} ${esc(teamA.shortName)}</span>
        </div>
        <span class="wizard-step-arrow">→</span>
        <div class="wizard-step-pill ${!isStep1 ? 'active' : ''}">
          <span>2. ${esc(teamB.shortName)}</span>
        </div>
      </div>

      <div style="display:flex; align-items:center; gap:8px; padding:6px 10px; border-radius:10px; background:var(--bg-card); border-left:4px solid ${team.color};">
        <div style="min-width:0;">
          <div style="font-size:13.5px; font-weight:900; color:${team.color};">${esc(team.name)}</div>
          <div style="font-size:11px; color:var(--text-secondary);">Đăng ký 4 trận đôi (mỗi VĐV tối đa 02 trận)${tie.stage === 'knockout' ? ' & thứ tự Đơn QĐ' : ''}</div>
        </div>
      </div>

      <div class="validation-box ${val.valid ? 'ok' : 'error'}">
        ${val.valid
          ? `✅ Đội hình ${esc(team.shortName)} hợp lệ (tối đa 02 trận đôi / VĐV)`
          : '⚠️ Vi phạm Điều lệ:<br>' + val.errors.map(esc).join('<br>')}
      </div>

      ${doublesRows}
      ${singlesSection}

      ${isStep1 ? `
        <button class="btn btn-primary" id="btnNextClubLineup" ${!val.valid ? 'disabled' : ''}>
          Hoàn tất ${esc(teamA.shortName)} → Sang ${esc(teamB.shortName)}
        </button>
      ` : `
        <div class="form-row">
          <button class="btn btn-secondary" id="btnBackClubALineup">← Sửa ${esc(teamA.shortName)}</button>
          <button class="btn btn-emerald" id="btnSaveLineup" ${!val.valid ? 'disabled' : ''}>💾 Lưu đội hình 2 CLB</button>
        </div>
      `}
    `);

    modalRoot.querySelectorAll('[data-slot]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        draft[Number(sel.dataset.slot)][Number(sel.dataset.pos)] = e.target.value || null;
        renderModalBody();
      });
    });

    modalRoot.querySelectorAll('[data-singles-idx]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const p = team.players.find((pl) => pl.id === e.target.value);
        if (p) singlesDraft[Number(sel.dataset.singlesIdx)] = { id: p.id, name: p.name, gender: p.gender };
      });
    });

    document.getElementById('btnNextClubLineup')?.addEventListener('click', () => {
      if (!val.valid) return;
      SoundFX.point();
      step = 2;
      renderModalBody();
      const sheet = modalRoot.querySelector('.modal-sheet');
      if (sheet) sheet.scrollTop = 0;
    });

    document.getElementById('btnBackClubALineup')?.addEventListener('click', () => {
      step = 1;
      renderModalBody();
      const sheet = modalRoot.querySelector('.modal-sheet');
      if (sheet) sheet.scrollTop = 0;
    });

    document.getElementById('btnSaveLineup')?.addEventListener('click', async () => {
      const valA = validateTeamLineup(draftA, teamA.players);
      const valB = validateTeamLineup(draftB, teamB.players);
      if (!valA.valid || !valB.valid) {
        showToast('Vui lòng kiểm tra lại lỗi đăng ký đội hình (tối đa 2 trận/VĐV)!');
        return;
      }

      tie.lineupA = draftA;
      tie.lineupB = draftB;
      tie.singlesOrderA = draftSinglesA;
      tie.singlesOrderB = draftSinglesB;

      const nameOf = (t, pid, fb) => t.players.find((p) => p.id === pid)?.name || fb;
      for (let i = 0; i < 4; i++) {
        tie.matches[i].playersA = [
          nameOf(teamA, draftA[i][0], `${teamA.shortName} 1`),
          nameOf(teamA, draftA[i][1], `${teamA.shortName} 2`),
        ];
        tie.matches[i].playersB = [
          nameOf(teamB, draftB[i][0], `${teamB.shortName} 1`),
          nameOf(teamB, draftB[i][1], `${teamB.shortName} 2`),
        ];
      }
      tie.matches[4].singlesOrderA = draftSinglesA;
      tie.matches[4].singlesOrderB = draftSinglesB;

      closeModal();
      render();
      await commitLineupChange(tie);
      showToast(`Đã lưu đội hình ${teamA.shortName} & ${teamB.shortName} lên sân 2.5D!`);
    });
  };

  renderModalBody();
}

function openTournamentMediaModal() {
  const info = JSON.parse(JSON.stringify(getTournamentInfo()));
  let tourName = store.tournamentName || 'GIẢI BÍNH DẦN PICKLEBALL';
  let ballInfo = store.ballInfo || '';
  let activeMediaTab = 'info'; // 'info' | 'images'

  const draw = () => {
    openModal(`
      <div class="modal-header">
        <h3>🖼️ Thông Tin & Hình Ảnh Giải Đấu</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>

      <div class="pill-tabs" style="margin-bottom:2px;">
        <button class="pill-tab ${activeMediaTab === 'info' ? 'active' : ''}" id="tabMediaInfo">📋 Thông tin giải</button>
        <button class="pill-tab ${activeMediaTab === 'images' ? 'active' : ''}" id="tabMediaImages">🖼️ Logo, Banner & Ảnh (${(info.gallery || []).length})</button>
      </div>

      ${activeMediaTab === 'info' ? `
        <div class="form-group">
          <label class="form-label">Tên giải đấu</label>
          <input id="tmName" class="form-input" value="${esc(tourName)}" placeholder="VD: GIẢI BÍNH DẦN PICKLEBALL 2026" />
        </div>
        <div class="form-group">
          <label class="form-label">Khẩu hiệu / Phụ đề ngắn</label>
          <input id="tmSubtitle" class="form-input" value="${esc(info.subtitle || '')}" placeholder="VD: Giải đồng đội 4 trận đôi — Chuẩn QĐ 494" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">📅 Thời gian tổ chức</label>
            <input id="tmDate" class="form-input" value="${esc(info.dateText || '')}" placeholder="VD: 08:00 • Chủ nhật 15/12/2026" />
          </div>
          <div class="form-group">
            <label class="form-label">📍 Địa điểm / Cụm sân</label>
            <input id="tmLocation" class="form-input" value="${esc(info.location || '')}" placeholder="VD: Cụm sân Pickleball Bính Dần" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">🏆 Đơn vị tổ chức / BTC</label>
            <input id="tmOrganizer" class="form-input" value="${esc(info.organizer || '')}" placeholder="VD: CLB Pickleball Bính Dần" />
          </div>
          <div class="form-group">
            <label class="form-label">📞 Hotline / Liên hệ BTC</label>
            <input id="tmContact" class="form-input" value="${esc(info.contact || '')}" placeholder="VD: 09xx.xxx.xxx (Zalo BTC)" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">🎾 Bóng thi đấu chính thức</label>
          <input id="tmBall" class="form-input" value="${esc(ballInfo)}" placeholder="VD: Bóng 40 lỗ ngoài trời BTC cung cấp" />
        </div>
        <div class="form-group">
          <label class="form-label">📢 Giới thiệu / Thông báo nổi bật / Cơ cấu giải thưởng</label>
          <textarea id="tmDesc" class="form-input form-textarea" rows="3" placeholder="Nhập thông báo lịch khai mạc, nhà tài trợ, cơ cấu giải thưởng...">${esc(info.description || '')}</textarea>
        </div>
      ` : `
        <!-- Logo Section -->
        <div class="card" style="padding:10px; display:flex; flex-direction:column; gap:8px;">
          <div style="font-size:12px; font-weight:900; color:var(--accent-tiger);">1. Logo giải đấu (hiển thị trên thanh tiêu đề & đồng xu 3D)</div>
          <div style="display:flex; align-items:center; gap:10px;">
            <img src="${esc(info.logoUrl || './assets/logo.jpg')}" alt="Logo preview" class="media-preview-logo" />
            <div style="flex:1; display:flex; flex-direction:column; gap:6px;">
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="btn btn-primary btn-sm" id="btnUploadLogo">📤 Chọn ảnh Logo</button>
                ${info.logoUrl ? `<button type="button" class="btn btn-danger btn-sm" id="btnResetLogo">↩️ Mặc định</button>` : ''}
              </div>
              <input id="tmLogoUrl" class="form-input" value="${esc(info.logoUrl && !info.logoUrl.startsWith('data:') ? info.logoUrl : '')}" placeholder="Hoặc dán link ảnh Logo (https://...)" />
            </div>
          </div>
          <input type="file" id="fileTourLogo" accept="image/*" style="display:none;" />
        </div>

        <!-- Banner Section -->
        <div class="card" style="padding:10px; display:flex; flex-direction:column; gap:8px;">
          <div style="font-size:12px; font-weight:900; color:var(--accent-gold);">2. Ảnh bìa / Banner giải đấu (hiển thị cho Khán giả & Điều lệ)</div>
          ${info.bannerUrl ? `<img src="${esc(info.bannerUrl)}" alt="Banner preview" class="media-preview-banner" />` : `<div class="media-empty-slot">Chưa có ảnh bìa Banner</div>`}
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="btnUploadBanner">📤 Tải ảnh Banner</button>
            ${info.bannerUrl ? `<button type="button" class="btn btn-danger btn-sm" id="btnClearBanner">🗑️ Xóa Banner</button>` : ''}
          </div>
          <input id="tmBannerUrl" class="form-input" value="${esc(info.bannerUrl && !info.bannerUrl.startsWith('data:') ? info.bannerUrl : '')}" placeholder="Hoặc dán link ảnh Banner (https://...)" />
          <input type="file" id="fileTourBanner" accept="image/*" style="display:none;" />
        </div>

        <!-- Gallery Section -->
        <div class="card" style="padding:10px; display:flex; flex-direction:column; gap:8px;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
            <span style="font-size:12px; font-weight:900; color:var(--accent-cyan);">3. Thư viện ảnh giải đấu (${(info.gallery || []).length})</span>
            <button type="button" class="btn btn-primary btn-sm" id="btnUploadGallery">+ Thêm ảnh từ máy</button>
          </div>
          <div style="display:flex; gap:6px;">
            <input id="tmGalleryUrl" class="form-input" placeholder="Hoặc dán link ảnh (https://...)..." />
            <button type="button" class="btn btn-secondary btn-sm" id="btnAddGalleryUrl" style="white-space:nowrap;">+ Link</button>
          </div>
          <input type="file" id="fileTourGallery" accept="image/*" multiple style="display:none;" />

          <div class="media-gallery-editor">
            ${(info.gallery || []).length ? info.gallery.map((img, idx) => `
              <div class="media-gal-card">
                <img src="${esc(img.url)}" alt="Ảnh ${idx + 1}" />
                <input class="form-input media-gal-cap-inp" data-gal-cap="${idx}" value="${esc(img.caption || '')}" placeholder="Chú thích ảnh..." />
                <button type="button" class="media-gal-del" data-gal-del="${idx}" title="Xóa ảnh">✕</button>
              </div>
            `).join('') : `<div style="font-size:11.5px; color:var(--text-muted); text-align:center; padding:8px;">Chưa có ảnh trong thư viện. Thêm ảnh sân đấu, sơ đồ, nhà tài trợ hoặc ảnh khai mạc!</div>`}
          </div>
        </div>
      `}

      <div class="form-row">
        <button class="btn btn-secondary" data-close-modal>Hủy</button>
        <button class="btn btn-emerald" id="btnSaveTourMedia">💾 Lưu Thông Tin & Ảnh</button>
      </div>
    `, 'modal-wide-landscape');

    const syncCurrentTabFields = () => {
      if (activeMediaTab === 'info') {
        tourName = document.getElementById('tmName')?.value.trim() || tourName;
        info.subtitle = document.getElementById('tmSubtitle')?.value.trim() || '';
        info.dateText = document.getElementById('tmDate')?.value.trim() || '';
        info.location = document.getElementById('tmLocation')?.value.trim() || '';
        info.organizer = document.getElementById('tmOrganizer')?.value.trim() || '';
        info.contact = document.getElementById('tmContact')?.value.trim() || '';
        ballInfo = document.getElementById('tmBall')?.value.trim() || '';
        info.description = document.getElementById('tmDesc')?.value.trim() || '';
      } else {
        const logoUrlInp = document.getElementById('tmLogoUrl')?.value.trim();
        if (logoUrlInp) info.logoUrl = logoUrlInp;
        const bannerUrlInp = document.getElementById('tmBannerUrl')?.value.trim();
        if (bannerUrlInp) info.bannerUrl = bannerUrlInp;
        modalRoot.querySelectorAll('[data-gal-cap]').forEach((el) => {
          const i = Number(el.dataset.galCap);
          if (info.gallery[i]) info.gallery[i].caption = el.value.trim();
        });
      }
    };

    document.getElementById('tabMediaInfo')?.addEventListener('click', () => {
      syncCurrentTabFields();
      activeMediaTab = 'info';
      draw();
    });
    document.getElementById('tabMediaImages')?.addEventListener('click', () => {
      syncCurrentTabFields();
      activeMediaTab = 'images';
      draw();
    });

    document.getElementById('btnUploadLogo')?.addEventListener('click', () => document.getElementById('fileTourLogo')?.click());
    document.getElementById('fileTourLogo')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        syncCurrentTabFields();
        info.logoUrl = await compressImageFile(f, { maxW: 256, maxH: 256, quality: 0.84 });
        draw();
        showToast('Đã tải Logo mới — nhớ bấm Lưu!');
      } catch (err) {
        showToast(`⚠️ ${err.message}`);
      }
    });
    document.getElementById('btnResetLogo')?.addEventListener('click', () => {
      syncCurrentTabFields();
      info.logoUrl = '';
      draw();
    });

    document.getElementById('btnUploadBanner')?.addEventListener('click', () => document.getElementById('fileTourBanner')?.click());
    document.getElementById('fileTourBanner')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        syncCurrentTabFields();
        info.bannerUrl = await compressImageFile(f, { maxW: 1080, maxH: 540, quality: 0.78 });
        draw();
        showToast('Đã tải ảnh Banner — nhớ bấm Lưu!');
      } catch (err) {
        showToast(`⚠️ ${err.message}`);
      }
    });
    document.getElementById('btnClearBanner')?.addEventListener('click', () => {
      syncCurrentTabFields();
      info.bannerUrl = '';
      draw();
    });

    document.getElementById('btnUploadGallery')?.addEventListener('click', () => document.getElementById('fileTourGallery')?.click());
    document.getElementById('fileTourGallery')?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      syncCurrentTabFields();
      let added = 0;
      for (const f of files.slice(0, 8)) {
        try {
          const dataUrl = await compressImageFile(f, { maxW: 960, maxH: 720, quality: 0.76 });
          info.gallery.push({
            id: uid('img'),
            url: dataUrl,
            caption: f.name.replace(/\.[^.]+$/, ''),
            uploadedAt: new Date().toISOString(),
          });
          added += 1;
        } catch (_) {}
      }
      draw();
      if (added) showToast(`Đã thêm ${added} ảnh vào thư viện!`);
    });

    document.getElementById('btnAddGalleryUrl')?.addEventListener('click', () => {
      syncCurrentTabFields();
      const url = document.getElementById('tmGalleryUrl')?.value.trim();
      if (!url || !/^https?:\/\//i.test(url)) {
        showToast('Vui lòng dán link ảnh bắt đầu bằng https://');
        return;
      }
      info.gallery.push({
        id: uid('img'),
        url,
        caption: '',
        uploadedAt: new Date().toISOString(),
      });
      draw();
    });

    modalRoot.querySelectorAll('[data-gal-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncCurrentTabFields();
        info.gallery.splice(Number(btn.dataset.galDel), 1);
        draw();
      });
    });

    document.getElementById('btnSaveTourMedia')?.addEventListener('click', async () => {
      syncCurrentTabFields();
      store.tournamentName = tourName || 'GIẢI BÍNH DẦN PICKLEBALL';
      store.ballInfo = ballInfo;
      store.tournamentInfo = info;
      closeModal();
      await commitFullState('Đã lưu thông tin & hình ảnh giải đấu!');
      renderHeader();
      render();
    });
  };

  draw();
}

function openRefereeEditorModal(existingRef = null) {
  const isNew = !existingRef;
  const courts = getCourtsList();
  const usedPins = new Set([
    String(store.pins?.adminPin || '8888'),
    String(store.pins?.refereePin || '1111'),
    ...getRefereesList().filter((r) => !existingRef || r.id !== existingRef.id).map((r) => String(r.pin || '')),
  ]);

  const generateUniquePin = () => {
    for (let i = 1; i <= 99; i++) {
      const candidate = String(1100 + i);
      if (!usedPins.has(candidate)) return candidate;
    }
    return String(Math.floor(2000 + Math.random() * 7900));
  };

  const draft = existingRef
    ? JSON.parse(JSON.stringify(existingRef))
    : {
        id: uid('ref'),
        name: '',
        pin: generateUniquePin(),
        court: courts[getRefereesList().length % courts.length] || 'Sân 1',
        phone: '',
        active: true,
      };

  const draw = (errMsg = '') => {
    const courtOpts = [
      ...courts.map((c) => `<option value="${esc(c)}" ${draft.court === c ? 'selected' : ''}>${esc(c)}</option>`),
      `<option value="Tất cả sân" ${draft.court === 'Tất cả sân' || !draft.court ? 'selected' : ''}>Tất cả sân (Trọng tài lưu động)</option>`,
    ].join('');

    openModal(`
      <div class="modal-header">
        <h3>${Icons.whistle(18)} ${isNew ? 'Thêm Trọng Tài Sân Mới' : 'Chỉnh Sửa Trọng Tài'}</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>

      <div class="form-group">
        <label class="form-label">Họ tên trọng tài</label>
        <input id="edRefName" class="form-input" value="${esc(draft.name)}" placeholder="VD: TT. Nguyễn Văn Bình" />
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Sân phụ trách (khóa theo sân)</label>
          <select id="edRefCourt" class="form-select">${courtOpts}</select>
        </div>
        <div class="form-group">
          <label class="form-label">Trạng thái</label>
          <select id="edRefActive" class="form-select">
            <option value="1" ${draft.active !== false ? 'selected' : ''}>🟢 Đang hoạt động</option>
            <option value="0" ${draft.active === false ? 'selected' : ''}>🔒 Tạm khóa</option>
          </select>
        </div>
      </div>
      <div style="font-size:11px; color:var(--accent-cyan); margin-top:-4px; line-height:1.4;">
        🔒 Chọn cố định 1 sân (VD: Sân 1) sẽ khóa tài khoản chỉ chấm điểm trên sân đó, tránh bấm nhầm sang các sân khác.
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Mã PIN đăng nhập riêng</label>
          <div style="display:flex; gap:5px;">
            <input id="edRefPin" class="form-input" inputmode="numeric" maxlength="8" value="${esc(draft.pin)}" placeholder="VD: 1105" />
            <button type="button" class="btn btn-secondary btn-sm" id="btnGenRefPin" title="Tạo mã PIN ngẫu nhiên">🎲</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">SĐT / Ghi chú (tùy chọn)</label>
          <input id="edRefPhone" class="form-input" value="${esc(draft.phone || '')}" placeholder="VD: 09xx..." />
        </div>
      </div>

      ${errMsg ? `<div class="validation-box error">${esc(errMsg)}</div>` : ''}

      <div class="form-row">
        <button class="btn btn-secondary" data-close-modal>Hủy</button>
        <button class="btn btn-emerald" id="btnSaveReferee">💾 Lưu trọng tài</button>
      </div>
    `);

    document.getElementById('btnGenRefPin')?.addEventListener('click', () => {
      const inp = document.getElementById('edRefPin');
      if (inp) inp.value = String(Math.floor(1200 + Math.random() * 8700));
    });

    document.getElementById('btnSaveReferee')?.addEventListener('click', async () => {
      draft.name = document.getElementById('edRefName').value.trim();
      draft.court = document.getElementById('edRefCourt').value;
      draft.active = document.getElementById('edRefActive').value === '1';
      draft.pin = document.getElementById('edRefPin').value.trim();
      draft.phone = document.getElementById('edRefPhone').value.trim();

      if (!draft.name) {
        draw('Vui lòng nhập họ tên trọng tài!');
        return;
      }
      if (!draft.pin || draft.pin.length < 3) {
        draw('Mã PIN riêng cần tối thiểu 3 ký tự số!');
        return;
      }
      if (usedPins.has(draft.pin)) {
        draw(`Mã PIN "${draft.pin}" đã trùng với Admin hoặc trọng tài khác. Hãy chọn PIN khác!`);
        return;
      }

      const list = getRefereesList();
      if (isNew) {
        list.push(draft);
      } else {
        const idx = list.findIndex((r) => r.id === draft.id);
        if (idx !== -1) list[idx] = draft;
      }
      store.referees = list;
      closeModal();
      await commitFullState(isNew ? `Đã thêm trọng tài ${draft.name} (${draft.court})!` : `Đã cập nhật ${draft.name}!`);
      render();
    });
  };

  draw();
}

function openEditTieMetaModal(tie) {
  const courts = getCourtsList();
  const refs = getRefereesList().filter((r) => r.active !== false);
  openModal(`
    <div class="modal-header">
      <h3>${Icons.paddle(18)} Phân Sân & Trọng Tài</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <div class="form-group">
      <label class="form-label">Tên vòng / Lượt</label>
      <input id="edTieRound" class="form-input" value="${esc(tie.roundLabel)}" />
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Sân thi đấu</label>
        <input id="edTieCourt" class="form-input" list="dlCourtsEdit" value="${esc(tie.courtName)}" />
        <datalist id="dlCourtsEdit">
          ${courts.map((c) => `<option value="${esc(c)}"></option>`).join('')}
        </datalist>
      </div>
      <div class="form-group">
        <label class="form-label">Trọng tài phụ trách</label>
        <input id="edTieRef" class="form-input" list="dlRefsEdit" value="${esc(tie.refereeName || '')}" />
        <datalist id="dlRefsEdit">
          ${refs.map((r) => `<option value="${esc(r.name)}">${esc(r.court || '')}</option>`).join('')}
        </datalist>
      </div>
    </div>
    <button class="btn btn-emerald" id="btnSaveTieMeta">💾 Lưu phân công</button>
  `);

  document.getElementById('btnSaveTieMeta')?.addEventListener('click', async () => {
    tie.roundLabel = document.getElementById('edTieRound').value.trim() || tie.roundLabel;
    tie.courtName = document.getElementById('edTieCourt').value.trim() || tie.courtName;
    tie.refereeName = document.getElementById('edTieRef').value.trim();
    closeModal();
    await commitFullState('Đã cập nhật phân sân & trọng tài!');
    render();
  });
}

function openTeamForfeitModal(tie) {
  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  openModal(`
    <div class="modal-header">
      <h3>${Icons.flag(18)} Xử Đội Bỏ Cuộc (4-0)</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <p style="margin:0; font-size:13px; color:var(--text-secondary);">
      Điều lệ mục V.2: Đội bỏ cuộc nhận <b>0 điểm</b>; đội thắng được tính thắng <b>4-0</b> (4 trận 15-0) và nhận <b>3 điểm</b>.
    </p>
    <div class="form-row">
      <button class="btn btn-danger" id="btnTfA">${esc(teamA.shortName)} bỏ cuộc</button>
      <button class="btn btn-danger" id="btnTfB">${esc(teamB.shortName)} bỏ cuộc</button>
    </div>
    ${tie.teamForfeitBy ? `<button class="btn btn-secondary" id="btnTfClear">Hủy trạng thái bỏ cuộc</button>` : ''}
  `);

  const applyTeamForfeit = async (side) => {
    tie.teamForfeitBy = side;
    if (side) {
      for (let i = 0; i < 4; i++) {
        tie.matches[i] = declareForfeit(tie.matches[i], side);
      }
    }
    closeModal();
    await commitFullState(side ? 'Đã cập nhật xử thắng bỏ cuộc 4-0!' : 'Đã hủy trạng thái bỏ cuộc');
    render();
    if (side) await checkAndRunAutoProgression();
  };

  document.getElementById('btnTfA')?.addEventListener('click', () => applyTeamForfeit('A'));
  document.getElementById('btnTfB')?.addEventListener('click', () => applyTeamForfeit('B'));
  document.getElementById('btnTfClear')?.addEventListener('click', () => applyTeamForfeit(null));
}

function openCreateTieModal() {
  const activeCat = getActiveCategory();
  const multiCat = getCategoriesList().length > 1;
  const scopedTeams = multiCat
    ? store.teams.filter((t) => !t.categoryId || t.categoryId === activeCat.id)
    : store.teams;

  if (scopedTeams.length < 2) {
    showToast(`Cần ít nhất 2 đội/cặp trong nội dung "${activeCat.name}" để tạo trận!`);
    return;
  }
  const courts = getCourtsList();
  const refs = getRefereesList().filter((r) => r.active !== false);
  const teamOpts = scopedTeams.map((t) => `<option value="${t.id}">${esc(t.name)} (Bảng ${esc(t.group)})</option>`).join('');
  const isTeam = activeCat.type === 'TEAM';
  const createBtnLbl = isTeam ? 'Tạo cặp đấu (4 trận đôi)' : `Tạo trận ${activeCat.name}`;

  openModal(`
    <div class="modal-header">
      <h3>${Icons.paddle(18)} Tạo Trận — ${esc(activeCat.name)}</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Vòng đấu</label>
        <select id="newTieStage" class="form-select">
          <option value="group">Vòng bảng</option>
          <option value="knockout">Loại trực tiếp</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Sân thi đấu</label>
        <input id="newTieCourt" class="form-input" list="dlCourtsNew" value="${esc(courts[0] || 'Sân 1')}" />
        <datalist id="dlCourtsNew">
          ${courts.map((c) => `<option value="${esc(c)}"></option>`).join('')}
        </datalist>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Tên vòng / Lượt</label>
        <input id="newTieLabel" class="form-input" value="Bảng A • Lượt mới" />
      </div>
      <div class="form-group">
        <label class="form-label">Trọng tài sân</label>
        <input id="newTieRef" class="form-input" list="dlRefsNew" value="${esc(refs[0]?.name || 'Trọng tài chính')}" />
        <datalist id="dlRefsNew">
          ${refs.map((r) => `<option value="${esc(r.name)}">${esc(r.court || '')}</option>`).join('')}
        </datalist>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Bên A</label>
        <select id="newTieTeamA" class="form-select">${teamOpts}</select>
      </div>
      <div class="form-group">
        <label class="form-label">Bên B</label>
        <select id="newTieTeamB" class="form-select">${teamOpts}</select>
      </div>
    </div>
    <button class="btn btn-primary" id="btnConfirmCreateTie">${esc(createBtnLbl)}</button>
  `);

  document.getElementById('newTieTeamB').selectedIndex = 1;
  document.getElementById('newTieStage').addEventListener('change', (e) => {
    document.getElementById('newTieLabel').value =
      e.target.value === 'knockout' ? 'Bán kết / Chung kết' : 'Vòng bảng • Lượt mới';
  });

  document.getElementById('btnConfirmCreateTie').addEventListener('click', async () => {
    const tAId = document.getElementById('newTieTeamA').value;
    const tBId = document.getElementById('newTieTeamB').value;
    if (tAId === tBId) {
      showToast('Vui lòng chọn 2 bên khác nhau!');
      return;
    }
    const teamA = getTeam(tAId);
    const teamB = getTeam(tBId);
    const stage = document.getElementById('newTieStage').value;
    const tie = createTie({
      stage,
      categoryId: activeCat.id,
      category: activeCat,
      roundLabel: document.getElementById('newTieLabel').value.trim() || (stage === 'knockout' ? 'Loại trực tiếp' : 'Vòng bảng'),
      group: stage === 'knockout' ? 'KO' : teamA.group,
      courtName: document.getElementById('newTieCourt').value.trim() || 'Sân 1',
      refereeName: document.getElementById('newTieRef').value.trim() || 'Trọng tài',
      teamAId: tAId,
      teamBId: tBId,
      teamA,
      teamB,
    });
    store.ties.unshift(tie);
    prefs.activeTieId = tie.id;
    prefs.activeMatchIdx = 0;
    saveLocalPrefs(prefs);
    closeModal();
    await commitFullState(`Đã tạo trận ${activeCat.shortLabel} mới!`);
    render();
  });
}

function openTeamEditorModal(existingTeam) {
  const isNew = !existingTeam;
  const activeCat = getActiveCategory();

  const catType = existingTeam
    ? (getCategoriesList().find((c) => c.id === existingTeam.categoryId)?.type || activeCat.type)
    : activeCat.type;
  const isSinglesCat = catType === 'MS' || catType === 'WS';
  const isDoublesCat = catType === 'MD' || catType === 'WD' || catType === 'XD';

  const defaultPlayers = isSinglesCat
    ? [{ id: uid('p'), name: '', gender: catType === 'WS' ? 'F' : 'M' }]
    : isDoublesCat
    ? [
        { id: uid('p'), name: '', gender: catType === 'WD' ? 'F' : 'M' },
        { id: uid('p'), name: '', gender: catType === 'MD' ? 'M' : 'F' },
      ]
    : [
        { id: uid('p'), name: 'Nam 1', gender: 'M' },
        { id: uid('p'), name: 'Nam 2', gender: 'M' },
        { id: uid('p'), name: 'Nữ 1', gender: 'F' },
        { id: uid('p'), name: 'Nữ 2', gender: 'F' },
      ];

  const draft = existingTeam
    ? JSON.parse(JSON.stringify(existingTeam))
    : {
        id: uid('team'),
        categoryId: activeCat.id,
        name: '',
        shortName: '',
        captain: '',
        group: 'A',
        color: '#F97316',
        players: defaultPlayers,
      };

  const titleUnit = isSinglesCat ? 'VĐV Đơn' : isDoublesCat ? 'Cặp VĐV' : 'Đội CLB';

  const drawEditor = () => {
    const playersSectionHtml = isSinglesCat
      ? `
        <div class="form-group">
          <label class="form-label">Tên VĐV (${catType === 'WS' ? 'Nữ' : 'Nam'}) *</label>
          <input id="edSinglePlayer" class="form-input" value="${esc(draft.players[0]?.name || draft.name)}" placeholder="VD: Nguyễn Minh Quân" />
        </div>
      `
      : isDoublesCat
      ? `
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">VĐV 1 (${catType === 'WD' ? 'Nữ' : 'Nam'}) *</label>
            <input id="edPairP1" class="form-input" value="${esc(draft.players[0]?.name || '')}" placeholder="Tên VĐV 1" />
          </div>
          <div class="form-group">
            <label class="form-label">VĐV 2 (${catType === 'MD' ? 'Nam' : 'Nữ'}) *</label>
            <input id="edPairP2" class="form-input" value="${esc(draft.players[1]?.name || '')}" placeholder="Tên VĐV 2" />
          </div>
        </div>
      `
      : `
        <div class="form-group">
          <label class="form-label">Danh sách VĐV (${draft.players.length})</label>
          <div style="display:flex; gap:6px; margin-bottom:6px;">
            <input id="newPlayerName" class="form-input" placeholder="Nhập tên VĐV mới..." />
            <select id="newPlayerGender" class="form-select" style="width:92px;">
              <option value="M">Nam</option>
              <option value="F">Nữ</option>
            </select>
            <button class="btn btn-primary btn-sm" id="btnAddPl">+</button>
          </div>
          <div class="player-chips">
            ${draft.players.map((p, idx) => `
              <span class="player-chip">
                <span class="gender-tag gender-${p.gender}">${p.gender === 'M' ? 'Nam' : 'Nữ'}</span>
                <span>${esc(p.name)}</span>
                <button style="color:var(--accent-danger); font-weight:900; padding:0 2px;" data-rm-pl="${idx}">×</button>
              </span>
            `).join('')}
          </div>
        </div>
      `;

    openModal(`
      <div class="modal-header">
        <h3>${Icons.teams(18)} ${isNew ? `Thêm ${titleUnit}` : `Sửa ${titleUnit}`} (${esc(activeCat.shortLabel)})</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>
      ${!isSinglesCat && !isDoublesCat ? `
        <div class="form-group">
          <label class="form-label">Tên đội đầy đủ</label>
          <input id="edTeamName" class="form-input" value="${esc(draft.name)}" placeholder="VD: CLB Bính Dần Pick" />
        </div>
      ` : ''}
      ${playersSectionHtml}
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">${isSinglesCat || isDoublesCat ? 'Tên hiển thị bảng điểm (tự sinh nếu trống)' : 'Tên ngắn bảng điểm'}</label>
          <input id="edShortName" class="form-input" value="${esc(draft.shortName)}" placeholder="${isSinglesCat ? 'Minh Quân' : isDoublesCat ? 'Quân / Anh' : 'Bính Dần'}" />
        </div>
        <div class="form-group">
          <label class="form-label">Bảng đấu</label>
          <select id="edGroup" class="form-select">
            ${['A', 'B', 'C', 'D'].map((g) => `<option value="${g}" ${draft.group === g ? 'selected' : ''}>Bảng ${g}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">${isSinglesCat || isDoublesCat ? 'CLB / Đơn vị' : 'Đội trưởng / HLV'}</label>
          <input id="edCaptain" class="form-input" value="${esc(draft.captain)}" placeholder="Tên CLB / Đơn vị" />
        </div>
        <div class="form-group">
          <label class="form-label">Màu đại diện</label>
          <input id="edColor" type="color" class="form-input" style="height:39px; padding:3px;" value="${draft.color}" />
        </div>
      </div>

      <button class="btn btn-emerald" id="btnSaveTeam">💾 Lưu ${titleUnit}</button>
    `);

    const syncFields = () => {
      if (isSinglesCat) {
        const nm = document.getElementById('edSinglePlayer').value.trim();
        draft.players = [{ id: draft.players[0]?.id || uid('p'), name: nm, gender: catType === 'WS' ? 'F' : 'M' }];
        draft.name = nm;
        draft.shortName = document.getElementById('edShortName').value.trim() || nm;
      } else if (isDoublesCat) {
        const p1 = document.getElementById('edPairP1').value.trim();
        const p2 = document.getElementById('edPairP2').value.trim();
        draft.players = [
          { id: draft.players[0]?.id || uid('p'), name: p1, gender: catType === 'WD' ? 'F' : 'M' },
          { id: draft.players[1]?.id || uid('p'), name: p2, gender: catType === 'MD' ? 'M' : 'F' },
        ];
        const combined = [p1, p2].filter(Boolean).join(' / ');
        draft.name = combined;
        draft.shortName = document.getElementById('edShortName').value.trim() || combined;
      } else {
        draft.name = document.getElementById('edTeamName').value.trim();
        draft.shortName = document.getElementById('edShortName').value.trim() || draft.name.slice(0, 12);
      }
      draft.group = document.getElementById('edGroup').value;
      draft.captain = document.getElementById('edCaptain').value.trim();
      draft.color = document.getElementById('edColor').value;
    };

    document.getElementById('btnAddPl')?.addEventListener('click', () => {
      syncFields();
      const nm = document.getElementById('newPlayerName').value.trim();
      const gd = document.getElementById('newPlayerGender').value;
      if (!nm) return;
      draft.players.push({ id: uid('p'), name: nm, gender: gd });
      drawEditor();
    });

    modalRoot.querySelectorAll('[data-rm-pl]').forEach((b) => {
      b.addEventListener('click', () => {
        syncFields();
        draft.players.splice(Number(b.dataset.rmPl), 1);
        drawEditor();
      });
    });

    document.getElementById('btnSaveTeam')?.addEventListener('click', async () => {
      syncFields();
      if (!draft.name) {
        showToast(`Vui lòng nhập tên ${titleUnit}!`);
        return;
      }
      if (isNew) store.teams.push(draft);
      else {
        const idx = store.teams.findIndex((t) => t.id === draft.id);
        if (idx !== -1) store.teams[idx] = draft;
      }
      closeModal();
      await commitFullState(`Đã lưu ${titleUnit}!`);
      render();
    });
  };

  drawEditor();
}

// ==================== MULTI-TENANT PLATFORM HUB & ROUTER ====================
function updateBrowserUrl(slug) {
  try {
    const url = new URL(window.location.href);
    if (slug) {
      url.searchParams.set('giai', slug);
    } else {
      url.searchParams.delete('giai');
      url.searchParams.delete('t');
      url.searchParams.delete('login');
      url.searchParams.delete('ref');
    }
    window.history.pushState({ slug }, '', url.toString());
  } catch (_) {}
}

async function openPlatformHubView(pushUrl = false) {
  sync.disconnect();
  viewMode = 'hub';
  currentSlug = '';
  if (pushUrl) updateBrowserUrl('');
  applyPreferences();
  renderHeader();
  renderBottomNav();

  const res = await sync.loadDirectory();
  directoryList = res.directory || [];
  renderHeader();
  render();
  if (sync.lastError) {
    showToast(`⚠️ ${sync.lastError}`);
  }
}

async function openTournamentBySlug(slug, pushUrl = true) {
  currentSlug = slug;
  viewMode = 'tournament';
  auth = loadAuthSession(slug);
  activeTab = ROLE_TABS[auth.role][0].id;
  if (pushUrl) updateBrowserUrl(slug);

  const localCached = loadLocalTournament(slug);
  if (localCached) {
    store = normalizeStore(localCached, slug);
  }
  applyPreferences();
  renderHeader();
  renderBottomNav();
  render();

  const res = await sync.connectTournament(slug, auth.pin, auth.role);
  if (res.notFound) {
    showToast(`Không tìm thấy giải "${slug}" — Quay về Trang chủ!`);
    await openPlatformHubView(true);
    return;
  }
  if (res.state) {
    store = normalizeStore(res.state, slug);
    applyPreferences();
    renderHeader();
    renderBottomNav();
    render();
  }
}

function openSuperAdminPinModal() {
  openModal(`
    <div class="modal-header">
      <h3>${Icons.admin(18)} Đăng Nhập Admin Hệ Thống</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <p style="margin:0; font-size:12.5px; color:var(--text-secondary);">
      Đăng nhập quyền Admin để tạo giải đấu mới, tùy chỉnh thương hiệu và quản lý toàn bộ giải.
    </p>
    <div class="form-group">
      <label class="form-label">Mã PIN Admin hệ thống</label>
      <input id="inputSuperPin" type="password" inputmode="numeric" maxlength="10" class="form-input pin-input" placeholder="••••••" autofocus />
    </div>
    <div id="superPinErr"></div>
    <button class="btn btn-primary" id="btnConfirmSuperPin">Đăng nhập Admin</button>
  `);

  const inp = document.getElementById('inputSuperPin');
  setTimeout(() => inp?.focus(), 60);
  const submit = async () => {
    const p = inp.value.trim();
    const res = await sync.verifyPin('superadmin', p, store, currentSlug || DEFAULT_DEMO_SLUG);
    if (res.ok) {
      superAuth = { isSuperAdmin: true, pin: p };
      saveSuperAdminSession(superAuth);
      closeModal();
      renderHeader();
      render();
      showToast('Đã bật quyền Super Admin nền tảng!');
    } else {
      document.getElementById('superPinErr').innerHTML = `<div class="validation-box error">${esc(res.error || 'Sai mã PIN Super Admin!')}</div>`;
    }
  };
  document.getElementById('btnConfirmSuperPin')?.addEventListener('click', submit);
  inp?.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
}

function triggerCreateTournamentWizard() {
  openCreateTournamentModal({
    openModal,
    closeModal,
    showToast,
    onCreate: async (slug, newState) => {
      const res = await sync.createTournamentOnBackend(slug, newState);
      if (res && res.ok === false) {
        showToast(`⚠️ ${res.error || 'Không tạo được giải'}`);
        return;
      }
      // Log creator in as Admin of their new tournament immediately!
      saveAuthSession(slug, { role: 'admin', pin: newState.pins.adminPin, referee: null });
      showToast(`🎉 Đã tạo giải "${newState.tournamentName}" thành công!`);
      await openTournamentBySlug(slug, true);
    },
  });
}

function switchTab(tab) {
  activeTab = tab;
  renderBottomNav();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function render() {
  if (viewMode === 'hub') {
    mainEl.classList.remove('viewport-locked');
    document.body.classList.remove('has-locked-view');
    renderPlatformHub({
      container: mainEl,
      directory: directoryList,
      sync,
      superAuth,
      onOpenTournament: (slug) => openTournamentBySlug(slug, true),
      onOpenCreateWizard: triggerCreateTournamentWizard,
      onOpenSuperLogin: openSuperAdminPinModal,
      onSuperLogout: () => {
        superAuth = { isSuperAdmin: false, pin: '' };
        saveSuperAdminSession(superAuth);
        renderHeader();
        render();
        showToast('Đã thoát quyền Super Admin');
      },
      onSuperAction: async (targetSlug, action, extra) => {
        if (action === 'delete') {
          openPinProtectedConfirmModal({
            title: 'Xóa giải đấu khỏi hệ thống',
            message: `Xóa vĩnh viễn giải "${targetSlug}" cùng toàn bộ đội và trận đấu?`,
            confirmLabel: 'Xóa vĩnh viễn',
            requireSuperAdmin: true,
            onConfirm: async () => {
              await sync.superAdminAction(targetSlug, 'delete', {}, superAuth.pin);
              const d = await sync.loadDirectory();
              directoryList = d.directory || [];
              render();
              showToast(`Đã xóa giải ${targetSlug}`);
            },
          });
          return;
        }
        const r = await sync.superAdminAction(targetSlug, action, extra || {}, superAuth.pin);
        if (r && r.ok === false) {
          showToast(`⚠️ ${r.error || 'Thao tác thất bại'}`);
          return;
        }
        const d = await sync.loadDirectory();
        directoryList = d.directory || [];
        render();
        showToast(action === 'set_plan' ? `Đã chuyển gói giải "${targetSlug}" → ${(extra.plan || '').toUpperCase()}` : `Đã cập nhật trạng thái khóa cho "${targetSlug}"`);
      },
      onOpenCloudConfig: () => openCloudAndAuthModal({
        openModal,
        closeModal,
        showToast,
        sync,
        onCopyText: copyText,
        onConnected: () => openPlatformHubView(false),
      }),
      onCopyText: copyText,
    });
    return;
  }

  mainEl.classList.remove('viewport-locked');
  document.body.classList.remove('has-locked-view');

  if (activeTab === 'live') renderSpectatorLiveView();
  else if (activeTab === 'referee') renderRefereeView();
  else if (activeTab === 'admin') renderAdminDashboard();
  else if (activeTab === 'schedule') renderScheduleView();
  else if (activeTab === 'standings') renderStandingsView();
  else if (activeTab === 'teams') renderTeamsView();
  else if (activeTab === 'rules') renderRulesView();
}

// Header Event Bindings
document.querySelector('.brand-group')?.addEventListener('click', () => {
  if (viewMode === 'tournament') {
    openPlatformHubView(true);
  }
});

btnOutdoor.addEventListener('click', () => {
  prefs.outdoorMode = !prefs.outdoorMode;
  saveLocalPrefs(prefs);
  applyPreferences();
  render();
  showToast(prefs.outdoorMode ? '☀️ Chế độ Ngoài trời tương phản cao' : '🌙 Chế độ Tối');
});

btnSound.addEventListener('click', () => {
  prefs.soundEnabled = prefs.soundEnabled === false;
  saveLocalPrefs(prefs);
  applyPreferences();
  showToast(SoundFX.enabled ? 'Đã bật âm thanh còi/điểm' : 'Đã tắt âm thanh');
});

btnRoleAuth.addEventListener('click', () => {
  if (viewMode === 'hub') {
    if (superAuth.isSuperAdmin) {
      triggerCreateTournamentWizard();
    } else {
      openSuperAdminPinModal();
    }
    return;
  }
  openAuthModal('referee');
});

window.addEventListener('popstate', () => {
  const s = getSlugFromUrl();
  if (s) openTournamentBySlug(s, false);
  else openPlatformHubView(false);
});

// Boot & Connect Multi-Tenant Real-Time Sync
async function boot() {
  const urlSlug = getSlugFromUrl();
  const params = new URLSearchParams(window.location.search);
  const loginHint = params.get('login');
  const refHintId = params.get('ref') || '';

  if (urlSlug) {
    await openTournamentBySlug(urlSlug, false);
    if ((loginHint === 'referee' || loginHint === 'admin') && auth.role === 'viewer') {
      openPinLoginModal(loginHint, refHintId);
    }
  } else {
    await openPlatformHubView(false);
  }
}

boot();
