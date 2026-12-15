import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Timestamp } from 'firebase/firestore';
import type { Category, DailyAllowanceSettings, Transaction } from '../src/types/finance';
import {
  SMART_BUDGET_RECIPES,
  buildSmartBudgetPlan,
  calculateDailyAllowance,
  calculateSmartBudgetTarget,
  createDefaultDailyAllowanceSettings,
  createDefaultSmartBudgetSettings,
  getDaysInMonth,
  normalizeSmartBudgetRatios,
  shiftMonthISO,
  suggestCategoryJar,
} from '../src/utils/budgetTools';

function makeTx(overrides: Partial<Transaction> & { id: string }): Transaction {
  return {
    workspaceId: 'ws_main',
    type: 'EXPENSE',
    accountId: 'acc_bca',
    description: 'Transaksi Uji',
    amount: 50_000,
    transactionDate: '2026-12-08',
    approvalStatus: 'APPROVED',
    createdBy: 'user_1',
    createdByName: 'Iqbal',
    createdAt: Timestamp.fromDate(new Date('2026-12-08T04:00:00Z')),
    updatedAt: Timestamp.fromDate(new Date('2026-12-08T04:00:00Z')),
    ...overrides,
  };
}

function makeCategory(id: string, name: string): Category {
  return {
    id,
    workspaceId: 'ws_main',
    name,
    type: 'EXPENSE',
    isActive: true,
    createdBy: 'user_1',
  };
}

test('1. getDaysInMonth handles leap years, non-leap Feb, 30-day, and 31-day months', () => {
  assert.equal(getDaysInMonth(2024, 2), 29);
  assert.equal(getDaysInMonth(2026, 2), 28);
  assert.equal(getDaysInMonth(2026, 4), 30);
  assert.equal(getDaysInMonth(2026, 12), 31);
});

test('2. calculateDailyAllowance computes base daily limit, SAFE/WARNING/OVER statuses, and pool accurately', () => {
  const settings: DailyAllowanceSettings = {
    ...createDefaultDailyAllowanceSettings('user_1'),
    monthlyIncome: 10_000_000,
    fixedExpenses: 4_000_000,
    savingsTarget: 2_900_000, // Pool = 3_100_000 over 31 days -> 100_000/day
    warnThresholdPct: 80,
    isEnabled: true,
  };

  // SAFE: spent 40_000 / 100_000 = 40%
  const safeRes = calculateDailyAllowance(
    settings,
    [makeTx({ id: 't1', amount: 40_000, transactionDate: '2026-12-08' })],
    '2026-12-08'
  );
  assert.equal(safeRes.monthlyDiscretionaryPool, 3_100_000);
  assert.equal(safeRes.baseDailyLimit, 100_000);
  assert.equal(safeRes.effectiveDailyLimit, 100_000);
  assert.equal(safeRes.spentToday, 40_000);
  assert.equal(safeRes.remainingToday, 60_000);
  assert.equal(safeRes.rawUsagePct, 40);
  assert.equal(safeRes.status, 'SAFE');

  // WARNING: spent 85_000 / 100_000 = 85% >= 80%
  const warnRes = calculateDailyAllowance(
    settings,
    [makeTx({ id: 't2', amount: 85_000, transactionDate: '2026-12-08' })],
    '2026-12-08'
  );
  assert.equal(warnRes.rawUsagePct, 85);
  assert.equal(warnRes.status, 'WARNING');

  // OVER: spent 125_000 / 100_000 = 125%
  const overRes = calculateDailyAllowance(
    settings,
    [makeTx({ id: 't3', amount: 125_000, transactionDate: '2026-12-08' })],
    '2026-12-08'
  );
  assert.equal(overRes.remainingToday, -25_000);
  assert.equal(overRes.remainingTodayClamped, 0);
  assert.equal(overRes.usagePct, 100);
  assert.equal(overRes.status, 'OVER');
});

