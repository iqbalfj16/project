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
