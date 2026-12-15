import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Timestamp } from 'firebase/firestore';
import type { Budget, FinancialAccount, Transaction } from '../src/types/finance';
import {
  computeBalanceDeltas,
  computeBudgetProgress,
  computeCategoryBreakdown,
  computeDateRangesForPreset,
  computePeriodSummary,
  computeTotalLiquidBalance,
  filterTransactionsClientSide,
  mergeAndDeduplicateTransactions,
  summarizeTransactionsForBulkClear,
} from '../src/utils/financialCalculations';
import {
  formatDateID,
  formatIDR,
  formatMonthYearID,
  formatTimestampID,
  getTodayISO,
  roundIDR,
  shiftISODate,
} from '../src/utils/formatters';

function makeTx(overrides: Partial<Transaction> & { id: string }): Transaction {
  return {
    workspaceId: 'ws_main',
    type: 'EXPENSE',
    accountId: 'acc_bca',
    description: 'Transaksi Uji',
    amount: 50000,
    transactionDate: '2026-12-08',
    approvalStatus: 'APPROVED',
    createdBy: 'user_1',
    createdByName: 'Iqbal',
    createdAt: Timestamp.fromDate(new Date('2026-12-08T04:00:00Z')),
    updatedAt: Timestamp.fromDate(new Date('2026-12-08T04:00:00Z')),
    ...overrides,
  };
}

function makeAccount(
  id: string,
  currentBalance: number,
  status: 'ACTIVE' | 'ARCHIVED' = 'ACTIVE'
): FinancialAccount {
  return {
    id,
    workspaceId: 'ws_main',
    name: `Akun ${id}`,
    accountType: 'BANK',
    initialBalance: currentBalance,
    currentBalance,
    currency: 'IDR',
    ownerId: 'user_1',
    status,
    createdAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
    updatedAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
  };
}

test('1. > 120 transactions: merges 250 paged transactions without truncation and aggregates accurately', () => {
  const allTxs: Transaction[] = [];
  for (let i = 1; i <= 250; i += 1) {
    const month = String(((i - 1) % 12) + 1).padStart(2, '0');
    const day = String(((i - 1) % 28) + 1).padStart(2, '0');
    const isIncome = i % 5 === 0;
    allTxs.push(
      makeTx({
        id: `tx_${String(i).padStart(3, '0')}`,
        type: isIncome ? 'INCOME' : 'EXPENSE',
        amount: isIncome ? 500000 : 100000,
        transactionDate: `2026-${month}-${day}`,
        createdAt: Timestamp.fromDate(
          new Date(Date.UTC(2026, Number(month) - 1, Number(day), 10, i % 60, 0))
        ),
      })
    );
  }

  // Simulate 5 cursor pages of 50 records each
  const pages: Transaction[][] = [];
  for (let p = 0; p < 5; p += 1) {
    pages.push(allTxs.slice(p * 50, (p + 1) * 50));
  }

  const merged = mergeAndDeduplicateTransactions(...pages);
  assert.equal(merged.length, 250);

  const summary = computePeriodSummary(merged);
  // 50 income entries * 500_000 = 25_000_000; 200 expense entries * 100_000 = 20_000_000
  assert.equal(summary.income, 25_000_000);
  assert.equal(summary.grossExpense, 20_000_000);
  assert.equal(summary.netCashFlow, 5_000_000);
  assert.equal(summary.approvedCount, 250);
});

test('2. Historical pagination: deduplicates overlapping live vs cursor pages and preserves real-time updates', () => {
  const liveRecent = [
    makeTx({ id: 'tx_3', description: 'Live Baru', amount: 75000, transactionDate: '2026-12-08' }),
    makeTx({
      id: 'tx_2',
      description: 'Versi Live Diedit',
      amount: 90000,
      transactionDate: '2026-12-07',
    }),
  ];
  const page1 = [
    makeTx({
      id: 'tx_2',
      description: 'Versi Cache Lama',
      amount: 80000,
      transactionDate: '2026-12-07',
    }),
    makeTx({
      id: 'tx_1',
      description: 'Riwayat Lama',
      amount: 60000,
      transactionDate: '2026-06-15',
    }),
  ];

  const merged = mergeAndDeduplicateTransactions(liveRecent, page1);
  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((t) => t.id),
    ['tx_3', 'tx_2', 'tx_1']
  );
  // Earlier array (liveRecent) wins on duplicate ID
  assert.equal(merged[1].description, 'Versi Live Diedit');
  assert.equal(merged[1].amount, 90000);
});