test('3. calculateDailyAllowance respects dailyLimitOverride and carryOverEnabled (surplus, deficit & clamp)', () => {
  const baseSettings: DailyAllowanceSettings = {
    ...createDefaultDailyAllowanceSettings('user_1'),
    monthlyIncome: 10_000_000,
    fixedExpenses: 5_000_000,
    savingsTarget: 2_000_000,
    dailyLimitOverride: 150_000,
    carryOverEnabled: true,
    warnThresholdPct: 80,
    isEnabled: true,
  };

  // Day 1 spent 100k (+50k surplus), Day 2 spent 120k (+30k surplus) => carryOverDelta = +80k on Day 3
  const surplusRes = calculateDailyAllowance(
    baseSettings,
    [
      makeTx({ id: 'c1', amount: 100_000, transactionDate: '2026-12-01' }),
      makeTx({ id: 'c2', amount: 120_000, transactionDate: '2026-12-02' }),
      makeTx({ id: 'c3', amount: 180_000, transactionDate: '2026-12-03' }),
    ],
    '2026-12-03'
  );
  assert.equal(surplusRes.baseDailyLimit, 150_000);
  assert.equal(surplusRes.carryOverDelta, 80_000);
  assert.equal(surplusRes.effectiveDailyLimit, 230_000);
  assert.equal(surplusRes.remainingToday, 50_000);
  assert.equal(surplusRes.status, 'SAFE');

  // Heavy overspend on Day 1 (400k vs 150k => -250k) clamps Day 2 effectiveDailyLimit to 0
  const deficitRes = calculateDailyAllowance(
    baseSettings,
    [makeTx({ id: 'd1', amount: 400_000, transactionDate: '2026-12-01' })],
    '2026-12-02'
  );
  assert.equal(deficitRes.carryOverDelta, -250_000);
  assert.equal(deficitRes.effectiveDailyLimit, 0);
  assert.equal(deficitRes.status, 'SAFE');

  // Same transactions with carryOverEnabled: false keeps effectiveDailyLimit == 150_000
  const noCarry = calculateDailyAllowance(
    { ...baseSettings, carryOverEnabled: false },
    [makeTx({ id: 'd1', amount: 400_000, transactionDate: '2026-12-01' })],
    '2026-12-02'
  );
  assert.equal(noCarry.carryOverDelta, 0);
  assert.equal(noCarry.effectiveDailyLimit, 150_000);
});

test('4. calculateDailyAllowance filters non-approved, transfers, adjustments, excluded categories, offsets REFUNDS, and deduplicates IDs', () => {
  const settings: DailyAllowanceSettings = {
    ...createDefaultDailyAllowanceSettings('user_1'),
    dailyLimitOverride: 200_000,
    excludedCategoryIds: ['cat_fixed_rent'],
    isEnabled: true,
  };

  const txs: Transaction[] = [
    makeTx({
      id: 'tx_food',
      type: 'EXPENSE',
      categoryId: 'cat_food',
      amount: 90_000,
      transactionDate: '2026-12-08',
    }),
    // Duplicate ID with updated amount shouldn't double-count
    makeTx({
      id: 'tx_food',
      type: 'EXPENSE',
      categoryId: 'cat_food',
      amount: 90_000,
      transactionDate: '2026-12-08',
    }),
    makeTx({
      id: 'tx_debt',
      type: 'DEBT_PAYMENT',
      categoryId: 'cat_debt',
      amount: 30_000,
      transactionDate: '2026-12-08',
    }),
    makeTx({
      id: 'tx_refund',
      type: 'REFUND',
      categoryId: 'cat_food',
      amount: 20_000,
      transactionDate: '2026-12-08',
    }),
    makeTx({
      id: 'tx_rent',
      type: 'EXPENSE',
      categoryId: 'cat_fixed_rent',
      amount: 1_500_000,
      transactionDate: '2026-12-08',
    }),
    makeTx({
      id: 'tx_pending',
      type: 'EXPENSE',
      approvalStatus: 'PENDING',
      amount: 500_000,
      transactionDate: '2026-12-08',
    }),
    makeTx({
      id: 'tx_rejected',
      type: 'EXPENSE',
      approvalStatus: 'REJECTED',
      amount: 500_000,
      transactionDate: '2026-12-08',
    }),
    makeTx({
      id: 'tx_transfer',
      type: 'TRANSFER',
      toAccountId: 'acc_cash',
      amount: 1_000_000,
      transactionDate: '2026-12-08',
    }),
    makeTx({
      id: 'tx_adj',
      type: 'ADJUSTMENT',
      adjustmentDirection: 'DECREASE',
      amount: 250_000,
      transactionDate: '2026-12-08',
    }),
  ];

  const res = calculateDailyAllowance(settings, txs, '2026-12-08');
  // 90_000 + 30_000 - 20_000 = 100_000
  assert.equal(res.spentToday, 100_000);
  assert.equal(res.remainingToday, 100_000);
  assert.equal(res.status, 'SAFE');
});

