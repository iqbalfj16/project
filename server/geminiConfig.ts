import { GoogleGenAI } from '@google/genai';
import { logSecurityEvent } from './securityLogger.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

export const SUPPORTED_GEMINI_MODELS = new Set<string>([
  'gemini-4-hydrogen',
  'gemini-3.5-flash',
  'gemini-3.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
]);

export interface GeminiRuntimeConfig {
  model: string;
  transcribeModel: string;
  timeoutMs: number;
  apiKeyConfigured: boolean;
  validationWarning?: string;
}

let cachedConfig: GeminiRuntimeConfig | null = null;

export function getGeminiRuntimeConfig(): GeminiRuntimeConfig {
  if (cachedConfig) return cachedConfig;

  const rawModel = (process.env.GEMINI_MODEL || '').trim();
  const rawTranscribe = (process.env.GEMINI_TRANSCRIBE_MODEL || '').trim();
  const rawTimeout = Number(process.env.GEMINI_TIMEOUT_MS || 25000);
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 5000 && rawTimeout <= 60000
      ? Math.round(rawTimeout)
      : 25000;

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const apiKeyConfigured = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');

  let model = DEFAULT_GEMINI_MODEL;
  let validationWarning: string | undefined;

  if (rawModel) {
    if (SUPPORTED_GEMINI_MODELS.has(rawModel)) {
      model = rawModel;
    } else {
      validationWarning = `GEMINI_MODEL="${rawModel}" tidak berada dalam daftar model yang didukung; menggunakan fallback "${DEFAULT_GEMINI_MODEL}".`;
      logSecurityEvent({
        eventType: 'CONFIG_WARNING',
        endpoint: 'startup',
        status: 200,
        reason: validationWarning,
      });
    }
  }

  const transcribeModel =
    rawTranscribe && /^[a-z0-9._-]+$/i.test(rawTranscribe)
      ? rawTranscribe
      : DEFAULT_TRANSCRIBE_MODEL;

  cachedConfig = {
    model,
    transcribeModel,
    timeoutMs,
    apiKeyConfigured,
    validationWarning,
  };
  return cachedConfig;
}

export function resetGeminiConfigCacheForTests(): void {
  cachedConfig = null;
}

export function getGeminiClient(apiVersion?: 'v1' | 'v1beta'): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'financehub-server/2.0',
      },
    },
  });
}

export async function withGeminiTimeoutAndRetry<T>(
  fn: () => Promise<T>,
  options?: { maxAttempts?: number; timeoutMs?: number }
): Promise<T> {
  const maxAttempts = options?.maxAttempts ?? 2;
  const timeoutMs = options?.timeoutMs ?? getGeminiRuntimeConfig().timeoutMs;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await Promise.race([
        fn(),
        new Promise<T>((_, reject) => {
          const timer = setTimeout(() => {
            clearTimeout(timer);
            reject(new Error('GEMINI_TIMEOUT: Layanan AI melebihi batas waktu respons.'));
          }, timeoutMs);
        }),
      ]);
    } catch (err) {
      lastError = err;
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const isTransient =
        msg.includes('503') ||
        msg.includes('unavailable') ||
        msg.includes('high demand') ||
        msg.includes('429') ||
        msg.includes('timeout') ||
        msg.includes('econnreset');
      if (!isTransient || attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }
  throw lastError;
}

export function formatGeminiErrorMessage(error: unknown, fallbackMessage: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();
  if (lower.includes('gemini_timeout') || lower.includes('timeout')) {
    return 'Layanan Gemini AI membutuhkan waktu terlalu lama. Silakan coba lagi sebentar lagi.';
  }
  if (lower.includes('429') || lower.includes('resource_exhausted')) {
    return 'Kuota permintaan AI sedang penuh sesaat. Tunggu beberapa detik lalu coba lagi.';
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand')) {
    return 'Server Gemini AI sedang padat sementara. Silakan coba lagi dalam beberapa detik.';
  }
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return 'Konfigurasi layanan Gemini AI belum aktif pada server.';
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return 'Model AI yang dikonfigurasi tidak tersedia pada endpoint saat ini.';
  }
  if (lower.includes('invalid_argument') || lower.includes('unable to process input')) {
    return 'Format media tidak dapat diproses oleh AI. Gunakan gambar JPG/PNG atau rekaman suara yang jelas.';
  }
  return fallbackMessage;
}
