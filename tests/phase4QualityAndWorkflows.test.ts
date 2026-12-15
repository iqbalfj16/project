import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import {
  VirtualizedTransactionList,
  VIRTUALIZATION_THRESHOLD,
  computeVirtualWindow,
} from '../src/components/transactions/VirtualizedTransactionList';
import { QuickTxCalculatorPanel } from '../src/components/transactions/QuickTxCalculatorPanel';
import { mapFirebaseAuthError } from '../src/contexts/AuthContext';
import {
  buildStructuredErrorEvent,
  parseSentryDsn,
  redactSensitiveText,
  sanitizeErrorPayload,
} from '../src/services/errorReporting';
import type {
  Budget,
  DailyAllowanceSettings,
  FinancialAccount,
  Transaction,
} from '../src/types/finance';
import { buildMonthlyBudgetCards, calculateDailyAllowance } from '../src/utils/budgetTools';
import {
  decryptBackupPayload,
  encryptBackupPayload,
  type BackupDataPayload,
} from '../src/utils/encryptedBackup';
import {
  computeBalanceDeltas,
  computeBudgetProgress,
  computeCategoryBreakdown,
  computeDateRangesForPreset,
  computePeriodSummary,
} from '../src/utils/financialCalculations';
import { getTransactionTypeLabel } from '../src/utils/formatters';
import {
  appendKeypadToken,
  evaluateKeypadExpression,
  parseTransactionTextLocal,
} from '../src/utils/transactionEntry';

function setupDom(): JSDOM {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'https://financehub.local/',
  });
  const win = dom.window;
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    window: win,
    document: win.document,
    HTMLElement: win.HTMLElement,
    HTMLInputElement: win.HTMLInputElement,
    HTMLButtonElement: win.HTMLButtonElement,
    Element: win.Element,
    Node: win.Node,
    Event: win.Event,
    MouseEvent: win.MouseEvent,
  });
  return dom;
}

const MOCK_TS = {
  seconds: 1_796_896_800,
  nanoseconds: 0,
  toDate: () => new Date('2026-12-10T10:00:00Z'),
  toMillis: () => 1_796_896_800_000,
} as unknown as Transaction['createdAt'];

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: overrides.id ?? 'tx-1',
    workspaceId: overrides.workspaceId ?? 'ws-1',
    type: overrides.type ?? 'EXPENSE',
    accountId: overrides.accountId ?? 'acc-bca',
    toAccountId: overrides.toAccountId,
    categoryId: overrides.categoryId ?? 'cat-makan',
    categoryName: overrides.categoryName ?? 'Makan',
    description: overrides.description ?? 'Makan siang',
    amount: overrides.amount ?? 50_000,
    transactionDate: overrides.transactionDate ?? '2026-12-10',
    createdBy: 'uid-owner',
    createdByName: 'Pemilik',
    approvalStatus: overrides.approvalStatus ?? 'APPROVED',
    createdAt: MOCK_TS,
    updatedAt: MOCK_TS,
  };
}

// ============================================================================
// 1. Error Reporting, Redaction, Sentry DSN & ErrorBoundary Retry (4.6)
// ============================================================================

test('Phase 4.6: errorReporting scrubs Rupiah, emails, JWTs, and sensitive metadata keys', () => {
  const raw =
    'Gagal menyimpan Rp 2.500.000 untuk user@example.com dengan Bearer secretToken12345 dan rekening 1234567890';
  const redacted = redactSensitiveText(raw);

  assert.ok(!redacted.includes('2.500.000'));
  assert.ok(!redacted.includes('user@example.com'));
  assert.ok(!redacted.includes('secretToken12345'));
  assert.ok(!redacted.includes('1234567890'));
  assert.ok(redacted.includes('[EMAIL_REDACTED]'));
  assert.ok(redacted.includes('Bearer [REDACTED]'));

  const sanitizedMeta = sanitizeErrorPayload({
    amount: 1_500_000,
    balance: 9_000_000,
    email: 'nasabah@bank.id',
    accountNumber: '8812345678',
    pageName: 'transactions',
    status: 500,
  });
  assert.equal(sanitizedMeta?.amount, '[REDACTED]');
  assert.equal(sanitizedMeta?.balance, '[REDACTED]');
  assert.equal(sanitizedMeta?.email, '[REDACTED]');
  assert.equal(sanitizedMeta?.accountNumber, '[REDACTED]');
  assert.equal(sanitizedMeta?.pageName, 'transactions');
  assert.equal(sanitizedMeta?.status, 500);

  const event = buildStructuredErrorEvent(
    'TransactionsView',
    new Error('Gagal Rp 750.000'),
    'error',
    {
      nominal: 750_000,
      action: 'create',
    }
  );
  assert.equal(event.level, 'error');
  assert.ok(!event.message.includes('750.000'));
  assert.equal(event.meta?.nominal, '[REDACTED]');
  assert.equal(event.meta?.action, 'create');
});

