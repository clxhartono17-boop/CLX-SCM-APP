import express, { type NextFunction, type Request, type Response } from 'express';
import {
  clearSessionCookie,
  hashPasswordScrypt,
  setSessionCookie,
  signSessionJwt,
  verifyPassword,
} from '../lib/auth';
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
  calculateStockStatus,
  evaluateLogisticsSpk,
  evaluateProcurementSpk,
  resolveSpkAutoFill,
  validateSpkRules,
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

// Health & Mode check
apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    mode: scmRepo.isLiveSheets() ? 'google-sheets' : 'sandbox',
  });
});

// Authentication Routes
apiRouter.get('/auth/me', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { extractSessionFromRequest } = await import('../lib/auth');
    const session = extractSessionFromRequest(req);
    if (!session) {
      res.json({
        authenticated: false,
        user: null,
        mode: scmRepo.isLiveSheets() ? 'google-sheets' : 'sandbox',
      });
      return;
    }
    res.json({
      authenticated: true,
      user: session.user,
      mode: scmRepo.isLiveSheets() ? 'google-sheets' : 'sandbox',
    });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/auth/sandbox-roles', async (_req: Request, res: Response) => {
  if (scmRepo.isLiveSheets()) {
    try {
      const users = await scmRepo.getOtorisasiUsers(false);
      res.json({
        enabled: false,
        hasClaimedPassword: true,
        users: [],
        sheetsConnected: true,
        userCount: users.length,
      });
    } catch (err) {
      const { classifyGoogleSheetsError } = await import('../lib/googleSheets');
      res.json({
        enabled: false,
        hasClaimedPassword: true,
        users: [],
        sheetsConnected: false,
        sheetsError: classifyGoogleSheetsError(err),
      });
    }
    return;
  }
  const users = await scmRepo.getOtorisasiUsers(true);
  const hasClaimedPassword = users.some((u) => Boolean(u.password));
  res.json({
    enabled: true,
    hasClaimedPassword,
    users: users.map(({ password: _pw, ...rest }) => rest),
  });
});

apiRouter.post('/auth/bootstrap-admin', async (req: Request, res: Response) => {
  if (scmRepo.isLiveSheets()) {
    res.status(403).json({
      error: 'Bootstrap dinonaktifkan saat terhubung ke Google Sheets produksi.',
    });
    return;
  }
  try {
    const existingUsers = await scmRepo.getOtorisasiUsers(true);
    if (existingUsers.some((u) => Boolean(u.password))) {
      res.status(403).json({
        error: 'Password admin sandbox sudah diklaim. Silakan login dengan email & password Anda.',
      });
      return;
    }

    const email = String(req.body?.email ?? '').trim();
    const userName = String(req.body?.userName ?? '').trim() || email.split('@')[0] || 'Admin CLX';
    const password = String(req.body?.password ?? '');
    if (!email || password.length < 6) {
      res.status(400).json({
        error: 'Email wajib diisi dan password minimal 6 karakter.',
      });
      return;
    }

    const saved = await scmRepo.upsertOtorisasiUser({
      no: 1,
      email,
      userName,
      role: 'Chief Operating Officer / Admin',
      passwordHash: hashPasswordScrypt(password),
      permissions: {
        scm: true,
        ga: true,
        procurement: true,
        vm: true,
        logistic: true,
        approvalCOO: true,
        approvalCFO: true,
        configuration: true,
      },
    });

    const token = signSessionJwt(saved);
    setSessionCookie(req, res, token);
    res.json({ user: saved, token, mode: 'sandbox' });
  } catch (err) {
    console.error('Bootstrap admin error:', err);
    res.status(500).json({ error: 'Gagal menyimpan akun admin pertama.' });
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

    const users = await scmRepo.getOtorisasiUsers(true);
    const matched = users.find(
      (u) =>
        u.email.toLowerCase() === identifier || u.userName.toLowerCase() === identifier
    );

    if (!matched) {
      res.status(401).json({
        error: scmRepo.isLiveSheets()
          ? 'Email atau User Name tidak ditemukan di tab Otorisasi Google Sheets.'
          : 'Akun tidak ditemukan. Gunakan tombol Akses Cepat Sandbox di bawah atau klaim akun Admin terlebih dahulu.',
      });
      return;
    }

    if (!matched.password) {
      res.status(401).json({
        error: scmRepo.isLiveSheets()
          ? 'Kolom Password di tab Otorisasi masih kosong untuk akun ini.'
          : 'Akun sandbox ini belum memiliki password. Klik tombol Akses Cepat Sandbox di bawah atau buat password Admin terlebih dahulu.',
      });
      return;
    }

    if (!verifyPassword(password, matched.password)) {
      res.status(401).json({ error: 'Password tidak sesuai. Silakan periksa kembali.' });
      return;
    }

    const authUser: AuthUser = {
      no: matched.no,
      email: matched.email,
      userName: matched.userName,
      role: matched.role,
      permissions: matched.permissions,
    };

    const token = signSessionJwt(authUser);
    setSessionCookie(req, res, token);
    res.json({ user: authUser, token, mode: scmRepo.isLiveSheets() ? 'google-sheets' : 'sandbox' });
  } catch (err) {
    console.error('Login error:', err);
    const { classifyGoogleSheetsError } = await import('../lib/googleSheets');
    res.status(500).json({ error: classifyGoogleSheetsError(err) });
  }
});

