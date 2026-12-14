import { Timestamp } from 'firebase-admin/firestore';
import {
  getAdminFirestore,
  isAdminCredentialsError,
  markAdminFirestoreUnavailable,
} from './firebaseAdmin';
import { logSecurityEvent } from './securityLogger';

export type RateLimitBucket = 'general' | 'expensive';

export interface RateLimitConfig {
  enabled: boolean;
  maxRequests: number;
  expensiveMaxRequests: number;
  windowMs: number;
}

export interface RateLimitStateRecord {
  generalCount?: number;
  generalWindowStartMs?: number;
  expensiveCount?: number;
  expensiveWindowStartMs?: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetEpochSec: number;
  retryAfterSec: number;
  mode: 'firestore' | 'memory' | 'disabled';
  nextState: RateLimitStateRecord;
}

export function getRateLimitConfig(): RateLimitConfig {
  const enabledRaw = (process.env.AI_RATE_LIMIT_ENABLED ?? 'true').trim().toLowerCase();
  const enabled = enabledRaw !== 'false' && enabledRaw !== '0';

  const parsedMax = Number(process.env.AI_RATE_LIMIT_MAX || 30);
  const maxRequests =
    Number.isFinite(parsedMax) && parsedMax >= 1 && parsedMax <= 10000
      ? Math.floor(parsedMax)
      : 30;

  const parsedExpMax = Number(process.env.AI_RATE_LIMIT_EXPENSIVE_MAX || 15);
  const expensiveMaxRequests =
    Number.isFinite(parsedExpMax) && parsedExpMax >= 1 && parsedExpMax <= maxRequests
      ? Math.floor(parsedExpMax)
      : Math.min(15, maxRequests);

  const parsedWindow = Number(process.env.AI_RATE_LIMIT_WINDOW_MS || 3_600_000);
  const windowMs =
    Number.isFinite(parsedWindow) && parsedWindow >= 10_000 && parsedWindow <= 86_400_000
      ? Math.floor(parsedWindow)
      : 3_600_000;

  return {
    enabled,
    maxRequests,
    expensiveMaxRequests,
    windowMs,
  };
}

/**
 * Pure fixed-window rate-limit evaluator across both total AI requests and
 * expensive multimodal (voice/receipt) requests, stored in a single per-UID record.
 */
export function evaluateRateLimitWindow(
  current: RateLimitStateRecord | undefined,
  bucket: RateLimitBucket,
  nowMs: number,
  config: RateLimitConfig
): RateLimitDecision {
  if (!config.enabled) {
    return {
      allowed: true,
      limit: config.maxRequests,
      remaining: config.maxRequests,
      resetEpochSec: Math.ceil((nowMs + config.windowMs) / 1000),
      retryAfterSec: 0,
      mode: 'disabled',
      nextState: current ?? {},
    };
  }

  const prev = current ?? {};
  const genExpired =
    !prev.generalWindowStartMs || nowMs - prev.generalWindowStartMs >= config.windowMs;
  const genStart = genExpired ? nowMs : prev.generalWindowStartMs!;
  const genCount = genExpired ? 0 : Math.max(0, prev.generalCount ?? 0);

  const expExpired =
    !prev.expensiveWindowStartMs || nowMs - prev.expensiveWindowStartMs >= config.windowMs;
  const expStart = expExpired ? nowMs : prev.expensiveWindowStartMs!;
  const expCount = expExpired ? 0 : Math.max(0, prev.expensiveCount ?? 0);

  const genOver = genCount >= config.maxRequests;
  const expOver = bucket === 'expensive' && expCount >= config.expensiveMaxRequests;

  if (genOver || expOver) {
    const blockingResetMs = expOver ? expStart + config.windowMs : genStart + config.windowMs;
    const retryAfterSec = Math.max(1, Math.ceil((blockingResetMs - nowMs) / 1000));
    const effectiveLimit = expOver ? config.expensiveMaxRequests : config.maxRequests;
    return {
      allowed: false,
      limit: effectiveLimit,
      remaining: 0,
      resetEpochSec: Math.ceil(blockingResetMs / 1000),
      retryAfterSec,
      mode: 'firestore',
      nextState: {
        generalCount: genCount,
        generalWindowStartMs: genStart,
        expensiveCount: expCount,
        expensiveWindowStartMs: expStart,
      },
    };
  }

  const nextGenCount = genCount + 1;
  const nextExpCount = bucket === 'expensive' ? expCount + 1 : expCount;
  const effectiveLimit =
    bucket === 'expensive' ? config.expensiveMaxRequests : config.maxRequests;
  const effectiveRemaining =
    bucket === 'expensive'
      ? Math.min(config.maxRequests - nextGenCount, config.expensiveMaxRequests - nextExpCount)
      : config.maxRequests - nextGenCount;
  const resetMs =
    bucket === 'expensive'
      ? Math.min(genStart + config.windowMs, expStart + config.windowMs)
      : genStart + config.windowMs;

  return {
    allowed: true,
    limit: effectiveLimit,
    remaining: Math.max(0, effectiveRemaining),
    resetEpochSec: Math.ceil(resetMs / 1000),
    retryAfterSec: 0,
    mode: 'firestore',
    nextState: {
      generalCount: nextGenCount,
      generalWindowStartMs: genStart,
      expensiveCount: nextExpCount,
      expensiveWindowStartMs: expStart,
    },
  };
}

