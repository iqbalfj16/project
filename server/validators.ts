export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
export type AllowedAudioMime =
  | 'audio/webm'
  | 'audio/ogg'
  | 'audio/wav'
  | 'audio/mpeg'
  | 'audio/mp4'
  | 'audio/aac'
  | 'audio/flac';

const WORKSPACE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const STRICT_BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

export interface ValidatedInsightRequest {
  workspaceId: string;
  question: string;
  summary: Record<string, unknown>;
}

export interface ValidatedParseTextRequest {
  workspaceId: string;
  text: string;
  accountNames: string[];
  categoryNames: string[];
  todayISO: string;
}

export interface ValidatedVoiceRequest {
  workspaceId: string;
  audioBytes: Buffer;
  audioBase64Clean: string;
  mimeType: AllowedAudioMime;
  accountNames: string[];
  categoryNames: string[];
  todayISO: string;
}

export interface ValidatedReceiptRequest {
  workspaceId: string;
  imageBytes: Buffer;
  imageBase64Clean: string;
  mimeType: AllowedImageMime;
  accountNames: string[];
  categoryNames: string[];
  todayISO: string;
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export function sanitizeStringList(
  raw: unknown,
  maxItems: number,
  maxLen: number
): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, maxLen);
    if (clean) result.push(clean);
    if (result.length >= maxItems) break;
  }
  return result;
}

export function sanitizeTodayISO(raw: unknown): string {
  if (typeof raw === 'string' && ISO_DATE_REGEX.test(raw.trim())) {
    return raw.trim();
  }
  return new Date().toISOString().slice(0, 10);
}

export function validateWorkspaceId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!WORKSPACE_ID_REGEX.test(trimmed)) return null;
  return trimmed;
}

export function decodeStrictBase64(
  raw: unknown,
  maxDecodedBytes: number,
  minDecodedBytes = 16
): { ok: true; bytes: Buffer; base64Clean: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Payload media tidak valid.' };
  }
  // Strip optional data URI prefix safely if accidentally passed, then validate pure base64
  const trimmed = raw.trim().replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!trimmed) {
    return { ok: false, error: 'Data media kosong.' };
  }
  const estimatedBytes = Math.floor((trimmed.length * 3) / 4);
  if (estimatedBytes > maxDecodedBytes) {
    return {
      ok: false,
      error: `Ukuran file melebihi batas maksimal (${Math.round(maxDecodedBytes / (1024 * 1024))} MB).`,
    };
  }
  if (trimmed.length % 4 !== 0 || !STRICT_BASE64_REGEX.test(trimmed)) {
    return { ok: false, error: 'Format encoding media tidak valid atau rusak.' };
  }
  const bytes = Buffer.from(trimmed, 'base64');
  if (bytes.length < minDecodedBytes || bytes.length > maxDecodedBytes) {
    return {
      ok: false,
      error:
        bytes.length < minDecodedBytes
          ? 'File media terlalu kecil atau korup.'
          : `Ukuran file melebihi batas maksimal (${Math.round(maxDecodedBytes / (1024 * 1024))} MB).`,
    };
  }
  return { ok: true, bytes, base64Clean: trimmed };
}

/**
 * Detects real image format from file magic bytes (never trusts client MIME alone).
 */
export function detectImageFormat(bytes: Buffer): AllowedImageMime | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP: RIFF....WEBP
  if (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  // GIF: GIF87a / GIF89a
  const gifHead = bytes.subarray(0, 6).toString('ascii');
  if (gifHead === 'GIF87a' || gifHead === 'GIF89a') {
    return 'image/gif';
  }
  return null;
}

/**
 * Detects real audio format from container magic bytes (never trusts browser MIME alone).
 */
export function detectAudioFormat(bytes: Buffer): AllowedAudioMime | null {
  if (bytes.length < 12) return null;

  // WebM / EBML: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'audio/webm';
  }
  // OGG: OggS
  if (bytes.subarray(0, 4).toString('ascii') === 'OggS') {
    return 'audio/ogg';
  }
  // WAV: RIFF....WAVE
  if (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'audio/wav';
  }
  // FLAC: fLaC
  if (bytes.subarray(0, 4).toString('ascii') === 'fLaC') {
    return 'audio/flac';
  }
  // MP4 / M4A: ....ftyp
  if (bytes.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'audio/mp4';
  }
  // MP3 with ID3 tag
  if (bytes.subarray(0, 3).toString('ascii') === 'ID3') {
    return 'audio/mpeg';
  }
  // ADTS AAC frame sync: 1111 1111 1111 x00x (FF F0..FF F9)
  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) {
    return 'audio/aac';
  }
  // Raw MP3 MPEG frame sync: FF FB, FF F3, FF F2, FF E3
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    return 'audio/mpeg';
  }
  return null;
}

