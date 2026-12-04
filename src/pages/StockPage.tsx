import React, { useEffect, useState } from 'react';
import { ArrowUpDown, Package } from 'lucide-react';
import { canAdjustStock } from '../../lib/rbac';
import type { KategoriKebutuhan, StockRecord } from '../../lib/types';
import { DataTable, type Column } from '../components/DataTable';
import { Layout } from '../components/Layout';
import { Modal } from '../components/Modal';
import { getStockTone, StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { formatNumber, formatRupiah } from '../utils/format';

export function StockPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<KategoriKebutuhan>(() =>
    user?.permissions.ga && !user?.permissions.scm && !user?.permissions.logistic
      ? 'GA'
      : 'Material Project'
  );
  const canAdjust = canAdjustStock(user, activeTab);
  const [stockProject, setStockProject] = useState<StockRecord[]>([]);
  const [stockGa, setStockGa] = useState<StockRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [adjustItem, setAdjustItem] = useState<StockRecord | null>(null);
  const [qtyKeluarAdd, setQtyKeluarAdd] = useState(1);
  const [minStok, setMinStok] = useState(5);
  const [saving, setSaving] = useState(false);

  const loadStock = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ stockProject: StockRecord[]; stockGa: StockRecord[] }>(
        '/api/stock'
      );
      setStockProject(res.stockProject);
      setStockGa(res.stockGa);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data stok.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStock();
  }, []);

  const currentData = activeTab === 'Material Project' ? stockProject : stockGa;
  const totalProjectValue = stockProject.reduce((sum, s) => sum + s.nilaiStok, 0);
  const totalGaValue = stockGa.reduce((sum, s) => sum + s.nilaiStok, 0);

  const openAdjust = (item: StockRecord) => {
    setAdjustItem(item);
    setQtyKeluarAdd(1);
    setMinStok(item.minStok);
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustItem) return;
    setSaving(true);
    try {
      await apiFetch('/api/stock/adjust', {
        method: 'POST',
        body: JSON.stringify({
          kategori: adjustItem.kategori,
          kodeMaterial: adjustItem.kodeMaterial,
          qtyKeluarAdd,
          minStok,
        }),
      });
      setAdjustItem(null);
      await loadStock();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui stok.');
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<StockRecord>[] = [
    {
      key: 'kode',
      header: 'Kode & Material',
      render: (r) => (
        <div className="min-w-[200px]">
          <div className="font-mono text-xs font-semibold text-[#0F4C81] whitespace-nowrap">{r.kodeMaterial}</div>
          <div className="text-xs font-semibold text-slate-900">{r.namaMaterial}</div>
          <div className="text-[11px] text-slate-500">{r.spec}</div>
        </div>
      ),
    },
    {
      key: 'awal',
      header: 'Awal',
      align: 'right',
      render: (r) => <span className="font-mono text-xs tabular-nums">{formatNumber(r.stokAwal)}</span>,
    },
    {
      key: 'masuk',
      header: 'Masuk (GR)',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
          +{formatNumber(r.qtyMasuk)}
        </span>
      ),
    },
    {
      key: 'keluar',
      header: 'Keluar',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs text-slate-600 tabular-nums">
          -{formatNumber(r.qtyKeluar)}
        </span>
      ),
    },
    {
      key: 'akhir',
      header: 'Stok Akhir',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
          {formatNumber(r.stokAkhir)} {r.uom}
        </span>
      ),
    },
    {
      key: 'nilai',
      header: 'Nilai Stok (Rp)',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {formatRupiah(r.nilaiStok)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge label={r.statusStok} tone={getStockTone(r.statusStok)} />,
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'center',
      render: (r) =>
        canAdjust ? (
          <button
            type="button"
            onClick={() => openAdjust(r)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            <span>Stok Keluar</span>
          </button>
        ) : (
          <span className="text-xs text-slate-400">Read-Only</span>
        ),
    },
  ];

  return (
    <Layout
      title="Stock Management & Stock GA"
      subtitle="Pemisahan inventaris Material Project (tab Stock Management) dan GA (tab Stock GA)"
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Dual Total Stock Value Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Total Nilai Stock Material Project
            </span>
            <Package className="h-4 w-4 text-[#0F4C81]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0F4C81] tabular-nums">
            {formatRupiah(totalProjectValue)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {stockProject.length} item di tab Stock Management
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Nilai Stock GA</span>
            <Package className="h-4 w-4 text-amber-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatRupiah(totalGaValue)}
          </div>
          <div className="mt-1 text-xs text-slate-500">{stockGa.length} item di tab Stock GA</div>
        </div>
      </div>

      {/* Segmented Tabs */}
      <div className="mb-4 inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('Material Project')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'Material Project'
              ? 'bg-[#0F4C81] text-white shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Stock Material Project ({stockProject.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('GA')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'GA'
              ? 'bg-[#0F4C81] text-white shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Stock GA ({stockGa.length})
        </button>
      </div>

      <DataTable
        data={currentData}
        columns={columns}
        loading={loading}
        rowKey={(r) => r.kodeMaterial}
        searchPlaceholder="Cari kode atau nama material..."
        searchFilter={(r, q) =>
          r.kodeMaterial.toLowerCase().includes(q) ||
          r.namaMaterial.toLowerCase().includes(q) ||
          r.spec.toLowerCase().includes(q)
        }
        filterLabel="Status Stok:"
        filterOptions={['Aman', 'Perlu Restock', 'Habis']}
        filterMatch={(r, f) => r.statusStok === f}
      />

      <Modal
        open={Boolean(adjustItem)}
        onClose={() => setAdjustItem(null)}
        title={`Catat Pengeluaran Stok — ${adjustItem?.kodeMaterial ?? ''}`}
        subtitle={adjustItem?.namaMaterial}
      >
        <form onSubmit={handleAdjust} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="stk-out" className="mb-1 block text-xs font-semibold text-slate-700">
                Tambah Qty Keluar ({adjustItem?.uom})
              </label>
              <input
                id="stk-out"
                type="number"
                min="0"
                max={adjustItem?.stokAkhir ?? 9999}
                value={qtyKeluarAdd}
                onChange={(e) => setQtyKeluarAdd(Math.max(0, Number(e.target.value)))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="stk-min" className="mb-1 block text-xs font-semibold text-slate-700">
                Batas Minimum Stok
              </label>
              <input
                id="stk-min"
                type="number"
                min="0"
                value={minStok}
                onChange={(e) => setMinStok(Math.max(0, Number(e.target.value)))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAdjustItem(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C]"
            >
              {saving ? 'Menyimpan...' : 'Simpan Mutasi Stok'}
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