test('Phase 4.6: parseSentryDsn validates HTTPS DSN and rejects insecure/invalid DSNs', () => {
  const valid = parseSentryDsn('https://abc123key@o4500.ingest.sentry.io/987654');
  assert.ok(valid);
  assert.equal(valid.envelopeUrl, 'https://o4500.ingest.sentry.io/api/987654/envelope/');
  assert.equal(valid.publicKey, 'abc123key');
  assert.equal(valid.projectId, '987654');

  assert.equal(parseSentryDsn('http://abc123@sentry.io/1234'), null);
  assert.equal(parseSentryDsn('not-a-url'), null);
  assert.equal(parseSentryDsn(''), null);
});

test('Phase 4.6: ErrorBoundary renders sanitized page fallback and recovers on Coba Lagi without reload', async () => {
  const dom = setupDom();
  const container = dom.window.document.getElementById('root')!;
  let shouldThrow = true;
  let retryCount = 0;

  function FlakyChild() {
    if (shouldThrow) {
      throw new Error('Crash saat memproses Rp 4.500.000 oleh alice@finance.id');
    }
    return createElement('div', { 'data-testid': 'recovered' }, 'Tampilan Sehat');
  }

  const origConsoleError = console.error;
  console.error = () => {};
  try {
    const root = createRoot(container);
    await act(async () => {
      root.render(
        createElement(ErrorBoundary, {
          variant: 'page',
          pageName: 'dashboard',
          onRetry: () => {
            retryCount += 1;
          },
          onNavigateHome: () => {},
          children: createElement(FlakyChild),
        })
      );
    });

    const alertEl = container.querySelector('[role="alert"]');
    assert.ok(alertEl, 'Page-level ErrorBoundary must render role=alert fallback');
    assert.ok(alertEl.textContent?.includes('Gagal Memuat Halaman Ini'));
    assert.ok(
      !alertEl.textContent?.includes('4.500.000'),
      'Sensitive monetary value must be redacted'
    );
    assert.ok(
      !alertEl.textContent?.includes('alice@finance.id'),
      'Sensitive email must be redacted'
    );

    shouldThrow = false;
    const retryBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Coba Lagi')
    );
    assert.ok(retryBtn, 'Coba Lagi button must be rendered');

    await act(async () => {
      retryBtn.click();
    });

    assert.equal(retryCount, 1);
    assert.ok(container.querySelector('[data-testid="recovered"]'));
    await act(async () => {
      root.unmount();
    });
  } finally {
    console.error = origConsoleError;
  }
});

// ============================================================================
// 2. Virtualization & Component Rendering Tests (4.3 & 4.5)
// ============================================================================

test('Phase 4.3: computeVirtualWindow disables slicing below threshold and windows large lists', () => {
  const small = computeVirtualWindow({
    totalCount: VIRTUALIZATION_THRESHOLD - 1,
    estimatedRowHeight: 64,
    scrollY: 0,
    viewportHeight: 800,
    listTopOffset: 0,
  });
  assert.equal(small.startIndex, 0);
  assert.equal(small.endIndex, VIRTUALIZATION_THRESHOLD - 1);
  assert.equal(small.topPadding, 0);
  assert.equal(small.bottomPadding, 0);

  const large = computeVirtualWindow({
    totalCount: 500,
    estimatedRowHeight: 64,
    scrollY: 3200,
    viewportHeight: 800,
    listTopOffset: 0,
  });
  assert.ok(large.startIndex > 35);
  assert.ok(large.endIndex < 90);
  assert.ok(large.topPadding > 0);
  assert.ok(large.bottomPadding > 0);
});

