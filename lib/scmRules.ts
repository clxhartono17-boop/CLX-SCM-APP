import type {
  DashboardSummary,
  DbPoRecord,
  GoodsReceiptRecord,
  KategoriKebutuhan,
  LogisticRecord,
  MetodeSpk,
  ProcurementRecord,
  QuerySite,
  SpkRecord,
  StockRecord,
  TipeSpk,
  VendorRecord,
} from './types';

export function resolveSpkAutoFill(site: QuerySite | undefined, tipeSpk: TipeSpk) {
  if (!site) {
    return {
      namaLokasi: '',
      tipeCharger: '',
      epcName: '',
      noWoCustomer: '',
      wilayah: '',
      picSite: '',
      linkMaps: '',
      metodeSpk: tipeSpk === 'Survey' ? ('N/A' as MetodeSpk) : ('CLX' as MetodeSpk),
    };
  }
  return {
    namaLokasi: site.locationName,
    tipeCharger: site.chargingType,
    epcName: site.epcName,
    noWoCustomer: tipeSpk === 'Survey' ? site.ssWoNumber : site.consWoNumber,
    wilayah: site.province || site.city || '',
    picSite: site.bdPic || '',
    linkMaps: site.googleMapUrl || '',
    metodeSpk: tipeSpk === 'Survey' ? ('N/A' as MetodeSpk) : ('CLX' as MetodeSpk),
  };
}

export function validateSpkRules(
  tipeSpk: TipeSpk,
  metodeSpk: MetodeSpk
): { valid: boolean; normalizedMetode: MetodeSpk; error?: string } {
  if (tipeSpk === 'Survey') {
    return { valid: true, normalizedMetode: 'N/A' };
  }
  if (metodeSpk !== 'Turnkey' && metodeSpk !== 'CLX' && metodeSpk !== 'Mandiri') {
    return {
      valid: false,
      normalizedMetode: metodeSpk,
      error: 'Untuk Tipe SPK Cons, Kategori / Metode SPK wajib dipilih: CLX atau Turnkey.',
    };
  }
  return { valid: true, normalizedMetode: metodeSpk };
}

export interface ProcurementSpkEvaluation {
  mode: 'turnkey_exempt' | 'mandiri_required' | 'survey_na';
  requiresProcurement: boolean;
  badgeText: string;
}

export function evaluateProcurementSpk(spk: SpkRecord | undefined): ProcurementSpkEvaluation {
  if (!spk) {
    return {
      mode: 'survey_na',
      requiresProcurement: false,
      badgeText: 'Pilih No. SPK terlebih dahulu',
    };
  }
  if (spk.tipeSpk === 'Cons' && spk.metodeSpk === 'Turnkey') {
    return {
      mode: 'turnkey_exempt',
      requiresProcurement: false,
      badgeText: 'Bebas Pengadaan (Turnkey)',
    };
  }
  if (spk.tipeSpk === 'Cons' && (spk.metodeSpk === 'CLX' || spk.metodeSpk === 'Mandiri')) {
    return {
      mode: 'mandiri_required',
      requiresProcurement: true,
      badgeText: `Wajib Pengadaan (${spk.metodeSpk})`,
    };
  }
  return {
    mode: 'survey_na',
    requiresProcurement: false,
    badgeText: 'Survey (Non-Material)',
  };
}

export function calculatePoLineTotal(qty: number, unitPrice: number): number {
  const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
  const safePrice = Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;
  return Math.round(safeQty * safePrice);
}

export function calculatePoTaxSummary(totalNilaiPo: number) {
  const subtotal = Math.max(0, Math.round(totalNilaiPo));
  const ppn11 = Math.round(subtotal * 0.11);
  const grandTotal = subtotal + ppn11;
  return { subtotal, ppn11, grandTotal };
}

