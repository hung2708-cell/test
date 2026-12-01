/**
 * Tournament State Store, Multi-Backend Real-Time Sync Client & Role Auth
 * Supports 3 modes seamlessly (auto-detected):
 *  1. Firebase Realtime Database (GitHub Pages Real-time Sync via REST + SSE)
 *  2. Local Python LAN Server (server.py via /api/state + SSE)
 *  3. Offline / Static localStorage fallback
 */

import { createInitialMatchState, MATCH_SLOTS } from './rules.js';
import { FIREBASE_DB_URL } from './config.js';

const STORAGE_KEY = 'binhdan_pickleball_v3';
const PREFS_KEY = 'binhdan_pickleball_prefs_v1';
const AUTH_KEY = 'binhdan_pickleball_auth_v1';
const FB_URL_KEY = 'binhdan_firebase_url_v1';

let idCounter = 100;
export function uid(prefix = 'id') {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

// ==================== FIREBASE URL HELPERS ====================
export function normalizeFirebaseUrl(url) {
  const s = String(url || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https:\/\/.+/.test(s)) return '';
  return s.replace(/\.json$/i, '');
}

export function getConfiguredFirebaseUrl() {
  // Priority 1: URL query ?db=https://...
  try {
    const params = new URLSearchParams(window.location.search);
    const qDb = normalizeFirebaseUrl(params.get('db'));
    if (qDb) {
      localStorage.setItem(FB_URL_KEY, qDb);
      return qDb;
    }
  } catch (_) {}

  // Priority 2: Hardcoded js/config.js (best for GitHub Pages!)
  const cfgDb = normalizeFirebaseUrl(FIREBASE_DB_URL);
  if (cfgDb) return cfgDb;

  // Priority 3: Saved via Admin Dashboard on this device
  try {
    return normalizeFirebaseUrl(localStorage.getItem(FB_URL_KEY));
  } catch (_) {
    return '';
  }
}

export function saveCustomFirebaseUrl(url) {
  const clean = normalizeFirebaseUrl(url);
  try {
    if (clean) localStorage.setItem(FB_URL_KEY, clean);
    else localStorage.removeItem(FB_URL_KEY);
  } catch (_) {}
  return clean;
}

// ==================== USER LOCAL PREFERENCES (PER DEVICE) ====================
export function loadLocalPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return {
    outdoorMode: false,
    soundEnabled: true,
    activeTieId: 'tie_a1',
    activeMatchIdx: 3,
  };
}

export function saveLocalPrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch (_) {}
}

// ==================== ROLE SESSION AUTH ====================
export function loadAuthSession() {
  try {
    const raw = sessionStorage.getItem(AUTH_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && ['viewer', 'referee', 'admin'].includes(parsed.role)) {
        return {
          role: parsed.role,
          pin: parsed.pin || '',
          referee: parsed.referee || null,
        };
      }
    }
  } catch (_) {}
  return { role: 'viewer', pin: '', referee: null };
}

export function saveAuthSession(session) {
  try {
    sessionStorage.setItem(AUTH_KEY, JSON.stringify(session));
  } catch (_) {}
}

// ==================== FIREBASE NORMALIZATION HELPERS ====================
function toArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val.filter((x) => x !== undefined);
  if (typeof val === 'object') {
    return Object.keys(val)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => val[k])
      .filter((x) => x !== undefined);
  }
  return [];
}

function normalizeMatch(m, stage, idx) {
  const mode = idx === 4 ? 'singles_decider' : 'doubles';
  const base = createInitialMatchState({ stage: m?.stage || stage || 'group', mode });
  if (!m || typeof m !== 'object') return base;
  return {
    ...base,
    ...m,
    playersA: toArray(m.playersA).length ? toArray(m.playersA) : base.playersA,
    playersB: toArray(m.playersB).length ? toArray(m.playersB) : base.playersB,
    singlesOrderA: toArray(m.singlesOrderA),
    singlesOrderB: toArray(m.singlesOrderB),
    evenPlayerIdx: {
      A: m.evenPlayerIdx?.A ?? 0,
      B: m.evenPlayerIdx?.B ?? 0,
    },
    timeoutsLeft: {
      A: m.timeoutsLeft?.A ?? 2,
      B: m.timeoutsLeft?.B ?? 2,
    },
    events: toArray(m.events),
    history: toArray(m.history),
  };
}

function normalizeLineup4(raw) {
  const arr = [0, 1, 2, 3].map((i) => {
    const slot = raw?.[i];
    return [slot?.[0] ?? null, slot?.[1] ?? null];
  });
  return arr;
}

function normalizeTie(tie) {
  const stage = tie.stage || 'group';
  const matches = [0, 1, 2, 3, 4].map((idx) => normalizeMatch(tie.matches?.[idx], stage, idx));
  return {
    ...tie,
    stage,
    series: tie.series || null,
    bracketKey: tie.bracketKey || null,
    roundLabel: tie.roundLabel || 'Vòng bảng',
    group: tie.group || 'A',
    courtName: tie.courtName || 'Sân 1',
    refereeName: tie.refereeName || '',
    lineupA: normalizeLineup4(tie.lineupA),
    lineupB: normalizeLineup4(tie.lineupB),
    singlesOrderA: toArray(tie.singlesOrderA),
    singlesOrderB: toArray(tie.singlesOrderB),
    matches,
    teamForfeitBy: tie.teamForfeitBy || null,
  };
}

