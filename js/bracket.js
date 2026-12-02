/**
 * Group Stage -> Serie A (1st & 2nd) & Serie B (3rd & 4th) Bracket Engine & Renderer
 * - Strict rule: Teams ONLY transfer from a Group when 100% of that Group's matches are finished.
 * - Auto-creates Knockout ties (Serie A & Serie B Semi-Finals -> Finals & 3rd Place) as soon as both teams qualify.
 * - Detects free courts so Referee/Admin can launch any ready bracket match immediately!
 */

import { summarizeTie, computeGroupStandings } from './standings.js';
import { createTie } from './store.js';
import { Icons } from './icons.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function matchesCategory(item, categoryId) {
  if (!categoryId) return true;
  if (!item.categoryId) return true;
  return item.categoryId === categoryId;
}

/**
 * Evaluate each group's completion status and finalized rankings (scoped per categoryId).
 */
export function getGroupProgressionInfo(store, categoryId = null) {
  const catTeams = (store.teams || []).filter((t) => matchesCategory(t, categoryId));
  const uniqueGroups = [...new Set(catTeams.map((t) => t.group))].sort();
  const info = {};

  uniqueGroups.forEach((g) => {
    const gTeams = catTeams.filter((t) => t.group === g);
    const idSet = new Set(gTeams.map((t) => t.id));
    const groupTies = (store.ties || []).filter(
      (t) =>
        t.stage === 'group' &&
        matchesCategory(t, categoryId) &&
        idSet.has(t.teamAId) &&
        idSet.has(t.teamBId)
    );
    const doneTies = groupTies.filter((t) => summarizeTie(t).completed).length;
    const totalTies = groupTies.length;
    const isCompleted = totalTies > 0 && doneTies === totalTies;
    const standings = computeGroupStandings(gTeams, store.ties, store.drawOrder || {}, categoryId);

    info[g] = {
      group: g,
      teamCount: gTeams.length,
      doneTies,
      totalTies,
      isCompleted,
      standings,
      // Only expose official qualified teams when ALL matches of this group have finished!
      qualified: isCompleted ? standings.map((r) => r.team) : [],
    };
  });

  return { groups: uniqueGroups, byGroup: info };
}

/**
 * Detect busy vs available (free) courts across all active ties.
 */
export function getCourtAvailability(store) {
  const configured = Array.isArray(store.courts) && store.courts.length
    ? store.courts
    : ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'];

  const busySet = new Set();
  (store.ties || []).forEach((tie) => {
    const isLive = tie.matches?.some((m) => m.status === 'live');
    if (isLive && tie.courtName) {
      // Normalize base court name e.g. "Sân 1 (Trung tâm)" -> match "Sân 1"
      configured.forEach((c) => {
        if (tie.courtName.toLowerCase().startsWith(c.toLowerCase())) {
          busySet.add(c);
        }
      });
      busySet.add(tie.courtName);
    }
  });

  const freeCourts = configured.filter((c) => !busySet.has(c));
  const busyCourts = configured.filter((c) => busySet.has(c));
  return { allCourts: configured, freeCourts, busyCourts };
}

function findBracketTie(store, bracketKey, categoryId = null) {
  return (
    (store.ties || []).find(
      (t) => t.bracketKey === bracketKey && matchesCategory(t, categoryId)
    ) || null
  );
}

/**
 * Automatically advance finished Group Stage teams -> Serie A (1st/2nd) & Serie B (3rd/4th)
 * AND finished Semi-Final winners/losers -> Finals & 3rd Place.
 * Works independently for EVERY Pickleball Category in the tournament!
 */
