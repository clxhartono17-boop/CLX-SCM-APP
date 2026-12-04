import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateDbPoRecords,
  applyGoodsReceiptToStock,
  calculatePoLineTotal,
  calculatePoTaxSummary,
  calculateStockStatus,
  computeDashboardSummary,
  evaluateLogisticsSpk,
  evaluateProcurementSpk,
  resolveSpkAutoFill,
  validateSpkRules,
} from './scmRules';
import {
  canAccessModule,
  canAdjustStock,
  canApproveCFO,
  canApproveCOO,
  canEditGeneral,
  canEditLogistics,
  canEditProcurement,
  canEditSpk,
  canEditVendors,
  getDefaultRouteForUser,
  parseSheetFlag,
} from './rbac';
import { parseOtorisasiRows } from './googleSheets';
import type { AuthUser, QuerySite, SpkRecord, StockRecord } from './types';

const sampleSite: QuerySite = {
  siteId: 'CLX-JKT-001',
  epcName: 'PT Energi Nusantara EPC',
  chargingType: 'DC Fast Charger 120kW',
  projectStatus: 'On Progress',
  locationName: 'SPKLU Plaza Senayan',
  address: 'Jl. Asia Afrika No. 8',
  province: 'DKI Jakarta',
  city: 'Jakarta Pusat',
  bdPic: 'Rama Pratama',
  ssWoNumber: 'WO-SS-2026-001',
  consWoNumber: 'WO-CONS-2026-001',
};

test('resolveSpkAutoFill switches WO number and metodeSpk by Tipe SPK', () => {
  const survey = resolveSpkAutoFill(sampleSite, 'Survey');
  assert.equal(survey.noWoCustomer, 'WO-SS-2026-001');
  assert.equal(survey.metodeSpk, 'N/A');
  assert.equal(survey.namaLokasi, 'SPKLU Plaza Senayan');

  const cons = resolveSpkAutoFill(sampleSite, 'Cons');
  assert.equal(cons.noWoCustomer, 'WO-CONS-2026-001');
  assert.equal(cons.metodeSpk, 'CLX');
});

test('validateSpkRules requires CLX/Turnkey/Mandiri for Cons and forces N/A for Survey', () => {
  const surveyRes = validateSpkRules('Survey', 'Turnkey');
  assert.equal(surveyRes.valid, true);
  assert.equal(surveyRes.normalizedMetode, 'N/A');

  const invalidCons = validateSpkRules('Cons', 'N/A');
  assert.equal(invalidCons.valid, false);

  const validTurnkey = validateSpkRules('Cons', 'Turnkey');
  assert.equal(validTurnkey.valid, true);
  assert.equal(validTurnkey.normalizedMetode, 'Turnkey');

  const validClx = validateSpkRules('Cons', 'CLX');
  assert.equal(validClx.valid, true);
  assert.equal(validClx.normalizedMetode, 'CLX');
});

test('evaluateProcurementSpk marks Turnkey as exempt and CLX/Mandiri as required', () => {
  const turnkeySpk: SpkRecord = {
    noSpk: 'SPK-001',
    tglSpk: '2026-11-01',
    tipeSpk: 'Cons',
    siteId: 'CLX-JKT-001',
    noWoCustomer: 'WO-CONS-2026-001',
    namaLokasi: 'SPKLU Plaza Senayan',
    tipeCharger: 'DC Fast Charger 120kW',
    epcName: 'PT Energi Nusantara EPC',
    mitra: 'PT Mitra Konstruksi',
    nilaiSpk: 250000000,
    approvalCso: 'Approved',
    statusSpk: 'Aktif',
    catatan: '',
    linkPdf: '',
    metodeSpk: 'Turnkey',
  };
  const evalTurnkey = evaluateProcurementSpk(turnkeySpk);
  assert.equal(evalTurnkey.requiresProcurement, false);
  assert.equal(evalTurnkey.badgeText, 'Bebas Pengadaan (Turnkey)');

  const clxSpk: SpkRecord = { ...turnkeySpk, noSpk: 'SPK-002', metodeSpk: 'CLX' };
  const evalClx = evaluateProcurementSpk(clxSpk);
  assert.equal(evalClx.requiresProcurement, true);
  assert.equal(evalClx.badgeText, 'Wajib Pengadaan (CLX)');

  const mandiriSpk: SpkRecord = { ...turnkeySpk, noSpk: 'SPK-003', metodeSpk: 'Mandiri' };
  const evalMandiri = evaluateProcurementSpk(mandiriSpk);
  assert.equal(evalMandiri.requiresProcurement, true);
  assert.equal(evalMandiri.badgeText, 'Wajib Pengadaan (Mandiri)');
});

