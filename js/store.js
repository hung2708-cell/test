/**
 * Multi-Tenant Tournament Store, Directory Manager, Firebase Auth & Real-Time Sync
 * Supports 3 backends seamlessly:
 *  1. Firebase Realtime Database Multi-Tenant (/directory + /tournaments/<slug>)
 *  2. Local Python Multi-Tenant Server (server.py /api/tournaments + /api/state?slug=...)
 *  3. Offline / Static localStorage multi-tournament mode
 */

import { createInitialMatchState, MATCH_SLOTS, getCategoryTemplate, getSwitchScoreForTarget } from './rules.js';
import { FIREBASE_DB_URL, FIREBASE_API_KEY, PLATFORM_CONFIG } from './config.js?v=20261202-v11';
import { createDefaultBranding, slugifyVietnamese } from './branding.js';

const DIR_KEY = 'pickpro_directory_v1';
const TOUR_PREFIX = 'pickpro_tour_v1_';
const PREFS_KEY = 'pickpro_prefs_v1';
const FB_URL_KEY = 'binhdan_firebase_url_v1';
const FB_API_KEY_STORE = 'pickpro_firebase_apikey_v1';
const FB_AUTH_KEY = 'pickpro_fb_auth_v1';
const SUPER_AUTH_KEY = 'pickpro_superadmin_v1';

export const DEFAULT_DEMO_SLUG = 'binh-dan-2026';

let idCounter = 100;
export function uid(prefix = 'id') {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

// ==================== URL SLUG & FIREBASE CONFIG ====================
export function getSlugFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('giai') || params.get('t') || '';
    return raw ? slugifyVietnamese(raw) : '';
  } catch (_) {
    return '';
  }
}

export function normalizeFirebaseUrl(url) {
  let s = String(url || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s) && /\.(firebasedatabase\.app|firebaseio\.com)/i.test(s)) {
    s = `https://${s}`;
  }
  if (!/^https:\/\/.+/.test(s)) return '';
  try {
    const u = new URL(s);
    if (u.hostname === 'console.firebase.google.com') return '';
    return `${u.protocol}//${u.host}`;
  } catch (_) {
    return s.replace(/\.json$/i, '');
  }
}

export function getConfiguredFirebaseUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const qDb = normalizeFirebaseUrl(params.get('db'));
    if (qDb) {
      localStorage.setItem(FB_URL_KEY, qDb);
      return qDb;
    }
  } catch (_) {}
  const cfgDb = normalizeFirebaseUrl(FIREBASE_DB_URL);
  if (cfgDb) return cfgDb;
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

export function getConfiguredFirebaseApiKey() {
  if (FIREBASE_API_KEY && FIREBASE_API_KEY.trim()) return FIREBASE_API_KEY.trim();
  try {
    return (localStorage.getItem(FB_API_KEY_STORE) || '').trim();
  } catch (_) {
    return '';
  }
}

export function saveCustomFirebaseApiKey(key) {
  const clean = String(key || '').trim();
  try {
    if (clean) localStorage.setItem(FB_API_KEY_STORE, clean);
    else localStorage.removeItem(FB_API_KEY_STORE);
  } catch (_) {}
  return clean;
}

// ==================== FIREBASE AUTH (EMAIL/PASSWORD REST) ====================
export function loadFirebaseAuth() {
  try {
    const raw = sessionStorage.getItem(FB_AUTH_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return null;
}

export function saveFirebaseAuth(obj) {
  try {
    if (obj) sessionStorage.setItem(FB_AUTH_KEY, JSON.stringify(obj));
    else sessionStorage.removeItem(FB_AUTH_KEY);
  } catch (_) {}
}

export async function firebaseAuthRequest(mode, email, password) {
  const apiKey = getConfiguredFirebaseApiKey();
  if (!apiKey) {
    return { ok: false, error: 'Chưa cấu hình Firebase Web API Key trong Cài đặt nền tảng' };
  }
  const endpoint =
    mode === 'signup'
      ? `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(apiKey)}`
      : `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const data = await res.json();
    if (!res.ok) {
      const code = data?.error?.message || 'AUTH_ERROR';
      const map = {
        EMAIL_EXISTS: 'Email này đã được đăng ký!',
        EMAIL_NOT_FOUND: 'Không tìm thấy tài khoản email này!',
        INVALID_PASSWORD: 'Sai mật khẩu!',
        INVALID_LOGIN_CREDENTIALS: 'Sai email hoặc mật khẩu!',
        WEAK_PASSWORD: 'Mật khẩu phải từ 6 ký tự trở lên!',
      };
      return { ok: false, error: map[code] || `Lỗi xác thực: ${code}` };
    }
    const authObj = {
      uid: data.localId,
      email: data.email,
      idToken: data.idToken,
    };
    saveFirebaseAuth(authObj);
    return { ok: true, user: authObj };
  } catch (_) {
    return { ok: false, error: 'Không kết nối được Firebase Auth' };
  }
}

// ==================== SESSION AUTH & PREFERENCES ====================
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

export function loadAuthSession(slug = DEFAULT_DEMO_SLUG) {
  try {
    const raw = sessionStorage.getItem(`pickpro_auth_${slug}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && ['viewer', 'referee', 'admin'].includes(parsed.role)) {
        return parsed;
      }
    }
  } catch (_) {}
  return { role: 'viewer', pin: '' };
}

export function saveAuthSession(slug, session) {
  try {
    sessionStorage.setItem(`pickpro_auth_${slug}`, JSON.stringify(session));
  } catch (_) {}
}

