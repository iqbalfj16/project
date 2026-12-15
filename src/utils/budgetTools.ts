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

  const monthlyBudgetTotal = override > 0 ? override * daysInMonth : monthlyDiscretionaryPool;

  const warnThresholdPct = Math.min(99, Math.max(50, roundIDR(settings.warnThresholdPct || 80)));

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
    const dayPct = limitForDay > 0 ? Math.round((spent / limitForDay) * 100) : spent > 0 ? 100 : 0;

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
  const ratios = normalizeSmartBudgetRatios(params.needsPct, params.wantsPct, params.savingsPct);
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
        ? Math.max(
            0,
            roundIDR(params.customGoalAmount ?? savingsAmount * (params.targetMonths ?? 12))
          )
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
          Math.max(
            1,
            Math.round(params.targetMonths !== undefined ? params.targetMonths : defaultMonths)
          )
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
    if (
      lower.includes('listrik') ||
      lower.includes('air') ||
      lower.includes('tagihan') ||
      lower.includes('utilitas')
    )
      return 8;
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
        : (autoMap.get(cat.id) ?? 0);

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
  const ratios = normalizeSmartBudgetRatios(params.needsPct, params.wantsPct, params.savingsPct);
  const needsAmount = Math.round((salary * ratios.needsPct) / 100);
  const wantsAmount = Math.round((salary * ratios.wantsPct) / 100);
  const savingsAmount = Math.max(0, salary - needsAmount - wantsAmount);

  const expenseCategories = params.categories.filter((c) => c.isActive && c.type === 'EXPENSE');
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

// =========================================================
// UPGRADED ANGGARAN & TARGET TABUNGAN ANALYTICS HELPERS
// =========================================================

export interface MonthRangeInfo {
  monthKey: string; // YYYY-MM
  startISO: string;
  endISO: string;
  daysInMonth: number;
  monthLabel: string;
  rangeLabel: string;
  isCurrentMonth: boolean;
  isPastMonth: boolean;
  isFutureMonth: boolean;
  pacePct: number;
  daysElapsed: number;
  daysRemaining: number;
}

export function shiftYearMonthKey(monthKey: string, deltaMonths: number): string {
  const clean = /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : getTodayISO().slice(0, 7);
  const year = Number(clean.slice(0, 4));
  const month = Number(clean.slice(5, 7));
  const total = year * 12 + (month - 1) + Math.round(deltaMonths);
  const nextYear = Math.floor(total / 12);
  const nextMonth = (((total % 12) + 12) % 12) + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

export function getMonthInfo(monthKey: string, todayISO: string = getTodayISO()): MonthRangeInfo {
  const validKey = /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : todayISO.slice(0, 7);
  const year = Number(validKey.slice(0, 4));
  const month = Number(validKey.slice(5, 7));
  const daysInMonth = getDaysInMonth(year, month);
  const startISO = `${validKey}-01`;
  const endISO = `${validKey}-${String(daysInMonth).padStart(2, '0')}`;
  const currentMonthKey = todayISO.slice(0, 7);
  const isCurrentMonth = validKey === currentMonthKey;
  const isPastMonth = validKey < currentMonthKey;
  const isFutureMonth = validKey > currentMonthKey;

  const todayParts = parseISODateParts(todayISO);
  const dayNow = todayParts ? Math.min(daysInMonth, Math.max(1, todayParts.day)) : daysInMonth;

  const daysElapsed = isPastMonth ? daysInMonth : isFutureMonth ? 0 : dayNow;
  const daysRemaining = isPastMonth
    ? 0
    : isFutureMonth
      ? daysInMonth
      : Math.max(1, daysInMonth - dayNow + 1);
  const pacePct = isPastMonth
    ? 100
    : isFutureMonth
      ? 0
      : Math.round((daysElapsed / Math.max(1, daysInMonth)) * 100);

  const monthNamesShort = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ];
  const shortM = monthNamesShort[month - 1] ?? 'Bln';

  return {
    monthKey: validKey,
    startISO,
    endISO,
    daysInMonth,
    monthLabel: formatMonthYearID(validKey),
    rangeLabel: `1 ${shortM} – ${daysInMonth} ${shortM}`,
    isCurrentMonth,
    isPastMonth,
    isFutureMonth,
    pacePct,
    daysElapsed,
    daysRemaining,
  };
}

