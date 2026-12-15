import test from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase/firestore';
import {
  SCHEMA_LIMITS,
  type Category,
  type SmartBudgetSettings,
  type Transaction,
} from '../src/types/finance';
import { CATEGORY_ICON_PRESETS, resolveCategoryEmoji } from '../src/utils/categoryVisuals';
import {
  buildCategorySixMonthHistory,
  buildMonthlyBudgetCards,
  buildSmartBudgetJarUsage,
  calculateSavingsGoalStats,
  createDefaultSmartBudgetSettings,
  getMonthInfo,
  shiftYearMonthKey,
} from '../src/utils/budgetTools';

function makeTx(overrides: Partial<Transaction> & { id: string }): Transaction {
  return {
    workspaceId: 'ws_test',
    type: 'EXPENSE',
    accountId: 'acc_main',
    description: 'Uji Anggaran',
    amount: 100_000,
    transactionDate: '2026-12-09',
    approvalStatus: 'APPROVED',
    createdBy: 'u_1',
    createdByName: 'Iqbal',
    createdAt: Timestamp.fromDate(new Date('2026-12-09T02:00:00Z')),
    updatedAt: Timestamp.fromDate(new Date('2026-12-09T02:00:00Z')),
    ...overrides,
  };
}

function makeCategory(id: string, name: string): Category {
  return {
    id,
    workspaceId: 'ws_test',
    name,
    type: 'EXPENSE',
    isActive: true,
    createdBy: 'u_1',
  };
}

test('shiftYearMonthKey handles year rollovers cleanly', () => {
  assert.equal(shiftYearMonthKey('2026-01', -1), '2025-12');
  assert.equal(shiftYearMonthKey('2026-12', 1), '2027-01');
  assert.equal(shiftYearMonthKey('2026-12', -5), '2026-07');
});

test('getMonthInfo computes elapsed days, remaining days, and pace accurately', () => {
  const current = getMonthInfo('2026-12', '2026-12-09');
  assert.equal(current.isCurrentMonth, true);
  assert.equal(current.isPastMonth, false);
  assert.equal(current.isFutureMonth, false);
  assert.equal(current.daysInMonth, 31);
  assert.equal(current.daysElapsed, 9);
  assert.equal(current.daysRemaining, 23);
  assert.equal(current.pacePct, 29);
  assert.equal(current.rangeLabel, '1 Des – 31 Des');

  const past = getMonthInfo('2026-11', '2026-12-09');
  assert.equal(past.isPastMonth, true);
  assert.equal(past.pacePct, 100);
  assert.equal(past.daysRemaining, 0);

  const future = getMonthInfo('2027-01', '2026-12-09');
  assert.equal(future.isFutureMonth, true);
  assert.equal(future.pacePct, 0);
  assert.equal(future.daysRemaining, 31);
});

test('buildMonthlyBudgetCards filters approved transactions and computes daily safe allowances', () => {
  const budgets = [
    {
      id: 'b_food',
      categoryId: 'cat_food',
      categoryName: 'Makan & Minum',
      period: 'MONTHLY' as const,
      allocatedAmount: 1_150_000,
      status: 'ACTIVE' as const,
    },
    {
      id: 'b_travel',
      categoryId: 'cat_travel',
      categoryName: 'Hiburan & Jalan-jalan',
      period: 'ANNUAL' as const,
      allocatedAmount: 5_000_000,
      status: 'ACTIVE' as const,
    },
    {
      id: 'b_archived',
      categoryId: 'cat_old',
      categoryName: 'Arsip',
      period: 'MONTHLY' as const,
      allocatedAmount: 500_000,
      status: 'ARCHIVED' as const,
    },
  ];

  const txs: Transaction[] = [
    makeTx({ id: 't1', categoryId: 'cat_food', amount: 300_000, transactionDate: '2026-12-03' }),
    makeTx({
      id: 't2',
      categoryId: 'cat_food',
      type: 'REFUND',
      amount: 70_000,
      transactionDate: '2026-12-04',
    }),
    makeTx({
      id: 't3',
      categoryId: 'cat_food',
      amount: 999_000,
      approvalStatus: 'PENDING',
      transactionDate: '2026-12-05',
    }),
    makeTx({
      id: 't4',
      categoryId: 'cat_travel',
      amount: 1_500_000,
      transactionDate: '2026-06-15',
    }),
    makeTx({ id: 't5', categoryId: 'cat_travel', amount: 500_000, transactionDate: '2026-12-02' }),
  ];

  const cards = buildMonthlyBudgetCards({
    budgets,
    transactions: txs,
    selectedMonthKey: '2026-12',
    categoryJars: { cat_food: 'NEEDS', cat_travel: 'WANTS' },
    todayISO: '2026-12-09',
  });

  assert.equal(cards.length, 2);
  const travel = cards.find((c) => c.budgetId === 'b_travel');
  const food = cards.find((c) => c.budgetId === 'b_food');
  assert.ok(travel && food);

  assert.equal(food.used, 230_000);
  assert.equal(food.remaining, 920_000);
  assert.equal(food.rawPct, 20);
  assert.equal(food.dailySafeAllowance, 40_000);
  assert.equal(food.jarLabel, 'KEBUTUHAN');

  assert.equal(travel.used, 2_000_000);
  assert.equal(travel.rawPct, 40);
  assert.equal(travel.jarLabel, 'KEINGINAN');
});

