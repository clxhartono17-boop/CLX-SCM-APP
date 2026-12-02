import { google, type sheets_v4 } from 'googleapis';
import { applyRoleBaselinePermissions, formatSheetFlag, parseSheetFlag } from './rbac';
import {
  aggregateDbPoRecords,
  applyGoodsReceiptToStock,
  applyStockOpnameToStock,
  calculatePoLineTotal,
  calculateStockStatus,
  computeDashboardSummary,
  computeVendorDynamicMetrics,
  type StockOpnameInput,
} from './scmRules';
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
  StockOpnameRecord,
  StockRecord,
  VendorRecord,
} from './types';

function resolveRawCredentials() {
  const stripQuotes = (s: string | undefined) =>
    (s ?? '').trim().replace(/^["']|["']$/g, '').trim();

  let sheetId = stripQuotes(
    process.env.GOOGLE_SHEET_ID ||
      process.env.GOOGLE_SHEETS_ID ||
      process.env.GOOGLE_SPREADSHEET_ID
  );
  // Support users pasting a full Google Sheets URL instead of just the ID
  const urlMatch = sheetId.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch) {
    sheetId = urlMatch[1];
  }

  let clientEmail = stripQuotes(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || process.env.GOOGLE_CLIENT_EMAIL
  );
  let rawPrivateKey = stripQuotes(
    process.env.GOOGLE_PRIVATE_KEY ||
      process.env.GOOGLE_SERVICE_ACCOUNT_KEY ||
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON
  );

  // Support users pasting the full Service Account JSON into GOOGLE_PRIVATE_KEY or GOOGLE_SERVICE_ACCOUNT_JSON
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

  return { sheetId, clientEmail, rawPrivateKey };
}

export function getMissingGoogleSheetsEnvVars(): string[] {
  const { sheetId, clientEmail, rawPrivateKey } = resolveRawCredentials();
  const missing: string[] = [];
  if (!sheetId) missing.push('GOOGLE_SHEET_ID');
  if (!clientEmail) missing.push('GOOGLE_SERVICE_ACCOUNT_EMAIL');
  if (!rawPrivateKey) missing.push('GOOGLE_PRIVATE_KEY');
  return missing;
}

export function formatMissingGoogleSheetsEnvMessage(): string {
  const missing = getMissingGoogleSheetsEnvVars();
  const list = missing.length > 0 ? missing.join(', ') : 'GOOGLE_SHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY';
  return `Google Sheets belum dikonfigurasi. Variabel berikut belum terbaca di server: ${list}. Tambahkan di Environment Variables (jika menggunakan Vercel: Project Settings -> Environment Variables, lalu klik Redeploy).`;
}

function getGoogleSheetsCredentials() {
  const { sheetId, clientEmail, rawPrivateKey } = resolveRawCredentials();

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

  if (lower.includes('google sheets belum dikonfigurasi')) {
    return msg;
  }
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

function requireSheetsClient(): { client: sheets_v4.Sheets; sheetId: string } {
  const creds = getGoogleSheetsCredentials();
  if (!creds) {
    throw new Error(formatMissingGoogleSheetsEnvMessage());
  }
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

export function sanitizeSheetCellValue(value: string | number): string | number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  const str = String(value ?? '');
  if (!str || str.startsWith("'")) return str;
  const trimmed = str.trimStart();
  if (/^[=+\-@\t\r]/.test(str) || /^[=+\-@\t\r]/.test(trimmed)) {
    return `'${str}`;
  }
  return str;
}

function colIndexToLetter(index0Based: number): string {
  let n = index0Based + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result || 'A';
}

interface CacheEntry {
  expiresAt: number;
  rows: string[][];
}

const SHEET_READ_CACHE = new Map<string, CacheEntry>();
const DEFAULT_CACHE_TTL_MS = 15_000;
const QUERY_CACHE_TTL_MS = 60_000;

function getCacheTtlForRange(range: string): number {
  const lower = range.toLowerCase();
  if (lower.startsWith('query!') || lower.startsWith("'master")) {
    return QUERY_CACHE_TTL_MS;
  }
  return DEFAULT_CACHE_TTL_MS;
}

export function invalidateSheetCache(tabHint?: string): void {
  if (!tabHint) {
    SHEET_READ_CACHE.clear();
    return;
  }
  const normHint = tabHint.replace(/^'|'$/g, '').toLowerCase();
  for (const key of SHEET_READ_CACHE.keys()) {
    if (key.toLowerCase().includes(normHint)) {
      SHEET_READ_CACHE.delete(key);
    }
  }
}

async function readSheetValues(range: string, useCache = true): Promise<string[][]> {
  const cacheKey = `v:${range}`;
  if (useCache) {
    const hit = SHEET_READ_CACHE.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.rows;
    }
  }

  const ctx = requireSheetsClient();
  const res = await ctx.client.spreadsheets.values.get({
    spreadsheetId: ctx.sheetId,
    range,
    valueRenderOption: 'UNFORMATTED_VALUE',
  });
  const rows = (res.data.values ?? []).map((row) => row.map((cell) => String(cell ?? '')));
  SHEET_READ_CACHE.set(cacheKey, {
    expiresAt: Date.now() + getCacheTtlForRange(range),
    rows,
  });
  return rows;
}

async function readSheetValuesBatch(
  ranges: string[],
  useCache = true
): Promise<Map<string, string[][]>> {
  const result = new Map<string, string[][]>();
  const missing: string[] = [];

  for (const r of ranges) {
    const hit = useCache ? SHEET_READ_CACHE.get(`v:${r}`) : undefined;
    if (hit && hit.expiresAt > Date.now()) {
      result.set(r, hit.rows);
    } else {
      missing.push(r);
    }
  }

  if (missing.length === 0) return result;

  try {
    const ctx = requireSheetsClient();
    const res = await ctx.client.spreadsheets.values.batchGet({
      spreadsheetId: ctx.sheetId,
      ranges: missing,
      valueRenderOption: 'UNFORMATTED_VALUE',
    });
    const valueRanges = res.data.valueRanges ?? [];
    missing.forEach((range, idx) => {
      const vr = valueRanges[idx];
      const rows = (vr?.values ?? []).map((row) => row.map((cell) => String(cell ?? '')));
      SHEET_READ_CACHE.set(`v:${range}`, {
        expiresAt: Date.now() + getCacheTtlForRange(range),
        rows,
      });
      result.set(range, rows);
    });
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
    if (msg.includes('unable to parse range')) {
      const entries = await Promise.all(
        missing.map(async (r) => [r, await readSheetValuesOptional(r, useCache)] as const)
      );
      for (const [r, rows] of entries) {
        result.set(r, rows);
      }
      return result;
    }
    throw err;
  }
}

async function readSheetFormulas(range: string): Promise<string[][]> {
  const ctx = requireSheetsClient();
  const res = await ctx.client.spreadsheets.values.get({
    spreadsheetId: ctx.sheetId,
    range,
    valueRenderOption: 'FORMULA',
  });
  return (res.data.values ?? []).map((row) => row.map((cell) => String(cell ?? '')));
}

async function appendSheetRows(
  tabRange: string,
  rows: Array<Array<string | number>>
): Promise<void> {
  if (rows.length === 0) return;
  const ctx = requireSheetsClient();
  const safeRows = rows.map((row) => row.map((v) => sanitizeSheetCellValue(v)));
  await ctx.client.spreadsheets.values.append({
    spreadsheetId: ctx.sheetId,
    range: tabRange,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: safeRows },
  });
  const tabName = tabRange.split('!')[0] ?? tabRange;
  invalidateSheetCache(tabName);
}

