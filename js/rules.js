/**
 * Pickleball Rules Engine — Giải Bính Dần Pickleball
 * Áp dụng Luật Pickleball QĐ 494/QĐ-TDTTVN (26/5/2025) & Điều lệ Giải Bính Dần.
 */

export const MATCH_SLOTS = [
  { index: 0, key: 'WD', label: 'Trận 1: Đôi Nữ', shortLabel: 'Đôi Nữ', genderRule: ['F', 'F'], mode: 'doubles' },
  { index: 1, key: 'MD', label: 'Trận 2: Đôi Nam', shortLabel: 'Đôi Nam', genderRule: ['M', 'M'], mode: 'doubles' },
  { index: 2, key: 'XD1', label: 'Trận 3: Đôi Nam Nữ 1', shortLabel: 'Nam Nữ 1', genderRule: ['M', 'F'], mode: 'doubles' },
  { index: 3, key: 'XD2', label: 'Trận 4: Đôi Nam Nữ 2', shortLabel: 'Nam Nữ 2', genderRule: ['M', 'F'], mode: 'doubles' },
  { index: 4, key: 'DECIDER', label: 'Trận 5: Đơn Quyết Định', shortLabel: 'Đơn QĐ (21đ)', genderRule: null, mode: 'singles_decider' },
];

export function createInitialMatchState({
  stage = 'group', // 'group' | 'knockout'
  mode = 'doubles', // 'doubles' | 'singles_decider'
  playersA = ['VĐV A1', 'VĐV A2'],
  playersB = ['VĐV B1', 'VĐV B2'],
  singlesOrderA = [], // [{ id, name, gender }]
  singlesOrderB = [], // [{ id, name, gender }]
  servingTeam = 'A',
  leftSideTeam = 'A',
} = {}) {
  const isDecider = mode === 'singles_decider';
  const targetScore = isDecider ? 21 : 15;
  const switchAtScore = isDecider ? 11 : 8;
  const winByTwo = !isDecider && stage === 'knockout';
  const maxScore = winByTwo ? 18 : targetScore;

  return {
    stage,
    mode,
    scoringType: isDecider ? 'rally' : 'sideout',
    targetScore,
    switchAtScore,
    winByTwo,
    maxScore,
    rotationInterval: isDecider ? 4 : 0,

    // Scores
    scoreA: 0,
    scoreB: 0,

    // Serving state (doubles: starts 0-0-2; singles_decider: rally scoring)
    servingTeam,
    serverNumber: isDecider ? 1 : 2, // Doubles always starts at Server 2 (0-0-2)
    // 'right' = Even court (from that team's perspective), 'left' = Odd court
    activeServerCourt: 'right',

    // Which player index (0 or 1) is currently standing in their team's RIGHT (Even) court
    evenPlayerIdx: { A: 0, B: 0 },

    // Physical court orientation from referee's sideline perspective
    leftSideTeam, // 'A' or 'B'
    courtSwitched: false,
    pendingCourtSwitch: false,

    // Singles decider rotation tracking
    singlesOrderA,
    singlesOrderB,
    pendingRotationAlert: null, // { pairIndex, totalPoints, label }

    // Players for doubles
    playersA: [...playersA],
    playersB: [...playersB],

    // Timeouts (standard 2 per team in 15/21-pt game)
    timeoutsLeft: { A: 2, B: 2 },

    // Status
    status: 'ready', // 'ready' | 'live' | 'finished'
    winner: null, // 'A' | 'B' | null
    forfeitBy: null, // 'A' | 'B' | null

    // Logs & Undo
    events: [],
    history: [],
    startedAt: null,
    finishedAt: null,
  };
}

