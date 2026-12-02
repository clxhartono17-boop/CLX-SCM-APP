import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  clearSessionCookie,
  hashPasswordScrypt,
  setSessionCookie,
  signSessionJwt,
  verifyPassword,
} from '../lib/auth';
import {
  classifyGoogleSheetsError,
  formatMissingGoogleSheetsEnvMessage,
  getMissingGoogleSheetsEnvVars,
  scmRepo,
} from '../lib/googleSheets';
import {
  canAdjustStock,
  canApproveCFO,
  canApproveCOO,
  canEditGeneral,
  canEditLogistics,
  canEditProcurement,
  canEditSpk,
  canEditVendors,
  isAdminRole,
  sanitizePermissions,
} from '../lib/rbac';
import {
  calculatePoLineTotal,
  calculateStockStatus,
  evaluateLogisticsSpk,
  evaluateProcurementSpk,
  resolveSpkAutoFill,
  validateSpkRules,
  type StockOpnameInput,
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
import { requireAuth, requireCsrfOrigin, requireModule, resolveLiveSessionUser } from './middleware';

export const apiRouter = express.Router();

const LOGIN_RATE_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_FAILURES = 15;
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function getClientKey(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const ip = (typeof fwd === 'string' ? fwd.split(',')[0] : req.ip || 'unknown').trim();
  return ip;
}

function isLoginRateLimited(key: string): boolean {
  const entry = loginAttempts.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    loginAttempts.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(key: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_RATE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearLoginFailures(key: string): void {
  loginAttempts.delete(key);
}

function safeAsync(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}

apiRouter.use(express.json({ limit: '2mb' }));
apiRouter.use(requireCsrfOrigin);

// Health & Mode check
apiRouter.get('/health', (_req: Request, res: Response) => {
  const missingEnvVars = getMissingGoogleSheetsEnvVars();
  res.json({
    ok: true,
    mode: 'google-sheets',
    configured: scmRepo.isLiveSheets(),
    missingEnvVars,
  });
});

// Authentication Routes
apiRouter.get('/auth/me', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const liveUser = await resolveLiveSessionUser(req);
    if (!liveUser) {
      res.json({
        authenticated: false,
        user: null,
        mode: 'google-sheets',
      });
      return;
    }
    res.json({
      authenticated: true,
      user: liveUser,
      mode: 'google-sheets',
    });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/auth/status', async (_req: Request, res: Response) => {
  if (!scmRepo.isLiveSheets()) {
    res.json({
      sheetsConnected: false,
      sheetsError: formatMissingGoogleSheetsEnvMessage(),
      missingEnvVars: getMissingGoogleSheetsEnvVars(),
    });
    return;
  }
  try {
    const [users, opnameSheet] = await Promise.all([
      scmRepo.getOtorisasiUsers(false),
      scmRepo.ensureStockOpnameSheet().catch(() => null),
    ]);
    res.json({
      sheetsConnected: true,
      userCount: users.length,
      stockOpnameSheetReady: Boolean(opnameSheet),
    });
  } catch (err) {
    res.json({
      sheetsConnected: false,
      sheetsError: classifyGoogleSheetsError(err),
    });
  }
});

apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const clientKey = getClientKey(req);
    if (isLoginRateLimited(clientKey)) {
      res.status(429).json({
        error: 'Terlalu banyak percobaan login gagal. Silakan tunggu 5 menit sebelum mencoba lagi.',
      });
      return;
    }

    const identifier = String(req.body?.identifier ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!identifier || !password) {
      res.status(400).json({ error: 'Email / User Name dan Password wajib diisi.' });
      return;
    }

    const users = await scmRepo.getOtorisasiUsers(true, false);
    const matched = users.find(
      (u) =>
        u.email.toLowerCase() === identifier || u.userName.toLowerCase() === identifier
    );

    if (!matched) {
      recordLoginFailure(clientKey);
      res.status(401).json({
        error: 'Email atau User Name tidak ditemukan di tab Otorisasi Google Sheets.',
      });
      return;
    }

    if (matched.active === false) {
      res.status(403).json({
        error: 'Akun Anda berstatus Non-Aktif di tab Otorisasi. Hubungi Admin untuk mengaktifkan.',
      });
      return;
    }

    if (!matched.password) {
      recordLoginFailure(clientKey);
      res.status(401).json({
        error: 'Kolom Password di tab Otorisasi masih kosong untuk akun ini.',
      });
      return;
    }

    if (!verifyPassword(password, matched.password)) {
      recordLoginFailure(clientKey);
      res.status(401).json({ error: 'Password tidak sesuai. Silakan periksa kembali.' });
      return;
    }

    clearLoginFailures(clientKey);

    if (
      process.env.MIGRATE_PASSWORDS_TO_SCRYPT === 'true' &&
      !matched.password.startsWith('scrypt$')
    ) {
      try {
        await scmRepo.migrateUserPasswordHash(matched.email, hashPasswordScrypt(password));
      } catch (migErr) {
        console.warn('Password migration skipped:', migErr);
      }
    }

    const authUser: AuthUser = {
      no: matched.no,
      email: matched.email,
      userName: matched.userName,
      role: matched.role,
      active: true,
      permissions: matched.permissions,
    };

    const token = signSessionJwt(authUser);
    setSessionCookie(req, res, token);
    void scmRepo.appendAuditLog(authUser.email, authUser.role, 'LOGIN', authUser.email, 'Login sukses');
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

apiRouter.get(
  '/sites',
  requireAuth,
  safeAsync(async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '');
    const limit = Number(req.query.limit) || 50;
    const result = await scmRepo.searchQuerySites(q, limit);
    res.json(result);
  })
);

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
    const vendor: VendorRecord = {
      idVendor: String(b.idVendor || `VND-${Date.now().toString().slice(-4)}`).trim(),
      namaVendor: String(b.namaVendor).trim(),
      kategori: String(b.kategori).trim(),
      pic: String(b.pic ?? '').trim(),
      noTelp: String(b.noTelp ?? '').trim(),
      email: String(b.email ?? '').trim(),
      statusKontrak: b.statusKontrak || 'Aktif',
      tglBerakhirKontrak: String(b.tglBerakhirKontrak ?? '').trim(),
      totalSpkAktif: 0,
      totalNilaiPo: 0,
      ratingSla: Number(b.ratingSla) || 0,
      catatan: String(b.catatan ?? '').trim(),
    };
    const saved = await scmRepo.saveVendor(vendor, Boolean(b.isEdit));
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
    const existing = existingList.find((s) => s.noSpk === b.noSpk);

    const spk: SpkRecord = {
      noSpk: String(b.noSpk || `SPK-CLX-${Date.now().toString().slice(-6)}`).trim(),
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
      statusSpk: b.statusSpk || existing?.statusSpk || 'Draft',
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

    const saved = await scmRepo.saveSpk(spk, Boolean(b.isEdit));
    void scmRepo.appendAuditLog(
      req.authUser!.email,
      req.authUser!.role,
      b.isEdit ? 'SPK_UPDATE' : 'SPK_CREATE',
      saved.noSpk,
      `Site=${saved.siteId}, Mitra=${saved.mitra}, Metode=${saved.metodeSpk}`
    );
    res.json({ spk: saved });
  })
);

