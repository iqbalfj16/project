import { doc, getDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '../lib/firebase';
import {
  fetchDailyAllowanceSettings,
  fetchSmartBudgetSettings,
  saveDailyAllowanceSettings,
  saveSmartBudgetSettings,
} from './budgetSettingsService';
import { createRecurringTransactionRecord } from './recurringService';
import { createSavingsGoalRecord } from './savingsGoalService';
import {
  createBudgetRecord,
  createCategoryRecord,
  createFinancialAccount,
  createTransactionRecord,
  fetchAllWorkspaceTransactions,
} from './workspaceService';
import type {
  Budget,
  Category,
  FinancialAccount,
  RecurringTransaction,
  SavingsGoal,
  Transaction,
  UserRole,
  Workspace,
} from '../types/finance';
import {
  decryptBackupPayload,
  encryptBackupPayload,
  planTransactionRestore,
  type BackupDataPayload,
} from '../utils/encryptedBackup';
import { roundIDR } from '../utils/formatters';

export async function buildEncryptedWorkspaceBackup(params: {
  uid: string;
  workspace: Workspace;
  accounts: FinancialAccount[];
  categories: Category[];
  budgets: Budget[];
  goals: SavingsGoal[];
  recurringTransactions: RecurringTransaction[];
  passphrase: string;
}): Promise<{
  jsonText: string;
  summary: {
    accounts: number;
    categories: number;
    transactions: number;
    budgets: number;
    goals: number;
    recurring: number;
  };
}> {
  const allTxs = await fetchAllWorkspaceTransactions(params.workspace.id);

  const [dailySettings, smartSettings] = await Promise.all([
    fetchDailyAllowanceSettings(params.uid).catch(() => null),
    fetchSmartBudgetSettings(params.uid).catch(() => null),
  ]);

  const stripTimestamps = (obj: Record<string, unknown> | null): Record<string, unknown> | null => {
    if (!obj) return null;
    const copy = { ...obj };
    delete copy.createdAt;
    delete copy.updatedAt;
    return copy;
  };

  const payload: BackupDataPayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    sourceWorkspace: {
      name: params.workspace.name,
      type: params.workspace.type,
      description: params.workspace.description,
      approvalThreshold: params.workspace.approvalThreshold ?? 0,
    },
    accounts: params.accounts.map((a) => ({
      sourceId: a.id,
      name: a.name,
      accountType: a.accountType,
      institution: a.institution,
      initialBalance: roundIDR(a.initialBalance),
      currentBalance: roundIDR(a.currentBalance),
      status: a.status,
    })),
    categories: params.categories.map((c) => ({
      sourceId: c.id,
      name: c.name,
      type: c.type,
      icon: c.icon,
      color: c.color,
      isActive: c.isActive,
    })),
    budgets: params.budgets.map((b) => ({
      sourceCategoryId: b.categoryId,
      categoryName: b.categoryName,
      period: b.period,
      allocatedAmount: roundIDR(b.allocatedAmount),
      status: b.status,
    })),
    goals: params.goals.map((g) => ({
      sourceId: g.id,
      name: g.name,
      iconKey: g.iconKey,
      color: g.color,
      targetAmount: roundIDR(g.targetAmount),
      currentAmount: roundIDR(g.currentAmount),
      monthlyPlanAmount: roundIDR(g.monthlyPlanAmount),
      storageMode: g.storageMode,
      linkedAccountSourceId: g.linkedAccountId,
      linkedAccountName: g.linkedAccountName,
      targetDate: g.targetDate,
      note: g.note,
      status: g.status,
    })),
    recurringTransactions: params.recurringTransactions.map((r) => ({
      title: r.title,
      type: r.type,
      amount: roundIDR(r.amount),
      accountSourceId: r.accountId,
      toAccountSourceId: r.toAccountId,
      categorySourceId: r.categoryId,
      categoryName: r.categoryName,
      paymentMethod: r.paymentMethod,
      frequency: r.frequency,
      startDate: r.startDate,
      nextRunDate: r.nextRunDate,
      status: r.status,
      note: r.note,
    })),
    transactions: allTxs.map((t) => ({
      sourceId: t.id,
      type: t.type,
      accountSourceId: t.accountId,
      toAccountSourceId: t.toAccountId,
      categorySourceId: t.categoryId,
      categoryName: t.categoryName,
      description: t.description,
      amount: roundIDR(t.amount),
      transactionDate: t.transactionDate,
      paymentMethod: t.paymentMethod,
      referenceNumber: t.referenceNumber,
      approvalStatus: t.approvalStatus,
    })),
    budgetSettings: {
      daily: stripTimestamps(dailySettings as Record<string, unknown> | null),
      smart: stripTimestamps(smartSettings as Record<string, unknown> | null),
    },
  };

  const envelope = await encryptBackupPayload(payload, params.passphrase);
  return {
    jsonText: JSON.stringify(envelope, null, 2),
    summary: {
      accounts: payload.accounts.length,
      categories: payload.categories.length,
      transactions: payload.transactions.length,
      budgets: payload.budgets.length,
      goals: payload.goals.length,
      recurring: payload.recurringTransactions.length,
    },
  };
}