function cloneForHistory(state) {
  const { history, ...snapshot } = state;
  return JSON.parse(JSON.stringify(snapshot));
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

  if (state.mode === 'singles_decider') {
    const totalPts = state.scoreA + state.scoreB;
    const orderLen = Math.max(1, Math.min(state.singlesOrderA.length || 0, state.singlesOrderB.length || 0));
    const pairIdx = Math.floor(totalPts / 4) % orderLen;
    const pA = state.singlesOrderA[pairIdx] || { name: state.playersA[0] || 'VĐV A', gender: 'M' };
    const pB = state.singlesOrderB[pairIdx] || { name: state.playersB[0] || 'VĐV B', gender: 'M' };

    const servingScore = serving === 'A' ? state.scoreA : state.scoreB;
    // Singles rule: Even score -> serve from Right court; Odd score -> serve from Left court
    const serveBox = servingScore % 2 === 0 ? 'right' : 'left';
    const receiveBox = serveBox; // Diagonally opposite = same box name from receiver's POV

    const serverName = serving === 'A' ? pA.name : pB.name;
    const receiverName = receiving === 'A' ? pA.name : pB.name;

    return {
      mode: 'singles_decider',
      servingTeam: serving,
      receivingTeam: receiving,
      serveBox,
      receiveBox,
      pairIdx,
      pointsInCurrentRotation: totalPts % 4,
      pairGender: pA.gender || 'M',
      server: { team: serving, box: serveBox, name: serverName, playerIdx: 0, role: 'server' },
      receiver: { team: receiving, box: receiveBox, name: receiverName, playerIdx: 0, role: 'receiver' },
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

  // Doubles mode
  const serveBox = state.activeServerCourt; // 'right' | 'left'
  const receiveBox = serveBox; // Diagonal cross-court: Server Right -> Receiver Right; Server Left -> Receiver Left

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
    server: { team: serving, box: serveBox, ...serverInfo, role: 'server', serverNumber: state.serverNumber },
    serverPartner: { team: serving, box: serverPartnerBox, ...teams[serving][serverPartnerBox], role: 'server_partner' },
    receiver: { team: receiving, box: receiveBox, ...receiverInfo, role: 'receiver' },
    receiverPartner: { team: receiving, box: receiverPartnerBox, ...teams[receiving][receiverPartnerBox], role: 'receiver_partner' },
    teams,
  };
}

/**
 * Check if a team has won the match under Bính Dần regulations.
 */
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

/**
 * Check if current rally is Match Point (Game Point).
 */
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
  // Side-out: only serving team can win on this rally
  return testWin(state.servingTeam) ? state.servingTeam : null;
}

/**
 * Official Vietnamese Referee Score Callout string.
 */
export function getScoreCallout(state) {
  const sScore = state.servingTeam === 'A' ? state.scoreA : state.scoreB;
  const rScore = state.servingTeam === 'A' ? state.scoreB : state.scoreA;
  if (state.mode === 'singles_decider') {
    return `${sScore} - ${rScore}`;
  }
  return `${sScore} - ${rScore} - ${state.serverNumber}`;
}

/**
 * Apply a point scored by the serving team (Doubles) OR by specified team (Rally Singles).
 */
