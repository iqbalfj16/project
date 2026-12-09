import type {
  Category,
  DailyAllowanceSettings,
  DailyAllowanceStatus,
  SmartBudgetCategoryAllocation,
  SmartBudgetJar,
  SmartBudgetRecipeId,
  SmartBudgetSettings,
  SmartBudgetTargetType,
  Transaction,
} from '../types/finance';
import { mergeAndDeduplicateTransactions } from './financialCalculations';
import {
  APP_TIMEZONE,
  formatDateShortID,
  formatMonthYearID,
  getTodayISO,
  parseISODateParts,
  roundIDR,
  shiftISODate,
} from './formatters';

export interface DailyAllowanceDaySummary {
  dateISO: string;
  label: string;
  spent: number;
  limit: number;
  remaining: number;
  status: DailyAllowanceStatus;
  isToday: boolean;
}

export interface DailyAllowanceResult {
  todayISO: string;
  daysInMonth: number;
  dayOfMonth: number;
  daysRemainingInMonth: number;
  monthlyDiscretionaryPool: number;
  monthlyBudgetTotal: number;
  baseDailyLimit: number;
  carryOverDelta: number;
  effectiveDailyLimit: number;
  spentToday: number;
  remainingToday: number;
  remainingTodayClamped: number;
  rawUsagePct: number;
  usagePct: number;
  warnThresholdPct: number;
  status: DailyAllowanceStatus;
  monthlySpentTotal: number;
  monthlyRemainingBudget: number;
  projectedMonthlySpend: number;
  safeDaysLast14: number;
  history14Days: DailyAllowanceDaySummary[];
}

export function getDaysInMonth(year: number, month: number): number {
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return 30;
  }
  return new Date(Date.UTC(year, month, 0, 12, 0, 0)).getUTCDate();
}

export function createDefaultDailyAllowanceSettings(uid: string): DailyAllowanceSettings {
  return {
    uid,
    monthlyIncome: 0,
    fixedExpenses: 0,
    savingsTarget: 0,
    dailyLimitOverride: 0,
    carryOverEnabled: false,
    warnThresholdPct: 80,
    isEnabled: false,
    excludedCategoryIds: [],
  };
}

function getNetApprovedSpendByDay(
  transactions: Transaction[],
  excludedCategoryIds: Set<string>
): Map<string, number> {
  const unique = mergeAndDeduplicateTransactions(transactions);
  const byDay = new Map<string, number>();

  for (const tx of unique) {
    if (tx.approvalStatus !== 'APPROVED') continue;
    if (!tx.transactionDate || !parseISODateParts(tx.transactionDate)) continue;
    if (tx.categoryId && excludedCategoryIds.has(tx.categoryId)) continue;

    const amt = roundIDR(tx.amount);
    if (amt <= 0) continue;

    if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
      byDay.set(tx.transactionDate, (byDay.get(tx.transactionDate) ?? 0) + amt);
    } else if (tx.type === 'REFUND') {
      byDay.set(tx.transactionDate, (byDay.get(tx.transactionDate) ?? 0) - amt);
    }
  }

  // Clamp individual day totals at >= 0 in case a refund exceeds same-day expenses
  for (const [iso, val] of byDay.entries()) {
    if (val < 0) byDay.set(iso, 0);
  }

  return byDay;
}

/**
 * Pure deterministic Daily Allowance ("Jatah Harian") calculator anchored in WITA (Asia/Makassar).
 */
