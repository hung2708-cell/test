/**
 * Excel (.xlsx / .xls / .csv) Import, Template Generator & Tournament Export Engine
 * Uses SheetJS (loaded lazily from CDN) with full offline CSV / SpreadsheetML fallback!
 */

import { summarizeTie, computeGroupStandings } from './standings.js';
import { MATCH_SLOTS } from './rules.js';
import { uid } from './store.js?v=20261208-clb2';

const SHEETJS_CDN = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
let xlsxLoadPromise = null;

export function loadSheetJS() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (xlsxLoadPromise) return xlsxLoadPromise;

  xlsxLoadPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = SHEETJS_CDN;
    script.async = true;
    script.onload = () => resolve(window.XLSX || null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });
  return xlsxLoadPromise;
}

const TEAM_PALETTE = ['#F97316', '#38BDF8', '#10B981', '#EC4899', '#A855F7', '#EF4444', '#EAB308', '#14B8A6', '#6366F1', '#84CC16'];

function normKey(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseGender(val, fallback = 'M') {
  const k = normKey(val);
  if (!k) return fallback;
  if (k === 'f' || k === 'nu' || k === 'female' || k === 'woman' || k.includes('nu')) return 'F';
  if (k === 'm' || k === 'nam' || k === 'male' || k === 'man') return 'M';
  return fallback;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(v) {
  const s = String(v ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function parseCsvText(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === ';') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);

  if (rows.length < 2) return [];
  const headers = rows[0];
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? '';
    });
    return obj;
  });
}

/**
 * 1. TẠO FILE MẪU EXCEL (.xlsx) ĐỂ ĐIỀN DANH SÁCH VĐV
 */
