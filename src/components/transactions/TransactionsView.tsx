import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Download,
  ListFilter,
  Loader2,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { exportCsvFile } from '../../lib/capacitor';
import { fetchTransactionsPage } from '../../services/workspaceService';
import type { ApprovalStatus, Category, Transaction, TransactionType } from '../../types/finance';
import { resolveCategoryEmoji } from '../../utils/categoryVisuals';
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
}

const PAGE_SIZE = 50;

export function TransactionsView({
  onOpenQuickAdd,
  onOpenTransfer,
  onNavigateAccounts,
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

  const [activeTab, setActiveTab] = useState<'LEDGER' | 'RECURRING'>('LEDGER');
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
      const emoji = cat
        ? resolveCategoryEmoji(cat)
        : tx.categoryName
          ? resolveCategoryEmoji({ name: tx.categoryName })
          : '';
      const label = tx.categoryName || cat?.name || '';
      return label ? `${emoji ? `${emoji} ` : ''}${label}` : '';
    },
    [categoryMap]
  );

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
        title="Buku Transaksi"
        subtitle="Kelola mutasi, telusuri riwayat historis berhalaman, dan ekspor laporan ruang kerja"
        actions={
          <>
            {canManageFinance &&
              (activeSourceTransactions.length > 0 || (totalTransactionsCount ?? 0) > 0) && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleOpenClearAll()}
                  className="!text-[var(--fh-coral)] border-rose-500/25 hover:bg-[var(--fh-coral-soft)]"
                >
                  <Trash2 className="h-4 w-4" />
                  Hapus Semua
                </Button>
              )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={filtered.length === 0}
              onClick={() => void handleExportCSV()}
            >
              <Download className="h-4 w-4" />
              Unduh CSV
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={handleOpenTransferAction}>
              <ArrowLeftRight className="h-4 w-4" />
              Transfer
            </Button>
            <Button type="button" size="sm" onClick={onOpenQuickAdd}>
              <Plus className="h-4 w-4" />
              Tambah Transaksi
            </Button>
          </>
        }
      />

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
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fh-amber)] hover:underline cursor-pointer"
          >
            <Repeat className="h-3.5 w-3.5" />
            {dueRecurringCount} jadwal rutin siap dicatat
          </button>
        )}
      </div>

      {activeTab === 'RECURRING' ? (
        <RecurringTransactionsPanel />
      ) : (
        <>
          {/* Filtered Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <StatTile
              label="Jumlah Mutasi"
              value={`${filtered.length} entri`}
              caption={
                isDateRangeMode
                  ? 'Hasil kueri rentang tanggal'
                  : totalTransactionsCount !== null
                    ? `${activeSourceTransactions.length} dari ${totalTransactionsCount} dimuat`
                    : `${activeSourceTransactions.length} catatan dimuat`
              }
              icon={<ListFilter className="h-4 w-4" strokeWidth={1.75} />}
            />
            <StatTile
              label="Pemasukan Terfilter"
              value={formatIDR(filteredSummary.income)}
              tone="positive"
              caption="Disetujui (non-transfer)"
              icon={<ArrowDownLeft className="h-4 w-4" strokeWidth={1.75} />}
            />
            <StatTile
              label="Pengeluaran Terfilter"
              value={formatIDR(filteredSummary.netExpense)}
              tone="negative"
              caption={
                filteredSummary.refunds > 0
                  ? `Bersih setelah refund ${formatCompactIDR(filteredSummary.refunds)}`
                  : 'Disetujui (non-transfer)'
              }
              icon={<ArrowUpRight className="h-4 w-4" strokeWidth={1.75} />}
            />
            <StatTile
              label="Arus Bersih Terfilter"
              value={`${filteredSummary.netCashFlow >= 0 ? '+' : ''}${formatIDR(filteredSummary.netCashFlow)}`}
              tone={filteredSummary.netCashFlow >= 0 ? 'default' : 'negative'}
              caption={
                filteredSummary.pendingCount > 0
                  ? `${filteredSummary.pendingCount} menunggu persetujuan`
                  : 'Selisih mutasi tampil'
              }
              icon={<TrendingUp className="h-4 w-4" strokeWidth={1.75} />}
            />
          </div>

          {/* Filters */}
          <SurfaceCard padding="sm" className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="relative">
                <Search
                  className="h-4 w-4 text-[var(--fh-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari deskripsi, kategori, ref..."
                  className={`${FH_INPUT_CLASS} pl-10`}
                />
              </div>
              <select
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
              <select
                aria-label="Filter kategori"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className={FH_SELECT_CLASS}
              >
                <option value="ALL">Semua Kategori</option>
                <option value="__NONE__">Tanpa Kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {resolveCategoryEmoji(c)} {c.name}
                  </option>
                ))}
              </select>
              <select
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
              <select
                aria-label="Filter status persetujuan"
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

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-[var(--fh-border)]">
              <div className="grid grid-cols-2 sm:flex items-center gap-2 min-w-0">
                <input
                  type="date"
                  aria-label="Dari tanggal"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className={`${FH_INPUT_CLASS} sm:w-auto min-w-0 font-mono text-xs`}
                />
                <input
                  type="date"
                  aria-label="Sampai tanggal"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className={`${FH_INPUT_CLASS} sm:w-auto min-w-0 font-mono text-xs`}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {hasInvalidDateOrder && (
                  <span className="text-xs font-medium text-[var(--fh-coral)]">
                    Tanggal mulai tidak boleh melebihi tanggal akhir.
                  </span>
                )}
                {hasActiveFilters && (
                  <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Filter
                  </Button>
                )}
              </div>
            </div>
          </SurfaceCard>

          {/* Transactions List */}
          <SurfaceCard padding="none" className="overflow-hidden">
            {rangeLoadingInitial && filtered.length === 0 ? (
              <TransactionsListSkeleton rows={6} />
            ) : filtered.length === 0 ? (
              <div className="p-5">
                <EmptyState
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
                          variant="primary"
                          size="sm"
                          disabled={activeLoadingMore}
                          onClick={() => void handleLoadMore()}
                        >
                          {activeLoadingMore ? 'Memuat...' : 'Muat Halaman Berikutnya'}
                        </Button>
                      )}
                      {hasActiveFilters ? (
                        <Button type="button" variant="secondary" size="sm" onClick={resetFilters}>
                          Reset Filter
                        </Button>
                      ) : (
                        <Button type="button" size="sm" onClick={onOpenQuickAdd}>
                          <Plus className="h-4 w-4" />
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
                  className="px-4 py-3.5 border-t border-[var(--fh-border)] bg-[var(--fh-surface-1)]/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                >
                  <p className="text-xs text-[var(--fh-text-muted)]">
                    Menampilkan{' '}
                    <span className="font-semibold text-[var(--fh-text)]">{filtered.length}</span>{' '}
                    transaksi ({activeSourceTransactions.length}
                    {!isDateRangeMode && totalTransactionsCount !== null
                      ? ` dari total ${totalTransactionsCount}`
                      : ''}{' '}
                    dimuat)
                  </p>

                  {activeError ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs text-[var(--fh-coral)]">
                        <AlertTriangle className="h-3.5 w-3.5" />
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
                      size="sm"
                      disabled={activeLoadingMore}
                      onClick={() => void handleLoadMore()}
                    >
                      {activeLoadingMore ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Memuat Riwayat...
                        </>
                      ) : (
                        'Muat Lebih Banyak'
                      )}
                    </Button>
                  ) : (
                    <span className="text-[11px] text-[var(--fh-text-muted)]">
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
