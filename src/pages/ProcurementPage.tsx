import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Plus } from 'lucide-react';
import { canEditProcurement } from '../../lib/rbac';
import { calculatePoLineTotal, evaluateProcurementSpk } from '../../lib/scmRules';
import type {
  KategoriKebutuhan,
  MasterDropdown,
  MasterItem,
  ProcurementRecord,
  SpkRecord,
} from '../../lib/types';
import { DataTable, type Column } from '../components/DataTable';
import { Layout } from '../components/Layout';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { getApprovalTone, StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { formatDateShort, formatRupiah } from '../utils/format';

export function ProcurementPage() {
  const { user } = useAuth();
  const canCreate = canEditProcurement(user);

  const [procurements, setProcurements] = useState<ProcurementRecord[]>([]);
  const [spks, setSpks] = useState<SpkRecord[]>([]);
  const [masterItems, setMasterItems] = useState<MasterItem[]>([]);
  const [dropdown, setDropdown] = useState<MasterDropdown | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [noPo, setNoPo] = useState('');
  const [tglPo, setTglPo] = useState(() => new Date().toISOString().slice(0, 10));
  const [noSpk, setNoSpk] = useState('');
  const [vendor, setVendor] = useState('');
  const [kategoriKebutuhan, setKategoriKebutuhan] = useState<KategoriKebutuhan>('Material Project');
  const [kodeMaterial, setKodeMaterial] = useState('');
  const [qty, setQty] = useState(1);
  const [termin, setTermin] = useState('');
  const [catatan, setCatatan] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [procRes, spkRes, masterRes] = await Promise.all([
        apiFetch<{ procurements: ProcurementRecord[] }>('/api/procurement'),
        apiFetch<{ spks: SpkRecord[] }>('/api/spk'),
        apiFetch<{ items: MasterItem[]; dropdown: MasterDropdown }>('/api/master'),
      ]);
      setProcurements(procRes.procurements);
      setSpks(spkRes.spks);
      setMasterItems(masterRes.items);
      setDropdown(masterRes.dropdown);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data Procurement.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const selectedSpk = useMemo(() => spks.find((s) => s.noSpk === noSpk), [spks, noSpk]);
  const spkEval = useMemo(() => evaluateProcurementSpk(selectedSpk), [selectedSpk]);
  const selectedItem = useMemo(
    () => masterItems.find((m) => m.materialCode === kodeMaterial),
    [masterItems, kodeMaterial]
  );

  const filteredItems = useMemo(
    () => masterItems.filter((m) => m.category === kategoriKebutuhan),
    [masterItems, kategoriKebutuhan]
  );

  const totalHarga = calculatePoLineTotal(qty, selectedItem?.price ?? 0);

  const handleOpenCreate = () => {
    setError('');
    const defaultSpk =
      spks.find((s) => s.tipeSpk === 'Cons' && (s.metodeSpk === 'CLX' || s.metodeSpk === 'Mandiri')) ??
      spks[0];
    setNoPo(`PO-CLX-${new Date().toISOString().slice(2, 7).replace('-', '')}-${String(procurements.length + 1).padStart(3, '0')}`);
    setNoSpk(defaultSpk?.noSpk ?? '');
    setVendor(dropdown?.mitra[0] ?? '');
    setKategoriKebutuhan('Material Project');
    const firstItem = masterItems.find((m) => m.category === 'Material Project');
    setKodeMaterial(firstItem?.materialCode ?? '');
    setQty(1);
    setTermin(dropdown?.termin[0] ?? '');
    setCatatan('');
    setModalOpen(true);
  };

  const handleCategoryChange = (cat: KategoriKebutuhan) => {
    setKategoriKebutuhan(cat);
    const firstMatch = masterItems.find((m) => m.category === cat);
    setKodeMaterial(firstMatch?.materialCode ?? '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiFetch('/api/procurement', {
        method: 'POST',
        body: JSON.stringify({
          noPo,
          tglPo,
          noSpk,
          vendor,
          kategoriKebutuhan,
          kodeMaterial,
          qty,
          termin,
          catatan,
        }),
      });
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengajuan PO.');
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<ProcurementRecord>[] = [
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
      key: 'spk',
      header: 'Ref SPK & Site',
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-800">{r.noSpk}</div>
          <div className="text-xs text-slate-600">{r.siteId} · {r.namaLokasi}</div>
        </div>
      ),
    },
    {
      key: 'kategori',
      header: 'Kategori',
      render: (r) => (
        <StatusBadge
          label={r.kategoriKebutuhan}
          tone={r.kategoriKebutuhan === 'Material Project' ? 'brand' : 'warning'}
        />
      ),
    },
    {
      key: 'material',
      header: 'Item Material',
      render: (r) => (
        <div>
          <div className="text-xs font-semibold text-slate-900">
            <span className="font-mono text-slate-500">{r.kodeMaterial}</span> · {r.namaMaterial}
          </div>
          <div className="text-[11px] text-slate-500">{r.vendor}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Qty',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs tabular-nums">
          {r.qty} {r.uom}
        </span>
      ),
    },
    {
      key: 'totalHarga',
      header: 'Total Harga',
      align: 'right',
      render: (r) => (
        <div className="font-mono text-xs font-semibold tabular-nums">
          {formatRupiah(r.totalHarga)}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Approval CFO',
      render: (r) => <StatusBadge label={r.approvalCfo} tone={getApprovalTone(r.approvalCfo)} />,
    },
  ];

  return (
    <Layout
      title="Procurement"
      subtitle="Pengajuan PO material berdasarkan No. SPK, cek Turnkey/Mandiri, dan Master Item"
      actions={
        canCreate && (
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Buat Pengajuan PO</span>
          </button>
        )
      }
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <DataTable
        data={procurements}
        columns={columns}
        loading={loading}
        rowKey={(r) => r.id}
        searchPlaceholder="Cari No. PO, No. SPK, material, atau vendor..."
        searchFilter={(r, q) =>
          r.noPo.toLowerCase().includes(q) ||
          r.noSpk.toLowerCase().includes(q) ||
          r.namaMaterial.toLowerCase().includes(q) ||
          r.vendor.toLowerCase().includes(q)
        }
        filterLabel="Kategori:"
        filterOptions={['Material Project', 'GA']}
        filterMatch={(r, f) => r.kategoriKebutuhan === f}
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Input Pengajuan PO Procurement"
        subtitle="Sistem otomatis memvalidasi metode SPK (Turnkey vs Mandiri) dan harga Master Item."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="po-no" className="mb-1.5 block text-xs font-semibold text-slate-700">
                No. PO *
              </label>
              <input
                id="po-no"
                type="text"
                required
                value={noPo}
                onChange={(e) => setNoPo(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label htmlFor="po-tgl" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Tanggal PO *
              </label>
              <input
                id="po-tgl"
                type="date"
                required
                value={tglPo}
                onChange={(e) => setTglPo(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <SearchableSelect
                id="po-spk"
                label="Pilih No. SPK (SPK Management)"
                required
                value={noSpk}
                onChange={setNoSpk}
                options={spks.map((s) => ({
                  value: s.noSpk,
                  label: `${s.siteId} — ${s.namaLokasi}`,
                  sublabel: `Tipe: ${s.tipeSpk} · Metode: ${s.metodeSpk} · CSO: ${s.approvalCso} · Mitra: ${s.mitra}`,
                }))}
              />
            </div>
          </div>

          {selectedSpk && selectedSpk.approvalCso !== 'Approved' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
              <div>
                <div className="font-bold">SPK Belum Disetujui ({selectedSpk.approvalCso})</div>
                <div className="mt-0.5">
                  Pengajuan PO hanya dapat dibuat untuk SPK berstatus Approval Approved.
                </div>
              </div>
            </div>
          )}

          {/* Automatic SPK Method Status Banner */}
          {selectedSpk && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
                spkEval.mode === 'turnkey_exempt'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : spkEval.mode === 'mandiri_required'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              {spkEval.mode === 'turnkey_exempt' ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              )}
              <div>
                <div className="font-bold">{spkEval.badgeText}</div>
                <div className="mt-0.5">
                  {spkEval.mode === 'turnkey_exempt'
                    ? 'SPK ini berkategori Cons Turnkey. Pengadaan material ditanggung oleh Mitra sehingga Procurement tidak perlu menerbitkan PO.'
                    : spkEval.mode === 'mandiri_required'
                      ? `SPK berkategori Cons ${selectedSpk.metodeSpk}. Material wajib diadakan oleh tim Procurement SCM.`
                      : 'SPK bertipe Survey tidak memerlukan pengadaan material konstruksi.'}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="po-kategori" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Kategori Kebutuhan *
              </label>
              <select
                id="po-kategori"
                value={kategoriKebutuhan}
                onChange={(e) => handleCategoryChange(e.target.value as KategoriKebutuhan)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="Material Project">Material Project (Masuk Stock Management)</option>
                <option value="GA">GA (Masuk Stock GA)</option>
              </select>
            </div>

            <div>
              <label htmlFor="po-vendor" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Vendor / Supplier *
              </label>
              <select
                id="po-vendor"
                required
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">-- Pilih Vendor --</option>
                {(dropdown?.mitra ?? []).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <SearchableSelect
                id="po-material"
                label="Kode Material (Master Item)"
                required
                value={kodeMaterial}
                onChange={setKodeMaterial}
                options={filteredItems.map((m) => ({
                  value: m.materialCode,
                  label: m.materialName,
                  sublabel: `${m.spec} · ${m.uom} · ${formatRupiah(m.price)}`,
                }))}
              />
            </div>

            <div>
              <label htmlFor="po-qty" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Qty ({selectedItem?.uom || 'Unit'}) *
              </label>
              <input
                id="po-qty"
                type="number"
                min="1"
                required
                value={qty}
                onChange={(e) => setQty(Math.max(1, Number(e.target.value)))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="po-termin" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Termin Pembayaran
              </label>
              <select
                id="po-termin"
                value={termin}
                onChange={(e) => setTermin(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">-- Pilih Termin --</option>
                {(dropdown?.termin ?? []).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
            <div>
              <span className="text-slate-500">UoM:</span>
              <div className="font-semibold text-slate-900">{selectedItem?.uom || '-'}</div>
            </div>
            <div>
              <span className="text-slate-500">Harga Satuan:</span>
              <div className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatRupiah(selectedItem?.price ?? 0)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Total Harga (Excl. PPN):</span>
              <div className="font-mono text-sm font-bold text-[#0F4C81] tabular-nums">
                {formatRupiah(totalHarga)}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="po-catatan" className="mb-1.5 block text-xs font-semibold text-slate-700">
              Catatan Pengadaan
            </label>
            <textarea
              id="po-catatan"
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
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={
                saving ||
                spkEval.mode === 'turnkey_exempt' ||
                !kodeMaterial ||
                (selectedSpk ? selectedSpk.approvalCso !== 'Approved' : true)
              }
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Pengajuan PO'}
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
