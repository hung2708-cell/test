/**
 * Standings & Recursive Tie-Breaker Engine — Giải Bính Dần Pickleball
 *
 * Điều lệ mục V.2:
 * - Thắng trận (đội): 3 điểm | Hòa (2-2): 2 điểm | Thua: 1 điểm | Bỏ cuộc: 0 điểm
 *   (Đội gặp đội bỏ cuộc -> thắng 4-0 tương ứng 4 trận 15-0)
 * - 2 đội bằng điểm: Xét đối đầu trực tiếp.
 * - >= 3 đội bằng điểm (chỉ tính kết quả trực tiếp giữa các đội bằng điểm nhau):
 *   1. Hiệu số hiệp thắng - hiệp thua (sub-match diff)
 *   2. Hiệu số điểm thắng - điểm thua (point diff)
 *   3. Bốc thăm (drawOrder)
 *   * Quy tắc đặc biệt: Trong quá trình xét chỉ số phụ từ >= 3 đội bằng điểm, nếu ở bất kỳ
 *     chỉ số phụ nào chỉ còn lại 2 đội bằng nhau thì BỎ QUA các chỉ số phụ tiếp theo
 *     để xét ĐỐI ĐẦU TRỰC TIẾP phân định thứ hạng giữa 2 đội đó.
 */

export function summarizeTie(tie) {
  const isTeamFormat = !tie.formatType || tie.formatType === 'TEAM';

  // Handle full forfeit first
  if (tie.teamForfeitBy === 'A' || tie.teamForfeitBy === 'B') {
    const winner = tie.teamForfeitBy === 'A' ? 'B' : 'A';
    const setsWin = isTeamFormat ? 4 : Math.ceil((tie.bestOf || 1) / 2);
    const ptsWin = isTeamFormat ? 60 : (tie.matches?.[0]?.targetScore || 11) * setsWin;
    return {
      completed: true,
      winsA: winner === 'A' ? setsWin : 0,
      winsB: winner === 'B' ? setsWin : 0,
      pointsA: winner === 'A' ? ptsWin : 0,
      pointsB: winner === 'B' ? ptsWin : 0,
      matchPointsA: winner === 'A' ? 3 : 0,
      matchPointsB: winner === 'B' ? 3 : 0,
      winner,
      isDraw: false,
      needsDecider: false,
      finishedCount: setsWin,
      forfeitBy: tie.teamForfeitBy,
      isTeamFormat,
    };
  }

  // Individual Event Formats: MD, WD, XD, MS, WS (Best of 1 or Best of 3 sets)
  if (!isTeamFormat) {
    const bestOf = tie.bestOf || (tie.matches?.length >= 3 ? 3 : 1);
    const setsToWin = Math.ceil(bestOf / 2);
    let winsA = 0;
    let winsB = 0;
    let pointsA = 0;
    let pointsB = 0;
    let finishedSets = 0;

    for (let i = 0; i < Math.min(bestOf, tie.matches?.length || 0); i++) {
      const m = tie.matches[i];
      if (!m) continue;
      if (m.status === 'finished') {
        finishedSets += 1;
        if (m.winner === 'A') winsA += 1;
        else if (m.winner === 'B') winsB += 1;
        pointsA += m.scoreA || 0;
        pointsB += m.scoreB || 0;
      }
    }

    const winner = winsA >= setsToWin ? 'A' : winsB >= setsToWin ? 'B' : null;
    const completed = Boolean(winner);
    const forfeitBy = completed && tie.matches?.[0]?.forfeitBy ? tie.matches[0].forfeitBy : null;

    let matchPointsA = 0;
    let matchPointsB = 0;
    if (completed) {
      if (winner === 'A') {
        matchPointsA = 3;
        matchPointsB = forfeitBy === 'B' ? 0 : 1;
      } else {
        matchPointsA = forfeitBy === 'A' ? 0 : 1;
        matchPointsB = 3;
      }
    }

    return {
      completed,
      winsA,
      winsB,
      pointsA,
      pointsB,
      matchPointsA,
      matchPointsB,
      winner,
      isDraw: false,
      needsDecider: false,
      finishedCount: finishedSets,
      forfeitBy,
      isTeamFormat: false,
      bestOf,
    };
  }

  let winsA = 0;
  let winsB = 0;
  let pointsA = 0;
  let pointsB = 0;
  let finishedDoubles = 0;

  // Evaluate 4 doubles matches
  for (let i = 0; i < 4; i++) {
    const m = tie.matches[i];
    if (!m) continue;
    if (m.status === 'finished') {
      finishedDoubles += 1;
      if (m.winner === 'A') winsA += 1;
      else if (m.winner === 'B') winsB += 1;
      pointsA += m.scoreA || 0;
      pointsB += m.scoreB || 0;
    }
  }

  const isKnockout = tie.stage === 'knockout';
  const needsDecider = isKnockout && finishedDoubles === 4 && winsA === 2 && winsB === 2;
  const decider = tie.matches[4];
  let deciderWinner = null;

  if (needsDecider && decider && decider.status === 'finished') {
    deciderWinner = decider.winner;
    if (deciderWinner === 'A') winsA += 1;
    else if (deciderWinner === 'B') winsB += 1;
    pointsA += decider.scoreA || 0;
    pointsB += decider.scoreB || 0;
  }

  const completed = isKnockout
    ? (finishedDoubles === 4 && (!needsDecider || Boolean(deciderWinner)))
    : finishedDoubles === 4;

  let winner = null;
  let isDraw = false;
  let matchPointsA = 0;
  let matchPointsB = 0;

  if (completed) {
    if (winsA > winsB) {
      winner = 'A';
      matchPointsA = 3;
      matchPointsB = 1;
    } else if (winsB > winsA) {
      winner = 'B';
      matchPointsA = 1;
      matchPointsB = 3;
    } else {
      isDraw = true;
      matchPointsA = 2;
      matchPointsB = 2;
    }
  }

  return {
    completed,
    winsA,
    winsB,
    pointsA,
    pointsB,
    matchPointsA,
    matchPointsB,
    winner,
    isDraw,
    needsDecider,
    deciderWinner,
    finishedCount: finishedDoubles + (deciderWinner ? 1 : 0),
    forfeitBy: null,
  };
}

