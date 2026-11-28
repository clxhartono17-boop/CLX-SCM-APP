import { google, type sheets_v4 } from 'googleapis';
import { applyRoleBaselinePermissions, formatSheetFlag, parseSheetFlag } from './rbac';
import {
  aggregateDbPoRecords,
  applyGoodsReceiptToStock,
  calculatePoLineTotal,
  calculateStockStatus,
  computeDashboardSummary,
  computeVendorDynamicMetrics,
} from './scmRules';
import { createInitialSeedStore, type ScmMemoryStore } from './seedData';
import type {
  AuthUser,
  DashboardSummary,
  DbPoRecord,
  GaReadinessRecord,
  GoodsReceiptRecord,
  KategoriKebutuhan,
  LogisticRecord,
  MasterDropdown,
  MasterItem,
  MasterSowItem,
  OtorisasiRecord,
  ProcurementRecord,
  QuerySite,
  SpkRecord,
  StockRecord,
  VendorRecord,
} from './types';

function getGoogleSheetsCredentials() {
  const stripQuotes = (s: string | undefined) =>
    (s ?? '').trim().replace(/^["']|["']$/g, '').trim();

  let sheetId = stripQuotes(process.env.GOOGLE_SHEET_ID);
  // Support users pasting a full Google Sheets URL instead of just the ID
  const urlMatch = sheetId.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch) {
    sheetId = urlMatch[1];
  }

  let clientEmail = stripQuotes(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL);
  let rawPrivateKey = stripQuotes(process.env.GOOGLE_PRIVATE_KEY);

  // Support users pasting the full Service Account JSON into GOOGLE_PRIVATE_KEY
  if (rawPrivateKey.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawPrivateKey) as {
        private_key?: string;
        client_email?: string;
      };
      if (parsed.private_key) rawPrivateKey = parsed.private_key;
      if (!clientEmail && parsed.client_email) clientEmail = parsed.client_email;
    } catch {
      // Keep raw value to report PEM format error cleanly
    }
  }

  if (!sheetId || !clientEmail || !rawPrivateKey) {
    return null;
  }

  const privateKey = rawPrivateKey
    .replace(/\\r\\n/g, '\n')
    .replace(/\\\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r/g, '');
  return { sheetId, clientEmail, privateKey };
}

export function classifyGoogleSheetsError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();

  if (
    lower.includes('api has not been used') ||
    lower.includes('accessnotconfigured') ||
    lower.includes('service_disabled') ||
    lower.includes('has not been enabled')
  ) {
    return 'Google Sheets API belum diaktifkan di project Google Cloud Anda. Aktifkan "Google Sheets API" di Google Cloud Console.';
  }
  if (lower.includes('permission') || lower.includes('403') || lower.includes('caller does not have')) {
    return 'Akses ke Google Sheet ditolak (403). Pastikan Google Sheet sudah dibagikan (Share sebagai Editor) ke email Service Account.';
  }
  if (lower.includes('requested entity was not found') || lower.includes('404')) {
    return 'Google Sheet tidak ditemukan (404). Periksa kembali nilai GOOGLE_SHEET_ID Anda.';
  }
  if (lower.includes('unable to parse range')) {
    return "Tab 'Otorisasi' tidak ditemukan di Google Sheet. Pastikan nama tab persis 'Otorisasi'.";
  }
  if (
    lower.includes('pem') ||
    lower.includes('private key') ||
    lower.includes('decoder') ||
    lower.includes('unsupported') ||
    lower.includes('invalid_grant')
  ) {
    return 'Format GOOGLE_PRIVATE_KEY atau GOOGLE_SERVICE_ACCOUNT_EMAIL tidak valid. Pastikan private key berformat PEM lengkap (-----BEGIN PRIVATE KEY-----).';
  }
  return `Koneksi Google Sheets gagal: ${msg.slice(0, 160)}`;
}

export function isGoogleSheetsConfigured(): boolean {
  return getGoogleSheetsCredentials() !== null;
}

let cachedSheetsClient: { client: sheets_v4.Sheets; sheetId: string } | null = null;

function getSheetsClient(): { client: sheets_v4.Sheets; sheetId: string } | null {
  const creds = getGoogleSheetsCredentials();
  if (!creds) return null;
  if (cachedSheetsClient && cachedSheetsClient.sheetId === creds.sheetId) {
    return cachedSheetsClient;
  }
  const auth = new google.auth.JWT({
    email: creds.clientEmail,
    key: creds.privateKey,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const client = google.sheets({ version: 'v4', auth });
  cachedSheetsClient = { client, sheetId: creds.sheetId };
  return cachedSheetsClient;
}

function parseNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '')
    .replace(/[^0-9.-]/g, '')
    .trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseSheetDate(val: unknown): string {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (/^\d{4,6}$/.test(s)) {
    const serial = Number(s);
    if (serial > 20000 && serial < 100000) {
      const ms = Date.UTC(1899, 11, 30) + serial * 86400000;
      return new Date(ms).toISOString().slice(0, 10);
    }
  }
  return s;
}

function headerIndexMap(headers: string[]): Map<string, number> {
  const map = new Map<string, number>();
  headers.forEach((h, i) => {
    map.set(h.trim().toLowerCase(), i);
  });
  return map;
}

function colVal(row: string[], map: Map<string, number>, ...candidates: string[]): string {
  for (const name of candidates) {
    const idx = map.get(name.toLowerCase());
    if (idx !== undefined && row[idx] !== undefined) {
      return String(row[idx]).trim();
    }
  }
  return '';
}

async function readSheetValues(range: string): Promise<string[][]> {
  const ctx = getSheetsClient();
  if (!ctx) return [];
  const res = await ctx.client.spreadsheets.values.get({
    spreadsheetId: ctx.sheetId,
    range,
    valueRenderOption: 'UNFORMATTED_VALUE',
  });
  return (res.data.values ?? []).map((row) => row.map((cell) => String(cell ?? '')));
}

async function readSheetFormulas(range: string): Promise<string[][]> {
  const ctx = getSheetsClient();
  if (!ctx) return [];
  const res = await ctx.client.spreadsheets.values.get({
    spreadsheetId: ctx.sheetId,
    range,
    valueRenderOption: 'FORMULA',
  });
  return (res.data.values ?? []).map((row) => row.map((cell) => String(cell ?? '')));
}

async function appendSheetRow(tabRange: string, values: Array<string | number>): Promise<void> {
  const ctx = getSheetsClient();
  if (!ctx) return;
  await ctx.client.spreadsheets.values.append({
    spreadsheetId: ctx.sheetId,
    range: tabRange,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: [values] },
  });
}