export function aggregateDbPoRecords(
  procurements: ProcurementRecord[],
  existingMeta: Map<string, Partial<DbPoRecord>> = new Map()
): DbPoRecord[] {
  const groups = new Map<string, ProcurementRecord[]>();
  for (const row of procurements) {
    if (!row.noPo) continue;
    const list = groups.get(row.noPo) ?? [];
    list.push(row);
    groups.set(row.noPo, list);
  }

  const results: DbPoRecord[] = [];
  for (const [noPo, items] of groups.entries()) {
    const first = items[0];
    const totalNilaiPo = items.reduce((acc, item) => acc + item.totalHarga, 0);
    const { ppn11, grandTotal } = calculatePoTaxSummary(totalNilaiPo);
    const meta = existingMeta.get(noPo);

    results.push({
      noPo,
      tglPo: first.tglPo,
      noSpk: first.noSpk,
      siteId: first.siteId,
      namaLokasi: first.namaLokasi,
      vendor: first.vendor,
      kategoriKebutuhan: first.kategoriKebutuhan,
      totalItem: items.length,
      totalNilaiPo,
      ppn11,
      grandTotal,
      termin: first.termin,
      approvalCfo: meta?.approvalCfo ?? first.approvalCfo,
      statusPo: meta?.statusPo ?? 'Open',
      linkPdfPo: meta?.linkPdfPo ?? '',
      catatan: meta?.catatan ?? first.catatan ?? '',
    });
  }

  return results.sort((a, b) => b.tglPo.localeCompare(a.tglPo));
}

export interface LogisticsSpkEvaluation {
  canShip: boolean;
  statusKewajibanKirim: 'Wajib Kirim (Mandiri)' | 'Tidak Perlu Kirim (Turnkey)' | 'Survey';
  badgeText: string;
}

export function evaluateLogisticsSpk(spk: SpkRecord | undefined): LogisticsSpkEvaluation {
  if (!spk) {
    return {
      canShip: false,
      statusKewajibanKirim: 'Survey',
      badgeText: 'Pilih No. SPK terlebih dahulu',
    };
  }
  if (spk.tipeSpk === 'Cons' && spk.metodeSpk === 'Turnkey') {
    return {
      canShip: false,
      statusKewajibanKirim: 'Tidak Perlu Kirim (Turnkey)',
      badgeText: 'Tidak Perlu Kirim (Turnkey)',
    };
  }
  if (spk.tipeSpk === 'Cons' && (spk.metodeSpk === 'CLX' || spk.metodeSpk === 'Mandiri')) {
    return {
      canShip: true,
      statusKewajibanKirim: 'Wajib Kirim (Mandiri)',
      badgeText: `Wajib Kirim (${spk.metodeSpk})`,
    };
  }
  return {
    canShip: false,
    statusKewajibanKirim: 'Survey',
    badgeText: 'SPK Survey (Tanpa Pengiriman Material)',
  };
}

export function calculateStockStatus(
  stokAkhir: number,
  minStok: number
): 'Aman' | 'Perlu Restock' | 'Habis' {
  if (stokAkhir <= 0) return 'Habis';
  if (stokAkhir <= minStok) return 'Perlu Restock';
  return 'Aman';
}

