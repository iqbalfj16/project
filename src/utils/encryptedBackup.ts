/**
 * Phase 3 — AES-256-GCM + PBKDF2-SHA256 Encrypted JSON Backup & Restore Utility
 */

export interface BackupDataPayload {
  schemaVersion: 1;
  exportedAt: string;
  sourceWorkspace: {
    name: string;
    type: 'PERSONAL' | 'FAMILY' | 'BUSINESS';
    description?: string;
    approvalThreshold: number;
  };
  accounts: {
    sourceId: string;
    name: string;
    accountType: 'BANK' | 'CASH' | 'EWALLET' | 'INVESTMENT' | 'OTHER';
    institution?: string;
    initialBalance: number;
    currentBalance: number;
    status: 'ACTIVE' | 'ARCHIVED';
  }[];
  categories: {
    sourceId: string;
    name: string;
    type: 'INCOME' | 'EXPENSE';
    icon?: string;
    color?: string;
    isActive: boolean;
  }[];
  budgets: {
    sourceCategoryId: string;
    categoryName: string;
    period: 'MONTHLY' | 'ANNUAL';
    allocatedAmount: number;
    status: 'ACTIVE' | 'ARCHIVED';
  }[];
  goals: {
    sourceId: string;
    name: string;
    iconKey: string;
    color: string;
    targetAmount: number;
    currentAmount: number;
    monthlyPlanAmount: number;
    storageMode: 'WALLET' | 'EXTERNAL';
    linkedAccountSourceId?: string;
    linkedAccountName?: string;
    targetDate?: string;
    note?: string;
    status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  }[];
  recurringTransactions: {
    title: string;
    type: 'EXPENSE' | 'INCOME' | 'TRANSFER';
    amount: number;
    accountSourceId: string;
    toAccountSourceId?: string;
    categorySourceId?: string;
    categoryName?: string;
    paymentMethod?: string;
    frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
    startDate: string;
    nextRunDate: string;
    status: 'ACTIVE' | 'PAUSED';
    note?: string;
  }[];
  transactions: {
    sourceId?: string;
    type:
      | 'INCOME'
      | 'EXPENSE'
      | 'TRANSFER'
      | 'REFUND'
      | 'DEBT_PAYMENT'
      | 'RECEIVABLE_PAYMENT'
      | 'ADJUSTMENT';
    accountSourceId: string;
    toAccountSourceId?: string;
    categorySourceId?: string;
    categoryName?: string;
    description: string;
    amount: number;
    transactionDate: string;
    paymentMethod?: string;
    referenceNumber?: string;
    approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  }[];
  budgetSettings?: {
    daily?: Record<string, unknown> | null;
    smart?: Record<string, unknown> | null;
  };
}

export interface EncryptedBackupEnvelope {
  format: 'financehub-encrypted-backup';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  saltB64: string;
  ivB64: string;
  digestSha256: string;
  ciphertextB64: string;
  exportedAt: string;
}

const BACKUP_PBKDF2_ITERATIONS = 100_000;

function getCrypto(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto;
  }
  throw new Error('Enkripsi Web Crypto API tidak tersedia.');
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function computeSha256Hex(text: string): Promise<string> {
  const cryptoObj = getCrypto();
  const digest = await cryptoObj.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const cryptoObj = getCrypto();
  const keyMaterial = await cryptoObj.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return cryptoObj.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function validateBackupPayloadStructure(raw: unknown): raw is BackupDataPayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<BackupDataPayload>;
  return (
    obj.schemaVersion === 1 &&
    Boolean(obj.sourceWorkspace && typeof obj.sourceWorkspace.name === 'string') &&
    Array.isArray(obj.accounts) &&
    Array.isArray(obj.categories) &&
    Array.isArray(obj.budgets) &&
    Array.isArray(obj.goals) &&
    Array.isArray(obj.transactions)
  );
}

