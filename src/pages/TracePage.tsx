import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleDashed, Clock3, MinusCircle, XCircle } from 'lucide-react';
import type { SpkRecord } from '../../lib/types';
import type { TraceResult, TraceStageStatus } from '../../lib/trace';
import { Layout } from '../components/Layout';
import { SearchableSelect } from '../components/SearchableSelect';
import { apiFetch } from '../utils/apiClient';
import { formatDateShort } from '../utils/format';

interface AuditItem {
  timestamp: string;
  user: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
}

const STAGE_STYLE: Record<TraceStageStatus, { icon: React.ReactNode; box: string; label: string }> = {
  done: { icon: <CheckCircle2 size={18} />, box: 'border-emerald-200 bg-emerald-50 text-emerald-800', label: 'Selesai' },
  in_progress: { icon: <Clock3 size={18} />, box: 'border-amber-200 bg-amber-50 text-amber-800', label: 'Berjalan' },
  pending: { icon: <CircleDashed size={18} />, box: 'border-slate-200 bg-white text-slate-600', label: 'Menunggu' },
  not_required: { icon: <MinusCircle size={18} />, box: 'border-slate-200 bg-slate-50 text-slate-400', label: 'Tidak diperlukan' },
  blocked: { icon: <XCircle size={18} />, box: 'border-red-200 bg-red-50 text-red-800', label: 'Terhenti' },
};

export function TracePage() {
  const [spks, setSpks] = useState<Array<Pick<SpkRecord, 'noSpk' | 'siteId' | 'namaLokasi'>>>([]);
  const [noSpk, setNoSpk] = useState('');
  const [trace, setTrace] = useState<TraceResult | null>(null);
  const [audit, setAudit] = useState<AuditItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<{ spks: Array<Pick<SpkRecord, 'noSpk' | 'siteId' | 'namaLokasi'>> }>('/api/trace')
      .then((res) => setSpks(res.spks))
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat daftar SPK.'));
  }, []);

  useEffect(() => {
    if (!noSpk) {
      setTrace(null);
      setAudit([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    apiFetch<{ trace: TraceResult; audit: AuditItem[] }>(`/api/trace?noSpk=${encodeURIComponent(noSpk)}`)
      .then((res) => {
        if (cancelled) return;
        setTrace(res.trace);
        setAudit(res.audit);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Gagal memuat penelusuran.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [noSpk]);

  return (
    <Layout
      title="Traceability End-to-End"
      subtitle="Telusuri satu SPK sampai PO, approval, pengiriman, penerimaan barang, dan jejak audit"
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          {error}
        </div>
      )}

      <div className="mb-6 max-w-xl">
        <SearchableSelect
          id="trace-spk"
          label="Pilih No. SPK"
          value={noSpk}
          onChange={setNoSpk}
          options={spks.map((s) => ({ value: s.noSpk, label: `${s.noSpk} — ${s.siteId} ${s.namaLokasi}` }))}
        />
      </div>

      {loading && <div className="text-sm text-slate-500">Memuat penelusuran...</div>}

      {trace && !loading && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Progres Siklus: {trace.progressPercent}%</h2>
              <span className="text-xs text-slate-500">
                {trace.spk.tipeSpk} / {trace.spk.metodeSpk} · {trace.spk.mitra}
              </span>
            </div>
            <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full bg-[#0F4C81]" style={{ width: `${trace.progressPercent}%` }} />
            </div>
            <ol className="grid gap-3 md:grid-cols-5">
              {trace.stages.map((stage) => {
                const style = STAGE_STYLE[stage.status];
                return (
                  <li key={stage.key} className={`rounded-xl border p-3 ${style.box}`}>
                    <div className="mb-1 flex items-center gap-2 text-xs font-bold">
                      {style.icon}
                      {stage.label}
                    </div>
                    <div className="text-[11px] font-semibold">{style.label}</div>
                    <div className="mt-1 text-[11px] leading-snug opacity-80">{stage.detail}</div>
                  </li>
                );
              })}
            </ol>
          </div>

          {trace.issues.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-amber-900">
                <AlertTriangle size={16} /> Perlu Tindak Lanjut ({trace.issues.length})
              </h2>
              <ul className="list-disc space-y-1 pl-5 text-sm text-amber-900">
                {trace.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          )}

          {trace.pos.map((p) => (
            <div key={p.noPo} className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                PO {p.noPo} · Approval CFO: {p.po?.approvalCfo ?? 'N/A'} · Status: {p.po?.statusPo ?? '-'}
              </h2>
              <table className="w-full text-left text-xs">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-1 pr-4">Material</th>
                    <th className="py-1 pr-4">Qty PO</th>
                    <th className="py-1 pr-4">Diterima</th>
                    <th className="py-1 pr-4">Sisa</th>
                  </tr>
                </thead>
                <tbody>
                  {p.lines.map((l) => (
                    <tr key={l.line.id} className="border-t border-slate-100">
                      <td className="py-1.5 pr-4">
                        {l.line.kodeMaterial} — {l.line.namaMaterial}
                      </td>
                      <td className="py-1.5 pr-4">{l.qtyPo}</td>
                      <td className="py-1.5 pr-4">{l.qtyReceived}</td>
                      <td className="py-1.5 pr-4 font-semibold">{l.remaining}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

          {(trace.logistics.length > 0 || trace.goodsReceipts.length > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h2 className="mb-2 text-sm font-bold text-slate-900">Pengiriman (DO)</h2>
                <ul className="space-y-1 text-xs text-slate-700">
                  {trace.logistics.map((l) => (
                    <li key={l.id}>
                      {l.noDo} · {l.statusPengiriman} · est. {formatDateShort(l.estimasiTiba)}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h2 className="mb-2 text-sm font-bold text-slate-900">Goods Receipt</h2>
                <ul className="space-y-1 text-xs text-slate-700">
                  {trace.goodsReceipts.map((g) => (
                    <li key={g.id}>
                      {g.noGr} · {g.kodeMaterial} x{g.qtyDiterima} · {g.statusPenerimaan}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 text-sm font-bold text-slate-900">Jejak Audit ({audit.length})</h2>
            {audit.length === 0 ? (
              <p className="text-xs text-slate-500">Belum ada catatan audit untuk SPK ini.</p>
            ) : (
              <ol className="space-y-2 border-l-2 border-slate-200 pl-4">
                {audit.map((a, i) => (
                  <li key={`${a.timestamp}-${i}`} className="text-xs text-slate-700">
                    <span className="font-semibold">{a.action}</span> {a.entityType} {a.entityId} — {a.summary}
                    <div className="text-[11px] text-slate-400">
                      {a.user} · {a.timestamp.replace('T', ' ').slice(0, 19)}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </Layout>
  );
}
