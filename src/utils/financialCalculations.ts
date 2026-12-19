import type {
  ApprovalStatus,
  Budget,
  DateFilterPreset,
  FinancialAccount,
  Transaction,
  TransactionType,
} from '../types/finance';
import { getTodayISO, parseISODateParts, roundIDR, shiftISODate } from './formatters';

export interface PeriodSummaryMetrics {
  income: number;
  grossExpense: number;
  refunds: number;
  netExpense: number;
  netCashFlow: number;
  transferVolume: number;
  adjustmentIncrease: number;
  adjustmentDecrease: number;
  approvedCount: number;
  pendingCount: number;
  pendingAmount: number;
  rejectedCount: number;
}

export interface CategoryBreakdownItem {
  name: string;
  value: number;
  sharePct: number;
}

export interface BudgetProgressItem extends Budget {
  used: number;
  remaining: number;
  pct: number;
  rawPct: number;
  over: boolean;
}

export interface TransactionFilterCriteria {
  searchTerm?: string;
  accountId?: string;
  categoryId?: string;
  type?: TransactionType | 'ALL';
  approvalStatus?: ApprovalStatus | 'ALL';
  dateFrom?: string;
  dateTo?: string;
}

export function getTimestampMillis(
  ts?: Date | { toMillis?: () => number; toDate?: () => Date; seconds?: number } | null
): number {
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

/**
 * Deduplicates transactions by ID (earlier arrays take precedence, so real-time data overrides stale cache)
 * and sorts deterministically by transactionDate desc, createdAt desc, id desc.
 */
export function mergeAndDeduplicateTransactions(...sources: Transaction[][]): Transaction[] {
  const byId = new Map<string, Transaction>();
  for (const list of sources) {
    for (const tx of list) {
      if (!tx || !tx.id) continue;
      if (!byId.has(tx.id)) {
        byId.set(tx.id, tx);
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const dateCmp = (b.transactionDate || '').localeCompare(a.transactionDate || '');
    if (dateCmp !== 0) return dateCmp;
    const tsCmp = getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt);
    if (tsCmp !== 0) return tsCmp;
    return b.id.localeCompare(a.id);
  });
}

/**
 * Computes exact per-account balance deltas for any transaction type.
 */
export function computeBalanceDeltas(tx: {
  type: TransactionType;
  adjustmentDirection?: 'INCREASE' | 'DECREASE';
  accountId: string;
  toAccountId?: string;
  amount: number;
}): Map<string, number> {
  const deltas = new Map<string, number>();
  const amt = roundIDR(tx.amount);
  if (amt <= 0 || !tx.accountId) return deltas;

  const add = (accId: string, val: number) => {
    deltas.set(accId, (deltas.get(accId) ?? 0) + val);
  };

  if (tx.type === 'INCOME' || tx.type === 'RECEIVABLE_PAYMENT' || tx.type === 'REFUND') {
    add(tx.accountId, amt);
  } else if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
    add(tx.accountId, -amt);
  } else if (tx.type === 'TRANSFER') {
    add(tx.accountId, -amt);
    if (tx.toAccountId && tx.toAccountId !== tx.accountId) {
      add(tx.toAccountId, amt);
    }
  } else if (tx.type === 'ADJUSTMENT') {
    add(tx.accountId, tx.adjustmentDirection === 'DECREASE' ? -amt : amt);
  }

  return deltas;
}

export function computeTotalLiquidBalance(accounts: FinancialAccount[]): number {
  let total = 0;
  for (const acc of accounts) {
    if (acc.status === 'ACTIVE') {
      total += roundIDR(acc.currentBalance);
    }
  }
  return total;
}

export interface BulkTransactionClearSummary {
  totalCount: number;
  approvedCount: number;
  pendingCount: number;
  rejectedCount: number;
  netReversalByAccount: Map<string, number>;
}

/**
 * Summarizes all workspace transactions for bulk deletion and computes exact net balance
 * reversals per account across APPROVED transactions only (deduplicated by ID).
 */
export function summarizeTransactionsForBulkClear(
  transactions: Transaction[]
): BulkTransactionClearSummary {
  const unique = mergeAndDeduplicateTransactions(transactions);
  let approvedCount = 0;
  let pendingCount = 0;
  let rejectedCount = 0;
  const netReversalByAccount = new Map<string, number>();

  for (const tx of unique) {
    if (tx.approvalStatus === 'APPROVED') {
      approvedCount += 1;
      const deltas = computeBalanceDeltas(tx);
      for (const [accId, delta] of deltas.entries()) {
        if (delta !== 0) {
          const next = (netReversalByAccount.get(accId) ?? 0) - delta;
          if (next === 0) {
            netReversalByAccount.delete(accId);
          } else {
            netReversalByAccount.set(accId, next);
          }
        }
      }
    } else if (tx.approvalStatus === 'PENDING') {
      pendingCount += 1;
    } else if (tx.approvalStatus === 'REJECTED') {
      rejectedCount += 1;
    }
  }

  return {
    totalCount: unique.length,
    approvedCount,
    pendingCount,
    rejectedCount,
    netReversalByAccount,
  };
}

