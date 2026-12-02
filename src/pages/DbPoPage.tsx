import React, { useEffect, useState } from 'react';
import { Check, FileDown, Link2, XCircle } from 'lucide-react';
import { canApproveCFO, canEditProcurement } from '../../lib/rbac';
import type { DbPoRecord, ProcurementRecord } from '../../lib/types';
import { DataTable, type Column } from '../components/DataTable';
import { Layout } from '../components/Layout';
import { Modal } from '../components/Modal';
import { getApprovalTone, StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { formatDateShort, formatRupiah } from '../utils/format';
import { generatePoPdf } from '../utils/pdfGenerator';

export function DbPoPage() {
  const { user } = useAuth();
  const isCfo = canApproveCFO(user);
  const canEdit = canEditProcurement(user) || isCfo;

  const [dbPos, setDbPos] = useState<DbPoRecord[]>([]);
  const [procurements, setProcurements] = useState<ProcurementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editTarget, setEditTarget] = useState<DbPoRecord | null>(null);
  const [statusPo, setStatusPo] = useState<DbPoRecord['statusPo']>('Open');
  const [linkPdfPo, setLinkPdfPo] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [poRes, procRes] = await Promise.all([
        apiFetch<{ dbPos: DbPoRecord[] }>('/api/db-po'),
        apiFetch<{ procurements: ProcurementRecord[] }>('/api/procurement'),
      ]);
      setDbPos(poRes.dbPos);
      setProcurements(procRes.procurements);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat DB PO.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCfoDecision = async (noPo: string, decision: 'Approved' | 'Rejected') => {
    setError('');
    try {
      const res = await apiFetch<{ dbPos: DbPoRecord[] }>('/api/db-po/update', {
        method: 'PUT',
        body: JSON.stringify({ noPo, approvalCfo: decision }),
      });
      setDbPos(res.dbPos);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui approval CFO.');
    }
  };

  const openEditMeta = (po: DbPoRecord) => {
    setEditTarget(po);
    setStatusPo(po.statusPo);
    setLinkPdfPo(po.linkPdfPo);
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ dbPos: DbPoRecord[] }>('/api/db-po/update', {
        method: 'PUT',
        body: JSON.stringify({ noPo: editTarget.noPo, statusPo, linkPdfPo }),
      });
      setDbPos(res.dbPos);
      setEditTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan metadata PO.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPdf = async (po: DbPoRecord) => {
    const items = procurements.filter((p) => p.noPo === po.noPo);
    await generatePoPdf(po, items);
  };

  const columns: Column<DbPoRecord>[] = [
    {
      key: 'noPo',
      header: 'No. PO & Tanggal',
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-[#0F4C81]">{r.noPo}</div>
          <div className="text-[11px] text-slate-500">{formatDateShort(r.tglPo)}</div>
        </div>
      ),
    },
    {
      key: 'ref',
      header: 'SPK, Site & Vendor',
      render: (r) => (
        <div>
          <div className="text-xs font-semibold text-slate-900">{r.vendor}</div>
          <div className="text-[11px] text-slate-500">
            {r.noSpk} · {r.siteId} ({r.totalItem} item)
          </div>
        </div>
      ),
    },
    {
      key: 'subtotal',
      header: 'Nilai PO',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">{formatRupiah(r.totalNilaiPo)}</span>
      ),
    },
    {
      key: 'ppn',
      header: 'PPN 11%',
      align: 'right',
      render: (r) => <span className="font-mono text-xs tabular-nums">{formatRupiah(r.ppn11)}</span>,
    },
    {
      key: 'grandTotal',
      header: 'Grand Total Inc. PPN',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs font-bold text-[#0F4C81] tabular-nums">
          {formatRupiah(r.grandTotal)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Approval & Status PO',
      render: (r) => (
        <div className="flex flex-col gap-1">
          <StatusBadge label={`CFO: ${r.approvalCfo}`} tone={getApprovalTone(r.approvalCfo)} />
          <span className="text-[11px] font-medium text-slate-600">Status: {r.statusPo}</span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi & PDF',
      align: 'center',
      render: (r) => (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {isCfo && r.approvalCfo === 'Pending' && (
            <>
              <button
                type="button"
                onClick={() => handleCfoDecision(r.noPo, 'Approved')}
                aria-label={`Approve PO ${r.noPo}`}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Approve</span>
              </button>
              <button
                type="button"
                onClick={() => handleCfoDecision(r.noPo, 'Rejected')}
                aria-label={`Reject PO ${r.noPo}`}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Reject</span>
              </button>
            </>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => openEditMeta(r)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Status/Link</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleDownloadPdf(r)}
            aria-label={`Cetak PDF PO ${r.noPo}`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileDown className="h-3.5 w-3.5 text-[#0F4C81]" />
            <span>PDF</span>
          </button>
        </div>
      ),
    },
  ];

  return (
    <Layout
      title="DB PO — Rekap Purchase Order"
      subtitle="Rekap otomatis per No. PO termasuk perhitungan PPN 11%, Grand Total, approval CFO, dan cetak PDF"
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <DataTable
        data={dbPos}
        columns={columns}
        loading={loading}
        rowKey={(r) => r.noPo}
        searchPlaceholder="Cari No. PO, SPK, Site ID, atau vendor..."
        searchFilter={(r, q) =>
          r.noPo.toLowerCase().includes(q) ||
          r.noSpk.toLowerCase().includes(q) ||
          r.vendor.toLowerCase().includes(q) ||
          r.siteId.toLowerCase().includes(q)
        }
        filterLabel="Status PO:"
        filterOptions={['Open', 'Partial GR', 'Closed', 'Cancelled']}
        filterMatch={(r, f) => r.statusPo === f}
      />

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Update Metadata ${editTarget?.noPo ?? ''}`}
        subtitle="Atur Status PO dan Link PDF PO tersimpan."
      >
        <form onSubmit={handleSaveMeta} className="space-y-4">
          <div>
            <label htmlFor="dbpo-status" className="mb-1.5 block text-xs font-semibold text-slate-700">
              Status PO
            </label>
            <select
              id="dbpo-status"
              value={statusPo}
              onChange={(e) => setStatusPo(e.target.value as DbPoRecord['statusPo'])}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="Open">Open</option>
              <option value="Partial GR">Partial GR</option>
              <option value="Closed">Closed</option>
              <option value="Cancelled">Cancelled</option>
            </select>
            <p className="mt-1 text-[11px] text-slate-500">
              Catatan: Status PO otomatis berubah menjadi Partial GR / Closed saat Goods Receipt tercatat.
            </p>
          </div>
          <div>
            <label htmlFor="dbpo-link" className="mb-1.5 block text-xs font-semibold text-slate-700">
              Link PDF PO (Drive / URL Dokumen)
            </label>
            <input
              id="dbpo-link"
              type="url"
              value={linkPdfPo}
              onChange={(e) => setLinkPdfPo(e.target.value)}
              placeholder="https://drive.google.com/..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C]"
            >
              {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