export function applyGoodsReceiptToStock(
  gr: Pick<
    GoodsReceiptRecord,
    'kategoriKebutuhan' | 'kodeMaterial' | 'namaMaterial' | 'uom' | 'qtyDiterima' | 'statusPenerimaan'
  >,
  unitPrice: number,
  spec: string,
  stockProject: StockRecord[],
  stockGa: StockRecord[]
): {
  targetTab: 'Stock Management' | 'Stock GA' | null;
  updatedProject: StockRecord[];
  updatedGa: StockRecord[];
} {
  const shouldIncrement =
    (gr.statusPenerimaan === 'Diterima Penuh' || gr.statusPenerimaan === 'Diterima Sebagian') &&
    gr.qtyDiterima > 0;

  if (!shouldIncrement) {
    return {
      targetTab: null,
      updatedProject: stockProject,
      updatedGa: stockGa,
    };
  }

  const updateList = (list: StockRecord[], category: KategoriKebutuhan): StockRecord[] => {
    const next = list.map((item) => ({ ...item }));
    const existing = next.find((item) => item.kodeMaterial === gr.kodeMaterial);
    if (existing) {
      existing.qtyMasuk += gr.qtyDiterima;
      existing.stokAkhir = Math.max(0, existing.stokAwal + existing.qtyMasuk - existing.qtyKeluar);
      existing.nilaiStok = existing.stokAkhir * existing.hargaSatuan;
      existing.statusStok = calculateStockStatus(existing.stokAkhir, existing.minStok);
    } else {
      const stokAkhir = gr.qtyDiterima;
      const minStok = 5;
      next.push({
        kodeMaterial: gr.kodeMaterial,
        namaMaterial: gr.namaMaterial,
        spec,
        uom: gr.uom,
        kategori: category,
        stokAwal: 0,
        qtyMasuk: gr.qtyDiterima,
        qtyKeluar: 0,
        stokAkhir,
        minStok,
        hargaSatuan: unitPrice,
        nilaiStok: stokAkhir * unitPrice,
        statusStok: calculateStockStatus(stokAkhir, minStok),
      });
    }
    return next;
  };

  if (gr.kategoriKebutuhan === 'Material Project') {
    return {
      targetTab: 'Stock Management',
      updatedProject: updateList(stockProject, 'Material Project'),
      updatedGa: stockGa,
    };
  }

  return {
    targetTab: 'Stock GA',
    updatedProject: stockProject,
    updatedGa: updateList(stockGa, 'GA'),
  };
}

export function computeVendorDynamicMetrics(
  vendors: VendorRecord[],
  spks: SpkRecord[],
  procurements: ProcurementRecord[]
): VendorRecord[] {
  return vendors.map((vendor) => {
    const activeSpkCount = spks.filter(
      (s) =>
        s.mitra.toLowerCase() === vendor.namaVendor.toLowerCase() &&
        (s.statusSpk === 'Aktif' || s.statusSpk === 'Active')
    ).length;
    const totalPoValue = procurements
      .filter((p) => p.vendor.toLowerCase() === vendor.namaVendor.toLowerCase())
      .reduce((sum, p) => sum + p.totalHarga, 0);

    return {
      ...vendor,
      totalSpkAktif: activeSpkCount,
      totalNilaiPo: totalPoValue,
    };
  });
}

