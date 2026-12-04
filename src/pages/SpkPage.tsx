import React, { useEffect, useMemo, useState } from 'react';
import { Check, FileDown, MapPin, Plus, XCircle } from 'lucide-react';
import { canApproveCOO, canEditSpk } from '../../lib/rbac';
import { resolveSpkAutoFill } from '../../lib/scmRules';
import type {
  MasterDropdown,
  MasterSowItem,
  MetodeSpk,
  QuerySite,
  SpkRecord,
  TipeSpk,
  VendorRecord,
} from '../../lib/types';
import { DataTable, type Column } from '../components/DataTable';
import { Layout } from '../components/Layout';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { getApprovalTone, StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { formatDateShort, formatRupiah } from '../utils/format';
import { generateSpkPdf } from '../utils/pdfLoader';

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function buildSuggestedSpkNumber(
  existingCount: number,
  tipe: TipeSpk,
  dateStr: string,
  takenNumbers: Set<string> = new Set()
): string {
  const parsed = new Date(dateStr || new Date().toISOString().slice(0, 10));
  const monthIdx = Number.isNaN(parsed.getTime()) ? new Date().getMonth() : parsed.getUTCMonth();
  const year = Number.isNaN(parsed.getTime()) ? new Date().getFullYear() : parsed.getUTCFullYear();
  const roman = ROMAN_MONTHS[monthIdx] || 'XI';
  const tipeCode = tipe === 'Survey' ? 'SURVEY' : 'CONS';
  // Lewati nomor yang sudah dipakai agar saran tidak bentrok (mis. setelah ada SPK yang dihapus/diubah manual).
  let seqNumber = existingCount + 1;
  let candidate = `${String(seqNumber).padStart(4, '0')}/CLX/SPK/${tipeCode}/${roman}/${year}`;
  while (takenNumbers.has(candidate) && seqNumber < existingCount + 10_000) {
    seqNumber += 1;
    candidate = `${String(seqNumber).padStart(4, '0')}/CLX/SPK/${tipeCode}/${roman}/${year}`;
  }
  return candidate;
}

export function SpkPage() {
  const { user } = useAuth();
  const canCreate = canEditSpk(user);
  const isCoo = canApproveCOO(user);

  const [spks, setSpks] = useState<SpkRecord[]>([]);
  const [sites, setSites] = useState<QuerySite[]>([]);
  const [dropdown, setDropdown] = useState<MasterDropdown | null>(null);
  const [sowItems, setSowItems] = useState<MasterSowItem[]>([]);
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [savingMode, setSavingMode] = useState<'save' | 'save-pdf' | null>(null);

  const [noSpk, setNoSpk] = useState('');
  const [noSpkEdited, setNoSpkEdited] = useState(false);
  const [siteId, setSiteId] = useState('');
  const [tipeSpk, setTipeSpk] = useState<TipeSpk>('Cons');
  const [metodeSpk, setMetodeSpk] = useState<MetodeSpk>('CLX');
  const [tglSpk, setTglSpk] = useState(() => new Date().toISOString().slice(0, 10));
  const [proyek, setProyek] = useState('');
  const [jenisSow, setJenisSow] = useState('');
  const [mitra, setMitra] = useState('');
  const [kontakMitra, setKontakMitra] = useState('');
  const [kontakClx, setKontakClx] = useState('');
  const [wilayah, setWilayah] = useState('');
  const [picSite, setPicSite] = useState('');
  const [linkMaps, setLinkMaps] = useState('');
  const [nilaiSpk, setNilaiSpk] = useState(0);
  const [catatan, setCatatan] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [spkRes, masterRes, vendorRes] = await Promise.all([
        apiFetch<{ spks: SpkRecord[] }>('/api/spk'),
        apiFetch<{
          sites: QuerySite[];
          dropdown: MasterDropdown;
          sowItems: MasterSowItem[];
        }>('/api/master'),
        apiFetch<{ vendors: VendorRecord[] }>('/api/vendors').catch(() => ({ vendors: [] })),
      ]);
      setSpks(spkRes.spks);
      setSites(masterRes.sites);
      setDropdown(masterRes.dropdown);
      setSowItems(masterRes.sowItems ?? []);
      setVendors(vendorRes.vendors ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data SPK.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const sowCodes = useMemo(() => {
    const unique = new Set<string>();
    for (const item of sowItems) {
      if (item.kodePekerjaan) unique.add(item.kodePekerjaan);
    }
    for (const fallback of dropdown?.masterSow ?? []) {
      if (fallback) unique.add(fallback);
    }
    return Array.from(unique);
  }, [sowItems, dropdown]);

  const selectedSowRows = useMemo(
    () =>
      sowItems.filter(
        (item) => item.kodePekerjaan.trim().toLowerCase() === jenisSow.trim().toLowerCase()
      ),
    [sowItems, jenisSow]
  );

  const selectedSite = useMemo(() => sites.find((s) => s.siteId === siteId), [sites, siteId]);
  const autoFilled = useMemo(
    () => resolveSpkAutoFill(selectedSite, tipeSpk),
    [selectedSite, tipeSpk]
  );

  const resolveMitraPhone = (selectedMitra: string): string => {
    const vendorMatch = vendors.find(
      (v) => v.namaVendor.trim().toLowerCase() === selectedMitra.trim().toLowerCase()
    );
    if (vendorMatch?.noTelp) return vendorMatch.noTelp;
    const idx = (dropdown?.mitra ?? []).findIndex(
      (m) => m.trim().toLowerCase() === selectedMitra.trim().toLowerCase()
    );
    if (idx >= 0 && dropdown?.noTlpn?.[idx]) return dropdown.noTlpn[idx];
    return '';
  };

  const pickDefaultSow = (targetTipe: TipeSpk): string => {
    if (sowCodes.length === 0) return '';
    if (targetTipe === 'Survey') {
      return sowCodes.find((c) => /survey/i.test(c)) ?? sowCodes[0];
    }
    return sowCodes.find((c) => /instalasi/i.test(c)) ?? sowCodes.find((c) => !/survey/i.test(c)) ?? sowCodes[0];
  };

  const handleSiteChange = (nextSiteId: string) => {
    setSiteId(nextSiteId);
    const site = sites.find((s) => s.siteId === nextSiteId);
    const nextAuto = resolveSpkAutoFill(site, tipeSpk);
    setWilayah(nextAuto.wilayah);
    setPicSite(nextAuto.picSite);
    setLinkMaps(nextAuto.linkMaps);
  };

  const handleTipeChange = (nextTipe: TipeSpk) => {
    setTipeSpk(nextTipe);
    if (nextTipe === 'Survey') {
      setMetodeSpk('N/A');
      if (!/survey/i.test(jenisSow)) {
        setJenisSow(pickDefaultSow('Survey'));
      }
    } else {
      if (metodeSpk === 'N/A') setMetodeSpk('CLX');
      if (!jenisSow || /survey/i.test(jenisSow)) {
        setJenisSow(pickDefaultSow('Cons'));
      }
    }
    if (!noSpkEdited) {
      setNoSpk(buildSuggestedSpkNumber(spks.length, nextTipe, tglSpk, new Set(spks.map((s) => s.noSpk))));
    }
  };

  const handleMitraChange = (nextMitra: string) => {
    setMitra(nextMitra);
    setKontakMitra(resolveMitraPhone(nextMitra));
  };

  const handleOpenCreate = () => {
    setError('');
    const firstSite = sites[0];
    const defaultDate = new Date().toISOString().slice(0, 10);
    const defaultMitra = dropdown?.mitra[0] ?? '';
    const defaultAuto = resolveSpkAutoFill(firstSite, 'Cons');

    setTglSpk(defaultDate);
    setTipeSpk('Cons');
    setMetodeSpk('CLX');
    setNoSpkEdited(false);
    setNoSpk(buildSuggestedSpkNumber(spks.length, 'Cons', defaultDate, new Set(spks.map((s) => s.noSpk))));
    setSiteId(firstSite?.siteId ?? '');
    setProyek(dropdown?.projectName[0] ?? '');
    setJenisSow(pickDefaultSow('Cons'));
    setMitra(defaultMitra);
    setKontakMitra(resolveMitraPhone(defaultMitra));
    setKontakClx('');
    setWilayah(defaultAuto.wilayah);
    setPicSite(defaultAuto.picSite);
    setLinkMaps(defaultAuto.linkMaps);
    setNilaiSpk(0);
    setCatatan('');
    setModalOpen(true);
  };

  const submitSpk = async (downloadPdfAfterSave: boolean) => {
    setSavingMode(downloadPdfAfterSave ? 'save-pdf' : 'save');
    setError('');
    try {
      const res = await apiFetch<{ spk: SpkRecord }>('/api/spk', {
        method: 'POST',
        body: JSON.stringify({
          noSpk: noSpk.trim(),
          tglSpk,
          tipeSpk,
          siteId,
          noWoCustomer: autoFilled.noWoCustomer,
          namaLokasi: autoFilled.namaLokasi,
          tipeCharger: autoFilled.tipeCharger,
          epcName: autoFilled.epcName,
          mitra,
          nilaiSpk,
          metodeSpk: tipeSpk === 'Survey' ? 'N/A' : metodeSpk,
          proyek,
          wilayah,
          jenisSow,
          kontakMitra,
          kontakClx,
          picSite,
          linkMaps,
          catatan,
        }),
      });
      setModalOpen(false);
      await loadAll();
      if (downloadPdfAfterSave && res.spk) {
        const matchedSow = sowItems.filter(
          (item) =>
            item.kodePekerjaan.trim().toLowerCase() ===
            (res.spk.jenisSow || jenisSow).trim().toLowerCase()
        );
        try {
          await generateSpkPdf(res.spk, matchedSow);
        } catch (pdfErr) {
          setError(
            `SPK ${res.spk.noSpk} berhasil disimpan, tetapi PDF gagal dibuat: ${
              pdfErr instanceof Error ? pdfErr.message : 'terjadi kesalahan.'
            }`
          );
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menerbitkan SPK.');
    } finally {
      setSavingMode(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitSpk(false);
  };

  const handleDownloadRowPdf = async (r: SpkRecord) => {
    const matchedSow = sowItems.filter(
      (item) =>
        item.kodePekerjaan.trim().toLowerCase() === (r.jenisSow || '').trim().toLowerCase()
    );
    await generateSpkPdf(r, matchedSow);
  };

  const handleApprove = async (targetNoSpk: string, decision: 'Approved' | 'Rejected') => {
    setError('');
    try {
      await apiFetch('/api/spk/approve', {
        method: 'POST',
        body: JSON.stringify({ noSpk: targetNoSpk, decision }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses approval.');
    }
  };

  const columns: Column<SpkRecord>[] = [
    {
      key: 'noSpk',
      header: 'No. SPK & Tanggal',
      render: (r) => (
        <div className="whitespace-nowrap">
          <div className="font-mono text-xs font-semibold text-[#0F4C81]">{r.noSpk}</div>
          <div className="text-[11px] text-slate-500">
            {formatDateShort(r.tglSpk)}
            {r.proyek ? ` · ${r.proyek}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'tipe',
      header: 'Tipe, Kategori & SOW',
      render: (r) => (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-800">{r.tipeSpk}</span>
            <StatusBadge
              label={r.metodeSpk}
              tone={
                r.metodeSpk === 'Turnkey'
                  ? 'brand'
                  : r.metodeSpk === 'CLX' || r.metodeSpk === 'Mandiri'
                    ? 'warning'
                    : 'neutral'
              }
            />
          </div>
          {r.jenisSow && (
            <span className="text-[11px] font-medium text-slate-600">{r.jenisSow}</span>
          )}
        </div>
      ),
    },
    {
      key: 'site',
      header: 'Site ID & Lokasi',
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900">{r.siteId}</div>
          <div className="text-xs text-slate-600">{r.namaLokasi}</div>
          <div className="text-[11px] text-slate-400">
            WO: {r.noWoCustomer || '-'} · {r.tipeCharger}
            {r.wilayah ? ` · ${r.wilayah}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'mitra',
      header: 'Mitra & EPC',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-slate-900">{r.mitra}</div>
          <div className="text-slate-500">
            {r.epcName}
            {r.kontakMitra ? ` · ${r.kontakMitra}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'nilaiSpk',
      header: 'Nilai SPK / BOQ',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-xs font-semibold tabular-nums">
          {formatRupiah(r.nilaiSpk)}
        </span>
      ),
    },
    {
      key: 'approval',
      header: 'Approval CSO & Status',
      render: (r) => (
        <div className="flex flex-col gap-1">
          <StatusBadge label={`CSO: ${r.approvalCso}`} tone={getApprovalTone(r.approvalCso)} />
          <span className="text-[11px] font-medium text-slate-600">Status: {r.statusSpk}</span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi & PDF',
      align: 'center',
      render: (r) => (
        <div className="flex items-center justify-center gap-1.5">
          {isCoo && r.approvalCso === 'Pending' && (
            <>
              <button
                type="button"
                onClick={() => handleApprove(r.noSpk, 'Approved')}
                aria-label={`Approve ${r.noSpk}`}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Approve</span>
              </button>
              <button
                type="button"
                onClick={() => handleApprove(r.noSpk, 'Rejected')}
                aria-label={`Reject ${r.noSpk}`}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Reject</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => handleDownloadRowPdf(r)}
            aria-label={`Download PDF ${r.noSpk}`}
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
      title="SPK Management"
      subtitle="Alur WO Customer ke SPK, Kategori CLX vs Turnkey, serta SOW otomatis dari tab Master SOW"
      actions={
        canCreate && (
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Terbitkan SPK</span>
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
        data={spks}
        columns={columns}
        loading={loading}
        rowKey={(r) => r.noSpk}
        searchPlaceholder="Cari No. SPK, Site ID, lokasi, SOW, atau mitra..."
        searchFilter={(r, q) =>
          r.noSpk.toLowerCase().includes(q) ||
          r.siteId.toLowerCase().includes(q) ||
          r.namaLokasi.toLowerCase().includes(q) ||
          r.mitra.toLowerCase().includes(q) ||
          (r.jenisSow ?? '').toLowerCase().includes(q)
        }
        filterLabel="Kategori:"
        filterOptions={['CLX', 'Turnkey', 'Mandiri', 'N/A']}
        filterMatch={(r, f) => r.metodeSpk === f}
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Terbitkan SPK Baru"
        subtitle="Data SPK otomatis tersimpan ke sheet SPK Management & menarik SOW dari Master SOW."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <SearchableSelect
                id="spk-site"
                label="Site ID (Baseline Query)"
                required
                value={siteId}
                onChange={handleSiteChange}
                options={sites.map((s) => ({
                  value: s.siteId,
                  label: s.locationName,
                  sublabel: `${s.city}, ${s.province} · ${s.chargingType}`,
                }))}
              />
            </div>

            <div>
              <label htmlFor="spk-no" className="mb-1.5 block text-xs font-semibold text-slate-700">
                No. Dokumen SPK *
              </label>
              <input
                id="spk-no"
                type="text"
                required
                value={noSpk}
                onChange={(e) => {
                  setNoSpkEdited(true);
                  setNoSpk(e.target.value);
                }}
                placeholder="0020/CLX/SPK/CONS/XI/2026"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label htmlFor="spk-tgl" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Tanggal SPK *
              </label>
              <input
                id="spk-tgl"
                type="date"
                required
                value={tglSpk}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setTglSpk(nextDate);
                  if (!noSpkEdited) {
                    setNoSpk(buildSuggestedSpkNumber(spks.length, tipeSpk, nextDate, new Set(spks.map((s) => s.noSpk))));
                  }
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="spk-tipe" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Tipe SPK *
              </label>
              <select
                id="spk-tipe"
                value={tipeSpk}
                onChange={(e) => handleTipeChange(e.target.value as TipeSpk)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="Cons">Construction (Menggunakan Cons WO)</option>
                <option value="Survey">Survey (Menggunakan SS WO)</option>
              </select>
            </div>

            <div>
              <label htmlFor="spk-metode" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Kategori SPK *
              </label>
              {tipeSpk === 'Survey' ? (
                <input
                  id="spk-metode"
                  type="text"
                  readOnly
                  value="N/A"
                  className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-600"
                />
              ) : (
                <select
                  id="spk-metode"
                  value={metodeSpk}
                  onChange={(e) => setMetodeSpk(e.target.value as MetodeSpk)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="CLX">CLX (Material & Logistik oleh CLX SCM)</option>
                  <option value="Turnkey">Turnkey (Material & Logistik oleh Mitra)</option>
                </select>
              )}
            </div>

            <div>
              <label htmlFor="spk-sow" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Pekerjaan / Jenis SOW (Master SOW) *
              </label>
              <select
                id="spk-sow"
                required
                value={jenisSow}
                onChange={(e) => setJenisSow(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">-- Pilih Jenis SOW --</option>
                {sowCodes.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="spk-proyek" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Proyek *
              </label>
              {(dropdown?.projectName ?? []).length > 0 ? (
                <select
                  id="spk-proyek"
                  required
                  value={proyek}
                  onChange={(e) => setProyek(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">-- Pilih Proyek --</option>
                  {(dropdown?.projectName ?? []).map((proj) => (
                    <option key={proj} value={proj}>
                      {proj}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="spk-proyek"
                  type="text"
                  required
                  value={proyek}
                  onChange={(e) => setProyek(e.target.value)}
                  placeholder="Nama Proyek"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              )}
            </div>
          </div>

          {/* Auto-Filled Baseline Readout */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#D7E3F0] bg-[#EFF5FB]/60 p-4 text-xs sm:grid-cols-2">
            <div>
              <span className="text-slate-500">Nama Lokasi:</span>
              <div className="font-semibold text-slate-900">{autoFilled.namaLokasi || '-'}</div>
            </div>
            <div>
              <span className="text-slate-500">No. WO Customer ({tipeSpk}):</span>
              <div className="font-mono font-semibold text-[#0F4C81]">
                {autoFilled.noWoCustomer || '-'}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Tipe Charger:</span>
              <div className="font-semibold text-slate-900">{autoFilled.tipeCharger || '-'}</div>
            </div>
            <div>
              <span className="text-slate-500">EPC Name:</span>
              <div className="font-semibold text-slate-900">{autoFilled.epcName || '-'}</div>
            </div>
          </div>

          {/* Live Master SOW Preview */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2">
              <span className="text-xs font-bold text-slate-800">
                Preview Ruang Lingkup Pekerjaan (Master SOW: {jenisSow || '-'})
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                {selectedSowRows.length} item SOW
              </span>
            </div>
            {selectedSowRows.length > 0 ? (
              <div className="max-h-44 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-[11px] text-slate-600">
                    <tr>
                      <th className="w-10 px-3 py-1.5 text-center">No</th>
                      <th className="px-3 py-1.5">Uraian Pekerjaan (SOW)</th>
                      <th className="w-40 px-3 py-1.5">Target Penyelesaian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedSowRows.map((row, idx) => (
                      <tr key={`${row.kodePekerjaan}-${row.no}-${idx}`}>
                        <td className="px-3 py-1.5 text-center font-mono text-slate-500">
                          {row.no || idx + 1}
                        </td>
                        <td className="px-3 py-1.5 text-slate-800">{row.deskripsiPekerjaan}</td>
                        <td className="px-3 py-1.5 font-medium text-slate-600">
                          {row.targetPenyelesaian}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="px-3.5 py-3 text-xs text-slate-500">
                Belum ada rincian SOW di tab Master SOW untuk pekerjaan ini.
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="spk-mitra" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Mitra Pelaksana *
              </label>
              <select
                id="spk-mitra"
                required
                value={mitra}
                onChange={(e) => handleMitraChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">-- Pilih Mitra --</option>
                {(dropdown?.mitra ?? []).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="spk-kontak-mitra" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Kontak Mitra / PIC
              </label>
              <input
                id="spk-kontak-mitra"
                type="text"
                value={kontakMitra}
                onChange={(e) => setKontakMitra(e.target.value)}
                placeholder="08xx-xxxx-xxxx"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="spk-nilai" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Nilai SPK / BOQ (Rp) *
              </label>
              <input
                id="spk-nilai"
                type="number"
                min="0"
                required
                value={nilaiSpk}
                onChange={(e) => setNilaiSpk(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="spk-wilayah" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Wilayah / Provinsi
              </label>
              <input
                id="spk-wilayah"
                type="text"
                value={wilayah}
                onChange={(e) => setWilayah(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="spk-pic-site" className="mb-1.5 block text-xs font-semibold text-slate-700">
                PIC Site
              </label>
              <input
                id="spk-pic-site"
                type="text"
                value={picSite}
                onChange={(e) => setPicSite(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="spk-maps" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Link Google Maps
              </label>
              <div className="relative flex items-center">
                <MapPin className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  id="spk-maps"
                  type="text"
                  value={linkMaps}
                  onChange={(e) => setLinkMaps(e.target.value)}
                  placeholder="https://maps.google.com/..."
                  className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-sm"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="spk-kontak-clx" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Kontak CLX (PDF)
              </label>
              <textarea
                id="spk-kontak-clx"
                rows={2}
                value={kontakClx}
                onChange={(e) => setKontakClx(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label htmlFor="spk-catatan" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Catatan Pekerjaan
              </label>
              <textarea
                id="spk-catatan"
                rows={2}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingMode !== null || !siteId}
              className="rounded-lg border border-[#0F4C81] bg-white px-4 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-slate-50 disabled:opacity-60"
            >
              {savingMode === 'save' ? 'Menyimpan...' : 'Simpan ke Sheet'}
            </button>
            <button
              type="button"
              onClick={() => submitSpk(true)}
              disabled={savingMode !== null || !siteId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C] disabled:opacity-60"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>{savingMode === 'save-pdf' ? 'Menyimpan & Cetak...' : 'Simpan & Download PDF'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