export function calculateDailyAllowance(
  settings: DailyAllowanceSettings,
  transactions: Transaction[],
  todayInput: string | Date = new Date()
): DailyAllowanceResult {
  const todayISO =
    typeof todayInput === 'string' && parseISODateParts(todayInput)
      ? todayInput
      : getTodayISO(todayInput instanceof Date ? todayInput : new Date(), APP_TIMEZONE);

  const todayParts = parseISODateParts(todayISO) ?? { year: 2026, month: 12, day: 8 };
  const daysInMonth = getDaysInMonth(todayParts.year, todayParts.month);
  const dayOfMonth = Math.min(daysInMonth, Math.max(1, todayParts.day));
  const daysRemainingInMonth = Math.max(1, daysInMonth - dayOfMonth + 1);

  const monthlyIncome = Math.max(0, roundIDR(settings.monthlyIncome));
  const fixedExpenses = Math.max(0, roundIDR(settings.fixedExpenses));
  const savingsTarget = Math.max(0, roundIDR(settings.savingsTarget));
  const monthlyDiscretionaryPool = Math.max(0, monthlyIncome - fixedExpenses - savingsTarget);

  const override = roundIDR(settings.dailyLimitOverride ?? 0);
  const baseDailyLimit =
    override > 0 ? override : Math.floor(monthlyDiscretionaryPool / Math.max(1, daysInMonth));

  const monthlyBudgetTotal =
    override > 0 ? override * daysInMonth : monthlyDiscretionaryPool;

  const warnThresholdPct = Math.min(
    99,
    Math.max(50, roundIDR(settings.warnThresholdPct || 80))
  );

  const excludedSet = new Set(settings.excludedCategoryIds ?? []);
  const spendByDay = getNetApprovedSpendByDay(transactions, excludedSet);

  const monthPrefix = `${todayParts.year}-${String(todayParts.month).padStart(2, '0')}`;
  let carryOverDelta = 0;
  let monthlySpentTotal = 0;

  for (let d = 1; d <= daysInMonth; d += 1) {
    const iso = `${monthPrefix}-${String(d).padStart(2, '0')}`;
    const daySpend = spendByDay.get(iso) ?? 0;

    if (d <= dayOfMonth) {
      monthlySpentTotal += daySpend;
    }
    if (settings.carryOverEnabled && d < dayOfMonth) {
      carryOverDelta += baseDailyLimit - daySpend;
    }
  }

  const effectiveDailyLimit = settings.carryOverEnabled
    ? Math.max(0, baseDailyLimit + carryOverDelta)
    : baseDailyLimit;

  const spentToday = spendByDay.get(todayISO) ?? 0;
  const remainingToday = effectiveDailyLimit - spentToday;
  const remainingTodayClamped = Math.max(0, remainingToday);

  const rawUsagePct =
    effectiveDailyLimit > 0
      ? Math.round((spentToday / effectiveDailyLimit) * 100)
      : spentToday > 0
      ? 100
      : 0;
  const usagePct = Math.min(100, Math.max(0, rawUsagePct));

  const status: DailyAllowanceStatus =
    spentToday > effectiveDailyLimit || (effectiveDailyLimit === 0 && spentToday > 0)
      ? 'OVER'
      : rawUsagePct >= warnThresholdPct
      ? 'WARNING'
      : 'SAFE';

  const monthlyRemainingBudget = monthlyBudgetTotal - monthlySpentTotal;
  const projectedMonthlySpend = Math.round(
    (monthlySpentTotal / Math.max(1, dayOfMonth)) * daysInMonth
  );

  const history14Days: DailyAllowanceDaySummary[] = [];
  let safeDaysLast14 = 0;

  for (let offset = -13; offset <= 0; offset += 1) {
    const iso = shiftISODate(todayISO, offset);
    const spent = spendByDay.get(iso) ?? 0;
    const limitForDay = iso === todayISO ? effectiveDailyLimit : baseDailyLimit;
    const rem = limitForDay - spent;
    const dayPct =
      limitForDay > 0
        ? Math.round((spent / limitForDay) * 100)
        : spent > 0
        ? 100
        : 0;

    const dayStatus: DailyAllowanceStatus =
      spent > limitForDay || (limitForDay === 0 && spent > 0)
        ? 'OVER'
        : dayPct >= warnThresholdPct
        ? 'WARNING'
        : 'SAFE';

    if (dayStatus === 'SAFE') {
      safeDaysLast14 += 1;
    }

    history14Days.push({
      dateISO: iso,
      label: formatDateShortID(iso),
      spent,
      limit: limitForDay,
      remaining: rem,
      status: dayStatus,
      isToday: iso === todayISO,
    });
  }

  return {
    todayISO,
    daysInMonth,
    dayOfMonth,
    daysRemainingInMonth,
    monthlyDiscretionaryPool,
    monthlyBudgetTotal,
    baseDailyLimit,
    carryOverDelta,
    effectiveDailyLimit,
    spentToday,
    remainingToday,
    remainingTodayClamped,
    rawUsagePct,
    usagePct,
    warnThresholdPct,
    status,
    monthlySpentTotal,
    monthlyRemainingBudget,
    projectedMonthlySpend,
    safeDaysLast14,
    history14Days,
  };
}

// =========================================================
// SMART BUDGET ENGINE (5-STEP ALLOCATION & JAR PLANNER)
// =========================================================

export interface SmartBudgetRecipe {
  id: Exclude<SmartBudgetRecipeId, 'custom'>;
  name: string;
  needsPct: number;
  wantsPct: number;
  savingsPct: number;
  description: string;
}

