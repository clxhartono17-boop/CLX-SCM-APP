import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  MapPin,
  RefreshCw,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import type { DashboardSummary } from '../../lib/types';
import { DonutBreakdownChart, HorizontalBreakdownChart } from '../components/Charts';
import { Layout } from '../components/Layout';
import { apiFetch } from '../utils/apiClient';
import { formatNumber, formatRupiah } from '../utils/format';

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<DashboardSummary>('/api/dashboard');
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const kpiCards = summary
    ? [
        {
          label: 'Total Site Baseline',
          value: formatNumber(summary.kpi.totalSiteBaseline),
          hint: 'Data acuan tab Query',
          icon: MapPin,
        },
        {
          label: 'Total SPK Diterbitkan',
          value: formatNumber(summary.kpi.totalSpkDiterbitkan),
          hint: 'Survey & Construction',
          icon: FileText,
        },
        {
          label: 'Total Nilai PO Procurement',
          value: formatRupiah(summary.kpi.totalNilaiPoProcurement),
          hint: 'Akumulasi PO aktif',
          icon: ShoppingBag,
        },
        {
          label: 'Ketepatan Pengiriman',
          value: `${summary.kpi.tingkatKetepatanPengiriman}%`,
          hint: 'Status Tiba di Site',
          icon: Truck,
        },
      ]
    : [];

  const e2eSteps = summary
    ? [
        { label: 'WO Customer', count: summary.e2eFlow.woCustomer, to: '/spk' },
        { label: 'SPK Diterbitkan', count: summary.e2eFlow.spkDiterbitkan, to: '/spk' },
        { label: 'Pengadaan PO', count: summary.e2eFlow.pengadaanPo, to: '/db-po' },
        { label: 'Pengiriman Logistik', count: summary.e2eFlow.pengirimanLogistik, to: '/logistics' },
        { label: 'Goods Receipt (GR)', count: summary.e2eFlow.penerimaanBarang, to: '/goods-receipt' },
      ]
    : [];

  return (
    <Layout
      title="SCM Dashboard"
      subtitle="Ringkasan real-time E2E Monitoring CLX Project"
      actions={
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      }
    >
      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading && !summary ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : (
        summary && (
          <div className="space-y-6">
            {/* 4 Primary KPI Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {kpiCards.map((card) => {
                const Icon = card.icon;
                return (
                  <div
                    key={card.label}
                    className="rounded-xl border border-slate-200 bg-white p-5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500">{card.label}</span>
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#EFF5FB] text-[#0F4C81]">
                        <Icon className="h-4 w-4" />
                      </span>
                    </div>
                    <div className="mt-3 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {card.value}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{card.hint}</div>
                  </div>
                );
              })}
            </div>

            {/* E2E Flow Summary */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-4 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Ringkasan Alur End-to-End (E2E Pipeline)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pemantauan progres dari Work Order Customer hingga Goods Receipt di gudang & site
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
                {e2eSteps.map((step, index) => (
                  <Link
                    key={step.label}
                    to={step.to}
                    className="group flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 transition-colors hover:border-[#0F4C81] hover:bg-[#EFF5FB]"
                  >
                    <div>
                      <div className="text-xs font-medium text-slate-500">
                        0{index + 1}. {step.label}
                      </div>
                      <div className="mt-1.5 font-mono text-xl font-bold text-slate-900 tabular-nums group-hover:text-[#0F4C81]">
                        {formatNumber(step.count)}
                      </div>
                    </div>
                    {index < e2eSteps.length - 1 ? (
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-[#0F4C81]" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    )}
                  </Link>
                ))}
              </div>
            </section>

            {/* 4 Visualization Charts */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <DonutBreakdownChart
                title="Status SPK"
                subtitle="Distribusi status SPK Survey & Construction"
                data={summary.charts.statusSpk}
              />

              <HorizontalBreakdownChart
                title="Status Pengiriman Logistik"
                subtitle="Monitoring pengantaran Mandiri vs pengecualian Turnkey"
                data={summary.charts.statusPengiriman}
              />

              <DonutBreakdownChart
                title="Perbandingan Metode SPK Cons"
                subtitle="Turnkey (Bebas Pengadaan) vs Mandiri (Wajib Pengadaan)"
                data={summary.charts.metodeSpkCons}
              />

              <HorizontalBreakdownChart
                title="Perbandingan Nilai Stok"
                subtitle="Pemisahan nilai inventaris Material Project vs Stock GA"
                data={summary.charts.nilaiStok}
                isCurrency
              />
            </div>
          </div>
        )
      )}
    </Layout>
  );
}
