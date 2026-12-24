import { AlertTriangle, Download, Loader2, Trash2 } from 'lucide-react';
import { Button, ModalShell } from '../ui/DesignSystem';

export interface ClearAllTransactionsInfo {
  totalCount: number;
  approvedCount: number;
  pendingCount: number;
  rejectedCount: number;
}

interface ClearAllTransactionsModalProps {
  open: boolean;
  workspaceName?: string;
  loadingInfo: boolean;
  clearing: boolean;
  info: ClearAllTransactionsInfo | null;
  error: string | null;
  revertBalances: boolean;
  onChangeRevertBalances: (revert: boolean) => void;
  confirmChecked: boolean;
  onChangeConfirmChecked: (checked: boolean) => void;
  canExportBackup: boolean;
  onExportCsv: () => void;
  onClose: () => void;
  onConfirmClearAll: () => void;
}

export function ClearAllTransactionsModal({
  open,
  workspaceName,
  loadingInfo,
  clearing,
  info,
  error,
  revertBalances,
  onChangeRevertBalances,
  confirmChecked,
  onChangeConfirmChecked,
  canExportBackup,
  onExportCsv,
  onClose,
  onConfirmClearAll,
}: ClearAllTransactionsModalProps) {
  return (
    <ModalShell
      open={open}
      onClose={() => {
        if (!clearing) onClose();
      }}
      title="Hapus Riwayat Transaksi Keseluruhan"
      subtitle={`Ruang kerja: ${workspaceName || 'Keuangan Aktif'}`}
      maxWidth="md"
    >
      <div className="space-y-4">
        <div className="rounded-[16px] border border-rose-500/25 bg-[var(--fh-coral-soft)] p-3.5 flex items-start gap-3">
          <AlertTriangle
            className="h-5 w-5 text-[var(--fh-coral)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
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

        {loadingInfo ? (
          <div
            className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3"
            aria-label="Menghitung seluruh riwayat transaksi ruang kerja"
          >
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="space-y-1.5 flex flex-col items-center">
                <div className="fh-skeleton h-3 w-14 rounded-[6px]" />
                <div className="fh-skeleton h-5 w-10 rounded-[8px]" />
              </div>
            ))}
          </div>
        ) : info ? (
          <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div>
              <p className="text-xs font-medium text-[var(--fh-text-secondary)]">Total Mutasi</p>
              <p className="mt-0.5 font-mono tabular-nums-strict text-base font-bold text-[var(--fh-text)]">
                {info.totalCount}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-[var(--fh-text-secondary)]">Disetujui</p>
              <p className="mt-0.5 font-mono tabular-nums-strict text-base font-bold text-[var(--fh-mint)]">
                {info.approvedCount}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-[var(--fh-text-secondary)]">Menunggu</p>
              <p className="mt-0.5 font-mono tabular-nums-strict text-base font-bold text-[var(--fh-amber)]">
                {info.pendingCount}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-[var(--fh-text-secondary)]">Ditolak</p>
              <p className="mt-0.5 font-mono tabular-nums-strict text-base font-bold text-[var(--fh-coral)]">
                {info.rejectedCount}
              </p>
            </div>
          </div>
        ) : null}

        {error && (
          <div className="rounded-[16px] border border-rose-500/25 bg-[var(--fh-coral-soft)] px-3.5 py-2.5 text-xs text-[var(--fh-coral)]">
            {error}
          </div>
        )}

        {info && info.totalCount > 0 && (
          <>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--fh-text)]">
                Pengaturan Saldo Akun Setelah Dihapus
              </p>
              <div className="space-y-2">
                <div
                  className={`fh-press min-h-[48px] flex items-start gap-3 rounded-[16px] border p-3.5 transition-colors ${
                    revertBalances
                      ? 'border-[var(--fh-teal)] bg-[var(--fh-teal-soft)]'
                      : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] hover:bg-[var(--fh-surface-3)]/40'
                  }`}
                >
                  <input
                    id="clear-balance-revert"
                    type="radio"
                    name="clearAllBalanceMode"
                    checked={revertBalances}
                    onChange={() => onChangeRevertBalances(true)}
                    disabled={clearing}
                    className="mt-0.5 h-5 w-5 accent-[var(--fh-teal)] cursor-pointer shrink-0"
                  />
                  <label
                    htmlFor="clear-balance-revert"
                    className="text-xs space-y-0.5 cursor-pointer flex-1"
                  >
                    <span className="block font-semibold text-[var(--fh-text)]">
                      Kembalikan Saldo Akun (Disarankan)
                    </span>
                    <span className="block text-[var(--fh-text-secondary)]">
                      Membatalkan dampak semua transaksi disetujui sehingga saldo akun kembali ke
                      posisi awal sebelum transaksi dicatat.
                    </span>
                  </label>
                </div>

                <div
                  className={`fh-press min-h-[48px] flex items-start gap-3 rounded-[16px] border p-3.5 transition-colors ${
                    !revertBalances
                      ? 'border-[var(--fh-teal)] bg-[var(--fh-teal-soft)]'
                      : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] hover:bg-[var(--fh-surface-3)]/40'
                  }`}
                >
                  <input
                    id="clear-balance-keep"
                    type="radio"
                    name="clearAllBalanceMode"
                    checked={!revertBalances}
                    onChange={() => onChangeRevertBalances(false)}
                    disabled={clearing}
                    className="mt-0.5 h-5 w-5 accent-[var(--fh-teal)] cursor-pointer shrink-0"
                  />
                  <label
                    htmlFor="clear-balance-keep"
                    className="text-xs space-y-0.5 cursor-pointer flex-1"
                  >
                    <span className="block font-semibold text-[var(--fh-text)]">
                      Pertahankan Saldo Saat Ini
                    </span>
                    <span className="block text-[var(--fh-text-secondary)]">
                      Menghapus catatan riwayat transaksi saja tanpa mengubah angka saldo akun yang
                      tampil saat ini.
                    </span>
                  </label>
                </div>
              </div>
            </div>

            {canExportBackup && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-3.5 py-2.5">
                <span className="text-xs text-[var(--fh-text-secondary)]">
                  Ingin simpan salinan laporan dulu?
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={clearing}
                  onClick={onExportCsv}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Unduh CSV
                </Button>
              </div>
            )}

            <label className="min-h-[48px] flex items-center gap-3 rounded-[16px] border border-[var(--fh-border)] px-3.5 py-3 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmChecked}
                onChange={(e) => onChangeConfirmChecked(e.target.checked)}
                disabled={clearing}
                className="h-5 w-5 rounded accent-[var(--fh-coral)] shrink-0"
              />
              <span className="text-xs font-medium text-[var(--fh-text)]">
                Saya paham seluruh {info.totalCount} riwayat transaksi akan dihapus permanen.
              </span>
            </label>
          </>
        )}

        <div className="pt-1 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <Button type="button" variant="secondary" size="md" disabled={clearing} onClick={onClose}>
            Batal
          </Button>
          <Button
            type="button"
            variant="danger"
            size="md"
            disabled={clearing || loadingInfo || !info || info.totalCount === 0 || !confirmChecked}
            onClick={onConfirmClearAll}
          >
            {clearing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Menghapus...
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Ya, Hapus Semua Riwayat
              </>
            )}
          </Button>
        </div>
      </div>
    </ModalShell>
  );
}
