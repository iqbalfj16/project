import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  SCHEMA_LIMITS,
  type ApprovalStatus,
  type Transaction,
  type TransactionType,
  type UserRole,
} from '../types/finance';
import {
  buildBulkClearChunks,
  computeBalanceDeltas,
  mergeAndDeduplicateTransactions,
  summarizeTransactionsForBulkClear,
} from '../utils/financialCalculations';
import { clampString, formatIDR, generateSafeId, roundIDR } from '../utils/formatters';

export interface TransactionPageResult {
  items: Transaction[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export async function fetchTransactionsPage(
  workspaceId: string,
  options?: {
    pageSize?: number;
    cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
    dateFrom?: string;
    dateTo?: string;
  }
): Promise<TransactionPageResult> {
  const pageSize = Math.max(1, Math.min(200, options?.pageSize ?? 50));
  const constraints: QueryConstraint[] = [];

  if (options?.dateFrom) {
    constraints.push(where('transactionDate', '>=', options.dateFrom));
  }
  if (options?.dateTo) {
    constraints.push(where('transactionDate', '<=', options.dateTo));
  }
  constraints.push(orderBy('transactionDate', 'desc'));
  if (options?.cursorDoc) {
    constraints.push(startAfter(options.cursorDoc));
  }
  constraints.push(limit(pageSize + 1));

  const txCol = collection(db, 'workspaces', workspaceId, 'transactions');
  try {
    const snap = await getDocs(query(txCol, ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const slicedDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    return {
      items: slicedDocs.map((d) => d.data() as Transaction),
      lastDoc: slicedDocs[slicedDocs.length - 1] ?? null,
      hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `workspaces/${workspaceId}/transactions`);
  }
}

export async function fetchTransactionsInDateRange(
  workspaceId: string,
  startISO: string,
  endISO: string
): Promise<Transaction[]> {
  const collected: Transaction[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  let hasMore = true;
  let guardPages = 0;

  while (hasMore && guardPages < 40) {
    const page = await fetchTransactionsPage(workspaceId, {
      pageSize: 500,
      cursorDoc: cursor,
      dateFrom: startISO,
      dateTo: endISO,
    });
    collected.push(...page.items);
    cursor = page.lastDoc;
    hasMore = page.hasMore && Boolean(cursor);
    guardPages += 1;
  }

  return mergeAndDeduplicateTransactions(collected);
}

export async function fetchWorkspaceTransactionsCount(workspaceId: string): Promise<number> {
  const txCol = collection(db, 'workspaces', workspaceId, 'transactions');
  try {
    const agg = await getCountFromServer(txCol);
    return agg.data().count;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `workspaces/${workspaceId}/transactions`);
  }
}

export async function createTransactionRecord(
  workspaceId: string,
  user: User,
  userName: string,
  memberRole: UserRole,
  approvalThreshold: number,
  payload: {
    type: TransactionType;
    adjustmentDirection?: 'INCREASE' | 'DECREASE';
    accountId: string;
    toAccountId?: string;
    categoryId?: string;
    categoryName?: string;
    description: string;
    amount: number;
    transactionDate: string;
    paymentMethod?: string;
    referenceNumber?: string;
  },
  options?: {
    forcePending?: boolean;
  }
): Promise<{ transactionId: string; approvalStatus: ApprovalStatus }> {
  const amount = roundIDR(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Nominal transaksi harus lebih dari Rp 0.');
  }
  const cleanDescription = clampString(
    payload.description,
    SCHEMA_LIMITS.transactionDescriptionMaxLength
  );
  if (!cleanDescription) {
    throw new Error('Deskripsi transaksi wajib diisi.');
  }
  if (payload.type === 'TRANSFER') {
    if (!payload.toAccountId || payload.toAccountId === payload.accountId) {
      throw new Error('Pilih akun tujuan transfer yang berbeda dari akun asal.');
    }
  }

  const canAutoApprove =
    !options?.forcePending &&
    ['SUPER_ADMIN', 'OWNER', 'ADMIN', 'FINANCE'].includes(memberRole) &&
    (approvalThreshold <= 0 || payload.type !== 'EXPENSE' || amount <= approvalThreshold);

  const approvalStatus: ApprovalStatus = canAutoApprove ? 'APPROVED' : 'PENDING';
  const transactionId = generateSafeId('tx');
  const logId = generateSafeId('log');
  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);

  const txData: Record<string, unknown> = {
    id: transactionId,
    workspaceId,
    type: payload.type,
    accountId: payload.accountId,
    description: cleanDescription,
    amount,
    transactionDate: payload.transactionDate,
    approvalStatus,
    createdBy: user.uid,
    createdByName: cleanUserName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (payload.type === 'ADJUSTMENT' && payload.adjustmentDirection) {
    txData.adjustmentDirection = payload.adjustmentDirection;
  }
  if (payload.toAccountId && payload.type === 'TRANSFER') {
    txData.toAccountId = payload.toAccountId;
  }
  if (payload.categoryId) {
    txData.categoryId = payload.categoryId;
  }
  if (payload.categoryName) {
    txData.categoryName = clampString(payload.categoryName, SCHEMA_LIMITS.categoryNameMaxLength);
  }
  if (payload.paymentMethod) {
    txData.paymentMethod = clampString(payload.paymentMethod, SCHEMA_LIMITS.paymentMethodMaxLength);
  }
  if (payload.referenceNumber) {
    txData.referenceNumber = clampString(
      payload.referenceNumber,
      SCHEMA_LIMITS.referenceNumberMaxLength
    );
  }
  if (approvalStatus === 'APPROVED') {
    txData.approvedBy = user.uid;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'workspaces', workspaceId, 'transactions', transactionId), txData);

  if (approvalStatus === 'APPROVED') {
    const deltas = computeBalanceDeltas({
      type: payload.type,
      adjustmentDirection: payload.adjustmentDirection,
      accountId: payload.accountId,
      toAccountId: payload.toAccountId,
      amount,
    });
    for (const [accId, delta] of deltas.entries()) {
      if (delta !== 0) {
        batch.update(doc(db, 'workspaces', workspaceId, 'accounts', accId), {
          currentBalance: increment(delta),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: approvalStatus === 'APPROVED' ? 'TRANSACTION_CREATED' : 'TRANSACTION_SUBMITTED',
    module: 'TRANSACTIONS',
    recordId: transactionId,
    summary: clampString(
      `${cleanDescription} (${formatIDR(amount)} · ${approvalStatus === 'APPROVED' ? 'Disetujui' : 'Menunggu konfirmasi'})`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `workspaces/${workspaceId}/transactions/${transactionId}`
    );
  }

  return { transactionId, approvalStatus };
}

export async function updateTransactionRecord(
  workspaceId: string,
  user: User,
  userName: string,
  memberRole: UserRole,
  existingTx: Transaction,
  updates: {
    type: TransactionType;
    adjustmentDirection?: 'INCREASE' | 'DECREASE';
    accountId: string;
    toAccountId?: string;
    categoryId?: string;
    categoryName?: string;
    description: string;
    amount: number;
    transactionDate: string;
    paymentMethod?: string;
    referenceNumber?: string;
  }
): Promise<void> {
  if (existingTx.type === 'ADJUSTMENT') {
    throw new Error(
      'Transaksi rekonsiliasi saldo tidak dapat diubah untuk menjaga integritas audit.'
    );
  }
  if (existingTx.approvalStatus === 'REJECTED') {
    throw new Error('Transaksi yang sudah ditolak tidak dapat diedit.');
  }
  const isFinanceManager = ['SUPER_ADMIN', 'OWNER', 'ADMIN', 'FINANCE'].includes(memberRole);
  if (existingTx.approvalStatus === 'APPROVED' && !isFinanceManager) {
    throw new Error('Hanya Pemilik, Admin, atau Keuangan yang dapat mengubah transaksi disetujui.');
  }
  if (
    existingTx.approvalStatus === 'PENDING' &&
    existingTx.createdBy !== user.uid &&
    !isFinanceManager
  ) {
    throw new Error('Anda tidak memiliki izin untuk mengubah transaksi ini.');
  }

  const amount = roundIDR(updates.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Nominal transaksi harus lebih dari Rp 0.');
  }
  const cleanDescription = clampString(
    updates.description,
    SCHEMA_LIMITS.transactionDescriptionMaxLength
  );
  if (!cleanDescription) {
    throw new Error('Deskripsi transaksi wajib diisi.');
  }
  if (updates.type === 'TRANSFER') {
    if (!updates.toAccountId || updates.toAccountId === updates.accountId) {
      throw new Error('Pilih akun tujuan transfer yang berbeda dari akun asal.');
    }
  }

  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');

  const txUpdates: Record<string, unknown> = {
    type: updates.type,
    accountId: updates.accountId,
    toAccountId: updates.type === 'TRANSFER' ? (updates.toAccountId ?? '') : '',
    categoryId: updates.type !== 'TRANSFER' ? (updates.categoryId ?? '') : '',
    categoryName:
      updates.type !== 'TRANSFER' && updates.categoryName
        ? clampString(updates.categoryName, SCHEMA_LIMITS.categoryNameMaxLength)
        : '',
    description: cleanDescription,
    amount,
    transactionDate: updates.transactionDate,
    paymentMethod: clampString(updates.paymentMethod ?? '', SCHEMA_LIMITS.paymentMethodMaxLength),
    referenceNumber: clampString(
      updates.referenceNumber ?? '',
      SCHEMA_LIMITS.referenceNumberMaxLength
    ),
    updatedAt: serverTimestamp(),
  };

  if (updates.type === 'ADJUSTMENT' && updates.adjustmentDirection) {
    txUpdates.adjustmentDirection = updates.adjustmentDirection;
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'workspaces', workspaceId, 'transactions', existingTx.id), txUpdates);

  if (existingTx.approvalStatus === 'APPROVED') {
    const oldDeltas = computeBalanceDeltas(existingTx);
    const newDeltas = computeBalanceDeltas({
      type: updates.type,
      adjustmentDirection: updates.adjustmentDirection,
      accountId: updates.accountId,
      toAccountId: updates.toAccountId,
      amount,
    });

    const netDeltas = new Map<string, number>();
    for (const [accId, val] of oldDeltas.entries()) {
      netDeltas.set(accId, (netDeltas.get(accId) ?? 0) - val);
    }
    for (const [accId, val] of newDeltas.entries()) {
      netDeltas.set(accId, (netDeltas.get(accId) ?? 0) + val);
    }

    for (const [accId, net] of netDeltas.entries()) {
      if (net !== 0) {
        batch.update(doc(db, 'workspaces', workspaceId, 'accounts', accId), {
          currentBalance: increment(net),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: 'TRANSACTION_UPDATED',
    module: 'TRANSACTIONS',
    recordId: existingTx.id,
    summary: clampString(
      `Mengubah transaksi "${cleanDescription}" menjadi ${formatIDR(amount)}.`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `workspaces/${workspaceId}/transactions/${existingTx.id}`
    );
  }
}

export async function deleteTransactionRecord(
  workspaceId: string,
  user: User,
  userName: string,
  memberRole: UserRole,
  existingTx: Transaction
): Promise<void> {
  const isFinanceManager = ['SUPER_ADMIN', 'OWNER', 'ADMIN', 'FINANCE'].includes(memberRole);
  const isWsAdmin = ['SUPER_ADMIN', 'OWNER', 'ADMIN'].includes(memberRole);

  if (existingTx.approvalStatus === 'REJECTED') {
    throw new Error('Transaksi berstatus ditolak dikunci untuk integritas audit.');
  }
  if (existingTx.approvalStatus === 'APPROVED' && !isFinanceManager) {
    throw new Error(
      'Hanya Pemilik, Admin, atau Keuangan yang dapat menghapus transaksi disetujui.'
    );
  }
  if (existingTx.approvalStatus === 'PENDING' && existingTx.createdBy !== user.uid && !isWsAdmin) {
    throw new Error('Anda tidak memiliki izin untuk menghapus pengajuan transaksi ini.');
  }

  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');
  const batch = writeBatch(db);

  batch.delete(doc(db, 'workspaces', workspaceId, 'transactions', existingTx.id));

  if (existingTx.approvalStatus === 'APPROVED') {
    const oldDeltas = computeBalanceDeltas(existingTx);
    for (const [accId, val] of oldDeltas.entries()) {
      if (val !== 0) {
        batch.update(doc(db, 'workspaces', workspaceId, 'accounts', accId), {
          currentBalance: increment(-val),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: 'TRANSACTION_DELETED',
    module: 'TRANSACTIONS',
    recordId: existingTx.id,
    summary: clampString(
      `Menghapus transaksi "${existingTx.description}" (${formatIDR(existingTx.amount)}).`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `workspaces/${workspaceId}/transactions/${existingTx.id}`
    );
  }
}

export async function fetchAllWorkspaceTransactions(workspaceId: string): Promise<Transaction[]> {
  const txCol = collection(db, 'workspaces', workspaceId, 'transactions');
  const all: Transaction[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  const BATCH_FETCH_LIMIT = 400;

  while (true) {
    const constraints: QueryConstraint[] = cursor
      ? [orderBy('__name__'), startAfter(cursor), limit(BATCH_FETCH_LIMIT)]
      : [orderBy('__name__'), limit(BATCH_FETCH_LIMIT)];
    const q = query(txCol, ...constraints);

    let snap: QuerySnapshot<DocumentData>;
    try {
      snap = await getDocs(q);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `workspaces/${workspaceId}/transactions`);
    }

    if (snap.empty) break;
    for (const d of snap.docs) {
      all.push(d.data() as Transaction);
    }
    if (snap.docs.length < BATCH_FETCH_LIMIT) break;
    cursor = snap.docs[snap.docs.length - 1];
  }

  return mergeAndDeduplicateTransactions(all);
}

export async function inspectAllTransactionsDeletion(workspaceId: string): Promise<{
  totalCount: number;
  approvedCount: number;
  pendingCount: number;
  rejectedCount: number;
}> {
  const all = await fetchAllWorkspaceTransactions(workspaceId);
  const summary = summarizeTransactionsForBulkClear(all);
  return {
    totalCount: summary.totalCount,
    approvedCount: summary.approvedCount,
    pendingCount: summary.pendingCount,
    rejectedCount: summary.rejectedCount,
  };
}

export async function deleteAllTransactionsRecord(
  workspaceId: string,
  user: User,
  userName: string,
  memberRole: UserRole,
  options?: { revertAccountBalances?: boolean }
): Promise<{ deletedCount: number; revertedAccountsCount: number }> {
  const isFinanceManager = ['SUPER_ADMIN', 'OWNER', 'ADMIN', 'FINANCE'].includes(memberRole);
  const isWsAdmin = ['SUPER_ADMIN', 'OWNER', 'ADMIN'].includes(memberRole);

  if (!isFinanceManager) {
    throw new Error(
      'Hanya Pemilik, Admin, atau Keuangan yang dapat menghapus keseluruhan riwayat transaksi.'
    );
  }

  const allTxs = await fetchAllWorkspaceTransactions(workspaceId);
  if (allTxs.length === 0) {
    throw new Error('Belum ada riwayat transaksi yang dapat dihapus.');
  }

  if (!isWsAdmin) {
    const hasForeignPending = allTxs.some(
      (tx) => tx.approvalStatus === 'PENDING' && tx.createdBy !== user.uid
    );
    if (hasForeignPending) {
      throw new Error(
        'Terdapat transaksi berstatus Menunggu Konfirmasi milik anggota lain. Minta Admin atau Pemilik ruang kerja untuk memverifikasi/menghapusnya terlebih dahulu.'
      );
    }
  }

  const revertBalances = options?.revertAccountBalances !== false;
  const summary = summarizeTransactionsForBulkClear(allTxs);
  const existingAccountIds = new Set<string>();

  if (revertBalances) {
    for (const [accId, net] of summary.netReversalByAccount.entries()) {
      if (net === 0) continue;
      try {
        const accSnap = await getDoc(doc(db, 'workspaces', workspaceId, 'accounts', accId));
        if (accSnap.exists()) {
          existingAccountIds.add(accId);
        }
      } catch {
        // Skip account if it was previously deleted or unreadable
      }
    }
  }

  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');
  const chunks = buildBulkClearChunks(allTxs, existingAccountIds, 450);
  const revertedAccountIds = new Set<string>();
  let deletedCount = 0;

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    const isLastChunk = i === chunks.length - 1;
    const batch = writeBatch(db);

    for (const tx of chunk.transactions) {
      batch.delete(doc(db, 'workspaces', workspaceId, 'transactions', tx.id));
    }

    for (const [accId, net] of chunk.reversals) {
      batch.update(doc(db, 'workspaces', workspaceId, 'accounts', accId), {
        currentBalance: increment(net),
        updatedAt: serverTimestamp(),
      });
    }

    if (isLastChunk) {
      const totalRevertedAccounts = new Set<string>([
        ...revertedAccountIds,
        ...chunk.reversals.map(([accId]) => accId),
      ]).size;

      batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
        id: logId,
        workspaceId,
        userId: user.uid,
        userName: cleanUserName,
        action: 'TRANSACTIONS_CLEARED',
        module: 'TRANSACTIONS',
        recordId: workspaceId,
        summary: clampString(
          `Menghapus keseluruhan ${allTxs.length} riwayat transaksi (${
            revertBalances
              ? `saldo ${totalRevertedAccounts} akun dikembalikan secara atomik per batch`
              : 'saldo akun dipertahankan'
          }).`,
          SCHEMA_LIMITS.auditSummaryMaxLength
        ),
        createdAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      deletedCount += chunk.transactions.length;
      for (const [accId] of chunk.reversals) {
        revertedAccountIds.add(accId);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `workspaces/${workspaceId}/transactions`);
    }
  }

  return {
    deletedCount,
    revertedAccountsCount: revertedAccountIds.size,
  };
}

export async function processTransactionApproval(
  workspaceId: string,
  user: User,
  userName: string,
  txRecord: Transaction,
  decision: 'APPROVED' | 'REJECTED',
  rejectionReason?: string
): Promise<void> {
  if (txRecord.approvalStatus !== 'PENDING') {
    throw new Error('Transaksi ini sudah diproses sebelumnya.');
  }

  const cleanUserName = clampString(userName || 'Penyetuju', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');
  const batch = writeBatch(db);

  const updatePayload: Record<string, unknown> = {
    approvalStatus: decision,
    approvedBy: user.uid,
    updatedAt: serverTimestamp(),
  };
  if (decision === 'REJECTED' && rejectionReason) {
    updatePayload.rejectionReason = clampString(
      rejectionReason,
      SCHEMA_LIMITS.rejectionReasonMaxLength
    );
  }

  batch.update(doc(db, 'workspaces', workspaceId, 'transactions', txRecord.id), updatePayload);

  if (decision === 'APPROVED') {
    const deltas = computeBalanceDeltas(txRecord);
    for (const [accId, delta] of deltas.entries()) {
      if (delta !== 0) {
        batch.update(doc(db, 'workspaces', workspaceId, 'accounts', accId), {
          currentBalance: increment(delta),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: decision === 'APPROVED' ? 'EXPENSE_APPROVED' : 'EXPENSE_REJECTED',
    module: 'APPROVALS',
    recordId: txRecord.id,
    summary: clampString(
      `${decision === 'APPROVED' ? 'Menyetujui' : 'Menolak'} transaksi "${txRecord.description}" (${formatIDR(txRecord.amount)}).`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `workspaces/${workspaceId}/transactions/${txRecord.id}`
    );
  }
}