apiRouter.post('/auth/demo-login', async (req: Request, res: Response) => {
  if (scmRepo.isLiveSheets()) {
    res.status(403).json({
      error: 'Demo login dinonaktifkan saat terhubung ke Google Sheets produksi.',
    });
    return;
  }
  try {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const users = await scmRepo.getOtorisasiUsers(false);
    const matched = users.find((u) => u.email.toLowerCase() === email) ?? users[0];
    if (!matched) {
      res.status(404).json({ error: 'Akun role sandbox tidak ditemukan.' });
      return;
    }
    const authUser: AuthUser = {
      no: matched.no,
      email: matched.email,
      userName: matched.userName,
      role: matched.role,
      permissions: matched.permissions,
    };
    const token = signSessionJwt(authUser);
    setSessionCookie(req, res, token);
    res.json({ user: authUser, token, mode: 'sandbox' });
  } catch (err) {
    console.error('Demo login error:', err);
    res.status(500).json({ error: 'Gagal memulai sesi sandbox.' });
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
      mode: scmRepo.isLiveSheets() ? 'google-sheets' : 'sandbox',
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
      ratingSla: Number(b.ratingSla) || 4.5,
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
    res.json({ spk: saved });
  })
);

apiRouter.post(
  '/spk/:noSpk/approve',
  requireAuth,
  requireModule('spk'),
  safeAsync(async (req: Request, res: Response) => {
    if (!canApproveCOO(req.authUser!)) {
      res.status(403).json({
        error: 'Hanya user dengan Hak Akses/Approval COO yang dapat menyetujui atau menolak SPK.',
      });
      return;
    }
    const noSpk = decodeURIComponent(req.params.noSpk);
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
    res.json({ spk: updated });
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

    const [spks, masterItems] = await Promise.all([scmRepo.getSpks(), scmRepo.getMasterItems()]);
    const spk = spks.find((s) => s.noSpk === b.noSpk);
    if (!spk) {
      res.status(404).json({ error: 'No. SPK tidak ditemukan.' });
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

    const record: ProcurementRecord = {
      id: `PRC-${Date.now().toString().slice(-6)}`,
      noPo: String(b.noPo || `PO-CLX-${Date.now().toString().slice(-6)}`).trim(),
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
      termin: String(b.termin || 'TOP 30 Hari'),
      approvalCfo: 'Pending',
      statusPengadaan: 'Diajukan',
      catatan: String(b.catatan ?? '').trim(),
    };

    const saved = await scmRepo.addProcurement(record);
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
  '/db-po/:noPo',
  requireAuth,
  requireModule('db-po'),
  safeAsync(async (req: Request, res: Response) => {
    const noPo = decodeURIComponent(req.params.noPo);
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

    await scmRepo.updateDbPoMeta(noPo, patch);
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

    const spks = await scmRepo.getSpks();
    const spk = spks.find((s) => s.noSpk === b.noSpk);
    if (!spk) {
      res.status(404).json({ error: 'SPK tidak ditemukan.' });
      return;
    }

    const evalResult = evaluateLogisticsSpk(spk);
    const isTurnkey = spk.tipeSpk === 'Cons' && spk.metodeSpk === 'Turnkey';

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

    const [procurements, masterItems] = await Promise.all([
      scmRepo.getProcurements(),
      scmRepo.getMasterItems(),
    ]);
    const poLine = procurements.find(
      (p) => p.noPo === b.noPo && p.kodeMaterial === b.kodeMaterial
    );
    if (!poLine) {
      res.status(404).json({ error: 'Detail item untuk No. PO tersebut tidak ditemukan.' });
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

    await scmRepo.upsertStockItem(tabName, updated);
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
        mode: scmRepo.isLiveSheets() ? 'google-sheets' : 'sandbox',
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
        permissions: sanitizePermissions(b.permissions ?? {}),
        passwordHash,
      });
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
