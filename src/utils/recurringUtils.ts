import type { RecurringFrequency, RecurringTransaction } from '../types/finance.ts';
import { getTodayISO, roundIDR, shiftISODate } from './formatters.ts';

function daysInCalendarMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function parseISOParts(iso: string): { year: number; month: number; day: number } {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    const today = getTodayISO();
    const [y, m, d] = today.split('-').map(Number);
    return { year: y || 2026, month: m || 1, day: d || 1 };
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function formatISOParts(year: number, month: number, day: number): string {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${mm}-${dd}`;
}

/**
 * Advances an ISO YYYY-MM-DD date cleanly by the given recurring frequency.
 * Clamps end-of-month dates (e.g. Jan 31 -> Feb 28/29) without UTC timezone drift.
 */
export function computeNextRunDate(
  currentISO: string,
  frequency: RecurringFrequency,
  anchorDay?: number
): string {
  if (frequency === 'DAILY') {
    return shiftISODate(currentISO, 1);
  }
  if (frequency === 'WEEKLY') {
    return shiftISODate(currentISO, 7);
  }

  const { year, month, day } = parseISOParts(currentISO);
  const desiredDay = anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : day;

  if (frequency === 'MONTHLY') {
    const nextMonthZeroBased = month; // current 1-based month is next 0-based month
    const nextYear = year + Math.floor(nextMonthZeroBased / 12);
    const nextMonth = (nextMonthZeroBased % 12) + 1;
    const maxDay = daysInCalendarMonth(nextYear, nextMonth);
    return formatISOParts(nextYear, nextMonth, Math.min(desiredDay, maxDay));
  }

  // YEARLY
  const nextYear = year + 1;
  const maxDay = daysInCalendarMonth(nextYear, month);
  return formatISOParts(nextYear, month, Math.min(desiredDay, maxDay));
}

export function getRecurringFrequencyLabel(frequency: RecurringFrequency): string {
  switch (frequency) {
    case 'DAILY':
      return 'Harian';
    case 'WEEKLY':
      return 'Mingguan';
    case 'MONTHLY':
      return 'Bulanan';
    case 'YEARLY':
      return 'Tahunan';
    default:
      return 'Bulanan';
  }
}

export function isRecurringDue(
  item: Pick<RecurringTransaction, 'status' | 'nextRunDate'>,
  todayISO: string = getTodayISO()
): boolean {
  return item.status === 'ACTIVE' && item.nextRunDate <= todayISO;
}

export function countRecurringDue(
  items: Pick<RecurringTransaction, 'status' | 'nextRunDate'>[],
  todayISO: string = getTodayISO()
): number {
  return items.filter((item) => isRecurringDue(item, todayISO)).length;
}

export function getUpcomingRecurringItems(
  items: RecurringTransaction[],
  withinDays = 7,
  todayISO: string = getTodayISO()
): RecurringTransaction[] {
  const horizonISO = shiftISODate(todayISO, Math.max(0, withinDays));
  return items
    .filter((item) => item.status === 'ACTIVE' && item.nextRunDate <= horizonISO)
    .sort((a, b) => a.nextRunDate.localeCompare(b.nextRunDate));
}

export interface RecurringExecutionPlan {
  executedDate: string;
  nextRunDate: string;
  transactionPayload: {
    type: 'EXPENSE' | 'INCOME' | 'TRANSFER';
    accountId: string;
    toAccountId?: string;
    categoryId?: string;
    categoryName?: string;
    description: string;
    amount: number;
    transactionDate: string;
    paymentMethod?: string;
    referenceNumber: string;
  };
}

/**
 * Computes an idempotent execution plan for a recurring transaction schedule.
 * Advances nextRunDate based on the original startDate anchor day so monthly billing dates stay aligned.
 */
export function buildRecurringExecutionPlan(
  item: RecurringTransaction,
  executionDateISO: string = getTodayISO()
): { ok: true; plan: RecurringExecutionPlan } | { ok: false; error: string } {
  if (item.status !== 'ACTIVE') {
    return { ok: false, error: 'Jadwal transaksi berulang sedang dijeda.' };
  }
  const cleanAmount = roundIDR(item.amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    return { ok: false, error: 'Nominal jadwal transaksi berulang tidak valid.' };
  }

  const runDate = item.nextRunDate <= executionDateISO ? item.nextRunDate : executionDateISO;
  if (item.lastExecutedDate && item.lastExecutedDate === runDate) {
    return {
      ok: false,
      error: `Siklus tanggal ${runDate} sudah pernah dicatat sebelumnya.`,
    };
  }

  const anchorDay = parseISOParts(item.startDate).day;
  let nextRunDate = computeNextRunDate(runDate, item.frequency, anchorDay);
  // Guarantee forward progress beyond runDate
  if (nextRunDate <= runDate) {
    nextRunDate = computeNextRunDate(executionDateISO, item.frequency, anchorDay);
  }

  return {
    ok: true,
    plan: {
      executedDate: runDate,
      nextRunDate,
      transactionPayload: {
        type: item.type,
        accountId: item.accountId,
        toAccountId: item.type === 'TRANSFER' ? item.toAccountId : undefined,
        categoryId: item.type !== 'TRANSFER' ? item.categoryId : undefined,
        categoryName: item.type !== 'TRANSFER' ? item.categoryName : undefined,
        description: item.note ? `${item.title} (${item.note})`.slice(0, 240) : item.title,
        amount: cleanAmount,
        transactionDate: runDate,
        paymentMethod: item.paymentMethod || 'Otomatis / Berulang',
        referenceNumber: `REC-${item.id.slice(-8)}-${runDate}`,
      },
    },
  };
}