export async function encryptBackupPayload(
  payload: BackupDataPayload,
  passphrase: string
): Promise<EncryptedBackupEnvelope> {
  if (passphrase.trim().length < 6) {
    throw new Error('Kata sandi enkripsi backup minimal 6 karakter.');
  }
  const cryptoObj = getCrypto();
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  cryptoObj.getRandomValues(salt);
  cryptoObj.getRandomValues(iv);

  const plaintext = JSON.stringify(payload);
  const digestSha256 = await computeSha256Hex(plaintext);
  const aesKey = await deriveAesKey(passphrase, salt, BACKUP_PBKDF2_ITERATIONS);
  const encryptedBuf = await cryptoObj.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    aesKey,
    new TextEncoder().encode(plaintext)
  );

  return {
    format: 'financehub-encrypted-backup',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: BACKUP_PBKDF2_ITERATIONS,
    cipher: 'AES-256-GCM',
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    digestSha256,
    ciphertextB64: toBase64(new Uint8Array(encryptedBuf)),
    exportedAt: payload.exportedAt,
  };
}

export async function decryptBackupPayload(
  rawJsonText: string,
  passphrase: string
): Promise<BackupDataPayload> {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('Masukkan kata sandi enkripsi backup (minimal 6 karakter).');
  }

  let envelope: Partial<EncryptedBackupEnvelope>;
  try {
    envelope = JSON.parse(rawJsonText) as Partial<EncryptedBackupEnvelope>;
  } catch {
    throw new Error('File backup bukan JSON yang valid.');
  }

  if (
    envelope.format !== 'financehub-encrypted-backup' ||
    envelope.version !== 1 ||
    envelope.cipher !== 'AES-256-GCM' ||
    typeof envelope.saltB64 !== 'string' ||
    typeof envelope.ivB64 !== 'string' ||
    typeof envelope.ciphertextB64 !== 'string'
  ) {
    throw new Error('Format file backup terenkripsi FINANCE HUB tidak dikenali.');
  }

  const cryptoObj = getCrypto();
  const salt = fromBase64(envelope.saltB64);
  const iv = fromBase64(envelope.ivB64);
  const ciphertext = fromBase64(envelope.ciphertextB64);
  const iterations =
    typeof envelope.iterations === 'number' && envelope.iterations >= 10_000
      ? envelope.iterations
      : BACKUP_PBKDF2_ITERATIONS;

  const aesKey = await deriveAesKey(passphrase, salt, iterations);

  let decryptedBuf: ArrayBuffer;
  try {
    decryptedBuf = await cryptoObj.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      aesKey,
      ciphertext as BufferSource
    );
  } catch {
    throw new Error('Kata sandi backup salah atau file backup telah rusak.');
  }

  const plaintext = new TextDecoder().decode(decryptedBuf);
  if (typeof envelope.digestSha256 === 'string' && envelope.digestSha256) {
    const actualDigest = await computeSha256Hex(plaintext);
    if (actualDigest !== envelope.digestSha256) {
      throw new Error('Integritas checksum backup tidak cocok.');
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext);
  } catch {
    throw new Error('Data hasil dekripsi tidak dapat dibaca.');
  }

  if (!validateBackupPayloadStructure(parsed)) {
    throw new Error('Struktur isi backup tidak lengkap atau versi tidak didukung.');
  }

  return parsed;
}

export function buildBackupTransactionSignature(tx: {
  transactionDate: string;
  type: string;
  amount: number;
  description: string;
  accountId?: string;
  toAccountId?: string;
  referenceNumber?: string;
}): string {
  const safeAmount = Math.round(Number(tx.amount) || 0);
  const safeDesc = (tx.description || '').trim().toLowerCase();
  const safeAcc = (tx.accountId || '').trim();
  const safeToAcc = tx.type === 'TRANSFER' ? (tx.toAccountId || '').trim() : '';
  const safeRef = (tx.referenceNumber || '').trim().toLowerCase();
  return `${tx.transactionDate}|${tx.type}|${safeAmount}|${safeDesc}|${safeAcc}|${safeToAcc}|${safeRef}`;
}