/**
 * Updates a specific 1-indexed row in Google Sheets while preserving any existing formula cells (=...)
 */
async function updateSheetRowSafe(
  tabName: string,
  rowNumber1Based: number,
  endColLetter: string,
  values: Array<string | number | null>
): Promise<void> {
  const ctx = getSheetsClient();
  if (!ctx) return;
  const range = `'${tabName}'!A${rowNumber1Based}:${endColLetter}${rowNumber1Based}`;
  const existingFormulas = (await readSheetFormulas(range))[0] ?? [];

  const merged = values.map((val, idx) => {
    const currentFormula = existingFormulas[idx];
    if (typeof currentFormula === 'string' && currentFormula.trim().startsWith('=')) {
      return currentFormula;
    }
    return val === null ? (existingFormulas[idx] ?? '') : val;
  });

  await ctx.client.spreadsheets.values.update({
    spreadsheetId: ctx.sheetId,
    range,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [merged] },
  });
}

async function readSheetValuesOptional(range: string): Promise<string[][]> {
  try {
    return await readSheetValues(range);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
    if (msg.includes('unable to parse range')) {
      return [];
    }
    throw err;
  }
}

export function parseOtorisasiRows(
  rows: string[][],
  includePasswords = false
): OtorisasiRecord[] {
  if (rows.length < 2) return [];

  const normHeader = (h: string) =>
    h
      .replace(/\s+/g, ' ')
      .replace(/\s*[\/-]\s*/g, '/')
      .trim()
      .toLowerCase();

  // Detect if Row 2 is a subheader row (e.g., Row 1 merged "Hak Akses", Row 2 "SCM", "GA", ...)
  const row0 = rows[0] ?? [];
  const row1 = rows[1] ?? [];
  const row1Email = (row1[1] ?? '').trim();
  const row1HasSubheaders =
    !row1Email.includes('@') &&
    row1.slice(5).some((cell) => {
      const c = cell.trim().toLowerCase();
      return (
        c.includes('scm') ||
        c.includes('procurement') ||
        c.includes('logistic') ||
        c === 'ga' ||
        c === 'vm' ||
        c.includes('general') ||
        c.includes('div') ||
        c.includes('approval') ||
        c.includes('configuration')
      );
    });

  const colCount = Math.max(row0.length, row1.length, 10);
  let lastMain = '';
  const headerRow: string[] = [];
  for (let idx = 0; idx < colCount; idx++) {
    const rawMain = (row0[idx] ?? '').trim();
    if (rawMain) {
      lastMain = rawMain;
    }
    if (row1HasSubheaders) {
      const sub = (row1[idx] ?? '').trim();
      const effectiveMain = rawMain || (idx >= 5 ? lastMain : '');
      if (sub && effectiveMain && !sub.toLowerCase().includes(effectiveMain.toLowerCase())) {
        headerRow.push(`${effectiveMain}/${sub}`);
      } else {
        headerRow.push(sub || rawMain);
      }
    } else {
      headerRow.push(rawMain);
    }
  }

  const headers = new Map<string, number>();
  headerRow.forEach((h, i) => {
    const normalized = normHeader(h);
    if (normalized) headers.set(normalized, i);
  });

  const getCell = (row: string[], fallbackIdx: number, ...aliases: string[]): string => {
    for (const alias of aliases) {
      const norm = normHeader(alias);
      const exactIdx = headers.get(norm);
      if (exactIdx !== undefined && row[exactIdx] !== undefined) {
        return String(row[exactIdx]).trim();
      }
      // Partial suffix match (e.g., "scm" matches "hak akses/scm" or "hak akses - scm")
      for (const [hdrName, hdrIdx] of headers.entries()) {
        if (hdrName.endsWith(`/${norm}`) || hdrName === norm) {
          return String(row[hdrIdx] ?? '').trim();
        }
      }
    }
    if (fallbackIdx < 0) return '';
    return String(row[fallbackIdx] ?? '').trim();
  };

  const dataStartRow = row1HasSubheaders ? 2 : 1;

  return rows
    .slice(dataStartRow)
    .filter((r) => {
      const email = getCell(r, 1, 'Email', 'E-mail');
      const userName = getCell(r, 2, 'User Name', 'Username', 'Nama');
      return Boolean(email || userName);
    })
    .map((r, idx) => {
      const role = getCell(r, 3, 'Role', 'Jabatan');
      const rawScm = getCell(r, 5, 'Hak Akses - SCM', 'Hak Akses/SCM', 'Hak Akses/SCM Div', 'SCM', 'SCM Dept');
      const rawGa = getCell(r, 6, 'Hak Akses - GA', 'Hak Akses/GA', 'Hak Akses/General', 'GA', 'GA Dept', 'General');
      const rawProcurement = getCell(r, 7, 'Hak Akses - Procurement', 'Hak Akses/Procurement', 'Procurement', 'Procurement Dept');
      const rawVm = getCell(r, 8, 'Hak Akses - VM', 'Hak Akses/VM', 'VM', 'VM Dept', 'Vendor Management');
      const rawLogistic = getCell(r, 9, 'Hak Akses - Logistic', 'Hak Akses/Logistic', 'Logistic', 'Logistic Dept', 'Logistik');

      const rawApprovalCoo = getCell(r, -1, 'Hak Akses - Approval COO', 'Hak Akses/Approval COO', 'Approval COO');
      const rawApprovalCfo = getCell(r, -1, 'Hak Akses - Approval CFO', 'Hak Akses/Approval CFO', 'Approval CFO');
      const rawConfig = getCell(r, -1, 'Hak Akses - Configuration', 'Hak Akses/Configuration', 'Configuration');

      const rawFlagsEmpty = [rawScm, rawGa, rawProcurement, rawVm, rawLogistic].every((f) => f === '');
      const parsedPerms = {
        scm: parseSheetFlag(rawScm),
        ga: parseSheetFlag(rawGa),
        procurement: parseSheetFlag(rawProcurement),
        vm: parseSheetFlag(rawVm),
        logistic: parseSheetFlag(rawLogistic),
        ...(rawApprovalCoo !== '' ? { approvalCOO: parseSheetFlag(rawApprovalCoo) } : {}),
        ...(rawApprovalCfo !== '' ? { approvalCFO: parseSheetFlag(rawApprovalCfo) } : {}),
        ...(rawConfig !== '' ? { configuration: parseSheetFlag(rawConfig) } : {}),
      };

      return {
        no: parseNumber(getCell(r, 0, 'No')) || idx + 1,
        email: getCell(r, 1, 'Email', 'E-mail'),
        userName: getCell(r, 2, 'User Name', 'Username', 'Nama'),
        role,
        password: includePasswords ? getCell(r, 4, 'Password', 'Pass') : undefined,
        permissions: applyRoleBaselinePermissions(role, parsedPerms, rawFlagsEmpty),
      };
    });
}

