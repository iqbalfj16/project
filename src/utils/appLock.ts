/**
 * Phase 3 — App Lock (6-digit PBKDF2-SHA256 PIN + Biometric/Fingerprint + Auto-Lock Timeout + Privacy Screen)
 * Never stores plaintext PINs in localStorage.
 */

export interface AppLockConfig {
  enabled: boolean;
  pinHash: string;
  pinSalt: string;
  autoLockSeconds: number; // 0 = immediate when returning from background, 60 = 1m, 300 = 5m
  privacyScreenEnabled: boolean;
  biometricEnabled: boolean;
  webauthnCredentialId?: string;
  failedAttempts: number;
  lockedUntilMs: number;
}

const STORAGE_PREFIX = 'financehub_applock_v1_';
const PBKDF2_ITERATIONS = 100_000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 30_000;

export const DEFAULT_APP_LOCK_CONFIG: AppLockConfig = {
  enabled: false,
  pinHash: '',
  pinSalt: '',
  autoLockSeconds: 60,
  privacyScreenEnabled: true,
  biometricEnabled: false,
  failedAttempts: 0,
  lockedUntilMs: 0,
};

function getWebCrypto(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto;
  }
  throw new Error('Web Crypto API tidak tersedia di lingkungan ini.');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{6}$/.test(pin);
}

export function generateSaltHex(byteLength = 16): string {
  const cryptoObj = getWebCrypto();
  const buf = new Uint8Array(byteLength);
  cryptoObj.getRandomValues(buf);
  return bytesToHex(buf);
}

export async function hashPin(pin: string, saltHex: string): Promise<string> {
  if (!isValidPinFormat(pin)) {
    throw new Error('PIN harus terdiri dari tepat 6 digit angka.');
  }
  const cryptoObj = getWebCrypto();
  const enc = new TextEncoder();
  const keyMaterial = await cryptoObj.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derivedBits = await cryptoObj.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(saltHex),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

export async function verifyPin(
  candidatePin: string,
  expectedHashHex: string,
  saltHex: string
): Promise<boolean> {
  if (!isValidPinFormat(candidatePin) || !expectedHashHex || !saltHex) {
    return false;
  }
  const candidateHash = await hashPin(candidatePin, saltHex);
  return constantTimeEqualHex(candidateHash, expectedHashHex);
}

function getStorageKey(uid: string): string {
  return `${STORAGE_PREFIX}${uid}`;
}

export function loadAppLockConfig(uid: string): AppLockConfig {
  if (!uid || typeof localStorage === 'undefined') {
    return { ...DEFAULT_APP_LOCK_CONFIG };
  }
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (!raw) return { ...DEFAULT_APP_LOCK_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AppLockConfig>;
    return {
      enabled: Boolean(parsed.enabled && parsed.pinHash && parsed.pinSalt),
      pinHash: typeof parsed.pinHash === 'string' ? parsed.pinHash : '',
      pinSalt: typeof parsed.pinSalt === 'string' ? parsed.pinSalt : '',
      autoLockSeconds:
        typeof parsed.autoLockSeconds === 'number' && parsed.autoLockSeconds >= 0
          ? parsed.autoLockSeconds
          : 60,
      privacyScreenEnabled:
        typeof parsed.privacyScreenEnabled === 'boolean' ? parsed.privacyScreenEnabled : true,
      biometricEnabled: Boolean(
        parsed.enabled && parsed.pinHash && parsed.pinSalt && parsed.biometricEnabled
      ),
      webauthnCredentialId:
        typeof parsed.webauthnCredentialId === 'string' ? parsed.webauthnCredentialId : undefined,
      failedAttempts:
        typeof parsed.failedAttempts === 'number' && parsed.failedAttempts >= 0
          ? parsed.failedAttempts
          : 0,
      lockedUntilMs:
        typeof parsed.lockedUntilMs === 'number' && parsed.lockedUntilMs >= 0
          ? parsed.lockedUntilMs
          : 0,
    };
  } catch {
    return { ...DEFAULT_APP_LOCK_CONFIG };
  }
}

export function saveAppLockConfig(uid: string, config: AppLockConfig): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(getStorageKey(uid), JSON.stringify(config));
  } catch {
    // Ignore storage unavailability
  }
}

