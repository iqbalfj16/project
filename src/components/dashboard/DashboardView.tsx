import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Clock,
  PieChart as PieChartIcon,
  Plus,
  RefreshCw,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import {
  subscribeDailyAllowanceSettings,
  subscribeSmartBudgetSettings,
} from '../../services/budgetSettingsService';
import type {
  AppPage,
  DailyAllowanceSettings,
  DateFilterPreset,
  SmartBudgetSettings,
  Transaction,
} from '../../types/finance';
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
  formatDateShortID,
  formatIDR,
  formatMonthYearID,
  getAccountTypeLabel,
  getApprovalStatusLabel,
  getTodayISO,
  getTransactionTypeLabel,
  getWorkspaceTypeLabel,
  shiftISODate,
} from '../../utils/formatters';
import {
  Button,
  Card,
  Chip,
  CountUpValue,
  EmptyState,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  StatTile,
} from '../ui/DesignSystem';
import { DailyAllowanceCard } from './DailyAllowanceCard';
import { DailyAllowanceSetupModal } from './DailyAllowanceSetupModal';

interface DashboardViewProps {
  onNavigate: (page: AppPage) => void;
  onOpenQuickAdd: () => void;
  onOpenTransfer?: () => void;
}

type CashFlowChartMode = 'comparison' | 'trend';
type ActivityTabMode = 'all' | 'transfers';

const CHART_COLORS = ['#3B82F6', '#34D399', '#E5C158', '#FB7185', '#818CF8', '#64748B'];

const DATE_PRESET_OPTIONS: { value: DateFilterPreset; label: string }[] = [
  { value: 'TODAY', label: 'Hari Ini' },
  { value: 'YESTERDAY', label: 'Kemarin' },
  { value: 'WEEK', label: 'Minggu Ini' },
  { value: 'MONTH', label: 'Bulan Ini' },
  { value: 'LAST_MONTH', label: 'Bulan Lalu' },
  { value: 'YEAR', label: 'Tahun Ini' },
  { value: 'CUSTOM', label: 'Kustom' },
];

function getWitaGreeting(): string {
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Makassar',
      hour: 'numeric',
      hour12: false,
    }).format(new Date());
    const hour = Number(hourStr);
    if (hour >= 4 && hour < 11) return 'Selamat pagi';
    if (hour >= 11 && hour < 15) return 'Selamat siang';
    if (hour >= 15 && hour < 19) return 'Selamat sore';
    return 'Selamat malam';
  } catch {
    return 'Selamat datang';
  }
}