test('5. calculateDailyAllowance anchors Date objects in Asia/Makassar (WITA) and returns 14-day history', () => {
  const settings: DailyAllowanceSettings = {
    ...createDefaultDailyAllowanceSettings('user_1'),
    dailyLimitOverride: 100_000,
    isEnabled: true,
  };

  // 2026-12-08T17:30:00Z == 2026-12-09 01:30 WITA
  const lateUtc = new Date('2026-12-08T17:30:00Z');
  const res = calculateDailyAllowance(
    settings,
    [
      makeTx({ id: 'w1', amount: 45_000, transactionDate: '2026-12-09' }),
      makeTx({ id: 'w2', amount: 120_000, transactionDate: '2026-12-07' }),
    ],
    lateUtc
  );

  assert.equal(res.todayISO, '2026-12-09');
  assert.equal(res.spentToday, 45_000);
  assert.equal(res.history14Days.length, 14);
  assert.equal(res.history14Days[0].dateISO, '2026-11-26');
  assert.equal(res.history14Days[13].dateISO, '2026-12-09');
  assert.equal(res.history14Days[13].isToday, true);
  assert.equal(res.safeDaysLast14, 13);
});

test('6. Smart Budget jar auto-sorting and ratio normalization invariants', () => {
  assert.equal(suggestCategoryJar('Sewa/Kos'), 'NEEDS');
  assert.equal(suggestCategoryJar('Makan & Minum'), 'NEEDS');
  assert.equal(suggestCategoryJar('Transportasi'), 'NEEDS');
  assert.equal(suggestCategoryJar('Tagihan Listrik/Air'), 'NEEDS');
  assert.equal(suggestCategoryJar('Kesehatan'), 'NEEDS');
  assert.equal(suggestCategoryJar('Hiburan'), 'WANTS');
  assert.equal(suggestCategoryJar('Belanja Harian'), 'WANTS');
  assert.equal(suggestCategoryJar('Pindah Saldo Tabungan'), 'NON_SPENDING');

  assert.deepEqual(normalizeSmartBudgetRatios(50, 30, 20), {
    needsPct: 50,
    wantsPct: 30,
    savingsPct: 20,
  });

  // Auto-balances savingsPct if needs + wants changed
  const rebalanced = normalizeSmartBudgetRatios(60, 25, 30);
  assert.equal(rebalanced.needsPct + rebalanced.wantsPct + rebalanced.savingsPct, 100);

  for (const recipe of SMART_BUDGET_RECIPES) {
    assert.equal(recipe.needsPct + recipe.wantsPct + recipe.savingsPct, 100);
  }
});

test('7. Smart Budget target projection matches 6x Needs Emergency Fund math & completion month', () => {
  const defaults = createDefaultSmartBudgetSettings('user_1');
  assert.equal(defaults.monthlyNetSalary, 3_500_000);

  // Rp 3.500.000 at 50/30/20 -> Needs 1.750.000, Wants 1.050.000, Savings 700.000
  // Emergency Fund = 6 * 1.750.000 = 10.500.000 => 10.500.000 / 700.000 = 15 months -> Mar 2028 from Dec 2026
  const proj = calculateSmartBudgetTarget({
    monthlyNetSalary: 3_500_000,
    needsPct: 50,
    wantsPct: 30,
    savingsPct: 20,
    targetType: 'EMERGENCY_FUND',
    referenceDateISO: '2026-12-08',
  });

  assert.equal(proj.needsAmount, 1_750_000);
  assert.equal(proj.wantsAmount, 1_050_000);
  assert.equal(proj.savingsAmount, 700_000);
  assert.equal(proj.recommendedGoalAmount, 10_500_000);
  assert.equal(proj.effectiveGoalAmount, 10_500_000);
  assert.equal(proj.monthsNeeded, 15);
  assert.equal(proj.requiredMonthlySavings, 700_000);
  assert.equal(proj.estimatedCompletionMonthISO, '2028-03');
  assert.equal(proj.estimatedCompletionLabel, 'Mar 2028');
  assert.equal(shiftMonthISO('2026-12-08', 15), '2028-03');

  // Pulling timeline faster to 10 months boosts requiredMonthlySavings to Rp 1.050.000/bln
  const fasterProj = calculateSmartBudgetTarget({
    monthlyNetSalary: 3_500_000,
    needsPct: 50,
    wantsPct: 30,
    savingsPct: 20,
    targetType: 'EMERGENCY_FUND',
    targetMonths: 10,
    referenceDateISO: '2026-12-08',
  });
  assert.equal(fasterProj.monthsNeeded, 10);
  assert.equal(fasterProj.requiredMonthlySavings, 1_050_000);
  assert.equal(fasterProj.estimatedCompletionMonthISO, '2027-10');
});

