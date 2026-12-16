import {
  SCHEMA_LIMITS,
  type AccountType,
  type ApprovalStatus,
  type TransactionType,
  type UserRole,
  type WorkspaceType,
} from '../types/finance.ts';

export const APP_LOCALE = 'id-ID';
export const APP_TIMEZONE = 'Asia/Makassar';

export function roundIDR(amount: number): number {
  const num = Number(amount);
  return Number.isFinite(num) ? Math.round(num) : 0;
}

export function formatIDR(amount: number): string {
  const rounded = roundIDR(amount);
  const absFormatted = new Intl.NumberFormat(APP_LOCALE, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.abs(rounded));
  return `${rounded < 0 ? '-' : ''}Rp ${absFormatted}`;
}

export function formatCompactIDR(amount: number): string {
  const rounded = roundIDR(amount);
  const abs = Math.abs(rounded);
  const sign = rounded < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}Rp ${(abs / 1_000_000_000).toFixed(1).replace('.', ',')} M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp ${(abs / 1_000_000).toFixed(1).replace('.', ',')} Jt`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp ${(abs / 1_000).toFixed(0)} Rb`;
  }
  return formatIDR(rounded);
}

/**
 * Parses user-typed Indonesian Rupiah input (e.g. "Rp 1.500.000", "-Rp 250.000", "1500000")
 * into a safe rounded integer. Supports optional leading negative sign.
 */
export function parseRupiahInput(raw: string, allowNegative = false): number {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return 0;
  const isNegative = allowNegative && trimmed.startsWith('-');
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (!digits) return 0;
  const numeric = Number.parseInt(digits, 10);
  if (!Number.isFinite(numeric)) return 0;
  return isNegative && numeric > 0 ? -numeric : numeric;
}

/**
 * Formats a numeric value or raw digit string as standardized Indonesian Rupiah input text
 * (e.g. "Rp 1.500.000", "-Rp 250.000") with spaced "Rp " and dot thousand separators.
 */
export function formatRupiahInput(
  value: number | string,
  options?: { allowNegative?: boolean; emptyWhenZero?: boolean }
): string {
  const allowNegative = options?.allowNegative ?? false;
  const emptyWhenZero = options?.emptyWhenZero ?? true;

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (allowNegative && trimmed === '-') return '-Rp ';
    const parsed = parseRupiahInput(trimmed, allowNegative);
    if (parsed === 0 && emptyWhenZero && !/\d/.test(trimmed)) return '';
    if (parsed === 0 && emptyWhenZero) return '';
    return formatIDR(parsed);
  }

  if (!Number.isFinite(value)) return '';
  const rounded = roundIDR(value);
  if (rounded === 0 && emptyWhenZero) return '';
  if (!allowNegative && rounded < 0) return formatIDR(Math.abs(rounded));
  return formatIDR(rounded);
}

/**
 * Parses YYYY-MM-DD strictly without shifting across device timezones.
 */
export function parseISODateParts(
  isoDate: string
): { year: number; month: number; day: number } | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return { year: y, month: m, day: d };
}

/**
 * Formats YYYY-MM-DD as DD/MM/YYYY in id-ID style without timezone shift.
 */
export function formatDateID(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = parseISODateParts(isoDate);
  if (!parts) return isoDate;
  return `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}/${parts.year}`;
}

/**
 * Formats YYYY-MM-DD as DD/MM (for compact chart axis labels).
 */
export function formatDateShortID(isoDate: string): string {
  const parts = parseISODateParts(isoDate);
  if (!parts) return isoDate;
  return `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}`;
}

/**
 * Formats YYYY-MM as Indonesian month + year (e.g., Des 2026) safely in Asia/Makassar.
 */
export function formatMonthYearID(yyyyMm: string): string {
  if (!/^\d{4}-\d{2}$/.test(yyyyMm)) return yyyyMm;
  const [y, m] = yyyyMm.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
  return new Intl.DateTimeFormat(APP_LOCALE, {
    month: 'short',
    year: 'numeric',
    timeZone: APP_TIMEZONE,
  }).format(dt);
}

