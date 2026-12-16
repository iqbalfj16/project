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
import { Button, ModalShell, StatusLabel } from '../ui/DesignSystem';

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
            return (
              <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-4 text-center space-y-1.5">
                <div className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[var(--fh-text-secondary)]">
                  {isTrf ? (
                    <ArrowLeftRight
                      className="h-4 w-4 text-[#1D4ED8] dark:text-[#60A5FA]"
                      aria-hidden="true"
                    />
                  ) : transaction.type === 'ADJUSTMENT' ? (
                    <SlidersHorizontal
                      className="h-4 w-4 text-[var(--fh-amber)]"
                      aria-hidden="true"
                    />
                  ) : isPos ? (
                    <ArrowDownLeft className="h-4 w-4 text-[var(--fh-mint)]" aria-hidden="true" />
                  ) : (
                    <ArrowUpRight className="h-4 w-4 text-[var(--fh-coral)]" aria-hidden="true" />
                  )}
                  <span>
                    {getTransactionTypeLabel(transaction.type)} (
                    {isTrf ? 'Transfer' : isPos ? 'Dana Masuk' : 'Dana Keluar'})
                  </span>
                </div>
                <p
                  className={`font-display text-2xl sm:text-3xl font-bold font-mono tabular-nums-strict ${
                    isTrf
                      ? 'text-[#1D4ED8] dark:text-[#60A5FA]'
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

          <div className="divide-y divide-[var(--fh-border)] text-xs sm:text-sm">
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
            <Button type="button" variant="primary" size="md" onClick={onClose}>
              Tutup
            </Button>
          </div>
        </div>
      )}
    </ModalShell>
  );
}