export function defaultTournamentInfo() {
  return {
    subtitle: 'Giải Pickleball Đồng Đội 4 Trận Đôi — Chuẩn QĐ 494',
    dateText: 'Chủ nhật • Khai mạc 07:30',
    location: 'Cụm sân Pickleball Bính Dần',
    organizer: 'Ban Tổ Chức CLB Bính Dần',
    contact: '',
    description: '',
    logoUrl: '',
    bannerUrl: '',
    gallery: [],
  };
}

export function defaultRefereesList() {
  return [
    { id: 'ref_1', name: 'TT. Nguyễn Văn An', pin: '1101', court: 'Sân 1', phone: '', active: true },
    { id: 'ref_2', name: 'TT. Trần Minh Quân', pin: '1102', court: 'Sân 2', phone: '', active: true },
    { id: 'ref_3', name: 'TT. Lê Quốc Huy', pin: '1103', court: 'Sân 3', phone: '', active: true },
    { id: 'ref_4', name: 'TT. Phạm Thu Trang', pin: '1104', court: 'Sân 4', phone: '', active: true },
  ];
}

export function normalizeTournamentInfo(raw) {
  const base = defaultTournamentInfo();
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    gallery: toArray(raw.gallery)
      .filter((img) => img && typeof img === 'object' && img.url)
      .map((img) => ({
        id: img.id || uid('img'),
        url: String(img.url),
        caption: String(img.caption || ''),
        uploadedAt: img.uploadedAt || '',
      })),
  };
}

export function normalizeReferees(raw) {
  return toArray(raw)
    .filter((r) => r && typeof r === 'object')
    .map((r, idx) => ({
      id: r.id || uid(`ref${idx + 1}`),
      name: String(r.name || `Trọng tài ${idx + 1}`),
      pin: r.pin != null ? String(r.pin) : '',
      court: String(r.court || ''),
      phone: String(r.phone || ''),
      active: r.active !== false,
    }));
}

export function normalizeStore(raw) {
  if (!raw || typeof raw !== 'object') return createSampleTournament();
  const teams = toArray(raw.teams).map((t) => ({
    ...t,
    players: toArray(t.players),
  }));
  const ties = toArray(raw.ties).map(normalizeTie);
  const courts = toArray(raw.courts).length ? toArray(raw.courts) : ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'];
  const groups = toArray(raw.groups).length ? toArray(raw.groups) : ['A', 'B'];
  return {
    ...raw,
    tournamentName: raw.tournamentName || 'GIẢI BÍNH DẦN PICKLEBALL',
    ballInfo: raw.ballInfo || '',
    tournamentInfo: normalizeTournamentInfo(raw.tournamentInfo),
    pins: {
      adminPin: String(raw.pins?.adminPin || '8888'),
      refereePin: String(raw.pins?.refereePin || '1111'),
    },
    groups,
    courts,
    referees: Array.isArray(raw.referees) || (raw.referees && typeof raw.referees === 'object')
      ? normalizeReferees(raw.referees)
      : defaultRefereesList(),
    teams,
    ties,
    drawOrder: raw.drawOrder && typeof raw.drawOrder === 'object' ? raw.drawOrder : {},
  };
}

export function toFirebasePayload(state) {
  const tiesById = {};
  const tieOrder = [];
  (state.ties || []).forEach((t) => {
    tieOrder.push(t.id);
    tiesById[t.id] = t;
  });
  return {
    tournamentName: state.tournamentName || 'GIẢI BÍNH DẦN PICKLEBALL',
    ballInfo: state.ballInfo || '',
    tournamentInfo: normalizeTournamentInfo(state.tournamentInfo),
    pins: state.pins || { adminPin: '8888', refereePin: '1111' },
    groups: state.groups || ['A', 'B'],
    courts: state.courts || ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'],
    referees: normalizeReferees(state.referees),
    teams: state.teams || [],
    drawOrder: state.drawOrder || {},
    tieOrder,
    tiesById,
    _updatedAt: new Date().toISOString(),
  };
}

export function fromFirebasePayload(fb) {
  if (!fb || typeof fb !== 'object') return null;
  const teams = toArray(fb.teams).map((t) => ({
    ...t,
    players: toArray(t.players),
  }));

  let ties = [];
  if (fb.tiesById && typeof fb.tiesById === 'object') {
    const order = toArray(fb.tieOrder);
    const seen = new Set();
    order.forEach((id) => {
      if (fb.tiesById[id]) {
        ties.push(normalizeTie(fb.tiesById[id]));
        seen.add(id);
      }
    });
    Object.keys(fb.tiesById).forEach((id) => {
      if (!seen.has(id) && fb.tiesById[id]) {
        ties.push(normalizeTie(fb.tiesById[id]));
      }
    });
  } else if (fb.ties) {
    ties = toArray(fb.ties).map(normalizeTie);
  }

  return normalizeStore({
    tournamentName: fb.tournamentName || 'GIẢI BÍNH DẦN PICKLEBALL',
    ballInfo: fb.ballInfo || '',
    tournamentInfo: fb.tournamentInfo,
    pins: {
      adminPin: String(fb.pins?.adminPin || '8888'),
      refereePin: String(fb.pins?.refereePin || '1111'),
    },
    groups: toArray(fb.groups).length ? toArray(fb.groups) : ['A', 'B'],
    courts: toArray(fb.courts).length ? toArray(fb.courts) : ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'],
    referees: fb.referees,
    teams,
    ties,
    drawOrder: fb.drawOrder && typeof fb.drawOrder === 'object' ? fb.drawOrder : {},
  });
}

