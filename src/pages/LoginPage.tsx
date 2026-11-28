import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { getDefaultRouteForUser } from '../../lib/rbac';
import type { AuthUser } from '../../lib/types';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../utils/apiClient';
import { COMPANY_LOGO_PATH } from '../utils/pdfGenerator';

export function LoginPage() {
  const { user, login, demoLogin, bootstrapAdmin } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [claimMode, setClaimMode] = useState(false);
  const [claimName, setClaimName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sandboxRoles, setSandboxRoles] = useState<AuthUser[]>([]);
  const [hasClaimedPassword, setHasClaimedPassword] = useState(true);
  const [sheetsError, setSheetsError] = useState('');
  const [sheetsUserCount, setSheetsUserCount] = useState<number | null>(null);

  useEffect(() => {
    if (user) {
      navigate(getDefaultRouteForUser(user), { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    apiFetch<{
      enabled: boolean;
      hasClaimedPassword?: boolean;
      users: AuthUser[];
      sheetsConnected?: boolean;
      sheetsError?: string;
      userCount?: number;
    }>('/api/auth/sandbox-roles')
      .then((res) => {
        if (res.enabled) {
          setSandboxRoles(res.users);
          setHasClaimedPassword(Boolean(res.hasClaimedPassword));
        } else {
          if (res.sheetsError) setSheetsError(res.sheetsError);
          if (typeof res.userCount === 'number') setSheetsUserCount(res.userCount);
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const signedIn = claimMode
        ? await bootstrapAdmin(identifier, claimName, password)
        : await login(identifier, password);
      navigate(getDefaultRouteForUser(signedIn), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login gagal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSandboxLogin = async (email: string) => {
    setError('');
    setSubmitting(true);
    try {
      const signedIn = await demoLogin(email);
      navigate(getDefaultRouteForUser(signedIn), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sesi sandbox.');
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
            Platform operasional end-to-end mulai dari Work Order, penerbitan SPK (Turnkey &
            Mandiri), Procurement & Rekap DB PO, Kesiapan Site GA, Logistik Pengiriman, hingga
            Goods Receipt dan pemisahan stok Material Project & GA berbasis Google Sheets real-time.
          </p>
          <div className="grid grid-cols-2 gap-4 pt-4 text-xs text-blue-50/90 sm:grid-cols-3">
            <div className="rounded-lg border border-white/15 bg-white/10 p-3">
              <div className="font-semibold text-white">Otorisasi RBAC</div>
              <div className="mt-1 text-blue-100/80">Kontrol akses per divisi & approval COO/CFO</div>
            </div>
            <div className="rounded-lg border border-white/15 bg-white/10 p-3">
              <div className="font-semibold text-white">SPK Turnkey / Mandiri</div>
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
            <h2 className="text-xl font-bold text-slate-900">
              {claimMode ? 'Aktivasi Akun Admin Pertama' : 'Masuk ke Sistem SCM'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {claimMode
                ? 'Buat password Admin lokal Anda sebelum menghubungkan Google Sheets.'
                : 'Gunakan Email atau User Name yang terdaftar pada tab Otorisasi.'}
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

          {sandboxRoles.length > 0 && !hasClaimedPassword && !claimMode && (
            <div className="rounded-xl border border-[#D7E3F0] bg-[#EFF5FB] px-3.5 py-2.5 text-xs text-[#0F4C81]">
              <div className="font-semibold">Mode Sandbox Aktif (Google Sheets belum dikonfigurasi)</div>
              <p className="mt-0.5 text-[11px] text-slate-700">
                Klik langsung salah satu profil di bagian <strong>Akses Cepat Sandbox</strong> di
                bawah, atau{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setClaimMode(true);
                  }}
                  className="font-semibold underline hover:text-[#0A365C]"
                >
                  buat password Admin baru di sini
                </button>
                .
              </p>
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
            {claimMode && (
              <div>
                <label htmlFor="claim-name" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Nama Lengkap Admin
                </label>
                <input
                  id="claim-name"
                  type="text"
                  required
                  value={claimName}
                  onChange={(e) => setClaimName(e.target.value)}
                  placeholder="Nama Anda"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                />
              </div>
            )}

            <div>
              <label htmlFor="login-identifier" className="mb-1.5 block text-xs font-semibold text-slate-700">
                {claimMode ? 'Email Admin' : 'Email atau User Name'}
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-identifier"
                  type={claimMode ? 'email' : 'text'}
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="nama@clx-project.id"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-xs font-semibold text-slate-700">
                {claimMode ? 'Password Baru (min. 6 karakter)' : 'Password'}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  type="password"
                  required
                  minLength={claimMode ? 6 : 1}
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
              <span>
                {submitting
                  ? 'Memproses...'
                  : claimMode
                    ? 'Simpan Password & Masuk'
                    : 'Masuk'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>

            {claimMode && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setClaimMode(false);
                }}
                className="flex w-full items-center justify-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Kembali ke form login biasa</span>
              </button>
            )}
          </form>

          {sandboxRoles.length > 0 && (
            <div className="border-t border-slate-200 pt-5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <ShieldCheck className="h-4 w-4 text-[#0F4C81]" />
                <span>Akses Cepat Sandbox (Tanpa Password)</span>
              </div>
              <p className="mb-3 text-[11px] text-slate-500">
                Klik profil peran di bawah ini untuk langsung masuk dan menguji hak akses RBAC:
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {sandboxRoles.map((roleUser) => (
                  <button
                    key={roleUser.email}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSandboxLogin(roleUser.email)}
                    className="flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left transition-colors hover:border-[#0F4C81] hover:bg-[#EFF5FB]"
                  >
                    <span className="text-xs font-semibold text-slate-900">{roleUser.userName}</span>
                    <span className="text-[11px] text-slate-500">{roleUser.role}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