/**
 * Formats YYYY-MM-DD in full Indonesian weekday/date using Asia/Makassar noon anchor to prevent date drift.
 */
export function formatDateFullID(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = parseISODateParts(isoDate);
  if (!parts) return isoDate;
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0));
  return new Intl.DateTimeFormat(APP_LOCALE, {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: APP_TIMEZONE,
  }).format(dt);
}

/**
 * Formats a Firestore Timestamp / Date / epoch-seconds object into DD/MM/YYYY HH:mm WITA (Asia/Makassar).
 */
export function formatTimestampID(
  ts?: Date | { toDate?: () => Date; seconds?: number } | null
): string {
  if (!ts) return '-';
  let dt: Date | null = null;
  if (ts instanceof Date) {
    dt = ts;
  } else if (typeof ts.toDate === 'function') {
    dt = ts.toDate();
  } else if (typeof ts.seconds === 'number') {
    dt = new Date(ts.seconds * 1000);
  }
  if (!dt || Number.isNaN(dt.getTime())) return '-';

  const formatted = new Intl.DateTimeFormat(APP_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: APP_TIMEZONE,
  }).format(dt);

  return `${formatted.replace('.', ':')} WITA`;
}

/**
 * Returns today's calendar date YYYY-MM-DD in Asia/Makassar (WITA) timezone.
 */
export function getTodayISO(
  referenceDate: Date = new Date(),
  timeZone: string = APP_TIMEZONE
): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(referenceDate);
}

/**
 * Adds/subtracts calendar days from a YYYY-MM-DD string safely in UTC-noon space (no DST/TZ drift).
 */
export function shiftISODate(isoDate: string, deltaDays: number): string {
  const parts = parseISODateParts(isoDate);
  if (!parts) return isoDate;
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays, 12, 0, 0));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function generateSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'id';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const id = `${cleanPrefix}_${rand}`;
  return id.slice(0, SCHEMA_LIMITS.idMaxLength);
}

export function clampString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function getWorkspaceTypeLabel(type: WorkspaceType): string {
  switch (type) {
    case 'PERSONAL':
      return 'Pribadi';
    case 'FAMILY':
      return 'Keluarga';
    case 'BUSINESS':
      return 'Bisnis';
  }
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'SUPER_ADMIN':
      return 'Super Admin';
    case 'OWNER':
      return 'Pemilik';
    case 'ADMIN':
      return 'Admin';
    case 'FINANCE':
      return 'Keuangan';
    case 'APPROVER':
      return 'Penyetuju';
    case 'MEMBER':
      return 'Anggota';
  }
}

export function getAccountTypeLabel(type: AccountType): string {
  switch (type) {
    case 'BANK':
      return 'Rekening Bank';
    case 'CASH':
      return 'Kas Tunai';
    case 'EWALLET':
      return 'Dompet Digital';
    case 'INVESTMENT':
      return 'Investasi';
    case 'OTHER':
      return 'Akun Lainnya';
  }
}

export function getTransactionTypeLabel(type: TransactionType): string {
  switch (type) {
    case 'INCOME':
      return 'Pemasukan';
    case 'EXPENSE':
      return 'Pengeluaran';
    case 'TRANSFER':
      return 'Transfer Antar Akun';
    case 'REFUND':
      return 'Pengembalian Dana (Refund)';
    case 'DEBT_PAYMENT':
      return 'Pembayaran Utang';
    case 'RECEIVABLE_PAYMENT':
      return 'Penerimaan Piutang';
    case 'ADJUSTMENT':
      return 'Penyesuaian Saldo';
  }
}

export function getApprovalStatusLabel(status: ApprovalStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'Disetujui';
    case 'PENDING':
      return 'Menunggu';
    case 'REJECTED':
      return 'Ditolak';
  }
}
