import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrace } from './trace';
import type { DbPoRecord, GoodsReceiptRecord, LogisticRecord, ProcurementRecord, SpkRecord } from './types';

const spk = (o: Partial<SpkRecord> = {}): SpkRecord => ({
  noSpk: 'S1', tglSpk: '2026-01-01', tipeSpk: 'Cons', siteId: 'X', noWoCustomer: '', namaLokasi: '', tipeCharger: '', epcName: '',
  mitra: 'M', nilaiSpk: 0, approvalCso: 'Approved', statusSpk: 'Aktif', catatan: '', linkPdf: '', metodeSpk: 'CLX', ...o,
});
const line = (o: Partial<ProcurementRecord> = {}): ProcurementRecord => ({
  id: 'P1', noPo: 'PO1', tglPo: '2026-01-02', noSpk: 'S1', siteId: 'X', namaLokasi: '', metodeSpk: 'CLX', vendor: 'V',
  kategoriKebutuhan: 'Material Project', kodeMaterial: 'M1', namaMaterial: '', spec: '', uom: 'pcs', qty: 10, hargaSatuan: 1,
  totalHarga: 10, termin: '', approvalCfo: 'Pending', statusPengadaan: 'Diajukan', catatan: '', ...o,
});
const po = (o: Partial<DbPoRecord> = {}): DbPoRecord => ({
  noPo: 'PO1', tglPo: '', noSpk: 'S1', siteId: 'X', namaLokasi: '', vendor: 'V', kategoriKebutuhan: 'Material Project', totalItem: 1,
  totalNilaiPo: 10, ppn11: 1, grandTotal: 11, termin: '', approvalCfo: 'Approved', statusPo: 'Open', linkPdfPo: '', catatan: '', ...o,
});
const gr = (o: Partial<GoodsReceiptRecord> = {}): GoodsReceiptRecord => ({
  id: 'G1', noGr: 'GR1', tglGr: '', noPo: 'PO1', noDo: '', noSpk: 'S1', siteId: 'X', namaLokasi: '', kategoriKebutuhan: 'Material Project',
  kodeMaterial: 'M1', namaMaterial: '', uom: 'pcs', qtyPo: 10, qtyDiterima: 4, statusPenerimaan: 'Diterima Sebagian', penerimaLogistik: '', catatan: '', ...o,
});
const dlv = (o: Partial<LogisticRecord> = {}): LogisticRecord => ({
  id: 'L1', noDo: 'DO1', noSpk: 'S1', noPo: 'PO1', siteId: 'X', namaLokasi: '', metodeSpk: 'CLX', statusKewajibanKirim: 'Wajib Kirim (Mandiri)',
  ekspedisi: '', tglKirim: '', estimasiTiba: '2026-02-01', tglTibaAktual: '', statusPengiriman: 'Dalam Pengiriman', penerimaDiSite: '', noResi: '', catatan: '', ...o,
});

test('trace Turnkey: tahap material tidak diperlukan dan progres 100% setelah approval', () => {
  const t = buildTrace({ spk: spk({ metodeSpk: 'Turnkey' }), procurements: [], dbPos: [], logistics: [], goodsReceipts: [] });
  assert.deepEqual(t.stages.map((s) => s.status), ['done', 'not_required', 'not_required', 'not_required', 'not_required']);
  assert.equal(t.progressPercent, 100);
  assert.equal(t.issues.length, 0);
});

test('trace CLX: temuan untuk PO belum disetujui, pengiriman telat, dan GR parsial', () => {
  const t = buildTrace({
    spk: spk(), procurements: [line()], dbPos: [po({ approvalCfo: 'Pending' })],
    logistics: [dlv()], goodsReceipts: [gr()], today: '2026-03-01',
  });
  assert.ok(t.issues.some((i) => i.includes('menunggu approval CFO')));
  assert.ok(t.issues.some((i) => i.includes('melewati estimasi')));
  assert.ok(t.issues.some((i) => i.includes('4/10')));
  assert.equal(t.pos[0].lines[0].remaining, 6);
  assert.equal(t.stages.find((s) => s.key === 'gr')?.status, 'in_progress');
});

test('trace: SPK belum disetujui dan belum ada PO', () => {
  const t = buildTrace({ spk: spk({ approvalCso: 'Pending' }), procurements: [], dbPos: [], logistics: [], goodsReceipts: [] });
  assert.equal(t.stages[0].status, 'in_progress');
  assert.ok(t.issues.includes('SPK belum disetujui COO.'));
});

test('trace: semua selesai menghasilkan 100% tanpa temuan', () => {
  const t = buildTrace({
    spk: spk(), procurements: [line()], dbPos: [po()],
    logistics: [dlv({ statusPengiriman: 'Tiba di Site' })], goodsReceipts: [gr({ qtyDiterima: 10, statusPenerimaan: 'Diterima Penuh' })],
  });
  assert.equal(t.progressPercent, 100);
  assert.equal(t.issues.length, 0);
});