export function computeDashboardSummary(params: {
  sites: QuerySite[];
  spks: SpkRecord[];
  procurements: ProcurementRecord[];
  logistics: LogisticRecord[];
  goodsReceipts: GoodsReceiptRecord[];
  stockProject: StockRecord[];
  stockGa: StockRecord[];
}): DashboardSummary {
  const { sites, spks, procurements, logistics, goodsReceipts, stockProject, stockGa } = params;

  const totalNilaiPoProcurement = procurements.reduce((sum, p) => sum + p.totalHarga, 0);

  const shippableDeliveries = logistics.filter(
    (l) => l.statusPengiriman !== 'Tidak Perlu Kirim (Turnkey)'
  );
  const onTimeOrDelivered = shippableDeliveries.filter(
    (l) => l.statusPengiriman === 'Tiba di Site'
  ).length;
  const tingkatKetepatanPengiriman =
    shippableDeliveries.length > 0
      ? Math.round((onTimeOrDelivered / shippableDeliveries.length) * 100)
      : 100;

  const woCount = sites.filter((s) => Boolean(s.ssWoNumber || s.consWoNumber)).length;
  const uniquePoCount = new Set(procurements.map((p) => p.noPo)).size;

  const statusSpkCounts = {
    Aktif: spks.filter((s) => s.statusSpk === 'Aktif' || s.statusSpk === 'Active').length,
    Selesai: spks.filter((s) => s.statusSpk === 'Selesai').length,
    Draft: spks.filter((s) => s.statusSpk === 'Draft').length,
    Dibatalkan: spks.filter((s) => s.statusSpk === 'Dibatalkan').length,
  };

  const deliveryStatusCounts = {
    'Tiba di Site': logistics.filter((l) => l.statusPengiriman === 'Tiba di Site').length,
    'Dalam Pengiriman': logistics.filter((l) => l.statusPengiriman === 'Dalam Pengiriman').length,
    'Menunggu Pickup': logistics.filter((l) => l.statusPengiriman === 'Menunggu Pickup').length,
    Terlambat: logistics.filter((l) => l.statusPengiriman === 'Terlambat').length,
    Turnkey: logistics.filter((l) => l.statusPengiriman === 'Tidak Perlu Kirim (Turnkey)').length,
  };

  const consSpks = spks.filter((s) => s.tipeSpk === 'Cons');
  const turnkeyCount = consSpks.filter((s) => s.metodeSpk === 'Turnkey').length;
  const mandiriCount = consSpks.filter(
    (s) => s.metodeSpk === 'CLX' || s.metodeSpk === 'Mandiri'
  ).length;

  const totalStokProjectValue = stockProject.reduce((sum, s) => sum + s.nilaiStok, 0);
  const totalStokGaValue = stockGa.reduce((sum, s) => sum + s.nilaiStok, 0);

  return {
    kpi: {
      totalSiteBaseline: sites.length,
      totalSpkDiterbitkan: spks.length,
      totalNilaiPoProcurement,
      tingkatKetepatanPengiriman,
    },
    e2eFlow: {
      woCustomer: woCount,
      spkDiterbitkan: spks.length,
      pengadaanPo: uniquePoCount,
      pengirimanLogistik: logistics.length,
      penerimaanBarang: goodsReceipts.length,
    },
    charts: {
      statusSpk: [
        { label: 'Aktif', value: statusSpkCounts.Aktif, color: '#0F4C81' },
        { label: 'Selesai', value: statusSpkCounts.Selesai, color: '#16A34A' },
        { label: 'Draft', value: statusSpkCounts.Draft, color: '#D97706' },
        { label: 'Dibatalkan', value: statusSpkCounts.Dibatalkan, color: '#DC2626' },
      ],
      statusPengiriman: [
        { label: 'Tiba di Site', value: deliveryStatusCounts['Tiba di Site'], color: '#16A34A' },
        { label: 'Dalam Pengiriman', value: deliveryStatusCounts['Dalam Pengiriman'], color: '#0F4C81' },
        { label: 'Menunggu Pickup', value: deliveryStatusCounts['Menunggu Pickup'], color: '#D97706' },
        { label: 'Terlambat', value: deliveryStatusCounts.Terlambat, color: '#DC2626' },
        { label: 'Turnkey', value: deliveryStatusCounts.Turnkey, color: '#64748B' },
      ],
      metodeSpkCons: [
        { label: 'Turnkey', value: turnkeyCount, color: '#0F4C81' },
        { label: 'CLX / Mandiri', value: mandiriCount, color: '#0284C7' },
      ],
      nilaiStok: [
        { label: 'Material Project', value: totalStokProjectValue, color: '#0F4C81' },
        { label: 'Stock GA', value: totalStokGaValue, color: '#D97706' },
      ],
    },
  };
}

// ---------------------------------------------------------------------------
// Validasi tambahan (Goods Receipt, Stok, status PO)
// ---------------------------------------------------------------------------

export const PO_STATUS_VALUES = ['Open', 'Partial GR', 'Closed', 'Cancelled'] as const;
export type PoStatus = (typeof PO_STATUS_VALUES)[number];

export function isValidPoStatus(value: unknown): value is PoStatus {
  return typeof value === 'string' && (PO_STATUS_VALUES as readonly string[]).includes(value);
}

export const GR_STATUS_VALUES = [
  'Diterima Penuh',
  'Diterima Sebagian',
  'Pending QC',
  'Ditolak/Retur',
] as const;

export function isValidGrStatus(value: unknown): value is GoodsReceiptRecord['statusPenerimaan'] {
  return typeof value === 'string' && (GR_STATUS_VALUES as readonly string[]).includes(value);
}

