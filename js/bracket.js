/**
 * Visual Tournament Bracket Tree (Sơ đồ cây Loại trực tiếp) — Bính Dần Pickleball
 * Automatically links Group Standings Top 2 -> Bán kết -> Chung kết + Tranh Hạng 3 -> Nhà Vô Địch
 * Mobile-friendly smooth horizontal scroll + glowing SVG bracket connectors.
 */

import { summarizeTie, computeGroupStandings } from './standings.js';
import { Icons } from './icons.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function findKnockoutTie(koTies, patterns) {
  return koTies.find((t) => {
    const lbl = (t.roundLabel || '').toLowerCase();
    return patterns.some((p) => lbl.includes(p));
  });
}

function buildBracketNodeData({ label, tie, fallbackA, fallbackB, teamsMap }) {
  if (!tie) {
    return {
      label,
      isPlaceholder: true,
      tieId: null,
      status: 'pending',
      teamA: fallbackA || { shortName: 'Chờ xác định', color: '#64748b' },
      teamB: fallbackB || { shortName: 'Chờ xác định', color: '#64748b' },
      scoreA: '—',
      scoreB: '—',
      winner: null,
      isLive: false,
      needsDecider: false,
      courtName: '',
    };
  }

  const sum = summarizeTie(tie);
  const teamA = teamsMap.get(tie.teamAId) || { shortName: 'Đội A', color: '#F97316' };
  const teamB = teamsMap.get(tie.teamBId) || { shortName: 'Đội B', color: '#38BDF8' };
  const isLive = tie.matches.some((m) => m.status === 'live');

  return {
    label: tie.roundLabel || label,
    isPlaceholder: false,
    tieId: tie.id,
    status: sum.completed ? 'finished' : isLive ? 'live' : 'ready',
    teamA,
    teamB,
    scoreA: sum.winsA,
    scoreB: sum.winsB,
    winner: sum.winner, // 'A' | 'B' | null
    winnerTeam: sum.winner === 'A' ? teamA : sum.winner === 'B' ? teamB : null,
    loserTeam: sum.winner === 'A' ? teamB : sum.winner === 'B' ? teamA : null,
    isLive,
    needsDecider: sum.needsDecider,
    courtName: tie.courtName || '',
  };
}

function renderMatchNode(node, isFinal = false) {
  const winA = node.winner === 'A';
  const winB = node.winner === 'B';
  const statusPill = node.isLive
    ? `<span class="bk-status bk-live"><i class="live-dot"></i>LIVE</span>`
    : node.status === 'finished'
    ? `<span class="bk-status bk-done">Xong</span>`
    : node.isPlaceholder
    ? `<span class="bk-status bk-tbd">Dự kiến</span>`
    : `<span class="bk-status bk-ready">Chờ đấu</span>`;

  const clickable = node.tieId ? `data-bracket-tie="${node.tieId}"` : '';

  return `
    <div class="bk-node ${isFinal ? 'bk-final-node' : ''} ${node.isLive ? 'is-live' : ''} ${node.isPlaceholder ? 'is-tbd' : ''} ${node.tieId ? 'is-clickable' : ''}" ${clickable}>
      <div class="bk-node-head">
        <span class="bk-node-title">${esc(node.label)}</span>
        ${statusPill}
      </div>
      <div class="bk-team-row ${winA ? 'is-winner' : node.winner ? 'is-loser' : ''}">
        <span class="bk-dot" style="background:${node.teamA.color || '#94a3b8'}"></span>
        <span class="bk-team-name">${esc(node.teamA.shortName)}</span>
        <span class="bk-team-score">${node.scoreA}</span>
      </div>
      <div class="bk-team-row ${winB ? 'is-winner' : node.winner ? 'is-loser' : ''}">
        <span class="bk-dot" style="background:${node.teamB.color || '#94a3b8'}"></span>
        <span class="bk-team-name">${esc(node.teamB.shortName)}</span>
        <span class="bk-team-score">${node.scoreB}</span>
      </div>
      ${node.needsDecider && !node.winner ? `<div class="bk-decider-tag">🔥 Hòa 2-2 • Đơn QĐ 21đ</div>` : ''}
      ${node.courtName ? `<div class="bk-node-foot">${esc(node.courtName)} • Nhấn để xem</div>` : ''}
    </div>
  `;
}

