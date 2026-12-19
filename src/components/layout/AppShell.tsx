import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  Bell,
  Building2,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Download,
  FileBarChart2,
  Grid2x2,
  History,
  Home,
  LayoutDashboard,
  Lock,
  LogOut,
  Moon,
  PieChart,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Sun,
  Target,
  User as UserIcon,
  Wallet,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { registerAndroidBackButton } from '../../lib/capacitor';
import type { AppPage } from '../../types/finance';
import { getRoleLabel, getWorkspaceTypeLabel } from '../../utils/formatters';
import { useResolvedProfilePhoto } from '../../utils/profileAvatar';
import { AppUpdateBanner, OfflineBanner, PWAInstallButton } from '../pwa/PWAInstallButton';
import { CategoryIconBadge, ConfirmDialog, type CategoryTone } from '../ui/DesignSystem';
import { GlobalSearchModal } from './GlobalSearchModal';

export type SubFocusKey = 'anggaran' | 'smart-budget' | 'profil' | 'keamanan' | 'backup' | null;

interface AppShellProps {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onSubFocusChange?: (subFocus: SubFocusKey) => void;
  onOpenQuickAdd: () => void;
  unreadNotificationsCount?: number;
  hasOverlayOpen?: boolean;
  onDismissOverlay?: () => void;
  children: ReactNode;
}