export async function enableAppLockPin(
  uid: string,
  pin: string,
  options?: {
    autoLockSeconds?: number;
    privacyScreenEnabled?: boolean;
    biometricEnabled?: boolean;
  }
): Promise<AppLockConfig> {
  const salt = generateSaltHex(16);
  const hash = await hashPin(pin, salt);
  const current = loadAppLockConfig(uid);
  const next: AppLockConfig = {
    enabled: true,
    pinHash: hash,
    pinSalt: salt,
    autoLockSeconds:
      options?.autoLockSeconds !== undefined ? options.autoLockSeconds : current.autoLockSeconds,
    privacyScreenEnabled:
      options?.privacyScreenEnabled !== undefined
        ? options.privacyScreenEnabled
        : current.privacyScreenEnabled,
    biometricEnabled:
      options?.biometricEnabled !== undefined ? options.biometricEnabled : current.biometricEnabled,
    webauthnCredentialId: current.webauthnCredentialId,
    failedAttempts: 0,
    lockedUntilMs: 0,
  };
  saveAppLockConfig(uid, next);
  return next;
}

export function disableAppLock(uid: string): AppLockConfig {
  const current = loadAppLockConfig(uid);
  const next: AppLockConfig = {
    ...DEFAULT_APP_LOCK_CONFIG,
    privacyScreenEnabled: current.privacyScreenEnabled,
    biometricEnabled: false,
  };
  saveAppLockConfig(uid, next);
  return next;
}

export async function verifyAndTrackAppLockAttempt(
  uid: string,
  candidatePin: string,
  nowMs: number = Date.now()
): Promise<{
  ok: boolean;
  lockedOutRemainingSec: number;
  remainingAttempts: number;
  error?: string;
}> {
  const cfg = loadAppLockConfig(uid);
  if (!cfg.enabled) {
    return { ok: true, lockedOutRemainingSec: 0, remainingAttempts: MAX_FAILED_ATTEMPTS };
  }

  if (cfg.lockedUntilMs > nowMs) {
    const remainingSec = Math.max(1, Math.ceil((cfg.lockedUntilMs - nowMs) / 1000));
    return {
      ok: false,
      lockedOutRemainingSec: remainingSec,
      remainingAttempts: 0,
      error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${remainingSec} detik.`,
    };
  }

  const matched = await verifyPin(candidatePin, cfg.pinHash, cfg.pinSalt);
  if (matched) {
    saveAppLockConfig(uid, {
      ...cfg,
      failedAttempts: 0,
      lockedUntilMs: 0,
    });
    return { ok: true, lockedOutRemainingSec: 0, remainingAttempts: MAX_FAILED_ATTEMPTS };
  }

  const nextFails = cfg.failedAttempts + 1;
  if (nextFails >= MAX_FAILED_ATTEMPTS) {
    const lockedUntilMs = nowMs + LOCKOUT_DURATION_MS;
    saveAppLockConfig(uid, {
      ...cfg,
      failedAttempts: 0,
      lockedUntilMs,
    });
    return {
      ok: false,
      lockedOutRemainingSec: Math.ceil(LOCKOUT_DURATION_MS / 1000),
      remainingAttempts: 0,
      error: `PIN salah 5 kali. Aplikasi terkunci selama ${Math.ceil(LOCKOUT_DURATION_MS / 1000)} detik.`,
    };
  }

  saveAppLockConfig(uid, {
    ...cfg,
    failedAttempts: nextFails,
  });
  const remainingAttempts = MAX_FAILED_ATTEMPTS - nextFails;
  return {
    ok: false,
    lockedOutRemainingSec: 0,
    remainingAttempts,
    error: `PIN salah. Sisa ${remainingAttempts} percobaan.`,
  };
}

export function shouldTriggerAutoLock(
  config: AppLockConfig,
  backgroundedAtMs: number | null,
  resumedAtMs: number = Date.now()
): boolean {
  if (!config.enabled || !backgroundedAtMs) return false;
  if (config.autoLockSeconds <= 0) return true;
  return resumedAtMs - backgroundedAtMs >= config.autoLockSeconds * 1000;
}