test('8. buildSmartBudgetPlan distributes category amounts within each jar and honors overrides & disabled toggles', () => {
  const categories: Category[] = [
    makeCategory('c_sewa', 'Sewa/Kos'),
    makeCategory('c_makan', 'Makan'),
    makeCategory('c_trans', 'Transportasi'),
    makeCategory('c_hiburan', 'Hiburan'),
    makeCategory('c_belanja', 'Belanja'),
    makeCategory('c_pindah', 'Pindah Saldo'),
  ];

  const plan = buildSmartBudgetPlan({
    monthlyNetSalary: 3_500_000,
    needsPct: 50,
    wantsPct: 30,
    savingsPct: 20,
    categories,
    categoryJars: {
      c_sewa: 'NEEDS',
      c_makan: 'NEEDS',
      c_trans: 'NEEDS',
      c_hiburan: 'WANTS',
      c_belanja: 'WANTS',
      c_pindah: 'NON_SPENDING',
    },
    overrides: { c_sewa: 750_000 },
    disabledCategoryIds: ['c_hiburan'],
  });

  const needsSum = plan.needsAllocations
    .filter((i) => i.enabled)
    .reduce((s, i) => s + i.allocatedAmount, 0);
  const wantsSum = plan.wantsAllocations
    .filter((i) => i.enabled)
    .reduce((s, i) => s + i.allocatedAmount, 0);

  assert.equal(needsSum, 1_750_000);
  assert.equal(wantsSum, 1_050_000);
  assert.equal(
    plan.needsAllocations.find((i) => i.categoryId === 'c_sewa')?.allocatedAmount,
    750_000
  );
  assert.equal(plan.wantsAllocations.find((i) => i.categoryId === 'c_hiburan')?.enabled, false);
  assert.equal(plan.wantsAllocations.find((i) => i.categoryId === 'c_hiburan')?.allocatedAmount, 0);
  assert.equal(
    plan.allEnabledLimits.some((i) => i.categoryId === 'c_pindah'),
    false
  );
  assert.equal(plan.allEnabledLimits.length, 4);
});

test('9. Firestore Security Rules and Blueprint include strict budgetSettings invariants', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  assert.match(rules, /function isValidDailyBudgetSetting\(data\)/);
  assert.match(rules, /function isValidSmartBudgetSetting\(data\)/);
  assert.match(rules, /match \/budgetSettings\/\{settingId\}/);
  assert.match(rules, /settingId in \['daily', 'smart'\]/);
  assert.match(rules, /data\.needsPct \+ data\.wantsPct \+ data\.savingsPct == 100/);
  assert.match(rules, /data\.excludedCategoryIds\.size\(\) <= 50/);
  assert.match(rules, /data\.categoryJars\.size\(\) <= 100/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);

  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
  ) as {
    entities: Record<string, unknown>;
    firestore: Record<string, unknown>;
  };

  assert.ok('DailyBudgetSetting' in blueprint.entities);
  assert.ok('SmartBudgetSetting' in blueprint.entities);
  assert.ok('/users/{userId}/budgetSettings/{settingId}' in blueprint.firestore);
});
