import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

export type SecurityEventType =
  | 'AUTH_REJECTED'
  | 'AUTHZ_DENIED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'VALIDATION_FAILED'
  | 'AI_REQUEST_OK'
  | 'AI_REQUEST_ERROR'
  | 'HEALTH_CHECK'
  | 'CONFIG_WARNING';

export interface SecurityEventInput {
  eventType: SecurityEventType;
  endpoint: string;
  status: number;
  correlationId?: string;
  uid?: string;
  reason?: string;
  meta?: Record<string, string | number | boolean>;
}

declare module 'express-serve-static-core' {
  interface Request {
    correlationId?: string;
  }
}

export function sanitizeCorrelationId(raw?: string | string[]): string {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (typeof val === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(val.trim())) {
    return val.trim();
  }
  return crypto.randomUUID();
}

export function attachCorrelationId(req: Request, res: Response, next: NextFunction): void {
  const correlationId = sanitizeCorrelationId(req.headers['x-correlation-id']);
  req.correlationId = correlationId;
  res.setHeader('X-Correlation-Id', correlationId);
  next();
}

/**
 * Emits structured security logs without ever recording tokens, passwords,
 * financial amounts, descriptions, receipt/audio contents, or API keys.
 */
export function logSecurityEvent(input: SecurityEventInput): void {
  const entry: Record<string, unknown> = {
    severity:
      input.status >= 500
        ? 'ERROR'
        : input.eventType === 'AI_REQUEST_OK' || input.eventType === 'HEALTH_CHECK'
        ? 'INFO'
        : 'WARNING',
    eventType: input.eventType,
    timestamp: new Date().toISOString(),
    endpoint: input.endpoint,
    status: input.status,
    correlationId: input.correlationId ?? 'none',
  };

  if (input.uid) {
    entry.uid = input.uid;
  }
  if (input.reason) {
    entry.reason = input.reason.slice(0, 160);
  }
  if (input.meta) {
    entry.meta = input.meta;
  }

  const line = JSON.stringify(entry);
  if (input.status >= 500) {
    console.error(line);
  } else {
    console.log(line);
  }
}