test('PO totals and PPN 11% aggregation calculate accurately', () => {
  assert.equal(calculatePoLineTotal(4, 15000000), 60000000);
  const tax = calculatePoTaxSummary(100000000);
  assert.equal(tax.ppn11, 11000000);
  assert.equal(tax.grandTotal, 111000000);

  const dbPos = aggregateDbPoRecords([
    {
      id: '1',
      noPo: 'PO-2026-001',
      tglPo: '2026-11-05',
      noSpk: 'SPK-002',
      siteId: 'CLX-JKT-001',
      namaLokasi: 'SPKLU Plaza Senayan',
      metodeSpk: 'CLX',
      vendor: 'PT Daya Charger',
      kategoriKebutuhan: 'Material Project',
      kodeMaterial: 'MAT-001',
      namaMaterial: 'DC Charger 120kW',
      spec: '120kW Dual Gun',
      uom: 'Unit',
      qty: 1,
      hargaSatuan: 180000000,
      totalHarga: 180000000,
      termin: 'TOP 30 Hari',
      approvalCfo: 'Approved',
      statusPengadaan: 'Disetujui',
      catatan: '',
    },
    {
      id: '2',
      noPo: 'PO-2026-001',
      tglPo: '2026-11-05',
      noSpk: 'SPK-002',
      siteId: 'CLX-JKT-001',
      namaLokasi: 'SPKLU Plaza Senayan',
      metodeSpk: 'CLX',
      vendor: 'PT Daya Charger',
      kategoriKebutuhan: 'Material Project',
      kodeMaterial: 'MAT-002',
      namaMaterial: 'Kabel NYY 4x95mm',
      spec: 'Cu/PVC',
      uom: 'Meter',
      qty: 20,
      hargaSatuan: 1000000,
      totalHarga: 20000000,
      termin: 'TOP 30 Hari',
      approvalCfo: 'Approved',
      statusPengadaan: 'Disetujui',
      catatan: '',
    },
  ]);

  assert.equal(dbPos.length, 1);
  assert.equal(dbPos[0].totalItem, 2);
  assert.equal(dbPos[0].totalNilaiPo, 200000000);
  assert.equal(dbPos[0].ppn11, 22000000);
  assert.equal(dbPos[0].grandTotal, 222000000);
});

test('evaluateLogisticsSpk blocks shipping for Turnkey and allows CLX and Mandiri', () => {
  const turnkey: SpkRecord = {
    noSpk: 'SPK-001',
    tglSpk: '2026-11-01',
    tipeSpk: 'Cons',
    siteId: 'CLX-JKT-001',
    noWoCustomer: 'WO-CONS-2026-001',
    namaLokasi: 'SPKLU Plaza Senayan',
    tipeCharger: 'DC 120kW',
    epcName: 'EPC',
    mitra: 'Mitra',
    nilaiSpk: 100,
    approvalCso: 'Approved',
    statusSpk: 'Aktif',
    catatan: '',
    linkPdf: '',
    metodeSpk: 'Turnkey',
  };
  assert.equal(evaluateLogisticsSpk(turnkey).canShip, false);
  assert.equal(evaluateLogisticsSpk(turnkey).badgeText, 'Tidak Perlu Kirim (Turnkey)');

  const clx: SpkRecord = { ...turnkey, metodeSpk: 'CLX' };
  assert.equal(evaluateLogisticsSpk(clx).canShip, true);
  assert.equal(evaluateLogisticsSpk(clx).badgeText, 'Wajib Kirim (CLX)');

  const mandiri: SpkRecord = { ...turnkey, metodeSpk: 'Mandiri' };
  assert.equal(evaluateLogisticsSpk(mandiri).canShip, true);
  assert.equal(evaluateLogisticsSpk(mandiri).badgeText, 'Wajib Kirim (Mandiri)');
});

