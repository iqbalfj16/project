import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  Building,
  CreditCard,
  History,
  Landmark,
  MoreVertical,
  Pencil,
  Plus,
  Scale,
  Smartphone,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { getAccountLinkedTransactions } from '../../services/workspaceService';
import type { AccountType, FinancialAccount, Transaction } from '../../types/finance';
import {
  computeTotalLiquidBalance,
  mergeAndDeduplicateTransactions,
} from '../../utils/financialCalculations';
import {
  formatCompactIDR,
  formatDateID,
  formatIDR,
  formatTimestampID,
  getAccountTypeLabel,
  getTodayISO,
  getTransactionTypeLabel,
  parseRupiahInput,
  roundIDR,
} from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import {
  Button,
  Card,
  ConfirmDialog,
  CurrencyInput,
  EmptyState,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
  PageHeader,
  ProgressBar,
  SegmentedControl,
  StatTile,
  StatusLabel,
  SurfaceCard,
} from '../ui/DesignSystem';

function WalletAccountsEmptySvg() {
  return (
    <svg
      width="88"
      height="72"
      viewBox="0 0 88 72"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect
        x="10"
        y="20"
        width="68"
        height="42"
        rx="12"
        className="fill-[var(--fh-teal-soft)] stroke-[var(--fh-teal)]"
        strokeWidth="2"
      />
      <path
        d="M18 20V16C18 12.6863 20.6863 10 24 10H60C63.3137 10 66 12.6863 66 16V20"
        className="stroke-[var(--fh-text-muted)]"
        strokeWidth="2"
        strokeLinecap="round"
        strokeOpacity="0.45"
      />
      <rect
        x="52"
        y="34"
        width="26"
        height="14"
        rx="7"
        className="fill-[var(--fh-surface)] stroke-[var(--fh-teal)]"
        strokeWidth="2"
      />
      <circle cx="60" cy="41" r="3" className="fill-[var(--fh-teal)]" />
      <rect
        x="22"
        y="32"
        width="20"
        height="5"
        rx="2.5"
        className="fill-[var(--fh-teal)]"
        fillOpacity="0.35"
      />
      <rect
        x="22"
        y="42"
        width="13"
        height="4"
        rx="2"
        className="fill-[var(--fh-teal)]"
        fillOpacity="0.2"
      />
    </svg>
  );
}

interface AccountsViewProps {
  onQuickAddForAccount?: (accountId: string) => void;
}

type AccountTypeFilter = 'ALL' | AccountType;

const ACCOUNT_FILTER_OPTIONS: { value: AccountTypeFilter; label: string }[] = [
  { value: 'ALL', label: 'Semua' },
  { value: 'BANK', label: 'Bank' },
  { value: 'CASH', label: 'Tunai' },
  { value: 'EWALLET', label: 'E-Wallet' },
  { value: 'INVESTMENT', label: 'Investasi' },
  { value: 'OTHER', label: 'Lainnya' },
];

