import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Building2,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { canAccessModule, type AppModule } from '../../lib/rbac';
import { useAuth } from '../context/AuthContext';
import { COMPANY_LOGO_PATH } from '../utils/branding';

interface NavItem {
  to: string;
  label: string;
  module: AppModule;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'SCM Dashboard', module: 'dashboard', icon: LayoutDashboard },
  { to: '/vendors', label: 'Vendor Management', module: 'vendors', icon: Users },
  { to: '/spk', label: 'SPK Management', module: 'spk', icon: FileText },
  { to: '/procurement', label: 'Procurement', module: 'procurement', icon: ShoppingCart },
  { to: '/db-po', label: 'DB PO Rekap', module: 'db-po', icon: FileSpreadsheet },
  { to: '/ga-readiness', label: 'GA & Site Readiness', module: 'ga-readiness', icon: Building2 },
  { to: '/logistics', label: 'Logistic & Delivery', module: 'logistics', icon: Truck },
  { to: '/goods-receipt', label: 'Goods Receipt', module: 'goods-receipt', icon: PackageCheck },
  { to: '/stock', label: 'Stock Management', module: 'stock', icon: Warehouse },
  { to: '/trace', label: 'Traceability', module: 'trace', icon: GitBranch },
  { to: '/configuration', label: 'Konfigurasi & User', module: 'configuration', icon: Settings },
];

export function Layout({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const visibleNavItems = NAV_ITEMS.filter((item) => canAccessModule(user, item.module));

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0F4C81] text-white">
      <div className="flex items-center gap-3 border-b border-white/15 px-5 py-4">
        <img
          src={COMPANY_LOGO_PATH}
          alt="CLX Project Logo"
          referrerPolicy="no-referrer"
          className="h-9 w-9 shrink-0 rounded-lg bg-white object-cover"
        />
        <div className="min-w-0">
          <div className="truncate text-sm font-bold tracking-tight text-white">CLX SCM E2E</div>
          <div className="truncate text-xs text-blue-100/80">Supply Chain System</div>
        </div>
      </div>

      <nav aria-label="Navigasi Utama" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.to;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white text-[#0F4C81] shadow-sm'
                  : 'text-blue-50/90 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-white/15 p-4">
        <div className="mb-3 rounded-lg bg-white/10 px-3 py-2.5">
          <div className="truncate text-xs font-semibold text-white">{user?.userName}</div>
          <div className="truncate text-[11px] text-blue-100/80">{user?.role}</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-blue-100/80">
            <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Google Sheets Live</span>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/25 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/10 whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F7F9FC] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw]">
            <button
              type="button"
              aria-label="Tutup menu"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 rounded-lg p-1.5 text-white hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Buka menu navigasi"
              onClick={() => setMobileOpen(true)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold tracking-tight text-slate-900">{title}</h1>
              {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">{actions}</div>
        </header>

        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
