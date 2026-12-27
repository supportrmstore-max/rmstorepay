import { useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Code2,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  Receipt,
  Smartphone,
  X,
} from 'lucide-react';
import type { DashboardSection } from '../types';

const NAV_ITEMS: Array<{
  id: DashboardSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
  { id: 'deposits', label: 'Deposit Otomatis', icon: Receipt },
  { id: 'qris', label: 'QRIS Dinamis', icon: QrCode },
  { id: 'mutations', label: 'Mutasi Masuk', icon: ArrowLeftRight },
  { id: 'qrista', label: 'Qrista Otomatis', icon: Smartphone },
  { id: 'api', label: 'API & Webhook', icon: Code2 },
  { id: 'docs', label: 'Dokumentasi API', icon: BookOpen },
];

interface DashboardShellProps {
  section: DashboardSection;
  onSelectSection: (section: DashboardSection) => void;
  userEmail: string;
  businessName: string;
  onBackToSite: () => void;
  onSignOut: () => void;
  children: ReactNode;
}

export function DashboardShell({
  section,
  onSelectSection,
  userEmail,
  businessName,
  onBackToSite,
  onSignOut,
  children,
}: DashboardShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const activeLabel = NAV_ITEMS.find((i) => i.id === section)?.label || 'Ringkasan';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="h-16 px-6 flex items-center justify-between border-b border-slate-200">
        <button
          type="button"
          onClick={onBackToSite}
          className="font-display text-lg font-bold tracking-tight text-slate-900 cursor-pointer whitespace-nowrap"
        >
          ArusPay
        </button>
        <button
          type="button"
          aria-label="Tutup menu"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                setDrawerOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-blue-50 text-blue-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-800' : 'text-slate-400'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 space-y-3">
        <div className="px-2">
          <p className="text-xs font-semibold text-slate-900 truncate">{businessName}</p>
          <p className="text-[11px] text-slate-500 truncate mt-0.5">{userEmail}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 text-slate-500" />
          <span>Keluar Akun</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[80vw] h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-slate-950/40"
            onClick={() => setDrawerOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Buka menu sidebar"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <p className="text-sm text-slate-500 truncate">
              Merchant <span className="mx-1.5 text-slate-300">/</span>{' '}
              <span className="font-medium text-slate-900">{activeLabel}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onBackToSite}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap shrink-0"
          >
            Halaman Utama
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