async function appendSheetRow(tabRange: string, values: Array<string | number>): Promise<void> {
  await appendSheetRows(tabRange, [values]);
}

async function appendSheetRowsOptional(
  tabRange: string,
  rows: Array<Array<string | number>>
): Promise<boolean> {
  if (rows.length === 0) return true;
  try {
    await appendSheetRows(tabRange, rows);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
    if (msg.includes('unable to parse range')) {
      return false;
    }
    throw err;
  }
}

async function appendSheetRowOptional(
  tabRange: string,
  values: Array<string | number>
): Promise<boolean> {
  return appendSheetRowsOptional(tabRange, [values]);
}

interface RowKeyCheck {
  colIndex: number;
  expectedValue: string;
  keyHeaders?: string[];
}

/**
 * Updates a specific 1-indexed row in Google Sheets while preserving any existing formula cells (=...)
 * and sanitizing non-formula cell values against formula injection.
 * If keyCheck is provided and the target row key shifted due to concurrent edits, re-locates the row.
 */
async function updateSheetRowSafe(
  tabName: string,
  rowNumber1Based: number,
  endColLetter: string,
  values: Array<string | number | null>,
  keyCheck?: RowKeyCheck
): Promise<void> {
  const ctx = requireSheetsClient();
  let targetRow = rowNumber1Based;
  let range = `'${tabName}'!A${targetRow}:${endColLetter}${targetRow}`;
  let existingFormulas = (await readSheetFormulas(range))[0] ?? [];

  if (keyCheck) {
    const currentKey = String(existingFormulas[keyCheck.colIndex] ?? '').trim().toLowerCase();
    const expected = keyCheck.expectedValue.trim().toLowerCase();
    if (currentKey !== expected) {
      const allRows = await readSheetValues(`'${tabName}'!A1:${endColLetter}`, false);
      const headers = allRows.length > 0 ? headerIndexMap(allRows[0]) : new Map<string, number>();
      let relocatedRow = -1;
      for (let i = 1; i < allRows.length; i++) {
        const candidate =
          (keyCheck.keyHeaders && keyCheck.keyHeaders.length > 0
            ? colVal(allRows[i], headers, ...keyCheck.keyHeaders)
            : '') || String(allRows[i][keyCheck.colIndex] ?? '').trim();
        if (candidate.toLowerCase() === expected) {
          relocatedRow = i + 1;
          break;
        }
      }
      if (relocatedRow <= 1) {
        throw new Error(`Baris data '${keyCheck.expectedValue}' di tab '${tabName}' berubah atau telah dihapus.`);
      }
      targetRow = relocatedRow;
      range = `'${tabName}'!A${targetRow}:${endColLetter}${targetRow}`;
      existingFormulas = (await readSheetFormulas(range))[0] ?? [];
    }
  }

  const merged = values.map((val, idx) => {
    const currentFormula = existingFormulas[idx];
    if (typeof currentFormula === 'string' && currentFormula.trim().startsWith('=')) {
      return currentFormula;
    }
    if (val === null) {
      return existingFormulas[idx] ?? '';
    }
    return sanitizeSheetCellValue(val);
  });

  await ctx.client.spreadsheets.values.update({
    spreadsheetId: ctx.sheetId,
    range,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [merged] },
  });
  invalidateSheetCache(tabName);
}

