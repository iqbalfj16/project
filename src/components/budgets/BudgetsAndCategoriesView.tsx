import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  Eye,
  EyeOff,
  Pencil,
  PieChart,
  Plus,
  Sparkles,
  Wand2,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { subscribeSmartBudgetSettings } from '../../services/budgetSettingsService';
import type {
  Budget,
  BudgetPeriod,
  Category,
  CategoryType,
  SmartBudgetSettings,
  Transaction,
} from '../../types/finance';
import { computeBudgetProgress } from '../../utils/financialCalculations';
import { formatCompactIDR, formatIDR, getTodayISO } from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import { SmartBudgetModal } from './SmartBudgetModal';
import {
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
  PageHeader,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  StatTile,
  SurfaceCard,
} from '../ui/DesignSystem';

type BudgetPeriodFilter = 'ALL' | BudgetPeriod;
type CategoryFilter = 'ALL' | CategoryType;

const PERIOD_FILTER_OPTIONS: { value: BudgetPeriodFilter; label: string }[] = [
  { value: 'ALL', label: 'Semua Periode' },
  { value: 'MONTHLY', label: 'Bulanan' },
  { value: 'ANNUAL', label: 'Tahunan' },
];

const CATEGORY_FILTER_OPTIONS: { value: CategoryFilter; label: string }[] = [
  { value: 'ALL', label: 'Semua' },
  { value: 'EXPENSE', label: 'Pengeluaran' },
  { value: 'INCOME', label: 'Pemasukan' },
];