test('3. Monthly financial summary: handles INCOME, EXPENSE, REFUND offset, PENDING & REJECTED isolation', () => {
  const monthTxs: Transaction[] = [
    makeTx({ id: 'm1', type: 'INCOME', amount: 10_000_000, transactionDate: '2026-12-01' }),
    makeTx({
      id: 'm2',
      type: 'RECEIVABLE_PAYMENT',
      amount: 2_000_000,
      transactionDate: '2026-12-02',
    }),
    makeTx({
      id: 'm3',
      type: 'EXPENSE',
      amount: 3_000_000,
      categoryId: 'cat_ops',
      categoryName: 'Operasional',
      transactionDate: '2026-12-03',
    }),
    makeTx({
      id: 'm4',
      type: 'DEBT_PAYMENT',
      amount: 1_000_000,
      categoryId: 'cat_debt',
      categoryName: 'Utang',
      transactionDate: '2026-12-04',
    }),
    makeTx({
      id: 'm5',
      type: 'REFUND',
      amount: 500_000,
      categoryId: 'cat_ops',
      categoryName: 'Operasional',
      transactionDate: '2026-12-05',
    }),
    makeTx({
      id: 'm6',
      type: 'TRANSFER',
      toAccountId: 'acc_cash',
      amount: 5_000_000,
      transactionDate: '2026-12-06',
    }),
    makeTx({
      id: 'm7',
      type: 'EXPENSE',
      amount: 999_000,
      approvalStatus: 'PENDING',
      transactionDate: '2026-12-07',
    }),
    makeTx({
      id: 'm8',
      type: 'EXPENSE',
      amount: 888_000,
      approvalStatus: 'REJECTED',
      transactionDate: '2026-12-08',
    }),
  ];

  const summary = computePeriodSummary(monthTxs);
  assert.equal(summary.income, 12_000_000);
  assert.equal(summary.grossExpense, 4_000_000);
  assert.equal(summary.refunds, 500_000);
  assert.equal(summary.netExpense, 3_500_000);
  assert.equal(summary.netCashFlow, 8_500_000);
  assert.equal(summary.transferVolume, 5_000_000);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.pendingAmount, 999_000);
  assert.equal(summary.rejectedCount, 1);

  const cats = computeCategoryBreakdown(monthTxs, 6);
  const opsCat = cats.find((c) => c.name === 'Operasional');
  assert.equal(opsCat?.value, 2_500_000); // 3_000_000 - 500_000 refund
});

test('4. Annual financial summary & budgets: calculates 12-month totals beyond 120 records', () => {
  const annualTxs: Transaction[] = [];
  for (let m = 1; m <= 12; m += 1) {
    const mm = String(m).padStart(2, '0');
    for (let k = 1; k <= 12; k += 1) {
      annualTxs.push(
        makeTx({
          id: `ann_${m}_${k}`,
          type: k <= 2 ? 'INCOME' : 'EXPENSE',
          categoryId: k <= 2 ? 'cat_inc' : 'cat_makan',
          categoryName: k <= 2 ? 'Gaji' : 'Makanan',
          amount: k <= 2 ? 1_000_000 : 100_000,
          transactionDate: `2026-${mm}-${String(k).padStart(2, '0')}`,
        })
      );
    }
  }
  assert.equal(annualTxs.length, 144); // > 120 records across 12 months

  const summary = computePeriodSummary(annualTxs);
  assert.equal(summary.income, 24_000_000);
  assert.equal(summary.netExpense, 12_000_000);
  assert.equal(summary.netCashFlow, 12_000_000);

  const budgets: Budget[] = [
    {
      id: 'b_month',
      workspaceId: 'ws_main',
      categoryId: 'cat_makan',
      categoryName: 'Makanan',
      period: 'MONTHLY',
      allocatedAmount: 1_500_000,
      status: 'ACTIVE',
      createdBy: 'u1',
      createdAt: undefined,
      updatedAt: undefined,
    },
    {
      id: 'b_annual',
      workspaceId: 'ws_main',
      categoryId: 'cat_makan',
      categoryName: 'Makanan',
      period: 'ANNUAL',
      allocatedAmount: 10_000_000,
      status: 'ACTIVE',
      createdBy: 'u1',
      createdAt: undefined,
      updatedAt: undefined,
    },
  ];

  const progress = computeBudgetProgress(budgets, annualTxs, '2026-12-08');
  assert.equal(progress[0].used, 1_000_000); // 10 expenses * 100_000 in Dec
  assert.equal(progress[0].over, false);
  assert.equal(progress[1].used, 12_000_000); // 120 expenses * 100_000 in 2026
  assert.equal(progress[1].over, true);
  assert.equal(progress[1].remaining, -2_000_000);
});

