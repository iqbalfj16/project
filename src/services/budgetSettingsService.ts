import {
  doc,
  getDoc,
  getDocFromCache,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  SCHEMA_LIMITS,
  type Budget,
  type DailyAllowanceSettings,
  type SmartBudgetCategoryAllocation,
  type SmartBudgetJar,
  type SmartBudgetRecipeId,
  type SmartBudgetSettings,
  type SmartBudgetTargetType,
} from '../types/finance';
import {
  createDefaultDailyAllowanceSettings,
  createDefaultSmartBudgetSettings,
  normalizeSmartBudgetRatios,
} from '../utils/budgetTools';
import { clampString, formatIDR, generateSafeId, roundIDR } from '../utils/formatters';

export type DailyAllowanceSettingsInput = Omit<
  DailyAllowanceSettings,
  'uid' | 'createdAt' | 'updatedAt'
>;

export type SmartBudgetSettingsInput = Omit<
  SmartBudgetSettings,
  'uid' | 'createdAt' | 'updatedAt'
>;

function sanitizeDailyPayload(payload: DailyAllowanceSettingsInput): Record<string, unknown> {
  const excludedCategoryIds = Array.from(
    new Set(
      (payload.excludedCategoryIds ?? [])
        .map((id) => clampString(id, SCHEMA_LIMITS.idMaxLength))
        .filter((id) => SCHEMA_LIMITS.idRegex.test(id))
    )
  ).slice(0, SCHEMA_LIMITS.maxExcludedCategories);

  const clean: Record<string, unknown> = {
    monthlyIncome: Math.max(0, roundIDR(payload.monthlyIncome)),
    fixedExpenses: Math.max(0, roundIDR(payload.fixedExpenses)),
    savingsTarget: Math.max(0, roundIDR(payload.savingsTarget)),
    dailyLimitOverride: Math.max(0, roundIDR(payload.dailyLimitOverride ?? 0)),
    carryOverEnabled: Boolean(payload.carryOverEnabled),
    warnThresholdPct: Math.min(99, Math.max(50, roundIDR(payload.warnThresholdPct || 80))),
    isEnabled: Boolean(payload.isEnabled),
    excludedCategoryIds,
  };

  if (payload.workspaceId && SCHEMA_LIMITS.idRegex.test(payload.workspaceId)) {
    clean.workspaceId = clampString(payload.workspaceId, SCHEMA_LIMITS.idMaxLength);
  }

  return clean;
}

function sanitizeSmartPayload(payload: SmartBudgetSettingsInput): Record<string, unknown> {
  const ratios = normalizeSmartBudgetRatios(
    payload.needsPct,
    payload.wantsPct,
    payload.savingsPct
  );

  const validRecipes: SmartBudgetRecipeId[] = [
    'balanced',
    'saver',
    'urban',
    'debt_free',
    'custom',
  ];
  const recipeId: SmartBudgetRecipeId = validRecipes.includes(payload.recipeId)
    ? payload.recipeId
    : 'custom';

  const validTargetTypes: SmartBudgetTargetType[] = [
    'EMERGENCY_FUND',
    'VACATION',
    'HOME',
    'CUSTOM',
    'NONE',
  ];
  const targetType: SmartBudgetTargetType = validTargetTypes.includes(payload.targetType)
    ? payload.targetType
    : 'NONE';

  const cleanJars: Record<string, SmartBudgetJar> = {};
  const jarEntries = Object.entries(payload.categoryJars ?? {}).slice(
    0,
    SCHEMA_LIMITS.maxSmartBudgetJarEntries
  );
  for (const [catId, jar] of jarEntries) {
    if (!SCHEMA_LIMITS.idRegex.test(catId)) continue;
    if (jar === 'NEEDS' || jar === 'WANTS' || jar === 'NON_SPENDING') {
      cleanJars[catId] = jar;
    }
  }

  const cleanLimits: SmartBudgetCategoryAllocation[] = (payload.categoryLimits ?? [])
    .filter((item) => item && SCHEMA_LIMITS.idRegex.test(item.categoryId))
    .slice(0, SCHEMA_LIMITS.maxSmartBudgetCategories)
    .map((item) => ({
      categoryId: clampString(item.categoryId, SCHEMA_LIMITS.idMaxLength),
      categoryName:
        clampString(item.categoryName, SCHEMA_LIMITS.categoryNameMaxLength) || 'Kategori',
      jar: item.jar === 'WANTS' ? 'WANTS' : 'NEEDS',
      allocatedAmount: Math.max(0, roundIDR(item.allocatedAmount)),
      enabled: Boolean(item.enabled),
    }));

  const clean: Record<string, unknown> = {
    monthlyNetSalary: Math.max(0, roundIDR(payload.monthlyNetSalary)),
    needsPct: ratios.needsPct,
    wantsPct: ratios.wantsPct,
    savingsPct: ratios.savingsPct,
    recipeId,
    categoryJars: cleanJars,
    targetType,
    targetName: clampString(payload.targetName || '', SCHEMA_LIMITS.targetNameMaxLength),
    targetMonths: Math.min(120, Math.max(0, Math.round(Number(payload.targetMonths) || 0))),
    targetGoalAmount: Math.max(0, roundIDR(payload.targetGoalAmount)),
    categoryLimits: cleanLimits,
    applyCategoryLimits: Boolean(payload.applyCategoryLimits),
  };

  if (payload.workspaceId && SCHEMA_LIMITS.idRegex.test(payload.workspaceId)) {
    clean.workspaceId = clampString(payload.workspaceId, SCHEMA_LIMITS.idMaxLength);
  }

  return clean;
}

