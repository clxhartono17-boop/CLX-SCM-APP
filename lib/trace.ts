import { calculateReceivedQty } from './scmRules';
import type {
  DbPoRecord,
  GoodsReceiptRecord,
  LogisticRecord,
  ProcurementRecord,
  SpkRecord,
} from './types';

export type TraceStageStatus = 'done' | 'in_progress' | 'pending' | 'not_required' | 'blocked';

export interface TraceStage {
  key: 'spk' | 'po' | 'po_approval' | 'logistics' | 'gr';
  label: string;
  status: TraceStageStatus;
  detail: string;
}

export interface TracePoLine {
  line: ProcurementRecord;
  qtyPo: number;
  qtyReceived: number;
  remaining: number;
}

export interface TraceResult {
  spk: SpkRecord;
  stages: TraceStage[];
  pos: Array<{ po: DbPoRecord | null; noPo: string; lines: TracePoLine[] }>;
  logistics: LogisticRecord[];
  goodsReceipts: GoodsReceiptRecord[];
  issues: string[];
  progressPercent: number;
}

export interface TraceInput {
  spk: SpkRecord;
  procurements: ProcurementRecord[];
  dbPos: DbPoRecord[];
  logistics: LogisticRecord[];
  goodsReceipts: GoodsReceiptRecord[];
  today?: string; // YYYY-MM-DD, untuk deteksi keterlambatan (bisa di-inject saat test)
}

