import express, { type NextFunction, type Request, type Response } from 'express';
import {
  burnPasswordCheck,
  clearSessionCookie,
  extractSessionFromRequest,
  hashPasswordScrypt,
  setSessionCookie,
  signSessionJwt,
  verifyPassword,
} from '../lib/auth';
import { RateLimiter } from '../lib/rateLimit';
import { buildTrace } from '../lib/trace';
import { classifyGoogleSheetsError, scmRepo } from '../lib/googleSheets';
import {
  canAdjustStock,
  canApproveCFO,
  canApproveCOO,
  canEditGeneral,
  canEditLogistics,
  canEditProcurement,
  canEditSpk,
  canEditVendors,
  sanitizePermissions,
} from '../lib/rbac';
import {
  calculatePoLineTotal,
  calculateReceivedQty,
  calculateStockStatus,
  evaluateLogisticsSpk,
  evaluateProcurementSpk,
  generateUniqueId,
  isValidGrStatus,
  isValidPoStatus,
  resolveSpkAutoFill,
  validateGoodsReceiptQty,
  validateSpkRules,
  validateStockOutflow,
} from '../lib/scmRules';
import type {
  AuthUser,
  GaReadinessRecord,
  GoodsReceiptRecord,
  LogisticRecord,
  ProcurementRecord,
  SpkRecord,
  StockRecord,
  VendorRecord,
} from '../lib/types';
import { requireAuth, requireCsrfOrigin, requireModule } from './middleware';

export const apiRouter = express.Router();

function safeAsync(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}

apiRouter.use(express.json({ limit: '2mb' }));
apiRouter.use(requireCsrfOrigin);

// Setiap request yang mengubah data memakai pembacaan terbaru (bukan cache) untuk validasi duplikat/stok.
apiRouter.use((req: Request, _res: Response, next: NextFunction) => {
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    scmRepo.invalidateCache();
  }
  next();
});

// Pembatas percobaan login: 8 percobaan gagal per 10 menit untuk kombinasi IP + akun.
const loginLimiter = new RateLimiter({ windowMs: 10 * 60 * 1000, max: 8 });

const VALID_STATUS_SPK = ['Draft', 'Aktif', 'Active', 'Selesai', 'Dibatalkan'] as const;
const VALID_READINESS_STATUS = ['Belum Mulai', 'Proses', 'Selesai', 'Kendala'] as const;
const VALID_GA_STATUS = ['Ready', 'In Progress', 'Hold'] as const;
const VALID_DELIVERY_STATUS = [
  'Menunggu Pickup',
  'Dalam Pengiriman',
  'Tiba di Site',
  'Terlambat',
] as const;
const VALID_VENDOR_STATUS = ['Aktif', 'Akan Berakhir', 'Non-Aktif'] as const;

function pickEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** Jejak audit: gagal mencatat tidak boleh membatalkan transaksi utama, tetapi harus terlihat di log server. */
async function recordAudit(
  req: Request,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  detail: unknown = {}
): Promise<void> {
  try {
    await scmRepo.appendAudit({
      timestamp: new Date().toISOString(),
      user: req.authUser?.email ?? 'unknown',
      role: req.authUser?.role ?? '',
      action,
      entityType,
      entityId,
      summary,
      detail: JSON.stringify(detail),
    });
  } catch (err) {
    console.error('[audit] gagal mencatat audit log:', err);
  }
}

/** Gerbang approval antar tahap. Matikan dengan ENFORCE_APPROVAL_GATES=false bila alur bisnis belum siap. */
function approvalGatesEnabled(): boolean {
  return process.env.ENFORCE_APPROVAL_GATES?.trim().toLowerCase() !== 'false';
}

function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

// Health & Mode check
apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    mode: 'google-sheets',
    configured: scmRepo.isLiveSheets(),
  });
});

// Authentication Routes
apiRouter.get('/auth/me', (req: Request, res: Response) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.json({ authenticated: false, user: null, mode: 'google-sheets' });
    return;
  }
  res.json({ authenticated: true, user: session.user, mode: 'google-sheets' });
});

apiRouter.get('/auth/status', async (_req: Request, res: Response) => {
  if (!scmRepo.isLiveSheets()) {
    res.json({
      sheetsConnected: false,
      sheetsError:
        'Google Sheets belum dikonfigurasi. Pastikan GOOGLE_SHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, dan GOOGLE_PRIVATE_KEY sudah diatur.',
    });
    return;
  }
  try {
    await scmRepo.getOtorisasiUsers(false);
    res.json({ sheetsConnected: true });
  } catch (err) {
    res.json({
      sheetsConnected: false,
      sheetsError: classifyGoogleSheetsError(err),
    });
  }
});

apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const identifier = String(req.body?.identifier ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!identifier || !password) {
      res.status(400).json({ error: 'Email / User Name dan Password wajib diisi.' });
      return;
    }
    if (identifier.length > 200 || password.length > 200) {
      res.status(400).json({ error: 'Email / User Name atau Password terlalu panjang.' });
      return;
    }

    const limiterKey = `${clientIp(req)}|${identifier}`;
    const limit = loginLimiter.hit(limiterKey);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({
        error: `Terlalu banyak percobaan login. Coba lagi dalam ${Math.ceil(limit.retryAfterSeconds / 60)} menit.`,
      });
      return;
    }

    const users = await scmRepo.getOtorisasiUsers(true);
    const matched = users.find(
      (u) => u.email.toLowerCase() === identifier || u.userName.toLowerCase() === identifier
    );

    // Pesan sengaja generik agar tidak membocorkan apakah akun ada atau tidak.
    const invalidCredentials = 'Email/User Name atau Password tidak sesuai.';

    if (!matched || !matched.password) {
      burnPasswordCheck(password);
      res.status(401).json({ error: invalidCredentials });
      return;
    }

    if (!verifyPassword(password, matched.password)) {
      res.status(401).json({ error: invalidCredentials });
      return;
    }

    loginLimiter.reset(limiterKey);

    const authUser: AuthUser = {
      no: matched.no,
      email: matched.email,
      userName: matched.userName,
      role: matched.role,
      permissions: matched.permissions,
    };

    const token = signSessionJwt(authUser);
    setSessionCookie(req, res, token);
    res.json({ user: authUser, token, mode: 'google-sheets' });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: classifyGoogleSheetsError(err) });
  }
});

