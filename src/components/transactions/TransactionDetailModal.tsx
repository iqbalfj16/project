import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Pencil,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { Transaction } from '../../types/finance';
import {
  formatDateID,
  formatIDR,
  formatTimestampID,
  getApprovalStatusLabel,
  getTransactionTypeLabel,
} from '../../utils/formatters';
import { Button, CategoryIconBadge, ModalShell, StatusLabel } from '../ui/DesignSystem';

interface TransactionDetailModalProps {
  transaction: Transaction | null;
  accountNameMap: Map<string, string>;
  formatTxCategoryLabel: (tx: Transaction) => string;
  getAmountDisplayMeta: (tx: Transaction) => { isPos: boolean; isTrf: boolean };
  canEditTx: (tx: Transaction) => boolean;
  canDeleteTx: (tx: Transaction) => boolean;
  onClose: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (tx: Transaction) => void;
}

export function TransactionDetailModal({
  transaction,
  accountNameMap,
  formatTxCategoryLabel,
  getAmountDisplayMeta,
  canEditTx,
  canDeleteTx,
  onClose,
  onEdit,
  onDelete,
}: TransactionDetailModalProps) {
  return (
    <ModalShell
      open={Boolean(transaction)}
      onClose={onClose}
      title="Detail Transaksi"
      subtitle={
        transaction
          ? `${getTransactionTypeLabel(transaction.type)} · ${formatDateID(
              transaction.transactionDate
            )}`
          : undefined
      }
      maxWidth="md"
    >
      {transaction && (
        <div className="space-y-4">
          {(() => {
            const { isPos, isTrf } = getAmountDisplayMeta(transaction);
            const signPrefix = isTrf ? '' : isPos ? '+' : '-';
            const categoryLabel = formatTxCategoryLabel(transaction);
            const heroToneClass = isTrf
              ? 'border-[var(--fh-teal)]/25 bg-[var(--fh-teal-soft)]/55'
              : transaction.type === 'ADJUSTMENT'
                ? 'border-amber-500/25 bg-[var(--fh-amber-soft)]/60'
                : isPos
                  ? 'border-emerald-500/25 bg-[var(--fh-mint-soft)]/55'
                  : 'border-rose-500/25 bg-[var(--fh-coral-soft)]/55';
            const badgeIcon = isTrf ? (
              <ArrowLeftRight className="h-5 w-5" aria-hidden="true" />
            ) : transaction.type === 'ADJUSTMENT' ? (
              <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
            ) : isPos ? (
              <ArrowDownLeft className="h-5 w-5" aria-hidden="true" />
            ) : (
              <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
            );
            return (
              <div className={`rounded-[20px] border p-5 text-center space-y-2 ${heroToneClass}`}>
                <div className="flex justify-center">
                  <CategoryIconBadge
                    size="lg"
                    tone={
                      isTrf
                        ? 'teal'
                        : transaction.type === 'ADJUSTMENT'
                          ? 'amber'
                          : isPos
                            ? 'mint'
                            : 'rose'
                    }
                    categoryKey={!isTrf && transaction.type !== 'ADJUSTMENT' ? categoryLabel : ''}
                    icon={badgeIcon}
                  />
                </div>
                <p className="text-xs font-semibold text-[var(--fh-text-secondary)]">
                  {getTransactionTypeLabel(transaction.type)} (
                  {isTrf ? 'Transfer' : isPos ? 'Dana Masuk' : 'Dana Keluar'})
                </p>
                <p
                  className={`font-display text-3xl font-bold font-mono tabular-nums-strict ${
                    isTrf
                      ? 'text-[var(--fh-teal)]'
                      : isPos
                        ? 'text-[var(--fh-mint)]'
                        : 'text-[var(--fh-coral)]'
                  }`}
                >
                  {signPrefix}
                  {formatIDR(transaction.amount)}
                </p>
                <p className="text-sm font-semibold text-[var(--fh-text)] break-words">
                  {transaction.description}
                </p>
              </div>
            );
          })()}

          <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/60 px-4 divide-y divide-[var(--fh-border)] text-xs sm:text-sm">
            <div className="py-3 flex items-center justify-between gap-4">
              <span className="text-[var(--fh-text-secondary)]">Status</span>
              <StatusLabel
                tone={
                  transaction.approvalStatus === 'APPROVED'
                    ? 'mint'
                    : transaction.approvalStatus === 'PENDING'
                      ? 'amber'
                      : 'coral'
                }
                label={getApprovalStatusLabel(transaction.approvalStatus)}
              />
            </div>
            <div className="py-3 flex justify-between gap-4">
              <span className="text-[var(--fh-text-secondary)]">
                {transaction.toAccountId ? 'Alur Akun' : 'Akun'}
              </span>
              <span className="font-semibold text-[var(--fh-text)] text-right break-words">
                {accountNameMap.get(transaction.accountId) ?? transaction.accountId}
                {transaction.toAccountId &&
                  ` → ${accountNameMap.get(transaction.toAccountId) ?? transaction.toAccountId}`}
              </span>
            </div>
            {transaction.type === 'ADJUSTMENT' &&
              transaction.beforeBalance !== undefined &&
              transaction.afterBalance !== undefined && (
                <>
                  <div className="py-3 flex justify-between gap-4">
                    <span className="text-[var(--fh-text-secondary)]">
                      Saldo Sebelum Rekonsiliasi
                    </span>
                    <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                      {formatIDR(transaction.beforeBalance)}
                    </span>
                  </div>
                  <div className="py-3 flex justify-between gap-4">
                    <span className="text-[var(--fh-text-secondary)]">
                      Saldo Sesudah Rekonsiliasi
                    </span>
                    <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-mint)]">
                      {formatIDR(transaction.afterBalance)}
                    </span>
                  </div>
                </>
              )}
            <div className="py-3 flex justify-between gap-4">
              <span className="text-[var(--fh-text-secondary)]">Tanggal Transaksi</span>
              <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                {formatDateID(transaction.transactionDate)}
              </span>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <span className="text-[var(--fh-text-secondary)]">Waktu Pencatatan</span>
              <span className="font-mono tabular-nums-strict font-medium text-[var(--fh-text-secondary)] text-right">
                {formatTimestampID(transaction.createdAt)}
              </span>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <span className="text-[var(--fh-text-secondary)]">Kategori</span>
              <span className="font-semibold text-[var(--fh-text)] text-right">
                {formatTxCategoryLabel(transaction) || '-'}
              </span>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <span className="text-[var(--fh-text-secondary)]">Metode Pembayaran</span>
              <span className="font-semibold text-[var(--fh-text)] text-right">
                {transaction.paymentMethod || '-'}
              </span>
            </div>
            {transaction.referenceNumber && (
              <div className="py-3 flex justify-between gap-4">
                <span className="text-[var(--fh-text-secondary)]">Nomor Referensi</span>
                <span className="font-mono font-semibold text-[var(--fh-text)] text-right break-all">
                  {transaction.referenceNumber}
                </span>
              </div>
            )}
            <div className="py-3 flex justify-between gap-4">
              <span className="text-[var(--fh-text-secondary)]">Dicatat Oleh</span>
              <span className="font-semibold text-[var(--fh-text)] text-right">
                {transaction.createdByName}
              </span>
            </div>
            {transaction.rejectionReason && (
              <div className="py-3 flex justify-between gap-4">
                <span className="text-[var(--fh-text-secondary)]">Alasan Ditolak</span>
                <span className="font-semibold text-[var(--fh-coral)] text-right">
                  {transaction.rejectionReason}
                </span>
              </div>
            )}
          </div>

          <div className="pt-2 flex flex-wrap justify-end gap-2">
            {canEditTx(transaction) && (
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => {
                  onClose();
                  onEdit(transaction);
                }}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Edit Transaksi
              </Button>
            )}
            {canDeleteTx(transaction) && (
              <Button
                type="button"
                variant="danger"
                size="md"
                onClick={() => onDelete(transaction)}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Hapus
              </Button>
            )}
            <Button type="button" variant="teal" size="md" onClick={onClose}>
              Tutup
            </Button>
          </div>
        </div>
      )}
    </ModalShell>
  );
}
