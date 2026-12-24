import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Plus,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type { DailyAllowanceSettings, SmartBudgetSettings, Transaction } from '../../types/finance';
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
  hideAmounts?: boolean;
  simpleMode?: boolean;
}

export function DailyAllowanceCard({
  settings,
  smartBudgetSettings,
  transactions,
  onOpenSetup,
  onOpenQuickAdd,
  hideAmounts = false,
  simpleMode = false,
}: DailyAllowanceCardProps) {
  const result = useMemo(
    () => (settings ? calculateDailyAllowance(settings, transactions) : null),
    [settings, transactions]
  );

  const [selectedDayISO, setSelectedDayISO] = useState<string | null>(null);

  if (!settings || !settings.isEnabled || !result) {
    const smartDailyHint =
      smartBudgetSettings && smartBudgetSettings.monthlyNetSalary > 0
        ? Math.round(
            (smartBudgetSettings.monthlyNetSalary * smartBudgetSettings.wantsPct) / 100 / 30
          )
        : 0;

    return (
      <Card
        variant="default"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="h-11 w-11 rounded-full bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] flex items-center justify-center shrink-0">
            <Gauge className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
                Jatah Harian
              </h2>
              <Chip tone="teal">Kontrol Belanja</Chip>
            </div>
            <p className="mt-1 text-xs text-[var(--fh-text-secondary)] leading-relaxed max-w-2xl">
              {settings && !settings.isEnabled
                ? 'Jatah Harian sedang dijeda. Aktifkan kembali untuk memantau sisa batas pengeluaran harian Anda.'
                : 'Tetapkan batas belanja maksimal per hari agar arus kas bulanan tetap aman dan terkendali.'}
              {smartDailyHint > 0 && !hideAmounts && (
                <span className="ml-1 font-medium text-[var(--fh-text)]">
                  Estimasi dari Smart Budget: ±{formatCompactIDR(smartDailyHint)}/hari.
                </span>
              )}
            </p>
          </div>
        </div>
        <Button type="button" variant="teal" size="sm" onClick={onOpenSetup}>
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          {settings ? 'Aktifkan Jatah Harian' : 'Atur Jatah Harian'}
        </Button>
      </Card>
    );
  }

  const tone: SemanticTone =
    result.status === 'OVER' ? 'coral' : result.status === 'WARNING' ? 'amber' : 'mint';

  const statusLabel =
    result.status === 'OVER'
      ? 'Melebihi Batas'
      : result.status === 'WARNING'
        ? 'Mendekati Batas'
        : 'Aman';

  const StatusIcon =
    result.status === 'OVER'
      ? ShieldAlert
      : result.status === 'WARNING'
        ? AlertTriangle
        : CheckCircle2;

  const remainingToneClass =
    result.remainingToday < 0
      ? 'text-[var(--fh-coral)]'
      : result.status === 'WARNING'
        ? 'text-[var(--fh-amber)]'
        : 'text-[var(--fh-mint)]';

  const maxBarScale = Math.max(1, ...result.history14Days.map((d) => Math.max(d.spent, d.limit)));

  const activeDay =
    result.history14Days.find((d) => d.dateISO === selectedDayISO) ??
    result.history14Days[result.history14Days.length - 1];

  return (
    <Card variant="default" className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="h-10 w-10 rounded-full bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
                Jatah Harian
              </h2>
              <Chip
                tone={tone}
                icon={
                  <StatusIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                }
              >
                {statusLabel}
              </Chip>
            </div>
            <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)]">
              {settings.dailyLimitOverride && settings.dailyLimitOverride > 0
                ? 'Batas manual'
                : 'Otomatis bulanan'}{' '}
              · Hari ke-{result.dayOfMonth} dari {result.daysInMonth}
              {settings.carryOverEnabled ? ' · Carry-over aktif' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button type="button" variant="secondary" size="sm" onClick={onOpenSetup}>
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            Atur Batas
          </Button>
          <Button
            type="button"
            variant="teal"
            size="sm"
            onClick={onOpenQuickAdd}
            className="hidden md:inline-flex"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Catat
          </Button>
        </div>
      </div>

      {/* Main Split: ProgressRing + Remaining Hero + Breakdown */}
      <div className="flex flex-col md:flex-row md:items-center gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5 flex-1 min-w-0">
          <ProgressRing
            progress={result.usagePct}
            size={116}
            strokeWidth={10}
            tone={tone}
            ariaLabel={`Pemakaian jatah harian ${result.rawUsagePct}%, status ${statusLabel}`}
          >
            <span className="font-display text-lg font-bold text-[var(--fh-text)] tabular-nums-strict leading-none">
              {result.rawUsagePct}%
            </span>
            <span className="mt-1 text-xs font-medium text-[var(--fh-text-secondary)]">
              terpakai
            </span>
          </ProgressRing>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-[var(--fh-text-secondary)]">
              {result.remainingToday < 0 ? 'Melebihi Batas Hari Ini' : 'Sisa Jatah Hari Ini'}
            </p>
            <p
              className={`mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight break-words tabular-nums-strict ${remainingToneClass}`}
            >
              {hideAmounts ? (
                'Rp ••••••••'
              ) : (
                <>
                  {result.remainingToday < 0 ? '-' : ''}
                  <CountUpValue value={Math.abs(result.remainingToday)} formatter={formatIDR} />
                </>
              )}
            </p>
            <div
              className={`mt-3 grid ${simpleMode ? 'grid-cols-2' : 'grid-cols-3'} gap-2.5 text-xs`}
            >
              <div className="min-w-0">
                <p className="text-xs text-[var(--fh-text-secondary)] truncate">Terpakai</p>
                <p className="font-semibold text-[var(--fh-text)] tabular-nums-strict truncate">
                  {hideAmounts ? 'Rp ••••••' : formatCompactIDR(result.spentToday)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-xs text-[var(--fh-text-secondary)] truncate">Batas Efektif</p>
                <p className="font-semibold text-[var(--fh-text)] tabular-nums-strict truncate">
                  {hideAmounts ? 'Rp ••••••' : formatCompactIDR(result.effectiveDailyLimit)}
                </p>
                {!simpleMode &&
                  settings.carryOverEnabled &&
                  result.carryOverDelta !== 0 &&
                  !hideAmounts && (
                    <p
                      className={`text-xs truncate ${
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
              {!simpleMode && (
                <div className="min-w-0">
                  <p className="text-xs text-[var(--fh-text-secondary)] truncate">Proyeksi Bulan</p>
                  <p
                    className={`font-semibold tabular-nums-strict truncate ${
                      result.projectedMonthlySpend > result.monthlyBudgetTotal &&
                      result.monthlyBudgetTotal > 0
                        ? 'text-[var(--fh-amber)]'
                        : 'text-[var(--fh-text)]'
                    }`}
                  >
                    {hideAmounts ? 'Rp ••••••' : formatCompactIDR(result.projectedMonthlySpend)}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 14-day interactive bar strip (7 days on mobile for wider touch targets; hidden in Mode Sederhana) */}
        {!simpleMode && (
          <div className="md:w-72 lg:w-80 rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-3)]/45 p-3.5 shrink-0">
            <div className="flex items-center justify-between gap-2 text-xs mb-2.5">
              <span className="font-semibold text-[var(--fh-text-secondary)]">
                <span className="sm:hidden">Ritme 7 Hari Terakhir</span>
                <span className="hidden sm:inline">Ritme 14 Hari Terakhir</span>
              </span>
              <span className="font-semibold text-[var(--fh-mint)] tabular-nums-strict">
                <span className="sm:hidden">
                  {
                    result.history14Days
                      .slice(-7)
                      .filter((d) => d.status !== 'OVER' && d.status !== 'WARNING').length
                  }
                  /7 aman
                </span>
                <span className="hidden sm:inline">{result.safeDaysLast14}/14 aman</span>
              </span>
            </div>

            <div className="h-14 flex items-end justify-between gap-1.5 sm:gap-1">
              {result.history14Days.map((day, idx) => {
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
                        ? 'bg-slate-400/45 dark:bg-slate-600/45'
                        : 'bg-[var(--fh-mint)]';
                const dayStatusText =
                  day.status === 'OVER'
                    ? 'melebihi batas'
                    : day.status === 'WARNING'
                      ? 'mendekati batas'
                      : 'aman';
                const isSelected = activeDay?.dateISO === day.dateISO;
                const hideOnMobile = idx < result.history14Days.length - 7;

                return (
                  <button
                    key={day.dateISO}
                    type="button"
                    onClick={() => setSelectedDayISO(day.dateISO)}
                    title={`${day.label}: ${hideAmounts ? 'Tersembunyi' : formatIDR(day.spent)} (${dayStatusText})`}
                    aria-label={`${day.label}: ${
                      hideAmounts ? 'nominal disembunyikan' : `terpakai ${formatIDR(day.spent)}`
                    }, status ${dayStatusText}`}
                    aria-pressed={isSelected}
                    className={`fh-press flex-1 min-h-[48px] h-full flex-col items-center justify-end group cursor-pointer rounded-[8px] p-0.5 ${
                      hideOnMobile ? 'hidden sm:flex' : 'flex'
                    } ${
                      isSelected
                        ? 'bg-[var(--fh-surface)] border border-[var(--fh-border-strong)]'
                        : 'hover:bg-[var(--fh-surface)]/60'
                    }`}
                  >
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-full transition-[opacity,transform] duration-200 ${barColor} ${
                        day.isToday ? 'ring-1 ring-[var(--fh-teal)]' : ''
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {activeDay && (
              <div className="mt-2.5 pt-2 border-t border-[var(--fh-border)] flex items-center justify-between gap-2 text-xs text-[var(--fh-text-secondary)]">
                <span className="font-medium">
                  {activeDay.isToday ? `Hari Ini (${activeDay.label})` : activeDay.label}
                </span>
                <span className="tabular-nums-strict">
                  <strong className="text-[var(--fh-text)]">
                    {hideAmounts ? 'Rp ••••••' : formatCompactIDR(activeDay.spent)}
                  </strong>{' '}
                  / {hideAmounts ? 'Rp ••••••' : formatCompactIDR(activeDay.limit)}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