test('5. Account transfers: conserve total liquid balance across accounts and do not affect P&L', () => {
  const balances = new Map<string, number>([
    ['acc_bca', 5_000_000],
    ['acc_cash', 1_000_000],
  ]);

  const transferTx = makeTx({
    id: 'trf_1',
    type: 'TRANSFER',
    accountId: 'acc_bca',
    toAccountId: 'acc_cash',
    amount: 1_250_000,
  });

  const deltas = computeBalanceDeltas(transferTx);
  assert.equal(deltas.get('acc_bca'), -1_250_000);
  assert.equal(deltas.get('acc_cash'), +1_250_000);

  for (const [accId, delta] of deltas.entries()) {
    balances.set(accId, (balances.get(accId) ?? 0) + delta);
  }
  assert.equal(balances.get('acc_bca'), 3_750_000);
  assert.equal(balances.get('acc_cash'), 2_250_000);
  assert.equal((balances.get('acc_bca') ?? 0) + (balances.get('acc_cash') ?? 0), 6_000_000);

  const summary = computePeriodSummary([transferTx]);
  assert.equal(summary.income, 0);
  assert.equal(summary.netExpense, 0);
  assert.equal(summary.netCashFlow, 0);
  assert.equal(summary.transferVolume, 1_250_000);
});

test('6. Balance reconciliation: ADJUSTMENT records before/after snapshot and never distorts income/expense', () => {
  const incAdj = makeTx({
    id: 'adj_1',
    type: 'ADJUSTMENT',
    adjustmentDirection: 'INCREASE',
    beforeBalance: 2_000_000,
    afterBalance: 2_150_000,
    accountId: 'acc_bca',
    amount: 150_000,
  });
  const decAdj = makeTx({
    id: 'adj_2',
    type: 'ADJUSTMENT',
    adjustmentDirection: 'DECREASE',
    beforeBalance: 500_000,
    afterBalance: 475_000,
    accountId: 'acc_cash',
    amount: 25_000,
  });

  assert.equal(computeBalanceDeltas(incAdj).get('acc_bca'), +150_000);
  assert.equal(computeBalanceDeltas(decAdj).get('acc_cash'), -25_000);

  const summary = computePeriodSummary([incAdj, decAdj]);
  assert.equal(summary.income, 0);
  assert.equal(summary.netExpense, 0);
  assert.equal(summary.adjustmentIncrease, 150_000);
  assert.equal(summary.adjustmentDecrease, 25_000);
});

test('7. Transaction editing: reverses previous delta and applies new delta across accounts', () => {
  const balances = new Map<string, number>([
    ['acc_bca', 1_900_000], // started at 2_000_000 minus 100_000 expense
    ['acc_gopay', 500_000],
  ]);

  const oldTx = makeTx({
    id: 'tx_edit',
    type: 'EXPENSE',
    accountId: 'acc_bca',
    amount: 100_000,
  });
  const newTx = {
    type: 'REFUND' as const,
    accountId: 'acc_gopay',
    amount: 50_000,
  };

  const oldDeltas = computeBalanceDeltas(oldTx);
  const newDeltas = computeBalanceDeltas(newTx);
  const netDeltas = new Map<string, number>();

  for (const [accId, val] of oldDeltas.entries()) {
    netDeltas.set(accId, (netDeltas.get(accId) ?? 0) - val);
  }
  for (const [accId, val] of newDeltas.entries()) {
    netDeltas.set(accId, (netDeltas.get(accId) ?? 0) + val);
  }

  for (const [accId, net] of netDeltas.entries()) {
    balances.set(accId, (balances.get(accId) ?? 0) + net);
  }

  assert.equal(balances.get('acc_bca'), 2_000_000);
  assert.equal(balances.get('acc_gopay'), 550_000);
});

