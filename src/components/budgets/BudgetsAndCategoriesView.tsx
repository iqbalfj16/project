import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Pencil,
  PieChart,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Target,
  Trash2,
  Wallet,
  Wand2,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import {
  applySmartBudgetLimitsToWorkspace,
  saveSmartBudgetSettings,
  subscribeSmartBudgetSettings,
} from '../../services/budgetSettingsService';
import type {
  AppPage,
  Budget,
  BudgetPeriod,
  Category,
  CategoryType,
  SmartBudgetJar,
  SmartBudgetSettings,
  Transaction,
} from '../../types/finance';
import {
  buildCategorySixMonthHistory,
  buildMonthlyBudgetCards,
  buildSmartBudgetJarUsage,
  buildSmartBudgetPlan,
  getMonthInfo,
  normalizeSmartBudgetRatios,
  shiftYearMonthKey,
  suggestCategoryJar,
  type MonthlyBudgetCardStats,
} from '../../utils/budgetTools';
import {
  CATEGORY_COLOR_PRESETS,
  CATEGORY_ICON_PRESETS,
  resolveCategoryEmoji,
} from '../../utils/categoryVisuals';
import { mergeAndDeduplicateTransactions } from '../../utils/financialCalculations';
import { formatCompactIDR, formatIDR, getTodayISO } from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import { SmartBudgetModal } from './SmartBudgetModal';
import {
  Button,
  Card,
  Chip,
  ConfirmDialog,
  EmptyState,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
  PageHeader,
  ProgressBar,
  ProgressRing,
  SectionHeader,
  SegmentedControl,
  StatTile,
  SurfaceCard,
} from '../ui/DesignSystem';

type BudgetPeriodFilter = 'ALL' | BudgetPeriod;
type CategoryFilter = 'ALL' | CategoryType;
type BudgetViewMode = 'grid' | 'list';

const HIDE_SMART_BUDGET_KEY = 'fh_hide_smart_budget_jars';

const PERIOD_FILTER_OPTIONS: { value: BudgetPeriodFilter; label: string }[] = [
  { value: 'ALL', label: 'Semua' },
  { value: 'MONTHLY', label: 'Bulanan' },
  { value: 'ANNUAL', label: 'Tahunan' },
];

const CATEGORY_FILTER_OPTIONS: { value: CategoryFilter; label: string }[] = [
  { value: 'ALL', label: 'Semua' },
  { value: 'EXPENSE', label: 'Pengeluaran' },
  { value: 'INCOME', label: 'Pemasukan' },
];

const JAR_TABS: readonly {
  id: SmartBudgetJar;
  label: string;
  shortDesc: string;
  accentText: string;
  activeBorder: string;
}[] = [
  {
    id: 'NEEDS',
    label: 'Kebutuhan',
    shortDesc: 'Pengeluaran pokok wajib tiap bulan',
    accentText: 'text-[#3B82F6]',
    activeBorder: 'border-blue-500/45 bg-[var(--fh-accent-soft)]',
  },
  {
    id: 'WANTS',
    label: 'Keinginan',
    shortDesc: 'Gaya hidup, hiburan & jajan fleksibel',
    accentText: 'text-indigo-400',
    activeBorder: 'border-indigo-500/45 bg-indigo-500/12',
  },
  {
    id: 'NON_SPENDING',
    label: 'Tabungan & Transfer',
    shortDesc: 'Pos tabungan, investasi & pindah dana',
    accentText: 'text-[var(--fh-mint)]',
    activeBorder: 'border-emerald-500/45 bg-[var(--fh-mint-soft)]',
  },
];

interface BudgetsAndCategoriesViewProps {
  onNavigate?: (page: AppPage) => void;
}