export function BudgetsAndCategoriesView() {
  const { firebaseUser } = useAuth();
  const {
    activeWorkspaceId,
    categories,
    budgets,
    transactions,
    txMutationVersion,
    fetchPeriodTransactions,
    canManageFinance,
    addCategory,
    editCategory,
    seedDefaultCategories,
    addBudget,
    editBudget,
  } = useWorkspace();
  const { showToast } = useToast();

  const [yearTxs, setYearTxs] = useState<Transaction[] | null>(null);
  const [smartBudgetSettings, setSmartBudgetSettings] =
    useState<SmartBudgetSettings | null>(null);
  const [smartBudgetOpen, setSmartBudgetOpen] = useState(false);

  useEffect(() => {
    if (!firebaseUser?.uid || !firebaseUser.emailVerified) {
      setSmartBudgetSettings(null);
      return;
    }
    return subscribeSmartBudgetSettings(
      firebaseUser.uid,
      (data) => setSmartBudgetSettings(data),
      () => setSmartBudgetSettings(null)
    );
  }, [firebaseUser?.uid, firebaseUser?.emailVerified]);

  useEffect(() => {
    if (!activeWorkspaceId) {
      setYearTxs(null);
      return;
    }
    let cancelled = false;
    const today = getTodayISO();
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const yearEnd = `${today.slice(0, 4)}-12-31`;

    void fetchPeriodTransactions(yearStart, yearEnd)
      .then((list) => {
        if (!cancelled) setYearTxs(list);
      })
      .catch(() => {
        if (!cancelled) setYearTxs(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeWorkspaceId, txMutationVersion, fetchPeriodTransactions]);

  // Category state
  const [catFilter, setCatFilter] = useState<CategoryFilter>('ALL');
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('EXPENSE');
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatType, setEditCatType] = useState<CategoryType>('EXPENSE');
  const [editCatColor, setEditCatColor] = useState('#3B82F6');

  // Budget state
  const [periodFilter, setPeriodFilter] = useState<BudgetPeriodFilter>('ALL');
  const [budgetCategoryId, setBudgetCategoryId] = useState('');
  const [budgetPeriod, setBudgetPeriod] = useState<BudgetPeriod>('MONTHLY');
  const [allocatedAmount, setAllocatedAmount] = useState('');
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [editBudgetPeriod, setEditBudgetPeriod] = useState<BudgetPeriod>('MONTHLY');
  const [editBudgetAmount, setEditBudgetAmount] = useState('');
  const [archiveBudgetTarget, setArchiveBudgetTarget] = useState<Budget | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.isActive && c.type === 'EXPENSE'),
    [categories]
  );

  const activeCategories = useMemo(
    () =>
      categories.filter((c) => c.isActive && (catFilter === 'ALL' || c.type === catFilter)),
    [categories, catFilter]
  );
  const inactiveCategories = useMemo(
    () =>
      categories.filter((c) => !c.isActive && (catFilter === 'ALL' || c.type === catFilter)),
    [categories, catFilter]
  );

  const budgetCards = useMemo(() => {
    const sourceTxs = yearTxs ?? transactions;
    return computeBudgetProgress(budgets, sourceTxs, getTodayISO());
  }, [budgets, yearTxs, transactions]);

  const displayedBudgets = useMemo(
    () =>
      budgetCards.filter((b) => periodFilter === 'ALL' || b.period === periodFilter),
    [budgetCards, periodFilter]
  );

  const budgetTotals = useMemo(() => {
    const totalAllocated = displayedBudgets.reduce((s, b) => s + Number(b.allocatedAmount || 0), 0);
    const totalUsed = displayedBudgets.reduce((s, b) => s + b.used, 0);
    const totalRemaining = totalAllocated - totalUsed;
    const warningCount = displayedBudgets.filter((b) => b.rawPct >= 80).length;
    return { totalAllocated, totalUsed, totalRemaining, warningCount };
  }, [displayedBudgets]);

  const handleSeedCategories = async () => {
    if (submitting) return;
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
    if (submitting) return;
    setSubmitting(true);
    try {
      await addCategory({ name: catName, type: catType, color: '#3B82F6' });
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
    setEditCatColor(cat.color || '#3B82F6');
  };

  const handleSaveCategoryEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingCat || submitting) return;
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
    if (submitting) return;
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
    if (submitting) return;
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
      setBudgetCategoryId('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan anggaran.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditBudget = (b: Budget) => {
    setEditingBudget(b);
    setEditBudgetPeriod(b.period);
    setEditBudgetAmount(String(b.allocatedAmount));
  };

  const handleSaveBudgetEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingBudget || submitting) return;
    setSubmitting(true);
    try {
      await editBudget(editingBudget, {
        period: editBudgetPeriod,
        allocatedAmount: Number(editBudgetAmount),
      });
      showToast(`Anggaran "${editingBudget.categoryName}" berhasil diperbarui.`, 'success');
      setEditingBudget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui anggaran.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmArchiveBudget = async () => {
    if (!archiveBudgetTarget || submitting) return;
    setSubmitting(true);
    try {
      await editBudget(archiveBudgetTarget, { status: 'ARCHIVED' });
      showToast(`Anggaran "${archiveBudgetTarget.categoryName}" telah diarsipkan.`, 'success');
      setArchiveBudgetTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengarsipkan anggaran.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageHeader
        title="Anggaran & Kategori"
        subtitle="Atur batas pengeluaran per kategori, pantau realisasi berjalan, dan kelola kategori kustom"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setSmartBudgetOpen(true)}
            >
              <Wand2 className="h-4 w-4" />
              {smartBudgetSettings ? 'Atur Ulang Smart Budget' : 'Buka Smart Budget'}
            </Button>
            {canManageFinance && categories.length === 0 && (
              <Button
                type="button"
                variant="emerald"
                size="sm"
                disabled={submitting}
                onClick={() => void handleSeedCategories()}
              >
                <Sparkles className="h-4 w-4" />
                Isi Kategori Standar Indonesia
              </Button>
            )}
          </div>
        }
      />

      {/* Smart Budget Overview Card */}
      <SurfaceCard className="border-blue-500/25 bg-[var(--fh-surface-2)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-[var(--fh-accent)]">
              <Wand2 className="h-4 w-4" />
              <span>Smart Budget · Pembagian 3 Toples</span>
            </div>
            {smartBudgetSettings ? (
              <>
                <p className="text-sm font-bold text-[var(--fh-text)]">
                  Gaji {formatIDR(smartBudgetSettings.monthlyNetSalary)} ·{' '}
                  <span className="font-mono text-[var(--fh-accent)]">
                    {smartBudgetSettings.needsPct}/{smartBudgetSettings.wantsPct}/
                    {smartBudgetSettings.savingsPct}
                  </span>
                </p>
                <p className="text-xs text-[var(--fh-text-muted)]">
                  Target:{' '}
                  <strong className="text-[var(--fh-text-secondary)]">
                    {smartBudgetSettings.targetType === 'NONE'
                      ? 'Tabungan Umum'
                      : `${smartBudgetSettings.targetName} (${formatCompactIDR(
                          smartBudgetSettings.targetGoalAmount
                        )})`}
                  </strong>{' '}
                  · {smartBudgetSettings.categoryLimits.filter((c) => c.enabled).length}{' '}
                  kategori terencana
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-[var(--fh-text)]">
                  Bagi gaji bulanan otomatis ke Kebutuhan, Keinginan & Tabungan
                </p>
                <p className="text-xs text-[var(--fh-text-muted)]">
                  Panduan 5 langkah (Gaji → Sortir → Bagi → Target → Struk) untuk langsung memasang batas anggaran per kategori.
                </p>
              </>
            )}
          </div>
          <Button
            type="button"
            variant={smartBudgetSettings ? 'secondary' : 'primary'}
            size="sm"
            onClick={() => setSmartBudgetOpen(true)}
            className="shrink-0"
          >
            <Wand2 className="h-3.5 w-3.5" />
            {smartBudgetSettings ? 'Ubah Rencana' : 'Mulai Smart Budget'}
          </Button>
        </div>
      </SurfaceCard>

      {/* Budget KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile
          label="Total Alokasi"
          value={formatIDR(budgetTotals.totalAllocated)}
          tone="electric"
          caption={`${displayedBudgets.length} pos aktif`}
          icon={<PieChart className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatTile
          label="Realisasi Terpakai"
          value={formatIDR(budgetTotals.totalUsed)}
          tone="negative"
          caption="Transaksi pengeluaran disetujui"
          icon={<Wallet className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatTile
          label="Sisa Anggaran"
          value={formatIDR(budgetTotals.totalRemaining)}
          tone={budgetTotals.totalRemaining < 0 ? 'negative' : 'positive'}
          caption={budgetTotals.totalRemaining < 0 ? 'Melebihi total alokasi' : 'Masih tersedia'}
          icon={<Wallet className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatTile
          label="Perlu Perhatian"
          value={`${budgetTotals.warningCount} pos`}
          tone={budgetTotals.warningCount > 0 ? 'warning' : 'default'}
          caption="Pemakaian ≥ 80% batas"
          icon={<AlertTriangle className="h-4 w-4" strokeWidth={1.75} />}
        />
      </div>

      {/* Budgets Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
              Pos Anggaran Aktif ({displayedBudgets.length})
            </h2>
            <SegmentedControl
              ariaLabel="Filter periode anggaran"
              options={PERIOD_FILTER_OPTIONS}
              value={periodFilter}
              onChange={setPeriodFilter}
            />
          </div>

          {displayedBudgets.length === 0 ? (
            <SurfaceCard>
              <EmptyState
                icon={<PieChart className="h-5 w-5" />}
                title="Belum ada pos anggaran aktif"
                description="Gunakan formulir di samping untuk menetapkan batas pengeluaran bulanan atau tahunan."
              />
            </SurfaceCard>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {displayedBudgets.map((b) => {
                const statusTone = b.over ? 'coral' : b.rawPct >= 80 ? 'amber' : 'mint';
                const statusLabel = b.over ? 'Melebihi' : b.rawPct >= 80 ? 'Waspada' : 'Aman';

                return (
                  <SurfaceCard key={b.id} interactive>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-bold text-[var(--fh-text)] truncate">
                          {b.categoryName}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--fh-text-muted)]">
                          <span>{b.period === 'MONTHLY' ? 'Bulanan' : 'Tahunan'}</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums-strict">{b.rawPct}% terpakai</span>
                          <Chip size="sm" tone={statusTone}>
                            {statusLabel}
                          </Chip>
                        </div>
                      </div>
                      {canManageFinance && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditBudget(b)}
                            aria-label={`Edit anggaran ${b.categoryName}`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setArchiveBudgetTarget(b)}
                            aria-label={`Arsipkan anggaran ${b.categoryName}`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-amber)] hover:bg-[var(--fh-amber-soft)] cursor-pointer"
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="mt-3.5">
                      <ProgressBar
                        progress={b.pct}
                        tone={statusTone}
                        label={`Pemakaian anggaran ${b.categoryName}`}
                      />
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--fh-text-muted)]">
                        Terpakai:{' '}
                        <strong className="font-mono tabular-nums-strict text-[var(--fh-text)]">
                          {formatIDR(b.used)}
                        </strong>
                      </span>
                      <span
                        className={`font-mono tabular-nums-strict font-semibold text-right ${
                          b.over ? 'text-[var(--fh-coral)]' : 'text-[var(--fh-mint)]'
                        }`}
                      >
                        {b.over
                          ? `Lewat ${formatIDR(Math.abs(b.remaining))}`
                          : `Sisa ${formatIDR(b.remaining)}`}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-mono tabular-nums-strict text-[var(--fh-text-muted)]">
                      Batas Alokasi: {formatIDR(b.allocatedAmount)}
                    </p>
                  </SurfaceCard>
                );
              })}
            </div>
          )}
        </div>

        {canManageFinance && (
          <SurfaceCard className="h-fit">
            <form onSubmit={handleAddBudget} className="space-y-4">
              <SectionHeader
                title="Tetapkan Anggaran Baru"
                subtitle="Pilih kategori pengeluaran & batas nominal"
              />
              <div>
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                  Kategori Pengeluaran
                </label>
                <select
                  required
                  value={budgetCategoryId}
                  onChange={(e) => setBudgetCategoryId(e.target.value)}
                  className={FH_SELECT_CLASS}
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
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                  Periode
                </label>
                <select
                  value={budgetPeriod}
                  onChange={(e) => setBudgetPeriod(e.target.value as BudgetPeriod)}
                  className={FH_SELECT_CLASS}
                >
                  <option value="MONTHLY">Bulanan</option>
                  <option value="ANNUAL">Tahunan</option>
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-[var(--fh-text-secondary)]">
                    Alokasi Anggaran (IDR)
                  </label>
                  {Number(allocatedAmount) > 0 && (
                    <span className="text-[11px] font-mono text-[var(--fh-mint)]">
                      {formatCompactIDR(Number(allocatedAmount))}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  required
                  value={allocatedAmount}
                  onChange={(e) => setAllocatedAmount(e.target.value)}
                  placeholder="2000000"
                  className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict`}
                />
              </div>
              <Button
                type="submit"
                disabled={submitting || expenseCategories.length === 0}
                className="w-full"
              >
                <Plus className="h-4 w-4" />
                {submitting ? 'Menyimpan...' : 'Simpan Anggaran'}
              </Button>
            </form>
          </SurfaceCard>
        )}
      </div>

      {/* Categories Section */}
      <SurfaceCard className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-2">
            <div>
              <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
                Kategori Aktif ({activeCategories.length})
              </h2>
              <p className="text-xs text-[var(--fh-text-muted)]">
                Edit atau nonaktifkan kategori kustom tanpa menghapus riwayat transaksi lama
              </p>
            </div>
            <SegmentedControl
              ariaLabel="Filter jenis kategori"
              options={CATEGORY_FILTER_OPTIONS}
              value={catFilter}
              onChange={setCatFilter}
            />
          </div>

          {canManageFinance && (
            <form
              onSubmit={handleAddCategory}
              className="flex flex-col sm:flex-row sm:items-center gap-2"
            >
              <input
                type="text"
                required
                maxLength={60}
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Nama kategori baru"
                className={`${FH_INPUT_CLASS} sm:w-48 text-xs`}
              />
              <select
                value={catType}
                onChange={(e) => setCatType(e.target.value as CategoryType)}
                className={`${FH_SELECT_CLASS} sm:w-36 text-xs`}
              >
                <option value="EXPENSE">Pengeluaran</option>
                <option value="INCOME">Pemasukan</option>
              </select>
              <Button type="submit" size="sm" disabled={submitting}>
                <Plus className="h-3.5 w-3.5" />
                Tambah
              </Button>
            </form>
          )}
        </div>

        {activeCategories.length === 0 ? (
          <EmptyState
            title="Belum ada kategori aktif"
            description='Klik "Isi Kategori Standar Indonesia" atau tambahkan kategori kustom baru.'
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {activeCategories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/60 px-3.5 py-2.5 gap-2 hover:border-[var(--fh-border-strong)] transition-colors"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <span
                    className="h-3 w-3 rounded-[4px] shrink-0"
                    style={{ backgroundColor: cat.color || '#3B82F6' }}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--fh-text)] truncate">
                      {cat.name}
                    </p>
                    <p
                      className={`text-[11px] font-semibold ${
                        cat.type === 'INCOME'
                          ? 'text-[var(--fh-mint)]'
                          : 'text-[var(--fh-text-muted)]'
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
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleToggleCategoryActive(cat)}
                      aria-label={`Nonaktifkan kategori ${cat.name}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-amber)] hover:bg-[var(--fh-amber-soft)] cursor-pointer"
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
          <div className="pt-4 border-t border-[var(--fh-border)]">
            <h3 className="text-xs font-semibold text-[var(--fh-text-muted)] mb-3">
              Kategori Dinonaktifkan ({inactiveCategories.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {inactiveCategories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between rounded-[14px] border border-dashed border-[var(--fh-border-strong)] px-3.5 py-2 opacity-75"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--fh-text-muted)] truncate">
                      {cat.name}
                    </p>
                  </div>
                  {canManageFinance && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleToggleCategoryActive(cat)}
                      className="min-h-[36px] inline-flex items-center gap-1 rounded-[10px] px-2.5 text-[11px] font-semibold text-[var(--fh-mint)] hover:bg-[var(--fh-mint-soft)] cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Aktifkan
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </SurfaceCard>

      {/* Edit Budget Modal */}
      <ModalShell
        open={Boolean(editingBudget)}
        onClose={() => setEditingBudget(null)}
        title={editingBudget ? `Edit Anggaran · ${editingBudget.categoryName}` : 'Edit Anggaran'}
        maxWidth="sm"
      >
        <form onSubmit={handleSaveBudgetEdit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
              Periode
            </label>
            <select
              value={editBudgetPeriod}
              onChange={(e) => setEditBudgetPeriod(e.target.value as BudgetPeriod)}
              className={FH_SELECT_CLASS}
            >
              <option value="MONTHLY">Bulanan</option>
              <option value="ANNUAL">Tahunan</option>
            </select>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)]">
                Alokasi Anggaran (IDR)
              </label>
              {Number(editBudgetAmount) >= 0 && (
                <span className="text-[11px] font-mono text-[var(--fh-mint)]">
                  {formatIDR(Number(editBudgetAmount) || 0)}
                </span>
              )}
            </div>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              required
              value={editBudgetAmount}
              onChange={(e) => setEditBudgetAmount(e.target.value)}
              className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict`}
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setEditingBudget(null)}
            >
              Batal
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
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
            ? `Anggaran untuk kategori "${archiveBudgetTarget.categoryName}" akan diarsipkan dari pemantauan aktif. Anda tetap dapat membuat anggaran baru untuk kategori tersebut kapan saja.`
            : ''
        }
        confirmLabel="Ya, Arsipkan"
        cancelLabel="Batal"
        variant="primary"
        loading={submitting}
        onCancel={() => setArchiveBudgetTarget(null)}
        onConfirm={handleConfirmArchiveBudget}
      />

      {/* Edit Category Modal */}
      <ModalShell
        open={Boolean(editingCat)}
        onClose={() => setEditingCat(null)}
        title="Edit Kategori"
        maxWidth="sm"
      >
        <form onSubmit={handleSaveCategoryEdit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
              Nama Kategori
            </label>
            <input
              type="text"
              required
              maxLength={60}
              value={editCatName}
              onChange={(e) => setEditCatName(e.target.value)}
              className={FH_INPUT_CLASS}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                Jenis
              </label>
              <select
                value={editCatType}
                onChange={(e) => setEditCatType(e.target.value as CategoryType)}
                className={FH_SELECT_CLASS}
              >
                <option value="EXPENSE">Pengeluaran</option>
                <option value="INCOME">Pemasukan</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                Warna Penanda
              </label>
              <input
                type="color"
                value={editCatColor}
                onChange={(e) => setEditCatColor(e.target.value)}
                className="w-full h-[44px] rounded-[14px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-1 cursor-pointer"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setEditingCat(null)}
            >
              Batal
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </form>
      </ModalShell>

      <SmartBudgetModal
        open={smartBudgetOpen}
        onClose={() => setSmartBudgetOpen(false)}
        initialSettings={smartBudgetSettings}
      />
    </div>
  );
}
