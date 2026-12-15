import type {
  AppPage,
  Budget,
  DailyAllowanceSettings,
  RecurringTransaction,
  SavingsGoal,
  Transaction,
} from '../types/finance';
import { calculateDailyAllowance } from './budgetTools';
import { computeBudgetProgress } from './financialCalculations';
import { formatCompactIDR, getTodayISO, shiftISODate } from './formatters';
import { isRecurringDue } from './recurringUtils';

export type NotificationSeverity = 'critical' | 'warning' | 'info';
export type NotificationCategory = 'APPROVAL' | 'DAILY_ALLOWANCE' | 'BUDGET' | 'RECURRING' | 'GOAL';

export interface WorkspaceNotification {
  id: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  message: string;
  targetPage: AppPage;
  actionLabel: string;
  createdDate: string;
}

export interface NotificationReadState {
  readIds: string[];
  dismissedIds: string[];
}

const STORAGE_PREFIX = 'financehub_notif_state_v1_';

function storageKey(uid: string, workspaceId: string): string {
  return `${STORAGE_PREFIX}${uid}_${workspaceId}`;
}

export function loadNotificationState(uid: string, workspaceId: string): NotificationReadState {
  if (!uid || !workspaceId || typeof localStorage === 'undefined') {
    return { readIds: [], dismissedIds: [] };
  }
  try {
    const raw = localStorage.getItem(storageKey(uid, workspaceId));
    if (!raw) return { readIds: [], dismissedIds: [] };
    const parsed = JSON.parse(raw) as Partial<NotificationReadState>;
    return {
      readIds: Array.isArray(parsed.readIds)
        ? parsed.readIds.filter((x) => typeof x === 'string')
        : [],
      dismissedIds: Array.isArray(parsed.dismissedIds)
        ? parsed.dismissedIds.filter((x) => typeof x === 'string')
        : [],
    };
  } catch {
    return { readIds: [], dismissedIds: [] };
  }
}

export function saveNotificationState(
  uid: string,
  workspaceId: string,
  state: NotificationReadState
): void {
  if (!uid || !workspaceId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKey(uid, workspaceId), JSON.stringify(state));
  } catch {
    // Ignore storage unavailability
  }
}

