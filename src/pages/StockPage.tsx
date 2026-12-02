import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  CheckCircle2,
  ClipboardCheck,
  History,
  Minus,
  Package,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { canAdjustStock } from '../../lib/rbac';
import type {
  KategoriKebutuhan,
  MasterItem,
  StockOpnameRecord,
  StockRecord,
} from '../../lib/types';
import { DataTable, type Column } from '../components/DataTable';
import { Layout } from '../components/Layout';
import { Modal } from '../components/Modal';
import { SearchableSelect, type SelectOption } from '../components/SearchableSelect';
import { getStockTone, StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { formatNumber, formatRupiah } from '../utils/format';

type StockViewTab = KategoriKebutuhan | 'Opname';

export function StockPage() {
  const { user } = useAuth();
  const canOpnameProject = canAdjustStock(user, 'Material Project');
  const canOpnameGa = canAdjustStock(user, 'GA');
  const canAnyOpname = canOpnameProject || canOpnameGa;

  const [activeTab, setActiveTab] = useState<StockViewTab>(() =>
    user?.permissions.ga && !user?.permissions.scm && !user?.permissions.logistic
      ? 'GA'
      : 'Material Project'
  );
  const canAdjustActiveTab =
    activeTab === 'Opname' ? false : canAdjustStock(user, activeTab);

  const [stockProject, setStockProject] = useState<StockRecord[]>([]);
  const [stockGa, setStockGa] = useState<StockRecord[]>([]);
  const [stockOpnames, setStockOpnames] = useState<StockOpnameRecord[]>([]);
  const [masterItems, setMasterItems] = useState<MasterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Modal Stok Keluar / Adjustment
  const [adjustItem, setAdjustItem] = useState<StockRecord | null>(null);
  const [qtyKeluarAdd, setQtyKeluarAdd] = useState(1);
  const [minStok, setMinStok] = useState(5);
  const [saving, setSaving] = useState(false);

  // Modal Stock Opname
  const [opnameOpen, setOpnameOpen] = useState(false);
  const [opnameCategory, setOpnameCategory] = useState<KategoriKebutuhan>(() =>
    canOpnameProject ? 'Material Project' : 'GA'
  );
  const [opnameDate, setOpnameDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [opnameMaterialCode, setOpnameMaterialCode] = useState('');
  const [opnameCount, setOpnameCount] = useState('0');
  const [opnameMinStok, setOpnameMinStok] = useState(5);
  const [opnameNote, setOpnameNote] = useState('');
  const [opnameSaving, setOpnameSaving] = useState(false);
  const [opnameError, setOpnameError] = useState('');

  const loadStock = async () => {
    setLoading(true);
    setError('');
    try {
      const [stockRes, masterRes] = await Promise.all([
        apiFetch<{
          stockProject: StockRecord[];
          stockGa: StockRecord[];
          stockOpnames?: StockOpnameRecord[];
        }>('/api/stock'),
        apiFetch<{ items: MasterItem[] }>('/api/master').catch(() => ({ items: [] })),
      ]);
      setStockProject(stockRes.stockProject);
      setStockGa(stockRes.stockGa);
      setStockOpnames(stockRes.stockOpnames ?? []);
      setMasterItems(masterRes.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data stok.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStock();
  }, []);

  const currentData = activeTab === 'GA' ? stockGa : stockProject;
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
    setError('');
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
      setSuccessMsg(`Pengeluaran stok ${adjustItem.kodeMaterial} berhasil dicatat.`);
      await loadStock();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui stok.');
    } finally {
      setSaving(false);
    }
  };

  const openOpnameModal = (preset?: StockRecord) => {
    const defaultCat: KategoriKebutuhan = preset
      ? preset.kategori
      : activeTab === 'GA' && canOpnameGa
        ? 'GA'
        : canOpnameProject
          ? 'Material Project'
          : 'GA';

    setOpnameCategory(defaultCat);
    setOpnameDate(new Date().toISOString().slice(0, 10));
    setOpnameNote('');
    setOpnameError('');

    if (preset) {
      setOpnameMaterialCode(preset.kodeMaterial);
      setOpnameCount(String(preset.stokAkhir));
      setOpnameMinStok(preset.minStok);
    } else {
      const list = defaultCat === 'GA' ? stockGa : stockProject;
      const firstStock = list[0];
      const firstMaster = masterItems.find((m) => m.category === defaultCat);
      if (firstStock) {
        setOpnameMaterialCode(firstStock.kodeMaterial);
        setOpnameCount(String(firstStock.stokAkhir));
        setOpnameMinStok(firstStock.minStok);
      } else if (firstMaster) {
        setOpnameMaterialCode(firstMaster.materialCode);
        setOpnameCount('0');
        setOpnameMinStok(5);
      } else {
        setOpnameMaterialCode('');
        setOpnameCount('0');
        setOpnameMinStok(5);
      }
    }
    setOpnameOpen(true);
  };

  const opnameCategoryStockList = opnameCategory === 'GA' ? stockGa : stockProject;

  const opnameMaterialOptions: SelectOption[] = useMemo(() => {
    const map = new Map<string, SelectOption>();
    for (const s of opnameCategoryStockList) {
      map.set(s.kodeMaterial, {
        value: s.kodeMaterial,
        label: s.namaMaterial,
        sublabel: `Stok Sistem: ${formatNumber(s.stokAkhir)} ${s.uom} · ${s.spec || 'Tanpa spec'}`,
      });
    }
    for (const m of masterItems) {
      if (m.category !== opnameCategory) continue;
      if (!map.has(m.materialCode)) {
        map.set(m.materialCode, {
          value: m.materialCode,
          label: m.materialName,
          sublabel: `Master Item (Stok Sistem: 0 ${m.uom}) · ${m.spec || 'Tanpa spec'}`,
        });
      }
    }
    return Array.from(map.values());
  }, [opnameCategory, opnameCategoryStockList, masterItems]);

  const selectedOpnameStock = opnameCategoryStockList.find(
    (s) => s.kodeMaterial === opnameMaterialCode
  );
  const selectedOpnameMaster = masterItems.find(
    (m) => m.materialCode === opnameMaterialCode
  );

  const previewStokSistem = selectedOpnameStock ? selectedOpnameStock.stokAkhir : 0;
  const previewUom = selectedOpnameStock?.uom || selectedOpnameMaster?.uom || 'Unit';
  const previewHargaSatuan = selectedOpnameStock
    ? selectedOpnameStock.hargaSatuan
    : (selectedOpnameMaster?.price ?? 0);
  const parsedOpnameCount =
    opnameCount.trim() === '' || !Number.isFinite(Number(opnameCount))
      ? NaN
      : Math.max(0, Math.round(Number(opnameCount)));
  const previewSelisih = Number.isFinite(parsedOpnameCount)
    ? parsedOpnameCount - previewStokSistem
    : 0;
  const previewNilaiBaru = Number.isFinite(parsedOpnameCount)
    ? parsedOpnameCount * previewHargaSatuan
    : 0;

  const handleCategorySwitch = (nextCat: KategoriKebutuhan) => {
    setOpnameCategory(nextCat);
    setOpnameError('');
    const list = nextCat === 'GA' ? stockGa : stockProject;
    const firstStock = list[0];
    const firstMaster = masterItems.find((m) => m.category === nextCat);
    if (firstStock) {
      setOpnameMaterialCode(firstStock.kodeMaterial);
      setOpnameCount(String(firstStock.stokAkhir));
      setOpnameMinStok(firstStock.minStok);
    } else if (firstMaster) {
      setOpnameMaterialCode(firstMaster.materialCode);
      setOpnameCount('0');
      setOpnameMinStok(5);
    } else {
      setOpnameMaterialCode('');
      setOpnameCount('0');
      setOpnameMinStok(5);
    }
  };

  const handleMaterialSelect = (code: string) => {
    setOpnameMaterialCode(code);
    setOpnameError('');
    const existing = opnameCategoryStockList.find((s) => s.kodeMaterial === code);
    if (existing) {
      setOpnameCount(String(existing.stokAkhir));
      setOpnameMinStok(existing.minStok);
    } else {
      setOpnameCount('0');
      setOpnameMinStok(5);
    }
  };

  const handleSubmitOpname = async (e: React.FormEvent) => {
    e.preventDefault();
    setOpnameError('');
    if (!opnameMaterialCode) {
      setOpnameError('Pilih material terlebih dahulu.');
      return;
    }
    if (!Number.isFinite(parsedOpnameCount) || parsedOpnameCount < 0) {
      setOpnameError('Hasil Stock Opname wajib berupa angka >= 0.');
      return;
    }

    setOpnameSaving(true);
    try {
      const res = await apiFetch<{
        records: StockOpnameRecord[];
        stockProject: StockRecord[];
        stockGa: StockRecord[];
      }>('/api/stock/opname', {
        method: 'POST',
        body: JSON.stringify({
          tglOpname: opnameDate,
          items: [
            {
              kategori: opnameCategory,
              kodeMaterial: opnameMaterialCode,
              stokOpname: parsedOpnameCount,
              minStok: opnameMinStok,
              catatan: opnameNote,
            },
          ],
        }),
      });
      setStockProject(res.stockProject);
      setStockGa(res.stockGa);
      setOpnameOpen(false);
      setSuccessMsg(
        `Stock Opname ${opnameMaterialCode} (${opnameCategory}) tersimpan. Stok Awal baru: ${formatNumber(parsedOpnameCount)} ${previewUom} & histori tercatat di sheet Stock Opname.`
      );
      await loadStock();
    } catch (err) {
      setOpnameError(err instanceof Error ? err.message : 'Gagal menyimpan hasil Stock Opname.');
    } finally {
      setOpnameSaving(false);
    }
  };

  const columns: Column<StockRecord>[] = [
    {
      key: 'kode',
      header: 'Kode & Material',
      render: (r) => (
        <div className="min-w-[200px]">
          <div className="font-mono text-xs font-semibold text-[#0F4C81] whitespace-nowrap">
            {r.kodeMaterial}
          </div>
          <div className="text-xs font-semibold text-slate-900">{r.namaMaterial}</div>
          <div className="text-[11px] text-slate-500">{r.spec}</div>
        </div>
      ),
    },
    {
      key: 'awal',
      header: 'Stok Awal',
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
        canAdjustActiveTab ? (
          <div className="flex items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={() => openOpnameModal(r)}
              aria-label={`Stock Opname ${r.kodeMaterial}`}
              className="inline-flex items-center gap-1 rounded-lg border border-[#0F4C81]/30 bg-[#EFF5FB] px-2.5 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-[#DCE9F6] whitespace-nowrap"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>Opname</span>
            </button>
            <button
              type="button"
              onClick={() => openAdjust(r)}
              aria-label={`Stok Keluar ${r.kodeMaterial}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              <span>Stok Keluar</span>
            </button>
          </div>
        ) : (
          <span className="text-xs text-slate-400">Read-Only</span>
        ),
    },
  ];

  const opnameColumns: Column<StockOpnameRecord>[] = [
    {
      key: 'id',
      header: 'ID & Tanggal',
      render: (r) => (
        <div className="whitespace-nowrap">
          <div className="font-mono text-xs font-semibold text-[#0F4C81]">{r.idOpname}</div>
          <div className="text-[11px] text-slate-500 tabular-nums">{r.tglOpname}</div>
        </div>
      ),
    },
    {
      key: 'kategori',
      header: 'Kategori',
      render: (r) => (
        <StatusBadge
          label={r.kategori}
          tone={r.kategori === 'GA' ? 'warning' : 'brand'}
        />
      ),
    },
    {
      key: 'material',
      header: 'Kode & Material',
      render: (r) => (
        <div className="min-w-[180px]">
          <div className="font-mono text-xs font-semibold text-slate-900">{r.kodeMaterial}</div>
          <div className="text-xs font-medium text-slate-800">{r.namaMaterial}</div>
          {r.spec && <div className="text-[11px] text-slate-500">{r.spec}</div>}
        </div>
      ),
    },
    {
      key: 'sistem',
      header: 'Stok Sistem',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs text-slate-600 tabular-nums">
          {formatNumber(r.stokSistem)} {r.uom}
        </span>
      ),
    },
    {
      key: 'opname',
      header: 'Hasil Opname (Stok Awal)',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
          {formatNumber(r.stokOpname)} {r.uom}
        </span>
      ),
    },
    {
      key: 'selisih',
      header: 'Selisih',
      align: 'right',
      render: (r) => {
        if (r.selisih > 0) {
          return (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-700 tabular-nums">
              <TrendingUp className="h-3 w-3" />
              +{formatNumber(r.selisih)}
            </span>
          );
        }
        if (r.selisih < 0) {
          return (
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-xs font-semibold text-rose-700 tabular-nums">
              <TrendingDown className="h-3 w-3" />
              {formatNumber(r.selisih)}
            </span>
          );
        }
        return (
          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-medium text-slate-600 tabular-nums">
            <Minus className="h-3 w-3" />0
          </span>
        );
      },
    },
    {
      key: 'nilai',
      header: 'Nilai Stok Baru',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {formatRupiah(r.nilaiStokBaru)}
        </span>
      ),
    },
    {
      key: 'petugas',
      header: 'Petugas & Catatan',
      render: (r) => (
        <div className="min-w-[140px]">
          <div className="text-xs font-medium text-slate-800">{r.petugas}</div>
          <div className="text-[11px] text-slate-500">{r.catatan || '-'}</div>
        </div>
      ),
    },
  ];

  return (
    <Layout
      title="Stock & Stock Opname"
      subtitle="Inventaris Material Project & GA dengan penyesuaian fisik Stock Opname sebagai Stok Awal"
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Summary Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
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

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Histori Stock Opname</span>
            <History className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatNumber(stockOpnames.length)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {stockOpnames[0]
              ? `Terakhir: ${stockOpnames[0].tglOpname} (${stockOpnames[0].kodeMaterial})`
              : 'Tercatat di sheet Stock Opname'}
          </div>
        </div>
      </div>

      {/* Tabs + Primary Stock Opname CTA */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Kategori Inventaris Stok"
          className="grid w-full grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 sm:inline-flex sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'Material Project'}
            onClick={() => setActiveTab('Material Project')}
            className={`rounded-lg px-2 py-2 text-center text-[11px] font-semibold whitespace-nowrap sm:px-3.5 sm:text-xs ${
              activeTab === 'Material Project'
                ? 'bg-[#0F4C81] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="sm:hidden">Project ({stockProject.length})</span>
            <span className="hidden sm:inline">Stock Material Project ({stockProject.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'GA'}
            onClick={() => setActiveTab('GA')}
            className={`rounded-lg px-2 py-2 text-center text-[11px] font-semibold whitespace-nowrap sm:px-3.5 sm:text-xs ${
              activeTab === 'GA'
                ? 'bg-[#0F4C81] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Stock GA ({stockGa.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'Opname'}
            onClick={() => setActiveTab('Opname')}
            className={`rounded-lg px-2 py-2 text-center text-[11px] font-semibold whitespace-nowrap sm:px-3.5 sm:text-xs ${
              activeTab === 'Opname'
                ? 'bg-[#0F4C81] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="sm:hidden">Opname ({stockOpnames.length})</span>
            <span className="hidden sm:inline">Histori Stock Opname ({stockOpnames.length})</span>
          </button>
        </div>

        {canAnyOpname && (
          <button
            type="button"
            onClick={() => openOpnameModal()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#0A365C]"
          >
            <ClipboardCheck className="h-4 w-4" />
            <span>Input Stock Opname</span>
          </button>
        )}
      </div>

      {activeTab === 'Opname' ? (
        <DataTable
          key="opname-history"
          data={stockOpnames}
          columns={opnameColumns}
          loading={loading}
          rowKey={(r, idx) => `${r.idOpname}-${r.kodeMaterial}-${idx}`}
          searchPlaceholder="Cari ID opname, material, petugas, catatan..."
          searchFilter={(r, q) =>
            r.idOpname.toLowerCase().includes(q) ||
            r.kodeMaterial.toLowerCase().includes(q) ||
            r.namaMaterial.toLowerCase().includes(q) ||
            r.petugas.toLowerCase().includes(q) ||
            r.catatan.toLowerCase().includes(q)
          }
          filterLabel="Kategori:"
          filterOptions={['Material Project', 'GA']}
          filterMatch={(r, f) => r.kategori === f}
          emptyTitle="Belum ada histori Stock Opname"
          emptyDescription="Klik 'Input Stock Opname' untuk menghitung stok fisik Material Project atau GA dan menjadikannya Stok Awal baru."
        />
      ) : (
        <DataTable
          key={`stock-${activeTab}`}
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
      )}

      {/* Modal Catat Stok Keluar */}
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

      {/* Modal Input Stock Opname */}
      <Modal
        open={opnameOpen}
        onClose={() => setOpnameOpen(false)}
        title="Input Stock Opname (Penyesuaian Stok Awal)"
        subtitle="Hasil hitung fisik akan menetapkan Stok Awal baru dan dicatat ke tab 'Stock Opname'"
      >
        <form onSubmit={handleSubmitOpname} className="space-y-4">
          {opnameError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {opnameError}
            </div>
          )}

          <div className="rounded-lg border border-[#0F4C81]/20 bg-[#EFF5FB] px-3.5 py-2.5 text-xs text-[#0F4C81]">
            Hasil Stock Opname akan menjadi <strong>Stok Awal baru</strong> (Qty Masuk &amp; Qty
            Keluar di-reset ke <strong>0</strong>) sehingga Stok Akhir sama dengan hasil opname.
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="opn-kategori"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Kategori Stok
              </label>
              <select
                id="opn-kategori"
                value={opnameCategory}
                onChange={(e) => handleCategorySwitch(e.target.value as KategoriKebutuhan)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
              >
                {canOpnameProject && <option value="Material Project">Material Project</option>}
                {canOpnameGa && <option value="GA">GA</option>}
              </select>
            </div>

            <div>
              <label htmlFor="opn-tgl" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Tanggal Opname
              </label>
              <input
                id="opn-tgl"
                type="date"
                required
                value={opnameDate}
                onChange={(e) => setOpnameDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
              />
            </div>
          </div>

          <SearchableSelect
            id="opn-material"
            label={`Material (${opnameCategory})`}
            value={opnameMaterialCode}
            options={opnameMaterialOptions}
            placeholder="Pilih kode atau nama material..."
            required
            onChange={handleMaterialSelect}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="opn-count"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Hasil Hitung Fisik / Stock Opname ({previewUom}){' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                id="opn-count"
                type="number"
                min="0"
                required
                value={opnameCount}
                onChange={(e) => setOpnameCount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-[#0F4C81] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="opn-min" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Batas Minimum Stok ({previewUom})
              </label>
              <input
                id="opn-min"
                type="number"
                min="0"
                value={opnameMinStok}
                onChange={(e) => setOpnameMinStok(Math.max(0, Number(e.target.value)))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-[#0F4C81] focus:outline-none"
              />
            </div>
          </div>

          {opnameMaterialCode && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-4">
              <div>
                <div className="text-[11px] font-medium text-slate-500">Stok Sistem</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-slate-800 tabular-nums">
                  {formatNumber(previewStokSistem)} {previewUom}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500">Stok Awal Baru</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[#0F4C81] tabular-nums">
                  {Number.isFinite(parsedOpnameCount) ? formatNumber(parsedOpnameCount) : '-'} {previewUom}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500">Selisih</div>
                <div
                  className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                    previewSelisih > 0
                      ? 'text-emerald-700'
                      : previewSelisih < 0
                        ? 'text-rose-700'
                        : 'text-slate-700'
                  }`}
                >
                  {previewSelisih > 0 ? `+${formatNumber(previewSelisih)}` : formatNumber(previewSelisih)}{' '}
                  {previewUom}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500">Nilai Stok Baru</div>
                <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {formatRupiah(previewNilaiBaru)}
                </div>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="opn-catatan" className="mb-1.5 block text-xs font-semibold text-slate-700">
              Catatan Opname (Opsional)
            </label>
            <input
              id="opn-catatan"
              type="text"
              value={opnameNote}
              onChange={(e) => setOpnameNote(e.target.value)}
              placeholder="Contoh: Opname bulanan gudang pusat / selisih rusak"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOpnameOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={opnameSaving || !opnameMaterialCode}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] disabled:opacity-50"
            >
              {opnameSaving ? 'Menyimpan Opname...' : 'Simpan Hasil Stock Opname'}
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