/**
 * Compute aggregate stats for a list of teamIds over a filtered set of completed group ties.
 */
function aggregateStats(teamIds, ties) {
  const idSet = new Set(teamIds);
  const map = new Map();
  teamIds.forEach((id) => {
    map.set(id, {
      teamId: id,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      forfeited: 0,
      tablePoints: 0,
      setsWon: 0,
      setsLost: 0,
      setDiff: 0,
      ptsWon: 0,
      ptsLost: 0,
      ptsDiff: 0,
    });
  });

  ties.forEach((tie) => {
    if (!idSet.has(tie.teamAId) || !idSet.has(tie.teamBId)) return;
    const sum = summarizeTie(tie);
    if (!sum.completed) return;

    const a = map.get(tie.teamAId);
    const b = map.get(tie.teamBId);

    a.played += 1;
    b.played += 1;

    a.tablePoints += sum.matchPointsA;
    b.tablePoints += sum.matchPointsB;

    if (sum.winner === 'A') {
      a.won += 1;
      if (sum.forfeitBy === 'B') b.forfeited += 1;
      else b.lost += 1;
    } else if (sum.winner === 'B') {
      b.won += 1;
      if (sum.forfeitBy === 'A') a.forfeited += 1;
      else a.lost += 1;
    } else {
      a.drawn += 1;
      b.drawn += 1;
    }

    a.setsWon += sum.winsA;
    a.setsLost += sum.winsB;
    a.setDiff = a.setsWon - a.setsLost;

    b.setsWon += sum.winsB;
    b.setsLost += sum.winsA;
    b.setDiff = b.setsWon - b.setsLost;

    a.ptsWon += sum.pointsA;
    a.ptsLost += sum.pointsB;
    a.ptsDiff = a.ptsWon - a.ptsLost;

    b.ptsWon += sum.pointsB;
    b.ptsLost += sum.pointsA;
    b.ptsDiff = b.ptsWon - b.ptsLost;
  });

  return map;
}