test('8. Transaction deletion: reverses balance delta on approved tx only', () => {
  const balances = new Map<string, number>([['acc_bca', 2_500_000]]);
  const approvedTx = makeTx({
    id: 'tx_del_ok',
    type: 'INCOME',
    accountId: 'acc_bca',
    amount: 500_000,
    approvalStatus: 'APPROVED',
  });

  for (const [accId, val] of computeBalanceDeltas(approvedTx).entries()) {
    balances.set(accId, (balances.get(accId) ?? 0) - val);
  }
  assert.equal(balances.get('acc_bca'), 2_000_000);
});

test('9. Date filtering & id-ID / Asia-Makassar (WITA) formatting without UTC midnight shift', () => {
  assert.equal(formatDateID('2026-12-08'), '08/12/2026');
  assert.equal(formatMonthYearID('2026-12'), 'Des 2026');
  assert.equal(shiftISODate('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftISODate('2024-03-01', -1), '2024-02-29'); // leap year check

  // 2026-12-08 17:30:00 UTC == 2026-12-09 01:30 WITA (UTC+8)
  const lateUtc = new Date('2026-12-08T17:30:00Z');
  assert.equal(getTodayISO(lateUtc, 'Asia/Makassar'), '2026-12-09');
  assert.match(formatTimestampID(lateUtc), /^09\/12\/2026.*01:30 WITA$/);

  const preset = computeDateRangesForPreset('MONTH', '2026-12-01', '2026-12-09', '2026-12-09');
  assert.deepEqual(preset.dateRange, { start: '2026-12-01', end: '2026-12-09' });
  assert.deepEqual(preset.prevRange, { start: '2026-11-01', end: '2026-11-30' });
  assert.equal(preset.periodDays, 9);

  const sampleTxs = [
    makeTx({ id: 'd1', categoryId: 'cat_a', transactionDate: '2026-11-30' }),
    makeTx({ id: 'd2', categoryId: undefined, transactionDate: '2026-12-05' }),
    makeTx({ id: 'd3', categoryId: 'cat_b', transactionDate: '2026-12-09' }),
  ];
  const filteredDate = filterTransactionsClientSide(sampleTxs, {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-09',
  });
  assert.deepEqual(
    filteredDate.map((t) => t.id),
    ['d2', 'd3']
  );

  const filteredUncat = filterTransactionsClientSide(sampleTxs, { categoryId: '__NONE__' });
  assert.deepEqual(
    filteredUncat.map((t) => t.id),
    ['d2']
  );
});

test('10. Workspace isolation & Firestore security rules invariants', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  // Master gate, verified check, workspace isolation, and ADJUSTMENT immutability
  assert.match(rules, /allow read, write: if false;/);
  assert.match(rules, /function isVerified\(\)/);
  assert.match(rules, /function isActiveMember\(workspaceId\)/);
  assert.match(rules, /'REFUND'/);
  assert.match(rules, /'beforeBalance'/);
  assert.match(rules, /'afterBalance'/);
  assert.match(rules, /existing\(\)\.type != 'ADJUSTMENT'/);
  assert.match(rules, /incoming\(\)\.workspaceId == workspaceId/);

  // Ensure client filtering never leaks cross-workspace data even when merged
  const wsA = makeTx({ id: 'wsA_1', workspaceId: 'ws_A', accountId: 'acc_A' });
  const wsB = makeTx({ id: 'wsB_1', workspaceId: 'ws_B', accountId: 'acc_B' });
  const accFilterResult = filterTransactionsClientSide([wsA, wsB], { accountId: 'acc_A' });
  assert.equal(accFilterResult.length, 1);
  assert.equal(accFilterResult[0].workspaceId, 'ws_A');
});

test('11. Firebase configuration & blueprint schema consistency', () => {
  const fbConfig = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
  ) as Record<string, string>;
  assert.equal(fbConfig.projectId, 'striking-run-54cnq');
  assert.equal(fbConfig.firestoreDatabaseId, 'ai-studio-bebfe3cf-851b-4079-9958-f36331a3e40d');
  assert.ok(fbConfig.apiKey.length > 10);

  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
  ) as { entities: { Transaction: { properties: Record<string, { enum?: string[] }> } } };
  const txProps = blueprint.entities.Transaction.properties;
  assert.ok(txProps.type.enum?.includes('REFUND'));
  assert.ok('beforeBalance' in txProps);
  assert.ok('afterBalance' in txProps);
});

