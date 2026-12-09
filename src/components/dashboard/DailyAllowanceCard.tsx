import { useEffect, useMemo, useState } from 'react';
import { Gauge, Plus, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import type {
  DailyAllowanceSettings,
  SmartBudgetSettings,
  Transaction,
} from '../../types/finance';
import { calculateDailyAllowance } from '../../utils/budgetTools';
import { formatCompactIDR, formatIDR } from '../../utils/formatters';
import {
  Button,
  Card,
  Chip,
  CountUpValue,
  ProgressRing,
  type SemanticTone,
} from '../ui/DesignSystem';

interface DailyAllowanceCardProps {
  settings: DailyAllowanceSettings | null;
  smartBudgetSettings: SmartBudgetSettings | null;
  transactions: Transaction[];
  onOpenSetup: () => void;
  onOpenQuickAdd: () => void;
}

export function DailyAllowanceCard({
  settings,
  smartBudgetSettings,
  transactions,
  onOpenSetup,
  onOpenQuickAdd,
}: DailyAllowanceCardProps) {
  const result = useMemo(
    () => (settings ? calculateDailyAllowance(settings, transactions) : null),
    [settings, transactions]
  );

  const [selectedDayISO, setSelectedDayISO] = useState<string | null>(null);

  useEffect(() => {
    if (result?.todayISO) {
      setSelectedDayISO(result.todayISO);
    }
  }, [result?.todayISO]);

  if (!settings || !settings.isEnabled || !result) {
    const smartDailyHint =
      smartBudgetSettings && smartBudgetSettings.monthlyNetSalary > 0
        ? Math.round(
            ((smartBudgetSettings.monthlyNetSalary * smartBudgetSettings.wantsPct) / 100) /
              30
          )
        : 0;

    return (
      <Card variant="elevated" className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="h-11 w-11 rounded-[14px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] flex items-center justify-center shrink-0">
            <Gauge className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-sm sm:text-[15px] font-bold text-[var(--fh-text)]">
                Jatah Harian
              </h2>
              <Chip tone="electric">Kontrol Belanja</Chip>
            </div>
            <p className="mt-1 text-xs text-[var(--fh-text-muted)] leading-relaxed max-w-2xl">
              {settings && !settings.isEnabled
                ? 'Jatah Harian sedang dijeda. Aktifkan kembali untuk memantau sisa batas pengeluaran harian Anda.'
                : 'Tetapkan batas belanja maksimal per hari agar arus kas bulanan tetap aman dan terkendali.'}
              {smartDailyHint > 0 && (
                <span className="ml-1 text-[var(--fh-text-secondary)]">
                  Estimasi dari Smart Budget: ±{formatCompactIDR(smartDailyHint)}/hari.
                </span>
              )}
            </p>
          </div>
        </div>
        <Button type="button" variant="primary" size="sm" onClick={onOpenSetup}>
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {settings ? 'Aktifkan Jatah Harian' : 'Atur Jatah Harian'}
        </Button>
      </Card>
    );
  }

  const tone: SemanticTone =
    result.status === 'OVER'
      ? 'coral'
      : result.status === 'WARNING'
      ? 'amber'
      : 'mint';

  const statusLabel =
    result.status === 'OVER'
      ? 'Melebihi Batas'
      : result.status === 'WARNING'
      ? 'Mendekati Batas'
      : 'Aman';

  const remainingToneClass =
    result.remainingToday < 0
      ? 'text-[var(--fh-coral)]'
      : result.status === 'WARNING'
      ? 'text-[var(--fh-amber)]'
      : 'text-[var(--fh-mint)]';

  const maxBarScale = Math.max(
    1,
    ...result.history14Days.map((d) => Math.max(d.spent, d.limit))
  );

  const activeDay =
    result.history14Days.find((d) => d.dateISO === selectedDayISO) ??
    result.history14Days[result.history14Days.length - 1];

  return (
    <Card variant="elevated" className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-9 w-9 rounded-[12px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] flex items-center justify-center shrink-0">
            <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm sm:text-[15px] font-bold text-[var(--fh-text)]">
                Jatah Harian
              </h2>
              <Chip tone={tone}>{statusLabel}</Chip>
            </div>
            <p className="text-[11px] text-[var(--fh-text-muted)] truncate">
              {settings.dailyLimitOverride && settings.dailyLimitOverride > 0
                ? 'Batas manual'
                : 'Otomatis bulanan'}{' '}
              · Hari ke-{result.dayOfMonth} dari {result.daysInMonth}
              {settings.carryOverEnabled ? ' · Carry-over aktif' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button type="button" variant="secondary" size="sm" onClick={onOpenSetup}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Atur Batas
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={onOpenQuickAdd}>
            <Plus className="h-3.5 w-3.5" />
            Catat
          </Button>
        </div>
      </div>

      {/* Main Split: ProgressRing + Remaining Hero + Breakdown */}
      <div className="flex flex-col md:flex-row md:items-center gap-5">
        <div className="flex items-center gap-4 sm:gap-5 flex-1 min-w-0">
          <ProgressRing
            progress={result.usagePct}
            size={116}
            strokeWidth={10}
            tone={tone}
            ariaLabel={`Pemakaian jatah harian ${result.rawUsagePct}%`}
          >
            <span className="font-display text-lg font-bold text-[var(--fh-text)] tabular-nums-strict leading-none">
              {result.rawUsagePct}%
            </span>
            <span className="mt-1 text-[10px] font-medium text-[var(--fh-text-muted)]">
              terpakai
            </span>
          </ProgressRing>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-[var(--fh-text-muted)]">
              {result.remainingToday < 0
                ? 'Melebihi Batas Hari Ini'
                : 'Sisa Jatah Hari Ini'}
            </p>
            <p
              className={`mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight break-words ${remainingToneClass}`}
            >
              {result.remainingToday < 0 ? '-' : ''}
              <CountUpValue
                value={Math.abs(result.remainingToday)}
                formatter={formatIDR}
              />
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2.5 text-xs">
              <div className="min-w-0">
                <p className="text-[11px] text-[var(--fh-text-muted)] truncate">
                  Terpakai
                </p>
                <p className="font-mono font-semibold text-[var(--fh-text)] tabular-nums-strict truncate">
                  {formatCompactIDR(result.spentToday)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-[var(--fh-text-muted)] truncate">
                  Batas Efektif
                </p>
                <p className="font-mono font-semibold text-[var(--fh-text)] tabular-nums-strict truncate">
                  {formatCompactIDR(result.effectiveDailyLimit)}
                </p>
                {settings.carryOverEnabled && result.carryOverDelta !== 0 && (
                  <p
                    className={`text-[10px] font-mono truncate ${
                      result.carryOverDelta > 0
                        ? 'text-[var(--fh-mint)]'
                        : 'text-[var(--fh-amber)]'
                    }`}
                  >
                    {result.carryOverDelta > 0 ? '+' : '-'}
                    {formatCompactIDR(Math.abs(result.carryOverDelta))} carry
                  </p>
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-[var(--fh-text-muted)] truncate">
                  Proyeksi Bulan
                </p>
                <p
                  className={`font-mono font-semibold tabular-nums-strict truncate ${
                    result.projectedMonthlySpend > result.monthlyBudgetTotal &&
                    result.monthlyBudgetTotal > 0
                      ? 'text-[var(--fh-amber)]'
                      : 'text-[var(--fh-text)]'
                  }`}
                >
                  {formatCompactIDR(result.projectedMonthlySpend)}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 14-day interactive bar strip */}
        <div className="md:w-72 lg:w-80 rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 shrink-0">
          <div className="flex items-center justify-between text-[11px] mb-2.5">
            <span className="font-semibold text-[var(--fh-text-secondary)]">
              Ritme 14 Hari Terakhir
            </span>
            <span className="font-mono font-semibold text-[var(--fh-mint)]">
              {result.safeDaysLast14}/14 aman
            </span>
          </div>

          <div className="h-14 flex items-end justify-between gap-1">
            {result.history14Days.map((day) => {
              const heightPct =
                day.spent > 0
                  ? Math.max(12, Math.min(100, Math.round((day.spent / maxBarScale) * 100)))
                  : 8;
              const barColor =
                day.status === 'OVER'
                  ? 'bg-[var(--fh-coral)]'
                  : day.status === 'WARNING'
                  ? 'bg-[var(--fh-amber)]'
                  : day.spent === 0
                  ? 'bg-slate-600/35'
                  : 'bg-[var(--fh-mint)]';
              const isSelected = activeDay?.dateISO === day.dateISO;

              return (
                <button
                  key={day.dateISO}
                  type="button"
                  onClick={() => setSelectedDayISO(day.dateISO)}
                  title={`${day.label}: ${formatIDR(day.spent)}`}
                  aria-label={`${day.label}: terpakai ${formatIDR(day.spent)}`}
                  className={`flex-1 h-full flex flex-col items-center justify-end group cursor-pointer rounded-md p-0.5 transition-colors ${
                    isSelected ? 'bg-[var(--fh-surface-3)]' : 'hover:bg-[var(--fh-surface-3)]/50'
                  }`}
                >
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={`w-full rounded-t-[4px] transition-all duration-200 ${barColor} ${
                      day.isToday ? 'ring-1 ring-[var(--fh-accent)]' : ''
                    }`}
                  />
                </button>
              );
            })}
          </div>

          {activeDay && (
            <div className="mt-2 pt-2 border-t border-[var(--fh-border)] flex items-center justify-between text-[11px] text-[var(--fh-text-muted)]">
              <span className="font-medium text-[var(--fh-text-secondary)]">
                {activeDay.isToday ? `Hari Ini (${activeDay.label})` : activeDay.label}
              </span>
              <span className="font-mono tabular-nums-strict">
                <strong className="text-[var(--fh-text)]">
                  {formatCompactIDR(activeDay.spent)}
                </strong>{' '}
                / {formatCompactIDR(activeDay.limit)}
              </span>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