test('applyGoodsReceiptToStock routes Material Project vs GA separately', () => {
  const initialProject: StockRecord[] = [
    {
      kodeMaterial: 'MAT-001',
      namaMaterial: 'DC Charger 120kW',
      spec: '120kW',
      uom: 'Unit',
      kategori: 'Material Project',
      stokAwal: 2,
      qtyMasuk: 0,
      qtyKeluar: 0,
      stokAkhir: 2,
      minStok: 3,
      hargaSatuan: 180000000,
      nilaiStok: 360000000,
      statusStok: 'Perlu Restock',
    },
  ];
  const initialGa: StockRecord[] = [];

  const resProject = applyGoodsReceiptToStock(
    {
      kategoriKebutuhan: 'Material Project',
      kodeMaterial: 'MAT-001',
      namaMaterial: 'DC Charger 120kW',
      uom: 'Unit',
      qtyDiterima: 4,
      statusPenerimaan: 'Diterima Penuh',
    },
    180000000,
    '120kW',
    initialProject,
    initialGa
  );

  assert.equal(resProject.targetTab, 'Stock Management');
  assert.equal(resProject.updatedProject[0].stokAkhir, 6);
  assert.equal(resProject.updatedProject[0].statusStok, 'Aman');
  assert.equal(resProject.updatedGa.length, 0);

  const resGa = applyGoodsReceiptToStock(
    {
      kategoriKebutuhan: 'GA',
      kodeMaterial: 'GA-001',
      namaMaterial: 'Helm Safety Proyek',
      uom: 'Pcs',
      qtyDiterima: 20,
      statusPenerimaan: 'Diterima Sebagian',
    },
    150000,
    'SNI',
    resProject.updatedProject,
    resProject.updatedGa
  );

  assert.equal(resGa.targetTab, 'Stock GA');
  assert.equal(resGa.updatedGa.length, 1);
  assert.equal(resGa.updatedGa[0].stokAkhir, 20);
  assert.equal(resGa.updatedGa[0].nilaiStok, 3000000);
  assert.equal(calculateStockStatus(0, 5), 'Habis');
});

test('RBAC helpers enforce 5-department module access and edit rights', () => {
  const gaUser: AuthUser = {
    no: 3,
    email: 'ga@clx.co.id',
    userName: 'GA Staff',
    role: 'GA Dept',
    permissions: {
      scm: false,
      ga: true,
      procurement: false,
      vm: false,
      logistic: false,
    },
  };

  assert.equal(canAccessModule(gaUser, 'ga-readiness'), true);
  assert.equal(canAccessModule(gaUser, 'stock'), true);
  assert.equal(canAccessModule(gaUser, 'procurement'), false);
  assert.equal(canAccessModule(gaUser, 'configuration'), false);
  assert.equal(canEditGeneral(gaUser), true);
  assert.equal(canAdjustStock(gaUser, 'GA'), true);
  assert.equal(canAdjustStock(gaUser, 'Material Project'), false);
  assert.equal(canApproveCOO(gaUser), false);
  assert.equal(canApproveCFO(gaUser), false);

  const vmUser: AuthUser = {
    no: 4,
    email: 'vm@clx.co.id',
    userName: 'VM Staff',
    role: 'VM Dept',
    permissions: {
      scm: false,
      ga: false,
      procurement: false,
      vm: true,
      logistic: false,
    },
  };
  assert.equal(canAccessModule(vmUser, 'vendors'), true);
  assert.equal(canAccessModule(vmUser, 'spk'), true);
  assert.equal(canEditVendors(vmUser), true);
  assert.equal(canEditSpk(vmUser), true);
  assert.equal(canEditProcurement(vmUser), false);
  assert.equal(canEditLogistics(vmUser), false);

  const procUser: AuthUser = {
    no: 5,
    email: 'proc@clx.co.id',
    userName: 'Proc Staff',
    role: 'Procurement Dept',
    permissions: {
      scm: false,
      ga: false,
      procurement: true,
      vm: false,
      logistic: false,
    },
  };
  assert.equal(canAccessModule(procUser, 'procurement'), true);
  assert.equal(canAccessModule(procUser, 'db-po'), true);
  assert.equal(canAccessModule(procUser, 'spk'), true);
  assert.equal(canEditProcurement(procUser), true);
  assert.equal(canEditVendors(procUser), false);

  const logUser: AuthUser = {
    no: 6,
    email: 'log@clx.co.id',
    userName: 'Logistic Staff',
    role: 'Logistic Dept',
    permissions: {
      scm: false,
      ga: false,
      procurement: false,
      vm: false,
      logistic: true,
    },
  };
  assert.equal(canAccessModule(logUser, 'logistics'), true);
  assert.equal(canAccessModule(logUser, 'goods-receipt'), true);
  assert.equal(canAccessModule(logUser, 'stock'), true);
  assert.equal(canEditLogistics(logUser), true);
  assert.equal(canAdjustStock(logUser, 'Material Project'), true);
  assert.equal(canEditProcurement(logUser), false);
});

