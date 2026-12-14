import { auth } from './firebase';
import { getApiUrl } from './capacitor';

export class ApiRequestError extends Error {
  status: number;
  retryAfterSec?: number;

  constructor(message: string, status: number, retryAfterSec?: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

export interface HealthCheckResponse {
  ok: boolean;
  status?: string;
  service?: string;
  timestamp?: string;
  aiConfigured?: boolean;
  dependencies?: {
    geminiConfigured?: boolean;
    authVerifierReady?: boolean;
    rateLimiterMode?: string;
  };
}

function createCorrelationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `fh_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiRequestError(
        'Koneksi ke server melebihi batas waktu. Periksa jaringan Anda lalu coba lagi.',
        408
      );
    }
    throw new ApiRequestError(
      'Tidak dapat terhubung ke server AI. Periksa koneksi internet Anda.',
      0
    );
  } finally {
    clearTimeout(timer);
  }
}

async function getCurrentFirebaseIdToken(forceRefresh: boolean): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new ApiRequestError(
      'Sesi login Anda tidak aktif. Silakan masuk kembali untuk menggunakan layanan AI.',
      401
    );
  }
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    throw new ApiRequestError(
      'Gagal memperbarui token sesi. Silakan masuk ulang untuk melanjutkan.',
      401
    );
  }
}

/**
 * Centralized authenticated JSON POST client for protected backend endpoints.
 * Automatically injects Firebase ID Tokens, retries once with a forced refresh on HTTP 401,
 * handles logout mid-request, and protects Web & Capacitor WebView calls with timeouts.
 */
export async function authenticatedApiPost<TResponse>(
  path: string,
  payload: Record<string, unknown>,
  options?: { timeoutMs?: number }
): Promise<TResponse> {
  const timeoutMs = options?.timeoutMs ?? 30_000;
  const url = getApiUrl(path);
  const correlationId = createCorrelationId();
  const serializedBody = JSON.stringify(payload);

  const executeAttempt = async (forceRefresh: boolean): Promise<Response> => {
    const token = await getCurrentFirebaseIdToken(forceRefresh);
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Correlation-Id': correlationId,
        },
        body: serializedBody,
      },
      timeoutMs
    );
    // Guard against user logging out while the HTTP request was in flight
    if (!auth.currentUser) {
      throw new ApiRequestError('Sesi berakhir saat permintaan berlangsung.', 401);
    }
    return res;
  };

  let res = await executeAttempt(false);
  if (res.status === 401 && auth.currentUser) {
    res = await executeAttempt(true);
  }

  const rawText = await res.text();
  let parsedBody: (TResponse & { error?: string; retryAfterSec?: number }) | null = null;
  if (rawText) {
    try {
      parsedBody = JSON.parse(rawText) as TResponse & {
        error?: string;
        retryAfterSec?: number;
      };
    } catch {
      if (!res.ok) {
        throw new ApiRequestError(
          `Server AI mengembalikan galat HTTP ${res.status}.`,
          res.status
        );
      }
      throw new ApiRequestError('Respons server AI tidak valid.', 502);
    }
  }

  if (!res.ok) {
    const fallbackMsg =
      res.status === 429
        ? 'Terlalu banyak permintaan AI dalam waktu singkat. Coba lagi sebentar lagi.'
        : res.status === 401
        ? 'Sesi autentikasi tidak valid atau telah kedaluwarsa.'
        : res.status === 403
        ? 'Anda tidak memiliki izin akses untuk ruang kerja ini.'
        : `Permintaan gagal (HTTP ${res.status}).`;

    throw new ApiRequestError(
      parsedBody?.error || fallbackMsg,
      res.status,
      parsedBody?.retryAfterSec
    );
  }

  return (parsedBody ?? ({} as TResponse));
}

export async function checkApiHealth(timeoutMs = 10_000): Promise<HealthCheckResponse> {
  const res = await fetchWithTimeout(
    getApiUrl('/api/health'),
    {
      method: 'GET',
      headers: {
        'X-Correlation-Id': createCorrelationId(),
      },
    },
    timeoutMs
  );

  let data: HealthCheckResponse;
  try {
    data = (await res.json()) as HealthCheckResponse;
  } catch {
    throw new ApiRequestError('Respons status server tidak valid.', res.status);
  }

  if (!res.ok || (!data.ok && data.status !== 'ok')) {
    throw new ApiRequestError('Server tidak merespons status sehat.', res.status);
  }
  return data;
}
