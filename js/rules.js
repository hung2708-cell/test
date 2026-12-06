/**
 * Pickleball Rules Engine — Full Commercial Multi-Category Edition
 * Áp dụng Luật Pickleball chuẩn QĐ 494/QĐ-TDTTVN (26/5/2025) & USAP:
 * - Đồng đội (TEAM): 4 trận đôi (Đôi Nữ, Đôi Nam, Nam Nữ 1, Nam Nữ 2) + Đơn QĐ 21đ Rally
 * - Đôi Nam (MD), Đôi Nữ (WD), Đôi Nam Nữ (XD): Side-Out (0-0-2) hoặc Rally, 11/15/21đ, Bo1/Bo3
 * - Đơn Nam (MS), Đơn Nữ (WS): Side-Out (0-0) hoặc Rally, ô Chẵn (Phải) / Lẻ (Trái), 11/15/21đ, Bo1/Bo3
 */

export const PICKLEBALL_CATEGORIES = [
  {
    id: 'MD',
    label: 'Đôi Nam',
    shortLabel: 'Đôi Nam',
    mode: 'doubles',
    formatType: 'MD',
    genderRule: ['M', 'M'],
    playersPerEntry: 2,
    defaultTarget: 11,
    defaultSwitch: 6,
    defaultScoring: 'sideout',
    defaultBestOf: 1,
    defaultWinByTwo: true,
    defaultMaxScore: 15,
  },
  {
    id: 'WD',
    label: 'Đôi Nữ',
    shortLabel: 'Đôi Nữ',
    mode: 'doubles',
    formatType: 'WD',
    genderRule: ['F', 'F'],
    playersPerEntry: 2,
    defaultTarget: 11,
    defaultSwitch: 6,
    defaultScoring: 'sideout',
    defaultBestOf: 1,
    defaultWinByTwo: true,
    defaultMaxScore: 15,
  },
  {
    id: 'XD',
    label: 'Đôi Nam Nữ',
    shortLabel: 'Nam Nữ',
    mode: 'doubles',
    formatType: 'XD',
    genderRule: ['M', 'F'],
    playersPerEntry: 2,
    defaultTarget: 11,
    defaultSwitch: 6,
    defaultScoring: 'sideout',
    defaultBestOf: 1,
    defaultWinByTwo: true,
    defaultMaxScore: 15,
  },
  {
    id: 'MS',
    label: 'Đơn Nam',
    shortLabel: 'Đơn Nam',
    mode: 'singles',
    formatType: 'MS',
    genderRule: ['M'],
    playersPerEntry: 1,
    defaultTarget: 11,
    defaultSwitch: 6,
    defaultScoring: 'sideout',
    defaultBestOf: 1,
    defaultWinByTwo: true,
    defaultMaxScore: 15,
  },
  {
    id: 'WS',
    label: 'Đơn Nữ',
    shortLabel: 'Đơn Nữ',
    mode: 'singles',
    formatType: 'WS',
    genderRule: ['F'],
    playersPerEntry: 1,
    defaultTarget: 11,
    defaultSwitch: 6,
    defaultScoring: 'sideout',
    defaultBestOf: 1,
    defaultWinByTwo: true,
    defaultMaxScore: 15,
  },
  {
    id: 'TEAM',
    label: 'Đồng đội (4 Đôi + Đơn QĐ)',
    shortLabel: 'Đồng đội',
    mode: 'team',
    formatType: 'TEAM',
    genderRule: null,
    playersPerEntry: 4,
    defaultTarget: 15,
    defaultSwitch: 8,
    defaultScoring: 'sideout',
    defaultBestOf: 4,
    defaultWinByTwo: false,
    defaultMaxScore: 18,
  },
];

export function getCategoryTemplate(typeCode) {
  return PICKLEBALL_CATEGORIES.find((c) => c.id === typeCode) || PICKLEBALL_CATEGORIES[0];
}

