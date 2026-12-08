import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  Building2,
  CheckSquare,
  ChevronDown,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PieChart,
  Plus,
  Sparkles,
  Sun,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { registerAndroidBackButton } from '../../lib/capacitor';
import type { AppPage, WorkspaceType } from '../../types/finance';
import { getRoleLabel, getWorkspaceTypeLabel } from '../../utils/formatters';
import { AppUpdateBanner, OfflineBanner, PWAInstallButton } from '../pwa/PWAInstallButton';

interface AppShellProps {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onOpenQuickAdd: () => void;
  hasOverlayOpen?: boolean;
  onDismissOverlay?: () => void;
  children: ReactNode;
}

interface NavItem {
  id: AppPage;
  label: string;
  icon: typeof LayoutDashboard;
  badgeCount?: number;
}

export function AppShell({
  activePage,
  onNavigate,
  onOpenQuickAdd,
  hasOverlayOpen = false,
  onDismissOverlay,
  children,
}: AppShellProps) {
  const { userProfile, firebaseUser, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const {
    workspaceRefs,
    activeWorkspaceId,
    activeWorkspace,
    memberRole,
    transactions,
    switchWorkspace,
  } = useWorkspace();

  const [wsDropdownOpen, setWsDropdownOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  useEffect(() => {
    return registerAndroidBackButton(() => {
      if (confirmLogout) {
        setConfirmLogout(false);
        return true;
      }
      if (mobileMenuOpen) {
        setMobileMenuOpen(false);
        return true;
      }
      if (wsDropdownOpen) {
        setWsDropdownOpen(false);
        return true;
      }
      if (hasOverlayOpen && onDismissOverlay) {
        onDismissOverlay();
        return true;
      }
      if (activePage !== 'dashboard') {
        onNavigate('dashboard');
        return true;
      }
      return false;
    });
  }, [confirmLogout, mobileMenuOpen, wsDropdownOpen, hasOverlayOpen, onDismissOverlay, activePage, onNavigate]);

  const pendingCount = transactions.filter((t) => t.approvalStatus === 'PENDING').length;

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Ringkasan', icon: LayoutDashboard },
    { id: 'transactions', label: 'Transaksi', icon: ArrowLeftRight },
    { id: 'accounts', label: 'Akun Keuangan', icon: Wallet },
    { id: 'budgets', label: 'Anggaran & Kategori', icon: PieChart },
    {
      id: 'approvals',
      label: 'Persetujuan',
      icon: CheckSquare,
      badgeCount: pendingCount > 0 ? pendingCount : undefined,
    },
    { id: 'finance-ai', label: 'Finance AI', icon: Sparkles },
    { id: 'workspaces', label: 'Ruang Kerja', icon: Building2 },
    { id: 'profile', label: 'Profil & Keamanan', icon: UserIcon },
  ];

  const currentNavLabel =
    navItems.find((n) => n.id === activePage)?.label ?? 'Ringkasan';

  const getWsIcon = (type?: WorkspaceType) => {
    if (type === 'FAMILY') return Home;
    if (type === 'BUSINESS') return Building2;
    return UserIcon;
  };

  const ActiveWsIcon = getWsIcon(activeWorkspace?.type);
  const displayName = userProfile?.displayName || firebaseUser?.displayName || 'Pengguna';

  return (
    <div className="min-h-screen bg-[#F5F7FA] dark:bg-[#0B1120] text-[#202B3C] dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 lg:w-68 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 sticky top-0 h-screen">
        {/* Brand */}
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="h-8 w-8 rounded-lg bg-[#14213D] dark:bg-[#16A36A] flex items-center justify-center text-white text-xs font-bold shrink-0">
            FH
          </div>
          <span className="text-base font-bold tracking-tight text-[#14213D] dark:text-white whitespace-nowrap">
            FINANCE HUB
          </span>
        </div>

        {/* Workspace Switcher */}
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 relative">
          <button
            type="button"
            onClick={() => setWsDropdownOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-[#14213D]/10 dark:bg-[#16A36A]/20 text-[#14213D] dark:text-[#16A36A] flex items-center justify-center shrink-0">
                <ActiveWsIcon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeWorkspace?.name ?? 'Memuat Ruang Kerja...'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeWorkspace ? getWorkspaceTypeLabel(activeWorkspace.type) : 'IDR'} ·{' '}
                  {getRoleLabel(memberRole)}
                </p>
              </div>
            </div>
            <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
          </button>

          {wsDropdownOpen && (
            <div className="absolute left-4 right-4 top-[calc(100%-4px)] z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-1.5">
              <div className="max-h-56 overflow-y-auto space-y-0.5">
                {workspaceRefs.map((ws) => {
                  const WsIcon = getWsIcon(ws.type);
                  const isActive = ws.workspaceId === activeWorkspaceId;
                  return (
                    <button
                      key={ws.workspaceId}
                      type="button"
                      onClick={async () => {
                        setWsDropdownOpen(false);
                        await switchWorkspace(ws.workspaceId);
                      }}
                      className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#14213D] text-white dark:bg-[#16A36A]'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <WsIcon className="h-3.5 w-3.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold truncate">{ws.name}</p>
                        <p
                          className={`text-[10px] truncate ${
                            isActive ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {getWorkspaceTypeLabel(ws.type)} · {getRoleLabel(ws.role)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="mt-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    onNavigate('workspaces');
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-[#16A36A] hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Kelola / Buat Ruang Kerja
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full min-h-[42px] flex items-center justify-between gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#14213D] text-white dark:bg-[#16A36A]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badgeCount !== undefined && (
                  <span
                    className={`text-xs font-mono tabular-nums-strict font-semibold ${
                      isActive ? 'text-emerald-200 dark:text-white' : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {item.badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* PWA Install & User Footer */}
        <div className="px-4 pb-2">
          <PWAInstallButton />
        </div>
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-80 cursor-pointer"
          >
            {userProfile?.photoURL ? (
              <img
                src={userProfile.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <div className="h-8 w-8 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">
                {displayName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {displayName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {getRoleLabel(memberRole)}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setConfirmLogout(true)}
            aria-label="Keluar dari akun"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (Clean 3-zone header) */}
        <header className="sticky top-0 z-30 h-14 md:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 md:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <span className="md:hidden h-7 w-7 rounded-lg bg-[#14213D] dark:bg-[#16A36A] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
              FH
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="hidden sm:inline truncate max-w-[160px]">
                  {activeWorkspace?.name ?? 'Ruang Kerja'}
                </span>
                <span className="hidden sm:inline" aria-hidden="true">
                  /
                </span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm truncate">
                  {currentNavLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onOpenQuickAdd}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-3.5 md:px-4 py-2 text-xs font-semibold text-white hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Catat Transaksi</span>
              <span className="sm:hidden">Catat</span>
            </button>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 p-4 md:p-8 pb-24 md:pb-10 max-w-7xl w-full mx-auto">
          <OfflineBanner />
          <AppUpdateBanner />
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi seluler"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className={`flex flex-col items-center justify-center h-full gap-1 text-[10px] font-medium cursor-pointer ${
              activePage === 'dashboard'
                ? 'text-[#14213D] dark:text-[#16A36A] font-semibold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <LayoutDashboard className="h-5 w-5" />
            <span>Ringkasan</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('transactions')}
            className={`flex flex-col items-center justify-center h-full gap-1 text-[10px] font-medium cursor-pointer ${
              activePage === 'transactions'
                ? 'text-[#14213D] dark:text-[#16A36A] font-semibold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <ArrowLeftRight className="h-5 w-5" />
            <span>Transaksi</span>
          </button>

          <button
            type="button"
            onClick={onOpenQuickAdd}
            aria-label="Catat transaksi baru"
            className="flex flex-col items-center justify-center h-full cursor-pointer"
          >
            <span className="h-10 w-10 rounded-full bg-[#16A36A] text-white flex items-center justify-center shadow-sm">
              <Plus className="h-5 w-5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('accounts')}
            className={`flex flex-col items-center justify-center h-full gap-1 text-[10px] font-medium cursor-pointer ${
              activePage === 'accounts'
                ? 'text-[#14213D] dark:text-[#16A36A] font-semibold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Wallet className="h-5 w-5" />
            <span>Akun</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`flex flex-col items-center justify-center h-full gap-1 text-[10px] font-medium cursor-pointer ${
              [
                'budgets',
                'categories',
                'approvals',
                'finance-ai',
                'workspaces',
                'audit-trail',
                'users',
                'profile',
              ].includes(activePage)
                ? 'text-[#14213D] dark:text-[#16A36A] font-semibold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Menu className="h-5 w-5" />
            <span>Menu</span>
          </button>
        </div>
      </nav>

      {/* Mobile Menu Bottom Sheet */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end">
          <div className="w-full rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-5 pb-8 max-h-[82vh] overflow-y-auto">
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {activeWorkspace?.name ?? 'Ruang Kerja'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeWorkspace ? getWorkspaceTypeLabel(activeWorkspace.type) : 'IDR'} ·{' '}
                  {getRoleLabel(memberRole)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[46px] flex items-center justify-between rounded-xl px-4 text-sm font-medium cursor-pointer ${
                      isActive
                        ? 'bg-[#14213D] text-white dark:bg-[#16A36A]'
                        : 'text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                    {item.badgeCount !== undefined && (
                      <span className="text-xs font-mono font-semibold text-amber-500">
                        {item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}

              <div className="pt-2">
                <PWAInstallButton />
              </div>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setConfirmLogout(true);
                }}
                className="w-full min-h-[46px] flex items-center gap-3 rounded-xl px-4 text-sm font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 mt-3 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                Keluar dari Akun
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Logout Confirmation Modal */}
      {confirmLogout && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Konfirmasi Keluar
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Apakah Anda yakin ingin keluar dari sesi FINANCE HUB saat ini?
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmLogout(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  setConfirmLogout(false);
                  await logout();
                }}
                className="min-h-[40px] rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                Ya, Keluar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
