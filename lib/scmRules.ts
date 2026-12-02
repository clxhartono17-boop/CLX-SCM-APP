import type {
  DashboardSummary,
  DbPoRecord,
  GoodsReceiptRecord,
  KategoriKebutuhan,
  LogisticRecord,
  MasterItem,
  MetodeSpk,
  ProcurementRecord,
  QuerySite,
  SpkRecord,
  StockOpnameRecord,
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
      error: 'Untuk Tipe SPK Cons, Kategori / Metode SPK wajib dipilih: CLX, Mandiri, atau Turnkey.',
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

export function getConfiguredPpnRate(): number {
  const raw = Number(process.env.PPN_RATE);
  if (Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw;
  return 0.11;
}

export function calculatePoTaxSummary(totalNilaiPo: number, ppnRate = getConfiguredPpnRate()) {
  const subtotal = Math.max(0, Math.round(totalNilaiPo));
  const ppn11 = Math.round(subtotal * ppnRate);
  const grandTotal = subtotal + ppn11;
  return { subtotal, ppn11, grandTotal };
}

export function aggregateDbPoRecords(
  procurements: ProcurementRecord[],
  existingMeta: Map<string, Partial<DbPoRecord>> = new Map(),
  goodsReceipts: GoodsReceiptRecord[] = []
): DbPoRecord[] {
  const groups = new Map<string, ProcurementRecord[]>();
  for (const row of procurements) {
    if (!row.noPo) continue;
    const list = groups.get(row.noPo) ?? [];
    list.push(row);
    groups.set(row.noPo, list);
  }

  const grReceivedByPo = new Map<string, number>();
  for (const gr of goodsReceipts) {
    if (
      gr.noPo &&
      (gr.statusPenerimaan === 'Diterima Penuh' || gr.statusPenerimaan === 'Diterima Sebagian')
    ) {
      grReceivedByPo.set(gr.noPo, (grReceivedByPo.get(gr.noPo) ?? 0) + gr.qtyDiterima);
    }
  }

  const results: DbPoRecord[] = [];
  for (const [noPo, items] of groups.entries()) {
    const first = items[0];
    const totalNilaiPo = items.reduce((acc, item) => acc + item.totalHarga, 0);
    const totalQtyPo = items.reduce((acc, item) => acc + item.qty, 0);
    const totalQtyReceived = grReceivedByPo.get(noPo) ?? 0;
    const { ppn11, grandTotal } = calculatePoTaxSummary(totalNilaiPo);
    const meta = existingMeta.get(noPo);

    let derivedStatus: DbPoRecord['statusPo'] = meta?.statusPo ?? 'Open';
    if (meta?.statusPo !== 'Cancelled' && goodsReceipts.length > 0 && totalQtyReceived > 0) {
      derivedStatus = totalQtyReceived >= totalQtyPo ? 'Closed' : 'Partial GR';
    }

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
      statusPo: derivedStatus,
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

export interface StockOpnameInput {
  idOpname?: string;
  tglOpname: string;
  kategori: KategoriKebutuhan;
  kodeMaterial: string;
  stokOpname: number;
  minStok?: number;
  petugas: string;
  catatan: string;
}

export function applyStockOpnameToStock(
  input: StockOpnameInput,
  currentList: StockRecord[],
  masterItems: MasterItem[] = []
): {
  updatedList: StockRecord[];
  updatedItem: StockRecord;
  opnameRecord: StockOpnameRecord;
} {
  const safeCount = Number.isFinite(input.stokOpname) ? input.stokOpname : 0;
  const stokFisik = Math.max(0, Math.round(safeCount));
  const nextList = currentList.map((item) => ({ ...item }));
  const existingIdx = nextList.findIndex((item) => item.kodeMaterial === input.kodeMaterial);
  const existing = existingIdx >= 0 ? nextList[existingIdx] : undefined;
  const master = masterItems.find((m) => m.materialCode === input.kodeMaterial);

  if (!existing && !master) {
    throw new Error(`Material '${input.kodeMaterial}' tidak ditemukan di data stok maupun Master Item.`);
  }

  const namaMaterial = existing?.namaMaterial || master?.materialName || input.kodeMaterial;
  const spec = existing?.spec || master?.spec || '';
  const uom = existing?.uom || master?.uom || 'Unit';
  const hargaSatuan = existing ? existing.hargaSatuan : (master?.price ?? 0);
  const stokSistem = existing ? existing.stokAkhir : 0;
  const selisih = stokFisik - stokSistem;
  const minStok =
    input.minStok !== undefined && Number.isFinite(input.minStok)
      ? Math.max(0, Math.round(input.minStok))
      : (existing?.minStok ?? 5);

  const updatedItem: StockRecord = {
    kodeMaterial: input.kodeMaterial,
    namaMaterial,
    spec,
    uom,
    kategori: input.kategori,
    stokAwal: stokFisik,
    qtyMasuk: 0,
    qtyKeluar: 0,
    stokAkhir: stokFisik,
    minStok,
    hargaSatuan,
    nilaiStok: stokFisik * hargaSatuan,
    statusStok: calculateStockStatus(stokFisik, minStok),
  };

  if (existingIdx >= 0) {
    nextList[existingIdx] = updatedItem;
  } else {
    nextList.push(updatedItem);
  }

  const opnameRecord: StockOpnameRecord = {
    idOpname: input.idOpname?.trim() || `OPN-${Date.now().toString().slice(-6)}`,
    tglOpname: input.tglOpname || new Date().toISOString().slice(0, 10),
    kategori: input.kategori,
    kodeMaterial: input.kodeMaterial,
    namaMaterial,
    spec,
    uom,
    stokSistem,
    stokOpname: stokFisik,
    selisih,
    hargaSatuan,
    nilaiStokBaru: updatedItem.nilaiStok,
    petugas: input.petugas || 'System',
    catatan: input.catatan || '',
  };

  return {
    updatedList: nextList,
    updatedItem,
    opnameRecord,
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
        (s.idVendor
          ? s.idVendor === vendor.idVendor
          : s.mitra.toLowerCase() === vendor.namaVendor.toLowerCase()) &&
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

function isIsoDateOnOrBefore(a: string, b: string): boolean {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return a <= b;
  return ta <= tb;
}

export function computeDashboardSummary(params: {
  sites: QuerySite[];
  spks: SpkRecord[];
  procurements: ProcurementRecord[];
  logistics: LogisticRecord[];
  goodsReceipts: GoodsReceiptRecord[];
  stockProject: StockRecord[];
  stockGa: StockRecord[];
  todayIso?: string;
}): DashboardSummary {
  const { sites, spks, procurements, logistics, goodsReceipts, stockProject, stockGa } = params;
  const todayIso = params.todayIso ?? new Date().toISOString().slice(0, 10);

  const totalNilaiPoProcurement = procurements.reduce((sum, p) => sum + p.totalHarga, 0);

  const effectiveLogistics = logistics.map((l) => {
    if (
      l.statusPengiriman !== 'Tiba di Site' &&
      l.statusPengiriman !== 'Tidak Perlu Kirim (Turnkey)' &&
      l.estimasiTiba &&
      l.estimasiTiba !== '-' &&
      !isIsoDateOnOrBefore(todayIso, l.estimasiTiba)
    ) {
      return { ...l, statusPengiriman: 'Terlambat' as const };
    }
    return l;
  });

  const shippableDeliveries = effectiveLogistics.filter(
    (l) => l.statusPengiriman !== 'Tidak Perlu Kirim (Turnkey)'
  );
  const arrivedDeliveries = shippableDeliveries.filter((l) => l.statusPengiriman === 'Tiba di Site');
  const onTimeCount = arrivedDeliveries.filter((l) => {
    if (l.tglTibaAktual && l.tglTibaAktual !== '-' && l.estimasiTiba && l.estimasiTiba !== '-') {
      return isIsoDateOnOrBefore(l.tglTibaAktual, l.estimasiTiba);
    }
    return true;
  }).length;
  const tingkatKetepatanPengiriman =
    shippableDeliveries.length > 0
      ? Math.round((onTimeCount / shippableDeliveries.length) * 100)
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
    'Tiba di Site': effectiveLogistics.filter((l) => l.statusPengiriman === 'Tiba di Site').length,
    'Dalam Pengiriman': effectiveLogistics.filter((l) => l.statusPengiriman === 'Dalam Pengiriman').length,
    'Menunggu Pickup': effectiveLogistics.filter((l) => l.statusPengiriman === 'Menunggu Pickup').length,
    Terlambat: effectiveLogistics.filter((l) => l.statusPengiriman === 'Terlambat').length,
    Turnkey: effectiveLogistics.filter((l) => l.statusPengiriman === 'Tidak Perlu Kirim (Turnkey)').length,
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