export interface MonthlyBudgetCardStats {
  budgetId: string;
  categoryId: string;
  categoryName: string;
  period: 'MONTHLY' | 'ANNUAL';
  allocatedAmount: number;
  used: number;
  remaining: number;
  rawPct: number;
  pct: number;
  over: boolean;
  dailySafeAllowance: number;
  jarLabel: 'KEBUTUHAN' | 'KEINGINAN' | 'NON_SPENDING';
}

export function buildMonthlyBudgetCards(params: {
  budgets: Array<{
    id: string;
    categoryId: string;
    categoryName: string;
    period: 'MONTHLY' | 'ANNUAL';
    allocatedAmount: number;
    status: 'ACTIVE' | 'ARCHIVED';
  }>;
  transactions: Transaction[];
  selectedMonthKey: string;
  categoryJars?: Record<string, SmartBudgetJar>;
  todayISO?: string;
}): MonthlyBudgetCardStats[] {
  const info = getMonthInfo(params.selectedMonthKey, params.todayISO ?? getTodayISO());
  const yearPrefix = info.monthKey.slice(0, 4);
  const uniqueTxs = mergeAndDeduplicateTransactions(params.transactions);

  const monthlySpendByCat = new Map<string, number>();
  const annualSpendByCat = new Map<string, number>();

  for (const tx of uniqueTxs) {
    if (tx.approvalStatus !== 'APPROVED' || !tx.categoryId) continue;
    const amt = roundIDR(tx.amount);
    if (amt <= 0) continue;

    let delta = 0;
    if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') delta = amt;
    else if (tx.type === 'REFUND') delta = -amt;
    if (delta === 0) continue;

    if (tx.transactionDate.startsWith(info.monthKey)) {
      monthlySpendByCat.set(tx.categoryId, (monthlySpendByCat.get(tx.categoryId) ?? 0) + delta);
    }
    if (tx.transactionDate.startsWith(yearPrefix)) {
      annualSpendByCat.set(tx.categoryId, (annualSpendByCat.get(tx.categoryId) ?? 0) + delta);
    }
  }

  return params.budgets
    .filter((b) => b.status === 'ACTIVE')
    .map((b) => {
      const map = b.period === 'MONTHLY' ? monthlySpendByCat : annualSpendByCat;
      const used = Math.max(0, map.get(b.categoryId) ?? 0);
      const limitAmt = Math.max(0, roundIDR(b.allocatedAmount));
      const remaining = limitAmt - used;
      const rawPct = limitAmt > 0 ? Math.round((used / limitAmt) * 100) : used > 0 ? 100 : 0;
      const pct = Math.min(100, Math.max(0, rawPct));
      const dailySafeAllowance =
        remaining > 0 && info.daysRemaining > 0 ? Math.round(remaining / info.daysRemaining) : 0;
      const rawJar = params.categoryJars?.[b.categoryId] ?? suggestCategoryJar(b.categoryName);
      const jarLabel: 'KEBUTUHAN' | 'KEINGINAN' | 'NON_SPENDING' =
        rawJar === 'NEEDS' ? 'KEBUTUHAN' : rawJar === 'WANTS' ? 'KEINGINAN' : 'NON_SPENDING';

      return {
        budgetId: b.id,
        categoryId: b.categoryId,
        categoryName: b.categoryName,
        period: b.period,
        allocatedAmount: limitAmt,
        used,
        remaining,
        rawPct,
        pct,
        over: used > limitAmt,
        dailySafeAllowance,
        jarLabel,
      };
    })
    .sort((a, b) => b.rawPct - a.rawPct);
}

