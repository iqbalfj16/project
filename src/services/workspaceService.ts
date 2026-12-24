import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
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
  type Workspace,
  type WorkspaceType,
} from '../types/finance';
import { computeBalanceDeltas } from '../utils/financialCalculations';
import { clampString, formatIDR, generateSafeId, getTodayISO, roundIDR } from '../utils/formatters';

export {
  createTransactionRecord,
  deleteAllTransactionsRecord,
  deleteTransactionRecord,
  fetchAllWorkspaceTransactions,
  fetchTransactionsInDateRange,
  fetchTransactionsPage,
  fetchWorkspaceTransactionsCount,
  inspectAllTransactionsDeletion,
  processTransactionApproval,
  updateTransactionRecord,
  type TransactionPageResult,
} from './transactionService';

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

export async function deleteAuditLogRecord(
  workspaceId: string,
  memberRole: UserRole,
  logId: string
): Promise<void> {
  if (!['SUPER_ADMIN', 'OWNER', 'ADMIN'].includes(memberRole)) {
    throw new Error('Hanya Pemilik atau Admin ruang kerja yang dapat menghapus jejak audit.');
  }
  const cleanLogId = clampString(logId, SCHEMA_LIMITS.idMaxLength);
  if (!cleanLogId) {
    throw new Error('ID catatan audit tidak valid.');
  }

  const path = `workspaces/${workspaceId}/auditLogs/${cleanLogId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'auditLogs', cleanLogId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function inspectAllAuditLogsDeletion(
  workspaceId: string
): Promise<{ totalCount: number }> {
  const path = `workspaces/${workspaceId}/auditLogs`;
  try {
    const snap = await getCountFromServer(collection(db, 'workspaces', workspaceId, 'auditLogs'));
    return { totalCount: snap.data().count };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteAllAuditLogsRecord(
  workspaceId: string,
  memberRole: UserRole
): Promise<{ deletedCount: number }> {
  if (!['SUPER_ADMIN', 'OWNER', 'ADMIN'].includes(memberRole)) {
    throw new Error(
      'Hanya Pemilik atau Admin ruang kerja yang dapat menghapus keseluruhan jejak audit.'
    );
  }

  const path = `workspaces/${workspaceId}/auditLogs`;
  const auditCol = collection(db, 'workspaces', workspaceId, 'auditLogs');
  const CHUNK_LIMIT = 400;
  let deletedCount = 0;

  while (true) {
    let snap;
    try {
      snap = await getDocs(query(auditCol, limit(CHUNK_LIMIT)));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }

    if (snap.empty) break;

    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }

    deletedCount += snap.docs.length;
    if (snap.docs.length < CHUNK_LIMIT) break;
  }

  return { deletedCount };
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
  const email = clampString(
    user.email || 'pengguna@financehub.local',
    SCHEMA_LIMITS.emailMaxLength
  );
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

  try {
    await seedStarterPersonalWalletAndCategories(workspaceId, user);
  } catch {
    // Non-fatal if starter wallet/category seeding fails offline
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
    profileUpdates.defaultWorkspaceId = clampString(
      updates.defaultWorkspaceId,
      SCHEMA_LIMITS.idMaxLength
    );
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
  const cleanUserName = clampString(
    userName || user.displayName || 'Pemilik',
    SCHEMA_LIMITS.displayNameMaxLength
  );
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
    wsData.description = clampString(
      payload.description,
      SCHEMA_LIMITS.workspaceDescriptionMaxLength
    );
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

  try {
    if (payload.type === 'PERSONAL') {
      await seedStarterPersonalWalletAndCategories(workspaceId, user);
    } else {
      await seedIndonesianDefaultCategories(workspaceId, user);
    }
  } catch {
    // Non-fatal if starter seeding fails offline
  }

  try {
    await writeAuditLog(
      workspaceId,
      user.uid,
      cleanUserName,
      'WORKSPACE_CREATED',
      'WORKSPACE',
      workspaceId,
      `Membuat ruang kerja ${payload.type.toLowerCase()} "${cleanName}".`
    );
  } catch {
    // Non-fatal
  }

  return workspaceId;
}

export async function updateWorkspaceRecord(
  workspace: Workspace,
  user: User,
  userName: string,
  memberRole: UserRole,
  updates: {
    name?: string;
    description?: string;
    approvalThreshold?: number;
  }
): Promise<void> {
  if (!['SUPER_ADMIN', 'OWNER'].includes(memberRole)) {
    throw new Error('Hanya Pemilik atau Super Admin ruang kerja yang dapat mengubah pengaturan.');
  }
  if (workspace.status === 'ARCHIVED') {
    throw new Error('Ruang kerja yang diarsipkan tidak dapat diubah.');
  }

  const nextName =
    updates.name !== undefined
      ? clampString(updates.name, SCHEMA_LIMITS.workspaceNameMaxLength)
      : workspace.name;
  if (!nextName) {
    throw new Error('Nama ruang kerja wajib diisi.');
  }

  const nextThreshold =
    updates.approvalThreshold !== undefined
      ? Math.max(0, roundIDR(updates.approvalThreshold))
      : workspace.approvalThreshold;

  const payload: Record<string, unknown> = {
    name: nextName,
    approvalThreshold: nextThreshold,
    updatedAt: serverTimestamp(),
  };

  if (updates.description !== undefined) {
    const cleanDesc = clampString(updates.description, SCHEMA_LIMITS.workspaceDescriptionMaxLength);
    payload.description = cleanDesc ? cleanDesc : deleteField();
  }

  const wsRef = doc(db, 'workspaces', workspace.id);
  try {
    await updateDoc(wsRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${workspace.id}`);
  }

  if (nextName !== workspace.name) {
    try {
      await updateDoc(doc(db, 'users', user.uid, 'workspaceRefs', workspace.id), {
        name: nextName,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if ref sync skipped
    }
  }

  try {
    await writeAuditLog(
      workspace.id,
      user.uid,
      clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength),
      'WORKSPACE_UPDATED',
      'WORKSPACE',
      workspace.id,
      `Memperbarui pengaturan ruang kerja "${nextName}" (batas konfirmasi ${formatIDR(nextThreshold)}).`
    );
  } catch {
    // Non-fatal
  }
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
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `workspaces/${workspaceId}/accounts/${accountId}`
    );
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
    currentBalance?: number;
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
  let balanceChanged = false;
  let nextBalanceValue = account.currentBalance;
  if (updates.currentBalance !== undefined && Number.isFinite(updates.currentBalance)) {
    const roundedBalance = roundIDR(updates.currentBalance);
    if (roundedBalance !== roundIDR(account.currentBalance)) {
      payload.currentBalance = roundedBalance;
      balanceChanged = true;
      nextBalanceValue = roundedBalance;
    }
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

  const summarySuffix = balanceChanged
    ? ` (saldo diperbarui ke ${formatIDR(nextBalanceValue)})`
    : '';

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
      `${action === 'ACCOUNT_ARCHIVED' ? 'Mengarsipkan' : action === 'ACCOUNT_RESTORED' ? 'Mengaktifkan kembali' : 'Memperbarui'} akun "${updates.name ?? account.name}"${summarySuffix}.`,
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
      `workspaces/${workspaceId}/accounts/${account.id}`
    );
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
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `workspaces/${workspaceId}/accounts/${account.id}`
      );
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
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `workspaces/${workspaceId}/accounts/${account.id}`
      );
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
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `workspaces/${workspaceId}/accounts/${account.id}`
    );
  }
}

