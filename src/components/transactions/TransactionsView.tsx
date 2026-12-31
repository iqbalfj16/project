import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  Download,
  ListFilter,
  Loader2,
  MoreVertical,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { exportCsvFile } from '../../lib/capacitor';
import { fetchTransactionsPage } from '../../services/workspaceService';
import type { ApprovalStatus, Category, Transaction, TransactionType } from '../../types/finance';
import {
  computePeriodSummary,
  filterTransactionsClientSide,
  mergeAndDeduplicateTransactions,
} from '../../utils/financialCalculations';
import {
  formatCompactIDR,
  formatDateID,
  formatIDR,
  formatTimestampID,
  getApprovalStatusLabel,
  getTransactionTypeLabel,
} from '../../utils/formatters';
import { countRecurringDue } from '../../utils/recurringUtils';
import { useToast } from '../ToastProvider';
import {
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  PageHeader,
  SegmentedControl,
  StatTile,
  SurfaceCard,
} from '../ui/DesignSystem';
import { TransactionsListSkeleton } from '../ui/LoadingStates';
import { ClearAllTransactionsModal } from './ClearAllTransactionsModal';
import { QuickTransactionModal } from './QuickTransactionModal';
import { RecurringTransactionsPanel } from './RecurringTransactionsPanel';
import { TransactionDetailModal } from './TransactionDetailModal';
import { VirtualizedTransactionList } from './VirtualizedTransactionList';

interface TransactionsViewProps {
  onOpenQuickAdd: () => void;
  onOpenTransfer?: () => void;
  onNavigateAccounts: () => void;
  initialTab?: 'LEDGER' | 'RECURRING';
}

const PAGE_SIZE = 50;

const QUICK_TYPE_CHIPS: Array<{ value: TransactionType | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'Semua' },
  { value: 'EXPENSE', label: 'Keluar' },
  { value: 'INCOME', label: 'Masuk' },
  { value: 'TRANSFER', label: 'Transfer' },
];