export async function downloadAthleteTemplateExcel(activeCategory) {
  const catType = activeCategory?.type || 'TEAM';
  const catName = activeCategory?.name || 'Đồng đội';
  const isSingles = catType === 'MS' || catType === 'WS';
  const isDoubles = catType === 'MD' || catType === 'WD' || catType === 'XD';

  let sampleRows;
  let guideRows;

  if (isSingles) {
    const g = catType === 'WS' ? 'Nữ' : 'Nam';
    sampleRows = [
      { 'Nội dung': catName, 'Bảng': 'A', 'Tên VĐV': 'Nguyễn Minh Quân', 'Giới tính': g, 'CLB / Đơn vị': 'CLB Bính Dần' },
      { 'Nội dung': catName, 'Bảng': 'A', 'Tên VĐV': 'Trần Tuấn Kiệt', 'Giới tính': g, 'CLB / Đơn vị': 'Mãnh Hổ Pick' },
      { 'Nội dung': catName, 'Bảng': 'B', 'Tên VĐV': 'Lê Thanh Tùng', 'Giới tính': g, 'CLB / Đơn vị': 'Sơn Lâm Club' },
      { 'Nội dung': catName, 'Bảng': 'B', 'Tên VĐV': 'Phạm Quang Vinh', 'Giới tính': g, 'CLB / Đơn vị': 'Bạch Hổ United' },
    ];
    guideRows = [
      { 'Cột': 'Nội dung', 'Hướng dẫn điền': `Để đúng tên nội dung (VD: ${catName}) hoặc để trống sẽ lấy nội dung đang chọn.` },
      { 'Cột': 'Bảng', 'Hướng dẫn điền': 'Điền A, B, C hoặc D.' },
      { 'Cột': 'Tên VĐV', 'Hướng dẫn điền': 'Họ tên vận động viên (bắt buộc).' },
      { 'Cột': 'Giới tính', 'Hướng dẫn điền': 'Điền Nam hoặc Nữ.' },
      { 'Cột': 'CLB / Đơn vị', 'Hướng dẫn điền': 'Tên câu lạc bộ hoặc đơn vị (không bắt buộc).' },
    ];
  } else if (isDoubles) {
    const g1 = catType === 'WD' ? 'Nữ' : 'Nam';
    const g2 = catType === 'MD' ? 'Nam' : 'Nữ';
    sampleRows = [
      { 'Nội dung': catName, 'Bảng': 'A', 'VĐV 1': 'Minh Quân', 'GT 1': g1, 'VĐV 2': 'Đức Anh', 'GT 2': g2, 'Tên cặp (tùy chọn)': 'Quân / Anh', 'CLB / Đơn vị': 'CLB Hổ Vàng' },
      { 'Nội dung': catName, 'Bảng': 'A', 'VĐV 1': 'Tuấn Kiệt', 'GT 1': g1, 'VĐV 2': 'Văn Hùng', 'GT 2': g2, 'Tên cặp (tùy chọn)': 'Kiệt / Hùng', 'CLB / Đơn vị': 'Mãnh Hổ' },
      { 'Nội dung': catName, 'Bảng': 'B', 'VĐV 1': 'Quang Vinh', 'GT 1': g1, 'VĐV 2': 'Đình Trọng', 'GT 2': g2, 'Tên cặp (tùy chọn)': 'Vinh / Trọng', 'CLB / Đơn vị': 'Bạch Hổ' },
      { 'Nội dung': catName, 'Bảng': 'B', 'VĐV 1': 'Hải Đăng', 'GT 1': g1, 'VĐV 2': 'Xuân Trường', 'GT 2': g2, 'Tên cặp (tùy chọn)': 'Đăng / Trường', 'CLB / Đơn vị': 'Lửa Rừng' },
    ];
    guideRows = [
      { 'Cột': 'Nội dung', 'Hướng dẫn điền': `Tên nội dung (VD: ${catName}).` },
      { 'Cột': 'Bảng', 'Hướng dẫn điền': 'Điền A, B, C hoặc D.' },
      { 'Cột': 'VĐV 1 & VĐV 2', 'Hướng dẫn điền': 'Điền tên 2 VĐV trong cùng 1 cặp trên 1 dòng.' },
      { 'Cột': 'GT 1 & GT 2', 'Hướng dẫn điền': 'Nam hoặc Nữ.' },
      { 'Cột': 'Tên cặp', 'Hướng dẫn điền': 'Tên ngắn hiển thị bảng điểm (để trống sẽ tự ghép VĐV 1 / VĐV 2).' },
    ];
  } else {
    sampleRows = [
      { 'Nội dung': catName, 'Bảng': 'A', 'Tên đội': 'CLB Hổ Vàng', 'Tên ngắn': 'Hổ Vàng', 'Đội trưởng': 'Minh Quân', 'Tên VĐV': 'Minh Quân', 'Giới tính': 'Nam' },
      { 'Nội dung': catName, 'Bảng': 'A', 'Tên đội': 'CLB Hổ Vàng', 'Tên ngắn': 'Hổ Vàng', 'Đội trưởng': 'Minh Quân', 'Tên VĐV': 'Đức Anh', 'Giới tính': 'Nam' },
      { 'Nội dung': catName, 'Bảng': 'A', 'Tên đội': 'CLB Hổ Vàng', 'Tên ngắn': 'Hổ Vàng', 'Đội trưởng': 'Minh Quân', 'Tên VĐV': 'Thu Hà', 'Giới tính': 'Nữ' },
      { 'Nội dung': catName, 'Bảng': 'A', 'Tên đội': 'CLB Hổ Vàng', 'Tên ngắn': 'Hổ Vàng', 'Đội trưởng': 'Minh Quân', 'Tên VĐV': 'Ngọc Lan', 'Giới tính': 'Nữ' },
      { 'Nội dung': catName, 'Bảng': 'B', 'Tên đội': 'CLB Bạch Hổ', 'Tên ngắn': 'Bạch Hổ', 'Đội trưởng': 'Quang Vinh', 'Tên VĐV': 'Quang Vinh', 'Giới tính': 'Nam' },
      { 'Nội dung': catName, 'Bảng': 'B', 'Tên đội': 'CLB Bạch Hổ', 'Tên ngắn': 'Bạch Hổ', 'Đội trưởng': 'Quang Vinh', 'Tên VĐV': 'Đình Trọng', 'Giới tính': 'Nam' },
      { 'Nội dung': catName, 'Bảng': 'B', 'Tên đội': 'CLB Bạch Hổ', 'Tên ngắn': 'Bạch Hổ', 'Đội trưởng': 'Quang Vinh', 'Tên VĐV': 'Ngọc Bích', 'Giới tính': 'Nữ' },
      { 'Nội dung': catName, 'Bảng': 'B', 'Tên đội': 'CLB Bạch Hổ', 'Tên ngắn': 'Bạch Hổ', 'Đội trưởng': 'Quang Vinh', 'Tên VĐV': 'Thanh Hằng', 'Giới tính': 'Nữ' },
    ];
    guideRows = [
      { 'Cột': 'Bảng', 'Hướng dẫn điền': 'Điền A, B, C hoặc D.' },
      { 'Cột': 'Tên đội', 'Hướng dẫn điền': 'Các VĐV cùng Tên đội sẽ tự động gom vào chung 1 đội CLB.' },
      { 'Cột': 'Tên ngắn', 'Hướng dẫn điền': 'Tên hiển thị trên bảng điểm 2.5D (VD: Hổ Vàng).' },
      { 'Cột': 'Tên VĐV', 'Hướng dẫn điền': 'Mỗi dòng là 1 VĐV.' },
      { 'Cột': 'Giới tính', 'Hướng dẫn điền': 'Điền Nam hoặc Nữ (để kiểm soát Đôi Nam, Đôi Nữ, Nam Nữ).' },
    ];
  }

  const XLSX = await loadSheetJS();
  const safeName = `Mau_Import_VDV_${catType}.xlsx`;

  if (XLSX) {
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(sampleRows);
    const ws2 = XLSX.utils.json_to_sheet(guideRows);
    ws1['!cols'] = Object.keys(sampleRows[0]).map(() => ({ wch: 18 }));
    ws2['!cols'] = [{ wch: 18 }, { wch: 56 }];
    XLSX.utils.book_append_sheet(wb, ws1, 'Danh_Sach_VDV');
    XLSX.utils.book_append_sheet(wb, ws2, 'Huong_Dan');
    XLSX.writeFile(wb, safeName);
    return { ok: true, filename: safeName };
  }

  // Offline CSV fallback with UTF-8 BOM for Excel
  const headers = Object.keys(sampleRows[0]);
  const csv = [
    headers.map(escapeCsvCell).join(','),
    ...sampleRows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
  ].join('\r\n');
  downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), `Mau_Import_VDV_${catType}.csv`);
  return { ok: true, filename: `Mau_Import_VDV_${catType}.csv` };
}

