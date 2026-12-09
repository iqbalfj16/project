import assert from 'node:assert/strict';
import test from 'node:test';
import type { Category, FinancialAccount, Transaction } from '../src/types/finance';
import {
  appendKeypadToken,
  evaluateKeypadExpression,
  formatKeypadExpressionDisplay,
  hasArithmeticOperator,
  parseTransactionTextLocal,
  sortCategoriesForPicker,
} from '../src/utils/transactionEntry';

const SAMPLE_ACCOUNTS: FinancialAccount[] = [
  {
    id: 'acc_cash',
    workspaceId: 'ws_1',
    name: 'Cash',
    accountType: 'CASH',
    initialBalance: 500_000,
    currentBalance: 500_000,
    currency: 'IDR',
    ownerId: 'u_1',
    status: 'ACTIVE',
  },
  {
    id: 'acc_bca',
    workspaceId: 'ws_1',
    name: 'BCA Utama',
    accountType: 'BANK',
    institution: 'BCA',
    initialBalance: 5_000_000,
    currentBalance: 5_000_000,
    currency: 'IDR',
    ownerId: 'u_1',
    status: 'ACTIVE',
  },
  {
    id: 'acc_gopay',
    workspaceId: 'ws_1',
    name: 'GoPay',
    accountType: 'EWALLET',
    institution: 'GoPay',
    initialBalance: 300_000,
    currentBalance: 300_000,
    currency: 'IDR',
    ownerId: 'u_1',
    status: 'ACTIVE',
  },
];

const SAMPLE_CATEGORIES: Category[] = [
  {
    id: 'cat_makan',
    workspaceId: 'ws_1',
    name: 'Makan',
    type: 'EXPENSE',
    color: '#F59E0B',
    isActive: true,
    createdBy: 'u_1',
  },
  {
    id: 'cat_transport',
    workspaceId: 'ws_1',
    name: 'Transportasi',
    type: 'EXPENSE',
    color: '#3B82F6',
    isActive: true,
    createdBy: 'u_1',
  },
  {
    id: 'cat_gaji',
    workspaceId: 'ws_1',
    name: 'Gaji',
    type: 'INCOME',
    color: '#10B981',
    isActive: true,
    createdBy: 'u_1',
  },
];

test('1. Calculator keypad handles digits, 000, backspace, and operator chaining safely', () => {
  let expr = '';
  expr = appendKeypadToken(expr, '2');
  expr = appendKeypadToken(expr, '5');
  expr = appendKeypadToken(expr, '000');
  assert.equal(expr, '25000');

  expr = appendKeypadToken(expr, '+');
  expr = appendKeypadToken(expr, '-'); // replaces dangling + with -
  assert.equal(expr, '25000-');

  expr = appendKeypadToken(expr, '5');
  expr = appendKeypadToken(expr, '000');
  assert.equal(expr, '25000-5000');
  assert.equal(evaluateKeypadExpression(expr), 20_000);

  expr = appendKeypadToken(expr, 'BACKSPACE');
  assert.equal(expr, '25000-500');
  assert.equal(evaluateKeypadExpression(expr), 24_500);
});

test('2. Calculator expression respects multiplication/division precedence and display formatting', () => {
  assert.equal(evaluateKeypadExpression('10000+2×15000'), 40_000);
  assert.equal(evaluateKeypadExpression('100000÷4'), 25_000);
  assert.equal(evaluateKeypadExpression('50000+'), 50_000);
  assert.equal(hasArithmeticOperator('50000+25000'), true);
  assert.equal(hasArithmeticOperator('50000'), false);
  assert.equal(formatKeypadExpressionDisplay('50000+25000'), '50.000 + 25.000');
});

test('3. Local Indonesian NL parser handles multi-item expense, transfer, income, and dates', () => {
  const multiExpense = parseTransactionTextLocal(
    'Kopi susu 28rb dan parkir 5rb pakai QRIS dari BCA kemarin',
    SAMPLE_ACCOUNTS,
    SAMPLE_CATEGORIES,
    '2026-12-09'
  );
  assert.equal(multiExpense.type, 'EXPENSE');
  assert.equal(multiExpense.amount, 33_000);
  assert.equal(multiExpense.accountId, 'acc_bca');
  assert.equal(multiExpense.categoryId, 'cat_makan');
  assert.equal(multiExpense.paymentMethod, 'QRIS');
  assert.equal(multiExpense.transactionDate, '2026-12-08');

  const transfer = parseTransactionTextLocal(
    'Transfer 500rb dari BCA ke GoPay',
    SAMPLE_ACCOUNTS,
    SAMPLE_CATEGORIES,
    '2026-12-09'
  );
  assert.equal(transfer.type, 'TRANSFER');
  assert.equal(transfer.amount, 500_000);
  assert.equal(transfer.accountId, 'acc_bca');
  assert.equal(transfer.toAccountId, 'acc_gopay');

  const income = parseTransactionTextLocal(
    'Gaji 8,5 juta masuk BCA',
    SAMPLE_ACCOUNTS,
    SAMPLE_CATEGORIES,
    '2026-12-09'
  );
  assert.equal(income.type, 'INCOME');
  assert.equal(income.amount, 8_500_000);
  assert.equal(income.accountId, 'acc_bca');
  assert.equal(income.categoryId, 'cat_gaji');
});

test('4. sortCategoriesForPicker sorts by usage frequency or A-Z accurately', () => {
  const txs: Transaction[] = [
    {
      id: 't1',
      workspaceId: 'ws_1',
      type: 'EXPENSE',
      accountId: 'acc_cash',
      categoryId: 'cat_transport',
      description: 'Gojek',
      amount: 20_000,
      transactionDate: '2026-12-08',
      approvalStatus: 'APPROVED',
      createdBy: 'u_1',
      createdByName: 'User',
    },
    {
      id: 't2',
      workspaceId: 'ws_1',
      type: 'EXPENSE',
      accountId: 'acc_cash',
      categoryId: 'cat_transport',
      description: 'Parkir',
      amount: 5_000,
      transactionDate: '2026-12-09',
      approvalStatus: 'APPROVED',
      createdBy: 'u_1',
      createdByName: 'User',
    },
  ];

  const frequent = sortCategoriesForPicker(SAMPLE_CATEGORIES, txs, 'FREQUENT');
  assert.equal(frequent[0].id, 'cat_transport');

  const alpha = sortCategoriesForPicker(SAMPLE_CATEGORIES, txs, 'ALPHA');
  assert.deepEqual(
    alpha.map((c) => c.name),
    ['Gaji', 'Makan', 'Transportasi']
  );
});
