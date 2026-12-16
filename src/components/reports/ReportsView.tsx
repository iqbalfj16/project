import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  FileText,
  Printer,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { exportCsvFile, exportTextDocumentFile, isNativeCapacitor } from '../../lib/capacitor';
import type { DateFilterPreset, Transaction } from '../../types/finance';
import {
  computeBudgetProgress,
  computeCategoryBreakdown,
  computeDateRangesForPreset,
  computePeriodSummary,
  computeTotalLiquidBalance,
  mergeAndDeduplicateTransactions,
} from '../../utils/financialCalculations';
import {
  formatCompactIDR,
  formatDateID,
  formatIDR,
  getAccountTypeLabel,
  getTodayISO,
  getTransactionTypeLabel,
} from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import {
  Button,
  FH_INPUT_CLASS,
  PageHeader,
  ProgressBar,
  SegmentedControl,
  StatTile,
  StatusLabel,
  SurfaceCard,
} from '../ui/DesignSystem';

const REPORT_PRESETS: { value: DateFilterPreset; label: string }[] = [
  { value: 'MONTH', label: 'Bulan Ini' },
  { value: 'LAST_MONTH', label: 'Bulan Lalu' },
  { value: 'YEAR', label: 'Tahun Ini' },
  { value: 'CUSTOM', label: 'Kustom' },
];

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function ReportsView() {
  const {
    activeWorkspace,
    activeWorkspaceId,
    accounts,
    transactions,
    budgets,
    txMutationVersion,
    fetchPeriodTransactions,
  } = useWorkspace();
  const { showToast } = useToast();

  const todayISO = getTodayISO();
  const [preset, setPreset] = useState<DateFilterPreset>('MONTH');
  const [customStart, setCustomStart] = useState(`${todayISO.slice(0, 7)}-01`);
  const [customEnd, setCustomEnd] = useState(todayISO);
  const [periodTxs, setPeriodTxs] = useState<Transaction[] | null>(null);
  const [loadingPeriod, setLoadingPeriod] = useState(false);

  const { dateRange } = useMemo(
    () => computeDateRangesForPreset(preset, customStart, customEnd, todayISO),
    [preset, customStart, customEnd, todayISO]
  );

  useEffect(() => {
    if (!activeWorkspaceId) return;
    let cancelled = false;
    setLoadingPeriod(true);
    void fetchPeriodTransactions(dateRange.start, dateRange.end)
      .then((list) => {
        if (!cancelled) setPeriodTxs(list);
      })
      .catch(() => {
        if (!cancelled) setPeriodTxs(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingPeriod(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    activeWorkspaceId,
    dateRange.start,
    dateRange.end,
    txMutationVersion,
    fetchPeriodTransactions,
  ]);

  const effectiveTxs = useMemo(() => {
    const base = periodTxs ?? transactions;
    const deduped = mergeAndDeduplicateTransactions(base);
    return deduped.filter(
      (t) => t.transactionDate >= dateRange.start && t.transactionDate <= dateRange.end
    );
  }, [periodTxs, transactions, dateRange.start, dateRange.end]);

  const approvedTxs = useMemo(
    () => effectiveTxs.filter((t) => t.approvalStatus === 'APPROVED'),
    [effectiveTxs]
  );

  const summary = useMemo(() => computePeriodSummary(approvedTxs), [approvedTxs]);
  const totalBalance = useMemo(() => computeTotalLiquidBalance(accounts), [accounts]);
  const activeAccounts = useMemo(() => accounts.filter((a) => a.status === 'ACTIVE'), [accounts]);

  const expenseCategories = useMemo(() => computeCategoryBreakdown(approvedTxs, 12), [approvedTxs]);

  const incomeCategories = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of approvedTxs) {
      if (tx.type !== 'INCOME' && tx.type !== 'RECEIVABLE_PAYMENT') continue;
      const name = tx.categoryName || 'Pemasukan Lainnya';
      map.set(name, (map.get(name) ?? 0) + tx.amount);
    }
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [approvedTxs]);

  const budgetRows = useMemo(
    () =>
      computeBudgetProgress(
        budgets.filter((b) => b.status === 'ACTIVE' && b.period === 'MONTHLY'),
        approvedTxs,
        dateRange.end
      ),
    [budgets, approvedTxs, dateRange.end]
  );

  const savingsRate = useMemo(() => {
    if (summary.income <= 0) return null;
    return Math.round((summary.netCashFlow / summary.income) * 100);
  }, [summary.income, summary.netCashFlow]);

  const handleExportCSV = async () => {
    const accMap = new Map(accounts.map((a) => [a.id, a.name]));
    const header = [
      'Tanggal',
      'Jenis',
      'Deskripsi',
      'Kategori',
      'Akun Sumber',
      'Akun Tujuan',
      'Metode',
      'Nominal (IDR)',
      'Status',
    ].join(',');
    const rows = effectiveTxs.map((t) =>
      [
        t.transactionDate,
        getTransactionTypeLabel(t.type),
        `"${t.description.replaceAll('"', '""')}"`,
        `"${(t.categoryName || '-').replaceAll('"', '""')}"`,
        `"${(accMap.get(t.accountId) || t.accountId).replaceAll('"', '""')}"`,
        `"${t.toAccountId ? (accMap.get(t.toAccountId) || t.toAccountId).replaceAll('"', '""') : '-'}"`,
        `"${(t.paymentMethod || '-').replaceAll('"', '""')}"`,
        t.amount,
        t.approvalStatus,
      ].join(',')
    );
    const csv = [header, ...rows].join('\n');
    const slug = (activeWorkspace?.name ?? 'financehub').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const res = await exportCsvFile(
      `laporan-${slug}-${dateRange.start}-sd-${dateRange.end}.csv`,
      csv
    );
    showToast(
      res === 'shared'
        ? 'Laporan CSV siap dibagikan atau disimpan di perangkat Anda.'
        : 'Laporan CSV berhasil diunduh.',
      'success'
    );
  };

  const handleExportPrintableReport = async () => {
    if (
      !isNativeCapacitor() &&
      typeof window !== 'undefined' &&
      typeof window.print === 'function'
    ) {
      window.print();
      return;
    }

    const wsName = escapeHtml(activeWorkspace?.name ?? 'Ruang Kerja');
    const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Laporan Keuangan — ${wsName}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; margin: 28px; line-height: 1.5; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  .sub { color: #64748b; font-size: 13px; margin-bottom: 20px; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 20px; }
  .box { border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px; }
  .label { font-size: 11px; color: #64748b; text-transform: uppercase; }
  .val { font-size: 17px; font-weight: 700; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 6px; text-align: left; }
  th { background: #f8fafc; color: #334155; }
  .num { text-align: right; font-family: ui-monospace, monospace; }
</style>
</head>
<body>
  <h1>Laporan Keuangan — ${wsName}</h1>
  <div class="sub">Periode ${formatDateID(dateRange.start)} s/d ${formatDateID(dateRange.end)} · Dicetak ${formatDateID(todayISO)}</div>
  <div class="grid">
    <div class="box"><div class="label">Total Saldo Likuid</div><div class="val">${escapeHtml(formatIDR(totalBalance))}</div></div>
    <div class="box"><div class="label">Total Pemasukan</div><div class="val">${escapeHtml(formatIDR(summary.income))}</div></div>
    <div class="box"><div class="label">Total Pengeluaran Bersih</div><div class="val">${escapeHtml(formatIDR(summary.netExpense))}</div></div>
    <div class="box"><div class="label">Arus Kas Bersih</div><div class="val">${escapeHtml(formatIDR(summary.netCashFlow))}</div></div>
  </div>
  <h3>Rincian Pengeluaran per Kategori</h3>
  <table>
    <thead><tr><th>Kategori</th><th class="num">Total</th></tr></thead>
    <tbody>
      ${
        expenseCategories.length > 0
          ? expenseCategories
              .map(
                (c) =>
                  `<tr><td>${escapeHtml(c.name)}</td><td class="num">${escapeHtml(formatIDR(c.value))}</td></tr>`
              )
              .join('')
          : '<tr><td colspan="2">Belum ada pengeluaran pada periode ini.</td></tr>'
      }
    </tbody>
  </table>
</body>
</html>`;

    const slug = (activeWorkspace?.name ?? 'financehub').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    await exportTextDocumentFile(
      `laporan-${slug}-${dateRange.start}.html`,
      html,
      'text/html;charset=utf-8;',
      'Laporan Keuangan FINANCE HUB'
    );
    showToast('Dokumen laporan siap dicetak atau disimpan sebagai PDF.', 'success');
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Laporan Keuangan"
        subtitle={`Ringkasan laba rugi arus kas, rincian kategori, dan ekspor dokumen resmi ${activeWorkspace?.name ?? ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => void handleExportPrintableReport()}
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Cetak / PDF
            </Button>
            <Button
              type="button"
              size="md"
              disabled={effectiveTxs.length === 0}
              onClick={() => void handleExportCSV()}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Ekspor CSV
            </Button>
          </div>
        }
      />

      {/* Period Filter */}
      <SurfaceCard
        padding="sm"
        className="flex flex-col md:flex-row md:items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl
            ariaLabel="Periode laporan keuangan"
            options={REPORT_PRESETS}
            value={preset}
            onChange={setPreset}
          />
          {preset === 'CUSTOM' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Tanggal mulai"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className={`${FH_INPUT_CLASS} w-auto font-mono text-xs`}
              />
              <span className="text-xs text-[var(--fh-text-muted)]">s/d</span>
              <input
                type="date"
                aria-label="Tanggal akhir"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className={`${FH_INPUT_CLASS} w-auto font-mono text-xs`}
              />
            </div>
          )}
        </div>
        <span className="text-xs text-[var(--fh-text-muted)]">
          {loadingPeriod
            ? 'Memuat mutasi periode...'
            : `${formatDateID(dateRange.start)} — ${formatDateID(dateRange.end)} · ${approvedTxs.length} transaksi disetujui`}
        </span>
      </SurfaceCard>

      {/* Executive KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile
          label="Saldo Likuid Saat Ini"
          value={formatIDR(totalBalance)}
          caption={`${activeAccounts.length} akun aktif`}
          icon={<Wallet className="h-4 w-4" />}
        />
        <StatTile
          label="Total Pemasukan"
          value={formatIDR(summary.income)}
          tone="positive"
          caption="Arus masuk periode terpilih"
          icon={<ArrowDownLeft className="h-4 w-4" />}
        />
        <StatTile
          label="Pengeluaran Netto"
          value={formatIDR(summary.netExpense)}
          tone="negative"
          caption={
            summary.refunds > 0
              ? `Setelah refund ${formatCompactIDR(summary.refunds)}`
              : 'Pengeluaran disetujui'
          }
          icon={<ArrowUpRight className="h-4 w-4" />}
        />
        <StatTile
          label="Arus Kas Bersih"
          value={`${summary.netCashFlow >= 0 ? '+' : ''}${formatIDR(summary.netCashFlow)}`}
          tone={summary.netCashFlow >= 0 ? 'electric' : 'negative'}
          caption={savingsRate !== null ? `Rasio simpanan ${savingsRate}%` : 'Belum ada pemasukan'}
          icon={<TrendingUp className="h-4 w-4" />}
        />
      </div>

      {/* Category Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SurfaceCard padding="lg" className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
                Struktur Pengeluaran per Kategori
              </h2>
              <p className="text-xs text-[var(--fh-text-muted)] mt-0.5">
                Proporsi pengeluaran disetujui periode terpilih
              </p>
            </div>
            <FileText className="h-4 w-4 text-[var(--fh-text-muted)]" />
          </div>

          {expenseCategories.length === 0 ? (
            <p className="text-xs text-[var(--fh-text-muted)] py-4">
              Belum ada pengeluaran disetujui pada rentang tanggal ini.
            </p>
          ) : (
            <div className="space-y-3">
              {expenseCategories.map((row) => {
                const pct =
                  summary.netExpense > 0 ? Math.round((row.value / summary.netExpense) * 100) : 0;
                return (
                  <div key={row.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-[var(--fh-text)] truncate">{row.name}</span>
                      <span className="font-mono tabular-nums-strict text-[var(--fh-text-secondary)] shrink-0">
                        {formatIDR(row.value)} ({pct}%)
                      </span>
                    </div>
                    <ProgressBar progress={pct} tone={pct >= 40 ? 'amber' : 'electric'} />
                  </div>
                );
              })}
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard padding="lg" className="space-y-4">
          <div>
            <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
              Sumber Pemasukan &amp; Posisi Rekening
            </h2>
            <p className="text-xs text-[var(--fh-text-secondary)] mt-0.5">
              Rincian pos pendapatan serta saldo aktif saat ini
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--fh-text-secondary)]">
              Kategori Pemasukan
            </p>
            {incomeCategories.length === 0 ? (
              <p className="text-xs text-[var(--fh-text-muted)]">
                Belum ada pemasukan pada periode ini.
              </p>
            ) : (
              incomeCategories.map((row) => (
                <div
                  key={row.name}
                  className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--fh-border)]/70"
                >
                  <span className="font-medium text-[var(--fh-text)]">{row.name}</span>
                  <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-mint)]">
                    +{formatIDR(row.value)}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 pt-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--fh-text-secondary)]">
              Saldo Rekening Aktif
            </p>
            {activeAccounts.map((acc) => (
              <div
                key={acc.id}
                className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--fh-border)]/70"
              >
                <span className="text-[var(--fh-text)] truncate">
                  {acc.name}{' '}
                  <span className="text-[var(--fh-text-secondary)]">
                    · {getAccountTypeLabel(acc.accountType)}
                  </span>
                </span>
                <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)] shrink-0">
                  {formatIDR(acc.currentBalance)}
                </span>
              </div>
            ))}
          </div>
        </SurfaceCard>
      </div>

      {/* Budget Realization Table */}
      {budgetRows.length > 0 && (
        <SurfaceCard padding="lg" className="space-y-3">
          <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
            Realisasi Anggaran Bulanan
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[var(--fh-border)] text-[var(--fh-text-secondary)]">
                  <th className="py-2.5 pr-3 font-semibold">Kategori</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Batas</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Terpakai</th>
                  <th className="py-2.5 pl-3 font-semibold text-right">Sisa / Selisih</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--fh-border)]">
                {budgetRows.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 pr-3 font-medium text-[var(--fh-text)]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{b.categoryName}</span>
                        <StatusLabel
                          tone={b.remaining < 0 ? 'coral' : b.pct >= 80 ? 'amber' : 'mint'}
                          label={b.remaining < 0 ? 'Melebihi' : b.pct >= 80 ? 'Waspada' : 'Aman'}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums-strict">
                      {formatIDR(b.allocatedAmount)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums-strict">
                      {formatIDR(b.used)} ({b.pct}%)
                    </td>
                    <td
                      className={`py-3 pl-3 text-right font-mono tabular-nums-strict font-semibold ${
                        b.remaining < 0 ? 'text-[var(--fh-coral)]' : 'text-[var(--fh-mint)]'
                      }`}
                    >
                      {b.remaining < 0
                        ? `-${formatIDR(Math.abs(b.remaining))}`
                        : `+${formatIDR(b.remaining)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      )}
    </div>
  );
}
