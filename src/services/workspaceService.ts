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
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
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
  type AccountType,
  type ApprovalStatus,
  type Budget,
  type BudgetPeriod,
  type Category,
  type CategoryType,
  type FinancialAccount,
  type ThemeMode,
  type Transaction,
  type TransactionType,
  type UserProfile,
  type UserRole,
  type WorkspaceType,
} from '../types/finance';
import {
  computeBalanceDeltas,
  mergeAndDeduplicateTransactions,
  summarizeTransactionsForBulkClear,
} from '../utils/financialCalculations';
import { clampString, formatIDR, generateSafeId, getTodayISO, roundIDR } from '../utils/formatters';

export async function writeAuditLog(
  workspaceId: string,
  userId: string,
  userName: string,
  action: string,
  module: string,
  recordId: string,
  summary: string
): Promise<void> {
  const logId = generateSafeId('log');
  const path = `workspaces/${workspaceId}/auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
      id: logId,
      workspaceId,
      userId,
      userName: clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength),
      action: clampString(action, 60),
      module: clampString(module, 60),
      recordId: clampString(recordId, SCHEMA_LIMITS.idMaxLength),
      summary: clampString(summary, SCHEMA_LIMITS.auditSummaryMaxLength),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function ensureUserProfileAndWorkspace(
  user: User,
  preferredTheme: ThemeMode = 'light'
): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
  }

  if (existingSnap.exists()) {
    return existingSnap.data() as UserProfile;
  }

  const displayName = clampString(
    user.displayName || user.email?.split('@')[0] || 'Pengguna Finance Hub',
    SCHEMA_LIMITS.displayNameMaxLength
  );
  const email = clampString(user.email || 'pengguna@financehub.local', SCHEMA_LIMITS.emailMaxLength);
  const workspaceId = generateSafeId('ws');

  const batch = writeBatch(db);

  batch.set(doc(db, 'workspaces', workspaceId), {
    id: workspaceId,
    name: 'Keuangan Pribadi',
    type: 'PERSONAL' as WorkspaceType,
    description: 'Ruang kerja keuangan pribadi utama',
    currency: 'IDR',
    ownerId: user.uid,
    approvalThreshold: 0,
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'workspaces', workspaceId, 'members', user.uid), {
    userId: user.uid,
    workspaceId,
    displayName,
    role: 'OWNER' as UserRole,
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', user.uid, 'workspaceRefs', workspaceId), {
    workspaceId,
    userId: user.uid,
    name: 'Keuangan Pribadi',
    type: 'PERSONAL' as WorkspaceType,
    role: 'OWNER' as UserRole,
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const profileData: Record<string, unknown> = {
    uid: user.uid,
    displayName,
    defaultWorkspaceId: workspaceId,
    theme: preferredTheme,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (user.photoURL && user.photoURL.length <= SCHEMA_LIMITS.photoUrlMaxLength) {
    profileData.photoURL = user.photoURL;
  }

  batch.set(userRef, profileData);
  batch.set(privateRef, {
    uid: user.uid,
    email,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }

  await writeAuditLog(
    workspaceId,
    user.uid,
    displayName,
    'WORKSPACE_CREATED',
    'WORKSPACE',
    workspaceId,
    'Membuat ruang kerja Keuangan Pribadi secara otomatis saat pendaftaran.'
  );

  return {
    uid: user.uid,
    displayName,
    photoURL: typeof profileData.photoURL === 'string' ? profileData.photoURL : undefined,
    defaultWorkspaceId: workspaceId,
    theme: preferredTheme,
  };
}

export async function updateUserProfileData(
  uid: string,
  updates: {
    displayName?: string;
    photoURL?: string;
    defaultWorkspaceId?: string;
    theme?: ThemeMode;
    phone?: string;
  }
): Promise<void> {
  const profileUpdates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.displayName !== undefined) {
    const clean = clampString(updates.displayName, SCHEMA_LIMITS.displayNameMaxLength);
    if (!clean) throw new Error('Nama tampilan tidak boleh kosong.');
    profileUpdates.displayName = clean;
  }
  if (updates.photoURL !== undefined) {
    profileUpdates.photoURL = clampString(updates.photoURL, SCHEMA_LIMITS.photoUrlMaxLength);
  }
  if (updates.defaultWorkspaceId !== undefined) {
    profileUpdates.defaultWorkspaceId = clampString(updates.defaultWorkspaceId, SCHEMA_LIMITS.idMaxLength);
  }
  if (updates.theme !== undefined) {
    profileUpdates.theme = updates.theme;
  }

  try {
    await updateDoc(doc(db, 'users', uid), profileUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }

  if (updates.phone !== undefined) {
    try {
      await updateDoc(doc(db, 'users', uid, 'private', 'info'), {
        phone: clampString(updates.phone, SCHEMA_LIMITS.phoneMaxLength),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/private/info`);
    }
  }
}

