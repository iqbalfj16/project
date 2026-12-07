import { useMemo, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Pencil, Plus, Sparkles, X } from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { BudgetPeriod, Category, CategoryType } from '../../types/finance';
import { formatIDR, getTodayISO } from '../../utils/formatters';
import { useToast } from '../ToastProvider';

export function BudgetsAndCategoriesView() {
  const {
    categories,
    budgets,
    transactions,
    canManageFinance,
    addCategory,
    editCategory,
    seedDefaultCategories,
    addBudget,
  } = useWorkspace();
  const { showToast } = useToast();

  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('EXPENSE');
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatType, setEditCatType] = useState<CategoryType>('EXPENSE');
  const [editCatColor, setEditCatColor] = useState('#14213D');

  const [budgetCategoryId, setBudgetCategoryId] = useState('');
  const [budgetPeriod, setBudgetPeriod] = useState<BudgetPeriod>('MONTHLY');
  const [allocatedAmount, setAllocatedAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.isActive && c.type === 'EXPENSE'),
    [categories]
  );

  const activeCategories = useMemo(() => categories.filter((c) => c.isActive), [categories]);
  const inactiveCategories = useMemo(() => categories.filter((c) => !c.isActive), [categories]);

  const budgetCards = useMemo(() => {
    const currentMonth = getTodayISO().slice(0, 7);
    const currentYear = getTodayISO().slice(0, 4);
    return budgets
      .filter((b) => b.status === 'ACTIVE')
      .map((b) => {
        const used = transactions
          .filter(
            (tx) =>
              tx.approvalStatus === 'APPROVED' &&
              tx.type === 'EXPENSE' &&
              tx.categoryId === b.categoryId &&
              (b.period === 'MONTHLY'
                ? tx.transactionDate.startsWith(currentMonth)
                : tx.transactionDate.startsWith(currentYear))
          )
          .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
        const remaining = b.allocatedAmount - used;
        const pct =
          b.allocatedAmount > 0 ? Math.min(100, Math.round((used / b.allocatedAmount) * 100)) : 0;
        return { ...b, used, remaining, pct, over: remaining < 0 };
      });
  }, [budgets, transactions]);

  const handleSeedCategories = async () => {
    setSubmitting(true);
    try {
      await seedDefaultCategories();
      showToast('Kategori standar Indonesia berhasil ditambahkan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambah kategori standar.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await addCategory({ name: catName, type: catType, color: '#14213D' });
      showToast(`Kategori "${catName}" berhasil dibuat.`, 'success');
      setCatName('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat kategori.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditCategory = (cat: Category) => {
    setEditingCat(cat);
    setEditCatName(cat.name);
    setEditCatType(cat.type);
    setEditCatColor(cat.color || '#14213D');
  };

  const handleSaveCategoryEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingCat) return;
    setSubmitting(true);
    try {
      await editCategory(editingCat, {
        name: editCatName,
        type: editCatType,
        color: editCatColor,
      });
      showToast(`Kategori "${editCatName}" berhasil diperbarui.`, 'success');
      setEditingCat(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui kategori.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleCategoryActive = async (cat: Category) => {
    setSubmitting(true);
    try {
      await editCategory(cat, { isActive: !cat.isActive });
      showToast(
        cat.isActive
          ? `Kategori "${cat.name}" dinonaktifkan.`
          : `Kategori "${cat.name}" diaktifkan kembali.`,
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status kategori.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddBudget = async (e: FormEvent) => {
    e.preventDefault();
    const cat = expenseCategories.find((c) => c.id === budgetCategoryId);
    if (!cat) {
      showToast('Pilih kategori pengeluaran terlebih dahulu.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await addBudget({
        categoryId: cat.id,
        categoryName: cat.name,
        period: budgetPeriod,
        allocatedAmount: Number(allocatedAmount) || 0,
      });
      showToast(`Anggaran untuk "${cat.name}" berhasil ditetapkan.`, 'success');
      setAllocatedAmount('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan anggaran.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Anggaran &amp; Kategori
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Alokasi batas pengeluaran per pos kategori dan pengelolaan kategori kustom
          </p>
        </div>
        {canManageFinance && categories.length === 0 && (
          <button
            type="button"
            disabled={submitting}
            onClick={handleSeedCategories}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-[#16A36A] px-4 text-xs font-semibold text-white cursor-pointer"
          >
            <Sparkles className="h-4 w-4" />
            Isi Kategori Standar Indonesia
          </button>
        )}
      </div>

      {/* Budgets Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Pos Anggaran Aktif
          </h2>
          {budgetCards.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Belum ada pos anggaran ditetapkan
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Gunakan formulir di samping untuk menetapkan batas anggaran bulanan atau tahunan.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {budgetCards.map((b) => (
                <div
                  key={b.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {b.categoryName}
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {b.period === 'MONTHLY' ? 'Bulanan' : 'Tahunan'}
                    </span>
                  </div>
                  <div className="mt-3 h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        b.over ? 'bg-red-600' : b.pct >= 80 ? 'bg-amber-500' : 'bg-[#16A36A]'
                      }`}
                      style={{ width: `${b.pct}%` }}
                    />
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      Terpakai:{' '}
                      <strong className="font-mono tabular-nums-strict text-slate-900 dark:text-slate-100">
                        {formatIDR(b.used)}
                      </strong>
                    </span>
                    <span
                      className={`font-mono tabular-nums-strict font-semibold ${
                        b.over ? 'text-red-600 dark:text-red-400' : 'text-[#16A36A]'
                      }`}
                    >
                      {b.over
                        ? `Melebihi ${formatIDR(Math.abs(b.remaining))}`
                        : `Sisa ${formatIDR(b.remaining)}`}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] font-mono tabular-nums-strict text-slate-400">
                    Batas: {formatIDR(b.allocatedAmount)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {canManageFinance && (
          <form
            onSubmit={handleAddBudget}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 h-fit"
          >
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Tetapkan Anggaran Baru
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Kategori Pengeluaran
              </label>
              <select
                required
                value={budgetCategoryId}
                onChange={(e) => setBudgetCategoryId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Pilih kategori</option>
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Periode
              </label>
              <select
                value={budgetPeriod}
                onChange={(e) => setBudgetPeriod(e.target.value as BudgetPeriod)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="MONTHLY">Bulanan</option>
                <option value="ANNUAL">Tahunan</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Alokasi Anggaran (IDR)
              </label>
              <input
                type="number"
                min={0}
                required
                value={allocatedAmount}
                onChange={(e) => setAllocatedAmount(e.target.value)}
                placeholder="2000000"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono tabular-nums-strict text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={submitting || expenseCategories.length === 0}
              className="w-full min-h-[42px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              Simpan Anggaran
            </button>
          </form>
        )}
      </div>

      {/* Categories Section */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Kategori Aktif ({activeCategories.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Edit atau nonaktifkan kategori kustom tanpa menghapus riwayat transaksi lama
            </p>
          </div>
          {canManageFinance && (
            <form onSubmit={handleAddCategory} className="flex flex-wrap gap-2">
              <input
                type="text"
                required
                maxLength={60}
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Nama kategori baru"
                className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-slate-100"
              />
              <select
                value={catType}
                onChange={(e) => setCatType(e.target.value as CategoryType)}
                className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="EXPENSE">Pengeluaran</option>
                <option value="INCOME">Pemasukan</option>
              </select>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-3.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah
              </button>
            </form>
          )}
        </div>

        {activeCategories.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Belum ada kategori aktif. Klik &ldquo;Isi Kategori Standar Indonesia&rdquo; atau tambahkan kategori kustom.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {activeCategories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 gap-2"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <span
                    className="h-3 w-3 rounded-sm shrink-0"
                    style={{ backgroundColor: cat.color || '#14213D' }}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                      {cat.name}
                    </p>
                    <p
                      className={`text-[11px] font-semibold ${
                        cat.type === 'INCOME' ? 'text-[#16A36A]' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {cat.type === 'INCOME' ? 'Pemasukan' : 'Pengeluaran'}
                    </p>
                  </div>
                </div>

                {canManageFinance && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditCategory(cat)}
                      aria-label={`Edit kategori ${cat.name}`}
                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleToggleCategoryActive(cat)}
                      aria-label={`Nonaktifkan kategori ${cat.name}`}
                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                    >
                      <EyeOff className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {inactiveCategories.length > 0 && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
              Kategori Dinonaktifkan ({inactiveCategories.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {inactiveCategories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between rounded-xl border border-dashed border-slate-200 dark:border-slate-800 px-3.5 py-2 opacity-70"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400 truncate">
                      {cat.name}
                    </p>
                  </div>
                  {canManageFinance && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleToggleCategoryActive(cat)}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-[#16A36A] hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                    >
                      <Eye className="h-3 w-3" />
                      Aktifkan
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Edit Category Modal */}
      {editingCat && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCategoryEdit}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Edit Kategori
              </h3>
              <button
                type="button"
                onClick={() => setEditingCat(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nama Kategori
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={editCatName}
                onChange={(e) => setEditCatName(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Jenis
                </label>
                <select
                  value={editCatType}
                  onChange={(e) => setEditCatType(e.target.value as CategoryType)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="EXPENSE">Pengeluaran</option>
                  <option value="INCOME">Pemasukan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Warna Penanda
                </label>
                <input
                  type="color"
                  value={editCatColor}
                  onChange={(e) => setEditCatColor(e.target.value)}
                  className="w-full h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-1 cursor-pointer"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingCat(null)}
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
    </div>
  );
}