test('Phase 4.3: VirtualizedTransactionList virtualizes long lists in jsdom DOM', async () => {
  const dom = setupDom();
  const container = dom.window.document.getElementById('root')!;
  const items: Transaction[] = Array.from({ length: 120 }, (_, i) =>
    makeTx({
      id: `tx-${i}`,
      description: `Transaksi ke-${i}`,
      amount: 10_000 + i * 1_000,
    })
  );
  const accMap = new Map([['acc-bca', 'BCA Utama']]);

  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(VirtualizedTransactionList, {
        items,
        accountNameMap: accMap,
        formatTxCategoryLabel: (tx: Transaction) => tx.categoryName ?? '-',
        getAmountDisplayMeta: () => ({ isPos: false, isTrf: false }),
        canEditTx: () => true,
        canDeleteTx: () => true,
        onSelectTx: () => {},
        onEditTx: () => {},
        onDeleteTx: () => {},
      })
    );
  });

  const wrapper = container.querySelector('[data-virtualized]');
  assert.equal(wrapper?.getAttribute('data-virtualized'), 'true');
  const renderedRows = container.querySelectorAll('tbody tr');
  assert.ok(renderedRows.length < 40, `Expected windowed rows (<40), got ${renderedRows.length}`);

  await act(async () => {
    root.unmount();
  });
});

test('Phase 4.5: QuickTxCalculatorPanel renders keypad buttons and triggers tap/evaluate callbacks', async () => {
  const dom = setupDom();
  const container = dom.window.document.getElementById('root')!;
  const tapped: string[] = [];
  let evaluatedClicks = 0;

  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(QuickTxCalculatorPanel, {
        amountExpr: '50000+25000',
        evaluatedAmount: 75_000,
        hasMathOp: true,
        showPickCategoryShortcut: true,
        onKeypadTap: (tok) => tapped.push(tok),
        onEvaluateExpression: () => {
          evaluatedClicks += 1;
        },
        onOpenCategoryPicker: () => {},
      })
    );
  });

  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
  const oneBtn = buttons.find((b) => b.textContent?.trim() === '1');
  const eqBtn = buttons.find((b) => b.textContent?.includes('75.000'));
  assert.ok(oneBtn && eqBtn);

  await act(async () => {
    oneBtn.click();
    eqBtn.click();
  });

  assert.deepEqual(tapped, ['1']);
  assert.equal(evaluatedClicks, 1);

  await act(async () => {
    root.unmount();
  });
});

// ============================================================================
// 3. Critical End-to-End Domain Workflows (4.5)
// ============================================================================

test('Phase 4.5 Workflow: Registration & Login error mapping handles all core auth codes safely', () => {
  assert.ok(
    mapFirebaseAuthError({ code: 'auth/email-already-in-use' }).includes('sudah terdaftar')
  );
  assert.ok(mapFirebaseAuthError({ code: 'auth/weak-password' }).includes('minimal 6 karakter'));
  assert.ok(mapFirebaseAuthError({ code: 'auth/invalid-credential' }).includes('tidak sesuai'));
  assert.ok(
    mapFirebaseAuthError({ code: 'auth/too-many-requests' }).includes('Terlalu banyak percobaan')
  );
});