apiRouter.post('/auth/logout', (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// Master Data (Query, Master Item, Master Dropdown, Master SOW)
apiRouter.get('/master', requireAuth, async (_req: Request, res: Response) => {
  try {
    const [sites, items, dropdown, sowItems] = await Promise.all([
      scmRepo.getQuerySites(),
      scmRepo.getMasterItems(),
      scmRepo.getMasterDropdown(),
      scmRepo.getMasterSow(),
    ]);
    res.json({
      sites,
      items,
      dropdown,
      sowItems,
      mode: 'google-sheets',
    });
  } catch (err) {
    console.error('Master fetch error:', err);
    res.status(500).json({ error: 'Gagal membaca data master dari Google Sheets.' });
  }
});

// SCM Dashboard
apiRouter.get(
  '/dashboard',
  requireAuth,
  requireModule('dashboard'),
  async (_req: Request, res: Response) => {
    try {
      const summary = await scmRepo.getDashboardSummary();
      res.json(summary);
    } catch (err) {
      console.error('Dashboard error:', err);
      res.status(500).json({ error: 'Gagal memuat ringkasan SCM Dashboard.' });
    }
  }
);

// Vendor Management
apiRouter.get(
  '/vendors',
  requireAuth,
  requireModule('vendors'),
  async (_req: Request, res: Response) => {
    try {
      const vendors = await scmRepo.getVendors();
      res.json({ vendors });
    } catch (err) {
      console.error('Vendors fetch error:', err);
      res.status(500).json({ error: 'Gagal memuat data Vendor Management.' });
    }
  }
);

apiRouter.post(
  '/vendors',
  requireAuth,
  requireModule('vendors'),
  safeAsync(async (req: Request, res: Response) => {
    if (!canEditVendors(req.authUser!)) {
      res.status(403).json({ error: 'Hanya SCM / VM Dept yang dapat menambah atau mengubah vendor.' });
      return;
    }
    const b = req.body ?? {};
    if (!b.namaVendor || !b.kategori) {
      res.status(400).json({ error: 'Nama Vendor dan Kategori wajib diisi.' });
      return;
    }
    const isEditVendor = Boolean(b.isEdit);
    const existingVendors = await scmRepo.getVendors();
    const requestedVendorId = String(b.idVendor ?? '').trim();
    const vendorExists = existingVendors.some((v) => v.idVendor === requestedVendorId);
    if (isEditVendor && !vendorExists) {
      res.status(404).json({ error: 'Vendor yang akan diedit tidak ditemukan.' });
      return;
    }
    if (!isEditVendor && requestedVendorId && vendorExists) {
      res.status(409).json({ error: `ID Vendor ${requestedVendorId} sudah terdaftar.` });
      return;
    }
    const vendor: VendorRecord = {
      idVendor:
        requestedVendorId ||
        generateUniqueId(
          'VND',
          existingVendors.map((v) => v.idVendor)
        ),
      namaVendor: String(b.namaVendor).trim(),
      kategori: String(b.kategori).trim(),
      pic: String(b.pic ?? '').trim(),
      noTelp: String(b.noTelp ?? '').trim(),
      email: String(b.email ?? '').trim(),
      statusKontrak: pickEnum(b.statusKontrak, VALID_VENDOR_STATUS, 'Aktif'),
      tglBerakhirKontrak: String(b.tglBerakhirKontrak ?? '').trim(),
      totalSpkAktif: 0,
      totalNilaiPo: 0,
      ratingSla: Math.min(5, Math.max(0, Number(b.ratingSla) || 0)),
      catatan: String(b.catatan ?? '').trim(),
    };
    const saved = await scmRepo.saveVendor(vendor, isEditVendor);
    await recordAudit(req, isEditVendor ? 'UPDATE' : 'CREATE', 'VENDOR', saved.idVendor, `${isEditVendor ? 'Ubah' : 'Tambah'} vendor ${saved.namaVendor ?? saved.idVendor}`);
    res.json({ vendor: saved });
  })
);

// SPK Management
apiRouter.get(
  '/spk',
  requireAuth,
  requireModule('spk'),
  async (_req: Request, res: Response) => {
    try {
      const spks = await scmRepo.getSpks();
      res.json({ spks });
    } catch (err) {
      console.error('SPK fetch error:', err);
      res.status(500).json({ error: 'Gagal memuat data SPK Management.' });
    }
  }
);

apiRouter.post(
  '/spk',
  requireAuth,
  requireModule('spk'),
  safeAsync(async (req: Request, res: Response) => {
    if (!canEditSpk(req.authUser!)) {
      res.status(403).json({ error: 'Hanya SCM / VM Dept yang dapat menerbitkan atau mengedit SPK.' });
      return;
    }
    const b = req.body ?? {};
    const siteId = String(b.siteId ?? '').trim();
    const tipeSpk = b.tipeSpk === 'Survey' ? 'Survey' : 'Cons';
    if (!siteId || !b.mitra) {
      res.status(400).json({ error: 'Site ID dan Mitra wajib diisi.' });
      return;
    }

    const validation = validateSpkRules(tipeSpk, b.metodeSpk || 'N/A');
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const sites = await scmRepo.getQuerySites();
    const site = sites.find((s) => s.siteId === siteId);
    const auto = resolveSpkAutoFill(site, tipeSpk);

    const existingList = await scmRepo.getSpks();
    const requestedNoSpk = String(b.noSpk ?? '').trim();
    const existing = requestedNoSpk
      ? existingList.find((s) => s.noSpk === requestedNoSpk)
      : undefined;
    const isEditSpk = Boolean(b.isEdit);

    if (isEditSpk && !existing) {
      res.status(404).json({ error: 'SPK yang akan diedit tidak ditemukan.' });
      return;
    }
    if (!isEditSpk && existing) {
      res.status(409).json({
        error: `No. SPK ${requestedNoSpk} sudah terdaftar. Gunakan nomor lain atau edit SPK yang ada.`,
      });
      return;
    }

    const spk: SpkRecord = {
      noSpk:
        requestedNoSpk ||
        generateUniqueId(
          'SPK-CLX',
          existingList.map((s) => s.noSpk)
        ),
      tglSpk: String(b.tglSpk || new Date().toISOString().slice(0, 10)),
      tipeSpk,
      siteId,
      noWoCustomer: String(b.noWoCustomer || auto.noWoCustomer),
      namaLokasi: String(b.namaLokasi || auto.namaLokasi),
      tipeCharger: String(b.tipeCharger || auto.tipeCharger),
      epcName: String(b.epcName || auto.epcName),
      mitra: String(b.mitra).trim(),
      nilaiSpk: Math.max(0, Number(b.nilaiSpk) || 0),
      approvalCso: existing?.approvalCso ?? 'Pending',
      statusSpk: pickEnum(b.statusSpk, VALID_STATUS_SPK, existing?.statusSpk ?? 'Draft'),
      catatan: String(b.catatan ?? '').trim(),
      linkPdf: String(b.linkPdf ?? existing?.linkPdf ?? '').trim(),
      metodeSpk: validation.normalizedMetode,
      proyek: String(b.proyek ?? existing?.proyek ?? '').trim(),
      wilayah: String(b.wilayah || auto.wilayah || existing?.wilayah || '').trim(),
      jenisSow: String(b.jenisSow ?? existing?.jenisSow ?? '').trim(),
      kontakMitra: String(b.kontakMitra ?? existing?.kontakMitra ?? '').trim(),
      kontakClx: String(b.kontakClx ?? existing?.kontakClx ?? '').trim(),
      picSite: String(b.picSite || auto.picSite || existing?.picSite || '').trim(),
      linkMaps: String(b.linkMaps || auto.linkMaps || existing?.linkMaps || '').trim(),
    };

    const saved = await scmRepo.saveSpk(spk, isEditSpk);
    await recordAudit(req, isEditSpk ? 'UPDATE' : 'CREATE', 'SPK', saved.noSpk, `${isEditSpk ? 'Ubah' : 'Terbitkan'} SPK ${saved.noSpk}`, { site: saved.siteId, nilai: saved.nilaiSpk });
    res.json({ spk: saved });
  })
);

apiRouter.post(
  ['/spk/approve', '/spk/:noSpk/approve'],
  requireAuth,
  requireModule('spk'),
  safeAsync(async (req: Request, res: Response) => {
    if (!canApproveCOO(req.authUser!)) {
      res.status(403).json({
        error: 'Hanya user dengan Hak Akses/Approval COO yang dapat menyetujui atau menolak SPK.',
      });
      return;
    }
    const noSpk = String(req.body?.noSpk ?? decodeURIComponent(req.params.noSpk ?? ''));
    const decision = req.body?.decision === 'Rejected' ? 'Rejected' : 'Approved';
    const spks = await scmRepo.getSpks();
    const target = spks.find((s) => s.noSpk === noSpk);
    if (!target) {
      res.status(404).json({ error: 'SPK tidak ditemukan.' });
      return;
    }

    const updated: SpkRecord = {
      ...target,
      approvalCso: decision,
      statusSpk: decision === 'Approved' ? 'Aktif' : 'Dibatalkan',
    };
    await scmRepo.saveSpk(updated, true);
    await recordAudit(req, decision === 'Approved' ? 'APPROVE' : 'REJECT', 'SPK', updated.noSpk, `COO ${decision === 'Approved' ? 'menyetujui' : 'menolak'} SPK ${updated.noSpk}`);
    res.json({ spk: updated });
  })
);

// Traceability end-to-end & audit log
apiRouter.get(
  '/trace',
  requireAuth,
  requireModule('trace'),
  safeAsync(async (req: Request, res: Response) => {
    const noSpk = String(req.query.noSpk ?? '').trim();
    if (!noSpk) {
      // Tanpa noSpk: kembalikan daftar SPK ringkas agar pengguna tanpa akses modul SPK tetap bisa memilih.
      const list = await scmRepo.getSpks();
      res.json({
        spks: list.map((s) => ({ noSpk: s.noSpk, siteId: s.siteId, namaLokasi: s.namaLokasi })),
      });
      return;
    }
    const [spks, procurements, dbPos, logistics, goodsReceipts] = await Promise.all([
      scmRepo.getSpks(),
      scmRepo.getProcurements(),
      scmRepo.getDbPos(),
      scmRepo.getLogistics(),
      scmRepo.getGoodsReceipts(),
    ]);
    const spk = spks.find((s) => s.noSpk === noSpk);
    if (!spk) {
      res.status(404).json({ error: 'SPK tidak ditemukan.' });
      return;
    }
    const trace = buildTrace({ spk, procurements, dbPos, logistics, goodsReceipts });
    const entityIds = new Set<string>([
      noSpk,
      ...trace.pos.map((p) => p.noPo),
      ...trace.logistics.map((l) => l.noDo),
      ...trace.goodsReceipts.map((g) => g.noGr),
    ]);
    const audit = (await scmRepo.getAudit({ limit: 2000 })).filter(
      (e) => entityIds.has(e.entityId) || e.detail.includes(noSpk)
    );
    res.json({ trace, audit: audit.slice(0, 200) });
  })
);

apiRouter.get(
  '/audit',
  requireAuth,
  requireModule('configuration'),
  safeAsync(async (req: Request, res: Response) => {
    const entityId = String(req.query.entityId ?? '').trim() || undefined;
    res.json({ audit: await scmRepo.getAudit({ entityId, limit: 300 }) });
  })
);

// Procurement & DB PO
apiRouter.get(
  '/procurement',
  requireAuth,
  requireModule('procurement'),
  async (_req: Request, res: Response) => {
    try {
      const procurements = await scmRepo.getProcurements();
      res.json({ procurements });
    } catch (err) {
      console.error('Procurement fetch error:', err);
      res.status(500).json({ error: 'Gagal memuat data Procurement.' });
    }
  }
);

apiRouter.post(
  '/procurement',
  requireAuth,
  requireModule('procurement'),
  safeAsync(async (req: Request, res: Response) => {
    if (!canEditProcurement(req.authUser!)) {
      res.status(403).json({ error: 'Hanya SCM / Procurement Dept yang dapat membuat pengajuan PO.' });
      return;
    }
    const b = req.body ?? {};
    if (!b.noSpk || !b.kodeMaterial || !b.vendor) {
      res.status(400).json({ error: 'No. SPK, Vendor, dan Kode Material wajib diisi.' });
      return;
    }

    const [spks, masterItems, existingProcurements] = await Promise.all([
      scmRepo.getSpks(),
      scmRepo.getMasterItems(),
      scmRepo.getProcurements(),
    ]);
    const spk = spks.find((s) => s.noSpk === b.noSpk);
    if (!spk) {
      res.status(404).json({ error: 'No. SPK tidak ditemukan.' });
      return;
    }
    if (spk.statusSpk === 'Dibatalkan') {
      res.status(400).json({ error: 'SPK berstatus Dibatalkan tidak dapat dibuatkan PO.' });
      return;
    }
    if (approvalGatesEnabled() && spk.approvalCso !== 'Approved') {
      res.status(400).json({ error: `SPK ${spk.noSpk} belum disetujui COO sehingga belum dapat dibuatkan PO.` });
      return;
    }

    const evaluation = evaluateProcurementSpk(spk);
    if (evaluation.mode === 'turnkey_exempt' && !b.forceOverride) {
      res.status(400).json({
        error: 'SPK metode Turnkey berstatus Bebas Pengadaan (Turnkey) dan tidak memerlukan PO material.',
      });
      return;
    }

    const item = masterItems.find((m) => m.materialCode === b.kodeMaterial);
    const qty = Math.max(1, Number(b.qty) || 1);
    const hargaSatuan = item ? item.price : Math.max(0, Number(b.hargaSatuan) || 0);
    const totalHarga = calculatePoLineTotal(qty, hargaSatuan);

    // Satu No. PO boleh memiliki banyak baris item, tetapi kode material yang sama tidak boleh dobel.
    const requestedNoPo = String(b.noPo ?? '').trim();
    const kodeMaterialInput = item ? item.materialCode : String(b.kodeMaterial);
    if (
      requestedNoPo &&
      existingProcurements.some(
        (p) => p.noPo === requestedNoPo && p.kodeMaterial === kodeMaterialInput
      )
    ) {
      res.status(409).json({
        error: `Material ${kodeMaterialInput} sudah ada pada PO ${requestedNoPo}. Ubah qty pada baris yang ada atau gunakan No. PO lain.`,
      });
      return;
    }

    const record: ProcurementRecord = {
      id: generateUniqueId(
        'PRC',
        existingProcurements.map((p) => p.id)
      ),
      noPo:
        requestedNoPo ||
        generateUniqueId(
          'PO-CLX',
          existingProcurements.map((p) => p.noPo)
        ),
      tglPo: String(b.tglPo || new Date().toISOString().slice(0, 10)),
      noSpk: spk.noSpk,
      siteId: spk.siteId,
      namaLokasi: spk.namaLokasi,
      metodeSpk: spk.metodeSpk,
      vendor: String(b.vendor).trim(),
      kategoriKebutuhan: b.kategoriKebutuhan === 'GA' ? 'GA' : 'Material Project',
      kodeMaterial: item ? item.materialCode : String(b.kodeMaterial),
      namaMaterial: item ? item.materialName : String(b.namaMaterial ?? ''),
      spec: item ? item.spec : String(b.spec ?? ''),
      uom: item ? item.uom : String(b.uom ?? 'Unit'),
      qty,
      hargaSatuan,
      totalHarga,
      termin: String(b.termin ?? '').trim(),
      approvalCfo: 'Pending',
      statusPengadaan: 'Diajukan',
      catatan: String(b.catatan ?? '').trim(),
    };

    const saved = await scmRepo.addProcurement(record);
    await recordAudit(req, 'CREATE', 'PO', saved.noPo, `Buat PO ${saved.noPo} untuk SPK ${saved.noSpk} (${saved.kodeMaterial} x${saved.qty})`, { noSpk: saved.noSpk, vendor: saved.vendor });
    res.json({ procurement: saved });
  })
);

apiRouter.get(
  '/db-po',
  requireAuth,
  requireModule('db-po'),
  async (_req: Request, res: Response) => {
    try {
      const dbPos = await scmRepo.getDbPos();
      res.json({ dbPos });
    } catch (err) {
      console.error('DB PO error:', err);
      res.status(500).json({ error: 'Gagal memuat rekap DB PO.' });
    }
  }
);

apiRouter.put(
  ['/db-po', '/db-po/:noPo'],
  requireAuth,
  requireModule('db-po'),
  safeAsync(async (req: Request, res: Response) => {
    const b = req.body ?? {};
    const noPo = String(b.noPo ?? decodeURIComponent(req.params.noPo ?? ''));
    const patch: Record<string, string> = {};

    if (b.approvalCfo) {
      if (!canApproveCFO(req.authUser!)) {
        res.status(403).json({
          error: 'Hanya user dengan Hak Akses/Approval CFO yang dapat menyetujui PO.',
        });
        return;
      }
      patch.approvalCfo = b.approvalCfo === 'Rejected' ? 'Rejected' : 'Approved';
    }

    if (b.statusPo || b.linkPdfPo !== undefined || b.catatan !== undefined) {
      if (!canEditProcurement(req.authUser!) && !canApproveCFO(req.authUser!)) {
        res.status(403).json({ error: 'Anda tidak memiliki izin mengubah metadata PO.' });
        return;
      }
      if (b.statusPo) {
        if (!isValidPoStatus(b.statusPo)) {
          res.status(400).json({ error: 'Status PO tidak valid.' });
          return;
        }
        patch.statusPo = b.statusPo;
      }
      if (b.linkPdfPo !== undefined) patch.linkPdfPo = String(b.linkPdfPo).trim();
      if (b.catatan !== undefined) patch.catatan = String(b.catatan).trim();
    }

    const currentPos = await scmRepo.getDbPos();
    if (!currentPos.some((d) => d.noPo === noPo)) {
      res.status(404).json({ error: `PO ${noPo} tidak ditemukan.` });
      return;
    }

    await scmRepo.updateDbPoMeta(noPo, patch);
    await recordAudit(
      req,
      patch.approvalCfo ? (patch.approvalCfo === 'Approved' ? 'APPROVE' : 'REJECT') : 'UPDATE',
      'PO',
      noPo,
      patch.approvalCfo ? `CFO ${patch.approvalCfo === 'Approved' ? 'menyetujui' : 'menolak'} PO ${noPo}` : `Ubah metadata PO ${noPo}`,
      patch
    );
    const dbPos = await scmRepo.getDbPos();
    res.json({ dbPos });
  })
);

// GA & Site Readiness
apiRouter.get(
  '/ga-readiness',
  requireAuth,
  requireModule('ga-readiness'),
  async (_req: Request, res: Response) => {
    try {
      const records = await scmRepo.getGaReadiness();
      res.json({ records });
    } catch (err) {
      console.error('GA readiness error:', err);
      res.status(500).json({ error: 'Gagal memuat data GA & Site Readiness.' });
    }
  }
);

apiRouter.post(
  '/ga-readiness',
  requireAuth,
  requireModule('ga-readiness'),
  safeAsync(async (req: Request, res: Response) => {
    if (!canEditGeneral(req.authUser!)) {
      res.status(403).json({
        error: 'Hanya SCM / GA Dept yang dapat memperbarui Site Readiness.',
      });
      return;
    }
    const b = req.body ?? {};
    if (!b.siteId) {
      res.status(400).json({ error: 'Site ID wajib dipilih.' });
      return;
    }
    const sites = await scmRepo.getQuerySites();
    const site = sites.find((s) => s.siteId === b.siteId);

    const record: GaReadinessRecord = {
      no: Number(b.no) || 0,
      siteId: String(b.siteId).trim(),
      namaLokasi: String(b.namaLokasi || site?.locationName || ''),
      kotaProvinsi: String(
        b.kotaProvinsi || (site ? `${site.city}, ${site.province}` : '')
      ),
      bdPic: String(b.bdPic || site?.bdPic || ''),
      statusIzinLandlord: pickEnum(b.statusIzinLandlord, VALID_READINESS_STATUS, 'Belum Mulai'),
      statusSik: pickEnum(b.statusSik, VALID_READINESS_STATUS, 'Belum Mulai'),
      statusNidiSloBpujl: pickEnum(b.statusNidiSloBpujl, VALID_READINESS_STATUS, 'Belum Mulai'),
      kesiapanK3: pickEnum(b.kesiapanK3, VALID_READINESS_STATUS, 'Belum Mulai'),
      targetSelesai: String(b.targetSelesai ?? ''),
      statusKesiapanGa: pickEnum(b.statusKesiapanGa, VALID_GA_STATUS, 'In Progress'),
      catatan: String(b.catatan ?? '').trim(),
    };
    const existingReadiness = await scmRepo.getGaReadiness();
    const readinessExists = existingReadiness.some((r) => r.siteId === record.siteId);
    if (!b.isEdit && readinessExists) {
      res.status(409).json({
        error: `Site ${record.siteId} sudah memiliki data readiness. Gunakan tombol Update.`,
      });
      return;
    }
    if (b.isEdit && !readinessExists) {
      res.status(404).json({ error: `Data readiness untuk site ${record.siteId} tidak ditemukan.` });
      return;
    }
    const saved = await scmRepo.saveGaReadiness(record, Boolean(b.isEdit));
    await recordAudit(req, b.isEdit ? 'UPDATE' : 'CREATE', 'GA_READINESS', saved.siteId, `Readiness GA site ${saved.siteId}`);
    res.json({ record: saved });
  })
);

// Logistic & Delivery
apiRouter.get(
  '/logistics',
  requireAuth,
  requireModule('logistics'),
  async (_req: Request, res: Response) => {
    try {
      const logistics = await scmRepo.getLogistics();
      res.json({ logistics });
    } catch (err) {
      console.error('Logistics error:', err);
      res.status(500).json({ error: 'Gagal memuat data Logistic & Delivery.' });
    }
  }
);

apiRouter.post(
  '/logistics',
  requireAuth,
  requireModule('logistics'),
  safeAsync(async (req: Request, res: Response) => {
    if (!canEditLogistics(req.authUser!)) {
      res.status(403).json({ error: 'Hanya SCM / Logistic Dept yang dapat mencatat pengiriman logistik.' });
      return;
    }
    const b = req.body ?? {};
    if (!b.noSpk) {
      res.status(400).json({ error: 'No. SPK wajib dipilih.' });
      return;
    }

    const spks = await scmRepo.getSpks();
    const spk = spks.find((s) => s.noSpk === b.noSpk);
    if (!spk) {
      res.status(404).json({ error: 'SPK tidak ditemukan.' });
      return;
    }

    const evalResult = evaluateLogisticsSpk(spk);
    const isTurnkey = spk.tipeSpk === 'Cons' && spk.metodeSpk === 'Turnkey';
    if (!isTurnkey && !evalResult.canShip) {
      res.status(400).json({ error: 'SPK Survey tidak memiliki pengiriman material.' });
      return;
    }
    const existingLogistics = await scmRepo.getLogistics();

    const record: LogisticRecord = {
      id: String(
        b.id ||
          generateUniqueId(
            'LOG',
            existingLogistics.map((l) => l.id)
          )
      ),
      noDo: isTurnkey
        ? 'N/A (TURNKEY)'
        : String(
            b.noDo ||
              generateUniqueId(
                'DO-CLX',
                existingLogistics.map((l) => l.noDo)
              )
          ).trim(),
      noSpk: spk.noSpk,
      noPo: isTurnkey ? '-' : String(b.noPo ?? '-').trim(),
      siteId: spk.siteId,
      namaLokasi: spk.namaLokasi,
      metodeSpk: spk.metodeSpk,
      statusKewajibanKirim: evalResult.statusKewajibanKirim,
      ekspedisi: isTurnkey ? '-' : String(b.ekspedisi ?? '').trim(),
      tglKirim: isTurnkey ? '-' : String(b.tglKirim ?? ''),
      estimasiTiba: isTurnkey ? '-' : String(b.estimasiTiba ?? ''),
      tglTibaAktual: isTurnkey ? '-' : String(b.tglTibaAktual ?? ''),
      statusPengiriman: isTurnkey
        ? 'Tidak Perlu Kirim (Turnkey)'
        : pickEnum(b.statusPengiriman, VALID_DELIVERY_STATUS, 'Menunggu Pickup'),
      penerimaDiSite: isTurnkey ? 'Mitra Turnkey' : String(b.penerimaDiSite ?? '').trim(),
      noResi: isTurnkey ? '-' : String(b.noResi ?? '').trim(),
      catatan: String(b.catatan ?? '').trim(),
    };

    const saved = await scmRepo.saveLogistic(record, Boolean(b.isEdit));
    await recordAudit(req, 'CREATE', 'DO', saved.noDo, `Catat pengiriman ${saved.noDo} untuk SPK ${saved.noSpk}`, { noSpk: saved.noSpk, noPo: saved.noPo, status: saved.statusPengiriman });
    res.json({ logistic: saved });
  })
);

// Goods Receipt & Stock Split
apiRouter.get(
  '/goods-receipt',
  requireAuth,
  requireModule('goods-receipt'),
  async (_req: Request, res: Response) => {
    try {
      const goodsReceipts = await scmRepo.getGoodsReceipts();
      res.json({ goodsReceipts });
    } catch (err) {
      console.error('GR fetch error:', err);
      res.status(500).json({ error: 'Gagal memuat data Goods Receipt.' });
    }
  }
);

apiRouter.post(
  '/goods-receipt',
  requireAuth,
  requireModule('goods-receipt'),
  safeAsync(async (req: Request, res: Response) => {
    if (!canEditLogistics(req.authUser!)) {
      res.status(403).json({ error: 'Hanya SCM / Logistic Dept yang dapat mencatat Goods Receipt.' });
      return;
    }
    const b = req.body ?? {};
    if (!b.noPo || !b.kodeMaterial) {
      res.status(400).json({ error: 'No. PO dan Item Material wajib dipilih.' });
      return;
    }

    const [procurements, masterItems, existingReceipts] = await Promise.all([
      scmRepo.getProcurements(),
      scmRepo.getMasterItems(),
      scmRepo.getGoodsReceipts(),
    ]);
    const poLines = procurements.filter(
      (p) => p.noPo === b.noPo && p.kodeMaterial === b.kodeMaterial
    );
    const poLine = poLines[0];
    if (!poLine) {
      res.status(404).json({ error: 'Detail item untuk No. PO tersebut tidak ditemukan.' });
      return;
    }

    if (approvalGatesEnabled()) {
      const dbPosForGate = await scmRepo.getDbPos();
      const poHeader = dbPosForGate.find((d) => d.noPo === poLine.noPo);
      if (poHeader && poHeader.approvalCfo !== 'Approved') {
        res.status(400).json({ error: `PO ${poLine.noPo} belum disetujui CFO sehingga belum dapat diterima (GR).` });
        return;
      }
    }

    const statusPenerimaan = b.statusPenerimaan ?? 'Diterima Penuh';
    if (!isValidGrStatus(statusPenerimaan)) {
      res.status(400).json({ error: 'Status penerimaan tidak valid.' });
      return;
    }

    const master = masterItems.find((m) => m.materialCode === poLine.kodeMaterial);
    const qtyDiterima = Math.max(0, Number(b.qtyDiterima) || 0);
    const qtyPoTotal = poLines.reduce((sum, line) => sum + line.qty, 0);
    const qtyCheck = validateGoodsReceiptQty({
      qtyPo: qtyPoTotal,
      alreadyReceived: calculateReceivedQty(existingReceipts, poLine.noPo, poLine.kodeMaterial),
      qtyDiterima,
      statusPenerimaan,
    });
    if (!qtyCheck.valid) {
      res.status(400).json({ error: qtyCheck.error });
      return;
    }

    const record: GoodsReceiptRecord = {
      id: generateUniqueId(
        'GR',
        existingReceipts.map((g) => g.id)
      ),
      noGr: String(
        b.noGr ||
          generateUniqueId(
            'GR-CLX',
            existingReceipts.map((g) => g.noGr)
          )
      ).trim(),
      tglGr: String(b.tglGr || new Date().toISOString().slice(0, 10)),
      noPo: poLine.noPo,
      noDo: String(b.noDo || '-').trim(),
      noSpk: poLine.noSpk,
      siteId: poLine.siteId,
      namaLokasi: poLine.namaLokasi,
      kategoriKebutuhan: poLine.kategoriKebutuhan,
      kodeMaterial: poLine.kodeMaterial,
      namaMaterial: poLine.namaMaterial,
      uom: poLine.uom,
      qtyPo: qtyPoTotal,
      qtyDiterima,
      statusPenerimaan,
      penerimaLogistik: String(b.penerimaLogistik || req.authUser?.userName || '').trim(),
      catatan: String(b.catatan ?? '').trim(),
    };

    if (existingReceipts.some((g) => g.noGr === record.noGr)) {
      res.status(409).json({ error: `No. GR ${record.noGr} sudah terdaftar.` });
      return;
    }

    const result = await scmRepo.addGoodsReceipt(
      record,
      poLine.hargaSatuan,
      master?.spec || poLine.spec
    );
    await recordAudit(
      req,
      'CREATE',
      'GR',
      record.noGr,
      `Penerimaan ${record.kodeMaterial} x${qtyDiterima} dari PO ${record.noPo} (${statusPenerimaan})`,
      { noPo: record.noPo, noSpk: record.noSpk, qty: qtyDiterima }
    );
    res.json(result);
  })
);

// Stock Management & Stock GA
apiRouter.get(
  '/stock',
  requireAuth,
  requireModule('stock'),
  async (_req: Request, res: Response) => {
    try {
      const [stockProject, stockGa] = await Promise.all([
        scmRepo.getStockProject(),
        scmRepo.getStockGa(),
      ]);
      res.json({ stockProject, stockGa });
    } catch (err) {
      console.error('Stock fetch error:', err);
      res.status(500).json({ error: 'Gagal memuat data Stock Management & Stock GA.' });
    }
  }
);

apiRouter.post(
  '/stock/adjust',
  requireAuth,
  requireModule('stock'),
  safeAsync(async (req: Request, res: Response) => {
    const b = req.body ?? {};
    const targetCategory = b.kategori === 'GA' ? 'GA' : 'Material Project';
    if (!canAdjustStock(req.authUser!, targetCategory)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menyesuaikan stok untuk kategori ini.' });
      return;
    }
    const tabName = targetCategory === 'GA' ? 'Stock GA' : 'Stock Management';
    const currentList =
      tabName === 'Stock Management'
        ? await scmRepo.getStockProject()
        : await scmRepo.getStockGa();
    const existing = currentList.find((s) => s.kodeMaterial === b.kodeMaterial);
    if (!existing) {
      res.status(404).json({ error: 'Material tidak ditemukan di daftar stok.' });
      return;
    }

    const qtyKeluarAdd = Math.max(0, Number(b.qtyKeluarAdd) || 0);
    const hasMinStokUpdate = b.minStok !== undefined && b.minStok !== null && b.minStok !== '';
    // Pengeluaran stok wajib valid; pengubahan Min Stok saja (tanpa pengeluaran) tetap diizinkan.
    if (qtyKeluarAdd > 0 || !hasMinStokUpdate) {
      const outflow = validateStockOutflow(existing, qtyKeluarAdd);
      if (!outflow.valid) {
        res.status(400).json({ error: outflow.error });
        return;
      }
    }
    const nextQtyKeluar = existing.qtyKeluar + qtyKeluarAdd;
    const nextStokAkhir = Math.max(0, existing.stokAwal + existing.qtyMasuk - nextQtyKeluar);
    const parsedMinStok = hasMinStokUpdate ? Number(b.minStok) : NaN;
    const nextMinStok = Number.isFinite(parsedMinStok)
      ? Math.max(0, parsedMinStok)
      : existing.minStok;

    const updated: StockRecord = {
      ...existing,
      qtyKeluar: nextQtyKeluar,
      stokAkhir: nextStokAkhir,
      minStok: nextMinStok,
      nilaiStok: nextStokAkhir * existing.hargaSatuan,
      statusStok: calculateStockStatus(nextStokAkhir, nextMinStok),
    };

    await scmRepo.upsertStockItem(tabName, updated);
    await recordAudit(req, 'ADJUST', 'STOCK', updated.kodeMaterial, `Stok ${updated.kodeMaterial}: keluar ${qtyKeluarAdd}, sisa ${updated.stokAkhir}`, { tab: tabName, noSpk: b.noSpk ?? '', catatan: b.catatan ?? '' });
    res.json({ stock: updated });
  })
);

// Configuration / User Management (Otorisasi)
apiRouter.get(
  '/users',
  requireAuth,
  requireModule('configuration'),
  async (_req: Request, res: Response) => {
    try {
      const users = await scmRepo.getOtorisasiUsers(false);
      res.json({
        users,
        mode: 'google-sheets',
      });
    } catch (err) {
      console.error('Users fetch error:', err);
      res.status(500).json({ error: 'Gagal memuat daftar user Otorisasi.' });
    }
  }
);

apiRouter.post(
  '/users',
  requireAuth,
  requireModule('configuration'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const b = req.body ?? {};
      if (!b.email || !b.userName || !b.role) {
        res.status(400).json({ error: 'Email, User Name, dan Role wajib diisi.' });
        return;
      }
      const emailInput = String(b.email).trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput)) {
        res.status(400).json({ error: 'Format email tidak valid.' });
        return;
      }
      const newPassword = typeof b.password === 'string' ? b.password.trim() : '';
      if (newPassword && newPassword.length < 8) {
        res.status(400).json({ error: 'Password minimal 8 karakter.' });
        return;
      }
      const passwordHash = newPassword ? hashPasswordScrypt(newPassword) : undefined;

      const saved = await scmRepo.upsertOtorisasiUser({
        no: Number(b.no) || 0,
        email: emailInput,
        userName: String(b.userName).trim(),
        role: String(b.role).trim(),
        permissions: sanitizePermissions(b.permissions ?? {}),
        passwordHash,
      });
      await recordAudit(req, 'UPSERT', 'USER', saved.email, `Simpan user ${saved.email} (${saved.role})`, { permissions: saved.permissions });
      res.json({ user: saved });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
});

apiRouter.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled API error:', err);
  if (res.headersSent) return;
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const isSheetOrAuthErr =
    /google|sheet|gaxios|pem|private key|403|404|unable to parse range|invalid_grant/i.test(raw);
  res.status(500).json({
    error: isSheetOrAuthErr ? classifyGoogleSheetsError(err) : raw || 'Terjadi kesalahan internal server.',
  });
});