export function scorePoint(state, scoringTeam = null) {
  if (state.status === 'finished') return state;

  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = [...state.history, snapshot];
  if (next.status === 'ready') {
    next.status = 'live';
    next.startedAt = new Date().toISOString();
  }
  next.pendingRotationAlert = null;

  if (next.mode === 'singles_decider') {
    // Rally scoring: whoever wins the rally gets +1 and gets the serve
    const winnerTeam = scoringTeam || next.servingTeam;
    if (winnerTeam === 'A') next.scoreA += 1;
    else next.scoreB += 1;

    next.servingTeam = winnerTeam;
    const newServingScore = winnerTeam === 'A' ? next.scoreA : next.scoreB;
    next.activeServerCourt = newServingScore % 2 === 0 ? 'right' : 'left';

    next.events.unshift({
      time: formatTimeNow(),
      type: 'point',
      team: winnerTeam,
      callout: getScoreCallout(next),
      text: `Đội ${winnerTeam} ghi điểm (${next.scoreA} - ${next.scoreB})`,
    });

    const winner = checkWinner(next);
    if (winner) {
      next.status = 'finished';
      next.winner = winner;
      next.finishedAt = new Date().toISOString();
      next.events.unshift({
        time: formatTimeNow(),
        type: 'finish',
        team: winner,
        callout: `${next.scoreA} - ${next.scoreB}`,
        text: `Kết thúc trận đơn quyết định! Đội ${winner} thắng ${next.scoreA}-${next.scoreB}`,
      });
      return next;
    }

    // Check 11-point court switch
    if (!next.courtSwitched && Math.max(next.scoreA, next.scoreB) >= next.switchAtScore) {
      next.pendingCourtSwitch = true;
    }

    // Check 4-point rotation for singles pairs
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
      next.events.unshift({
        time: formatTimeNow(),
        type: 'rotation',
        callout: `${totalPts} điểm tổng`,
        text: `Đủ 4 điểm — Đổi cặp (${genderLabel}): ${next.pendingRotationAlert.nameA} vs ${next.pendingRotationAlert.nameB}`,
      });
    }

    return next;
  }

  // DOUBLES SIDE-OUT SCORING: Only serving team can score
  const team = next.servingTeam;
  if (team === 'A') next.scoreA += 1;
  else next.scoreB += 1;

  // Serving team players swap Left/Right courts; server stays the same person (so activeServerCourt flips)
  next.evenPlayerIdx[team] = 1 - next.evenPlayerIdx[team];
  next.activeServerCourt = next.activeServerCourt === 'right' ? 'left' : 'right';

  next.events.unshift({
    time: formatTimeNow(),
    type: 'point',
    team,
    callout: getScoreCallout(next),
    text: `Đội ${team} ghi điểm — Tỷ số gọi: ${getScoreCallout(next)}`,
  });

  const winner = checkWinner(next);
  if (winner) {
    next.status = 'finished';
    next.winner = winner;
    next.finishedAt = new Date().toISOString();
    next.events.unshift({
      time: formatTimeNow(),
      type: 'finish',
      team: winner,
      callout: `${next.scoreA} - ${next.scoreB}`,
      text: `Kết thúc trận! Đội ${winner} thắng ${next.scoreA}-${next.scoreB}`,
    });
    return next;
  }

  // Check 8-point court switch
  if (!next.courtSwitched && Math.max(next.scoreA, next.scoreB) >= next.switchAtScore) {
    next.pendingCourtSwitch = true;
  }

  return next;
}

/**
 * Apply a Fault / Loss of Serve by the serving team (Doubles only).
 * - Server 1 -> Server 2 (partner serves from their current court; NO swap)
 * - Server 2 -> Side-Out! Receiving team becomes serving team, Server 1 from their Right/Even court.
 */
export function recordFault(state) {
  if (state.status === 'finished') return state;
  if (state.mode === 'singles_decider') {
    // In rally scoring, fault by serving team = point for receiving team
    const other = state.servingTeam === 'A' ? 'B' : 'A';
    return scorePoint(state, other);
  }

  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = [...state.history, snapshot];
  if (next.status === 'ready') {
    next.status = 'live';
    next.startedAt = new Date().toISOString();
  }

  if (next.serverNumber === 1) {
    next.serverNumber = 2;
    // Partner serves from the other box (nobody swaps positions!)
    next.activeServerCourt = next.activeServerCourt === 'right' ? 'left' : 'right';
    next.events.unshift({
      time: formatTimeNow(),
      type: 'second_server',
      team: next.servingTeam,
      callout: getScoreCallout(next),
      text: `Chuyển người giao 2 — Tỷ số gọi: ${getScoreCallout(next)}`,
    });
  } else {
    // SIDE-OUT
    next.servingTeam = next.servingTeam === 'A' ? 'B' : 'A';
    next.serverNumber = 1;
    // New serving team's player currently in their RIGHT (Even) court is Server 1
    next.activeServerCourt = 'right';
    next.events.unshift({
      time: formatTimeNow(),
      type: 'sideout',
      team: next.servingTeam,
      callout: getScoreCallout(next),
      text: `ĐỔI GIAO BÓNG (Side-Out) → Đội ${next.servingTeam} giao (${getScoreCallout(next)})`,
    });
  }

  return next;
}

/**
 * Confirm court switch (at 8 pts in doubles or 11 pts in singles) OR manual flip.
 */