export interface PlannedRestoreTransaction {
  srcTx: BackupDataPayload['transactions'][number];
  mappedAccountId: string;
  mappedToAccountId?: string;
}

/**
 * Selects backup transactions to import without duplicating existing records while
 * still preserving genuinely distinct or repeated same-day transactions (multiset matching).
 */
export function planTransactionRestore(params: {
  backupTransactions: BackupDataPayload['transactions'];
  existingTransactions: Array<{
    id: string;
    transactionDate: string;
    type: string;
    amount: number;
    description: string;
    accountId?: string;
    toAccountId?: string;
    referenceNumber?: string;
  }>;
  accountIdMap: ReadonlyMap<string, string>;
}): {
  toInsert: PlannedRestoreTransaction[];
  skippedCount: number;
} {
  const existingIds = new Set<string>();
  const existingSigCounts = new Map<string, number>();

  for (const tx of params.existingTransactions) {
    if (tx.id) existingIds.add(tx.id);
    const sig = buildBackupTransactionSignature(tx);
    existingSigCounts.set(sig, (existingSigCounts.get(sig) ?? 0) + 1);
  }

  const ordered = [...params.backupTransactions].sort((a, b) =>
    a.transactionDate.localeCompare(b.transactionDate)
  );

  const toInsert: PlannedRestoreTransaction[] = [];
  let skippedCount = 0;

  // Pass 1: resolve exact sourceId matches first so they always consume their own signature slot
  const unmatched: PlannedRestoreTransaction[] = [];
  for (const srcTx of ordered) {
    if (srcTx.type === 'ADJUSTMENT' || srcTx.approvalStatus === 'REJECTED') {
      skippedCount += 1;
      continue;
    }

    const mappedAccountId = params.accountIdMap.get(srcTx.accountSourceId);
    if (!mappedAccountId) {
      skippedCount += 1;
      continue;
    }

    const mappedToAccountId = srcTx.toAccountSourceId
      ? params.accountIdMap.get(srcTx.toAccountSourceId)
      : undefined;
    if (
      srcTx.type === 'TRANSFER' &&
      (!mappedToAccountId || mappedToAccountId === mappedAccountId)
    ) {
      skippedCount += 1;
      continue;
    }

    if (srcTx.sourceId && existingIds.has(srcTx.sourceId)) {
      const sig = buildBackupTransactionSignature({
        transactionDate: srcTx.transactionDate,
        type: srcTx.type,
        amount: srcTx.amount,
        description: srcTx.description,
        accountId: mappedAccountId,
        toAccountId: mappedToAccountId,
        referenceNumber: srcTx.referenceNumber,
      });
      const prevCount = existingSigCounts.get(sig) ?? 0;
      if (prevCount > 0) {
        existingSigCounts.set(sig, prevCount - 1);
      }
      skippedCount += 1;
      continue;
    }

    unmatched.push({ srcTx, mappedAccountId, mappedToAccountId });
  }

  // Pass 2: match remaining items via multiset signature counts
  for (const candidate of unmatched) {
    const { srcTx, mappedAccountId, mappedToAccountId } = candidate;
    const sig = buildBackupTransactionSignature({
      transactionDate: srcTx.transactionDate,
      type: srcTx.type,
      amount: srcTx.amount,
      description: srcTx.description,
      accountId: mappedAccountId,
      toAccountId: mappedToAccountId,
      referenceNumber: srcTx.referenceNumber,
    });

    const remaining = existingSigCounts.get(sig) ?? 0;
    if (remaining > 0) {
      existingSigCounts.set(sig, remaining - 1);
      skippedCount += 1;
      continue;
    }

    toInsert.push(candidate);
  }

  return { toInsert, skippedCount };
}