export interface BulkClearChunk {
  transactions: Transaction[];
  reversals: Array<[string, number]>;
}

/**
 * Packs deduplicated transactions into Firestore-safe chunks where every chunk carries
 * its OWN exact balance reversals for the APPROVED transactions in that chunk.
 * Committing deletes + reversals per chunk prevents balance drift if interrupted mid-way.
 */
export function buildBulkClearChunks(
  transactions: Transaction[],
  existingAccountIds: ReadonlySet<string>,
  maxOpsPerBatch = 450
): BulkClearChunk[] {
  const unique = mergeAndDeduplicateTransactions(transactions);
  if (unique.length === 0) return [];

  const safeMax = Math.max(10, Math.min(490, maxOpsPerBatch));
  const chunks: BulkClearChunk[] = [];

  let currentTxs: Transaction[] = [];
  let currentReversals = new Map<string, number>();

  const flush = () => {
    if (currentTxs.length === 0) return;
    const reversals: Array<[string, number]> = [];
    for (const [accId, val] of currentReversals.entries()) {
      if (val !== 0) {
        reversals.push([accId, val]);
      }
    }
    chunks.push({ transactions: currentTxs, reversals });
    currentTxs = [];
    currentReversals = new Map<string, number>();
  };

  for (const tx of unique) {
    const nextDeltas: Array<[string, number]> = [];
    if (tx.approvalStatus === 'APPROVED') {
      const deltas = computeBalanceDeltas(tx);
      for (const [accId, delta] of deltas.entries()) {
        if (delta !== 0 && existingAccountIds.has(accId)) {
          nextDeltas.push([accId, -delta]);
        }
      }
    }

    const projectedAccounts = new Set<string>(currentReversals.keys());
    for (const [accId] of nextDeltas) {
      projectedAccounts.add(accId);
    }

    // Reserve 1 op slot for the final audit log write
    const projectedOps = currentTxs.length + 1 + projectedAccounts.size + 1;
    if (currentTxs.length > 0 && projectedOps > safeMax) {
      flush();
    }

    currentTxs.push(tx);
    for (const [accId, rev] of nextDeltas) {
      const next = (currentReversals.get(accId) ?? 0) + rev;
      if (next === 0) {
        currentReversals.delete(accId);
      } else {
        currentReversals.set(accId, next);
      }
    }
  }

  flush();
  return chunks;
}

/**
 * Computes validated financial summary metrics without double-counting transfers or adjustments.
 * Pending transactions are excluded from approved totals unless `includePending: true` is explicitly passed.
 */
export function computePeriodSummary(
  transactions: Transaction[],
  options?: { includePending?: boolean }
): PeriodSummaryMetrics {
  const includePending = Boolean(options?.includePending);
  const unique = mergeAndDeduplicateTransactions(transactions);

  let income = 0;
  let grossExpense = 0;
  let refunds = 0;
  let transferVolume = 0;
  let adjustmentIncrease = 0;
  let adjustmentDecrease = 0;
  let approvedCount = 0;
  let pendingCount = 0;
  let pendingAmount = 0;
  let rejectedCount = 0;

  for (const tx of unique) {
    const amt = roundIDR(tx.amount);
    if (amt <= 0) continue;

    if (tx.approvalStatus === 'REJECTED') {
      rejectedCount += 1;
      continue;
    }

    if (tx.approvalStatus === 'PENDING') {
      pendingCount += 1;
      pendingAmount += amt;
      if (!includePending) continue;
    } else {
      approvedCount += 1;
    }

    if (tx.type === 'INCOME' || tx.type === 'RECEIVABLE_PAYMENT') {
      income += amt;
    } else if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
      grossExpense += amt;
    } else if (tx.type === 'REFUND') {
      refunds += amt;
    } else if (tx.type === 'TRANSFER') {
      transferVolume += amt;
    } else if (tx.type === 'ADJUSTMENT') {
      if (tx.adjustmentDirection === 'DECREASE') {
        adjustmentDecrease += amt;
      } else {
        adjustmentIncrease += amt;
      }
    }
  }

  const netExpense = grossExpense - refunds;
  const netCashFlow = income - netExpense;

  return {
    income,
    grossExpense,
    refunds,
    netExpense,
    netCashFlow,
    transferVolume,
    adjustmentIncrease,
    adjustmentDecrease,
    approvedCount,
    pendingCount,
    pendingAmount,
    rejectedCount,
  };
}

