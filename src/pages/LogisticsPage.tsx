import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, FileDown, Pencil, Plus } from 'lucide-react';
import { canEditLogistics } from '../../lib/rbac';
import { evaluateLogisticsSpk } from '../../lib/scmRules';
import type {
  DbPoRecord,
  DeliveryStatus,
  LogisticRecord,
  MasterDropdown,
  SpkRecord,
} from '../../lib/types';
import { DataTable, type Column } from '../components/DataTable';
import { Layout } from '../components/Layout';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { formatDateShort } from '../utils/format';
import { generateDoPdf } from '../utils/pdfGenerator';

export function LogisticsPage() {
  const { user } = useAuth();
  const canEdit = canEditLogistics(user);

  const [logistics, setLogistics] = useState<LogisticRecord[]>([]);
  const [spks, setSpks] = useState<SpkRecord[]>([]);
  const [dbPos, setDbPos] = useState<DbPoRecord[]>([]);
  const [dropdown, setDropdown] = useState<MasterDropdown | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [isEdit, setIsEdit] = useState(false);
  const [saving, setSaving] = useState(false);

  const [editId, setEditId] = useState('');
  const [noSpk, setNoSpk] = useState('');
  const [noPo, setNoPo] = useState('');
  const [noDo, setNoDo] = useState('');
  const [ekspedisi, setEkspedisi] = useState('');
  const [tglKirim, setTglKirim] = useState(() => new Date().toISOString().slice(0, 10));
  const [estimasiTiba, setEstimasiTiba] = useState('');
  const [tglTibaAktual, setTglTibaAktual] = useState('');
  const [statusPengiriman, setStatusPengiriman] = useState<DeliveryStatus>('Menunggu Pickup');
  const [penerimaDiSite, setPenerimaDiSite] = useState('');
  const [noResi, setNoResi] = useState('');
  const [catatan, setCatatan] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [logRes, spkRes, poRes, masterRes] = await Promise.all([
        apiFetch<{ logistics: LogisticRecord[] }>('/api/logistics'),
        apiFetch<{ spks: SpkRecord[] }>('/api/spk'),
        apiFetch<{ dbPos: DbPoRecord[] }>('/api/db-po'),
        apiFetch<{ dropdown: MasterDropdown }>('/api/master'),
      ]);
      setLogistics(logRes.logistics);
      setSpks(spkRes.spks);
      setDbPos(poRes.dbPos);
      setDropdown(masterRes.dropdown);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data Logistik.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const selectedSpk = useMemo(() => spks.find((s) => s.noSpk === noSpk), [spks, noSpk]);
  const logisticsEval = useMemo(() => evaluateLogisticsSpk(selectedSpk), [selectedSpk]);
  const relatedPos = useMemo(() => dbPos.filter((p) => p.noSpk === noSpk), [dbPos, noSpk]);

  const openCreate = () => {
    setIsEdit(false);
    setEditId('');
    const defaultSpk =
      spks.find((s) => s.tipeSpk === 'Cons' && (s.metodeSpk === 'CLX' || s.metodeSpk === 'Mandiri')) ??
      spks[0];
    setNoSpk(defaultSpk?.noSpk ?? '');
    setNoPo('');
    setNoDo(`DO-CLX-${String(logistics.length + 1).padStart(3, '0')}`);
    setEkspedisi(dropdown?.expedition[0] ?? '');
    setTglKirim(new Date().toISOString().slice(0, 10));
    setEstimasiTiba('');
    setTglTibaAktual('');
    setStatusPengiriman('Menunggu Pickup');
    setPenerimaDiSite('');
    setNoResi('');
    setCatatan('');
    setModalOpen(true);
  };

  const openEdit = (r: LogisticRecord) => {
    setIsEdit(true);
    setEditId(r.id);
    setNoSpk(r.noSpk);
    setNoPo(r.noPo);
    setNoDo(r.noDo);
    setEkspedisi(r.ekspedisi);
    setTglKirim(r.tglKirim === '-' ? '' : r.tglKirim);
    setEstimasiTiba(r.estimasiTiba === '-' ? '' : r.estimasiTiba);
    setTglTibaAktual(r.tglTibaAktual === '-' ? '' : r.tglTibaAktual);
    setStatusPengiriman(r.statusPengiriman);
    setPenerimaDiSite(r.penerimaDiSite);
    setNoResi(r.noResi === '-' ? '' : r.noResi);
    setCatatan(r.catatan);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiFetch('/api/logistics', {
        method: 'POST',
        body: JSON.stringify({
          isEdit,
          id: editId || undefined,
          noSpk,
          noPo,
          noDo,
          ekspedisi,
          tglKirim,
          estimasiTiba,
          tglTibaAktual,
          statusPengiriman,
          penerimaDiSite,
          noResi,
          catatan,
        }),
      });
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengiriman logistik.');
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<LogisticRecord>[] = [
    {
      key: 'noDo',
      header: 'No. DO & SPK',
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-[#0F4C81]">{r.noDo}</div>
          <div className="text-[11px] text-slate-500">
            SPK: {r.noSpk} {r.noPo && r.noPo !== '-' ? `· PO: ${r.noPo}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'kewajiban',
      header: 'Kewajiban Kirim',
      render: (r) => (
        <StatusBadge
          label={r.statusKewajibanKirim}
          tone={r.metodeSpk === 'CLX' || r.metodeSpk === 'Mandiri' ? 'brand' : 'neutral'}
        />
      ),
    },
    {
      key: 'site',
      header: 'Site Tujuan',
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900">{r.siteId}</div>
          <div className="text-xs text-slate-600">{r.namaLokasi}</div>
        </div>
      ),
    },
    {
      key: 'ekspedisi',
      header: 'Ekspedisi & Jadwal',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-slate-900">{r.ekspedisi || '-'}</div>
          <div className="text-[11px] text-slate-500">
            Kirim: {formatDateShort(r.tglKirim)} · ETA: {formatDateShort(r.estimasiTiba)}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status Pengiriman',
      render: (r) => (
        <div>
          <StatusBadge
            label={r.statusPengiriman}
            tone={
              r.statusPengiriman === 'Tiba di Site'
                ? 'success'
                : r.statusPengiriman === 'Terlambat'
                  ? 'danger'
                  : r.statusPengiriman === 'Tidak Perlu Kirim (Turnkey)'
                    ? 'neutral'
                    : 'brand'
            }
          />
          {r.penerimaDiSite && (
            <div className="mt-1 text-[11px] text-slate-500">PIC: {r.penerimaDiSite}</div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi & DO PDF',
      align: 'center',
      render: (r) => (
        <div className="flex items-center justify-center gap-1.5">
          {canEdit && r.metodeSpk !== 'Turnkey' && (
            <button
              type="button"
              onClick={() => openEdit(r)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Update</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => generateDoPdf(r)}
            aria-label={`Download DO PDF ${r.noDo}`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileDown className="h-3.5 w-3.5 text-[#0F4C81]" />
            <span>DO PDF</span>
          </button>
        </div>
      ),
    },
  ];

  return (
    <Layout
      title="Logistic & Delivery"
      subtitle="Kontrol pengiriman material berdasarkan SPK (Turnkey otomatis Non-Delivery vs Mandiri Wajib Kirim)"
      actions={
        canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Input Pengiriman / DO</span>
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
        data={logistics}
        columns={columns}
        loading={loading}
        rowKey={(r) => r.id}
        searchPlaceholder="Cari No. DO, No. SPK, Site ID, atau ekspedisi..."
        searchFilter={(r, q) =>
          r.noDo.toLowerCase().includes(q) ||
          r.noSpk.toLowerCase().includes(q) ||
          r.siteId.toLowerCase().includes(q) ||
          r.ekspedisi.toLowerCase().includes(q)
        }
        filterLabel="Status:"
        filterOptions={[
          'Menunggu Pickup',
          'Dalam Pengiriman',
          'Tiba di Site',
          'Terlambat',
          'Tidak Perlu Kirim (Turnkey)',
        ]}
        filterMatch={(r, f) => r.statusPengiriman === f}
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={isEdit ? `Update Pengiriman ${noDo}` : 'Catat Pengiriman / Delivery Order'}
        subtitle="Sistem otomatis mengecek Metode SPK untuk menentukan kewajiban pengiriman material."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <SearchableSelect
            id="log-spk"
            label="Pilih No. SPK"
            required
            disabled={isEdit}
            value={noSpk}
            onChange={setNoSpk}
            options={spks.map((s) => ({
              value: s.noSpk,
              label: `${s.siteId} — ${s.namaLokasi}`,
              sublabel: `Tipe: ${s.tipeSpk} · Metode: ${s.metodeSpk}`,
            }))}
          />

          {selectedSpk && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
                logisticsEval.canShip
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {logisticsEval.canShip ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              )}
              <div>
                <div className="font-bold">{logisticsEval.badgeText}</div>
                <div className="mt-0.5">
                  {logisticsEval.canShip
                    ? 'Silakan lengkapi No. DO, Ekspedisi, jadwal pengiriman, dan penerima di site.'
                    : 'Metode Turnkey / Survey tidak memerlukan pengiriman material dari gudang CLX. Field pengiriman dinonaktifkan.'}
                </div>
              </div>
            </div>
          )}

          {logisticsEval.canShip && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="log-do" className="mb-1 block text-xs font-semibold text-slate-700">
                  No. DO *
                </label>
                <input
                  id="log-do"
                  type="text"
                  required
                  value={noDo}
                  onChange={(e) => setNoDo(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="log-po" className="mb-1 block text-xs font-semibold text-slate-700">
                  No. PO Terkait
                </label>
                <select
                  id="log-po"
                  value={noPo}
                  onChange={(e) => setNoPo(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">-- Pilih No. PO (Opsional) --</option>
                  {relatedPos.map((p) => (
                    <option key={p.noPo} value={p.noPo}>
                      {p.noPo} ({p.vendor})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="log-exp" className="mb-1 block text-xs font-semibold text-slate-700">
                  Ekspedisi *
                </label>
                <select
                  id="log-exp"
                  required
                  value={ekspedisi}
                  onChange={(e) => setEkspedisi(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">-- Pilih Ekspedisi --</option>
                  {(dropdown?.expedition ?? []).map((ex) => (
                    <option key={ex} value={ex}>
                      {ex}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="log-resi" className="mb-1 block text-xs font-semibold text-slate-700">
                  No. Resi / Armada
                </label>
                <input
                  id="log-resi"
                  type="text"
                  value={noResi}
                  onChange={(e) => setNoResi(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="log-tgl-kirim" className="mb-1 block text-xs font-semibold text-slate-700">
                  Tgl Kirim
                </label>
                <input
                  id="log-tgl-kirim"
                  type="date"
                  value={tglKirim}
                  onChange={(e) => setTglKirim(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="log-eta" className="mb-1 block text-xs font-semibold text-slate-700">
                  Estimasi Tiba
                </label>
                <input
                  id="log-eta"
                  type="date"
                  value={estimasiTiba}
                  onChange={(e) => setEstimasiTiba(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="log-actual" className="mb-1 block text-xs font-semibold text-slate-700">
                  Tgl Tiba Aktual
                </label>
                <input
                  id="log-actual"
                  type="date"
                  value={tglTibaAktual}
                  onChange={(e) => setTglTibaAktual(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="log-status" className="mb-1 block text-xs font-semibold text-slate-700">
                  Status Pengiriman
                </label>
                <select
                  id="log-status"
                  value={statusPengiriman}
                  onChange={(e) => setStatusPengiriman(e.target.value as DeliveryStatus)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="Menunggu Pickup">Menunggu Pickup</option>
                  <option value="Dalam Pengiriman">Dalam Pengiriman</option>
                  <option value="Tiba di Site">Tiba di Site</option>
                  <option value="Terlambat">Terlambat</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="log-pic" className="mb-1 block text-xs font-semibold text-slate-700">
                  Penerima di Site
                </label>
                <input
                  id="log-pic"
                  type="text"
                  value={penerimaDiSite}
                  onChange={(e) => setPenerimaDiSite(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="log-catatan" className="mb-1 block text-xs font-semibold text-slate-700">
              Catatan Pengiriman
            </label>
            <textarea
              id="log-catatan"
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
              disabled={saving || !noSpk}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C]"
            >
              {saving ? 'Menyimpan...' : 'Simpan Pengiriman'}
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