export function switchCourtEnds(state, isOfficialSwitch = true) {
  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = [...state.history, snapshot];
  next.leftSideTeam = next.leftSideTeam === 'A' ? 'B' : 'A';
  if (isOfficialSwitch) {
    next.courtSwitched = true;
    next.pendingCourtSwitch = false;
    next.events.unshift({
      time: formatTimeNow(),
      type: 'switch',
      callout: getScoreCallout(next),
      text: `Đổi sân tại ${next.switchAtScore} điểm!`,
    });
  }
  return next;
}

/**
 * Pre-match setup: swap starting left/right positions of a team's two players.
 * Locked automatically once the match has started (status !== 'ready').
 */
export function swapTeamPlayers(state, teamKey) {
  if (state.status !== 'ready' || state.scoreA > 0 || state.scoreB > 0) return state;
  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = [...state.history, snapshot];
  next.evenPlayerIdx[teamKey] = 1 - next.evenPlayerIdx[teamKey];
  next.events.unshift({
    time: formatTimeNow(),
    type: 'setup',
    callout: getScoreCallout(next),
    text: `Đổi vị trí đứng 2 VĐV Đội ${teamKey}`,
  });
  return next;
}

/**
 * Pre-match setup: toggle which team serves first (ONLY allowed before match starts).
 */
export function setStartingServer(state, teamKey) {
  if (state.status !== 'ready' || state.scoreA > 0 || state.scoreB > 0) return state;
  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = [...state.history, snapshot];
  next.servingTeam = teamKey;
  next.serverNumber = next.mode === 'singles_decider' ? 1 : 2;
  next.activeServerCourt = 'right';
  return next;
}

/**
 * Use a team timeout (1 minute).
 */
export function callTimeout(state, teamKey) {
  if (state.status === 'finished') return state;
  if ((state.timeoutsLeft[teamKey] || 0) <= 0) return state;
  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = [...state.history, snapshot];
  next.timeoutsLeft[teamKey] -= 1;
  next.events.unshift({
    time: formatTimeNow(),
    type: 'timeout',
    team: teamKey,
    callout: getScoreCallout(next),
    text: `Đội ${teamKey} xin hội ý (còn ${next.timeoutsLeft[teamKey]} lần)`,
  });
  return next;
}

/**
 * Record forfeit / walkover (15-0 for doubles, 21-0 for decider).
 */
export function declareForfeit(state, forfeitingTeam) {
  const snapshot = cloneForHistory(state);
  const next = JSON.parse(JSON.stringify(snapshot));
  next.history = [...state.history, snapshot];
  const winnerTeam = forfeitingTeam === 'A' ? 'B' : 'A';
  const winPts = next.mode === 'singles_decider' ? 21 : 15;
  next.scoreA = winnerTeam === 'A' ? winPts : 0;
  next.scoreB = winnerTeam === 'B' ? winPts : 0;
  next.status = 'finished';
  next.winner = winnerTeam;
  next.forfeitBy = forfeitingTeam;
  next.pendingCourtSwitch = false;
  next.finishedAt = new Date().toISOString();
  next.events.unshift({
    time: formatTimeNow(),
    type: 'forfeit',
    team: winnerTeam,
    callout: `${next.scoreA} - ${next.scoreB}`,
    text: `Đội ${forfeitingTeam} bỏ cuộc — Đội ${winnerTeam} thắng ${winPts}-0`,
  });
  return next;
}

/**
 * Undo last action.
 */
export function undoLastAction(state) {
  if (!state.history || state.history.length === 0) return state;
  const prev = state.history[state.history.length - 1];
  return {
    ...prev,
    history: state.history.slice(0, -1),
  };
}

/**
 * Reset match back to 0-0-2 (or 0-0 for singles).
 */
export function resetMatchState(state) {
  return createInitialMatchState({
    stage: state.stage,
    mode: state.mode,
    playersA: state.playersA,
    playersB: state.playersB,
    singlesOrderA: state.singlesOrderA,
    singlesOrderB: state.singlesOrderB,
    servingTeam: 'A',
    leftSideTeam: 'A',
  });
}

/**
 * Validate lineup registration against Bính Dần regulation:
 * - Each athlete may register for MAX 2 of the 4 doubles matches in a tie.
 * - Match 1: WD (2F), Match 2: MD (2M), Match 3 & 4: XD (1M + 1F).
 */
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
