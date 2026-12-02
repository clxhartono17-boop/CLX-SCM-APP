import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { canAccessModule, getDefaultRouteForUser, type AppModule } from '../lib/rbac';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfigurationPage } from './pages/ConfigurationPage';
import { DashboardPage } from './pages/DashboardPage';
import { DbPoPage } from './pages/DbPoPage';
import { GaReadinessPage } from './pages/GaReadinessPage';
import { GoodsReceiptPage } from './pages/GoodsReceiptPage';
import { LoginPage } from './pages/LoginPage';
import { LogisticsPage } from './pages/LogisticsPage';
import { ProcurementPage } from './pages/ProcurementPage';
import { SpkPage } from './pages/SpkPage';
import { StockPage } from './pages/StockPage';
import { VendorsPage } from './pages/VendorsPage';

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
              <a
                href={defaultRoute}
                className="inline-flex items-center rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A365C]"
              >
                Buka Modul yang Diizinkan
              </a>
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
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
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
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