export function renderBracketView({ store, isAdmin = false }) {
  const teamsMap = new Map(store.teams.map((t) => [t.id, t]));
  const uniqueGroups = [...new Set(store.teams.map((t) => t.group))].sort();
  const koTies = store.ties.filter((t) => t.stage === 'knockout');

  // Projected seeds from Group Standings
  const gA = uniqueGroups[0]
    ? computeGroupStandings(store.teams.filter((t) => t.group === uniqueGroups[0]), store.ties, store.drawOrder || {})
    : [];
  const gB = uniqueGroups[1]
    ? computeGroupStandings(store.teams.filter((t) => t.group === uniqueGroups[1]), store.ties, store.drawOrder || {})
    : [];

  const seed = (arr, idx, fallbackLabel) =>
    arr[idx]?.team
      ? { shortName: `${arr[idx].team.shortName} (${idx === 0 ? 'Nhất' : 'Nhì'} ${arr[idx].team.group})`, color: arr[idx].team.color }
      : { shortName: fallbackLabel, color: '#64748b' };

  // Locate SF1, SF2, Final, 3rd Place ties
  let sf1Tie = findKnockoutTie(koTies, ['bán kết 1', 'bk 1', 'bk1', 'semi 1']);
  let sf2Tie = findKnockoutTie(koTies, ['bán kết 2', 'bk 2', 'bk2', 'semi 2']);
  const finalTie = findKnockoutTie(koTies, ['chung kết', 'final']);
  const thirdTie = findKnockoutTie(koTies, ['hạng 3', 'hạng ba', '3rd']);

  // Fallback assignment if knockout ties exist without standard labels
  const usedIds = new Set([sf1Tie?.id, sf2Tie?.id, finalTie?.id, thirdTie?.id].filter(Boolean));
  const remainingKo = koTies.filter((t) => !usedIds.has(t.id));
  if (!sf1Tie && remainingKo.length) sf1Tie = remainingKo.shift();
  if (!sf2Tie && remainingKo.length) sf2Tie = remainingKo.shift();

  const sf1 = buildBracketNodeData({
    label: 'Bán kết 1',
    tie: sf1Tie,
    fallbackA: seed(gA, 0, 'Nhất Bảng A'),
    fallbackB: seed(gB, 1, 'Nhì Bảng B'),
    teamsMap,
  });

  const sf2 = buildBracketNodeData({
    label: 'Bán kết 2',
    tie: sf2Tie,
    fallbackA: seed(gB, 0, 'Nhất Bảng B'),
    fallbackB: seed(gA, 1, 'Nhì Bảng A'),
    teamsMap,
  });

  const finalNode = buildBracketNodeData({
    label: '🏆 CHUNG KẾT',
    tie: finalTie,
    fallbackA: sf1.winnerTeam || { shortName: 'Thắng Bán kết 1', color: '#f59e0b' },
    fallbackB: sf2.winnerTeam || { shortName: 'Thắng Bán kết 2', color: '#f59e0b' },
    teamsMap,
  });

  const thirdNode = buildBracketNodeData({
    label: '🥉 Tranh Hạng 3',
    tie: thirdTie,
    fallbackA: sf1.loserTeam || { shortName: 'Thua Bán kết 1', color: '#94a3b8' },
    fallbackB: sf2.loserTeam || { shortName: 'Thua Bán kết 2', color: '#94a3b8' },
    teamsMap,
  });

  const champion = finalNode.winnerTeam;
  const canGenerateFinal = isAdmin && sf1.winnerTeam && sf2.winnerTeam && !finalTie;

  return `
    <div class="bracket-wrapper card">
      <div class="section-header" style="margin-bottom:6px;">
        <div style="display:flex; align-items:center; gap:6px; font-weight:900; font-size:14px; color:var(--accent-tiger);">
          ${Icons.bracket(18)}
          <span>Sơ Đồ Cây — Vòng Loại Trực Tiếp</span>
        </div>
        <span class="badge badge-amber">15đ (14-14 max 18) • 2-2 Đơn QĐ 21đ</span>
      </div>

      <div class="bracket-scroll-hint">← Vuốt ngang để xem toàn bộ nhánh đấu →</div>

      <div class="bracket-scroll-area">
        <div class="bracket-grid">
          <!-- Column 1: Semi-Finals -->
          <div class="bk-col bk-col-sf">
            <div class="bk-col-header">BÁN KẾT</div>
            <div class="bk-col-body sf-body">
              ${renderMatchNode(sf1)}
              ${renderMatchNode(sf2)}
            </div>
          </div>

          <!-- Connector SVG: SF -> Final -->
          <div class="bk-connector-col">
            <svg class="bk-lines-svg" viewBox="0 0 46 280" preserveAspectRatio="none">
              <!-- Top branch from SF1 -->
              <path d="M 0 68 H 23 V 140 H 46" fill="none" stroke="${sf1.winner ? '#F97316' : 'rgba(148,163,184,0.45)'}" stroke-width="${sf1.winner ? '2.8' : '2'}" stroke-linecap="round" stroke-linejoin="round" />
              <!-- Bottom branch from SF2 -->
              <path d="M 0 212 H 23 V 140 H 46" fill="none" stroke="${sf2.winner ? '#F97316' : 'rgba(148,163,184,0.45)'}" stroke-width="${sf2.winner ? '2.8' : '2'}" stroke-linecap="round" stroke-linejoin="round" />
              <circle cx="23" cy="140" r="3.5" fill="${sf1.winner || sf2.winner ? '#FBBF24' : '#64748b'}" />
            </svg>
          </div>

          <!-- Column 2: Final & 3rd Place -->
          <div class="bk-col bk-col-final">
            <div class="bk-col-header" style="color:var(--accent-gold);">CHUNG KẾT</div>
            <div class="bk-col-body final-body">
              ${renderMatchNode(finalNode, true)}
              <div style="margin-top:16px;">
                ${renderMatchNode(thirdNode)}
              </div>
            </div>
          </div>

          <!-- Connector SVG: Final -> Champion -->
          <div class="bk-connector-col bk-conn-champ">
            <svg class="bk-lines-svg" viewBox="0 0 36 280" preserveAspectRatio="none">
              <path d="M 0 112 H 36" fill="none" stroke="${champion ? '#FBBF24' : 'rgba(148,163,184,0.45)'}" stroke-width="${champion ? '3' : '2'}" stroke-dasharray="${champion ? '' : '4 4'}" />
            </svg>
          </div>

          <!-- Column 3: Champion Crest -->
          <div class="bk-col bk-col-champ">
            <div class="bk-col-header" style="color:var(--accent-gold);">VÔ ĐỊCH</div>
            <div class="bk-champion-card ${champion ? 'has-champ' : ''}">
              <img src="./assets/logo.jpg" alt="Cúp Bính Dần" class="bk-champ-logo" />
              <div class="bk-champ-crown">${Icons.trophy(22)}</div>
              <div class="bk-champ-label">NHÀ VÔ ĐỊCH BÍNH DẦN</div>
              <div class="bk-champ-name" style="color:${champion?.color || 'var(--text-secondary)'}">
                ${champion ? esc(champion.name) : 'Đang chờ Chung kết'}
              </div>
            </div>
          </div>
        </div>
      </div>

      ${isAdmin ? `
        <div style="display:flex; gap:7px; flex-wrap:wrap; margin-top:10px;">
          ${!sf1Tie && !sf2Tie ? `<button class="btn btn-primary btn-sm" id="btnBracketGenSemis">⚡ Tạo Bán kết từ Top 2 BXH</button>` : ''}
          ${canGenerateFinal ? `<button class="btn btn-emerald btn-sm" id="btnBracketGenFinal">🏆 Tạo Chung kết & Hạng 3</button>` : ''}
        </div>
      ` : ''}
    </div>
  `;
}
