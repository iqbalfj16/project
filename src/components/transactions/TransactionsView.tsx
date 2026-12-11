import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Download,
  ListFilter,
  Loader2,
  Pencil,
  Plus,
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
import { useToast } from '../ToastProvider';
import {
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
  PageHeader,
  StatTile,
  SurfaceCard,
} from '../ui/DesignSystem';
import { QuickTransactionModal } from './QuickTransactionModal';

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
  }, [activeWorkspaceId, isDateRangeMode, hasInvalidDateOrder, dateFrom, dateTo, txMutationVersion, rangeRetryNonce]);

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
    if (!activeHasMore || activeLoadingMore || activeError || activeSourceTransactions.length === 0) {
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
  }, [activeHasMore, activeLoadingMore, activeError, activeSourceTransactions.length, handleLoadMore]);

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

  const formatTxCategoryLabel = (tx: Transaction): string => {
    if (!tx.categoryName && !tx.categoryId) return '';
    const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined;
    const emoji = cat
      ? resolveCategoryEmoji(cat)
      : tx.categoryName
      ? resolveCategoryEmoji({ name: tx.categoryName })
      : '';
    const label = tx.categoryName || cat?.name || '';
    return label ? `${emoji ? `${emoji} ` : ''}${label}` : '';
  };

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

  const canEditTx = (tx: Transaction) => {
    if (tx.approvalStatus === 'REJECTED' || tx.type === 'ADJUSTMENT') return false;
    if (tx.approvalStatus === 'APPROVED') return canManageFinance;
    return tx.createdBy === firebaseUser?.uid || canManageFinance;
  };

  const canDeleteTx = (tx: Transaction) => {
    if (tx.approvalStatus === 'REJECTED') return false;
    if (tx.approvalStatus === 'APPROVED') return canManageFinance;
    return tx.createdBy === firebaseUser?.uid || isWorkspaceAdmin;
  };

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
      tx.toAccountId ? accountNameMap.get(tx.toAccountId) ?? tx.toAccountId : '-',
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

  const getAmountDisplayMeta = (tx: Transaction) => {
    const isPos =
      tx.type === 'INCOME' ||
      tx.type === 'RECEIVABLE_PAYMENT' ||
      tx.type === 'REFUND' ||
      (tx.type === 'ADJUSTMENT' && tx.adjustmentDirection !== 'DECREASE');
    const isTrf = tx.type === 'TRANSFER';
    return { isPos, isTrf };
  };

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
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleOpenTransferAction}
            >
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
          <div className="p-8 flex items-center justify-center gap-2.5 text-xs text-[var(--fh-text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--fh-accent)]" />
            <span>Memuat transaksi pada rentang tanggal terpilih...</span>
          </div>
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
            {/* Mobile Card List (Zero Horizontal Overflow on Android) */}
            <div className="md:hidden divide-y divide-[var(--fh-border)]">
              {filtered.map((tx) => {
                const { isPos, isTrf } = getAmountDisplayMeta(tx);
                const editable = canEditTx(tx);
                const deletable = canDeleteTx(tx);
                const fromAcc = accountNameMap.get(tx.accountId) ?? tx.accountId;
                const toAcc = tx.toAccountId
                  ? accountNameMap.get(tx.toAccountId) ?? tx.toAccountId
                  : null;

                return (
                  <div key={tx.id} className="p-4 space-y-2.5 hover:bg-[var(--fh-surface-3)]/35 transition-colors">
                    <button
                      type="button"
                      onClick={() => setSelectedTx(tx)}
                      className="w-full text-left flex items-start justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[var(--fh-text)] break-words">
                          {tx.description}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--fh-text-muted)] truncate">
                          {formatDateID(tx.transactionDate)} ·{' '}
                          {toAcc ? `${fromAcc} → ${toAcc}` : fromAcc}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--fh-text-muted)]">
                          <span>{formatTxCategoryLabel(tx) || getTransactionTypeLabel(tx.type)}</span>
                          <Chip
                            size="sm"
                            tone={
                              tx.approvalStatus === 'APPROVED'
                                ? 'mint'
                                : tx.approvalStatus === 'PENDING'
                                ? 'amber'
                                : 'coral'
                            }
                          >
                            {getApprovalStatusLabel(tx.approvalStatus)}
                          </Chip>
                        </div>
                      </div>
                      <span
                        className={`text-sm font-mono tabular-nums-strict font-bold whitespace-nowrap shrink-0 ${
                          isTrf
                            ? 'text-[var(--fh-text-secondary)]'
                            : isPos
                            ? 'text-[var(--fh-mint)]'
                            : 'text-[var(--fh-coral)]'
                        }`}
                      >
                        {isTrf ? '' : isPos ? '+' : '-'}
                        {formatIDR(tx.amount)}
                      </span>
                    </button>

                    {(editable || deletable) && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        {editable && (
                          <button
                            type="button"
                            onClick={() => setEditingTx(tx)}
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-[11px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-3)]/70 px-3 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                        )}
                        {deletable && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(tx)}
                            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-[11px] border border-rose-500/25 bg-[var(--fh-coral-soft)] px-3 text-xs font-semibold text-[var(--fh-coral)] hover:opacity-90 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--fh-border)] text-[11px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)] bg-[var(--fh-surface-1)]/75">
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-4">Deskripsi</th>
                    <th className="py-3 px-4">Akun</th>
                    <th className="py-3 px-4">Kategori</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Nominal</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--fh-border)] text-sm">
                  {filtered.map((tx) => {
                    const { isPos, isTrf } = getAmountDisplayMeta(tx);
                    const editable = canEditTx(tx);
                    const deletable = canDeleteTx(tx);
                    return (
                      <tr
                        key={tx.id}
                        onClick={() => setSelectedTx(tx)}
                        className="hover:bg-[var(--fh-surface-3)]/45 transition-colors cursor-pointer"
                      >
                        <td className="py-3.5 px-4 text-xs text-[var(--fh-text-muted)] whitespace-nowrap font-mono tabular-nums-strict">
                          {formatDateID(tx.transactionDate)}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-[var(--fh-text)]">
                            {tx.description}
                          </p>
                          <p className="text-xs text-[var(--fh-text-muted)]">
                            {getTransactionTypeLabel(tx.type)} · {tx.createdByName}
                            {tx.referenceNumber ? ` · Ref: ${tx.referenceNumber}` : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[var(--fh-text-secondary)] whitespace-nowrap">
                          {accountNameMap.get(tx.accountId) ?? tx.accountId}
                          {tx.toAccountId &&
                            ` → ${accountNameMap.get(tx.toAccountId) ?? tx.toAccountId}`}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[var(--fh-text-muted)] whitespace-nowrap">
                          {formatTxCategoryLabel(tx) || '-'}
                        </td>
                        <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                          <Chip
                            size="sm"
                            tone={
                              tx.approvalStatus === 'APPROVED'
                                ? 'mint'
                                : tx.approvalStatus === 'PENDING'
                                ? 'amber'
                                : 'coral'
                            }
                          >
                            {getApprovalStatusLabel(tx.approvalStatus)}
                          </Chip>
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono tabular-nums-strict font-semibold whitespace-nowrap ${
                            isTrf
                              ? 'text-[var(--fh-text-secondary)]'
                              : isPos
                              ? 'text-[var(--fh-mint)]'
                              : 'text-[var(--fh-coral)]'
                          }`}
                        >
                          {isTrf ? '' : isPos ? '+' : '-'}
                          {formatIDR(tx.amount)}
                        </td>
                        <td
                          className="py-3.5 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1">
                            {editable && (
                              <button
                                type="button"
                                onClick={() => setEditingTx(tx)}
                                aria-label={`Edit ${tx.description}`}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {deletable && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(tx)}
                                aria-label={`Hapus ${tx.description}`}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {!editable && !deletable && (
                              <span className="text-[11px] text-[var(--fh-text-muted)] px-1">
                                Terkunci
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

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

      {/* Transaction Detail Modal */}
      <ModalShell
        open={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title="Detail Transaksi"
        subtitle={
          selectedTx
            ? `${getTransactionTypeLabel(selectedTx.type)} · ${formatDateID(
                selectedTx.transactionDate
              )}`
            : undefined
        }
        maxWidth="md"
      >
        {selectedTx && (
          <div className="space-y-4">
            <div className="rounded-[18px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/85 p-4 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                Nominal
              </p>
              <p
                className={`mt-1 font-display text-2xl font-bold font-mono tabular-nums-strict ${
                  selectedTx.type === 'TRANSFER'
                    ? 'text-[var(--fh-text)]'
                    : getAmountDisplayMeta(selectedTx).isPos
                    ? 'text-[var(--fh-mint)]'
                    : 'text-[var(--fh-coral)]'
                }`}
              >
                {selectedTx.type === 'TRANSFER'
                  ? ''
                  : getAmountDisplayMeta(selectedTx).isPos
                  ? '+'
                  : '-'}
                {formatIDR(selectedTx.amount)}
              </p>
              <p className="mt-1 text-xs font-semibold text-[var(--fh-text-secondary)] break-words">
                {selectedTx.description}
              </p>
            </div>

            <div className="divide-y divide-[var(--fh-border)] text-xs">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-[var(--fh-text-muted)]">Status</span>
                <Chip
                  size="sm"
                  tone={
                    selectedTx.approvalStatus === 'APPROVED'
                      ? 'mint'
                      : selectedTx.approvalStatus === 'PENDING'
                      ? 'amber'
                      : 'coral'
                  }
                >
                  {getApprovalStatusLabel(selectedTx.approvalStatus)}
                </Chip>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-[var(--fh-text-muted)]">
                  {selectedTx.toAccountId ? 'Alur Akun' : 'Akun'}
                </span>
                <span className="font-semibold text-[var(--fh-text)] text-right">
                  {accountNameMap.get(selectedTx.accountId) ?? selectedTx.accountId}
                  {selectedTx.toAccountId &&
                    ` → ${accountNameMap.get(selectedTx.toAccountId) ?? selectedTx.toAccountId}`}
                </span>
              </div>
              {selectedTx.type === 'ADJUSTMENT' &&
                selectedTx.beforeBalance !== undefined &&
                selectedTx.afterBalance !== undefined && (
                  <>
                    <div className="py-2.5 flex justify-between gap-4">
                      <span className="text-[var(--fh-text-muted)]">
                        Saldo Sebelum Rekonsiliasi
                      </span>
                      <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                        {formatIDR(selectedTx.beforeBalance)}
                      </span>
                    </div>
                    <div className="py-2.5 flex justify-between gap-4">
                      <span className="text-[var(--fh-text-muted)]">
                        Saldo Sesudah Rekonsiliasi
                      </span>
                      <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-mint)]">
                        {formatIDR(selectedTx.afterBalance)}
                      </span>
                    </div>
                  </>
                )}
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-[var(--fh-text-muted)]">Tanggal Transaksi</span>
                <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                  {formatDateID(selectedTx.transactionDate)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-[var(--fh-text-muted)]">Waktu Pencatatan</span>
                <span className="font-mono tabular-nums-strict font-medium text-[var(--fh-text-secondary)] text-right">
                  {formatTimestampID(selectedTx.createdAt)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-[var(--fh-text-muted)]">Kategori</span>
                <span className="font-semibold text-[var(--fh-text)]">
                  {formatTxCategoryLabel(selectedTx) || '-'}
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-[var(--fh-text-muted)]">Metode Pembayaran</span>
                <span className="font-semibold text-[var(--fh-text)]">
                  {selectedTx.paymentMethod || '-'}
                </span>
              </div>
              {selectedTx.referenceNumber && (
                <div className="py-2.5 flex justify-between gap-4">
                  <span className="text-[var(--fh-text-muted)]">Nomor Referensi</span>
                  <span className="font-mono font-semibold text-[var(--fh-text)]">
                    {selectedTx.referenceNumber}
                  </span>
                </div>
              )}
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-[var(--fh-text-muted)]">Dicatat Oleh</span>
                <span className="font-semibold text-[var(--fh-text)]">
                  {selectedTx.createdByName}
                </span>
              </div>
              {selectedTx.rejectionReason && (
                <div className="py-2.5 flex justify-between gap-4">
                  <span className="text-[var(--fh-text-muted)]">Alasan Ditolak</span>
                  <span className="font-semibold text-[var(--fh-coral)] text-right">
                    {selectedTx.rejectionReason}
                  </span>
                </div>
              )}
            </div>

            <div className="pt-2 flex flex-wrap justify-end gap-2">
              {canEditTx(selectedTx) && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const target = selectedTx;
                    setSelectedTx(null);
                    setEditingTx(target);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit Transaksi
                </Button>
              )}
              {canDeleteTx(selectedTx) && (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => setDeleteTarget(selectedTx)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus
                </Button>
              )}
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setSelectedTx(null)}
              >
                Tutup
              </Button>
            </div>
          </div>
        )}
      </ModalShell>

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
      <ModalShell
        open={clearAllOpen}
        onClose={() => {
          if (!clearingAll) setClearAllOpen(false);
        }}
        title="Hapus Riwayat Transaksi Keseluruhan"
        subtitle={`Ruang kerja: ${activeWorkspace?.name || 'Keuangan Aktif'}`}
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="rounded-[16px] border border-rose-500/25 bg-[var(--fh-coral-soft)] p-3.5 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-[var(--fh-coral)] shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed text-[var(--fh-text)] space-y-1">
              <p className="font-semibold text-[var(--fh-coral)]">
                Tindakan ini permanen dan tidak dapat dibatalkan.
              </p>
              <p className="text-[var(--fh-text-secondary)]">
                Seluruh catatan mutasi pemasukan, pengeluaran, refund, transfer, dan penyesuaian di
                ruang kerja ini akan dihapus dari buku transaksi.
              </p>
            </div>
          </div>

          {clearAllLoadingInfo ? (
            <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/75 p-4 flex items-center justify-center gap-2 text-xs text-[var(--fh-text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--fh-accent)]" />
              <span>Menghitung seluruh riwayat transaksi ruang kerja...</span>
            </div>
          ) : clearAllInfo ? (
            <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/80 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div>
                <p className="text-[11px] text-[var(--fh-text-muted)]">Total Mutasi</p>
                <p className="mt-0.5 font-mono text-base font-bold text-[var(--fh-text)]">
                  {clearAllInfo.totalCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--fh-text-muted)]">Disetujui</p>
                <p className="mt-0.5 font-mono text-base font-bold text-[var(--fh-mint)]">
                  {clearAllInfo.approvedCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--fh-text-muted)]">Menunggu</p>
                <p className="mt-0.5 font-mono text-base font-bold text-[var(--fh-amber)]">
                  {clearAllInfo.pendingCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--fh-text-muted)]">Ditolak</p>
                <p className="mt-0.5 font-mono text-base font-bold text-[var(--fh-coral)]">
                  {clearAllInfo.rejectedCount}
                </p>
              </div>
            </div>
          ) : null}

          {clearAllError && (
            <div className="rounded-[14px] border border-rose-500/25 bg-[var(--fh-coral-soft)] px-3.5 py-2.5 text-xs text-[var(--fh-coral)]">
              {clearAllError}
            </div>
          )}

          {clearAllInfo && clearAllInfo.totalCount > 0 && (
            <>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--fh-text)]">
                  Pengaturan Saldo Akun Setelah Dihapus
                </p>
                <div className="space-y-2">
                  <label
                    className={`flex items-start gap-3 rounded-[16px] border p-3.5 cursor-pointer transition-colors ${
                      revertBalancesOnClear
                        ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                        : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]/60 hover:bg-[var(--fh-surface-3)]/40'
                    }`}
                  >
                    <input
                      type="radio"
                      name="clearAllBalanceMode"
                      checked={revertBalancesOnClear}
                      onChange={() => setRevertBalancesOnClear(true)}
                      disabled={clearingAll}
                      className="mt-0.5 accent-[var(--fh-accent)]"
                    />
                    <div className="text-xs space-y-0.5">
                      <p className="font-semibold text-[var(--fh-text)]">
                        Kembalikan Saldo Akun (Disarankan)
                      </p>
                      <p className="text-[var(--fh-text-muted)]">
                        Membatalkan dampak semua transaksi disetujui sehingga saldo akun kembali ke
                        posisi awal sebelum transaksi dicatat.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-3 rounded-[16px] border p-3.5 cursor-pointer transition-colors ${
                      !revertBalancesOnClear
                        ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                        : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]/60 hover:bg-[var(--fh-surface-3)]/40'
                    }`}
                  >
                    <input
                      type="radio"
                      name="clearAllBalanceMode"
                      checked={!revertBalancesOnClear}
                      onChange={() => setRevertBalancesOnClear(false)}
                      disabled={clearingAll}
                      className="mt-0.5 accent-[var(--fh-accent)]"
                    />
                    <div className="text-xs space-y-0.5">
                      <p className="font-semibold text-[var(--fh-text)]">
                        Pertahankan Saldo Saat Ini
                      </p>
                      <p className="text-[var(--fh-text-muted)]">
                        Menghapus catatan riwayat transaksi saja tanpa mengubah angka saldo akun
                        yang tampil saat ini.
                      </p>
                    </div>
                  </label>
                </div>
              </div>

              {filtered.length > 0 && (
                <div className="flex items-center justify-between gap-3 rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/60 px-3.5 py-2.5">
                  <span className="text-xs text-[var(--fh-text-secondary)]">
                    Ingin simpan salinan laporan dulu?
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={clearingAll}
                    onClick={() => void handleExportCSV()}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Unduh CSV
                  </Button>
                </div>
              )}

              <label className="flex items-start gap-2.5 rounded-[14px] border border-[var(--fh-border)] px-3.5 py-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmClearAllChecked}
                  onChange={(e) => setConfirmClearAllChecked(e.target.checked)}
                  disabled={clearingAll}
                  className="mt-0.5 h-4 w-4 rounded accent-[var(--fh-coral)]"
                />
                <span className="text-xs font-medium text-[var(--fh-text)]">
                  Saya paham seluruh {clearAllInfo.totalCount} riwayat transaksi akan dihapus
                  permanen.
                </span>
              </label>
            </>
          )}

          <div className="pt-1 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={clearingAll}
              onClick={() => setClearAllOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={
                clearingAll ||
                clearAllLoadingInfo ||
                !clearAllInfo ||
                clearAllInfo.totalCount === 0 ||
                !confirmClearAllChecked
              }
              onClick={() => void handleConfirmClearAll()}
            >
              {clearingAll ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Menghapus...
                </>
              ) : (
                <>
                  <Trash2 className="h-4 w-4" />
                  Ya, Hapus Semua Riwayat
                </>
              )}
            </Button>
          </div>
        </div>
      </ModalShell>
    </div>
  );
}