async function readSheetValuesOptional(range: string, useCache = true): Promise<string[][]> {
  try {
    return await readSheetValues(range, useCache);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? '').toLowerCase();
    if (msg.includes('unable to parse range')) {
      return [];
    }
    throw err;
  }
}

export const STOCK_OPNAME_TAB = 'Stock Opname';
export const STOCK_OPNAME_HEADERS = [
  'ID Opname',
  'Tanggal Opname',
  'Kategori',
  'Kode Material',
  'Nama Material',
  'Spec',
  'UoM',
  'Stok Sistem',
  'Hasil Opname (Stok Awal)',
  'Selisih',
  'Harga Satuan',
  'Nilai Stok Baru',
  'Petugas',
  'Catatan',
];
const ensuredStockOpnameSheetIds = new Set<string>();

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
      const rawActive = getCell(r, -1, 'Aktif', 'Status', 'Status Akun', 'Active');
      const active = rawActive === '' ? true : parseSheetFlag(rawActive);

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
        active,
        password: includePasswords ? getCell(r, 4, 'Password', 'Pass') : undefined,
        permissions: applyRoleBaselinePermissions(role, parsedPerms, rawFlagsEmpty),
      };
    });
}

export const scmRepo = {
  isLiveSheets(): boolean {
    return isGoogleSheetsConfigured();
  },

  async getOtorisasiUsers(includePasswords = false, useCache = true): Promise<OtorisasiRecord[]> {
    const rows = await readSheetValues('Otorisasi!A1:Z50', useCache);
    return parseOtorisasiRows(rows, includePasswords);
  },

  async migrateUserPasswordHash(email: string, passwordHash: string): Promise<void> {
    const rows = await readSheetValues('Otorisasi!A1:Z50', false);
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map<string, number>();
    for (let i = 1; i < rows.length; i++) {
      const emailCell = colVal(rows[i], headers, 'Email', 'E-mail') || String(rows[i][1] ?? '').trim();
      if (emailCell.toLowerCase() === email.toLowerCase()) {
        const existingRow = rows[i];
        const updatedRow: Array<string | number | null> = [
          existingRow[0] ?? null,
          existingRow[1] ?? email,
          existingRow[2] ?? null,
          existingRow[3] ?? null,
          passwordHash,
          existingRow[5] ?? null,
          existingRow[6] ?? null,
          existingRow[7] ?? null,
          existingRow[8] ?? null,
          existingRow[9] ?? null,
        ];
        await updateSheetRowSafe('Otorisasi', i + 1, 'J', updatedRow, {
          colIndex: 1,
          expectedValue: emailCell,
          keyHeaders: ['Email', 'E-mail'],
        });
        return;
      }
    }
  },

  async upsertOtorisasiUser(input: OtorisasiRecord & { passwordHash?: string }): Promise<AuthUser> {
    const rows = await readSheetValues('Otorisasi!A1:Z50', false);
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map<string, number>();
    let matchRowIndex = -1;
    let existingRow: string[] = [];
    for (let i = 1; i < rows.length; i++) {
      const emailCell = colVal(rows[i], headers, 'Email', 'E-mail') || String(rows[i][1] ?? '').trim();
      if (emailCell.toLowerCase() === input.email.toLowerCase()) {
        matchRowIndex = i + 1;
        existingRow = rows[i];
        break;
      }
    }

    const rowArray: Array<string | number | null> = [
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

    // Write optional extended columns (Approval COO, Approval CFO, Configuration, Aktif) if present in sheet header
    const maxCol = Math.max(rows[0]?.length ?? 10, rows[1]?.length ?? 10, 10);
    for (let c = 10; c < maxCol; c++) {
      rowArray.push(existingRow[c] ?? null);
    }
    const findHeaderIdx = (...candidates: string[]) => {
      for (const c of candidates) {
        const idx = headers.get(c.toLowerCase());
        if (idx !== undefined) return idx;
      }
      return -1;
    };
    const cooIdx = findHeaderIdx('Hak Akses - Approval COO', 'Hak Akses/Approval COO', 'Approval COO');
    if (cooIdx >= 10) rowArray[cooIdx] = formatSheetFlag(Boolean(input.permissions.approvalCOO));
    const cfoIdx = findHeaderIdx('Hak Akses - Approval CFO', 'Hak Akses/Approval CFO', 'Approval CFO');
    if (cfoIdx >= 10) rowArray[cfoIdx] = formatSheetFlag(Boolean(input.permissions.approvalCFO));
    const cfgIdx = findHeaderIdx('Hak Akses - Configuration', 'Hak Akses/Configuration', 'Configuration');
    if (cfgIdx >= 10) rowArray[cfgIdx] = formatSheetFlag(Boolean(input.permissions.configuration));
    const activeIdx = findHeaderIdx('Aktif', 'Status', 'Status Akun', 'Active');
    if (activeIdx >= 10) rowArray[activeIdx] = formatSheetFlag(input.active !== false);

    const endCol = colIndexToLetter(rowArray.length - 1);

    if (matchRowIndex > 1) {
      await updateSheetRowSafe('Otorisasi', matchRowIndex, endCol, rowArray, {
        colIndex: 1,
        expectedValue: input.email,
        keyHeaders: ['Email', 'E-mail'],
      });
    } else {
      await appendSheetRow(`Otorisasi!A1:${endCol}50`, rowArray.map((v) => v ?? ''));
    }

    return {
      no: Number(rowArray[0]),
      email: input.email,
      userName: input.userName,
      role: input.role,
      active: input.active !== false,
      permissions: input.permissions,
    };
  },

  async getQuerySites(): Promise<QuerySite[]> {
    const batch = await readSheetValuesBatch(['Query!A1:AR3676', 'Query!AX1:AX3676']);
    const mainRows = batch.get('Query!A1:AR3676') ?? [];
    const axRows = batch.get('Query!AX1:AX3676') ?? [];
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

  async searchQuerySites(query: string, limit = 50): Promise<{ sites: QuerySite[]; total: number }> {
    const allSites = await this.getQuerySites();
    const q = query.trim().toLowerCase();
    const matched = !q
      ? allSites
      : allSites.filter(
          (s) =>
            s.siteId.toLowerCase().includes(q) ||
            s.locationName.toLowerCase().includes(q) ||
            s.city.toLowerCase().includes(q) ||
            s.province.toLowerCase().includes(q) ||
            s.epcName.toLowerCase().includes(q)
        );
    const safeLimit = Math.max(1, Math.min(500, limit));
    return {
      sites: matched.slice(0, safeLimit),
      total: matched.length,
    };
  },

  async getMasterSow(): Promise<MasterSowItem[]> {
    const rows = await readSheetValuesOptional("'Master SOW'!A1:D200");
    if (rows.length < 2) return [];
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
    const emptyDropdown: MasterDropdown = {
      mitra: [],
      noTlpn: [],
      chargerType: [],
      epcName: [],
      masterSow: [],
      expedition: [],
      projectName: [],
      termin: [],
    };
    const rows = await readSheetValuesOptional("'Master Dropdown'!A1:H50");
    if (rows.length < 2) return emptyDropdown;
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
        ratingSla: parseNumber(colVal(r, headers, 'Rating SLA')),
        catatan: colVal(r, headers, 'Catatan'),
      }));
    return computeVendorDynamicMetrics(list, spks, procurements);
  },

  async saveVendor(vendor: VendorRecord, isEdit: boolean): Promise<VendorRecord> {
    const rows = await readSheetValuesOptional("'Vendor Management'!A1:L", false);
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
        await updateSheetRowSafe('Vendor Management', rowNum, 'L', rowPayload, {
          colIndex: 0,
          expectedValue: vendor.idVendor,
          keyHeaders: ['ID Vendor'],
        });
        return vendor;
      }
    }

    await appendSheetRow("'Vendor Management'!A1:L", rowPayload.map((v) => v ?? ''));
    return vendor;
  },

  async getSpks(): Promise<SpkRecord[]> {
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
        idVendor: colVal(r, headers, 'ID Vendor'),
      }));
  },

  async saveSpk(spk: SpkRecord, isEdit: boolean): Promise<SpkRecord> {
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
      const rows = await readSheetValuesOptional("'SPK Management'!A1:V", false);
      const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map();
      for (let i = 1; i < rows.length; i++) {
        if (colVal(rows[i], headers, 'No. SPK') === spk.noSpk) {
          await updateSheetRowSafe('SPK Management', i + 1, 'V', rowPayload, {
            colIndex: 0,
            expectedValue: spk.noSpk,
            keyHeaders: ['No. SPK'],
          });
          return spk;
        }
      }
    }

    await appendSheetRow("'SPK Management'!A1:V", rowPayload.map((v) => v ?? ''));
    return spk;
  },

  async getProcurements(): Promise<ProcurementRecord[]> {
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
          metodeSpk: (colVal(r, headers, 'Metode SPK') as ProcurementRecord['metodeSpk']) || 'CLX',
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
    const [procurements, goodsReceipts, rows] = await Promise.all([
      this.getProcurements(),
      this.getGoodsReceipts(),
      readSheetValuesOptional("'DB PO'!A1:P"),
    ]);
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
    return aggregateDbPoRecords(procurements, metaMap, goodsReceipts);
  },

  async updateDbPoMeta(
    noPo: string,
    patch: Partial<Pick<DbPoRecord, 'statusPo' | 'linkPdfPo' | 'approvalCfo' | 'catatan'>>
  ): Promise<void> {
    const dbPos = await this.getDbPos();
    const current = dbPos.find((d) => d.noPo === noPo);
    if (!current) return;

    const rows = await readSheetValuesOptional("'DB PO'!A1:P", false);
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
        await updateSheetRowSafe('DB PO', i + 1, 'P', rowPayload, {
          colIndex: 0,
          expectedValue: noPo,
          keyHeaders: ['No. PO'],
        });
        return;
      }
    }
    await appendSheetRow("'DB PO'!A1:P", rowPayload.map((v) => v ?? ''));
  },

  async getGaReadiness(): Promise<GaReadinessRecord[]> {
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
    const rows = await readSheetValuesOptional("'GA & Site Readiness'!A1:L", false);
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
          await updateSheetRowSafe('GA & Site Readiness', i + 1, 'L', rowPayload, {
            colIndex: 1,
            expectedValue: record.siteId,
            keyHeaders: ['Site ID'],
          });
          return record;
        }
      }
    }

    await appendSheetRow("'GA & Site Readiness'!A1:L", rowPayload.map((v) => v ?? ''));
    return record;
  },

  async getLogistics(): Promise<LogisticRecord[]> {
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
        metodeSpk: (colVal(r, headers, 'Metode SPK') as LogisticRecord['metodeSpk']) || 'CLX',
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
      const rows = await readSheetValuesOptional("'Logistic & Delivery'!A1:S", false);
      const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map();
      for (let i = 1; i < rows.length; i++) {
        if (colVal(rows[i], headers, 'ID', 'No. DO') === record.id) {
          await updateSheetRowSafe('Logistic & Delivery', i + 1, 'S', rowPayload, {
            colIndex: 0,
            expectedValue: record.id,
            keyHeaders: ['ID', 'No. DO'],
          });
          return record;
        }
      }
    }

    await appendSheetRow("'Logistic & Delivery'!A1:S", rowPayload.map((v) => v ?? ''));
    return record;
  },

  async getGoodsReceipts(): Promise<GoodsReceiptRecord[]> {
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

    // Update stock first so a Stock write failure never leaves an orphan GR without stock increment
    if (stockResult.targetTab) {
      const targetList =
        stockResult.targetTab === 'Stock Management'
          ? stockResult.updatedProject
          : stockResult.updatedGa;
      const updatedItem = targetList.find((s) => s.kodeMaterial === record.kodeMaterial);
      if (updatedItem) {
        await this.upsertStockItem(stockResult.targetTab, updatedItem);
        await appendSheetRowOptional("'Mutasi Stok'!A1:I", [
          record.tglGr || new Date().toISOString().slice(0, 10),
          stockResult.targetTab,
          record.kodeMaterial,
          record.namaMaterial,
          'MASUK (GR)',
          record.qtyDiterima,
          updatedItem.stokAkhir,
          record.noGr,
          record.penerimaLogistik,
        ]);
      }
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

    invalidateSheetCache('DB PO');
    return { gr: record, stockTabUpdated: stockResult.targetTab };
  },

  async getStockProject(): Promise<StockRecord[]> {
    return this.readStockTab('Stock Management', 'Material Project');
  },

  async getStockGa(): Promise<StockRecord[]> {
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
    const rows = await readSheetValuesOptional(`'${tabName}'!A1:K`, false);
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : new Map();
    const rowPayload: Array<string | number | null> = [
      item.kodeMaterial,
      item.namaMaterial,
      item.spec,
      item.uom,
      item.stokAwal,
      item.qtyMasuk,
      item.qtyKeluar,
      item.stokAkhir, // Formula preserved automatically by updateSheetRowSafe if cell starts with '='
      item.minStok,
      item.hargaSatuan,
      item.nilaiStok, // Formula preserved automatically by updateSheetRowSafe if cell starts with '='
    ];

    for (let i = 1; i < rows.length; i++) {
      if (colVal(rows[i], headers, 'Kode Material') === item.kodeMaterial) {
        await updateSheetRowSafe(tabName, i + 1, 'K', rowPayload, {
          colIndex: 0,
          expectedValue: item.kodeMaterial,
          keyHeaders: ['Kode Material'],
        });
        return item;
      }
    }
    await appendSheetRow(`'${tabName}'!A1:K`, rowPayload.map((v) => v ?? ''));
    return item;
  },

  async ensureStockOpnameSheet(): Promise<{ created: boolean; sheetTitle: string }> {
    const ctx = requireSheetsClient();
    if (ensuredStockOpnameSheetIds.has(ctx.sheetId)) {
      return { created: false, sheetTitle: STOCK_OPNAME_TAB };
    }

    const meta = await ctx.client.spreadsheets.get({
      spreadsheetId: ctx.sheetId,
      fields: 'sheets.properties(sheetId,title)',
    });

    const existing = meta.data.sheets?.find(
      (s) => s.properties?.title?.trim().toLowerCase() === STOCK_OPNAME_TAB.toLowerCase()
    );

    let created = false;
    let targetSheetId = existing?.properties?.sheetId ?? undefined;
    const actualTitle = existing?.properties?.title ?? STOCK_OPNAME_TAB;

    if (!existing) {
      const addRes = await ctx.client.spreadsheets.batchUpdate({
        spreadsheetId: ctx.sheetId,
        requestBody: {
          requests: [
            {
              addSheet: {
                properties: {
                  title: STOCK_OPNAME_TAB,
                  gridProperties: {
                    frozenRowCount: 1,
                  },
                },
              },
            },
          ],
        },
      });
      targetSheetId = addRes.data.replies?.[0]?.addSheet?.properties?.sheetId ?? undefined;
      created = true;
    }

    const headerRows = await readSheetValuesOptional(`'${actualTitle}'!A1:N1`, false);
    const firstRow = headerRows[0] ?? [];
    const hasHeader = firstRow.some((cell) => cell.trim() !== '');

    if (created || !hasHeader) {
      await ctx.client.spreadsheets.values.update({
        spreadsheetId: ctx.sheetId,
        range: `'${actualTitle}'!A1:N1`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [STOCK_OPNAME_HEADERS] },
      });

      if (targetSheetId !== undefined) {
        try {
          await ctx.client.spreadsheets.batchUpdate({
            spreadsheetId: ctx.sheetId,
            requestBody: {
              requests: [
                {
                  repeatCell: {
                    range: {
                      sheetId: targetSheetId,
                      startRowIndex: 0,
                      endRowIndex: 1,
                      startColumnIndex: 0,
                      endColumnIndex: STOCK_OPNAME_HEADERS.length,
                    },
                    cell: {
                      userEnteredFormat: {
                        backgroundColor: { red: 0.059, green: 0.298, blue: 0.506 },
                        textFormat: {
                          bold: true,
                          foregroundColor: { red: 1, green: 1, blue: 1 },
                        },
                        horizontalAlignment: 'CENTER',
                        verticalAlignment: 'MIDDLE',
                      },
                    },
                    fields:
                      'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)',
                  },
                },
              ],
            },
          });
        } catch {
          // Non-fatal if styling fails
        }
      }
    }

    ensuredStockOpnameSheetIds.add(ctx.sheetId);
    return { created, sheetTitle: actualTitle };
  },

  async getStockOpnames(): Promise<StockOpnameRecord[]> {
    await this.ensureStockOpnameSheet();
    const rows = await readSheetValuesOptional(`'${STOCK_OPNAME_TAB}'!A1:N`);
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    const list: StockOpnameRecord[] = rows
      .slice(1)
      .filter((r) => Boolean(colVal(r, headers, 'Kode Material', 'ID Opname')))
      .map((r, idx) => {
        const rawCat = colVal(r, headers, 'Kategori');
        const kategori: KategoriKebutuhan =
          rawCat.toUpperCase() === 'GA' ? 'GA' : 'Material Project';
        const stokSistem = parseNumber(colVal(r, headers, 'Stok Sistem'));
        const stokOpname = parseNumber(
          colVal(r, headers, 'Hasil Opname (Stok Awal)', 'Hasil Opname', 'Stok Opname')
        );
        const rawSelisih = colVal(r, headers, 'Selisih');
        const selisih = rawSelisih !== '' ? parseNumber(rawSelisih) : stokOpname - stokSistem;
        const hargaSatuan = parseNumber(colVal(r, headers, 'Harga Satuan'));
        const nilaiStokBaru =
          parseNumber(colVal(r, headers, 'Nilai Stok Baru')) || stokOpname * hargaSatuan;
        return {
          idOpname: colVal(r, headers, 'ID Opname') || `OPN-${idx + 1}`,
          tglOpname: parseSheetDate(colVal(r, headers, 'Tanggal Opname', 'Tgl Opname')),
          kategori,
          kodeMaterial: colVal(r, headers, 'Kode Material'),
          namaMaterial: colVal(r, headers, 'Nama Material'),
          spec: colVal(r, headers, 'Spec'),
          uom: colVal(r, headers, 'UoM', 'Uom'),
          stokSistem,
          stokOpname,
          selisih,
          hargaSatuan,
          nilaiStokBaru,
          petugas: colVal(r, headers, 'Petugas'),
          catatan: colVal(r, headers, 'Catatan'),
        };
      });
    return list.reverse();
  },

  async recordStockOpname(inputs: StockOpnameInput[]): Promise<{
    records: StockOpnameRecord[];
    stockProject: StockRecord[];
    stockGa: StockRecord[];
    sheetCreated: boolean;
  }> {
    const { created } = await this.ensureStockOpnameSheet();
    let [stockProject, stockGa, masterItems] = await Promise.all([
      this.getStockProject(),
      this.getStockGa(),
      this.getMasterItems(),
    ]);

    const records: StockOpnameRecord[] = [];
    const opnameRows: Array<Array<string | number>> = [];
    const mutasiRows: Array<Array<string | number>> = [];

    for (const input of inputs) {
      const isGa = input.kategori === 'GA';
      const tabName = isGa ? 'Stock GA' : 'Stock Management';
      const currentList = isGa ? stockGa : stockProject;
      const result = applyStockOpnameToStock(input, currentList, masterItems);

      if (isGa) {
        stockGa = result.updatedList;
      } else {
        stockProject = result.updatedList;
      }

      // 1. Update Stok Awal = Hasil Opname (Qty Masuk = 0, Qty Keluar = 0)
      await this.upsertStockItem(tabName, result.updatedItem);

      const rec = result.opnameRecord;
      records.push(rec);

      opnameRows.push([
        rec.idOpname,
        rec.tglOpname,
        rec.kategori,
        rec.kodeMaterial,
        rec.namaMaterial,
        rec.spec,
        rec.uom,
        rec.stokSistem,
        rec.stokOpname,
        rec.selisih,
        rec.hargaSatuan,
        rec.nilaiStokBaru,
        rec.petugas,
        rec.catatan,
      ]);

      mutasiRows.push([
        rec.tglOpname,
        tabName,
        rec.kodeMaterial,
        rec.namaMaterial,
        'OPNAME (STOK AWAL)',
        rec.selisih,
        rec.stokOpname,
        rec.idOpname,
        rec.petugas,
      ]);
    }

    // 2. Catat semua histori ke tab "Stock Opname" dalam 1 batch
    await appendSheetRows(`'${STOCK_OPNAME_TAB}'!A1:N`, opnameRows);

    // 3. Catat semua mutasi ke tab "Mutasi Stok" (jika ada) dalam 1 batch
    await appendSheetRowsOptional("'Mutasi Stok'!A1:I", mutasiRows);

    invalidateSheetCache('Stock Management');
    invalidateSheetCache('Stock GA');
    invalidateSheetCache(STOCK_OPNAME_TAB);

    return {
      records,
      stockProject,
      stockGa,
      sheetCreated: created,
    };
  },

  async recordStockAdjustment(
    tabName: 'Stock Management' | 'Stock GA',
    updated: StockRecord,
    qtyKeluarAdd: number,
    actor: string
  ): Promise<StockRecord> {
    await this.upsertStockItem(tabName, updated);
    if (qtyKeluarAdd > 0) {
      await appendSheetRowOptional("'Mutasi Stok'!A1:I", [
        new Date().toISOString().slice(0, 10),
        tabName,
        updated.kodeMaterial,
        updated.namaMaterial,
        'KELUAR (ADJ)',
        qtyKeluarAdd,
        updated.stokAkhir,
        'ADJUSTMENT',
        actor,
      ]);
    }
    return updated;
  },

  async appendAuditLog(
    actorEmail: string,
    actorRole: string,
    action: string,
    targetDoc: string,
    details: string
  ): Promise<void> {
    try {
      await appendSheetRowOptional("'Audit Log'!A1:F", [
        new Date().toISOString(),
        actorEmail,
        actorRole,
        action,
        targetDoc,
        details,
      ]);
    } catch {
      // Never block business flow if optional Audit Log write fails
    }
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
