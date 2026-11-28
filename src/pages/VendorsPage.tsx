import React, { useEffect, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { canEditVendors } from '../../lib/rbac';
import type { VendorRecord } from '../../lib/types';
import { DataTable, type Column } from '../components/DataTable';
import { Layout } from '../components/Layout';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { formatDateShort, formatRupiah } from '../utils/format';

const EMPTY_VENDOR: VendorRecord = {
  idVendor: '',
  namaVendor: '',
  kategori: 'Kontraktor EPC & Sipil',
  pic: '',
  noTelp: '',
  email: '',
  statusKontrak: 'Aktif',
  tglBerakhirKontrak: '2027-12-31',
  totalSpkAktif: 0,
  totalNilaiPo: 0,
  ratingSla: 4.5,
  catatan: '',
};

export function VendorsPage() {
  const { user } = useAuth();
  const editable = canEditVendors(user);

  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [isEdit, setIsEdit] = useState(false);
  const [form, setForm] = useState<VendorRecord>(EMPTY_VENDOR);
  const [saving, setSaving] = useState(false);

  const fetchVendors = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ vendors: VendorRecord[] }>('/api/vendors');
      setVendors(res.vendors);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data vendor.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVendors();
  }, []);

  const openCreate = () => {
    setIsEdit(false);
    setForm({
      ...EMPTY_VENDOR,
      idVendor: `VND-${String(vendors.length + 1).padStart(3, '0')}`,
    });
    setModalOpen(true);
  };

  const openEdit = (v: VendorRecord) => {
    setIsEdit(true);
    setForm({ ...v });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiFetch('/api/vendors', {
        method: 'POST',
        body: JSON.stringify({ ...form, isEdit }),
      });
      setModalOpen(false);
      await fetchVendors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan vendor.');
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<VendorRecord>[] = [
    {
      key: 'idVendor',
      header: 'ID Vendor',
      render: (r) => <span className="font-mono text-xs font-semibold text-[#0F4C81]">{r.idVendor}</span>,
    },
    {
      key: 'namaVendor',
      header: 'Nama Vendor & Kategori',
      render: (r) => (
        <div>
          <div className="font-semibold text-slate-900">{r.namaVendor}</div>
          <div className="text-xs text-slate-500">{r.kategori}</div>
        </div>
      ),
    },
    {
      key: 'pic',
      header: 'PIC & Kontak',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-slate-800">{r.pic || '-'}</div>
          <div className="text-slate-500">{r.noTelp} · {r.email}</div>
        </div>
      ),
    },
    {
      key: 'statusKontrak',
      header: 'Status Kontrak',
      render: (r) => (
        <div>
          <StatusBadge
            label={r.statusKontrak}
            tone={
              r.statusKontrak === 'Aktif'
                ? 'success'
                : r.statusKontrak === 'Akan Berakhir'
                  ? 'warning'
                  : 'danger'
            }
          />
          <div className="mt-1 text-[11px] text-slate-500">
            s/d {formatDateShort(r.tglBerakhirKontrak)}
          </div>
        </div>
      ),
    },
    {
      key: 'totalSpkAktif',
      header: 'SPK Aktif',
      align: 'right',
      render: (r) => <span className="font-mono font-semibold tabular-nums">{r.totalSpkAktif}</span>,
    },
    {
      key: 'totalNilaiPo',
      header: 'Total Nilai PO',
      align: 'right',
      render: (r) => (
        <span className="font-mono font-semibold tabular-nums">{formatRupiah(r.totalNilaiPo)}</span>
      ),
    },
    {
      key: 'ratingSla',
      header: 'Rating SLA',
      align: 'right',
      render: (r) => <span className="font-mono tabular-nums">{r.ratingSla.toFixed(1)} / 5.0</span>,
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
            aria-label={`Edit vendor ${r.namaVendor}`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Edit</span>
          </button>
        ) : (
          <span className="text-xs text-slate-400">Read-Only</span>
        ),
    },
  ];

  return (
    <Layout
      title="Vendor Management"
      subtitle="Database mitra kontraktor & supplier (Auto-hitung SPK Aktif & Total Nilai PO)"
      actions={
        editable && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Vendor</span>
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
        data={vendors}
        columns={columns}
        loading={loading}
        rowKey={(r) => r.idVendor}
        searchPlaceholder="Cari ID vendor, nama mitra, PIC, atau kategori..."
        searchFilter={(r, q) =>
          r.idVendor.toLowerCase().includes(q) ||
          r.namaVendor.toLowerCase().includes(q) ||
          r.kategori.toLowerCase().includes(q) ||
          r.pic.toLowerCase().includes(q)
        }
        filterLabel="Kontrak:"
        filterOptions={['Aktif', 'Akan Berakhir', 'Non-Aktif']}
        filterMatch={(r, f) => r.statusKontrak === f}
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={isEdit ? `Edit Vendor ${form.idVendor}` : 'Tambah Vendor / Mitra Baru'}
        subtitle="Kolom Total SPK Aktif & Total Nilai PO dihitung otomatis oleh sistem."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="v-id" className="mb-1 block text-xs font-semibold text-slate-700">
                ID Vendor
              </label>
              <input
                id="v-id"
                type="text"
                required
                disabled={isEdit}
                value={form.idVendor}
                onChange={(e) => setForm({ ...form, idVendor: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
              />
            </div>
            <div>
              <label htmlFor="v-nama" className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Vendor *
              </label>
              <input
                id="v-nama"
                type="text"
                required
                value={form.namaVendor}
                onChange={(e) => setForm({ ...form, namaVendor: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-kat" className="mb-1 block text-xs font-semibold text-slate-700">
                Kategori *
              </label>
              <input
                id="v-kat"
                type="text"
                required
                value={form.kategori}
                onChange={(e) => setForm({ ...form, kategori: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-pic" className="mb-1 block text-xs font-semibold text-slate-700">
                PIC
              </label>
              <input
                id="v-pic"
                type="text"
                value={form.pic}
                onChange={(e) => setForm({ ...form, pic: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-telp" className="mb-1 block text-xs font-semibold text-slate-700">
                No. Telp
              </label>
              <input
                id="v-telp"
                type="text"
                value={form.noTelp}
                onChange={(e) => setForm({ ...form, noTelp: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-email" className="mb-1 block text-xs font-semibold text-slate-700">
                Email
              </label>
              <input
                id="v-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-status" className="mb-1 block text-xs font-semibold text-slate-700">
                Status Kontrak
              </label>
              <select
                id="v-status"
                value={form.statusKontrak}
                onChange={(e) =>
                  setForm({
                    ...form,
                    statusKontrak: e.target.value as VendorRecord['statusKontrak'],
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="Aktif">Aktif</option>
                <option value="Akan Berakhir">Akan Berakhir</option>
                <option value="Non-Aktif">Non-Aktif</option>
              </select>
            </div>
            <div>
              <label htmlFor="v-exp" className="mb-1 block text-xs font-semibold text-slate-700">
                Tgl Berakhir Kontrak
              </label>
              <input
                id="v-exp"
                type="date"
                value={form.tglBerakhirKontrak}
                onChange={(e) => setForm({ ...form, tglBerakhirKontrak: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="v-sla" className="mb-1 block text-xs font-semibold text-slate-700">
                Rating SLA (1.0 - 5.0)
              </label>
              <input
                id="v-sla"
                type="number"
                step="0.1"
                min="1"
                max="5"
                value={form.ratingSla}
                onChange={(e) => setForm({ ...form, ratingSla: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="v-cat" className="mb-1 block text-xs font-semibold text-slate-700">
              Catatan
            </label>
            <textarea
              id="v-cat"
              rows={2}
              value={form.catatan}
              onChange={(e) => setForm({ ...form, catatan: e.target.value })}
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
              disabled={saving}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : 'Simpan Vendor'}
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