function LedgerEmptySvg() {
  return (
    <svg
      width="88"
      height="72"
      viewBox="0 0 88 72"
      fill="none"
      aria-hidden="true"
      className="mx-auto"
    >
      <rect
        x="14"
        y="10"
        width="60"
        height="52"
        rx="12"
        fill="var(--fh-teal-soft)"
        stroke="var(--fh-teal)"
        strokeWidth="1.75"
        strokeOpacity="0.45"
      />
      <rect x="24" y="22" width="24" height="6" rx="3" fill="var(--fh-teal)" fillOpacity="0.5" />
      <rect x="54" y="22" width="10" height="6" rx="3" fill="var(--fh-mint)" fillOpacity="0.65" />
      <rect x="24" y="34" width="32" height="5" rx="2.5" fill="var(--fh-border-strong)" />
      <rect x="24" y="45" width="20" height="5" rx="2.5" fill="var(--fh-border-strong)" />
      <circle cx="66" cy="54" r="10" fill="var(--fh-teal)" />
      <path d="M66 49.5V58.5M61.5 54H70.5" stroke="white" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function TransactionsView({
  onOpenQuickAdd,
  onOpenTransfer,
  onNavigateAccounts,
  initialTab = 'LEDGER',
}: TransactionsViewProps) {
  const { firebaseUser } = useAuth();
  const {
    transactions,
    accounts,
    categories,
    recurringTransactions,
    activeWorkspace,
    activeWorkspaceId,
    canManageFinance,
    isWorkspaceAdmin,
    hasMoreTransactions,
    loadingMoreTransactions,
    transactionsError,
    totalTransactionsCount,
    txMutationVersion,
    loadMoreTransactions,
    removeTransaction,
    inspectClearAllTransactions,
    clearAllTransactions,
  } = useWorkspace();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<'LEDGER' | 'RECURRING'>(initialTab);
  const dueRecurringCount = useMemo(
    () => countRecurringDue(recurringTransactions),
    [recurringTransactions]
  );

  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<TransactionType | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<ApprovalStatus | 'ALL'>('ALL');
  const [accountFilter, setAccountFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [transferQuickOpen, setTransferQuickOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [clearAllLoadingInfo, setClearAllLoadingInfo] = useState(false);
  const [clearAllInfo, setClearAllInfo] = useState<{
    totalCount: number;
    approvedCount: number;
    pendingCount: number;
    rejectedCount: number;
  } | null>(null);
  const [clearAllError, setClearAllError] = useState<string | null>(null);
  const [revertBalancesOnClear, setRevertBalancesOnClear] = useState(true);
  const [confirmClearAllChecked, setConfirmClearAllChecked] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const mobileActionsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!mobileActionsOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (mobileActionsRef.current && !mobileActionsRef.current.contains(e.target as Node)) {
        setMobileActionsOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileActionsOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [mobileActionsOpen]);

  // Cursor-paginated server date-range query state (active when dateFrom or dateTo is set)
  const [rangeTransactions, setRangeTransactions] = useState<Transaction[]>([]);
  const [rangeHasMore, setRangeHasMore] = useState(false);
  const [rangeLoadingInitial, setRangeLoadingInitial] = useState(false);
  const [rangeLoadingMore, setRangeLoadingMore] = useState(false);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [rangeRetryNonce, setRangeRetryNonce] = useState(0);
  const rangeLastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const isDateRangeMode = dateFrom !== '' || dateTo !== '';
  const hasInvalidDateOrder = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  useEffect(() => {
    if (!activeWorkspaceId || !isDateRangeMode || hasInvalidDateOrder) {
      setRangeTransactions([]);
      setRangeHasMore(false);
      setRangeLoadingInitial(false);
      setRangeLoadingMore(false);
      setRangeError(null);
      rangeLastDocRef.current = null;
      return;
    }

    let cancelled = false;
    setRangeLoadingInitial(true);
    setRangeError(null);
    rangeLastDocRef.current = null;

    fetchTransactionsPage(activeWorkspaceId, {
      pageSize: PAGE_SIZE,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    })
      .then((page) => {
        if (cancelled) return;
        setRangeTransactions(page.items);
        rangeLastDocRef.current = page.lastDoc;
        setRangeHasMore(page.hasMore);
      })
      .catch((err) => {
        if (cancelled) return;
        setRangeError(
          err instanceof Error ? err.message : 'Gagal memuat transaksi pada rentang tanggal ini.'
        );
      })
      .finally(() => {
        if (!cancelled) setRangeLoadingInitial(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeWorkspaceId,
    isDateRangeMode,
    hasInvalidDateOrder,
    dateFrom,
    dateTo,
    txMutationVersion,
    rangeRetryNonce,
  ]);

  const handleLoadMore = useCallback(async () => {
    if (isDateRangeMode) {
      if (
        !activeWorkspaceId ||
        hasInvalidDateOrder ||
        rangeLoadingInitial ||
        rangeLoadingMore ||
        !rangeHasMore ||
        !rangeLastDocRef.current
      ) {
        return;
      }
      setRangeLoadingMore(true);
      setRangeError(null);
      try {
        const page = await fetchTransactionsPage(activeWorkspaceId, {
          pageSize: PAGE_SIZE,
          cursorDoc: rangeLastDocRef.current,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        });
        setRangeTransactions((prev) => mergeAndDeduplicateTransactions(prev, page.items));
        if (page.lastDoc) {
          rangeLastDocRef.current = page.lastDoc;
        }
        setRangeHasMore(page.hasMore);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gagal memuat halaman transaksi berikutnya.';
        setRangeError(msg);
        showToast(msg, 'error');
      } finally {
        setRangeLoadingMore(false);
      }
      return;
    }

    if (loadingMoreTransactions || !hasMoreTransactions) return;
    try {
      await loadMoreTransactions();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi lama.',
        'error'
      );
    }
  }, [
    isDateRangeMode,
    activeWorkspaceId,
    hasInvalidDateOrder,
    rangeLoadingInitial,
    rangeLoadingMore,
    rangeHasMore,
    dateFrom,
    dateTo,
    loadingMoreTransactions,
    hasMoreTransactions,
    loadMoreTransactions,
    showToast,
  ]);

  const activeSourceTransactions = useMemo(() => {
    if (!isDateRangeMode) return transactions;
    if (hasInvalidDateOrder) return [];
    const liveMatching = transactions.filter((tx) => {
      if (dateFrom && tx.transactionDate < dateFrom) return false;
      if (dateTo && tx.transactionDate > dateTo) return false;
      return true;
    });
    return mergeAndDeduplicateTransactions(liveMatching, rangeTransactions);
  }, [isDateRangeMode, hasInvalidDateOrder, transactions, rangeTransactions, dateFrom, dateTo]);

  const activeHasMore = isDateRangeMode ? rangeHasMore : hasMoreTransactions;
  const activeLoadingMore = isDateRangeMode
    ? rangeLoadingInitial || rangeLoadingMore
    : loadingMoreTransactions;
  const activeError = isDateRangeMode ? rangeError : transactionsError;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (
      !activeHasMore ||
      activeLoadingMore ||
      activeError ||
      activeSourceTransactions.length === 0
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void handleLoadMore();
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [
    activeHasMore,
    activeLoadingMore,
    activeError,
    activeSourceTransactions.length,
    handleLoadMore,
  ]);

  const accountNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accounts) map.set(a.id, a.name);
    return map;
  }, [accounts]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const formatTxCategoryLabel = useCallback(
    (tx: Transaction): string => {
      if (!tx.categoryName && !tx.categoryId) return '';
      const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined;
      return tx.categoryName || cat?.name || '';
    },
    [categoryMap]
  );

  const advancedFilterCount = useMemo(() => {
    let count = 0;
    if (accountFilter !== 'ALL') count += 1;
    if (categoryFilter !== 'ALL') count += 1;
    if (statusFilter !== 'ALL') count += 1;
    if (dateFrom !== '' || dateTo !== '') count += 1;
    if (
      typeFilter !== 'ALL' &&
      typeFilter !== 'EXPENSE' &&
      typeFilter !== 'INCOME' &&
      typeFilter !== 'TRANSFER'
    ) {
      count += 1;
    }
    return count;
  }, [accountFilter, categoryFilter, statusFilter, dateFrom, dateTo, typeFilter]);

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    typeFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    accountFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    dateFrom !== '' ||
    dateTo !== '';

  const resetFilters = () => {
    setSearchTerm('');
    setTypeFilter('ALL');
    setStatusFilter('ALL');
    setAccountFilter('ALL');
    setCategoryFilter('ALL');
    setDateFrom('');
    setDateTo('');
  };

  const filtered = useMemo(
    () =>
      filterTransactionsClientSide(
        activeSourceTransactions,
        {
          searchTerm,
          accountId: accountFilter,
          categoryId: categoryFilter,
          type: typeFilter,
          approvalStatus: statusFilter,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        },
        accountNameMap
      ),
    [
      activeSourceTransactions,
      searchTerm,
      accountFilter,
      categoryFilter,
      typeFilter,
      statusFilter,
      dateFrom,
      dateTo,
      accountNameMap,
    ]
  );

  const filteredSummary = useMemo(() => computePeriodSummary(filtered), [filtered]);

  const canEditTx = useCallback(
    (tx: Transaction) => {
      if (tx.approvalStatus === 'REJECTED' || tx.type === 'ADJUSTMENT') return false;
      if (tx.approvalStatus === 'APPROVED') return canManageFinance;
      return tx.createdBy === firebaseUser?.uid || canManageFinance;
    },
    [canManageFinance, firebaseUser?.uid]
  );

  const canDeleteTx = useCallback(
    (tx: Transaction) => {
      if (tx.approvalStatus === 'REJECTED') return false;
      if (tx.approvalStatus === 'APPROVED') return canManageFinance;
      return tx.createdBy === firebaseUser?.uid || isWorkspaceAdmin;
    },
    [canManageFinance, isWorkspaceAdmin, firebaseUser?.uid]
  );

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await removeTransaction(deleteTarget);
      showToast(
        deleteTarget.approvalStatus === 'APPROVED'
          ? 'Transaksi dihapus dan saldo akun telah disesuaikan kembali.'
          : 'Pengajuan transaksi berhasil dihapus.',
        'success'
      );
      setDeleteTarget(null);
      setSelectedTx(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus transaksi.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleOpenClearAll = async () => {
    setClearAllOpen(true);
    setClearAllLoadingInfo(true);
    setClearAllInfo(null);
    setClearAllError(null);
    setRevertBalancesOnClear(true);
    setConfirmClearAllChecked(false);
    try {
      const info = await inspectClearAllTransactions();
      setClearAllInfo(info);
    } catch (err) {
      setClearAllError(
        err instanceof Error ? err.message : 'Gagal memeriksa jumlah riwayat transaksi.'
      );
    } finally {
      setClearAllLoadingInfo(false);
    }
  };

  const handleConfirmClearAll = async () => {
    if (!confirmClearAllChecked || clearingAll) return;
    setClearingAll(true);
    setClearAllError(null);
    try {
      const result = await clearAllTransactions({
        revertAccountBalances: revertBalancesOnClear,
      });
      setRangeTransactions([]);
      setRangeHasMore(false);
      rangeLastDocRef.current = null;
      setSelectedTx(null);
      setEditingTx(null);
      setDeleteTarget(null);
      setClearAllOpen(false);
      showToast(
        revertBalancesOnClear && result.revertedAccountsCount > 0
          ? `${result.deletedCount} riwayat transaksi dihapus & saldo ${result.revertedAccountsCount} akun dikembalikan.`
          : `${result.deletedCount} riwayat transaksi berhasil dihapus permanen.`,
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghapus keseluruhan riwayat transaksi.';
      setClearAllError(msg);
      showToast(msg, 'error');
    } finally {
      setClearingAll(false);
    }
  };

  const handleExportCSV = async () => {
    if (filtered.length === 0) return;
    const headers = [
      'ID Transaksi',
      'Tanggal Transaksi',
      'Waktu Pencatatan (WITA)',
      'Jenis',
      'Akun',
      'Akun Tujuan',
      'Kategori',
      'Deskripsi',
      'Nominal (IDR)',
      'Status',
      'Dibuat Oleh',
    ];
    const rows = filtered.map((tx) => [
      tx.id,
      formatDateID(tx.transactionDate),
      `"${formatTimestampID(tx.createdAt)}"`,
      getTransactionTypeLabel(tx.type),
      accountNameMap.get(tx.accountId) ?? tx.accountId,
      tx.toAccountId ? (accountNameMap.get(tx.toAccountId) ?? tx.toAccountId) : '-',
      tx.categoryName ?? '-',
      `"${tx.description.replace(/"/g, '""')}"`,
      String(tx.amount),
      getApprovalStatusLabel(tx.approvalStatus),
      `"${tx.createdByName.replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const filename = `transaksi-${(activeWorkspace?.name || 'finance-hub')
      .toLowerCase()
      .replace(/\s+/g, '-')}.csv`;
    try {
      const mode = await exportCsvFile(filename, csv);
      if (mode === 'shared') {
        showToast('Laporan CSV siap disimpan atau dibagikan.', 'success');
      } else {
        showToast('Laporan CSV berhasil diunduh.', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengekspor laporan CSV.', 'error');
    }
  };

  const handleOpenTransferAction = () => {
    if (onOpenTransfer) {
      onOpenTransfer();
    } else {
      setTransferQuickOpen(true);
    }
  };

  const getAmountDisplayMeta = useCallback((tx: Transaction) => {
    const isPos =
      tx.type === 'INCOME' ||
      tx.type === 'RECEIVABLE_PAYMENT' ||
      tx.type === 'REFUND' ||
      (tx.type === 'ADJUSTMENT' && tx.adjustmentDirection !== 'DECREASE');
    const isTrf = tx.type === 'TRANSFER';
    return { isPos, isTrf };
  }, []);

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Transaksi"
        subtitle="Telusuri riwayat mutasi, filter cepat, ekspor laporan, dan kelola jadwal berulang"
        actions={
          <div className="flex items-center gap-2">
            {/* Desktop inline actions */}
            <div className="hidden sm:flex flex-wrap items-center gap-2">
              {canManageFinance &&
                (activeSourceTransactions.length > 0 || (totalTransactionsCount ?? 0) > 0) && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleOpenClearAll()}
                    aria-label="Hapus seluruh riwayat transaksi"
                    className="!text-[var(--fh-coral)] border-rose-500/25 hover:bg-[var(--fh-coral-soft)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Hapus Semua
                  </Button>
                )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={filtered.length === 0}
                onClick={() => void handleExportCSV()}
                aria-label="Unduh laporan transaksi CSV"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Unduh CSV
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleOpenTransferAction}
                aria-label="Catat transfer antar akun"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                Transfer
              </Button>
              <Button
                type="button"
                variant="teal"
                size="sm"
                onClick={onOpenQuickAdd}
                className="hidden md:inline-flex"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Catat Transaksi
              </Button>
            </div>

            {/* Mobile compact actions + overflow menu */}
            <div ref={mobileActionsRef} className="relative flex sm:hidden items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleOpenTransferAction}
                aria-label="Catat transfer antar akun"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                Transfer
              </Button>
              <button
                type="button"
                onClick={() => setMobileActionsOpen((v) => !v)}
                aria-expanded={mobileActionsOpen}
                aria-haspopup="menu"
                aria-label="Aksi lainnya transaksi"
                className="fh-press min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
              >
                <MoreVertical className="h-5 w-5" aria-hidden="true" />
              </button>

              {mobileActionsOpen && (
                <div
                  role="menu"
                  aria-label="Menu aksi transaksi"
                  className="absolute left-0 top-[calc(100%+6px)] z-30 w-56 rounded-[16px] fh-surface-card fh-surface-modal p-1.5 space-y-0.5"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={filtered.length === 0}
                    onClick={() => {
                      setMobileActionsOpen(false);
                      void handleExportCSV();
                    }}
                    className="w-full min-h-[48px] px-3 rounded-[12px] flex items-center gap-2.5 text-sm font-medium text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Download
                      className="h-4 w-4 shrink-0 text-[var(--fh-teal)]"
                      aria-hidden="true"
                    />
                    <span>Unduh CSV</span>
                  </button>
                  {canManageFinance &&
                    (activeSourceTransactions.length > 0 || (totalTransactionsCount ?? 0) > 0) && (
                      <>
                        <div className="my-1 border-t border-[var(--fh-border)]" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMobileActionsOpen(false);
                            void handleOpenClearAll();
                          }}
                          className="w-full min-h-[48px] px-3 rounded-[12px] flex items-center gap-2.5 text-sm font-semibold text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Hapus Semua</span>
                        </button>
                      </>
                    )}
                </div>
              )}
            </div>
          </div>
        }
      />

      {/* Mode Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Mode tampilan transaksi"
          options={[
            { value: 'LEDGER', label: 'Buku Mutasi' },
            {
              value: 'RECURRING',
              label:
                dueRecurringCount > 0
                  ? `Transaksi Berulang (${dueRecurringCount} Jatuh Tempo)`
                  : 'Transaksi Berulang',
            },
          ]}
          value={activeTab}
          onChange={setActiveTab}
        />
        {activeTab === 'LEDGER' && dueRecurringCount > 0 && (
          <button
            type="button"
            onClick={() => setActiveTab('RECURRING')}
            className="fh-press min-h-[48px] px-3.5 rounded-[12px] inline-flex items-center gap-2 text-xs font-semibold text-[var(--fh-amber)] bg-[var(--fh-amber-soft)] hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Repeat className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{dueRecurringCount} jadwal rutin siap dicatat</span>
          </button>
        )}
      </div>

      {activeTab === 'RECURRING' ? (
        <RecurringTransactionsPanel />
      ) : (
        <>
          {/* Filtered Summary Strip */}
          <section
            aria-label="Ringkasan transaksi terfilter"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
          >
            <StatTile
              label="Jumlah Mutasi"
              value={`${filtered.length} entri`}
              caption={
                isDateRangeMode
                  ? 'Hasil rentang tanggal'
                  : totalTransactionsCount !== null
                    ? `${activeSourceTransactions.length} dari ${totalTransactionsCount} dimuat`
                    : `${activeSourceTransactions.length} catatan dimuat`
              }
              icon={<ListFilter className="h-4 w-4" strokeWidth={1.75} />}
            />
            <StatTile
              label="Pemasukan"
              value={`+${formatIDR(filteredSummary.income)}`}
              mobileValue={`+${formatCompactIDR(filteredSummary.income)}`}
              tone="positive"
              caption="Dana masuk disetujui"
              icon={<ArrowDownLeft className="h-4 w-4" strokeWidth={1.75} />}
            />
            <StatTile
              label="Pengeluaran"
              value={`-${formatIDR(filteredSummary.netExpense)}`}
              mobileValue={`-${formatCompactIDR(filteredSummary.netExpense)}`}
              tone="negative"
              caption={
                filteredSummary.refunds > 0
                  ? `Setelah refund ${formatCompactIDR(filteredSummary.refunds)}`
                  : 'Dana keluar disetujui'
              }
              icon={<ArrowUpRight className="h-4 w-4" strokeWidth={1.75} />}
            />
            <StatTile
              label="Arus Bersih"
              value={`${filteredSummary.netCashFlow >= 0 ? '+' : ''}${formatIDR(filteredSummary.netCashFlow)}`}
              mobileValue={`${filteredSummary.netCashFlow >= 0 ? '+' : ''}${formatCompactIDR(filteredSummary.netCashFlow)}`}
              tone={filteredSummary.netCashFlow >= 0 ? 'positive' : 'negative'}
              caption={
                filteredSummary.pendingCount > 0
                  ? `${filteredSummary.pendingCount} menunggu konfirmasi`
                  : 'Selisih mutasi tampil'
              }
              icon={<TrendingUp className="h-4 w-4" strokeWidth={1.75} />}
            />
          </section>

          {/* Search & Filter Panel */}
          <SurfaceCard padding="md" className="space-y-3.5">
            {/* Search row + Filter toggle */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search
                  className="h-4 w-4 text-[var(--fh-text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  aria-label="Cari transaksi berdasarkan deskripsi, kategori, atau referensi"
                  placeholder="Cari deskripsi, kategori, atau referensi..."
                  className={`${FH_INPUT_CLASS} pl-10 ${searchTerm ? 'pr-12' : ''}`}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="Hapus kata kunci pencarian"
                    className="fh-press min-h-[48px] min-w-[48px] absolute right-0 top-1/2 -translate-y-1/2 inline-flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowAdvancedFilters((prev) => !prev)}
                aria-expanded={showAdvancedFilters}
                aria-label="Tampilkan atau sembunyikan filter lanjutan"
                className={`fh-press min-h-[48px] px-4 rounded-[12px] border inline-flex items-center justify-center gap-2 text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                  showAdvancedFilters || advancedFilterCount > 0
                    ? 'border-[var(--fh-teal)] bg-[var(--fh-teal-soft)] text-[var(--fh-teal)]'
                    : 'border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)]'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Filter Lanjutan{advancedFilterCount > 0 ? ` (${advancedFilterCount})` : ''}
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                    showAdvancedFilters ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
            </div>

            {/* Quick Type Filter Chips */}
            <div
              role="group"
              aria-label="Filter cepat jenis transaksi"
              className="flex items-center gap-2 overflow-x-auto pb-0.5"
            >
              {QUICK_TYPE_CHIPS.map((opt) => {
                const isActive = typeFilter === opt.value;
                return (
                  <Chip
                    key={opt.value}
                    selected={isActive}
                    tone={isActive ? 'teal' : 'neutral'}
                    onClick={() => setTypeFilter(opt.value)}
                  >
                    {opt.label}
                  </Chip>
                );
              })}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="fh-press min-h-[48px] px-3.5 rounded-[12px] inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] transition-colors cursor-pointer shrink-0 ml-auto"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            {/* Expandable Advanced Filters */}
            {showAdvancedFilters && (
              <div className="pt-3 border-t border-[var(--fh-border)] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="tx-filter-account"
                      className="block text-xs font-semibold text-[var(--fh-text-secondary)]"
                    >
                      Akun
                    </label>
                    <select
                      id="tx-filter-account"
                      aria-label="Filter akun"
                      value={accountFilter}
                      onChange={(e) => setAccountFilter(e.target.value)}
                      className={FH_SELECT_CLASS}
                    >
                      <option value="ALL">Semua Akun</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="tx-filter-category"
                      className="block text-xs font-semibold text-[var(--fh-text-secondary)]"
                    >
                      Kategori
                    </label>
                    <select
                      id="tx-filter-category"
                      aria-label="Filter kategori"
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      className={FH_SELECT_CLASS}
                    >
                      <option value="ALL">Semua Kategori</option>
                      <option value="__NONE__">Tanpa Kategori</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="tx-filter-type"
                      className="block text-xs font-semibold text-[var(--fh-text-secondary)]"
                    >
                      Jenis Mutasi
                    </label>
                    <select
                      id="tx-filter-type"
                      aria-label="Filter jenis transaksi"
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value as TransactionType | 'ALL')}
                      className={FH_SELECT_CLASS}
                    >
                      <option value="ALL">Semua Jenis</option>
                      <option value="INCOME">Pemasukan</option>
                      <option value="EXPENSE">Pengeluaran</option>
                      <option value="REFUND">Pengembalian Dana (Refund)</option>
                      <option value="TRANSFER">Transfer</option>
                      <option value="DEBT_PAYMENT">Pembayaran Utang</option>
                      <option value="RECEIVABLE_PAYMENT">Penerimaan Piutang</option>
                      <option value="ADJUSTMENT">Penyesuaian Saldo</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="tx-filter-status"
                      className="block text-xs font-semibold text-[var(--fh-text-secondary)]"
                    >
                      Status Transaksi
                    </label>
                    <select
                      id="tx-filter-status"
                      aria-label="Filter status transaksi"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as ApprovalStatus | 'ALL')}
                      className={FH_SELECT_CLASS}
                    >
                      <option value="ALL">Semua Status</option>
                      <option value="APPROVED">Disetujui</option>
                      <option value="PENDING">Menunggu</option>
                      <option value="REJECTED">Ditolak</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="tx-filter-date-from"
                      className="block text-xs font-semibold text-[var(--fh-text-secondary)]"
                    >
                      Dari Tanggal
                    </label>
                    <input
                      id="tx-filter-date-from"
                      type="date"
                      aria-label="Dari tanggal"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className={`${FH_INPUT_CLASS} font-mono text-xs tabular-nums-strict`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="tx-filter-date-to"
                      className="block text-xs font-semibold text-[var(--fh-text-secondary)]"
                    >
                      Sampai Tanggal
                    </label>
                    <input
                      id="tx-filter-date-to"
                      type="date"
                      aria-label="Sampai tanggal"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className={`${FH_INPUT_CLASS} font-mono text-xs tabular-nums-strict`}
                    />
                  </div>
                </div>

                {hasInvalidDateOrder && (
                  <p className="text-xs font-semibold text-[var(--fh-coral)] inline-flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Tanggal mulai tidak boleh melebihi tanggal akhir.</span>
                  </p>
                )}
              </div>
            )}
          </SurfaceCard>

          {/* Transactions List */}
          <SurfaceCard padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--fh-border)] bg-[var(--fh-surface-1)]/55 px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--fh-teal-soft)] text-[var(--fh-teal)]">
                  <ListFilter className="h-4 w-4" strokeWidth={1.85} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold tracking-tight text-[var(--fh-text)]">
                    Riwayat transaksi
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)]">
                    Pemasukan, pengeluaran, dan transfer
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[var(--fh-surface-3)] px-2.5 py-1 text-xs font-semibold tabular-nums-strict text-[var(--fh-text-secondary)]">
                {filtered.length} hasil
              </span>
            </div>
            {rangeLoadingInitial && filtered.length === 0 ? (
              <TransactionsListSkeleton rows={6} />
            ) : filtered.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  illustration={<LedgerEmptySvg />}
                  title="Tidak ada transaksi yang sesuai"
                  description={
                    hasActiveFilters
                      ? activeHasMore
                        ? 'Belum ditemukan di halaman yang dimuat. Anda dapat memuat halaman lama atau mengubah filter.'
                        : 'Ubah atau reset filter pencarian untuk melihat seluruh mutasi Anda.'
                      : 'Belum ada transaksi yang tercatat di ruang kerja ini.'
                  }
                  action={
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {activeHasMore && (
                        <Button
                          type="button"
                          variant="teal"
                          size="md"
                          disabled={activeLoadingMore}
                          onClick={() => void handleLoadMore()}
                        >
                          {activeLoadingMore ? 'Memuat...' : 'Muat Halaman Berikutnya'}
                        </Button>
                      )}
                      {hasActiveFilters ? (
                        <Button type="button" variant="secondary" size="md" onClick={resetFilters}>
                          Reset Filter
                        </Button>
                      ) : (
                        <Button type="button" variant="teal" size="md" onClick={onOpenQuickAdd}>
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          Catat Transaksi Pertama
                        </Button>
                      )}
                    </div>
                  }
                />
              </div>
            ) : (
              <>
                <VirtualizedTransactionList
                  items={filtered}
                  accountNameMap={accountNameMap}
                  formatTxCategoryLabel={formatTxCategoryLabel}
                  getAmountDisplayMeta={getAmountDisplayMeta}
                  canEditTx={canEditTx}
                  canDeleteTx={canDeleteTx}
                  onSelectTx={setSelectedTx}
                  onEditTx={setEditingTx}
                  onDeleteTx={setDeleteTarget}
                />

                {/* Pagination / Infinite Scroll Sentinel Footer */}
                <div
                  ref={sentinelRef}
                  className="px-4 py-4 border-t border-[var(--fh-border)] bg-[var(--fh-surface-1)]/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                >
                  <p className="text-xs text-[var(--fh-text-secondary)]">
                    Menampilkan{' '}
                    <span className="font-semibold text-[var(--fh-text)] tabular-nums-strict">
                      {filtered.length}
                    </span>{' '}
                    transaksi ({activeSourceTransactions.length}
                    {!isDateRangeMode && totalTransactionsCount !== null
                      ? ` dari total ${totalTransactionsCount}`
                      : ''}{' '}
                    dimuat)
                  </p>

                  {activeError ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs text-[var(--fh-coral)]">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        {activeError}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          if (isDateRangeMode && !rangeLastDocRef.current) {
                            setRangeRetryNonce((n) => n + 1);
                          } else {
                            void handleLoadMore();
                          }
                        }}
                      >
                        Coba Lagi
                      </Button>
                    </div>
                  ) : activeHasMore ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      disabled={activeLoadingMore}
                      onClick={() => void handleLoadMore()}
                    >
                      {activeLoadingMore ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Memuat Riwayat...
                        </>
                      ) : (
                        'Muat Lebih Banyak'
                      )}
                    </Button>
                  ) : (
                    <span className="text-xs text-[var(--fh-text-secondary)]">
                      Seluruh transaksi yang sesuai telah dimuat.
                    </span>
                  )}
                </div>
              </>
            )}
          </SurfaceCard>
        </>
      )}

      {/* Transaction Detail Modal */}
      <TransactionDetailModal
        transaction={selectedTx}
        accountNameMap={accountNameMap}
        formatTxCategoryLabel={formatTxCategoryLabel}
        getAmountDisplayMeta={getAmountDisplayMeta}
        canEditTx={canEditTx}
        canDeleteTx={canDeleteTx}
        onClose={() => setSelectedTx(null)}
        onEdit={setEditingTx}
        onDelete={setDeleteTarget}
      />

      {/* Edit Modal */}
      <QuickTransactionModal
        open={Boolean(editingTx)}
        onClose={() => setEditingTx(null)}
        onNeedAccount={onNavigateAccounts}
        editingTransaction={editingTx}
      />

      {/* Dedicated Transfer Shortcut Modal (fallback when onOpenTransfer not passed) */}
      <QuickTransactionModal
        open={transferQuickOpen}
        onClose={() => setTransferQuickOpen(false)}
        onNeedAccount={onNavigateAccounts}
        initialType="TRANSFER"
      />

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Konfirmasi Hapus Transaksi"
        description={
          deleteTarget
            ? `Anda akan menghapus transaksi "${deleteTarget.description}" sebesar ${formatIDR(
                deleteTarget.amount
              )}.${
                deleteTarget.approvalStatus === 'APPROVED'
                  ? ' Saldo akun terkait akan dikembalikan secara otomatis.'
                  : ''
              }`
            : ''
        }
        confirmLabel="Ya, Hapus Transaksi"
        cancelLabel="Batal"
        variant="danger"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      {/* Clear All Transaction History Confirmation Modal */}
      <ClearAllTransactionsModal
        open={clearAllOpen}
        workspaceName={activeWorkspace?.name}
        loadingInfo={clearAllLoadingInfo}
        clearing={clearingAll}
        info={clearAllInfo}
        error={clearAllError}
        revertBalances={revertBalancesOnClear}
        onChangeRevertBalances={setRevertBalancesOnClear}
        confirmChecked={confirmClearAllChecked}
        onChangeConfirmChecked={setConfirmClearAllChecked}
        canExportBackup={filtered.length > 0}
        onExportCsv={() => void handleExportCSV()}
        onClose={() => setClearAllOpen(false)}
        onConfirmClearAll={() => void handleConfirmClearAll()}
      />
    </div>
  );
}
