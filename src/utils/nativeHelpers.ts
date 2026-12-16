export interface ApiBaseUrlValidation {
  valid: boolean;
  normalized: string;
  error?: string;
}

const VALID_IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

function isValidServerHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]') {
    return true;
  }
  if (VALID_IPV4_REGEX.test(lower)) {
    return true;
  }
  if (!lower.includes('.') || lower.startsWith('.') || lower.endsWith('.')) {
    return false;
  }
  const labels = lower.split('.');
  const tld = labels[labels.length - 1] ?? '';
  if (!/^[a-z]{2,}$/i.test(tld)) {
    return false;
  }
  return labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

/**
 * Validates and normalizes the optional custom AI backend URL.
 * Supports bare domain names (auto-prefixed with https://) and enforces HTTPS on native Android.
 */
export function validateApiBaseUrl(rawUrl: string, requireHttps = false): ApiBaseUrlValidation {
  let trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      error:
        'Format URL server tidak valid (tidak boleh mengandung spasi). Contoh: https://financehub-api.run.app',
    };
  }

  if (!trimmed.includes('://')) {
    const isLocalBare =
      /^localhost(?::\d+)?(?:\/|$)/i.test(trimmed) ||
      /^127\.0\.0\.1(?::\d+)?(?:\/|$)/.test(trimmed);
    if (isLocalBare) {
      trimmed = `${requireHttps ? 'https' : 'http'}://${trimmed}`;
    } else if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?::\d{1,5})?(?:\/.*)?$/.test(trimmed)) {
      trimmed = `https://${trimmed}`;
    } else {
      return {
        valid: false,
        normalized: '',
        error: 'Format URL server tidak valid. Contoh: https://financehub-api.run.app',
      };
    }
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

  if (!isValidServerHostname(parsed.hostname)) {
    return {
      valid: false,
      normalized: '',
      error: 'Format domain URL server tidak valid. Contoh: https://financehub-api.run.app',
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
        'Aplikasi Android mewajibkan URL HTTPS yang terenkripsi (contoh: https://financehub-api.run.app).',
    };
  }

  if (!requireHttps && parsed.protocol === 'http:' && !isLocalHost) {
    return {
      valid: false,
      normalized: '',
      error: 'Gunakan protokol HTTPS untuk domain publik agar sesi aman.',
    };
  }

  const normalizedOrigin = parsed.origin.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-');
  const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname;
  const cleanNormalized = `${normalizedOrigin}${cleanPath}`.replace(/\/+$/, '');
  return { valid: true, normalized: cleanNormalized };
}

/**
 * Returns a shareable HTTPS backend origin from a browser origin (normalizing ais-dev -> ais-pre).
 */
export function getSuggestedWebServerUrl(origin?: string): string {
  const source =
    origin ?? (typeof window !== 'undefined' && window.location ? window.location.origin : '');
  const trimmed = source.trim().replace(/\/+$/, '');
  if (!trimmed.startsWith('https://')) {
    return '';
  }
  const normalized = trimmed.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-');
  const check = validateApiBaseUrl(normalized, true);
  return check.valid ? check.normalized : '';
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
      message: 'Google Play Services tidak tersedia atau perlu diperbarui pada perangkat ini.',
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
