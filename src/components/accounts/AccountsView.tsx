import { useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  Building,
  CreditCard,
  History,
  Pencil,
  Plus,
  Scale,
  Smartphone,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { AccountType, FinancialAccount } from '../../types/finance';
import {
  formatDateID,
  formatIDR,
  getAccountTypeLabel,
  getTodayISO,
  getTransactionTypeLabel,
} from '../../utils/formatters';
import { useToast } from '../ToastProvider';

export function AccountsView() {
  const {
    accounts,
    transactions,
    canManageFinance,
    addAccount,
    editAccount,
    reconcileAccount,
    addTransaction,
  } = useWorkspace();
  const { showToast } = useToast();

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

  // Reconcile modal
  const [reconcileAcc, setReconcileAcc] = useState<FinancialAccount | null>(null);
  const [actualBalance, setActualBalance] = useState('');
  const [reconcileNote, setReconcileNote] = useState('');

  // Archive confirm modal
  const [archiveTarget, setArchiveTarget] = useState<FinancialAccount | null>(null);

  // Mutation history drawer/modal
  const [historyAcc, setHistoryAcc] = useState<FinancialAccount | null>(null);

  // Dedicated Transfer modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [trfFromId, setTrfFromId] = useState('');
  const [trfToId, setTrfToId] = useState('');
  const [trfAmount, setTrfAmount] = useState('');
  const [trfDate, setTrfDate] = useState(getTodayISO());
  const [trfDesc, setTrfDesc] = useState('');

  const activeAccounts = useMemo(
    () => accounts.filter((a) => a.status === 'ACTIVE'),
    [accounts]
  );
  const archivedAccounts = useMemo(
    () => accounts.filter((a) => a.status === 'ARCHIVED'),
    [accounts]
  );
  const displayedAccounts = showArchived ? accounts : activeAccounts;
  const totalAssets = activeAccounts.reduce((s, a) => s + Number(a.currentBalance || 0), 0);

  const historyMutations = useMemo(() => {
    if (!historyAcc) return [];
    return transactions.filter(
      (tx) => tx.accountId === historyAcc.id || tx.toAccountId === historyAcc.id
    );
  }, [historyAcc, transactions]);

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
    setSubmitting(true);
    try {
      await addAccount({
        name,
        accountType,
        institution: institution.trim() || undefined,
        initialBalance: Number(initialBalance) || 0,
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
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingAcc) return;
    setSubmitting(true);
    try {
      await editAccount(editingAcc, {
        name: editName,
        accountType: editType,
        institution: editInstitution.trim(),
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
    if (!archiveTarget) return;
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

  const openReconcileModal = (acc: FinancialAccount) => {
    setReconcileAcc(acc);
    setActualBalance(String(acc.currentBalance));
    setReconcileNote('');
  };

  const handleReconcileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reconcileAcc) return;
    setSubmitting(true);
    try {
      const res = await reconcileAccount(
        reconcileAcc,
        Number(actualBalance),
        reconcileNote
      );
      showToast(
        res.adjusted
          ? `Rekonsiliasi selesai. Penyesuaian ${res.difference > 0 ? '+' : ''}${formatIDR(res.difference)} dicatat.`
          : 'Saldo tercatat sudah cocok dengan saldo aktual.',
        'success'
      );
      setReconcileAcc(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal merekonsiliasi saldo.', 'error');
    } finally {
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
    const numericAmt = Number(trfAmount);
    if (!trfFromId || !trfToId || trfFromId === trfToId) {
      showToast('Pilih akun asal dan tujuan transfer yang berbeda.', 'error');
      return;
    }
    if (!Number.isFinite(numericAmt) || numericAmt <= 0) {
      showToast('Nominal transfer harus lebih dari Rp0.', 'error');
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
      showToast(`Transfer ${formatIDR(numericAmt)} berhasil dicatat (tidak dihitung sebagai pemasukan/pengeluaran).`, 'success');
      setTransferOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal melakukan transfer.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Akun Keuangan
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Total saldo aktif:{' '}
            <span className="font-mono tabular-nums-strict font-semibold text-slate-900 dark:text-slate-100">
              {formatIDR(totalAssets)}
            </span>
            {archivedAccounts.length > 0 && ` · ${archivedAccounts.length} akun diarsipkan`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {archivedAccounts.length > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {showArchived ? 'Sembunyikan Arsip' : `Tampilkan Arsip (${archivedAccounts.length})`}
            </button>
          )}
          {activeAccounts.length >= 2 && (
            <button
              type="button"
              onClick={openTransferModal}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeftRight className="h-4 w-4" />
              Transfer Antar Akun
            </button>
          )}
          {canManageFinance && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {showCreateForm ? 'Tutup Formulir' : 'Tambah Akun Baru'}
            </button>
          )}
        </div>
      </div>

      {showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Buat Akun Keuangan
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nama Akun
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: BCA Operasional / Kas Kantor"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Jenis Akun
              </label>
              <select
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as AccountType)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="BANK">Rekening Bank</option>
                <option value="CASH">Kas Tunai</option>
                <option value="EWALLET">Dompet Digital (E-Wallet)</option>
                <option value="INVESTMENT">Investasi</option>
                <option value="OTHER">Akun Lainnya</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Institusi / Penyedia (Opsional)
              </label>
              <input
                type="text"
                maxLength={80}
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="Contoh: Bank BCA / Mandiri / GoPay"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Saldo Awal (IDR)
              </label>
              <input
                type="number"
                required
                value={initialBalance}
                onChange={(e) => setInitialBalance(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono tabular-nums-strict text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Akun'}
            </button>
          </div>
        </form>
      )}

      {displayedAccounts.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada akun keuangan aktif pada ruang kerja ini
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Buat rekening bank, kas tunai, atau e-wallet untuk mulai melacak saldo dan mutasi.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {displayedAccounts.map((acc) => {
            const Icon = getIcon(acc.accountType);
            const isArchived = acc.status === 'ARCHIVED';
            return (
              <div
                key={acc.id}
                className={`rounded-2xl border p-5 flex flex-col justify-between ${
                  isArchived
                    ? 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-75'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {getAccountTypeLabel(acc.accountType)}
                      {acc.institution ? ` · ${acc.institution}` : ''}
                      {isArchived ? ' · Diarsipkan' : ''}
                    </p>
                    <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                      {acc.name}
                    </h3>
                  </div>
                  <div className="h-9 w-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#14213D] dark:text-[#16A36A] flex items-center justify-center shrink-0">
                    <Icon className="h-4 w-4" />
                  </div>
                </div>

                <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Saldo Saat Ini</p>
                  <p className="mt-0.5 text-xl font-bold font-mono tabular-nums-strict text-slate-900 dark:text-white">
                    {formatIDR(acc.currentBalance)}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setHistoryAcc(acc)}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <History className="h-3 w-3" />
                    Mutasi
                  </button>
                  {canManageFinance && !isArchived && (
                    <>
                      <button
                        type="button"
                        onClick={() => openReconcileModal(acc)}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Scale className="h-3 w-3" />
                        Rekonsiliasi
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(acc)}
                        aria-label={`Edit ${acc.name}`}
                        className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    </>
                  )}
                  {canManageFinance && (
                    <button
                      type="button"
                      onClick={() => setArchiveTarget(acc)}
                      aria-label={isArchived ? `Aktifkan ${acc.name}` : `Arsipkan ${acc.name}`}
                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {isArchived ? (
                        <ArchiveRestore className="h-3 w-3 text-[#16A36A]" />
                      ) : (
                        <Archive className="h-3 w-3" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Account Modal */}
      {editingAcc && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleEditSubmit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Edit Informasi Akun
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nama Akun
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Jenis Akun
              </label>
              <select
                value={editType}
                onChange={(e) => setEditType(e.target.value as AccountType)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="BANK">Rekening Bank</option>
                <option value="CASH">Kas Tunai</option>
                <option value="EWALLET">Dompet Digital</option>
                <option value="INVESTMENT">Investasi</option>
                <option value="OTHER">Akun Lainnya</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Institusi
              </label>
              <input
                type="text"
                maxLength={80}
                value={editInstitution}
                onChange={(e) => setEditInstitution(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingAcc(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[40px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-5 text-xs font-semibold text-white cursor-pointer"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reconcile Account Modal */}
      {reconcileAcc && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleReconcileSubmit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Rekonsiliasi Saldo · {reconcileAcc.name}
            </h3>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Saldo Tercatat di Sistem:</span>
                <span className="font-mono tabular-nums-strict font-semibold text-slate-900 dark:text-slate-100">
                  {formatIDR(reconcileAcc.currentBalance)}
                </span>
              </div>
              {Number.isFinite(Number(actualBalance)) && (
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Selisih Penyesuaian:</span>
                  <span className="font-mono tabular-nums-strict font-semibold text-[#16A36A]">
                    {Number(actualBalance) - reconcileAcc.currentBalance >= 0 ? '+' : ''}
                    {formatIDR(Number(actualBalance) - reconcileAcc.currentBalance)}
                  </span>
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Saldo Aktual (Mutasi Bank / Fisik Kas)
              </label>
              <input
                type="number"
                required
                value={actualBalance}
                onChange={(e) => setActualBalance(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono tabular-nums-strict text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Catatan Rekonsiliasi (Opsional)
              </label>
              <input
                type="text"
                maxLength={160}
                value={reconcileNote}
                onChange={(e) => setReconcileNote(e.target.value)}
                placeholder="Contoh: Biaya admin bank atau selisih kas tunai"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setReconcileAcc(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[40px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-5 text-xs font-semibold text-white cursor-pointer"
              >
                {submitting ? 'Memproses...' : 'Simpan Rekonsiliasi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Dedicated Transfer Modal */}
      {transferOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleTransferSubmit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Transfer Antar Akun
              </h3>
              <button
                type="button"
                onClick={() => setTransferOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pemindahan dana antar akun internal tidak dihitung sebagai pemasukan atau pengeluaran di laporan konsolidasi.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Dari Akun
              </label>
              <select
                value={trfFromId}
                onChange={(e) => setTrfFromId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatIDR(a.currentBalance)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Ke Akun Tujuan
              </label>
              <select
                required
                value={trfToId}
                onChange={(e) => setTrfToId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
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
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nominal (IDR)
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={trfAmount}
                  onChange={(e) => setTrfAmount(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono tabular-nums-strict text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tanggal
                </label>
                <input
                  type="date"
                  required
                  value={trfDate}
                  onChange={(e) => setTrfDate(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Keterangan (Opsional)
              </label>
              <input
                type="text"
                maxLength={240}
                value={trfDesc}
                onChange={(e) => setTrfDesc(e.target.value)}
                placeholder="Contoh: Top up kas operasional atau saldo e-wallet"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setTransferOpen(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[40px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-5 text-xs font-semibold text-white cursor-pointer"
              >
                {submitting ? 'Memproses...' : 'Kirim Transfer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Archive / Restore Confirmation Modal */}
      {archiveTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {archiveTarget.status === 'ACTIVE' ? 'Arsipkan Akun?' : 'Aktifkan Kembali Akun?'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {archiveTarget.status === 'ACTIVE'
                ? `Akun "${archiveTarget.name}" tidak akan tampil di opsi transaksi baru maupun total saldo aktif, namun riwayat transaksinya tetap tersimpan.`
                : `Akun "${archiveTarget.name}" akan kembali aktif dan dihitung dalam saldo ruang kerja.`}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setArchiveTarget(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmArchiveToggle()}
                className="min-h-[40px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 text-xs font-semibold text-white cursor-pointer"
              >
                Konfirmasi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Account Mutation History Modal */}
      {historyAcc && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Riwayat Mutasi · {historyAcc.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Saldo Awal: <span className="font-mono">{formatIDR(historyAcc.initialBalance)}</span> · Saldo Saat Ini:{' '}
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {formatIDR(historyAcc.currentBalance)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryAcc(null)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 mt-2">
              {historyMutations.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada mutasi tercatat pada akun ini.
                </p>
              ) : (
                historyMutations.map((tx) => {
                  const isInboundTransfer = tx.type === 'TRANSFER' && tx.toAccountId === historyAcc.id;
                  const isInflow =
                    isInboundTransfer ||
                    tx.type === 'INCOME' ||
                    tx.type === 'RECEIVABLE_PAYMENT' ||
                    (tx.type === 'ADJUSTMENT' && tx.adjustmentDirection !== 'DECREASE');

                  return (
                    <div key={tx.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {tx.description}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {formatDateID(tx.transactionDate)} · {getTransactionTypeLabel(tx.type)} ·{' '}
                          {tx.approvalStatus === 'APPROVED'
                            ? 'Tercatat di saldo'
                            : tx.approvalStatus === 'PENDING'
                            ? 'Menunggu persetujuan'
                            : 'Ditolak'}
                        </p>
                      </div>
                      <span
                        className={`font-mono tabular-nums-strict font-semibold whitespace-nowrap ${
                          tx.approvalStatus !== 'APPROVED'
                            ? 'text-slate-400 line-through'
                            : isInflow
                            ? 'text-[#16A36A]'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {isInflow ? '+' : '-'}
                        {formatIDR(tx.amount)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
