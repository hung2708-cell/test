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
import { renderCourt25D } from './court25d.js';
import { renderBracketView, syncBracketProgression, getCourtAvailability } from './bracket.js';
import { Icons } from './icons.js';
import { SoundFX } from './sound.js';
import {
  loadLocalStore,
  loadLocalPrefs,
  saveLocalPrefs,
  loadAuthSession,
  saveAuthSession,
  createSampleTournament,
  createEmptyStore,
  createTie,
  generateRoundRobinTies,
  uid,
  SyncClient,
  getConfiguredFirebaseUrl,
  saveCustomFirebaseUrl,
} from './store.js';
import { FIREBASE_DB_URL } from './config.js';

// ==================== GLOBAL APP STATE ====================
let store = loadLocalStore();
let prefs = loadLocalPrefs();
let auth = loadAuthSession(); // { role: 'viewer' | 'referee' | 'admin', pin: '' }

const ROLE_TABS = {
  viewer: [
    { id: 'live', icon: () => Icons.liveCourt(21), label: 'Trực tiếp' },
    { id: 'schedule', icon: () => Icons.paddle(21), label: 'Lịch đấu' },
    { id: 'standings', icon: () => Icons.bracket(20), label: 'BXH & Cây' },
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
let scheduleFilter = 'all'; // 'all' | 'live' | 'group' | 'knockout'
let scheduleTeamFilter = '';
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
const liveSyncBadgeEl = document.getElementById('liveSyncBadge');

// Live Sync Client
const sync = new SyncClient((remoteState) => {
  store = remoteState;
  renderHeader();
  // Avoid disrupting open admin modal forms while typing
  if (modalRoot.classList.contains('hidden')) {
    render();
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
  document.body.classList.toggle('outdoor-mode', Boolean(prefs.outdoorMode));
  btnOutdoor.classList.toggle('active', Boolean(prefs.outdoorMode));
  btnOutdoor.innerHTML = Icons.sun(17);
  SoundFX.enabled = prefs.soundEnabled !== false;
  btnSound.classList.toggle('active', SoundFX.enabled);
  btnSound.innerHTML = Icons.volume(SoundFX.enabled, 17);
}

function renderHeader() {
  headerTitleEl.textContent = store.tournamentName || 'BÍNH DẦN PICKLEBALL';
  liveSyncBadgeEl.classList.toggle('hidden', !sync.liveConnected);
  if (sync.liveConnected) {
    liveSyncBadgeEl.textContent = sync.mode === 'firebase' ? '● CLOUD LIVE' : '● LAN LIVE';
  }

  btnRoleAuth.classList.remove('role-admin', 'role-referee');
  if (auth.role === 'admin') {
    headerSubEl.textContent = 'Quản trị BTC • Toàn quyền quản lý';
    btnRoleAuth.classList.add('role-admin');
    btnRoleAuth.innerHTML = `${Icons.admin(16)}<span class="lbl">Admin</span>`;
    btnSound.classList.remove('hidden');
  } else if (auth.role === 'referee') {
    headerSubEl.textContent = 'Trọng tài • Điều hành trận đấu';
    btnRoleAuth.classList.add('role-referee');
    btnRoleAuth.innerHTML = `${Icons.whistle(16)}<span class="lbl">Trọng tài</span>`;
    btnSound.classList.remove('hidden');
  } else {
    headerSubEl.textContent = 'Khán giả • Trực tiếp, Lịch & Sơ đồ cây';
    btnRoleAuth.innerHTML = `${Icons.key(15)}<span class="lbl">Đăng nhập</span>`;
    btnSound.classList.add('hidden');
  }
}

function renderBottomNav() {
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

function setRole(newRole, pin = '') {
  auth = { role: newRole, pin };
  saveAuthSession(auth);
  activeTab = ROLE_TABS[newRole][0].id;
  if (sync.liveConnected) {
    sync.startSSE(pin);
  }
  renderHeader();
  renderBottomNav();
  render();
}

// ==================== ROLE LOGIN / LOGOUT MODAL ====================
function openAuthModal(defaultRole = 'referee') {
  if (auth.role !== 'viewer') {
    const roleLabel = auth.role === 'admin' ? 'Admin BTC (Toàn quyền)' : 'Trọng tài sân';
    openModal(`
      <div class="modal-header">
        <h3>${auth.role === 'admin' ? Icons.admin(18) : Icons.whistle(18)} Phiên Làm Việc Hiện Tại</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>
      <div class="card" style="text-align:center;">
        <div style="color:${auth.role === 'admin' ? 'var(--accent-tiger)' : 'var(--accent-cyan)'};">${auth.role === 'admin' ? Icons.admin(34) : Icons.whistle(34)}</div>
        <div style="font-weight:900; font-size:15.5px; margin-top:6px;">${roleLabel}</div>
        <div style="font-size:12px; color:var(--text-secondary); margin-top:3px;">
          ${sync.liveConnected ? 'Đang đồng bộ trực tiếp với máy chủ giải' : 'Chế độ lưu cục bộ trên thiết bị'}
        </div>
      </div>
      <div class="form-row">
        <button class="btn btn-secondary" id="btnSwitchOtherRole">${Icons.swap(15)} Đổi vai trò khác</button>
        <button class="btn btn-danger" id="btnLogoutViewer">${Icons.liveCourt(15)} Về Khán giả</button>
      </div>
    `);
    document.getElementById('btnLogoutViewer')?.addEventListener('click', () => {
      setRole('viewer', '');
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

function openPinLoginModal(initialRole = 'referee') {
  let selectedRole = initialRole;

  const draw = (errMsg = '') => {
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

      <div class="form-group">
        <label class="form-label">Nhập mã PIN ${selectedRole === 'admin' ? 'Admin BTC' : 'Trọng tài'}</label>
        <input id="inputRolePin" type="password" inputmode="numeric" maxlength="8" class="form-input pin-input" placeholder="••••" autofocus />
      </div>

      ${errMsg ? `<div class="validation-box error">${esc(errMsg)}</div>` : ''}

      <button class="btn btn-primary" id="btnSubmitPin">Đăng nhập ${selectedRole === 'admin' ? 'Admin' : 'Trọng tài'}</button>

      <div style="font-size:11px; color:var(--text-muted); text-align:center;">
        Mặc định ban đầu — Trọng tài: <b>1111</b> • Admin BTC: <b>8888</b> (Admin có thể đổi trong Quản trị)
      </div>
    `);

    const pinInput = document.getElementById('inputRolePin');
    setTimeout(() => pinInput?.focus(), 60);

    document.getElementById('pickRoleRef')?.addEventListener('click', () => { selectedRole = 'referee'; draw(); });
    document.getElementById('pickRoleAdmin')?.addEventListener('click', () => { selectedRole = 'admin'; draw(); });

    const doSubmit = async () => {
      const pin = pinInput.value.trim();
      if (!pin) {
        draw('Vui lòng nhập mã PIN');
        return;
      }
      const res = await sync.verifyPin(selectedRole, pin, store);
      if (res.ok) {
        setRole(selectedRole, pin);
        closeModal();
        showToast(selectedRole === 'admin' ? '👑 Đăng nhập Admin BTC thành công!' : '⚖️ Đăng nhập Trọng tài thành công!');
      } else {
        draw(res.error || 'Sai mã PIN!');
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
  const match = tie.matches[mIdx];
  const slot = MATCH_SLOTS[mIdx];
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

  const ruleText = isDoubles
    ? (match.stage === 'knockout'
        ? 'Loại TT • 15đ (14-14 hơn 2, max 18) • Đổi sân 8đ'
        : 'Vòng bảng • Chạm 15đ • Đổi sân 8đ')
    : 'Đơn QĐ • 21đ Rally • Đổi cặp mỗi 4đ • Đổi sân 11đ';

  const renderTimeoutDots = (leftCount) =>
    [0, 1].map((i) => `<span class="to-dot ${i < leftCount ? '' : 'used'}"></span>`).join('');

  let rotationStripHtml = '';
  if (!isDoubles) {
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

  return `
    <section class="scoreboard-card">
      <div class="scoreboard-meta">
        <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
          <span class="badge badge-amber">${esc(slot.label)}</span>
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
            ${match.servingTeam === leftKey ? `${Icons.pickleball(12)} ${isDoubles ? `GIAO #${match.serverNumber}` : 'GIAO'}` : 'ĐỠ BÓNG'}
          </span>
          <div class="timeout-dots" title="Hội ý còn lại">
            <span>Hội ý:</span> ${renderTimeoutDots(leftTimeouts)}
          </div>
        </div>

        <div class="callout-center">
          <span class="callout-label">Tỷ số gọi</span>
          <div class="callout-value">${callout}</div>
          ${mpTeam ? `<span class="match-point-badge">MATCH POINT</span>` : `<span style="font-size:10.5px; font-weight:800; color:var(--text-secondary);">Tỷ số Đội: ${tieSum.winsA} - ${tieSum.winsB}</span>`}
        </div>

        <div class="team-score-col ${match.servingTeam === rightKey ? 'is-serving' : ''}">
          <span class="team-side-tag">Sân Phải</span>
          <span class="team-score-name" style="color:${rightTeam.color}">${esc(rightTeam.shortName)}</span>
          <div class="score-number">${rightScore}</div>
          <span class="team-serve-status ${match.servingTeam === rightKey ? 'serving' : 'receiving'}">
            ${match.servingTeam === rightKey ? `${Icons.pickleball(12)} ${isDoubles ? `GIAO #${match.serverNumber}` : 'GIAO'}` : 'ĐỠ BÓNG'}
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

// ==================== VIEW: SPECTATOR LIVE CENTER (READ-ONLY) ====================
function renderSpectatorLiveView() {
  const liveList = getLiveMatchesList();
  const tie = getActiveTie();

  if (!tie) {
    mainEl.innerHTML = `
      <div class="card" style="text-align:center; padding:32px 16px;">
        <div style="font-size:40px;">🎾</div>
        <h3 style="margin:8px 0 6px;">Giải đấu sắp khởi tranh</h3>
        <p style="font-size:13px; color:var(--text-secondary); margin:0;">
          BTC đang cập nhật lịch thi đấu. Khán giả vui lòng quay lại sau ít phút!
        </p>
      </div>
    `;
    return;
  }

  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  const tieSum = summarizeTie(tie);
  if (prefs.activeMatchIdx === 4 && !tieSum.needsDecider) prefs.activeMatchIdx = 0;
  const mIdx = prefs.activeMatchIdx;
  const match = tie.matches[mIdx];
  const pos = getCourtPositions(match);

  // Live courts horizontal strip
  const liveStripHtml = liveList.length ? `
    <div>
      <div class="section-header" style="margin-bottom:5px;">
        <span style="font-size:12.5px; font-weight:900;"><i class="live-dot"></i>ĐANG THI ĐẤU TRỰC TIẾP (${liveList.length} sân)</span>
      </div>
      <div class="live-courts-strip">
        ${liveList.map((item) => {
          const tA = getTeam(item.tie.teamAId);
          const tB = getTeam(item.tie.teamBId);
          const sl = MATCH_SLOTS[item.matchIdx];
          const isSel = item.tie.id === tie.id && item.matchIdx === mIdx;
          return `
            <button class="live-court-chip ${isSel ? 'selected' : ''}" data-watch-tie="${item.tie.id}" data-watch-idx="${item.matchIdx}">
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:10.5px; font-weight:800; color:var(--text-secondary);">
                <span><i class="live-dot"></i>${esc(item.tie.courtName)}</span>
                <span style="color:var(--accent-gold);">${esc(sl.shortLabel)}</span>
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:12.5px; font-weight:900;">
                <span style="color:${tA.color}">${esc(tA.shortName)}</span>
                <span style="font-variant-numeric:tabular-nums;">${item.match.scoreA} - ${item.match.scoreB}</span>
                <span style="color:${tB.color}">${esc(tB.shortName)}</span>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    </div>
  ` : '';

  // Match selector pills inside this Tie
  const visibleSlots = tieSum.needsDecider ? MATCH_SLOTS : MATCH_SLOTS.slice(0, 4);
  const slotPillsHtml = visibleSlots.map((sl, idx) => {
    const m = tie.matches[idx];
    const isAct = idx === mIdx;
    const isFin = m.status === 'finished';
    const isLive = m.status === 'live';
    const isDec = idx === 4;
    const scoreStr = isFin || isLive ? `${m.scoreA}-${m.scoreB}` : '—';
    return `
      <button class="slot-pill ${isAct ? 'active' : ''} ${isFin ? 'finished' : ''} ${isDec ? 'decider-pill' : ''}" data-slot-idx="${idx}">
        <span>${isLive ? '🔴 ' : ''}${isDec ? 'Đơn QĐ' : esc(sl.shortLabel)}</span>
        <span class="slot-score">${scoreStr}</span>
      </button>
    `;
  }).join('');

  // Tie dropdown for spectator to browse any tie cleanly
  const tieOptions = store.ties.map((t) => {
    const tA = getTeam(t.teamAId);
    const tB = getTeam(t.teamBId);
    const s = summarizeTie(t);
    const hasLive = t.matches.some((m) => m.status === 'live');
    return `<option value="${t.id}" ${t.id === tie.id ? 'selected' : ''}>${hasLive ? '🔴 ' : ''}${esc(t.roundLabel)}: ${esc(tA.shortName)} ${s.winsA}-${s.winsB} ${esc(tB.shortName)}</option>`;
  }).join('');

  const courtSvg = renderCourt25D({
    matchState: match,
    teamA,
    teamB,
    outdoorMode: Boolean(prefs.outdoorMode),
  });

  mainEl.innerHTML = `
    <div class="play-grid-shell spec-grid-shell">
      <div class="play-area-top">
        ${liveStripHtml}

        <div class="tie-selector-bar">
          <select id="selectSpectatorTie" class="tie-select" aria-label="Chọn cặp đấu để xem">
            ${tieOptions}
          </select>
          <span class="badge badge-muted">${esc(tie.courtName)}</span>
        </div>

        <div class="match-slots-strip ${tieSum.needsDecider ? 'has-decider' : ''}">
          ${slotPillsHtml}
        </div>

        ${renderScoreboardSection(tie, mIdx, true)}
      </div>

      <!-- Read-Only Live 2.5D Court (Auto-fits remaining portrait height & fills left column in landscape!) -->
      <section class="court-stage-card play-area-court">
        <div class="court-svg-wrap">${courtSvg}</div>
        <div class="court-legend-bar">
          <span><i class="legend-dot server"></i>Giao: <b>${esc(pos.server.name)}</b> (${pos.serveBox === 'right' ? 'Chẵn' : 'Lẻ'})</span>
          <span><i class="legend-dot receiver"></i>Đỡ: <b>${esc(pos.receiver.name)}</b></span>
        </div>
      </section>

      <!-- Compact Players & Latest Event Bar -->
      <div class="play-area-actions spec-bottom-bar">
        <div class="spectator-player-row">
          <div class="spectator-player-names" style="color:${teamA.color}">${esc(match.playersA.join(' / '))}</div>
          <span style="font-size:10px; font-weight:900; color:var(--text-muted);">VS</span>
          <div class="spectator-player-names" style="text-align:right; color:${teamB.color}">${esc(match.playersB.join(' / '))}</div>
        </div>
        <button class="btn btn-secondary btn-sm" id="btnSpecEventLog" style="width:100%; justify-content:space-between;">
          <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:700; font-size:11.5px;">
            ${match.events[0] ? esc(match.events[0].text) : 'Trận đấu sẵn sàng ở tỷ số 0 - 0 - 2'}
          </span>
          <span class="badge badge-amber" style="flex-shrink:0;">${Icons.log(12)} ${match.events.length}</span>
        </button>
      </div>
    </div>
  `;

  document.getElementById('btnSpecEventLog')?.addEventListener('click', () => openEventLogModal(tie, mIdx, true));

  mainEl.querySelectorAll('[data-watch-tie]').forEach((btn) => {
    btn.addEventListener('click', () => {
      prefs.activeTieId = btn.dataset.watchTie;
      prefs.activeMatchIdx = Number(btn.dataset.watchIdx);
      saveLocalPrefs(prefs);
      render();
    });
  });

  document.getElementById('selectSpectatorTie')?.addEventListener('change', (e) => {
    prefs.activeTieId = e.target.value;
    const t = getActiveTie();
    const liveIdx = t?.matches.findIndex((m) => m.status === 'live') ?? -1;
    prefs.activeMatchIdx = liveIdx !== -1 ? liveIdx : 0;
    saveLocalPrefs(prefs);
    render();
  });

  mainEl.querySelectorAll('[data-slot-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      prefs.activeMatchIdx = Number(btn.dataset.slotIdx);
      saveLocalPrefs(prefs);
      render();
    });
  });
}

// ==================== VIEW: MOBILE REFEREE CONSOLE (REFEREE & ADMIN) ====================
function renderRefereeView() {
  if (!isRefereeOrAdmin()) {
    renderSpectatorLiveView();
    return;
  }

  const tie = getActiveTie();
  if (!tie) {
    mainEl.innerHTML = `
      <div class="card" style="text-align:center; padding:28px 16px;">
        <div style="font-size:38px;">⚖️</div>
        <h3 style="margin:8px 0 6px;">Chưa có trận đấu nào</h3>
        <p style="font-size:13px; color:var(--text-secondary); margin:0 0 14px;">
          Admin BTC cần tạo đội và lịch thi đấu trước khi trọng tài điều hành.
        </p>
        ${isAdmin() ? `<button class="btn btn-primary" id="btnGoAdminFromRef">Đến Quản trị BTC</button>` : ''}
      </div>
    `;
    document.getElementById('btnGoAdminFromRef')?.addEventListener('click', () => switchTab('admin'));
    return;
  }

  const teamA = getTeam(tie.teamAId);
  const teamB = getTeam(tie.teamBId);
  const tieSum = summarizeTie(tie);

  if (prefs.activeMatchIdx === 4 && !tieSum.needsDecider) prefs.activeMatchIdx = 0;
  const mIdx = prefs.activeMatchIdx;
  const match = tie.matches[mIdx];
  const pos = getCourtPositions(match);

  const leftKey = match.leftSideTeam;
  const rightKey = leftKey === 'A' ? 'B' : 'A';
  const leftTeam = leftKey === 'A' ? teamA : teamB;
  const rightTeam = rightKey === 'A' ? teamA : teamB;

  const isDoubles = match.mode === 'doubles';
  const servingTeamObj = match.servingTeam === 'A' ? teamA : teamB;
  const isPreMatch = match.status === 'ready' && match.scoreA === 0 && match.scoreB === 0;

  const tieOptions = store.ties.map((t) => {
    const tA = getTeam(t.teamAId);
    const tB = getTeam(t.teamBId);
    const s = summarizeTie(t);
    return `<option value="${t.id}" ${t.id === tie.id ? 'selected' : ''}>${esc(t.courtName)} • ${esc(tA.shortName)} ${s.winsA}-${s.winsB} ${esc(tB.shortName)}</option>`;
  }).join('');

  const visibleSlots = tieSum.needsDecider ? MATCH_SLOTS : MATCH_SLOTS.slice(0, 4);
  const slotPillsHtml = visibleSlots.map((sl, idx) => {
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
    const nextUnfinished = visibleSlots.findIndex((_, i) => tie.matches[i].status !== 'finished');
    alertsHtml += `
      <div class="alert-banner alert-finished">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
          <span>🏆 KẾT THÚC: ${esc(winTeam.shortName)} thắng ${match.scoreA}-${match.scoreB}</span>
          <span class="badge badge-emerald">Tỷ số Đội: ${tieSum.winsA}-${tieSum.winsB}</span>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:4px;">
          <button class="btn btn-secondary btn-sm" id="btnCopyMatchReport">📋 Copy Zalo</button>
          ${nextUnfinished !== -1 ? `<button class="btn btn-primary btn-sm" id="btnNextMatch" data-next="${nextUnfinished}">Sang ${esc(MATCH_SLOTS[nextUnfinished].shortLabel)} →</button>` : ''}
        </div>
      </div>
    `;
  }

  const courtSvg = renderCourt25D({
    matchState: match,
    teamA,
    teamB,
    outdoorMode: Boolean(prefs.outdoorMode),
  });

  const faultSubLabel = !isDoubles
    ? ''
    : match.serverNumber === 1
    ? 'Chuyển Người Giao #2'
    : 'Đổi Giao Bóng (Side-Out)';

  mainEl.innerHTML = `
    <div class="play-grid-shell ref-grid-shell">
      <div class="play-area-top">
        <div class="tie-selector-bar">
          <select id="selectActiveTie" class="tie-select" aria-label="Chọn cặp đối đầu">${tieOptions}</select>
          <button id="btnOpenLineupFromRef" class="btn btn-secondary btn-sm">${Icons.teams(14)} Đội hình</button>
        </div>

        <div class="match-slots-strip ${tieSum.needsDecider ? 'has-decider' : ''}">
          ${slotPillsHtml}
        </div>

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
        ${isDoubles ? `
          <div class="ref-primary-controls">
            <button class="ref-big-btn btn-score-point" id="btnScorePoint" ${match.status === 'finished' ? 'disabled' : ''}>
              <span class="big-main">+1 ĐIỂM</span>
              <span class="big-sub">Đội giao: ${esc(servingTeamObj.shortName)}</span>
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
    const wasFinished = tie.matches[mIdx].status === 'finished';
    tie.matches[mIdx] = newState;
    render();
    await commitMatchChange(tie, mIdx);
    if (!wasFinished && newState.status === 'finished') {
      await checkAndRunAutoProgression();
    }
  };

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
      ${!readOnly ? `<button class="btn btn-danger btn-sm" id="btnResetMatchPopup">${Icons.undo(14)} Đặt lại 0-0</button>` : `<button class="btn btn-primary btn-sm" data-close-modal>Đóng</button>`}
    </div>
  `);

  document.getElementById('btnCopyLogPopupZalo')?.addEventListener('click', () => copyText(buildTieReportText(tie), 'Đã sao chép biên bản Zalo!'));
  document.getElementById('btnResetMatchPopup')?.addEventListener('click', () => {
    openConfirmModal({
      title: 'Đặt lại tỷ số trận đấu',
      message: 'Đặt lại toàn bộ tỷ số và diễn biến của trận này về 0 - 0?',
      confirmLabel: 'Đặt lại về 0-0',
      danger: true,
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

// ==================== VIEW: ADMIN CONTROL CENTER ====================
function renderAdminDashboard() {
  if (!isAdmin()) {
    switchTab('live');
    return;
  }

  const liveCount = getLiveMatchesList().length;
  const completedTies = store.ties.filter((t) => summarizeTie(t).completed).length;
  const totalPlayers = store.teams.reduce((sum, t) => sum + (t.players?.length || 0), 0);

  const baseUrl = sync.serverInfo?.lanUrl || `${window.location.origin}${window.location.pathname}`;
  const activeFbUrl = sync.firebaseUrl || getConfiguredFirebaseUrl();
  const isConfigFileSet = Boolean(FIREBASE_DB_URL && FIREBASE_DB_URL.trim());
  const dbQuery = activeFbUrl && !isConfigFileSet ? `db=${encodeURIComponent(activeFbUrl)}` : '';
  const viewerUrl = dbQuery ? `${baseUrl}?${dbQuery}` : baseUrl;
  const refereeUrl = dbQuery ? `${baseUrl}?login=referee&${dbQuery}` : `${baseUrl}?login=referee`;
  const pins = store.pins || { adminPin: '8888', refereePin: '1111' };

  const syncStatusBadge = sync.mode === 'firebase'
    ? `<span class="badge badge-emerald">☁️ Firebase Real-time</span>`
    : sync.mode === 'server'
    ? `<span class="badge badge-emerald">● LAN Real-time</span>`
    : `<span class="badge badge-amber">Lưu cục bộ (Chưa bật Cloud)</span>`;

  mainEl.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">👑 Bảng Điều Khiển Admin BTC</h2>
      ${syncStatusBadge}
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

    <!-- Firebase Realtime Database Setup for GitHub Pages -->
    <section class="card" style="border-color:rgba(34,211,238,0.4);">
      <div class="section-header" style="margin-bottom:6px;">
        <h3 class="section-title" style="font-size:14px;">☁️ Đồng Bộ Firebase (GitHub Pages Real-time)</h3>
        <button class="btn btn-secondary btn-sm" id="btnFirebaseGuide">❓ Hướng dẫn</button>
      </div>
      <div style="display:flex; flex-direction:column; gap:7px;">
        <div class="form-group">
          <label class="form-label">Link Firebase Realtime Database URL</label>
          <input id="inputFirebaseUrl" class="form-input" value="${esc(activeFbUrl)}" placeholder="https://binhdan-xxx-default-rtdb.asia-southeast1.firebasedatabase.app" />
        </div>
        <div class="form-row">
          <button class="btn btn-primary btn-sm" id="btnConnectFirebase">🔌 Kết nối & Đồng bộ ngay</button>
          <button class="btn btn-secondary btn-sm" id="btnCopyConfigSnippet">📋 Copy cấu hình config.js</button>
        </div>
        ${activeFbUrl ? `
          <div style="font-size:11px; color:var(--accent-emerald); font-weight:700;">
            ${sync.mode === 'firebase' ? '✅ Đang đồng bộ trực tiếp qua Firebase! Mọi điện thoại Trọng tài & Khán giả tự nhảy điểm tức thì.' : '⚠️ Đã lưu URL — bấm "Kết nối & Đồng bộ ngay" để kích hoạt.'}
          </div>
        ` : `
          <div style="font-size:11px; color:var(--text-secondary);">
            Dán link Firebase Realtime Database vào đây (hoặc vào file <code>js/config.js</code> trên GitHub) để chạy Real-time miễn phí trên GitHub Pages!
          </div>
        `}
      </div>
    </section>

    <!-- Quick Share Links for Spectators & Referees -->
    <section class="card">
      <h3 class="section-title" style="margin-bottom:8px; font-size:14px;">📲 Chia sẻ Link cho Khán giả & Trọng tài</h3>
      <div style="display:flex; flex-direction:column; gap:8px;">
        <div>
          <div class="form-label" style="margin-bottom:3px;">👁️ Link Khán giả (Chỉ xem Trực tiếp, Lịch đấu & BXH):</div>
          <div class="share-link-box">
            <span class="share-link-text">${esc(viewerUrl)}</span>
            <button class="btn btn-primary btn-sm" id="btnCopyViewerLink">Copy</button>
          </div>
        </div>
        <div>
          <div class="form-label" style="margin-bottom:3px;">⚖️ Link Trọng tài sân (Mở thẳng màn hình nhập PIN Trọng tài):</div>
          <div class="share-link-box">
            <span class="share-link-text">${esc(refereeUrl)}</span>
            <button class="btn btn-secondary btn-sm" id="btnCopyRefLink">Copy</button>
          </div>
        </div>
      </div>
    </section>

    <!-- One-Click Tournament Automation Tools -->
    <section class="card">
      <h3 class="section-title" style="margin-bottom:8px; font-size:14px;">⚡ Tự động hóa giải đấu</h3>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:7px;">
        <button class="btn btn-primary btn-sm" id="btnAutoRoundRobin">🔄 Tạo lịch Vòng tròn</button>
        <button class="btn btn-emerald btn-sm" id="btnAutoSemisAdmin">🏆 Tạo Bán kết từ BXH</button>
        <button class="btn btn-secondary btn-sm" id="btnAdminNewTie">+ Tạo cặp đấu lẻ</button>
        <button class="btn btn-secondary btn-sm" id="btnAdminManageRules">📜 Xem Điều lệ</button>
      </div>
    </section>

    <!-- Tournament Settings & PIN Management -->
    <section class="card">
      <h3 class="section-title" style="margin-bottom:8px; font-size:14px;">🔧 Cài đặt giải & Mã PIN bảo mật</h3>
      <div style="display:flex; flex-direction:column; gap:8px;">
        <div class="form-group">
          <label class="form-label">Tên giải đấu</label>
          <input id="setTourName" class="form-input" value="${esc(store.tournamentName)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Thông tin bóng thi đấu BTC</label>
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
        <button class="btn btn-emerald" id="btnSaveSettings">💾 Lưu cài đặt giải & PIN</button>
      </div>
    </section>

    <!-- Data Backup & Reset -->
    <section class="card">
      <h3 class="section-title" style="margin-bottom:8px; font-size:14px;">💾 Sao lưu & Khởi tạo dữ liệu</h3>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:7px;">
        <button class="btn btn-secondary btn-sm" id="btnExportJson">⬇️ Xuất JSON</button>
        <button class="btn btn-secondary btn-sm" id="btnImportJson">⬆️ Nhập JSON</button>
        <button class="btn btn-secondary btn-sm" id="btnLoadSample">🔄 Nạp giải mẫu</button>
        <button class="btn btn-danger btn-sm" id="btnClearAll">🧹 Tạo giải mới trống</button>
      </div>
      <input type="file" id="fileImportJson" accept=".json" style="display:none;" />
    </section>
  `;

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
    showToast('Đang kết nối Firebase...');
    const res = await sync.connectFirebase(rawUrl, store);
    if (res.liveConnected) {
      saveCustomFirebaseUrl(rawUrl);
      if (res.state) store = res.state;
      renderHeader();
      render();
      showToast('✅ Kết nối Firebase Real-time thành công!');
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
        <li>Vào tab <b>Rules</b> của Realtime Database, dán đoạn sau rồi bấm <b>Publish</b> để không bị hết hạn sau 30 ngày:
          <pre style="background:var(--bg-body); padding:8px; border-radius:8px; overflow-x:auto; font-size:11px; margin:6px 0;">{
  "rules": {
    "tournament": {
      ".read": true,
      ".write": true
    }
  }
}</pre>
        </li>
        <li>Quay lại tab <b>Data</b>, copy đường link Database (dạng <code>https://...-default-rtdb.asia-southeast1.firebasedatabase.app</code>) và dán vào file <b>js/config.js</b> trên GitHub (hoặc dán thẳng vào ô Firebase trong tab Quản trị này)!</li>
      </ol>
      <button class="btn btn-primary" data-close-modal>Đã hiểu</button>
    `);
  });

  document.getElementById('btnAutoRoundRobin')?.addEventListener('click', async () => {
    const added = generateRoundRobinTies(store.teams, store.ties);
    if (!added.length) {
      showToast('Tất cả các cặp đấu vòng tròn của các bảng đã được tạo đầy đủ!');
      return;
    }
    store.ties.push(...added);
    await commitFullState(`Đã tự động tạo thêm ${added.length} lượt đấu vòng bảng!`);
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
      saveAuthSession(auth);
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
          store = parsed;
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
    openConfirmModal({
      title: 'Khôi phục dữ liệu mẫu',
      message: 'Khôi phục giải mẫu 8 đội (Bảng A & B → Serie A & Serie B)? Dữ liệu hiện tại sẽ được thay thế.',
      confirmLabel: 'Nạp giải mẫu',
      onConfirm: async () => {
        const currentPins = store.pins || { adminPin: '8888', refereePin: '1111' };
        store = createSampleTournament();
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
    openConfirmModal({
      title: 'Tạo giải mới trống',
      message: 'Xóa toàn bộ đội, VĐV và lịch thi đấu để khởi tạo giải mới từ đầu?',
      confirmLabel: 'Xóa & Tạo mới',
      danger: true,
      onConfirm: async () => {
        const currentPins = store.pins || { adminPin: '8888', refereePin: '1111' };
        store = createEmptyStore();
        store.pins = currentPins;
        await commitFullState('Đã tạo giải mới trống!');
        render();
      },
    });
  });
}

// ==================== VIEW: SCHEDULE & TIES (ADAPTS BY ROLE!) ====================
function renderScheduleView() {
  const filtered = store.ties.filter((t) => {
    if (scheduleFilter === 'live' && !t.matches.some((m) => m.status === 'live')) return false;
    if ((scheduleFilter === 'group' || scheduleFilter === 'knockout') && t.stage !== scheduleFilter) return false;
    if (scheduleTeamFilter && t.teamAId !== scheduleTeamFilter && t.teamBId !== scheduleTeamFilter) return false;
    return true;
  });

  const teamFilterOpts = `<option value="">Tất cả các đội</option>` + store.teams.map(
    (t) => `<option value="${t.id}" ${scheduleTeamFilter === t.id ? 'selected' : ''}>${esc(t.name)} (Bảng ${esc(t.group)})</option>`
  ).join('');

  const cardsHtml = filtered.map((tie) => {
    const teamA = getTeam(tie.teamAId);
    const teamB = getTeam(tie.teamBId);
    const sum = summarizeTie(tie);
    const hasLive = tie.matches.some((m) => m.status === 'live');
    const isCurrent = tie.id === prefs.activeTieId;

    let statusBadge = `<span class="badge badge-muted">Chờ đấu</span>`;
    if (sum.forfeitBy) statusBadge = `<span class="badge badge-danger">Bỏ cuộc (4-0)</span>`;
    else if (sum.completed) statusBadge = `<span class="badge badge-emerald">Hoàn tất</span>`;
    else if (hasLive) statusBadge = `<span class="badge badge-danger"><i class="live-dot"></i>ĐANG ĐẤU</span>`;
    else if (sum.needsDecider) statusBadge = `<span class="badge badge-amber">🔥 Hòa 2-2 → Đơn QĐ</span>`;
    else if (sum.finishedCount > 0) statusBadge = `<span class="badge badge-cyan">Đang diễn ra</span>`;

    const subMatchesHtml = MATCH_SLOTS.slice(0, 4).map((slot, idx) => {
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

    // Role-based actions!
    let actionsHtml = '';
    if (auth.role === 'viewer') {
      actionsHtml = `
        <button class="btn btn-primary btn-sm" data-watch-tie="${tie.id}" style="flex:1;">👁️ Xem trực tiếp sân 2.5D</button>
      `;
    } else if (auth.role === 'referee') {
      actionsHtml = `
        <button class="btn btn-primary btn-sm" data-officiate="${tie.id}">⚖️ Bắt trận</button>
        <button class="btn btn-secondary btn-sm" data-lineup="${tie.id}">📝 Đội hình</button>
        <button class="btn btn-secondary btn-sm" data-copy-tie="${tie.id}">📋 Zalo</button>
      `;
    } else {
      // Admin gets full control
      actionsHtml = `
        <button class="btn btn-primary btn-sm" data-officiate="${tie.id}">⚖️ Bắt trận</button>
        <button class="btn btn-secondary btn-sm" data-lineup="${tie.id}">📝 Đội hình</button>
        <button class="btn btn-secondary btn-sm" data-edit-tie="${tie.id}">✏️ Sân/TT</button>
        <button class="btn btn-secondary btn-sm" data-copy-tie="${tie.id}">📋 Zalo</button>
        <button class="btn btn-danger btn-sm" data-forfeit-tie="${tie.id}">🏳️ 4-0</button>
        <button class="btn btn-secondary btn-sm" data-delete-tie="${tie.id}" title="Xóa cặp đấu">🗑️</button>
      `;
    }

    return `
      <article class="tie-card ${isCurrent ? 'is-active-tie' : ''}">
        <div class="tie-head">
          <span>${esc(tie.roundLabel)} • ${esc(tie.courtName)}${isRefereeOrAdmin() && tie.refereeName ? ` • ${esc(tie.refereeName)}` : ''}</span>
          ${statusBadge}
        </div>
        <div class="tie-versus">
          <div class="tie-team-box">
            <span class="team-dot" style="background:${teamA.color}"></span>
            <span>${esc(teamA.shortName)}</span>
          </div>
          <div class="tie-big-score">${sum.winsA} - ${sum.winsB}</div>
          <div class="tie-team-box right">
            <span>${esc(teamB.shortName)}</span>
            <span class="team-dot" style="background:${teamB.color}"></span>
          </div>
        </div>
        <div class="submatch-mini-grid">${subMatchesHtml}</div>
        <div class="tie-actions">${actionsHtml}</div>
      </article>
    `;
  }).join('');

  mainEl.innerHTML = `
    <div class="section-header">
      <h2 class="section-title">${Icons.paddle(19)} ${isAdmin() ? 'Quản Lý Lịch & Sân' : 'Lịch Thi Đấu & Kết Quả'} (${filtered.length})</h2>
      <div style="display:flex; gap:6px;">
        <button class="btn btn-secondary btn-sm" id="btnQuickBracketFromSched">${Icons.bracket(14)} Sơ đồ cây</button>
        ${isAdmin() ? `<button class="btn btn-primary btn-sm" id="btnAddTie">+ Tạo cặp</button>` : ''}
      </div>
    </div>

    <div class="filter-pills">
      <button class="pill-tab ${scheduleFilter === 'all' ? 'active' : ''}" data-filter="all">Tất cả</button>
      <button class="pill-tab ${scheduleFilter === 'live' ? 'active' : ''}" data-filter="live">🔴 Đang đấu</button>
      <button class="pill-tab ${scheduleFilter === 'group' ? 'active' : ''}" data-filter="group">Vòng bảng</button>
      <button class="pill-tab ${scheduleFilter === 'knockout' ? 'active' : ''}" data-filter="knockout">Loại TT</button>
    </div>

    <select id="selectTeamFilter" class="form-select" style="padding:7px 10px; font-size:12.5px;">
      ${teamFilterOpts}
    </select>

    ${cardsHtml || `<div class="card" style="text-align:center; color:var(--text-secondary);">Không có trận đấu nào phù hợp bộ lọc.</div>`}
  `;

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

  mainEl.querySelectorAll('[data-watch-tie]').forEach((b) => {
    b.addEventListener('click', () => {
      const tie = store.ties.find((t) => t.id === b.dataset.watchTie);
      if (!tie) return;
      prefs.activeTieId = tie.id;
      const liveIdx = tie.matches.findIndex((m) => m.status === 'live');
      prefs.activeMatchIdx = liveIdx !== -1 ? liveIdx : 0;
      saveLocalPrefs(prefs);
      switchTab('live');
    });
  });

  mainEl.querySelectorAll('[data-officiate]').forEach((b) => {
    b.addEventListener('click', () => {
      const tie = store.ties.find((t) => t.id === b.dataset.officiate);
      if (!tie) return;
      prefs.activeTieId = tie.id;
      const sum = summarizeTie(tie);
      const liveIdx = tie.matches.findIndex((m) => m.status === 'live');
      const nextUnfin = tie.matches.findIndex((m, i) => (i < 4 || sum.needsDecider) && m.status !== 'finished');
      prefs.activeMatchIdx = liveIdx !== -1 ? liveIdx : (nextUnfin !== -1 ? nextUnfin : 0);
      saveLocalPrefs(prefs);
      switchTab('referee');
    });
  });

  mainEl.querySelectorAll('[data-lineup]').forEach((b) => {
    b.addEventListener('click', () => {
      const tie = store.ties.find((t) => t.id === b.dataset.lineup);
      if (tie) openLineupModal(tie);
    });
  });

  mainEl.querySelectorAll('[data-edit-tie]').forEach((b) => {
    b.addEventListener('click', () => {
      const tie = store.ties.find((t) => t.id === b.dataset.editTie);
      if (tie) openEditTieMetaModal(tie);
    });
  });

  mainEl.querySelectorAll('[data-copy-tie]').forEach((b) => {
    b.addEventListener('click', () => {
      const tie = store.ties.find((t) => t.id === b.dataset.copyTie);
      if (tie) copyText(buildTieReportText(tie), 'Đã sao chép kết quả Zalo!');
    });
  });

  mainEl.querySelectorAll('[data-forfeit-tie]').forEach((b) => {
    b.addEventListener('click', () => {
      const tie = store.ties.find((t) => t.id === b.dataset.forfeitTie);
      if (tie) openTeamForfeitModal(tie);
    });
  });

  mainEl.querySelectorAll('[data-delete-tie]').forEach((b) => {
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
  const uniqueGroups = [...new Set(store.teams.map((t) => t.group))].sort();

  const subTabsHtml = `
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
      ${renderBracketView({ store, canStartMatch: isRefereeOrAdmin(), seriesFilter: bracketSeriesFilter })}
    `;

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
        prefs.activeTieId = tie.id;
        const liveIdx = tie.matches.findIndex((m) => m.status === 'live');
        const nextUnfin = tie.matches.findIndex((m, i) => (i < 4 || sum.needsDecider) && m.status !== 'finished');
        prefs.activeMatchIdx = liveIdx !== -1 ? liveIdx : (nextUnfin !== -1 ? nextUnfin : 0);
        saveLocalPrefs(prefs);
        switchTab(isRefereeOrAdmin() ? 'referee' : 'live');
      });
    });
    return;
  }

  const tablesHtml = uniqueGroups.map((g) => {
    const gTeams = store.teams.filter((t) => t.group === g);
    const rows = computeGroupStandings(gTeams, store.ties, store.drawOrder || {});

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

    ${tablesHtml || `<div class="card" style="text-align:center; color:var(--text-secondary);">Chưa có bảng đấu nào.</div>`}
  `;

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

  const teamsHtml = store.teams.map((t) => {
    const mCount = t.players.filter((p) => p.gender === 'M').length;
    const fCount = t.players.filter((p) => p.gender === 'F').length;
    return `
      <article class="card">
        <div class="section-header">
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="team-dot" style="background:${t.color}; width:12px; height:12px;"></span>
            <div>
              <div style="font-weight:900; font-size:14px;">${esc(t.name)}</div>
              <div style="font-size:11.5px; color:var(--text-secondary);">Bảng ${esc(t.group)} • HLV/ĐT: ${esc(t.captain || '—')} • ${mCount} Nam, ${fCount} Nữ</div>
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
      <h2 class="section-title">👥 Quản Lý Đội & VĐV (${store.teams.length})</h2>
      <button class="btn btn-primary btn-sm" id="btnNewTeam">+ Thêm đội</button>
    </div>

    ${teamsHtml || `<div class="card" style="text-align:center; color:var(--text-secondary);">Chưa có đội nào. Nhấn "+ Thêm đội" để bắt đầu!</div>`}
  `;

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
  mainEl.innerHTML = `
    <section class="card" style="display:flex; align-items:center; gap:12px;">
      <img src="./assets/logo.jpg" alt="Logo Bính Dần" style="width:60px; height:60px; border-radius:14px; border:2px solid var(--accent-tiger); object-fit:cover;" />
      <div>
        <h2 style="margin:0; font-size:15.5px; color:var(--accent-tiger);">ĐIỀU LỆ ${esc(store.tournamentName)}</h2>
        <p style="margin:3px 0 0; font-size:12px; color:var(--text-secondary);">
          Luật Pickleball theo QĐ số 494/QĐ-TDTTVN (26/5/2025) • ${esc(store.ballInfo || 'Bóng thi đấu BTC công bố')}.
        </p>
      </div>
    </section>

    <section class="card">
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
  `;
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
                <img src="./assets/logo.jpg" alt="Mặt Hổ Bính Dần" />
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

function openEditTieMetaModal(tie) {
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
        <input id="edTieCourt" class="form-input" value="${esc(tie.courtName)}" />
      </div>
      <div class="form-group">
        <label class="form-label">Trọng tài phụ trách</label>
        <input id="edTieRef" class="form-input" value="${esc(tie.refereeName || '')}" />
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
  if (store.teams.length < 2) {
    showToast('Cần ít nhất 2 đội để tạo lượt đối đầu!');
    return;
  }
  const teamOpts = store.teams.map((t) => `<option value="${t.id}">${esc(t.name)} (Bảng ${esc(t.group)})</option>`).join('');
  openModal(`
    <div class="modal-header">
      <h3>${Icons.paddle(18)} Tạo Lượt Đối Đầu Mới</h3>
      <button class="close-modal-btn" data-close-modal>✕</button>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Vòng đấu</label>
        <select id="newTieStage" class="form-select">
          <option value="group">Vòng bảng (15đ chạm)</option>
          <option value="knockout">Loại trực tiếp (14-14 + Đơn QĐ)</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Sân thi đấu</label>
        <input id="newTieCourt" class="form-input" value="Sân 1" />
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Tên vòng / Lượt</label>
        <input id="newTieLabel" class="form-input" value="Bảng A • Lượt mới" />
      </div>
      <div class="form-group">
        <label class="form-label">Trọng tài sân</label>
        <input id="newTieRef" class="form-input" value="Trọng tài chính" />
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Đội A</label>
        <select id="newTieTeamA" class="form-select">${teamOpts}</select>
      </div>
      <div class="form-group">
        <label class="form-label">Đội B</label>
        <select id="newTieTeamB" class="form-select">${teamOpts}</select>
      </div>
    </div>
    <button class="btn btn-primary" id="btnConfirmCreateTie">Tạo cặp đấu (4 trận đôi)</button>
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
      showToast('Vui lòng chọn 2 đội khác nhau!');
      return;
    }
    const teamA = getTeam(tAId);
    const teamB = getTeam(tBId);
    const stage = document.getElementById('newTieStage').value;
    const tie = createTie({
      stage,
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
    await commitFullState('Đã tạo lượt đối đầu mới!');
    render();
  });
}

function openTeamEditorModal(existingTeam) {
  const isNew = !existingTeam;
  const draft = existingTeam
    ? JSON.parse(JSON.stringify(existingTeam))
    : {
        id: uid('team'),
        name: '',
        shortName: '',
        captain: '',
        group: 'A',
        color: '#F97316',
        players: [
          { id: uid('p'), name: 'Nam 1', gender: 'M' },
          { id: uid('p'), name: 'Nam 2', gender: 'M' },
          { id: uid('p'), name: 'Nữ 1', gender: 'F' },
          { id: uid('p'), name: 'Nữ 2', gender: 'F' },
        ],
      };

  const drawEditor = () => {
    openModal(`
      <div class="modal-header">
        <h3>${Icons.teams(18)} ${isNew ? 'Thêm Đội Mới' : 'Chỉnh Sửa Đội'}</h3>
        <button class="close-modal-btn" data-close-modal>✕</button>
      </div>
      <div class="form-group">
        <label class="form-label">Tên đội đầy đủ</label>
        <input id="edTeamName" class="form-input" value="${esc(draft.name)}" placeholder="VD: CLB Bính Dần Pick" />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Tên ngắn (hiển thị bảng điểm)</label>
          <input id="edShortName" class="form-input" value="${esc(draft.shortName)}" placeholder="VD: Bính Dần" />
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
          <label class="form-label">Đội trưởng / HLV</label>
          <input id="edCaptain" class="form-input" value="${esc(draft.captain)}" placeholder="Tên đội trưởng" />
        </div>
        <div class="form-group">
          <label class="form-label">Màu áo đội</label>
          <input id="edColor" type="color" class="form-input" style="height:39px; padding:3px;" value="${draft.color}" />
        </div>
      </div>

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

      <button class="btn btn-emerald" id="btnSaveTeam">💾 Lưu thông tin đội</button>
    `);

    const syncFields = () => {
      draft.name = document.getElementById('edTeamName').value.trim();
      draft.shortName = document.getElementById('edShortName').value.trim() || draft.name.slice(0, 12);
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
        showToast('Vui lòng nhập tên đội!');
        return;
      }
      if (isNew) store.teams.push(draft);
      else {
        const idx = store.teams.findIndex((t) => t.id === draft.id);
        if (idx !== -1) store.teams[idx] = draft;
      }
      closeModal();
      await commitFullState('Đã lưu thông tin đội!');
      render();
    });
  };

  drawEditor();
}

// ==================== ROUTER & BOOT ====================
function switchTab(tab) {
  activeTab = tab;
  renderBottomNav();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function render() {
  const isLockedView = activeTab === 'referee' || activeTab === 'live';
  mainEl.classList.toggle('viewport-locked', isLockedView);
  document.body.classList.toggle('has-locked-view', isLockedView);

  if (activeTab === 'live') renderSpectatorLiveView();
  else if (activeTab === 'referee') renderRefereeView();
  else if (activeTab === 'admin') renderAdminDashboard();
  else if (activeTab === 'schedule') renderScheduleView();
  else if (activeTab === 'standings') renderStandingsView();
  else if (activeTab === 'teams') renderTeamsView();
  else if (activeTab === 'rules') renderRulesView();
}

// Header Event Bindings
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

btnRoleAuth.addEventListener('click', () => openAuthModal('referee'));

// Boot & Connect Real-Time Sync
async function boot() {
  applyPreferences();
  renderHeader();
  renderBottomNav();
  render();

  const res = await sync.connect(store, auth.pin);
  if (res.liveConnected) {
    store = res.state;
    renderHeader();
    render();
  }

  // Optional direct login prompt via URL ?login=referee or ?login=admin
  const params = new URLSearchParams(window.location.search);
  const loginHint = params.get('login');
  if ((loginHint === 'referee' || loginHint === 'admin') && auth.role === 'viewer') {
    openPinLoginModal(loginHint);
  }
}

boot();