/**
 * 2. IMPORT DANH SÁCH VĐV TỪ FILE EXCEL (.xlsx / .xls / .csv)
 */
export async function parseAthleteExcelFile(file, activeCategory, allCategories = []) {
  let rawRows = [];
  const lowerName = (file?.name || '').toLowerCase();

  if (lowerName.endsWith('.csv') || file?.type === 'text/csv') {
    const txt = await file.text();
    rawRows = parseCsvText(txt);
  } else {
    const XLSX = await loadSheetJS();
    if (!XLSX) {
      throw new Error('Cần kết nối mạng để đọc file .xlsx (hoặc lưu file dạng .csv để import offline).');
    }
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const sheetName = wb.SheetNames[0];
    if (!sheetName) throw new Error('File Excel không có trang tính nào!');
    rawRows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });
  }

  if (!rawRows.length) {
    throw new Error('File không có dữ liệu VĐV nào!');
  }

  // Helper to read flexible Vietnamese/English column names
  const pick = (row, aliases) => {
    for (const [k, v] of Object.entries(row)) {
      const nk = normKey(k);
      if (aliases.some((al) => nk === al || nk.includes(al))) {
        const str = String(v ?? '').trim();
        if (str) return str;
      }
    }
    return '';
  };

  const resolveCategory = (rawCatName) => {
    if (!rawCatName) return activeCategory;
    const n = normKey(rawCatName);
    const exact = allCategories.find((c) => normKey(c.name) === n || normKey(c.shortLabel) === n || normKey(c.type) === n);
    if (exact) return exact;
    if (n.includes('don nam')) return allCategories.find((c) => c.type === 'MS') || activeCategory;
    if (n.includes('don nu')) return allCategories.find((c) => c.type === 'WS') || activeCategory;
    if (n.includes('nam nu')) return allCategories.find((c) => c.type === 'XD') || activeCategory;
    if (n.includes('doi nam')) return allCategories.find((c) => c.type === 'MD') || activeCategory;
    if (n.includes('doi nu')) return allCategories.find((c) => c.type === 'WD') || activeCategory;
    if (n.includes('dong doi')) return allCategories.find((c) => c.type === 'TEAM') || activeCategory;
    return activeCategory;
  };

  const teamMap = new Map();
  let colorIdx = 0;
  let totalPlayers = 0;
  const warnings = [];

  rawRows.forEach((row, idx) => {
    const catRaw = pick(row, ['noi dung', 'category', 'hang muc', 'event']);
    const cat = resolveCategory(catRaw);
    const groupRaw = pick(row, ['bang', 'group']).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const group = groupRaw || 'A';
    const captain = pick(row, ['doi truong', 'hlv', 'captain', 'clb', 'don vi', 'club']);

    // Check pair format (VĐV 1 + VĐV 2 on same row)
    const p1Name = pick(row, ['vdv 1', 'vdv1', 'player 1', 'nguoi 1']);
    const p2Name = pick(row, ['vdv 2', 'vdv2', 'player 2', 'nguoi 2']);

    if (p1Name || p2Name) {
      const g1 = parseGender(pick(row, ['gt 1', 'gt1', 'gioi tinh 1']), cat.type === 'WD' ? 'F' : 'M');
      const g2 = parseGender(pick(row, ['gt 2', 'gt2', 'gioi tinh 2']), cat.type === 'MD' ? 'M' : 'F');
      const pairCustomName = pick(row, ['ten cap', 'ten doi', 'ten ngan', 'pair', 'team']);
      const fullName = pairCustomName || [p1Name, p2Name].filter(Boolean).join(' / ');
      const players = [];
      if (p1Name) { players.push({ id: uid('p'), name: p1Name, gender: g1 }); totalPlayers += 1; }
      if (p2Name) { players.push({ id: uid('p'), name: p2Name, gender: g2 }); totalPlayers += 1; }
      const entryId = uid('team');
      teamMap.set(entryId, {
        id: entryId,
        categoryId: cat.id,
        name: fullName,
        shortName: pairCustomName || fullName,
        captain,
        group,
        color: TEAM_PALETTE[colorIdx++ % TEAM_PALETTE.length],
        players,
      });
      return;
    }

    // Standard 1-row-per-player (TEAM or SINGLES or grouped DOUBLES)
    const playerName = pick(row, ['ten vdv', 'ho ten', 'van dong vien', 'vdv', 'player', 'name']);
    const teamName = pick(row, ['ten doi', 'ten clb', 'doi', 'team', 'ten cap']);
    const shortName = pick(row, ['ten ngan', 'short']);
    const gender = parseGender(pick(row, ['gioi tinh', 'gt', 'gender', 'sex']), cat.type === 'WS' || cat.type === 'WD' ? 'F' : 'M');

    if (!playerName && !teamName) {
      warnings.push(`Dòng ${idx + 2}: Bỏ qua do trống tên đội và tên VĐV`);
      return;
    }

    if (cat.mode === 'singles') {
      const nm = playerName || teamName;
      const entryId = uid('team');
      totalPlayers += 1;
      teamMap.set(entryId, {
        id: entryId,
        categoryId: cat.id,
        name: nm,
        shortName: shortName || nm,
        captain,
        group,
        color: TEAM_PALETTE[colorIdx++ % TEAM_PALETTE.length],
        players: [{ id: uid('p'), name: nm, gender }],
      });
      return;
    }

    // Grouped by Team Name + Category + Group
    const resolvedTeamName = teamName || playerName;
    const mapKey = `${cat.id}__${group}__${normKey(resolvedTeamName)}`;
    if (!teamMap.has(mapKey)) {
      teamMap.set(mapKey, {
        id: uid('team'),
        categoryId: cat.id,
        name: resolvedTeamName,
        shortName: shortName || resolvedTeamName.slice(0, 14),
        captain,
        group,
        color: TEAM_PALETTE[colorIdx++ % TEAM_PALETTE.length],
        players: [],
      });
    }
    const entry = teamMap.get(mapKey);
    if (playerName) {
      entry.players.push({ id: uid('p'), name: playerName, gender });
      totalPlayers += 1;
    }
  });

  const entries = Array.from(teamMap.values());
  if (!entries.length) {
    throw new Error('Không đọc được đội/VĐV hợp lệ nào! Hãy tải File mẫu Excel để xem đúng tên cột.');
  }
  return { entries, totalPlayers, warnings };
}

