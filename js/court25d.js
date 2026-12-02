/**
 * 2.5D Perspective Pickleball Court SVG Renderer
 * Renders a true-proportion 44ft x 20ft Pickleball court in 2.5D perspective
 * from the referee's sideline viewpoint with:
 * - Raised 3D court slab & bevel shadow
 * - 3D net posts, translucent mesh net & court shadow
 * - Highlighted serving & receiving diagonal boxes
 * - Parabolic 3D glowing serve trajectory over the net
 * - Multi-ring glowing radar dots for Server (Vàng Cam) & Receiver (Xanh Cyan)
 * - Authentic Pickleball positioning (Server/Partner behind baseline, Receiver behind baseline, Receiver Partner at Kitchen line)
 */

import { getCourtPositions } from './rules.js';
import { getCourtColors } from './branding.js';

const VIEW_W = 640;
const VIEW_H = 385;

/**
 * Project 3D court coordinates (in feet) to 2D SVG coordinates.
 * X: -27..+27 (court baseline at ±22, NVZ/Kitchen at ±7, net at 0)
 * Y: -14..+14 (far sideline at -10, near sideline at +10)
 * Z: height above court surface in feet (net top = 3.0ft)
 */
function project(x, y, z = 0) {
  const t = (y + 14) / 28; // 0 (far) -> 1 (near)
  const scale = 0.76 + 0.34 * t;
  const sx = VIEW_W / 2 + x * 10.6 * scale;
  const sy = 34 + Math.pow(Math.max(0, t), 1.08) * 308 - z * 13.5 * scale;
  return { x: Number(sx.toFixed(1)), y: Number(sy.toFixed(1)), scale };
}

function polyPoints(coords3D) {
  return coords3D.map(([x, y, z = 0]) => {
    const p = project(x, y, z);
    return `${p.x},${p.y}`;
  }).join(' ');
}

