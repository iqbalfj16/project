import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  Bell,
  Building2,
  CheckSquare,
  ChevronDown,
  FileBarChart2,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PieChart,
  Plus,
  Search,
  Sparkles,
  Sun,
  Target,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { registerAndroidBackButton } from '../../lib/capacitor';
import type { AppPage } from '../../types/finance';
import { getRoleLabel, getWorkspaceTypeLabel } from '../../utils/formatters';
import { AppUpdateBanner, OfflineBanner, PWAInstallButton } from '../pwa/PWAInstallButton';
import { ConfirmDialog } from '../ui/DesignSystem';
import { GlobalSearchModal } from './GlobalSearchModal';

interface AppShellProps {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onOpenQuickAdd: () => void;
  unreadNotificationsCount?: number;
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

interface NavSection {
  title: string;
  items: NavItem[];
}

export function AppShell({
  activePage,
  onNavigate,
  onOpenQuickAdd,
  unreadNotificationsCount = 0,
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
  const [searchOpen, setSearchOpen] = useState(false);
  const wsDropdownRef = useRef<HTMLDivElement>(null);

  // Close workspace dropdown on outside click or Escape
  useEffect(() => {
    if (!wsDropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wsDropdownRef.current && !wsDropdownRef.current.contains(e.target as Node)) {
        setWsDropdownOpen(false);
      }
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWsDropdownOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onEscape);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onEscape);
    };
  }, [wsDropdownOpen]);

  // Global keyboard shortcut Cmd/Ctrl + K for quick search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    return registerAndroidBackButton(() => {
      if (confirmLogout) {
        setConfirmLogout(false);
        return true;
      }
      if (searchOpen) {
        setSearchOpen(false);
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
  }, [
    confirmLogout,
    searchOpen,
    mobileMenuOpen,
    wsDropdownOpen,
    hasOverlayOpen,
    onDismissOverlay,
    activePage,
    onNavigate,
  ]);

  const pendingCount = transactions.filter((t) => t.approvalStatus === 'PENDING').length;

  const navSections: NavSection[] = [
    {
      title: 'Ringkasan & Analitik',
      items: [
        { id: 'dashboard', label: 'Ringkasan', icon: LayoutDashboard },
        { id: 'reports', label: 'Laporan Keuangan', icon: FileBarChart2 },
        { id: 'finance-ai', label: 'Finance AI', icon: Sparkles },
      ],
    },
    {
      title: 'Operasional Keuangan',
      items: [
        { id: 'transactions', label: 'Transaksi', icon: ArrowLeftRight },
        { id: 'accounts', label: 'Akun Keuangan', icon: Wallet },
        { id: 'budgets', label: 'Anggaran & Kategori', icon: PieChart },
        { id: 'goals', label: 'Target Tabungan', icon: Target },
        {
          id: 'approvals',
          label: 'Persetujuan',
          icon: CheckSquare,
          badgeCount: pendingCount > 0 ? pendingCount : undefined,
        },
      ],
    },
    {
      title: 'Ruang Kerja & Akun',
      items: [
        {
          id: 'notifications',
          label: 'Notifikasi',
          icon: Bell,
          badgeCount: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
        },
        { id: 'workspaces', label: 'Ruang Kerja', icon: Building2 },
        { id: 'profile', label: 'Profil & Keamanan', icon: UserIcon },
      ],
    },
  ];

  const allNavItems = navSections.flatMap((section) => section.items);

  const currentNavLabel =
    allNavItems.find((n) => n.id === activePage)?.label ?? 'Ringkasan';

  const displayName = userProfile?.displayName || firebaseUser?.displayName || 'Pengguna';

  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--fh-bg)] text-[var(--fh-text)] flex">
      {/* Desktop Sidebar */}
      <aside className="fh-no-print hidden md:flex md:w-64 lg:w-68 flex-col border-r border-[var(--fh-border)] bg-[var(--fh-surface-1)] shrink-0 sticky top-0 h-screen">
        {/* Brand */}
        <div className="h-16 px-5 flex items-center gap-3 border-b border-[var(--fh-border)] shrink-0">
          <div className="h-9 w-9 rounded-[12px] bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center text-white font-display text-xs font-bold tracking-tight shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] shrink-0">
            FH
          </div>
          <div className="min-w-0">
            <span className="font-display text-sm font-bold tracking-tight text-[var(--fh-text)] whitespace-nowrap block">
              FINANCE HUB
            </span>
            <span className="text-[10px] font-medium tracking-wider uppercase text-[var(--fh-text-muted)] block">
              Manajemen Keuangan
            </span>
          </div>
        </div>

        {/* Workspace Switcher */}
        <div ref={wsDropdownRef} className="p-4 border-b border-[var(--fh-border)] relative">
          <button
            type="button"
            onClick={() => setWsDropdownOpen((v) => !v)}
            className="w-full min-h-[48px] flex items-center justify-between gap-2 rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 py-2 text-left hover:border-[var(--fh-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-[10px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] flex items-center justify-center shrink-0">
                {activeWorkspace?.type === 'FAMILY' ? (
                  <Home className="h-4 w-4" strokeWidth={1.75} />
                ) : activeWorkspace?.type === 'BUSINESS' ? (
                  <Building2 className="h-4 w-4" strokeWidth={1.75} />
                ) : (
                  <UserIcon className="h-4 w-4" strokeWidth={1.75} />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--fh-text)] truncate">
                  {activeWorkspace?.name ?? 'Memuat Ruang Kerja...'}
                </p>
                <p className="text-[11px] text-[var(--fh-text-muted)] truncate">
                  {activeWorkspace ? getWorkspaceTypeLabel(activeWorkspace.type) : 'IDR'} ·{' '}
                  {getRoleLabel(memberRole)}
                </p>
              </div>
            </div>
            <ChevronDown
              className={`h-4 w-4 text-[var(--fh-text-muted)] shrink-0 transition-transform duration-150 ${
                wsDropdownOpen ? 'rotate-180' : ''
              }`}
              strokeWidth={1.75}
            />
          </button>

          {wsDropdownOpen && (
            <div className="absolute left-4 right-4 top-[calc(100%-4px)] z-40 rounded-[16px] fh-surface-card shadow-2xl p-1.5">
              <div className="max-h-56 overflow-y-auto space-y-0.5">
                {workspaceRefs.map((ws) => {
                  const isActive = ws.workspaceId === activeWorkspaceId;
                  return (
                    <button
                      key={ws.workspaceId}
                      type="button"
                      onClick={async () => {
                        setWsDropdownOpen(false);
                        await switchWorkspace(ws.workspaceId);
                      }}
                      className={`w-full min-h-[44px] flex items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--fh-accent)] text-white'
                          : 'text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)]'
                      }`}
                    >
                      {ws.type === 'FAMILY' ? (
                        <Home className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      ) : ws.type === 'BUSINESS' ? (
                        <Building2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      ) : (
                        <UserIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold truncate">{ws.name}</p>
                        <p
                          className={`text-[10px] truncate ${
                            isActive ? 'text-white/80' : 'text-[var(--fh-text-muted)]'
                          }`}
                        >
                          {getWorkspaceTypeLabel(ws.type)} · {getRoleLabel(ws.role)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="mt-1 pt-1 border-t border-[var(--fh-border)]">
                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    onNavigate('workspaces');
                  }}
                  className="w-full min-h-[40px] flex items-center gap-2 rounded-[10px] px-2.5 py-2 text-xs font-semibold text-[var(--fh-accent)] hover:bg-[var(--fh-accent-soft)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Kelola / Buat Ruang Kerja
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Grouped Navigation Links */}
        <nav aria-label="Navigasi utama" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navSections.map((section) => (
            <div key={section.title}>
              <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                {section.title}
              </p>
              <div className="space-y-1">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activePage === item.id;
                  const isGoldAccent = item.id === 'finance-ai';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onNavigate(item.id)}
                      className={`relative w-full min-h-[44px] flex items-center justify-between gap-3 rounded-[14px] px-3.5 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] cursor-pointer ${
                        isActive
                          ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] border border-blue-500/25 font-semibold'
                          : 'text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-3)]/70 hover:text-[var(--fh-text)] border border-transparent'
                      }`}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[var(--fh-accent)]"
                        />
                      )}
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive
                              ? 'text-[var(--fh-accent)]'
                              : isGoldAccent
                              ? 'text-[var(--fh-gold)]'
                              : 'text-[var(--fh-text-muted)]'
                          }`}
                          strokeWidth={isActive ? 2 : 1.75}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badgeCount !== undefined && (
                        <span className="min-w-[22px] h-5 px-1.5 rounded-full bg-[var(--fh-amber-soft)] text-[var(--fh-amber)] text-[11px] font-mono tabular-nums-strict font-semibold flex items-center justify-center">
                          {item.badgeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* PWA Install & User Footer */}
        <div className="px-4 pb-2">
          <PWAInstallButton />
        </div>
        <div className="p-4 border-t border-[var(--fh-border)] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="min-h-[44px] flex items-center gap-2.5 min-w-0 text-left hover:opacity-85 cursor-pointer"
          >
            {userProfile?.photoURL ? (
              <img
                src={userProfile.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover shrink-0 border border-[var(--fh-border-strong)]"
              />
            ) : (
              <div className="h-9 w-9 rounded-full bg-[var(--fh-surface-3)] border border-[var(--fh-border-strong)] flex items-center justify-center text-xs font-bold text-[var(--fh-text)] shrink-0">
                {displayName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--fh-text)] truncate">
                {displayName}
              </p>
              <p className="text-[11px] text-[var(--fh-text-muted)] truncate">
                {getRoleLabel(memberRole)}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setConfirmLogout(true)}
            aria-label="Keluar dari akun"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (Clean 3-zone header with Android edge-to-edge safe-area support) */}
        <header className="fh-no-print sticky top-0 z-30 pt-safe fh-glass-panel border-b border-[var(--fh-border)]">
          <div className="h-14 md:h-16 px-4 md:px-8 flex items-center justify-between gap-3">
            {/* Zone 1: Brand / Breadcrumb */}
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="md:hidden h-8 w-8 rounded-[10px] bg-gradient-to-br from-blue-500 to-blue-700 text-white font-display text-[11px] font-bold flex items-center justify-center shrink-0">
                FH
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs text-[var(--fh-text-muted)]">
                  <span className="hidden sm:inline truncate max-w-[160px]">
                    {activeWorkspace?.name ?? 'Ruang Kerja'}
                  </span>
                  <span className="hidden sm:inline" aria-hidden="true">
                    /
                  </span>
                  <span className="font-display font-semibold text-[var(--fh-text)] text-sm truncate">
                    {currentNavLabel}
                  </span>
                </div>
              </div>
            </div>

            {/* Zone 2: Quick Search Trigger */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Cari transaksi, akun, atau anggaran"
              className="hidden sm:flex items-center justify-between gap-3 min-h-[40px] w-full max-w-xs rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface)]/80 px-3.5 text-xs text-[var(--fh-text-muted)] hover:border-[var(--fh-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate">Cari transaksi atau akun...</span>
              </span>
              <span className="hidden lg:inline text-[10px] font-mono text-[var(--fh-text-muted)] shrink-0">
                Ctrl+K
              </span>
            </button>

            {/* Zone 3: Primary Actions */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Pencarian cepat"
                className="sm:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] hover:border-[var(--fh-border-strong)] transition-colors cursor-pointer"
              >
                <Search className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('notifications')}
                aria-label="Pusat Notifikasi"
                className={`relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[14px] border transition-colors cursor-pointer ${
                  activePage === 'notifications'
                    ? 'border-blue-500/35 bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] hover:border-[var(--fh-border-strong)]'
                }`}
              >
                <Bell className="h-4 w-4" strokeWidth={1.75} />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--fh-amber)] text-slate-950 text-[10px] font-mono font-bold flex items-center justify-center">
                    {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] hover:border-[var(--fh-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] transition-colors cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4 text-[var(--fh-gold)]" strokeWidth={1.75} />
                ) : (
                  <Moon className="h-4 w-4" strokeWidth={1.75} />
                )}
              </button>
              <button
                type="button"
                onClick={onOpenQuickAdd}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-[14px] bg-[#2563EB] dark:bg-[#3B82F6] px-3.5 md:px-4 text-xs font-semibold text-white border border-blue-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] hover:bg-[#1D4ED8] dark:hover:bg-[#2563EB] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-4 w-4" strokeWidth={2} />
                <span className="hidden sm:inline">Catat Transaksi</span>
                <span className="sm:hidden">Catat</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 px-4 py-5 md:p-8 pb-24 md:pb-10 max-w-7xl w-full mx-auto">
          <OfflineBanner />
          <AppUpdateBanner />
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi seluler"
        className="fh-no-print md:hidden fixed bottom-0 left-0 right-0 z-40 fh-glass-panel border-t border-[var(--fh-border)] pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className={`flex flex-col items-center justify-center min-h-[48px] h-full gap-1 text-[10px] font-medium cursor-pointer ${
              activePage === 'dashboard'
                ? 'text-[var(--fh-accent)] font-semibold'
                : 'text-[var(--fh-text-muted)]'
            }`}
          >
            <LayoutDashboard
              className="h-5 w-5"
              strokeWidth={activePage === 'dashboard' ? 2.1 : 1.75}
            />
            <span>Beranda</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('transactions')}
            className={`flex flex-col items-center justify-center min-h-[48px] h-full gap-1 text-[10px] font-medium cursor-pointer ${
              activePage === 'transactions'
                ? 'text-[var(--fh-accent)] font-semibold'
                : 'text-[var(--fh-text-muted)]'
            }`}
          >
            <ArrowLeftRight
              className="h-5 w-5"
              strokeWidth={activePage === 'transactions' ? 2.1 : 1.75}
            />
            <span>Transaksi</span>
          </button>

          <button
            type="button"
            onClick={onOpenQuickAdd}
            aria-label="Catat transaksi baru"
            className="flex flex-col items-center justify-center min-h-[48px] h-full cursor-pointer"
          >
            <span className="h-11 w-11 rounded-full bg-gradient-to-br from-blue-500 to-blue-600 text-white flex items-center justify-center shadow-[0_6px_18px_-4px_rgba(37,99,235,0.65),inset_0_1px_0_rgba(255,255,255,0.28)] active:scale-95 transition-transform">
              <Plus className="h-5 w-5" strokeWidth={2.2} />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('accounts')}
            className={`flex flex-col items-center justify-center min-h-[48px] h-full gap-1 text-[10px] font-medium cursor-pointer ${
              activePage === 'accounts'
                ? 'text-[var(--fh-accent)] font-semibold'
                : 'text-[var(--fh-text-muted)]'
            }`}
          >
            <Wallet
              className="h-5 w-5"
              strokeWidth={activePage === 'accounts' ? 2.1 : 1.75}
            />
            <span>Akun</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`relative flex flex-col items-center justify-center min-h-[48px] h-full gap-1 text-[10px] font-medium cursor-pointer ${
              [
                'budgets',
                'categories',
                'goals',
                'approvals',
                'reports',
                'notifications',
                'finance-ai',
                'workspaces',
                'audit-trail',
                'users',
                'profile',
              ].includes(activePage)
                ? 'text-[var(--fh-accent)] font-semibold'
                : 'text-[var(--fh-text-muted)]'
            }`}
          >
            <span className="relative">
              <Menu className="h-5 w-5" strokeWidth={1.75} />
              {pendingCount + unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[var(--fh-amber)] text-slate-950 text-[9px] font-mono font-bold flex items-center justify-center">
                  {pendingCount + unreadNotificationsCount > 9
                    ? '9+'
                    : pendingCount + unreadNotificationsCount}
                </span>
              )}
            </span>
            <span>Menu</span>
          </button>
        </div>
      </nav>

      {/* Mobile Menu Bottom Sheet */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-full rounded-t-[24px] fh-surface-card p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] max-h-[85vh] overflow-y-auto shadow-2xl">
            <div className="w-10 h-1.5 bg-slate-400/40 dark:bg-slate-600 rounded-full mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-[var(--fh-text)] truncate">
                  {activeWorkspace?.name ?? 'Ruang Kerja'}
                </p>
                <p className="text-xs text-[var(--fh-text-muted)]">
                  {activeWorkspace ? getWorkspaceTypeLabel(activeWorkspace.type) : 'IDR'} ·{' '}
                  {getRoleLabel(memberRole)}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setSearchOpen(true);
                  }}
                  aria-label="Cari cepat"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] cursor-pointer"
                >
                  <Search className="h-4 w-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Ubah tema"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun className="h-4 w-4 text-[var(--fh-gold)]" strokeWidth={1.75} />
                  ) : (
                    <Moon className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Tutup menu"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[14px] text-[var(--fh-text-muted)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                >
                  <X className="h-5 w-5" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {/* Quick Workspace Switcher on Mobile */}
            {workspaceRefs.length > 1 && (
              <div className="mb-4">
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                  Pindah Ruang Kerja
                </p>
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  {workspaceRefs.map((ws) => {
                    const isActive = ws.workspaceId === activeWorkspaceId;
                    return (
                      <button
                        key={ws.workspaceId}
                        type="button"
                        onClick={async () => {
                          await switchWorkspace(ws.workspaceId);
                          setMobileMenuOpen(false);
                        }}
                        className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[var(--fh-accent)] text-white border-transparent'
                            : 'bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] border-[var(--fh-border)]'
                        }`}
                      >
                        {ws.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-4">
              {navSections.map((section) => (
                <div key={section.title}>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                    {section.title}
                  </p>
                  <div className="space-y-1.5">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activePage === item.id;
                      const isGoldAccent = item.id === 'finance-ai';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onNavigate(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full min-h-[48px] flex items-center justify-between rounded-[14px] px-4 text-sm font-medium border cursor-pointer ${
                            isActive
                              ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] border-blue-500/25 font-semibold'
                              : 'text-[var(--fh-text)] bg-[var(--fh-surface-1)] border-[var(--fh-border)]'
                          }`}
                        >
                          <span className="flex items-center gap-3">
                            <Icon
                              className={`h-4 w-4 ${
                                isActive
                                  ? 'text-[var(--fh-accent)]'
                                  : isGoldAccent
                                  ? 'text-[var(--fh-gold)]'
                                  : 'text-[var(--fh-text-muted)]'
                              }`}
                              strokeWidth={1.75}
                            />
                            {item.label}
                          </span>
                          {item.badgeCount !== undefined && (
                            <span className="min-w-[22px] h-5 px-1.5 rounded-full bg-[var(--fh-amber-soft)] text-[var(--fh-amber)] text-xs font-mono font-semibold flex items-center justify-center">
                              {item.badgeCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div className="pt-1">
                <PWAInstallButton />
              </div>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setConfirmLogout(true);
                }}
                className="w-full min-h-[48px] flex items-center gap-3 rounded-[14px] px-4 text-sm font-medium text-[var(--fh-coral)] bg-[var(--fh-coral-soft)] border border-rose-500/25 mt-2 cursor-pointer"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.75} />
                Keluar dari Akun
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Search Modal */}
      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onNavigate={onNavigate}
      />

      {/* Logout Confirmation Modal */}
      <ConfirmDialog
        open={confirmLogout}
        title="Konfirmasi Keluar"
        description="Apakah Anda yakin ingin keluar dari sesi FINANCE HUB saat ini?"
        confirmLabel="Ya, Keluar"
        cancelLabel="Batal"
        variant="danger"
        onCancel={() => setConfirmLogout(false)}
        onConfirm={async () => {
          setConfirmLogout(false);
          await logout();
        }}
      />
    </div>
  );
}
