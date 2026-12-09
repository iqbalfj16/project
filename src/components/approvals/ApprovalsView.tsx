import { useMemo, useState } from 'react';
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
import {
  Button,
  Chip,
  EmptyState,
  FH_INPUT_CLASS,
  ModalShell,
  PageHeader,
  SectionHeader,
  SurfaceCard,
} from '../ui/DesignSystem';

export function ApprovalsView() {
  const { firebaseUser } = useAuth();
  const { transactions, accounts, canApprove, memberRole, reviewTransaction } = useWorkspace();
  const { showToast } = useToast();

  const [rejectTarget, setRejectTarget] = useState<Transaction | null>(null);
  const [reason, setReason] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);

  const accountNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accounts) map.set(a.id, a.name);
    return map;
  }, [accounts]);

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
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Pusat Persetujuan"
        subtitle="Tinjau pengajuan pengeluaran dan transaksi yang membutuhkan otorisasi"
      />

      {/* Pending Queue */}
      <SurfaceCard>
        <SectionHeader
          title={`Antrean Menunggu (${pendingList.length})`}
          action={<Clock className="h-4 w-4 text-[var(--fh-amber)]" />}
          className="mb-4"
        />

        {pendingList.length === 0 ? (
          <EmptyState
            icon={<Check className="h-5 w-5 text-[var(--fh-mint)]" />}
            title="Semua pengajuan telah diproses"
            description="Tidak ada transaksi berstatus menunggu persetujuan pada ruang kerja saat ini."
          />
        ) : (
          <div className="divide-y divide-[var(--fh-border)]">
            {pendingList.map((tx) => {
              const allowed = canReviewThisTx(tx);
              const busy = processingId === tx.id;
              const accountLabel = accountNameMap.get(tx.accountId) ?? tx.accountId;

              return (
                <div
                  key={tx.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--fh-text)] break-words">
                      {tx.description}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--fh-text-muted)]">
                      {formatDateID(tx.transactionDate)} · {getTransactionTypeLabel(tx.type)} ·{' '}
                      {accountLabel} · Diajukan oleh{' '}
                      <span className="font-semibold text-[var(--fh-text-secondary)]">
                        {tx.createdByName}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span className="text-base font-bold font-mono tabular-nums-strict text-[var(--fh-text)]">
                      {formatIDR(tx.amount)}
                    </span>

                    {allowed ? (
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="emerald"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleApprove(tx)}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Setujui
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => setRejectTarget(tx)}
                          className="border-rose-500/25 bg-[var(--fh-coral-soft)]/70 text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)]"
                        >
                          <X className="h-3.5 w-3.5" />
                          Tolak
                        </Button>
                      </div>
                    ) : (
                      <Chip size="sm" tone="amber">
                        Menunggu Penyetuju
                      </Chip>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      {/* Recent Decisions */}
      <SurfaceCard>
        <SectionHeader
          title="Riwayat Keputusan Terbaru"
          className="mb-4"
        />
        {historyList.length === 0 ? (
          <p className="text-xs text-[var(--fh-text-muted)]">
            Belum ada riwayat keputusan.
          </p>
        ) : (
          <div className="divide-y divide-[var(--fh-border)]">
            {historyList.map((tx) => (
              <div key={tx.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--fh-text)] truncate">
                    {tx.description}
                  </p>
                  <p className="text-[var(--fh-text-muted)] truncate">
                    {formatDateID(tx.transactionDate)} · {tx.createdByName}
                    {tx.rejectionReason ? ` · Alasan: ${tx.rejectionReason}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0 flex flex-col items-end gap-1">
                  <p className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                    {formatIDR(tx.amount)}
                  </p>
                  <Chip
                    size="sm"
                    tone={tx.approvalStatus === 'APPROVED' ? 'mint' : 'coral'}
                  >
                    {getApprovalStatusLabel(tx.approvalStatus)}
                  </Chip>
                </div>
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>

      {/* Reject Reason Modal */}
      <ModalShell
        open={Boolean(rejectTarget)}
        onClose={() => {
          setRejectTarget(null);
          setReason('');
        }}
        title="Tolak Pengajuan Transaksi"
        subtitle={
          rejectTarget
            ? `${rejectTarget.description} (${formatIDR(rejectTarget.amount)})`
            : undefined
        }
        maxWidth="md"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
              Alasan Penolakan
            </label>
            <textarea
              rows={3}
              maxLength={240}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: Lampiran bukti belum sesuai atau melebihi batas anggaran"
              className={`${FH_INPUT_CLASS} py-2.5 min-h-[88px] resize-y`}
            />
          </div>
          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setRejectTarget(null);
                setReason('');
              }}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={processingId !== null}
              onClick={() => void handleRejectConfirm()}
            >
              {processingId ? 'Memproses...' : 'Konfirmasi Tolak'}
            </Button>
          </div>
        </div>
      </ModalShell>
    </div>
  );
}