/**
 * Computes net category spending breakdown for approved transactions (expenses + debt payments minus refunds).
 */
export function computeCategoryBreakdown(
  transactions: Transaction[],
  limitCount: number = 6
): CategoryBreakdownItem[] {
  const unique = mergeAndDeduplicateTransactions(transactions);
  const map = new Map<string, number>();

  for (const tx of unique) {
    if (tx.approvalStatus !== 'APPROVED') continue;
    const amt = roundIDR(tx.amount);
    if (amt <= 0) continue;

    if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
      const cat = tx.categoryName || 'Tanpa Kategori';
      map.set(cat, (map.get(cat) ?? 0) + amt);
    } else if (tx.type === 'REFUND' && tx.categoryName) {
      map.set(tx.categoryName, (map.get(tx.categoryName) ?? 0) - amt);
    }
  }

  const positiveItems = Array.from(map.entries())
    .map(([name, val]) => ({ name, value: Math.max(0, val) }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);

  const total = positiveItems.reduce((s, item) => s + item.value, 0);

  return positiveItems.slice(0, limitCount).map((item) => ({
    name: item.name,
    value: item.value,
    sharePct: total > 0 ? Math.round((item.value / total) * 100) : 0,
  }));
}

/**
 * Computes monthly and annual budget utilization accurately across full historical transactions.
 */
export function computeBudgetProgress(
  budgets: Budget[],
  transactions: Transaction[],
  referenceDateISO: string = getTodayISO()
): BudgetProgressItem[] {
  const uniqueTxs = mergeAndDeduplicateTransactions(transactions);
  const currentMonth = referenceDateISO.slice(0, 7);
  const currentYear = referenceDateISO.slice(0, 4);

  return budgets
    .filter((b) => b.status === 'ACTIVE')
    .map((b) => {
      let netUsed = 0;
      for (const tx of uniqueTxs) {
        if (tx.approvalStatus !== 'APPROVED') continue;
        if (tx.categoryId !== b.categoryId) continue;
        const inPeriod =
          b.period === 'MONTHLY'
            ? tx.transactionDate.startsWith(currentMonth)
            : tx.transactionDate.startsWith(currentYear);
        if (!inPeriod) continue;

        const amt = roundIDR(tx.amount);
        if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
          netUsed += amt;
        } else if (tx.type === 'REFUND') {
          netUsed -= amt;
        }
      }

      const used = Math.max(0, netUsed);
      const allocated = roundIDR(b.allocatedAmount);
      const remaining = allocated - used;
      const pct = allocated > 0 ? Math.min(100, Math.round((used / allocated) * 100)) : 0;
      const rawPct = allocated > 0 ? Math.round((used / allocated) * 100) : 0;

      return {
        ...b,
        used,
        remaining,
        pct,
        rawPct,
        over: remaining < 0,
      };
    });
}

export function filterTransactionsClientSide(
  transactions: Transaction[],
  criteria: TransactionFilterCriteria,
  accountNameMap?: Map<string, string>
): Transaction[] {
  const q = (criteria.searchTerm || '').trim().toLowerCase();
  const typeFilter = criteria.type ?? 'ALL';
  const statusFilter = criteria.approvalStatus ?? 'ALL';
  const accountFilter = criteria.accountId ?? 'ALL';
  const categoryFilter = criteria.categoryId ?? 'ALL';
  const dateFrom = criteria.dateFrom ?? '';
  const dateTo = criteria.dateTo ?? '';

  return transactions.filter((tx) => {
    if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
    if (statusFilter !== 'ALL' && tx.approvalStatus !== statusFilter) return false;
    if (dateFrom && tx.transactionDate < dateFrom) return false;
    if (dateTo && tx.transactionDate > dateTo) return false;
    if (
      accountFilter !== 'ALL' &&
      tx.accountId !== accountFilter &&
      tx.toAccountId !== accountFilter
    ) {
      return false;
    }
    if (categoryFilter !== 'ALL') {
      if (categoryFilter === '__NONE__') {
        if (tx.categoryId) return false;
      } else if (tx.categoryId !== categoryFilter) {
        return false;
      }
    }
    if (!q) return true;

    return (
      tx.description.toLowerCase().includes(q) ||
      (tx.categoryName && tx.categoryName.toLowerCase().includes(q)) ||
      (tx.referenceNumber && tx.referenceNumber.toLowerCase().includes(q)) ||
      (accountNameMap?.get(tx.accountId) || '').toLowerCase().includes(q) ||
      (tx.toAccountId
        ? (accountNameMap?.get(tx.toAccountId) || '').toLowerCase().includes(q)
        : false) ||
      tx.createdByName.toLowerCase().includes(q)
    );
  });
}