export function syncBracketProgression(store, categoryId = null) {
  const categories =
    Array.isArray(store.categories) && store.categories.length
      ? (categoryId ? store.categories.filter((c) => c.id === categoryId) : store.categories)
      : [{ id: null, type: 'TEAM', name: 'Đồng đội' }];

  const allCreated = [];
  const { freeCourts, allCourts } = getCourtAvailability(store);
  let courtCursor = 0;

  const pickCourt = () => {
    const pool = freeCourts.length ? freeCourts : allCourts;
    const chosen = pool[courtCursor % pool.length] || 'Sân 1';
    courtCursor += 1;
    return chosen;
  };

  for (const cat of categories) {
    const cId = cat.id || null;
    const { groups, byGroup } = getGroupProgressionInfo(store, cId);
    if (groups.length < 2) continue;

    const g1 = byGroup[groups[0]];
    const g2 = byGroup[groups[1]];

    const ensureTie = ({ bracketKey, series, roundLabel, teamA, teamB }) => {
      if (!teamA || !teamB || teamA.id === teamB.id) return null;
      const existing = findBracketTie(store, bracketKey, cId);
      if (existing) return existing;

      const idPrefix = cId ? `${cId}_` : '';
      const newTie = createTie({
        id: `tie_${idPrefix}${bracketKey.toLowerCase()}`,
        stage: 'knockout',
        series,
        bracketKey,
        categoryId: cId,
        category: cat,
        roundLabel,
        group: `S${series}`,
        courtName: pickCourt(),
        teamAId: teamA.id,
        teamBId: teamB.id,
        teamA,
        teamB,
      });
      store.ties.unshift(newTie);
      allCreated.push(newTie);
      return newTie;
    };

    if (g1?.isCompleted && g2?.isCompleted) {
      const a1 = g1.qualified[0];
      const a2 = g1.qualified[1];
      const b1 = g2.qualified[0];
      const b2 = g2.qualified[1];

      ensureTie({ bracketKey: 'SA_SF1', series: 'A', roundLabel: 'Serie A • Bán kết 1', teamA: a1, teamB: b2 });
      ensureTie({ bracketKey: 'SA_SF2', series: 'A', roundLabel: 'Serie A • Bán kết 2', teamA: b1, teamB: a2 });

      const a3 = g1.qualified[2];
      const a4 = g1.qualified[3];
      const b3 = g2.qualified[2];
      const b4 = g2.qualified[3];

      if (a3 && a4 && b3 && b4) {
        ensureTie({ bracketKey: 'SB_SF1', series: 'B', roundLabel: 'Serie B • Bán kết 1', teamA: a3, teamB: b4 });
        ensureTie({ bracketKey: 'SB_SF2', series: 'B', roundLabel: 'Serie B • Bán kết 2', teamA: b3, teamB: a4 });
      } else if (a3 && b3) {
        ensureTie({ bracketKey: 'SB_F', series: 'B', roundLabel: 'Serie B • Chung kết', teamA: a3, teamB: b3 });
      }
    }

    const teamsMap = new Map(store.teams.map((t) => [t.id, t]));
    ['A', 'B'].forEach((ser) => {
      const sf1 = findBracketTie(store, `S${ser}_SF1`, cId);
      const sf2 = findBracketTie(store, `S${ser}_SF2`, cId);
      if (!sf1 || !sf2) return;
      const s1 = summarizeTie(sf1);
      const s2 = summarizeTie(sf2);
      if (s1.completed && s1.winner && s2.completed && s2.winner) {
        const w1 = teamsMap.get(s1.winner === 'A' ? sf1.teamAId : sf1.teamBId);
        const l1 = teamsMap.get(s1.winner === 'A' ? sf1.teamBId : sf1.teamAId);
        const w2 = teamsMap.get(s2.winner === 'A' ? sf2.teamAId : sf2.teamBId);
        const l2 = teamsMap.get(s2.winner === 'A' ? sf2.teamBId : sf2.teamAId);

        ensureTie({ bracketKey: `S${ser}_F`, series: ser, roundLabel: `Serie ${ser} • Chung kết`, teamA: w1, teamB: w2 });
        ensureTie({ bracketKey: `S${ser}_3RD`, series: ser, roundLabel: `Serie ${ser} • Hạng 3`, teamA: l1, teamB: l2 });
      }
    });
  }

  return { createdTies: allCreated };
}

