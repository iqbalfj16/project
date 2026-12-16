import type { FormEvent } from 'react';
import type { Budget, BudgetPeriod, Category, CategoryType } from '../../types/finance';
import { CATEGORY_COLOR_PRESETS, CATEGORY_ICON_PRESETS } from '../../utils/categoryVisuals';
import { formatIDR } from '../../utils/formatters';
import {
  Button,
  ConfirmDialog,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
} from '../ui/DesignSystem';

interface BudgetAndCategoryModalsProps {
  editingBudget: Budget | null;
  onCloseEditingBudget: () => void;
  editBudgetPeriod: BudgetPeriod;
  onChangeEditBudgetPeriod: (period: BudgetPeriod) => void;
  editBudgetAmount: string;
  onChangeEditBudgetAmount: (amount: string) => void;
  onSubmitBudgetEdit: (e: FormEvent) => void;

  archiveBudgetTarget: Budget | null;
  onCancelArchiveBudget: () => void;
  onConfirmArchiveBudget: () => void;

  deleteBudgetTarget: Budget | null;
  onCancelDeleteBudget: () => void;
  onConfirmDeleteBudget: () => void;

  editingCat: Category | null;
  onCloseEditingCat: () => void;
  editCatIcon: string;
  onChangeEditCatIcon: (icon: string) => void;
  editCatName: string;
  onChangeEditCatName: (name: string) => void;
  editCatType: CategoryType;
  onChangeEditCatType: (type: CategoryType) => void;
  editCatColor: string;
  onChangeEditCatColor: (color: string) => void;
  onSubmitCategoryEdit: (e: FormEvent) => void;

  deleteCatTarget: Category | null;
  inspectingCatDelete: boolean;
  deleteCatImpact: { linkedTransactionCount: number; linkedBudgetCount: number } | null;
  onCancelDeleteCat: () => void;
  onConfirmDeleteCat: () => void;

  submitting: boolean;
}