export function daysInclusiveISO(startISO: string, endISO: string): number {
  const s = parseISODateParts(startISO);
  const e = parseISODateParts(endISO);
  if (!s || !e) return 1;
  const startUtc = Date.UTC(s.year, s.month - 1, s.day, 12, 0, 0);
  const endUtc = Date.UTC(e.year, e.month - 1, e.day, 12, 0, 0);
  const diff = Math.round((endUtc - startUtc) / (1000 * 60 * 60 * 24));
  return Math.max(1, diff + 1);
}

/**
 * Computes active and previous comparison date ranges in Asia/Makassar calendar space without timezone drift.
 */
export function computeDateRangesForPreset(
  datePreset: DateFilterPreset,
  customStart: string,
  customEnd: string,
  todayISO: string = getTodayISO()
): {
  dateRange: { start: string; end: string };
  prevRange: { start: string; end: string };
  periodDays: number;
} {
  const todayParts = parseISODateParts(todayISO) ?? { year: 2026, month: 12, day: 8 };

  let start = todayISO;
  let end = todayISO;
  let prevStart: string;
  let prevEnd: string;

  if (datePreset === 'TODAY') {
    prevStart = shiftISODate(todayISO, -1);
    prevEnd = prevStart;
  } else if (datePreset === 'YESTERDAY') {
    start = shiftISODate(todayISO, -1);
    end = start;
    prevStart = shiftISODate(todayISO, -2);
    prevEnd = prevStart;
  } else if (datePreset === 'WEEK') {
    const dt = new Date(Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day, 12, 0, 0));
    const dayOfWeek = dt.getUTCDay();
    const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    start = shiftISODate(todayISO, -diffToMonday);
    end = todayISO;
    prevEnd = shiftISODate(start, -1);
    prevStart = shiftISODate(prevEnd, -6);
  } else if (datePreset === 'MONTH') {
    start = `${todayParts.year}-${String(todayParts.month).padStart(2, '0')}-01`;
    end = todayISO;
    const prevMonthEndDt = new Date(Date.UTC(todayParts.year, todayParts.month - 1, 0, 12, 0, 0));
    const py = prevMonthEndDt.getUTCFullYear();
    const pm = String(prevMonthEndDt.getUTCMonth() + 1).padStart(2, '0');
    const pd = String(prevMonthEndDt.getUTCDate()).padStart(2, '0');
    prevStart = `${py}-${pm}-01`;
    prevEnd = `${py}-${pm}-${pd}`;
  } else if (datePreset === 'LAST_MONTH') {
    const lastMonthEndDt = new Date(Date.UTC(todayParts.year, todayParts.month - 1, 0, 12, 0, 0));
    const ly = lastMonthEndDt.getUTCFullYear();
    const lm = String(lastMonthEndDt.getUTCMonth() + 1).padStart(2, '0');
    const ld = String(lastMonthEndDt.getUTCDate()).padStart(2, '0');
    start = `${ly}-${lm}-01`;
    end = `${ly}-${lm}-${ld}`;

    const twoMonthsAgoEndDt = new Date(Date.UTC(ly, lastMonthEndDt.getUTCMonth(), 0, 12, 0, 0));
    const ty = twoMonthsAgoEndDt.getUTCFullYear();
    const tm = String(twoMonthsAgoEndDt.getUTCMonth() + 1).padStart(2, '0');
    const td = String(twoMonthsAgoEndDt.getUTCDate()).padStart(2, '0');
    prevStart = `${ty}-${tm}-01`;
    prevEnd = `${ty}-${tm}-${td}`;
  } else if (datePreset === 'YEAR') {
    start = `${todayParts.year}-01-01`;
    end = todayISO;
    prevStart = `${todayParts.year - 1}-01-01`;
    prevEnd = `${todayParts.year - 1}-12-31`;
  } else {
    const safeStart = parseISODateParts(customStart) ? customStart : todayISO;
    const safeEnd = parseISODateParts(customEnd) ? customEnd : todayISO;
    start = safeStart <= safeEnd ? safeStart : safeEnd;
    end = safeEnd >= safeStart ? safeEnd : safeStart;
    const span = daysInclusiveISO(start, end);
    prevEnd = shiftISODate(start, -1);
    prevStart = shiftISODate(prevEnd, -(span - 1));
  }

  return {
    dateRange: { start, end },
    prevRange: { start: prevStart, end: prevEnd },
    periodDays: daysInclusiveISO(start, end),
  };
}
