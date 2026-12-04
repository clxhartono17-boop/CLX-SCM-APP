import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateReceivedQty,
  generateUniqueId,
  isStockCountingGrStatus,
  isValidGrStatus,
  isValidPoStatus,
  validateGoodsReceiptQty,
  validateStockOutflow,
} from './scmRules';
import { parseNumber } from './googleSheets';

test('parseNumber: angka polos, format Indonesia, format US, dan nilai tidak valid', () => {
  assert.equal(parseNumber(1500), 1500);
  assert.equal(parseNumber('1500000'), 1500000);
  assert.equal(parseNumber('0.11'), 0.11);
  assert.equal(parseNumber('Rp 1.500.000'), 1500000);
  assert.equal(parseNumber('Rp 1.500.000,50'), 1500000.5);
  assert.equal(parseNumber('1,500,000.25'), 1500000.25);
  assert.equal(parseNumber('1,5'), 1.5);
  assert.equal(parseNumber('1,500'), 1500);
  assert.equal(parseNumber('-250'), -250);
  assert.equal(parseNumber('(250)'), -250);
  assert.equal(parseNumber(''), 0);
  assert.equal(parseNumber('abc'), 0);
  assert.equal(parseNumber(undefined), 0);
  assert.equal(parseNumber(NaN), 0);
});

test('validateGoodsReceiptQty: menolak qty 0, melebihi sisa PO, dan menerima yang wajar', () => {
  const base = { qtyPo: 10, alreadyReceived: 4 };

  const ok = validateGoodsReceiptQty({ ...base, qtyDiterima: 6, statusPenerimaan: 'Diterima Penuh' });
  assert.equal(ok.valid, true);
  assert.equal(ok.remaining, 6);

  const over = validateGoodsReceiptQty({ ...base, qtyDiterima: 7, statusPenerimaan: 'Diterima Sebagian' });
  assert.equal(over.valid, false);
  assert.match(over.error ?? '', /melebihi sisa qty PO/);

  const zero = validateGoodsReceiptQty({ ...base, qtyDiterima: 0, statusPenerimaan: 'Diterima Penuh' });
  assert.equal(zero.valid, false);

  // Pending QC / Retur tidak menambah stok sehingga tidak dibatasi sisa PO
  assert.equal(
    validateGoodsReceiptQty({ ...base, qtyDiterima: 20, statusPenerimaan: 'Ditolak/Retur' }).valid,
    true
  );
  assert.equal(
    validateGoodsReceiptQty({ ...base, qtyDiterima: -1, statusPenerimaan: 'Pending QC' }).valid,
    false
  );
});

test('calculateReceivedQty: hanya menjumlah GR yang menambah stok untuk PO + material yang sama', () => {
  const receipts = [
    { noPo: 'PO-1', kodeMaterial: 'M1', qtyDiterima: 3, statusPenerimaan: 'Diterima Sebagian' as const },
    { noPo: 'PO-1', kodeMaterial: 'M1', qtyDiterima: 2, statusPenerimaan: 'Diterima Penuh' as const },
    { noPo: 'PO-1', kodeMaterial: 'M1', qtyDiterima: 9, statusPenerimaan: 'Ditolak/Retur' as const },
    { noPo: 'PO-1', kodeMaterial: 'M2', qtyDiterima: 5, statusPenerimaan: 'Diterima Penuh' as const },
    { noPo: 'PO-2', kodeMaterial: 'M1', qtyDiterima: 7, statusPenerimaan: 'Diterima Penuh' as const },
  ];
  assert.equal(calculateReceivedQty(receipts, 'PO-1', 'M1'), 5);
  assert.equal(calculateReceivedQty(receipts, 'PO-X', 'M1'), 0);
});

test('validateStockOutflow: menolak qty <= 0 dan melebihi stok tersedia', () => {
  assert.equal(validateStockOutflow({ stokAkhir: 10 }, 10).valid, true);
  assert.equal(validateStockOutflow({ stokAkhir: 10 }, 11).valid, false);
  assert.equal(validateStockOutflow({ stokAkhir: 10 }, 0).valid, false);
  assert.equal(validateStockOutflow({ stokAkhir: 10 }, Number.NaN).valid, false);
});

test('validator enum status PO dan GR', () => {
  assert.equal(isValidPoStatus('Open'), true);
  assert.equal(isValidPoStatus('Partial GR'), true);
  assert.equal(isValidPoStatus('Hacked'), false);
  assert.equal(isValidPoStatus(undefined), false);
  assert.equal(isValidGrStatus('Pending QC'), true);
  assert.equal(isValidGrStatus('Lainnya'), false);
  assert.equal(isStockCountingGrStatus('Diterima Penuh'), true);
  assert.equal(isStockCountingGrStatus('Pending QC'), false);
});

test('generateUniqueId: tidak pernah bentrok dengan ID yang sudah ada', () => {
  const now = 1_234_567_890;
  const first = generateUniqueId('SPK-CLX', [], now);
  assert.equal(first, 'SPK-CLX-567890');

  const second = generateUniqueId('SPK-CLX', [first], now);
  assert.notEqual(second, first);
  assert.match(second, /^SPK-CLX-\d{6}$/);

  const many = Array.from({ length: 50 }, (_, i) => `SPK-CLX-${String(now + i).slice(-6)}`);
  const next = generateUniqueId('SPK-CLX', many, now);
  assert.equal(many.includes(next), false);
});