// Singleton in-memory store used when Google Sheets env vars are not configured
const memoryStore: ScmMemoryStore = createInitialSeedStore();

export const scmRepo = {
  isLiveSheets(): boolean {
    return isGoogleSheetsConfigured();
  },

  async getOtorisasiUsers(includePasswords = false): Promise<OtorisasiRecord[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.otorisasi.map((u) => ({
        ...u,
        password: includePasswords ? u.password : undefined,
      }));
    }

    const rows = await readSheetValues('Otorisasi!A1:Z50');
    return parseOtorisasiRows(rows, includePasswords);
  },

  async upsertOtorisasiUser(input: OtorisasiRecord & { passwordHash?: string }): Promise<AuthUser> {
    if (!isGoogleSheetsConfigured()) {
      const idx = memoryStore.otorisasi.findIndex(
        (u) => u.email.toLowerCase() === input.email.toLowerCase()
      );
      if (idx >= 0) {
        const existing = memoryStore.otorisasi[idx];
        memoryStore.otorisasi[idx] = {
          ...existing,
          userName: input.userName,
          role: input.role,
          permissions: input.permissions,
          password: input.passwordHash ?? existing.password,
        };
      } else {
        memoryStore.otorisasi.push({
          no: memoryStore.otorisasi.length + 1,
          email: input.email,
          userName: input.userName,
          role: input.role,
          password: input.passwordHash,
          permissions: input.permissions,
        });
      }
      return {
        no: idx >= 0 ? memoryStore.otorisasi[idx].no : memoryStore.otorisasi.length,
        email: input.email,
        userName: input.userName,
        role: input.role,
        permissions: input.permissions,
      };
    }

    const rows = await readSheetValues('Otorisasi!A1:Z50');
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map();
    let matchRowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      const emailCell = colVal(rows[i], headers, 'Email', 'E-mail') || String(rows[i][1] ?? '').trim();
      if (emailCell.toLowerCase() === input.email.toLowerCase()) {
        matchRowIndex = i + 1;
        break;
      }
    }

    const rowArray = [
      input.no || rows.length,
      input.email,
      input.userName,
      input.role,
      input.passwordHash ?? null,
      formatSheetFlag(input.permissions.scm),
      formatSheetFlag(input.permissions.ga),
      formatSheetFlag(input.permissions.procurement),
      formatSheetFlag(input.permissions.vm),
      formatSheetFlag(input.permissions.logistic),
    ];

    if (matchRowIndex > 1) {
      await updateSheetRowSafe('Otorisasi', matchRowIndex, 'J', rowArray);
    } else {
      await appendSheetRow('Otorisasi!A1:J50', rowArray.map((v) => v ?? ''));
    }

    return {
      no: Number(rowArray[0]),
      email: input.email,
      userName: input.userName,
      role: input.role,
      permissions: input.permissions,
    };
  },

  async getQuerySites(): Promise<QuerySite[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.querySites;
    }
    const [mainRows, axRows] = await Promise.all([
      readSheetValuesOptional('Query!A1:AR3676'),
      readSheetValuesOptional('Query!AX1:AX3676'),
    ]);
    if (mainRows.length < 2) return [];
    const headers = headerIndexMap(mainRows[0]);
    const sites: QuerySite[] = [];
    for (let i = 1; i < mainRows.length; i++) {
      const r = mainRows[i];
      const axSiteId = (axRows[i]?.[0] ?? '').trim();
      const siteId = axSiteId || colVal(r, headers, 'Site ID');
      if (!siteId) continue;
      sites.push({
        siteId,
        epcName: colVal(r, headers, 'EPC Name'),
        chargingType: colVal(r, headers, 'Charging Type'),
        projectStatus: colVal(r, headers, 'Project Status'),
        locationName: colVal(r, headers, 'Project / Location Name', 'Location Name'),
        address: colVal(r, headers, 'Address'),
        googleMapUrl: colVal(r, headers, 'Google Map URL', 'Google Maps URL', 'Link Maps'),
        province: colVal(r, headers, 'Province'),
        city: colVal(r, headers, 'City'),
        bdPic: colVal(r, headers, 'BD PIC'),
        ssWoNumber: colVal(r, headers, 'SS WO number', 'SS WO Number'),
        consWoNumber: colVal(r, headers, 'Cons WO number', 'Cons WO Number'),
      });
    }
    return sites;
  },

  async getMasterSow(): Promise<MasterSowItem[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.masterSow;
    }
    const rows = await readSheetValuesOptional("'Master SOW'!A1:D200");
    if (rows.length < 2) return memoryStore.masterSow;
    const headers = headerIndexMap(rows[0]);
    return rows
      .slice(1)
      .filter((r) => Boolean(colVal(r, headers, 'Kode Pekerjaan')))
      .map((r, idx) => ({
        kodePekerjaan: colVal(r, headers, 'Kode Pekerjaan'),
        no: parseNumber(colVal(r, headers, 'No')) || idx + 1,
        deskripsiPekerjaan: colVal(r, headers, 'Deskripsi Pekerjaan', 'Uraian Pekerjaan'),
        targetPenyelesaian: colVal(r, headers, 'Target Penyelesaian'),
      }));
  },

  async getMasterItems(): Promise<MasterItem[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.masterItems;
    }
    const rows = await readSheetValuesOptional("'Master Item'!A1:G49");
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    return rows
      .slice(1)
      .filter((r) => Boolean(colVal(r, headers, 'Material Code')))
      .map((r) => {
        const rawCat = colVal(r, headers, 'Category');
        const category: KategoriKebutuhan =
          rawCat.toUpperCase() === 'GA' ? 'GA' : 'Material Project';
        return {
          materialCode: colVal(r, headers, 'Material Code'),
          materialName: colVal(r, headers, 'Material Name'),
          spec: colVal(r, headers, 'Spec'),
          uom: colVal(r, headers, 'Uom', 'UoM'),
          type: colVal(r, headers, 'Type'),
          price: parseNumber(colVal(r, headers, 'Price')),
          category,
        };
      });
  },

  async getMasterDropdown(): Promise<MasterDropdown> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.masterDropdown;
    }
    const rows = await readSheetValuesOptional("'Master Dropdown'!A1:H50");
    if (rows.length < 2) return memoryStore.masterDropdown;
    const headers = headerIndexMap(rows[0]);
    const collect = (colName: string): string[] => {
      const idx = headers.get(colName.toLowerCase());
      if (idx === undefined) return [];
      const set = new Set<string>();
      for (let i = 1; i < rows.length; i++) {
        const val = (rows[i]?.[idx] ?? '').trim();
        if (val) set.add(val);
      }
      return Array.from(set);
    };
    return {
      mitra: collect('Mitra'),
      noTlpn: collect('No. Tlpn'),
      chargerType: collect('Charger Type'),
      epcName: collect('EPC Name'),
      masterSow: collect('Master SOW'),
      expedition: collect('Expedition'),
      projectName: collect('Project Name'),
      termin: collect('Termin'),
    };
  },

  async getVendors(): Promise<VendorRecord[]> {
    const [spks, procurements] = await Promise.all([this.getSpks(), this.getProcurements()]);
    if (!isGoogleSheetsConfigured()) {
      return computeVendorDynamicMetrics(memoryStore.vendors, spks, procurements);
    }
    const rows = await readSheetValuesOptional("'Vendor Management'!A1:L");
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    const list: VendorRecord[] = rows
      .slice(1)
      .filter((r) => Boolean(colVal(r, headers, 'ID Vendor', 'Nama Vendor')))
      .map((r) => ({
        idVendor: colVal(r, headers, 'ID Vendor'),
        namaVendor: colVal(r, headers, 'Nama Vendor'),
        kategori: colVal(r, headers, 'Kategori'),
        pic: colVal(r, headers, 'PIC'),
        noTelp: colVal(r, headers, 'No. Telp'),
        email: colVal(r, headers, 'Email'),
        statusKontrak: (colVal(r, headers, 'Status Kontrak') as VendorRecord['statusKontrak']) || 'Aktif',
        tglBerakhirKontrak: colVal(r, headers, 'Tgl Berakhir Kontrak'),
        totalSpkAktif: parseNumber(colVal(r, headers, 'Total SPK Aktif')),
        totalNilaiPo: parseNumber(colVal(r, headers, 'Total Nilai PO')),
        ratingSla: parseNumber(colVal(r, headers, 'Rating SLA')) || 4.5,
        catatan: colVal(r, headers, 'Catatan'),
      }));
    return computeVendorDynamicMetrics(list, spks, procurements);
  },

  async saveVendor(vendor: VendorRecord, isEdit: boolean): Promise<VendorRecord> {
    if (!isGoogleSheetsConfigured()) {
      const idx = memoryStore.vendors.findIndex((v) => v.idVendor === vendor.idVendor);
      if (idx >= 0) {
        memoryStore.vendors[idx] = vendor;
      } else {
        memoryStore.vendors.unshift(vendor);
      }
      return vendor;
    }

    const rows = await readSheetValuesOptional("'Vendor Management'!A1:L");
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map();
    const rowPayload: Array<string | number | null> = [
      vendor.idVendor,
      vendor.namaVendor,
      vendor.kategori,
      vendor.pic,
      vendor.noTelp,
      vendor.email,
      vendor.statusKontrak,
      vendor.tglBerakhirKontrak,
      null, // Preserve formula Total SPK Aktif
      null, // Preserve formula Total Nilai PO
      vendor.ratingSla,
      vendor.catatan,
    ];

    if (isEdit) {
      let rowNum = -1;
      for (let i = 1; i < rows.length; i++) {
        if (colVal(rows[i], headers, 'ID Vendor') === vendor.idVendor) {
          rowNum = i + 1;
          break;
        }
      }
      if (rowNum > 1) {
        await updateSheetRowSafe('Vendor Management', rowNum, 'L', rowPayload);
        return vendor;
      }
    }

    await appendSheetRow("'Vendor Management'!A1:L", rowPayload.map((v) => v ?? ''));
    return vendor;
  },

  async getSpks(): Promise<SpkRecord[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.spks;
    }
    const rows = await readSheetValuesOptional("'SPK Management'!A1:V");
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    return rows
      .slice(1)
      .filter((r) => Boolean(colVal(r, headers, 'No. SPK')))
      .map((r) => ({
        noSpk: colVal(r, headers, 'No. SPK'),
        tglSpk: parseSheetDate(colVal(r, headers, 'Tgl SPK')),
        tipeSpk: (colVal(r, headers, 'Tipe SPK') as SpkRecord['tipeSpk']) || 'Cons',
        siteId: colVal(r, headers, 'Site ID'),
        noWoCustomer: colVal(r, headers, 'No. WO Customer'),
        namaLokasi: colVal(r, headers, 'Nama Lokasi'),
        tipeCharger: colVal(r, headers, 'Tipe Charger'),
        epcName: colVal(r, headers, 'EPC Name'),
        mitra: colVal(r, headers, 'Mitra'),
        nilaiSpk: parseNumber(colVal(r, headers, 'Nilai SPK/BOQ')),
        approvalCso: (colVal(r, headers, 'Approval CSO') as SpkRecord['approvalCso']) || 'Pending',
        statusSpk: (colVal(r, headers, 'Status SPK') as SpkRecord['statusSpk']) || 'Draft',
        catatan: colVal(r, headers, 'Catatan'),
        linkPdf: colVal(r, headers, 'Link PDF'),
        metodeSpk: (colVal(r, headers, 'Metode SPK') as SpkRecord['metodeSpk']) || 'N/A',
        proyek: colVal(r, headers, 'Proyek'),
        wilayah: colVal(r, headers, 'Wilayah / Provinsi', 'Wilayah'),
        jenisSow: colVal(r, headers, 'Jenis SOW'),
        kontakMitra: colVal(r, headers, 'Kontak Mitra'),
        kontakClx: colVal(r, headers, 'Kontak CLX'),
        picSite: colVal(r, headers, 'PIC Site'),
        linkMaps: colVal(r, headers, 'Link Maps'),
      }));
  },

  async saveSpk(spk: SpkRecord, isEdit: boolean): Promise<SpkRecord> {
    if (!isGoogleSheetsConfigured()) {
      const idx = memoryStore.spks.findIndex((s) => s.noSpk === spk.noSpk);
      if (idx >= 0) {
        memoryStore.spks[idx] = spk;
      } else {
        memoryStore.spks.unshift(spk);
      }
      return spk;
    }

    const rowPayload: Array<string | number | null> = [
      spk.noSpk,
      spk.tglSpk,
      spk.tipeSpk,
      spk.siteId,
      spk.noWoCustomer,
      spk.namaLokasi,
      spk.tipeCharger,
      spk.epcName,
      spk.mitra,
      spk.nilaiSpk,
      spk.approvalCso,
      spk.statusSpk,
      spk.catatan,
      spk.linkPdf,
      spk.metodeSpk,
      spk.proyek ?? '',
      spk.wilayah ?? '',
      spk.jenisSow ?? '',
      spk.kontakMitra ?? '',
      spk.kontakClx ?? '',
      spk.picSite ?? '',
      spk.linkMaps ?? '',
    ];

    if (isEdit) {
      const rows = await readSheetValuesOptional("'SPK Management'!A1:V");
      const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map();
      for (let i = 1; i < rows.length; i++) {
        if (colVal(rows[i], headers, 'No. SPK') === spk.noSpk) {
          await updateSheetRowSafe('SPK Management', i + 1, 'V', rowPayload);
          return spk;
        }
      }
    }

    await appendSheetRow("'SPK Management'!A1:V", rowPayload.map((v) => v ?? ''));
    return spk;
  },

  async getProcurements(): Promise<ProcurementRecord[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.procurements;
    }
    const rows = await readSheetValuesOptional('Procurement!A1:T');
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    return rows
      .slice(1)
      .filter((r) => Boolean(colVal(r, headers, 'No. PO')))
      .map((r, idx) => {
        const qty = parseNumber(colVal(r, headers, 'Qty'));
        const hargaSatuan = parseNumber(colVal(r, headers, 'Harga Satuan'));
        const totalHarga =
          parseNumber(colVal(r, headers, 'Total Harga')) || calculatePoLineTotal(qty, hargaSatuan);
        return {
          id: colVal(r, headers, 'ID') || `PRC-${idx + 1}`,
          noPo: colVal(r, headers, 'No. PO'),
          tglPo: colVal(r, headers, 'Tgl PO'),
          noSpk: colVal(r, headers, 'No. SPK'),
          siteId: colVal(r, headers, 'Site ID'),
          namaLokasi: colVal(r, headers, 'Nama Lokasi'),
          metodeSpk: (colVal(r, headers, 'Metode SPK') as ProcurementRecord['metodeSpk']) || 'Mandiri',
          vendor: colVal(r, headers, 'Vendor', 'Mitra'),
          kategoriKebutuhan:
            colVal(r, headers, 'Kategori Kebutuhan') === 'GA' ? 'GA' : 'Material Project',
          kodeMaterial: colVal(r, headers, 'Kode Material'),
          namaMaterial: colVal(r, headers, 'Nama Material'),
          spec: colVal(r, headers, 'Spec'),
          uom: colVal(r, headers, 'UoM', 'Uom'),
          qty,
          hargaSatuan,
          totalHarga,
          termin: colVal(r, headers, 'Termin'),
          approvalCfo:
            (colVal(r, headers, 'Approval CFO') as ProcurementRecord['approvalCfo']) || 'Pending',
          statusPengadaan:
            (colVal(r, headers, 'Status Pengadaan') as ProcurementRecord['statusPengadaan']) ||
            'Diajukan',
          catatan: colVal(r, headers, 'Catatan'),
        };
      });
  },

  async addProcurement(item: ProcurementRecord): Promise<ProcurementRecord> {
    if (!isGoogleSheetsConfigured()) {
      memoryStore.procurements.unshift(item);
      return item;
    }
    await appendSheetRow('Procurement!A1:T', [
      item.id,
      item.noPo,
      item.tglPo,
      item.noSpk,
      item.siteId,
      item.namaLokasi,
      item.metodeSpk,
      item.vendor,
      item.kategoriKebutuhan,
      item.kodeMaterial,
      item.namaMaterial,
      item.spec,
      item.uom,
      item.qty,
      item.hargaSatuan,
      item.totalHarga,
      item.termin,
      item.approvalCfo,
      item.statusPengadaan,
      item.catatan,
    ]);
    return item;
  },

  async getDbPos(): Promise<DbPoRecord[]> {
    const procurements = await this.getProcurements();
    if (!isGoogleSheetsConfigured()) {
      const metaMap = new Map(Object.entries(memoryStore.dbPoMeta));
      return aggregateDbPoRecords(procurements, metaMap);
    }

    const rows = await readSheetValuesOptional("'DB PO'!A1:P");
    const metaMap = new Map<string, Partial<DbPoRecord>>();
    if (rows.length >= 2) {
      const headers = headerIndexMap(rows[0]);
      for (const r of rows.slice(1)) {
        const noPo = colVal(r, headers, 'No. PO');
        if (!noPo) continue;
        metaMap.set(noPo, {
          approvalCfo: (colVal(r, headers, 'Approval CFO') as DbPoRecord['approvalCfo']) || 'Pending',
          statusPo: (colVal(r, headers, 'Status PO') as DbPoRecord['statusPo']) || 'Open',
          linkPdfPo: colVal(r, headers, 'Link PDF PO'),
          catatan: colVal(r, headers, 'Catatan'),
        });
      }
    }
    return aggregateDbPoRecords(procurements, metaMap);
  },

  async updateDbPoMeta(
    noPo: string,
    patch: Partial<Pick<DbPoRecord, 'statusPo' | 'linkPdfPo' | 'approvalCfo' | 'catatan'>>
  ): Promise<void> {
    if (!isGoogleSheetsConfigured()) {
      memoryStore.dbPoMeta[noPo] = { ...memoryStore.dbPoMeta[noPo], ...patch };
      if (patch.approvalCfo) {
        memoryStore.procurements = memoryStore.procurements.map((p) =>
          p.noPo === noPo
            ? {
                ...p,
                approvalCfo: patch.approvalCfo!,
                statusPengadaan:
                  patch.approvalCfo === 'Approved'
                    ? 'Disetujui'
                    : patch.approvalCfo === 'Rejected'
                      ? 'Ditolak'
                      : p.statusPengadaan,
              }
            : p
        );
      }
      return;
    }

    const dbPos = await this.getDbPos();
    const current = dbPos.find((d) => d.noPo === noPo);
    if (!current) return;

    const rows = await readSheetValuesOptional("'DB PO'!A1:P");
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map();
    const rowPayload: Array<string | number | null> = [
      current.noPo,
      current.tglPo,
      current.noSpk,
      current.siteId,
      current.namaLokasi,
      current.vendor,
      current.kategoriKebutuhan,
      null, // Formula Total Item
      null, // Formula Total Nilai PO
      null, // Formula PPN 11%
      null, // Formula Grand Total
      current.termin,
      patch.approvalCfo ?? current.approvalCfo,
      patch.statusPo ?? current.statusPo,
      patch.linkPdfPo ?? current.linkPdfPo,
      patch.catatan ?? current.catatan,
    ];

    for (let i = 1; i < rows.length; i++) {
      if (colVal(rows[i], headers, 'No. PO') === noPo) {
        await updateSheetRowSafe('DB PO', i + 1, 'P', rowPayload);
        return;
      }
    }
    await appendSheetRow("'DB PO'!A1:P", rowPayload.map((v) => v ?? ''));
  },

  async getGaReadiness(): Promise<GaReadinessRecord[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.gaReadiness;
    }
    const rows = await readSheetValuesOptional("'GA & Site Readiness'!A1:L");
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    return rows
      .slice(1)
      .filter((r) => Boolean(colVal(r, headers, 'Site ID')))
      .map((r, idx) => ({
        no: parseNumber(colVal(r, headers, 'No')) || idx + 1,
        siteId: colVal(r, headers, 'Site ID'),
        namaLokasi: colVal(r, headers, 'Nama Lokasi'),
        kotaProvinsi: colVal(r, headers, 'Kota/Provinsi'),
        bdPic: colVal(r, headers, 'BD PIC'),
        statusIzinLandlord:
          (colVal(r, headers, 'Status Izin Landlord') as GaReadinessRecord['statusIzinLandlord']) ||
          'Belum Mulai',
        statusSik:
          (colVal(r, headers, 'Status SIK') as GaReadinessRecord['statusSik']) || 'Belum Mulai',
        statusNidiSloBpujl:
          (colVal(r, headers, 'Status NIDI/SLO/BPUJL') as GaReadinessRecord['statusNidiSloBpujl']) ||
          'Belum Mulai',
        kesiapanK3:
          (colVal(r, headers, 'Kesiapan K3 & Operasional') as GaReadinessRecord['kesiapanK3']) ||
          'Belum Mulai',
        targetSelesai: colVal(r, headers, 'Target Selesai'),
        statusKesiapanGa:
          (colVal(r, headers, 'Status Kesiapan GA') as GaReadinessRecord['statusKesiapanGa']) ||
          'In Progress',
        catatan: colVal(r, headers, 'Catatan'),
      }));
  },

  async saveGaReadiness(record: GaReadinessRecord, isEdit: boolean): Promise<GaReadinessRecord> {
    if (!isGoogleSheetsConfigured()) {
      const idx = memoryStore.gaReadiness.findIndex((g) => g.siteId === record.siteId);
      if (idx >= 0) {
        memoryStore.gaReadiness[idx] = record;
      } else {
        memoryStore.gaReadiness.unshift({ ...record, no: memoryStore.gaReadiness.length + 1 });
      }
      return record;
    }

    const rows = await readSheetValuesOptional("'GA & Site Readiness'!A1:L");
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map();
    const rowPayload: Array<string | number | null> = [
      record.no || rows.length,
      record.siteId,
      record.namaLokasi,
      record.kotaProvinsi,
      record.bdPic,
      record.statusIzinLandlord,
      record.statusSik,
      record.statusNidiSloBpujl,
      record.kesiapanK3,
      record.targetSelesai,
      record.statusKesiapanGa,
      record.catatan,
    ];

    if (isEdit) {
      for (let i = 1; i < rows.length; i++) {
        if (colVal(rows[i], headers, 'Site ID') === record.siteId) {
          await updateSheetRowSafe('GA & Site Readiness', i + 1, 'L', rowPayload);
          return record;
        }
      }
    }

    await appendSheetRow("'GA & Site Readiness'!A1:L", rowPayload.map((v) => v ?? ''));
    return record;
  },

  async getLogistics(): Promise<LogisticRecord[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.logistics;
    }
    const rows = await readSheetValuesOptional("'Logistic & Delivery'!A1:S");
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    return rows
      .slice(1)
      .filter((r) => Boolean(colVal(r, headers, 'No. SPK', 'No. DO')))
      .map((r, idx) => ({
        id: colVal(r, headers, 'ID') || `LOG-${idx + 1}`,
        noDo: colVal(r, headers, 'No. DO'),
        noSpk: colVal(r, headers, 'No. SPK'),
        noPo: colVal(r, headers, 'No. PO'),
        siteId: colVal(r, headers, 'Site ID'),
        namaLokasi: colVal(r, headers, 'Nama Lokasi'),
        metodeSpk: (colVal(r, headers, 'Metode SPK') as LogisticRecord['metodeSpk']) || 'Mandiri',
        statusKewajibanKirim:
          (colVal(
            r,
            headers,
            'Status Kewajiban Kirim'
          ) as LogisticRecord['statusKewajibanKirim']) || 'Wajib Kirim (Mandiri)',
        ekspedisi: colVal(r, headers, 'Ekspedisi'),
        tglKirim: colVal(r, headers, 'Tgl Kirim'),
        estimasiTiba: colVal(r, headers, 'Estimasi Tiba'),
        tglTibaAktual: colVal(r, headers, 'Tgl Tiba Aktual'),
        statusPengiriman:
          (colVal(r, headers, 'Status Pengiriman') as LogisticRecord['statusPengiriman']) ||
          'Menunggu Pickup',
        penerimaDiSite: colVal(r, headers, 'Penerima di Site'),
        noResi: colVal(r, headers, 'No. Resi'),
        catatan: colVal(r, headers, 'Catatan'),
      }));
  },

  async saveLogistic(record: LogisticRecord, isEdit: boolean): Promise<LogisticRecord> {
    if (!isGoogleSheetsConfigured()) {
      const idx = memoryStore.logistics.findIndex((l) => l.id === record.id);
      if (idx >= 0) {
        memoryStore.logistics[idx] = record;
      } else {
        memoryStore.logistics.unshift(record);
      }
      return record;
    }

    const rowPayload: Array<string | number | null> = [
      record.id,
      record.noDo,
      record.noSpk,
      record.noPo,
      record.siteId,
      record.namaLokasi,
      record.metodeSpk,
      record.statusKewajibanKirim,
      record.ekspedisi,
      record.tglKirim,
      record.estimasiTiba,
      record.tglTibaAktual,
      record.statusPengiriman,
      record.penerimaDiSite,
      record.noResi,
      record.catatan,
    ];

    if (isEdit) {
      const rows = await readSheetValuesOptional("'Logistic & Delivery'!A1:S");
      const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map();
      for (let i = 1; i < rows.length; i++) {
        if (colVal(rows[i], headers, 'ID', 'No. DO') === record.id) {
          await updateSheetRowSafe('Logistic & Delivery', i + 1, 'S', rowPayload);
          return record;
        }
      }
    }

    await appendSheetRow("'Logistic & Delivery'!A1:S", rowPayload.map((v) => v ?? ''));
    return record;
  },

  async getGoodsReceipts(): Promise<GoodsReceiptRecord[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.goodsReceipts;
    }
    const rows = await readSheetValuesOptional("'Goods Receipt'!A1:Q");
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    return rows
      .slice(1)
      .filter((r) => Boolean(colVal(r, headers, 'No. GR')))
      .map((r, idx) => ({
        id: colVal(r, headers, 'ID') || `GR-${idx + 1}`,
        noGr: colVal(r, headers, 'No. GR'),
        tglGr: colVal(r, headers, 'Tgl GR'),
        noPo: colVal(r, headers, 'No. PO'),
        noDo: colVal(r, headers, 'No. DO'),
        noSpk: colVal(r, headers, 'No. SPK'),
        siteId: colVal(r, headers, 'Site ID'),
        namaLokasi: colVal(r, headers, 'Nama Lokasi'),
        kategoriKebutuhan:
          colVal(r, headers, 'Kategori Kebutuhan') === 'GA' ? 'GA' : 'Material Project',
        kodeMaterial: colVal(r, headers, 'Kode Material'),
        namaMaterial: colVal(r, headers, 'Nama Material'),
        uom: colVal(r, headers, 'UoM', 'Uom'),
        qtyPo: parseNumber(colVal(r, headers, 'Qty PO')),
        qtyDiterima: parseNumber(colVal(r, headers, 'Qty Diterima')),
        statusPenerimaan:
          (colVal(r, headers, 'Status Penerimaan') as GoodsReceiptRecord['statusPenerimaan']) ||
          'Pending QC',
        penerimaLogistik: colVal(r, headers, 'Penerima (Logistik)', 'Penerima Logistik'),
        catatan: colVal(r, headers, 'Catatan'),
      }));
  },

  async addGoodsReceipt(
    record: GoodsReceiptRecord,
    unitPrice: number,
    spec: string
  ): Promise<{ gr: GoodsReceiptRecord; stockTabUpdated: string | null }> {
    const [stockProject, stockGa] = await Promise.all([this.getStockProject(), this.getStockGa()]);
    const stockResult = applyGoodsReceiptToStock(record, unitPrice, spec, stockProject, stockGa);

    if (!isGoogleSheetsConfigured()) {
      memoryStore.goodsReceipts.unshift(record);
      memoryStore.stockProject = stockResult.updatedProject;
      memoryStore.stockGa = stockResult.updatedGa;
      return { gr: record, stockTabUpdated: stockResult.targetTab };
    }

    await appendSheetRow("'Goods Receipt'!A1:Q", [
      record.id,
      record.noGr,
      record.tglGr,
      record.noPo,
      record.noDo,
      record.noSpk,
      record.siteId,
      record.namaLokasi,
      record.kategoriKebutuhan,
      record.kodeMaterial,
      record.namaMaterial,
      record.uom,
      record.qtyPo,
      record.qtyDiterima,
      record.statusPenerimaan,
      record.penerimaLogistik,
      record.catatan,
    ]);

    if (stockResult.targetTab) {
      const targetList =
        stockResult.targetTab === 'Stock Management'
          ? stockResult.updatedProject
          : stockResult.updatedGa;
      const updatedItem = targetList.find((s) => s.kodeMaterial === record.kodeMaterial);
      if (updatedItem) {
        await this.upsertStockItem(stockResult.targetTab, updatedItem);
      }
    }

    return { gr: record, stockTabUpdated: stockResult.targetTab };
  },

  async getStockProject(): Promise<StockRecord[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.stockProject;
    }
    return this.readStockTab('Stock Management', 'Material Project');
  },

  async getStockGa(): Promise<StockRecord[]> {
    if (!isGoogleSheetsConfigured()) {
      return memoryStore.stockGa;
    }
    return this.readStockTab('Stock GA', 'GA');
  },

  async readStockTab(
    tabName: 'Stock Management' | 'Stock GA',
    defaultCategory: KategoriKebutuhan
  ): Promise<StockRecord[]> {
    const rows = await readSheetValuesOptional(`'${tabName}'!A1:K`);
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    return rows
      .slice(1)
      .filter((r) => Boolean(colVal(r, headers, 'Kode Material')))
      .map((r) => {
        const stokAwal = parseNumber(colVal(r, headers, 'Stok Awal'));
        const qtyMasuk = parseNumber(colVal(r, headers, 'Qty Masuk'));
        const qtyKeluar = parseNumber(colVal(r, headers, 'Qty Keluar'));
        const stokAkhir =
          parseNumber(colVal(r, headers, 'Stok Akhir')) ||
          Math.max(0, stokAwal + qtyMasuk - qtyKeluar);
        const minStok = parseNumber(colVal(r, headers, 'Min Stok')) || 5;
        const hargaSatuan = parseNumber(colVal(r, headers, 'Harga Satuan'));
        return {
          kodeMaterial: colVal(r, headers, 'Kode Material'),
          namaMaterial: colVal(r, headers, 'Nama Material'),
          spec: colVal(r, headers, 'Spec'),
          uom: colVal(r, headers, 'UoM', 'Uom'),
          kategori: defaultCategory,
          stokAwal,
          qtyMasuk,
          qtyKeluar,
          stokAkhir,
          minStok,
          hargaSatuan,
          nilaiStok: parseNumber(colVal(r, headers, 'Nilai Stok')) || stokAkhir * hargaSatuan,
          statusStok: calculateStockStatus(stokAkhir, minStok),
        };
      });
  },

  async upsertStockItem(
    tabName: 'Stock Management' | 'Stock GA',
    item: StockRecord
  ): Promise<StockRecord> {
    if (!isGoogleSheetsConfigured()) {
      const target =
        tabName === 'Stock Management' ? memoryStore.stockProject : memoryStore.stockGa;
      const idx = target.findIndex((s) => s.kodeMaterial === item.kodeMaterial);
      if (idx >= 0) {
        target[idx] = item;
      } else {
        target.unshift(item);
      }
      return item;
    }

    const rows = await readSheetValuesOptional(`'${tabName}'!A1:K`);
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map();
    const rowPayload: Array<string | number | null> = [
      item.kodeMaterial,
      item.namaMaterial,
      item.spec,
      item.uom,
      item.stokAwal,
      item.qtyMasuk,
      item.qtyKeluar,
      null, // Formula Stok Akhir
      item.minStok,
      item.hargaSatuan,
      null, // Formula Nilai Stok
    ];

    for (let i = 1; i < rows.length; i++) {
      if (colVal(rows[i], headers, 'Kode Material') === item.kodeMaterial) {
        await updateSheetRowSafe(tabName, i + 1, 'K', rowPayload);
        return item;
      }
    }
    await appendSheetRow(`'${tabName}'!A1:K`, rowPayload.map((v) => v ?? ''));
    return item;
  },

  async getDashboardSummary(): Promise<DashboardSummary> {
    const [sites, spks, procurements, logistics, goodsReceipts, stockProject, stockGa] =
      await Promise.all([
        this.getQuerySites(),
        this.getSpks(),
        this.getProcurements(),
        this.getLogistics(),
        this.getGoodsReceipts(),
        this.getStockProject(),
        this.getStockGa(),
      ]);
    return computeDashboardSummary({
      sites,
      spks,
      procurements,
      logistics,
      goodsReceipts,
      stockProject,
      stockGa,
    });
  },
};