test('12. IDR rounding precision & active-only liquid balance calculation', () => {
  assert.equal(roundIDR(125000.6), 125001);
  assert.equal(roundIDR(Number.NaN), 0);
  assert.equal(formatIDR(1500000), 'Rp 1.500.000');
  assert.equal(formatIDR(-1500000), '-Rp 1.500.000');
  assert.equal(formatIDR(0), 'Rp 0');

  const accounts: FinancialAccount[] = [
    makeAccount('acc_1', 3_000_000, 'ACTIVE'),
    makeAccount('acc_2', 1_250_000, 'ACTIVE'),
    makeAccount('acc_archived', 9_999_999, 'ARCHIVED'),
  ];
  assert.equal(computeTotalLiquidBalance(accounts), 4_250_000);
});

test('13. Bulk clear summary: counts statuses, deduplicates, and computes exact account reversals for APPROVED only', () => {
  const txs: Transaction[] = [
    makeTx({
      id: 'b1',
      type: 'INCOME',
      accountId: 'acc_bca',
      amount: 1_000_000,
      approvalStatus: 'APPROVED',
    }),
    makeTx({
      id: 'b2',
      type: 'EXPENSE',
      accountId: 'acc_bca',
      amount: 250_000,
      approvalStatus: 'APPROVED',
    }),
    makeTx({
      id: 'b3',
      type: 'TRANSFER',
      accountId: 'acc_bca',
      toAccountId: 'acc_cash',
      amount: 300_000,
      approvalStatus: 'APPROVED',
    }),
    makeTx({
      id: 'b4',
      type: 'REFUND',
      accountId: 'acc_cash',
      amount: 50_000,
      approvalStatus: 'APPROVED',
    }),
    makeTx({
      id: 'b5',
      type: 'ADJUSTMENT',
      adjustmentDirection: 'DECREASE',
      accountId: 'acc_cash',
      amount: 20_000,
      approvalStatus: 'APPROVED',
    }),
    makeTx({
      id: 'b6',
      type: 'EXPENSE',
      accountId: 'acc_bca',
      amount: 999_000,
      approvalStatus: 'PENDING',
    }),
    makeTx({
      id: 'b7',
      type: 'EXPENSE',
      accountId: 'acc_cash',
      amount: 500_000,
      approvalStatus: 'REJECTED',
    }),
    // Duplicate ID should not be double counted
    makeTx({
      id: 'b1',
      type: 'INCOME',
      accountId: 'acc_bca',
      amount: 1_000_000,
      approvalStatus: 'APPROVED',
    }),
  ];

  const summary = summarizeTransactionsForBulkClear(txs);
  assert.equal(summary.totalCount, 7);
  assert.equal(summary.approvedCount, 5);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.rejectedCount, 1);

  // acc_bca applied delta: +1_000_000 - 250_000 - 300_000 = +450_000 => reversal = -450_000
  // acc_cash applied delta: +300_000 + 50_000 - 20_000 = +330_000 => reversal = -330_000
  assert.equal(summary.netReversalByAccount.get('acc_bca'), -450_000);
  assert.equal(summary.netReversalByAccount.get('acc_cash'), -330_000);
});
