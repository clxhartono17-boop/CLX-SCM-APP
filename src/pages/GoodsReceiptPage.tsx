import React, { useEffect, useMemo, useState } from 'react';
import { FileDown, Plus } from 'lucide-react';
import { canEditLogistics } from '../../lib/rbac';
import type { GoodsReceiptRecord, GrStatus, ProcurementRecord } from '../../lib/types';
import { DataTable, type Column } from '../components/DataTable';
import { Layout } from '../components/Layout';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { formatDateShort } from '../utils/format';
import { generateGrPdf } from '../utils/pdfLoader';
import { calculateReceivedQty } from '../../lib/scmRules';

export function GoodsReceiptPage() {
  const { user } = useAuth();
  const canEdit = canEditLogistics(user);

  const [goodsReceipts, setGoodsReceipts] = useState<GoodsReceiptRecord[]>([]);
  const [procurements, setProcurements] = useState<ProcurementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [noGr, setNoGr] = useState('');
  const [tglGr, setTglGr] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedPoLineKey, setSelectedPoLineKey] = useState('');
  const [noDo, setNoDo] = useState('');
  const [qtyDiterima, setQtyDiterima] = useState(1);
  const [statusPenerimaan, setStatusPenerimaan] = useState<GrStatus>('Diterima Penuh');
  const [penerimaLogistik, setPenerimaLogistik] = useState('');
  const [catatan, setCatatan] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [grRes, procRes] = await Promise.all([
        apiFetch<{ goodsReceipts: GoodsReceiptRecord[] }>('/api/goods-receipt'),
        apiFetch<{ procurements: ProcurementRecord[] }>('/api/procurement'),
      ]);
      setGoodsReceipts(grRes.goodsReceipts);
      setProcurements(procRes.procurements);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat Goods Receipt.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const selectedPoLine = useMemo(
    () => procurements.find((p) => `${p.noPo}::${p.kodeMaterial}` === selectedPoLineKey),
    [procurements, selectedPoLineKey]
  );

  // Sisa qty yang belum diterima untuk satu baris PO (total qty PO dikurangi GR yang menambah stok).
  const getRemainingQty = (line: { noPo: string; kodeMaterial: string }) => {
    const qtyPo = procurements
      .filter((p) => p.noPo === line.noPo && p.kodeMaterial === line.kodeMaterial)
      .reduce((sum, p) => sum + p.qty, 0);
    return Math.max(0, qtyPo - calculateReceivedQty(goodsReceipts, line.noPo, line.kodeMaterial));
  };

  const suggestNoGr = () => {
    const taken = new Set(goodsReceipts.map((g) => g.noGr));
    let n = goodsReceipts.length + 1;
    let candidate = `GR-CLX-${String(n).padStart(3, '0')}`;
    while (taken.has(candidate)) {
      n += 1;
      candidate = `GR-CLX-${String(n).padStart(3, '0')}`;
    }
    return candidate;
  };

  const openCreate = () => {
    setError('');
    setNotice('');
    setNoGr(suggestNoGr());
    const firstLine = procurements[0];
    setSelectedPoLineKey(firstLine ? `${firstLine.noPo}::${firstLine.kodeMaterial}` : '');
    setNoDo('');
    setQtyDiterima(firstLine ? Math.max(1, getRemainingQty(firstLine)) : 1);
    setStatusPenerimaan('Diterima Penuh');
    setPenerimaLogistik(user?.userName ?? '');
    setCatatan('');
    setModalOpen(true);
  };

  const handleSelectPoLine = (key: string) => {
    setSelectedPoLineKey(key);
    const line = procurements.find((p) => `${p.noPo}::${p.kodeMaterial}` === key);
    if (line) setQtyDiterima(Math.max(1, getRemainingQty(line)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPoLine) return;
    setSaving(true);
    setError('');
    try {
      const res = await apiFetch<{ gr: GoodsReceiptRecord; stockTabUpdated: string | null }>(
        '/api/goods-receipt',
        {
          method: 'POST',
          body: JSON.stringify({
            noGr,
            tglGr,
            noPo: selectedPoLine.noPo,
            noDo,
            kodeMaterial: selectedPoLine.kodeMaterial,
            qtyDiterima,
            statusPenerimaan,
            penerimaLogistik,
            catatan,
          }),
        }
      );
      setModalOpen(false);
      if (res.stockTabUpdated) {
        setNotice(
          `Goods Receipt ${res.gr.noGr} tersimpan dan stok otomatis ditambahkan ke tab "${res.stockTabUpdated}".`
        );
      } else {
        setNotice(`Goods Receipt ${res.gr.noGr} tersimpan (stok belum bertambah karena status ${res.gr.statusPenerimaan}).`);
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan Goods Receipt.');
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<GoodsReceiptRecord>[] = [
    {
      key: 'noGr',
      header: 'No. GR & Tanggal',
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-[#0F4C81]">{r.noGr}</div>
          <div className="text-[11px] text-slate-500">{formatDateShort(r.tglGr)}</div>
        </div>
      ),
    },
    {
      key: 'po',
      header: 'Ref PO / DO / Site',
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-800">{r.noPo}</div>
          <div className="text-[11px] text-slate-500">
            DO: {r.noDo || '-'} · {r.siteId}
          </div>
        </div>
      ),
    },
    {
      key: 'kategori',
      header: 'Tujuan Stok',
      render: (r) => (
        <StatusBadge
          label={r.kategoriKebutuhan === 'Material Project' ? 'Stock Material Project' : 'Stock GA'}
          tone={r.kategoriKebutuhan === 'Material Project' ? 'brand' : 'warning'}
        />
      ),
    },
    {
      key: 'material',
      header: 'Item Material',
      render: (r) => (
        <div>
          <div className="text-xs font-semibold text-slate-900">{r.namaMaterial}</div>
          <div className="font-mono text-[11px] text-slate-500">{r.kodeMaterial}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Diterima / PO',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {r.qtyDiterima} / {r.qtyPo} {r.uom}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status & Penerima',
      render: (r) => (
        <div>
          <StatusBadge
            label={r.statusPenerimaan}
            tone={
              r.statusPenerimaan === 'Diterima Penuh'
                ? 'success'
                : r.statusPenerimaan === 'Diterima Sebagian'
                  ? 'brand'
                  : r.statusPenerimaan === 'Pending QC'
                    ? 'warning'
                    : 'danger'
            }
          />
          <div className="mt-1 text-[11px] text-slate-500">Oleh: {r.penerimaLogistik}</div>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'GR PDF',
      align: 'center',
      render: (r) => (
        <button
          type="button"
          onClick={() => generateGrPdf(r)}
          aria-label={`Download PDF ${r.noGr}`}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <FileDown className="h-3.5 w-3.5 text-[#0F4C81]" />
          <span>PDF</span>
        </button>
      ),
    },
  ];

  return (
    <Layout
      title="Goods Receipt (GR)"
      subtitle="Penerimaan barang PO yang otomatis memisahkan stok ke Stock Management vs Stock GA"
      actions={
        canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Catat Goods Receipt</span>
          </button>
        )
      }
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}

      <DataTable
        data={goodsReceipts}
        columns={columns}
        loading={loading}
        rowKey={(r) => r.id}
        searchPlaceholder="Cari No. GR, No. PO, material, atau penerima..."
        searchFilter={(r, q) =>
          r.noGr.toLowerCase().includes(q) ||
          r.noPo.toLowerCase().includes(q) ||
          r.namaMaterial.toLowerCase().includes(q) ||
          r.penerimaLogistik.toLowerCase().includes(q)
        }
        filterLabel="Status:"
        filterOptions={['Diterima Penuh', 'Diterima Sebagian', 'Pending QC', 'Ditolak/Retur']}
        filterMatch={(r, f) => r.statusPenerimaan === f}
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Catat Penerimaan Barang (Goods Receipt)"
        subtitle="Status Diterima Penuh / Sebagian otomatis menambah Stock Management (Material Project) atau Stock GA."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="gr-no" className="mb-1 block text-xs font-semibold text-slate-700">
                No. GR *
              </label>
              <input
                id="gr-no"
                type="text"
                required
                value={noGr}
                onChange={(e) => setNoGr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="gr-tgl" className="mb-1 block text-xs font-semibold text-slate-700">
                Tanggal GR *
              </label>
              <input
                id="gr-tgl"
                type="date"
                required
                value={tglGr}
                onChange={(e) => setTglGr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <SearchableSelect
                id="gr-po-line"
                label="Pilih No. PO & Item Material"
                required
                value={selectedPoLineKey}
                onChange={handleSelectPoLine}
                options={procurements.map((p) => ({
                  value: `${p.noPo}::${p.kodeMaterial}`,
                  label: `${p.noPo} — ${p.namaMaterial}`,
                  sublabel: `Kategori: ${p.kategoriKebutuhan} · Qty PO: ${p.qty} ${p.uom} · Site: ${p.siteId}`,
                }))}
              />
            </div>
          </div>

          {selectedPoLine && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#D7E3F0] bg-[#EFF5FB]/60 p-3.5 text-xs sm:grid-cols-3">
              <div>
                <span className="text-slate-500">Kategori Kebutuhan:</span>
                <div className="font-bold text-[#0F4C81]">{selectedPoLine.kategoriKebutuhan}</div>
              </div>
              <div>
                <span className="text-slate-500">Target Tab Stok:</span>
                <div className="font-semibold text-slate-900">
                  {selectedPoLine.kategoriKebutuhan === 'Material Project'
                    ? 'Stock Management'
                    : 'Stock GA'}
                </div>
              </div>
              <div>
                <span className="text-slate-500">Qty di PO:</span>
                <div className="font-mono font-semibold text-slate-900">
                  {selectedPoLine.qty} {selectedPoLine.uom}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="gr-do" className="mb-1 block text-xs font-semibold text-slate-700">
                No. DO Referensi
              </label>
              <input
                id="gr-do"
                type="text"
                value={noDo}
                onChange={(e) => setNoDo(e.target.value)}
                placeholder="DO-CLX-..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="gr-qty" className="mb-1 block text-xs font-semibold text-slate-700">
                Qty Diterima *
              </label>
              <input
                id="gr-qty"
                type="number"
                min="0"
                required
                value={qtyDiterima}
                onChange={(e) => setQtyDiterima(Math.max(0, Number(e.target.value)))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
              {selectedPoLine && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Sisa belum diterima: {getRemainingQty(selectedPoLine)} {selectedPoLine.uom}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="gr-status" className="mb-1 block text-xs font-semibold text-slate-700">
                Status Penerimaan *
              </label>
              <select
                id="gr-status"
                value={statusPenerimaan}
                onChange={(e) => setStatusPenerimaan(e.target.value as GrStatus)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="Diterima Penuh">Diterima Penuh</option>
                <option value="Diterima Sebagian">Diterima Sebagian</option>
                <option value="Pending QC">Pending QC</option>
                <option value="Ditolak/Retur">Ditolak/Retur</option>
              </select>
            </div>
            <div>
              <label htmlFor="gr-pic" className="mb-1 block text-xs font-semibold text-slate-700">
                Penerima (Logistik) *
              </label>
              <input
                id="gr-pic"
                type="text"
                required
                value={penerimaLogistik}
                onChange={(e) => setPenerimaLogistik(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="gr-catatan" className="mb-1 block text-xs font-semibold text-slate-700">
              Catatan QC / Penerimaan
            </label>
            <textarea
              id="gr-catatan"
              rows={2}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || !selectedPoLine}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C]"
            >
              {saving ? 'Menyimpan...' : 'Simpan & Update Stok'}
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