export const MATCH_SLOTS = [
  { index: 0, key: 'WD', label: 'Trận 1: Đôi Nữ', shortLabel: 'Đôi Nữ', genderRule: ['F', 'F'], mode: 'doubles' },
  { index: 1, key: 'MD', label: 'Trận 2: Đôi Nam', shortLabel: 'Đôi Nam', genderRule: ['M', 'M'], mode: 'doubles' },
  { index: 2, key: 'XD1', label: 'Trận 3: Đôi Nam Nữ 1', shortLabel: 'Nam Nữ 1', genderRule: ['M', 'F'], mode: 'doubles' },
  { index: 3, key: 'XD2', label: 'Trận 4: Đôi Nam Nữ 2', shortLabel: 'Nam Nữ 2', genderRule: ['M', 'F'], mode: 'doubles' },
  { index: 4, key: 'DECIDER', label: 'Trận 5: Đơn Quyết Định', shortLabel: 'Đơn QĐ (21đ)', genderRule: null, mode: 'singles_decider' },
];

export function getSwitchScoreForTarget(target) {
  if (target <= 11) return 6;
  if (target <= 15) return 8;
  return 11;
}

export function createInitialMatchState({
  stage = 'group', // 'group' | 'knockout'
  mode = 'doubles', // 'doubles' | 'singles' | 'singles_decider'
  scoringType = null, // 'sideout' | 'rally' (auto-detected if null)
  targetScore = null,
  switchAtScore = null,
  winByTwo = null,
  maxScore = null,
  playersA = null,
  playersB = null,
  singlesOrderA = [],
  singlesOrderB = [],
  servingTeam = 'A',
  leftSideTeam = 'A',
} = {}) {
  const isDecider = mode === 'singles_decider';
  const isSingles = mode === 'singles';

  const resolvedTarget = Number(targetScore) || (isDecider ? 21 : isSingles ? 11 : 15);
  const resolvedSwitch = Number(switchAtScore) || (isDecider ? 11 : getSwitchScoreForTarget(resolvedTarget));
  const resolvedScoring = scoringType || (isDecider ? 'rally' : 'sideout');
  const resolvedWinByTwo =
    winByTwo !== null && winByTwo !== undefined
      ? Boolean(winByTwo)
      : !isDecider && stage === 'knockout';
  const resolvedMax =
    Number(maxScore) ||
    (resolvedWinByTwo ? Math.max(resolvedTarget + 3, resolvedTarget === 15 ? 18 : resolvedTarget + 4) : resolvedTarget);

  const defaultA = isSingles || isDecider ? ['VĐV A'] : ['VĐV A1', 'VĐV A2'];
  const defaultB = isSingles || isDecider ? ['VĐV B'] : ['VĐV B1', 'VĐV B2'];

  return {
    stage,
    mode,
    scoringType: resolvedScoring,
    targetScore: resolvedTarget,
    switchAtScore: resolvedSwitch,
    winByTwo: resolvedWinByTwo,
    maxScore: resolvedMax,
    rotationInterval: isDecider ? 4 : 0,

    // Scores
    scoreA: 0,
    scoreB: 0,

    // Serving state
    // Doubles side-out starts 0-0-2; Singles & Rally have no server #2
    servingTeam,
    serverNumber: mode === 'doubles' && resolvedScoring === 'sideout' ? 2 : 1,
    activeServerCourt: 'right',

    // Which player index (0 or 1) is currently standing in their team's RIGHT (Even) court (Doubles)
    evenPlayerIdx: { A: 0, B: 0 },

    // Physical court orientation from referee's sideline perspective
    leftSideTeam,
    courtSwitched: false,
    pendingCourtSwitch: false,

    // Singles decider rotation tracking
    singlesOrderA,
    singlesOrderB,
    pendingRotationAlert: null,

    // Players
    playersA: Array.isArray(playersA) && playersA.length ? [...playersA] : defaultA,
    playersB: Array.isArray(playersB) && playersB.length ? [...playersB] : defaultB,

    // Timeouts (standard 2 per team)
    timeoutsLeft: { A: 2, B: 2 },

    // Status
    status: 'ready', // 'ready' | 'live' | 'finished'
    winner: null,
    forfeitBy: null,

    // Logs & Undo
    events: [],
    history: [],
    startedAt: null,
    finishedAt: null,
  };
}