test('Phase 4.5 Workflow: Transaction creation, editing, and transfer conserve account balances', () => {
  // 1. Creation via calculator + local NLP
  let expr = '';
  for (const t of ['5', '0', '0', '0', '0', '+', '2', '5', '0', '0', '0'] as const) {
    expr = appendKeypadToken(expr, t);
  }
  assert.equal(evaluateKeypadExpression(expr), 75_000);

  const parsed = parseTransactionTextLocal(
    'Beli makan siang 75rb dari BCA',
    [
      {
        id: 'acc-bca',
        workspaceId: 'ws-1',
        ownerId: 'uid-owner',
        name: 'BCA',
        accountType: 'BANK',
        initialBalance: 2_000_000,
        currentBalance: 2_000_000,
        currency: 'IDR',
        status: 'ACTIVE',
      },
    ],
    [
      {
        id: 'cat-makan',
        workspaceId: 'ws-1',
        name: 'Makan',
        type: 'EXPENSE',
        isActive: true,
        createdBy: 'uid-owner',
      },
    ],
    '2026-12-10'
  );
  assert.equal(parsed.amount, 75_000);
  assert.equal(parsed.accountId, 'acc-bca');

  // 2. Edit simulation: reverse old EXPENSE (75k on BCA) and apply new EXPENSE (120k on Cash)
  const oldDeltas = computeBalanceDeltas({
    type: 'EXPENSE',
    accountId: 'acc-bca',
    amount: 75_000,
  });
  const newDeltas = computeBalanceDeltas({
    type: 'EXPENSE',
    accountId: 'acc-cash',
    amount: 120_000,
  });
  const net = new Map<string, number>();
  for (const [k, v] of oldDeltas.entries()) net.set(k, (net.get(k) ?? 0) - v);
  for (const [k, v] of newDeltas.entries()) net.set(k, (net.get(k) ?? 0) + v);
  assert.equal(net.get('acc-bca'), 75_000);
  assert.equal(net.get('acc-cash'), -120_000);

  // 3. Transfer balance conservation (zero-sum across workspace)
  const transferDeltas = computeBalanceDeltas({
    type: 'TRANSFER',
    accountId: 'acc-bca',
    toAccountId: 'acc-cash',
    amount: 500_000,
  });
  const sum = Array.from(transferDeltas.values()).reduce((a, b) => a + b, 0);
  assert.equal(transferDeltas.get('acc-bca'), -500_000);
  assert.equal(transferDeltas.get('acc-cash'), 500_000);
  assert.equal(sum, 0);
});

test('Phase 4.5 Workflow: Approval status isolates PENDING/REJECTED transactions from approved cash flow', () => {
  const txs: Transaction[] = [
    makeTx({ id: '1', type: 'INCOME', amount: 5_000_000, approvalStatus: 'APPROVED' }),
    makeTx({ id: '2', type: 'EXPENSE', amount: 1_200_000, approvalStatus: 'APPROVED' }),
    makeTx({ id: '3', type: 'EXPENSE', amount: 2_500_000, approvalStatus: 'PENDING' }),
    makeTx({ id: '4', type: 'EXPENSE', amount: 900_000, approvalStatus: 'REJECTED' }),
  ];

  const summary = computePeriodSummary(txs);
  assert.equal(summary.income, 5_000_000);
  assert.equal(summary.netExpense, 1_200_000);
  assert.equal(summary.netCashFlow, 3_800_000);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.pendingAmount, 2_500_000);
  assert.equal(summary.rejectedCount, 1);
});

test('Phase 4.5 Workflow: Daily Allowance setup & Budget management compute accurate remaining limits', () => {
  const settings: DailyAllowanceSettings = {
    uid: 'u-1',
    monthlyIncome: 10_000_000,
    fixedExpenses: 3_000_000,
    savingsTarget: 2_000_000,
    dailyLimitOverride: 0,
    carryOverEnabled: false,
    warnThresholdPct: 80,
    isEnabled: true,
    excludedCategoryIds: ['cat-sewa'],
  };

  const txs: Transaction[] = [
    makeTx({
      id: 'd1',
      categoryId: 'cat-makan',
      categoryName: 'Makan',
      amount: 100_000,
      transactionDate: '2026-12-10',
    }),
    makeTx({
      id: 'd2',
      categoryId: 'cat-sewa',
      categoryName: 'Sewa/Kos',
      amount: 1_500_000,
      transactionDate: '2026-12-10',
    }),
  ];

  const da = calculateDailyAllowance(settings, txs, '2026-12-10');
  assert.equal(da.monthlyDiscretionaryPool, 5_000_000);
  assert.equal(da.spentToday, 100_000);
  assert.ok(da.effectiveDailyLimit > 150_000);

  const budgets: Budget[] = [
    {
      id: 'b-1',
      workspaceId: 'ws-1',
      createdBy: 'uid-owner',
      categoryId: 'cat-makan',
      categoryName: 'Makan',
      period: 'MONTHLY',
      allocatedAmount: 1_500_000,
      status: 'ACTIVE',
    },
  ];
  const progress = computeBudgetProgress(budgets, txs, '2026-12-10');
  assert.equal(progress[0].used, 100_000);
  assert.equal(progress[0].remaining, 1_400_000);
  assert.equal(progress[0].over, false);

  const cards = buildMonthlyBudgetCards({
    budgets,
    transactions: txs,
    selectedMonthKey: '2026-12',
    todayISO: '2026-12-10',
  });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].used, 100_000);
  assert.equal(cards[0].remaining, 1_400_000);
});

