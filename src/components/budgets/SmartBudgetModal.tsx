import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  Layers,
  Receipt,
  Search,
  Sliders,
  Sparkles,
  Tag,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import {
  applySmartBudgetLimitsToWorkspace,
  saveSmartBudgetSettings,
} from '../../services/budgetSettingsService';
import type {
  GoalIconKey,
  SmartBudgetJar,
  SmartBudgetRecipeId,
  SmartBudgetSettings,
  SmartBudgetTargetType,
} from '../../types/finance';
import {
  SMART_BUDGET_RECIPES,
  buildSmartBudgetPlan,
  calculateSmartBudgetTarget,
  createDefaultSmartBudgetSettings,
  normalizeSmartBudgetRatios,
  suggestCategoryJar,
} from '../../utils/budgetTools';
import { computePeriodSummary } from '../../utils/financialCalculations';
import {
  formatCompactIDR,
  formatIDR,
  formatMonthYearID,
  getTodayISO,
  roundIDR,
} from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import { Button, Chip, FH_INPUT_CLASS, ModalShell } from '../ui/DesignSystem';

interface SmartBudgetModalProps {
  open: boolean;
  onClose: () => void;
  initialSettings: SmartBudgetSettings | null;
}

type WizardStep = 1 | 2 | 3 | 4 | 5;

const STEP_META: readonly { step: WizardStep; label: string; shortLabel: string }[] = [
  { step: 1, label: 'Gaji', shortLabel: 'Gaji' },
  { step: 2, label: 'Sortir', shortLabel: 'Sortir' },
  { step: 3, label: 'Bagi', shortLabel: 'Bagi' },
  { step: 4, label: 'Target', shortLabel: 'Target' },
  { step: 5, label: 'Struk', shortLabel: 'Struk' },
];

const TARGET_TYPES: readonly {
  type: Exclude<SmartBudgetTargetType, 'NONE'>;
  label: string;
  defaultName: string;
}[] = [
  { type: 'EMERGENCY_FUND', label: 'Dana darurat', defaultName: 'Dana Darurat' },
  { type: 'VACATION', label: 'Liburan', defaultName: 'Dana Liburan' },
  { type: 'HOME', label: 'Rumah', defaultName: 'Tabungan Rumah' },
  { type: 'CUSTOM', label: 'Bikin sendiri', defaultName: 'Target Tabungan' },
];

const JAR_OPTIONS: readonly {
  id: SmartBudgetJar;
  title: string;
  subtitle: string;
  accentClass: string;
  dotClass: string;
}[] = [
  {
    id: 'NEEDS',
    title: 'Kebutuhan',
    subtitle: 'wajib tiap bulan',
    accentClass:
      'border-[#1D4ED8]/45 bg-[#1D4ED8]/10 text-[#1D4ED8] dark:border-[#60A5FA]/45 dark:bg-[#60A5FA]/10 dark:text-[#60A5FA] hover:opacity-90',
    dotClass: 'bg-[#1D4ED8] dark:bg-[#60A5FA]',
  },
  {
    id: 'WANTS',
    title: 'Keinginan',
    subtitle: 'boleh ditunda',
    accentClass:
      'border-[#B45309]/45 bg-[#B45309]/10 text-[#B45309] dark:border-[#FBBF24]/45 dark:bg-[#FBBF24]/10 dark:text-[#FBBF24] hover:opacity-90',
    dotClass: 'bg-[#B45309] dark:bg-[#FBBF24]',
  },
  {
    id: 'NON_SPENDING',
    title: 'Bukan belanja',
    subtitle: 'cuma pindah uang',
    accentClass:
      'border-[var(--fh-border-strong)] bg-[var(--fh-surface-3)] text-[var(--fh-text-secondary)] hover:opacity-90',
    dotClass: 'bg-[var(--fh-mint)]',
  },
];

function formatDurationID(months: number): string {
  if (months <= 0) return 'Fleksibel';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y > 0 && m > 0) return `${y} thn ${m} bln lagi`;
  if (y > 0) return `${y} thn lagi`;
  return `${m} bln lagi`;
}