export async function createWorkspaceRecord(
  user: User,
  userName: string,
  payload: {
    name: string;
    type: WorkspaceType;
    description?: string;
    approvalThreshold?: number;
  }
): Promise<string> {
  const cleanName = clampString(payload.name, SCHEMA_LIMITS.workspaceNameMaxLength);
  if (!cleanName) throw new Error('Nama ruang kerja wajib diisi.');

  const workspaceId = generateSafeId('ws');
  const cleanUserName = clampString(userName || user.displayName || 'Pemilik', SCHEMA_LIMITS.displayNameMaxLength);
  const threshold = Math.max(0, Number(payload.approvalThreshold) || 0);

  const wsData: Record<string, unknown> = {
    id: workspaceId,
    name: cleanName,
    type: payload.type,
    currency: 'IDR',
    ownerId: user.uid,
    approvalThreshold: threshold,
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (payload.description && payload.description.trim()) {
    wsData.description = clampString(payload.description, SCHEMA_LIMITS.workspaceDescriptionMaxLength);
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'workspaces', workspaceId), wsData);
  batch.set(doc(db, 'workspaces', workspaceId, 'members', user.uid), {
    userId: user.uid,
    workspaceId,
    displayName: cleanUserName,
    role: 'OWNER' as UserRole,
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', user.uid, 'workspaceRefs', workspaceId), {
    workspaceId,
    userId: user.uid,
    name: cleanName,
    type: payload.type,
    role: 'OWNER' as UserRole,
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}`);
  }

  await writeAuditLog(
    workspaceId,
    user.uid,
    cleanUserName,
    'WORKSPACE_CREATED',
    'WORKSPACE',
    workspaceId,
    `Membuat ruang kerja ${payload.type.toLowerCase()} "${cleanName}".`
  );

  return workspaceId;
}

export async function createFinancialAccount(
  workspaceId: string,
  user: User,
  userName: string,
  payload: {
    name: string;
    accountType: AccountType;
    institution?: string;
    initialBalance: number;
  }
): Promise<string> {
  const cleanName = clampString(payload.name, SCHEMA_LIMITS.accountNameMaxLength);
  if (!cleanName) throw new Error('Nama akun wajib diisi.');

  const accountId = generateSafeId('acc');
  const balance = Number.isFinite(payload.initialBalance) ? payload.initialBalance : 0;
  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');

  const data: Record<string, unknown> = {
    id: accountId,
    workspaceId,
    name: cleanName,
    accountType: payload.accountType,
    initialBalance: balance,
    currentBalance: balance,
    currency: 'IDR',
    ownerId: user.uid,
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (payload.institution && payload.institution.trim()) {
    data.institution = clampString(payload.institution, SCHEMA_LIMITS.institutionMaxLength);
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'workspaces', workspaceId, 'accounts', accountId), data);
  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: 'ACCOUNT_CREATED',
    module: 'ACCOUNTS',
    recordId: accountId,
    summary: clampString(
      `Menambahkan akun "${cleanName}" dengan saldo awal ${formatIDR(balance)}.`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/accounts/${accountId}`);
  }

  return accountId;
}