function applyFirebasePathPatch(rootObj, path, data, isPatch = false) {
  if (!path || path === '/') {
    if (isPatch && rootObj && typeof rootObj === 'object' && data && typeof data === 'object') {
      return { ...rootObj, ...data };
    }
    return data;
  }
  const parts = path.split('/').filter(Boolean);
  const clone = rootObj ? JSON.parse(JSON.stringify(rootObj)) : {};
  let curr = clone;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (curr[k] == null || typeof curr[k] !== 'object') curr[k] = {};
    curr = curr[k];
  }
  const last = parts[parts.length - 1];
  if (isPatch && curr[last] && typeof curr[last] === 'object' && data && typeof data === 'object') {
    curr[last] = { ...curr[last], ...data };
  } else if (data === null) {
    delete curr[last];
  } else {
    curr[last] = data;
  }
  return clone;
}

// ==================== TIE & SAMPLE DATA BUILDERS ====================
export function createTie({
  id = uid('tie'),
  stage = 'group',
  series = null, // 'A' | 'B' | null
  bracketKey = null, // 'SA_SF1' | 'SA_SF2' | 'SA_F' | 'SA_3RD' | 'SB_SF1' | 'SB_SF2' | 'SB_F' | 'SB_3RD'
  roundLabel = 'Vòng bảng',
  group = 'A',
  courtName = 'Sân 1',
  refereeName = 'Trọng tài sân',
  teamAId,
  teamBId,
  teamA,
  teamB,
  lineupA = null,
  lineupB = null,
  singlesOrderA = null,
  singlesOrderB = null,
}) {
  const autoLineup = (team) => {
    const females = team.players.filter((p) => p.gender === 'F');
    const males = team.players.filter((p) => p.gender === 'M');
    return [
      [females[0]?.id || null, females[1]?.id || null],
      [males[0]?.id || null, males[1]?.id || null],
      [males[2]?.id || males[0]?.id || null, females[2]?.id || females[0]?.id || null],
      [males[3]?.id || males[1]?.id || null, females[3]?.id || females[1]?.id || null],
    ];
  };

  const autoSingles = (team) => {
    const males = team.players.filter((p) => p.gender === 'M');
    const females = team.players.filter((p) => p.gender === 'F');
    return [
      males[0] || { id: 'm1', name: 'Nam 1', gender: 'M' },
      females[0] || { id: 'f1', name: 'Nữ 1', gender: 'F' },
      males[1] || males[0] || { id: 'm2', name: 'Nam 2', gender: 'M' },
      females[1] || females[0] || { id: 'f2', name: 'Nữ 2', gender: 'F' },
    ].map((p) => ({ id: p.id, name: p.name, gender: p.gender }));
  };

  const lA = lineupA || autoLineup(teamA);
  const lB = lineupB || autoLineup(teamB);
  const sA = singlesOrderA || autoSingles(teamA);
  const sB = singlesOrderB || autoSingles(teamB);

  const nameOf = (team, pid, fallback) => team.players.find((p) => p.id === pid)?.name || fallback;

  const matches = MATCH_SLOTS.map((slot, idx) => {
    if (idx < 4) {
      return createInitialMatchState({
        stage,
        mode: 'doubles',
        playersA: [
          nameOf(teamA, lA[idx]?.[0], `${teamA.shortName} 1`),
          nameOf(teamA, lA[idx]?.[1], `${teamA.shortName} 2`),
        ],
        playersB: [
          nameOf(teamB, lB[idx]?.[0], `${teamB.shortName} 1`),
          nameOf(teamB, lB[idx]?.[1], `${teamB.shortName} 2`),
        ],
      });
    }
    return createInitialMatchState({
      stage,
      mode: 'singles_decider',
      playersA: [sA[0]?.name || 'VĐV A'],
      playersB: [sB[0]?.name || 'VĐV B'],
      singlesOrderA: sA,
      singlesOrderB: sB,
    });
  });

  return {
    id,
    stage,
    series,
    bracketKey,
    roundLabel,
    group,
    courtName,
    refereeName,
    teamAId,
    teamBId,
    lineupA: lA,
    lineupB: lB,
    singlesOrderA: sA,
    singlesOrderB: sB,
    matches,
    teamForfeitBy: null,
    createdAt: new Date().toISOString(),
  };
}

export function generateRoundRobinTies(teams, existingTies, courts = ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'], referees = []) {
  const groups = [...new Set(teams.map((t) => t.group))].sort();
  const courtList = Array.isArray(courts) && courts.length ? courts : ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'];
  const created = [];
  let courtCounter = 0;

  for (const g of groups) {
    const gTeams = teams.filter((t) => t.group === g);
    let roundIdx = 1;
    for (let i = 0; i < gTeams.length; i++) {
      for (let j = i + 1; j < gTeams.length; j++) {
        const tA = gTeams[i];
        const tB = gTeams[j];
        const exists = existingTies.some(
          (tie) =>
            tie.stage === 'group' &&
            ((tie.teamAId === tA.id && tie.teamBId === tB.id) ||
              (tie.teamAId === tB.id && tie.teamBId === tA.id))
        );
        if (!exists) {
          const assignedCourt = courtList[courtCounter % courtList.length];
          const assignedRef = (referees || []).find((r) => r.active !== false && r.court === assignedCourt);
          created.push(
            createTie({
              stage: 'group',
              roundLabel: `Bảng ${g} • Lượt ${roundIdx}`,
              group: g,
              courtName: assignedCourt,
              refereeName: assignedRef ? assignedRef.name : 'Trọng tài sân',
              teamAId: tA.id,
              teamBId: tB.id,
              teamA: tA,
              teamB: tB,
            })
          );
          courtCounter += 1;
        }
        roundIdx += 1;
      }
    }
  }
  return created;
}

