import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { canEditGeneral } from '../../lib/rbac';
import type { GaReadinessRecord, QuerySite, ReadinessStepStatus } from '../../lib/types';
import { DataTable, type Column } from '../components/DataTable';
import { Layout } from '../components/Layout';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { formatDateShort } from '../utils/format';

const STEP_OPTIONS: ReadinessStepStatus[] = ['Belum Mulai', 'Proses', 'Selesai', 'Kendala'];

export function GaReadinessPage() {
  const { user } = useAuth();
  const editable = canEditGeneral(user);

  const [records, setRecords] = useState<GaReadinessRecord[]>([]);
  const [sites, setSites] = useState<QuerySite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [isEdit, setIsEdit] = useState(false);
  const [saving, setSaving] = useState(false);

  const [siteId, setSiteId] = useState('');
  const [statusIzinLandlord, setStatusIzinLandlord] = useState<ReadinessStepStatus>('Proses');
  const [statusSik, setStatusSik] = useState<ReadinessStepStatus>('Belum Mulai');
  const [statusNidiSloBpujl, setStatusNidiSloBpujl] =
    useState<ReadinessStepStatus>('Belum Mulai');
  const [kesiapanK3, setKesiapanK3] = useState<ReadinessStepStatus>('Proses');
  const [targetSelesai, setTargetSelesai] = useState('2026-12-15');
  const [statusKesiapanGa, setStatusKesiapanGa] =
    useState<GaReadinessRecord['statusKesiapanGa']>('In Progress');
  const [catatan, setCatatan] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [gaRes, masterRes] = await Promise.all([
        apiFetch<{ records: GaReadinessRecord[] }>('/api/ga-readiness'),
        apiFetch<{ sites: QuerySite[] }>('/api/master'),
      ]);
      setRecords(gaRes.records);
      setSites(masterRes.sites);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat GA & Site Readiness.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const selectedSite = useMemo(() => sites.find((s) => s.siteId === siteId), [sites, siteId]);

  const openCreate = () => {
    setIsEdit(false);
    setSiteId(sites[0]?.siteId ?? '');
    setStatusIzinLandlord('Proses');
    setStatusSik('Belum Mulai');
    setStatusNidiSloBpujl('Belum Mulai');
    setKesiapanK3('Proses');
    setTargetSelesai('2026-12-15');
    setStatusKesiapanGa('In Progress');
    setCatatan('');
    setModalOpen(true);
  };

  const openEdit = (r: GaReadinessRecord) => {
    setIsEdit(true);
    setSiteId(r.siteId);
    setStatusIzinLandlord(r.statusIzinLandlord);
    setStatusSik(r.statusSik);
    setStatusNidiSloBpujl(r.statusNidiSloBpujl);
    setKesiapanK3(r.kesiapanK3);
    setTargetSelesai(r.targetSelesai);
    setStatusKesiapanGa(r.statusKesiapanGa);
    setCatatan(r.catatan);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiFetch('/api/ga-readiness', {
        method: 'POST',
        body: JSON.stringify({
          isEdit,
          siteId,
          namaLokasi: selectedSite?.locationName,
          kotaProvinsi: selectedSite ? `${selectedSite.city}, ${selectedSite.province}` : '',
          bdPic: selectedSite?.bdPic,
          statusIzinLandlord,
          statusSik,
          statusNidiSloBpujl,
          kesiapanK3,
          targetSelesai,
          statusKesiapanGa,
          catatan,
        }),
      });
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kesiapan site.');
    } finally {
      setSaving(false);
    }
  };

  const stepTone = (s: ReadinessStepStatus) =>
    s === 'Selesai' ? 'success' : s === 'Proses' ? 'brand' : s === 'Kendala' ? 'danger' : 'neutral';

  const columns: Column<GaReadinessRecord>[] = [
    {
      key: 'siteId',
      header: 'Site ID & Lokasi',
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-[#0F4C81]">{r.siteId}</div>
          <div className="text-xs font-medium text-slate-900">{r.namaLokasi}</div>
          <div className="text-[11px] text-slate-500">
            {r.kotaProvinsi} · BD: {r.bdPic}
          </div>
        </div>
      ),
    },
    {
      key: 'landlord',
      header: 'Izin Landlord',
      render: (r) => <StatusBadge label={r.statusIzinLandlord} tone={stepTone(r.statusIzinLandlord)} />,
    },
    {
      key: 'sik',
      header: 'Status SIK',
      render: (r) => <StatusBadge label={r.statusSik} tone={stepTone(r.statusSik)} />,
    },
    {
      key: 'nidi',
      header: 'NIDI / SLO / BPUJL',
      render: (r) => (
        <StatusBadge label={r.statusNidiSloBpujl} tone={stepTone(r.statusNidiSloBpujl)} />
      ),
    },
    {
      key: 'k3',
      header: 'K3 & Operasional',
      render: (r) => <StatusBadge label={r.kesiapanK3} tone={stepTone(r.kesiapanK3)} />,
    },
    {
      key: 'overall',
      header: 'Status GA & Target',
      render: (r) => (
        <div>
          <StatusBadge
            label={r.statusKesiapanGa}
            tone={
              r.statusKesiapanGa === 'Ready'
                ? 'success'
                : r.statusKesiapanGa === 'Hold'
                  ? 'danger'
                  : 'warning'
            }
          />
          <div className="mt-1 text-[11px] text-slate-500">
            Target: {formatDateShort(r.targetSelesai)}
          </div>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'center',
      render: (r) =>
        editable ? (
          <button
            type="button"
            onClick={() => openEdit(r)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Update</span>
          </button>
        ) : (
          <span className="text-xs text-slate-400">Read-Only</span>
        ),
    },
  ];

  return (
    <Layout
      title="GA & Site Readiness"
      subtitle="Monitoring perizinan Landlord, SIK, NIDI/SLO/BPUJL, dan K3 operasional site"
      actions={
        editable && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Site Readiness</span>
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
        data={records}
        columns={columns}
        loading={loading}
        rowKey={(r) => r.siteId}
        searchPlaceholder="Cari Site ID, nama lokasi, kota, atau BD PIC..."
        searchFilter={(r, q) =>
          r.siteId.toLowerCase().includes(q) ||
          r.namaLokasi.toLowerCase().includes(q) ||
          r.kotaProvinsi.toLowerCase().includes(q) ||
          r.bdPic.toLowerCase().includes(q)
        }
        filterLabel="Kesiapan:"
        filterOptions={['Ready', 'In Progress', 'Hold']}
        filterMatch={(r, f) => r.statusKesiapanGa === f}
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={isEdit ? `Update Readiness ${siteId}` : 'Input GA & Site Readiness'}
        subtitle="Nama Lokasi, Kota/Provinsi, dan BD PIC terisi otomatis dari tab Query."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <SearchableSelect
            id="ga-site"
            label="Site ID (Query)"
            required
            disabled={isEdit}
            value={siteId}
            onChange={setSiteId}
            options={sites.map((s) => ({
              value: s.siteId,
              label: s.locationName,
              sublabel: `${s.city}, ${s.province} · BD: ${s.bdPic}`,
            }))}
          />

          {selectedSite && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#D7E3F0] bg-[#EFF5FB]/60 p-3.5 text-xs sm:grid-cols-3">
              <div>
                <span className="text-slate-500">Nama Lokasi:</span>
                <div className="font-semibold text-slate-900">{selectedSite.locationName}</div>
              </div>
              <div>
                <span className="text-slate-500">Kota / Provinsi:</span>
                <div className="font-semibold text-slate-900">
                  {selectedSite.city}, {selectedSite.province}
                </div>
              </div>
              <div>
                <span className="text-slate-500">BD PIC:</span>
                <div className="font-semibold text-slate-900">{selectedSite.bdPic}</div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ga-landlord" className="mb-1 block text-xs font-semibold text-slate-700">
                Status Izin Landlord
              </label>
              <select
                id="ga-landlord"
                value={statusIzinLandlord}
                onChange={(e) => setStatusIzinLandlord(e.target.value as ReadinessStepStatus)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {STEP_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ga-sik" className="mb-1 block text-xs font-semibold text-slate-700">
                Status SIK
              </label>
              <select
                id="ga-sik"
                value={statusSik}
                onChange={(e) => setStatusSik(e.target.value as ReadinessStepStatus)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {STEP_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ga-nidi" className="mb-1 block text-xs font-semibold text-slate-700">
                Status NIDI / SLO / BPUJL
              </label>
              <select
                id="ga-nidi"
                value={statusNidiSloBpujl}
                onChange={(e) => setStatusNidiSloBpujl(e.target.value as ReadinessStepStatus)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {STEP_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ga-k3" className="mb-1 block text-xs font-semibold text-slate-700">
                Kesiapan K3 & Operasional
              </label>
              <select
                id="ga-k3"
                value={kesiapanK3}
                onChange={(e) => setKesiapanK3(e.target.value as ReadinessStepStatus)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {STEP_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ga-target" className="mb-1 block text-xs font-semibold text-slate-700">
                Target Selesai
              </label>
              <input
                id="ga-target"
                type="date"
                value={targetSelesai}
                onChange={(e) => setTargetSelesai(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="ga-overall" className="mb-1 block text-xs font-semibold text-slate-700">
                Status Kesiapan GA
              </label>
              <select
                id="ga-overall"
                value={statusKesiapanGa}
                onChange={(e) =>
                  setStatusKesiapanGa(e.target.value as GaReadinessRecord['statusKesiapanGa'])
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="Ready">Ready</option>
                <option value="In Progress">In Progress</option>
                <option value="Hold">Hold</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ga-catatan" className="mb-1 block text-xs font-semibold text-slate-700">
              Catatan
            </label>
            <textarea
              id="ga-catatan"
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
              disabled={saving || !siteId}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C]"
            >
              {saving ? 'Menyimpan...' : 'Simpan Readiness'}
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
