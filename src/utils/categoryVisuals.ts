import type { CategoryType } from '../types/finance';

export interface CategoryIconPreset {
  emoji: string;
  label: string;
}

export const CATEGORY_ICON_PRESETS: readonly CategoryIconPreset[] = [
  { emoji: '🍽️', label: 'Makan' },
  { emoji: '☕', label: 'Kopi' },
  { emoji: '🛒', label: 'Belanja' },
  { emoji: '🚗', label: 'Transport' },
  { emoji: '⛽', label: 'Bensin' },
  { emoji: '🏠', label: 'Hunian' },
  { emoji: '⚡', label: 'Tagihan' },
  { emoji: '📱', label: 'Pulsa & Data' },
  { emoji: '🩺', label: 'Kesehatan' },
  { emoji: '🎓', label: 'Pendidikan' },
  { emoji: '🎬', label: 'Hiburan' },
  { emoji: '✈️', label: 'Liburan' },
  { emoji: '🎁', label: 'Hadiah' },
  { emoji: '👨‍👩‍👧', label: 'Keluarga' },
  { emoji: '💼', label: 'Gaji' },
  { emoji: '🏪', label: 'Usaha' },
  { emoji: '💰', label: 'Tabungan' },
  { emoji: '📈', label: 'Investasi' },
  { emoji: '⚙️', label: 'Operasional' },
  { emoji: '🐾', label: 'Peliharaan' },
  { emoji: '🎮', label: 'Game' },
  { emoji: '👕', label: 'Busana' },
  { emoji: '🕌', label: 'Sedekah' },
  { emoji: '📦', label: 'Lainnya' },
];

export const CATEGORY_COLOR_PRESETS: readonly string[] = [
  '#3B82F6', // Electric Blue
  '#10B981', // Mint Emerald
  '#F59E0B', // Amber Gold
  '#F43F5E', // Coral Rose
  '#8B5CF6', // Indigo Violet
  '#06B6D4', // Cyan Teal
  '#EA580C', // Warm Orange
  '#64748B', // Slate Neutral
];

export function resolveCategoryEmoji(
  category?: { name?: string; icon?: string; type?: CategoryType } | null
): string {
  const custom = category?.icon?.trim();
  if (custom) return custom;

  const n = (category?.name || '').toLowerCase();
  if (n.includes('kopi') || n.includes('cafe') || n.includes('kafe')) return '☕';
  if (n.includes('makan') || n.includes('minum') || n.includes('kuliner') || n.includes('dapur')) {
    return '🍽️';
  }
  if (n.includes('bensin') || n.includes('bbm') || n.includes('pertamax')) return '⛽';
  if (n.includes('transport') || n.includes('ojek') || n.includes('parkir') || n.includes('tol')) {
    return '🚗';
  }
  if (n.includes('sewa') || n.includes('kos') || n.includes('rumah') || n.includes('hunian')) {
    return '🏠';
  }
  if (
    n.includes('listrik') ||
    n.includes('air') ||
    n.includes('tagihan') ||
    n.includes('utilitas')
  ) {
    return '⚡';
  }
  if (n.includes('internet') || n.includes('wifi') || n.includes('pulsa') || n.includes('kuota')) {
    return '📱';
  }
  if (
    n.includes('belanja') ||
    n.includes('sembako') ||
    n.includes('pasar') ||
    n.includes('harian')
  ) {
    return '🛒';
  }
  if (n.includes('sehat') || n.includes('medis') || n.includes('obat') || n.includes('dokter')) {
    return '🩺';
  }
  if (
    n.includes('didik') ||
    n.includes('sekolah') ||
    n.includes('kuliah') ||
    n.includes('kursus')
  ) {
    return '🎓';
  }
  if (n.includes('hiburan') || n.includes('nonton') || n.includes('film') || n.includes('musik')) {
    return '🎬';
  }
  if (n.includes('game') || n.includes('gim')) return '🎮';
  if (n.includes('libur') || n.includes('travel') || n.includes('tiket')) return '✈️';
  if (n.includes('hadiah') || n.includes('kado')) return '🎁';
  if (n.includes('sedekah') || n.includes('zakat') || n.includes('donasi') || n.includes('infaq')) {
    return '🕌';
  }
  if (n.includes('keluarga') || n.includes('anak') || n.includes('orang tua')) return '👨‍👩‍👧';
  if (n.includes('gaji') || n.includes('honor') || n.includes('bonus')) return '💼';
  if (n.includes('usaha') || n.includes('bisnis') || n.includes('jual')) return '🏪';
  if (n.includes('invest') || n.includes('saham') || n.includes('emas') || n.includes('reksa')) {
    return '📈';
  }
  if (n.includes('tabung') || n.includes('darurat')) return '💰';
  if (n.includes('operasional') || n.includes('alat') || n.includes('servis')) return '⚙️';
  if (n.includes('baju') || n.includes('fashion') || n.includes('pakaian')) return '👕';

  return category?.type === 'INCOME' ? '💰' : '📦';
}
