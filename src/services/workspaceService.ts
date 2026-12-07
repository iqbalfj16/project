import {
  collection,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  SCHEMA_LIMITS,
  type AccountType,
  type ApprovalStatus,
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
import { clampString, formatIDR, generateSafeId, getTodayISO } from '../utils/formatters';

function computeBalanceDeltas(tx: {
  type: TransactionType;
  adjustmentDirection?: 'INCREASE' | 'DECREASE';
  accountId: string;
  toAccountId?: string;
  amount: number;
}): Map<string, number> {
  const deltas = new Map<string, number>();
  const amt = Number(tx.amount) || 0;
  if (amt <= 0) return deltas;

  const add = (accId: string, val: number) => {
    deltas.set(accId, (deltas.get(accId) ?? 0) + val);
  };

  if (tx.type === 'INCOME' || tx.type === 'RECEIVABLE_PAYMENT') {
    add(tx.accountId, amt);
  } else if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
    add(tx.accountId, -amt);
  } else if (tx.type === 'TRANSFER') {
    add(tx.accountId, -amt);
    if (tx.toAccountId) add(tx.toAccountId, amt);
  } else if (tx.type === 'ADJUSTMENT') {
    add(tx.accountId, tx.adjustmentDirection === 'DECREASE' ? -amt : amt);
  }

  return deltas;
}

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

export async function reconcileAccountBalanceRecord(
  workspaceId: string,
  user: User,
  userName: string,
  account: FinancialAccount,
  actualBalance: number,
  note: string
): Promise<{ adjusted: boolean; difference: number }> {
  if (!Number.isFinite(actualBalance)) {
    throw new Error('Saldo aktual tidak valid.');
  }
  const diff = actualBalance - Number(account.currentBalance || 0);
  const cleanUserName = clampString(userName || 'Pengguna', SCHEMA_LIMITS.displayNameMaxLength);
  const logId = generateSafeId('log');
  const batch = writeBatch(db);

  if (diff === 0) {
    batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
      id: logId,
      workspaceId,
      userId: user.uid,
      userName: cleanUserName,
      action: 'ACCOUNT_RECONCILED',
      module: 'ACCOUNTS',
      recordId: account.id,
      summary: clampString(
        `Rekonsiliasi akun "${account.name}" cocok di saldo ${formatIDR(actualBalance)}.`,
        SCHEMA_LIMITS.auditSummaryMaxLength
      ),
      createdAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `workspaces/${workspaceId}/auditLogs/${logId}`);
    }
    return { adjusted: false, difference: 0 };
  }

  const txId = generateSafeId('tx');
  const direction: 'INCREASE' | 'DECREASE' = diff > 0 ? 'INCREASE' : 'DECREASE';
  const cleanDesc = clampString(
    `Rekonsiliasi saldo ${account.name}${note.trim() ? `: ${note.trim()}` : ''}`,
    SCHEMA_LIMITS.transactionDescriptionMaxLength
  );

  batch.set(doc(db, 'workspaces', workspaceId, 'transactions', txId), {
    id: txId,
    workspaceId,
    type: 'ADJUSTMENT' as TransactionType,
    adjustmentDirection: direction,
    accountId: account.id,
    categoryName: 'Rekonsiliasi Saldo',
    description: cleanDesc,
    amount: Math.abs(diff),
    transactionDate: getTodayISO(),
    paymentMethod: 'Penyesuaian',
    approvalStatus: 'APPROVED' as ApprovalStatus,
    approvedBy: user.uid,
    createdBy: user.uid,
    createdByName: cleanUserName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'workspaces', workspaceId, 'accounts', account.id), {
    currentBalance: increment(diff),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'workspaces', workspaceId, 'auditLogs', logId), {
    id: logId,
    workspaceId,
    userId: user.uid,
    userName: cleanUserName,
    action: 'ACCOUNT_RECONCILED',
    module: 'ACCOUNTS',
    recordId: account.id,
    summary: clampString(
      `Rekonsiliasi "${account.name}": selisih ${diff > 0 ? '+' : ''}${formatIDR(diff)} disesuaikan ke ${formatIDR(actualBalance)}.`,
      SCHEMA_LIMITS.auditSummaryMaxLength
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspaces/${workspaceId}/accounts/${account.id}`);
  }

  return { adjusted: true, difference: diff };
}

export async function seedIndonesianDefaultCategories(
  workspaceId: string,
  user: User
): Promise<void> {
  const defaults: Array<{ name: string; type: CategoryType; color: string }> = [
    { name: 'Gaji & Honor', type: 'INCOME', color: '#16A36A' },
    { name: 'Pendapatan Usaha', type: 'INCOME', color: '#0D9488' },
    { name: 'Makanan & Minuman', type: 'EXPENSE', color: '#EA580C' },
    { name: 'Transportasi', type: 'EXPENSE', color: '#2563EB' },
    { name: 'Hunian & Utilitas', type: 'EXPENSE', color: '#7C3AED' },
    { name: 'Operasional Bisnis', type: 'EXPENSE', color: '#14213D' },
    { name: 'Kesehatan', type: 'EXPENSE', color: '#DC2626' },
    { name: 'Lainnya', type: 'EXPENSE', color: '#64748B' },
  ];

  const batch = writeBatch(db);
  for (const item of defaults) {
    const catId = generateSafeId('cat');
    batch.set(doc(db, 'workspaces', workspaceId, 'categories', catId), {
      id: catId,
      workspaceId,
      name: item.name,
      type: item.type,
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
  payload: { name: string; type: CategoryType; color?: string }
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
  updates: { name?: string; type?: CategoryType; color?: string; isActive?: boolean }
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
  const amount = Number(payload.amount);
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

  const amount = Number(updates.amount);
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