export function SmartBudgetModal({ open, onClose, initialSettings }: SmartBudgetModalProps) {
  const { firebaseUser, userProfile } = useAuth();
  const {
    activeWorkspaceId,
    categories,
    budgets,
    goals,
    transactions,
    canManageFinance,
    seedDefaultCategories,
    addGoal,
  } = useWorkspace();
  const { showToast } = useToast();

  const uid = firebaseUser?.uid ?? '';
  const todayISO = getTodayISO();
  const currentMonthPrefix = todayISO.slice(0, 7);

  const detectedMonthlyIncome = useMemo(() => {
    const monthTxs = transactions.filter((t) => t.transactionDate.startsWith(currentMonthPrefix));
    return computePeriodSummary(monthTxs).income;
  }, [transactions, currentMonthPrefix]);

  const activeExpenseCategories = useMemo(
    () => categories.filter((c) => c.isActive && c.type === 'EXPENSE'),
    [categories]
  );

  // Wizard state
  const [step, setStep] = useState<WizardStep>(1);
  const [salaryInput, setSalaryInput] = useState<string>('3500000');
  const [categoryJars, setCategoryJars] = useState<Record<string, SmartBudgetJar>>({});
  const [reviewedIds, setReviewedIds] = useState<string[]>([]);
  const [jarSearch, setJarSearch] = useState('');
  const [expandedJar, setExpandedJar] = useState<SmartBudgetJar | null>('NEEDS');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);

  const [needsPct, setNeedsPct] = useState<number>(50);
  const [wantsPct, setWantsPct] = useState<number>(30);
  const [savingsPct, setSavingsPct] = useState<number>(20);
  const [recipeId, setRecipeId] = useState<SmartBudgetRecipeId>('balanced');

  const [targetType, setTargetType] = useState<SmartBudgetTargetType>('EMERGENCY_FUND');
  const [targetName, setTargetName] = useState<string>('Dana Darurat');
  const [targetMonths, setTargetMonths] = useState<number>(15);
  const [customGoalInput, setCustomGoalInput] = useState<string>('10500000');

  const [amountOverrides, setAmountOverrides] = useState<Record<string, number>>({});
  const [disabledCategoryIds, setDisabledCategoryIds] = useState<string[]>([]);
  const [syncToGoals, setSyncToGoals] = useState<boolean>(true);
  const [saving, setSaving] = useState(false);

  // Hydrate when modal opens
  useEffect(() => {
    if (!open) return;
    const base = initialSettings ?? createDefaultSmartBudgetSettings(uid || 'guest');
    setStep(1);
    setSalaryInput(String(base.monthlyNetSalary || 3_500_000));

    const nextJars: Record<string, SmartBudgetJar> = {};
    for (const cat of activeExpenseCategories) {
      nextJars[cat.id] = base.categoryJars?.[cat.id] ?? suggestCategoryJar(cat.name);
    }
    setCategoryJars(nextJars);
    setReviewedIds(
      initialSettings
        ? activeExpenseCategories.filter((c) => Boolean(base.categoryJars?.[c.id])).map((c) => c.id)
        : []
    );
    setJarSearch('');
    setEditingCatId(null);

    const ratios = normalizeSmartBudgetRatios(base.needsPct, base.wantsPct, base.savingsPct);
    setNeedsPct(ratios.needsPct);
    setWantsPct(ratios.wantsPct);
    setSavingsPct(ratios.savingsPct);
    setRecipeId(base.recipeId ?? 'balanced');

    setTargetType(base.targetType ?? 'EMERGENCY_FUND');
    setTargetName(base.targetName || 'Dana Darurat');
    setTargetMonths(base.targetMonths > 0 ? base.targetMonths : 15);
    setCustomGoalInput(String(base.targetGoalAmount || 10_500_000));

    const overridesMap: Record<string, number> = {};
    const disabledList: string[] = [];
    for (const limitItem of base.categoryLimits ?? []) {
      overridesMap[limitItem.categoryId] = limitItem.allocatedAmount;
      if (!limitItem.enabled) disabledList.push(limitItem.categoryId);
    }
    setAmountOverrides(overridesMap);
    setDisabledCategoryIds(disabledList);
    setSyncToGoals(true);
  }, [open, initialSettings, uid, activeExpenseCategories]);

  // Keep categoryJars populated if categories get seeded while modal is open
  useEffect(() => {
    if (!open || activeExpenseCategories.length === 0) return;
    setCategoryJars((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const cat of activeExpenseCategories) {
        if (!next[cat.id]) {
          next[cat.id] = suggestCategoryJar(cat.name);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [open, activeExpenseCategories]);

  const monthlyNetSalary = useMemo(
    () => Math.max(0, roundIDR(Number(salaryInput) || 0)),
    [salaryInput]
  );

  const plan = useMemo(
    () =>
      buildSmartBudgetPlan({
        monthlyNetSalary,
        needsPct,
        wantsPct,
        savingsPct,
        categories: activeExpenseCategories,
        categoryJars,
        overrides: amountOverrides,
        disabledCategoryIds,
      }),
    [
      monthlyNetSalary,
      needsPct,
      wantsPct,
      savingsPct,
      activeExpenseCategories,
      categoryJars,
      amountOverrides,
      disabledCategoryIds,
    ]
  );

  const projection = useMemo(
    () =>
      calculateSmartBudgetTarget({
        monthlyNetSalary,
        needsPct,
        wantsPct,
        savingsPct,
        targetType,
        targetMonths,
        customGoalAmount: Math.max(0, roundIDR(Number(customGoalInput) || 0)),
        referenceDateISO: todayISO,
      }),
    [
      monthlyNetSalary,
      needsPct,
      wantsPct,
      savingsPct,
      targetType,
      targetMonths,
      customGoalInput,
      todayISO,
    ]
  );

  // Categorized lists for Step 2
  const jarBuckets = useMemo(() => {
    const q = jarSearch.trim().toLowerCase();
    const needs = activeExpenseCategories.filter(
      (c) => (categoryJars[c.id] ?? suggestCategoryJar(c.name)) === 'NEEDS'
    );
    const wants = activeExpenseCategories.filter(
      (c) => (categoryJars[c.id] ?? suggestCategoryJar(c.name)) === 'WANTS'
    );
    const nonSpending = activeExpenseCategories.filter(
      (c) => (categoryJars[c.id] ?? suggestCategoryJar(c.name)) === 'NON_SPENDING'
    );
    const matchesQuery = (name: string) => !q || name.toLowerCase().includes(q);
    return {
      NEEDS: needs,
      WANTS: wants,
      NON_SPENDING: nonSpending,
      filtered: {
        NEEDS: needs.filter((c) => matchesQuery(c.name)),
        WANTS: wants.filter((c) => matchesQuery(c.name)),
        NON_SPENDING: nonSpending.filter((c) => matchesQuery(c.name)),
      },
    };
  }, [activeExpenseCategories, categoryJars, jarSearch]);

  const unreviewedCategories = useMemo(
    () => activeExpenseCategories.filter((c) => !reviewedIds.includes(c.id)),
    [activeExpenseCategories, reviewedIds]
  );
  const currentSortCategory = unreviewedCategories[0] ?? null;

  const handleAssignFocusJar = (jar: SmartBudgetJar) => {
    if (!currentSortCategory) return;
    setCategoryJars((prev) => ({ ...prev, [currentSortCategory.id]: jar }));
    setReviewedIds((prev) =>
      prev.includes(currentSortCategory.id) ? prev : [...prev, currentSortCategory.id]
    );
  };

  const handleReassignCategory = (catId: string, jar: SmartBudgetJar) => {
    setCategoryJars((prev) => ({ ...prev, [catId]: jar }));
    setReviewedIds((prev) => (prev.includes(catId) ? prev : [...prev, catId]));
    setEditingCatId(null);
  };

  const handleSelectRecipe = (id: Exclude<SmartBudgetRecipeId, 'custom'>) => {
    const found = SMART_BUDGET_RECIPES.find((r) => r.id === id);
    if (!found) return;
    setNeedsPct(found.needsPct);
    setWantsPct(found.wantsPct);
    setSavingsPct(found.savingsPct);
    setRecipeId(found.id);
  };

  const handleChangeNeedsPct = (nextNeeds: number) => {
    const clampedNeeds = Math.max(0, Math.min(100, Math.round(nextNeeds)));
    const remaining = 100 - clampedNeeds;
    const clampedWants = Math.min(wantsPct, remaining);
    const nextSavings = 100 - clampedNeeds - clampedWants;
    setNeedsPct(clampedNeeds);
    setWantsPct(clampedWants);
    setSavingsPct(nextSavings);
    setRecipeId('custom');
  };

  const handleChangeWantsPct = (nextWants: number) => {
    const maxWants = 100 - needsPct;
    const clampedWants = Math.max(0, Math.min(maxWants, Math.round(nextWants)));
    const nextSavings = 100 - needsPct - clampedWants;
    setWantsPct(clampedWants);
    setSavingsPct(nextSavings);
    setRecipeId('custom');
  };

  const handleSelectTargetType = (type: Exclude<SmartBudgetTargetType, 'NONE'>) => {
    setTargetType(type);
    const meta = TARGET_TYPES.find((t) => t.type === type);
    if (meta && (targetName === '' || TARGET_TYPES.some((t) => t.defaultName === targetName))) {
      setTargetName(meta.defaultName);
    }
    const recomputed = calculateSmartBudgetTarget({
      monthlyNetSalary,
      needsPct,
      wantsPct,
      savingsPct,
      targetType: type,
      customGoalAmount: Number(customGoalInput) || 0,
      referenceDateISO: todayISO,
    });
    if (recomputed.monthsNeeded > 0) {
      setTargetMonths(Math.min(60, Math.max(3, recomputed.monthsNeeded)));
    }
  };

  const handleToggleCategoryLimit = (categoryId: string) => {
    setDisabledCategoryIds((prev) =>
      prev.includes(categoryId) ? prev.filter((id) => id !== categoryId) : [...prev, categoryId]
    );
  };

  const handleOverrideCategoryAmount = (categoryId: string, rawVal: string) => {
    const num = Math.max(0, roundIDR(Number(rawVal) || 0));
    setAmountOverrides((prev) => ({ ...prev, [categoryId]: num }));
  };

  const handleSeedCategoriesInline = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await seedDefaultCategories();
      showToast('Kategori standar Indonesia berhasil ditambahkan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengisi kategori standar.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (applyCategoryLimits: boolean) => {
    if (!firebaseUser || saving) return;
    if (monthlyNetSalary <= 0) {
      showToast('Masukkan gaji bersih bulanan lebih dari Rp 0.', 'error');
      setStep(1);
      return;
    }

    setSaving(true);
    try {
      const effectiveLimits = [...plan.needsAllocations, ...plan.wantsAllocations];
      await saveSmartBudgetSettings(
        firebaseUser.uid,
        {
          monthlyNetSalary,
          needsPct,
          wantsPct,
          savingsPct,
          recipeId,
          categoryJars,
          targetType,
          targetName: targetType === 'NONE' ? 'Tabungan Umum' : targetName || 'Dana Darurat',
          targetMonths: targetType === 'NONE' ? 0 : projection.monthsNeeded,
          targetGoalAmount: targetType === 'NONE' ? 0 : projection.effectiveGoalAmount,
          categoryLimits: effectiveLimits,
          applyCategoryLimits,
          ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
        },
        { knownExists: Boolean(initialSettings) }
      );

      let createdGoalSynced = false;
      const effectiveTargetName = (targetName || 'Dana Darurat').trim();
      const targetExists = goals.some(
        (g) =>
          g.status !== 'ARCHIVED' &&
          g.name.trim().toLowerCase() === effectiveTargetName.toLowerCase()
      );
      if (
        syncToGoals &&
        targetType !== 'NONE' &&
        activeWorkspaceId &&
        canManageFinance &&
        projection.effectiveGoalAmount > 0 &&
        !targetExists
      ) {
        const iconMap: Record<Exclude<SmartBudgetTargetType, 'NONE'>, GoalIconKey> = {
          EMERGENCY_FUND: 'SHIELD',
          VACATION: 'PLANE',
          HOME: 'HOME',
          CUSTOM: 'STAR',
        };
        await addGoal({
          name: effectiveTargetName,
          iconKey: iconMap[targetType],
          color: '#047857',
          targetAmount: projection.effectiveGoalAmount,
          currentAmount: 0,
          monthlyPlanAmount: projection.requiredMonthlySavings,
          storageMode: 'EXTERNAL',
          note: `Dibuat otomatis dari Smart Budget (${needsPct}/${wantsPct}/${savingsPct})`,
        });
        createdGoalSynced = true;
      }

      if (
        applyCategoryLimits &&
        activeWorkspaceId &&
        canManageFinance &&
        plan.allEnabledLimits.length > 0
      ) {
        const res = await applySmartBudgetLimitsToWorkspace(
          activeWorkspaceId,
          firebaseUser,
          userProfile?.displayName || firebaseUser.displayName || 'Pemilik',
          plan.allEnabledLimits,
          budgets
        );
        showToast(
          `Smart Budget aktif! ${res.createdCount} batas baru & ${res.updatedCount} batas diperbarui${
            createdGoalSynced ? ` · Target "${effectiveTargetName}" dibuat.` : '.'
          }`,
          'success'
        );
      } else {
        showToast(
          createdGoalSynced
            ? `Rasio Smart Budget & Target "${effectiveTargetName}" berhasil disimpan.`
            : 'Rasio & target Smart Budget berhasil disimpan.',
          'success'
        );
      }
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan Smart Budget.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const currentStepInfo = STEP_META.find((s) => s.step === step) ?? STEP_META[0];

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Smart Budget"
      subtitle={`Langkah ${step} dari 5 · ${currentStepInfo.label}`}
      maxWidth="lg"
    >
      <div className="space-y-5">
        {/* 5-step progress track */}
        <div className="flex items-center justify-between gap-1 px-1 overflow-x-auto">
          {STEP_META.map((item, idx) => {
            const isActive = item.step === step;
            const isDone = item.step < step;
            return (
              <div key={item.step} className="flex items-center flex-1 last:flex-none">
                <button
                  type="button"
                  onClick={() => setStep(item.step)}
                  aria-label={`Langkah ${item.step}: ${item.label}`}
                  className={`min-h-[48px] inline-flex items-center gap-1.5 rounded-[12px] px-3 text-xs font-semibold transition-all cursor-pointer shrink-0 ${
                    isActive
                      ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020]'
                      : isDone
                        ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                        : 'bg-[var(--fh-surface-3)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                  }`}
                >
                  <span className="h-5 w-5 rounded-[8px] flex items-center justify-center text-xs font-bold bg-black/15">
                    {isDone ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : item.step}
                  </span>
                  <span className="hidden sm:inline">{item.shortLabel}</span>
                </button>
                {idx < STEP_META.length - 1 && (
                  <div
                    className={`h-[2px] flex-1 mx-1 rounded-full ${
                      isDone ? 'bg-[var(--fh-accent)]' : 'bg-[var(--fh-border-strong)]'
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* STEP 1: GAJI */}
        {step === 1 && (
          <div className="space-y-5">
            <div className="text-center">
              <h4 className="font-display text-lg sm:text-xl font-bold text-[var(--fh-text)]">
                Berapa yang masuk tiap bulan?
              </h4>
              <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
                Gaji bersih setelah potongan. Kira-kira juga boleh, nanti bisa diubah.
              </p>
            </div>

            <div className="rounded-[16px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-5 text-center space-y-3">
              <div className="mx-auto h-12 w-12 rounded-[16px] bg-[var(--fh-mint-soft)] text-[var(--fh-mint)] flex items-center justify-center">
                <Banknote className="h-6 w-6" aria-hidden="true" />
              </div>
              <p className="text-xs font-bold text-[var(--fh-text-secondary)]">
                Gaji Bersih Sebulan
              </p>
              <div className="mx-auto max-w-xs relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[var(--fh-text-secondary)]">
                  Rp
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={salaryInput}
                  onChange={(e) => setSalaryInput(e.target.value)}
                  className={`${FH_INPUT_CLASS} pl-11 text-center text-lg sm:text-xl font-display font-bold tabular-nums-strict`}
                  aria-label="Gaji bersih sebulan"
                />
              </div>
              <p className="text-xs text-[var(--fh-text-secondary)]">
                Sekitar{' '}
                <strong className="text-[var(--fh-text)] font-mono tabular-nums-strict">
                  {formatCompactIDR(Math.round(monthlyNetSalary / 30))}
                </strong>{' '}
                per hari
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {[3_500_000, 5_000_000, 7_500_000, 10_000_000].map((preset) => (
                  <Chip
                    key={preset}
                    size="md"
                    selected={monthlyNetSalary === preset}
                    tone="neutral"
                    onClick={() => setSalaryInput(String(preset))}
                  >
                    {formatCompactIDR(preset)}
                  </Chip>
                ))}
              </div>
            </div>

            {detectedMonthlyIncome > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-4 py-3 text-xs">
                <span className="text-[var(--fh-text-secondary)]">
                  Pemasukan tercatat bulan ini:{' '}
                  <strong className="font-mono text-[var(--fh-mint)] tabular-nums-strict">
                    {formatIDR(detectedMonthlyIncome)}
                  </strong>
                </span>
                <Button
                  type="button"
                  size="md"
                  variant="secondary"
                  onClick={() => setSalaryInput(String(detectedMonthlyIncome))}
                >
                  Pakai Angka Ini
                </Button>
              </div>
            ) : (
              <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-4 py-3 text-xs text-[var(--fh-text-secondary)] leading-relaxed">
                Belum ada sumber pemasukan atau transaksi masuk di bulan ini. Isi kira-kira dulu,
                nanti bisa diubah kapan saja dari kartu Smart Budget.
              </div>
            )}
          </div>
        )}

        {/* STEP 2: SORTIR */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="text-center">
              <h4 className="font-display text-lg sm:text-xl font-bold text-[var(--fh-text)]">
                {currentSortCategory
                  ? `${currentSortCategory.name} masuk toples mana?`
                  : 'Kelompokkan kategori ke 3 toples'}
              </h4>
              <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
                {currentSortCategory
                  ? `Ketuk salah satu toples di bawah (${unreviewedCategories.length} tersisa untuk dikonfirmasi).`
                  : 'Semua kategori sudah dikelompokkan. Cek daftar di bawah jika ada yang ingin dipindahkan.'}
              </p>
            </div>

            {activeExpenseCategories.length === 0 ? (
              <div className="rounded-[16px] border border-dashed border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-6 text-center space-y-3">
                <p className="text-sm font-semibold text-[var(--fh-text)]">
                  Belum ada kategori pengeluaran aktif
                </p>
                <p className="text-xs text-[var(--fh-text-secondary)]">
                  Tambahkan kategori terlebih dahulu agar Smart Budget bisa membagi batas
                  pengeluaran per kategori.
                </p>
                {canManageFinance && (
                  <Button
                    type="button"
                    size="md"
                    variant="emerald"
                    disabled={saving}
                    onClick={() => void handleSeedCategoriesInline()}
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Isi Kategori Standar Indonesia
                  </Button>
                )}
              </div>
            ) : (
              <>
                {/* 3 Jar selector cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {JAR_OPTIONS.map((jar) => {
                    const count = jarBuckets[jar.id].length;
                    return (
                      <button
                        key={jar.id}
                        type="button"
                        onClick={() => handleAssignFocusJar(jar.id)}
                        disabled={!currentSortCategory}
                        className={`min-h-[48px] rounded-[16px] border p-3.5 text-center transition-all ${
                          currentSortCategory ? 'cursor-pointer active:scale-[0.98]' : 'opacity-90'
                        } ${jar.accentClass}`}
                      >
                        <div className="flex items-center justify-center gap-1.5">
                          <span className={`h-2.5 w-2.5 rounded-full ${jar.dotClass}`} />
                          <span className="text-xs sm:text-sm font-bold text-[var(--fh-text)]">
                            {jar.title}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)]">
                          {jar.subtitle}
                        </p>
                        <p className="mt-1.5 text-xs font-mono font-semibold text-[var(--fh-text)] tabular-nums-strict">
                          {count} kategori
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Focus category card */}
                {currentSortCategory && (
                  <div className="rounded-[16px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-4 py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-[var(--fh-text-secondary)]">
                        Belum dikonfirmasi · {unreviewedCategories.length}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-[var(--fh-text)]">
                        {currentSortCategory.name}
                      </p>
                    </div>
                    <div className="text-xs text-[var(--fh-accent)] font-semibold">
                      Saran:{' '}
                      {
                        JAR_OPTIONS.find(
                          (j) => j.id === suggestCategoryJar(currentSortCategory.name)
                        )?.title
                      }
                    </div>
                  </div>
                )}

                {/* Search + accordion list */}
                <div className="relative">
                  <Search
                    className="h-4 w-4 text-[var(--fh-text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={jarSearch}
                    onChange={(e) => setJarSearch(e.target.value)}
                    aria-label="Cari kategori dalam toples"
                    placeholder="Cari kategori..."
                    className={`${FH_INPUT_CLASS} pl-10 text-xs`}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fh-text-secondary)] px-1">
                    <span className="font-bold">Isi Tiap Toples</span>
                    <span>{activeExpenseCategories.length} kategori · ketuk untuk memindahkan</span>
                  </div>

                  {JAR_OPTIONS.map((jar) => {
                    const list = jarBuckets.filtered[jar.id];
                    const isOpen = expandedJar === jar.id || jarSearch.trim().length > 0;
                    return (
                      <div
                        key={jar.id}
                        className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedJar((prev) => (prev === jar.id ? null : jar.id))
                          }
                          className="w-full min-h-[48px] flex items-center justify-between px-3.5 py-2.5 text-left cursor-pointer hover:bg-[var(--fh-surface-3)]/40"
                        >
                          <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--fh-text)]">
                            <span className={`h-2.5 w-2.5 rounded-full ${jar.dotClass}`} />
                            Di {jar.title}
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--fh-text-secondary)] tabular-nums-strict">
                            {jarBuckets[jar.id].length}
                            {isOpen ? (
                              <ChevronUp className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            )}
                          </span>
                        </button>
                        {isOpen && (
                          <div className="px-3.5 pb-3 pt-2 flex flex-wrap gap-2 border-t border-[var(--fh-border)]">
                            {list.length === 0 ? (
                              <span className="text-xs text-[var(--fh-text-secondary)] py-1">
                                Tidak ada kategori di toples ini.
                              </span>
                            ) : (
                              list.map((cat) => {
                                const isEditingThis = editingCatId === cat.id;
                                return (
                                  <div key={cat.id} className="inline-flex flex-col gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingCatId((prev) => (prev === cat.id ? null : cat.id))
                                      }
                                      className={`min-h-[48px] inline-flex items-center gap-2 rounded-[12px] border px-3.5 text-xs font-semibold cursor-pointer transition-colors ${
                                        isEditingThis
                                          ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                                          : 'border-[var(--fh-border-strong)] bg-[var(--fh-surface-2)] text-[var(--fh-text)] hover:border-[var(--fh-accent)]'
                                      }`}
                                    >
                                      <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>{cat.name}</span>
                                    </button>
                                    {isEditingThis && (
                                      <div className="flex flex-wrap items-center gap-1.5 bg-[var(--fh-surface-2)] border border-[var(--fh-border-strong)] rounded-[12px] p-1.5">
                                        {JAR_OPTIONS.map((dest) => (
                                          <button
                                            key={dest.id}
                                            type="button"
                                            onClick={() => handleReassignCategory(cat.id, dest.id)}
                                            className={`min-h-[48px] px-3 rounded-[12px] text-xs font-semibold cursor-pointer ${
                                              (categoryJars[cat.id] ??
                                                suggestCategoryJar(cat.name)) === dest.id
                                                ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020]'
                                                : 'text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-3)]'
                                            }`}
                                          >
                                            {dest.title}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* STEP 3: BAGI */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="text-center">
              <h4 className="font-display text-lg sm:text-xl font-bold text-[var(--fh-text)]">
                Gajinya mau dibagi seperti apa?
              </h4>
              <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
                Geser proporsi tiap pos di bawah, atau mulai dari salah satu resep.
              </p>
            </div>

            <div className="rounded-[16px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-4 space-y-4">
              <div className="flex items-center justify-between text-xs font-bold text-[var(--fh-text-secondary)]">
                <span>Rencana</span>
                <span className="font-mono text-[var(--fh-text)] tabular-nums-strict">
                  {formatCompactIDR(monthlyNetSalary)}
                </span>
              </div>

              {/* Proportional 3-jar bar */}
              <div>
                <div className="h-12 w-full rounded-[12px] overflow-hidden flex border border-[var(--fh-border-strong)]">
                  <div
                    style={{ width: `${needsPct}%` }}
                    className="bg-[#1D4ED8] text-white flex flex-col justify-center px-2.5 transition-all duration-200 overflow-hidden"
                  >
                    {needsPct >= 20 && (
                      <span className="text-xs font-bold leading-tight truncate">
                        {needsPct}% Kebutuhan
                      </span>
                    )}
                  </div>
                  <div
                    style={{ width: `${wantsPct}%` }}
                    className="bg-[#B45309] text-white flex flex-col justify-center px-2.5 transition-all duration-200 overflow-hidden"
                  >
                    {wantsPct >= 20 && (
                      <span className="text-xs font-bold leading-tight truncate">
                        {wantsPct}% Keinginan
                      </span>
                    )}
                  </div>
                  <div
                    style={{ width: `${savingsPct}%` }}
                    className="bg-[#047857] text-white flex flex-col justify-center px-2.5 transition-all duration-200 overflow-hidden"
                  >
                    {savingsPct >= 18 && (
                      <span className="text-xs font-bold leading-tight truncate">
                        {savingsPct}% Tabungan
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-1.5 flex justify-between text-xs font-mono text-[var(--fh-text-muted)] tabular-nums-strict">
                  <span>0%</span>
                  <span>25%</span>
                  <span>50%</span>
                  <span>75%</span>
                  <span>100%</span>
                </div>
              </div>

              {/* Interactive sliders + amounts */}
              <div className="space-y-3 pt-1">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-2 font-semibold text-[var(--fh-text)]">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#1D4ED8] dark:bg-[#60A5FA]" />
                      Kebutuhan · {needsPct}%
                    </span>
                    <span className="font-mono font-bold tabular-nums-strict text-[var(--fh-text)]">
                      {formatIDR(plan.needsAmount)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={90}
                    step={5}
                    value={needsPct}
                    onChange={(e) => handleChangeNeedsPct(Number(e.target.value))}
                    aria-label="Persentase Kebutuhan"
                    className="w-full min-h-[48px] accent-[#1D4ED8] cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <span className="inline-flex items-center gap-2 font-semibold text-[var(--fh-text)]">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#B45309] dark:bg-[#FBBF24]" />
                        Keinginan · {wantsPct}%
                      </span>
                      <p className="pl-4.5 text-xs text-[var(--fh-text-secondary)]">
                        Sekitar {formatCompactIDR(Math.round(plan.wantsAmount / 30))} per hari
                      </p>
                    </div>
                    <span className="font-mono font-bold tabular-nums-strict text-[var(--fh-text)]">
                      {formatIDR(plan.wantsAmount)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, 100 - needsPct)}
                    step={5}
                    value={wantsPct}
                    onChange={(e) => handleChangeWantsPct(Number(e.target.value))}
                    aria-label="Persentase Keinginan"
                    className="w-full min-h-[48px] accent-[#B45309] cursor-pointer"
                  />
                </div>

                <div className="flex items-center justify-between text-xs pt-2 border-t border-[var(--fh-border)]">
                  <div>
                    <span className="inline-flex items-center gap-2 font-semibold text-[var(--fh-text)]">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#047857] dark:bg-[#34D399]" />
                      Tabungan · {savingsPct}%
                    </span>
                    <p className="pl-4.5 text-xs text-[var(--fh-text-secondary)]">
                      Mengalir ke {targetType === 'NONE' ? 'Tabungan Umum' : targetName}
                    </p>
                  </div>
                  <span className="font-mono font-bold tabular-nums-strict text-[var(--fh-mint)]">
                    {formatIDR(plan.savingsAmount)}
                  </span>
                </div>
              </div>
            </div>

            {/* Resep */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--fh-text-secondary)] px-1">
                <span className="font-bold">Resep Pembagian</span>
                <span>Ketuk untuk memakai</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {SMART_BUDGET_RECIPES.map((recipe) => {
                  const active = recipeId === recipe.id;
                  return (
                    <button
                      key={recipe.id}
                      type="button"
                      onClick={() => handleSelectRecipe(recipe.id)}
                      className={`min-h-[48px] rounded-[12px] border p-3 text-left transition-all cursor-pointer ${
                        active
                          ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                          : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] hover:border-[var(--fh-border-strong)]'
                      }`}
                    >
                      <div className="h-2 w-full rounded-full overflow-hidden flex mb-2">
                        <span style={{ width: `${recipe.needsPct}%` }} className="bg-[#1D4ED8]" />
                        <span style={{ width: `${recipe.wantsPct}%` }} className="bg-[#B45309]" />
                        <span style={{ width: `${recipe.savingsPct}%` }} className="bg-[#047857]" />
                      </div>
                      <p className="text-xs font-bold text-[var(--fh-text)]">{recipe.name}</p>
                      <p className="text-xs font-mono font-semibold text-[var(--fh-accent)] tabular-nums-strict">
                        {recipe.needsPct}/{recipe.wantsPct}/{recipe.savingsPct}
                      </p>
                      <p className="mt-1 text-xs text-[var(--fh-text-secondary)] leading-snug">
                        {recipe.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: TARGET */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="text-center">
              <h4 className="font-display text-lg sm:text-xl font-bold text-[var(--fh-text)]">
                Tabungannya mau dibawa ke mana?
              </h4>
              <p className="mt-1 text-xs text-[var(--fh-text-secondary)]">
                Pilih satu target. Geser jumlah bulan jika ingin mempercepat pencapaian.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (targetType === 'NONE') handleSelectTargetType('EMERGENCY_FUND');
                }}
                className={`min-h-[48px] rounded-[16px] border p-3.5 text-left transition-all cursor-pointer ${
                  targetType !== 'NONE'
                    ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]'
                }`}
              >
                <p className="text-xs font-bold text-[var(--fh-text)]">+ Target baru</p>
                <p className="text-xs text-[var(--fh-text-secondary)]">Dibuat otomatis</p>
              </button>
              <button
                type="button"
                onClick={() => setTargetType('NONE')}
                className={`min-h-[48px] rounded-[16px] border p-3.5 text-left transition-all cursor-pointer ${
                  targetType === 'NONE'
                    ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]'
                }`}
              >
                <p className="text-xs font-bold text-[var(--fh-text)]">Belum ada</p>
                <p className="text-xs text-[var(--fh-text-secondary)]">Tabungan umum</p>
              </button>
            </div>

            {targetType !== 'NONE' ? (
              <div className="rounded-[16px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-4 space-y-4">
                {/* Timeline slider */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[var(--fh-text-secondary)]">
                      <Flag className="h-4 w-4 text-[var(--fh-mint)]" aria-hidden="true" />
                      Durasi target
                    </span>
                    <span className="rounded-[12px] bg-[var(--fh-mint-soft)] text-[var(--fh-mint)] px-2.5 py-1 font-mono text-xs font-bold tabular-nums-strict">
                      {projection.monthsNeeded} bln
                    </span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={60}
                    step={1}
                    value={targetMonths}
                    onChange={(e) => setTargetMonths(Number(e.target.value))}
                    aria-label="Durasi target dalam bulan"
                    className="w-full min-h-[48px] accent-[#047857] cursor-pointer"
                  />
                </div>

                <div className="flex items-end justify-between gap-3 pt-1">
                  <div>
                    <p className="font-display text-xl sm:text-2xl font-bold text-[var(--fh-text)]">
                      {projection.estimatedCompletionLabel}
                    </p>
                    <p className="text-xs text-[var(--fh-text-secondary)]">
                      {formatDurationID(projection.monthsNeeded)} · {targetName}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-bold text-[var(--fh-mint)] tabular-nums-strict">
                      {formatCompactIDR(projection.requiredMonthlySavings)}/bln
                    </p>
                    <p className="text-xs font-mono text-[var(--fh-text-secondary)] tabular-nums-strict">
                      target {formatCompactIDR(projection.effectiveGoalAmount)}
                    </p>
                  </div>
                </div>

                {/* Target type chips */}
                <div className="space-y-2 pt-2 border-t border-[var(--fh-border)]">
                  <p className="text-xs font-bold text-[var(--fh-text-secondary)]">Jenis Target</p>
                  <div className="flex flex-wrap gap-2">
                    {TARGET_TYPES.map((item) => (
                      <Chip
                        key={item.type}
                        size="md"
                        selected={targetType === item.type}
                        tone="electric"
                        onClick={() => handleSelectTargetType(item.type)}
                      >
                        {item.label}
                      </Chip>
                    ))}
                  </div>
                </div>

                {targetType === 'CUSTOM' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label
                        htmlFor="sb-custom-name"
                        className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
                      >
                        Nama Target
                      </label>
                      <input
                        id="sb-custom-name"
                        type="text"
                        maxLength={80}
                        value={targetName}
                        onChange={(e) => setTargetName(e.target.value)}
                        className={FH_INPUT_CLASS}
                        placeholder="Contoh: Biaya Nikah"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="sb-custom-amount"
                        className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
                      >
                        Nominal Target (IDR)
                      </label>
                      <input
                        id="sb-custom-amount"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={customGoalInput}
                        onChange={(e) => setCustomGoalInput(e.target.value)}
                        className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict`}
                      />
                    </div>
                  </div>
                )}

                <div className="rounded-[12px] bg-[var(--fh-surface-3)]/50 px-3.5 py-2.5 text-xs text-[var(--fh-text-secondary)]">
                  {targetType === 'EMERGENCY_FUND'
                    ? `Enam kali jatah Kebutuhan sebulan: ${formatIDR(projection.recommendedGoalAmount)}.`
                    : `Akumulasi target tabungan: ${formatIDR(projection.effectiveGoalAmount)} dengan alokasi bulanan ${formatIDR(projection.requiredMonthlySavings)}.`}
                </div>

                {canManageFinance && activeWorkspaceId && (
                  <label className="min-h-[48px] flex items-center gap-3 rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-2)] px-3.5 py-2.5 text-xs text-[var(--fh-text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncToGoals}
                      onChange={(e) => setSyncToGoals(e.target.checked)}
                      className="h-5 w-5 rounded accent-[#047857] cursor-pointer shrink-0"
                    />
                    <span>Buat juga di menu Target Tabungan (jika belum ada)</span>
                  </label>
                )}
              </div>
            ) : (
              <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-5 text-center space-y-1.5">
                <p className="text-sm font-bold text-[var(--fh-text)]">Tabungan Umum Fleksibel</p>
                <p className="text-xs text-[var(--fh-text-secondary)]">
                  Porsi tabungan sebesar{' '}
                  <strong className="font-mono text-[var(--fh-mint)] tabular-nums-strict">
                    {formatIDR(plan.savingsAmount)}/bln
                  </strong>{' '}
                  disimpan tanpa mengunci target spesifik.
                </p>
              </div>
            )}
          </div>
        )}

        {/* STEP 5: STRUK */}
        {step === 5 && (
          <div className="space-y-4">
            <div className="text-center">
              <p className="text-xs font-mono font-semibold text-[var(--fh-text-secondary)] tabular-nums-strict">
                {formatMonthYearID(todayISO.slice(0, 7))} · {needsPct}/{wantsPct}/{savingsPct}
              </p>
            </div>

            <div className="rounded-[16px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-4 space-y-4">
              <div className="flex items-center justify-between text-xs pb-3 border-b border-[var(--fh-border)]">
                <span className="font-semibold text-[var(--fh-text-secondary)]">Gaji masuk</span>
                <span className="font-mono font-bold text-sm text-[var(--fh-text)] tabular-nums-strict">
                  {formatIDR(monthlyNetSalary)}
                </span>
              </div>

              {/* KEBUTUHAN */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-[#1D4ED8] dark:text-[#60A5FA]">
                    Kebutuhan · {needsPct}%
                  </span>
                  <span className="font-mono text-[#1D4ED8] dark:text-[#60A5FA] tabular-nums-strict">
                    {formatIDR(plan.needsAmount)}
                  </span>
                </div>
                {plan.needsAllocations.length === 0 ? (
                  <p className="text-xs text-[var(--fh-text-secondary)]">
                    Tidak ada kategori kebutuhan yang dipilih.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {plan.needsAllocations.map((item) => (
                      <div
                        key={item.categoryId}
                        className="flex items-center justify-between gap-3 py-1"
                      >
                        <label className="min-h-[48px] inline-flex items-center gap-3 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.enabled}
                            onChange={() => handleToggleCategoryLimit(item.categoryId)}
                            className="h-5 w-5 rounded accent-[#1D4ED8] cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-semibold truncate ${
                                item.enabled
                                  ? 'text-[var(--fh-text)]'
                                  : 'text-[var(--fh-text-muted)] line-through'
                              }`}
                            >
                              {item.categoryName}
                            </p>
                            <p className="text-xs text-[var(--fh-text-secondary)]">
                              {amountOverrides[item.categoryId] !== undefined
                                ? 'disesuaikan'
                                : 'perkiraan awal'}
                            </p>
                          </div>
                        </label>
                        <div className="w-32 shrink-0">
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            disabled={!item.enabled}
                            value={item.allocatedAmount}
                            onChange={(e) =>
                              handleOverrideCategoryAmount(item.categoryId, e.target.value)
                            }
                            aria-label={`Batas anggaran ${item.categoryName}`}
                            className="min-h-[48px] w-full rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-2)] px-2.5 text-right text-xs font-mono font-semibold text-[var(--fh-text)] tabular-nums-strict disabled:opacity-45"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* KEINGINAN */}
              <div className="space-y-2 pt-3 border-t border-[var(--fh-border)]">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-[var(--fh-amber)]">Keinginan · {wantsPct}%</span>
                  <span className="font-mono text-[var(--fh-amber)] tabular-nums-strict">
                    {formatIDR(plan.wantsAmount)}
                  </span>
                </div>
                {plan.wantsAllocations.length === 0 ? (
                  <p className="text-xs text-[var(--fh-text-secondary)]">
                    Tidak ada kategori keinginan yang dipilih.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {plan.wantsAllocations.map((item) => (
                      <div
                        key={item.categoryId}
                        className="flex items-center justify-between gap-3 py-1"
                      >
                        <label className="min-h-[48px] inline-flex items-center gap-3 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.enabled}
                            onChange={() => handleToggleCategoryLimit(item.categoryId)}
                            className="h-5 w-5 rounded accent-[#B45309] cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-semibold truncate ${
                                item.enabled
                                  ? 'text-[var(--fh-text)]'
                                  : 'text-[var(--fh-text-muted)] line-through'
                              }`}
                            >
                              {item.categoryName}
                            </p>
                            <p className="text-xs text-[var(--fh-text-secondary)]">
                              {amountOverrides[item.categoryId] !== undefined
                                ? 'disesuaikan'
                                : 'perkiraan awal'}
                            </p>
                          </div>
                        </label>
                        <div className="w-32 shrink-0">
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            disabled={!item.enabled}
                            value={item.allocatedAmount}
                            onChange={(e) =>
                              handleOverrideCategoryAmount(item.categoryId, e.target.value)
                            }
                            aria-label={`Batas anggaran ${item.categoryName}`}
                            className="min-h-[48px] w-full rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-2)] px-2.5 text-right text-xs font-mono font-semibold text-[var(--fh-text)] tabular-nums-strict disabled:opacity-45"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* TABUNGAN */}
              <div className="space-y-1.5 pt-3 border-t border-[var(--fh-border)]">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-[var(--fh-mint)]">Tabungan · {savingsPct}%</span>
                  <span className="font-mono text-[var(--fh-mint)] tabular-nums-strict">
                    {formatIDR(plan.savingsAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-[var(--fh-text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Flag className="h-4 w-4 text-[var(--fh-mint)]" aria-hidden="true" />
                    {targetType === 'NONE' ? 'Tabungan Umum' : `${targetName} (baru)`}
                  </span>
                  <span className="font-mono font-semibold text-[var(--fh-text)] tabular-nums-strict">
                    {formatIDR(plan.savingsAmount)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[var(--fh-border-strong)] text-xs font-semibold">
                <span className="text-[var(--fh-text-secondary)]">
                  Total teralokasi ({plan.allEnabledLimits.length} kategori + tabungan)
                </span>
                <span className="font-mono text-[var(--fh-text)] tabular-nums-strict">
                  {formatIDR(plan.totalAllocatedToCategories + plan.savingsAmount)}
                </span>
              </div>
            </div>

            {!canManageFinance && (
              <p className="text-xs text-[var(--fh-amber)] text-center">
                Peran Anda di workspace ini hanya dapat menyimpan rasio Smart Budget pribadi tanpa
                mengubah batas anggaran tim.
              </p>
            )}
          </div>
        )}

        {/* Navigation Footer */}
        <div className="pt-2 border-t border-[var(--fh-border)] space-y-2.5">
          {step < 5 ? (
            <div className="flex items-center gap-2.5">
              {step > 1 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setStep((s) => (s - 1) as WizardStep)}
                  aria-label="Langkah sebelumnya"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
              <Button
                type="button"
                variant="primary"
                size="md"
                className="flex-1"
                onClick={() => setStep((s) => (s + 1) as WizardStep)}
              >
                {step === 1 && 'Lanjut ke sortir'}
                {step === 2 && 'Lanjut ke bagi'}
                {step === 3 && 'Lanjut ke target'}
                {step === 4 && 'Lanjut ke struk'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  disabled={saving}
                  onClick={() => setStep(4)}
                  aria-label="Kembali ke target"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  className="flex-1"
                  disabled={saving}
                  onClick={() => void handleSubmit(true)}
                >
                  <Receipt className="h-4 w-4" aria-hidden="true" />
                  {saving
                    ? 'Menyimpan...'
                    : canManageFinance && plan.allEnabledLimits.length > 0
                      ? `Pasang rencana · ${plan.allEnabledLimits.length} batas`
                      : 'Simpan rencana Smart Budget'}
                </Button>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSubmit(false)}
                className="w-full min-h-[48px] rounded-[12px] text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer disabled:opacity-50"
              >
                Simpan rasio saja, tanpa batas kategori
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

/**
 * Compact icon header helper kept internal for clarity.
 */
export function SmartBudgetStepIcon({ step }: { step: WizardStep }) {
  if (step === 1) return <Wallet className="h-4 w-4" aria-hidden="true" />;
  if (step === 2) return <Layers className="h-4 w-4" aria-hidden="true" />;
  if (step === 3) return <Sliders className="h-4 w-4" aria-hidden="true" />;
  if (step === 4) return <Flag className="h-4 w-4" aria-hidden="true" />;
  return <Receipt className="h-4 w-4" aria-hidden="true" />;
}