test('buildCategorySixMonthHistory returns 6 continuous months ending at selected month', () => {
  const txs: Transaction[] = [
    makeTx({ id: 'h1', categoryId: 'cat_food', amount: 400_000, transactionDate: '2026-07-10' }),
    makeTx({ id: 'h2', categoryId: 'cat_food', amount: 550_000, transactionDate: '2026-10-12' }),
    makeTx({ id: 'h3', categoryId: 'cat_food', amount: 250_000, transactionDate: '2026-12-05' }),
    makeTx({ id: 'h4', categoryId: 'cat_other', amount: 900_000, transactionDate: '2026-12-05' }),
  ];

  const points = buildCategorySixMonthHistory('cat_food', txs, '2026-12');
  assert.equal(points.length, 6);
  assert.deepEqual(
    points.map((p) => p.monthKey),
    ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']
  );
  assert.equal(points[0].spent, 400_000);
  assert.equal(points[1].spent, 0);
  assert.equal(points[3].spent, 550_000);
  assert.equal(points[5].spent, 250_000);
});

test('buildSmartBudgetJarUsage tracks remaining liquid levels and savings jar progress', () => {
  const settings: SmartBudgetSettings = {
    ...createDefaultSmartBudgetSettings('u_1'),
    monthlyNetSalary: 10_000_000,
    needsPct: 50,
    wantsPct: 30,
    savingsPct: 20,
    categoryJars: {
      cat_need: 'NEEDS',
      cat_want: 'WANTS',
      cat_save: 'NON_SPENDING',
    },
  };
  const categories = [
    makeCategory('cat_need', 'Kebutuhan Pokok'),
    makeCategory('cat_want', 'Hiburan'),
    makeCategory('cat_save', 'Investasi'),
  ];
  const txs = [
    makeTx({ id: 'j1', categoryId: 'cat_need', amount: 1_000_000, transactionDate: '2026-12-02' }),
    makeTx({ id: 'j2', categoryId: 'cat_want', amount: 1_500_000, transactionDate: '2026-12-03' }),
    makeTx({ id: 'j3', categoryId: 'cat_save', amount: 500_000, transactionDate: '2026-12-04' }),
  ];

  const jarUsage = buildSmartBudgetJarUsage({
    settings,
    categories,
    transactions: txs,
    selectedMonthKey: '2026-12',
    extraSavingsInMonth: 500_000,
    todayISO: '2026-12-09',
  });

  assert.equal(jarUsage.needsLimit, 5_000_000);
  assert.equal(jarUsage.needsSpent, 1_000_000);
  assert.equal(jarUsage.needsRemaining, 4_000_000);
  assert.equal(jarUsage.needsFillPct, 80);

  assert.equal(jarUsage.wantsLimit, 3_000_000);
  assert.equal(jarUsage.wantsSpent, 1_500_000);
  assert.equal(jarUsage.wantsRemaining, 1_500_000);
  assert.equal(jarUsage.wantsFillPct, 50);

  assert.equal(jarUsage.savingsTarget, 2_000_000);
  assert.equal(jarUsage.savingsCollected, 1_000_000);
  assert.equal(jarUsage.savingsRemaining, 1_000_000);
  assert.equal(jarUsage.savingsFillPct, 50);
  assert.equal(jarUsage.pacePct, 29);
});

test('calculateSavingsGoalStats projects months left and handles completed goals', () => {
  const activeGoal = calculateSavingsGoalStats({
    targetAmount: 10_500_000,
    currentAmount: 3_500_000,
    monthlyPlanAmount: 1_000_000,
    todayISO: '2026-12-09',
  });
  assert.equal(activeGoal.remainingAmount, 7_000_000);
  assert.equal(activeGoal.rawPct, 33);
  assert.equal(activeGoal.isCompleted, false);
  assert.equal(activeGoal.estimatedMonthsLeft, 7);
  assert.ok(
    activeGoal.estimatedCompletionLabel && activeGoal.estimatedCompletionLabel.includes('2027')
  );

  const doneGoal = calculateSavingsGoalStats({
    targetAmount: 5_000_000,
    currentAmount: 5_500_000,
    monthlyPlanAmount: 500_000,
    todayISO: '2026-12-09',
  });
  assert.equal(doneGoal.isCompleted, true);
  assert.equal(doneGoal.remainingAmount, 0);
  assert.equal(doneGoal.pct, 100);
  assert.equal(doneGoal.estimatedCompletionLabel, 'Target tercapai');

  const noPlanGoal = calculateSavingsGoalStats({
    targetAmount: 5_000_000,
    currentAmount: 1_000_000,
    monthlyPlanAmount: 0,
    todayISO: '2026-12-09',
  });
  assert.equal(noPlanGoal.estimatedMonthsLeft, null);
  assert.equal(noPlanGoal.estimatedCompletionLabel, null);
});

test('resolveCategoryEmoji prioritizes custom icon and falls back cleanly for Indonesian categories', () => {
  assert.equal(resolveCategoryEmoji({ name: 'Kopi Susu', icon: '🧋', type: 'EXPENSE' }), '🧋');
  assert.equal(resolveCategoryEmoji({ name: 'Makanan & Minuman', type: 'EXPENSE' }), '🍽️');
  assert.equal(resolveCategoryEmoji({ name: 'Bensin Motor', type: 'EXPENSE' }), '⛽');
  assert.equal(resolveCategoryEmoji({ name: 'Gaji Bulanan', type: 'INCOME' }), '💼');
  assert.equal(resolveCategoryEmoji({ name: 'Pendapatan Lain', type: 'INCOME' }), '💰');
  assert.equal(resolveCategoryEmoji({ name: 'Kategori Unik', type: 'EXPENSE' }), '📦');
  assert.ok(CATEGORY_ICON_PRESETS.length >= 24);
  for (const preset of CATEGORY_ICON_PRESETS) {
    assert.ok(preset.emoji.length <= SCHEMA_LIMITS.categoryIconMaxLength);
  }
});