export function generateWorkspaceNotifications(params: {
  todayISO?: string;
  pendingTransactions: Transaction[];
  transactions: Transaction[];
  budgets: Budget[];
  goals: SavingsGoal[];
  recurringTransactions: RecurringTransaction[];
  dailyAllowanceSettings: DailyAllowanceSettings | null;
  canApprove: boolean;
}): WorkspaceNotification[] {
  const todayISO = params.todayISO ?? getTodayISO();
  const list: WorkspaceNotification[] = [];

  // 1. Pending transaction approvals
  if (params.pendingTransactions.length > 0 && params.canApprove) {
    list.push({
      id: `approval_${todayISO}_${params.pendingTransactions.length}`,
      category: 'APPROVAL',
      severity: 'warning',
      title: `${params.pendingTransactions.length} Transaksi Menunggu Persetujuan`,
      message: 'Tinjau pengajuan pengeluaran anggota ruang kerja agar saldo tetap akurat.',
      targetPage: 'approvals',
      actionLabel: 'Tinjau Persetujuan',
      createdDate: todayISO,
    });
  }

  // 2. Daily Allowance ("Jatah Harian") status
  if (params.dailyAllowanceSettings?.isEnabled) {
    const allowance = calculateDailyAllowance(
      params.dailyAllowanceSettings,
      params.transactions,
      todayISO
    );
    if (allowance.status === 'OVER') {
      list.push({
        id: `daily_over_${todayISO}`,
        category: 'DAILY_ALLOWANCE',
        severity: 'critical',
        title: 'Jatah Harian Terlampaui',
        message: `Belanja hari ini (${formatCompactIDR(allowance.spentToday)}) melebihi batas ${formatCompactIDR(allowance.effectiveDailyLimit)}.`,
        targetPage: 'dashboard',
        actionLabel: 'Lihat Jatah Harian',
        createdDate: todayISO,
      });
    } else if (allowance.status === 'WARNING') {
      list.push({
        id: `daily_warn_${todayISO}`,
        category: 'DAILY_ALLOWANCE',
        severity: 'warning',
        title: `Jatah Harian Terpakai ${allowance.rawUsagePct}%`,
        message: `Sisa aman hari ini tinggal ${formatCompactIDR(Math.max(0, allowance.remainingToday))}.`,
        targetPage: 'dashboard',
        actionLabel: 'Pantau Pengeluaran',
        createdDate: todayISO,
      });
    }
  }

  // 3. Monthly Budgets >= 80%
  const activeMonthlyBudgets = params.budgets.filter(
    (b) => b.status === 'ACTIVE' && b.period === 'MONTHLY'
  );
  const budgetProgress = computeBudgetProgress(activeMonthlyBudgets, params.transactions, todayISO);
  for (const b of budgetProgress) {
    if (b.over) {
      list.push({
        id: `budget_over_${b.id}_${todayISO.slice(0, 7)}`,
        category: 'BUDGET',
        severity: 'critical',
        title: `Anggaran ${b.categoryName} Melebihi Batas`,
        message: `Terpakai ${formatCompactIDR(b.used)} dari batas ${formatCompactIDR(b.allocatedAmount)} (${b.rawPct}%).`,
        targetPage: 'budgets',
        actionLabel: 'Kelola Anggaran',
        createdDate: todayISO,
      });
    } else if (b.pct >= 80) {
      list.push({
        id: `budget_warn_${b.id}_${todayISO.slice(0, 7)}`,
        category: 'BUDGET',
        severity: 'warning',
        title: `Anggaran ${b.categoryName} Hampir Habis (${b.pct}%)`,
        message: `Sisa alokasi bulan ini tinggal ${formatCompactIDR(Math.max(0, b.remaining))}.`,
        targetPage: 'budgets',
        actionLabel: 'Cek Anggaran',
        createdDate: todayISO,
      });
    }
  }

  // 4. Recurring Transactions due today / overdue / due in 3 days
  const dueNow = params.recurringTransactions.filter((r) => isRecurringDue(r, todayISO));
  if (dueNow.length > 0) {
    list.push({
      id: `recurring_due_${todayISO}_${dueNow.length}`,
      category: 'RECURRING',
      severity: 'warning',
      title: `${dueNow.length} Transaksi Berulang Jatuh Tempo`,
      message: `${dueNow
        .map((r) => r.title)
        .slice(0, 3)
        .join(', ')} siap dicatat ke buku kas.`,
      targetPage: 'transactions',
      actionLabel: 'Catat Jadwal',
      createdDate: todayISO,
    });
  } else {
    const horizon3d = shiftISODate(todayISO, 3);
    const soon = params.recurringTransactions.filter(
      (r) => r.status === 'ACTIVE' && r.nextRunDate > todayISO && r.nextRunDate <= horizon3d
    );
    if (soon.length > 0) {
      list.push({
        id: `recurring_soon_${todayISO}_${soon.length}`,
        category: 'RECURRING',
        severity: 'info',
        title: `${soon.length} Tagihan Berulang Segera Jatuh Tempo`,
        message: `${soon[0].title} (${formatCompactIDR(soon[0].amount)}) dijadwalkan pada ${soon[0].nextRunDate}.`,
        targetPage: 'transactions',
        actionLabel: 'Lihat Jadwal',
        createdDate: todayISO,
      });
    }
  }

  // 5. Savings goals with targetDate within 14 days
  const goalHorizon = shiftISODate(todayISO, 14);
  for (const goal of params.goals) {
    if (
      goal.status === 'ACTIVE' &&
      goal.targetDate &&
      goal.targetDate >= todayISO &&
      goal.targetDate <= goalHorizon &&
      goal.currentAmount < goal.targetAmount
    ) {
      const remaining = Math.max(0, goal.targetAmount - goal.currentAmount);
      list.push({
        id: `goal_soon_${goal.id}_${goal.targetDate}`,
        category: 'GOAL',
        severity: 'info',
        title: `Target "${goal.name}" Mendekati Tenggat`,
        message: `Kurang ${formatCompactIDR(remaining)} sebelum tanggal target ${goal.targetDate}.`,
        targetPage: 'goals',
        actionLabel: 'Setor Target',
        createdDate: todayISO,
      });
    }
  }

  const weight: Record<NotificationSeverity, number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  return list.sort((a, b) => weight[a.severity] - weight[b.severity]);
}
