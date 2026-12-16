import {
  deleteDoc,
  deleteField,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  SCHEMA_LIMITS,
  type RecurringFrequency,
  type RecurringStatus,
  type RecurringTransaction,
  type UserRole,
} from '../types/finance';
import { clampString, formatIDR, generateSafeId, getTodayISO, roundIDR } from '../utils/formatters';
import { buildRecurringExecutionPlan } from '../utils/recurringUtils';
import { createTransactionRecord } from './workspaceService';

function assertCanManageFinance(role: UserRole): void {
  if (!['SUPER_ADMIN', 'OWNER', 'ADMIN', 'FINANCE'].includes(role)) {
    throw new Error(
      'Hanya Pemilik, Admin, atau Pengelola Keuangan yang dapat mengelola transaksi berulang.'
    );
  }
}

export interface CreateRecurringTransactionInput {
  title: string;
  type: 'EXPENSE' | 'INCOME' | 'TRANSFER';
  amount: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  categoryName?: string;
  paymentMethod?: string;
  frequency: RecurringFrequency;
  startDate: string;
  autoPost?: boolean;
  note?: string;
}

export async function createRecurringTransactionRecord(
  workspaceId: string,
  user: User,
  userName: string,
  role: UserRole,
  payload: CreateRecurringTransactionInput
): Promise<string> {
  assertCanManageFinance(role);

  const cleanTitle = clampString(payload.title, SCHEMA_LIMITS.recurringTitleMaxLength);
  if (!cleanTitle) {
    throw new Error('Judul transaksi berulang wajib diisi.');
  }
  const amount = Math.max(0, roundIDR(payload.amount));
  if (amount <= 0) {
    throw new Error('Nominal transaksi berulang harus lebih dari Rp 0.');
  }
  if (!payload.accountId || !SCHEMA_LIMITS.idRegex.test(payload.accountId)) {
    throw new Error('Pilih akun sumber yang valid.');
  }
  if (payload.type === 'TRANSFER') {
    if (
      !payload.toAccountId ||
      !SCHEMA_LIMITS.idRegex.test(payload.toAccountId) ||
      payload.toAccountId === payload.accountId
    ) {
      throw new Error('Transfer berulang memerlukan akun tujuan yang berbeda.');
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.startDate)) {
    throw new Error('Tanggal mulai harus berformat YYYY-MM-DD.');
  }

  const recurringId = generateSafeId('rec');
  const recRef = doc(db, 'workspaces', workspaceId, 'recurringTransactions', recurringId);
  const logId = generateSafeId('log');

  const data: Record<string, unknown> = {
    id: recurringId,
    workspaceId,
    title: cleanTitle,
    type: payload.type,
    amount,
    accountId: payload.accountId,
    frequency: payload.frequency,
    startDate: payload.startDate,
    nextRunDate: payload.startDate,
    status: 'ACTIVE' as RecurringStatus,
    autoPost: Boolean(payload.autoPost),
    createdBy: user.uid,
    createdByName: clampString(userName, SCHEMA_LIMITS.displayNameMaxLength) || 'Pengguna',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (payload.type === 'TRANSFER' && payload.toAccountId) {
    data.toAccountId = payload.toAccountId;
  }
  if (payload.type !== 'TRANSFER' && payload.categoryId) {
    data.categoryId = payload.categoryId;
    if (payload.categoryName) {
      data.categoryName = clampString(payload.categoryName, SCHEMA_LIMITS.categoryNameMaxLength);
    }
  }
  if (payload.paymentMethod?.trim()) {
    data.paymentMethod = clampString(payload.paymentMethod, SCHEMA_LIMITS.paymentMethodMaxLength);
  }
  if (payload.note?.trim()) {
    data.note = clampString(payload.note, SCHEMA_LIMITS.recurringNoteMaxLength);
  }

  const batch = writeBatch(db);
  batch.set(recRef, data);
  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: clampString(userName, SCHEMA_LIMITS.displayNameMaxLength) || 'Pengguna',
    action: 'RECURRING_CREATED',
    module: 'RECURRING',
    recordId: recurringId,
    summary: clampString(
      `Buat jadwal berulang "${cleanTitle}" (${formatIDR(amount)})`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return recurringId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, recRef.path);
  }
}