function makeFinishedDoubles(stage, playersA, playersB, scoreA, scoreB) {
  const m = createInitialMatchState({ stage, mode: 'doubles', playersA, playersB });
  m.scoreA = scoreA;
  m.scoreB = scoreB;
  m.status = 'finished';
  m.winner = scoreA > scoreB ? 'A' : 'B';
  m.courtSwitched = Math.max(scoreA, scoreB) >= 8;
  m.finishedAt = new Date().toISOString();
  m.events = [
    { time: '09:42', type: 'finish', callout: `${scoreA} - ${scoreB}`, text: `Kết thúc trận: ${scoreA} - ${scoreB}` },
  ];
  return m;
}

export function createSampleTournament() {
  const teams = [
    {
      id: 't_hovang',
      name: 'CLB Hổ Vàng Bính Dần',
      shortName: 'Hổ Vàng',
      captain: 'Nguyễn Minh Quân',
      group: 'A',
      color: '#F97316',
      players: [
        { id: 'hv_m1', name: 'Minh Quân', gender: 'M' },
        { id: 'hv_m2', name: 'Đức Anh', gender: 'M' },
        { id: 'hv_m3', name: 'Hoàng Nam', gender: 'M' },
        { id: 'hv_m4', name: 'Quốc Bảo', gender: 'M' },
        { id: 'hv_f1', name: 'Thu Hà', gender: 'F' },
        { id: 'hv_f2', name: 'Ngọc Lan', gender: 'F' },
        { id: 'hv_f3', name: 'Khánh Linh', gender: 'F' },
        { id: 'hv_f4', name: 'Phương Thảo', gender: 'F' },
      ],
    },
    {
      id: 't_manhho',
      name: 'Mãnh Hổ Pickleball',
      shortName: 'Mãnh Hổ',
      captain: 'Trần Tuấn Kiệt',
      group: 'A',
      color: '#38BDF8',
      players: [
        { id: 'mh_m1', name: 'Tuấn Kiệt', gender: 'M' },
        { id: 'mh_m2', name: 'Văn Hùng', gender: 'M' },
        { id: 'mh_m3', name: 'Gia Huy', gender: 'M' },
        { id: 'mh_m4', name: 'Trung Kiên', gender: 'M' },
        { id: 'mh_f1', name: 'Minh Thư', gender: 'F' },
        { id: 'mh_f2', name: 'Hải Yến', gender: 'F' },
        { id: 'mh_f3', name: 'Quỳnh Anh', gender: 'F' },
        { id: 'mh_f4', name: 'Thùy Dung', gender: 'F' },
      ],
    },
    {
      id: 't_sonlam',
      name: 'Sơn Lâm Pick Club',
      shortName: 'Sơn Lâm',
      captain: 'Lê Thanh Tùng',
      group: 'A',
      color: '#10B981',
      players: [
        { id: 'sl_m1', name: 'Thanh Tùng', gender: 'M' },
        { id: 'sl_m2', name: 'Hữu Phước', gender: 'M' },
        { id: 'sl_m3', name: 'Anh Dũng', gender: 'M' },
        { id: 'sl_m4', name: 'Nhật Minh', gender: 'M' },
        { id: 'sl_f1', name: 'Lan Phương', gender: 'F' },
        { id: 'sl_f2', name: 'Mỹ Linh', gender: 'F' },
        { id: 'sl_f3', name: 'Bảo Ngọc', gender: 'F' },
        { id: 'sl_f4', name: 'Tâm An', gender: 'F' },
      ],
    },
    {
      id: 't_holua',
      name: 'CLB Hổ Lửa 86',
      shortName: 'Hổ Lửa',
      captain: 'Bùi Xuân Bách',
      group: 'A',
      color: '#EC4899',
      players: [
        { id: 'hl_m1', name: 'Xuân Bách', gender: 'M' },
        { id: 'hl_m2', name: 'Khắc Tiệp', gender: 'M' },
        { id: 'hl_m3', name: 'Tấn Phát', gender: 'M' },
        { id: 'hl_m4', name: 'Mạnh Cường', gender: 'M' },
        { id: 'hl_f1', name: 'Kiều Oanh', gender: 'F' },
        { id: 'hl_f2', name: 'Thanh Trúc', gender: 'F' },
        { id: 'hl_f3', name: 'Tú Anh', gender: 'F' },
        { id: 'hl_f4', name: 'Ngọc Diệp', gender: 'F' },
      ],
    },
    {
      id: 't_bachho',
      name: 'Bạch Hổ United',
      shortName: 'Bạch Hổ',
      captain: 'Phạm Quang Vinh',
      group: 'B',
      color: '#A855F7',
      players: [
        { id: 'bh_m1', name: 'Quang Vinh', gender: 'M' },
        { id: 'bh_m2', name: 'Đình Trọng', gender: 'M' },
        { id: 'bh_m3', name: 'Công Danh', gender: 'M' },
        { id: 'bh_m4', name: 'Thành Đạt', gender: 'M' },
        { id: 'bh_f1', name: 'Ngọc Bích', gender: 'F' },
        { id: 'bh_f2', name: 'Thanh Hằng', gender: 'F' },
        { id: 'bh_f3', name: 'Diệu Nhi', gender: 'F' },
        { id: 'bh_f4', name: 'Kim Ngân', gender: 'F' },
      ],
    },
    {
      id: 't_luarung',
      name: 'Lửa Rừng Bính Dần',
      shortName: 'Lửa Rừng',
      captain: 'Vũ Hải Đăng',
      group: 'B',
      color: '#EF4444',
      players: [
        { id: 'lr_m1', name: 'Hải Đăng', gender: 'M' },
        { id: 'lr_m2', name: 'Xuân Trường', gender: 'M' },
        { id: 'lr_m3', name: 'Hoài Bảo', gender: 'M' },
        { id: 'lr_m4', name: 'Tiến Đạt', gender: 'M' },
        { id: 'lr_f1', name: 'Hồng Nhung', gender: 'F' },
        { id: 'lr_f2', name: 'Mai Anh', gender: 'F' },
        { id: 'lr_f3', name: 'Ánh Tuyết', gender: 'F' },
        { id: 'lr_f4', name: 'Nhã Phương', gender: 'F' },
      ],
    },
    {
      id: 't_longho',
      name: 'Long Hổ Hội',
      shortName: 'Long Hổ',
      captain: 'Đặng Hoàng Long',
      group: 'B',
      color: '#EAB308',
      players: [
        { id: 'lh_m1', name: 'Hoàng Long', gender: 'M' },
        { id: 'lh_m2', name: 'Thế Anh', gender: 'M' },
        { id: 'lh_m3', name: 'Việt Hoàng', gender: 'M' },
        { id: 'lh_m4', name: 'Minh Triết', gender: 'M' },
        { id: 'lh_f1', name: 'Bích Ngọc', gender: 'F' },
        { id: 'lh_f2', name: 'Thảo My', gender: 'F' },
        { id: 'lh_f3', name: 'Yến Nhi', gender: 'F' },
        { id: 'lh_f4', name: 'Gia Hân', gender: 'F' },
      ],
    },
    {
      id: 't_manhlong',
      name: 'Mãnh Long Pick',
      shortName: 'Mãnh Long',
      captain: 'Ngô Bảo Khánh',
      group: 'B',
      color: '#14B8A6',
      players: [
        { id: 'ml_m1', name: 'Bảo Khánh', gender: 'M' },
        { id: 'ml_m2', name: 'Trọng Nghĩa', gender: 'M' },
        { id: 'ml_m3', name: 'Hồng Sơn', gender: 'M' },
        { id: 'ml_m4', name: 'Minh Đức', gender: 'M' },
        { id: 'ml_f1', name: 'Lan Anh', gender: 'F' },
        { id: 'ml_f2', name: 'Hoài Thương', gender: 'F' },
        { id: 'ml_f3', name: 'Thu Trang', gender: 'F' },
        { id: 'ml_f4', name: 'Vân Khánh', gender: 'F' },
      ],
    },
  ];

  const byId = Object.fromEntries(teams.map((t) => [t.id, t]));

  const makeDoneTie = ({ id, roundLabel, group, courtName, teamAId, teamBId, scores }) => {
    const t = createTie({
      id,
      stage: 'group',
      roundLabel,
      group,
      courtName,
      teamAId,
      teamBId,
      teamA: byId[teamAId],
      teamB: byId[teamBId],
    });
    scores.forEach(([sA, sB], idx) => {
      t.matches[idx] = makeFinishedDoubles('group', t.matches[idx].playersA, t.matches[idx].playersB, sA, sB);
    });
    return t;
  };

  // GROUP A: 5/6 ties finished; last tie (Hổ Vàng vs Mãnh Hổ) is LIVE at Match 4 (14-12-1 -> 1 point finishes Group A & triggers auto-transfer to Serie A & Serie B!)
  const tieA1 = createTie({
    id: 'tie_a1',
    stage: 'group',
    roundLabel: 'Bảng A • Lượt cuối',
    group: 'A',
    courtName: 'Sân 1',
    refereeName: 'TT. Nguyễn Văn An',
    teamAId: 't_hovang',
    teamBId: 't_manhho',
    teamA: byId.t_hovang,
    teamB: byId.t_manhho,
  });
  tieA1.matches[0] = makeFinishedDoubles('group', tieA1.matches[0].playersA, tieA1.matches[0].playersB, 15, 11);
  tieA1.matches[1] = makeFinishedDoubles('group', tieA1.matches[1].playersA, tieA1.matches[1].playersB, 13, 15);
  tieA1.matches[2] = makeFinishedDoubles('group', tieA1.matches[2].playersA, tieA1.matches[2].playersB, 15, 12);
  tieA1.matches[3].status = 'live';
  tieA1.matches[3].scoreA = 14;
  tieA1.matches[3].scoreB = 12;
  tieA1.matches[3].servingTeam = 'A';
  tieA1.matches[3].serverNumber = 1;
  tieA1.matches[3].activeServerCourt = 'right';
  tieA1.matches[3].courtSwitched = true;
  tieA1.matches[3].events = [
    { time: '16:25', type: 'point', team: 'A', callout: '14 - 12 - 1', text: 'MATCH POINT! Hổ Vàng dẫn 14-12-1 (còn 1 điểm kết thúc Bảng A!)' },
  ];

  const tieA2 = makeDoneTie({ id: 'tie_a2', roundLabel: 'Bảng A • Lượt 1', group: 'A', courtName: 'Sân 1', teamAId: 't_hovang', teamBId: 't_sonlam', scores: [[15, 10], [15, 12], [11, 15], [15, 9]] });
  const tieA3 = makeDoneTie({ id: 'tie_a3', roundLabel: 'Bảng A • Lượt 2', group: 'A', courtName: 'Sân 2', teamAId: 't_hovang', teamBId: 't_holua', scores: [[15, 8], [15, 11], [15, 10], [12, 15]] });
  const tieA4 = makeDoneTie({ id: 'tie_a4', roundLabel: 'Bảng A • Lượt 3', group: 'A', courtName: 'Sân 2', teamAId: 't_manhho', teamBId: 't_sonlam', scores: [[15, 11], [12, 15], [15, 13], [15, 9]] });
  const tieA5 = makeDoneTie({ id: 'tie_a5', roundLabel: 'Bảng A • Lượt 4', group: 'A', courtName: 'Sân 3', teamAId: 't_manhho', teamBId: 't_holua', scores: [[15, 9], [15, 10], [15, 12], [15, 11]] });
  const tieA6 = makeDoneTie({ id: 'tie_a6', roundLabel: 'Bảng A • Lượt 5', group: 'A', courtName: 'Sân 3', teamAId: 't_sonlam', teamBId: 't_holua', scores: [[15, 12], [15, 13], [10, 15], [15, 11]] });

  // GROUP B: ALL 6/6 group ties COMPLETED! Rank 1 (Bạch Hổ) & 2 (Lửa Rừng) -> Serie A; Rank 3 (Long Hổ) & 4 (Mãnh Long) -> Serie B!
  const tieB1 = makeDoneTie({ id: 'tie_b1', roundLabel: 'Bảng B • Lượt 1', group: 'B', courtName: 'Sân 3', teamAId: 't_bachho', teamBId: 't_luarung', scores: [[15, 12], [13, 15], [15, 11], [15, 13]] });
  const tieB2 = makeDoneTie({ id: 'tie_b2', roundLabel: 'Bảng B • Lượt 2', group: 'B', courtName: 'Sân 4', teamAId: 't_bachho', teamBId: 't_longho', scores: [[15, 9], [15, 10], [15, 12], [11, 15]] });
  const tieB3 = makeDoneTie({ id: 'tie_b3', roundLabel: 'Bảng B • Lượt 3', group: 'B', courtName: 'Sân 4', teamAId: 't_bachho', teamBId: 't_manhlong', scores: [[15, 8], [15, 9], [15, 7], [15, 10]] });
  const tieB4 = makeDoneTie({ id: 'tie_b4', roundLabel: 'Bảng B • Lượt 4', group: 'B', courtName: 'Sân 3', teamAId: 't_luarung', teamBId: 't_longho', scores: [[15, 13], [15, 11], [12, 15], [15, 10]] });
  const tieB5 = makeDoneTie({ id: 'tie_b5', roundLabel: 'Bảng B • Lượt 5', group: 'B', courtName: 'Sân 4', teamAId: 't_luarung', teamBId: 't_manhlong', scores: [[15, 10], [15, 8], [15, 12], [15, 9]] });
  const tieB6 = makeDoneTie({ id: 'tie_b6', roundLabel: 'Bảng B • Lượt 6', group: 'B', courtName: 'Sân 4', teamAId: 't_longho', teamBId: 't_manhlong', scores: [[15, 11], [14, 15], [15, 12], [15, 10]] });

  return {
    tournamentName: 'GIẢI BÍNH DẦN PICKLEBALL 2026',
    ballInfo: 'Bóng thi đấu chuẩn BTC (40 lỗ ngoài trời)',
    tournamentInfo: defaultTournamentInfo(),
    pins: {
      adminPin: '8888',
      refereePin: '1111',
    },
    groups: ['A', 'B'],
    courts: ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'],
    referees: defaultRefereesList(),
    teams,
    ties: [tieA1, tieA2, tieA3, tieA4, tieA5, tieA6, tieB1, tieB2, tieB3, tieB4, tieB5, tieB6],
    drawOrder: {},
  };
}

