import { Pencil, Trash2 } from 'lucide-react';
import type { Transaction } from '../../types/finance';
import {
  formatDateID,
  formatIDR,
  formatTimestampID,
  getApprovalStatusLabel,
  getTransactionTypeLabel,
} from '../../utils/formatters';
import { Button, Chip, ModalShell } from '../ui/DesignSystem';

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
          <div className="rounded-[18px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/85 p-4 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
              Nominal
            </p>
            <p
              className={`mt-1 font-display text-2xl font-bold font-mono tabular-nums-strict ${
                transaction.type === 'TRANSFER'
                  ? 'text-[var(--fh-text)]'
                  : getAmountDisplayMeta(transaction).isPos
                  ? 'text-[var(--fh-mint)]'
                  : 'text-[var(--fh-coral)]'
              }`}
            >
              {transaction.type === 'TRANSFER'
                ? ''
                : getAmountDisplayMeta(transaction).isPos
                ? '+'
                : '-'}
              {formatIDR(transaction.amount)}
            </p>
            <p className="mt-1 text-xs font-semibold text-[var(--fh-text-secondary)] break-words">
              {transaction.description}
            </p>
          </div>

          <div className="divide-y divide-[var(--fh-border)] text-xs">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <span className="text-[var(--fh-text-muted)]">Status</span>
              <Chip
                size="sm"
                tone={
                  transaction.approvalStatus === 'APPROVED'
                    ? 'mint'
                    : transaction.approvalStatus === 'PENDING'
                    ? 'amber'
                    : 'coral'
                }
              >
                {getApprovalStatusLabel(transaction.approvalStatus)}
              </Chip>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[var(--fh-text-muted)]">
                {transaction.toAccountId ? 'Alur Akun' : 'Akun'}
              </span>
              <span className="font-semibold text-[var(--fh-text)] text-right">
                {accountNameMap.get(transaction.accountId) ?? transaction.accountId}
                {transaction.toAccountId &&
                  ` → ${accountNameMap.get(transaction.toAccountId) ?? transaction.toAccountId}`}
              </span>
            </div>
            {transaction.type === 'ADJUSTMENT' &&
              transaction.beforeBalance !== undefined &&
              transaction.afterBalance !== undefined && (
                <>
                  <div className="py-2.5 flex justify-between gap-4">
                    <span className="text-[var(--fh-text-muted)]">
                      Saldo Sebelum Rekonsiliasi
                    </span>
                    <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                      {formatIDR(transaction.beforeBalance)}
                    </span>
                  </div>
                  <div className="py-2.5 flex justify-between gap-4">
                    <span className="text-[var(--fh-text-muted)]">
                      Saldo Sesudah Rekonsiliasi
                    </span>
                    <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-mint)]">
                      {formatIDR(transaction.afterBalance)}
                    </span>
                  </div>
                </>
              )}
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[var(--fh-text-muted)]">Tanggal Transaksi</span>
              <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                {formatDateID(transaction.transactionDate)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[var(--fh-text-muted)]">Waktu Pencatatan</span>
              <span className="font-mono tabular-nums-strict font-medium text-[var(--fh-text-secondary)] text-right">
                {formatTimestampID(transaction.createdAt)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[var(--fh-text-muted)]">Kategori</span>
              <span className="font-semibold text-[var(--fh-text)]">
                {formatTxCategoryLabel(transaction) || '-'}
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[var(--fh-text-muted)]">Metode Pembayaran</span>
              <span className="font-semibold text-[var(--fh-text)]">
                {transaction.paymentMethod || '-'}
              </span>
            </div>
            {transaction.referenceNumber && (
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-[var(--fh-text-muted)]">Nomor Referensi</span>
                <span className="font-mono font-semibold text-[var(--fh-text)]">
                  {transaction.referenceNumber}
                </span>
              </div>
            )}
            <div className="py-2.5 flex justify-between gap-4">
              <span className="text-[var(--fh-text-muted)]">Dicatat Oleh</span>
              <span className="font-semibold text-[var(--fh-text)]">
                {transaction.createdByName}
              </span>
            </div>
            {transaction.rejectionReason && (
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-[var(--fh-text-muted)]">Alasan Ditolak</span>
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
                size="sm"
                onClick={() => {
                  onClose();
                  onEdit(transaction);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit Transaksi
              </Button>
            )}
            {canDeleteTx(transaction) && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => onDelete(transaction)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus
              </Button>
            )}
            <Button type="button" variant="primary" size="sm" onClick={onClose}>
              Tutup
            </Button>
          </div>
        </div>
      )}
    </ModalShell>
  );
}
