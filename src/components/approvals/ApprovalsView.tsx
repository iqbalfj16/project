import { useState } from 'react';
import { Check, Clock, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { Transaction } from '../../types/finance';
import {
  formatDateID,
  formatIDR,
  getApprovalStatusLabel,
  getTransactionTypeLabel,
} from '../../utils/formatters';
import { useToast } from '../ToastProvider';

export function ApprovalsView() {
  const { firebaseUser } = useAuth();
  const { transactions, canApprove, memberRole, reviewTransaction } = useWorkspace();
  const { showToast } = useToast();

  const [rejectTarget, setRejectTarget] = useState<Transaction | null>(null);
  const [reason, setReason] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);

  const pendingList = transactions.filter((t) => t.approvalStatus === 'PENDING');
  const historyList = transactions.filter((t) => t.approvalStatus !== 'PENDING').slice(0, 15);

  const canReviewThisTx = (tx: Transaction) => {
    if (!canApprove) return false;
    if (tx.createdBy === firebaseUser?.uid) {
      return memberRole === 'OWNER' || memberRole === 'SUPER_ADMIN';
    }
    return true;
  };

  const handleApprove = async (tx: Transaction) => {
    setProcessingId(tx.id);
    try {
      await reviewTransaction(tx, 'APPROVED');
      showToast(`Transaksi "${tx.description}" disetujui dan saldo diperbarui.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyetujui transaksi.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectTarget) return;
    setProcessingId(rejectTarget.id);
    try {
      await reviewTransaction(rejectTarget, 'REJECTED', reason.trim() || 'Ditolak oleh penyetuju.');
      showToast(`Transaksi "${rejectTarget.description}" ditolak.`, 'info');
      setRejectTarget(null);
      setReason('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menolak transaksi.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          Pusat Persetujuan
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Tinjau pengajuan pengeluaran dan transaksi yang membutuhkan otorisasi
        </p>
      </div>

      {/* Pending Queue */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Antrean Menunggu ({pendingList.length})
          </h2>
          <Clock className="h-4 w-4 text-amber-500" />
        </div>

        {pendingList.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Semua pengajuan transaksi telah diproses.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {pendingList.map((tx) => {
              const allowed = canReviewThisTx(tx);
              const busy = processingId === tx.id;
              return (
                <div
                  key={tx.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {tx.description}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {formatDateID(tx.transactionDate)} · {getTransactionTypeLabel(tx.type)} · Diajukan oleh{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {tx.createdByName}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4">
                    <span className="text-base font-bold font-mono tabular-nums-strict text-slate-900 dark:text-white">
                      {formatIDR(tx.amount)}
                    </span>

                    {allowed ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleApprove(tx)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#16A36A] px-3.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Setujui
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setRejectTarget(tx)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 dark:border-red-900 px-3.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          Tolak
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">Menunggu Penyetuju</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent Decisions */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-4">
          Riwayat Keputusan Terbaru
        </h2>
        {historyList.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada riwayat keputusan.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {historyList.map((tx) => (
              <div key={tx.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {tx.description}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400 truncate">
                    {formatDateID(tx.transactionDate)} · {tx.createdByName}
                    {tx.rejectionReason ? ` · Alasan: ${tx.rejectionReason}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono tabular-nums-strict font-semibold text-slate-900 dark:text-slate-100">
                    {formatIDR(tx.amount)}
                  </p>
                  <p
                    className={`font-semibold ${
                      tx.approvalStatus === 'APPROVED'
                        ? 'text-[#16A36A]'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {getApprovalStatusLabel(tx.approvalStatus)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Tolak Pengajuan Transaksi
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Transaksi: <strong className="text-slate-900 dark:text-slate-100">{rejectTarget.description}</strong> ({formatIDR(rejectTarget.amount)})
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Alasan Penolakan
              </label>
              <textarea
                rows={3}
                maxLength={240}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Contoh: Lampiran bukti belum sesuai atau melebihi batas anggaran"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setRejectTarget(null);
                  setReason('');
                }}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={processingId !== null}
                onClick={handleRejectConfirm}
                className="min-h-[40px] rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                Konfirmasi Tolak
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