export interface CategoryMonthPoint {
  monthKey: string;
  shortLabel: string;
  spent: number;
}

export function buildCategorySixMonthHistory(
  categoryId: string,
  transactions: Transaction[],
  anchorMonthKey: string
): CategoryMonthPoint[] {
  const monthNamesShort = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ];
  const monthKeys: string[] = [];
  for (let offset = -5; offset <= 0; offset += 1) {
    monthKeys.push(shiftYearMonthKey(anchorMonthKey, offset));
  }

  const spendByMonth = new Map<string, number>();
  const uniqueTxs = mergeAndDeduplicateTransactions(transactions);
  for (const tx of uniqueTxs) {
    if (tx.approvalStatus !== 'APPROVED' || tx.categoryId !== categoryId) continue;
    const mk = tx.transactionDate.slice(0, 7);
    if (!monthKeys.includes(mk)) continue;
    const amt = roundIDR(tx.amount);
    if (amt <= 0) continue;
    if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
      spendByMonth.set(mk, (spendByMonth.get(mk) ?? 0) + amt);
    } else if (tx.type === 'REFUND') {
      spendByMonth.set(mk, (spendByMonth.get(mk) ?? 0) - amt);
    }
  }

  return monthKeys.map((mk) => {
    const mNum = Number(mk.slice(5, 7));
    return {
      monthKey: mk,
      shortLabel: monthNamesShort[mNum - 1] ?? mk,
      spent: Math.max(0, spendByMonth.get(mk) ?? 0),
    };
  });
}

export interface SmartBudgetJarUsageSummary {
  needsLimit: number;
  needsSpent: number;
  needsRemaining: number;
  needsDailySafe: number;
  needsFillPct: number;
  wantsLimit: number;
  wantsSpent: number;
  wantsRemaining: number;
  wantsDailySafe: number;
  wantsFillPct: number;
  savingsTarget: number;
  savingsCollected: number;
  savingsRemaining: number;
  savingsFillPct: number;
  pacePct: number;
  daysRemaining: number;
}