function groupByKey(items, keyFn) {
  const sorted = [...items].sort((a, b) => keyFn(b) - keyFn(a));
  const buckets = [];
  for (const item of sorted) {
    const val = keyFn(item);
    if (!buckets.length || buckets[buckets.length - 1].val !== val) {
      buckets.push({ val, items: [item] });
    } else {
      buckets[buckets.length - 1].items.push(item);
    }
  }
  return buckets;
}

/**
 * Resolve head-to-head between exactly 2 teams.
 */
function resolveTwoTeamHeadToHead(teamIds, allGroupTies, drawOrderMap, notesMap, reasonPrefix = '') {
  const [id1, id2] = teamIds;
  const h2hStats = aggregateStats([id1, id2], allGroupTies);
  const s1 = h2hStats.get(id1);
  const s2 = h2hStats.get(id2);

  // 1. Direct match result (tablePoints in H2H)
  if (s1.tablePoints !== s2.tablePoints) {
    const ordered = s1.tablePoints > s2.tablePoints ? [id1, id2] : [id2, id1];
    notesMap.set(ordered[0], `${reasonPrefix}Thắng đối đầu trực tiếp`);
    notesMap.set(ordered[1], `${reasonPrefix}Thua đối đầu trực tiếp`);
    return ordered;
  }

  // 2. If H2H was a 2-2 draw (or not played yet), compare H2H point diff, then overall setDiff, overall ptsDiff, then draw
  if (s1.ptsDiff !== s2.ptsDiff) {
    const ordered = s1.ptsDiff > s2.ptsDiff ? [id1, id2] : [id2, id1];
    notesMap.set(ordered[0], `${reasonPrefix}Hơn hiệu số điểm đối đầu (${s1.ptsDiff > s2.ptsDiff ? s1.ptsDiff : s2.ptsDiff})`);
    return ordered;
  }

  // Fallback to draw order
  const d1 = drawOrderMap[id1] ?? 999;
  const d2 = drawOrderMap[id2] ?? 999;
  if (d1 !== d2) {
    const ordered = d1 < d2 ? [id1, id2] : [id2, id1];
    notesMap.set(ordered[0], `${reasonPrefix}Xếp trên theo bốc thăm`);
    return ordered;
  }

  notesMap.set(id1, `${reasonPrefix}Bằng mọi chỉ số — Cần bốc thăm`);
  notesMap.set(id2, `${reasonPrefix}Bằng mọi chỉ số — Cần bốc thăm`);
  return [id1, id2];
}

/**
 * Resolve >= 3 tied teams strictly per Regulation V.2:
 * Mini-league among tied teams only -> (1) Set Diff -> (2) Point Diff -> (3) Draw.
 * At ANY step, if a sub-bucket drops to exactly 2 teams, immediately apply Head-to-Head!
 */