export function AccountsView({ onQuickAddForAccount }: AccountsViewProps) {
  const {
    activeWorkspaceId,
    accounts,
    transactions,
    txMutationVersion,
    canManageFinance,
    addAccount,
    editAccount,
    reconcileAccount,
    inspectAccountDeletion,
    removeAccount,
    addTransaction,
  } = useWorkspace();
  const { showToast } = useToast();

  const [typeFilter, setTypeFilter] = useState<AccountTypeFilter>('ALL');
  const [showArchived, setShowArchived] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('BANK');
  const [institution, setInstitution] = useState('');
  const [initialBalance, setInitialBalance] = useState('0');
  const [submitting, setSubmitting] = useState(false);

  // Edit modal
  const [editingAcc, setEditingAcc] = useState<FinancialAccount | null>(null);
  const [editName, setEditName] = useState('');
  const [editType, setEditType] = useState<AccountType>('BANK');
  const [editInstitution, setEditInstitution] = useState('');
  const [editBalance, setEditBalance] = useState('0');

  // Reconcile modal
  const [reconcileAcc, setReconcileAcc] = useState<FinancialAccount | null>(null);
  const [actualBalance, setActualBalance] = useState('');
  const [reconcileNote, setReconcileNote] = useState('');
  const reconcileLockRef = useRef(false);

  // Archive confirm modal
  const [archiveTarget, setArchiveTarget] = useState<FinancialAccount | null>(null);

  // Permanent delete modal
  const [deleteTarget, setDeleteTarget] = useState<FinancialAccount | null>(null);
  const [inspectingDelete, setInspectingDelete] = useState(false);
  const [deleteInfo, setDeleteInfo] = useState<{
    linkedCount: number;
    approvedCount: number;
    transferPartnerCount: number;
  } | null>(null);
  const [deleteLinkedConfirmed, setDeleteLinkedConfirmed] = useState(false);
  const [deleteInspectError, setDeleteInspectError] = useState<string | null>(null);

  // Mutation history drawer/modal (complete Firestore history, not limited to 120)
  const [historyAcc, setHistoryAcc] = useState<FinancialAccount | null>(null);
  const [fetchedHistoryTxs, setFetchedHistoryTxs] = useState<Transaction[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Dedicated Transfer modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [trfFromId, setTrfFromId] = useState('');
  const [trfToId, setTrfToId] = useState('');
  const [trfAmount, setTrfAmount] = useState('');
  const [trfDate, setTrfDate] = useState(getTodayISO());
  const [trfDesc, setTrfDesc] = useState('');
  const [openAccountMenuId, setOpenAccountMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (!openAccountMenuId) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-account-menu]')) {
        setOpenAccountMenuId(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenAccountMenuId(null);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [openAccountMenuId]);

  useEffect(() => {
    if (!historyAcc || !activeWorkspaceId) {
      setFetchedHistoryTxs([]);
      setLoadingHistory(false);
      setHistoryError(null);
      return;
    }

    let cancelled = false;
    setLoadingHistory(true);
    setHistoryError(null);

    getAccountLinkedTransactions(activeWorkspaceId, historyAcc.id)
      .then((rows) => {
        if (!cancelled) {
          setFetchedHistoryTxs(rows);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setHistoryError(err instanceof Error ? err.message : 'Gagal memuat seluruh mutasi akun.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingHistory(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [historyAcc, activeWorkspaceId, txMutationVersion]);

  const activeAccounts = useMemo(
    () =>
      accounts
        .filter((a) => a.status === 'ACTIVE')
        .sort((a, b) => Number(b.currentBalance || 0) - Number(a.currentBalance || 0)),
    [accounts]
  );

  const archivedAccounts = useMemo(
    () => accounts.filter((a) => a.status === 'ARCHIVED'),
    [accounts]
  );

  const displayedAccounts = useMemo(() => {
    const base = showArchived ? accounts : activeAccounts;
    if (typeFilter === 'ALL') return base;
    return base.filter((a) => a.accountType === typeFilter);
  }, [accounts, activeAccounts, showArchived, typeFilter]);

  const totalAssets = useMemo(() => computeTotalLiquidBalance(accounts), [accounts]);

  const topAccount = activeAccounts[0];

  const historyMutations = useMemo(() => {
    if (!historyAcc) return [];
    const liveMatches = transactions.filter(
      (tx) => tx.accountId === historyAcc.id || tx.toAccountId === historyAcc.id
    );
    return mergeAndDeduplicateTransactions(liveMatches, fetchedHistoryTxs);
  }, [historyAcc, transactions, fetchedHistoryTxs]);

  const getIcon = (type: AccountType) => {
    switch (type) {
      case 'BANK':
        return Building;
      case 'CASH':
        return Wallet;
      case 'EWALLET':
        return Smartphone;
      case 'INVESTMENT':
        return TrendingUp;
      default:
        return CreditCard;
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await addAccount({
        name,
        accountType,
        institution: institution.trim() || undefined,
        initialBalance: parseRupiahInput(initialBalance, true),
      });
      showToast(`Akun "${name}" berhasil ditambahkan.`, 'success');
      setName('');
      setInstitution('');
      setInitialBalance('0');
      setShowCreateForm(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat akun.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (acc: FinancialAccount) => {
    setEditingAcc(acc);
    setEditName(acc.name);
    setEditType(acc.accountType);
    setEditInstitution(acc.institution ?? '');
    setEditBalance(String(roundIDR(acc.currentBalance)));
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingAcc || submitting) return;
    if (editBalance.trim() === '-') {
      showToast('Masukkan nominal saldo akun yang valid.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await editAccount(editingAcc, {
        name: editName,
        accountType: editType,
        institution: editInstitution.trim(),
        currentBalance: parseRupiahInput(editBalance, true),
      });
      showToast(`Akun "${editName}" berhasil diperbarui.`, 'success');
      setEditingAcc(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui akun.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmArchiveToggle = async () => {
    if (!archiveTarget || submitting) return;
    const nextStatus = archiveTarget.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
    setSubmitting(true);
    try {
      await editAccount(archiveTarget, { status: nextStatus });
      showToast(
        nextStatus === 'ARCHIVED'
          ? `Akun "${archiveTarget.name}" telah diarsipkan.`
          : `Akun "${archiveTarget.name}" diaktifkan kembali.`,
        'success'
      );
      setArchiveTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status akun.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openDeleteModal = async (acc: FinancialAccount) => {
    setDeleteTarget(acc);
    setDeleteInfo(null);
    setDeleteLinkedConfirmed(false);
    setDeleteInspectError(null);
    setInspectingDelete(true);
    try {
      const info = await inspectAccountDeletion(acc);
      setDeleteInfo(info);
    } catch (err) {
      setDeleteInspectError(
        err instanceof Error ? err.message : 'Gagal memeriksa keterkaitan transaksi akun.'
      );
    } finally {
      setInspectingDelete(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!deleteTarget || submitting || inspectingDelete) return;
    const hasLinked = Boolean(deleteInfo && deleteInfo.linkedCount > 0);
    if (hasLinked && !deleteLinkedConfirmed) {
      showToast('Centang konfirmasi penghapusan transaksi terkait terlebih dahulu.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await removeAccount(deleteTarget, {
        deleteLinkedTransactions: deleteLinkedConfirmed,
      });
      showToast(
        res.deletedTransactionsCount > 0
          ? `Akun "${deleteTarget.name}" dan ${res.deletedTransactionsCount} transaksi terkait berhasil dihapus permanen.`
          : `Akun "${deleteTarget.name}" berhasil dihapus permanen.`,
        'success'
      );
      if (historyAcc?.id === deleteTarget.id) setHistoryAcc(null);
      if (editingAcc?.id === deleteTarget.id) setEditingAcc(null);
      setDeleteTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus akun.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openReconcileModal = (acc: FinancialAccount) => {
    setReconcileAcc(acc);
    setActualBalance(String(acc.currentBalance));
    setReconcileNote('');
    reconcileLockRef.current = false;
  };

  const handleReconcileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reconcileAcc || submitting || reconcileLockRef.current) return;
    const trimmedActual = actualBalance.trim();
    if (!trimmedActual || trimmedActual === '-') {
      showToast('Masukkan nominal saldo aktual yang valid.', 'error');
      return;
    }
    const numericActual = parseRupiahInput(actualBalance, true);
    if (!Number.isFinite(numericActual)) {
      showToast('Masukkan nominal saldo aktual yang valid.', 'error');
      return;
    }
    const cleanReason = reconcileNote.trim();
    if (cleanReason.length < 3) {
      showToast('Alasan penyesuaian saldo wajib diisi (minimal 3 karakter).', 'error');
      return;
    }

    reconcileLockRef.current = true;
    setSubmitting(true);
    try {
      const res = await reconcileAccount(reconcileAcc, numericActual, cleanReason);
      showToast(
        res.adjusted
          ? `Rekonsiliasi selesai (${formatIDR(res.beforeBalance)} → ${formatIDR(
              res.afterBalance
            )}). Selisih ${res.difference > 0 ? '+' : ''}${formatIDR(res.difference)} dicatat.`
          : 'Saldo tercatat sudah cocok dengan saldo aktual.',
        'success'
      );
      setReconcileAcc(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal merekonsiliasi saldo.', 'error');
    } finally {
      reconcileLockRef.current = false;
      setSubmitting(false);
    }
  };

  const openTransferModal = () => {
    setTrfFromId(activeAccounts[0]?.id ?? '');
    setTrfToId(activeAccounts[1]?.id ?? '');
    setTrfAmount('');
    setTrfDate(getTodayISO());
    setTrfDesc('');
    setTransferOpen(true);
  };

  const handleTransferSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const numericAmt = parseRupiahInput(trfAmount);
    if (!trfFromId || !trfToId || trfFromId === trfToId) {
      showToast('Pilih akun asal dan tujuan transfer yang berbeda.', 'error');
      return;
    }
    if (!Number.isFinite(numericAmt) || numericAmt <= 0) {
      showToast('Nominal transfer harus lebih dari Rp 0.', 'error');
      return;
    }
    const fromName = activeAccounts.find((a) => a.id === trfFromId)?.name ?? 'Asal';
    const toName = activeAccounts.find((a) => a.id === trfToId)?.name ?? 'Tujuan';

    setSubmitting(true);
    try {
      await addTransaction({
        type: 'TRANSFER',
        accountId: trfFromId,
        toAccountId: trfToId,
        description: trfDesc.trim() || `Transfer saldo ${fromName} ke ${toName}`,
        amount: numericAmt,
        transactionDate: trfDate,
        paymentMethod: 'Transfer Internal',
      });
      showToast(
        `Transfer ${formatIDR(numericAmt)} berhasil dicatat (tidak dihitung sebagai pemasukan/pengeluaran).`,
        'success'
      );
      setTransferOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal melakukan transfer.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Akun Keuangan"
        subtitle="Kelola rekening bank, kas tunai, dompet digital, rekonsiliasi saldo, dan transfer internal"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {archivedAccounts.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setShowArchived((v) => !v)}
              >
                {showArchived
                  ? 'Sembunyikan Arsip'
                  : `Tampilkan Arsip (${archivedAccounts.length})`}
              </Button>
            )}
            {activeAccounts.length >= 2 && (
              <Button type="button" variant="secondary" size="md" onClick={openTransferModal}>
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                Transfer Antar Akun
              </Button>
            )}
            {canManageFinance && (
              <Button
                type="button"
                variant="teal"
                size="md"
                onClick={() => setShowCreateForm((v) => !v)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {showCreateForm ? 'Tutup Formulir' : 'Tambah Akun Baru'}
              </Button>
            )}
          </div>
        }
      />

      {/* Account Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile
          label="Total Saldo Aktif"
          value={formatIDR(totalAssets)}
          tone="positive"
          caption={`${activeAccounts.length} akun aktif`}
          icon={<Wallet className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatTile
          label="Akun Terbesar"
          value={topAccount ? formatIDR(topAccount.currentBalance) : 'Rp 0'}
          tone="teal"
          caption={topAccount ? topAccount.name : 'Belum ada akun'}
          icon={<Landmark className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatTile
          label="Rekening & E-Wallet"
          value={String(
            activeAccounts.filter((a) => a.accountType === 'BANK' || a.accountType === 'EWALLET')
              .length
          )}
          caption="Akun transaksi digital"
          icon={<Smartphone className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatTile
          label="Akun Diarsipkan"
          value={String(archivedAccounts.length)}
          caption="Riwayat tetap tersimpan"
          icon={<Archive className="h-4 w-4" strokeWidth={1.75} />}
        />
      </div>

      {/* Filter Segmented Control */}
      <div className="flex items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Filter jenis akun"
          options={ACCOUNT_FILTER_OPTIONS}
          value={typeFilter}
          onChange={setTypeFilter}
        />
      </div>

      {/* Create Form */}
      {showCreateForm && (
        <SurfaceCard padding="lg">
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
              Buat Akun Keuangan Baru
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="acc-create-name"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
                >
                  Nama Akun
                </label>
                <input
                  id="acc-create-name"
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: BCA Operasional / Kas Kantor"
                  className={FH_INPUT_CLASS}
                />
              </div>
              <div>
                <label
                  htmlFor="acc-create-type"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
                >
                  Jenis Akun
                </label>
                <select
                  id="acc-create-type"
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value as AccountType)}
                  className={FH_SELECT_CLASS}
                >
                  <option value="BANK">Rekening Bank</option>
                  <option value="CASH">Kas Tunai</option>
                  <option value="EWALLET">Dompet Digital (E-Wallet)</option>
                  <option value="INVESTMENT">Investasi</option>
                  <option value="OTHER">Akun Lainnya</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="acc-create-inst"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
                >
                  Institusi / Penyedia (Opsional)
                </label>
                <input
                  id="acc-create-inst"
                  type="text"
                  maxLength={80}
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="Contoh: Bank BCA / Mandiri / GoPay"
                  className={FH_INPUT_CLASS}
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="acc-create-balance"
                    className="block text-xs font-medium text-[var(--fh-text-secondary)]"
                  >
                    Saldo Awal (IDR)
                  </label>
                  <span className="text-xs font-mono tabular-nums-strict text-[var(--fh-mint)]">
                    {formatCompactIDR(parseRupiahInput(initialBalance, true))}
                  </span>
                </div>
                <CurrencyInput
                  id="acc-create-balance"
                  allowNegative
                  emptyWhenZero={false}
                  required
                  value={initialBalance}
                  onValueChange={setInitialBalance}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setShowCreateForm(false)}
              >
                Batal
              </Button>
              <Button type="submit" variant="teal" size="md" disabled={submitting}>
                {submitting ? 'Menyimpan...' : 'Simpan Akun'}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      )}

      {/* Account Cards */}
      {displayedAccounts.length === 0 ? (
        <SurfaceCard>
          <EmptyState
            illustration={<WalletAccountsEmptySvg />}
            title="Belum ada akun yang sesuai"
            description="Buat rekening bank, kas tunai, atau dompet digital untuk mulai melacak saldo dan mutasi."
            action={
              canManageFinance && !showCreateForm ? (
                <Button
                  type="button"
                  variant="teal"
                  size="md"
                  onClick={() => {
                    setTypeFilter('ALL');
                    setShowCreateForm(true);
                  }}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Tambah Akun Pertama
                </Button>
              ) : undefined
            }
          />
        </SurfaceCard>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {displayedAccounts.map((acc) => {
            const Icon = getIcon(acc.accountType);
            const isArchived = acc.status === 'ARCHIVED';
            const sharePct =
              !isArchived && totalAssets > 0
                ? Math.max(
                    0,
                    Math.min(100, Math.round((Number(acc.currentBalance || 0) / totalAssets) * 100))
                  )
                : 0;

            return (
              <Card
                key={acc.id}
                variant={isArchived ? 'subtle' : 'default'}
                interactive={!isArchived}
                className={`flex flex-col justify-between ${isArchived ? 'opacity-75' : ''}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-[var(--fh-text-secondary)] truncate">
                        {getAccountTypeLabel(acc.accountType)}
                        {acc.institution ? ` · ${acc.institution}` : ''}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 min-w-0">
                        <h3 className="font-display text-base font-bold text-[var(--fh-text)] break-words">
                          {acc.name}
                        </h3>
                        <StatusLabel
                          tone={isArchived ? 'neutral' : 'mint'}
                          label={isArchived ? 'Diarsipkan' : 'Aktif'}
                        />
                      </div>
                    </div>
                    <div
                      className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 ${
                        isArchived
                          ? 'bg-[var(--fh-surface-3)] text-[var(--fh-text-muted)]'
                          : 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)]'
                      }`}
                    >
                      <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                    </div>
                  </div>

                  <div className="mt-4 pt-4 border-t border-[var(--fh-border)]">
                    <div className="flex items-center justify-between text-xs text-[var(--fh-text-secondary)]">
                      <span>Saldo Saat Ini</span>
                      {!isArchived && totalAssets > 0 && (
                        <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                          {sharePct}% aset
                        </span>
                      )}
                    </div>
                    <p className="mt-1 font-display text-xl font-bold font-mono tabular-nums-strict text-[var(--fh-text)] break-words">
                      {formatIDR(acc.currentBalance)}
                    </p>
                    {!isArchived && totalAssets > 0 && (
                      <div className="mt-2.5">
                        <ProgressBar
                          progress={sharePct}
                          tone="teal"
                          size="sm"
                          label={`Porsi saldo ${acc.name}`}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-[var(--fh-border)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    {!isArchived && onQuickAddForAccount && (
                      <button
                        type="button"
                        onClick={() => onQuickAddForAccount(acc.id)}
                        className="fh-press flex-1 sm:flex-initial min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-[12px] bg-[var(--fh-teal)] text-white dark:text-[#0A1020] px-3.5 text-xs font-semibold hover:opacity-95 whitespace-nowrap cursor-pointer"
                      >
                        <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Catat
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setHistoryAcc(acc)}
                      className="fh-press flex-1 sm:flex-initial min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3.5 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] whitespace-nowrap cursor-pointer"
                    >
                      <History className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Mutasi
                    </button>
                    {canManageFinance && !isArchived && (
                      <button
                        type="button"
                        onClick={() => openReconcileModal(acc)}
                        className="hidden sm:inline-flex fh-press min-h-[48px] items-center gap-1.5 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3.5 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] whitespace-nowrap cursor-pointer"
                      >
                        <Scale className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Rekonsiliasi
                      </button>
                    )}
                  </div>

                  {canManageFinance && (
                    <>
                      {/* Desktop inline icons */}
                      <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                        {!isArchived && (
                          <button
                            type="button"
                            onClick={() => openEditModal(acc)}
                            aria-label={`Edit akun ${acc.name}`}
                            title="Edit informasi akun"
                            className="fh-press min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-[12px] border border-[var(--fh-border-strong)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setArchiveTarget(acc)}
                          aria-label={
                            isArchived ? `Aktifkan akun ${acc.name}` : `Arsipkan akun ${acc.name}`
                          }
                          title={isArchived ? 'Aktifkan kembali akun' : 'Arsipkan akun'}
                          className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-[12px] border border-[var(--fh-border-strong)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                        >
                          {isArchived ? (
                            <ArchiveRestore
                              className="h-4 w-4 text-[var(--fh-mint)]"
                              aria-hidden="true"
                            />
                          ) : (
                            <Archive className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openDeleteModal(acc)}
                          aria-label={`Hapus permanen akun ${acc.name}`}
                          title="Hapus permanen akun"
                          className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-[12px] border border-rose-500/25 bg-[var(--fh-coral-soft)]/50 text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      {/* Mobile compact overflow menu */}
                      <div data-account-menu className="relative sm:hidden shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenAccountMenuId((prev) => (prev === acc.id ? null : acc.id))
                          }
                          aria-expanded={openAccountMenuId === acc.id}
                          aria-haspopup="menu"
                          aria-label={`Menu aksi akun ${acc.name}`}
                          className="fh-press min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                        >
                          <MoreVertical className="h-5 w-5" aria-hidden="true" />
                        </button>
                        {openAccountMenuId === acc.id && (
                          <div
                            role="menu"
                            aria-label={`Aksi akun ${acc.name}`}
                            className="absolute right-0 bottom-[calc(100%+6px)] z-30 w-52 rounded-[16px] fh-surface-card fh-surface-modal p-1.5 space-y-0.5"
                          >
                            {!isArchived && (
                              <>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenAccountMenuId(null);
                                    openReconcileModal(acc);
                                  }}
                                  className="w-full min-h-[48px] px-3 rounded-[12px] flex items-center gap-2.5 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                                >
                                  <Scale
                                    className="h-4 w-4 shrink-0 text-[var(--fh-teal)]"
                                    aria-hidden="true"
                                  />
                                  <span>Rekonsiliasi Saldo</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenAccountMenuId(null);
                                    openEditModal(acc);
                                  }}
                                  className="w-full min-h-[48px] px-3 rounded-[12px] flex items-center gap-2.5 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                                >
                                  <Pencil
                                    className="h-4 w-4 shrink-0 text-[var(--fh-accent)]"
                                    aria-hidden="true"
                                  />
                                  <span>Edit Akun</span>
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenAccountMenuId(null);
                                setArchiveTarget(acc);
                              }}
                              className="w-full min-h-[48px] px-3 rounded-[12px] flex items-center gap-2.5 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                            >
                              {isArchived ? (
                                <>
                                  <ArchiveRestore
                                    className="h-4 w-4 shrink-0 text-[var(--fh-mint)]"
                                    aria-hidden="true"
                                  />
                                  <span>Aktifkan Kembali</span>
                                </>
                              ) : (
                                <>
                                  <Archive
                                    className="h-4 w-4 shrink-0 text-[var(--fh-amber)]"
                                    aria-hidden="true"
                                  />
                                  <span>Arsipkan</span>
                                </>
                              )}
                            </button>
                            <div className="my-1 border-t border-[var(--fh-border)]" />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenAccountMenuId(null);
                                openDeleteModal(acc);
                              }}
                              className="w-full min-h-[48px] px-3 rounded-[12px] flex items-center gap-2.5 text-xs font-semibold text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>Hapus Permanen</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Edit Account Modal */}
      <ModalShell
        open={Boolean(editingAcc)}
        onClose={() => setEditingAcc(null)}
        title="Edit Informasi Akun"
        maxWidth="md"
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="acc-edit-name"
              className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
            >
              Nama Akun
            </label>
            <input
              id="acc-edit-name"
              type="text"
              required
              maxLength={80}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className={FH_INPUT_CLASS}
            />
          </div>
          <div>
            <label
              htmlFor="acc-edit-type"
              className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
            >
              Jenis Akun
            </label>
            <select
              id="acc-edit-type"
              value={editType}
              onChange={(e) => setEditType(e.target.value as AccountType)}
              className={FH_SELECT_CLASS}
            >
              <option value="BANK">Rekening Bank</option>
              <option value="CASH">Kas Tunai</option>
              <option value="EWALLET">Dompet Digital</option>
              <option value="INVESTMENT">Investasi</option>
              <option value="OTHER">Akun Lainnya</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="acc-edit-inst"
              className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
            >
              Institusi
            </label>
            <input
              id="acc-edit-inst"
              type="text"
              maxLength={80}
              value={editInstitution}
              onChange={(e) => setEditInstitution(e.target.value)}
              className={FH_INPUT_CLASS}
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="acc-edit-balance"
                className="block text-xs font-medium text-[var(--fh-text-secondary)]"
              >
                Saldo Akun Saat Ini (IDR)
              </label>
              <span className="text-xs font-mono tabular-nums-strict text-[var(--fh-mint)]">
                {formatCompactIDR(parseRupiahInput(editBalance, true))}
              </span>
            </div>
            <CurrencyInput
              id="acc-edit-balance"
              allowNegative
              emptyWhenZero={false}
              required
              value={editBalance}
              onValueChange={setEditBalance}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
            {editingAcc && canManageFinance ? (
              <Button
                type="button"
                variant="danger"
                size="md"
                onClick={() => {
                  const target = editingAcc;
                  setEditingAcc(null);
                  void openDeleteModal(target);
                }}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Hapus Akun
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setEditingAcc(null)}
              >
                Batal
              </Button>
              <Button type="submit" size="md" disabled={submitting}>
                {submitting ? 'Menyimpan...' : 'Simpan'}
              </Button>
            </div>
          </div>
        </form>
      </ModalShell>

      {/* Reconcile Account Modal */}
      <ModalShell
        open={Boolean(reconcileAcc)}
        onClose={() => setReconcileAcc(null)}
        title={reconcileAcc ? `Rekonsiliasi Saldo · ${reconcileAcc.name}` : 'Rekonsiliasi Saldo'}
        subtitle="Sesuaikan saldo sistem dengan saldo riil rekening atau uang tunai"
        maxWidth="md"
      >
        {reconcileAcc && (
          <form onSubmit={handleReconcileSubmit} className="space-y-4">
            <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/80 p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between gap-3">
                <span className="text-[var(--fh-text-secondary)]">Saldo Tercatat:</span>
                <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                  {formatIDR(reconcileAcc.currentBalance)}
                </span>
              </div>
              {actualBalance.trim() !== '' && actualBalance.trim() !== '-' && (
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--fh-text-secondary)]">Selisih Penyesuaian:</span>
                  <span
                    className={`font-mono tabular-nums-strict font-semibold ${
                      parseRupiahInput(actualBalance, true) - reconcileAcc.currentBalance >= 0
                        ? 'text-[var(--fh-mint)]'
                        : 'text-[var(--fh-coral)]'
                    }`}
                  >
                    {parseRupiahInput(actualBalance, true) - reconcileAcc.currentBalance >= 0
                      ? '+'
                      : ''}
                    {formatIDR(parseRupiahInput(actualBalance, true) - reconcileAcc.currentBalance)}
                  </span>
                </div>
              )}
            </div>
            <div>
              <label
                htmlFor="acc-reconcile-actual"
                className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
              >
                Saldo Aktual (Mutasi Bank / Fisik Kas)
              </label>
              <CurrencyInput
                id="acc-reconcile-actual"
                allowNegative
                emptyWhenZero={false}
                required
                value={actualBalance}
                onValueChange={setActualBalance}
              />
            </div>
            <div>
              <label
                htmlFor="acc-reconcile-note"
                className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
              >
                Alasan Penyesuaian Saldo (Wajib)
              </label>
              <input
                id="acc-reconcile-note"
                type="text"
                required
                minLength={3}
                maxLength={140}
                value={reconcileNote}
                onChange={(e) => setReconcileNote(e.target.value)}
                placeholder="Contoh: Biaya admin bank, bunga, atau selisih kas tunai"
                className={FH_INPUT_CLASS}
              />
              <p className="mt-1.5 text-xs text-[var(--fh-text-muted)]">
                Dicatat sebagai transaksi penyesuaian berstatus audit (tidak mengubah histori
                transaksi lama).
              </p>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setReconcileAcc(null)}
              >
                Batal
              </Button>
              <Button type="submit" size="md" disabled={submitting}>
                {submitting ? 'Memproses...' : 'Simpan Rekonsiliasi'}
              </Button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Dedicated Transfer Modal */}
      <ModalShell
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Transfer Antar Akun"
        subtitle="Pemindahan dana internal tidak memengaruhi total pemasukan atau pengeluaran"
        maxWidth="md"
      >
        <form onSubmit={handleTransferSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="acc-trf-from"
              className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
            >
              Dari Akun
            </label>
            <select
              id="acc-trf-from"
              value={trfFromId}
              onChange={(e) => setTrfFromId(e.target.value)}
              className={FH_SELECT_CLASS}
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatIDR(a.currentBalance)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="acc-trf-to"
              className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
            >
              Ke Akun Tujuan
            </label>
            <select
              id="acc-trf-to"
              required
              value={trfToId}
              onChange={(e) => setTrfToId(e.target.value)}
              className={FH_SELECT_CLASS}
            >
              <option value="">Pilih akun tujuan</option>
              {activeAccounts
                .filter((a) => a.id !== trfFromId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatIDR(a.currentBalance)})
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="acc-trf-amount"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)]"
                >
                  Nominal (IDR)
                </label>
                {parseRupiahInput(trfAmount) > 0 && (
                  <span className="text-xs font-mono tabular-nums-strict text-[var(--fh-mint)]">
                    {formatCompactIDR(parseRupiahInput(trfAmount))}
                  </span>
                )}
              </div>
              <CurrencyInput
                id="acc-trf-amount"
                required
                value={trfAmount}
                onValueChange={setTrfAmount}
              />
            </div>
            <div>
              <label
                htmlFor="acc-trf-date"
                className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
              >
                Tanggal
              </label>
              <input
                id="acc-trf-date"
                type="date"
                required
                value={trfDate}
                onChange={(e) => setTrfDate(e.target.value)}
                className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict`}
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="acc-trf-desc"
              className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
            >
              Keterangan (Opsional)
            </label>
            <input
              id="acc-trf-desc"
              type="text"
              maxLength={240}
              value={trfDesc}
              onChange={(e) => setTrfDesc(e.target.value)}
              placeholder="Contoh: Top up kas operasional atau saldo e-wallet"
              className={FH_INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setTransferOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" variant="teal" size="md" disabled={submitting}>
              {submitting ? 'Memproses...' : 'Kirim Transfer'}
            </Button>
          </div>
        </form>
      </ModalShell>

      {/* Archive / Restore Confirmation Modal */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={archiveTarget?.status === 'ACTIVE' ? 'Arsipkan Akun?' : 'Aktifkan Kembali Akun?'}
        description={
          archiveTarget
            ? archiveTarget.status === 'ACTIVE'
              ? `Akun "${archiveTarget.name}" tidak akan tampil di opsi transaksi baru maupun total saldo aktif, namun riwayat transaksinya tetap tersimpan.`
              : `Akun "${archiveTarget.name}" akan kembali aktif dan dihitung dalam saldo ruang kerja.`
            : ''
        }
        confirmLabel="Konfirmasi"
        cancelLabel="Batal"
        variant="primary"
        loading={submitting}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchiveToggle}
      />

      {/* Permanent Delete Account Modal */}
      <ModalShell
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!submitting) setDeleteTarget(null);
        }}
        title="Hapus Akun Keuangan Permanen"
        subtitle="Tindakan ini menghapus data akun secara permanen dari ruang kerja."
        maxWidth="md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/80 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--fh-text-muted)]">Nama Akun</span>
                <span className="font-bold text-[var(--fh-text)] truncate">
                  {deleteTarget.name}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--fh-text-muted)]">Jenis</span>
                <span className="font-medium text-[var(--fh-text-secondary)]">
                  {getAccountTypeLabel(deleteTarget.accountType)}
                  {deleteTarget.institution ? ` · ${deleteTarget.institution}` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--fh-text-muted)]">Saldo Saat Ini</span>
                <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                  {formatIDR(deleteTarget.currentBalance)}
                </span>
              </div>
            </div>

            {inspectingDelete ? (
              <div className="rounded-[16px] border border-[var(--fh-border)] p-4 text-xs text-[var(--fh-text-muted)] text-center">
                Memeriksa riwayat transaksi yang terhubung dengan akun ini...
              </div>
            ) : deleteInspectError ? (
              <div className="rounded-[16px] border border-rose-500/25 bg-[var(--fh-coral-soft)] p-3.5 text-xs text-[var(--fh-coral)]">
                {deleteInspectError}
              </div>
            ) : deleteInfo && deleteInfo.linkedCount === 0 ? (
              <div className="rounded-[16px] border border-emerald-500/25 bg-[var(--fh-mint-soft)] p-3.5 text-xs text-[var(--fh-mint)]">
                Akun ini belum memiliki riwayat transaksi di ruang kerja, sehingga dapat langsung
                dihapus secara permanen.
              </div>
            ) : deleteInfo && deleteInfo.linkedCount > 0 ? (
              <div className="space-y-3">
                <div className="rounded-[16px] border border-amber-500/25 bg-[var(--fh-amber-soft)] p-3.5 text-xs text-[var(--fh-amber)] space-y-2">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        Akun ini masih terhubung dengan {deleteInfo.linkedCount} transaksi.
                      </p>
                      <p className="leading-relaxed opacity-90">
                        Jika Anda hanya ingin menyembunyikan akun tanpa menghilangkan histori
                        pembukuan, pilih <span className="font-semibold">Arsipkan Saja</span>.
                      </p>
                      {deleteInfo.transferPartnerCount > 0 && (
                        <p className="leading-relaxed opacity-90">
                          Terdapat transfer internal dengan {deleteInfo.transferPartnerCount} akun
                          pasangan. Menghapus akun beserta transaksinya akan otomatis menyesuaikan
                          kembali saldo akun pasangan tersebut.
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 rounded-[16px] border border-rose-500/25 bg-[var(--fh-coral-soft)]/70 p-3 text-xs text-[var(--fh-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteLinkedConfirmed}
                    onChange={(e) => setDeleteLinkedConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[var(--fh-border-strong)] accent-[var(--fh-coral)]"
                  />
                  <span>
                    Saya mengerti dan setuju menghapus permanen akun{' '}
                    <span className="font-semibold">&ldquo;{deleteTarget.name}&rdquo;</span> beserta
                    seluruh{' '}
                    <span className="font-semibold">
                      {deleteInfo.linkedCount} transaksi terkait
                    </span>
                    .
                  </span>
                </label>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={submitting}
                onClick={() => setDeleteTarget(null)}
              >
                Batal
              </Button>
              {deleteInfo && deleteInfo.linkedCount > 0 && deleteTarget.status === 'ACTIVE' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  disabled={submitting}
                  onClick={() => {
                    const target = deleteTarget;
                    setDeleteTarget(null);
                    setArchiveTarget(target);
                  }}
                >
                  <Archive className="h-4 w-4" aria-hidden="true" />
                  Arsipkan Saja
                </Button>
              )}
              <Button
                type="button"
                variant="danger"
                size="md"
                disabled={
                  submitting ||
                  inspectingDelete ||
                  Boolean(deleteInspectError) ||
                  (Boolean(deleteInfo && deleteInfo.linkedCount > 0) && !deleteLinkedConfirmed)
                }
                onClick={() => void handleConfirmDeleteAccount()}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Menghapus...' : 'Hapus Permanen'}
              </Button>
            </div>
          </div>
        )}
      </ModalShell>

      {/* Account Mutation History Modal */}
      <ModalShell
        open={Boolean(historyAcc)}
        onClose={() => setHistoryAcc(null)}
        title={historyAcc ? `Riwayat Mutasi · ${historyAcc.name}` : 'Riwayat Mutasi'}
        subtitle={
          historyAcc
            ? `Saldo Awal: ${formatIDR(historyAcc.initialBalance)} · Saldo Kini: ${formatIDR(
                historyAcc.currentBalance
              )}`
            : undefined
        }
        maxWidth="xl"
      >
        {historyAcc && (
          <div className="space-y-3">
            {historyError && (
              <div className="rounded-[16px] border border-amber-500/25 bg-[var(--fh-amber-soft)] p-3 text-xs text-[var(--fh-amber)]">
                {historyError} (menampilkan mutasi sinkronisasi terbaru)
              </div>
            )}
            <div className="divide-y divide-[var(--fh-border)] max-h-[58vh] overflow-y-auto">
              {loadingHistory && historyMutations.length === 0 ? (
                <div
                  className="py-4 space-y-2.5"
                  aria-busy="true"
                  aria-label="Memuat riwayat mutasi akun"
                >
                  <div className="fh-skeleton h-14 w-full rounded-[12px]" />
                  <div className="fh-skeleton h-14 w-full rounded-[12px]" />
                  <div className="fh-skeleton h-14 w-full rounded-[12px]" />
                </div>
              ) : historyMutations.length === 0 ? (
                <p className="py-10 text-center text-xs text-[var(--fh-text-secondary)]">
                  Belum ada mutasi tercatat pada akun ini.
                </p>
              ) : (
                historyMutations.map((tx) => {
                  const isInboundTransfer =
                    tx.type === 'TRANSFER' && tx.toAccountId === historyAcc.id;
                  const isInflow =
                    isInboundTransfer ||
                    tx.type === 'INCOME' ||
                    tx.type === 'RECEIVABLE_PAYMENT' ||
                    tx.type === 'REFUND' ||
                    (tx.type === 'ADJUSTMENT' && tx.adjustmentDirection !== 'DECREASE');

                  return (
                    <div
                      key={tx.id}
                      className="py-3 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--fh-text)] truncate">
                          {tx.description}
                        </p>
                        <p className="text-[var(--fh-text-secondary)]">
                          {formatDateID(tx.transactionDate)} · {getTransactionTypeLabel(tx.type)} ·{' '}
                          {tx.approvalStatus === 'APPROVED'
                            ? 'Tercatat di saldo'
                            : tx.approvalStatus === 'PENDING'
                              ? 'Menunggu konfirmasi'
                              : 'Ditolak'}
                        </p>
                        {tx.type === 'ADJUSTMENT' &&
                          tx.beforeBalance !== undefined &&
                          tx.afterBalance !== undefined && (
                            <p className="text-xs font-mono tabular-nums-strict text-[var(--fh-text-secondary)] mt-0.5">
                              Saldo: {formatIDR(tx.beforeBalance)} → {formatIDR(tx.afterBalance)} ·{' '}
                              {formatTimestampID(tx.createdAt)}
                            </p>
                          )}
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`font-mono tabular-nums-strict font-semibold whitespace-nowrap ${
                            tx.approvalStatus !== 'APPROVED'
                              ? 'text-[var(--fh-text-muted)] line-through'
                              : isInflow
                                ? 'text-[var(--fh-mint)]'
                                : 'text-[var(--fh-coral)]'
                          }`}
                        >
                          {isInflow ? '+' : '-'}
                          {formatIDR(tx.amount)}
                        </span>
                        <p className="text-xs text-[var(--fh-text-secondary)]">
                          {isInflow ? 'Masuk' : 'Keluar'}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
}