export function buildSmartBudgetJarUsage(params: {
  settings: SmartBudgetSettings;
  categories: Category[];
  transactions: Transaction[];
  selectedMonthKey: string;
  extraSavingsInMonth?: number;
  todayISO?: string;
}): SmartBudgetJarUsageSummary {
  const { settings, categories, transactions, selectedMonthKey, extraSavingsInMonth = 0 } = params;
  const info = getMonthInfo(selectedMonthKey, params.todayISO ?? getTodayISO());
  const ratios = normalizeSmartBudgetRatios(
    settings.needsPct,
    settings.wantsPct,
    settings.savingsPct
  );
  const salary = Math.max(0, roundIDR(settings.monthlyNetSalary));
  const needsLimit = Math.round((salary * ratios.needsPct) / 100);
  const wantsLimit = Math.round((salary * ratios.wantsPct) / 100);
  const savingsTarget = Math.max(0, salary - needsLimit - wantsLimit);

  const catNameById = new Map<string, string>();
  for (const c of categories) {
    catNameById.set(c.id, c.name);
  }

  let needsSpent = 0;
  let wantsSpent = 0;
  let nonSpendingOutflow = 0;

  const uniqueTxs = mergeAndDeduplicateTransactions(transactions);
  for (const tx of uniqueTxs) {
    if (tx.approvalStatus !== 'APPROVED') continue;
    if (!tx.transactionDate.startsWith(info.monthKey)) continue;
    const amt = roundIDR(tx.amount);
    if (amt <= 0) continue;

    let delta = 0;
    if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') delta = amt;
    else if (tx.type === 'REFUND') delta = -amt;
    if (delta === 0) continue;

    const catName =
      tx.categoryName || (tx.categoryId ? (catNameById.get(tx.categoryId) ?? '') : '');
    const jar =
      (tx.categoryId ? settings.categoryJars?.[tx.categoryId] : undefined) ??
      suggestCategoryJar(catName);

    if (jar === 'NEEDS') needsSpent += delta;
    else if (jar === 'WANTS') wantsSpent += delta;
    else nonSpendingOutflow += delta;
  }

  needsSpent = Math.max(0, needsSpent);
  wantsSpent = Math.max(0, wantsSpent);
  const savingsCollected = Math.max(0, nonSpendingOutflow + roundIDR(extraSavingsInMonth));

  const needsRemaining = Math.max(0, needsLimit - needsSpent);
  const wantsRemaining = Math.max(0, wantsLimit - wantsSpent);
  const savingsRemaining = Math.max(0, savingsTarget - savingsCollected);

  // Tank level represents remaining safe liquid ratio (full when unspent, drains as spent) OR fill toward target for Tabungan
  const needsFillPct =
    needsLimit > 0
      ? Math.max(0, Math.min(100, Math.round((needsRemaining / needsLimit) * 100)))
      : 0;
  const wantsFillPct =
    wantsLimit > 0
      ? Math.max(0, Math.min(100, Math.round((wantsRemaining / wantsLimit) * 100)))
      : 0;
  const savingsFillPct =
    savingsTarget > 0
      ? Math.max(0, Math.min(100, Math.round((savingsCollected / savingsTarget) * 100)))
      : 0;

  const divisorDays = Math.max(1, info.daysRemaining || info.daysInMonth);

  return {
    needsLimit,
    needsSpent,
    needsRemaining,
    needsDailySafe: Math.round(needsRemaining / divisorDays),
    needsFillPct,
    wantsLimit,
    wantsSpent,
    wantsRemaining,
    wantsDailySafe: Math.round(wantsRemaining / divisorDays),
    wantsFillPct,
    savingsTarget,
    savingsCollected,
    savingsRemaining,
    savingsFillPct,
    pacePct: info.pacePct,
    daysRemaining: info.daysRemaining,
  };
}

export interface SavingsGoalStats {
  currentAmount: number;
  targetAmount: number;
  remainingAmount: number;
  rawPct: number;
  pct: number;
  isCompleted: boolean;
  estimatedMonthsLeft: number | null;
  estimatedCompletionLabel: string | null;
}

export function calculateSavingsGoalStats(params: {
  targetAmount: number;
  currentAmount: number;
  monthlyPlanAmount?: number;
  todayISO?: string;
}): SavingsGoalStats {
  const targetAmount = Math.max(1, roundIDR(params.targetAmount));
  const currentAmount = Math.max(0, roundIDR(params.currentAmount));
  const remainingAmount = Math.max(0, targetAmount - currentAmount);
  const rawPct = Math.round((currentAmount / targetAmount) * 100);
  const pct = Math.min(100, Math.max(0, rawPct));
  const isCompleted = currentAmount >= targetAmount;
  const monthlyPlan = Math.max(0, roundIDR(params.monthlyPlanAmount ?? 0));
  const todayISO = params.todayISO ?? getTodayISO();

  let estimatedMonthsLeft: number | null = null;
  let estimatedCompletionLabel: string | null = null;
  if (isCompleted) {
    estimatedMonthsLeft = 0;
    estimatedCompletionLabel = 'Target tercapai';
  } else if (monthlyPlan > 0) {
    estimatedMonthsLeft = Math.max(1, Math.ceil(remainingAmount / monthlyPlan));
    estimatedCompletionLabel = formatMonthYearID(shiftMonthISO(todayISO, estimatedMonthsLeft));
  }

  return {
    currentAmount,
    targetAmount,
    remainingAmount,
    rawPct,
    pct,
    isCompleted,
    estimatedMonthsLeft,
    estimatedCompletionLabel,
  };
}
