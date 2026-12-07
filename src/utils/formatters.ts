import { SCHEMA_LIMITS, type UserRole, type WorkspaceType, type AccountType, type TransactionType, type ApprovalStatus } from '../types/finance';

export function formatIDR(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatCompactIDR(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}Rp${(abs / 1_000_000_000).toFixed(1).replace('.', ',')} M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp${(abs / 1_000_000).toFixed(1).replace('.', ',')} Jt`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp${(abs / 1_000).toFixed(0)} Rb`;
  }
  return formatIDR(amount);
}

export function formatDateID(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateFullID(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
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