export async function updateFinancialAccountRecord(
  workspaceId: string,
  user: User,
  userName: string,
  account: FinancialAccount,
  updates: {
    name?: string;
    accountType?: AccountType;
    institution?: string;
    status?: 'ACTIVE' | 'ARCHIVED';
  }
): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.name !== undefined) {
    const cleanName = clampString(updates.name, SCHEMA_LIMITS.accountNameMaxLength);
    if (!cleanName) throw new Error('Nama akun wajib diisi.');
    payload.name = cleanName;
  }
  if (updates.accountType !== undefined) {
    payload.accountType = updates.accountType;
  }
  if (updates.institution !== undefined) {
    payload.institution = clampString(updates.institution, SCHEMA_LIMITS.institutionMaxLength);
  }
  if (updates.status !== undefined) {
    payload.status = updates.status;
  }

  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');
  const action =
    updates.status === 'ARCHIVED'
      ? 'ACCOUNT_ARCHIVED'
      : updates.status === 'ACTIVE' && account.status === 'ARCHIVED'
      ? 'ACCOUNT_RESTORED'
      : 'ACCOUNT_UPDATED';

  const batch = writeBatch(db);
  batch.update(doc(db, 'workspaces', workspaceId, 'accounts', account.id), payload);
  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action,
    module: 'ACCOUNTS',
    recordId: account.id,
    summary: clampString(
      `${action === 'ACCOUNT_ARCHIVED' ? 'Mengarsipkan' : action === 'ACCOUNT_RESTORED' ? 'Mengaktifkan kembali' : 'Memperbarui'} akun "${updates.name ?? account.name}".`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}/accounts/${account.id}`);
  }
}

export async function getAccountLinkedTransactions(
  workspaceId: string,
  accountId: string
): Promise<Transaction[]> {
  const txCol = collection(db, 'workspaces', workspaceId, 'transactions');
  try {
    const [primarySnap, targetSnap] = await Promise.all([
      getDocs(query(txCol, where('accountId', '==', accountId))),
      getDocs(query(txCol, where('toAccountId', '==', accountId))),
    ]);

    const txMap = new Map<string, Transaction>();
    for (const d of primarySnap.docs) {
      txMap.set(d.id, d.data() as Transaction);
    }
    for (const d of targetSnap.docs) {
      txMap.set(d.id, d.data() as Transaction);
    }
    return Array.from(txMap.values());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `workspaces/${workspaceId}/transactions`);
  }
}

export async function inspectFinancialAccountDeletion(
  workspaceId: string,
  accountId: string
): Promise<{
  linkedCount: number;
  approvedCount: number;
  transferPartnerCount: number;
}> {
  const linked = await getAccountLinkedTransactions(workspaceId, accountId);
  let approvedCount = 0;
  const partnerIds = new Set<string>();

  for (const tx of linked) {
    if (tx.approvalStatus === 'APPROVED') {
      approvedCount += 1;
      if (tx.type === 'TRANSFER') {
        if (tx.accountId && tx.accountId !== accountId) partnerIds.add(tx.accountId);
        if (tx.toAccountId && tx.toAccountId !== accountId) partnerIds.add(tx.toAccountId);
      }
    }
  }

  return {
    linkedCount: linked.length,
    approvedCount,
    transferPartnerCount: partnerIds.size,
  };
}

export async function deleteFinancialAccountRecord(
  workspaceId: string,
  user: User,
  userName: string,
  memberRole: UserRole,
  account: FinancialAccount,
  options?: { deleteLinkedTransactions?: boolean }
): Promise<{ deletedTransactionsCount: number }> {
  if (!['SUPER_ADMIN', 'OWNER', 'ADMIN', 'FINANCE'].includes(memberRole)) {
    throw new Error('Hanya Pemilik, Admin, atau Keuangan yang dapat menghapus akun keuangan.');
  }

  const linkedTxs = await getAccountLinkedTransactions(workspaceId, account.id);
  if (linkedTxs.length > 0 && !options?.deleteLinkedTransactions) {
    throw new Error(
      `Akun "${account.name}" masih memiliki ${linkedTxs.length} transaksi terkait. Centang persetujuan hapus transaksi terkait atau arsipkan akun.`
    );
  }

  const partnerDeltas = new Map<string, number>();
  for (const tx of linkedTxs) {
    if (tx.approvalStatus !== 'APPROVED') continue;
    const deltas = computeBalanceDeltas(tx);
    for (const [accId, val] of deltas.entries()) {
      if (accId !== account.id && val !== 0) {
        partnerDeltas.set(accId, (partnerDeltas.get(accId) ?? 0) - val);
      }
    }
  }

  const verifiedPartnerDeltas: Array<[string, number]> = [];
  for (const [partnerId, net] of partnerDeltas.entries()) {
    if (net === 0) continue;
    try {
      const partnerSnap = await getDoc(doc(db, 'workspaces', workspaceId, 'accounts', partnerId));
      if (partnerSnap.exists()) {
        verifiedPartnerDeltas.push([partnerId, net]);
      }
    } catch {
      // Skip partner adjustment if partner doc cannot be read/found
    }
  }

  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');
  const CHUNK_SIZE = 400;

  for (let i = 0; i < linkedTxs.length; i += CHUNK_SIZE) {
    const chunk = linkedTxs.slice(i, i + CHUNK_SIZE);
    const isLastChunk = i + CHUNK_SIZE >= linkedTxs.length;
    const batch = writeBatch(db);

    for (const tx of chunk) {
      batch.delete(doc(db, 'workspaces', workspaceId, 'transactions', tx.id));
    }

    if (isLastChunk) {
      for (const [partnerId, net] of verifiedPartnerDeltas) {
        batch.update(doc(db, 'workspaces', workspaceId, 'accounts', partnerId), {
          currentBalance: increment(net),
          updatedAt: serverTimestamp(),
        });
      }

      batch.delete(doc(db, 'workspaces', workspaceId, 'accounts', account.id));
      batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
        id: logId,
        workspaceId,
        userId: user.uid,
        userName: cleanUserName,
        action: 'ACCOUNT_DELETED',
        module: 'ACCOUNTS',
        recordId: account.id,
        summary: clampString(
          `Menghapus permanen akun "${account.name}"${
            linkedTxs.length > 0 ? ` beserta ${linkedTxs.length} transaksi terkait` : ''
          }.`,
          SCHEMA_LIMITS.auditSummaryMaxLength
        ),
        createdAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `workspaces/${workspaceId}/accounts/${account.id}`);
    }
  }

  if (linkedTxs.length === 0) {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'workspaces', workspaceId, 'accounts', account.id));
    batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
      id: logId,
      workspaceId,
      userId: user.uid,
      userName: cleanUserName,
      action: 'ACCOUNT_DELETED',
      module: 'ACCOUNTS',
      recordId: account.id,
      summary: clampString(
        `Menghapus permanen akun "${account.name}".`,
        SCHEMA_LIMITS.auditSummaryMaxLength
      ),
      createdAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `workspaces/${workspaceId}/accounts/${account.id}`);
    }
  }

  return { deletedTransactionsCount: linkedTxs.length };
}

export async function reconcileAccountBalanceRecord(
  workspaceId: string,
  user: User,
  userName: string,
  account: FinancialAccount,
  actualBalance: number,
  reason: string
): Promise<{
  adjusted: boolean;
  difference: number;
  beforeBalance: number;
  afterBalance: number;
}> {
  if (!Number.isFinite(actualBalance)) {
    throw new Error('Saldo aktual tidak valid.');
  }
  const cleanReason = clampString(reason || '', 140);
  if (cleanReason.length < 3) {
    throw new Error('Alasan penyesuaian saldo wajib diisi (minimal 3 karakter).');
  }

  const afterBalance = roundIDR(actualBalance);
  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const accountRef = doc(db, 'workspaces', workspaceId, 'accounts', account.id);
  const logId = generateSafeId('log');
  const logRef = doc(db, 'workspaces', workspaceId, 'auditLogs', logId);
  const txId = generateSafeId('tx');
  const txRef = doc(db, 'workspaces', workspaceId, 'transactions', txId);

  try {
    return await runTransaction(db, async (txRunner) => {
      const accountSnap = await txRunner.get(accountRef);
      if (!accountSnap.exists()) {
        throw new Error('Akun keuangan tidak ditemukan di database.');
      }
      const freshAccount = accountSnap.data() as FinancialAccount;
      if (freshAccount.status === 'ARCHIVED') {
        throw new Error('Akun yang diarsipkan tidak dapat direkonsiliasi.');
      }

      const beforeBalance = roundIDR(freshAccount.currentBalance);
      const diff = afterBalance - beforeBalance;

      if (diff === 0) {
        txRunner.set(logRef, {
          id: logId,
          workspaceId,
          userId: user.uid,
          userName: cleanUserName,
          action: 'ACCOUNT_RECONCILED',
          module: 'ACCOUNTS',
          recordId: account.id,
          summary: clampString(
            `Rekonsiliasi akun "${freshAccount.name}" cocok di saldo ${formatIDR(afterBalance)} (Alasan: ${cleanReason}).`,
            SCHEMA_LIMITS.auditSummaryMaxLength
          ),
          createdAt: serverTimestamp(),
        });
        return {
          adjusted: false,
          difference: 0,
          beforeBalance,
          afterBalance,
        };
      }

      const direction: 'INCREASE' | 'DECREASE' = diff > 0 ? 'INCREASE' : 'DECREASE';
      const cleanDesc = clampString(
        `Rekonsiliasi saldo ${freshAccount.name}: ${cleanReason}`,
        SCHEMA_LIMITS.transactionDescriptionMaxLength
      );

      txRunner.set(txRef, {
        id: txId,
        workspaceId,
        type: 'ADJUSTMENT' as TransactionType,
        adjustmentDirection: direction,
        beforeBalance,
        afterBalance,
        accountId: account.id,
        categoryName: 'Rekonsiliasi Saldo',
        description: cleanDesc,
        amount: Math.abs(diff),
        transactionDate: getTodayISO(),
        paymentMethod: 'Penyesuaian',
        referenceNumber: `REC-${txId.slice(-8).toUpperCase()}`,
        approvalStatus: 'APPROVED' as ApprovalStatus,
        approvedBy: user.uid,
        createdBy: user.uid,
        createdByName: cleanUserName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      txRunner.update(accountRef, {
        currentBalance: afterBalance,
        updatedAt: serverTimestamp(),
      });

      txRunner.set(logRef, {
        id: logId,
        workspaceId,
        userId: user.uid,
        userName: cleanUserName,
        action: 'ACCOUNT_RECONCILED',
        module: 'ACCOUNTS',
        recordId: account.id,
        summary: clampString(
          `Rekonsiliasi "${freshAccount.name}": ${formatIDR(beforeBalance)} → ${formatIDR(afterBalance)} (${
            diff > 0 ? '+' : ''
          }${formatIDR(diff)}, ${cleanReason}).`,
          SCHEMA_LIMITS.auditSummaryMaxLength
        ),
        createdAt: serverTimestamp(),
      });

      return {
        adjusted: true,
        difference: diff,
        beforeBalance,
        afterBalance,
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('{')) {
      throw error;
    }
    if (
      error instanceof Error &&
      (error.message.includes('Alasan penyesuaian') ||
        error.message.includes('Akun') ||
        error.message.includes('Saldo'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${workspaceId}/accounts/${account.id}`);
  }
}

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