export async function previewEncryptedBackup(
  rawJsonText: string,
  passphrase: string
): Promise<BackupDataPayload> {
  return decryptBackupPayload(rawJsonText, passphrase);
}

export interface RestoreBackupReport {
  accountsAdded: number;
  categoriesAdded: number;
  budgetsAdded: number;
  goalsAdded: number;
  recurringAdded: number;
  transactionsAdded: number;
  transactionsPending: number;
  transactionsSkipped: number;
}

/**
 * Restores decrypted backup data additively and idempotently into the target workspace.
 */
export async function restoreBackupIntoWorkspace(params: {
  payload: BackupDataPayload;
  workspaceId: string;
  user: User;
  userName: string;
  role: UserRole;
  approvalThreshold?: number;
  existingAccounts: FinancialAccount[];
  existingCategories: Category[];
  existingBudgets: Budget[];
  existingGoals: SavingsGoal[];
  existingRecurring: RecurringTransaction[];
  existingTransactions: Transaction[];
  restoreBudgetSettings?: boolean;
}): Promise<RestoreBackupReport> {
  const report: RestoreBackupReport = {
    accountsAdded: 0,
    categoriesAdded: 0,
    budgetsAdded: 0,
    goalsAdded: 0,
    recurringAdded: 0,
    transactionsAdded: 0,
    transactionsPending: 0,
    transactionsSkipped: 0,
  };

  let effectiveApprovalThreshold = params.approvalThreshold;
  if (
    typeof effectiveApprovalThreshold !== 'number' ||
    !Number.isFinite(effectiveApprovalThreshold)
  ) {
    const wsSnap = await getDoc(doc(db, 'workspaces', params.workspaceId));
    const wsData = wsSnap.data() as Partial<Workspace> | undefined;
    effectiveApprovalThreshold = Math.max(0, roundIDR(Number(wsData?.approvalThreshold) || 0));
  } else {
    effectiveApprovalThreshold = Math.max(0, roundIDR(effectiveApprovalThreshold));
  }

  const authoritativeExistingTxs = await fetchAllWorkspaceTransactions(params.workspaceId);

  const knownAccounts = [...params.existingAccounts];
  const knownCategories = [...params.existingCategories];
  const knownBudgets = [...params.existingBudgets];
  const knownGoals = [...params.existingGoals];
  const knownRecurring = [...params.existingRecurring];

  const accountIdMap = new Map<string, string>();
  for (const srcAcc of params.payload.accounts) {
    const existing = knownAccounts.find(
      (a) => a.name.trim().toLowerCase() === srcAcc.name.trim().toLowerCase()
    );
    if (existing) {
      accountIdMap.set(srcAcc.sourceId, existing.id);
    } else {
      const createdId = await createFinancialAccount(
        params.workspaceId,
        params.user,
        params.userName,
        {
          name: srcAcc.name,
          accountType: srcAcc.accountType,
          institution: srcAcc.institution,
          initialBalance: roundIDR(srcAcc.initialBalance),
        }
      );
      accountIdMap.set(srcAcc.sourceId, createdId);
      knownAccounts.push({
        id: createdId,
        workspaceId: params.workspaceId,
        ownerId: params.user.uid,
        name: srcAcc.name,
        accountType: srcAcc.accountType,
        institution: srcAcc.institution,
        initialBalance: roundIDR(srcAcc.initialBalance),
        currentBalance: roundIDR(srcAcc.initialBalance),
        currency: 'IDR',
        status: 'ACTIVE',
      });
      report.accountsAdded += 1;
    }
  }

  const categoryIdMap = new Map<string, { id: string; name: string }>();
  for (const srcCat of params.payload.categories) {
    const existing = knownCategories.find(
      (c) =>
        c.name.trim().toLowerCase() === srcCat.name.trim().toLowerCase() && c.type === srcCat.type
    );
    if (existing) {
      categoryIdMap.set(srcCat.sourceId, { id: existing.id, name: existing.name });
    } else {
      const createdId = await createCategoryRecord(params.workspaceId, params.user, {
        name: srcCat.name,
        type: srcCat.type,
        icon: srcCat.icon,
        color: srcCat.color,
      });
      categoryIdMap.set(srcCat.sourceId, { id: createdId, name: srcCat.name });
      knownCategories.push({
        id: createdId,
        workspaceId: params.workspaceId,
        createdBy: params.user.uid,
        name: srcCat.name,
        type: srcCat.type,
        icon: srcCat.icon,
        color: srcCat.color,
        isActive: srcCat.isActive,
      });
      report.categoriesAdded += 1;
    }
  }

  for (const srcBudget of params.payload.budgets) {
    const resolvedCat = categoryIdMap.get(srcBudget.sourceCategoryId);
    if (!resolvedCat) continue;
    const exists = knownBudgets.some(
      (b) => b.categoryId === resolvedCat.id && b.period === srcBudget.period
    );
    if (!exists) {
      await createBudgetRecord(params.workspaceId, params.user, params.userName, {
        categoryId: resolvedCat.id,
        categoryName: resolvedCat.name,
        period: srcBudget.period,
        allocatedAmount: roundIDR(srcBudget.allocatedAmount),
      });
      knownBudgets.push({
        id: `restored_${resolvedCat.id}_${srcBudget.period}`,
        workspaceId: params.workspaceId,
        createdBy: params.user.uid,
        categoryId: resolvedCat.id,
        categoryName: resolvedCat.name,
        period: srcBudget.period,
        allocatedAmount: roundIDR(srcBudget.allocatedAmount),
        status: srcBudget.status,
      });
      report.budgetsAdded += 1;
    }
  }

  for (const srcGoal of params.payload.goals) {
    const exists = knownGoals.some(
      (g) => g.name.trim().toLowerCase() === srcGoal.name.trim().toLowerCase()
    );
    if (!exists) {
      const mappedAccountId = srcGoal.linkedAccountSourceId
        ? accountIdMap.get(srcGoal.linkedAccountSourceId)
        : undefined;
      await createSavingsGoalRecord(params.workspaceId, params.user, params.userName, params.role, {
        name: srcGoal.name,
        iconKey: (srcGoal.iconKey as SavingsGoal['iconKey']) || 'STAR',
        color: srcGoal.color || '#10B981',
        targetAmount: Math.max(1, roundIDR(srcGoal.targetAmount)),
        currentAmount: roundIDR(srcGoal.currentAmount),
        monthlyPlanAmount: roundIDR(srcGoal.monthlyPlanAmount),
        storageMode: mappedAccountId ? srcGoal.storageMode : 'EXTERNAL',
        linkedAccountId: mappedAccountId,
        linkedAccountName: srcGoal.linkedAccountName,
        targetDate: srcGoal.targetDate,
        note: srcGoal.note,
      });
      knownGoals.push({
        id: `restored_${srcGoal.sourceId}`,
        workspaceId: params.workspaceId,
        createdBy: params.user.uid,
        name: srcGoal.name,
        iconKey: (srcGoal.iconKey as SavingsGoal['iconKey']) || 'STAR',
        color: srcGoal.color || '#10B981',
        targetAmount: Math.max(1, roundIDR(srcGoal.targetAmount)),
        currentAmount: roundIDR(srcGoal.currentAmount),
        monthlyPlanAmount: roundIDR(srcGoal.monthlyPlanAmount),
        storageMode: mappedAccountId ? srcGoal.storageMode : 'EXTERNAL',
        linkedAccountId: mappedAccountId,
        linkedAccountName: srcGoal.linkedAccountName,
        targetDate: srcGoal.targetDate,
        note: srcGoal.note,
        depositCount: 0,
        status: srcGoal.status,
      });
      report.goalsAdded += 1;
    }
  }

  for (const srcRec of params.payload.recurringTransactions ?? []) {
    const mappedAccId = accountIdMap.get(srcRec.accountSourceId);
    if (!mappedAccId) continue;
    const mappedToAccId = srcRec.toAccountSourceId
      ? accountIdMap.get(srcRec.toAccountSourceId)
      : undefined;
    if (srcRec.type === 'TRANSFER' && !mappedToAccId) continue;
    const exists = knownRecurring.some(
      (r) =>
        r.title.trim().toLowerCase() === srcRec.title.trim().toLowerCase() &&
        r.frequency === srcRec.frequency &&
        roundIDR(r.amount) === roundIDR(srcRec.amount)
    );
    if (!exists) {
      const mappedCat = srcRec.categorySourceId
        ? categoryIdMap.get(srcRec.categorySourceId)
        : undefined;
      await createRecurringTransactionRecord(
        params.workspaceId,
        params.user,
        params.userName,
        params.role,
        {
          title: srcRec.title,
          type: srcRec.type,
          amount: Math.max(1, roundIDR(srcRec.amount)),
          accountId: mappedAccId,
          toAccountId: mappedToAccId,
          categoryId: mappedCat?.id,
          categoryName: mappedCat?.name ?? srcRec.categoryName,
          paymentMethod: srcRec.paymentMethod,
          frequency: srcRec.frequency,
          startDate: srcRec.startDate,
          note: srcRec.note,
        }
      );
      knownRecurring.push({
        id: `restored_${knownRecurring.length}`,
        workspaceId: params.workspaceId,
        title: srcRec.title,
        type: srcRec.type,
        amount: Math.max(1, roundIDR(srcRec.amount)),
        accountId: mappedAccId,
        toAccountId: mappedToAccId,
        categoryId: mappedCat?.id,
        categoryName: mappedCat?.name ?? srcRec.categoryName,
        paymentMethod: srcRec.paymentMethod,
        frequency: srcRec.frequency,
        startDate: srcRec.startDate,
        nextRunDate: srcRec.nextRunDate,
        status: srcRec.status,
        note: srcRec.note,
        createdBy: params.user.uid,
        createdByName: params.userName,
      });
      report.recurringAdded += 1;
    }
  }

  const restorePlan = planTransactionRestore({
    backupTransactions: params.payload.transactions,
    existingTransactions: authoritativeExistingTxs,
    accountIdMap,
  });
  report.transactionsSkipped += restorePlan.skippedCount;

  for (const item of restorePlan.toInsert) {
    const { srcTx, mappedAccountId, mappedToAccountId } = item;
    const mappedCat = srcTx.categorySourceId
      ? categoryIdMap.get(srcTx.categorySourceId)
      : undefined;

    const result = await createTransactionRecord(
      params.workspaceId,
      params.user,
      params.userName,
      params.role,
      effectiveApprovalThreshold,
      {
        type: srcTx.type,
        accountId: mappedAccountId,
        toAccountId: mappedToAccountId,
        categoryId: mappedCat?.id,
        categoryName: mappedCat?.name ?? srcTx.categoryName,
        description: srcTx.description,
        amount: Math.max(1, roundIDR(srcTx.amount)),
        transactionDate: srcTx.transactionDate,
        paymentMethod: srcTx.paymentMethod,
        referenceNumber: srcTx.referenceNumber,
      },
      { forcePending: srcTx.approvalStatus === 'PENDING' }
    );
    report.transactionsAdded += 1;
    if (result.approvalStatus === 'PENDING') {
      report.transactionsPending += 1;
    }
  }

  if (params.restoreBudgetSettings && params.payload.budgetSettings) {
    const daily = params.payload.budgetSettings.daily;
    if (daily && typeof daily === 'object') {
      await saveDailyAllowanceSettings(params.user.uid, {
        monthlyIncome: Number(daily.monthlyIncome) || 0,
        fixedExpenses: Number(daily.fixedExpenses) || 0,
        savingsTarget: Number(daily.savingsTarget) || 0,
        dailyLimitOverride: Number(daily.dailyLimitOverride) || 0,
        carryOverEnabled: Boolean(daily.carryOverEnabled),
        warnThresholdPct: Math.min(99, Math.max(50, Number(daily.warnThresholdPct) || 80)),
        isEnabled: Boolean(daily.isEnabled),
        excludedCategoryIds: [],
        workspaceId: params.workspaceId,
      });
    }
    const smart = params.payload.budgetSettings.smart;
    if (smart && typeof smart === 'object') {
      const needs = Math.max(0, Math.min(100, Number(smart.needsPct) || 50));
      const wants = Math.max(0, Math.min(100 - needs, Number(smart.wantsPct) || 30));
      const savings = Math.max(0, 100 - needs - wants);
      await saveSmartBudgetSettings(params.user.uid, {
        monthlyNetSalary: Number(smart.monthlyNetSalary) || 0,
        needsPct: needs,
        wantsPct: wants,
        savingsPct: savings,
        recipeId: (smart.recipeId as 'balanced') || 'balanced',
        categoryJars: {},
        targetType: (smart.targetType as 'NONE') || 'NONE',
        targetName: typeof smart.targetName === 'string' ? smart.targetName : '',
        targetMonths: Number(smart.targetMonths) || 0,
        targetGoalAmount: Number(smart.targetGoalAmount) || 0,
        categoryLimits: [],
        applyCategoryLimits: false,
        workspaceId: params.workspaceId,
      });
    }
  }

  return report;
}