export function validateInsightPayload(body: unknown): ValidationResult<ValidatedInsightRequest> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Payload permintaan tidak valid.' };
  }
  const obj = body as Record<string, unknown>;
  const workspaceId = validateWorkspaceId(obj.workspaceId);
  if (!workspaceId) {
    return { ok: false, error: 'ID ruang kerja wajib valid.' };
  }
  if (typeof obj.question !== 'string' || !obj.question.trim() || obj.question.length > 1000) {
    return { ok: false, error: 'Pertanyaan analisis tidak valid (maksimal 1000 karakter).' };
  }
  if (!obj.summary || typeof obj.summary !== 'object' || Array.isArray(obj.summary)) {
    return { ok: false, error: 'Ringkasan data ruang kerja tidak tersedia.' };
  }
  const serializedSummary = JSON.stringify(obj.summary);
  if (serializedSummary.length > 32 * 1024) {
    return { ok: false, error: 'Ukuran ringkasan ruang kerja melebihi batas.' };
  }
  return {
    ok: true,
    data: {
      workspaceId,
      question: obj.question.trim(),
      summary: obj.summary as Record<string, unknown>,
    },
  };
}

export function validateParseTextPayload(
  body: unknown
): ValidationResult<ValidatedParseTextRequest> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Payload permintaan tidak valid.' };
  }
  const obj = body as Record<string, unknown>;
  const workspaceId = validateWorkspaceId(obj.workspaceId);
  if (!workspaceId) {
    return { ok: false, error: 'ID ruang kerja wajib valid.' };
  }
  if (typeof obj.text !== 'string' || !obj.text.trim() || obj.text.length > 800) {
    return { ok: false, error: 'Teks transaksi tidak valid (maksimal 800 karakter).' };
  }
  return {
    ok: true,
    data: {
      workspaceId,
      text: obj.text.trim(),
      accountNames: sanitizeStringList(obj.accountNames, 50, 80),
      categoryNames: sanitizeStringList(obj.categoryNames, 100, 60),
      todayISO: sanitizeTodayISO(obj.todayISO),
    },
  };
}

export function validateVoicePayload(body: unknown): ValidationResult<ValidatedVoiceRequest> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Payload permintaan suara tidak valid.' };
  }
  const obj = body as Record<string, unknown>;
  const workspaceId = validateWorkspaceId(obj.workspaceId);
  if (!workspaceId) {
    return { ok: false, error: 'ID ruang kerja wajib valid.' };
  }
  // Max 7.5 MB decoded audio (~10 MB base64)
  const decoded = decodeStrictBase64(obj.audioBase64, 7.5 * 1024 * 1024, 64);
  if (!decoded.ok) {
    return {
      ok: false,
      error: 'error' in decoded ? decoded.error : 'Payload audio tidak valid.',
    };
  }
  const detectedMime = detectAudioFormat(decoded.bytes);
  if (!detectedMime) {
    return {
      ok: false,
      error: 'Format berkas audio tidak dikenali atau tidak didukung. Gunakan WebM, OGG, MP3, WAV, atau M4A.',
    };
  }
  return {
    ok: true,
    data: {
      workspaceId,
      audioBytes: decoded.bytes,
      audioBase64Clean: decoded.base64Clean,
      mimeType: detectedMime,
      accountNames: sanitizeStringList(obj.accountNames, 50, 80),
      categoryNames: sanitizeStringList(obj.categoryNames, 100, 60),
      todayISO: sanitizeTodayISO(obj.todayISO),
    },
  };
}

export function validateReceiptPayload(body: unknown): ValidationResult<ValidatedReceiptRequest> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Payload permintaan struk tidak valid.' };
  }
  const obj = body as Record<string, unknown>;
  const workspaceId = validateWorkspaceId(obj.workspaceId);
  if (!workspaceId) {
    return { ok: false, error: 'ID ruang kerja wajib valid.' };
  }
  // Max 6 MB decoded image (~8 MB base64)
  const decoded = decodeStrictBase64(obj.imageBase64, 6 * 1024 * 1024, 64);
  if (!decoded.ok) {
    return {
      ok: false,
      error: 'error' in decoded ? decoded.error : 'Payload gambar tidak valid.',
    };
  }
  const detectedMime = detectImageFormat(decoded.bytes);
  if (!detectedMime) {
    return {
      ok: false,
      error: 'Format gambar tidak dikenali. Unggah foto JPG, PNG, WEBP, atau GIF yang valid.',
    };
  }
  return {
    ok: true,
    data: {
      workspaceId,
      imageBytes: decoded.bytes,
      imageBase64Clean: decoded.base64Clean,
      mimeType: detectedMime,
      accountNames: sanitizeStringList(obj.accountNames, 50, 80),
      categoryNames: sanitizeStringList(obj.categoryNames, 100, 60),
      todayISO: sanitizeTodayISO(obj.todayISO),
    },
  };
}