export const SMART_BUDGET_RECIPES: readonly SmartBudgetRecipe[] = [
  {
    id: 'balanced',
    name: 'Si Seimbang',
    needsPct: 50,
    wantsPct: 30,
    savingsPct: 20,
    description: 'Formula klasik, cocok buat kebanyakan orang',
  },
  {
    id: 'saver',
    name: 'Si Pejuang Cuan',
    needsPct: 40,
    wantsPct: 20,
    savingsPct: 40,
    description: 'Nabung agresif buat DP atau target besar',
  },
  {
    id: 'urban',
    name: 'Si Anak Kota',
    needsPct: 60,
    wantsPct: 20,
    savingsPct: 20,
    description: 'Biaya hidup tinggi, kebutuhan lebih longgar',
  },
  {
    id: 'debt_free',
    name: 'Si Pelunas',
    needsPct: 50,
    wantsPct: 20,
    savingsPct: 30,
    description: 'Sepertiga buat lunasi utang dan menabung',
  },
];

const NEEDS_KEYWORDS = [
  'sewa',
  'kos',
  'kontrak',
  'hunian',
  'rumah',
  'makan',
  'minum',
  'pangan',
  'sembako',
  'transport',
  'bensin',
  'bbm',
  'parkir',
  'tol',
  'tagihan',
  'listrik',
  'air',
  'pdam',
  'internet',
  'wifi',
  'pulsa',
  'kuota',
  'kesehatan',
  'obat',
  'dokter',
  'rs',
  'bpjs',
  'pendidikan',
  'sekolah',
  'kuliah',
  'cicilan',
  'operasional',
  'utilitas',
  'dapur',
];

const NON_SPENDING_KEYWORDS = [
  'transfer',
  'pindah saldo',
  'tabung',
  'invest',
  'reksa',
  'saham',
  'emas',
  'deposito',
  'rekonsiliasi',
  'tarik tunai',
  'top up',
  'mutasi',
];

export function suggestCategoryJar(categoryName: string): SmartBudgetJar {
  const lower = (categoryName || '').toLowerCase();
  if (NON_SPENDING_KEYWORDS.some((kw) => lower.includes(kw))) {
    return 'NON_SPENDING';
  }
  if (NEEDS_KEYWORDS.some((kw) => lower.includes(kw))) {
    return 'NEEDS';
  }
  return 'WANTS';
}

export function normalizeSmartBudgetRatios(
  needsPct: number,
  wantsPct: number,
  savingsPct: number
): { needsPct: number; wantsPct: number; savingsPct: number } {
  const n = Math.max(0, Math.min(100, Math.round(Number(needsPct) || 0)));
  const w = Math.max(0, Math.min(100 - n, Math.round(Number(wantsPct) || 0)));
  const s = Math.max(0, 100 - n - w);
  if (n + w + s !== 100) {
    return { needsPct: 50, wantsPct: 30, savingsPct: 20 };
  }
  // Keep explicit savingsPct preference if n + w + savingsPct was already ~100
  const rawSum = Math.round(needsPct) + Math.round(wantsPct) + Math.round(savingsPct);
  if (rawSum === 100 && savingsPct >= 0 && wantsPct >= 0 && needsPct >= 0) {
    return {
      needsPct: Math.round(needsPct),
      wantsPct: Math.round(wantsPct),
      savingsPct: Math.round(savingsPct),
    };
  }
  return { needsPct: n, wantsPct: w, savingsPct: s };
}

export function createDefaultSmartBudgetSettings(uid: string): SmartBudgetSettings {
  return {
    uid,
    monthlyNetSalary: 3_500_000,
    needsPct: 50,
    wantsPct: 30,
    savingsPct: 20,
    recipeId: 'balanced',
    categoryJars: {},
    targetType: 'EMERGENCY_FUND',
    targetName: 'Dana Darurat',
    targetMonths: 15,
    targetGoalAmount: 10_500_000,
    categoryLimits: [],
    applyCategoryLimits: true,
  };
}

export interface SmartBudgetTargetProjection {
  needsAmount: number;
  wantsAmount: number;
  savingsAmount: number;
  requiredMonthlySavings: number;
  dailyDiscretionaryEstimate: number;
  recommendedGoalAmount: number;
  effectiveGoalAmount: number;
  monthsNeeded: number;
  estimatedCompletionMonthISO: string;
  estimatedCompletionLabel: string;
}

export function shiftMonthISO(baseISO: string, deltaMonths: number): string {
  const parts = parseISODateParts(baseISO) ?? { year: 2026, month: 12, day: 1 };
  const totalMonths = parts.year * 12 + (parts.month - 1) + Math.max(0, Math.round(deltaMonths));
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
}