test('computeDashboardSummary produces expected KPIs and chart breakdowns', () => {
  const summary = computeDashboardSummary({
    sites: [sampleSite],
    spks: [],
    procurements: [],
    logistics: [],
    goodsReceipts: [],
    stockProject: [],
    stockGa: [],
  });
  assert.equal(summary.kpi.totalSiteBaseline, 1);
  assert.equal(summary.e2eFlow.woCustomer, 1);
});

test('parseSheetFlag supports diverse Google Sheets checkmarks and labels', () => {
  for (const val of ['YA', 'y', 'Yes', 'TRUE', true, '1', 'V', '✓', '✔', 'Aktif', 'ALLOW', 'x']) {
    assert.equal(parseSheetFlag(val), true, `Expected truthy for ${String(val)}`);
  }
  for (const val of ['', 'TIDAK', 'NO', 'FALSE', false, '0', '-']) {
    assert.equal(parseSheetFlag(val), false, `Expected falsy for ${String(val)}`);
  }
});

test('parseOtorisasiRows parses the 10-column spreadsheet format (Hak Akses - SCM/GA/Procurement/VM/Logistic)', () => {
  const rows: string[][] = [
    [
      'No',
      'Email',
      'User Name',
      'Role',
      'Password',
      'Hak Akses - SCM',
      'Hak Akses - GA',
      'Hak Akses - Procurement',
      'Hak Akses - VM',
      'Hak Akses - Logistic',
    ],
    ['1', 'scm@clx.id', 'Budi SCM', 'SCM Dept', 'pass1', 'YA', 'TIDAK', 'TIDAK', 'TIDAK', 'TIDAK'],
    ['2', 'ga@clx.id', 'Dewi GA', 'GA Dept', 'pass2', '', '✓', '', '', ''],
    ['3', 'proc@clx.id', 'Rizky Proc', 'Procurement Dept', 'pass3', '', '', 'YES', '', ''],
    ['4', 'vm@clx.id', 'Sinta VM', 'VM Dept', 'pass4', '', '', '', '1', ''],
    ['5', 'log@clx.id', 'Andi Log', 'Logistic Dept', 'pass5', '', '', '', '', 'AKTIF'],
    ['6', 'admin@clx.id', 'Super Admin', 'Super Admin', 'admin123', '', '', '', '', ''],
  ];

  const users = parseOtorisasiRows(rows, true);
  assert.equal(users.length, 6);

  const scm = users[0];
  assert.equal(scm.permissions.scm, true);
  assert.equal(scm.permissions.ga, false);
  assert.equal(canAccessModule(scm, 'procurement'), true);
  assert.equal(canAccessModule(scm, 'ga-readiness'), true);
  assert.equal(getDefaultRouteForUser(scm), '/dashboard');

  const ga = users[1];
  assert.equal(ga.permissions.ga, true);
  assert.equal(canAccessModule(ga, 'ga-readiness'), true);
  assert.equal(canAccessModule(ga, 'vendors'), false);

  const proc = users[2];
  assert.equal(proc.permissions.procurement, true);
  assert.equal(canEditProcurement(proc), true);
  assert.equal(canAccessModule(proc, 'db-po'), true);

  const vm = users[3];
  assert.equal(vm.permissions.vm, true);
  assert.equal(canEditVendors(vm), true);
  assert.equal(canAccessModule(vm, 'procurement'), false);

  const log = users[4];
  assert.equal(log.permissions.logistic, true);
  assert.equal(canEditLogistics(log), true);
  assert.equal(canAccessModule(log, 'goods-receipt'), true);

  const admin = users[5];
  assert.equal(canAccessModule(admin, 'configuration'), true);
  assert.equal(canApproveCOO(admin), true);
  assert.equal(canApproveCFO(admin), true);
});


