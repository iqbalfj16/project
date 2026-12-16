import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  SCHEMA_LIMITS,
  type FinancialAccount,
  type GoalDeposit,
  type GoalIconKey,
  type GoalStatus,
  type GoalStorageMode,
  type SavingsGoal,
  type UserRole,
} from '../types/finance';
import { clampString, formatIDR, generateSafeId, getTodayISO, roundIDR } from '../utils/formatters';

function assertCanManageFinance(role: UserRole): void {
  if (!['SUPER_ADMIN', 'OWNER', 'ADMIN', 'FINANCE'].includes(role)) {
    throw new Error(
      'Hanya Pemilik, Admin, atau Pengelola Keuangan yang dapat mengelola target tabungan.'
    );
  }
}

export interface CreateSavingsGoalInput {
  name: string;
  iconKey: GoalIconKey;
  color: string;
  targetAmount: number;
  currentAmount?: number;
  monthlyPlanAmount?: number;
  storageMode: GoalStorageMode;
  linkedAccountId?: string;
  linkedAccountName?: string;
  targetDate?: string;
  note?: string;
}

export async function createSavingsGoalRecord(
  workspaceId: string,
  user: User,
  userName: string,
  role: UserRole,
  payload: CreateSavingsGoalInput
): Promise<string> {
  assertCanManageFinance(role);

  const cleanName = clampString(payload.name, SCHEMA_LIMITS.goalNameMaxLength);
  if (!cleanName) {
    throw new Error('Nama target tabungan wajib diisi.');
  }
  const targetAmount = Math.max(0, roundIDR(payload.targetAmount));
  if (targetAmount <= 0) {
    throw new Error('Nominal target tabungan harus lebih dari Rp 0.');
  }
  const currentAmount = Math.max(0, roundIDR(payload.currentAmount ?? 0));
  const monthlyPlanAmount = Math.max(0, roundIDR(payload.monthlyPlanAmount ?? 0));
  const storageMode: GoalStorageMode = payload.storageMode === 'WALLET' ? 'WALLET' : 'EXTERNAL';

  if (
    storageMode === 'WALLET' &&
    (!payload.linkedAccountId || !SCHEMA_LIMITS.idRegex.test(payload.linkedAccountId))
  ) {
    throw new Error('Pilih dompet/rekening Finance Hub tempat menyimpan tabungan.');
  }

  const goalId = generateSafeId('gol');
  const goalRef = doc(db, 'workspaces', workspaceId, 'goals', goalId);
  const logId = generateSafeId('log');
  const status: GoalStatus = currentAmount >= targetAmount ? 'COMPLETED' : 'ACTIVE';

  const docData: Record<string, unknown> = {
    id: goalId,
    workspaceId,
    name: cleanName,
    iconKey: payload.iconKey,
    color: clampString(payload.color || '#10B981', 20),
    targetAmount,
    currentAmount,
    monthlyPlanAmount,
    storageMode,
    depositCount: 0,
    status,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (storageMode === 'WALLET' && payload.linkedAccountId) {
    docData.linkedAccountId = clampString(payload.linkedAccountId, SCHEMA_LIMITS.idMaxLength);
    if (payload.linkedAccountName) {
      docData.linkedAccountName = clampString(
        payload.linkedAccountName,
        SCHEMA_LIMITS.accountNameMaxLength
      );
    }
  }
  if (payload.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.targetDate)) {
    docData.targetDate = payload.targetDate;
  }
  if (payload.note?.trim()) {
    docData.note = clampString(payload.note, SCHEMA_LIMITS.goalNoteMaxLength);
  }

  const batch = writeBatch(db);
  batch.set(goalRef, docData);
  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength),
    action: 'GOAL_CREATED',
    module: 'GOALS',
    recordId: goalId,
    summary: clampString(
      `Membuat target tabungan "${cleanName}" sebesar ${formatIDR(targetAmount)}.`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/goals/${goalId}`);
  }
  return goalId;
}

export async function updateSavingsGoalRecord(
  workspaceId: string,
  user: User,
  userName: string,
  role: UserRole,
  goal: SavingsGoal,
  updates: Partial<{
    name: string;
    iconKey: GoalIconKey;
    color: string;
    targetAmount: number;
    currentAmount: number;
    monthlyPlanAmount: number;
    storageMode: GoalStorageMode;
    linkedAccountId: string;
    linkedAccountName: string;
    targetDate: string;
    note: string;
    status: GoalStatus;
  }>
): Promise<void> {
  assertCanManageFinance(role);

  const nextName =
    updates.name !== undefined
      ? clampString(updates.name, SCHEMA_LIMITS.goalNameMaxLength)
      : goal.name;
  if (!nextName) {
    throw new Error('Nama target tabungan wajib diisi.');
  }

  const nextTarget =
    updates.targetAmount !== undefined
      ? Math.max(1, roundIDR(updates.targetAmount))
      : goal.targetAmount;
  const nextCurrent =
    updates.currentAmount !== undefined
      ? Math.max(0, roundIDR(updates.currentAmount))
      : goal.currentAmount;
  const nextStorageMode: GoalStorageMode = updates.storageMode ?? goal.storageMode;
  const nextLinkedId =
    nextStorageMode === 'WALLET' ? (updates.linkedAccountId ?? goal.linkedAccountId ?? '') : '';
  const nextLinkedName =
    nextStorageMode === 'WALLET' ? (updates.linkedAccountName ?? goal.linkedAccountName ?? '') : '';

  if (
    nextStorageMode === 'WALLET' &&
    (!nextLinkedId || !SCHEMA_LIMITS.idRegex.test(nextLinkedId))
  ) {
    throw new Error('Pilih dompet/rekening Finance Hub untuk mode penyimpanan Dompet di App.');
  }

  const nextStatus: GoalStatus =
    updates.status ??
    (goal.status === 'ARCHIVED' ? 'ARCHIVED' : nextCurrent >= nextTarget ? 'COMPLETED' : 'ACTIVE');

  const updatePayload: Record<string, unknown> = {
    name: nextName,
    iconKey: updates.iconKey ?? goal.iconKey,
    color: clampString(updates.color ?? goal.color, 20),
    targetAmount: nextTarget,
    currentAmount: nextCurrent,
    monthlyPlanAmount:
      updates.monthlyPlanAmount !== undefined
        ? Math.max(0, roundIDR(updates.monthlyPlanAmount))
        : goal.monthlyPlanAmount,
    storageMode: nextStorageMode,
    linkedAccountId: nextLinkedId,
    linkedAccountName: clampString(nextLinkedName, SCHEMA_LIMITS.accountNameMaxLength),
    targetDate:
      updates.targetDate !== undefined
        ? /^\d{4}-\d{2}-\d{2}$/.test(updates.targetDate)
          ? updates.targetDate
          : ''
        : (goal.targetDate ?? ''),
    note: clampString(updates.note ?? goal.note ?? '', SCHEMA_LIMITS.goalNoteMaxLength),
    status: nextStatus,
    updatedAt: serverTimestamp(),
  };

  const goalRef = doc(db, 'workspaces', workspaceId, 'goals', goal.id);
  const logId = generateSafeId('log');
  const batch = writeBatch(db);
  batch.update(goalRef, updatePayload);
  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength),
    action: 'GOAL_UPDATED',
    module: 'GOALS',
    recordId: goal.id,
    summary: clampString(
      `Memperbarui target tabungan "${nextName}" (target ${formatIDR(nextTarget)}, terkumpul ${formatIDR(nextCurrent)}).`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}/goals/${goal.id}`);
  }
}