function isOfflineFirestoreError(error: unknown): boolean {
  const code = (error as { code?: string })?.code ?? '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('offline')
  );
}

async function resolveDocExistsWithFallback(
  ref: DocumentReference<DocumentData>,
  path: string,
  knownExists?: boolean
): Promise<boolean> {
  try {
    const snap = await getDoc(ref);
    return snap.exists();
  } catch (error) {
    if (isOfflineFirestoreError(error)) {
      try {
        const cached = await getDocFromCache(ref);
        return cached.exists();
      } catch {
        return Boolean(knownExists);
      }
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchDailyAllowanceSettings(
  uid: string
): Promise<DailyAllowanceSettings | null> {
  const ref = doc(db, 'users', uid, 'budgetSettings', 'daily');
  const path = `users/${uid}/budgetSettings/daily`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return {
      ...createDefaultDailyAllowanceSettings(uid),
      ...(snap.data() as Partial<DailyAllowanceSettings>),
      uid,
    };
  } catch (error) {
    if (isOfflineFirestoreError(error)) {
      try {
        const cached = await getDocFromCache(ref);
        if (!cached.exists()) return null;
        return {
          ...createDefaultDailyAllowanceSettings(uid),
          ...(cached.data() as Partial<DailyAllowanceSettings>),
          uid,
        };
      } catch {
        return null;
      }
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeDailyAllowanceSettings(
  uid: string,
  onData: (settings: DailyAllowanceSettings | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/budgetSettings/daily`;
  return onSnapshot(
    doc(db, 'users', uid, 'budgetSettings', 'daily'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({
        ...createDefaultDailyAllowanceSettings(uid),
        ...(snap.data() as Partial<DailyAllowanceSettings>),
        uid,
      });
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveDailyAllowanceSettings(
  uid: string,
  payload: DailyAllowanceSettingsInput,
  options?: { knownExists?: boolean }
): Promise<void> {
  const ref = doc(db, 'users', uid, 'budgetSettings', 'daily');
  const path = `users/${uid}/budgetSettings/daily`;
  const cleanPayload = sanitizeDailyPayload(payload);

  const exists = await resolveDocExistsWithFallback(ref, path, options?.knownExists);

  if (!exists) {
    try {
      await setDoc(ref, {
        uid,
        ...cleanPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  try {
    await updateDoc(ref, {
      ...cleanPayload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchSmartBudgetSettings(
  uid: string
): Promise<SmartBudgetSettings | null> {
  const ref = doc(db, 'users', uid, 'budgetSettings', 'smart');
  const path = `users/${uid}/budgetSettings/smart`;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return {
      ...createDefaultSmartBudgetSettings(uid),
      ...(snap.data() as Partial<SmartBudgetSettings>),
      uid,
    };
  } catch (error) {
    if (isOfflineFirestoreError(error)) {
      try {
        const cached = await getDocFromCache(ref);
        if (!cached.exists()) return null;
        return {
          ...createDefaultSmartBudgetSettings(uid),
          ...(cached.data() as Partial<SmartBudgetSettings>),
          uid,
        };
      } catch {
        return null;
      }
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeSmartBudgetSettings(
  uid: string,
  onData: (settings: SmartBudgetSettings | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/budgetSettings/smart`;
  return onSnapshot(
    doc(db, 'users', uid, 'budgetSettings', 'smart'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({
        ...createDefaultSmartBudgetSettings(uid),
        ...(snap.data() as Partial<SmartBudgetSettings>),
        uid,
      });
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveSmartBudgetSettings(
  uid: string,
  payload: SmartBudgetSettingsInput,
  options?: { knownExists?: boolean }
): Promise<void> {
  const ref = doc(db, 'users', uid, 'budgetSettings', 'smart');
  const path = `users/${uid}/budgetSettings/smart`;
  const cleanPayload = sanitizeSmartPayload(payload);

  const exists = await resolveDocExistsWithFallback(ref, path, options?.knownExists);

  if (!exists) {
    try {
      await setDoc(ref, {
        uid,
        ...cleanPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  try {
    await updateDoc(ref, {
      ...cleanPayload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function applySmartBudgetLimitsToWorkspace(
  workspaceId: string,
  user: User,
  userName: string,
  limits: SmartBudgetCategoryAllocation[],
  existingBudgets: Budget[]
): Promise<{ createdCount: number; updatedCount: number }> {
  const enabledLimits = limits.filter(
    (item) => item.enabled && item.allocatedAmount > 0 && SCHEMA_LIMITS.idRegex.test(item.categoryId)
  );
  if (enabledLimits.length === 0) {
    return { createdCount: 0, updatedCount: 0 };
  }

  const batch = writeBatch(db);
  let createdCount = 0;
  let updatedCount = 0;
  let lastBudgetId = '';
  let totalAllocated = 0;

  for (const item of enabledLimits) {
    const cleanCatName =
      clampString(item.categoryName, SCHEMA_LIMITS.categoryNameMaxLength) || 'Kategori';
    const allocatedAmount = Math.max(0, roundIDR(item.allocatedAmount));
    totalAllocated += allocatedAmount;

    const existingActiveMonthly = existingBudgets.find(
      (b) => b.status === 'ACTIVE' && b.period === 'MONTHLY' && b.categoryId === item.categoryId
    );

    if (existingActiveMonthly) {
      batch.update(doc(db, 'workspaces', workspaceId, 'budgets', existingActiveMonthly.id), {
        categoryName: cleanCatName,
        period: 'MONTHLY',
        allocatedAmount,
        status: 'ACTIVE',
        updatedAt: serverTimestamp(),
      });
      updatedCount += 1;
      lastBudgetId = existingActiveMonthly.id;
    } else {
      const budgetId = generateSafeId('bdg');
      batch.set(doc(db, 'workspaces', workspaceId, 'budgets', budgetId), {
        id: budgetId,
        workspaceId,
        categoryId: item.categoryId,
        categoryName: cleanCatName,
        period: 'MONTHLY',
        allocatedAmount,
        status: 'ACTIVE',
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdCount += 1;
      lastBudgetId = budgetId;
    }
  }

  const logId = generateSafeId('log');
  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: 'SMART_BUDGET_APPLIED',
    module: 'BUDGETS',
    recordId: lastBudgetId || 'smart',
    summary: clampString(
      `Menerapkan Smart Budget untuk ${enabledLimits.length} kategori (${createdCount} baru, ${updatedCount} diperbarui) total ${formatIDR(totalAllocated)}.`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${workspaceId}/budgets`);
  }

  return { createdCount, updatedCount };
}