async function handleSpkApprove(req: Request, res: Response, noSpkRaw: string): Promise<void> {
  if (!canApproveCOO(req.authUser!)) {
    res.status(403).json({
      error: 'Hanya user dengan Hak Akses/Approval COO yang dapat menyetujui atau menolak SPK.',
    });
    return;
  }
  const noSpk = noSpkRaw.trim();
  if (!noSpk) {
    res.status(400).json({ error: 'No. SPK wajib disertakan.' });
    return;
  }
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
  void scmRepo.appendAuditLog(
    req.authUser!.email,
    req.authUser!.role,
    decision === 'Approved' ? 'SPK_APPROVE' : 'SPK_REJECT',
    updated.noSpk,
    `Status=${updated.statusSpk}`
  );
  res.json({ spk: updated });
}

apiRouter.post(
  '/spk/approve',
  requireAuth,
  requireModule('spk'),
  safeAsync(async (req: Request, res: Response) => {
    await handleSpkApprove(req, res, String(req.body?.noSpk ?? ''));
  })
);

apiRouter.post(
  '/spk/:noSpk/approve',
  requireAuth,
  requireModule('spk'),
  safeAsync(async (req: Request, res: Response) => {
    await handleSpkApprove(req, res, decodeURIComponent(req.params.noSpk));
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

    if (spk.approvalCso !== 'Approved') {
      res.status(400).json({
        error: `SPK ${spk.noSpk} berstatus Approval '${spk.approvalCso}'. Pengajuan PO hanya dapat dibuat setelah SPK disetujui (Approved).`,
      });
      return;
    }

    const evaluation = evaluateProcurementSpk(spk);
    let overrideNote = '';
    if (evaluation.mode === 'turnkey_exempt') {
      if (!b.forceOverride) {
        res.status(400).json({
          error: 'SPK metode Turnkey berstatus Bebas Pengadaan (Turnkey) dan tidak memerlukan PO material.',
        });
        return;
      }
      if (!isAdminRole(req.authUser!)) {
        res.status(403).json({
          error: 'Hanya Super Admin / Admin yang dapat melakukan override pengadaan untuk SPK Turnkey.',
        });
        return;
      }
      const reason = String(b.overrideReason ?? b.catatan ?? '').trim();
      if (reason.length < 10) {
        res.status(400).json({
          error: 'Override SPK Turnkey wajib menyertakan alasan tertulis minimal 10 karakter.',
        });
        return;
      }
      overrideNote = `[OVERRIDE TURNKEY: ${reason}] `;
    }

    const noPo = String(b.noPo || `PO-CLX-${Date.now().toString().slice(-6)}`).trim();
    const vendorName = String(b.vendor).trim();
    const termin = String(b.termin ?? '').trim();

    const samePoLines = existingProcurements.filter((p) => p.noPo === noPo);
    if (samePoLines.length > 0) {
      const head = samePoLines[0];
      if (head.noSpk !== spk.noSpk) {
        res.status(400).json({
          error: `No. PO ${noPo} sudah terikat ke SPK ${head.noSpk}. Tidak dapat digabung dengan SPK berbeda.`,
        });
        return;
      }
      if (head.vendor.trim().toLowerCase() !== vendorName.toLowerCase()) {
        res.status(400).json({
          error: `No. PO ${noPo} sudah terdaftar untuk vendor '${head.vendor}'. Gunakan No. PO baru untuk vendor berbeda.`,
        });
        return;
      }
      if (head.termin && termin && head.termin.trim().toLowerCase() !== termin.toLowerCase()) {
        res.status(400).json({
          error: `No. PO ${noPo} sudah memiliki termin '${head.termin}'. Termin harus konsisten pada PO yang sama.`,
        });
        return;
      }
    }

    const item = masterItems.find((m) => m.materialCode === b.kodeMaterial);
    const qty = Math.max(1, Number(b.qty) || 1);
    const hargaSatuan = item ? item.price : Math.max(0, Number(b.hargaSatuan) || 0);
    const totalHarga = calculatePoLineTotal(qty, hargaSatuan);

    const record: ProcurementRecord = {
      id: `PRC-${Date.now().toString().slice(-6)}`,
      noPo,
      tglPo: String(b.tglPo || new Date().toISOString().slice(0, 10)),
      noSpk: spk.noSpk,
      siteId: spk.siteId,
      namaLokasi: spk.namaLokasi,
      metodeSpk: spk.metodeSpk,
      vendor: vendorName,
      kategoriKebutuhan: b.kategoriKebutuhan === 'GA' ? 'GA' : 'Material Project',
      kodeMaterial: item ? item.materialCode : String(b.kodeMaterial),
      namaMaterial: item ? item.materialName : String(b.namaMaterial ?? ''),
      spec: item ? item.spec : String(b.spec ?? ''),
      uom: item ? item.uom : String(b.uom ?? 'Unit'),
      qty,
      hargaSatuan,
      totalHarga,
      termin,
      approvalCfo: 'Pending',
      statusPengadaan: 'Diajukan',
      catatan: `${overrideNote}${String(b.catatan ?? '').trim()}`.trim(),
    };

    const saved = await scmRepo.addProcurement(record);
    void scmRepo.appendAuditLog(
      req.authUser!.email,
      req.authUser!.role,
      overrideNote ? 'PO_CREATE_OVERRIDE' : 'PO_CREATE',
      saved.noPo,
      `SPK=${saved.noSpk}, Item=${saved.kodeMaterial}, Qty=${saved.qty}, Vendor=${saved.vendor}`
    );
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

async function handleDbPoUpdate(req: Request, res: Response, noPoRaw: string): Promise<void> {
  const noPo = noPoRaw.trim();
  if (!noPo) {
    res.status(400).json({ error: 'No. PO wajib disertakan.' });
    return;
  }
  const b = req.body ?? {};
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
    if (b.statusPo) patch.statusPo = String(b.statusPo);
    if (b.linkPdfPo !== undefined) patch.linkPdfPo = String(b.linkPdfPo).trim();
    if (b.catatan !== undefined) patch.catatan = String(b.catatan).trim();
  }

  const currentList = await scmRepo.getDbPos();
  if (!currentList.some((p) => p.noPo === noPo)) {
    res.status(404).json({ error: `No. PO '${noPo}' tidak ditemukan di DB PO.` });
    return;
  }

  await scmRepo.updateDbPoMeta(noPo, patch);
  void scmRepo.appendAuditLog(
    req.authUser!.email,
    req.authUser!.role,
    patch.approvalCfo ? `PO_${patch.approvalCfo.toUpperCase()}` : 'PO_META_UPDATE',
    noPo,
    JSON.stringify(patch)
  );
  const dbPos = await scmRepo.getDbPos();
  res.json({ dbPos });
}

apiRouter.put(
  '/db-po/update',
  requireAuth,
  requireModule('db-po'),
  safeAsync(async (req: Request, res: Response) => {
    await handleDbPoUpdate(req, res, String(req.body?.noPo ?? ''));
  })
);

apiRouter.post(
  '/db-po/update',
  requireAuth,
  requireModule('db-po'),
  safeAsync(async (req: Request, res: Response) => {
    await handleDbPoUpdate(req, res, String(req.body?.noPo ?? ''));
  })
);

apiRouter.put(
  '/db-po/:noPo',
  requireAuth,
  requireModule('db-po'),
  safeAsync(async (req: Request, res: Response) => {
    await handleDbPoUpdate(req, res, decodeURIComponent(req.params.noPo));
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
      statusIzinLandlord: b.statusIzinLandlord || 'Belum Mulai',
      statusSik: b.statusSik || 'Belum Mulai',
      statusNidiSloBpujl: b.statusNidiSloBpujl || 'Belum Mulai',
      kesiapanK3: b.kesiapanK3 || 'Belum Mulai',
      targetSelesai: String(b.targetSelesai ?? ''),
      statusKesiapanGa: b.statusKesiapanGa || 'In Progress',
      catatan: String(b.catatan ?? '').trim(),
    };
    const saved = await scmRepo.saveGaReadiness(record, Boolean(b.isEdit));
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

    const [spks, dbPos] = await Promise.all([scmRepo.getSpks(), scmRepo.getDbPos()]);
    const spk = spks.find((s) => s.noSpk === b.noSpk);
    if (!spk) {
      res.status(404).json({ error: 'SPK tidak ditemukan.' });
      return;
    }

    const evalResult = evaluateLogisticsSpk(spk);
    const isTurnkey = spk.tipeSpk === 'Cons' && spk.metodeSpk === 'Turnkey';

    if (!isTurnkey && spk.tipeSpk === 'Cons') {
      if (spk.approvalCso !== 'Approved') {
        res.status(400).json({
          error: `SPK ${spk.noSpk} masih berstatus '${spk.approvalCso}'. Pengiriman hanya dapat dicatat setelah SPK disetujui.`,
        });
        return;
      }
      const requestedPo = String(b.noPo ?? '').trim();
      if (requestedPo && requestedPo !== '-') {
        const poMeta = dbPos.find((p) => p.noPo === requestedPo);
        if (!poMeta) {
          res.status(404).json({ error: `No. PO '${requestedPo}' tidak ditemukan di DB PO.` });
          return;
        }
        if (poMeta.approvalCfo !== 'Approved') {
          res.status(400).json({
            error: `PO ${requestedPo} berstatus CFO '${poMeta.approvalCfo}'. Pengiriman logistik hanya dapat diproses setelah PO disetujui CFO.`,
          });
          return;
        }
      }
    }

    const record: LogisticRecord = {
      id: String(b.id || `LOG-${Date.now().toString().slice(-6)}`),
      noDo: isTurnkey
        ? 'N/A (TURNKEY)'
        : String(b.noDo || `DO-CLX-${Date.now().toString().slice(-6)}`).trim(),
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
        : b.statusPengiriman || 'Menunggu Pickup',
      penerimaDiSite: isTurnkey ? 'Mitra Turnkey' : String(b.penerimaDiSite ?? '').trim(),
      noResi: isTurnkey ? '-' : String(b.noResi ?? '').trim(),
      catatan: String(b.catatan ?? '').trim(),
    };

    const saved = await scmRepo.saveLogistic(record, Boolean(b.isEdit));
    void scmRepo.appendAuditLog(
      req.authUser!.email,
      req.authUser!.role,
      b.isEdit ? 'LOGISTIC_UPDATE' : 'LOGISTIC_CREATE',
      saved.noDo,
      `SPK=${saved.noSpk}, Status=${saved.statusPengiriman}`
    );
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

    const [procurements, masterItems, dbPos] = await Promise.all([
      scmRepo.getProcurements(),
      scmRepo.getMasterItems(),
      scmRepo.getDbPos(),
    ]);
    const poLine = procurements.find(
      (p) => p.noPo === b.noPo && p.kodeMaterial === b.kodeMaterial
    );
    if (!poLine) {
      res.status(404).json({ error: 'Detail item untuk No. PO tersebut tidak ditemukan.' });
      return;
    }

    const dbPo = dbPos.find((d) => d.noPo === poLine.noPo);
    const effectiveCfoApproval = dbPo?.approvalCfo ?? poLine.approvalCfo;
    if (effectiveCfoApproval !== 'Approved') {
      res.status(400).json({
        error: `PO ${poLine.noPo} berstatus CFO '${effectiveCfoApproval}'. Goods Receipt hanya dapat dicatat untuk PO yang sudah disetujui CFO.`,
      });
      return;
    }

    const master = masterItems.find((m) => m.materialCode === poLine.kodeMaterial);
    const qtyDiterima = Math.max(0, Number(b.qtyDiterima) || 0);

    const record: GoodsReceiptRecord = {
      id: `GR-${Date.now().toString().slice(-6)}`,
      noGr: String(b.noGr || `GR-CLX-${Date.now().toString().slice(-6)}`).trim(),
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
      qtyPo: poLine.qty,
      qtyDiterima,
      statusPenerimaan: b.statusPenerimaan || 'Diterima Penuh',
      penerimaLogistik: String(b.penerimaLogistik || req.authUser?.userName || '').trim(),
      catatan: String(b.catatan ?? '').trim(),
    };

    const result = await scmRepo.addGoodsReceipt(
      record,
      poLine.hargaSatuan,
      master?.spec || poLine.spec
    );
    void scmRepo.appendAuditLog(
      req.authUser!.email,
      req.authUser!.role,
      'GR_CREATE',
      record.noGr,
      `PO=${record.noPo}, Material=${record.kodeMaterial}, Qty=${record.qtyDiterima}, Status=${record.statusPenerimaan}`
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
      const [stockProject, stockGa, stockOpnames] = await Promise.all([
        scmRepo.getStockProject(),
        scmRepo.getStockGa(),
        scmRepo.getStockOpnames(),
      ]);
      res.json({ stockProject, stockGa, stockOpnames });
    } catch (err) {
      console.error('Stock fetch error:', err);
      res.status(500).json({ error: 'Gagal memuat data Stock Management & Stock GA.' });
    }
  }
);

apiRouter.get(
  '/stock/opname',
  requireAuth,
  requireModule('stock'),
  async (_req: Request, res: Response) => {
    try {
      const stockOpnames = await scmRepo.getStockOpnames();
      res.json({ stockOpnames, sheetReady: true });
    } catch (err) {
      console.error('Stock Opname fetch error:', err);
      res.status(500).json({ error: classifyGoogleSheetsError(err) });
    }
  }
);

apiRouter.post(
  '/stock/opname',
  requireAuth,
  requireModule('stock'),
  safeAsync(async (req: Request, res: Response) => {
    const b = req.body ?? {};
    const tglOpname = String(b.tglOpname || new Date().toISOString().slice(0, 10)).trim();
    const defaultCatatan = String(b.catatan ?? '').trim();
    const actor = req.authUser?.userName || req.authUser?.email || 'System';

    const rawItems: Array<Record<string, unknown>> = Array.isArray(b.items)
      ? b.items
      : b.kodeMaterial
        ? [b]
        : [];

    if (rawItems.length === 0) {
      res.status(400).json({ error: 'Minimal 1 item material wajib dipilih untuk Stock Opname.' });
      return;
    }

    const batchId = `OPN-${Date.now().toString().slice(-6)}`;
    const inputs: StockOpnameInput[] = [];

    for (let i = 0; i < rawItems.length; i++) {
      const raw = rawItems[i];
      const kategori = raw.kategori === 'GA' ? 'GA' : 'Material Project';
      if (!canAdjustStock(req.authUser!, kategori)) {
        res.status(403).json({
          error: `Anda tidak memiliki izin melakukan Stock Opname untuk kategori ${kategori}.`,
        });
        return;
      }

      const kodeMaterial = String(raw.kodeMaterial ?? '').trim();
      if (!kodeMaterial) {
        res.status(400).json({ error: 'Kode Material wajib dipilih pada setiap baris opname.' });
        return;
      }

      const parsedCount = Number(raw.stokOpname);
      if (raw.stokOpname === '' || raw.stokOpname === undefined || !Number.isFinite(parsedCount) || parsedCount < 0) {
        res.status(400).json({
          error: `Hasil Opname untuk material '${kodeMaterial}' wajib berupa angka >= 0.`,
        });
        return;
      }

      const parsedMinStok =
        raw.minStok !== undefined && raw.minStok !== '' && Number.isFinite(Number(raw.minStok))
          ? Math.max(0, Math.round(Number(raw.minStok)))
          : undefined;

      inputs.push({
        idOpname: rawItems.length > 1 ? `${batchId}-${i + 1}` : batchId,
        tglOpname,
        kategori,
        kodeMaterial,
        stokOpname: Math.round(parsedCount),
        minStok: parsedMinStok,
        petugas: actor,
        catatan: String(raw.catatan ?? defaultCatatan).trim(),
      });
    }

    const result = await scmRepo.recordStockOpname(inputs);
    void scmRepo.appendAuditLog(
      req.authUser!.email,
      req.authUser!.role,
      'STOCK_OPNAME',
      inputs.map((x) => `${x.kodeMaterial}:${x.stokOpname}`).join(', '),
      `TotalItem=${result.records.length}, Tanggal=${tglOpname}`
    );
    res.json(result);
  })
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
    const nextQtyKeluar = existing.qtyKeluar + qtyKeluarAdd;
    const nextStokAkhir = Math.max(0, existing.stokAwal + existing.qtyMasuk - nextQtyKeluar);
    const nextMinStok = b.minStok !== undefined ? Math.max(0, Number(b.minStok)) : existing.minStok;

    const updated: StockRecord = {
      ...existing,
      qtyKeluar: nextQtyKeluar,
      stokAkhir: nextStokAkhir,
      minStok: nextMinStok,
      nilaiStok: nextStokAkhir * existing.hargaSatuan,
      statusStok: calculateStockStatus(nextStokAkhir, nextMinStok),
    };

    const actor = req.authUser?.userName || req.authUser?.email || 'System';
    await scmRepo.recordStockAdjustment(tabName, updated, qtyKeluarAdd, actor);
    void scmRepo.appendAuditLog(
      req.authUser!.email,
      req.authUser!.role,
      'STOCK_ADJUST',
      updated.kodeMaterial,
      `Tab=${tabName}, Keluar+=${qtyKeluarAdd}, MinStok=${nextMinStok}, Akhir=${nextStokAkhir}`
    );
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
      const users = await scmRepo.getOtorisasiUsers(false, false);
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
      const passwordHash =
        typeof b.password === 'string' && b.password.trim().length > 0
          ? hashPasswordScrypt(b.password.trim())
          : undefined;

      const saved = await scmRepo.upsertOtorisasiUser({
        no: Number(b.no) || 0,
        email: String(b.email).trim(),
        userName: String(b.userName).trim(),
        role: String(b.role).trim(),
        active: b.active !== false,
        permissions: sanitizePermissions(b.permissions ?? {}),
        passwordHash,
      });
      void scmRepo.appendAuditLog(
        req.authUser!.email,
        req.authUser!.role,
        'USER_UPSERT',
        saved.email,
        `Role=${saved.role}, Active=${saved.active !== false}`
      );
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
  const refId = crypto.randomUUID().slice(0, 8);
  console.error(`Unhandled API error [Ref:${refId}]:`, err);
  if (res.headersSent) return;
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const isSheetOrAuthErr =
    /google|sheet|gaxios|pem|private key|403|404|unable to parse range|invalid_grant/i.test(raw);
  res.status(500).json({
    error: isSheetOrAuthErr
      ? classifyGoogleSheetsError(err)
      : `Terjadi kesalahan internal server (Ref: ${refId}).`,
  });
});