export async function seedIndonesianDefaultCategories(
  workspaceId: string,
  user: User
): Promise<void> {
  const defaults: Array<{ name: string; type: CategoryType; icon: string; color: string }> = [
    { name: 'Gaji & Honor', type: 'INCOME', icon: '💼', color: '#16A36A' },
    { name: 'Pendapatan Usaha', type: 'INCOME', icon: '🏪', color: '#0D9488' },
    { name: 'Makanan & Minuman', type: 'EXPENSE', icon: '🍽️', color: '#EA580C' },
    { name: 'Transportasi', type: 'EXPENSE', icon: '🚗', color: '#2563EB' },
    { name: 'Hunian & Utilitas', type: 'EXPENSE', icon: '🏠', color: '#7C3AED' },
    { name: 'Operasional Bisnis', type: 'EXPENSE', icon: '⚙️', color: '#14213D' },
    { name: 'Kesehatan', type: 'EXPENSE', icon: '🩺', color: '#DC2626' },
    { name: 'Lainnya', type: 'EXPENSE', icon: '📦', color: '#64748B' },
  ];

  const batch = writeBatch(db);
  for (const item of defaults) {
    const catId = generateSafeId('cat');
    batch.set(doc(db, 'workspaces', workspaceId, 'categories', catId), {
      id: catId,
      workspaceId,
      name: item.name,
      type: item.type,
      icon: item.icon,
      color: item.color,
      isActive: true,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${workspaceId}/categories`);
  }
}

export async function createCategoryRecord(
  workspaceId: string,
  user: User,
  payload: { name: string; type: CategoryType; icon?: string; color?: string }
): Promise<string> {
  const cleanName = clampString(payload.name, SCHEMA_LIMITS.categoryNameMaxLength);
  if (!cleanName) throw new Error('Nama kategori wajib diisi.');

  const catId = generateSafeId('cat');
  const data: Record<string, unknown> = {
    id: catId,
    workspaceId,
    name: cleanName,
    type: payload.type,
    isActive: true,
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (payload.icon && payload.icon.trim()) {
    data.icon = clampString(payload.icon.trim(), SCHEMA_LIMITS.categoryIconMaxLength);
  }
  if (payload.color) {
    data.color = clampString(payload.color, 20);
  }

  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'categories', catId), data);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/categories/${catId}`);
  }
  return catId;
}

export async function updateCategoryRecord(
  workspaceId: string,
  user: User,
  userName: string,
  category: Category,
  updates: { name?: string; type?: CategoryType; icon?: string; color?: string; isActive?: boolean }
): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.name !== undefined) {
    const clean = clampString(updates.name, SCHEMA_LIMITS.categoryNameMaxLength);
    if (!clean) throw new Error('Nama kategori tidak boleh kosong.');
    payload.name = clean;
  }
  if (updates.type !== undefined) payload.type = updates.type;
  if (updates.icon !== undefined) {
    payload.icon = clampString(updates.icon.trim(), SCHEMA_LIMITS.categoryIconMaxLength);
  }
  if (updates.color !== undefined) payload.color = clampString(updates.color, 20);
  if (updates.isActive !== undefined) payload.isActive = updates.isActive;

  const logId = generateSafeId('log');
  const batch = writeBatch(db);
  batch.update(doc(db, 'workspaces', workspaceId, 'categories', category.id), payload);
  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength),
    action: updates.isActive === false ? 'CATEGORY_DEACTIVATED' : 'CATEGORY_UPDATED',
    module: 'CATEGORIES',
    recordId: category.id,
    summary: clampString(
      `${updates.isActive === false ? 'Menonaktifkan' : updates.isActive === true && !category.isActive ? 'Mengaktifkan' : 'Memperbarui'} kategori "${updates.name ?? category.name}".`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}/categories/${category.id}`);
  }
}

export async function inspectCategoryDeletion(
  workspaceId: string,
  categoryId: string
): Promise<{ linkedTransactionCount: number; linkedBudgetCount: number }> {
  try {
    const [txAgg, bdgAgg] = await Promise.all([
      getCountFromServer(
        query(
          collection(db, 'workspaces', workspaceId, 'transactions'),
          where('categoryId', '==', categoryId)
        )
      ),
      getCountFromServer(
        query(
          collection(db, 'workspaces', workspaceId, 'budgets'),
          where('categoryId', '==', categoryId)
        )
      ),
    ]);
    return {
      linkedTransactionCount: txAgg.data().count,
      linkedBudgetCount: bdgAgg.data().count,
    };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      `workspaces/${workspaceId}/categories/${categoryId}`
    );
  }
}

export async function deleteCategoryRecord(
  workspaceId: string,
  user: User,
  userName: string,
  memberRole: UserRole,
  category: Category
): Promise<{ deletedBudgetsCount: number }> {
  if (!['SUPER_ADMIN', 'OWNER', 'ADMIN', 'FINANCE'].includes(memberRole)) {
    throw new Error('Hanya Pemilik, Admin, atau Keuangan yang dapat menghapus kategori.');
  }

  let linkedBudgetsSnap;
  try {
    linkedBudgetsSnap = await getDocs(
      query(
        collection(db, 'workspaces', workspaceId, 'budgets'),
        where('categoryId', '==', category.id)
      )
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `workspaces/${workspaceId}/budgets`);
  }

  const deletedBudgetsCount = linkedBudgetsSnap.docs.length;
  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');
  const batch = writeBatch(db);

  for (const bdgDoc of linkedBudgetsSnap.docs) {
    batch.delete(bdgDoc.ref);
  }

  batch.delete(doc(db, 'workspaces', workspaceId, 'categories', category.id));
  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: 'CATEGORY_DELETED',
    module: 'CATEGORIES',
    recordId: category.id,
    summary: clampString(
      `Menghapus permanen kategori "${category.name}"${
        deletedBudgetsCount > 0 ? ` beserta ${deletedBudgetsCount} pos anggaran terkait` : ''
      }.`,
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
      `workspaces/${workspaceId}/categories/${category.id}`
    );
  }

  return { deletedBudgetsCount };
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
  }
): Promise<{ transactionId: string; approvalStatus: ApprovalStatus }> {
  const amount = roundIDR(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Nominal transaksi harus lebih dari Rp0.');
  }
  const cleanDescription = clampString(payload.description, SCHEMA_LIMITS.transactionDescriptionMaxLength);
  if (!cleanDescription) {
    throw new Error('Deskripsi transaksi wajib diisi.');
  }
  if (payload.type === 'TRANSFER') {
    if (!payload.toAccountId || payload.toAccountId === payload.accountId) {
      throw new Error('Pilih akun tujuan transfer yang berbeda dari akun asal.');
    }
  }

  const canAutoApprove =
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
    txData.referenceNumber = clampString(payload.referenceNumber, SCHEMA_LIMITS.referenceNumberMaxLength);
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
      `${cleanDescription} (${formatIDR(amount)} · ${approvalStatus === 'APPROVED' ? 'Disetujui' : 'Menunggu persetujuan'})`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${workspaceId}/transactions/${transactionId}`);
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
    throw new Error('Transaksi rekonsiliasi saldo tidak dapat diubah untuk menjaga integritas audit.');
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
    throw new Error('Nominal transaksi harus lebih dari Rp0.');
  }
  const cleanDescription = clampString(updates.description, SCHEMA_LIMITS.transactionDescriptionMaxLength);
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
    toAccountId: updates.type === 'TRANSFER' ? updates.toAccountId ?? '' : '',
    categoryId: updates.type !== 'TRANSFER' ? updates.categoryId ?? '' : '',
    categoryName:
      updates.type !== 'TRANSFER' && updates.categoryName
        ? clampString(updates.categoryName, SCHEMA_LIMITS.categoryNameMaxLength)
        : '',
    description: cleanDescription,
    amount,
    transactionDate: updates.transactionDate,
    paymentMethod: clampString(updates.paymentMethod ?? '', SCHEMA_LIMITS.paymentMethodMaxLength),
    referenceNumber: clampString(updates.referenceNumber ?? '', SCHEMA_LIMITS.referenceNumberMaxLength),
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
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}/transactions/${existingTx.id}`);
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
    throw new Error('Hanya Pemilik, Admin, atau Keuangan yang dapat menghapus transaksi disetujui.');
  }
  if (
    existingTx.approvalStatus === 'PENDING' &&
    existingTx.createdBy !== user.uid &&
    !isWsAdmin
  ) {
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
    handleFirestoreError(error, OperationType.DELETE, `workspaces/${workspaceId}/transactions/${existingTx.id}`);
  }
}

async function fetchAllWorkspaceTransactions(workspaceId: string): Promise<Transaction[]> {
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
    throw new Error('Hanya Pemilik, Admin, atau Keuangan yang dapat menghapus keseluruhan riwayat transaksi.');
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
        'Terdapat transaksi berstatus Menunggu Persetujuan milik anggota lain. Minta Admin atau Pemilik ruang kerja untuk menyetujui/menghapusnya terlebih dahulu.'
      );
    }
  }

  const revertBalances = options?.revertAccountBalances !== false;
  const summary = summarizeTransactionsForBulkClear(allTxs);
  const verifiedReversals: Array<[string, number]> = [];

  if (revertBalances) {
    for (const [accId, net] of summary.netReversalByAccount.entries()) {
      if (net === 0) continue;
      try {
        const accSnap = await getDoc(doc(db, 'workspaces', workspaceId, 'accounts', accId));
        if (accSnap.exists()) {
          verifiedReversals.push([accId, net]);
        }
      } catch {
        // Skip account if it was previously deleted or unreadable
      }
    }
  }

  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');
  const CHUNK_SIZE = 350;

  for (let i = 0; i < allTxs.length; i += CHUNK_SIZE) {
    const chunk = allTxs.slice(i, i + CHUNK_SIZE);
    const isLastChunk = i + CHUNK_SIZE >= allTxs.length;
    const batch = writeBatch(db);

    for (const tx of chunk) {
      batch.delete(doc(db, 'workspaces', workspaceId, 'transactions', tx.id));
    }

    if (isLastChunk) {
      for (const [accId, net] of verifiedReversals) {
        batch.update(doc(db, 'workspaces', workspaceId, 'accounts', accId), {
          currentBalance: increment(net),
          updatedAt: serverTimestamp(),
        });
      }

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
              ? `saldo ${verifiedReversals.length} akun dikembalikan`
              : 'saldo akun dipertahankan'
          }).`,
          SCHEMA_LIMITS.auditSummaryMaxLength
        ),
        createdAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `workspaces/${workspaceId}/transactions`);
    }
  }

  return {
    deletedCount: allTxs.length,
    revertedAccountsCount: verifiedReversals.length,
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
    updatePayload.rejectionReason = clampString(rejectionReason, SCHEMA_LIMITS.rejectionReasonMaxLength);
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
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}/transactions/${txRecord.id}`);
  }
}

export async function createBudgetRecord(
  workspaceId: string,
  user: User,
  userName: string,
  payload: {
    categoryId: string;
    categoryName: string;
    period: BudgetPeriod;
    allocatedAmount: number;
  }
): Promise<string> {
  const allocated = Number(payload.allocatedAmount);
  if (!Number.isFinite(allocated) || allocated < 0) {
    throw new Error('Alokasi anggaran tidak valid.');
  }
  const budgetId = generateSafeId('bdg');
  const cleanCatName = clampString(payload.categoryName, SCHEMA_LIMITS.categoryNameMaxLength);
  const logId = generateSafeId('log');
  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);

  const batch = writeBatch(db);
  batch.set(doc(db, 'workspaces', workspaceId, 'budgets', budgetId), {
    id: budgetId,
    workspaceId,
    categoryId: payload.categoryId,
    categoryName: cleanCatName,
    period: payload.period,
    allocatedAmount: allocated,
    status: 'ACTIVE',
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: 'BUDGET_CREATED',
    module: 'BUDGETS',
    recordId: budgetId,
    summary: clampString(
      `Menetapkan anggaran ${cleanCatName} sebesar ${formatIDR(allocated)}.`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/budgets/${budgetId}`);
  }

  return budgetId;
}