interface NavItem {
  key: string;
  id: AppPage;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
  tone?: CategoryTone;
  badgeCount?: number;
  badgeText?: string;
  subFocus?: Exclude<SubFocusKey, null>;
  matchPages?: AppPage[];
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const RENCANA_PAGES: readonly AppPage[] = [
  'budgets',
  'categories',
  'goals',
  'bills',
  'installments',
];
const LAINNYA_PAGES: readonly AppPage[] = [
  'accounts',
  'reports',
  'finance-ai',
  'approvals',
  'notifications',
  'workspaces',
  'audit-trail',
  'users',
  'debts',
  'receivables',
  'assets',
  'documents',
  'profile',
];

export function AppShell({
  activePage,
  onNavigate,
  onSubFocusChange,
  onOpenQuickAdd,
  unreadNotificationsCount = 0,
  hasOverlayOpen = false,
  onDismissOverlay,
  children,
}: AppShellProps) {
  const { userProfile, firebaseUser, logout } = useAuth();
  const resolvedPhotoUrl = useResolvedProfilePhoto(firebaseUser?.uid, userProfile?.photoURL);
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
  const [rencanaMenuOpen, setRencanaMenuOpen] = useState(false);
  const [lainnyaMenuOpen, setLainnyaMenuOpen] = useState(false);
  const [subFocus, setSubFocus] = useState<SubFocusKey>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const wsDropdownRef = useRef<HTMLDivElement>(null);

  // Clear sub-focus highlight when navigating to a distinct primary route
  useEffect(() => {
    if (activePage !== 'budgets' && activePage !== 'profile') {
      setSubFocus(null);
      onSubFocusChange?.(null);
    }
  }, [activePage, onSubFocusChange]);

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

  // Close Rencana / Lainnya sheets on Escape
  useEffect(() => {
    if (!rencanaMenuOpen && !lainnyaMenuOpen) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRencanaMenuOpen(false);
        setLainnyaMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [rencanaMenuOpen, lainnyaMenuOpen]);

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
      if (rencanaMenuOpen) {
        setRencanaMenuOpen(false);
        return true;
      }
      if (lainnyaMenuOpen) {
        setLainnyaMenuOpen(false);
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
    rencanaMenuOpen,
    lainnyaMenuOpen,
    wsDropdownOpen,
    hasOverlayOpen,
    onDismissOverlay,
    activePage,
    onNavigate,
  ]);

  const pendingCount = transactions.filter((t) => t.approvalStatus === 'PENDING').length;
  const totalAttentionCount = pendingCount + unreadNotificationsCount;

  const rencanaItems: NavItem[] = [
    {
      key: 'rencana-anggaran',
      id: 'budgets',
      label: 'Anggaran',
      description: 'Batas pengeluaran bulanan, tahunan, dan kategori',
      icon: PieChart,
      tone: 'teal',
      subFocus: 'anggaran',
      matchPages: ['budgets', 'categories'],
    },
    {
      key: 'rencana-smart-budget',
      id: 'budgets',
      label: 'Smart Budget',
      description: 'Atur alokasi rasio pos kebutuhan dan tabungan',
      icon: Wand2,
      tone: 'violet',
      subFocus: 'smart-budget',
    },
    {
      key: 'rencana-target',
      id: 'goals',
      label: 'Target Tabungan',
      description: 'Pantau progres dana darurat dan impian keluarga',
      icon: Target,
      tone: 'mint',
    },
    {
      key: 'rencana-berulang',
      id: 'bills',
      label: 'Transaksi Berulang',
      description: 'Kelola tagihan rutin dan pemasukan terjadwal',
      icon: Repeat,
      tone: 'amber',
      matchPages: ['bills', 'installments'],
    },
  ];

  const lainnyaSections: NavSection[] = [
    {
      title: 'Keuangan & Analitik',
      items: [
        {
          key: 'lainnya-akun',
          id: 'accounts',
          label: 'Akun Keuangan',
          description: 'Rekening bank, dompet digital, kas, dan saldo awal',
          icon: Wallet,
          tone: 'blue',
        },
        {
          key: 'lainnya-laporan',
          id: 'reports',
          label: 'Laporan Keuangan',
          description: 'Arus kas, ringkasan kategori, dan ekspor PDF/CSV',
          icon: FileBarChart2,
          tone: 'teal',
        },
        {
          key: 'lainnya-finance-ai',
          id: 'finance-ai',
          label: 'Finance AI',
          description: 'Asisten analisis keuangan dan tanya jawab data',
          icon: Sparkles,
          tone: 'amber',
        },
        {
          key: 'lainnya-persetujuan',
          id: 'approvals',
          label: 'Persetujuan',
          description: 'Tinjau pengajuan transaksi anggota ruang kerja',
          icon: CheckSquare,
          tone: 'mint',
          badgeCount: pendingCount > 0 ? pendingCount : undefined,
          badgeText: pendingCount > 0 ? `${pendingCount} menunggu` : undefined,
        },
        {
          key: 'lainnya-notifikasi',
          id: 'notifications',
          label: 'Notifikasi',
          description: 'Peringatan anggaran, tagihan jatuh tempo, dan info',
          icon: Bell,
          tone: 'orange',
          badgeCount: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
          badgeText: unreadNotificationsCount > 0 ? `${unreadNotificationsCount} baru` : undefined,
        },
      ],
    },
    {
      title: 'Ruang Kerja & Audit',
      items: [
        {
          key: 'lainnya-ruang-kerja',
          id: 'workspaces',
          label: 'Ruang Kerja',
          description: 'Sinkronisasi keluarga, undangan, dan hak akses anggota',
          icon: Building2,
          tone: 'violet',
          matchPages: ['workspaces', 'users'],
        },
        {
          key: 'lainnya-audit',
          id: 'audit-trail',
          label: 'Jejak Audit',
          description: 'Riwayat aktivitas perubahan data ruang kerja',
          icon: History,
          tone: 'slate',
        },
      ],
    },
    {
      title: 'Profil, Keamanan & Data',
      items: [
        {
          key: 'lainnya-profil',
          id: 'profile',
          label: 'Profil',
          description: 'Nama tampilan, tema aplikasi, dan panduan awal',
          icon: UserIcon,
          tone: 'blue',
          subFocus: 'profil',
        },
        {
          key: 'lainnya-keamanan',
          id: 'profile',
          label: 'Keamanan',
          description: 'Kunci PIN, sidik jari, layar privasi, dan sandi akun',
          icon: Lock,
          tone: 'rose',
          subFocus: 'keamanan',
        },
        {
          key: 'lainnya-backup',
          id: 'profile',
          label: 'Backup & Pulihkan',
          description: 'Ekspor cadangan terenkripsi dan pemulihan data',
          icon: Download,
          tone: 'teal',
          subFocus: 'backup',
        },
      ],
    },
  ];

  const desktopSections: NavSection[] = [
    {
      title: 'Utama',
      items: [
        {
          key: 'utama-beranda',
          id: 'dashboard',
          label: 'Beranda',
          description: 'Ringkasan saldo dan aktivitas terkini',
          icon: LayoutDashboard,
        },
        {
          key: 'utama-transaksi',
          id: 'transactions',
          label: 'Transaksi',
          description: 'Buku kas masuk, keluar, dan transfer',
          icon: ArrowLeftRight,
          matchPages: ['transactions', 'add-transaction'],
        },
      ],
    },
    {
      title: 'Rencana',
      items: rencanaItems,
    },
    ...lainnyaSections,
  ];

  const allNavItems = desktopSections.flatMap((section) => section.items);

  const isNavItemActive = (item: NavItem): boolean => {
    const matched = item.matchPages ? item.matchPages.includes(activePage) : activePage === item.id;
    if (!matched) return false;
    if (item.subFocus) {
      if (subFocus) return subFocus === item.subFocus;
      return item.subFocus === 'anggaran' || item.subFocus === 'profil';
    }
    return true;
  };

  const currentNavLabel =
    allNavItems.find((item) => isNavItemActive(item))?.label ??
    (activePage === 'categories'
      ? 'Anggaran'
      : activePage === 'installments'
        ? 'Transaksi Berulang'
        : activePage === 'audit-trail'
          ? 'Jejak Audit'
          : 'Beranda');

  const isBerandaActive = activePage === 'dashboard';
  const isTransaksiActive = activePage === 'transactions' || activePage === 'add-transaction';
  const isRencanaActive = RENCANA_PAGES.includes(activePage);
  const isLainnyaActive = LAINNYA_PAGES.includes(activePage);

  const handleSelectNavItem = (item: NavItem) => {
    const nextFocus = item.subFocus ?? null;
    setSubFocus(nextFocus);
    onSubFocusChange?.(nextFocus);
    setRencanaMenuOpen(false);
    setLainnyaMenuOpen(false);
    onNavigate(item.id);
  };

  const displayName = userProfile?.displayName || firebaseUser?.displayName || 'Pengguna';

  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--fh-bg)] text-[var(--fh-text)] flex">
      {/* Desktop Sidebar */}
      <aside className="fh-no-print hidden md:flex md:w-68 lg:w-72 flex-col border-r border-[var(--fh-border)] bg-[var(--fh-surface-1)] shrink-0 sticky top-0 h-screen">
        {/* Brand */}
        <div className="min-h-[64px] px-5 py-3 flex items-center gap-3 border-b border-[var(--fh-border)] shrink-0">
          <div className="h-10 w-10 rounded-[12px] fh-surface-hero flex items-center justify-center text-[#5EEAD4] font-display text-xs font-bold tracking-tight shrink-0">
            FH
          </div>
          <div className="min-w-0">
            <span className="font-display text-sm font-bold tracking-tight text-[var(--fh-text)] whitespace-nowrap block">
              FINANCE HUB
            </span>
            <span className="text-xs font-medium text-[var(--fh-text-muted)] block truncate">
              Manajemen Keuangan
            </span>
          </div>
        </div>

        {/* Workspace Switcher */}
        <div ref={wsDropdownRef} className="p-4 border-b border-[var(--fh-border)] relative">
          <button
            type="button"
            onClick={() => setWsDropdownOpen((v) => !v)}
            aria-expanded={wsDropdownOpen}
            aria-label={`Ruang kerja aktif ${activeWorkspace?.name ?? 'Memuat'}, ketuk untuk mengganti`}
            className="w-full min-h-[48px] flex items-center justify-between gap-2 rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)] px-3 py-2 text-left hover:border-[var(--fh-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-[10px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] flex items-center justify-center shrink-0">
                {activeWorkspace?.type === 'FAMILY' ? (
                  <Home className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                ) : activeWorkspace?.type === 'BUSINESS' ? (
                  <Building2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <UserIcon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--fh-text)] truncate">
                  {activeWorkspace?.name ?? 'Memuat Ruang Kerja...'}
                </p>
                <p className="text-xs text-[var(--fh-text-muted)] truncate">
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
              aria-hidden="true"
            />
          </button>

          {wsDropdownOpen && (
            <div className="absolute left-4 right-4 top-[calc(100%-4px)] z-40 rounded-[16px] fh-surface-card fh-surface-modal p-2">
              <div className="max-h-60 overflow-y-auto space-y-1">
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
                      className={`w-full min-h-[48px] flex items-center justify-between gap-2.5 rounded-[12px] px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020]'
                          : 'text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        {ws.type === 'FAMILY' ? (
                          <Home
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : ws.type === 'BUSINESS' ? (
                          <Building2
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <UserIcon
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold truncate">{ws.name}</span>
                          <span
                            className={`block text-xs truncate ${
                              isActive
                                ? 'text-white/85 dark:text-[#0A1020]/80'
                                : 'text-[var(--fh-text-muted)]'
                            }`}
                          >
                            {getWorkspaceTypeLabel(ws.type)} · {getRoleLabel(ws.role)}
                          </span>
                        </span>
                      </span>
                      {isActive && <Check className="h-4 w-4 shrink-0" strokeWidth={2.2} />}
                    </button>
                  );
                })}
              </div>
              <div className="mt-1.5 pt-1.5 border-t border-[var(--fh-border)]">
                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    onNavigate('workspaces');
                  }}
                  className="w-full min-h-[48px] flex items-center gap-2 rounded-[12px] px-3 py-2 text-xs font-semibold text-[var(--fh-accent)] hover:bg-[var(--fh-accent-soft)] cursor-pointer"
                >
                  <Plus className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  Kelola / Buat Ruang Kerja
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Grouped Navigation Links */}
        <nav aria-label="Navigasi utama" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {desktopSections.map((section) => (
            <div key={section.title}>
              <p className="px-3 mb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                {section.title}
              </p>
              <div className="space-y-1">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = isNavItemActive(item);
                  const isGoldAccent = item.id === 'finance-ai';
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleSelectNavItem(item)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`fh-press relative w-full min-h-[48px] flex items-center justify-between gap-2.5 rounded-[12px] px-3.5 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] cursor-pointer ${
                        isActive
                          ? 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] font-bold'
                          : 'text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-3)]/70 hover:text-[var(--fh-text)] font-medium'
                      }`}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[var(--fh-teal)]"
                        />
                      )}
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive
                              ? 'text-[var(--fh-teal)]'
                              : isGoldAccent
                                ? 'text-[var(--fh-gold)]'
                                : 'text-[var(--fh-text-muted)]'
                          }`}
                          strokeWidth={isActive ? 2.2 : 1.75}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badgeCount !== undefined && (
                        <span className="min-w-[24px] min-h-[24px] px-2 rounded-[8px] bg-[var(--fh-amber-soft)] text-[var(--fh-amber)] text-xs tabular-nums-strict font-semibold flex items-center justify-center shrink-0">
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
            onClick={() => {
              setSubFocus('profil');
              onSubFocusChange?.('profil');
              onNavigate('profile');
            }}
            aria-label={`Buka profil ${displayName}`}
            className="min-h-[48px] flex-1 flex items-center gap-2.5 min-w-0 rounded-[12px] px-1.5 text-left hover:bg-[var(--fh-surface-3)]/60 cursor-pointer"
          >
            {resolvedPhotoUrl ? (
              <img
                src={resolvedPhotoUrl}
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
              <p className="text-xs font-semibold text-[var(--fh-text)] truncate">{displayName}</p>
              <p className="text-xs text-[var(--fh-text-muted)] truncate">
                {getRoleLabel(memberRole)}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setConfirmLogout(true)}
            aria-label="Keluar dari akun"
            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (Clean 3-zone header; mobile omits Catat button because + Catat lives in bottom bar) */}
        <header className="fh-no-print sticky top-0 z-30 pt-safe fh-glass-panel border-b border-[var(--fh-border)]">
          <div className="min-h-[60px] md:min-h-[64px] px-4 md:px-8 py-2 flex items-center justify-between gap-2.5">
            {/* Zone 1: Brand / Breadcrumb */}
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="md:hidden h-9 w-9 rounded-[12px] fh-surface-hero text-[#5EEAD4] font-display text-xs font-bold flex items-center justify-center shrink-0">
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
                  <span className="font-display font-bold text-[var(--fh-text)] text-sm sm:text-base truncate">
                    {currentNavLabel}
                  </span>
                </div>
              </div>
            </div>

            {/* Zone 2: Desktop / Tablet Quick Search Trigger */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Cari transaksi, akun, atau anggaran"
              className="hidden sm:flex items-center justify-between gap-3 min-h-[48px] w-full max-w-xs rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)]/90 px-3.5 text-xs text-[var(--fh-text-muted)] hover:border-[var(--fh-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="truncate">Cari transaksi atau akun...</span>
              </span>
              <span className="hidden lg:inline text-xs font-medium text-[var(--fh-text-muted)] shrink-0">
                Ctrl+K
              </span>
            </button>

            {/* Zone 3: Header Utility Actions (Catat button strictly hidden on mobile) */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Cari transaksi, akun, atau anggaran"
                className="sm:hidden min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] hover:border-[var(--fh-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] transition-colors cursor-pointer"
              >
                <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setRencanaMenuOpen(false);
                  setLainnyaMenuOpen(false);
                  onNavigate('notifications');
                }}
                aria-label={
                  unreadNotificationsCount > 0
                    ? `Pusat notifikasi, ${unreadNotificationsCount} belum dibaca`
                    : 'Pusat notifikasi'
                }
                className={`relative min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] cursor-pointer ${
                  activePage === 'notifications'
                    ? 'border-[#1D4ED8]/35 dark:border-[#60A5FA]/40 bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] hover:border-[var(--fh-border-strong)]'
                }`}
              >
                <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                {unreadNotificationsCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-1 min-w-[20px] min-h-[20px] px-1 rounded-full bg-[#B45309] text-white dark:bg-[#FBBF24] dark:text-[#0A1020] text-xs tabular-nums-strict font-bold flex items-center justify-center"
                  >
                    {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
                className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] hover:border-[var(--fh-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] transition-colors cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun
                    className="h-4 w-4 text-[var(--fh-gold)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <Moon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={onOpenQuickAdd}
                className="hidden md:inline-flex min-h-[48px] fh-press items-center gap-2 rounded-[12px] bg-[#0F766E] text-white hover:bg-[#115E59] dark:bg-[#2DD4BF] dark:text-[#0A1020] dark:hover:bg-[#5EEAD4] px-4 text-sm font-semibold border border-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] cursor-pointer"
              >
                <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                <span>Catat Transaksi</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 px-4 py-5 md:p-8 pb-28 md:pb-10 max-w-7xl w-full mx-auto">
          <OfflineBanner />
          <AppUpdateBanner />
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation: Beranda, Transaksi, + Catat, Rencana, Lainnya */}
      <nav
        aria-label="Navigasi seluler"
        className="fh-no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--fh-surface-1)]/98 border-t border-[var(--fh-border)] shadow-[0_-4px_16px_-10px_rgba(15,23,42,0.12)] pb-safe"
      >
        <div className="grid grid-cols-5 items-stretch min-h-[68px] px-1.5 py-1.5 gap-1">
          <button
            type="button"
            onClick={() => {
              setRencanaMenuOpen(false);
              setLainnyaMenuOpen(false);
              onNavigate('dashboard');
            }}
            aria-current={isBerandaActive ? 'page' : undefined}
            className={`fh-press relative flex flex-col items-center justify-center min-h-[52px] px-1 py-1.5 rounded-[12px] gap-1 text-xs leading-tight cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] ${
              isBerandaActive && !rencanaMenuOpen && !lainnyaMenuOpen
                ? 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] font-bold'
                : 'text-[var(--fh-text-secondary)] font-medium hover:bg-[var(--fh-surface-3)]/70'
            }`}
          >
            <LayoutDashboard
              className="h-5 w-5 shrink-0"
              strokeWidth={isBerandaActive ? 2.2 : 1.75}
              aria-hidden="true"
            />
            <span className="truncate max-w-full">Beranda</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRencanaMenuOpen(false);
              setLainnyaMenuOpen(false);
              onNavigate('transactions');
            }}
            aria-current={isTransaksiActive ? 'page' : undefined}
            className={`fh-press relative flex flex-col items-center justify-center min-h-[52px] px-1 py-1.5 rounded-[12px] gap-1 text-xs leading-tight cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] ${
              isTransaksiActive && !rencanaMenuOpen && !lainnyaMenuOpen
                ? 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] font-bold'
                : 'text-[var(--fh-text-secondary)] font-medium hover:bg-[var(--fh-surface-3)]/70'
            }`}
          >
            <ArrowLeftRight
              className="h-5 w-5 shrink-0"
              strokeWidth={isTransaksiActive ? 2.2 : 1.75}
              aria-hidden="true"
            />
            <span className="truncate max-w-full">Transaksi</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRencanaMenuOpen(false);
              setLainnyaMenuOpen(false);
              onOpenQuickAdd();
            }}
            aria-label="Catat transaksi baru"
            aria-haspopup="dialog"
            className="flex flex-col items-center justify-center min-h-[52px] px-0.5 py-0.5 rounded-[14px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)]"
          >
            <span className="fh-press -mt-3 min-h-[52px] w-full max-w-[74px] rounded-[14px] bg-[#0F766E] dark:bg-[#2DD4BF] text-white dark:text-[#0A1020] flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 shadow-[0_6px_14px_-6px_rgba(15,118,110,0.55),inset_0_1px_0_rgba(255,255,255,0.22)]">
              <Plus className="h-5 w-5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
              <span className="text-xs font-bold leading-none">Catat</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLainnyaMenuOpen(false);
              setRencanaMenuOpen((v) => !v);
            }}
            aria-expanded={rencanaMenuOpen}
            aria-haspopup="dialog"
            aria-label="Menu Rencana: Anggaran, Smart Budget, Target, dan Berulang"
            className={`fh-press relative flex flex-col items-center justify-center min-h-[52px] px-1 py-1.5 rounded-[12px] gap-1 text-xs leading-tight cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] ${
              isRencanaActive || rencanaMenuOpen
                ? 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] font-bold'
                : 'text-[var(--fh-text-secondary)] font-medium hover:bg-[var(--fh-surface-3)]/70'
            }`}
          >
            <PieChart
              className="h-5 w-5 shrink-0"
              strokeWidth={isRencanaActive || rencanaMenuOpen ? 2.2 : 1.75}
              aria-hidden="true"
            />
            <span className="truncate max-w-full">Rencana</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRencanaMenuOpen(false);
              setLainnyaMenuOpen((v) => !v);
            }}
            aria-expanded={lainnyaMenuOpen}
            aria-haspopup="dialog"
            aria-label={
              totalAttentionCount > 0
                ? `Menu Lainnya, ${totalAttentionCount} pemberitahuan menunggu`
                : 'Menu Lainnya: Akun, Laporan, Finance AI, Ruang Kerja, Audit, Profil, Keamanan, dan Backup'
            }
            className={`fh-press relative flex flex-col items-center justify-center min-h-[52px] px-1 py-1.5 rounded-[12px] gap-1 text-xs leading-tight cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] ${
              isLainnyaActive || lainnyaMenuOpen
                ? 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] font-bold'
                : 'text-[var(--fh-text-secondary)] font-medium hover:bg-[var(--fh-surface-3)]/70'
            }`}
          >
            <span className="relative inline-flex items-center justify-center">
              <Grid2x2
                className="h-5 w-5 shrink-0"
                strokeWidth={isLainnyaActive || lainnyaMenuOpen ? 2.2 : 1.75}
                aria-hidden="true"
              />
              {totalAttentionCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1.5 -right-2.5 min-w-[20px] min-h-[20px] px-1 rounded-full bg-[#B45309] text-white dark:bg-[#FBBF24] dark:text-[#0A1020] text-xs tabular-nums-strict font-bold flex items-center justify-center"
                >
                  {totalAttentionCount > 9 ? '9+' : totalAttentionCount}
                </span>
              )}
            </span>
            <span className="truncate max-w-full">Lainnya</span>
          </button>
        </div>
      </nav>

      {/* Rencana Bottom Sheet (Anggaran, Smart Budget, Target, Berulang) */}
      {rencanaMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu Rencana"
          className="fh-backdrop-enter md:hidden fixed inset-0 z-50 bg-slate-950/60 flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRencanaMenuOpen(false);
          }}
        >
          <div className="fh-sheet-enter w-full rounded-t-[20px] fh-surface-card fh-surface-modal p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] max-h-[85vh] overflow-y-auto">
            <div className="w-10 h-1.5 bg-slate-400/40 dark:bg-slate-600 rounded-full mx-auto mb-4" />
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-[var(--fh-text)]">Rencana</h2>
                <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)]">
                  Kelola anggaran, Smart Budget, target tabungan, dan transaksi berulang
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRencanaMenuOpen(false)}
                aria-label="Tutup menu Rencana"
                className="fh-press min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:bg-[var(--fh-surface-3)] shrink-0 cursor-pointer"
              >
                <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2.5">
              {rencanaItems.map((item) => {
                const Icon = item.icon;
                const isActive = isNavItemActive(item);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectNavItem(item)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`fh-press w-full min-h-[60px] flex items-center justify-between gap-3 rounded-[16px] px-4 py-3 text-left border cursor-pointer ${
                      isActive
                        ? 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] border-teal-500/30 dark:border-teal-400/35'
                        : 'bg-[var(--fh-surface-1)] text-[var(--fh-text)] border-[var(--fh-border)] hover:border-[var(--fh-border-strong)]'
                    }`}
                  >
                    <span className="flex items-center gap-3.5 min-w-0">
                      {isActive ? (
                        <span className="h-10 w-10 rounded-full bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#0A1020] flex items-center justify-center shrink-0">
                          <Icon className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
                        </span>
                      ) : (
                        <CategoryIconBadge
                          tone={item.tone}
                          categoryKey={item.label}
                          size="md"
                          icon={<Icon className="h-5 w-5" strokeWidth={1.85} />}
                        />
                      )}
                      <span className="min-w-0">
                        <span className="block text-sm font-bold leading-snug">{item.label}</span>
                        <span className="block text-xs text-[var(--fh-text-secondary)] leading-relaxed">
                          {item.description}
                        </span>
                      </span>
                    </span>
                    {isActive ? (
                      <Check
                        className="h-5 w-5 text-[var(--fh-teal)] shrink-0"
                        strokeWidth={2.2}
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronRight
                        className="h-5 w-5 text-[var(--fh-text-muted)] shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Lainnya Bottom Sheet (Akun, Laporan, Finance AI, Ruang Kerja, Audit, Profil, Keamanan, Backup) */}
      {lainnyaMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu Lainnya"
          className="fh-backdrop-enter md:hidden fixed inset-0 z-50 bg-slate-950/60 flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLainnyaMenuOpen(false);
          }}
        >
          <div className="fh-sheet-enter w-full rounded-t-[20px] fh-surface-card fh-surface-modal p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] max-h-[88vh] overflow-y-auto">
            <div className="w-10 h-1.5 bg-slate-400/40 dark:bg-slate-600 rounded-full mx-auto mb-4" />
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-[var(--fh-text)]">
                  Menu Lainnya
                </h2>
                <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)] truncate">
                  {activeWorkspace?.name ?? 'Ruang Kerja'} ·{' '}
                  {activeWorkspace ? getWorkspaceTypeLabel(activeWorkspace.type) : 'IDR'} ·{' '}
                  {getRoleLabel(memberRole)}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setLainnyaMenuOpen(false);
                    setSearchOpen(true);
                  }}
                  aria-label="Cari transaksi, akun, atau anggaran"
                  className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] cursor-pointer"
                >
                  <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
                  className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun
                      className="h-4 w-4 text-[var(--fh-gold)]"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    <Moon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setLainnyaMenuOpen(false)}
                  aria-label="Tutup menu Lainnya"
                  className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                >
                  <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Quick Workspace Switcher on Mobile */}
            {workspaceRefs.length > 1 && (
              <div className="mb-5">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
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
                          setLainnyaMenuOpen(false);
                        }}
                        className={`min-h-[48px] px-4 rounded-[12px] text-xs font-semibold whitespace-nowrap shrink-0 border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020] border-transparent'
                            : 'bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] border-[var(--fh-border)]'
                        }`}
                      >
                        {isActive && <Check className="h-3.5 w-3.5" strokeWidth={2.2} />}
                        <span>{ws.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-5">
              {lainnyaSections.map((section) => (
                <div key={section.title}>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                    {section.title}
                  </p>
                  <div className="space-y-2">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = isNavItemActive(item);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => handleSelectNavItem(item)}
                          aria-current={isActive ? 'page' : undefined}
                          className={`fh-press w-full min-h-[56px] flex items-center justify-between gap-3 rounded-[16px] px-4 py-3 text-left border cursor-pointer ${
                            isActive
                              ? 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] border-teal-500/30 dark:border-teal-400/35'
                              : 'text-[var(--fh-text)] bg-[var(--fh-surface-1)] border-[var(--fh-border)] hover:border-[var(--fh-border-strong)]'
                          }`}
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            {isActive ? (
                              <span className="h-10 w-10 rounded-full bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#0A1020] flex items-center justify-center shrink-0">
                                <Icon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                              </span>
                            ) : (
                              <CategoryIconBadge
                                tone={item.tone}
                                categoryKey={item.label}
                                size="md"
                                icon={<Icon className="h-4 w-4" strokeWidth={1.85} />}
                              />
                            )}
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold">{item.label}</span>
                              <span className="block text-xs text-[var(--fh-text-secondary)] leading-snug">
                                {item.description}
                              </span>
                            </span>
                          </span>
                          <span className="flex items-center gap-2 shrink-0">
                            {item.badgeText && (
                              <span className="px-2.5 py-1 rounded-[8px] bg-[var(--fh-amber-soft)] text-[var(--fh-amber)] text-xs font-semibold tabular-nums-strict whitespace-nowrap">
                                {item.badgeText}
                              </span>
                            )}
                            {isActive && (
                              <Check
                                className="h-4 w-4 text-[var(--fh-teal)]"
                                strokeWidth={2.2}
                                aria-hidden="true"
                              />
                            )}
                          </span>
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
                  setLainnyaMenuOpen(false);
                  setConfirmLogout(true);
                }}
                className="w-full min-h-[48px] flex items-center justify-center gap-2.5 rounded-[12px] px-4 text-sm font-semibold text-[#BE123C] dark:text-[#FB7185] bg-[var(--fh-coral-soft)] border border-[#BE123C]/25 dark:border-[#FB7185]/30 cursor-pointer"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.85} aria-hidden="true" />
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
        onNavigate={(page) => {
          setSubFocus(null);
          onSubFocusChange?.(null);
          onNavigate(page);
        }}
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