export function calculateSmartBudgetTarget(params: {
  monthlyNetSalary: number;
  needsPct: number;
  wantsPct: number;
  savingsPct: number;
  targetType: SmartBudgetTargetType;
  targetMonths?: number;
  customGoalAmount?: number;
  referenceDateISO?: string;
}): SmartBudgetTargetProjection {
  const salary = Math.max(0, roundIDR(params.monthlyNetSalary));
  const ratios = normalizeSmartBudgetRatios(
    params.needsPct,
    params.wantsPct,
    params.savingsPct
  );
  const needsAmount = Math.round((salary * ratios.needsPct) / 100);
  const wantsAmount = Math.round((salary * ratios.wantsPct) / 100);
  const savingsAmount = Math.max(0, salary - needsAmount - wantsAmount);
  const dailyDiscretionaryEstimate = Math.round(wantsAmount / 30);

  let recommendedGoalAmount = 0;
  if (params.targetType === 'EMERGENCY_FUND') {
    recommendedGoalAmount = needsAmount * 6;
  } else if (params.targetType === 'VACATION') {
    recommendedGoalAmount = Math.max(savingsAmount * 6, 5_000_000);
  } else if (params.targetType === 'HOME') {
    recommendedGoalAmount = Math.max(savingsAmount * 36, 50_000_000);
  } else if (params.targetType === 'CUSTOM') {
    recommendedGoalAmount = Math.max(0, roundIDR(params.customGoalAmount ?? savingsAmount * 12));
  }

  const effectiveGoalAmount =
    params.targetType === 'NONE'
      ? 0
      : params.targetType === 'CUSTOM'
      ? Math.max(0, roundIDR(params.customGoalAmount ?? savingsAmount * (params.targetMonths ?? 12)))
      : params.targetType === 'EMERGENCY_FUND'
      ? recommendedGoalAmount
      : params.targetMonths !== undefined
      ? savingsAmount * Math.min(120, Math.max(1, Math.round(params.targetMonths)))
      : recommendedGoalAmount;

  const defaultMonths =
    params.targetType === 'NONE'
      ? 0
      : savingsAmount > 0 && effectiveGoalAmount > 0
      ? Math.max(1, Math.ceil(effectiveGoalAmount / savingsAmount))
      : 12;

  const monthsNeeded =
    params.targetType === 'NONE'
      ? 0
      : Math.min(
          120,
          Math.max(1, Math.round(params.targetMonths !== undefined ? params.targetMonths : defaultMonths))
        );

  const requiredMonthlySavings =
    params.targetType === 'NONE' || monthsNeeded <= 0
      ? 0
      : params.targetType === 'EMERGENCY_FUND' || params.targetType === 'CUSTOM'
      ? Math.ceil(effectiveGoalAmount / monthsNeeded)
      : savingsAmount;

  const refISO = params.referenceDateISO ?? getTodayISO();
  const estimatedCompletionMonthISO = shiftMonthISO(refISO, monthsNeeded);

  return {
    needsAmount,
    wantsAmount,
    savingsAmount,
    requiredMonthlySavings,
    dailyDiscretionaryEstimate,
    recommendedGoalAmount,
    effectiveGoalAmount,
    monthsNeeded,
    estimatedCompletionMonthISO,
    estimatedCompletionLabel: formatMonthYearID(estimatedCompletionMonthISO),
  };
}

function getCategoryWeight(categoryName: string, jar: 'NEEDS' | 'WANTS'): number {
  const lower = categoryName.toLowerCase();
  if (jar === 'NEEDS') {
    if (lower.includes('sewa') || lower.includes('kos') || lower.includes('hunian')) return 40;
    if (lower.includes('makan') || lower.includes('minum') || lower.includes('sembako')) return 35;
    if (lower.includes('transport') || lower.includes('bensin')) return 12;
    if (lower.includes('listrik') || lower.includes('air') || lower.includes('tagihan') || lower.includes('utilitas')) return 8;
    if (lower.includes('kesehatan') || lower.includes('obat')) return 5;
    if (lower.includes('operasional') || lower.includes('bisnis')) return 20;
    return 15;
  }
  if (lower.includes('hiburan') || lower.includes('nonton') || lower.includes('game')) return 30;
  if (lower.includes('belanja') || lower.includes('fashion')) return 30;
  return 20;
}