const DEFAULT_INDONESIAN_CATEGORIES: Array<{
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
}> = [
  // Pemasukan
  { name: 'Gaji & Honor', type: 'INCOME', icon: '💼', color: '#16A36A' },
  { name: 'Pendapatan Usaha', type: 'INCOME', icon: '🏪', color: '#0D9488' },
  { name: 'Freelance & Sampingan', type: 'INCOME', icon: '💻', color: '#0284C7' },
  { name: 'Bonus & THR', type: 'INCOME', icon: '🎁', color: '#15803D' },
  { name: 'Hadiah & Transfer Masuk', type: 'INCOME', icon: '🤝', color: '#059669' },
  // Pengeluaran sehari-hari di Indonesia
  { name: 'Makanan & Minuman', type: 'EXPENSE', icon: '🍽️', color: '#EA580C' },
  { name: 'Belanja Bulanan', type: 'EXPENSE', icon: '🛒', color: '#D97706' },
  { name: 'Jajan & Kopi', type: 'EXPENSE', icon: '☕', color: '#92400E' },
  { name: 'Transportasi', type: 'EXPENSE', icon: '🚗', color: '#2563EB' },
  { name: 'Pulsa & Internet', type: 'EXPENSE', icon: '📶', color: '#4F46E5' },
  { name: 'Hunian & Utilitas', type: 'EXPENSE', icon: '🏠', color: '#7C3AED' },
  { name: 'Keluarga & Orang Tua', type: 'EXPENSE', icon: '👨‍👩‍👧', color: '#BE185D' },
  { name: 'Kesehatan', type: 'EXPENSE', icon: '🩺', color: '#DC2626' },
  { name: 'Pendidikan', type: 'EXPENSE', icon: '📚', color: '#1D4ED8' },
  { name: 'Hiburan & Langganan', type: 'EXPENSE', icon: '🎬', color: '#9333EA' },
  { name: 'Sedekah & Zakat', type: 'EXPENSE', icon: '🤲', color: '#0F766E' },
  { name: 'Cicilan & Utang', type: 'EXPENSE', icon: '🧾', color: '#B91C1C' },
  { name: 'Belanja Pribadi', type: 'EXPENSE', icon: '🛍️', color: '#DB2777' },
  { name: 'Operasional Bisnis', type: 'EXPENSE', icon: '⚙️', color: '#14213D' },
  { name: 'Lainnya', type: 'EXPENSE', icon: '📦', color: '#64748B' },
];

