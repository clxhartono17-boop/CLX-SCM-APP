import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { canAccessModule, getDefaultRouteForUser, type AppModule } from '../lib/rbac';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginPage } from './pages/LoginPage';

// Code-splitting per halaman agar bundle awal (login) tetap ringan.
const ConfigurationPage = lazy(() =>
  import('./pages/ConfigurationPage').then((m) => ({ default: m.ConfigurationPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const DbPoPage = lazy(() => import('./pages/DbPoPage').then((m) => ({ default: m.DbPoPage })));
const GaReadinessPage = lazy(() =>
  import('./pages/GaReadinessPage').then((m) => ({ default: m.GaReadinessPage }))
);
const GoodsReceiptPage = lazy(() =>
  import('./pages/GoodsReceiptPage').then((m) => ({ default: m.GoodsReceiptPage }))
);
const LogisticsPage = lazy(() =>
  import('./pages/LogisticsPage').then((m) => ({ default: m.LogisticsPage }))
);
const ProcurementPage = lazy(() =>
  import('./pages/ProcurementPage').then((m) => ({ default: m.ProcurementPage }))
);
const SpkPage = lazy(() => import('./pages/SpkPage').then((m) => ({ default: m.SpkPage })));
const StockPage = lazy(() => import('./pages/StockPage').then((m) => ({ default: m.StockPage })));
const TracePage = lazy(() => import('./pages/TracePage').then((m) => ({ default: m.TracePage })));
const VendorsPage = lazy(() =>
  import('./pages/VendorsPage').then((m) => ({ default: m.VendorsPage }))
);

function PageFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7F9FC]" role="status">
      <div className="text-sm font-medium text-slate-600">Memuat halaman...</div>
    </div>
  );
}

function RequireModule({
  module,
  children,
}: {
  module: AppModule;
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F9FC]">
        <div className="text-sm font-medium text-slate-600">Memuat sesi autentikasi...</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!canAccessModule(user, module)) {
    const defaultRoute = getDefaultRouteForUser(user);
    const activeFlags = Object.entries(user.permissions)
      .filter(([, allowed]) => allowed)
      .map(([key]) => key);

    return (
      <Layout title="Akses Ditolak" subtitle="Pembatasan Hak Akses Berbasis Role (RBAC)">
        <div className="mx-auto mt-12 max-w-lg rounded-xl border border-red-200 bg-white p-8 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900">Access Denied</h2>
          <p className="mt-1.5 text-xs text-slate-600">
            Akun Anda (<strong>{user.userName}</strong> — {user.role || 'Tanpa Role'}) tidak memiliki
            izin pada modul <code className="font-mono">{module}</code> sesuai matriks tab{' '}
            <strong>Otorisasi</strong>.
          </p>
          <p className="mt-2 text-[11px] text-slate-500">
            Hak akses aktif saat ini:{' '}
            {activeFlags.length > 0 ? activeFlags.join(', ') : 'Tidak ada izin modul aktif'}.
          </p>
          {defaultRoute && defaultRoute !== `/${module}` && activeFlags.length > 0 && (
            <div className="mt-4">
              <Link
                to={defaultRoute}
                className="inline-flex items-center rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C]"
              >
                Buka Modul yang Diizinkan
              </Link>
            </div>
          )}
        </div>
      </Layout>
    );
  }

  return <>{children}</>;
}

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={user ? getDefaultRouteForUser(user) : '/login'} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/dashboard"
            element={
              <RequireModule module="dashboard">
                <DashboardPage />
              </RequireModule>
            }
          />
          <Route
            path="/vendors"
            element={
              <RequireModule module="vendors">
                <VendorsPage />
              </RequireModule>
            }
          />
          <Route
            path="/spk"
            element={
              <RequireModule module="spk">
                <SpkPage />
              </RequireModule>
            }
          />
          <Route
            path="/procurement"
            element={
              <RequireModule module="procurement">
                <ProcurementPage />
              </RequireModule>
            }
          />
          <Route
            path="/db-po"
            element={
              <RequireModule module="db-po">
                <DbPoPage />
              </RequireModule>
            }
          />
          <Route
            path="/ga-readiness"
            element={
              <RequireModule module="ga-readiness">
                <GaReadinessPage />
              </RequireModule>
            }
          />
          <Route
            path="/logistics"
            element={
              <RequireModule module="logistics">
                <LogisticsPage />
              </RequireModule>
            }
          />
          <Route
            path="/goods-receipt"
            element={
              <RequireModule module="goods-receipt">
                <GoodsReceiptPage />
              </RequireModule>
            }
          />
          <Route
            path="/trace"
            element={
              <RequireModule module="trace">
                <TracePage />
              </RequireModule>
            }
          />
          <Route
            path="/stock"
            element={
              <RequireModule module="stock">
                <StockPage />
              </RequireModule>
            }
          />
          <Route
            path="/configuration"
            element={
              <RequireModule module="configuration">
                <ConfigurationPage />
              </RequireModule>
            }
          />
          <Route path="/" element={<RootRedirect />} />
          <Route path="*" element={<RootRedirect />} />
        </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}
