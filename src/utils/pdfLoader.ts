import type {
  DbPoRecord,
  GoodsReceiptRecord,
  LogisticRecord,
  MasterSowItem,
  ProcurementRecord,
  SpkRecord,
} from '../../lib/types';

// jsPDF + autotable cukup besar. Dimuat hanya saat pengguna benar-benar mengunduh PDF.
const loadPdfModule = () => import('./pdfGenerator');

export async function generateSpkPdf(spk: SpkRecord, sowRows: MasterSowItem[] = []): Promise<void> {
  const mod = await loadPdfModule();
  await mod.generateSpkPdf(spk, sowRows);
}

export async function generatePoPdf(po: DbPoRecord, lineItems: ProcurementRecord[]): Promise<void> {
  const mod = await loadPdfModule();
  await mod.generatePoPdf(po, lineItems);
}

export async function generateDoPdf(logistic: LogisticRecord): Promise<void> {
  const mod = await loadPdfModule();
  await mod.generateDoPdf(logistic);
}

export async function generateGrPdf(gr: GoodsReceiptRecord): Promise<void> {
  const mod = await loadPdfModule();
  await mod.generateGrPdf(gr);
}
