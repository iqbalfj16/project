import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, PieChart, Search, Tag, Wallet, X } from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { AppPage } from '../../types/finance';
import {
  formatDateID,
  formatIDR,
  getAccountTypeLabel,
  getTransactionTypeLabel,
} from '../../utils/formatters';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (page: AppPage) => void;
}

export function GlobalSearchModal({ open, onClose, onNavigate }: GlobalSearchModalProps) {
  const { transactions, accounts, categories, budgets } = useWorkspace();
  const [query, setQuery] = useState('');
  const [prevOpen, setPrevOpen] = useState(open);
  const inputRef = useRef<HTMLInputElement>(null);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setQuery('');
    }
  }

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const normalizedQuery = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!normalizedQuery) {
      return {
        transactions: transactions.slice(0, 5),
        accounts: accounts.filter((a) => a.status === 'ACTIVE').slice(0, 4),
        budgets: budgets.filter((b) => b.status === 'ACTIVE').slice(0, 3),
        categories: [] as typeof categories,
      };
    }

    return {
      transactions: transactions
        .filter(
          (tx) =>
            tx.description.toLowerCase().includes(normalizedQuery) ||
            (tx.categoryName && tx.categoryName.toLowerCase().includes(normalizedQuery)) ||
            (tx.referenceNumber && tx.referenceNumber.toLowerCase().includes(normalizedQuery)) ||
            getTransactionTypeLabel(tx.type).toLowerCase().includes(normalizedQuery)
        )
        .slice(0, 6),
      accounts: accounts
        .filter(
          (acc) =>
            acc.name.toLowerCase().includes(normalizedQuery) ||
            (acc.institution && acc.institution.toLowerCase().includes(normalizedQuery)) ||
            getAccountTypeLabel(acc.accountType).toLowerCase().includes(normalizedQuery)
        )
        .slice(0, 4),
      budgets: budgets
        .filter((b) => b.categoryName.toLowerCase().includes(normalizedQuery))
        .slice(0, 4),
      categories: categories
        .filter((c) => c.name.toLowerCase().includes(normalizedQuery))
        .slice(0, 4),
    };
  }, [normalizedQuery, transactions, accounts, budgets, categories]);

  const hasAnyResult =
    results.transactions.length > 0 ||
    results.accounts.length > 0 ||
    results.budgets.length > 0 ||
    results.categories.length > 0;

  if (!open) return null;

  const goTo = (page: AppPage) => {
    onNavigate(page);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pencarian cepat"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 pt-[calc(env(safe-area-inset-top,0px)+1rem)] sm:pt-20"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 cursor-default"
      />
      <div className="relative z-10 w-full max-w-xl rounded-[16px] fh-surface-card fh-surface-modal overflow-hidden">
        {/* Search Input Header */}
        <div className="flex items-center gap-2.5 px-4 py-2.5 border-b border-[var(--fh-border)]">
          <Search
            className="h-4 w-4 text-[var(--fh-text-muted)] shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari transaksi, rekening, kategori, atau anggaran..."
            className="flex-1 bg-transparent text-sm text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none min-h-[48px]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Bersihkan pencarian"
              className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pencarian"
            className="min-h-[48px] px-3.5 rounded-[12px] border border-[var(--fh-border)] text-xs font-semibold text-[var(--fh-text-muted)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
          >
            Tutup
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[70vh] overflow-y-auto p-3 space-y-4">
          {!hasAnyResult ? (
            <div className="py-10 text-center">
              <p className="text-sm font-semibold text-[var(--fh-text)]">
                Tidak ada hasil untuk &ldquo;{query}&rdquo;
              </p>
              <p className="mt-1 text-xs text-[var(--fh-text-muted)]">
                Coba kata kunci deskripsi transaksi, nama akun, atau kategori.
              </p>
            </div>
          ) : (
            <>
              {results.accounts.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                    Akun Keuangan
                  </p>
                  <div className="space-y-1">
                    {results.accounts.map((acc) => (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => goTo('accounts')}
                        className="w-full min-h-[48px] flex items-center justify-between gap-3 rounded-[12px] px-3 py-2 text-left hover:bg-[var(--fh-surface-3)]/80 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="h-8 w-8 rounded-[10px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] flex items-center justify-center shrink-0">
                            <Wallet className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-[var(--fh-text)] truncate">
                              {acc.name}
                            </span>
                            <span className="block text-xs text-[var(--fh-text-muted)] truncate">
                              {getAccountTypeLabel(acc.accountType)}
                              {acc.institution ? ` · ${acc.institution}` : ''}
                            </span>
                          </span>
                        </span>
                        <span className="text-xs font-mono tabular-nums-strict font-semibold text-[var(--fh-text)] whitespace-nowrap">
                          {formatIDR(acc.currentBalance)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.transactions.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                    {normalizedQuery ? 'Transaksi Cocok' : 'Transaksi Terbaru'}
                  </p>
                  <div className="space-y-1">
                    {results.transactions.map((tx) => {
                      const isPositive = tx.type === 'INCOME' || tx.type === 'RECEIVABLE_PAYMENT';
                      const isTransfer = tx.type === 'TRANSFER';
                      return (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() => goTo('transactions')}
                          className="w-full min-h-[48px] flex items-center justify-between gap-3 rounded-[12px] px-3 py-2 text-left hover:bg-[var(--fh-surface-3)]/80 transition-colors cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span className="h-8 w-8 rounded-[10px] bg-[var(--fh-surface-3)] text-[var(--fh-text-muted)] flex items-center justify-center shrink-0">
                              <ArrowLeftRight
                                className="h-4 w-4"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </span>
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold text-[var(--fh-text)] truncate">
                                {tx.description}
                              </span>
                              <span className="block text-xs text-[var(--fh-text-muted)] truncate">
                                {formatDateID(tx.transactionDate)} ·{' '}
                                {tx.categoryName || getTransactionTypeLabel(tx.type)}
                              </span>
                            </span>
                          </span>
                          <span
                            className={`text-xs font-mono tabular-nums-strict font-semibold whitespace-nowrap ${
                              isTransfer
                                ? 'text-[var(--fh-text-secondary)]'
                                : isPositive
                                  ? 'text-[var(--fh-mint)]'
                                  : 'text-[var(--fh-coral)]'
                            }`}
                          >
                            {isTransfer ? '' : isPositive ? '+' : '-'}
                            {formatIDR(tx.amount)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {results.budgets.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                    Anggaran
                  </p>
                  <div className="space-y-1">
                    {results.budgets.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => goTo('budgets')}
                        className="w-full min-h-[48px] flex items-center justify-between gap-3 rounded-[12px] px-3 py-2 text-left hover:bg-[var(--fh-surface-3)]/80 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="h-8 w-8 rounded-[10px] bg-[var(--fh-mint-soft)] text-[var(--fh-mint)] flex items-center justify-center shrink-0">
                            <PieChart className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-[var(--fh-text)] truncate">
                              {b.categoryName}
                            </span>
                            <span className="block text-xs text-[var(--fh-text-muted)]">
                              {b.period === 'MONTHLY' ? 'Bulanan' : 'Tahunan'}
                            </span>
                          </span>
                        </span>
                        <span className="text-xs font-mono tabular-nums-strict font-semibold text-[var(--fh-text)] whitespace-nowrap">
                          {formatIDR(b.allocatedAmount)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.categories.length > 0 && (
                <div>
                  <p className="px-2 pb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--fh-text-muted)]">
                    Kategori
                  </p>
                  <div className="space-y-1">
                    {results.categories.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => goTo('budgets')}
                        className="w-full min-h-[48px] flex items-center justify-between gap-3 rounded-[12px] px-3 py-2 text-left hover:bg-[var(--fh-surface-3)]/80 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="h-8 w-8 rounded-[10px] bg-[var(--fh-surface-3)] text-[var(--fh-text-muted)] flex items-center justify-center shrink-0">
                            <Tag className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          </span>
                          <span className="text-sm font-semibold text-[var(--fh-text)] truncate">
                            {cat.name}
                          </span>
                        </span>
                        <span className="text-xs text-[var(--fh-text-muted)]">
                          {cat.type === 'INCOME' ? 'Pemasukan' : 'Pengeluaran'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
