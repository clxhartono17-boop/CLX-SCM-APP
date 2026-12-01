import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Lock, Mail } from 'lucide-react';
import { getDefaultRouteForUser } from '../../lib/rbac';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { COMPANY_LOGO_PATH } from '../utils/pdfGenerator';

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sheetsError, setSheetsError] = useState('');
  const [sheetsUserCount, setSheetsUserCount] = useState<number | null>(null);

  useEffect(() => {
    if (user) {
      navigate(getDefaultRouteForUser(user), { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    apiFetch<{
      sheetsConnected: boolean;
      sheetsError?: string;
      userCount?: number;
    }>('/api/auth/status')
      .then((res) => {
        if (res.sheetsError) setSheetsError(res.sheetsError);
        if (typeof res.userCount === 'number') setSheetsUserCount(res.userCount);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const signedIn = await login(identifier, password);
      navigate(getDefaultRouteForUser(signedIn), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login gagal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Left Brand Panel */}
      <div className="flex flex-col justify-between bg-[#0F4C81] p-8 text-white sm:p-12">
        <div className="flex items-center gap-3">
          <img
            src={COMPANY_LOGO_PATH}
            alt="CLX Project Logo"
            referrerPolicy="no-referrer"
            className="h-11 w-11 rounded-xl bg-white object-cover"
          />
          <div>
            <div className="text-base font-bold tracking-tight">CLX PROJECT</div>
            <div className="text-xs text-blue-100/80">Integrated Supply Chain Management</div>
          </div>
        </div>

        <div className="my-12 max-w-lg space-y-5">
          <h1 className="text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
            Sistem SCM Terintegrasi E2E Monitoring CLX Project
          </h1>
          <p className="text-sm leading-relaxed text-blue-100/90">
            Platform operasional end-to-end mulai dari Work Order, penerbitan SPK (CLX &
            Turnkey), Procurement & Rekap DB PO, Kesiapan Site GA, Logistik Pengiriman, hingga
            Goods Receipt dan pemisahan stok Material Project & GA berbasis Google Sheets real-time.
          </p>
          <div className="grid grid-cols-2 gap-4 pt-4 text-xs text-blue-50/90 sm:grid-cols-3">
            <div className="rounded-lg border border-white/15 bg-white/10 p-3">
              <div className="font-semibold text-white">Otorisasi RBAC</div>
              <div className="mt-1 text-blue-100/80">Kontrol akses per divisi & approval COO/CFO</div>
            </div>
            <div className="rounded-lg border border-white/15 bg-white/10 p-3">
              <div className="font-semibold text-white">SPK CLX / Turnkey</div>
              <div className="mt-1 text-blue-100/80">Auto-lock pengadaan & logistik otomatis</div>
            </div>
            <div className="rounded-lg border border-white/15 bg-white/10 p-3 col-span-2 sm:col-span-1">
              <div className="font-semibold text-white">Cetak PDF Resmi</div>
              <div className="mt-1 text-blue-100/80">Output SPK, PO, DO & GR berlogo CLX</div>
            </div>
          </div>
        </div>

        <div className="text-xs text-blue-100/75">
          CLX Supply Chain & Site Readiness Platform · Terhubung ke Google Sheets API v4
        </div>
      </div>

      {/* Right Login Panel */}
      <div className="flex items-center justify-center bg-[#F7F9FC] p-6 sm:p-12">
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Masuk ke Sistem SCM</h2>
            <p className="mt-1 text-xs text-slate-500">
              Gunakan Email atau User Name yang terdaftar pada tab Otorisasi.
            </p>
          </div>

          {sheetsError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
            >
              <div className="font-semibold">Koneksi Google Sheets Perlu Diperiksa</div>
              <p className="mt-0.5 text-[11px]">{sheetsError}</p>
            </div>
          )}

          {!sheetsError && sheetsUserCount !== null && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
              Terhubung ke Google Sheets ({sheetsUserCount} akun terbaca di tab Otorisasi).
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-identifier" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Email atau User Name
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-identifier"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Email atau User Name"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-xs font-semibold text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  type="password"
                  required
                  minLength={1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0A365C] disabled:opacity-60"
            >
              <span>{submitting ? 'Memproses...' : 'Masuk'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