export function BudgetsAndCategoriesView({ onNavigate }: BudgetsAndCategoriesViewProps) {
  const { firebaseUser } = useAuth();
  const {
    activeWorkspaceId,
    categories,
    budgets,
    goals,
    transactions,
    txMutationVersion,
    fetchPeriodTransactions,
    canManageFinance,
    addCategory,
    editCategory,
    inspectCategoryRemoval,
    removeCategory,
    seedDefaultCategories,
    addBudget,
    editBudget,
    removeBudget,
  } = useWorkspace();
  const { showToast } = useToast();

  const currentUserDisplayName =
    firebaseUser?.displayName || firebaseUser?.email?.split('@')[0] || 'Pengguna';

  const todayISO = getTodayISO();
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => todayISO.slice(0, 7));
  const [historyTxs, setHistoryTxs] = useState<Transaction[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [smartBudgetSettings, setSmartBudgetSettings] =
    useState<SmartBudgetSettings | null>(null);
  const [smartBudgetOpen, setSmartBudgetOpen] = useState(false);
  const [hideSmartJars, setHideSmartJars] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(HIDE_SMART_BUDGET_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Per-Jar Editor modal state
  const [jarEditorOpen, setJarEditorOpen] = useState(false);
  const [jarEditorTab, setJarEditorTab] = useState<SmartBudgetJar>('NEEDS');
  const [jarDraftMap, setJarDraftMap] = useState<Record<string, SmartBudgetJar>>({});
  const [jarDraftSalary, setJarDraftSalary] = useState('');
  const [jarDraftNeedsPct, setJarDraftNeedsPct] = useState(50);
  const [jarDraftWantsPct, setJarDraftWantsPct] = useState(30);
  const [jarDraftSavingsPct, setJarDraftSavingsPct] = useState(20);
  const [jarSyncMonthlyBudgets, setJarSyncMonthlyBudgets] = useState(false);
  const [savingJarEditor, setSavingJarEditor] = useState(false);

  const [viewMode, setViewMode] = useState<BudgetViewMode>('grid');
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  const [showArchivedBudgets, setShowArchivedBudgets] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(HIDE_SMART_BUDGET_KEY, hideSmartJars ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [hideSmartJars]);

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

  const monthInfo = useMemo(
    () => getMonthInfo(selectedMonthKey, todayISO),
    [selectedMonthKey, todayISO]
  );

  const hasAnnualBudget = useMemo(
    () => budgets.some((b) => b.status === 'ACTIVE' && b.period === 'ANNUAL'),
    [budgets]
  );

  useEffect(() => {
    if (!activeWorkspaceId) {
      setHistoryTxs(null);
      setHistoryLoading(false);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);

    const sixMonthsStart = getMonthInfo(shiftYearMonthKey(selectedMonthKey, -5), todayISO).startISO;
    const selectedYear = selectedMonthKey.slice(0, 4);
    const yearStart = `${selectedYear}-01-01`;
    const yearEnd = `${selectedYear}-12-31`;

    const fetchStart = hasAnnualBudget && yearStart < sixMonthsStart ? yearStart : sixMonthsStart;
    const fetchEnd = hasAnnualBudget && yearEnd > monthInfo.endISO ? yearEnd : monthInfo.endISO;

    void fetchPeriodTransactions(fetchStart, fetchEnd)
      .then((list) => {
        if (!cancelled) setHistoryTxs(list);
      })
      .catch(() => {
        if (!cancelled) setHistoryTxs(null);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeWorkspaceId,
    selectedMonthKey,
    monthInfo.endISO,
    hasAnnualBudget,
    todayISO,
    txMutationVersion,
    fetchPeriodTransactions,
  ]);

  // Category state
  const [catFilter, setCatFilter] = useState<CategoryFilter>('ALL');
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('EXPENSE');
  const [catIcon, setCatIcon] = useState('🍽️');
  const [catColor, setCatColor] = useState('#3B82F6');
  const [addIconPickerOpen, setAddIconPickerOpen] = useState(false);

  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatType, setEditCatType] = useState<CategoryType>('EXPENSE');
  const [editCatIcon, setEditCatIcon] = useState('📦');
  const [editCatColor, setEditCatColor] = useState('#3B82F6');

  const [deleteCatTarget, setDeleteCatTarget] = useState<Category | null>(null);
  const [deleteCatImpact, setDeleteCatImpact] = useState<{
    linkedTransactionCount: number;
    linkedBudgetCount: number;
  } | null>(null);
  const [inspectingCatDelete, setInspectingCatDelete] = useState(false);

  // Budget state
  const [periodFilter, setPeriodFilter] = useState<BudgetPeriodFilter>('ALL');
  const [budgetCategoryId, setBudgetCategoryId] = useState('');
  const [budgetPeriod, setBudgetPeriod] = useState<BudgetPeriod>('MONTHLY');
  const [allocatedAmount, setAllocatedAmount] = useState('');
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [editBudgetPeriod, setEditBudgetPeriod] = useState<BudgetPeriod>('MONTHLY');
  const [editBudgetAmount, setEditBudgetAmount] = useState('');
  const [archiveBudgetTarget, setArchiveBudgetTarget] = useState<Budget | null>(null);
  const [deleteBudgetTarget, setDeleteBudgetTarget] = useState<Budget | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const sourceTxs = useMemo(
    () => mergeAndDeduplicateTransactions(transactions, historyTxs ?? []),
    [transactions, historyTxs]
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const budgetById = useMemo(() => {
    const map = new Map<string, Budget>();
    for (const b of budgets) map.set(b.id, b);
    return map;
  }, [budgets]);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.isActive && c.type === 'EXPENSE'),
    [categories]
  );

  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive && (catFilter === 'ALL' || c.type === catFilter)),
    [categories, catFilter]
  );
  const inactiveCategories = useMemo(
    () => categories.filter((c) => !c.isActive && (catFilter === 'ALL' || c.type === catFilter)),
    [categories, catFilter]
  );

  const archivedBudgets = useMemo(
    () => budgets.filter((b) => b.status === 'ARCHIVED'),
    [budgets]
  );

  const allBudgetCards = useMemo(
    () =>
      buildMonthlyBudgetCards({
        budgets,
        transactions: sourceTxs,
        selectedMonthKey,
        categoryJars: smartBudgetSettings?.categoryJars,
        todayISO,
      }),
    [budgets, sourceTxs, selectedMonthKey, smartBudgetSettings?.categoryJars, todayISO]
  );

  const displayedBudgets = useMemo(
    () => allBudgetCards.filter((b) => periodFilter === 'ALL' || b.period === periodFilter),
    [allBudgetCards, periodFilter]
  );

  const budgetTotals = useMemo(() => {
    const totalAllocated = displayedBudgets.reduce((s, b) => s + b.allocatedAmount, 0);
    const totalUsed = displayedBudgets.reduce((s, b) => s + b.used, 0);
    const totalRemaining = totalAllocated - totalUsed;
    const warningCount = displayedBudgets.filter((b) => b.rawPct >= 80).length;
    const overallPct =
      totalAllocated > 0
        ? Math.round((totalUsed / totalAllocated) * 100)
        : totalUsed > 0
        ? 100
        : 0;
    return { totalAllocated, totalUsed, totalRemaining, warningCount, overallPct };
  }, [displayedBudgets]);

  // Sum goal deposits made via transfers in the selected month to reflect savings progress in Tabungan jar
  const goalTransfersInMonth = useMemo(() => {
    return sourceTxs
      .filter(
        (tx) =>
          tx.approvalStatus === 'APPROVED' &&
          tx.type === 'TRANSFER' &&
          tx.transactionDate.startsWith(selectedMonthKey) &&
          tx.description.startsWith('Setoran Target:')
      )
      .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
  }, [sourceTxs, selectedMonthKey]);

  const jarUsage = useMemo(() => {
    if (!smartBudgetSettings) return null;
    return buildSmartBudgetJarUsage({
      settings: smartBudgetSettings,
      categories,
      transactions: sourceTxs,
      selectedMonthKey,
      extraSavingsInMonth: goalTransfersInMonth,
      todayISO,
    });
  }, [smartBudgetSettings, categories, sourceTxs, selectedMonthKey, goalTransfersInMonth, todayISO]);

  // Count how many active expense categories sit inside each jar
  const jarCategoryCounts = useMemo(() => {
    const counts = { NEEDS: 0, WANTS: 0, NON_SPENDING: 0 };
    for (const cat of expenseCategories) {
      const jar = smartBudgetSettings?.categoryJars?.[cat.id] ?? suggestCategoryJar(cat.name);
      counts[jar] += 1;
    }
    return counts;
  }, [expenseCategories, smartBudgetSettings?.categoryJars]);

  const activeGoalsCount = useMemo(
    () => goals.filter((g) => g.status === 'ACTIVE').length,
    [goals]
  );

  const toggleCategoryHistory = (budgetId: string) => {
    setExpandedHistoryIds((prev) => ({ ...prev, [budgetId]: !prev[budgetId] }));
  };

  // Open direct Per-Jar Editor modal ("Edit Isi Toples")
  const openJarEditor = (initialTab: SmartBudgetJar) => {
    if (!smartBudgetSettings) {
      setSmartBudgetOpen(true);
      return;
    }
    const nextMap: Record<string, SmartBudgetJar> = {};
    for (const cat of expenseCategories) {
      nextMap[cat.id] = smartBudgetSettings.categoryJars?.[cat.id] ?? suggestCategoryJar(cat.name);
    }
    setJarDraftMap(nextMap);
    setJarDraftSalary(String(smartBudgetSettings.monthlyNetSalary));
    setJarDraftNeedsPct(smartBudgetSettings.needsPct);
    setJarDraftWantsPct(smartBudgetSettings.wantsPct);
    setJarDraftSavingsPct(smartBudgetSettings.savingsPct);
    setJarSyncMonthlyBudgets(false);
    setJarEditorTab(initialTab);
    setJarEditorOpen(true);
  };

  const handleJarRatioChange = (field: 'NEEDS' | 'WANTS' | 'SAVINGS', rawVal: string) => {
    const val = Math.max(0, Math.min(100, Math.round(Number(rawVal) || 0)));
    if (field === 'NEEDS') {
      const rem = 100 - val;
      const nextWants = Math.min(jarDraftWantsPct, rem);
      const nextSavings = Math.max(0, rem - nextWants);
      setJarDraftNeedsPct(val);
      setJarDraftWantsPct(nextWants);
      setJarDraftSavingsPct(nextSavings);
    } else if (field === 'WANTS') {
      const rem = 100 - jarDraftNeedsPct;
      const nextWants = Math.min(val, rem);
      setJarDraftWantsPct(nextWants);
      setJarDraftSavingsPct(Math.max(0, rem - nextWants));
    } else {
      const nextSavings = val;
      const rem = 100 - nextSavings;
      const nextNeeds = Math.min(jarDraftNeedsPct, rem);
      setJarDraftSavingsPct(nextSavings);
      setJarDraftNeedsPct(nextNeeds);
      setJarDraftWantsPct(Math.max(0, rem - nextNeeds));
    }
  };

  const jarDraftPlanPreview = useMemo(() => {
    const salaryNum = Math.max(0, Number(jarDraftSalary) || 0);
    return buildSmartBudgetPlan({
      monthlyNetSalary: salaryNum,
      needsPct: jarDraftNeedsPct,
      wantsPct: jarDraftWantsPct,
      savingsPct: jarDraftSavingsPct,
      categories,
      categoryJars: jarDraftMap,
    });
  }, [
    jarDraftSalary,
    jarDraftNeedsPct,
    jarDraftWantsPct,
    jarDraftSavingsPct,
    categories,
    jarDraftMap,
  ]);

  const handleSaveJarEditor = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser?.uid || !smartBudgetSettings || savingJarEditor) return;
    const salaryNum = Math.max(0, Number(jarDraftSalary) || 0);
    const ratios = normalizeSmartBudgetRatios(
      jarDraftNeedsPct,
      jarDraftWantsPct,
      jarDraftSavingsPct
    );
    const isRatioChanged =
      ratios.needsPct !== smartBudgetSettings.needsPct ||
      ratios.wantsPct !== smartBudgetSettings.wantsPct ||
      ratios.savingsPct !== smartBudgetSettings.savingsPct;

    setSavingJarEditor(true);
    try {
      const nextLimits = jarDraftPlanPreview.allEnabledLimits;
      await saveSmartBudgetSettings(
        firebaseUser.uid,
        {
          monthlyNetSalary: salaryNum,
          needsPct: ratios.needsPct,
          wantsPct: ratios.wantsPct,
          savingsPct: ratios.savingsPct,
          recipeId: isRatioChanged ? 'custom' : smartBudgetSettings.recipeId,
          categoryJars: jarDraftMap,
          targetType: smartBudgetSettings.targetType,
          targetName: smartBudgetSettings.targetName,
          targetMonths: smartBudgetSettings.targetMonths,
          targetGoalAmount: smartBudgetSettings.targetGoalAmount,
          categoryLimits: nextLimits,
          applyCategoryLimits: jarSyncMonthlyBudgets || smartBudgetSettings.applyCategoryLimits,
          workspaceId: activeWorkspaceId ?? smartBudgetSettings.workspaceId,
        },
        { knownExists: true }
      );

      if (jarSyncMonthlyBudgets && activeWorkspaceId && canManageFinance && nextLimits.length > 0) {
        const res = await applySmartBudgetLimitsToWorkspace(
          activeWorkspaceId,
          firebaseUser,
          currentUserDisplayName,
          nextLimits,
          budgets
        );
        showToast(
          `Isi toples disimpan & ${res.createdCount + res.updatedCount} anggaran kategori diperbarui.`,
          'success'
        );
      } else {
        showToast('Isi & alokasi toples Smart Budget berhasil disimpan.', 'success');
      }
      setJarEditorOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan isi toples.', 'error');
    } finally {
      setSavingJarEditor(false);
    }
  };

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
      await addCategory({
        name: catName,
        type: catType,
        icon: catIcon.trim() || undefined,
        color: catColor,
      });
      showToast(`Kategori "${catName}" berhasil dibuat.`, 'success');
      setCatName('');
      setAddIconPickerOpen(false);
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
    setEditCatIcon(resolveCategoryEmoji(cat));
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
        icon: editCatIcon.trim() || undefined,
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

  const openDeleteCategoryDialog = async (cat: Category) => {
    setDeleteCatTarget(cat);
    setDeleteCatImpact(null);
    setInspectingCatDelete(true);
    try {
      const impact = await inspectCategoryRemoval(cat);
      setDeleteCatImpact(impact);
    } catch {
      setDeleteCatImpact({ linkedTransactionCount: 0, linkedBudgetCount: 0 });
    } finally {
      setInspectingCatDelete(false);
    }
  };

  const handleConfirmDeleteCategory = async () => {
    if (!deleteCatTarget || submitting) return;
    setSubmitting(true);
    try {
      const res = await removeCategory(deleteCatTarget);
      showToast(
        res.deletedBudgetsCount > 0
          ? `Kategori "${deleteCatTarget.name}" dan ${res.deletedBudgetsCount} pos anggaran terkait dihapus permanen.`
          : `Kategori "${deleteCatTarget.name}" berhasil dihapus permanen.`,
        'success'
      );
      setDeleteCatTarget(null);
      setDeleteCatImpact(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus kategori.', 'error');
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

  const handleRestoreBudget = async (b: Budget) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await editBudget(b, { status: 'ACTIVE' });
      showToast(`Anggaran "${b.categoryName}" diaktifkan kembali.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengaktifkan anggaran.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteBudget = async () => {
    if (!deleteBudgetTarget || submitting) return;
    setSubmitting(true);
    try {
      await removeBudget(deleteBudgetTarget);
      showToast(`Pos anggaran "${deleteBudgetTarget.categoryName}" berhasil dihapus.`, 'success');
      setDeleteBudgetTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus anggaran.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const monthRangeBounds = useMemo(() => {
    const [startLabel, endLabel] = monthInfo.rangeLabel.split('–').map((s) => s.trim());
    return { startLabel: startLabel || 'Tgl 1', endLabel: endLabel || 'Akhir' };
  }, [monthInfo.rangeLabel]);

  const renderBudgetCard = (card: MonthlyBudgetCardStats) => {
    const rawBudget = budgetById.get(card.budgetId);
    const cat = categoryMap.get(card.categoryId);
    const catEmoji = resolveCategoryEmoji({
      name: card.categoryName,
      icon: cat?.icon,
      type: 'EXPENSE',
    });
    const catColor = cat?.color || '#3B82F6';
    const statusTone = card.over ? 'coral' : card.rawPct >= 80 ? 'amber' : 'mint';
    const statusLabel = card.over ? 'Melebihi' : card.rawPct >= 80 ? 'Waspada' : 'Aman';
    const statusTextClass = card.over
      ? 'text-[var(--fh-coral)]'
      : card.rawPct >= 80
      ? 'text-[var(--fh-amber)]'
      : 'text-[var(--fh-mint)]';
    const jarText =
      card.jarLabel === 'KEBUTUHAN'
        ? 'Kebutuhan'
        : card.jarLabel === 'KEINGINAN'
        ? 'Keinginan'
        : 'Tabungan/Non-Belanja';

    const isHistoryOpen = Boolean(expandedHistoryIds[card.budgetId]);
    const sixMonthPoints = isHistoryOpen
      ? buildCategorySixMonthHistory(card.categoryId, sourceTxs, selectedMonthKey)
      : [];
    const maxSixMonthSpent = Math.max(
      1,
      card.allocatedAmount,
      ...sixMonthPoints.map((p) => p.spent)
    );

    return (
      <SurfaceCard key={card.budgetId} className="flex flex-col justify-between gap-3.5">
        {/* Bank Jago Kantong-inspired Pocket Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <ProgressRing
              progress={card.pct}
              size={68}
              strokeWidth={6}
              tone={statusTone}
              ariaLabel={`Pemakaian ${card.categoryName} ${card.rawPct}%`}
            >
              <span className="text-base leading-none" aria-hidden="true">
                {catEmoji}
              </span>
              <span className="mt-0.5 font-mono text-[10px] font-bold text-[var(--fh-text)] leading-none">
                {card.rawPct}%
              </span>
            </ProgressRing>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: catColor }}
                />
                <h3 className="font-display text-sm sm:text-[15px] font-bold text-[var(--fh-text)] truncate">
                  {card.categoryName}
                </h3>
              </div>
              <p className="mt-1 text-[11px] font-medium text-[var(--fh-text-muted)] truncate">
                <span className={`font-semibold ${statusTextClass}`}>{statusLabel}</span>
                {' · '}
                <span>{jarText}</span>
                {' · '}
                <span>{card.period === 'MONTHLY' ? 'Bulanan' : 'Tahunan'}</span>
              </p>
            </div>
          </div>

          {canManageFinance && rawBudget && (
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => openEditBudget(rawBudget)}
                aria-label={`Edit anggaran ${card.categoryName}`}
                title="Edit batas anggaran"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setArchiveBudgetTarget(rawBudget)}
                aria-label={`Arsipkan anggaran ${card.categoryName}`}
                title="Arsipkan pos anggaran"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-amber)] hover:bg-[var(--fh-amber-soft)] cursor-pointer"
              >
                <Archive className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDeleteBudgetTarget(rawBudget)}
                aria-label={`Hapus anggaran ${card.categoryName}`}
                title="Hapus permanen pos anggaran"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Clean Pocket Breakdown */}
        <div className="grid grid-cols-3 gap-2 rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/70 px-3 py-2.5 text-xs">
          <div className="min-w-0">
            <p className="text-[10px] text-[var(--fh-text-muted)]">Terpakai</p>
            <p className="mt-0.5 font-mono font-bold tabular-nums-strict text-[var(--fh-text)] truncate">
              {formatCompactIDR(card.used)}
            </p>
          </div>
          <div className="min-w-0 text-center">
            <p className="text-[10px] text-[var(--fh-text-muted)]">Batas Kantong</p>
            <p className="mt-0.5 font-mono font-semibold tabular-nums-strict text-[var(--fh-text-secondary)] truncate">
              {formatCompactIDR(card.allocatedAmount)}
            </p>
          </div>
          <div className="min-w-0 text-right">
            <p className="text-[10px] text-[var(--fh-text-muted)]">
              {card.over ? 'Lewat' : 'Tersedia'}
            </p>
            <p
              className={`mt-0.5 font-mono font-bold tabular-nums-strict truncate ${
                card.over ? 'text-[var(--fh-coral)]' : 'text-[var(--fh-mint)]'
              }`}
            >
              {formatCompactIDR(Math.abs(card.remaining))}
            </p>
          </div>
        </div>

        {/* Pace comparison bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[var(--fh-text-muted)]">
            <span>Laju pengeluaran</span>
            <span className="font-mono font-semibold text-[var(--fh-text-secondary)]">
              {monthInfo.pacePct}% waktu berjalan
            </span>
          </div>
          <div className="relative pt-0.5 pb-1">
            <ProgressBar
              progress={card.pct}
              tone={statusTone}
              size="sm"
              label={`Realisasi ${card.categoryName}`}
            />
            {monthInfo.pacePct > 0 && monthInfo.pacePct < 100 && (
              <div
                style={{ left: `${monthInfo.pacePct}%` }}
                className="absolute top-0 bottom-0 -translate-x-1/2 flex flex-col items-center pointer-events-none"
              >
                <span className="h-2.5 w-[2px] rounded-full bg-[var(--fh-amber)]" />
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[var(--fh-text-muted)]">
              {monthInfo.isPastMonth
                ? 'Periode selesai'
                : monthInfo.isFutureMonth
                ? `${monthInfo.daysInMonth} hari rencana`
                : `${monthInfo.daysRemaining} hari lagi`}
            </span>
            <span
              className={`font-mono font-semibold tabular-nums-strict ${
                card.over ? 'text-[var(--fh-coral)]' : 'text-[var(--fh-mint)]'
              }`}
            >
              {card.over
                ? `Melebihi ${formatCompactIDR(Math.abs(card.remaining))}`
                : `${formatIDR(card.dailySafeAllowance)}/hari`}
            </span>
          </div>
        </div>

        {/* Collapsible 6-Month History */}
        <div className="pt-2 border-t border-[var(--fh-border)]">
          <button
            type="button"
            onClick={() => toggleCategoryHistory(card.budgetId)}
            aria-expanded={isHistoryOpen}
            className="w-full min-h-[34px] flex items-center justify-between text-xs font-semibold text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <BarChart3 className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
              Riwayat 6 Bulan
            </span>
            {isHistoryOpen ? (
              <ChevronUp className="h-4 w-4 text-[var(--fh-text-muted)]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--fh-text-muted)]" />
            )}
          </button>

          {isHistoryOpen && (
            <div className="mt-3 pt-2 rounded-[14px] bg-[var(--fh-surface-1)]/70 border border-[var(--fh-border)] px-3 py-3">
              <div className="grid grid-cols-6 gap-2 items-end h-24">
                {sixMonthPoints.map((pt) => {
                  const heightPct =
                    pt.spent > 0
                      ? Math.max(10, Math.min(100, Math.round((pt.spent / maxSixMonthSpent) * 100)))
                      : 4;
                  const isAnchor = pt.monthKey === selectedMonthKey;
                  const isOverLimit = card.allocatedAmount > 0 && pt.spent > card.allocatedAmount;
                  return (
                    <div
                      key={pt.monthKey}
                      className="flex flex-col items-center justify-end h-full gap-1 min-w-0"
                    >
                      <span className="text-[9px] font-mono text-[var(--fh-text-muted)] truncate max-w-full">
                        {pt.spent > 0 ? formatCompactIDR(pt.spent).replace('Rp', '') : '0'}
                      </span>
                      <div className="w-full flex-1 flex items-end justify-center">
                        <div
                          style={{ height: `${heightPct}%` }}
                          className={`w-full max-w-[22px] rounded-t-[6px] transition-all ${
                            isOverLimit
                              ? 'bg-[var(--fh-coral)]'
                              : isAnchor
                              ? 'bg-[var(--fh-accent)]'
                              : 'bg-slate-400/45 dark:bg-slate-600/70'
                          }`}
                          title={`${pt.shortLabel}: ${formatIDR(pt.spent)}`}
                        />
                      </div>
                      <span
                        className={`text-[10px] font-medium ${
                          isAnchor
                            ? 'text-[var(--fh-accent)] font-bold'
                            : 'text-[var(--fh-text-muted)]'
                        }`}
                      >
                        {pt.shortLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-[10px] text-[var(--fh-text-muted)] text-center">
                Batas saat ini: <span className="font-mono">{formatIDR(card.allocatedAmount)}</span>
              </p>
            </div>
          )}
        </div>
      </SurfaceCard>
    );
  };

  return (
    <div className="space-y-6 sm:space-y-7">
      <PageHeader
        title="Anggaran & Kategori"
        subtitle="Atur kantong pengeluaran, kelola 3 toples Smart Budget, dan sesuaikan kategori dengan ikon pilihan"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onNavigate && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('goals')}
              >
                <Target className="h-4 w-4 text-[var(--fh-mint)]" />
                Target Tabungan ({activeGoalsCount})
              </Button>
            )}
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setSmartBudgetOpen(true)}
            >
              <Wand2 className="h-4 w-4" />
              {smartBudgetSettings ? 'Atur Smart Budget' : 'Buka Smart Budget'}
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

      {/* Interactive Month Selector Bar */}
      <SurfaceCard padding="sm" className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setSelectedMonthKey((prev) => shiftYearMonthKey(prev, -1))}
          aria-label="Bulan sebelumnya"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:border-[var(--fh-border-strong)] cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <div className="text-center min-w-0">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <p className="font-display text-sm sm:text-base font-bold text-[var(--fh-text)]">
              {monthInfo.monthLabel}
            </p>
            <Chip
              size="sm"
              tone={
                monthInfo.isCurrentMonth
                  ? 'electric'
                  : monthInfo.isPastMonth
                  ? 'neutral'
                  : 'gold'
              }
            >
              {monthInfo.isCurrentMonth
                ? 'Berjalan'
                : monthInfo.isPastMonth
                ? 'Selesai'
                : 'Mendatang'}
            </Chip>
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--fh-text-muted)]">
            {monthInfo.rangeLabel}
            {historyLoading ? ' · menyinkronkan...' : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSelectedMonthKey((prev) => shiftYearMonthKey(prev, 1))}
          aria-label="Bulan berikutnya"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:border-[var(--fh-border-strong)] cursor-pointer"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </SurfaceCard>

      {/* Smart Budget 3-Jar Visual Card (Bank Jago Kantong + Interactive Per-Jar Editor) */}
      {smartBudgetSettings && jarUsage ? (
        hideSmartJars ? (
          <SurfaceCard padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-[var(--fh-text-secondary)]">
              <Wand2 className="h-4 w-4 text-[var(--fh-accent)]" />
              <span>
                Smart Budget aktif ({smartBudgetSettings.needsPct}/{smartBudgetSettings.wantsPct}/
                {smartBudgetSettings.savingsPct}) · Sisa Kebutuhan{' '}
                <strong className="font-mono text-[var(--fh-text)]">
                  {formatCompactIDR(jarUsage.needsRemaining)}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setHideSmartJars(false)}
              >
                <Eye className="h-3.5 w-3.5" />
                Tampilkan Smart Budget
              </Button>
            </div>
          </SurfaceCard>
        ) : (
          <SurfaceCard className="space-y-5">
            {/* Smart Budget Card Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Wand2 className="h-4 w-4 text-[var(--fh-accent)] shrink-0" />
                  <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
                    Smart Budget · 3 Toples
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[var(--fh-text-muted)]">
                  Gaji{' '}
                  <span className="font-mono font-semibold text-[var(--fh-text-secondary)]">
                    {formatCompactIDR(smartBudgetSettings.monthlyNetSalary)}/bln
                  </span>{' '}
                  ·{' '}
                  {monthInfo.isPastMonth
                    ? 'Periode selesai'
                    : monthInfo.isFutureMonth
                    ? `${monthInfo.daysInMonth} hari rencana`
                    : `${monthInfo.daysRemaining} hari lagi`}
                  {' · Ketuk toples untuk edit isinya'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openJarEditor('NEEDS')}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3 text-xs font-semibold text-[var(--fh-text)] hover:border-[var(--fh-accent)] cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
                  Edit Isi Toples
                </button>
                <button
                  type="button"
                  onClick={() => setSmartBudgetOpen(true)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-[12px] border border-blue-500/30 bg-[var(--fh-accent-soft)] px-3 text-xs font-mono font-bold text-[var(--fh-accent)] hover:opacity-90 cursor-pointer"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {smartBudgetSettings.needsPct}/{smartBudgetSettings.wantsPct}/
                  {smartBudgetSettings.savingsPct}
                </button>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('goals')}
                    aria-label="Buka halaman Target Tabungan"
                    className="relative min-h-[38px] min-w-[38px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] text-[var(--fh-mint)] hover:border-emerald-500/40 cursor-pointer"
                  >
                    <Target className="h-4 w-4" />
                    {activeGoalsCount > 0 && (
                      <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-[var(--fh-mint)] text-slate-950 text-[9px] font-mono font-bold flex items-center justify-center">
                        {activeGoalsCount}
                      </span>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* 3 Liquid Tank Visualization */}
            <div className="rounded-[20px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/75 p-4 sm:p-5">
              <div className="grid grid-cols-12 gap-3 sm:gap-4 items-end">
                {/* KEBUTUHAN JAR */}
                <button
                  type="button"
                  onClick={() => openJarEditor('NEEDS')}
                  aria-label="Edit isi toples Kebutuhan"
                  className="col-span-5 flex flex-col items-center group cursor-pointer focus:outline-none"
                >
                  <div className="w-16 h-2 rounded-full bg-[#3B82F6] mb-1 shadow-sm opacity-90 group-hover:scale-105 transition-transform" />
                  <div className="relative w-full h-32 sm:h-36 rounded-[18px] border border-blue-400/35 bg-[var(--fh-surface-2)] overflow-hidden p-1 group-hover:border-blue-400/75 transition-colors">
                    <div
                      style={{ height: `${jarUsage.needsFillPct}%` }}
                      className="absolute left-1 right-1 bottom-1 rounded-[13px] bg-gradient-to-t from-[#2563EB] to-[#60A5FA] transition-[height] duration-500 ease-out opacity-90"
                    />
                    {jarUsage.pacePct > 0 && jarUsage.pacePct < 100 && (
                      <div
                        style={{ bottom: `${Math.max(4, Math.min(96, 100 - jarUsage.pacePct))}%` }}
                        className="absolute left-2 right-2 border-t-2 border-dashed border-slate-950/60 dark:border-white/75 pointer-events-none"
                      />
                    )}
                  </div>
                </button>

                {/* KEINGINAN JAR */}
                <button
                  type="button"
                  onClick={() => openJarEditor('WANTS')}
                  aria-label="Edit isi toples Keinginan"
                  className="col-span-4 flex flex-col items-center group cursor-pointer focus:outline-none"
                >
                  <div className="w-14 h-2 rounded-full bg-[#818CF8] mb-1 shadow-sm opacity-90 group-hover:scale-105 transition-transform" />
                  <div className="relative w-full h-32 sm:h-36 rounded-[18px] border border-indigo-400/35 bg-[var(--fh-surface-2)] overflow-hidden p-1 group-hover:border-indigo-400/75 transition-colors">
                    <div
                      style={{ height: `${jarUsage.wantsFillPct}%` }}
                      className="absolute left-1 right-1 bottom-1 rounded-[13px] bg-gradient-to-t from-[#6366F1] to-[#A78BFA] transition-[height] duration-500 ease-out opacity-90"
                    />
                    {jarUsage.pacePct > 0 && jarUsage.pacePct < 100 && (
                      <div
                        style={{ bottom: `${Math.max(4, Math.min(96, 100 - jarUsage.pacePct))}%` }}
                        className="absolute left-2 right-2 border-t-2 border-dashed border-slate-950/60 dark:border-white/75 pointer-events-none"
                      />
                    )}
                  </div>
                </button>

                {/* TABUNGAN JAR */}
                <button
                  type="button"
                  onClick={() => openJarEditor('NON_SPENDING')}
                  aria-label="Edit isi toples Tabungan"
                  className="col-span-3 flex flex-col items-center group cursor-pointer focus:outline-none"
                >
                  <div className="w-10 h-2 rounded-full bg-[var(--fh-mint)] mb-1 shadow-sm opacity-90 group-hover:scale-105 transition-transform" />
                  <div className="relative w-full h-32 sm:h-36 rounded-[18px] border border-emerald-400/35 bg-[var(--fh-surface-2)] overflow-hidden p-1 group-hover:border-emerald-400/75 transition-colors">
                    <div
                      style={{ height: `${jarUsage.savingsFillPct}%` }}
                      className="absolute left-1 right-1 bottom-1 rounded-[13px] bg-gradient-to-t from-[#059669] to-[#34D399] transition-[height] duration-500 ease-out opacity-90"
                    />
                    {jarUsage.pacePct > 0 && jarUsage.pacePct < 100 && (
                      <div
                        style={{ bottom: `${Math.max(4, Math.min(96, 100 - jarUsage.pacePct))}%` }}
                        className="absolute left-2 right-2 border-t-2 border-dashed border-slate-950/60 dark:border-white/75 pointer-events-none"
                      />
                    )}
                  </div>
                </button>
              </div>

              {/* Shelf divider */}
              <div className="mt-2 h-2 w-full rounded-full bg-[var(--fh-surface-3)]" />

              {/* Jar Metrics & Direct Edit Actions */}
              <div className="mt-3 grid grid-cols-12 gap-2 sm:gap-4 text-center">
                <div className="col-span-5 min-w-0 flex flex-col items-center">
                  <p className="text-xs font-bold text-[var(--fh-text)]">Kebutuhan</p>
                  <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-[var(--fh-text)] truncate max-w-full">
                    {formatCompactIDR(jarUsage.needsRemaining)}
                  </p>
                  <p className="text-[10px] font-mono text-[var(--fh-mint)] truncate max-w-full">
                    {formatCompactIDR(jarUsage.needsDailySafe)}/hari
                  </p>
                  <p className="mt-0.5 text-[10px] text-[var(--fh-text-muted)] truncate max-w-full">
                    Terpakai {formatCompactIDR(jarUsage.needsSpent)} · {jarCategoryCounts.NEEDS} kat
                  </p>
                  <button
                    type="button"
                    onClick={() => openJarEditor('NEEDS')}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-[9px] border border-[var(--fh-border)] bg-[var(--fh-surface)] px-2.5 py-1 text-[10px] font-semibold text-[var(--fh-accent)] hover:border-blue-500/40 cursor-pointer"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                    Edit Isi
                  </button>
                </div>

                <div className="col-span-4 min-w-0 flex flex-col items-center">
                  <p className="text-xs font-bold text-[var(--fh-text)]">Keinginan</p>
                  <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-[var(--fh-text)] truncate max-w-full">
                    {formatCompactIDR(jarUsage.wantsRemaining)}
                  </p>
                  <p className="text-[10px] font-mono text-[var(--fh-mint)] truncate max-w-full">
                    {formatCompactIDR(jarUsage.wantsDailySafe)}/hari
                  </p>
                  <p className="mt-0.5 text-[10px] text-[var(--fh-text-muted)] truncate max-w-full">
                    Terpakai {formatCompactIDR(jarUsage.wantsSpent)} · {jarCategoryCounts.WANTS} kat
                  </p>
                  <button
                    type="button"
                    onClick={() => openJarEditor('WANTS')}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-[9px] border border-[var(--fh-border)] bg-[var(--fh-surface)] px-2.5 py-1 text-[10px] font-semibold text-indigo-400 hover:border-indigo-500/40 cursor-pointer"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                    Edit Isi
                  </button>
                </div>

                <div className="col-span-3 min-w-0 flex flex-col items-center">
                  <p className="text-xs font-bold text-[var(--fh-text)]">Tabungan</p>
                  <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-[var(--fh-text)] truncate max-w-full">
                    {formatCompactIDR(jarUsage.savingsCollected)}
                  </p>
                  <p className="text-[10px] font-mono text-[var(--fh-amber)] truncate max-w-full">
                    dari {formatCompactIDR(jarUsage.savingsTarget)}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[var(--fh-text-muted)] truncate max-w-full">
                    {jarCategoryCounts.NON_SPENDING} pos
                  </p>
                  <button
                    type="button"
                    onClick={() => openJarEditor('NON_SPENDING')}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-[9px] border border-[var(--fh-border)] bg-[var(--fh-surface)] px-2.5 py-1 text-[10px] font-semibold text-[var(--fh-mint)] hover:border-emerald-500/40 cursor-pointer"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                    Edit Isi
                  </button>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[var(--fh-border)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--fh-text-muted)]">
                <span className="inline-flex items-center gap-2">
                  <span className="inline-block w-5 border-t-2 border-dashed border-[var(--fh-text-secondary)]" />
                  <span>
                    posisi aman hari ini (sisa wajar {100 - jarUsage.pacePct}% · nabung{' '}
                    {jarUsage.pacePct}%)
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setHideSmartJars(true)}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] cursor-pointer"
                >
                  <EyeOff className="h-3.5 w-3.5" />
                  Sembunyikan Smart Budget
                </button>
              </div>
            </div>
          </SurfaceCard>
        )
      ) : (
        <SurfaceCard className="border-blue-500/25 bg-[var(--fh-surface-2)]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[var(--fh-accent)]">
                <Wand2 className="h-4 w-4" />
                <span>Smart Budget · Pembagian 3 Toples</span>
              </div>
              <p className="text-sm font-bold text-[var(--fh-text)]">
                Bagi gaji bulanan otomatis ke Kebutuhan, Keinginan & Tabungan
              </p>
              <p className="text-xs text-[var(--fh-text-muted)]">
                Panduan 5 langkah (Gaji → Sortir → Bagi → Target → Struk) untuk langsung memasang batas anggaran per kategori dan visual 3 toples.
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setSmartBudgetOpen(true)}
              className="shrink-0"
            >
              <Wand2 className="h-3.5 w-3.5" />
              Mulai Smart Budget
            </Button>
          </div>
        </SurfaceCard>
      )}

      {/* Overall Budget Health Hero Banner */}
      <Card variant="hero" padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-slate-300">
              KESEHATAN ANGGARAN KESELURUHAN
            </p>
            <p className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-white tabular-nums-strict">
              {budgetTotals.overallPct}%
            </p>
            <p className="mt-1 text-xs font-mono text-slate-300">
              {formatIDR(budgetTotals.totalUsed)} dari {formatIDR(budgetTotals.totalAllocated)}
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-xs text-slate-300">Progress bulan ini</p>
            <p className="mt-1 font-display text-xl sm:text-2xl font-bold text-white tabular-nums-strict">
              {monthInfo.pacePct}%
            </p>
          </div>
        </div>

        <div>
          <div className="relative h-2 w-full rounded-full bg-white/15 overflow-visible">
            <div
              style={{ width: `${Math.min(100, Math.max(0, budgetTotals.overallPct))}%` }}
              className={`h-full rounded-full transition-[width] duration-300 ${
                budgetTotals.overallPct > 100
                  ? 'bg-[#FB7185]'
                  : budgetTotals.overallPct >= 80
                  ? 'bg-[#FBBF24]'
                  : 'bg-[#34D399]'
              }`}
            />
            {monthInfo.pacePct > 0 && monthInfo.pacePct < 100 && (
              <div
                style={{ left: `${monthInfo.pacePct}%` }}
                className="absolute -top-1 -bottom-1 w-[2px] bg-white shadow"
              />
            )}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-300">
            <span>{monthRangeBounds.startLabel}</span>
            <span className="font-medium text-slate-200">
              ▲ Hari ini ({monthInfo.pacePct}%)
            </span>
            <span>{monthRangeBounds.endLabel}</span>
          </div>
        </div>
      </Card>

      {/* Budget KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile
          label="Total Alokasi"
          value={formatIDR(budgetTotals.totalAllocated)}
          tone="electric"
          caption={`${displayedBudgets.length} kantong aktif`}
          icon={<PieChart className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatTile
          label="Realisasi Terpakai"
          value={formatIDR(budgetTotals.totalUsed)}
          tone="negative"
          caption={monthInfo.monthLabel}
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
              Kantong Anggaran Aktif ({displayedBudgets.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                ariaLabel="Filter periode anggaran"
                options={PERIOD_FILTER_OPTIONS}
                value={periodFilter}
                onChange={setPeriodFilter}
              />
              <div className="inline-flex items-center p-1 rounded-[12px] bg-[var(--fh-surface-1)] border border-[var(--fh-border)]">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Tampilan kartu"
                  className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[9px] cursor-pointer transition-colors ${
                    viewMode === 'grid'
                      ? 'bg-[var(--fh-surface-3)] text-[var(--fh-text)] shadow-xs'
                      : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label="Tampilan daftar"
                  className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[9px] cursor-pointer transition-colors ${
                    viewMode === 'list'
                      ? 'bg-[var(--fh-surface-3)] text-[var(--fh-text)] shadow-xs'
                      : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
                  }`}
                >
                  <List className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {displayedBudgets.length === 0 ? (
            <SurfaceCard>
              <EmptyState
                icon={<PieChart className="h-5 w-5" />}
                title="Belum ada pos anggaran aktif"
                description="Gunakan Smart Budget atau formulir di samping untuk menetapkan batas pengeluaran bulanan atau tahunan."
              />
            </SurfaceCard>
          ) : (
            <div
              className={
                viewMode === 'grid'
                  ? 'grid grid-cols-1 sm:grid-cols-2 gap-4'
                  : 'space-y-3.5'
              }
            >
              {displayedBudgets.map((card) => renderBudgetCard(card))}
            </div>
          )}

          {/* Archived Budgets Section */}
          {archivedBudgets.length > 0 && (
            <SurfaceCard padding="sm" className="space-y-3">
              <button
                type="button"
                onClick={() => setShowArchivedBudgets((v) => !v)}
                aria-expanded={showArchivedBudgets}
                className="w-full min-h-[38px] flex items-center justify-between text-xs font-semibold text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Archive className="h-4 w-4 text-[var(--fh-text-muted)]" />
                  Kantong Anggaran Diarsipkan ({archivedBudgets.length})
                </span>
                {showArchivedBudgets ? (
                  <ChevronUp className="h-4 w-4 text-[var(--fh-text-muted)]" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[var(--fh-text-muted)]" />
                )}
              </button>

              {showArchivedBudgets && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--fh-border)]">
                  {archivedBudgets.map((b) => {
                    const cat = categoryMap.get(b.categoryId);
                    const emoji = resolveCategoryEmoji({
                      name: b.categoryName,
                      icon: cat?.icon,
                      type: 'EXPENSE',
                    });
                    return (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-2 rounded-[14px] border border-dashed border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)]/60 px-3 py-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="h-9 w-9 rounded-[11px] bg-[var(--fh-surface-2)] border border-[var(--fh-border)] flex items-center justify-center text-base shrink-0">
                            {emoji}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--fh-text)] truncate">
                              {b.categoryName}
                            </p>
                            <p className="text-[11px] font-mono text-[var(--fh-text-muted)] truncate">
                              {formatCompactIDR(b.allocatedAmount)} ·{' '}
                              {b.period === 'MONTHLY' ? 'Bulanan' : 'Tahunan'}
                            </p>
                          </div>
                        </div>
                        {canManageFinance && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void handleRestoreBudget(b)}
                              title="Aktifkan kembali anggaran"
                              aria-label={`Aktifkan kembali anggaran ${b.categoryName}`}
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[10px] text-[var(--fh-mint)] hover:bg-[var(--fh-mint-soft)] cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => setDeleteBudgetTarget(b)}
                              title="Hapus permanen anggaran"
                              aria-label={`Hapus permanen anggaran ${b.categoryName}`}
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[10px] text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </SurfaceCard>
          )}
        </div>

        {canManageFinance && (
          <SurfaceCard className="h-fit">
            <form onSubmit={handleAddBudget} className="space-y-4">
              <SectionHeader
                title="Buat Kantong Anggaran"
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
                      {resolveCategoryEmoji(c)} {c.name}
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
                {submitting ? 'Menyimpan...' : 'Simpan Kantong Anggaran'}
              </Button>
            </form>
          </SurfaceCard>
        )}
      </div>

      {/* Categories Section (Bank Jago Kantong Style with Emoji Picker + Edit + Archive + Permanent Delete) */}
      <SurfaceCard className="space-y-5">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-2">
              <div>
                <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
                  Kategori Keuangan ({activeCategories.length})
                </h2>
                <p className="text-xs text-[var(--fh-text-muted)]">
                  Sesuaikan ikon, warna kantong, nonaktifkan sementara, atau hapus kategori kustom secara permanen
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
                className="flex flex-wrap sm:flex-nowrap items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => setAddIconPickerOpen((v) => !v)}
                  title="Pilih ikon & warna kategori"
                  aria-label="Pilih ikon dan warna kategori"
                  style={{
                    backgroundColor: `${catColor}20`,
                    borderColor: `${catColor}55`,
                  }}
                  className="h-11 min-w-[44px] px-2.5 rounded-[12px] border flex items-center justify-center gap-1 text-lg shrink-0 cursor-pointer hover:opacity-90"
                >
                  <span>{catIcon || '📦'}</span>
                  <Smile className="h-3.5 w-3.5 text-[var(--fh-text-muted)]" />
                </button>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Nama kategori baru"
                  className={`${FH_INPUT_CLASS} flex-1 min-w-[160px] sm:w-44 text-xs`}
                />
                <select
                  value={catType}
                  onChange={(e) => {
                    const nextType = e.target.value as CategoryType;
                    setCatType(nextType);
                    if (catIcon === '🍽️' && nextType === 'INCOME') setCatIcon('💼');
                    if (catIcon === '💼' && nextType === 'EXPENSE') setCatIcon('🍽️');
                  }}
                  className={`${FH_SELECT_CLASS} w-full sm:w-36 text-xs`}
                >
                  <option value="EXPENSE">Pengeluaran</option>
                  <option value="INCOME">Pemasukan</option>
                </select>
                <Button type="submit" size="sm" disabled={submitting} className="shrink-0">
                  <Plus className="h-3.5 w-3.5" />
                  Tambah
                </Button>
              </form>
            )}
          </div>

          {/* Inline Emoji & Color Picker Tray for New Category */}
          {canManageFinance && addIconPickerOpen && (
            <div className="rounded-[18px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)]/85 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--fh-text)]">
                  Pilih Ikon / Emot &amp; Warna Kategori Baru
                </p>
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-[var(--fh-text-muted)]">Ketik emot sendiri:</label>
                  <input
                    type="text"
                    maxLength={8}
                    value={catIcon}
                    onChange={(e) => setCatIcon(e.target.value)}
                    placeholder="🍽️"
                    className="h-9 w-16 rounded-[10px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] text-center text-base text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                {CATEGORY_ICON_PRESETS.map((preset) => (
                  <button
                    key={preset.emoji}
                    type="button"
                    onClick={() => setCatIcon(preset.emoji)}
                    title={preset.label}
                    className={`h-10 rounded-[11px] border text-lg flex items-center justify-center cursor-pointer transition-all ${
                      catIcon === preset.emoji
                        ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)] scale-105'
                        : 'border-[var(--fh-border)] bg-[var(--fh-surface)] hover:border-[var(--fh-border-strong)]'
                    }`}
                  >
                    {preset.emoji}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-[var(--fh-text-muted)] mr-1">Warna:</span>
                  {CATEGORY_COLOR_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setCatColor(hex)}
                      style={{ backgroundColor: hex }}
                      aria-label={`Pilih warna ${hex}`}
                      className={`h-7 w-7 rounded-full flex items-center justify-center cursor-pointer transition-transform ${
                        catColor === hex
                          ? 'ring-2 ring-offset-2 ring-[var(--fh-accent)] scale-110'
                          : ''
                      }`}
                    >
                      {catColor === hex && <Check className="h-3.5 w-3.5 text-white" strokeWidth={2.5} />}
                    </button>
                  ))}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setAddIconPickerOpen(false)}
                >
                  Selesai Pilih
                </Button>
              </div>
            </div>
          )}
        </div>

        {activeCategories.length === 0 ? (
          <EmptyState
            title="Belum ada kategori aktif"
            description='Klik "Isi Kategori Standar Indonesia" atau tambahkan kategori kustom baru.'
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {activeCategories.map((cat) => {
              const accentColor = cat.color || '#3B82F6';
              const emoji = resolveCategoryEmoji(cat);
              const assignedJar =
                cat.type === 'EXPENSE'
                  ? smartBudgetSettings?.categoryJars?.[cat.id] ?? suggestCategoryJar(cat.name)
                  : null;
              const jarText =
                assignedJar === 'NEEDS'
                  ? 'Toples Kebutuhan'
                  : assignedJar === 'WANTS'
                  ? 'Toples Keinginan'
                  : assignedJar === 'NON_SPENDING'
                  ? 'Tabungan/Non-Belanja'
                  : null;

              return (
                <div
                  key={cat.id}
                  className="flex items-center justify-between rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/65 px-3.5 py-2.5 gap-2 hover:border-[var(--fh-border-strong)] transition-colors"
                >
                  <div className="min-w-0 flex items-center gap-3">
                    <span
                      style={{
                        backgroundColor: `${accentColor}1E`,
                        borderColor: `${accentColor}45`,
                      }}
                      className="h-10 w-10 rounded-[13px] border flex items-center justify-center text-lg leading-none shrink-0"
                    >
                      {emoji}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--fh-text)] truncate">
                        {cat.name}
                      </p>
                      <p className="text-[11px] font-medium text-[var(--fh-text-muted)] truncate">
                        <span
                          className={
                            cat.type === 'INCOME'
                              ? 'text-[var(--fh-mint)] font-semibold'
                              : 'text-[var(--fh-text-muted)]'
                          }
                        >
                          {cat.type === 'INCOME' ? 'Pemasukan' : 'Pengeluaran'}
                        </span>
                        {jarText ? ` · ${jarText}` : ''}
                      </p>
                    </div>
                  </div>

                  {canManageFinance && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditCategory(cat)}
                        aria-label={`Edit kategori ${cat.name}`}
                        title="Edit nama, ikon & warna"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleToggleCategoryActive(cat)}
                        aria-label={`Nonaktifkan kategori ${cat.name}`}
                        title="Arsipkan / Nonaktifkan sementara"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-amber)] hover:bg-[var(--fh-amber-soft)] cursor-pointer"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void openDeleteCategoryDialog(cat)}
                        aria-label={`Hapus kategori ${cat.name}`}
                        title="Hapus permanen kategori"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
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
                  className="flex items-center justify-between gap-2 rounded-[14px] border border-dashed border-[var(--fh-border-strong)] px-3.5 py-2 opacity-80"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-base leading-none shrink-0">
                      {resolveCategoryEmoji(cat)}
                    </span>
                    <p className="text-xs font-medium text-[var(--fh-text-muted)] truncate">
                      {cat.name}
                    </p>
                  </div>
                  {canManageFinance && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleToggleCategoryActive(cat)}
                        className="min-h-[36px] inline-flex items-center gap-1 rounded-[10px] px-2.5 text-[11px] font-semibold text-[var(--fh-mint)] hover:bg-[var(--fh-mint-soft)] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Aktifkan
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void openDeleteCategoryDialog(cat)}
                        aria-label={`Hapus permanen kategori ${cat.name}`}
                        title="Hapus permanen kategori"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[10px] text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </SurfaceCard>

      {/* Edit Smart Budget Jar Contents Modal ("Edit Isi Toples") */}
      <ModalShell
        open={jarEditorOpen}
        onClose={() => setJarEditorOpen(false)}
        title="Atur Isi & Alokasi Toples"
        subtitle="Kelompokkan kategori ke dalam 3 toples serta sesuaikan gaji & rasio pembagian"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveJarEditor} className="space-y-4">
          {/* Jar Tabs */}
          <div className="grid grid-cols-3 gap-2">
            {JAR_TABS.map((tab) => {
              const isSelected = jarEditorTab === tab.id;
              const count = expenseCategories.filter(
                (c) => (jarDraftMap[c.id] ?? suggestCategoryJar(c.name)) === tab.id
              ).length;
              const poolAmt =
                tab.id === 'NEEDS'
                  ? jarDraftPlanPreview.needsAmount
                  : tab.id === 'WANTS'
                  ? jarDraftPlanPreview.wantsAmount
                  : jarDraftPlanPreview.savingsAmount;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setJarEditorTab(tab.id)}
                  className={`rounded-[14px] border px-3 py-2.5 text-left transition-all cursor-pointer min-w-0 ${
                    isSelected
                      ? tab.activeBorder
                      : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]/70 hover:border-[var(--fh-border-strong)]'
                  }`}
                >
                  <p className={`text-xs font-bold truncate ${isSelected ? tab.accentText : 'text-[var(--fh-text)]'}`}>
                    {tab.label}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] font-semibold text-[var(--fh-text-secondary)] truncate">
                    {formatCompactIDR(poolAmt)}
                  </p>
                  <p className="text-[10px] text-[var(--fh-text-muted)] truncate">
                    {count} kategori
                  </p>
                </button>
              );
            })}
          </div>

          {/* Quick Salary & Ratio Controls */}
          <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/70 p-3.5 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)] mb-1">
                  Gaji / Bulan (Rp)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={jarDraftSalary}
                  onChange={(e) => setJarDraftSalary(e.target.value)}
                  className={`${FH_INPUT_CLASS} h-10 text-xs font-mono`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#3B82F6] mb-1">
                  % Kebutuhan
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100}
                  value={jarDraftNeedsPct}
                  onChange={(e) => handleJarRatioChange('NEEDS', e.target.value)}
                  className={`${FH_INPUT_CLASS} h-10 text-xs font-mono`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-indigo-400 mb-1">
                  % Keinginan
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100}
                  value={jarDraftWantsPct}
                  onChange={(e) => handleJarRatioChange('WANTS', e.target.value)}
                  className={`${FH_INPUT_CLASS} h-10 text-xs font-mono`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--fh-mint)] mb-1">
                  % Tabungan
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100}
                  value={jarDraftSavingsPct}
                  onChange={(e) => handleJarRatioChange('SAVINGS', e.target.value)}
                  className={`${FH_INPUT_CLASS} h-10 text-xs font-mono`}
                />
              </div>
            </div>

            {jarEditorTab === 'NON_SPENDING' && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--fh-border)] text-xs">
                <div className="min-w-0">
                  <span className="text-[var(--fh-text-muted)]">Target Tabungan Smart Budget: </span>
                  <strong className="text-[var(--fh-text)]">
                    {smartBudgetSettings?.targetName || 'Dana Darurat'}
                  </strong>
                  {smartBudgetSettings && smartBudgetSettings.targetGoalAmount > 0 && (
                    <span className="font-mono text-[var(--fh-mint)]">
                      {' '}({formatCompactIDR(smartBudgetSettings.targetGoalAmount)})
                    </span>
                  )}
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => {
                      setJarEditorOpen(false);
                      onNavigate('goals');
                    }}
                    className="text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
                  >
                    Kelola Target Tabungan →
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Categories inside selected jar + quick move */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--fh-text)]">
                Kategori dalam Toples{' '}
                {JAR_TABS.find((t) => t.id === jarEditorTab)?.label} &amp; Pindah Kategori
              </span>
              <span className="text-[11px] text-[var(--fh-text-muted)]">
                Ketuk tombol toples untuk memindah
              </span>
            </div>

            {expenseCategories.length === 0 ? (
              <p className="text-xs text-[var(--fh-text-muted)] py-4 text-center">
                Belum ada kategori pengeluaran aktif. Tambahkan kategori terlebih dahulu.
              </p>
            ) : (
              <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                {[...expenseCategories]
                  .sort((a, b) => {
                    const aInTab = (jarDraftMap[a.id] ?? suggestCategoryJar(a.name)) === jarEditorTab ? 0 : 1;
                    const bInTab = (jarDraftMap[b.id] ?? suggestCategoryJar(b.name)) === jarEditorTab ? 0 : 1;
                    return aInTab - bInTab || a.name.localeCompare(b.name);
                  })
                  .map((cat) => {
                    const currentJar = jarDraftMap[cat.id] ?? suggestCategoryJar(cat.name);
                    const inActiveTab = currentJar === jarEditorTab;
                    const estimatedLimit =
                      jarDraftPlanPreview.allEnabledLimits.find((l) => l.categoryId === cat.id)
                        ?.allocatedAmount ?? 0;

                    return (
                      <div
                        key={cat.id}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-[14px] border px-3 py-2.5 ${
                          inActiveTab
                            ? 'border-blue-500/35 bg-[var(--fh-accent-soft)]/35'
                            : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]/50 opacity-85'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            style={{
                              backgroundColor: `${cat.color || '#3B82F6'}20`,
                              borderColor: `${cat.color || '#3B82F6'}45`,
                            }}
                            className="h-9 w-9 rounded-[11px] border flex items-center justify-center text-base shrink-0"
                          >
                            {resolveCategoryEmoji(cat)}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--fh-text)] truncate">
                              {cat.name}
                            </p>
                            <p className="text-[10px] font-mono text-[var(--fh-text-muted)] truncate">
                              {currentJar === 'NON_SPENDING'
                                ? 'Pos Non-Belanja / Tabungan'
                                : `Saran batas: ${formatCompactIDR(estimatedLimit)}/bln`}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1 shrink-0">
                          {(
                            [
                              { id: 'NEEDS', label: 'Kebutuhan' },
                              { id: 'WANTS', label: 'Keinginan' },
                              { id: 'NON_SPENDING', label: 'Tabungan' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setJarDraftMap((prev) => ({ ...prev, [cat.id]: opt.id }))
                              }
                              className={`min-h-[32px] px-2.5 rounded-[9px] text-[10px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                                currentJar === opt.id
                                  ? opt.id === 'NEEDS'
                                    ? 'bg-[#3B82F6] text-white border-transparent'
                                    : opt.id === 'WANTS'
                                    ? 'bg-indigo-500 text-white border-transparent'
                                    : 'bg-emerald-600 text-white border-transparent'
                                  : 'bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] border-[var(--fh-border)] hover:border-[var(--fh-border-strong)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          {canManageFinance && (
            <label className="flex items-start gap-2.5 rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/60 px-3 py-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={jarSyncMonthlyBudgets}
                onChange={(e) => setJarSyncMonthlyBudgets(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-[var(--fh-accent)]"
              />
              <span className="text-[var(--fh-text-secondary)] leading-relaxed">
                Sekaligus perbarui batas <strong className="text-[var(--fh-text)]">Kantong Anggaran Bulanan</strong> sesuai pembagian toples terbaru.
              </span>
            </label>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--fh-border)]">
            <button
              type="button"
              onClick={() => {
                setJarEditorOpen(false);
                setSmartBudgetOpen(true);
              }}
              className="text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
            >
              Buka Panduan 5 Langkah →
            </button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setJarEditorOpen(false)}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={savingJarEditor}>
                {savingJarEditor ? 'Menyimpan...' : 'Simpan Isi Toples'}
              </Button>
            </div>
          </div>
        </form>
      </ModalShell>

      {/* Edit Budget Modal */}
      <ModalShell
        open={Boolean(editingBudget)}
        onClose={() => setEditingBudget(null)}
        title={editingBudget ? `Edit Kantong · ${editingBudget.categoryName}` : 'Edit Anggaran'}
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
            ? `Anggaran untuk kategori "${archiveBudgetTarget.categoryName}" akan dipindahkan ke arsip. Anda dapat mengaktifkannya kembali atau menghapusnya kapan saja.`
            : ''
        }
        confirmLabel="Ya, Arsipkan"
        cancelLabel="Batal"
        variant="primary"
        loading={submitting}
        onCancel={() => setArchiveBudgetTarget(null)}
        onConfirm={handleConfirmArchiveBudget}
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
        onCancel={() => setDeleteBudgetTarget(null)}
        onConfirm={handleConfirmDeleteBudget}
      />

      {/* Edit Category Modal (Name, Type, Emoji/Icon Picker, Color) */}
      <ModalShell
        open={Boolean(editingCat)}
        onClose={() => setEditingCat(null)}
        title="Edit Kategori"
        subtitle="Sesuaikan nama, ikon/emot, dan warna kantong kategori"
        maxWidth="sm"
      >
        <form onSubmit={handleSaveCategoryEdit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
              Ikon &amp; Nama Kategori
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={8}
                value={editCatIcon}
                onChange={(e) => setEditCatIcon(e.target.value)}
                aria-label="Ikon emoji kategori"
                className="h-11 w-14 text-center text-lg rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)] shrink-0"
              />
              <input
                type="text"
                required
                maxLength={60}
                value={editCatName}
                onChange={(e) => setEditCatName(e.target.value)}
                className={FH_INPUT_CLASS}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5">
              Pilih Ikon / Emot Cepat
            </label>
            <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5">
              {CATEGORY_ICON_PRESETS.map((preset) => (
                <button
                  key={preset.emoji}
                  type="button"
                  onClick={() => setEditCatIcon(preset.emoji)}
                  title={preset.label}
                  className={`h-9 rounded-[10px] border text-base flex items-center justify-center cursor-pointer transition-all ${
                    editCatIcon === preset.emoji
                      ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)] scale-105'
                      : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] hover:border-[var(--fh-border-strong)]'
                  }`}
                >
                  {preset.emoji}
                </button>
              ))}
            </div>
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
                Warna Kantong
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={editCatColor}
                  onChange={(e) => setEditCatColor(e.target.value)}
                  className="w-12 h-[44px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-1 cursor-pointer shrink-0"
                />
                <div className="flex flex-wrap gap-1.5">
                  {CATEGORY_COLOR_PRESETS.slice(0, 6).map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setEditCatColor(hex)}
                      style={{ backgroundColor: hex }}
                      aria-label={`Warna ${hex}`}
                      className={`h-6 w-6 rounded-full cursor-pointer ${
                        editCatColor.toLowerCase() === hex.toLowerCase()
                          ? 'ring-2 ring-offset-1 ring-[var(--fh-accent)]'
                          : ''
                      }`}
                    />
                  ))}
                </div>
              </div>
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
        onCancel={() => {
          setDeleteCatTarget(null);
          setDeleteCatImpact(null);
        }}
        onConfirm={handleConfirmDeleteCategory}
      />

      <SmartBudgetModal
        open={smartBudgetOpen}
        onClose={() => setSmartBudgetOpen(false)}
        initialSettings={smartBudgetSettings}
      />
    </div>
  );
}