function lineAttrs(x1, y1, x2, y2, z1 = 0, z2 = 0) {
  const p1 = project(x1, y1, z1);
  const p2 = project(x2, y2, z2);
  return `x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"`;
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncateName(name, maxLen = 13) {
  const s = String(name || '').trim();
  return s.length > maxLen ? s.slice(0, maxLen - 1) + '…' : s;
}

/**
 * Convert (side: 'left'|'right', box: 'right'|'left') into court Y center & box bounds.
 * - Left side team faces +X (right toward net):
 *   their RIGHT (Even) court is near side (Y: 0..+10), their LEFT (Odd) court is far side (Y: -10..0).
 * - Right side team faces -X (left toward net):
 *   their RIGHT (Even) court is far side (Y: -10..0), their LEFT (Odd) court is near side (Y: 0..+10).
 */
function getBoxGeometry(physicalSide, boxType) {
  const isLeftSide = physicalSide === 'left';
  const xMin = isLeftSide ? -22 : 7;
  const xMax = isLeftSide ? -7 : 22;

  let yMin, yMax;
  if (isLeftSide) {
    // Facing right (+X): Right/Even = bottom (+Y), Left/Odd = top (-Y)
    if (boxType === 'right') { yMin = 0; yMax = 10; }
    else { yMin = -10; yMax = 0; }
  } else {
    // Facing left (-X): Right/Even = top (-Y), Left/Odd = bottom (+Y)
    if (boxType === 'right') { yMin = -10; yMax = 0; }
    else { yMin = 0; yMax = 10; }
  }

  return {
    xMin, xMax, yMin, yMax,
    cx: (xMin + xMax) / 2,
    cy: (yMin + yMax) / 2,
    poly: [
      [xMin, yMin, 0],
      [xMax, yMin, 0],
      [xMax, yMax, 0],
      [xMin, yMax, 0],
    ],
  };
}

/**
 * Get authentic 2.5D coordinates (x, y) for each player role.
 */
function getPlayerCoords(physicalSide, boxType, role) {
  const box = getBoxGeometry(physicalSide, boxType);
  const isLeftSide = physicalSide === 'left';
  const sign = isLeftSide ? -1 : 1;

  // Baseline is at ±22, Kitchen line is at ±7
  let x;
  if (role === 'server') {
    x = sign * 23.3; // Standing right behind baseline to serve
  } else if (role === 'server_partner') {
    x = sign * 22.6; // Behind baseline (2-bounce rule)
  } else if (role === 'receiver') {
    x = sign * 22.9; // Ready behind baseline to return serve
  } else {
    // Receiver's partner stands right at the Kitchen / NVZ line!
    x = sign * 8.6;
  }

  const y = box.cy;
  return { x, y };
}

export function renderCourt25D({
  matchState,
  teamA,
  teamB,
  outdoorMode = false,
  branding = null,
  tournamentName = '',
}) {
  const pos = getCourtPositions(matchState);
  const leftTeamKey = matchState.leftSideTeam; // 'A' or 'B'
  const rightTeamKey = leftTeamKey === 'A' ? 'B' : 'A';
  const leftTeam = leftTeamKey === 'A' ? teamA : teamB;
  const rightTeam = rightTeamKey === 'A' ? teamA : teamB;

  const sideOf = (teamKey) => (teamKey === leftTeamKey ? 'left' : 'right');

  const serveSide = sideOf(pos.servingTeam);
  const receiveSide = sideOf(pos.receivingTeam);

  const serveBoxGeom = getBoxGeometry(serveSide, pos.serveBox);
  const receiveBoxGeom = getBoxGeometry(receiveSide, pos.receiveBox);

  // Build player tokens list sorted back-to-front (smaller Y first for proper 2.5D painter's order!)
  const playersToDraw = [];

  const serverCoords = getPlayerCoords(serveSide, pos.serveBox, 'server');
  playersToDraw.push({
    ...pos.server,
    ...serverCoords,
    physicalSide: serveSide,
    teamColor: pos.servingTeam === 'A' ? (teamA?.color || '#F97316') : (teamB?.color || '#38BDF8'),
  });

  const receiverCoords = getPlayerCoords(receiveSide, pos.receiveBox, 'receiver');
  playersToDraw.push({
    ...pos.receiver,
    ...receiverCoords,
    physicalSide: receiveSide,
    teamColor: pos.receivingTeam === 'A' ? (teamA?.color || '#F97316') : (teamB?.color || '#38BDF8'),
  });

  if (pos.mode === 'doubles') {
    const spCoords = getPlayerCoords(serveSide, pos.serverPartner.box, 'server_partner');
    playersToDraw.push({
      ...pos.serverPartner,
      ...spCoords,
      physicalSide: serveSide,
      teamColor: pos.servingTeam === 'A' ? (teamA?.color || '#F97316') : (teamB?.color || '#38BDF8'),
    });

    const rpCoords = getPlayerCoords(receiveSide, pos.receiverPartner.box, 'receiver_partner');
    playersToDraw.push({
      ...pos.receiverPartner,
      ...rpCoords,
      physicalSide: receiveSide,
      teamColor: pos.receivingTeam === 'A' ? (teamA?.color || '#F97316') : (teamB?.color || '#38BDF8'),
    });
  }

  // Painter's algorithm sort: far (smaller y) drawn first, near (larger y) drawn on top
  playersToDraw.sort((a, b) => a.y - b.y);

  // Parabolic 3D serve trajectory from Server -> Receiver's service box center
  const pStart = project(serverCoords.x, serverCoords.y, 1.4);
  const pTarget = project(receiveBoxGeom.cx + (receiveSide === 'right' ? 3.5 : -3.5), receiveBoxGeom.cy, 0.2);
  const midX = (serverCoords.x + receiveBoxGeom.cx) / 2;
  const midY = (serverCoords.y + receiveBoxGeom.cy) / 2;
  const pControl = project(midX, midY, 8.8); // High parabolic arc over the 3ft net!
  const arcPath = `M ${pStart.x} ${pStart.y} Q ${pControl.x} ${pControl.y} ${pTarget.x} ${pTarget.y}`;

  // Slab edge (3D thickness below near apron y = +14)
  const nearBL = project(-27, 14, 0);
  const nearBR = project(27, 14, 0);
  const slabH = 16;
  const slabPoints = `${nearBL.x},${nearBL.y} ${nearBR.x},${nearBR.y} ${nearBR.x},${nearBR.y + slabH} ${nearBL.x},${nearBL.y + slabH}`;

  // Left & Right tapered slab sides
  const farBL = project(-27, -14, 0);
  const farBR = project(27, -14, 0);
  const leftSideSlab = `${farBL.x},${farBL.y} ${nearBL.x},${nearBL.y} ${nearBL.x},${nearBL.y + slabH} ${farBL.x},${farBL.y + 8}`;
  const rightSideSlab = `${farBR.x},${farBR.y} ${nearBR.x},${nearBR.y} ${nearBR.x},${nearBR.y + slabH} ${farBR.x},${farBR.y + 8}`;

  // Net mesh lines (horizontal & vertical grid in 2.5D!)
  const netMeshLines = [];
  for (let ny = -10.5; ny <= 10.5; ny += 2.1) {
    netMeshLines.push(`<line ${lineAttrs(0, ny, 0, ny, 0.25, 3.0)} stroke="rgba(255,255,255,0.22)" stroke-width="0.9" />`);
  }
  for (let nz = 0.7; nz <= 2.6; nz += 0.65) {
    netMeshLines.push(`<line ${lineAttrs(0, -10.8, 0, 10.8, nz, nz)} stroke="rgba(255,255,255,0.2)" stroke-width="0.8" />`);
  }

  // Dynamic court color palette from Tenant Branding Studio (or outdoor high-contrast)
  const palette = getCourtColors(branding, outdoorMode);
  const accentCap = branding?.customAccent || '#F97316';
  const apronFill = 'url(#apronGrad)';
  const courtFill = 'url(#courtGrad)';
  const kitchenFill = 'url(#kitchenGrad)';
  const lineColor = '#F8FAFC';
  const courtWatermark = (branding?.sponsorText || tournamentName || '').trim().slice(0, 34).toUpperCase();

  // Box labels
  const boxLabels = [
    { side: 'left', box: 'left', text: 'LẺ (T)' },
    { side: 'left', box: 'right', text: 'CHẴN (P)' },
    { side: 'right', box: 'right', text: 'CHẴN (P)' },
    { side: 'right', box: 'left', text: 'LẺ (T)' },
  ].map((b) => {
    const g = getBoxGeometry(b.side, b.box);
    const pt = project(g.cx, g.cy, 0);
    const isServe = b.side === serveSide && b.box === pos.serveBox;
    const isRecv = b.side === receiveSide && b.box === pos.receiveBox;
    const fill = isServe
      ? 'rgba(255, 220, 100, 0.92)'
      : isRecv
      ? 'rgba(103, 232, 249, 0.92)'
      : 'rgba(255, 255, 255, 0.34)';
    return `<text x="${pt.x}" y="${pt.y + 4}" text-anchor="middle" fill="${fill}" font-size="${(11.6 * pt.scale).toFixed(1)}" font-weight="800" letter-spacing="0.8" font-family="system-ui, -apple-system, sans-serif">${b.text}</text>`;
  }).join('');

  // Render glowing player dots
  const renderPlayerDot = (p) => {
    const ground = project(p.x, p.y, 0);
    const body = project(p.x, p.y, 0.85);
    const s = ground.scale;
    const isServer = p.role === 'server';
    const isReceiver = p.role === 'receiver';
    const isKeyRole = isServer || isReceiver;

    const r = (isKeyRole ? 13.8 : 10.2) * s;
    const coreFill = isServer
      ? 'url(#serverOrb)'
      : isReceiver
      ? 'url(#receiverOrb)'
      : p.teamColor;

    const glowColor = isServer ? '#FFB020' : isReceiver ? '#00F0FF' : p.teamColor;
    const ringClass = isServer ? 'pulse-ring-server' : isReceiver ? 'pulse-ring-receiver' : '';

    // Nameplate offset: push slightly up for far players or down for near players to keep clean
    const pillY = p.y < 0 ? body.y - r - 17 : body.y + r + 17;
    const pillText = truncateName(p.name, 12);
    const roleTag = isServer
      ? (pos.mode === 'doubles' && p.serverNumber ? `GIAO #${p.serverNumber}` : 'GIAO')
      : isReceiver
      ? 'ĐỠ BÓNG'
      : '';

    const pillW = Math.max(72, pillText.length * 7.1 + 18);
    const pillBg = isServer
      ? 'rgba(120, 53, 15, 0.92)'
      : isReceiver
      ? 'rgba(8, 51, 68, 0.92)'
      : 'rgba(15, 23, 42, 0.84)';
    const pillStroke = isServer ? '#FBBF24' : isReceiver ? '#22D3EE' : 'rgba(255,255,255,0.28)';

    return `
      <g class="court-player-token ${isServer ? 'is-server' : ''} ${isReceiver ? 'is-receiver' : ''}" data-team="${p.team}" data-role="${p.role}">
        <!-- Ground Shadow -->
        <ellipse cx="${ground.x}" cy="${ground.y + 2}" rx="${(r * 1.15).toFixed(1)}" ry="${(r * 0.45).toFixed(1)}" fill="rgba(0,0,0,0.48)" />

        ${isKeyRole ? `
          <!-- Expanding Neon Radar Rings on Ground Plane -->
          <ellipse cx="${ground.x}" cy="${ground.y}" rx="${(r * 1.45).toFixed(1)}" ry="${(r * 0.65).toFixed(1)}"
            fill="none" stroke="${glowColor}" stroke-width="2.2" class="${ringClass}" opacity="0.85" />
          <ellipse cx="${ground.x}" cy="${ground.y}" rx="${(r * 2.15).toFixed(1)}" ry="${(r * 0.95).toFixed(1)}"
            fill="none" stroke="${glowColor}" stroke-width="1.5" class="${ringClass} delay" opacity="0.55" />
          <!-- Soft Radial Halo -->
          <circle cx="${body.x}" cy="${body.y}" r="${(r * 2.1).toFixed(1)}" fill="${isServer ? 'url(#serverHalo)' : 'url(#receiverHalo)'}" />
        ` : `
          <circle cx="${body.x}" cy="${body.y}" r="${(r * 1.45).toFixed(1)}" fill="${glowColor}" opacity="0.2" />
        `}

        <!-- Glowing 3D Player Sphere -->
        <circle cx="${body.x}" cy="${body.y}" r="${r.toFixed(1)}" fill="${coreFill}" stroke="#FFFFFF" stroke-width="${isKeyRole ? '2.4' : '1.6'}" filter="${isKeyRole ? 'url(#neonGlow)' : ''}" />
        <!-- Specular highlight -->
        <circle cx="${(body.x - r * 0.28).toFixed(1)}" cy="${(body.y - r * 0.3).toFixed(1)}" r="${(r * 0.28).toFixed(1)}" fill="rgba(255,255,255,0.75)" />

        ${isServer ? `
          <text x="${body.x}" y="${body.y + 4.5}" text-anchor="middle" fill="#1C1917" font-size="${(12.8 * s).toFixed(1)}" font-weight="900" font-family="system-ui, sans-serif">${pos.mode === 'doubles' && p.serverNumber ? p.serverNumber : '●'}</text>
        ` : isReceiver ? `
          <text x="${body.x}" y="${body.y + 4}" text-anchor="middle" fill="#083344" font-size="${(10.5 * s).toFixed(1)}" font-weight="900" font-family="system-ui, sans-serif">ĐỠ</text>
        ` : ''}

        <!-- Role Micro-Badge above orb for Server & Receiver -->
        ${roleTag ? `
          <g transform="translate(${body.x}, ${p.y < 0 ? body.y + r + 13 : body.y - r - 13})">
            <rect x="-33" y="-9.5" width="66" height="17" rx="8.5" fill="${isServer ? '#F59E0B' : '#06B6D4'}" stroke="#FFF" stroke-width="0.9" />
            <text x="0" y="3" text-anchor="middle" fill="#0B0D11" font-size="9.4" font-weight="900" letter-spacing="0.4" font-family="system-ui, sans-serif">${roleTag}</text>
          </g>
        ` : ''}

        <!-- Floating Player Nameplate -->
        <g transform="translate(${body.x}, ${pillY})">
          <rect x="${(-pillW / 2).toFixed(1)}" y="-11" width="${pillW.toFixed(1)}" height="21" rx="10.5" fill="${pillBg}" stroke="${pillStroke}" stroke-width="1.2" />
          <text x="0" y="3.5" text-anchor="middle" fill="#FFFFFF" font-size="11.2" font-weight="800" font-family="system-ui, -apple-system, sans-serif">${escapeXml(pillText)}</text>
        </g>
      </g>
    `;
  };

  // Net posts & top tape
  const farPostBase = project(0, -10.9, 0);
  const farPostTop = project(0, -10.9, 3.25);
  const nearPostBase = project(0, 10.9, 0);
  const nearPostTop = project(0, 10.9, 3.25);

  // Split players behind vs in front of net for realistic 2.5D depth occlusion?
  // Since camera looks from near sideline (Y=+14) toward far sideline (Y=-14), players on Y < 0 are behind the near part of the net, and net sits at X=0.
  // Drawing players AFTER court lines and net makes all glowing dots 100% legible for the referee!
  const leftLabelPt = project(-25.3, 0, 0);
  const rightLabelPt = project(25.3, 0, 0);

  return `
    <svg class="court-25d-svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Sân Pickleball 2.5D với chấm phát sáng người giao và đỡ bóng">
      <defs>
        <linearGradient id="apronGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${palette.apronTop}" />
          <stop offset="100%" stop-color="${palette.apronBottom}" />
        </linearGradient>
        <linearGradient id="courtGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${palette.courtTop}" />
          <stop offset="55%" stop-color="${palette.courtMid}" />
          <stop offset="100%" stop-color="${palette.courtBottom}" />
        </linearGradient>
        <linearGradient id="kitchenGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${palette.kitchenTop}" />
          <stop offset="100%" stop-color="${palette.kitchenBottom}" />
        </linearGradient>
        <linearGradient id="slabFront" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#1E293B" />
          <stop offset="100%" stop-color="#090D16" />
        </linearGradient>
        <radialGradient id="serverOrb" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stop-color="#FEF08A" />
          <stop offset="55%" stop-color="#F59E0B" />
          <stop offset="100%" stop-color="#EA580C" />
        </radialGradient>
        <radialGradient id="receiverOrb" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stop-color="#CFFAFE" />
          <stop offset="55%" stop-color="#06B6D4" />
          <stop offset="100%" stop-color="#0284C7" />
        </radialGradient>
        <radialGradient id="serverHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="rgba(251, 191, 36, 0.65)" />
          <stop offset="55%" stop-color="rgba(249, 115, 22, 0.22)" />
          <stop offset="100%" stop-color="rgba(249, 115, 22, 0)" />
        </radialGradient>
        <radialGradient id="receiverHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="rgba(34, 211, 238, 0.65)" />
          <stop offset="55%" stop-color="rgba(6, 182, 212, 0.22)" />
          <stop offset="100%" stop-color="rgba(6, 182, 212, 0)" />
        </radialGradient>
        <filter id="neonGlow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id="softDropShadow" x="-10%" y="-10%" width="120%" height="140%">
          <feDropShadow dx="0" dy="10" stdDeviation="8" flood-color="#000000" flood-opacity="0.55" />
        </filter>
      </defs>

      <!-- 3D Raised Court Slab Base -->
      <g filter="url(#softDropShadow)">
        <polygon points="${leftSideSlab}" fill="#0F172A" />
        <polygon points="${rightSideSlab}" fill="#0F172A" />
        <polygon points="${slabPoints}" fill="url(#slabFront)" />
        <!-- Outer Apron -->
        <polygon points="${polyPoints([[-27, -14], [27, -14], [27, 14], [-27, 14]])}" fill="${apronFill}" stroke="rgba(255,255,255,0.14)" stroke-width="1.2" />
      </g>

      <!-- Main Playing Surface (44ft x 20ft) -->
      <polygon points="${polyPoints([[-22, -10], [22, -10], [22, 10], [-22, 10]])}" fill="${courtFill}" />

      <!-- Non-Volley Zone (Kitchen / NVZ: -7 to +7) -->
      <polygon points="${polyPoints([[-7, -10], [7, -10], [7, 10], [-7, 10]])}" fill="${kitchenFill}" />

      <!-- Active Serving Box Glow -->
      <polygon points="${polyPoints(serveBoxGeom.poly)}" fill="rgba(245, 158, 11, 0.22)" class="active-box-serve" />

      <!-- Active Receiving Target Box Glow -->
      <polygon points="${polyPoints(receiveBoxGeom.poly)}" fill="rgba(34, 211, 238, 0.24)" class="active-box-receive" />

      <!-- Net Ground Shadow -->
      <polygon points="${polyPoints([[-1.2, -10.4], [2.4, -10.4], [2.4, 10.4], [-1.2, 10.4]])}" fill="rgba(0,0,0,0.22)" />

      <!-- Official White Court Lines -->
      <g stroke="${lineColor}" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <!-- Outer Perimeter -->
        <polygon points="${polyPoints([[-22, -10], [22, -10], [22, 10], [-22, 10]])}" stroke-width="2.4" />
        <!-- Left & Right NVZ (Kitchen) Lines -->
        <line ${lineAttrs(-7, -10, -7, 10)} stroke-width="2.2" />
        <line ${lineAttrs(7, -10, 7, 10)} stroke-width="2.2" />
        <!-- Left & Right Center Service Lines -->
        <line ${lineAttrs(-22, 0, -7, 0)} stroke-width="2.0" />
        <line ${lineAttrs(7, 0, 22, 0)} stroke-width="2.0" />
      </g>

      <!-- Subtle Court Zone Labels -->
      ${boxLabels}
      <text x="${project(-3.5, 0, 0).x}" y="${project(-3.5, 0, 0).y + 3}" text-anchor="middle" fill="rgba(255,255,255,0.22)" font-size="8.5" font-weight="800" letter-spacing="1.2">NVZ</text>
      <text x="${project(3.5, 0, 0).x}" y="${project(3.5, 0, 0).y + 3}" text-anchor="middle" fill="rgba(255,255,255,0.22)" font-size="8.5" font-weight="800" letter-spacing="1.2">NVZ</text>

      <!-- Side Team Badges Painted on Apron -->
      <g transform="translate(${leftLabelPt.x}, ${leftLabelPt.y}) rotate(-90)">
        <text x="0" y="3" text-anchor="middle" fill="${leftTeam?.color || '#F97316'}" font-size="10" font-weight="900" letter-spacing="1">${escapeXml((leftTeam?.shortName || 'ĐỘI A').toUpperCase())}</text>
      </g>
      <g transform="translate(${rightLabelPt.x}, ${rightLabelPt.y}) rotate(90)">
        <text x="0" y="3" text-anchor="middle" fill="${rightTeam?.color || '#38BDF8'}" font-size="10" font-weight="900" letter-spacing="1">${escapeXml((rightTeam?.shortName || 'ĐỘI B').toUpperCase())}</text>
      </g>

      ${courtWatermark ? `<text x="${project(0, 12.1, 0).x}" y="${project(0, 12.1, 0).y + 3}" text-anchor="middle" fill="rgba(255,255,255,0.42)" font-size="9.5" font-weight="900" letter-spacing="1.6">${escapeXml(courtWatermark)}</text>` : ''}

      <!-- 3D Raised Pickleball Net -->
      <g class="court-net">
        <!-- Translucent Mesh Body -->
        <polygon points="${polyPoints([[0, -10.8, 0.25], [0, 10.8, 0.25], [0, 10.8, 3.0], [0, -10.8, 3.0]])}" fill="rgba(15, 23, 42, 0.36)" />
        ${netMeshLines.join('')}
        <!-- Center Strap -->
        <line ${lineAttrs(0, 0, 0, 0, 0, 2.85)} stroke="#F8FAFC" stroke-width="2.2" opacity="0.85" />
        <!-- Bright White Top Net Tape (slightly dips at center: 36in posts, 34in center!) -->
        <path d="M ${project(0, -10.8, 3.0).x} ${project(0, -10.8, 3.0).y} Q ${project(0, 0, 2.78).x} ${project(0, 0, 2.78).y} ${project(0, 10.8, 3.0).x} ${project(0, 10.8, 3.0).y}"
          fill="none" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" />
        <!-- Far Net Post -->
        <line x1="${farPostBase.x}" y1="${farPostBase.y}" x2="${farPostTop.x}" y2="${farPostTop.y}" stroke="#1E293B" stroke-width="5.2" stroke-linecap="round" />
        <circle cx="${farPostTop.x}" cy="${farPostTop.y}" r="3.2" fill="${accentCap}" />
        <!-- Near Net Post -->
        <line x1="${nearPostBase.x}" y1="${nearPostBase.y}" x2="${nearPostTop.x}" y2="${nearPostTop.y}" stroke="#0F172A" stroke-width="6.5" stroke-linecap="round" />
        <circle cx="${nearPostTop.x}" cy="${nearPostTop.y}" r="4.0" fill="${accentCap}" stroke="#FFF" stroke-width="0.9" />
      </g>

      <!-- Glowing 3D Parabolic Serve Trajectory Arc -->
      <g class="serve-trajectory">
        <path d="${arcPath}" fill="none" stroke="rgba(251, 191, 36, 0.28)" stroke-width="6" stroke-linecap="round" />
        <path d="${arcPath}" fill="none" stroke="#FDE047" stroke-width="2.2" stroke-dasharray="7 6" stroke-linecap="round" class="serve-arc-dash" />
        <!-- Target landing ring inside receiving box -->
        <ellipse cx="${pTarget.x}" cy="${pTarget.y}" rx="10" ry="4.5" fill="none" stroke="#22D3EE" stroke-width="1.8" opacity="0.85" />
        <!-- Animated Pickleball moving along serve trajectory -->
        <circle r="4.6" fill="#BEF264" stroke="#14532D" stroke-width="1.1" filter="url(#neonGlow)">
          <animateMotion dur="2.2s" repeatCount="indefinite" path="${arcPath}" />
        </circle>
      </g>

      <!-- Glowing Player Dots (Back-to-Front Painter Order) -->
      ${playersToDraw.map(renderPlayerDot).join('')}
    </svg>
  `;
}