function buildSeedInfo(groupObj, rankIdx, rankLabel) {
  if (!groupObj) {
    return { shortName: rankLabel, color: '#64748b', qualified: false, waitText: 'Chưa có bảng' };
  }
  if (!groupObj.isCompleted) {
    return {
      shortName: `${rankLabel} (chờ ${groupObj.doneTies}/${groupObj.totalTies})`,
      color: '#64748b',
      qualified: false,
      waitText: `Chờ xong Bảng ${groupObj.group}`,
    };
  }
  const team = groupObj.qualified[rankIdx];
  if (!team) {
    return { shortName: `${rankLabel} (Trống)`, color: '#64748b', qualified: false };
  }
  return {
    shortName: team.shortName,
    fullName: team.name,
    color: team.color,
    team,
    qualified: true,
    rankTag: rankLabel,
  };
}

function buildNodeData({ label, tie, seedA, seedB, teamsMap }) {
  if (!tie) {
    return {
      label,
      tieId: null,
      isPlaceholder: true,
      status: 'waiting',
      teamA: seedA,
      teamB: seedB,
      scoreA: '—',
      scoreB: '—',
      winner: null,
      winnerTeam: null,
      loserTeam: null,
      isLive: false,
      needsDecider: false,
      courtName: '',
    };
  }

  const sum = summarizeTie(tie);
  const teamA = teamsMap.get(tie.teamAId) || seedA;
  const teamB = teamsMap.get(tie.teamBId) || seedB;
  const isLive = tie.matches.some((m) => m.status === 'live');

  return {
    label: tie.roundLabel || label,
    tieId: tie.id,
    isPlaceholder: false,
    status: sum.completed ? 'finished' : isLive ? 'live' : 'ready',
    teamA,
    teamB,
    scoreA: sum.winsA,
    scoreB: sum.winsB,
    winner: sum.winner,
    winnerTeam: sum.winner === 'A' ? teamA : sum.winner === 'B' ? teamB : null,
    loserTeam: sum.winner === 'A' ? teamB : sum.winner === 'B' ? teamA : null,
    isLive,
    needsDecider: sum.needsDecider,
    courtName: tie.courtName || '',
  };
}

function renderMatchNode(node, { isFinal = false, canStartMatch = false, hasFreeCourt = false }) {
  const winA = node.winner === 'A';
  const winB = node.winner === 'B';

  const statusPill = node.isLive
    ? `<span class="bk-status bk-live"><i class="live-dot"></i>LIVE</span>`
    : node.status === 'finished'
    ? `<span class="bk-status bk-done">Xong</span>`
    : node.status === 'ready'
    ? `<span class="bk-status bk-ready">Đủ đội</span>`
    : `<span class="bk-status bk-tbd">Chờ</span>`;

  const clickable = node.tieId ? `data-bracket-tie="${node.tieId}"` : '';

  return `
    <div class="bk-node ${isFinal ? 'bk-final-node' : ''} ${node.isLive ? 'is-live' : ''} ${node.isPlaceholder ? 'is-tbd' : ''} ${node.tieId ? 'is-clickable' : ''}" ${clickable}>
      <div class="bk-node-head">
        <span class="bk-node-title">${esc(node.label)}</span>
        ${statusPill}
      </div>
      <div class="bk-team-row ${winA ? 'is-winner' : node.winner ? 'is-loser' : ''}">
        <span class="bk-dot" style="background:${node.teamA?.color || '#64748b'}"></span>
        <span class="bk-team-name">${esc(node.teamA?.shortName || 'Chờ')}</span>
        <span class="bk-team-score">${node.scoreA}</span>
      </div>
      <div class="bk-team-row ${winB ? 'is-winner' : node.winner ? 'is-loser' : ''}">
        <span class="bk-dot" style="background:${node.teamB?.color || '#64748b'}"></span>
        <span class="bk-team-name">${esc(node.teamB?.shortName || 'Chờ')}</span>
        <span class="bk-team-score">${node.scoreB}</span>
      </div>
      ${node.needsDecider && !node.winner ? `<div class="bk-decider-tag">Hòa 2-2 • Đơn QĐ 21đ</div>` : ''}
      ${node.status === 'ready' && canStartMatch && hasFreeCourt ? `
        <button class="bk-start-btn" data-start-bracket-tie="${node.tieId}">
          ${Icons.whistle(12)} Vào sân đấu ngay (${esc(node.courtName)})
        </button>
      ` : node.courtName ? `<div class="bk-node-foot">${esc(node.courtName)} • Nhấn để xem</div>` : ''}
    </div>
  `;
}