export async function updateBudgetRecord(
  workspaceId: string,
  user: User,
  userName: string,
  budget: {
    id: string;
    categoryName: string;
    period: BudgetPeriod;
    allocatedAmount: number;
    status: 'ACTIVE' | 'ARCHIVED';
  },
  updates: {
    period?: BudgetPeriod;
    allocatedAmount?: number;
    status?: 'ACTIVE' | 'ARCHIVED';
  }
): Promise<void> {
  const nextAllocated =
    updates.allocatedAmount !== undefined
      ? Number(updates.allocatedAmount)
      : budget.allocatedAmount;

  if (!Number.isFinite(nextAllocated) || nextAllocated < 0) {
    throw new Error('Alokasi anggaran tidak valid.');
  }

  const nextPeriod = updates.period ?? budget.period;
  const nextStatus = updates.status ?? budget.status;
  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');

  const isArchiving = budget.status !== 'ARCHIVED' && nextStatus === 'ARCHIVED';
  const isRestoring = budget.status === 'ARCHIVED' && nextStatus === 'ACTIVE';

  const batch = writeBatch(db);
  batch.update(doc(db, 'workspaces', workspaceId, 'budgets', budget.id), {
    categoryName: clampString(budget.categoryName, SCHEMA_LIMITS.categoryNameMaxLength),
    period: nextPeriod,
    allocatedAmount: nextAllocated,
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: isArchiving
      ? 'BUDGET_ARCHIVED'
      : isRestoring
      ? 'BUDGET_RESTORED'
      : 'BUDGET_UPDATED',
    module: 'BUDGETS',
    recordId: budget.id,
    summary: clampString(
      isArchiving
        ? `Mengarsipkan anggaran "${budget.categoryName}".`
        : isRestoring
        ? `Mengaktifkan kembali anggaran "${budget.categoryName}".`
        : `Memperbarui anggaran "${budget.categoryName}" menjadi ${formatIDR(nextAllocated)} (${nextPeriod === 'MONTHLY' ? 'Bulanan' : 'Tahunan'}).`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspaceId}/budgets/${budget.id}`);
  }
}

export async function deleteBudgetRecord(
  workspaceId: string,
  user: User,
  userName: string,
  memberRole: UserRole,
  budget: Budget
): Promise<void> {
  if (!['SUPER_ADMIN', 'OWNER', 'ADMIN', 'FINANCE'].includes(memberRole)) {
    throw new Error('Hanya Pemilik, Admin, atau Keuangan yang dapat menghapus anggaran.');
  }

  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');
  const batch = writeBatch(db);

  batch.delete(doc(db, 'workspaces', workspaceId, 'budgets', budget.id));
  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: 'BUDGET_DELETED',
    module: 'BUDGETS',
    recordId: budget.id,
    summary: clampString(
      `Menghapus permanen pos anggaran "${budget.categoryName}" (${formatIDR(budget.allocatedAmount)}).`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspaces/${workspaceId}/budgets/${budget.id}`);
  }
}

export function getWorkspaceCollectionsPaths(workspaceId: string) {
  return {
    accounts: collection(db, 'workspaces', workspaceId, 'accounts'),
    categories: collection(db, 'workspaces', workspaceId, 'categories'),
    transactions: collection(db, 'workspaces', workspaceId, 'transactions'),
    budgets: collection(db, 'workspaces', workspaceId, 'budgets'),
    members: collection(db, 'workspaces', workspaceId, 'members'),
    auditLogs: collection(db, 'workspaces', workspaceId, 'auditLogs'),
  };
}