export function createEmptyStore() {
  return {
    tournamentName: 'GIẢI BÍNH DẦN PICKLEBALL',
    ballInfo: 'Bóng thi đấu BTC công bố',
    tournamentInfo: defaultTournamentInfo(),
    pins: {
      adminPin: '8888',
      refereePin: '1111',
    },
    groups: ['A', 'B'],
    courts: ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'],
    referees: defaultRefereesList(),
    teams: [],
    ties: [],
    drawOrder: {},
  };
}

export function loadLocalStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.teams) && Array.isArray(parsed.ties)) {
        return normalizeStore(parsed);
      }
    }
  } catch (_) {}
  const sample = createSampleTournament();
  saveLocalStore(sample);
  return sample;
}

export function saveLocalStore(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (_) {}
}

// ==================== MULTI-BACKEND REAL-TIME SYNC CLIENT ====================
export class SyncClient {
  constructor(onRemoteState) {
    this.onRemoteState = onRemoteState;
    this.mode = 'local'; // 'firebase' | 'server' | 'local'
    this.liveConnected = false;
    this.firebaseUrl = '';
    this.fbDocCache = null;
    this.serverInfo = null;
    this.eventSource = null;
    this.pollTimer = null;
    this.lastVersion = 0;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.mode === 'firebase' && this.firebaseUrl) {
          this.refreshFirebaseOnce();
        }
      });
    }
  }

  disconnect() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async connect(localFallbackState, authPin = '') {
    this.disconnect();

    // 1. Try Firebase Realtime Database first if configured (GitHub Pages Real-time mode!)
    const fbUrl = getConfiguredFirebaseUrl();
    if (fbUrl) {
      const fbRes = await this.connectFirebase(fbUrl, localFallbackState);
      if (fbRes.liveConnected) return fbRes;
    }

    // 2. Try local Python server.py if running
    try {
      const [infoRes, stateRes] = await Promise.all([
        fetch('/api/info', { cache: 'no-store' }),
        fetch('/api/state', {
          cache: 'no-store',
          headers: authPin ? { 'X-Pin': authPin } : {},
        }),
      ]);
      if (!infoRes.ok || !stateRes.ok) throw new Error('No local backend');

      this.serverInfo = await infoRes.json();
      const stateJson = await stateRes.json();
      this.mode = 'server';
      this.liveConnected = true;

      let activeState = localFallbackState;
      if (stateJson.initialized && stateJson.state) {
        activeState = normalizeStore(stateJson.state);
        this.lastVersion = stateJson.version || 0;
        saveLocalStore(activeState);
      } else {
        await fetch('/api/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: localFallbackState }),
        });
      }

      this.startServerSSE(authPin);
      return { liveConnected: true, mode: 'server', state: activeState, info: this.serverInfo };
    } catch (_) {
      this.mode = 'local';
      this.liveConnected = false;
      return { liveConnected: false, mode: 'local', state: localFallbackState, info: null };
    }
  }

  async connectFirebase(fbUrl, localFallbackState) {
    const clean = normalizeFirebaseUrl(fbUrl);
    if (!clean) return { liveConnected: false, error: 'URL Firebase không hợp lệ (cần bắt đầu bằng https://)' };

    try {
      const res = await fetch(`${clean}/tournament.json`, { cache: 'no-store' });
      if (!res.ok) {
        return { liveConnected: false, error: `Firebase trả lỗi HTTP ${res.status} — Kiểm tra lại Rules (.read/.write)` };
      }
      const fbData = await res.json();
      let activeState = localFallbackState;

      if (fbData && typeof fbData === 'object') {
        this.fbDocCache = fbData;
        activeState = fromFirebasePayload(fbData);
        saveLocalStore(activeState);
      } else {
        // Initialize empty Firebase database with current tournament state
        const payload = toFirebasePayload(localFallbackState);
        const putRes = await fetch(`${clean}/tournament.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!putRes.ok) {
          return { liveConnected: false, error: `Không ghi được lên Firebase (HTTP ${putRes.status}) — Cần bật .write: true trong Rules` };
        }
        this.fbDocCache = payload;
      }

      this.firebaseUrl = clean;
      this.mode = 'firebase';
      this.liveConnected = true;
      this.startFirebaseStream();
      return { liveConnected: true, mode: 'firebase', state: activeState };
    } catch (err) {
      return { liveConnected: false, error: 'Không kết nối được Firebase URL (kiểm tra mạng hoặc link)' };
    }
  }

  startFirebaseStream() {
    this.disconnect();
    if (!this.firebaseUrl) return;

    // Firebase Realtime Database REST Streaming via native EventSource (SSE)
    if (typeof EventSource !== 'undefined') {
      try {
        const es = new EventSource(`${this.firebaseUrl}/tournament.json`);
        const handleStreamEvent = (isPatch) => (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (!msg || typeof msg.path !== 'string') return;
            this.fbDocCache = applyFirebasePathPatch(this.fbDocCache, msg.path, msg.data, isPatch);
            const normalized = fromFirebasePayload(this.fbDocCache);
            if (normalized) {
              saveLocalStore(normalized);
              this.onRemoteState?.(normalized);
            }
          } catch (_) {}
        };
        es.addEventListener('put', handleStreamEvent(false));
        es.addEventListener('patch', handleStreamEvent(true));
        es.onerror = () => {
          // Ensure gentle polling backup if mobile network blocks long-lived SSE
          if (!this.pollTimer) {
            this.pollTimer = setInterval(() => this.refreshFirebaseOnce(), 3000);
          }
        };
        this.eventSource = es;
      } catch (_) {
        this.pollTimer = setInterval(() => this.refreshFirebaseOnce(), 2500);
      }
    } else {
      this.pollTimer = setInterval(() => this.refreshFirebaseOnce(), 2500);
    }
  }

  async refreshFirebaseOnce() {
    if (this.mode !== 'firebase' || !this.firebaseUrl) return;
    try {
      const res = await fetch(`${this.firebaseUrl}/tournament.json`, { cache: 'no-store' });
      if (!res.ok) return;
      const fbData = await res.json();
      if (fbData && typeof fbData === 'object') {
        const nextJson = JSON.stringify(fbData);
        if (nextJson !== JSON.stringify(this.fbDocCache)) {
          this.fbDocCache = fbData;
          const normalized = fromFirebasePayload(fbData);
          if (normalized) {
            saveLocalStore(normalized);
            this.onRemoteState?.(normalized);
          }
        }
      }
    } catch (_) {}
  }

  startServerSSE(authPin = '') {
    this.disconnect();
    if (typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource('/api/stream');
      es.addEventListener('update', async (ev) => {
        try {
          const meta = JSON.parse(ev.data);
          if (meta.version && meta.version <= this.lastVersion) return;
          const res = await fetch('/api/state', {
            cache: 'no-store',
            headers: authPin ? { 'X-Pin': authPin } : {},
          });
          if (!res.ok) return;
          const data = await res.json();
          if (data.state) {
            const norm = normalizeStore(data.state);
            this.lastVersion = data.version || this.lastVersion;
            saveLocalStore(norm);
            this.onRemoteState?.(norm);
          }
        } catch (_) {}
      });
      this.eventSource = es;
    } catch (_) {}
  }

  startSSE(authPin = '') {
    if (this.mode === 'server') this.startServerSSE(authPin);
    else if (this.mode === 'firebase') this.startFirebaseStream();
  }

  async verifyPin(role, pin, localState) {
    const p = String(pin || '').trim();
    if (!p) return { ok: false, error: 'Vui lòng nhập mã PIN!' };

    if (this.mode === 'server' && this.liveConnected) {
      try {
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role, pin: p }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          if (role === 'admin') {
            const stRes = await fetch('/api/state', { headers: { 'X-Pin': p }, cache: 'no-store' });
            const stData = await stRes.json();
            if (stData.state) this.onRemoteState?.(normalizeStore(stData.state));
          }
          return { ok: true, referee: data.referee || null };
        }
        return { ok: false, error: data.error || 'Sai mã PIN! Vui lòng kiểm tra lại.' };
      } catch (_) {
        return { ok: false, error: 'Lỗi kết nối máy chủ' };
      }
    }

    // Firebase or Offline PIN verification
    const pins = localState?.pins || { adminPin: '8888', refereePin: '1111' };
    if (role === 'admin' && p === String(pins.adminPin)) return { ok: true, referee: null };
    if (role === 'referee') {
      const refs = Array.isArray(localState?.referees) ? localState.referees : [];
      const matched = refs.find((r) => r.active !== false && String(r.pin || '').trim() === p);
      if (matched) {
        return {
          ok: true,
          referee: { id: matched.id, name: matched.name, court: matched.court || '', phone: matched.phone || '' },
        };
      }
      if (p === String(pins.refereePin) || p === String(pins.adminPin)) {
        return { ok: true, referee: null };
      }
    }
    return { ok: false, error: 'Sai mã PIN! Vui lòng kiểm tra lại.' };
  }

  async pushFullState(state, pin) {
    saveLocalStore(state);

    if (this.mode === 'firebase' && this.firebaseUrl) {
      try {
        const payload = toFirebasePayload(state);
        this.fbDocCache = payload;
        const res = await fetch(`${this.firebaseUrl}/tournament.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) return { ok: false, error: `Lỗi ghi Firebase (HTTP ${res.status})` };
        return { ok: true };
      } catch (_) {
        return { ok: false, error: 'Mất kết nối Firebase' };
      }
    }

    if (this.mode === 'server' && this.liveConnected) {
      try {
        const res = await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Pin': pin || '' },
          body: JSON.stringify({ state }),
        });
        const data = await res.json();
        if (data.version) this.lastVersion = data.version;
        return data;
      } catch (_) {
        return { ok: false, error: 'Mất kết nối máy chủ' };
      }
    }

    return { ok: true };
  }

  async pushMatchUpdate(tieId, matchIdx, matchState, fullStateFallback, pin) {
    saveLocalStore(fullStateFallback);

    if (this.mode === 'firebase' && this.firebaseUrl) {
      try {
        // Atomic single-match write! Sân 1 & Sân 2 never overwrite each other!
        if (this.fbDocCache?.tiesById?.[tieId]?.matches) {
          this.fbDocCache.tiesById[tieId].matches[matchIdx] = matchState;
        }
        const res = await fetch(
          `${this.firebaseUrl}/tournament/tiesById/${encodeURIComponent(tieId)}/matches/${matchIdx}.json`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(matchState),
          }
        );
        if (!res.ok) return { ok: false, error: `Lỗi đồng bộ Firebase (HTTP ${res.status})` };
        return { ok: true };
      } catch (_) {
        return { ok: false, error: 'Mất kết nối Firebase' };
      }
    }

    if (this.mode === 'server' && this.liveConnected) {
      try {
        const res = await fetch('/api/match', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Pin': pin || '' },
          body: JSON.stringify({ tieId, matchIdx, matchState }),
        });
        const data = await res.json();
        if (data.version) this.lastVersion = data.version;
        return data;
      } catch (_) {
        return { ok: false, error: 'Mất kết nối máy chủ' };
      }
    }

    return { ok: true };
  }

  async pushLineupUpdate(tie, fullStateFallback, pin) {
    saveLocalStore(fullStateFallback);

    if (this.mode === 'firebase' && this.firebaseUrl) {
      try {
        if (this.fbDocCache?.tiesById) {
          this.fbDocCache.tiesById[tie.id] = tie;
        }
        const res = await fetch(
          `${this.firebaseUrl}/tournament/tiesById/${encodeURIComponent(tie.id)}.json`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(tie),
          }
        );
        if (!res.ok) return { ok: false, error: `Lỗi lưu đội hình Firebase (HTTP ${res.status})` };
        return { ok: true };
      } catch (_) {
        return { ok: false, error: 'Mất kết nối Firebase' };
      }
    }

    if (this.mode === 'server' && this.liveConnected) {
      try {
        const res = await fetch('/api/lineup', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Pin': pin || '' },
          body: JSON.stringify({
            tieId: tie.id,
            lineupA: tie.lineupA,
            lineupB: tie.lineupB,
            singlesOrderA: tie.singlesOrderA,
            singlesOrderB: tie.singlesOrderB,
            matches: tie.matches,
          }),
        });
        const data = await res.json();
        if (data.version) this.lastVersion = data.version;
        return data;
      } catch (_) {
        return { ok: false, error: 'Mất kết nối máy chủ' };
      }
    }

    return { ok: true };
  }
}
