import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Lock,
  Pencil,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { Transaction } from '../../types/finance';
import {
  formatDateID,
  formatIDR,
  getApprovalStatusLabel,
  getTransactionTypeLabel,
} from '../../utils/formatters';
import { CategoryIconBadge, StatusLabel } from '../ui/DesignSystem';

export const VIRTUALIZATION_THRESHOLD = 30;
const DEFAULT_MOBILE_ROW_HEIGHT = 128;
const DEFAULT_DESKTOP_ROW_HEIGHT = 72;
const OVERSCAN_COUNT = 6;

export interface VisibleRange {
  startIndex: number;
  endIndex: number;
  topPadding: number;
  bottomPadding: number;
}

export function computeVirtualWindow(params: {
  totalCount: number;
  estimatedRowHeight: number;
  scrollY: number;
  viewportHeight: number;
  listTopOffset: number;
  overscan?: number;
}): VisibleRange {
  const {
    totalCount,
    estimatedRowHeight,
    scrollY,
    viewportHeight,
    listTopOffset,
    overscan = OVERSCAN_COUNT,
  } = params;

  if (totalCount === 0) {
    return { startIndex: 0, endIndex: 0, topPadding: 0, bottomPadding: 0 };
  }
  if (totalCount < VIRTUALIZATION_THRESHOLD) {
    return { startIndex: 0, endIndex: totalCount, topPadding: 0, bottomPadding: 0 };
  }

  const rowH = Math.max(40, estimatedRowHeight);
  const relativeScrollTop = Math.max(0, scrollY - listTopOffset);
  const visibleStart = Math.floor(relativeScrollTop / rowH);
  const visibleRows = Math.ceil(Math.max(400, viewportHeight) / rowH);

  const startIndex = Math.max(0, visibleStart - overscan);
  const endIndex = Math.min(totalCount, visibleStart + visibleRows + overscan);

  return {
    startIndex,
    endIndex,
    topPadding: startIndex * rowH,
    bottomPadding: Math.max(0, (totalCount - endIndex) * rowH),
  };
}

interface VirtualizedTransactionListProps {
  items: Transaction[];
  accountNameMap: Map<string, string>;
  formatTxCategoryLabel: (tx: Transaction) => string;
  getAmountDisplayMeta: (tx: Transaction) => { isPos: boolean; isTrf: boolean };
  canEditTx: (tx: Transaction) => boolean;
  canDeleteTx: (tx: Transaction) => boolean;
  onSelectTx: (tx: Transaction) => void;
  onEditTx: (tx: Transaction) => void;
  onDeleteTx: (tx: Transaction) => void;
}

function getApprovalTone(status: Transaction['approvalStatus']): 'mint' | 'amber' | 'coral' {
  if (status === 'APPROVED') return 'mint';
  if (status === 'PENDING') return 'amber';
  return 'coral';
}

function TxDirectionBadge({
  tx,
  isPos,
  isTrf,
  categoryLabel,
}: {
  tx: Transaction;
  isPos: boolean;
  isTrf: boolean;
  categoryLabel: string;
}) {
  if (isTrf) {
    return (
      <CategoryIconBadge
        tone="teal"
        size="md"
        icon={<ArrowLeftRight className="h-4 w-4" strokeWidth={2} />}
      />
    );
  }
  if (tx.type === 'ADJUSTMENT') {
    return (
      <CategoryIconBadge
        tone="amber"
        size="md"
        icon={<SlidersHorizontal className="h-4 w-4" strokeWidth={2} />}
      />
    );
  }
  if (categoryLabel) {
    return (
      <CategoryIconBadge
        categoryKey={categoryLabel}
        size="md"
        icon={
          isPos ? (
            <ArrowDownLeft className="h-4 w-4" strokeWidth={2} />
          ) : (
            <ArrowUpRight className="h-4 w-4" strokeWidth={2} />
          )
        }
      />
    );
  }
  if (isPos) {
    return (
      <CategoryIconBadge
        tone="mint"
        size="md"
        icon={<ArrowDownLeft className="h-4 w-4" strokeWidth={2} />}
      />
    );
  }
  return (
    <CategoryIconBadge
      tone="rose"
      size="md"
      icon={<ArrowUpRight className="h-4 w-4" strokeWidth={2} />}
    />
  );
}