const STARTER_PERSONAL_ACCOUNTS: Array<{
  name: string;
  accountType: AccountType;
}> = [
  { name: 'Dompet Tunai', accountType: 'CASH' },
  { name: 'Rekening Bank', accountType: 'BANK' },
  { name: 'E-Wallet', accountType: 'EWALLET' },
];

/**
 * Seeds 3 starter zero-balance accounts ("Dompet Tunai", "Rekening Bank", "E-Wallet")
 * + 20 everyday Indonesian starter categories (23 docs total, single batch) ONCE
 * immediately after a new personal workspace is created.
 * Must run after members/{uid} commits so Firestore RBAC rules allow creation.
 */
export async function seedStarterPersonalWalletAndCategories(
  workspaceId: string,
  user: User
): Promise<void> {
  const batch = writeBatch(db);

  for (const starter of STARTER_PERSONAL_ACCOUNTS) {
    const accId = generateSafeId('acc');
    batch.set(doc(db, 'workspaces', workspaceId, 'accounts', accId), {
      id: accId,
      workspaceId,
      name: starter.name,
      accountType: starter.accountType,
      initialBalance: 0,
      currentBalance: 0,
      currency: 'IDR',
      ownerId: user.uid,
      status: 'ACTIVE',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const item of DEFAULT_INDONESIAN_CATEGORIES) {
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
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${workspaceId}/accounts`);
  }
}

export async function seedIndonesianDefaultCategories(
  workspaceId: string,
  user: User
): Promise<void> {
  const batch = writeBatch(db);
  for (const item of DEFAULT_INDONESIAN_CATEGORIES) {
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
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `workspaces/${workspaceId}/categories/${catId}`
    );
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
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `workspaces/${workspaceId}/categories/${category.id}`
    );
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
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `workspaces/${workspaceId}/budgets/${budgetId}`
    );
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
    action: isArchiving ? 'BUDGET_ARCHIVED' : isRestoring ? 'BUDGET_RESTORED' : 'BUDGET_UPDATED',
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
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `workspaces/${workspaceId}/budgets/${budget.id}`
    );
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
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `workspaces/${workspaceId}/budgets/${budget.id}`
    );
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