/**
 * 3. XUẤT EXCEL QUẢN LÝ & THEO DÕI TOÀN BỘ GIẢI ĐẤU (4 SHEETS)
 */
export async function exportTournamentExcel(store) {
  const cats = Array.isArray(store.categories) && store.categories.length
    ? store.categories
    : [{ id: 'cat_team', type: 'TEAM', name: 'Đồng đội' }];
  const catMap = new Map(cats.map((c) => [c.id, c]));
  const teamMap = new Map((store.teams || []).map((t) => [t.id, t]));

  // Sheet 1: Danh sách VĐV
  const sheetPlayers = [];
  (store.teams || []).forEach((t) => {
    const cat = catMap.get(t.categoryId) || cats[0];
    if (!t.players?.length) {
      sheetPlayers.push({
        'Nội dung': cat.name,
        'Bảng': t.group,
        'Tên Đội / Cặp': t.name,
        'Tên ngắn': t.shortName,
        'Đội trưởng / CLB': t.captain || '',
        'Tên VĐV': t.name,
        'Giới tính': '',
      });
    } else {
      t.players.forEach((p) => {
        sheetPlayers.push({
          'Nội dung': cat.name,
          'Bảng': t.group,
          'Tên Đội / Cặp': t.name,
          'Tên ngắn': t.shortName,
          'Đội trưởng / CLB': t.captain || '',
          'Tên VĐV': p.name,
          'Giới tính': p.gender === 'F' ? 'Nữ' : 'Nam',
        });
      });
    }
  });

  // Sheet 2: Lịch đấu & Kết quả chi tiết
  const sheetMatches = (store.ties || []).map((tie, idx) => {
    const cat = catMap.get(tie.categoryId) || cats[0];
    const tA = teamMap.get(tie.teamAId);
    const tB = teamMap.get(tie.teamBId);
    const sum = summarizeTie(tie);
    const isTeam = !tie.formatType || tie.formatType === 'TEAM';
    const isLive = (tie.matches || []).some((m) => m.status === 'live');
    const statusText = sum.forfeitBy
      ? 'Bỏ cuộc'
      : sum.completed
      ? 'Hoàn tất'
      : isLive
      ? 'ĐANG THI ĐẤU'
      : 'Chờ đấu';

    const detailScores = isTeam
      ? MATCH_SLOTS.slice(0, sum.needsDecider ? 5 : 4)
          .map((sl, i) => {
            const m = tie.matches?.[i];
            if (!m || (m.status === 'ready' && m.scoreA === 0 && m.scoreB === 0)) return `${sl.shortLabel}: -`;
            return `${sl.shortLabel}: ${m.scoreA}-${m.scoreB}`;
          })
          .join(' | ')
      : (tie.matches || [])
          .map((m, i) => `V${i + 1}: ${m.scoreA}-${m.scoreB}`)
          .join(' | ');

    const totalScore = isTeam || tie.bestOf === 3
      ? `${sum.winsA} - ${sum.winsB}`
      : `${tie.matches?.[0]?.scoreA || 0} - ${tie.matches?.[0]?.scoreB || 0}`;

    const winnerName = sum.winner === 'A' ? (tA?.shortName || 'A') : sum.winner === 'B' ? (tB?.shortName || 'B') : sum.isDraw ? 'Hòa' : '';

    return {
      'STT': idx + 1,
      'Nội dung': cat.name,
      'Vòng / Lượt': tie.roundLabel || '',
      'Sân': tie.courtName || '',
      'Trọng tài': tie.refereeName || '',
      'Bên A': tA?.name || '',
      'Bên B': tB?.name || '',
      'Trạng thái': statusText,
      'Tỷ số': totalScore,
      'Đội thắng': winnerName,
      'Chi tiết tỷ số': detailScores,
    };
  });

  // Sheet 3: Bảng xếp hạng
  const sheetStandings = [];
  cats.forEach((cat) => {
    const catTeams = (store.teams || []).filter((t) => !t.categoryId || t.categoryId === cat.id);
    const groups = [...new Set(catTeams.map((t) => t.group))].sort();
    groups.forEach((g) => {
      const gTeams = catTeams.filter((t) => t.group === g);
      const rows = computeGroupStandings(gTeams, store.ties || [], store.drawOrder || {}, cat.id);
      rows.forEach((r) => {
        sheetStandings.push({
          'Nội dung': cat.name,
          'Bảng': `Bảng ${g}`,
          'Hạng': r.rank,
          'Đội / VĐV': r.team?.name || '',
          'Số trận': r.played,
          'Thắng': r.won,
          'Hòa': r.drawn,
          'Thua': r.lost,
          'HS Hiệp': r.setDiff,
          'HS Điểm': r.ptsDiff,
          'ĐIỂM': r.tablePoints,
          'Chỉ số phụ': r.tieBreakNote || '',
        });
      });
    });
  });

  // Sheet 4: Theo dõi sân trực tiếp
  const courts = Array.isArray(store.courts) && store.courts.length ? store.courts : ['Sân 1', 'Sân 2', 'Sân 3', 'Sân 4'];
  const sheetCourts = courts.map((cName) => {
    const refObj = (store.referees || []).find((r) => r.active !== false && r.court === cName);
    const liveTie = (store.ties || []).find(
      (t) => (t.courtName || '').toLowerCase().startsWith(cName.toLowerCase()) && t.matches?.some((m) => m.status === 'live')
    );
    if (!liveTie) {
      return {
        'Sân': cName,
        'Trạng thái': 'Sân trống',
        'Trọng tài phụ trách': refObj?.name || 'Chưa phân công',
        'Trận đang diễn ra': '—',
        'Tỷ số Live': '—',
      };
    }
    const tA = teamMap.get(liveTie.teamAId);
    const tB = teamMap.get(liveTie.teamBId);
    const liveM = liveTie.matches.find((m) => m.status === 'live');
    return {
      'Sân': cName,
      'Trạng thái': 'ĐANG THI ĐẤU',
      'Trọng tài phụ trách': refObj?.name || liveTie.refereeName || '',
      'Trận đang diễn ra': `${liveTie.roundLabel}: ${tA?.shortName || 'A'} vs ${tB?.shortName || 'B'}`,
      'Tỷ số Live': liveM ? `${liveM.scoreA} - ${liveM.scoreB}` : '—',
    };
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  const slug = store.slug || 'pickleball1986';
  const XLSX = await loadSheetJS();

  if (XLSX) {
    const wb = XLSX.utils.book_new();
    const addSheet = (rows, name) => {
      const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'Thông báo': 'Chưa có dữ liệu' }]);
      ws['!cols'] = Object.keys((rows[0] || { 'Thông báo': '' })).map(() => ({ wch: 18 }));
      XLSX.utils.book_append_sheet(wb, ws, name);
    };
    addSheet(sheetPlayers, 'Danh_Sach_VDV');
    addSheet(sheetMatches, 'Lich_Va_Ket_Qua');
    addSheet(sheetStandings, 'Bang_Xep_Hang');
    addSheet(sheetCourts, 'Theo_Doi_San');
    const fname = `QuanLy_${slug}_${dateTag}.xlsx`;
    XLSX.writeFile(wb, fname);
    return { ok: true, filename: fname };
  }

  // Offline CSV fallback
  const fallbackRows = sheetMatches.length ? sheetMatches : sheetPlayers;
  const headers = Object.keys(fallbackRows[0] || { 'Thông báo': 'Trống' });
  const csv = [
    headers.map(escapeCsvCell).join(','),
    ...fallbackRows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
  ].join('\r\n');
  const fname = `QuanLy_${slug}_${dateTag}.csv`;
  downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), fname);
  return { ok: true, filename: fname };
}