export function DashboardView({
  onNavigate,
  onOpenQuickAdd,
  onOpenTransfer,
}: DashboardViewProps) {
  const { userProfile, firebaseUser } = useAuth();
  const {
    activeWorkspace,
    activeWorkspaceId,
    accounts,
    transactions,
    pendingTransactions,
    budgets,
    goals,
    loadingWorkspaceData,
    txMutationVersion,
    fetchPeriodTransactions,
  } = useWorkspace();

  const todayISO = getTodayISO();
  const [datePreset, setDatePreset] = useState<DateFilterPreset>('MONTH');
  const [chartMode, setChartMode] = useState<CashFlowChartMode>('comparison');
  const [activityTab, setActivityTab] = useState<ActivityTabMode>('all');
  const [customStart, setCustomStart] = useState(() => `${getTodayISO().slice(0, 7)}-01`);
  const [customEnd, setCustomEnd] = useState(() => getTodayISO());

  const [periodTransactions, setPeriodTransactions] = useState<Transaction[] | null>(null);
  const [budgetTransactions, setBudgetTransactions] = useState<Transaction[] | null>(null);
  const [allowanceExtraTxs, setAllowanceExtraTxs] = useState<Transaction[] | null>(null);
  const [dailySettings, setDailySettings] = useState<DailyAllowanceSettings | null>(null);
  const [smartBudgetSettings, setSmartBudgetSettings] = useState<SmartBudgetSettings | null>(null);
  const [allowanceSetupOpen, setAllowanceSetupOpen] = useState(false);
  const [periodLoading, setPeriodLoading] = useState(false);
  const [periodError, setPeriodError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    if (!firebaseUser?.uid || !firebaseUser.emailVerified) {
      setDailySettings(null);
      setSmartBudgetSettings(null);
      return;
    }
    const unsubDaily = subscribeDailyAllowanceSettings(
      firebaseUser.uid,
      (data) => setDailySettings(data),
      () => setDailySettings(null)
    );
    const unsubSmart = subscribeSmartBudgetSettings(
      firebaseUser.uid,
      (data) => setSmartBudgetSettings(data),
      () => setSmartBudgetSettings(null)
    );
    return () => {
      unsubDaily();
      unsubSmart();
    };
  }, [firebaseUser?.uid, firebaseUser?.emailVerified]);

  const firstName = useMemo(() => {
    const full = userProfile?.displayName || firebaseUser?.displayName || 'Pengguna';
    return full.trim().split(/\s+/)[0] || 'Pengguna';
  }, [userProfile?.displayName, firebaseUser?.displayName]);

  const greeting = useMemo(() => getWitaGreeting(), []);

  const { dateRange, prevRange, periodDays } = useMemo(
    () => computeDateRangesForPreset(datePreset, customStart, customEnd, todayISO),
    [datePreset, customStart, customEnd, todayISO]
  );

  const fetchStart = dateRange.start < prevRange.start ? dateRange.start : prevRange.start;
  const fetchEnd = dateRange.end > prevRange.end ? dateRange.end : prevRange.end;
  const hasAnnualBudget = useMemo(
    () => budgets.some((b) => b.status === 'ACTIVE' && b.period === 'ANNUAL'),
    [budgets]
  );
  const hasAnyActiveBudget = useMemo(
    () => budgets.some((b) => b.status === 'ACTIVE'),
    [budgets]
  );

  useEffect(() => {
    if (!activeWorkspaceId) {
      setPeriodTransactions(null);
      setBudgetTransactions(null);
      setPeriodError(null);
      setPeriodLoading(false);
      return;
    }

    let cancelled = false;
    setPeriodLoading(true);
    setPeriodError(null);

    const currentYear = todayISO.slice(0, 4);
    const currentMonth = todayISO.slice(0, 7);
    const budgetStart = hasAnnualBudget ? `${currentYear}-01-01` : `${currentMonth}-01`;
    const budgetEnd = hasAnnualBudget ? `${currentYear}-12-31` : `${currentMonth}-31`;
    const needSeparateBudgetFetch =
      hasAnyActiveBudget && (budgetStart < fetchStart || budgetEnd > fetchEnd);

    Promise.all([
      fetchPeriodTransactions(fetchStart, fetchEnd),
      needSeparateBudgetFetch
        ? fetchPeriodTransactions(budgetStart, budgetEnd)
        : Promise.resolve(null),
    ])
      .then(([periodRows, budgetRows]) => {
        if (cancelled) return;
        setPeriodTransactions(periodRows);
        setBudgetTransactions(budgetRows ?? periodRows);
      })
      .catch((err) => {
        if (cancelled) return;
        setPeriodError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat agregasi riwayat periode penuh.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setPeriodLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeWorkspaceId,
    fetchStart,
    fetchEnd,
    hasAnnualBudget,
    hasAnyActiveBudget,
    todayISO,
    txMutationVersion,
    retryNonce,
    fetchPeriodTransactions,
  ]);

  const allowanceStart = useMemo(() => {
    const monthStart = `${todayISO.slice(0, 7)}-01`;
    const fourteenStart = shiftISODate(todayISO, -13);
    return fourteenStart < monthStart ? fourteenStart : monthStart;
  }, [todayISO]);

  useEffect(() => {
    if (!activeWorkspaceId) {
      setAllowanceExtraTxs(null);
      return;
    }
    if (fetchStart <= allowanceStart && fetchEnd >= todayISO) {
      setAllowanceExtraTxs(null);
      return;
    }
    let cancelled = false;
    void fetchPeriodTransactions(allowanceStart, todayISO)
      .then((rows) => {
        if (!cancelled) setAllowanceExtraTxs(rows);
      })
      .catch(() => {
        if (!cancelled) setAllowanceExtraTxs(null);
      });
    return () => {
      cancelled = true;
    };
  }, [
    activeWorkspaceId,
    allowanceStart,
    fetchStart,
    fetchEnd,
    todayISO,
    txMutationVersion,
    fetchPeriodTransactions,
  ]);

  const activeAccounts = useMemo(
    () =>
      accounts
        .filter((a) => a.status === 'ACTIVE')
        .sort((a, b) => Number(b.currentBalance || 0) - Number(a.currentBalance || 0)),
    [accounts]
  );

  const accountNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) {
      map.set(acc.id, acc.name);
    }
    return map;
  }, [accounts]);

  const totalBalance = useMemo(() => computeTotalLiquidBalance(accounts), [accounts]);

  const periodSource = useMemo(() => {
    const liveInWindow = transactions.filter(
      (tx) => tx.transactionDate >= fetchStart && tx.transactionDate <= fetchEnd
    );
    return mergeAndDeduplicateTransactions(liveInWindow, periodTransactions ?? []);
  }, [transactions, periodTransactions, fetchStart, fetchEnd]);

  const allowanceTransactions = useMemo(() => {
    const baseWindow =
      fetchStart <= allowanceStart && fetchEnd >= todayISO
        ? periodSource
        : allowanceExtraTxs ?? [];
    const liveInAllowance = transactions.filter(
      (tx) => tx.transactionDate >= allowanceStart && tx.transactionDate <= todayISO
    );
    return mergeAndDeduplicateTransactions(liveInAllowance, baseWindow);
  }, [
    allowanceStart,
    todayISO,
    fetchStart,
    fetchEnd,
    periodSource,
    allowanceExtraTxs,
    transactions,
  ]);

  const currentMonthDetectedIncome = useMemo(() => {
    const monthPrefix = todayISO.slice(0, 7);
    const monthTxs = allowanceTransactions.filter((t) =>
      t.transactionDate.startsWith(monthPrefix)
    );
    return computePeriodSummary(monthTxs).income;
  }, [allowanceTransactions, todayISO]);

  const approvedInRange = useMemo(
    () =>
      periodSource.filter(
        (tx) =>
          tx.approvalStatus === 'APPROVED' &&
          tx.transactionDate >= dateRange.start &&
          tx.transactionDate <= dateRange.end
      ),
    [periodSource, dateRange]
  );

  const approvedInPrevRange = useMemo(
    () =>
      periodSource.filter(
        (tx) =>
          tx.approvalStatus === 'APPROVED' &&
          tx.transactionDate >= prevRange.start &&
          tx.transactionDate <= prevRange.end
      ),
    [periodSource, prevRange]
  );

  const metrics = useMemo(() => {
    const currentSummary = computePeriodSummary(approvedInRange);
    const prevSummary = computePeriodSummary(approvedInPrevRange);

    const income = currentSummary.income;
    const expense = currentSummary.netExpense;
    const prevIncome = prevSummary.income;
    const prevExpense = prevSummary.netExpense;
    const netCashFlow = currentSummary.netCashFlow;

    const savingsRate = income > 0 ? Math.round(((income - expense) / income) * 100) : null;
    const dailyAvgExpense = Math.round(Math.max(0, expense) / Math.max(1, periodDays));
    const incomeDeltaPct =
      prevIncome > 0 ? Math.round(((income - prevIncome) / prevIncome) * 100) : null;
    const expenseDeltaPct =
      prevExpense > 0 ? Math.round(((expense - prevExpense) / prevExpense) * 100) : null;

    return {
      income,
      expense,
      grossExpense: currentSummary.grossExpense,
      refunds: currentSummary.refunds,
      netCashFlow,
      prevIncome,
      prevExpense,
      savingsRate,
      dailyAvgExpense,
      incomeDeltaPct,
      expenseDeltaPct,
    };
  }, [approvedInRange, approvedInPrevRange, periodDays]);

  const pendingApprovals = pendingTransactions;

  const recentTransfers = useMemo(
    () => transactions.filter((tx) => tx.type === 'TRANSFER').slice(0, 6),
    [transactions]
  );

  const cashFlowChartData = useMemo(() => {
    const groupByMonth = datePreset === 'YEAR' || periodDays > 62;
    const map = new Map<
      string,
      { label: string; pemasukan: number; pengeluaran: number; bersih: number; kumulatif: number }
    >();
    const sorted = [...approvedInRange].sort((a, b) =>
      a.transactionDate.localeCompare(b.transactionDate)
    );
    for (const tx of sorted) {
      if (tx.type === 'TRANSFER' || tx.type === 'ADJUSTMENT') continue;
      const key = groupByMonth ? tx.transactionDate.slice(0, 7) : tx.transactionDate;
      const existing = map.get(key) ?? {
        label: groupByMonth ? formatMonthYearID(key) : formatDateShortID(key),
        pemasukan: 0,
        pengeluaran: 0,
        bersih: 0,
        kumulatif: 0,
      };
      if (tx.type === 'INCOME' || tx.type === 'RECEIVABLE_PAYMENT') {
        existing.pemasukan += Number(tx.amount || 0);
      } else if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
        existing.pengeluaran += Number(tx.amount || 0);
      } else if (tx.type === 'REFUND') {
        existing.pengeluaran -= Number(tx.amount || 0);
      }
      existing.bersih = existing.pemasukan - existing.pengeluaran;
      map.set(key, existing);
    }

    const points = Array.from(map.values());
    const sliced = groupByMonth ? points.slice(-12) : points.slice(-14);
    let runningNet = 0;
    return sliced.map((point) => {
      runningNet += point.bersih;
      return { ...point, kumulatif: runningNet };
    });
  }, [approvedInRange, datePreset, periodDays]);

  const expenseByCategory = useMemo(
    () => computeCategoryBreakdown(approvedInRange, 6),
    [approvedInRange]
  );

  const budgetProgress = useMemo(() => {
    const budgetSource = mergeAndDeduplicateTransactions(
      transactions,
      budgetTransactions ?? []
    );
    return computeBudgetProgress(budgets, budgetSource, todayISO);
  }, [budgets, transactions, budgetTransactions, todayISO]);

  const budgetSummary = useMemo(() => {
    const monthlyActive = budgetProgress.filter((b) => b.period === 'MONTHLY');
    const source = monthlyActive.length > 0 ? monthlyActive : budgetProgress;
    const allocated = source.reduce((s, b) => s + Number(b.allocatedAmount || 0), 0);
    const used = source.reduce((s, b) => s + b.used, 0);
    const remaining = allocated - used;
    const alertCount = source.filter((b) => b.rawPct >= 80).length;
    return { count: source.length, allocated, used, remaining, alertCount };
  }, [budgetProgress]);

  const insights = useMemo(() => {
    const list: { title: string; detail: string; tone: 'positive' | 'warning' | 'neutral' }[] = [];

    if (metrics.expenseDeltaPct !== null) {
      if (metrics.expenseDeltaPct > 10) {
        list.push({
          title: `Pengeluaran naik ${metrics.expenseDeltaPct}%`,
          detail: `Lebih tinggi dibanding periode sebelumnya (${formatCompactIDR(metrics.prevExpense)}).`,
          tone: 'warning',
        });
      } else if (metrics.expenseDeltaPct < -5) {
        list.push({
          title: `Pengeluaran turun ${Math.abs(metrics.expenseDeltaPct)}%`,
          detail: `Penghematan tercatat dibanding periode sebelumnya (${formatCompactIDR(metrics.prevExpense)}).`,
          tone: 'positive',
        });
      }
    }

    if (expenseByCategory.length > 0) {
      const top = expenseByCategory[0];
      list.push({
        title: `Kategori terbesar: ${top.name}`,
        detail: `${top.sharePct}% dari total pengeluaran bersih periode ini (${formatIDR(top.value)}).`,
        tone: 'neutral',
      });
    }

    if (metrics.income > 0 && metrics.savingsRate !== null) {
      list.push({
        title: `Rasio tabungan ${metrics.savingsRate}%`,
        detail:
          metrics.savingsRate >= 20
            ? 'Arus kas surplus sehat di atas target 20% pemasukan.'
            : metrics.savingsRate >= 0
            ? 'Surplus tipis; pertimbangkan meninjau pos pengeluaran utama.'
            : 'Pengeluaran melebihi pemasukan pada periode terpilih.',
        tone: metrics.savingsRate >= 20 ? 'positive' : 'warning',
      });
    }

    if (metrics.expense > 0) {
      list.push({
        title: `Rata-rata belanja ${formatIDR(metrics.dailyAvgExpense)}/hari`,
        detail: `Dihitung dari ${periodDays} hari pada rentang tanggal aktif.`,
        tone: 'neutral',
      });
    }

    if (budgetSummary.alertCount > 0) {
      list.push({
        title: `${budgetSummary.alertCount} anggaran mendekati / melewati batas`,
        detail: 'Periksa progres anggaran agar realisasi bulan ini tetap terkendali.',
        tone: 'warning',
      });
    }

    return list.slice(0, 4);
  }, [metrics, expenseByCategory, periodDays, budgetSummary]);

  if (loadingWorkspaceData && !activeWorkspace) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-12 w-72 rounded-[14px] bg-[var(--fh-surface-3)]" />
        <div className="h-44 rounded-[24px] fh-surface-card" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-[20px] fh-surface-card" />
          ))}
        </div>
        <div className="h-72 rounded-[22px] fh-surface-card" />
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header & Period Selector */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3.5">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--fh-text-muted)]">
            {greeting}, <span className="text-[var(--fh-text)] font-semibold">{firstName}</span>
          </p>
          <h1 className="mt-0.5 font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--fh-text)] truncate">
            {activeWorkspace?.name ?? 'Ringkasan Keuangan'}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--fh-text-muted)]">
            Ruang Kerja {activeWorkspace ? getWorkspaceTypeLabel(activeWorkspace.type) : 'Pribadi'} ·{' '}
            Periode {formatDateID(dateRange.start)} – {formatDateID(dateRange.end)}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <SegmentedControl
            ariaLabel="Filter periode keuangan"
            options={DATE_PRESET_OPTIONS}
            value={datePreset}
            onChange={setDatePreset}
          />

          {datePreset === 'CUSTOM' && (
            <div className="grid grid-cols-2 sm:flex items-center gap-2 min-w-0">
              <input
                type="date"
                aria-label="Tanggal mulai"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-[14px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3 text-xs text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)]"
              />
              <input
                type="date"
                aria-label="Tanggal akhir"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="w-full sm:w-auto min-w-0 min-h-[44px] rounded-[14px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3 text-xs text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)]"
              />
            </div>
          )}
        </div>
      </div>

      {periodError && (
        <div className="rounded-[16px] border border-rose-500/35 bg-[var(--fh-coral-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fh-coral)]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{periodError} (menampilkan data sinkronisasi terbaru yang tersedia)</span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setRetryNonce((n) => n + 1)}
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
            Muat Ulang Periode
          </Button>
        </div>
      )}

      {!periodError && periodLoading && (
        <p className="text-[11px] text-[var(--fh-text-muted)]">
          Menyinkronkan ringkasan historis lengkap periode terpilih...
        </p>
      )}

      {/* Onboarding Banner OR Single Focal Hero Card */}
      {activeAccounts.length === 0 ? (
        <Card variant="hero" padding="lg" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              Mulai Siapkan Akun Keuangan Pertama Anda
            </h2>
            <p className="mt-1 text-xs text-slate-300 max-w-xl leading-relaxed">
              Tambahkan rekening bank, kas tunai, atau dompet digital pada ruang kerja ini agar saldo dan transaksi dapat dihitung secara akurat.
            </p>
          </div>
          <Button type="button" variant="primary" onClick={() => onNavigate('accounts')}>
            <Plus className="h-4 w-4" strokeWidth={2} />
            Tambah Akun Keuangan
          </Button>
        </Card>
      ) : (
        <Card variant="hero" padding="lg" className="relative overflow-hidden">
          <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <span className="h-6 w-6 rounded-[8px] bg-blue-500/20 text-blue-300 flex items-center justify-center shrink-0">
                  <Wallet className="h-3.5 w-3.5" strokeWidth={1.75} />
                </span>
                <span>Total Saldo Likuid ({activeAccounts.length} Akun Aktif)</span>
              </div>

              <p className="mt-3 font-display text-3xl sm:text-4xl lg:text-[40px] font-bold tracking-tight text-white break-words">
                <CountUpValue value={totalBalance} formatter={formatIDR} />
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-300">
                <span>
                  Arus Kas Periode:{' '}
                  <span
                    className={`font-mono tabular-nums-strict font-semibold ${
                      metrics.netCashFlow >= 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {metrics.netCashFlow >= 0 ? '+' : ''}
                    {formatIDR(metrics.netCashFlow)}
                  </span>
                </span>
                {pendingApprovals.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('approvals')}
                    className="text-amber-300 hover:text-amber-200 font-medium underline underline-offset-2 cursor-pointer"
                  >
                    {pendingApprovals.length} menunggu persetujuan
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button type="button" variant="primary" onClick={onOpenQuickAdd}>
                <Plus className="h-4 w-4" strokeWidth={2} />
                Catat Transaksi
              </Button>
              {activeAccounts.length >= 2 && onOpenTransfer && (
                <button
                  type="button"
                  onClick={onOpenTransfer}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-[14px] border border-white/15 bg-white/8 px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/14 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeftRight className="h-4 w-4" strokeWidth={1.75} />
                  Transfer
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('accounts')}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-[14px] border border-white/15 bg-white/8 px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-white/14 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Kelola Akun
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* Jatah Harian Card */}
      <DailyAllowanceCard
        settings={dailySettings}
        smartBudgetSettings={smartBudgetSettings}
        transactions={allowanceTransactions}
        onOpenSetup={() => setAllowanceSetupOpen(true)}
        onOpenQuickAdd={onOpenQuickAdd}
      />

      {/* KPI Summary Grid (2x2 on mobile, 4-col on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile
          label="Total Pemasukan"
          value={formatIDR(metrics.income)}
          tone="positive"
          caption="Disetujui periode ini"
          deltaText={
            metrics.incomeDeltaPct !== null
              ? `${metrics.incomeDeltaPct >= 0 ? '+' : ''}${metrics.incomeDeltaPct}% vs lalu`
              : undefined
          }
          deltaTone={
            metrics.incomeDeltaPct === null
              ? 'neutral'
              : metrics.incomeDeltaPct >= 0
              ? 'positive'
              : 'negative'
          }
          icon={<ArrowDownLeft className="h-4 w-4" strokeWidth={1.75} />}
          onClick={() => onNavigate('transactions')}
        />

        <StatTile
          label="Total Pengeluaran"
          value={formatIDR(metrics.expense)}
          tone="negative"
          caption={
            metrics.refunds > 0
              ? `Bersih setelah refund ${formatCompactIDR(metrics.refunds)}`
              : `Rata-rata ${formatCompactIDR(metrics.dailyAvgExpense)}/hr`
          }
          deltaText={
            metrics.expenseDeltaPct !== null
              ? `${metrics.expenseDeltaPct >= 0 ? '+' : ''}${metrics.expenseDeltaPct}% vs lalu`
              : undefined
          }
          deltaTone={
            metrics.expenseDeltaPct === null
              ? 'neutral'
              : metrics.expenseDeltaPct <= 0
              ? 'positive'
              : 'negative'
          }
          icon={<ArrowUpRight className="h-4 w-4" strokeWidth={1.75} />}
          onClick={() => onNavigate('transactions')}
        />

        <StatTile
          label="Arus Kas Bersih"
          value={`${metrics.netCashFlow >= 0 ? '+' : ''}${formatIDR(metrics.netCashFlow)}`}
          tone={metrics.netCashFlow >= 0 ? 'electric' : 'negative'}
          caption="Pemasukan − Pengeluaran"
          deltaText={
            metrics.savingsRate !== null ? `Tabungan ${metrics.savingsRate}%` : undefined
          }
          deltaTone={
            metrics.savingsRate === null
              ? 'neutral'
              : metrics.savingsRate >= 20
              ? 'positive'
              : metrics.savingsRate < 0
              ? 'negative'
              : 'neutral'
          }
          icon={<TrendingUp className="h-4 w-4" strokeWidth={1.75} />}
        />

        <StatTile
          label={budgetSummary.count > 0 ? 'Sisa Anggaran' : 'Persetujuan Tertunda'}
          value={
            budgetSummary.count > 0
              ? formatIDR(budgetSummary.remaining)
              : String(pendingApprovals.length)
          }
          tone={
            budgetSummary.count > 0
              ? budgetSummary.remaining < 0
                ? 'negative'
                : 'positive'
              : pendingApprovals.length > 0
              ? 'warning'
              : 'default'
          }
          caption={
            budgetSummary.count > 0
              ? `${budgetSummary.count} pos anggaran aktif`
              : 'Pengajuan perlu tinjauan'
          }
          icon={
            budgetSummary.count > 0 ? (
              <PieChartIcon className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <Clock className="h-4 w-4" strokeWidth={1.75} />
            )
          }
          onClick={() => onNavigate(budgetSummary.count > 0 ? 'budgets' : 'approvals')}
        />
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
        {/* Income vs Expense / Cash Flow Trend */}
        <Card className="lg:col-span-2">
          <SectionHeader
            title={
              chartMode === 'comparison'
                ? 'Pemasukan vs Pengeluaran'
                : 'Tren Arus Kas Bersih'
            }
            subtitle={
              chartMode === 'comparison'
                ? 'Perbandingan nominal disetujui (non-transfer)'
                : 'Akumulasi arus kas bersih pada periode terpilih'
            }
            action={
              <SegmentedControl
                ariaLabel="Mode grafik arus kas"
                value={chartMode}
                onChange={setChartMode}
                options={[
                  { value: 'comparison', label: 'Perbandingan' },
                  { value: 'trend', label: 'Tren Arus Kas' },
                ]}
              />
            }
            className="mb-4 flex-col sm:flex-row sm:items-center"
          />

          {cashFlowChartData.length === 0 ? (
            <EmptyState
              title="Belum ada data arus kas pada periode ini"
              description="Catat pemasukan atau pengeluaran yang disetujui untuk menampilkan grafik analisis."
              action={
                <Button type="button" size="sm" onClick={onOpenQuickAdd}>
                  Catat Transaksi Pertama
                </Button>
              }
              className="h-64"
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'comparison' ? (
                  <BarChart
                    data={cashFlowChartData}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#94A3B8"
                      strokeOpacity={0.16}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#8B9BB4' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => formatCompactIDR(Number(v))}
                      tick={{ fontSize: 11, fill: '#8B9BB4' }}
                      axisLine={false}
                      tickLine={false}
                      width={72}
                    />
                    <Tooltip
                      formatter={(value) => formatIDR(Number(value ?? 0))}
                      contentStyle={{
                        backgroundColor: 'var(--fh-surface)',
                        borderRadius: '14px',
                        border: '1px solid var(--fh-border-strong)',
                        color: 'var(--fh-text)',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="pemasukan"
                      name="Pemasukan"
                      fill="#34D399"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="pengeluaran"
                      name="Pengeluaran"
                      fill="#FB7185"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                ) : (
                  <AreaChart
                    data={cashFlowChartData}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="fhCashFlowGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#94A3B8"
                      strokeOpacity={0.16}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#8B9BB4' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => formatCompactIDR(Number(v))}
                      tick={{ fontSize: 11, fill: '#8B9BB4' }}
                      axisLine={false}
                      tickLine={false}
                      width={72}
                    />
                    <Tooltip
                      formatter={(value) => formatIDR(Number(value ?? 0))}
                      contentStyle={{
                        backgroundColor: 'var(--fh-surface)',
                        borderRadius: '14px',
                        border: '1px solid var(--fh-border-strong)',
                        color: 'var(--fh-text)',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="kumulatif"
                      name="Arus Kas Kumulatif"
                      stroke="#3B82F6"
                      strokeWidth={2.5}
                      fill="url(#fhCashFlowGrad)"
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {/* Expense Distribution Chart */}
        <Card>
          <SectionHeader
            title="Distribusi Pengeluaran"
            subtitle="Proporsi kategori teratas periode ini"
            className="mb-4"
          />

          {expenseByCategory.length === 0 ? (
            <EmptyState
              title="Belum ada pengeluaran"
              description="Pengeluaran yang disetujui akan dikelompokkan otomatis per kategori."
              className="h-64"
            />
          ) : (
            <div className="space-y-4">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expenseByCategory}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={46}
                      outerRadius={72}
                      paddingAngle={2.5}
                      stroke="none"
                    >
                      {expenseByCategory.map((_, idx) => (
                        <Cell
                          key={idx}
                          fill={CHART_COLORS[idx % CHART_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val) => formatIDR(Number(val ?? 0))}
                      contentStyle={{
                        backgroundColor: 'var(--fh-surface)',
                        borderRadius: '14px',
                        border: '1px solid var(--fh-border-strong)',
                        color: 'var(--fh-text)',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2.5">
                {expenseByCategory.map((item, idx) => (
                  <div key={item.name} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      <span className="truncate text-[var(--fh-text-secondary)]">
                        {item.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-mono tabular-nums-strict text-[var(--fh-text-muted)]">
                        {item.sharePct}%
                      </span>
                      <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)]">
                        {formatCompactIDR(item.value)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Second Row: Account Balance Distribution & Automatic Financial Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
        <Card>
          <SectionHeader
            title="Distribusi Saldo Akun"
            subtitle="Sebaran dana di seluruh rekening, kas, dan dompet"
            action={
              <button
                type="button"
                onClick={() => onNavigate('accounts')}
                className="min-h-[36px] px-2 text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
              >
                Kelola Akun
              </button>
            }
            className="mb-4"
          />

          {activeAccounts.length === 0 ? (
            <EmptyState
              title="Belum ada akun aktif"
              description="Buat akun bank, kas tunai, atau e-wallet untuk melihat komposisi saldo."
            />
          ) : (
            <div className="space-y-4">
              {activeAccounts.slice(0, 5).map((acc, idx) => {
                const bal = Number(acc.currentBalance || 0);
                const share =
                  totalBalance > 0
                    ? Math.max(0, Math.min(100, Math.round((bal / totalBalance) * 100)))
                    : 0;
                return (
                  <div key={acc.id}>
                    <div className="flex items-center justify-between gap-3 text-xs mb-1.5">
                      <div className="min-w-0">
                        <span className="font-semibold text-[var(--fh-text)] truncate block">
                          {acc.name}
                        </span>
                        <span className="text-[11px] text-[var(--fh-text-muted)]">
                          {getAccountTypeLabel(acc.accountType)}
                          {acc.institution ? ` · ${acc.institution}` : ''}
                        </span>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-text)] block">
                          {formatIDR(bal)}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums-strict text-[var(--fh-text-muted)]">
                          {share}%
                        </span>
                      </div>
                    </div>
                    <ProgressBar
                      progress={share}
                      size="sm"
                      label={`Porsi saldo ${acc.name}`}
                      customColor={CHART_COLORS[idx % CHART_COLORS.length]}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          <SectionHeader
            title="Wawasan Keuangan Otomatis"
            subtitle="Ringkasan analitis berbasis data transaksi nyata"
            action={
              <span className="h-8 w-8 rounded-[10px] bg-[var(--fh-gold-soft)] text-[var(--fh-gold)] flex items-center justify-center">
                <Sparkles className="h-4 w-4" strokeWidth={1.75} />
              </span>
            }
            className="mb-4"
          />

          {insights.length === 0 ? (
            <EmptyState
              title="Belum cukup data untuk wawasan"
              description="Catat beberapa pemasukan dan pengeluaran agar sistem dapat menganalisis pola arus kas Anda."
            />
          ) : (
            <div className="divide-y divide-[var(--fh-border)]">
              {insights.map((item, idx) => (
                <div key={idx} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[var(--fh-text)]">{item.title}</p>
                    <Chip
                      tone={
                        item.tone === 'positive'
                          ? 'mint'
                          : item.tone === 'warning'
                          ? 'amber'
                          : 'neutral'
                      }
                    >
                      {item.tone === 'positive'
                        ? 'Positif'
                        : item.tone === 'warning'
                        ? 'Perhatian'
                        : 'Info'}
                    </Chip>
                  </div>
                  <p className="mt-1 text-xs text-[var(--fh-text-muted)] leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Bottom Split: Recent Activities & Budget / Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
        {/* Recent Activities (Transactions vs Transfers) */}
        <Card className="lg:col-span-2">
          <SectionHeader
            title="Aktivitas Terbaru"
            action={
              <div className="flex items-center gap-3">
                <SegmentedControl
                  ariaLabel="Filter aktivitas"
                  value={activityTab}
                  onChange={setActivityTab}
                  options={[
                    { value: 'all', label: 'Semua' },
                    { value: 'transfers', label: 'Transfer' },
                  ]}
                />
                <button
                  type="button"
                  onClick={() => onNavigate('transactions')}
                  className="min-h-[36px] px-2 text-xs font-semibold text-[var(--fh-accent)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Lihat Semua
                </button>
              </div>
            }
            className="mb-4 flex-col sm:flex-row sm:items-center"
          />

          {(activityTab === 'all' ? transactions : recentTransfers).length === 0 ? (
            <EmptyState
              icon={<ArrowLeftRight className="h-5 w-5" strokeWidth={1.75} />}
              title={
                activityTab === 'all'
                  ? 'Belum ada transaksi'
                  : 'Belum ada transfer antar akun'
              }
              description={
                activityTab === 'all'
                  ? 'Semua transaksi yang Anda catat di ruang kerja ini akan muncul di sini.'
                  : 'Gunakan fitur transfer untuk memindahkan saldo antar rekening tanpa memengaruhi laba rugi.'
              }
            />
          ) : (
            <div className="divide-y divide-[var(--fh-border)]">
              {(activityTab === 'all' ? transactions.slice(0, 6) : recentTransfers).map((tx) => {
                const isPositive =
                  tx.type === 'INCOME' ||
                  tx.type === 'RECEIVABLE_PAYMENT' ||
                  tx.type === 'REFUND' ||
                  (tx.type === 'ADJUSTMENT' && tx.adjustmentDirection !== 'DECREASE');
                const isTransfer = tx.type === 'TRANSFER';
                const fromAccount = accountNameMap.get(tx.accountId);
                const toAccount = tx.toAccountId ? accountNameMap.get(tx.toAccountId) : undefined;

                return (
                  <div
                    key={tx.id}
                    className="py-3 min-h-[58px] flex items-center justify-between gap-3.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`h-9 w-9 rounded-[12px] flex items-center justify-center shrink-0 ${
                          isTransfer
                            ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                            : isPositive
                            ? 'bg-[var(--fh-mint-soft)] text-[var(--fh-mint)]'
                            : 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)]'
                        }`}
                      >
                        {isTransfer ? (
                          <ArrowLeftRight className="h-4 w-4" strokeWidth={1.75} />
                        ) : isPositive ? (
                          <ArrowDownLeft className="h-4 w-4" strokeWidth={1.75} />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--fh-text)] truncate">
                          {tx.description}
                        </p>
                        <p className="text-xs text-[var(--fh-text-muted)] truncate">
                          {formatDateID(tx.transactionDate)} ·{' '}
                          {isTransfer && fromAccount && toAccount
                            ? `${fromAccount} → ${toAccount}`
                            : tx.categoryName || getTransactionTypeLabel(tx.type)}{' '}
                          · {getApprovalStatusLabel(tx.approvalStatus)}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-sm font-mono tabular-nums-strict font-semibold whitespace-nowrap shrink-0 ${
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
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Budget & Pending Approvals */}
        <div className="space-y-5 sm:space-y-6">
          <Card>
            <SectionHeader
              title="Progres Anggaran"
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('budgets')}
                  className="min-h-[36px] px-2 text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
                >
                  Kelola
                </button>
              }
              className="mb-4"
            />
            {budgetProgress.length === 0 ? (
              <p className="text-xs text-[var(--fh-text-muted)] leading-relaxed">
                Belum ada pos anggaran aktif. Tetapkan batas anggaran kategori untuk memantau pengeluaran.
              </p>
            ) : (
              <div className="space-y-4">
                {budgetProgress.slice(0, 4).map((b) => {
                  const statusTone = b.over
                    ? 'coral'
                    : b.rawPct >= 80
                    ? 'amber'
                    : 'mint';
                  return (
                    <div key={b.id}>
                      <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                        <span className="font-semibold text-[var(--fh-text)] truncate">
                          {b.categoryName}
                        </span>
                        <Chip tone={statusTone}>
                          <span className="font-mono tabular-nums-strict">{b.rawPct}%</span> ·{' '}
                          {b.over ? 'Melebihi' : b.rawPct >= 80 ? 'Waspada' : 'Aman'}
                        </Chip>
                      </div>
                      <ProgressBar
                        progress={b.pct}
                        tone={statusTone}
                        label={`Progres anggaran ${b.categoryName}`}
                      />
                      <p className="mt-1.5 text-[11px] font-mono tabular-nums-strict text-[var(--fh-text-muted)]">
                        {formatCompactIDR(b.used)} / {formatCompactIDR(b.allocatedAmount)}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card>
            <SectionHeader
              title="Target Tabungan"
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('goals')}
                  className="min-h-[36px] px-2 text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
                >
                  Kelola
                </button>
              }
              className="mb-3"
            />
            {goals.filter((g) => g.status !== 'ARCHIVED').length === 0 ? (
              <div className="space-y-2.5">
                <p className="text-xs text-[var(--fh-text-muted)] leading-relaxed">
                  Belum ada target tabungan tercatat. Mulai buat Dana Darurat atau target impian Anda.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('goals')}
                  className="w-full"
                >
                  <Target className="h-3.5 w-3.5 text-[var(--fh-mint)]" />
                  Buka Target Tabungan
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                {goals
                  .filter((g) => g.status !== 'ARCHIVED')
                  .slice(0, 3)
                  .map((goal) => {
                    const pct =
                      goal.targetAmount > 0
                        ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100))
                        : 0;
                    return (
                      <div key={goal.id}>
                        <div className="flex items-center justify-between gap-2 text-xs mb-1">
                          <span className="font-semibold text-[var(--fh-text)] truncate">
                            {goal.name}
                          </span>
                          <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-mint)] shrink-0">
                            {pct}%
                          </span>
                        </div>
                        <ProgressBar
                          progress={pct}
                          tone={pct >= 100 ? 'mint' : 'electric'}
                          size="sm"
                          label={`Progres ${goal.name}`}
                        />
                        <p className="mt-1 text-[11px] font-mono tabular-nums-strict text-[var(--fh-text-muted)]">
                          {formatCompactIDR(goal.currentAmount)} / {formatCompactIDR(goal.targetAmount)}
                        </p>
                      </div>
                    );
                  })}
              </div>
            )}
          </Card>

          <Card>
            <SectionHeader
              title="Menunggu Persetujuan"
              action={
                <span className="h-8 w-8 rounded-[10px] bg-[var(--fh-amber-soft)] text-[var(--fh-amber)] flex items-center justify-center">
                  <Clock className="h-4 w-4" strokeWidth={1.75} />
                </span>
              }
              className="mb-3"
            />
            {pendingApprovals.length === 0 ? (
              <p className="text-xs text-[var(--fh-text-muted)]">
                Tidak ada pengajuan transaksi yang tertunda.
              </p>
            ) : (
              <div className="space-y-2.5">
                {pendingApprovals.slice(0, 3).map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-2 text-xs py-2 border-b border-[var(--fh-border)] last:border-0"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--fh-text)] truncate">
                        {tx.description}
                      </p>
                      <p className="text-[11px] text-[var(--fh-text-muted)] truncate">
                        Oleh {tx.createdByName} · {formatDateID(tx.transactionDate)}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums-strict font-semibold text-[var(--fh-amber)] whitespace-nowrap">
                      {formatCompactIDR(tx.amount)}
                    </span>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('approvals')}
                  className="w-full mt-2"
                >
                  Buka Pusat Persetujuan ({pendingApprovals.length})
                </Button>
              </div>
            )}
          </Card>
        </div>
      </div>

      <DailyAllowanceSetupModal
        open={allowanceSetupOpen}
        onClose={() => setAllowanceSetupOpen(false)}
        initialSettings={dailySettings}
        smartBudgetSettings={smartBudgetSettings}
        detectedMonthlyIncome={currentMonthDetectedIncome}
        transactions={allowanceTransactions}
      />
    </div>
  );
}
