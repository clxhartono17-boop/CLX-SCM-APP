import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  CheckCircle2,
  ClipboardCheck,
  History,
  Layers,
  Minus,
  Package,
  Trash2,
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

interface OpnameDraftRow {
  key: string;
  kategori: KategoriKebutuhan;
  kodeMaterial: string;
  namaMaterial: string;
  spec: string;
  uom: string;
  stokSistem: number;
  hargaSatuan: number;
  stokOpname: string;
  minStok: string;
  catatan: string;
}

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

  // Modal Stock Opname (Multi-item batch)
  const [opnameOpen, setOpnameOpen] = useState(false);
  const [opnameCategory, setOpnameCategory] = useState<KategoriKebutuhan>(() =>
    canOpnameProject ? 'Material Project' : 'GA'
  );
  const [opnameDate, setOpnameDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [opnameNote, setOpnameNote] = useState('');
  const [opnamePickerCode, setOpnamePickerCode] = useState('');
  const [opnameRows, setOpnameRows] = useState<OpnameDraftRow[]>([]);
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

  const buildDraftRow = (
    kategori: KategoriKebutuhan,
    kodeMaterial: string
  ): OpnameDraftRow | null => {
    const list = kategori === 'GA' ? stockGa : stockProject;
    const existing = list.find((s) => s.kodeMaterial === kodeMaterial);
    const master = masterItems.find((m) => m.materialCode === kodeMaterial);
    if (!existing && !master) return null;
    const stokSistem = existing ? existing.stokAkhir : 0;
    return {
      key: `${kategori}:${kodeMaterial}`,
      kategori,
      kodeMaterial,
      namaMaterial: existing?.namaMaterial || master?.materialName || kodeMaterial,
      spec: existing?.spec || master?.spec || '',
      uom: existing?.uom || master?.uom || 'Unit',
      stokSistem,
      hargaSatuan: existing ? existing.hargaSatuan : (master?.price ?? 0),
      stokOpname: String(stokSistem),
      minStok: String(existing ? existing.minStok : 5),
      catatan: '',
    };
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
    setOpnamePickerCode('');
    setOpnameError('');

    if (preset) {
      setOpnameRows([
        {
          key: `${preset.kategori}:${preset.kodeMaterial}`,
          kategori: preset.kategori,
          kodeMaterial: preset.kodeMaterial,
          namaMaterial: preset.namaMaterial,
          spec: preset.spec,
          uom: preset.uom,
          stokSistem: preset.stokAkhir,
          hargaSatuan: preset.hargaSatuan,
          stokOpname: String(preset.stokAkhir),
          minStok: String(preset.minStok),
          catatan: '',
        },
      ]);
    } else {
      const list = defaultCat === 'GA' ? stockGa : stockProject;
      if (list.length > 0) {
        setOpnameRows([
          {
            key: `${defaultCat}:${list[0].kodeMaterial}`,
            kategori: defaultCat,
            kodeMaterial: list[0].kodeMaterial,
            namaMaterial: list[0].namaMaterial,
            spec: list[0].spec,
            uom: list[0].uom,
            stokSistem: list[0].stokAkhir,
            hargaSatuan: list[0].hargaSatuan,
            stokOpname: String(list[0].stokAkhir),
            minStok: String(list[0].minStok),
            catatan: '',
          },
        ]);
      } else {
        setOpnameRows([]);
      }
    }
    setOpnameOpen(true);
  };

  const opnameCategoryStockList = opnameCategory === 'GA' ? stockGa : stockProject;

  const opnameMaterialOptions: SelectOption[] = useMemo(() => {
    const selectedKeys = new Set(opnameRows.map((r) => r.key));
    const map = new Map<string, SelectOption>();
    for (const s of opnameCategoryStockList) {
      const key = `${opnameCategory}:${s.kodeMaterial}`;
      if (selectedKeys.has(key)) continue;
      map.set(s.kodeMaterial, {
        value: s.kodeMaterial,
        label: s.namaMaterial,
        sublabel: `Stok Sistem: ${formatNumber(s.stokAkhir)} ${s.uom} · ${s.spec || 'Tanpa spec'}`,
      });
    }
    for (const m of masterItems) {
      if (m.category !== opnameCategory) continue;
      const key = `${opnameCategory}:${m.materialCode}`;
      if (selectedKeys.has(key)) continue;
      if (!map.has(m.materialCode)) {
        map.set(m.materialCode, {
          value: m.materialCode,
          label: m.materialName,
          sublabel: `Master Item (Stok Sistem: 0 ${m.uom}) · ${m.spec || 'Tanpa spec'}`,
        });
      }
    }
    return Array.from(map.values());
  }, [opnameCategory, opnameCategoryStockList, masterItems, opnameRows]);

  const handleCategorySwitch = (nextCat: KategoriKebutuhan) => {
    setOpnameCategory(nextCat);
    setOpnamePickerCode('');
    setOpnameError('');
  };

  const handleAddOpnameMaterial = (code: string) => {
    if (!code) return;
    setOpnameError('');
    const key = `${opnameCategory}:${code}`;
    if (opnameRows.some((r) => r.key === key)) {
      setOpnamePickerCode('');
      return;
    }
    const row = buildDraftRow(opnameCategory, code);
    if (row) {
      setOpnameRows((prev) => [...prev, row]);
    }
    setOpnamePickerCode('');
  };

  const handleLoadAllCategoryItems = () => {
    setOpnameError('');
    setOpnameRows((prev) => {
      const existingKeys = new Set(prev.map((r) => r.key));
      const additions: OpnameDraftRow[] = [];
      for (const s of opnameCategoryStockList) {
        const key = `${opnameCategory}:${s.kodeMaterial}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        additions.push({
          key,
          kategori: opnameCategory,
          kodeMaterial: s.kodeMaterial,
          namaMaterial: s.namaMaterial,
          spec: s.spec,
          uom: s.uom,
          stokSistem: s.stokAkhir,
          hargaSatuan: s.hargaSatuan,
          stokOpname: String(s.stokAkhir),
          minStok: String(s.minStok),
          catatan: '',
        });
      }
      return [...prev, ...additions];
    });
  };

  const handleUpdateOpnameRow = (
    key: string,
    field: 'stokOpname' | 'minStok' | 'catatan',
    value: string
  ) => {
    setOpnameRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, [field]: value } : row))
    );
  };

  const handleRemoveOpnameRow = (key: string) => {
    setOpnameRows((prev) => prev.filter((row) => row.key !== key));
  };

  const opnameBatchSummary = useMemo(() => {
    let totalNilaiBaru = 0;
    let changedCount = 0;
    for (const row of opnameRows) {
      const parsed =
        row.stokOpname.trim() === '' || !Number.isFinite(Number(row.stokOpname))
          ? NaN
          : Math.max(0, Math.round(Number(row.stokOpname)));
      if (Number.isFinite(parsed)) {
        totalNilaiBaru += parsed * row.hargaSatuan;
        if (parsed !== row.stokSistem) changedCount += 1;
      }
    }
    return { totalNilaiBaru, changedCount };
  }, [opnameRows]);

  const handleSubmitOpname = async (e: React.FormEvent) => {
    e.preventDefault();
    setOpnameError('');
    if (opnameRows.length === 0) {
      setOpnameError('Tambahkan minimal 1 item material ke daftar Stock Opname.');
      return;
    }

    const payloadItems: Array<{
      kategori: KategoriKebutuhan;
      kodeMaterial: string;
      stokOpname: number;
      minStok: number;
      catatan: string;
    }> = [];

    for (const row of opnameRows) {
      const rawCount = row.stokOpname.trim();
      const parsedCount = Number(rawCount);
      if (rawCount === '' || !Number.isFinite(parsedCount) || parsedCount < 0) {
        setOpnameError(
          `Hasil Stock Opname untuk ${row.kodeMaterial} wajib diisi angka >= 0.`
        );
        return;
      }
      const parsedMin = Number(row.minStok);
      const safeMin =
        row.minStok.trim() !== '' && Number.isFinite(parsedMin) && parsedMin >= 0
          ? Math.round(parsedMin)
          : 5;
      payloadItems.push({
        kategori: row.kategori,
        kodeMaterial: row.kodeMaterial,
        stokOpname: Math.round(parsedCount),
        minStok: safeMin,
        catatan: row.catatan.trim() || opnameNote.trim(),
      });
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
          catatan: opnameNote.trim(),
          items: payloadItems,
        }),
      });
      setStockProject(res.stockProject);
      setStockGa(res.stockGa);
      setOpnameOpen(false);
      setSuccessMsg(
        `Stock Opname untuk ${res.records.length} item berhasil disimpan sebagai Stok Awal baru & tercatat di sheet Stock Opname.`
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

      {/* Modal Input Stock Opname (Multi-Item) */}
      <Modal
        open={opnameOpen}
        onClose={() => setOpnameOpen(false)}
        title="Input Stock Opname (Multi-Item)"
        subtitle="Tambahkan satu atau beberapa item sekaligus. Hasil hitung fisik akan menjadi Stok Awal baru dan tercatat di tab 'Stock Opname'."
        maxWidthClass="max-w-4xl"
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="opn-kategori"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Kategori Sumber Material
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

            <div>
              <label
                htmlFor="opn-catatan"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Catatan Umum (Opsional)
              </label>
              <input
                id="opn-catatan"
                type="text"
                value={opnameNote}
                onChange={(e) => setOpnameNote(e.target.value)}
                placeholder="Contoh: Opname bulanan gudang"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
              />
            </div>
          </div>

          {/* Quick Add & Bulk Load Bar */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:flex-row sm:items-end">
            <div className="flex-1">
              <SearchableSelect
                id="opn-material"
                label={`Tambah Material (${opnameCategory}) ke Daftar`}
                value={opnamePickerCode}
                options={opnameMaterialOptions}
                placeholder="Pilih material untuk ditambahkan ke daftar..."
                onChange={handleAddOpnameMaterial}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleLoadAllCategoryItems}
                disabled={opnameCategoryStockList.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81]/30 bg-white px-3 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-[#EFF5FB] disabled:opacity-50"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Muat Semua {opnameCategory} ({opnameCategoryStockList.length})</span>
              </button>
              {opnameRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOpnameRows([])}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  Kosongkan
                </button>
              )}
            </div>
          </div>

          {/* Multi-Item Editable List */}
          {opnameRows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-8 text-center">
              <p className="text-xs font-semibold text-slate-700">
                Belum ada item di daftar Stock Opname
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Pilih material dari dropdown di atas atau klik &ldquo;Muat Semua&rdquo; untuk
                menginput beberapa item sekaligus.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="hidden grid-cols-12 gap-3 px-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:grid">
                <div className="col-span-4">Material &amp; Stok Sistem</div>
                <div className="col-span-2">Hasil Opname</div>
                <div className="col-span-2">Min Stok</div>
                <div className="col-span-3">Catatan Baris &amp; Nilai</div>
                <div className="col-span-1 text-right">Aksi</div>
              </div>

              <div className="max-h-[38vh] space-y-2 overflow-y-auto pr-1">
                {opnameRows.map((row) => {
                  const parsed =
                    row.stokOpname.trim() === '' || !Number.isFinite(Number(row.stokOpname))
                      ? NaN
                      : Math.max(0, Math.round(Number(row.stokOpname)));
                  const selisih = Number.isFinite(parsed) ? parsed - row.stokSistem : 0;
                  const nilaiBaru = Number.isFinite(parsed) ? parsed * row.hargaSatuan : 0;

                  return (
                    <div
                      key={row.key}
                      className="grid grid-cols-1 items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-12 sm:items-center"
                    >
                      <div className="sm:col-span-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-[#0F4C81]">
                            {row.kodeMaterial}
                          </span>
                          <StatusBadge
                            label={row.kategori}
                            tone={row.kategori === 'GA' ? 'warning' : 'brand'}
                          />
                        </div>
                        <div className="mt-0.5 text-xs font-semibold text-slate-900">
                          {row.namaMaterial}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Sistem:{' '}
                          <span className="font-mono font-semibold text-slate-700 tabular-nums">
                            {formatNumber(row.stokSistem)} {row.uom}
                          </span>
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor={`opn-count-${row.key}`}
                          className="mb-1 block text-[11px] font-semibold text-slate-600 sm:hidden"
                        >
                          Hasil Opname ({row.uom})
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            id={`opn-count-${row.key}`}
                            aria-label={`Hasil opname ${row.kodeMaterial}`}
                            type="number"
                            min="0"
                            required
                            value={row.stokOpname}
                            onChange={(e) =>
                              handleUpdateOpnameRow(row.key, 'stokOpname', e.target.value)
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-[#0F4C81] focus:outline-none"
                          />
                          <span className="text-[11px] text-slate-500 sm:hidden">{row.uom}</span>
                        </div>
                        <div
                          className={`mt-1 font-mono text-[11px] font-semibold tabular-nums ${
                            !Number.isFinite(parsed)
                              ? 'text-slate-400'
                              : selisih > 0
                                ? 'text-emerald-700'
                                : selisih < 0
                                  ? 'text-rose-700'
                                  : 'text-slate-500'
                          }`}
                        >
                          Selisih:{' '}
                          {!Number.isFinite(parsed)
                            ? '-'
                            : selisih > 0
                              ? `+${formatNumber(selisih)}`
                              : formatNumber(selisih)}{' '}
                          {row.uom}
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor={`opn-min-${row.key}`}
                          className="mb-1 block text-[11px] font-semibold text-slate-600 sm:hidden"
                        >
                          Min Stok ({row.uom})
                        </label>
                        <input
                          id={`opn-min-${row.key}`}
                          aria-label={`Min stok ${row.kodeMaterial}`}
                          type="number"
                          min="0"
                          value={row.minStok}
                          onChange={(e) =>
                            handleUpdateOpnameRow(row.key, 'minStok', e.target.value)
                          }
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm text-slate-900 tabular-nums focus:border-[#0F4C81] focus:outline-none"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor={`opn-note-${row.key}`}
                          className="mb-1 block text-[11px] font-semibold text-slate-600 sm:hidden"
                        >
                          Catatan Baris
                        </label>
                        <input
                          id={`opn-note-${row.key}`}
                          aria-label={`Catatan ${row.kodeMaterial}`}
                          type="text"
                          value={row.catatan}
                          onChange={(e) =>
                            handleUpdateOpnameRow(row.key, 'catatan', e.target.value)
                          }
                          placeholder="Catatan item (opsional)"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                        />
                        <div className="mt-1 font-mono text-[11px] text-slate-600 tabular-nums">
                          Nilai: {formatRupiah(nilaiBaru)}
                        </div>
                      </div>

                      <div className="flex justify-end sm:col-span-1">
                        <button
                          type="button"
                          onClick={() => handleRemoveOpnameRow(row.key)}
                          aria-label={`Hapus ${row.kodeMaterial} dari daftar opname`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 p-2 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                          <span className="text-xs sm:hidden">Hapus</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Batch Summary & Submit */}
          <div className="flex flex-col gap-3 border-t border-slate-200 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              <span>
                Total Item: <strong className="text-slate-900">{opnameRows.length}</strong>
              </span>
              <span>
                Ada Selisih:{' '}
                <strong className="text-slate-900">{opnameBatchSummary.changedCount}</strong>
              </span>
              <span>
                Total Nilai Baru:{' '}
                <strong className="font-mono text-[#0F4C81] tabular-nums">
                  {formatRupiah(opnameBatchSummary.totalNilaiBaru)}
                </strong>
              </span>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpnameOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={opnameSaving || opnameRows.length === 0}
                className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] disabled:opacity-50"
              >
                {opnameSaving
                  ? 'Menyimpan Opname...'
                  : `Simpan Stock Opname (${opnameRows.length} Item)`}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