const MAX_HISTORY = 20;
const MAX_EVENTS = 25;

function cloneForHistory(state) {
  const { history, ...snapshot } = state;
  const copy = JSON.parse(JSON.stringify(snapshot));
  if (Array.isArray(copy.events) && copy.events.length > 10) {
    copy.events = copy.events.slice(0, 10);
  }
  return copy;
}

function pushHistory(prevHistory, snapshot) {
  const arr = Array.isArray(prevHistory) ? prevHistory : [];
  const nextArr = arr.length >= MAX_HISTORY ? arr.slice(arr.length - MAX_HISTORY + 1) : arr.slice();
  nextArr.push(snapshot);
  return nextArr;
}

function prependEvent(eventsList, evObj) {
  const list = Array.isArray(eventsList) ? eventsList : [];
  list.unshift(evObj);
  if (list.length > MAX_EVENTS) list.length = MAX_EVENTS;
}

function formatTimeNow() {
  const d = new Date();
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * Compute active Server, Receiver, and exact court positions for all players
 * strictly following USAP / QĐ 494/QĐ-TDTTVN Pickleball rules.
 */
export function getCourtPositions(state) {
  const serving = state.servingTeam;
  const receiving = serving === 'A' ? 'B' : 'A';

  if (state.mode === 'singles') {
    const pAName = state.playersA?.[0] || 'VĐV A';
    const pBName = state.playersB?.[0] || 'VĐV B';
    const servingScore = serving === 'A' ? state.scoreA : state.scoreB;
    // Standard Singles Rule: Even score -> Right/Even box; Odd score -> Left/Odd box
    const serveBox = servingScore % 2 === 0 ? 'right' : 'left';
    const receiveBox = serveBox; // Diagonally opposite

    return {
      mode: 'singles',
      servingTeam: serving,
      receivingTeam: receiving,
      serveBox,
      receiveBox,
      server: { team: serving, box: serveBox, name: serving === 'A' ? pAName : pBName, playerIdx: 0, role: 'server' },
      receiver: { team: receiving, box: receiveBox, name: receiving === 'A' ? pAName : pBName, playerIdx: 0, role: 'receiver' },
      teams: {
        A: {
          right: serveBox === 'right' ? { name: pAName, playerIdx: 0, active: true } : null,
          left: serveBox === 'left' ? { name: pAName, playerIdx: 0, active: true } : null,
        },
        B: {
          right: serveBox === 'right' ? { name: pBName, playerIdx: 0, active: true } : null,
          left: serveBox === 'left' ? { name: pBName, playerIdx: 0, active: true } : null,
        },
      },
    };
  }

  if (state.mode === 'singles_decider') {
    const totalPts = state.scoreA + state.scoreB;
    const orderLen = Math.max(1, Math.min(state.singlesOrderA.length || 0, state.singlesOrderB.length || 0));
    const pairIdx = Math.floor(totalPts / 4) % orderLen;
    const pA = state.singlesOrderA[pairIdx] || { name: state.playersA[0] || 'VĐV A', gender: 'M' };
    const pB = state.singlesOrderB[pairIdx] || { name: state.playersB[0] || 'VĐV B', gender: 'M' };

    const servingScore = serving === 'A' ? state.scoreA : state.scoreB;
    const serveBox = servingScore % 2 === 0 ? 'right' : 'left';
    const receiveBox = serveBox;

    return {
      mode: 'singles_decider',
      servingTeam: serving,
      receivingTeam: receiving,
      serveBox,
      receiveBox,
      pairIdx,
      pointsInCurrentRotation: totalPts % 4,
      pairGender: pA.gender || 'M',
      server: { team: serving, box: serveBox, name: serving === 'A' ? pA.name : pB.name, playerIdx: 0, role: 'server' },
      receiver: { team: receiving, box: receiveBox, name: receiving === 'A' ? pA.name : pB.name, playerIdx: 0, role: 'receiver' },
      teams: {
        A: {
          right: serveBox === 'right' ? { name: pA.name, playerIdx: 0, active: true } : null,
          left: serveBox === 'left' ? { name: pA.name, playerIdx: 0, active: true } : null,
        },
        B: {
          right: serveBox === 'right' ? { name: pB.name, playerIdx: 0, active: true } : null,
          left: serveBox === 'left' ? { name: pB.name, playerIdx: 0, active: true } : null,
        },
      },
    };
  }

  // Doubles mode (Side-Out or Rally)
  const serveBox =
    state.scoringType === 'rally'
      ? ((serving === 'A' ? state.scoreA : state.scoreB) % 2 === 0 ? 'right' : 'left')
      : state.activeServerCourt;
  const receiveBox = serveBox;

  const buildTeamBoxes = (teamKey) => {
    const players = teamKey === 'A' ? state.playersA : state.playersB;
    const rightIdx = state.evenPlayerIdx[teamKey];
    const leftIdx = 1 - rightIdx;
    return {
      right: { name: players[rightIdx] || `VĐV ${teamKey}1`, playerIdx: rightIdx },
      left: { name: players[leftIdx] || `VĐV ${teamKey}2`, playerIdx: leftIdx },
    };
  };

  const teams = {
    A: buildTeamBoxes('A'),
    B: buildTeamBoxes('B'),
  };

  const serverInfo = teams[serving][serveBox];
  const receiverInfo = teams[receiving][receiveBox];
  const serverPartnerBox = serveBox === 'right' ? 'left' : 'right';
  const receiverPartnerBox = receiveBox === 'right' ? 'left' : 'right';

  return {
    mode: 'doubles',
    servingTeam: serving,
    receivingTeam: receiving,
    serveBox,
    receiveBox,
    server: {
      team: serving,
      box: serveBox,
      ...serverInfo,
      role: 'server',
      serverNumber: state.scoringType === 'rally' ? null : state.serverNumber,
    },
    serverPartner: { team: serving, box: serverPartnerBox, ...teams[serving][serverPartnerBox], role: 'server_partner' },
    receiver: { team: receiving, box: receiveBox, ...receiverInfo, role: 'receiver' },
    receiverPartner: { team: receiving, box: receiverPartnerBox, ...teams[receiving][receiverPartnerBox], role: 'receiver_partner' },
    teams,
  };
}

export function checkWinner(state) {
  const { scoreA, scoreB, targetScore, winByTwo, maxScore } = state;
  if (winByTwo) {
    if ((scoreA >= targetScore && scoreA - scoreB >= 2) || scoreA >= maxScore) return 'A';
    if ((scoreB >= targetScore && scoreB - scoreA >= 2) || scoreB >= maxScore) return 'B';
    return null;
  }
  if (scoreA >= targetScore) return 'A';
  if (scoreB >= targetScore) return 'B';
  return null;
}

export function getMatchPointTeam(state) {
  if (state.status === 'finished') return null;
  const testWin = (team) => {
    const nextA = state.scoreA + (team === 'A' ? 1 : 0);
    const nextB = state.scoreB + (team === 'B' ? 1 : 0);
    return checkWinner({ ...state, scoreA: nextA, scoreB: nextB }) === team;
  };
  if (state.scoringType === 'rally') {
    const aMP = testWin('A');
    const bMP = testWin('B');
    if (aMP && bMP) return 'BOTH';
    if (aMP) return 'A';
    if (bMP) return 'B';
    return null;
  }
  return testWin(state.servingTeam) ? state.servingTeam : null;
}

export function getScoreCallout(state) {
  const sScore = state.servingTeam === 'A' ? state.scoreA : state.scoreB;
  const rScore = state.servingTeam === 'A' ? state.scoreB : state.scoreA;
  if (state.mode !== 'doubles' || state.scoringType === 'rally') {
    return `${sScore} - ${rScore}`;
  }
  return `${sScore} - ${rScore} - ${state.serverNumber}`;
}

export function scorePoint(state, scoringTeam = null) {
  if (state.status === 'finished') return state;

  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = pushHistory(state.history, snapshot);
  if (next.status === 'ready') {
    next.status = 'live';
    next.startedAt = new Date().toISOString();
  }
  next.pendingRotationAlert = null;

  // RALLY SCORING (Singles Decider OR Rally Doubles/Singles)
  if (next.scoringType === 'rally') {
    const winnerTeam = scoringTeam || next.servingTeam;
    if (winnerTeam === 'A') next.scoreA += 1;
    else next.scoreB += 1;

    // In Rally Doubles: players stay on their assigned sides (no swap on side-out; swap on point if same server optional — USAP rally keeps fixed right/left or parity)
    next.servingTeam = winnerTeam;
    const newServingScore = winnerTeam === 'A' ? next.scoreA : next.scoreB;
    next.activeServerCourt = newServingScore % 2 === 0 ? 'right' : 'left';

    prependEvent(next.events, {
      time: formatTimeNow(),
      type: 'point',
      team: winnerTeam,
      callout: getScoreCallout(next),
      text: `Bên ${winnerTeam} ghi điểm (${next.scoreA} - ${next.scoreB})`,
    });

    const winner = checkWinner(next);
    if (winner) {
      next.status = 'finished';
      next.winner = winner;
      next.finishedAt = new Date().toISOString();
      prependEvent(next.events, {
        time: formatTimeNow(),
        type: 'finish',
        team: winner,
        callout: `${next.scoreA} - ${next.scoreB}`,
        text: `Kết thúc trận! Bên ${winner} thắng ${next.scoreA}-${next.scoreB}`,
      });
      return next;
    }

    if (!next.courtSwitched && Math.max(next.scoreA, next.scoreB) >= next.switchAtScore) {
      next.pendingCourtSwitch = true;
    }

    // 4-point rotation ONLY in Team Singles Decider
    if (next.mode === 'singles_decider') {
      const totalPts = next.scoreA + next.scoreB;
      if (totalPts > 0 && totalPts % 4 === 0) {
        const orderLen = Math.max(1, Math.min(next.singlesOrderA.length || 0, next.singlesOrderB.length || 0));
        const nextPairIdx = Math.floor(totalPts / 4) % orderLen;
        const pA = next.singlesOrderA[nextPairIdx];
        const pB = next.singlesOrderB[nextPairIdx];
        const genderLabel = (pA?.gender || 'M') === 'F' ? 'Nữ vs Nữ' : 'Nam vs Nam';
        next.pendingRotationAlert = {
          pairIndex: nextPairIdx,
          totalPoints: totalPts,
          genderLabel,
          nameA: pA?.name || `VĐV A${nextPairIdx + 1}`,
          nameB: pB?.name || `VĐV B${nextPairIdx + 1}`,
        };
        prependEvent(next.events, {
          time: formatTimeNow(),
          type: 'rotation',
          callout: `${totalPts} điểm tổng`,
          text: `Đủ 4 điểm — Đổi cặp (${genderLabel}): ${next.pendingRotationAlert.nameA} vs ${next.pendingRotationAlert.nameB}`,
        });
      }
    }

    return next;
  }

  // SIDE-OUT SCORING (Standard Doubles & Standard Singles)
  const team = next.servingTeam;
  if (team === 'A') next.scoreA += 1;
  else next.scoreB += 1;

  if (next.mode === 'doubles') {
    next.evenPlayerIdx[team] = 1 - next.evenPlayerIdx[team];
    next.activeServerCourt = next.activeServerCourt === 'right' ? 'left' : 'right';
  } else {
    // Singles Side-Out: server switches court automatically based on even/odd score
    const sScore = team === 'A' ? next.scoreA : next.scoreB;
    next.activeServerCourt = sScore % 2 === 0 ? 'right' : 'left';
  }

  prependEvent(next.events, {
    time: formatTimeNow(),
    type: 'point',
    team,
    callout: getScoreCallout(next),
    text: `Bên ${team} ghi điểm — Tỷ số gọi: ${getScoreCallout(next)}`,
  });

  const winner = checkWinner(next);
  if (winner) {
    next.status = 'finished';
    next.winner = winner;
    next.finishedAt = new Date().toISOString();
    prependEvent(next.events, {
      time: formatTimeNow(),
      type: 'finish',
      team: winner,
      callout: `${next.scoreA} - ${next.scoreB}`,
      text: `Kết thúc trận! Bên ${winner} thắng ${next.scoreA}-${next.scoreB}`,
    });
    return next;
  }

  if (!next.courtSwitched && Math.max(next.scoreA, next.scoreB) >= next.switchAtScore) {
    next.pendingCourtSwitch = true;
  }

  return next;
}

export function recordFault(state) {
  if (state.status === 'finished') return state;
  if (state.scoringType === 'rally') {
    const other = state.servingTeam === 'A' ? 'B' : 'A';
    return scorePoint(state, other);
  }

  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = pushHistory(state.history, snapshot);
  if (next.status === 'ready') {
    next.status = 'live';
    next.startedAt = new Date().toISOString();
  }

  // Standard Singles Side-Out: immediate side-out to opponent (no Server 2)
  if (next.mode === 'singles') {
    next.servingTeam = next.servingTeam === 'A' ? 'B' : 'A';
    const oppScore = next.servingTeam === 'A' ? next.scoreA : next.scoreB;
    next.activeServerCourt = oppScore % 2 === 0 ? 'right' : 'left';
    prependEvent(next.events, {
      time: formatTimeNow(),
      type: 'sideout',
      team: next.servingTeam,
      callout: getScoreCallout(next),
      text: `ĐỔI GIAO BÓNG (Side-Out) → Bên ${next.servingTeam} giao (${getScoreCallout(next)})`,
    });
    return next;
  }

  // Standard Doubles Side-Out
  if (next.serverNumber === 1) {
    next.serverNumber = 2;
    next.activeServerCourt = next.activeServerCourt === 'right' ? 'left' : 'right';
    prependEvent(next.events, {
      time: formatTimeNow(),
      type: 'second_server',
      team: next.servingTeam,
      callout: getScoreCallout(next),
      text: `Chuyển người giao 2 — Tỷ số gọi: ${getScoreCallout(next)}`,
    });
  } else {
    next.servingTeam = next.servingTeam === 'A' ? 'B' : 'A';
    next.serverNumber = 1;
    next.activeServerCourt = 'right';
    prependEvent(next.events, {
      time: formatTimeNow(),
      type: 'sideout',
      team: next.servingTeam,
      callout: getScoreCallout(next),
      text: `ĐỔI GIAO BÓNG (Side-Out) → Bên ${next.servingTeam} giao (${getScoreCallout(next)})`,
    });
  }

  return next;
}

export function switchCourtEnds(state, isOfficialSwitch = true) {
  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = pushHistory(state.history, snapshot);
  next.leftSideTeam = next.leftSideTeam === 'A' ? 'B' : 'A';
  if (isOfficialSwitch) {
    next.courtSwitched = true;
    next.pendingCourtSwitch = false;
    prependEvent(next.events, {
      time: formatTimeNow(),
      type: 'switch',
      callout: getScoreCallout(next),
      text: `Đổi sân tại ${next.switchAtScore} điểm!`,
    });
  }
  return next;
}

export function swapTeamPlayers(state, teamKey) {
  if (state.status !== 'ready' || state.scoreA > 0 || state.scoreB > 0) return state;
  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = pushHistory(state.history, snapshot);
  next.evenPlayerIdx[teamKey] = 1 - next.evenPlayerIdx[teamKey];
  prependEvent(next.events, {
    time: formatTimeNow(),
    type: 'setup',
    callout: getScoreCallout(next),
    text: `Đổi vị trí đứng 2 VĐV Bên ${teamKey}`,
  });
  return next;
}

export function setStartingServer(state, teamKey) {
  if (state.status !== 'ready' || state.scoreA > 0 || state.scoreB > 0) return state;
  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = pushHistory(state.history, snapshot);
  next.servingTeam = teamKey;
  next.serverNumber = next.mode === 'doubles' && next.scoringType === 'sideout' ? 2 : 1;
  next.activeServerCourt = 'right';
  return next;
}

export function callTimeout(state, teamKey) {
  if (state.status === 'finished') return state;
  if ((state.timeoutsLeft[teamKey] || 0) <= 0) return state;
  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = pushHistory(state.history, snapshot);
  next.timeoutsLeft[teamKey] -= 1;
  prependEvent(next.events, {
    time: formatTimeNow(),
    type: 'timeout',
    team: teamKey,
    callout: getScoreCallout(next),
    text: `Bên ${teamKey} xin hội ý (còn ${next.timeoutsLeft[teamKey]} lần)`,
  });
  return next;
}

export function declareForfeit(state, forfeitingTeam) {
  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = pushHistory(state.history, snapshot);
  const winnerTeam = forfeitingTeam === 'A' ? 'B' : 'A';
  const winPts = next.targetScore || (next.mode === 'singles_decider' ? 21 : 15);
  next.scoreA = winnerTeam === 'A' ? winPts : 0;
  next.scoreB = winnerTeam === 'B' ? winPts : 0;
  next.status = 'finished';
  next.winner = winnerTeam;
  next.forfeitBy = forfeitingTeam;
  next.pendingCourtSwitch = false;
  next.finishedAt = new Date().toISOString();
  prependEvent(next.events, {
    time: formatTimeNow(),
    type: 'forfeit',
    team: winnerTeam,
    callout: `${next.scoreA} - ${next.scoreB}`,
    text: `Bên ${forfeitingTeam} bỏ cuộc — Bên ${winnerTeam} thắng ${winPts}-0`,
  });
  return next;
}

export function undoLastAction(state) {
  if (!state.history || state.history.length === 0) return state;
  const prev = state.history[state.history.length - 1];
  return {
    ...prev,
    history: state.history.slice(0, -1),
  };
}

export function resetMatchState(state) {
  return createInitialMatchState({
    stage: state.stage,
    mode: state.mode,
    scoringType: state.scoringType,
    targetScore: state.targetScore,
    switchAtScore: state.switchAtScore,
    winByTwo: state.winByTwo,
    maxScore: state.maxScore,
    playersA: state.playersA,
    playersB: state.playersB,
    singlesOrderA: state.singlesOrderA,
    singlesOrderB: state.singlesOrderB,
    servingTeam: 'A',
    leftSideTeam: 'A',
  });
}

export function validateTeamLineup(lineup4Matches, teamRoster) {
  const rosterMap = new Map(teamRoster.map((p) => [p.id, p]));
  const counts = {};
  const errors = [];

  for (let i = 0; i < 4; i++) {
    const slot = MATCH_SLOTS[i];
    const pair = lineup4Matches[i] || [null, null];
    const [p1Id, p2Id] = pair;

    if (p1Id && p2Id && p1Id === p2Id) {
      errors.push(`${slot.label}: Không thể chọn trùng 1 VĐV`);
    }

    const p1 = p1Id ? rosterMap.get(p1Id) : null;
    const p2 = p2Id ? rosterMap.get(p2Id) : null;

    if (p1) counts[p1.id] = (counts[p1.id] || 0) + 1;
    if (p2) counts[p2.id] = (counts[p2.id] || 0) + 1;

    if (p1 && p2) {
      const genders = [p1.gender, p2.gender].sort().join('');
      const expected = [...slot.genderRule].sort().join('');
      if (genders !== expected) {
        errors.push(`${slot.label}: Sai giới tính quy định`);
      }
    }
  }

  Object.entries(counts).forEach(([pid, count]) => {
    if (count > 2) {
      const player = rosterMap.get(pid);
      errors.push(`VĐV ${player?.name || pid} đăng ký ${count} trận (tối đa 2 trận!)`);
    }
  });

  return {
    valid: errors.length === 0,
    counts,
    errors,
  };
}
