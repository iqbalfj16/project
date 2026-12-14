export interface ApiBaseUrlValidation {
  valid: boolean;
  normalized: string;
  error?: string;
}

/**
 * Validates and normalizes the optional custom AI backend URL.
 * Enforces HTTPS on native Android (matching usesCleartextTraffic="false").
 */
export function validateApiBaseUrl(
  rawUrl: string,
  requireHttps = false
): ApiBaseUrlValidation {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalized: '',
      error: 'Format URL server tidak valid. Contoh: https://financehub-api.run.app',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalized: '',
      error: 'URL server harus diawali dengan https://',
    };
  }

  const isLocalHost =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]';

  if (requireHttps && parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized: '',
      error:
        'Aplikasi Android mewajibkan URL HTTPS yang terenkripsi (contoh: https://server-anda.run.app).',
    };
  }

  if (!requireHttps && parsed.protocol === 'http:' && !isLocalHost) {
    return {
      valid: false,
      normalized: '',
      error: 'Gunakan protokol HTTPS untuk domain publik agar sesi aman.',
    };
  }

  const cleanNormalized = `${parsed.origin}${parsed.pathname === '/' ? '' : parsed.pathname}`.replace(
    /\/+$/,
    ''
  );
  return { valid: true, normalized: cleanNormalized };
}

/**
 * Maps native Android / Credential Manager Google Sign-In exceptions into clear Indonesian messages.
 */
export function classifyNativeGoogleAuthError(error: unknown): {
  message: string;
  cancelled: boolean;
  shouldFallbackLegacy: boolean;
} {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : String(error ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('cancel') ||
    lower.includes('12501') ||
    lower.includes('aborted') ||
    lower.includes('dismissed')
  ) {
    return {
      message: 'Login Google dibatalkan sebelum selesai.',
      cancelled: true,
      shouldFallbackLegacy: false,
    };
  }

  const shouldFallbackLegacy =
    lower.includes('no credential') ||
    lower.includes('nocredentialexception') ||
    lower.includes('unsupported') ||
    lower.includes('credentialmanager') ||
    lower.includes('provider');

  if (lower.includes('10:') || lower.includes('developer_error') || lower.includes('sha')) {
    return {
      message:
        'Konfigurasi SHA-1 / OAuth Client Android belum cocok dengan Firebase Console. Gunakan Email & Kata Sandi atau perbarui SHA-1 rilis.',
      cancelled: false,
      shouldFallbackLegacy: false,
    };
  }

  if (lower.includes('network') || lower.includes('12500') || lower.includes('7:')) {
    return {
      message:
        'Koneksi internet diperlukan untuk masuk dengan Google. Periksa jaringan Anda lalu coba lagi.',
      cancelled: false,
      shouldFallbackLegacy: false,
    };
  }

  if (lower.includes('play services') || lower.includes('service_missing')) {
    return {
      message:
        'Google Play Services tidak tersedia atau perlu diperbarui pada perangkat ini.',
      cancelled: false,
      shouldFallbackLegacy: false,
    };
  }

  return {
    message:
      raw.trim() ||
      'Login Google native gagal. Silakan coba lagi atau masuk dengan Email & Kata Sandi.',
    cancelled: false,
    shouldFallbackLegacy,
  };
}

export function isPermissionDeniedError(error: unknown): boolean {
  const raw = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  return (
    raw.includes('permission') ||
    raw.includes('denied') ||
    raw.includes('notallowed') ||
    raw.includes('izin')
  );
}