export async function updateRecurringTransactionRecord(
  workspaceId: string,
  user: User,
  role: UserRole,
  recurring: RecurringTransaction,
  updates: Partial<{
    title: string;
    type: 'EXPENSE' | 'INCOME' | 'TRANSFER';
    amount: number;
    accountId: string;
    toAccountId: string;
    categoryId: string;
    categoryName: string;
    paymentMethod: string;
    frequency: RecurringFrequency;
    nextRunDate: string;
    status: RecurringStatus;
    autoPost: boolean;
    note: string;
  }>
): Promise<void> {
  assertCanManageFinance(role);
  const recRef = doc(db, 'workspaces', workspaceId, 'recurringTransactions', recurring.id);

  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  const nextType = updates.type ?? recurring.type;
  const nextAccountId = updates.accountId ?? recurring.accountId;

  if (updates.title !== undefined) {
    const clean = clampString(updates.title, SCHEMA_LIMITS.recurringTitleMaxLength);
    if (!clean) throw new Error('Judul jadwal tidak boleh kosong.');
    payload.title = clean;
  }
  if (updates.type !== undefined) {
    payload.type = updates.type;
  }
  if (updates.amount !== undefined) {
    const cleanAmount = Math.max(0, roundIDR(updates.amount));
    if (cleanAmount <= 0) throw new Error('Nominal harus lebih dari Rp 0.');
    payload.amount = cleanAmount;
  }
  if (updates.accountId !== undefined) {
    if (!updates.accountId || !SCHEMA_LIMITS.idRegex.test(updates.accountId)) {
      throw new Error('Akun sumber wajib dipilih.');
    }
    payload.accountId = updates.accountId;
  }

  if (nextType === 'TRANSFER') {
    const nextTo = updates.toAccountId ?? recurring.toAccountId ?? '';
    if (!nextTo || nextTo === nextAccountId || !SCHEMA_LIMITS.idRegex.test(nextTo)) {
      throw new Error('Pilih akun tujuan yang berbeda untuk transfer berulang.');
    }
    payload.toAccountId = nextTo;
    payload.categoryId = deleteField();
    payload.categoryName = deleteField();
  } else {
    if (recurring.toAccountId || updates.toAccountId !== undefined) {
      payload.toAccountId = deleteField();
    }
    if (updates.categoryId !== undefined) {
      if (updates.categoryId) {
        payload.categoryId = updates.categoryId;
        if (updates.categoryName !== undefined) {
          payload.categoryName = clampString(
            updates.categoryName,
            SCHEMA_LIMITS.categoryNameMaxLength
          );
        }
      } else {
        payload.categoryId = deleteField();
        payload.categoryName = deleteField();
      }
    } else if (updates.categoryName !== undefined) {
      payload.categoryName = updates.categoryName
        ? clampString(updates.categoryName, SCHEMA_LIMITS.categoryNameMaxLength)
        : deleteField();
    }
  }

  if (updates.paymentMethod !== undefined) {
    const cleanMethod = clampString(updates.paymentMethod, SCHEMA_LIMITS.paymentMethodMaxLength);
    payload.paymentMethod = cleanMethod ? cleanMethod : deleteField();
  }
  if (updates.frequency !== undefined) {
    payload.frequency = updates.frequency;
  }
  if (updates.nextRunDate !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(updates.nextRunDate)) {
      throw new Error('Tanggal jatuh tempo berikutnya tidak valid.');
    }
    payload.nextRunDate = updates.nextRunDate;
  }
  if (updates.status !== undefined) {
    payload.status = updates.status;
  }
  if (updates.autoPost !== undefined) {
    payload.autoPost = Boolean(updates.autoPost);
  }
  if (updates.note !== undefined) {
    const cleanNote = clampString(updates.note, SCHEMA_LIMITS.recurringNoteMaxLength);
    payload.note = cleanNote ? cleanNote : deleteField();
  }

  try {
    await updateDoc(recRef, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, recRef.path);
  }
}

export async function deleteRecurringTransactionRecord(
  workspaceId: string,
  user: User,
  userName: string,
  role: UserRole,
  recurring: RecurringTransaction
): Promise<void> {
  assertCanManageFinance(role);
  const recRef = doc(db, 'workspaces', workspaceId, 'recurringTransactions', recurring.id);
  const logRef = doc(db, 'workspaces', workspaceId, 'auditLogs', generateSafeId('log'));

  try {
    await deleteDoc(recRef);
    await setDoc(logRef, {
      id: logRef.id,
      workspaceId,
      userId: user.uid,
      userName: clampString(userName, SCHEMA_LIMITS.displayNameMaxLength) || 'Pengguna',
      action: 'RECURRING_DELETED',
      module: 'RECURRING',
      recordId: recurring.id,
      summary: clampString(
        `Hapus jadwal berulang "${recurring.title}"`,
        SCHEMA_LIMITS.auditSummaryMaxLength
      ),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, recRef.path);
  }
}

export async function executeRecurringTransactionRecord(params: {
  workspaceId: string;
  user: User;
  userName: string;
  role: UserRole;
  approvalThreshold: number;
  recurring: RecurringTransaction;
  executionDateISO?: string;
}): Promise<{ transactionId: string; nextRunDate: string; executedDate: string }> {
  assertCanManageFinance(params.role);
  const todayISO = params.executionDateISO ?? getTodayISO();
  const planRes = buildRecurringExecutionPlan(params.recurring, todayISO);
  if (planRes.ok === false) {
    throw new Error(planRes.error);
  }

  const { plan } = planRes;
  const txRes = await createTransactionRecord(
    params.workspaceId,
    params.user,
    params.userName,
    params.role,
    params.approvalThreshold,
    plan.transactionPayload
  );

  const recRef = doc(
    db,
    'workspaces',
    params.workspaceId,
    'recurringTransactions',
    params.recurring.id
  );
  try {
    await updateDoc(recRef, {
      lastExecutedDate: plan.executedDate,
      nextRunDate: plan.nextRunDate,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, recRef.path);
  }

  return {
    transactionId: txRes.transactionId,
    nextRunDate: plan.nextRunDate,
    executedDate: plan.executedDate,
  };
}