function resolveMultiWayTie(teamIds, allGroupTies, drawOrderMap, notesMap) {
  if (teamIds.length <= 1) return teamIds;
  if (teamIds.length === 2) {
    return resolveTwoTeamHeadToHead(teamIds, allGroupTies, drawOrderMap, notesMap, '');
  }

  // Mini-league stats using ONLY direct matches among the tied teams
  const miniStats = aggregateStats(teamIds, allGroupTies);

  // Criterion 1: Mini-league Set Diff (Hiệu số hiệp thắng - thua trong nhóm bằng điểm)
  const setBuckets = groupByKey(teamIds, (id) => miniStats.get(id).setDiff);
  const result = [];

  for (const sBucket of setBuckets) {
    if (sBucket.items.length === 1) {
      const id = sBucket.items[0];
      notesMap.set(id, `HS hiệp nhóm bằng điểm: ${sBucket.val >= 0 ? '+' : ''}${sBucket.val}`);
      result.push(id);
    } else if (sBucket.items.length === 2) {
      // SPECIAL RULE: Reduced to 2 teams -> skip remaining criteria & check H2H immediately!
      const resolved2 = resolveTwoTeamHeadToHead(
        sBucket.items,
        allGroupTies,
        drawOrderMap,
        notesMap,
        'Tách còn 2 đội → '
      );
      result.push(...resolved2);
    } else {
      // Still >= 3 teams tied on set diff -> Criterion 2: Mini-league Point Diff
      const ptsBuckets = groupByKey(sBucket.items, (id) => miniStats.get(id).ptsDiff);
      for (const pBucket of ptsBuckets) {
        if (pBucket.items.length === 1) {
          const id = pBucket.items[0];
          notesMap.set(id, `HS điểm nhóm bằng điểm: ${pBucket.val >= 0 ? '+' : ''}${pBucket.val}`);
          result.push(id);
        } else if (pBucket.items.length === 2) {
          // SPECIAL RULE: Reduced to 2 teams -> check H2H immediately!
          const resolved2 = resolveTwoTeamHeadToHead(
            pBucket.items,
            allGroupTies,
            drawOrderMap,
            notesMap,
            'Tách còn 2 đội → '
          );
          result.push(...resolved2);
        } else {
          // Criterion 3: Draw (Bốc thăm)
          const byDraw = [...pBucket.items].sort(
            (a, b) => (drawOrderMap[a] ?? 999) - (drawOrderMap[b] ?? 999)
          );
          byDraw.forEach((id) => {
            notesMap.set(
              id,
              drawOrderMap[id] != null ? `Bốc thăm (#${drawOrderMap[id]})` : 'Bằng mọi chỉ số — Cần bốc thăm'
            );
          });
          result.push(...byDraw);
        }
      }
    }
  }

  return result;
}

/**
 * Compute full ranked standings table for a specific group (e.g. 'A' or 'B').
 */
export function computeGroupStandings(groupTeams, allTies, drawOrderMap = {}, categoryId = null) {
  const teamIds = groupTeams.map((t) => t.id);
  const groupTies = allTies.filter(
    (tie) =>
      tie.stage === 'group' &&
      teamIds.includes(tie.teamAId) &&
      teamIds.includes(tie.teamBId) &&
      (!categoryId || !tie.categoryId || tie.categoryId === categoryId)
  );

  const overallMap = aggregateStats(teamIds, groupTies);
  const notesMap = new Map();

  // Primary sort: Total Table Points
  const pointBuckets = groupByKey(teamIds, (id) => overallMap.get(id).tablePoints);
  const rankedIds = [];

  for (const bucket of pointBuckets) {
    if (bucket.items.length === 1) {
      rankedIds.push(bucket.items[0]);
    } else if (bucket.items.length === 2) {
      // Only apply tie-breaker if they've actually played any matches
      const anyPlayed = bucket.items.some((id) => overallMap.get(id).played > 0);
      if (anyPlayed) {
        rankedIds.push(...resolveTwoTeamHeadToHead(bucket.items, groupTies, drawOrderMap, notesMap));
      } else {
        rankedIds.push(...bucket.items);
      }
    } else {
      const anyPlayed = bucket.items.some((id) => overallMap.get(id).played > 0);
      if (anyPlayed) {
        rankedIds.push(...resolveMultiWayTie(bucket.items, groupTies, drawOrderMap, notesMap));
      } else {
        rankedIds.push(...bucket.items);
      }
    }
  }

  const teamLookup = new Map(groupTeams.map((t) => [t.id, t]));
  return rankedIds.map((id, idx) => ({
    rank: idx + 1,
    team: teamLookup.get(id),
    ...overallMap.get(id),
    tieBreakNote: notesMap.get(id) || '',
  }));
}
