import { useMemo, useState } from 'react';
import { ArrowLeftRight, Download, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { exportCsvFile } from '../../lib/capacitor';
import type { ApprovalStatus, Transaction, TransactionType } from '../../types/finance';
import {
  formatDateID,
  formatIDR,
  getApprovalStatusLabel,
  getTransactionTypeLabel,
} from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import { QuickTransactionModal } from './QuickTransactionModal';

interface TransactionsViewProps {
  onOpenQuickAdd: () => void;
  onNavigateAccounts: () => void;
}

export function TransactionsView({
  onOpenQuickAdd,
  onNavigateAccounts,
}: TransactionsViewProps) {
  const { firebaseUser } = useAuth();
  const {
    transactions,
    accounts,
    activeWorkspace,
    canManageFinance,
    isWorkspaceAdmin,
    removeTransaction,
  } = useWorkspace();
  const { showToast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<TransactionType | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<ApprovalStatus | 'ALL'>('ALL');
  const [accountFilter, setAccountFilter] = useState<string>('ALL');
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [transferQuickOpen, setTransferQuickOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState(false);

  const accountNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accounts) map.set(a.id, a.name);
    return map;
  }, [accounts]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
      if (statusFilter !== 'ALL' && tx.approvalStatus !== statusFilter) return false;
      if (
        accountFilter !== 'ALL' &&
        tx.accountId !== accountFilter &&
        tx.toAccountId !== accountFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        tx.description.toLowerCase().includes(q) ||
        (tx.categoryName && tx.categoryName.toLowerCase().includes(q)) ||
        (tx.referenceNumber && tx.referenceNumber.toLowerCase().includes(q)) ||
        tx.createdByName.toLowerCase().includes(q)
      );
    });
  }, [transactions, searchTerm, typeFilter, statusFilter, accountFilter]);

  const canEditTx = (tx: Transaction) => {
    if (tx.approvalStatus === 'REJECTED') return false;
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
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus transaksi.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCSV = async () => {
    if (filtered.length === 0) return;
    const headers = [
      'ID Transaksi',
      'Tanggal',
      'Jenis',
      'Akun',
      'Kategori',
      'Deskripsi',
      'Nominal (IDR)',
      'Status',
      'Dibuat Oleh',
    ];
    const rows = filtered.map((tx) => [
      tx.id,
      tx.transactionDate,
      getTransactionTypeLabel(tx.type),
      accountNameMap.get(tx.accountId) ?? tx.accountId,
      tx.categoryName ?? '-',
      `"${tx.description.replace(/"/g, '""')}"`,
      String(tx.amount),
      getApprovalStatusLabel(tx.approvalStatus),
      `"${tx.createdByName.replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const filename = `transaksi-${(activeWorkspace?.name || 'finance-hub').toLowerCase().replace(/\s+/g, '-')}.csv`;
    try {
      const mode = await exportCsvFile(filename, csv);
      if (mode === 'shared') {
        showToast('Laporan CSV siap disimpan atau dibagikan.', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengekspor laporan CSV.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Buku Transaksi
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Kelola, edit, hapus dengan validasi peran, dan ekspor mutasi pada ruang kerja aktif
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => void handleExportCSV()}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Unduh CSV
          </button>
          <button
            type="button"
            onClick={() => setTransferQuickOpen(true)}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeftRight className="h-4 w-4" />
            Transfer
          </button>
          <button
            type="button"
            onClick={onOpenQuickAdd}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Tambah Transaksi
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="relative md:col-span-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari deskripsi, ref, pembuat..."
            className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-3 text-sm text-slate-900 dark:text-slate-100"
          />
        </div>
        <select
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-medium text-slate-800 dark:text-slate-200"
        >
          <option value="ALL">Semua Akun</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as TransactionType | 'ALL')}
          className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-medium text-slate-800 dark:text-slate-200"
        >
          <option value="ALL">Semua Jenis</option>
          <option value="INCOME">Pemasukan</option>
          <option value="EXPENSE">Pengeluaran</option>
          <option value="TRANSFER">Transfer</option>
          <option value="ADJUSTMENT">Penyesuaian Saldo</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ApprovalStatus | 'ALL')}
          className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-medium text-slate-800 dark:text-slate-200"
        >
          <option value="ALL">Semua Status</option>
          <option value="APPROVED">Disetujui</option>
          <option value="PENDING">Menunggu</option>
          <option value="REJECTED">Ditolak</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Tidak ada transaksi yang sesuai
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Ubah kata kunci filter atau catat transaksi baru.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Deskripsi</th>
                  <th className="py-3 px-4">Akun</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Nominal</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filtered.map((tx) => {
                  const isPos =
                    tx.type === 'INCOME' ||
                    tx.type === 'RECEIVABLE_PAYMENT' ||
                    (tx.type === 'ADJUSTMENT' && tx.adjustmentDirection !== 'DECREASE');
                  const isTrf = tx.type === 'TRANSFER';
                  const editable = canEditTx(tx);
                  const deletable = canDeleteTx(tx);
                  return (
                    <tr
                      key={tx.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap font-mono tabular-nums-strict">
                        {formatDateID(tx.transactionDate)}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {tx.description}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {getTransactionTypeLabel(tx.type)} · {tx.createdByName}
                          {tx.referenceNumber ? ` · Ref: ${tx.referenceNumber}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {accountNameMap.get(tx.accountId) ?? tx.accountId}
                        {tx.toAccountId && ` → ${accountNameMap.get(tx.toAccountId) ?? tx.toAccountId}`}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {tx.categoryName || '-'}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            tx.approvalStatus === 'APPROVED'
                              ? 'text-[#16A36A]'
                              : tx.approvalStatus === 'PENDING'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {getApprovalStatusLabel(tx.approvalStatus)}
                        </span>
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums-strict font-semibold whitespace-nowrap ${
                          isTrf
                            ? 'text-slate-700 dark:text-slate-200'
                            : isPos
                            ? 'text-[#16A36A]'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {isTrf ? '' : isPos ? '+' : '-'}
                        {formatIDR(tx.amount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {editable && tx.type !== 'ADJUSTMENT' && (
                            <button
                              type="button"
                              onClick={() => setEditingTx(tx)}
                              aria-label={`Edit ${tx.description}`}
                              className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-[#14213D] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {deletable && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(tx)}
                              aria-label={`Hapus ${tx.description}`}
                              className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {!editable && !deletable && (
                            <span className="text-[11px] text-slate-400 px-1">Terkunci</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      <QuickTransactionModal
        open={Boolean(editingTx)}
        onClose={() => setEditingTx(null)}
        onNeedAccount={onNavigateAccounts}
        editingTransaction={editingTx}
      />

      {/* Dedicated Transfer Shortcut Modal */}
      <QuickTransactionModal
        open={transferQuickOpen}
        onClose={() => setTransferQuickOpen(false)}
        onNeedAccount={onNavigateAccounts}
        initialType="TRANSFER"
      />

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Konfirmasi Hapus Transaksi
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Anda akan menghapus transaksi{' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {deleteTarget.description}
              </strong>{' '}
              sebesar <strong className="font-mono">{formatIDR(deleteTarget.amount)}</strong>.
              {deleteTarget.approvalStatus === 'APPROVED' &&
                ' Saldo akun terkait akan dikembalikan secara otomatis.'}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[40px] rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus Transaksi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