export function VirtualizedTransactionList({
  items,
  accountNameMap,
  formatTxCategoryLabel,
  getAmountDisplayMeta,
  canEditTx,
  canDeleteTx,
  onSelectTx,
  onEditTx,
  onDeleteTx,
}: VirtualizedTransactionListProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollState, setScrollState] = useState({
    scrollY: 0,
    viewportHeight: 800,
    listTopOffset: 0,
    isMobile: false,
  });

  const shouldVirtualize = items.length >= VIRTUALIZATION_THRESHOLD;

  useEffect(() => {
    if (!shouldVirtualize || typeof window === 'undefined') return;

    let rafId = 0;
    const measure = () => {
      rafId = 0;
      const rectTop = containerRef.current
        ? containerRef.current.getBoundingClientRect().top + window.scrollY
        : 0;
      setScrollState({
        scrollY: window.scrollY,
        viewportHeight: window.innerHeight || 800,
        listTopOffset: rectTop,
        isMobile: window.innerWidth < 768,
      });
    };

    const scheduleMeasure = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [shouldVirtualize, items.length]);

  const mobileWindow = useMemo(
    () =>
      computeVirtualWindow({
        totalCount: items.length,
        estimatedRowHeight: DEFAULT_MOBILE_ROW_HEIGHT,
        scrollY: scrollState.scrollY,
        viewportHeight: scrollState.viewportHeight,
        listTopOffset: scrollState.listTopOffset,
      }),
    [items.length, scrollState]
  );

  const desktopWindow = useMemo(
    () =>
      computeVirtualWindow({
        totalCount: items.length,
        estimatedRowHeight: DEFAULT_DESKTOP_ROW_HEIGHT,
        scrollY: scrollState.scrollY,
        viewportHeight: scrollState.viewportHeight,
        listTopOffset: scrollState.listTopOffset + 40,
      }),
    [items.length, scrollState]
  );

  const mobileSlice = items.slice(mobileWindow.startIndex, mobileWindow.endIndex);
  const desktopSlice = items.slice(desktopWindow.startIndex, desktopWindow.endIndex);

  return (
    <div ref={containerRef} data-virtualized={shouldVirtualize ? 'true' : 'false'}>
      {/* Mobile Card List (Zero Horizontal Overflow on Android, 48dp Touch Targets) */}
      <div className="md:hidden divide-y divide-[var(--fh-border)]">
        {mobileWindow.topPadding > 0 && (
          <div style={{ height: `${mobileWindow.topPadding}px` }} aria-hidden="true" />
        )}
        {mobileSlice.map((tx) => {
          const { isPos, isTrf } = getAmountDisplayMeta(tx);
          const editable = canEditTx(tx);
          const deletable = canDeleteTx(tx);
          const fromAcc = accountNameMap.get(tx.accountId) ?? tx.accountId;
          const toAcc = tx.toAccountId
            ? (accountNameMap.get(tx.toAccountId) ?? tx.toAccountId)
            : null;
          const categoryLabel = formatTxCategoryLabel(tx) || getTransactionTypeLabel(tx.type);
          const signPrefix = isTrf ? '' : isPos ? '+' : '-';

          return (
            <div
              key={tx.id}
              className="p-4 space-y-2.5 hover:bg-[var(--fh-surface-3)]/35 transition-colors"
            >
              <button
                type="button"
                onClick={() => onSelectTx(tx)}
                aria-label={`Lihat detail transaksi ${tx.description}, ${getTransactionTypeLabel(tx.type)}, ${signPrefix}${formatIDR(tx.amount)}`}
                className="fh-press w-full min-h-[48px] text-left flex items-start justify-between gap-3 cursor-pointer rounded-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-teal)]"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <TxDirectionBadge
                    tx={tx}
                    isPos={isPos}
                    isTrf={isTrf}
                    categoryLabel={formatTxCategoryLabel(tx)}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[var(--fh-text)] break-words leading-snug">
                      {tx.description}
                    </p>
                    <p className="mt-1 text-xs text-[var(--fh-text-secondary)] break-words">
                      {formatDateID(tx.transactionDate)} ·{' '}
                      {toAcc ? `${fromAcc} → ${toAcc}` : fromAcc}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--fh-text-muted)]">
                      <span>{categoryLabel}</span>
                      <span aria-hidden="true">·</span>
                      <StatusLabel
                        tone={getApprovalTone(tx.approvalStatus)}
                        label={getApprovalStatusLabel(tx.approvalStatus)}
                      />
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p
                    className={`text-sm font-mono tabular-nums-strict font-bold whitespace-nowrap ${
                      isTrf
                        ? 'text-[var(--fh-teal)]'
                        : isPos
                          ? 'text-[var(--fh-mint)]'
                          : 'text-[var(--fh-coral)]'
                    }`}
                  >
                    {signPrefix}
                    {formatIDR(tx.amount)}
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-[var(--fh-text-muted)] whitespace-nowrap">
                    {isTrf ? 'Transfer' : isPos ? 'Masuk' : 'Keluar'}
                  </p>
                </div>
              </button>

              {(editable || deletable) && (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
                  {editable && (
                    <button
                      type="button"
                      onClick={() => onEditTx(tx)}
                      aria-label={`Edit transaksi ${tx.description}`}
                      className="fh-press min-h-[48px] inline-flex items-center gap-1.5 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3.5 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                  )}
                  {deletable && (
                    <button
                      type="button"
                      onClick={() => onDeleteTx(tx)}
                      aria-label={`Hapus transaksi ${tx.description}`}
                      className="fh-press min-h-[48px] inline-flex items-center gap-1.5 rounded-[12px] border border-rose-500/25 bg-[var(--fh-coral-soft)] px-3.5 text-xs font-semibold text-[var(--fh-coral)] hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {mobileWindow.bottomPadding > 0 && (
          <div style={{ height: `${mobileWindow.bottomPadding}px` }} aria-hidden="true" />
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--fh-border)] text-xs font-semibold text-[var(--fh-text-secondary)] bg-[var(--fh-surface-1)]/80">
              <th className="py-3.5 px-4 whitespace-nowrap">Tanggal</th>
              <th className="py-3.5 px-4">Deskripsi</th>
              <th className="py-3.5 px-4 whitespace-nowrap">Akun</th>
              <th className="py-3.5 px-4 whitespace-nowrap">Kategori</th>
              <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
              <th className="py-3.5 px-4 text-right whitespace-nowrap">Nominal</th>
              <th className="py-3.5 px-4 text-right whitespace-nowrap">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--fh-border)] text-sm">
            {desktopWindow.topPadding > 0 && (
              <tr aria-hidden="true">
                <td colSpan={7} style={{ height: `${desktopWindow.topPadding}px`, padding: 0 }} />
              </tr>
            )}
            {desktopSlice.map((tx) => {
              const { isPos, isTrf } = getAmountDisplayMeta(tx);
              const editable = canEditTx(tx);
              const deletable = canDeleteTx(tx);
              const signPrefix = isTrf ? '' : isPos ? '+' : '-';

              return (
                <tr
                  key={tx.id}
                  onClick={() => onSelectTx(tx)}
                  className="hover:bg-[var(--fh-surface-3)]/45 transition-colors cursor-pointer"
                >
                  <td className="py-3.5 px-4 text-xs text-[var(--fh-text-secondary)] whitespace-nowrap tabular-nums-strict">
                    {formatDateID(tx.transactionDate)}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <TxDirectionBadge
                        tx={tx}
                        isPos={isPos}
                        isTrf={isTrf}
                        categoryLabel={formatTxCategoryLabel(tx)}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--fh-text)] break-words">
                          {tx.description}
                        </p>
                        <p className="text-xs text-[var(--fh-text-muted)]">
                          {getTransactionTypeLabel(tx.type)} · {tx.createdByName}
                          {tx.referenceNumber ? ` · Ref: ${tx.referenceNumber}` : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[var(--fh-text-secondary)] whitespace-nowrap">
                    {accountNameMap.get(tx.accountId) ?? tx.accountId}
                    {tx.toAccountId && ` → ${accountNameMap.get(tx.toAccountId) ?? tx.toAccountId}`}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[var(--fh-text-secondary)] whitespace-nowrap">
                    {formatTxCategoryLabel(tx) || '-'}
                  </td>
                  <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                    <StatusLabel
                      tone={getApprovalTone(tx.approvalStatus)}
                      label={getApprovalStatusLabel(tx.approvalStatus)}
                    />
                  </td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <p
                      className={`font-mono tabular-nums-strict font-bold ${
                        isTrf
                          ? 'text-[var(--fh-teal)]'
                          : isPos
                            ? 'text-[var(--fh-mint)]'
                            : 'text-[var(--fh-coral)]'
                      }`}
                    >
                      {signPrefix}
                      {formatIDR(tx.amount)}
                    </p>
                    <p className="text-xs text-[var(--fh-text-muted)]">
                      {isTrf ? 'Transfer' : isPos ? 'Masuk' : 'Keluar'}
                    </p>
                  </td>
                  <td
                    className="py-2.5 px-4 text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end gap-1">
                      {editable && (
                        <button
                          type="button"
                          onClick={() => onEditTx(tx)}
                          aria-label={`Edit transaksi ${tx.description}`}
                          className="fh-press min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                      {deletable && (
                        <button
                          type="button"
                          onClick={() => onDeleteTx(tx)}
                          aria-label={`Hapus transaksi ${tx.description}`}
                          className="fh-press min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                      {!editable && !deletable && (
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--fh-text-muted)] px-2">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Terkunci</span>
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {desktopWindow.bottomPadding > 0 && (
              <tr aria-hidden="true">
                <td
                  colSpan={7}
                  style={{ height: `${desktopWindow.bottomPadding}px`, padding: 0 }}
                />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