export function BudgetAndCategoryModals({
  editingBudget,
  onCloseEditingBudget,
  editBudgetPeriod,
  onChangeEditBudgetPeriod,
  editBudgetAmount,
  onChangeEditBudgetAmount,
  onSubmitBudgetEdit,
  archiveBudgetTarget,
  onCancelArchiveBudget,
  onConfirmArchiveBudget,
  deleteBudgetTarget,
  onCancelDeleteBudget,
  onConfirmDeleteBudget,
  editingCat,
  onCloseEditingCat,
  editCatIcon,
  onChangeEditCatIcon,
  editCatName,
  onChangeEditCatName,
  editCatType,
  onChangeEditCatType,
  editCatColor,
  onChangeEditCatColor,
  onSubmitCategoryEdit,
  deleteCatTarget,
  inspectingCatDelete,
  deleteCatImpact,
  onCancelDeleteCat,
  onConfirmDeleteCat,
  submitting,
}: BudgetAndCategoryModalsProps) {
  return (
    <>
      {/* Edit Budget Modal */}
      <ModalShell
        open={Boolean(editingBudget)}
        onClose={onCloseEditingBudget}
        title={editingBudget ? `Edit Kantong · ${editingBudget.categoryName}` : 'Edit Anggaran'}
        maxWidth="sm"
      >
        <form onSubmit={onSubmitBudgetEdit} className="space-y-4">
          <div>
            <label
              htmlFor="edit-budget-period"
              className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
            >
              Periode
            </label>
            <select
              id="edit-budget-period"
              value={editBudgetPeriod}
              onChange={(e) => onChangeEditBudgetPeriod(e.target.value as BudgetPeriod)}
              className={FH_SELECT_CLASS}
            >
              <option value="MONTHLY">Bulanan</option>
              <option value="ANNUAL">Tahunan</option>
            </select>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="edit-budget-amount"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)]"
              >
                Alokasi Anggaran (IDR)
              </label>
              {Number(editBudgetAmount) >= 0 && (
                <span className="text-xs font-mono tabular-nums-strict font-semibold text-[var(--fh-mint)]">
                  {formatIDR(Number(editBudgetAmount) || 0)}
                </span>
              )}
            </div>
            <input
              id="edit-budget-amount"
              type="number"
              inputMode="numeric"
              min={0}
              required
              value={editBudgetAmount}
              onChange={(e) => onChangeEditBudgetAmount(e.target.value)}
              className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict`}
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="secondary" size="md" onClick={onCloseEditingBudget}>
              Batal
            </Button>
            <Button type="submit" size="md" disabled={submitting}>
              {submitting ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </form>
      </ModalShell>

      {/* Archive Budget Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(archiveBudgetTarget)}
        title="Arsipkan Pos Anggaran?"
        description={
          archiveBudgetTarget
            ? `Anggaran untuk kategori "${archiveBudgetTarget.categoryName}" akan dipindahkan ke arsip. Anda dapat mengaktifkannya kembali atau menghapusnya kapan saja.`
            : ''
        }
        confirmLabel="Ya, Arsipkan"
        cancelLabel="Batal"
        variant="primary"
        loading={submitting}
        onCancel={onCancelArchiveBudget}
        onConfirm={onConfirmArchiveBudget}
      />

      {/* Delete Budget Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteBudgetTarget)}
        title="Hapus Pos Anggaran Permanen?"
        description={
          deleteBudgetTarget
            ? `Pos anggaran "${deleteBudgetTarget.categoryName}" (${formatIDR(
                deleteBudgetTarget.allocatedAmount
              )}) akan dihapus permanen. Catatan transaksi Anda tetap tersimpan utuh.`
            : ''
        }
        confirmLabel="Ya, Hapus Anggaran"
        cancelLabel="Batal"
        variant="danger"
        loading={submitting}
        onCancel={onCancelDeleteBudget}
        onConfirm={onConfirmDeleteBudget}
      />

      {/* Edit Category Modal (Name, Type, Icon/Emoji Picker, Color) */}
      <ModalShell
        open={Boolean(editingCat)}
        onClose={onCloseEditingCat}
        title="Edit Kategori"
        subtitle="Sesuaikan nama, ikon, dan warna kantong kategori"
        maxWidth="sm"
      >
        <form onSubmit={onSubmitCategoryEdit} className="space-y-4">
          <div>
            <label
              htmlFor="edit-cat-name"
              className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
            >
              Ikon &amp; Nama Kategori
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={8}
                value={editCatIcon}
                onChange={(e) => onChangeEditCatIcon(e.target.value)}
                aria-label="Ikon kategori"
                className="min-h-[48px] w-14 text-center text-lg rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)] shrink-0"
              />
              <input
                id="edit-cat-name"
                type="text"
                required
                maxLength={60}
                value={editCatName}
                onChange={(e) => onChangeEditCatName(e.target.value)}
                className={FH_INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <p className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5">
              Pilih Ikon Cepat
            </p>
            <div className="grid grid-cols-6 gap-1.5">
              {CATEGORY_ICON_PRESETS.map((preset) => (
                <button
                  key={preset.emoji}
                  type="button"
                  onClick={() => onChangeEditCatIcon(preset.emoji)}
                  aria-label={`Pilih ikon ${preset.label}`}
                  title={preset.label}
                  className={`min-h-[48px] rounded-[12px] border text-base flex items-center justify-center cursor-pointer transition-all ${
                    editCatIcon === preset.emoji
                      ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                      : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] hover:border-[var(--fh-border-strong)]'
                  }`}
                >
                  {preset.emoji}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-cat-type"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
              >
                Jenis
              </label>
              <select
                id="edit-cat-type"
                value={editCatType}
                onChange={(e) => onChangeEditCatType(e.target.value as CategoryType)}
                className={FH_SELECT_CLASS}
              >
                <option value="EXPENSE">Pengeluaran</option>
                <option value="INCOME">Pemasukan</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="edit-cat-color"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
              >
                Warna Kantong
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="edit-cat-color"
                  type="color"
                  value={editCatColor}
                  onChange={(e) => onChangeEditCatColor(e.target.value)}
                  className="w-12 min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-1 cursor-pointer shrink-0"
                />
                <div className="flex flex-wrap gap-1.5">
                  {CATEGORY_COLOR_PRESETS.slice(0, 6).map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onChangeEditCatColor(hex)}
                      style={{ backgroundColor: hex }}
                      aria-label={`Pilih warna ${hex}`}
                      className={`min-h-[48px] min-w-[48px] rounded-[12px] cursor-pointer ${
                        editCatColor.toLowerCase() === hex.toLowerCase()
                          ? 'ring-2 ring-offset-2 ring-[var(--fh-accent)]'
                          : ''
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="secondary" size="md" onClick={onCloseEditingCat}>
              Batal
            </Button>
            <Button type="submit" size="md" disabled={submitting}>
              {submitting ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </form>
      </ModalShell>

      {/* Delete Category Permanent Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteCatTarget)}
        title="Hapus Kategori Permanen?"
        description={
          deleteCatTarget
            ? inspectingCatDelete
              ? `Memeriksa riwayat yang terhubung dengan kategori "${deleteCatTarget.name}"...`
              : `Kategori "${deleteCatTarget.name}" akan dihapus permanen.${
                  deleteCatImpact && deleteCatImpact.linkedBudgetCount > 0
                    ? ` Sebanyak ${deleteCatImpact.linkedBudgetCount} pos anggaran terkait juga akan ikut dihapus.`
                    : ''
                }${
                  deleteCatImpact && deleteCatImpact.linkedTransactionCount > 0
                    ? ` Terdapat ${deleteCatImpact.linkedTransactionCount} transaksi lama dengan kategori ini — seluruh riwayat transaksi & saldo akun Anda tetap aman.`
                    : ' Seluruh riwayat transaksi lama tetap aman.'
                }`
            : ''
        }
        confirmLabel="Ya, Hapus Permanen"
        cancelLabel="Batal"
        variant="danger"
        loading={submitting || inspectingCatDelete}
        onCancel={onCancelDeleteCat}
        onConfirm={onConfirmDeleteCat}
      />
    </>
  );
}