test('Phase 4.5 Workflow: Encrypted Backup round-trip & Report Export CSV/summary accuracy', async () => {
  const payload: BackupDataPayload = {
    schemaVersion: 1,
    exportedAt: '2026-12-10T10:00:00.000Z',
    sourceWorkspace: {
      name: 'Keuangan Keluarga',
      type: 'FAMILY',
      approvalThreshold: 1_000_000,
    },
    accounts: [
      {
        sourceId: 'acc-1',
        name: 'BCA',
        accountType: 'BANK',
        initialBalance: 1_000_000,
        currentBalance: 1_500_000,
        status: 'ACTIVE',
      },
    ],
    categories: [],
    budgets: [],
    goals: [],
    recurringTransactions: [],
    transactions: [],
  };

  const envelope = await encryptBackupPayload(payload, 'SandiKuat#2026');
  const envelopeJson = JSON.stringify(envelope);
  const restored = await decryptBackupPayload(envelopeJson, 'SandiKuat#2026');
  assert.equal(restored.sourceWorkspace.name, 'Keuangan Keluarga');
  assert.equal(restored.accounts[0].currentBalance, 1_500_000);

  await assert.rejects(() => decryptBackupPayload(envelopeJson, 'SalahSandi!'));

  // Report aggregation & CSV escaping check
  const range = computeDateRangesForPreset('CUSTOM', '2026-12-01', '2026-12-15', '2026-12-20');
  assert.deepEqual(range.dateRange, { start: '2026-12-01', end: '2026-12-15' });

  const reportTxs: Transaction[] = [
    makeTx({
      id: 'r1',
      description: 'Beli "Kopi", Roti',
      categoryName: 'Makan',
      amount: 45_000,
      transactionDate: '2026-12-05',
    }),
  ];
  const breakdown = computeCategoryBreakdown(reportTxs, 5);
  assert.equal(breakdown[0].name, 'Makan');
  assert.equal(breakdown[0].value, 45_000);

  const acc: FinancialAccount = {
    id: 'acc-bca',
    workspaceId: 'ws-1',
    ownerId: 'uid-owner',
    name: 'BCA "Utama"',
    accountType: 'BANK',
    initialBalance: 1_000_000,
    currentBalance: 955_000,
    currency: 'IDR',
    status: 'ACTIVE',
  };
  const csvRow = [
    reportTxs[0].transactionDate,
    getTransactionTypeLabel(reportTxs[0].type),
    `"${reportTxs[0].description.replaceAll('"', '""')}"`,
    `"${acc.name.replaceAll('"', '""')}"`,
    reportTxs[0].amount,
  ].join(',');
  assert.equal(csvRow, '2026-12-05,Pengeluaran,"Beli ""Kopi"", Roti","BCA ""Utama""",45000');
});

test('Phase 4.1 & 4.4: Vite chunking, PWA globIgnores, and README quality docs are configured', () => {
  const viteConfig = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
  assert.ok(viteConfig.includes('manualChunks'), 'vite.config.ts should configure manualChunks');
  assert.ok(
    viteConfig.includes('assets/aistudio'),
    'vite.config.ts should ignore chat screenshots in precache'
  );

  const readme = fs.readFileSync(path.resolve(process.cwd(), 'README.md'), 'utf8');
  for (const required of [
    'npm run test',
    'npm run lint',
    'npm run typecheck',
    'npm run build:mobile',
  ]) {
    assert.ok(readme.includes(required), `README.md missing ${required}`);
  }
});