/** Menelusuri satu SPK sampai PO, pengiriman, dan penerimaan barang, lengkap dengan temuan yang perlu ditindaklanjuti. */
export function buildTrace(input: TraceInput): TraceResult {
  const { spk } = input;
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const issues: string[] = [];

  const isTurnkey = spk.tipeSpk === 'Cons' && spk.metodeSpk === 'Turnkey';
  const isSurvey = spk.tipeSpk === 'Survey';
  const needsMaterial = !isTurnkey && !isSurvey;

  const lines = input.procurements.filter((p) => p.noSpk === spk.noSpk);
  const noPoSet = Array.from(new Set(lines.map((l) => l.noPo)));
  const logistics = input.logistics.filter((l) => l.noSpk === spk.noSpk);
  const goodsReceipts = input.goodsReceipts.filter((g) => g.noSpk === spk.noSpk);

  const pos = noPoSet.map((noPo) => {
    const poLines = lines.filter((l) => l.noPo === noPo);
    const detail: TracePoLine[] = poLines.map((line) => {
      const qtyReceived = calculateReceivedQty(goodsReceipts, noPo, line.kodeMaterial);
      return { line, qtyPo: line.qty, qtyReceived, remaining: Math.max(0, line.qty - qtyReceived) };
    });
    return { noPo, po: input.dbPos.find((d) => d.noPo === noPo) ?? null, lines: detail };
  });

  // --- Tahap SPK
  const spkApproved = spk.approvalCso === 'Approved';
  const spkStage: TraceStage = {
    key: 'spk',
    label: 'SPK',
    status: spk.approvalCso === 'Rejected' || spk.statusSpk === 'Dibatalkan' ? 'blocked' : spkApproved ? 'done' : 'in_progress',
    detail: `${spk.noSpk} · ${spk.tipeSpk}/${spk.metodeSpk} · Approval COO: ${spk.approvalCso}`,
  };
  if (spkStage.status === 'blocked') issues.push('SPK ditolak atau dibatalkan; proses turunan tidak boleh dilanjutkan.');
  if (spkStage.status === 'in_progress') issues.push('SPK belum disetujui COO.');

  // --- Tahap PO
  const totalPoLines = pos.reduce((n, p) => n + p.lines.length, 0);
  const poStage: TraceStage = needsMaterial
    ? {
        key: 'po',
        label: 'Procurement (PO)',
        status: totalPoLines > 0 ? 'done' : spkApproved ? 'in_progress' : 'pending',
        detail: totalPoLines > 0 ? `${pos.length} PO · ${totalPoLines} item` : 'Belum ada PO untuk SPK ini',
      }
    : { key: 'po', label: 'Procurement (PO)', status: 'not_required', detail: isTurnkey ? 'Turnkey: bebas pengadaan' : 'Survey: non-material' };
  if (needsMaterial && spkApproved && totalPoLines === 0) issues.push('SPK sudah disetujui tetapi belum ada PO material.');

  // --- Tahap approval PO
  const approvedPos = pos.filter((p) => p.po?.approvalCfo === 'Approved').length;
  const rejectedPos = pos.filter((p) => p.po?.approvalCfo === 'Rejected').length;
  const poApprovalStage: TraceStage = needsMaterial
    ? {
        key: 'po_approval',
        label: 'Approval CFO',
        status: pos.length === 0 ? 'pending' : rejectedPos > 0 ? 'blocked' : approvedPos === pos.length ? 'done' : 'in_progress',
        detail: pos.length === 0 ? '-' : `${approvedPos}/${pos.length} PO disetujui`,
      }
    : { key: 'po_approval', label: 'Approval CFO', status: 'not_required', detail: '-' };
  for (const p of pos) {
    if (p.po?.approvalCfo === 'Rejected') issues.push(`PO ${p.noPo} ditolak CFO.`);
    else if (p.po && p.po.approvalCfo !== 'Approved') issues.push(`PO ${p.noPo} menunggu approval CFO.`);
  }

  // --- Tahap logistik
  const shippable = logistics.filter((l) => l.statusPengiriman !== 'Tidak Perlu Kirim (Turnkey)');
  const arrived = shippable.filter((l) => l.statusPengiriman === 'Tiba di Site').length;
  const logisticsStage: TraceStage = needsMaterial
    ? {
        key: 'logistics',
        label: 'Logistik (DO)',
        status: shippable.length === 0 ? 'pending' : arrived === shippable.length ? 'done' : 'in_progress',
        detail: shippable.length === 0 ? 'Belum ada pengiriman' : `${arrived}/${shippable.length} pengiriman tiba di site`,
      }
    : { key: 'logistics', label: 'Logistik (DO)', status: 'not_required', detail: isTurnkey ? 'Turnkey: tidak perlu kirim' : 'Survey' };
  for (const l of shippable) {
    const late = l.statusPengiriman !== 'Tiba di Site' && l.estimasiTiba && l.estimasiTiba !== '-' && l.estimasiTiba < today;
    if (l.statusPengiriman === 'Terlambat' || late) issues.push(`Pengiriman ${l.noDo} melewati estimasi tiba (${l.estimasiTiba}).`);
  }

  // --- Tahap GR
  const allReceived = totalPoLines > 0 && pos.every((p) => p.lines.every((l) => l.remaining === 0));
  const anyReceived = pos.some((p) => p.lines.some((l) => l.qtyReceived > 0));
  const grStage: TraceStage = needsMaterial
    ? {
        key: 'gr',
        label: 'Goods Receipt',
        status: allReceived ? 'done' : anyReceived ? 'in_progress' : 'pending',
        detail: totalPoLines === 0 ? '-' : allReceived ? 'Semua item diterima penuh' : `${goodsReceipts.length} GR tercatat`,
      }
    : { key: 'gr', label: 'Goods Receipt', status: 'not_required', detail: '-' };
  for (const p of pos) {
    for (const l of p.lines) {
      if (l.qtyReceived > 0 && l.remaining > 0) issues.push(`${l.line.kodeMaterial} pada ${p.noPo} baru diterima ${l.qtyReceived}/${l.qtyPo}.`);
    }
  }
  for (const g of goodsReceipts) {
    if (g.statusPenerimaan === 'Pending QC') issues.push(`GR ${g.noGr} masih Pending QC.`);
    if (g.statusPenerimaan === 'Ditolak/Retur') issues.push(`GR ${g.noGr} ditolak/retur.`);
  }
  if (goodsReceipts.some((g) => !pos.some((p) => p.noPo === g.noPo))) issues.push('Ada GR yang merujuk PO di luar SPK ini.');

  const stages = [spkStage, poStage, poApprovalStage, logisticsStage, grStage];
  const relevant = stages.filter((s) => s.status !== 'not_required');
  const score = relevant.reduce((n, s) => n + (s.status === 'done' ? 1 : s.status === 'in_progress' ? 0.5 : 0), 0);
  const progressPercent = relevant.length ? Math.round((score / relevant.length) * 100) : 100;

  return { spk, stages, pos, logistics, goodsReceipts, issues, progressPercent };
}