/** Status penerimaan yang menambah stok gudang. */
export function isStockCountingGrStatus(status: string): boolean {
  return status === 'Diterima Penuh' || status === 'Diterima Sebagian';
}

/** Total qty yang sudah diterima (menambah stok) untuk satu baris PO (No. PO + Kode Material). */
export function calculateReceivedQty(
  goodsReceipts: Array<Pick<GoodsReceiptRecord, 'noPo' | 'kodeMaterial' | 'qtyDiterima' | 'statusPenerimaan'>>,
  noPo: string,
  kodeMaterial: string
): number {
  return goodsReceipts
    .filter(
      (gr) =>
        gr.noPo === noPo &&
        gr.kodeMaterial === kodeMaterial &&
        isStockCountingGrStatus(gr.statusPenerimaan)
    )
    .reduce((sum, gr) => sum + (Number.isFinite(gr.qtyDiterima) ? gr.qtyDiterima : 0), 0);
}

export interface GoodsReceiptQtyValidation {
  valid: boolean;
  error?: string;
  remaining: number;
}

/**
 * Memastikan qty GR masuk akal:
 * - status "Diterima Penuh/Sebagian" wajib qty > 0;
 * - akumulasi qty diterima tidak boleh melebihi qty PO.
 */
export function validateGoodsReceiptQty(params: {
  qtyPo: number;
  alreadyReceived: number;
  qtyDiterima: number;
  statusPenerimaan: string;
}): GoodsReceiptQtyValidation {
  const { qtyPo, alreadyReceived, qtyDiterima, statusPenerimaan } = params;
  const remaining = Math.max(0, qtyPo - alreadyReceived);

  if (!Number.isFinite(qtyDiterima) || qtyDiterima < 0) {
    return { valid: false, remaining, error: 'Qty diterima tidak valid.' };
  }

  if (!isStockCountingGrStatus(statusPenerimaan)) {
    return { valid: true, remaining };
  }

  if (qtyDiterima <= 0) {
    return {
      valid: false,
      remaining,
      error: `Qty diterima harus lebih dari 0 untuk status "${statusPenerimaan}".`,
    };
  }

  if (qtyDiterima > remaining) {
    return {
      valid: false,
      remaining,
      error: `Qty diterima (${qtyDiterima}) melebihi sisa qty PO (${remaining} dari ${qtyPo}, sudah diterima ${alreadyReceived}).`,
    };
  }

  return { valid: true, remaining };
}

/** Pengeluaran stok tidak boleh melebihi stok akhir yang tersedia. */
export function validateStockOutflow(
  current: Pick<StockRecord, 'stokAkhir'>,
  qtyKeluarAdd: number
): { valid: boolean; error?: string } {
  if (!Number.isFinite(qtyKeluarAdd) || qtyKeluarAdd <= 0) {
    return { valid: false, error: 'Qty keluar harus lebih dari 0.' };
  }
  if (qtyKeluarAdd > current.stokAkhir) {
    return {
      valid: false,
      error: `Qty keluar (${qtyKeluarAdd}) melebihi stok tersedia (${current.stokAkhir}).`,
    };
  }
  return { valid: true };
}

/**
 * Membuat ID/nomor dokumen yang dijamin tidak bentrok dengan data yang sudah ada.
 * Format tetap `PREFIX-<6 digit>` agar kompatibel dengan data lama.
 */
export function generateUniqueId(
  prefix: string,
  existing: Iterable<string>,
  now: number = Date.now()
): string {
  const taken = new Set(existing);
  for (let attempt = 0; attempt < 1000; attempt++) {
    const candidate = `${prefix}-${String(now + attempt).slice(-6)}`;
    if (!taken.has(candidate)) return candidate;
  }
  // Sangat jarang: fallback acak 8 digit.
  let candidate: string;
  do {
    candidate = `${prefix}-${Math.floor(Math.random() * 1e8)
      .toString()
      .padStart(8, '0')}`;
  } while (taken.has(candidate));
  return candidate;
}