function distributeJarBudget(
  cats: Category[],
  jar: 'NEEDS' | 'WANTS',
  jarTotal: number,
  overrides?: Record<string, number>,
  disabledIds?: Set<string>
): SmartBudgetCategoryAllocation[] {
  if (cats.length === 0) return [];

  const activeCats = cats.filter((c) => !disabledIds?.has(c.id));
  const fixedOverrides = activeCats.filter((c) => overrides && overrides[c.id] !== undefined);
  const overrideSum = fixedOverrides.reduce(
    (sum, c) => sum + Math.max(0, roundIDR(overrides![c.id])),
    0
  );
  const remainingPool = Math.max(0, jarTotal - overrideSum);
  const autoCats = activeCats.filter((c) => !overrides || overrides[c.id] === undefined);

  const weights = autoCats.map((c) => getCategoryWeight(c.name, jar));
  const totalWeight = weights.reduce((s, w) => s + w, 0);

  const autoMap = new Map<string, number>();
  let allocatedAuto = 0;

  autoCats.forEach((cat, idx) => {
    if (idx === autoCats.length - 1) {
      autoMap.set(cat.id, Math.max(0, remainingPool - allocatedAuto));
    } else {
      const raw = totalWeight > 0 ? (remainingPool * weights[idx]) / totalWeight : 0;
      // Round nicely to nearest Rp 10.000 when large enough
      const rounded =
        raw >= 50_000 ? Math.round(raw / 10_000) * 10_000 : Math.round(raw / 1_000) * 1_000;
      const clamped = Math.min(Math.max(0, remainingPool - allocatedAuto), Math.max(0, rounded));
      autoMap.set(cat.id, clamped);
      allocatedAuto += clamped;
    }
  });

  return cats.map((cat) => {
    const enabled = !disabledIds?.has(cat.id);
    const amount = !enabled
      ? 0
      : overrides && overrides[cat.id] !== undefined
      ? Math.max(0, roundIDR(overrides[cat.id]))
      : autoMap.get(cat.id) ?? 0;

    return {
      categoryId: cat.id,
      categoryName: cat.name,
      jar,
      allocatedAmount: amount,
      enabled,
    };
  });
}

export interface SmartBudgetPlanSummary {
  needsAmount: number;
  wantsAmount: number;
  savingsAmount: number;
  needsAllocations: SmartBudgetCategoryAllocation[];
  wantsAllocations: SmartBudgetCategoryAllocation[];
  allEnabledLimits: SmartBudgetCategoryAllocation[];
  totalAllocatedToCategories: number;
}

export function buildSmartBudgetPlan(params: {
  monthlyNetSalary: number;
  needsPct: number;
  wantsPct: number;
  savingsPct: number;
  categories: Category[];
  categoryJars: Record<string, SmartBudgetJar>;
  overrides?: Record<string, number>;
  disabledCategoryIds?: string[];
}): SmartBudgetPlanSummary {
  const salary = Math.max(0, roundIDR(params.monthlyNetSalary));
  const ratios = normalizeSmartBudgetRatios(
    params.needsPct,
    params.wantsPct,
    params.savingsPct
  );
  const needsAmount = Math.round((salary * ratios.needsPct) / 100);
  const wantsAmount = Math.round((salary * ratios.wantsPct) / 100);
  const savingsAmount = Math.max(0, salary - needsAmount - wantsAmount);

  const expenseCategories = params.categories.filter(
    (c) => c.isActive && c.type === 'EXPENSE'
  );
  const disabledSet = new Set(params.disabledCategoryIds ?? []);

  const needsCats: Category[] = [];
  const wantsCats: Category[] = [];

  for (const cat of expenseCategories) {
    const jar = params.categoryJars[cat.id] ?? suggestCategoryJar(cat.name);
    if (jar === 'NEEDS') needsCats.push(cat);
    else if (jar === 'WANTS') wantsCats.push(cat);
  }

  const needsAllocations = distributeJarBudget(
    needsCats,
    'NEEDS',
    needsAmount,
    params.overrides,
    disabledSet
  );
  const wantsAllocations = distributeJarBudget(
    wantsCats,
    'WANTS',
    wantsAmount,
    params.overrides,
    disabledSet
  );

  const allEnabledLimits = [...needsAllocations, ...wantsAllocations].filter(
    (item) => item.enabled && item.allocatedAmount > 0
  );

  const totalAllocatedToCategories = allEnabledLimits.reduce(
    (sum, item) => sum + item.allocatedAmount,
    0
  );

  return {
    needsAmount,
    wantsAmount,
    savingsAmount,
    needsAllocations,
    wantsAllocations,
    allEnabledLimits,
    totalAllocatedToCategories,
  };
}
