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
  MoreVertical,
  Pencil,
  PieChart,
  Plus,
  Repeat,
  RotateCcw,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Tag,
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
import { BudgetAndCategoryModals } from './BudgetAndCategoryModals';
import { BudgetJarEditorModal } from './BudgetJarEditorModal';
import { SmartBudgetModal } from './SmartBudgetModal';
import {
  Button,
  Card,
  Chip,
  CurrencyInput,
  EmptyState,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  getCategoryChartColor,
  PageHeader,
  ProgressBar,
  ProgressRing,
  SectionHeader,
  SegmentedControl,
  StatTile,
  StatusLabel,
  SurfaceCard,
} from '../ui/DesignSystem';

function BudgetEmptySvg() {
  return (
    <svg
      width="88"
      height="72"
      viewBox="0 0 88 72"
      fill="none"
      aria-hidden="true"
      className="mx-auto"
    >
      <circle cx="44" cy="36" r="24" fill="var(--fh-teal-soft)" />
      <path d="M44 12A24 24 0 0 1 68 36H44V12Z" fill="var(--fh-teal)" fillOpacity="0.65" />
      <path d="M44 36H68A24 24 0 0 1 32 56.78L44 36Z" fill="var(--fh-mint)" fillOpacity="0.45" />
      <circle cx="44" cy="36" r="10" fill="var(--fh-surface-2)" />
      <rect x="39" y="34" width="10" height="4" rx="2" fill="var(--fh-teal)" fillOpacity="0.7" />
    </svg>
  );
}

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
    accentText: 'text-[#1D4ED8] dark:text-[#60A5FA]',
    activeBorder:
      'border-[#1D4ED8]/45 dark:border-[#60A5FA]/45 bg-[#1D4ED8]/10 dark:bg-[#60A5FA]/15',
  },
  {
    id: 'WANTS',
    label: 'Keinginan',
    shortDesc: 'Gaya hidup, hiburan & jajan fleksibel',
    accentText: 'text-[#B45309] dark:text-[#FBBF24]',
    activeBorder:
      'border-[#B45309]/45 dark:border-[#FBBF24]/45 bg-[#B45309]/10 dark:bg-[#FBBF24]/15',
  },
  {
    id: 'NON_SPENDING',
    label: 'Tabungan & Transfer',
    shortDesc: 'Pos tabungan, investasi & pindah dana',
    accentText: 'text-[#047857] dark:text-[#34D399]',
    activeBorder:
      'border-[#047857]/45 dark:border-[#34D399]/45 bg-[#047857]/10 dark:bg-[#34D399]/15',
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

  const [smartBudgetSettings, setSmartBudgetSettings] = useState<SmartBudgetSettings | null>(null);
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
  const [jarDraftOverrides, setJarDraftOverrides] = useState<Record<string, number>>({});
  const [jarDraftDisabledIds, setJarDraftDisabledIds] = useState<string[]>([]);
  const [jarDraftSalary, setJarDraftSalary] = useState('');
  const [jarDraftNeedsPct, setJarDraftNeedsPct] = useState(50);
  const [jarDraftWantsPct, setJarDraftWantsPct] = useState(30);
  const [jarDraftSavingsPct, setJarDraftSavingsPct] = useState(20);
  const [jarSyncMonthlyBudgets, setJarSyncMonthlyBudgets] = useState(false);
  const [savingJarEditor, setSavingJarEditor] = useState(false);

  const [viewMode, setViewMode] = useState<BudgetViewMode>('grid');
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  const [showArchivedBudgets, setShowArchivedBudgets] = useState(false);
  const [openBudgetMenuId, setOpenBudgetMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (!openBudgetMenuId) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-budget-menu]')) {
        setOpenBudgetMenuId(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenBudgetMenuId(null);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [openBudgetMenuId]);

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

  const archivedBudgets = useMemo(() => budgets.filter((b) => b.status === 'ARCHIVED'), [budgets]);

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
      totalAllocated > 0 ? Math.round((totalUsed / totalAllocated) * 100) : totalUsed > 0 ? 100 : 0;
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
  }, [
    smartBudgetSettings,
    categories,
    sourceTxs,
    selectedMonthKey,
    goalTransfersInMonth,
    todayISO,
  ]);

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
    const nextOverrides: Record<string, number> = {};
    const nextDisabled: string[] = [];
    for (const lim of smartBudgetSettings.categoryLimits ?? []) {
      nextOverrides[lim.categoryId] = lim.allocatedAmount;
      if (!lim.enabled) nextDisabled.push(lim.categoryId);
    }
    setJarDraftMap(nextMap);
    setJarDraftOverrides(nextOverrides);
    setJarDraftDisabledIds(nextDisabled);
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
      categories: expenseCategories,
      categoryJars: jarDraftMap,
      overrides: jarDraftOverrides,
      disabledCategoryIds: jarDraftDisabledIds,
    });
  }, [
    jarDraftSalary,
    jarDraftNeedsPct,
    jarDraftWantsPct,
    jarDraftSavingsPct,
    expenseCategories,
    jarDraftMap,
    jarDraftOverrides,
    jarDraftDisabledIds,
  ]);

  const handleAddCategoryToJarEditor = async (payload: {
    name: string;
    jar: SmartBudgetJar;
    initialAmount?: number;
    existingCategory?: Category;
  }) => {
    if (!canManageFinance) {
      showToast('Hanya Pemilik, Admin, atau Keuangan yang dapat mengubah kategori.', 'error');
      return;
    }
    try {
      let targetCatId = '';
      if (payload.existingCategory) {
        const existing = payload.existingCategory;
        if (existing.type === 'EXPENSE') {
          if (!existing.isActive) {
            await editCategory(existing, { isActive: true });
          }
          targetCatId = existing.id;
        } else {
          const match = categories.find(
            (c) =>
              c.type === 'EXPENSE' &&
              c.name.trim().toLowerCase() === existing.name.trim().toLowerCase()
          );
          if (match) {
            if (!match.isActive) await editCategory(match, { isActive: true });
            targetCatId = match.id;
          } else {
            targetCatId = await addCategory({
              name: existing.name,
              type: 'EXPENSE',
              icon: existing.icon || '🏷️',
              color: existing.color || '#1D4ED8',
            });
          }
        }
      } else {
        const match = categories.find(
          (c) =>
            c.type === 'EXPENSE' &&
            c.name.trim().toLowerCase() === payload.name.trim().toLowerCase()
        );
        if (match) {
          if (!match.isActive) await editCategory(match, { isActive: true });
          targetCatId = match.id;
        } else {
          targetCatId = await addCategory({
            name: payload.name,
            type: 'EXPENSE',
            icon: '🏷️',
            color:
              payload.jar === 'NEEDS' ? '#1D4ED8' : payload.jar === 'WANTS' ? '#B45309' : '#047857',
          });
        }
      }

      setJarDraftMap((prev) => ({ ...prev, [targetCatId]: payload.jar }));
      setJarDraftDisabledIds((prev) => prev.filter((id) => id !== targetCatId));
      if (payload.initialAmount && payload.initialAmount > 0 && payload.jar !== 'NON_SPENDING') {
        setJarDraftOverrides((prev) => ({ ...prev, [targetCatId]: payload.initialAmount! }));
      }
      setJarEditorTab(payload.jar);
      showToast(`"${payload.name}" ditambahkan ke toples & Kategori Keuangan.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambah kategori ke toples.', 'error');
    }
  };

  const handleRenameCategoryInJarEditor = async (cat: Category, nextName: string) => {
    try {
      await editCategory(cat, { name: nextName });
      showToast(`Nama kategori diperbarui menjadi "${nextName}".`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah nama kategori.', 'error');
    }
  };

  const handleDeactivateCategoryInJarEditor = async (cat: Category) => {
    try {
      await editCategory(cat, { isActive: false });
      showToast(`"${cat.name}" dinonaktifkan dari toples & Kategori Keuangan.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menonaktifkan kategori.', 'error');
    }
  };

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
      const allDraftLimits = [
        ...jarDraftPlanPreview.needsAllocations,
        ...jarDraftPlanPreview.wantsAllocations,
      ].slice(0, 50);
      const enabledLimits = jarDraftPlanPreview.allEnabledLimits;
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
          categoryLimits: allDraftLimits,
          applyCategoryLimits: jarSyncMonthlyBudgets || smartBudgetSettings.applyCategoryLimits,
          workspaceId: activeWorkspaceId ?? smartBudgetSettings.workspaceId,
        },
        { knownExists: true }
      );

      if (
        jarSyncMonthlyBudgets &&
        activeWorkspaceId &&
        canManageFinance &&
        enabledLimits.length > 0
      ) {
        const res = await applySmartBudgetLimitsToWorkspace(
          activeWorkspaceId,
          firebaseUser,
          currentUserDisplayName,
          enabledLimits,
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
    const catColor = cat?.color || getCategoryChartColor(card.categoryName);
    const statusTone = card.over ? 'coral' : card.rawPct >= 80 ? 'amber' : 'mint';
    const statusLabel = card.over ? 'Melebihi' : card.rawPct >= 80 ? 'Waspada' : 'Aman';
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
      <SurfaceCard key={card.budgetId} className="flex flex-col justify-between gap-4">
        {/* Pocket Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <ProgressRing
              progress={card.pct}
              size={68}
              strokeWidth={6}
              tone={statusTone}
              ariaLabel={`Pemakaian ${card.categoryName} ${card.rawPct}%`}
            >
              <span className="font-mono text-xs font-bold tabular-nums-strict text-[var(--fh-text)] leading-none">
                {card.rawPct}%
              </span>
            </ProgressRing>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: catColor }}
                  aria-hidden="true"
                />
                <h3 className="font-display text-sm sm:text-base font-bold text-[var(--fh-text)] break-words">
                  {card.categoryName}
                </h3>
                <StatusLabel tone={statusTone} label={statusLabel} />
              </div>
              <p className="text-xs font-medium text-[var(--fh-text-secondary)]">
                {jarText} · {card.period === 'MONTHLY' ? 'Bulanan' : 'Tahunan'}
              </p>
            </div>
          </div>

          {canManageFinance && rawBudget && (
            <div className="shrink-0">
              {/* Desktop inline action icons */}
              <div className="hidden sm:flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEditBudget(rawBudget)}
                  aria-label={`Edit anggaran ${card.categoryName}`}
                  title="Edit batas anggaran"
                  className="fh-press min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setArchiveBudgetTarget(rawBudget)}
                  aria-label={`Arsipkan anggaran ${card.categoryName}`}
                  title="Arsipkan pos anggaran"
                  className="fh-press min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-amber)] hover:bg-[var(--fh-amber-soft)] cursor-pointer"
                >
                  <Archive className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteBudgetTarget(rawBudget)}
                  aria-label={`Hapus anggaran ${card.categoryName}`}
                  title="Hapus permanen pos anggaran"
                  className="fh-press min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Mobile overflow menu */}
              <div data-budget-menu className="relative sm:hidden">
                <button
                  type="button"
                  onClick={() =>
                    setOpenBudgetMenuId((prev) => (prev === card.budgetId ? null : card.budgetId))
                  }
                  aria-expanded={openBudgetMenuId === card.budgetId}
                  aria-haspopup="menu"
                  aria-label={`Menu aksi anggaran ${card.categoryName}`}
                  className="fh-press min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                >
                  <MoreVertical className="h-5 w-5" aria-hidden="true" />
                </button>
                {openBudgetMenuId === card.budgetId && (
                  <div
                    role="menu"
                    aria-label={`Aksi anggaran ${card.categoryName}`}
                    className="absolute right-0 top-[calc(100%+4px)] z-30 w-48 rounded-[16px] fh-surface-card fh-surface-modal p-1.5 space-y-0.5"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenBudgetMenuId(null);
                        openEditBudget(rawBudget);
                      }}
                      className="w-full min-h-[48px] px-3 rounded-[12px] flex items-center gap-2.5 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                    >
                      <Pencil
                        className="h-4 w-4 shrink-0 text-[var(--fh-teal)]"
                        aria-hidden="true"
                      />
                      <span>Edit Batas</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenBudgetMenuId(null);
                        setArchiveBudgetTarget(rawBudget);
                      }}
                      className="w-full min-h-[48px] px-3 rounded-[12px] flex items-center gap-2.5 text-xs font-semibold text-[var(--fh-amber)] hover:bg-[var(--fh-amber-soft)] cursor-pointer"
                    >
                      <Archive className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Arsipkan</span>
                    </button>
                    <div className="my-1 border-t border-[var(--fh-border)]" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenBudgetMenuId(null);
                        setDeleteBudgetTarget(rawBudget);
                      }}
                      className="w-full min-h-[48px] px-3 rounded-[12px] flex items-center gap-2.5 text-xs font-semibold text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Hapus</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Pocket Breakdown */}
        <div className="grid grid-cols-3 gap-2 rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/75 px-3.5 py-3 text-xs">
          <div className="min-w-0">
            <p className="text-xs text-[var(--fh-text-secondary)]">Terpakai</p>
            <p className="mt-1 font-mono font-bold tabular-nums-strict text-[var(--fh-text)] truncate">
              {formatCompactIDR(card.used)}
            </p>
          </div>
          <div className="min-w-0 text-center">
            <p className="text-xs text-[var(--fh-text-secondary)]">Batas</p>
            <p className="mt-1 font-mono font-semibold tabular-nums-strict text-[var(--fh-text-secondary)] truncate">
              {formatCompactIDR(card.allocatedAmount)}
            </p>
          </div>
          <div className="min-w-0 text-right">
            <p className="text-xs text-[var(--fh-text-secondary)]">
              {card.over ? 'Lewat' : 'Tersedia'}
            </p>
            <p
              className={`mt-1 font-mono font-bold tabular-nums-strict truncate ${
                card.over ? 'text-[var(--fh-coral)]' : 'text-[var(--fh-mint)]'
              }`}
            >
              {card.over ? '-' : '+'}
              {formatCompactIDR(Math.abs(card.remaining))}
            </p>
          </div>
        </div>

        {/* Pace comparison bar */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fh-text-secondary)]">
            <span>Laju pengeluaran</span>
            <span className="font-mono font-semibold tabular-nums-strict text-[var(--fh-text)]">
              {monthInfo.pacePct}% waktu berjalan
            </span>
          </div>
          <div className="relative pt-0.5 pb-1">
            <ProgressBar
              progress={card.pct}
              autoTone
              size="md"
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
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[var(--fh-text-secondary)]">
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
            className="w-full min-h-[48px] px-2 rounded-[12px] flex items-center justify-between text-xs font-semibold text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-1)] cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[var(--fh-accent)]" aria-hidden="true" />
              Riwayat 6 Bulan
            </span>
            {isHistoryOpen ? (
              <ChevronUp className="h-4 w-4 text-[var(--fh-text-muted)]" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--fh-text-muted)]" aria-hidden="true" />
            )}
          </button>

          {isHistoryOpen && (
            <div className="mt-2 rounded-[16px] bg-[var(--fh-surface-1)]/75 border border-[var(--fh-border)] px-3 py-3">
              <div className="grid grid-cols-6 gap-2 items-end h-28">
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
                      <span className="text-xs font-mono tabular-nums-strict text-[var(--fh-text-secondary)] truncate max-w-full">
                        {pt.spent > 0 ? formatCompactIDR(pt.spent).replace(/^Rp\s*/, '') : '0'}
                      </span>
                      <div className="w-full flex-1 flex items-end justify-center">
                        <div
                          style={{ height: `${heightPct}%` }}
                          className={`w-full max-w-[24px] rounded-t-[6px] transition-all ${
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
                        className={`text-xs font-medium ${
                          isAnchor
                            ? 'text-[var(--fh-accent)] font-bold'
                            : 'text-[var(--fh-text-secondary)]'
                        }`}
                      >
                        {pt.shortLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-2.5 text-xs text-[var(--fh-text-secondary)] text-center">
                Batas saat ini:{' '}
                <span className="font-mono tabular-nums-strict">
                  {formatIDR(card.allocatedAmount)}
                </span>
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
        title="Rencana · Anggaran & Smart Budget"
        subtitle="Atur kantong pengeluaran, kelola 3 toples Smart Budget, dan sesuaikan kategori"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="teal" size="md" onClick={() => setSmartBudgetOpen(true)}>
              <Wand2 className="h-4 w-4" aria-hidden="true" />
              {smartBudgetSettings ? 'Atur Smart Budget' : 'Buka Smart Budget'}
            </Button>
            {canManageFinance && categories.length === 0 && (
              <Button
                type="button"
                variant="emerald"
                size="md"
                disabled={submitting}
                onClick={() => void handleSeedCategories()}
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Isi Kategori Standar Indonesia
              </Button>
            )}
          </div>
        }
      />

      {/* Rencana Section Switcher */}
      {onNavigate && (
        <nav
          aria-label="Navigasi bagian Rencana"
          className="flex items-center gap-1.5 rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-2)] p-1.5 overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            aria-current="page"
            className="min-h-[48px] px-3.5 rounded-[12px] inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 bg-[var(--fh-teal)] text-white dark:text-[#0A1020] cursor-default"
          >
            <PieChart className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Anggaran &amp; Smart Budget</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('goals')}
            className="fh-press min-h-[48px] px-3.5 rounded-[12px] inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer"
          >
            <Target className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Target Tabungan ({activeGoalsCount})</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('bills')}
            className="fh-press min-h-[48px] px-3.5 rounded-[12px] inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer"
          >
            <Repeat className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Transaksi Berulang</span>
          </button>
        </nav>
      )}

      {/* Interactive Month Selector Bar */}
      <SurfaceCard padding="sm" className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setSelectedMonthKey((prev) => shiftYearMonthKey(prev, -1))}
          aria-label="Bulan sebelumnya"
          className="fh-press min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:border-[var(--fh-border-strong)] cursor-pointer"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="text-center min-w-0">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <p className="font-display text-sm sm:text-base font-bold text-[var(--fh-text)]">
              {monthInfo.monthLabel}
            </p>
            <Chip
              size="sm"
              tone={monthInfo.isCurrentMonth ? 'teal' : monthInfo.isPastMonth ? 'neutral' : 'gold'}
            >
              {monthInfo.isCurrentMonth
                ? 'Berjalan'
                : monthInfo.isPastMonth
                  ? 'Selesai'
                  : 'Mendatang'}
            </Chip>
          </div>
          <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)] tabular-nums-strict">
            {monthInfo.rangeLabel}
            {historyLoading ? ' · menyinkronkan...' : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSelectedMonthKey((prev) => shiftYearMonthKey(prev, 1))}
          aria-label="Bulan berikutnya"
          className="fh-press min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:border-[var(--fh-border-strong)] cursor-pointer"
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </SurfaceCard>

      {/* Smart Budget 3-Jar Visual Card */}
      {smartBudgetSettings && jarUsage ? (
        hideSmartJars ? (
          <SurfaceCard padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-[var(--fh-text-secondary)]">
              <Wand2 className="h-4 w-4 text-[var(--fh-accent)]" aria-hidden="true" />
              <span>
                Smart Budget aktif ({smartBudgetSettings.needsPct}/{smartBudgetSettings.wantsPct}/
                {smartBudgetSettings.savingsPct}) · Sisa Kebutuhan{' '}
                <strong className="font-mono tabular-nums-strict text-[var(--fh-text)]">
                  {formatCompactIDR(jarUsage.needsRemaining)}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="md"
                variant="ghost"
                onClick={() => setHideSmartJars(false)}
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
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
                  <Wand2 className="h-4 w-4 text-[var(--fh-accent)] shrink-0" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
                    Smart Budget · 3 Toples
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
                  Gaji{' '}
                  <span className="font-mono font-semibold tabular-nums-strict text-[var(--fh-text)]">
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
                  className="min-h-[48px] inline-flex items-center gap-1.5 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3.5 text-xs font-semibold text-[var(--fh-text)] hover:border-[var(--fh-accent)] cursor-pointer"
                >
                  <Pencil className="h-4 w-4 text-[var(--fh-accent)]" aria-hidden="true" />
                  Edit Isi Toples
                </button>
                <button
                  type="button"
                  onClick={() => setSmartBudgetOpen(true)}
                  aria-label={`Ubah rasio Smart Budget ${smartBudgetSettings.needsPct}/${smartBudgetSettings.wantsPct}/${smartBudgetSettings.savingsPct}`}
                  className="min-h-[48px] inline-flex items-center gap-1.5 rounded-[12px] border border-[var(--fh-accent)]/30 bg-[var(--fh-accent-soft)] px-3.5 text-xs font-mono font-bold tabular-nums-strict text-[var(--fh-accent)] hover:opacity-90 cursor-pointer"
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  {smartBudgetSettings.needsPct}/{smartBudgetSettings.wantsPct}/
                  {smartBudgetSettings.savingsPct}
                </button>
              </div>
            </div>

            {/* 3 Liquid Tank Visualization */}
            <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/75 p-4 sm:p-5">
              <div className="grid grid-cols-12 gap-3 sm:gap-4 items-end">
                {/* KEBUTUHAN JAR */}
                <button
                  type="button"
                  onClick={() => openJarEditor('NEEDS')}
                  aria-label="Edit isi toples Kebutuhan"
                  className="col-span-5 flex flex-col items-center group cursor-pointer focus:outline-none"
                >
                  <div className="w-16 h-2 rounded-full bg-[#1D4ED8] dark:bg-[#60A5FA] mb-1 shadow-sm opacity-90 group-hover:scale-105 transition-transform" />
                  <div className="relative w-full h-32 sm:h-36 rounded-[16px] border border-[#1D4ED8]/35 dark:border-[#60A5FA]/35 bg-[var(--fh-surface-2)] overflow-hidden p-1 group-hover:border-[#1D4ED8]/75 transition-colors">
                    <div
                      style={{ height: `${jarUsage.needsFillPct}%` }}
                      className="absolute left-1 right-1 bottom-1 rounded-[12px] bg-[#1D4ED8]/85 dark:bg-[#60A5FA]/85 transition-[height] duration-500 ease-out"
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
                  <div className="w-14 h-2 rounded-full bg-[#B45309] dark:bg-[#FBBF24] mb-1 shadow-sm opacity-90 group-hover:scale-105 transition-transform" />
                  <div className="relative w-full h-32 sm:h-36 rounded-[16px] border border-[#B45309]/35 dark:border-[#FBBF24]/35 bg-[var(--fh-surface-2)] overflow-hidden p-1 group-hover:border-[#B45309]/75 transition-colors">
                    <div
                      style={{ height: `${jarUsage.wantsFillPct}%` }}
                      className="absolute left-1 right-1 bottom-1 rounded-[12px] bg-[#B45309]/85 dark:bg-[#FBBF24]/85 transition-[height] duration-500 ease-out"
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
                  <div className="w-10 h-2 rounded-full bg-[#047857] dark:bg-[#34D399] mb-1 shadow-sm opacity-90 group-hover:scale-105 transition-transform" />
                  <div className="relative w-full h-32 sm:h-36 rounded-[16px] border border-[#047857]/35 dark:border-[#34D399]/35 bg-[var(--fh-surface-2)] overflow-hidden p-1 group-hover:border-[#047857]/75 transition-colors">
                    <div
                      style={{ height: `${jarUsage.savingsFillPct}%` }}
                      className="absolute left-1 right-1 bottom-1 rounded-[12px] bg-[#047857]/85 dark:bg-[#34D399]/85 transition-[height] duration-500 ease-out"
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
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
                <div className="min-w-0 flex flex-col items-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-3">
                  <p className="text-xs font-bold text-[var(--fh-text)]">Kebutuhan</p>
                  <p className="mt-1 font-mono text-sm font-bold tabular-nums-strict text-[var(--fh-text)] truncate max-w-full">
                    {formatCompactIDR(jarUsage.needsRemaining)}
                  </p>
                  <p className="text-xs font-mono tabular-nums-strict text-[var(--fh-mint)] truncate max-w-full">
                    {formatCompactIDR(jarUsage.needsDailySafe)}/hari
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)] truncate max-w-full">
                    Terpakai {formatCompactIDR(jarUsage.needsSpent)} · {jarCategoryCounts.NEEDS} kat
                  </p>
                  <button
                    type="button"
                    onClick={() => openJarEditor('NEEDS')}
                    className="mt-2.5 w-full min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-3 text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] hover:border-[var(--fh-accent)] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit Isi
                  </button>
                </div>

                <div className="min-w-0 flex flex-col items-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-3">
                  <p className="text-xs font-bold text-[var(--fh-text)]">Keinginan</p>
                  <p className="mt-1 font-mono text-sm font-bold tabular-nums-strict text-[var(--fh-text)] truncate max-w-full">
                    {formatCompactIDR(jarUsage.wantsRemaining)}
                  </p>
                  <p className="text-xs font-mono tabular-nums-strict text-[var(--fh-mint)] truncate max-w-full">
                    {formatCompactIDR(jarUsage.wantsDailySafe)}/hari
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)] truncate max-w-full">
                    Terpakai {formatCompactIDR(jarUsage.wantsSpent)} · {jarCategoryCounts.WANTS} kat
                  </p>
                  <button
                    type="button"
                    onClick={() => openJarEditor('WANTS')}
                    className="mt-2.5 w-full min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-3 text-xs font-semibold text-[#B45309] dark:text-[#FBBF24] hover:border-[var(--fh-amber)] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit Isi
                  </button>
                </div>

                <div className="min-w-0 flex flex-col items-center rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-3">
                  <p className="text-xs font-bold text-[var(--fh-text)]">Tabungan</p>
                  <p className="mt-1 font-mono text-sm font-bold tabular-nums-strict text-[var(--fh-text)] truncate max-w-full">
                    {formatCompactIDR(jarUsage.savingsCollected)}
                  </p>
                  <p className="text-xs font-mono tabular-nums-strict text-[#B45309] dark:text-[#FBBF24] truncate max-w-full">
                    dari {formatCompactIDR(jarUsage.savingsTarget)}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)] truncate max-w-full">
                    {jarCategoryCounts.NON_SPENDING} pos
                  </p>
                  <button
                    type="button"
                    onClick={() => openJarEditor('NON_SPENDING')}
                    className="mt-2.5 w-full min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-3 text-xs font-semibold text-[#047857] dark:text-[#34D399] hover:border-[var(--fh-mint)] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit Isi
                  </button>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[var(--fh-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fh-text-secondary)]">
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
                  className="min-h-[48px] px-3 rounded-[12px] inline-flex items-center gap-1.5 font-semibold text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface)] cursor-pointer"
                >
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                  Sembunyikan Smart Budget
                </button>
              </div>
            </div>
          </SurfaceCard>
        )
      ) : (
        <SurfaceCard className="border-[var(--fh-teal)]/25 bg-[var(--fh-surface-2)]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[var(--fh-teal)]">
                <Wand2 className="h-4 w-4" aria-hidden="true" />
                <span>Smart Budget · Pembagian 3 Toples</span>
              </div>
              <p className="text-sm font-bold text-[var(--fh-text)]">
                Bagi gaji bulanan otomatis ke Kebutuhan, Keinginan &amp; Tabungan
              </p>
              <p className="text-xs text-[var(--fh-text-secondary)]">
                Panduan 5 langkah (Gaji → Sortir → Bagi → Target → Struk) untuk langsung memasang
                batas anggaran per kategori dan visual 3 toples.
              </p>
            </div>
            <Button
              type="button"
              variant="teal"
              size="md"
              onClick={() => setSmartBudgetOpen(true)}
              className="shrink-0"
            >
              <Wand2 className="h-4 w-4" aria-hidden="true" />
              Mulai Smart Budget
            </Button>
          </div>
        </SurfaceCard>
      )}

      {/* Overall Budget Health Hero Banner */}
      <Card variant="hero" padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-slate-300">
              KESEHATAN ANGGARAN KESELURUHAN
            </p>
            <p className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-white tabular-nums-strict">
              {budgetTotals.overallPct}%
            </p>
            <p className="mt-1 text-xs font-mono tabular-nums-strict text-slate-300">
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
          <div className="mt-2 flex items-center justify-between text-xs text-slate-300">
            <span>{monthRangeBounds.startLabel}</span>
            <span className="font-medium text-slate-200 tabular-nums-strict">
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
                  className={`min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] cursor-pointer transition-colors ${
                    viewMode === 'grid'
                      ? 'bg-[var(--fh-surface-3)] text-[var(--fh-text)] shadow-xs'
                      : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label="Tampilan daftar"
                  className={`min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] cursor-pointer transition-colors ${
                    viewMode === 'list'
                      ? 'bg-[var(--fh-surface-3)] text-[var(--fh-text)] shadow-xs'
                      : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
                  }`}
                >
                  <List className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {displayedBudgets.length === 0 ? (
            <SurfaceCard>
              <EmptyState
                illustration={<BudgetEmptySvg />}
                title="Belum ada pos anggaran aktif"
                description="Gunakan Smart Budget atau formulir di samping untuk menetapkan batas pengeluaran bulanan atau tahunan."
                action={
                  <Button
                    type="button"
                    variant="teal"
                    size="md"
                    onClick={() => setSmartBudgetOpen(true)}
                  >
                    <Wand2 className="h-4 w-4" aria-hidden="true" />
                    Buka Smart Budget
                  </Button>
                }
              />
            </SurfaceCard>
          ) : (
            <div
              className={
                viewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 gap-4' : 'space-y-3.5'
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
                className="w-full min-h-[48px] px-2 rounded-[12px] flex items-center justify-between text-xs font-semibold text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-1)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Archive className="h-4 w-4 text-[var(--fh-text-muted)]" aria-hidden="true" />
                  Kantong Anggaran Diarsipkan ({archivedBudgets.length})
                </span>
                {showArchivedBudgets ? (
                  <ChevronUp className="h-4 w-4 text-[var(--fh-text-muted)]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[var(--fh-text-muted)]" aria-hidden="true" />
                )}
              </button>

              {showArchivedBudgets && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--fh-border)]">
                  {archivedBudgets.map((b) => {
                    const cat = categoryMap.get(b.categoryId);
                    const catColor = cat?.color || '#1D4ED8';
                    return (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-2 rounded-[16px] border border-dashed border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)]/60 px-3.5 py-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            style={{
                              backgroundColor: `${catColor}1F`,
                              color: catColor,
                            }}
                            className="h-10 w-10 rounded-full border border-[var(--fh-border)] flex items-center justify-center shrink-0"
                          >
                            <Tag className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--fh-text)] truncate">
                              {b.categoryName}
                            </p>
                            <p className="text-xs font-mono tabular-nums-strict text-[var(--fh-text-secondary)] truncate">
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
                              className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-mint)] hover:bg-[var(--fh-mint-soft)] cursor-pointer"
                            >
                              <RotateCcw className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => setDeleteBudgetTarget(b)}
                              title="Hapus permanen anggaran"
                              aria-label={`Hapus permanen anggaran ${b.categoryName}`}
                              className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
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
                <label
                  htmlFor="budget-create-category"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
                >
                  Kategori Pengeluaran
                </label>
                <select
                  id="budget-create-category"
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
                <label
                  htmlFor="budget-create-period"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
                >
                  Periode
                </label>
                <select
                  id="budget-create-period"
                  value={budgetPeriod}
                  onChange={(e) => setBudgetPeriod(e.target.value as BudgetPeriod)}
                  className={FH_SELECT_CLASS}
                >
                  <option value="MONTHLY">Bulanan</option>
                  <option value="ANNUAL">Tahunan</option>
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="budget-create-amount"
                    className="block text-xs font-medium text-[var(--fh-text-secondary)]"
                  >
                    Alokasi Anggaran (IDR)
                  </label>
                  {Number(allocatedAmount) > 0 && (
                    <span className="text-xs font-mono tabular-nums-strict text-[var(--fh-mint)]">
                      {formatCompactIDR(Number(allocatedAmount))}
                    </span>
                  )}
                </div>
                <CurrencyInput
                  id="budget-create-amount"
                  required
                  value={allocatedAmount}
                  onValueChange={(rawStr) => setAllocatedAmount(rawStr)}
                  placeholder="Rp 2.000.000"
                />
              </div>
              <Button
                type="submit"
                variant="teal"
                size="md"
                disabled={submitting || expenseCategories.length === 0}
                className="w-full"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Menyimpan...' : 'Simpan Kantong Anggaran'}
              </Button>
            </form>
          </SurfaceCard>
        )}
      </div>

      {/* Categories Section */}
      <SurfaceCard className="space-y-5">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-2">
              <div>
                <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
                  Kategori Keuangan ({activeCategories.length})
                </h2>
                <p className="text-xs text-[var(--fh-text-secondary)]">
                  Sesuaikan ikon, warna kantong, nonaktifkan sementara, atau hapus kategori kustom
                  secara permanen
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
                  className="min-h-[48px] min-w-[48px] px-3 rounded-[12px] border flex items-center justify-center gap-1.5 text-lg shrink-0 cursor-pointer hover:opacity-90"
                >
                  <span>{catIcon || '📦'}</span>
                  <Smile className="h-4 w-4 text-[var(--fh-text-muted)]" aria-hidden="true" />
                </button>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  aria-label="Nama kategori baru"
                  placeholder="Nama kategori baru"
                  className={`${FH_INPUT_CLASS} flex-1 min-w-[160px] sm:w-44 text-xs`}
                />
                <select
                  aria-label="Jenis kategori baru"
                  value={catType}
                  onChange={(e) => {
                    const nextType = e.target.value as CategoryType;
                    setCatType(nextType);
                    if (catIcon === '🍽️' && nextType === 'INCOME') setCatIcon('💼');
                    if (catIcon === '💼' && nextType === 'EXPENSE') setCatIcon('🍽️');
                  }}
                  className={`${FH_SELECT_CLASS} w-full sm:w-40 text-xs`}
                >
                  <option value="EXPENSE">Pengeluaran</option>
                  <option value="INCOME">Pemasukan</option>
                </select>
                <Button
                  type="submit"
                  variant="teal"
                  size="md"
                  disabled={submitting}
                  className="shrink-0"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Tambah
                </Button>
              </form>
            )}
          </div>

          {/* Inline Emoji & Color Picker Tray for New Category */}
          {canManageFinance && addIconPickerOpen && (
            <div className="rounded-[16px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)]/85 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--fh-text)]">
                  Pilih Ikon / Emot &amp; Warna Kategori Baru
                </p>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="cat-custom-emoji"
                    className="text-xs text-[var(--fh-text-secondary)]"
                  >
                    Ketik emot sendiri:
                  </label>
                  <input
                    id="cat-custom-emoji"
                    type="text"
                    maxLength={8}
                    value={catIcon}
                    onChange={(e) => setCatIcon(e.target.value)}
                    placeholder="🍽️"
                    className="min-h-[48px] w-16 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] text-center text-base text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)]"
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
                    aria-label={`Pilih ikon ${preset.label}`}
                    className={`min-h-[48px] rounded-[12px] border text-lg flex items-center justify-center cursor-pointer transition-all ${
                      catIcon === preset.emoji
                        ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                        : 'border-[var(--fh-border)] bg-[var(--fh-surface)] hover:border-[var(--fh-border-strong)]'
                    }`}
                  >
                    {preset.emoji}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-[var(--fh-text-secondary)] mr-1">Warna:</span>
                  {CATEGORY_COLOR_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setCatColor(hex)}
                      aria-label={`Pilih warna ${hex}`}
                      className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] cursor-pointer hover:bg-[var(--fh-surface-3)] transition-colors"
                    >
                      <span
                        style={{ backgroundColor: hex }}
                        className={`h-7 w-7 rounded-full flex items-center justify-center transition-transform ${
                          catColor === hex
                            ? 'ring-2 ring-offset-2 ring-[var(--fh-accent)] scale-110'
                            : ''
                        }`}
                      >
                        {catColor === hex && (
                          <Check className="h-3.5 w-3.5 text-white" strokeWidth={2.5} />
                        )}
                      </span>
                    </button>
                  ))}
                </div>
                <Button
                  type="button"
                  size="md"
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
              const accentColor = cat.color || getCategoryChartColor(cat.name);
              const emoji = resolveCategoryEmoji(cat);
              const assignedJar =
                cat.type === 'EXPENSE'
                  ? (smartBudgetSettings?.categoryJars?.[cat.id] ?? suggestCategoryJar(cat.name))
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
                      className="h-11 w-11 rounded-full border flex items-center justify-center text-lg leading-none shrink-0"
                    >
                      {emoji}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--fh-text)] truncate">
                        {cat.name}
                      </p>
                      <p className="text-xs font-medium text-[var(--fh-text-secondary)] truncate">
                        <span
                          className={
                            cat.type === 'INCOME'
                              ? 'text-[var(--fh-mint)] font-semibold'
                              : 'text-[var(--fh-text-secondary)]'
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
                        className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleToggleCategoryActive(cat)}
                        aria-label={`Nonaktifkan kategori ${cat.name}`}
                        title="Arsipkan / Nonaktifkan sementara"
                        className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-amber)] hover:bg-[var(--fh-amber-soft)] cursor-pointer"
                      >
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void openDeleteCategoryDialog(cat)}
                        aria-label={`Hapus kategori ${cat.name}`}
                        title="Hapus permanen kategori"
                        className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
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
            <h3 className="text-xs font-semibold text-[var(--fh-text-secondary)] mb-3">
              Kategori Dinonaktifkan ({inactiveCategories.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {inactiveCategories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-2 rounded-[16px] border border-dashed border-[var(--fh-border-strong)] px-3.5 py-2.5 opacity-85"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-base leading-none shrink-0">
                      {resolveCategoryEmoji(cat)}
                    </span>
                    <p className="text-xs font-medium text-[var(--fh-text-secondary)] truncate">
                      {cat.name}
                    </p>
                  </div>
                  {canManageFinance && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleToggleCategoryActive(cat)}
                        className="min-h-[48px] inline-flex items-center gap-1.5 rounded-[12px] px-3 text-xs font-semibold text-[var(--fh-mint)] hover:bg-[var(--fh-mint-soft)] cursor-pointer"
                      >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                        Aktifkan
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void openDeleteCategoryDialog(cat)}
                        aria-label={`Hapus permanen kategori ${cat.name}`}
                        title="Hapus permanen kategori"
                        className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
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
      <BudgetJarEditorModal
        open={jarEditorOpen}
        onClose={() => setJarEditorOpen(false)}
        jarTabs={JAR_TABS}
        jarEditorTab={jarEditorTab}
        onChangeTab={setJarEditorTab}
        allCategories={categories}
        expenseCategories={expenseCategories}
        jarDraftMap={jarDraftMap}
        onChangeCategoryJar={(catId, jar) => setJarDraftMap((prev) => ({ ...prev, [catId]: jar }))}
        jarDraftOverrides={jarDraftOverrides}
        onChangeCategoryOverride={(catId, amount) => {
          setJarDraftOverrides((prev) => {
            const next = { ...prev };
            if (amount === undefined) {
              delete next[catId];
            } else {
              next[catId] = amount;
            }
            return next;
          });
        }}
        jarDraftDisabledIds={jarDraftDisabledIds}
        onToggleCategoryEnabled={(catId) =>
          setJarDraftDisabledIds((prev) =>
            prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
          )
        }
        jarDraftPlanPreview={jarDraftPlanPreview}
        jarDraftSalary={jarDraftSalary}
        onChangeSalary={setJarDraftSalary}
        jarDraftNeedsPct={jarDraftNeedsPct}
        jarDraftWantsPct={jarDraftWantsPct}
        jarDraftSavingsPct={jarDraftSavingsPct}
        onChangeRatio={handleJarRatioChange}
        smartBudgetSettings={smartBudgetSettings}
        onNavigate={onNavigate}
        canManageFinance={canManageFinance}
        jarSyncMonthlyBudgets={jarSyncMonthlyBudgets}
        onChangeSyncMonthlyBudgets={setJarSyncMonthlyBudgets}
        onAddCategoryToJar={handleAddCategoryToJarEditor}
        onRenameCategoryInJar={handleRenameCategoryInJarEditor}
        onDeactivateCategoryInJar={handleDeactivateCategoryInJarEditor}
        onDeleteCategoryPermanent={(cat) => void openDeleteCategoryDialog(cat)}
        saving={savingJarEditor}
        onSubmit={handleSaveJarEditor}
        onOpenWizard={() => {
          setJarEditorOpen(false);
          setSmartBudgetOpen(true);
        }}
      />

      {/* Budget & Category Edit/Archive/Delete Modals */}
      <BudgetAndCategoryModals
        editingBudget={editingBudget}
        onCloseEditingBudget={() => setEditingBudget(null)}
        editBudgetPeriod={editBudgetPeriod}
        onChangeEditBudgetPeriod={setEditBudgetPeriod}
        editBudgetAmount={editBudgetAmount}
        onChangeEditBudgetAmount={setEditBudgetAmount}
        onSubmitBudgetEdit={handleSaveBudgetEdit}
        archiveBudgetTarget={archiveBudgetTarget}
        onCancelArchiveBudget={() => setArchiveBudgetTarget(null)}
        onConfirmArchiveBudget={handleConfirmArchiveBudget}
        deleteBudgetTarget={deleteBudgetTarget}
        onCancelDeleteBudget={() => setDeleteBudgetTarget(null)}
        onConfirmDeleteBudget={handleConfirmDeleteBudget}
        editingCat={editingCat}
        onCloseEditingCat={() => setEditingCat(null)}
        editCatIcon={editCatIcon}
        onChangeEditCatIcon={setEditCatIcon}
        editCatName={editCatName}
        onChangeEditCatName={setEditCatName}
        editCatType={editCatType}
        onChangeEditCatType={setEditCatType}
        editCatColor={editCatColor}
        onChangeEditCatColor={setEditCatColor}
        onSubmitCategoryEdit={handleSaveCategoryEdit}
        deleteCatTarget={deleteCatTarget}
        inspectingCatDelete={inspectingCatDelete}
        deleteCatImpact={deleteCatImpact}
        onCancelDeleteCat={() => {
          setDeleteCatTarget(null);
          setDeleteCatImpact(null);
        }}
        onConfirmDeleteCat={handleConfirmDeleteCategory}
        submitting={submitting}
      />

      <SmartBudgetModal
        open={smartBudgetOpen}
        onClose={() => setSmartBudgetOpen(false)}
        initialSettings={smartBudgetSettings}
      />
    </div>
  );
}