export function loadSuperAdminSession() {
  try {
    const raw = sessionStorage.getItem(SUPER_AUTH_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return { isSuperAdmin: false, pin: '' };
}

export function saveSuperAdminSession(obj) {
  try {
    sessionStorage.setItem(SUPER_AUTH_KEY, JSON.stringify(obj));
  } catch (_) {}
}

// ==================== NORMALIZATION & SUMMARY HELPERS ====================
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
  return [0, 1, 2, 3].map((i) => {
    const slot = raw?.[i];
    return [slot?.[0] ?? null, slot?.[1] ?? null];
  });
}

export function createCategory({
  id = uid('cat'),
  type = 'MD', // 'MD' | 'WD' | 'XD' | 'MS' | 'WS' | 'TEAM'
  name = '',
  level = '', // e.g. 'Trình 5.5', 'Open', '45+'
  targetScore = null,
  scoringType = null, // 'sideout' | 'rally'
  bestOf = null, // 1 or 3 (for individual events)
  winByTwo = null,
  maxScore = null,
} = {}) {
  const tpl = getCategoryTemplate(type);
  const resolvedTarget = Number(targetScore) || tpl.defaultTarget;
  const resolvedWinByTwo = winByTwo !== null && winByTwo !== undefined ? Boolean(winByTwo) : tpl.defaultWinByTwo;
  return {
    id,
    type: tpl.id,
    name: name || (level ? `${tpl.label} ${level}` : tpl.label),
    shortLabel: tpl.shortLabel,
    level: level || '',
    mode: tpl.mode, // 'doubles' | 'singles' | 'team'
    scoringType: scoringType || tpl.defaultScoring,
    targetScore: resolvedTarget,
    switchAtScore: getSwitchScoreForTarget(resolvedTarget),
    bestOf: tpl.id === 'TEAM' ? 4 : (Number(bestOf) || tpl.defaultBestOf || 1),
    winByTwo: resolvedWinByTwo,
    maxScore: Number(maxScore) || (resolvedWinByTwo ? Math.max(resolvedTarget + 3, tpl.defaultMaxScore) : resolvedTarget),
  };
}

function normalizeTie(tie) {
  const stage = tie.stage || 'group';
  const formatType = tie.formatType || 'TEAM';
  const isTeam = formatType === 'TEAM';
  const bestOf = isTeam ? 5 : (tie.bestOf || (tie.matches?.length >= 3 ? 3 : 1));
  const matches = isTeam
    ? [0, 1, 2, 3, 4].map((idx) => normalizeMatch(tie.matches?.[idx], stage, idx))
    : Array.from({ length: bestOf }, (_, idx) => {
        const rawM = tie.matches?.[idx];
        const mMode = formatType === 'MS' || formatType === 'WS' ? 'singles' : 'doubles';
        return normalizeMatch(rawM ? { ...rawM, mode: rawM.mode || mMode } : { mode: mMode }, stage, idx);
      });

  return {
    ...tie,
    stage,
    formatType,
    categoryId: tie.categoryId || null,
    bestOf: isTeam ? 4 : bestOf,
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

export function normalizeStore(raw, fallbackSlug = DEFAULT_DEMO_SLUG) {
  if (!raw || typeof raw !== 'object') return createSampleTournament(fallbackSlug);
  const ti = raw.tournamentInfo && typeof raw.tournamentInfo === 'object' ? raw.tournamentInfo : {};
  const branding = createDefaultBranding({
    ...(raw.branding || {}),
    logoUrl: raw.branding?.logoUrl || ti.logoUrl || './assets/logo.jpg',
    tagline: raw.branding?.tagline || ti.subtitle || 'Chuẩn Luật QĐ 494/QĐ-TDTTVN',
  });
  const rawCats = toArray(raw.categories);
  const categories = rawCats.length
    ? rawCats
    : [createCategory({ id: 'cat_team', type: 'TEAM', name: 'Đồng đội (4 Đôi + Đơn QĐ)', targetScore: 15, winByTwo: false, maxScore: 18 })];
  const defaultCatId = categories[0].id;

  return {
    ...raw,
    slug: raw.slug || fallbackSlug,
    tournamentName: raw.tournamentName || 'GIẢI PICKLEBALL',
    ballInfo: raw.ballInfo || '',
    branding,
    categories,
    tournamentInfo: {
      subtitle: ti.subtitle || branding.tagline || '',
      dateText: ti.dateText || '',
      location: ti.location || '',
      organizer: ti.organizer || '',
      contact: ti.contact || '',
      description: ti.description || '',
      logoUrl: branding.logoUrl || ti.logoUrl || '',
      bannerUrl: ti.bannerUrl || '',
      gallery: toArray(ti.gallery),
    },
    referees: toArray(raw.referees),
    locked: Boolean(raw.locked),
    ownerUid: raw.ownerUid || '',
    ownerEmail: raw.ownerEmail || '',
    pins: {
      adminPin: String(raw.pins?.adminPin || '8888'),
      refereePin: String(raw.pins?.refereePin || '1111'),
    },
    groups: toArray(raw.groups).length ? toArray(raw.groups) : ['A', 'B'],
    courts: toArray(raw.courts).length ? toArray(raw.courts) : ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'],
    teams: toArray(raw.teams).map((t) => ({
      ...t,
      categoryId: t.categoryId || defaultCatId,
      players: toArray(t.players),
    })),
    ties: toArray(raw.ties).map((tie) => normalizeTie({ ...tie, categoryId: tie.categoryId || defaultCatId })),
    drawOrder: raw.drawOrder && typeof raw.drawOrder === 'object' ? raw.drawOrder : {},
  };
}

export function buildTournamentSummary(slug, state) {
  const b = state.branding || createDefaultBranding();
  const logoUrl = b.logoUrl || state.tournamentInfo?.logoUrl || './assets/logo.jpg';
  const liveCount = (state.ties || []).reduce(
    (acc, tie) => acc + (tie.matches || []).filter((m) => m.status === 'live').length,
    0
  );
  return {
    slug,
    tournamentName: state.tournamentName || slug.toUpperCase(),
    tagline: b.tagline || state.tournamentInfo?.subtitle || '',
    logoUrl,
    themeId: b.themeId || 'tiger-amber',
    plan: b.plan || 'pro',
    locked: Boolean(state.locked),
    teamCount: (state.teams || []).length,
    tieCount: (state.ties || []).length,
    liveCount,
    ownerUid: state.ownerUid || '',
    ownerEmail: state.ownerEmail || '',
    updatedAt: new Date().toISOString(),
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
    slug: state.slug || DEFAULT_DEMO_SLUG,
    tournamentName: state.tournamentName || 'GIẢI PICKLEBALL',
    ballInfo: state.ballInfo || '',
    branding: createDefaultBranding(state.branding || {}),
    categories: state.categories || [],
    tournamentInfo: state.tournamentInfo || null,
    referees: state.referees || [],
    locked: Boolean(state.locked),
    ownerUid: state.ownerUid || '',
    ownerEmail: state.ownerEmail || '',
    pins: state.pins || { adminPin: '8888', refereePin: '1111' },
    groups: state.groups || ['A', 'B'],
    courts: state.courts || ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'],
    teams: state.teams || [],
    drawOrder: state.drawOrder || {},
    tieOrder,
    tiesById,
    _updatedAt: new Date().toISOString(),
  };
}

export function fromFirebasePayload(fb, fallbackSlug = DEFAULT_DEMO_SLUG) {
  if (!fb || typeof fb !== 'object') return null;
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
  return normalizeStore({ ...fb, ties }, fallbackSlug);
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

// ==================== TIE & SAMPLE TOURNAMENT BUILDERS ====================
export function createTie({
  id = uid('tie'),
  stage = 'group',
  categoryId = null,
  category = null, // { id, type: 'MD'|'WD'|'XD'|'MS'|'WS'|'TEAM', targetScore, switchAtScore, scoringType, bestOf, winByTwo, maxScore }
  series = null,
  bracketKey = null,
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
  const formatType = category?.type || 'TEAM';
  const resolvedCatId = categoryId || category?.id || teamA?.categoryId || null;

  // Individual Pickleball Event Formats: MD (Đôi Nam), WD (Đôi Nữ), XD (Đôi Nam Nữ), MS (Đơn Nam), WS (Đơn Nữ)
  if (formatType !== 'TEAM') {
    const isSingles = formatType === 'MS' || formatType === 'WS';
    const matchMode = isSingles ? 'singles' : 'doubles';
    const bestOf = Number(category?.bestOf) || 1;
    const targetScore = Number(category?.targetScore) || 11;
    const switchAtScore = Number(category?.switchAtScore) || getSwitchScoreForTarget(targetScore);
    const scoringType = category?.scoringType || 'sideout';
    const winByTwo = category?.winByTwo !== undefined ? Boolean(category.winByTwo) : stage === 'knockout';
    const maxScore = Number(category?.maxScore) || (winByTwo ? targetScore + 4 : targetScore);

    const getEntryPlayers = (entry, fallbackPrefix) => {
      const pl = entry?.players || [];
      if (isSingles) {
        return [pl[0]?.name || entry?.shortName || entry?.name || fallbackPrefix];
      }
      return [
        pl[0]?.name || `${entry?.shortName || fallbackPrefix} 1`,
        pl[1]?.name || `${entry?.shortName || fallbackPrefix} 2`,
      ];
    };

    const pA = getEntryPlayers(teamA, 'Bên A');
    const pB = getEntryPlayers(teamB, 'Bên B');

    const matches = Array.from({ length: bestOf }, () =>
      createInitialMatchState({
        stage,
        mode: matchMode,
        scoringType,
        targetScore,
        switchAtScore,
        winByTwo,
        maxScore,
        playersA: pA,
        playersB: pB,
      })
    );

    return {
      id,
      stage,
      formatType,
      categoryId: resolvedCatId,
      bestOf,
      series,
      bracketKey,
      roundLabel,
      group,
      courtName,
      refereeName,
      teamAId,
      teamBId,
      lineupA: [[null, null], [null, null], [null, null], [null, null]],
      lineupB: [[null, null], [null, null], [null, null], [null, null]],
      singlesOrderA: [],
      singlesOrderB: [],
      matches,
      teamForfeitBy: null,
      createdAt: new Date().toISOString(),
    };
  }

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
    formatType: 'TEAM',
    categoryId: resolvedCatId,
    bestOf: 4,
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

export function generateRoundRobinTies(teams, existingTies, courtsList = null, refereesList = null, category = null) {
  const catId = category?.id || null;
  const scopedTeams = catId ? teams.filter((t) => !t.categoryId || t.categoryId === catId) : teams;
  const groups = [...new Set(scopedTeams.map((t) => t.group))].sort();
  const courts = Array.isArray(courtsList) && courtsList.length ? courtsList : ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'];
  const created = [];
  let courtCounter = 0;

  for (const g of groups) {
    const gTeams = scopedTeams.filter((t) => t.group === g);
    let roundIdx = 1;
    for (let i = 0; i < gTeams.length; i++) {
      for (let j = i + 1; j < gTeams.length; j++) {
        const tA = gTeams[i];
        const tB = gTeams[j];
        const exists = existingTies.some(
          (tie) =>
            tie.stage === 'group' &&
            (!catId || tie.categoryId === catId) &&
            ((tie.teamAId === tA.id && tie.teamBId === tB.id) ||
              (tie.teamAId === tB.id && tie.teamBId === tA.id))
        );
        if (!exists) {
          const courtName = courts[courtCounter % courts.length];
          const refForCourt = Array.isArray(refereesList)
            ? refereesList.find((r) => r.active !== false && r.court === courtName)?.name
            : null;
          created.push(
            createTie({
              stage: 'group',
              categoryId: catId,
              category,
              roundLabel: `Bảng ${g} • Lượt ${roundIdx}`,
              group: g,
              courtName,
              refereeName: refForCourt || 'Trọng tài sân',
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

export function createSampleTournament(slug = DEFAULT_DEMO_SLUG) {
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

  const tieB1 = makeDoneTie({ id: 'tie_b1', roundLabel: 'Bảng B • Lượt 1', group: 'B', courtName: 'Sân 3', teamAId: 't_bachho', teamBId: 't_luarung', scores: [[15, 12], [13, 15], [15, 11], [15, 13]] });
  const tieB2 = makeDoneTie({ id: 'tie_b2', roundLabel: 'Bảng B • Lượt 2', group: 'B', courtName: 'Sân 4', teamAId: 't_bachho', teamBId: 't_longho', scores: [[15, 9], [15, 10], [15, 12], [11, 15]] });
  const tieB3 = makeDoneTie({ id: 'tie_b3', roundLabel: 'Bảng B • Lượt 3', group: 'B', courtName: 'Sân 4', teamAId: 't_bachho', teamBId: 't_manhlong', scores: [[15, 8], [15, 9], [15, 7], [15, 10]] });
  const tieB4 = makeDoneTie({ id: 'tie_b4', roundLabel: 'Bảng B • Lượt 4', group: 'B', courtName: 'Sân 3', teamAId: 't_luarung', teamBId: 't_longho', scores: [[15, 13], [15, 11], [12, 15], [15, 10]] });
  const tieB5 = makeDoneTie({ id: 'tie_b5', roundLabel: 'Bảng B • Lượt 5', group: 'B', courtName: 'Sân 4', teamAId: 't_luarung', teamBId: 't_manhlong', scores: [[15, 10], [15, 8], [15, 12], [15, 9]] });
  const tieB6 = makeDoneTie({ id: 'tie_b6', roundLabel: 'Bảng B • Lượt 6', group: 'B', courtName: 'Sân 4', teamAId: 't_longho', teamBId: 't_manhlong', scores: [[15, 11], [14, 15], [15, 12], [15, 10]] });

  return {
    slug,
    tournamentName: 'GIẢI BÍNH DẦN PICKLEBALL 2026',
    ballInfo: 'Bóng thi đấu chuẩn BTC (40 lỗ ngoài trời)',
    branding: createDefaultBranding({
      logoUrl: './assets/logo.jpg',
      tagline: 'Cúp Bính Dần Mở Rộng • QĐ 494/QĐ-TDTTVN',
      themeId: 'tiger-amber',
      courtPresetId: 'pro-blue',
      sponsorText: 'BÍNH DẦN PICKLEBALL 2026',
      plan: 'pro',
    }),
    locked: false,
    ownerUid: '',
    ownerEmail: '',
    pins: {
      adminPin: '8888',
      refereePin: '1111',
    },
    groups: ['A', 'B'],
    courts: ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'],
    teams,
    ties: [tieA1, tieA2, tieA3, tieA4, tieA5, tieA6, tieB1, tieB2, tieB3, tieB4, tieB5, tieB6],
    drawOrder: {},
  };
}

export function createEmptyStore({
  slug = `giai-${Date.now().toString(36)}`,
  tournamentName = 'GIẢI PICKLEBALL MỞ RỘNG',
  branding = {},
  categories = null,
  adminPin = '8888',
  refereePin = '1111',
  ownerUid = '',
  ownerEmail = '',
} = {}) {
  const cats =
    Array.isArray(categories) && categories.length
      ? categories
      : [
          createCategory({ id: 'cat_md', type: 'MD', name: 'Đôi Nam', targetScore: 11 }),
          createCategory({ id: 'cat_wd', type: 'WD', name: 'Đôi Nữ', targetScore: 11 }),
          createCategory({ id: 'cat_xd', type: 'XD', name: 'Đôi Nam Nữ', targetScore: 11 }),
          createCategory({ id: 'cat_ms', type: 'MS', name: 'Đơn Nam', targetScore: 11 }),
          createCategory({ id: 'cat_ws', type: 'WS', name: 'Đơn Nữ', targetScore: 11 }),
        ];

  return {
    slug,
    tournamentName,
    ballInfo: 'Bóng thi đấu BTC công bố',
    branding: createDefaultBranding(branding),
    categories: cats,
    locked: false,
    ownerUid,
    ownerEmail,
    pins: {
      adminPin: String(adminPin || '8888'),
      refereePin: String(refereePin || '1111'),
    },
    groups: ['A', 'B'],
    courts: ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'],
    teams: [],
    ties: [],
    drawOrder: {},
  };
}

// ==================== LOCAL MULTI-TENANT STORAGE ====================
export function loadLocalDirectory() {
  try {
    const raw = localStorage.getItem(DIR_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length) {
        return parsed;
      }
    }
  } catch (_) {}

  // Seed default demo tournament into local directory
  const demo = createSampleTournament(DEFAULT_DEMO_SLUG);
  saveLocalTournament(DEFAULT_DEMO_SLUG, demo);
  const dir = { [DEFAULT_DEMO_SLUG]: buildTournamentSummary(DEFAULT_DEMO_SLUG, demo) };
  saveLocalDirectory(dir);
  return dir;
}

export function saveLocalDirectory(dirMap) {
  try {
    localStorage.setItem(DIR_KEY, JSON.stringify(dirMap));
  } catch (_) {}
}

export function loadLocalTournament(slug = DEFAULT_DEMO_SLUG) {
  try {
    const raw = localStorage.getItem(TOUR_PREFIX + slug);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.teams) && Array.isArray(parsed.ties)) {
        if (!parsed.branding) parsed.branding = createDefaultBranding();
        parsed.slug = slug;
        return parsed;
      }
    }
  } catch (_) {}
  if (slug === DEFAULT_DEMO_SLUG) {
    const demo = createSampleTournament(DEFAULT_DEMO_SLUG);
    saveLocalTournament(DEFAULT_DEMO_SLUG, demo);
    return demo;
  }
  return null;
}

export function saveLocalTournament(slug, data) {
  try {
    data.slug = slug;
    localStorage.setItem(TOUR_PREFIX + slug, JSON.stringify(data));
    const dir = loadLocalDirectory();
    dir[slug] = buildTournamentSummary(slug, data);
    saveLocalDirectory(dir);
  } catch (_) {}
}

export function deleteLocalTournament(slug) {
  try {
    localStorage.removeItem(TOUR_PREFIX + slug);
    const dir = loadLocalDirectory();
    delete dir[slug];
    saveLocalDirectory(dir);
  } catch (_) {}
}

// ==================== MULTI-TENANT REAL-TIME SYNC CLIENT ====================
export class SyncClient {
  constructor(onRemoteState) {
    this.onRemoteState = onRemoteState;
    this.mode = 'local'; // 'firebase' | 'server' | 'local'
    this.liveConnected = false;
    this.slug = '';
    this.firebaseUrl = '';
    this.fbDocCache = null;
    this.serverInfo = null;
    this.eventSource = null;
    this.pollTimer = null;
    this.lastVersion = 0;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.mode === 'firebase' && this.firebaseUrl && this.slug) {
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

  _fbAuthQuery() {
    const fbUser = loadFirebaseAuth();
    return fbUser?.idToken ? `?auth=${encodeURIComponent(fbUser.idToken)}` : '';
  }

  /**
   * Test both READ and WRITE access on Firebase Realtime Database and return clear Vietnamese diagnostics.
   * Also auto-resolves real Database URL if the user accidentally pastes a Firebase Console browser link!
   */
  async testFirebaseConnection(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
      return { ok: false, error: 'Vui lòng dán đường dẫn Firebase Realtime Database URL!' };
    }

    const q = this._fbAuthQuery();
    const probeSingle = async (clean) => {
      try {
        const readRes = await fetch(`${clean}/directory.json${q}`, { cache: 'no-store' });
        if (readRes.status === 401 || readRes.status === 403) {
          return {
            ok: false,
            foundDb: true,
            cleanUrl: clean,
            needsRules: true,
            error: `Đã tìm thấy Database (${clean}) nhưng bị chặn quyền ĐỌC (HTTP 401/403)! Hãy vào tab Rules của Realtime Database, dán Rules chuẩn bên dưới rồi bấm Publish.`,
          };
        }
        if (readRes.status === 404) {
          return { ok: false, notFound: true, error: `Không tìm thấy Database (HTTP 404) tại ${clean}` };
        }
        if (!readRes.ok) {
          return { ok: false, error: `Firebase trả về lỗi HTTP ${readRes.status}.` };
        }

        const pingUrl = `${clean}/directory/_healthcheck.json${q}`;
        const writeRes = await fetch(pingUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ts: Date.now() }),
        });
        if (writeRes.status === 401 || writeRes.status === 403) {
          return {
            ok: false,
            foundDb: true,
            cleanUrl: clean,
            needsRules: true,
            error: `Đã tìm thấy Database (${clean}) nhưng bị chặn quyền GHI (HTTP 401/403)! Hãy dán Rules chuẩn cho "directory" & "tournaments" vào tab Rules rồi bấm Publish.`,
          };
        }
        if (!writeRes.ok) {
          return { ok: false, error: `Lỗi kiểm tra ghi Firebase (HTTP ${writeRes.status}).` };
        }
        await fetch(pingUrl, { method: 'DELETE' }).catch(() => {});
        return { ok: true, cleanUrl: clean };
      } catch (_) {
        return { ok: false, networkErr: true, error: 'Không kết nối được tới Firebase URL.' };
      }
    };

    // Smart auto-detection when user pastes https://console.firebase.google.com/project/.../database/<dbId>/data...
    const consoleMatch = trimmed.match(/console\.firebase\.google\.com\/project\/[^/]+\/database\/([^/]+)/i);
    if (consoleMatch) {
      const dbId = consoleMatch[1];
      const candidates = [
        `https://${dbId}.asia-southeast1.firebasedatabase.app`,
        `https://${dbId}.firebaseio.com`,
        `https://${dbId}.europe-west1.firebasedatabase.app`,
      ];
      let foundRuleErr = null;
      for (const cand of candidates) {
        const r = await probeSingle(cand);
        if (r.ok) return r;
        if (r.foundDb) foundRuleErr = r;
      }
      if (foundRuleErr) return foundRuleErr;
      return {
        ok: false,
        error: `Bạn đang dán link trang Firebase Console! Hãy nhìn bên dưới dòng chữ "Data" trong Firebase (cạnh biểu tượng 🔗) để copy đúng link có đuôi .firebasedatabase.app hoặc .firebaseio.com.`,
      };
    }

    if (/console\.firebase\.google\.com/i.test(trimmed)) {
      return {
        ok: false,
        error: 'Bạn đang dán link trang Firebase Console! Hãy vào Realtime Database → tab Data và copy link có đuôi ".firebasedatabase.app" (hoặc ".firebaseio.com").',
      };
    }

    const clean = normalizeFirebaseUrl(trimmed);
    if (!clean) {
      return { ok: false, error: 'Đường dẫn không hợp lệ! Ví dụ đúng: https://ten-du-an-default-rtdb.asia-southeast1.firebasedatabase.app' };
    }
    return probeSingle(clean);
  }

  /**
   * Detect backend (Firebase > Local server.py > LocalStorage) and load platform tournament directory!
   */
  async loadDirectory() {
    this.lastError = '';
    const localDirMap = loadLocalDirectory();
    const fbUrl = getConfiguredFirebaseUrl();

    if (fbUrl) {
      try {
        const q = this._fbAuthQuery();
        const res = await fetch(`${fbUrl}/directory.json${q}`, { cache: 'no-store' });
        if (res.ok) {
          this.firebaseUrl = fbUrl;
          this.mode = 'firebase';
          this.liveConnected = true;
          const data = await res.json();
          const cleaned = {};
          if (data && typeof data === 'object') {
            Object.entries(data).forEach(([k, v]) => {
              if (k !== '_healthcheck' && v && typeof v === 'object' && v.slug) {
                cleaned[k] = v;
              }
            });
          }
          if (Object.keys(cleaned).length) {
            saveLocalDirectory(cleaned);
            return { mode: 'firebase', directory: Object.values(cleaned) };
          }
          // Bootstrap Firebase with all local tournaments (or default demo) if Firebase DB is empty!
          const localSlugs = Object.keys(localDirMap);
          const pushedSummaries = [];
          if (localSlugs.length) {
            for (const sl of localSlugs) {
              const st = loadLocalTournament(sl);
              if (st) {
                const r = await this.createTournamentOnBackend(sl, st);
                if (r.ok && r.summary) pushedSummaries.push(r.summary);
                else if (r.error) this.lastError = r.error;
              }
            }
          }
          if (!pushedSummaries.length) {
            const demo = createSampleTournament(DEFAULT_DEMO_SLUG);
            const r = await this.createTournamentOnBackend(DEFAULT_DEMO_SLUG, demo);
            if (r.ok) pushedSummaries.push(buildTournamentSummary(DEFAULT_DEMO_SLUG, demo));
            else if (r.error) this.lastError = r.error;
          }
          return { mode: 'firebase', directory: pushedSummaries, error: this.lastError };
        }
        this.lastError = (res.status === 401 || res.status === 403)
          ? 'Firebase bị chặn quyền truy cập (HTTP 401/403) — cần cập nhật Rules cho "directory" & "tournaments"!'
          : `Firebase trả lỗi HTTP ${res.status} — kiểm tra lại Database URL!`;
      } catch (_) {
        this.lastError = 'Không thể kết nối tới Firebase URL — kiểm tra mạng hoặc link Database!';
      }
    }

    try {
      const [infoRes, dirRes] = await Promise.all([
        fetch('/api/info', { cache: 'no-store' }),
        fetch('/api/tournaments', { cache: 'no-store' }),
      ]);
      if (infoRes.ok && dirRes.ok) {
        this.serverInfo = await infoRes.json();
        const dirJson = await dirRes.json();
        this.mode = 'server';
        this.liveConnected = true;
        if (dirJson.tournaments && dirJson.tournaments.length) {
          return { mode: 'server', directory: dirJson.tournaments };
        }
        // Bootstrap server with default demo tournament
        const demo = createSampleTournament(DEFAULT_DEMO_SLUG);
        await this.createTournamentOnBackend(DEFAULT_DEMO_SLUG, demo);
        return { mode: 'server', directory: [buildTournamentSummary(DEFAULT_DEMO_SLUG, demo)] };
      }
    } catch (_) {}

    this.mode = 'local';
    this.liveConnected = false;
    return { mode: 'local', directory: Object.values(localDirMap) };
  }

  async createTournamentOnBackend(slug, state) {
    saveLocalTournament(slug, state);
    const summary = buildTournamentSummary(slug, state);

    if (this.mode === 'firebase' && this.firebaseUrl) {
      const q = this._fbAuthQuery();
      const payload = toFirebasePayload(state);
      const [r1, r2] = await Promise.all([
        fetch(`${this.firebaseUrl}/tournaments/${encodeURIComponent(slug)}.json${q}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        fetch(`${this.firebaseUrl}/directory/${encodeURIComponent(slug)}.json${q}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(summary),
        }),
      ]);
      if (!r1.ok || !r2.ok) {
        return { ok: false, error: `Firebase trả lỗi (${r1.status}/${r2.status}) — Kiểm tra Firebase Rules` };
      }
      return { ok: true, slug, summary };
    }

    if (this.mode === 'server') {
      try {
        const res = await fetch('/api/tournaments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug, state }),
        });
        const data = await res.json();
        return data;
      } catch (_) {
        return { ok: false, error: 'Lỗi tạo giải trên máy chủ' };
      }
    }

    return { ok: true, slug, summary };
  }

  async connectTournament(slug, authPin = '') {
    this.disconnect();
    this.slug = slug;
    const localState = loadLocalTournament(slug);
    const fbUrl = getConfiguredFirebaseUrl();

    if (fbUrl) {
      const res = await this.connectFirebaseTournament(fbUrl, slug, localState);
      if (res.liveConnected) return res;
    }

    try {
      const [infoRes, stateRes] = await Promise.all([
        fetch('/api/info', { cache: 'no-store' }),
        fetch(`/api/state?slug=${encodeURIComponent(slug)}`, {
          cache: 'no-store',
          headers: authPin ? { 'X-Pin': authPin } : {},
        }),
      ]);
      if (!infoRes.ok || !stateRes.ok) throw new Error('No local server');

      this.serverInfo = await infoRes.json();
      const stateJson = await stateRes.json();
      this.mode = 'server';
      this.liveConnected = true;

      let activeState = localState;
      if (stateJson.initialized && stateJson.state) {
        activeState = stateJson.state;
        this.lastVersion = stateJson.version || 0;
        saveLocalTournament(slug, activeState);
      } else if (slug === DEFAULT_DEMO_SLUG) {
        activeState = localState || createSampleTournament(slug);
        await fetch(`/api/init?slug=${encodeURIComponent(slug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: activeState }),
        });
      } else if (!activeState) {
        return { liveConnected: true, mode: 'server', state: null, notFound: true };
      }

      this.startServerSSE(slug, authPin);
      return { liveConnected: true, mode: 'server', state: activeState, info: this.serverInfo };
    } catch (_) {
      this.mode = 'local';
      this.liveConnected = false;
      return { liveConnected: false, mode: 'local', state: localState, notFound: !localState };
    }
  }

  async connectFirebaseTournament(fbUrl, slug, localFallback) {
    const clean = normalizeFirebaseUrl(fbUrl);
    if (!clean) {
      return {
        liveConnected: false,
        error: /console\.firebase\.google\.com/i.test(String(fbUrl || ''))
          ? 'Bạn đang dán link Firebase Console! Hãy copy link Database có đuôi .firebasedatabase.app trong tab Data.'
          : 'URL Firebase không hợp lệ!',
      };
    }
    const q = this._fbAuthQuery();
    try {
      const res = await fetch(`${clean}/tournaments/${encodeURIComponent(slug)}.json${q}`, { cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        return { liveConnected: false, error: 'Firebase chặn quyền đọc (HTTP 401/403) — Hãy dán đúng Rules cho "directory" và "tournaments" rồi Publish!' };
      }
      if (!res.ok) return { liveConnected: false, error: `Firebase HTTP ${res.status}` };
      const fbData = await res.json();
      let activeState = localFallback;

      if (fbData && typeof fbData === 'object') {
        this.fbDocCache = fbData;
        activeState = fromFirebasePayload(fbData, slug);
        saveLocalTournament(slug, activeState);
      } else if (slug === DEFAULT_DEMO_SLUG || localFallback) {
        activeState = localFallback || createSampleTournament(slug);
        const payload = toFirebasePayload(activeState);
        const putRes = await fetch(`${clean}/tournaments/${encodeURIComponent(slug)}.json${q}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!putRes.ok) return { liveConnected: false, error: `Không ghi được lên Firebase (HTTP ${putRes.status}) — Hãy cập nhật Firebase Rules!` };
        await fetch(`${clean}/directory/${encodeURIComponent(slug)}.json${q}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildTournamentSummary(slug, activeState)),
        });
        this.fbDocCache = payload;
      } else {
        return { liveConnected: true, mode: 'firebase', state: null, notFound: true };
      }

      this.firebaseUrl = clean;
      this.mode = 'firebase';
      this.liveConnected = true;
      this.lastError = '';
      this.startFirebaseStream(slug);
      return { liveConnected: true, mode: 'firebase', state: activeState };
    } catch (_) {
      return { liveConnected: false, error: 'Không kết nối được Firebase URL (kiểm tra link hoặc mạng Internet)' };
    }
  }

  startFirebaseStream(slug) {
    this.disconnect();
    if (!this.firebaseUrl || !slug) return;
    if (typeof EventSource !== 'undefined') {
      try {
        const es = new EventSource(`${this.firebaseUrl}/tournaments/${encodeURIComponent(slug)}.json`);
        const handleStream = (isPatch) => (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (!msg || typeof msg.path !== 'string') return;
            this.fbDocCache = applyFirebasePathPatch(this.fbDocCache, msg.path, msg.data, isPatch);
            const normalized = fromFirebasePayload(this.fbDocCache, slug);
            if (normalized) {
              saveLocalTournament(slug, normalized);
              this.onRemoteState?.(normalized);
            }
          } catch (_) {}
        };
        es.addEventListener('put', handleStream(false));
        es.addEventListener('patch', handleStream(true));
        es.onerror = () => {
          if (!this.pollTimer) this.pollTimer = setInterval(() => this.refreshFirebaseOnce(), 3000);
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
    if (this.mode !== 'firebase' || !this.firebaseUrl || !this.slug) return;
    try {
      const res = await fetch(`${this.firebaseUrl}/tournaments/${encodeURIComponent(this.slug)}.json`, { cache: 'no-store' });
      if (!res.ok) return;
      const fbData = await res.json();
      if (fbData && typeof fbData === 'object') {
        if (JSON.stringify(fbData) !== JSON.stringify(this.fbDocCache)) {
          this.fbDocCache = fbData;
          const normalized = fromFirebasePayload(fbData, this.slug);
          if (normalized) {
            saveLocalTournament(this.slug, normalized);
            this.onRemoteState?.(normalized);
          }
        }
      }
    } catch (_) {}
  }

  startServerSSE(slug, authPin = '') {
    this.disconnect();
    if (typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource(`/api/stream?slug=${encodeURIComponent(slug)}`);
      es.addEventListener('update', async (ev) => {
        try {
          const meta = JSON.parse(ev.data);
          if (meta.version && meta.version <= this.lastVersion) return;
          const res = await fetch(`/api/state?slug=${encodeURIComponent(slug)}`, {
            cache: 'no-store',
            headers: authPin ? { 'X-Pin': authPin } : {},
          });
          if (!res.ok) return;
          const data = await res.json();
          if (data.state) {
            this.lastVersion = data.version || this.lastVersion;
            saveLocalTournament(slug, data.state);
            this.onRemoteState?.(data.state);
          }
        } catch (_) {}
      });
      this.eventSource = es;
    } catch (_) {}
  }

  startSSE(authPin = '') {
    if (this.mode === 'server' && this.slug) this.startServerSSE(this.slug, authPin);
    else if (this.mode === 'firebase' && this.slug) this.startFirebaseStream(this.slug);
  }

  async verifyPin(role, pin, localState, slug = this.slug) {
    const p = String(pin || '').trim();
    if (role === 'superadmin') {
      if (this.mode === 'server' && this.liveConnected) {
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'superadmin', pin: p, slug }),
        });
        const data = await res.json();
        return res.ok && data.ok ? { ok: true } : { ok: false, error: data.error || 'Sai PIN Super Admin!' };
      }
      return p === String(PLATFORM_CONFIG.superAdminPin) ? { ok: true } : { ok: false, error: 'Sai PIN Super Admin!' };
    }

    if (this.mode === 'server' && this.liveConnected) {
      try {
        const res = await fetch(`/api/auth?slug=${encodeURIComponent(slug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role, pin: p, slug }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          if (role === 'admin') {
            const stRes = await fetch(`/api/state?slug=${encodeURIComponent(slug)}`, { headers: { 'X-Pin': p }, cache: 'no-store' });
            const stData = await stRes.json();
            if (stData.state) this.onRemoteState?.(normalizeStore(stData.state, slug));
          }
          return { ok: true, referee: data.referee || null };
        }
        return { ok: false, error: data.error || 'Sai mã PIN!' };
      } catch (_) {
        return { ok: false, error: 'Lỗi kết nối máy chủ' };
      }
    }

    const pins = localState?.pins || { adminPin: '8888', refereePin: '1111' };
    if (p === String(PLATFORM_CONFIG.superAdminPin)) return { ok: true };
    if (role === 'admin' && p === String(pins.adminPin)) return { ok: true };
    if (role === 'referee') {
      const refMatch = (localState?.referees || []).find((r) => r.active !== false && String(r.pin || '').trim() === p);
      if (refMatch) return { ok: true, referee: refMatch };
      if (p === String(pins.refereePin) || p === String(pins.adminPin)) return { ok: true };
    }
    return { ok: false, error: 'Sai mã PIN!' };
  }

  async pushFullState(state, pin) {
    const slug = state.slug || this.slug || DEFAULT_DEMO_SLUG;
    saveLocalTournament(slug, state);
    const summary = buildTournamentSummary(slug, state);

    if (this.mode === 'firebase' && this.firebaseUrl) {
      try {
        const q = this._fbAuthQuery();
        const payload = toFirebasePayload(state);
        this.fbDocCache = payload;
        const [res] = await Promise.all([
          fetch(`${this.firebaseUrl}/tournaments/${encodeURIComponent(slug)}.json${q}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
          fetch(`${this.firebaseUrl}/directory/${encodeURIComponent(slug)}.json${q}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(summary),
          }),
        ]);
        if (!res.ok) return { ok: false, error: `Lỗi ghi Firebase (HTTP ${res.status})` };
        return { ok: true };
      } catch (_) {
        return { ok: false, error: 'Mất kết nối Firebase' };
      }
    }

    if (this.mode === 'server' && this.liveConnected) {
      try {
        const res = await fetch(`/api/state?slug=${encodeURIComponent(slug)}`, {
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
    const slug = fullStateFallback.slug || this.slug || DEFAULT_DEMO_SLUG;
    saveLocalTournament(slug, fullStateFallback);

    if (this.mode === 'firebase' && this.firebaseUrl) {
      try {
        const q = this._fbAuthQuery();
        if (this.fbDocCache?.tiesById?.[tieId]?.matches) {
          this.fbDocCache.tiesById[tieId].matches[matchIdx] = matchState;
        }
        const res = await fetch(
          `${this.firebaseUrl}/tournaments/${encodeURIComponent(slug)}/tiesById/${encodeURIComponent(tieId)}/matches/${matchIdx}.json${q}`,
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
        const res = await fetch(`/api/match?slug=${encodeURIComponent(slug)}`, {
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
    const slug = fullStateFallback.slug || this.slug || DEFAULT_DEMO_SLUG;
    saveLocalTournament(slug, fullStateFallback);

    if (this.mode === 'firebase' && this.firebaseUrl) {
      try {
        const q = this._fbAuthQuery();
        if (this.fbDocCache?.tiesById) this.fbDocCache.tiesById[tie.id] = tie;
        const res = await fetch(
          `${this.firebaseUrl}/tournaments/${encodeURIComponent(slug)}/tiesById/${encodeURIComponent(tie.id)}.json${q}`,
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
        const res = await fetch(`/api/lineup?slug=${encodeURIComponent(slug)}`, {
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

  async superAdminAction(targetSlug, action, extra = {}, superPin = '') {
    if (this.mode === 'server' && this.liveConnected) {
      const res = await fetch('/api/superadmin/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Pin': superPin },
        body: JSON.stringify({ slug: targetSlug, action, ...extra }),
      });
      return res.json();
    }

    if (action === 'delete') {
      deleteLocalTournament(targetSlug);
      if (this.mode === 'firebase' && this.firebaseUrl) {
        const q = this._fbAuthQuery();
        await Promise.all([
          fetch(`${this.firebaseUrl}/tournaments/${encodeURIComponent(targetSlug)}.json${q}`, { method: 'DELETE' }),
          fetch(`${this.firebaseUrl}/directory/${encodeURIComponent(targetSlug)}.json${q}`, { method: 'DELETE' }),
        ]);
      }
      return { ok: true };
    }

    // Load target, mutate, push back
    let targetState = loadLocalTournament(targetSlug);
    if (this.mode === 'firebase' && this.firebaseUrl) {
      const r = await fetch(`${this.firebaseUrl}/tournaments/${encodeURIComponent(targetSlug)}.json`);
      const fb = await r.json();
      if (fb) targetState = fromFirebasePayload(fb, targetSlug);
    }
    if (!targetState) return { ok: false, error: 'Không tìm thấy giải' };

    if (action === 'set_plan') {
      targetState.branding = createDefaultBranding({ ...(targetState.branding || {}), plan: extra.plan || 'pro' });
    } else if (action === 'toggle_lock') {
      targetState.locked = !Boolean(targetState.locked);
    }
    await this.pushFullState(targetState, superPin);
    return { ok: true };
  }
}
