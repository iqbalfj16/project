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
  EmptyState,
  FH_INPUT_CLASS,
  ModalShell,
  PageHeader,
  SectionHeader,
  StatusLabel,
  SurfaceCard,
} from '../ui/DesignSystem';

function ApprovalEmptySvg() {
  return (
    <svg
      width="88"
      height="72"
      viewBox="0 0 88 72"
      fill="none"
      aria-hidden="true"
      className="mx-auto"
    >
      <circle cx="44" cy="36" r="24" fill="var(--fh-mint-soft)" />
      <circle cx="44" cy="36" r="15" fill="var(--fh-mint)" fillOpacity="0.85" />
      <path
        d="M37 36.5L42 41.5L51.5 31"
        stroke="white"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function getTxDirectionMeta(type: Transaction['type']): {
  label: string;
  sign: string;
  textClass: string;
} {
  if (type === 'INCOME' || type === 'RECEIVABLE_PAYMENT') {
    return { label: 'Masuk', sign: '+', textClass: 'text-[var(--fh-mint)]' };
  }
  if (type === 'TRANSFER') {
    return { label: 'Transfer', sign: '', textClass: 'text-[var(--fh-text)]' };
  }
  return { label: 'Keluar', sign: '-', textClass: 'text-[var(--fh-coral)]' };
}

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
            illustration={<ApprovalEmptySvg />}
            title="Semua pengajuan telah diproses"
            description="Tidak ada transaksi berstatus menunggu persetujuan pada ruang kerja saat ini."
          />
        ) : (
          <div className="divide-y divide-[var(--fh-border)]">
            {pendingList.map((tx) => {
              const allowed = canReviewThisTx(tx);
              const busy = processingId === tx.id;
              const accountLabel = accountNameMap.get(tx.accountId) ?? tx.accountId;

              const dir = getTxDirectionMeta(tx.type);

              return (
                <div
                  key={tx.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-[var(--fh-text)] break-words">
                        {tx.description}
                      </p>
                      <StatusLabel
                        label={dir.label}
                        tone={
                          dir.label === 'Masuk'
                            ? 'mint'
                            : dir.label === 'Transfer'
                              ? 'electric'
                              : 'coral'
                        }
                      />
                    </div>
                    <p className="mt-1 text-xs text-[var(--fh-text-muted)]">
                      {formatDateID(tx.transactionDate)} · {getTransactionTypeLabel(tx.type)} ·{' '}
                      {accountLabel} · Diajukan oleh{' '}
                      <span className="font-semibold text-[var(--fh-text-secondary)]">
                        {tx.createdByName}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span
                      className={`text-base font-bold font-mono tabular-nums-strict ${dir.textClass}`}
                    >
                      {dir.sign}
                      {formatIDR(tx.amount)}
                    </span>

                    {allowed ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="emerald"
                          size="md"
                          disabled={busy}
                          aria-label={`Setujui transaksi ${tx.description}`}
                          onClick={() => void handleApprove(tx)}
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          Setujui
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          disabled={busy}
                          aria-label={`Tolak transaksi ${tx.description}`}
                          onClick={() => setRejectTarget(tx)}
                          className="border-[#BE123C]/30 dark:border-[#FB7185]/35 bg-[var(--fh-coral-soft)]/70 text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)]"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                          Tolak
                        </Button>
                      </div>
                    ) : (
                      <StatusLabel label="Menunggu Penyetuju" tone="amber" />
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
        <SectionHeader title="Riwayat Keputusan Terbaru" className="mb-4" />
        {historyList.length === 0 ? (
          <p className="text-xs text-[var(--fh-text-muted)]">Belum ada riwayat keputusan.</p>
        ) : (
          <div className="divide-y divide-[var(--fh-border)]">
            {historyList.map((tx) => {
              const dir = getTxDirectionMeta(tx.type);
              return (
                <div key={tx.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-[var(--fh-text)] truncate">
                        {tx.description}
                      </p>
                      <span className="text-xs font-medium text-[var(--fh-text-muted)]">
                        ({dir.label})
                      </span>
                    </div>
                    <p className="text-[var(--fh-text-muted)] truncate mt-0.5">
                      {formatDateID(tx.transactionDate)} · {tx.createdByName}
                      {tx.rejectionReason ? ` · Alasan: ${tx.rejectionReason}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                    <p className={`font-mono tabular-nums-strict font-semibold ${dir.textClass}`}>
                      {dir.sign}
                      {formatIDR(tx.amount)}
                    </p>
                    <StatusLabel
                      label={getApprovalStatusLabel(tx.approvalStatus)}
                      tone={tx.approvalStatus === 'APPROVED' ? 'mint' : 'coral'}
                    />
                  </div>
                </div>
              );
            })}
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
            <label
              htmlFor="approve-reject-reason"
              className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
            >
              Alasan Penolakan
            </label>
            <textarea
              id="approve-reject-reason"
              rows={3}
              maxLength={240}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: Lampiran bukti belum sesuai atau melebihi batas anggaran"
              className={`${FH_INPUT_CLASS} py-2.5 min-h-[88px] resize-y`}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="md"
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
              size="md"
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
