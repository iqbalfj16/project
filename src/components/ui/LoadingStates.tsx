import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './DesignSystem';

export function RouteLoadingSkeleton() {
  return (
    <div className="space-y-4 fh-skeleton" aria-busy="true" aria-label="Memuat halaman">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-2">
          <div className="h-4 w-32 rounded-[8px] bg-[var(--fh-surface-3)]" />
          <div className="h-7 w-56 rounded-[12px] bg-[var(--fh-surface-3)]" />
        </div>
        <div className="h-12 w-40 rounded-[12px] bg-[var(--fh-surface-3)]" />
      </div>
      <div className="h-44 rounded-[20px] fh-surface-card" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((item) => (
          <div key={item} className="h-28 rounded-[16px] fh-surface-card" />
        ))}
      </div>
    </div>
  );
}

export function ChartSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6 fh-skeleton" aria-busy="true">
      <div className="lg:col-span-2 rounded-[16px] fh-surface-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="h-5 w-48 rounded-[8px] bg-[var(--fh-surface-3)]" />
          <div className="h-10 w-36 rounded-[12px] bg-[var(--fh-surface-3)]" />
        </div>
        <div className="h-60 rounded-[16px] bg-[var(--fh-surface-3)]/70" />
      </div>
      <div className="rounded-[16px] fh-surface-card p-5 space-y-4">
        <div className="h-5 w-40 rounded-[8px] bg-[var(--fh-surface-3)]" />
        <div className="h-40 w-40 mx-auto rounded-full bg-[var(--fh-surface-3)]/70" />
        <div className="space-y-2">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-3.5 rounded-[8px] bg-[var(--fh-surface-3)]" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function TransactionsListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="divide-y divide-[var(--fh-border)] fh-skeleton" aria-busy="true">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="p-4 flex items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-[var(--fh-surface-3)] shrink-0" />
          <div className="space-y-2 flex-1 min-w-0">
            <div className="h-4 w-48 max-w-full rounded-[8px] bg-[var(--fh-surface-3)]" />
            <div className="h-3 w-32 rounded-[8px] bg-[var(--fh-surface-3)]/80" />
          </div>
          <div className="h-4 w-24 rounded-[8px] bg-[var(--fh-surface-3)] shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function InlineRetryBanner({
  message,
  onRetry,
  retryLabel = 'Coba Lagi',
}: {
  message: string;
  onRetry: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="rounded-[16px] border border-rose-500/35 bg-[var(--fh-coral-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fh-coral)]">
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
        <span className="truncate">{message}</span>
      </div>
      <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
        <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
        {retryLabel}
      </Button>
    </div>
  );
}