export async function fetchGoalDepositsList(
  workspaceId: string,
  goalId: string
): Promise<GoalDeposit[]> {
  const path = `workspaces/${workspaceId}/goals/${goalId}/deposits`;
  try {
    const q = query(
      collection(db, 'workspaces', workspaceId, 'goals', goalId, 'deposits'),
      orderBy('depositDate', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as GoalDeposit);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createGoalDepositRecord(
  workspaceId: string,
  user: User,
  userName: string,
  role: UserRole,
  goal: SavingsGoal,
  payload: {
    amount: number;
    depositDate?: string;
    sourceAccountId?: string;
    sourceAccountName?: string;
    note?: string;
  }
): Promise<string> {
  assertCanManageFinance(role);

  const amount = Math.max(0, roundIDR(payload.amount));
  if (amount <= 0) {
    throw new Error('Nominal setoran tabungan harus lebih dari Rp 0.');
  }

  const depositDate =
    payload.depositDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.depositDate)
      ? payload.depositDate
      : getTodayISO();

  const depositId = generateSafeId('dep');
  const goalRef = doc(db, 'workspaces', workspaceId, 'goals', goal.id);
  const depositRef = doc(db, 'workspaces', workspaceId, 'goals', goal.id, 'deposits', depositId);
  const logId = generateSafeId('log');
  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);

  const shouldCreateWalletTransfer =
    goal.storageMode === 'WALLET' &&
    Boolean(goal.linkedAccountId) &&
    Boolean(payload.sourceAccountId) &&
    payload.sourceAccountId !== goal.linkedAccountId;

  const txId = shouldCreateWalletTransfer ? generateSafeId('tx') : undefined;

  try {
    await runTransaction(db, async (tx) => {
      const goalSnap = await tx.get(goalRef);
      if (!goalSnap.exists()) {
        throw new Error('Target tabungan tidak ditemukan.');
      }
      const liveGoal = goalSnap.data() as SavingsGoal;

      let sourceAccData: FinancialAccount | null = null;
      let destAccData: FinancialAccount | null = null;
      const sourceRef =
        shouldCreateWalletTransfer && payload.sourceAccountId
          ? doc(db, 'workspaces', workspaceId, 'accounts', payload.sourceAccountId)
          : null;
      const destRef =
        shouldCreateWalletTransfer && liveGoal.linkedAccountId
          ? doc(db, 'workspaces', workspaceId, 'accounts', liveGoal.linkedAccountId)
          : null;

      if (sourceRef && destRef) {
        const [srcSnap, dstSnap] = await Promise.all([tx.get(sourceRef), tx.get(destRef)]);
        if (!srcSnap.exists() || !dstSnap.exists()) {
          throw new Error('Akun sumber atau akun tujuan tabungan tidak ditemukan.');
        }
        sourceAccData = srcSnap.data() as FinancialAccount;
        destAccData = dstSnap.data() as FinancialAccount;
      }

      const nextCurrent = roundIDR(Number(liveGoal.currentAmount || 0) + amount);
      const nextCount = Number(liveGoal.depositCount || 0) + 1;
      const nextStatus: GoalStatus =
        liveGoal.status === 'ARCHIVED'
          ? 'ARCHIVED'
          : nextCurrent >= Number(liveGoal.targetAmount || 0)
            ? 'COMPLETED'
            : 'ACTIVE';

      tx.update(goalRef, {
        currentAmount: nextCurrent,
        depositCount: nextCount,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      const depositDoc: Record<string, unknown> = {
        id: depositId,
        workspaceId,
        goalId: goal.id,
        amount,
        depositDate,
        createdBy: user.uid,
        createdByName: cleanUserName,
        createdAt: serverTimestamp(),
      };
      if (payload.sourceAccountId) {
        depositDoc.sourceAccountId = clampString(
          payload.sourceAccountId,
          SCHEMA_LIMITS.idMaxLength
        );
      }
      if (payload.sourceAccountName) {
        depositDoc.sourceAccountName = clampString(
          payload.sourceAccountName,
          SCHEMA_LIMITS.accountNameMaxLength
        );
      }
      if (txId) {
        depositDoc.transactionId = txId;
      }
      if (payload.note?.trim()) {
        depositDoc.note = clampString(payload.note, SCHEMA_LIMITS.goalNoteMaxLength);
      }
      tx.set(depositRef, depositDoc);

      if (txId && sourceRef && destRef && sourceAccData && destAccData) {
        tx.update(sourceRef, {
          currentBalance: roundIDR(Number(sourceAccData.currentBalance || 0) - amount),
          updatedAt: serverTimestamp(),
        });
        tx.update(destRef, {
          currentBalance: roundIDR(Number(destAccData.currentBalance || 0) + amount),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'workspaces', workspaceId, 'transactions', txId), {
          id: txId,
          workspaceId,
          type: 'TRANSFER',
          accountId: sourceAccData.id,
          toAccountId: destAccData.id,
          description: clampString(
            `Setoran Target: ${liveGoal.name}`,
            SCHEMA_LIMITS.transactionDescriptionMaxLength
          ),
          amount,
          transactionDate: depositDate,
          paymentMethod: 'Transfer Internal',
          approvalStatus: 'APPROVED',
          approvedBy: user.uid,
          createdBy: user.uid,
          createdByName: cleanUserName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
        id: logId,
        workspaceId,
        userId: user.uid,
        userName: cleanUserName,
        action: 'GOAL_DEPOSIT_ADDED',
        module: 'GOALS',
        recordId: goal.id,
        summary: clampString(
          `Setoran ${formatIDR(amount)} untuk target "${liveGoal.name}".`,
          SCHEMA_LIMITS.auditSummaryMaxLength
        ),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `workspaces/${workspaceId}/goals/${goal.id}/deposits/${depositId}`
    );
  }

  return depositId;
}

export async function deleteGoalDepositRecord(
  workspaceId: string,
  user: User,
  userName: string,
  role: UserRole,
  goal: SavingsGoal,
  deposit: GoalDeposit
): Promise<void> {
  assertCanManageFinance(role);

  const goalRef = doc(db, 'workspaces', workspaceId, 'goals', goal.id);
  const depositRef = doc(db, 'workspaces', workspaceId, 'goals', goal.id, 'deposits', deposit.id);
  const logId = generateSafeId('log');
  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);

  try {
    await runTransaction(db, async (tx) => {
      const goalSnap = await tx.get(goalRef);
      if (!goalSnap.exists()) {
        throw new Error('Target tabungan tidak ditemukan.');
      }
      const liveGoal = goalSnap.data() as SavingsGoal;

      const linkedTxRef = deposit.transactionId
        ? doc(db, 'workspaces', workspaceId, 'transactions', deposit.transactionId)
        : null;
      const linkedTxSnap = linkedTxRef ? await tx.get(linkedTxRef) : null;

      let srcRef = null;
      let dstRef = null;
      let srcBal = 0;
      let dstBal = 0;
      let linkedAmount = 0;

      if (linkedTxSnap && linkedTxSnap.exists()) {
        const txData = linkedTxSnap.data() as {
          accountId: string;
          toAccountId?: string;
          amount: number;
          approvalStatus: string;
        };
        if (txData.approvalStatus === 'APPROVED' && txData.accountId && txData.toAccountId) {
          srcRef = doc(db, 'workspaces', workspaceId, 'accounts', txData.accountId);
          dstRef = doc(db, 'workspaces', workspaceId, 'accounts', txData.toAccountId);
          const [sSnap, dSnap] = await Promise.all([tx.get(srcRef), tx.get(dstRef)]);
          if (sSnap.exists() && dSnap.exists()) {
            srcBal = Number((sSnap.data() as FinancialAccount).currentBalance || 0);
            dstBal = Number((dSnap.data() as FinancialAccount).currentBalance || 0);
            linkedAmount = roundIDR(txData.amount);
          } else {
            srcRef = null;
            dstRef = null;
          }
        }
      }

      const nextCurrent = Math.max(
        0,
        roundIDR(Number(liveGoal.currentAmount || 0) - Number(deposit.amount || 0))
      );
      const nextCount = Math.max(0, Number(liveGoal.depositCount || 0) - 1);
      const nextStatus: GoalStatus =
        liveGoal.status === 'ARCHIVED'
          ? 'ARCHIVED'
          : nextCurrent >= Number(liveGoal.targetAmount || 0)
            ? 'COMPLETED'
            : 'ACTIVE';

      tx.update(goalRef, {
        currentAmount: nextCurrent,
        depositCount: nextCount,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      tx.delete(depositRef);

      if (linkedTxRef && linkedTxSnap?.exists()) {
        tx.delete(linkedTxRef);
      }
      if (srcRef && dstRef && linkedAmount > 0) {
        tx.update(srcRef, {
          currentBalance: roundIDR(srcBal + linkedAmount),
          updatedAt: serverTimestamp(),
        });
        tx.update(dstRef, {
          currentBalance: roundIDR(dstBal - linkedAmount),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
        id: logId,
        workspaceId,
        userId: user.uid,
        userName: cleanUserName,
        action: 'GOAL_DEPOSIT_DELETED',
        module: 'GOALS',
        recordId: goal.id,
        summary: clampString(
          `Membatalkan setoran ${formatIDR(deposit.amount)} pada target "${liveGoal.name}".`,
          SCHEMA_LIMITS.auditSummaryMaxLength
        ),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `workspaces/${workspaceId}/goals/${goal.id}/deposits/${deposit.id}`
    );
  }
}

export async function deleteSavingsGoalRecord(
  workspaceId: string,
  user: User,
  userName: string,
  role: UserRole,
  goal: SavingsGoal
): Promise<void> {
  assertCanManageFinance(role);

  try {
    const depSnap = await getDocs(
      collection(db, 'workspaces', workspaceId, 'goals', goal.id, 'deposits')
    );

    const docsToDelete = [...depSnap.docs];
    while (docsToDelete.length > 0) {
      const batch = writeBatch(db);
      const chunk = docsToDelete.splice(0, 400);
      for (const d of chunk) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }

    const finalBatch = writeBatch(db);
    finalBatch.delete(doc(db, 'workspaces', workspaceId, 'goals', goal.id));
    const logId = generateSafeId('log');
    finalBatch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
      id: logId,
      workspaceId,
      userId: user.uid,
      userName: clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength),
      action: 'GOAL_DELETED',
      module: 'GOALS',
      recordId: goal.id,
      summary: clampString(
        `Menghapus target tabungan "${goal.name}".`,
        SCHEMA_LIMITS.auditSummaryMaxLength
      ),
      createdAt: serverTimestamp(),
    });
    await finalBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspaces/${workspaceId}/goals/${goal.id}`);
  }
}