// Bounded in-memory fallback only when Admin Firestore ADC is unavailable locally
const memoryRateMap = new Map<string, RateLimitStateRecord>();
let warnedMemoryFallback = false;

function consumeInMemoryRateLimit(
  uid: string,
  bucket: RateLimitBucket,
  config: RateLimitConfig
): RateLimitDecision {
  const nowMs = Date.now();
  if (memoryRateMap.size > 5000) {
    // Evict stale entries to bound memory usage
    for (const [k, rec] of memoryRateMap.entries()) {
      if (!rec.generalWindowStartMs || nowMs - rec.generalWindowStartMs >= config.windowMs) {
        memoryRateMap.delete(k);
      }
    }
  }
  const decision = evaluateRateLimitWindow(memoryRateMap.get(uid), bucket, nowMs, config);
  if (decision.allowed) {
    memoryRateMap.set(uid, decision.nextState);
  }
  return { ...decision, mode: decision.mode === 'disabled' ? 'disabled' : 'memory' };
}

export async function consumeRateLimit(
  uid: string,
  bucket: RateLimitBucket
): Promise<RateLimitDecision> {
  const config = getRateLimitConfig();
  if (!config.enabled) {
    return evaluateRateLimitWindow(undefined, bucket, Date.now(), config);
  }

  const adminDb = getAdminFirestore();
  if (!adminDb) {
    return consumeInMemoryRateLimit(uid, bucket, config);
  }

  const docRef = adminDb.doc(`rateLimits/ai_${uid}`);
  try {
    return await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const current = snap.exists ? (snap.data() as RateLimitStateRecord) : undefined;
      const nowMs = Date.now();
      const decision = evaluateRateLimitWindow(current, bucket, nowMs, config);

      if (decision.allowed) {
        tx.set(
          docRef,
          {
            ...decision.nextState,
            updatedAt: Timestamp.fromMillis(nowMs),
            expiresAt: Timestamp.fromMillis(nowMs + config.windowMs * 2),
          },
          { merge: true }
        );
      }
      return decision;
    });
  } catch (err) {
    if (isAdminCredentialsError(err)) {
      markAdminFirestoreUnavailable();
      if (!warnedMemoryFallback) {
        warnedMemoryFallback = true;
        logSecurityEvent({
          eventType: 'CONFIG_WARNING',
          endpoint: 'rate-limiter',
          status: 200,
          reason: 'admin_adc_unavailable_using_memory_rate_limiter',
        });
      }
      return consumeInMemoryRateLimit(uid, bucket, config);
    }
    // Transient Firestore failure: avoid accidental DoS of user while logging warning
    logSecurityEvent({
      eventType: 'CONFIG_WARNING',
      endpoint: 'rate-limiter',
      status: 500,
      uid,
      reason: 'firestore_rate_limit_txn_error_memory_fallback',
    });
    return consumeInMemoryRateLimit(uid, bucket, config);
  }
}

export function getActiveRateLimiterMode(): 'firestore' | 'memory' | 'disabled' {
  const config = getRateLimitConfig();
  if (!config.enabled) return 'disabled';
  return getAdminFirestore() ? 'firestore' : 'memory';
}
