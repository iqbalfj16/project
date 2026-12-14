export type ErrorSeverity = 'error' | 'warning' | 'info';

export interface ParsedSentryDsn {
  envelopeUrl: string;
  publicKey: string;
  host: string;
  projectId: string;
}

export interface SanitizedErrorEvent {
  eventId: string;
  timestamp: string;
  level: ErrorSeverity;
  context: string;
  message: string;
  stackPreview?: string;
  environment: string;
  release: string;
  meta?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /(amount|nominal|balance|saldo|email|phone|telepon|token|secret|password|passphrase|pin|hash|auth|credential|reference|description|catatan|note|rek|rekening|accountNumber|userId|uid)/i;

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g;
const RUPIAH_PATTERN = /(?:Rp\.?\s*)[-+]?\d[\d.,]*(?:\s*(?:rb|ribu|jt|juta|m|miliar))?/gi;
const LONG_NUMBER_PATTERN = /\b\d{5,}\b/g;

let handlersInstalled = false;
const reportedIds: string[] = [];

function createEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  const hex = Math.random().toString(16).slice(2).padEnd(16, '0');
  return `${Date.now().toString(16).padStart(12, '0')}${hex}`.slice(0, 32);
}

export function redactSensitiveText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(JWT_PATTERN, '[JWT_REDACTED]')
    .replace(EMAIL_PATTERN, '[EMAIL_REDACTED]')
    .replace(RUPIAH_PATTERN, 'Rp[REDACTED]')
    .replace(LONG_NUMBER_PATTERN, '[NUMBER_REDACTED]')
    .slice(0, 500);
}

function sanitizeValue(value: unknown, keyHint = '', depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;

  if (SENSITIVE_KEY_PATTERN.test(keyHint)) {
    if (typeof value === 'boolean') return value;
    return '[REDACTED]';
  }

  if (typeof value === 'string') {
    return redactSensitiveText(value);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && Math.abs(value) < 1000 ? value : '[NUMBER_REDACTED]';
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeValue(item, keyHint, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 20);
    for (const [k, v] of entries) {
      out[k] = sanitizeValue(v, k, depth + 1);
    }
    return out;
  }
  return '[UNSUPPORTED]';
}

export function sanitizeErrorPayload(
  meta?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  return sanitizeValue(meta, '', 0) as Record<string, unknown>;
}

export function parseSentryDsn(dsn: string | undefined | null): ParsedSentryDsn | null {
  const trimmed = (dsn ?? '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.username || !parsed.host) {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (!cleanPath || !/^\d+$/.test(cleanPath)) {
      return null;
    }
    const prefixSegments = parsed.pathname
      .split('/')
      .filter(Boolean)
      .slice(0, -1)
      .join('/');
    const basePath = prefixSegments ? `/${prefixSegments}` : '';
    return {
      envelopeUrl: `https://${parsed.host}${basePath}/api/${cleanPath}/envelope/`,
      publicKey: parsed.username,
      host: parsed.host,
      projectId: cleanPath,
    };
  } catch {
    return null;
  }
}

function readRuntimeEnv(key: string): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    if (metaEnv && typeof metaEnv[key] === 'string') {
      return metaEnv[key] ?? '';
    }
  } catch {
    // Ignore when executed outside Vite (e.g. Node unit tests)
  }
  if (typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string') {
    return process.env[key] ?? '';
  }
  return '';
}

function normalizeErrorInput(error: unknown): { message: string; stackPreview?: string } {
  if (error instanceof Error) {
    let msg = error.message || error.name || 'Kesalahan aplikasi';
    if (msg.startsWith('{') && msg.includes('"operationType"')) {
      try {
        const parsed = JSON.parse(msg) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        msg = `Firestore ${parsed.operationType ?? 'op'} (${parsed.path ?? 'doc'}): ${parsed.error ?? 'error'}`;
      } catch {
        // Keep raw message if JSON parsing fails
      }
    }
    const stackLines = (error.stack ?? '')
      .split('\n')
      .slice(0, 4)
      .map((line) => redactSensitiveText(line.trim()))
      .join(' | ');
    return {
      message: redactSensitiveText(msg),
      stackPreview: stackLines || undefined,
    };
  }
  return {
    message: redactSensitiveText(typeof error === 'string' ? error : String(error ?? 'Unknown error')),
  };
}

export function buildStructuredErrorEvent(
  context: string,
  error: unknown,
  level: ErrorSeverity = 'error',
  meta?: Record<string, unknown>
): SanitizedErrorEvent {
  const normalized = normalizeErrorInput(error);
  const environment = readRuntimeEnv('VITE_SENTRY_ENVIRONMENT') || 'production';
  const release = readRuntimeEnv('VITE_APP_RELEASE') || 'finance-hub@web';

  return {
    eventId: createEventId(),
    timestamp: new Date().toISOString(),
    level,
    context: redactSensitiveText(context),
    message: normalized.message,
    stackPreview: normalized.stackPreview,
    environment,
    release,
    meta: sanitizeErrorPayload(meta),
  };
}

export async function dispatchToSentryEnvelope(
  event: SanitizedErrorEvent,
  dsnOverride?: string
): Promise<boolean> {
  const parsed = parseSentryDsn(dsnOverride ?? readRuntimeEnv('VITE_SENTRY_DSN'));
  if (!parsed || typeof fetch !== 'function') {
    return false;
  }

  const header = JSON.stringify({
    event_id: event.eventId,
    sent_at: event.timestamp,
    dsn: `https://${parsed.publicKey}@${parsed.host}/${parsed.projectId}`,
  });
  const itemHeader = JSON.stringify({ type: 'event' });
  const payload = JSON.stringify({
    event_id: event.eventId,
    timestamp: event.timestamp,
    platform: 'javascript',
    level: event.level,
    environment: event.environment,
    release: event.release,
    logger: event.context,
    message: {
      formatted: `[${event.context}] ${event.message}`,
    },
    extra: event.meta ?? {},
    tags: {
      context: event.context,
    },
  });

  try {
    const response = await fetch(parsed.envelopeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
      },
      body: `${header}\n${itemHeader}\n${payload}`,
      keepalive: true,
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function logAppError(
  context: string,
  error: unknown,
  meta?: Record<string, unknown>
): SanitizedErrorEvent {
  const event = buildStructuredErrorEvent(context, error, 'error', meta);
  reportedIds.push(event.eventId);
  if (reportedIds.length > 50) {
    reportedIds.shift();
  }

  console.error('[FINANCE_HUB_ERROR]', {
    eventId: event.eventId,
    context: event.context,
    message: event.message,
    meta: event.meta,
  });

  void dispatchToSentryEnvelope(event);
  return event;
}

export function logAppWarning(
  context: string,
  message: string,
  meta?: Record<string, unknown>
): SanitizedErrorEvent {
  const event = buildStructuredErrorEvent(context, message, 'warning', meta);
  console.warn('[FINANCE_HUB_WARN]', {
    eventId: event.eventId,
    context: event.context,
    message: event.message,
    meta: event.meta,
  });
  return event;
}

export function getRecentErrorEventCount(): number {
  return reportedIds.length;
}

export function installGlobalErrorHandlers(): void {
  if (handlersInstalled || typeof window === 'undefined') {
    return;
  }
  handlersInstalled = true;

  window.addEventListener('error', (evt) => {
    logAppError('window.onerror', evt.error ?? evt.message, {
      filename: evt.filename,
      lineno: evt.lineno,
      colno: evt.colno,
    });
  });

  window.addEventListener('unhandledrejection', (evt) => {
    logAppError('window.unhandledrejection', evt.reason);
  });
}