function renderSeriesTree({
  seriesCode,
  title,
  subtitle,
  badgeClass,
  sf1Node,
  sf2Node,
  finalNode,
  thirdNode,
  canStartMatch,
  hasFreeCourt,
  logoUrl = './assets/logo.jpg',
}) {
  const champion = finalNode.winnerTeam;
  return `
    <section class="bracket-wrapper card series-card series-${seriesCode.toLowerCase()}">
      <div class="section-header" style="margin-bottom:4px;">
        <div style="display:flex; align-items:center; gap:6px; font-weight:900; font-size:13.5px;">
          <span class="badge ${badgeClass}">${esc(title)}</span>
        </div>
        <span style="font-size:11px; font-weight:700; color:var(--text-secondary);">${esc(subtitle)}</span>
      </div>

      <div class="bracket-scroll-area">
        <div class="bracket-grid">
          <!-- Column 1: Semi-Finals (Fed from finished Group Stage) -->
          <div class="bk-col bk-col-sf">
            <div class="bk-col-header">BÁN KẾT ${seriesCode}</div>
            <div class="bk-col-body sf-body">
              ${renderMatchNode(sf1Node, { canStartMatch, hasFreeCourt })}
              ${renderMatchNode(sf2Node, { canStartMatch, hasFreeCourt })}
            </div>
          </div>

          <!-- Connector SVG -->
          <div class="bk-connector-col">
            <svg class="bk-lines-svg" viewBox="0 0 46 280" preserveAspectRatio="none">
              <path d="M 0 68 H 23 V 140 H 46" fill="none" stroke="${sf1Node.winner ? '#F97316' : 'rgba(148,163,184,0.42)'}" stroke-width="${sf1Node.winner ? '2.8' : '2'}" stroke-linecap="round" stroke-linejoin="round" />
              <path d="M 0 212 H 23 V 140 H 46" fill="none" stroke="${sf2Node.winner ? '#F97316' : 'rgba(148,163,184,0.42)'}" stroke-width="${sf2Node.winner ? '2.8' : '2'}" stroke-linecap="round" stroke-linejoin="round" />
              <circle cx="23" cy="140" r="3.5" fill="${sf1Node.winner || sf2Node.winner ? '#FBBF24' : '#64748b'}" />
            </svg>
          </div>

          <!-- Column 2: Final & 3rd Place -->
          <div class="bk-col bk-col-final">
            <div class="bk-col-header" style="color:${seriesCode === 'A' ? 'var(--accent-gold)' : 'var(--accent-cyan)'};">CHUNG KẾT ${seriesCode}</div>
            <div class="bk-col-body final-body">
              ${renderMatchNode(finalNode, { isFinal: true, canStartMatch, hasFreeCourt })}
              <div style="margin-top:14px;">
                ${renderMatchNode(thirdNode, { canStartMatch, hasFreeCourt })}
              </div>
            </div>
          </div>

          <!-- Connector SVG -->
          <div class="bk-connector-col bk-conn-champ">
            <svg class="bk-lines-svg" viewBox="0 0 36 280" preserveAspectRatio="none">
              <path d="M 0 112 H 36" fill="none" stroke="${champion ? '#FBBF24' : 'rgba(148,163,184,0.42)'}" stroke-width="${champion ? '3' : '2'}" stroke-dasharray="${champion ? '' : '4 4'}" />
            </svg>
          </div>

          <!-- Column 3: Champion Crest -->
          <div class="bk-col bk-col-champ">
            <div class="bk-col-header" style="color:${seriesCode === 'A' ? 'var(--accent-gold)' : 'var(--accent-cyan)'};">VÔ ĐỊCH ${seriesCode}</div>
            <div class="bk-champion-card ${champion ? 'has-champ' : ''}">
              <img src="${esc(logoUrl)}" alt="Cúp Vô Địch" class="bk-champ-logo" />
              <div class="bk-champ-crown">${Icons.trophy(20)}</div>
              <div class="bk-champ-label">VÔ ĐỊCH SERIE ${seriesCode}</div>
              <div class="bk-champ-name" style="color:${champion?.color || 'var(--text-secondary)'}">
                ${champion ? esc(champion.name) : 'Đang chờ Chung kết'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

export function renderBracketView({ store, canStartMatch = false, seriesFilter = 'all', categoryId = null }) {
  const { groups, byGroup } = getGroupProgressionInfo(store, categoryId);
  const { freeCourts, busyCourts } = getCourtAvailability(store);
  const teamsMap = new Map(store.teams.map((t) => [t.id, t]));

  const gA = byGroup[groups[0]];
  const gB = byGroup[groups[1]];
  const hasFreeCourt = freeCourts.length > 0;

  // Group stage progression chips
  const groupStatusCards = groups.map((g) => {
    const info = byGroup[g];
    const done = info.isCompleted;
    return `
      <div class="group-progress-pill ${done ? 'is-done' : ''}">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
          <b>Bảng ${esc(g)}</b>
          <span class="badge ${done ? 'badge-emerald' : 'badge-amber'}">${done ? 'Đã chuyển nhánh' : `${info.doneTies}/${info.totalTies} trận`}</span>
        </div>
        ${done ? `
          <div style="font-size:10.5px; color:var(--text-secondary); margin-top:4px;">
            <div><b style="color:var(--accent-gold);">Serie A:</b> 1. ${esc(info.qualified[0]?.shortName || '—')} • 2. ${esc(info.qualified[1]?.shortName || '—')}</div>
            <div><b style="color:var(--accent-cyan);">Serie B:</b> 3. ${esc(info.qualified[2]?.shortName || '—')} • 4. ${esc(info.qualified[3]?.shortName || '—')}</div>
          </div>
        ` : `
          <div style="font-size:10.5px; color:var(--text-muted); margin-top:4px;">
            Chỉ chuyển đội sang Serie A & B sau khi hoàn tất toàn bộ trận Bảng ${esc(g)}.
          </div>
        `}
      </div>
    `;
  }).join('');

  // SERIE A Nodes (1st & 2nd)
  const saSf1 = buildNodeData({
    label: 'Serie A • Bán kết 1',
    tie: findBracketTie(store, 'SA_SF1', categoryId),
    seedA: buildSeedInfo(gA, 0, 'Nhất Bảng A'),
    seedB: buildSeedInfo(gB, 1, 'Nhì Bảng B'),
    teamsMap,
  });
  const saSf2 = buildNodeData({
    label: 'Serie A • Bán kết 2',
    tie: findBracketTie(store, 'SA_SF2', categoryId),
    seedA: buildSeedInfo(gB, 0, 'Nhất Bảng B'),
    seedB: buildSeedInfo(gA, 1, 'Nhì Bảng A'),
    teamsMap,
  });
  const saFinal = buildNodeData({
    label: 'Serie A • CHUNG KẾT',
    tie: findBracketTie(store, 'SA_F', categoryId),
    seedA: saSf1.winnerTeam || { shortName: 'Thắng BK1 Serie A', color: '#f59e0b' },
    seedB: saSf2.winnerTeam || { shortName: 'Thắng BK2 Serie A', color: '#f59e0b' },
    teamsMap,
  });
  const saThird = buildNodeData({
    label: 'Serie A • Hạng 3',
    tie: findBracketTie(store, 'SA_3RD', categoryId),
    seedA: saSf1.loserTeam || { shortName: 'Thua BK1 Serie A', color: '#94a3b8' },
    seedB: saSf2.loserTeam || { shortName: 'Thua BK2 Serie A', color: '#94a3b8' },
    teamsMap,
  });

  // SERIE B Nodes (3rd & 4th)
  const sbSf1 = buildNodeData({
    label: 'Serie B • Bán kết 1',
    tie: findBracketTie(store, 'SB_SF1', categoryId),
    seedA: buildSeedInfo(gA, 2, 'Hạng 3 Bảng A'),
    seedB: buildSeedInfo(gB, 3, 'Hạng 4 Bảng B'),
    teamsMap,
  });
  const sbSf2 = buildNodeData({
    label: 'Serie B • Bán kết 2',
    tie: findBracketTie(store, 'SB_SF2', categoryId),
    seedA: buildSeedInfo(gB, 2, 'Hạng 3 Bảng B'),
    seedB: buildSeedInfo(gA, 3, 'Hạng 4 Bảng A'),
    teamsMap,
  });
  const sbFinal = buildNodeData({
    label: 'Serie B • CHUNG KẾT',
    tie: findBracketTie(store, 'SB_F', categoryId),
    seedA: sbSf1.winnerTeam || { shortName: 'Thắng BK1 Serie B', color: '#22d3ee' },
    seedB: sbSf2.winnerTeam || { shortName: 'Thắng BK2 Serie B', color: '#22d3ee' },
    teamsMap,
  });
  const sbThird = buildNodeData({
    label: 'Serie B • Hạng 3',
    tie: findBracketTie(store, 'SB_3RD', categoryId),
    seedA: sbSf1.loserTeam || { shortName: 'Thua BK1 Serie B', color: '#94a3b8' },
    seedB: sbSf2.loserTeam || { shortName: 'Thua BK2 Serie B', color: '#94a3b8' },
    teamsMap,
  });

  return `
    <!-- Group -> Serie A/B Progression Status & Free Courts -->
    <section class="card" style="padding:10px;">
      <div class="section-header" style="margin-bottom:6px;">
        <span style="font-size:12.5px; font-weight:900; display:flex; align-items:center; gap:5px;">
          ${Icons.bracket(16)} Chuyển nhánh tự động từ Vòng bảng
        </span>
      </div>
      <div class="group-progress-grid">${groupStatusCards}</div>
      <div class="court-availability-bar">
        <span style="font-size:11px; font-weight:800; color:var(--text-secondary);">Sân trống sẵn sàng:</span>
        ${freeCourts.length
          ? freeCourts.map((c) => `<span class="badge badge-emerald">${esc(c)}</span>`).join('')
          : `<span class="badge badge-danger">Tất cả sân đang thi đấu (${busyCourts.length})</span>`}
      </div>
    </section>

    <div class="filter-pills">
      <button class="pill-tab ${seriesFilter === 'all' ? 'active' : ''}" data-series-filter="all">Cả Serie A & B</button>
      <button class="pill-tab ${seriesFilter === 'A' ? 'active' : ''}" data-series-filter="A">🏆 Serie A (Nhất–Nhì)</button>
      <button class="pill-tab ${seriesFilter === 'B' ? 'active' : ''}" data-series-filter="B">🥈 Serie B (Ba–Tư)</button>
    </div>

    <div class="bracket-scroll-hint">← Vuốt ngang trên sơ đồ để xem toàn bộ nhánh đấu →</div>

    ${seriesFilter === 'all' || seriesFilter === 'A' ? renderSeriesTree({
      seriesCode: 'A',
      title: '🏆 SERIE A',
      subtitle: 'Nhất & Nhì các bảng',
      badgeClass: 'badge-amber',
      sf1Node: saSf1,
      sf2Node: saSf2,
      finalNode: saFinal,
      thirdNode: saThird,
      canStartMatch,
      hasFreeCourt,
      logoUrl: store.branding?.logoUrl || './assets/logo.jpg',
    }) : ''}

    ${seriesFilter === 'all' || seriesFilter === 'B' ? renderSeriesTree({
      seriesCode: 'B',
      title: '🥈 SERIE B',
      subtitle: 'Ba & Tư các bảng',
      badgeClass: 'badge-cyan',
      sf1Node: sbSf1,
      sf2Node: sbSf2,
      finalNode: sbFinal,
      thirdNode: sbThird,
      canStartMatch,
      hasFreeCourt,
      logoUrl: store.branding?.logoUrl || './assets/logo.jpg',
    }) : ''}
  `;
}
