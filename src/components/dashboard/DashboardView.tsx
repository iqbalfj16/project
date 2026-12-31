import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Eye,
  EyeOff,
  PieChart as PieChartIcon,
  Plus,
  RefreshCw,
  Repeat,
  Sparkles,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { ChartSkeleton } from '../ui/LoadingStates';

const DashboardChartsPanel = lazy(() =>
  import('./DashboardChartsPanel').then((m) => ({ default: m.DashboardChartsPanel }))
);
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
import { countRecurringDue } from '../../utils/recurringUtils';
import { useSimpleMode } from '../../utils/simpleMode';
import {
  Button,
  Card,
  CategoryIconBadge,
  Chip,
  CountUpValue,
  EmptyState,
  FH_CHART_THEME,
  getCategoryChartColor,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  StatTile,
  StatusLabel,
  type SemanticTone,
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

const CHART_COLORS = FH_CHART_THEME.palette;
const HIDE_BALANCE_STORAGE_KEY = 'fh_hide_total_balance';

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

function WalletEmptySvg() {
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" fill="none" className="text-[var(--fh-teal)]">
      <circle cx="32" cy="32" r="28" fill="currentColor" fillOpacity="0.1" />
      <rect
        x="15"
        y="21"
        width="34"
        height="24"
        rx="6"
        stroke="currentColor"
        strokeWidth="2.5"
        fill="var(--fh-surface)"
      />
      <path d="M15 28H49" stroke="currentColor" strokeWidth="2" strokeOpacity="0.4" />
      <circle cx="40" cy="35" r="3" fill="currentColor" />
    </svg>
  );
}

function ReceiptEmptySvg() {
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" fill="none" className="text-[var(--fh-accent)]">
      <circle cx="32" cy="32" r="28" fill="currentColor" fillOpacity="0.1" />
      <rect
        x="20"
        y="16"
        width="24"
        height="32"
        rx="5"
        stroke="currentColor"
        strokeWidth="2.5"
        fill="var(--fh-surface)"
      />
      <path
        d="M26 26H38M26 33H35M26 40H32"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
    </svg>
  );
}

function SparkEmptySvg() {
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" fill="none" className="text-[var(--fh-amber)]">
      <circle cx="32" cy="32" r="28" fill="currentColor" fillOpacity="0.12" />
      <path
        d="M32 18L35.5 28.5L46 32L35.5 35.5L32 46L28.5 35.5L18 32L28.5 28.5L32 18Z"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinejoin="round"
        fill="var(--fh-surface)"
      />
    </svg>
  );
}

export function DashboardView({ onNavigate, onOpenQuickAdd, onOpenTransfer }: DashboardViewProps) {
  const { userProfile, firebaseUser } = useAuth();
  const {
    activeWorkspace,
    activeWorkspaceId,
    accounts,
    transactions,
    budgets,
    goals,
    recurringTransactions,
    loadingWorkspaceData,
    txMutationVersion,
    fetchPeriodTransactions,
  } = useWorkspace();

  const todayISO = getTodayISO();
  const [simpleMode, setSimpleMode] = useSimpleMode();
  const [hideBalance, setHideBalance] = useState<boolean>(() => {
    try {
      return (
        typeof window !== 'undefined' &&
        window.localStorage.getItem(HIDE_BALANCE_STORAGE_KEY) === '1'
      );
    } catch {
      return false;
    }
  });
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

  const handleToggleHideBalance = () => {
    setHideBalance((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(HIDE_BALANCE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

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
  const hasAnyActiveBudget = useMemo(() => budgets.some((b) => b.status === 'ACTIVE'), [budgets]);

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
          err instanceof Error ? err.message : 'Gagal memuat agregasi riwayat periode penuh.'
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
        : (allowanceExtraTxs ?? []);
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
    const monthTxs = allowanceTransactions.filter((t) => t.transactionDate.startsWith(monthPrefix));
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

  const dueRecurringCount = useMemo(
    () => countRecurringDue(recurringTransactions, todayISO),
    [recurringTransactions, todayISO]
  );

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
    const budgetSource = mergeAndDeduplicateTransactions(transactions, budgetTransactions ?? []);
    return computeBudgetProgress(budgets, budgetSource, todayISO);
  }, [budgets, transactions, budgetTransactions, todayISO]);

  const budgetSummary = useMemo(() => {
    const monthlyActive = budgetProgress.filter((b) => b.period === 'MONTHLY');
    const source = monthlyActive.length > 0 ? monthlyActive : budgetProgress;
    const allocated = source.reduce((s, b) => s + Number(b.allocatedAmount || 0), 0);
    const used = source.reduce((s, b) => s + b.used, 0);
    const remaining = allocated - used;
    const alertCount = source.filter((b) => b.rawPct >= 80).length;
    const overCount = source.filter((b) => b.over).length;
    return { count: source.length, allocated, used, remaining, alertCount, overCount };
  }, [budgetProgress]);

  const actionItems = useMemo(() => {
    const items: {
      key: string;
      badge: string;
      tone: SemanticTone;
      title: string;
      detail: string;
      ctaLabel: string;
      targetPage: AppPage;
      icon: typeof Wallet;
    }[] = [];

    if (activeAccounts.length === 0) {
      items.push({
        key: 'no-accounts',
        badge: 'Mulai',
        tone: 'electric',
        title: 'Siapkan Akun Keuangan Pertama',
        detail: 'Tambahkan rekening bank, kas tunai, atau e-wallet agar saldo tercatat akurat.',
        ctaLabel: 'Tambah Akun',
        targetPage: 'accounts',
        icon: Wallet,
      });
    }

    if (dueRecurringCount > 0) {
      items.push({
        key: 'due-recurring',
        badge: `${dueRecurringCount} Jatuh Tempo`,
        tone: 'amber',
        title: 'Transaksi Berulang Siap Diproses',
        detail: `Ada ${dueRecurringCount} jadwal rutin yang telah memasuki tanggal jatuh tempo.`,
        ctaLabel: 'Proses',
        targetPage: 'bills',
        icon: Repeat,
      });
    }

    if (budgetSummary.alertCount > 0) {
      items.push({
        key: 'budget-alerts',
        badge: budgetSummary.overCount > 0 ? 'Melebihi' : 'Waspada',
        tone: budgetSummary.overCount > 0 ? 'coral' : 'amber',
        title: `${budgetSummary.alertCount} Pos Anggaran Perlu Perhatian`,
        detail:
          budgetSummary.overCount > 0
            ? `${budgetSummary.overCount} anggaran telah melewati batas pengeluaran.`
            : 'Realisasi penggunaan telah mencapai minimal 80% batas anggaran.',
        ctaLabel: 'Periksa',
        targetPage: 'budgets',
        icon: AlertTriangle,
      });
    }

    return items;
  }, [activeAccounts.length, dueRecurringCount, budgetSummary]);

  const insights = useMemo(() => {
    const list: { title: string; detail: string; tone: 'positive' | 'warning' | 'neutral' }[] = [];

    if (metrics.expenseDeltaPct !== null) {
      if (metrics.expenseDeltaPct > 10) {
        list.push({
          title: `Pengeluaran naik +${metrics.expenseDeltaPct}%`,
          detail: `Lebih tinggi dibanding periode sebelumnya (${hideBalance ? 'Rp ••••••' : formatCompactIDR(metrics.prevExpense)}).`,
          tone: 'warning',
        });
      } else if (metrics.expenseDeltaPct < -5) {
        list.push({
          title: `Pengeluaran turun ${metrics.expenseDeltaPct}%`,
          detail: `Penghematan tercatat dibanding periode sebelumnya (${hideBalance ? 'Rp ••••••' : formatCompactIDR(metrics.prevExpense)}).`,
          tone: 'positive',
        });
      }
    }

    if (expenseByCategory.length > 0) {
      const top = expenseByCategory[0];
      list.push({
        title: `Kategori terbesar: ${top.name}`,
        detail: `${top.sharePct}% dari total pengeluaran bersih periode ini (${hideBalance ? 'Rp ••••••' : formatIDR(top.value)}).`,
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
        title: `Rata-rata belanja ${hideBalance ? 'Rp ••••••' : formatIDR(metrics.dailyAvgExpense)}/hari`,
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
  }, [metrics, expenseByCategory, periodDays, budgetSummary, hideBalance]);

  if (loadingWorkspaceData && !activeWorkspace) {
    return (
      <div className="space-y-5 fh-skeleton" aria-busy="true" aria-label="Memuat beranda">
        <div className="h-12 w-72 max-w-full rounded-[16px] bg-[var(--fh-surface-3)]" />
        <div className="h-48 rounded-[20px] fh-surface-card" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-[16px] fh-surface-card" />
          ))}
        </div>
        <div className="h-72 rounded-[16px] fh-surface-card" />
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header & Period Selector */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs font-medium text-[var(--fh-text-secondary)]">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--fh-teal)]" />
            {greeting}, <span className="text-[var(--fh-text)] font-semibold">{firstName}</span>
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance text-[var(--fh-text)] break-words">
            {activeWorkspace?.name ?? 'Beranda Keuangan'}
          </h1>
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-[var(--fh-text-secondary)]">
            <CalendarDays className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
            <span>
              Periode {formatDateID(dateRange.start)} – {formatDateID(dateRange.end)}
              <span className="hidden sm:inline">
                {' '}
                · Ruang kerja{' '}
                {activeWorkspace ? getWorkspaceTypeLabel(activeWorkspace.type) : 'Pribadi'}
              </span>
            </span>
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <div className="flex-1 min-w-0 sm:hidden">
              <select
                aria-label="Filter periode keuangan"
                value={datePreset}
                onChange={(e) => setDatePreset(e.target.value as DateFilterPreset)}
                className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3 text-xs font-semibold text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)]"
              >
                {DATE_PRESET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="hidden sm:block">
              <SegmentedControl
                ariaLabel="Filter periode keuangan"
                options={DATE_PRESET_OPTIONS}
                value={datePreset}
                onChange={setDatePreset}
              />
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={simpleMode}
              aria-label="Mode Sederhana"
              onClick={() => setSimpleMode(!simpleMode)}
              title={
                simpleMode
                  ? 'Mode Sederhana aktif — ketuk untuk menampilkan grafik lengkap'
                  : 'Aktifkan Mode Sederhana agar Beranda lebih ringkas'
              }
              className={`fh-press min-h-[48px] px-2.5 sm:px-3 rounded-[12px] border inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] ${
                simpleMode
                  ? 'border-[var(--fh-teal)]/55 bg-[var(--fh-teal-soft)] text-[var(--fh-teal)]'
                  : 'border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
              }`}
            >
              <span className="sm:hidden">Sederhana</span>
              <span className="hidden sm:inline">Mode Sederhana</span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  simpleMode ? 'bg-[var(--fh-teal)]' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                    simpleMode ? 'translate-x-[19px]' : 'translate-x-[3px]'
                  }`}
                />
              </span>
            </button>
          </div>

          {datePreset === 'CUSTOM' && (
            <div className="grid grid-cols-2 sm:flex items-center gap-2 min-w-0">
              <input
                type="date"
                aria-label="Tanggal mulai"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="w-full sm:w-auto min-w-0 min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3 text-xs text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)]"
              />
              <input
                type="date"
                aria-label="Tanggal akhir"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="w-full sm:w-auto min-w-0 min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3 text-xs text-[var(--fh-text)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)]"
              />
            </div>
          )}
        </div>
      </div>

      {periodError && (
        <div className="rounded-[16px] border border-[#BE123C]/35 dark:border-[#FB7185]/35 bg-[var(--fh-coral-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fh-coral)]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{periodError} (menampilkan data sinkronisasi terbaru yang tersedia)</span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setRetryNonce((n) => n + 1)}
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Muat Ulang Periode
          </Button>
        </div>
      )}

      {!periodError && periodLoading && (
        <p className="text-xs text-[var(--fh-text-secondary)]">
          Menyinkronkan ringkasan historis lengkap periode terpilih...
        </p>
      )}

      {/* 1. TOTAL SALDO (bisa disembunyikan) + KPI Ringkasan */}
      <section aria-label="Ringkasan total saldo" className="space-y-4">
        {activeAccounts.length === 0 ? (
          <Card
            variant="hero"
            padding="lg"
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
          >
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-white">
                Mulai Siapkan Akun Keuangan Pertama Anda
              </h2>
              <p className="mt-1 text-sm text-slate-200 max-w-xl leading-relaxed">
                Tambahkan rekening bank, kas tunai, atau dompet digital pada ruang kerja ini agar
                saldo dan transaksi dapat dihitung secara akurat.
              </p>
            </div>
            <Button type="button" variant="teal" onClick={() => onNavigate('accounts')}>
              <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
              Tambah Akun Keuangan
            </Button>
          </Card>
        ) : (
          <Card variant="hero" padding="lg" className="relative isolate overflow-hidden">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-14 -top-28 h-64 w-64 rounded-full border border-white/[0.08] bg-white/[0.025]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-2 -bottom-36 h-56 w-56 rounded-full border border-teal-200/[0.1]"
            />
            <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs font-semibold tracking-wide text-slate-200 min-w-0">
                    <span className="h-9 w-9 rounded-[12px] border border-white/10 bg-white/[0.08] text-[#5EEAD4] flex items-center justify-center shrink-0">
                      <Wallet className="h-4 w-4" strokeWidth={1.85} aria-hidden="true" />
                    </span>
                    <span className="truncate">
                      Total Saldo · {activeAccounts.length} Akun Aktif
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleHideBalance}
                    aria-label={hideBalance ? 'Tampilkan total saldo' : 'Sembunyikan total saldo'}
                    aria-pressed={hideBalance}
                    className="fh-press min-h-[48px] min-w-[48px] px-3 rounded-[12px] border border-white/20 bg-white/10 hover:bg-white/18 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5EEAD4] cursor-pointer"
                  >
                    {hideBalance ? (
                      <>
                        <Eye className="h-4 w-4 shrink-0" strokeWidth={1.85} aria-hidden="true" />
                        <span className="hidden sm:inline">Tampilkan</span>
                      </>
                    ) : (
                      <>
                        <EyeOff
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.85}
                          aria-hidden="true"
                        />
                        <span className="hidden sm:inline">Sembunyikan</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="mt-3 font-display text-[32px] sm:text-4xl lg:text-[40px] font-bold leading-tight tracking-tight text-white tabular-nums-strict break-words">
                  {hideBalance ? (
                    <span aria-label="Total saldo disembunyikan">Rp ••••••••</span>
                  ) : (
                    <CountUpValue value={totalBalance} formatter={formatIDR} />
                  )}
                </p>

                {!hideBalance && (
                  <p className="mt-1.5 text-xs font-medium text-slate-300">
                    Saldo gabungan seluruh akun aktif
                  </p>
                )}

                {hideBalance && (
                  <p className="mt-2.5 text-xs font-medium text-[#5EEAD4]">
                    Mode Privasi Aktif · Nominal disembunyikan
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <Button
                  type="button"
                  variant="teal"
                  onClick={onOpenQuickAdd}
                  className="hidden md:inline-flex"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                  Catat Transaksi
                </Button>
                {activeAccounts.length >= 2 && onOpenTransfer && (
                  <button
                    type="button"
                    onClick={onOpenTransfer}
                    className="fh-press flex-1 sm:flex-initial min-h-[48px] inline-flex items-center justify-center gap-2 rounded-[12px] border border-white/22 bg-white/10 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-white/18 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowLeftRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    Transfer
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="fh-press flex-1 sm:flex-initial min-h-[48px] inline-flex items-center justify-center gap-2 rounded-[12px] border border-white/22 bg-white/10 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-white/18 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Kelola Akun
                </button>
              </div>
            </div>
          </Card>
        )}

        {activeAccounts.length > 0 && transactions.length === 0 && !loadingWorkspaceData && (
          <Card
            padding="md"
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border border-teal-500/30 bg-[var(--fh-teal-soft)]/55"
          >
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-[var(--fh-text)]">
                Langkah Awal: Catat Transaksi Pertama
              </h2>
              <p className="mt-0.5 text-sm text-[var(--fh-text-secondary)] leading-relaxed">
                Dompet dan kategori dasar sudah siap dipakai. Langsung catat pengeluaran atau
                pemasukan pertama Anda, atau sesuaikan saldo awal akun terlebih dahulu.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button type="button" variant="teal" size="sm" onClick={onOpenQuickAdd}>
                <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />
                Catat Sekarang
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('accounts')}
              >
                Atur Saldo Awal
              </Button>
            </div>
          </Card>
        )}

        {/* KPI Summary Grid (2 essential tiles in Mode Sederhana; 2x2 mobile / 4-col desktop otherwise) */}
        <div className={`grid grid-cols-2 ${simpleMode ? '' : 'lg:grid-cols-4'} gap-3 sm:gap-4`}>
          <StatTile
            label="Pemasukan (+)"
            value={hideBalance ? '+Rp ••••••' : `+${formatIDR(metrics.income)}`}
            mobileValue={hideBalance ? '+Rp ••••••' : `+${formatCompactIDR(metrics.income)}`}
            tone="positive"
            caption={simpleMode ? undefined : 'Disetujui periode ini'}
            deltaText={
              !simpleMode && metrics.incomeDeltaPct !== null
                ? `${metrics.incomeDeltaPct >= 0 ? 'Naik +' : 'Turun '}${metrics.incomeDeltaPct}%`
                : undefined
            }
            deltaTone={
              metrics.incomeDeltaPct === null
                ? 'neutral'
                : metrics.incomeDeltaPct >= 0
                  ? 'positive'
                  : 'negative'
            }
            icon={<ArrowDownLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => onNavigate('transactions')}
          />

          <StatTile
            label="Pengeluaran (−)"
            value={hideBalance ? '-Rp ••••••' : `-${formatIDR(metrics.expense)}`}
            mobileValue={hideBalance ? '-Rp ••••••' : `-${formatCompactIDR(metrics.expense)}`}
            tone="negative"
            caption={
              simpleMode
                ? undefined
                : hideBalance
                  ? 'Nominal disembunyikan'
                  : metrics.refunds > 0
                    ? `Bersih setelah refund ${formatCompactIDR(metrics.refunds)}`
                    : `Rata-rata ${formatCompactIDR(metrics.dailyAvgExpense)}/hr`
            }
            deltaText={
              !simpleMode && metrics.expenseDeltaPct !== null
                ? `${metrics.expenseDeltaPct >= 0 ? 'Naik +' : 'Turun '}${metrics.expenseDeltaPct}%`
                : undefined
            }
            deltaTone={
              metrics.expenseDeltaPct === null
                ? 'neutral'
                : metrics.expenseDeltaPct <= 0
                  ? 'positive'
                  : 'negative'
            }
            icon={<ArrowUpRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => onNavigate('transactions')}
          />

          {!simpleMode && (
            <>
              <StatTile
                label="Arus Kas Bersih"
                value={
                  hideBalance
                    ? `${metrics.netCashFlow >= 0 ? '+' : '-'}Rp ••••••`
                    : `${metrics.netCashFlow >= 0 ? '+' : ''}${formatIDR(metrics.netCashFlow)}`
                }
                mobileValue={
                  hideBalance
                    ? `${metrics.netCashFlow >= 0 ? '+' : '-'}Rp ••••••`
                    : `${metrics.netCashFlow >= 0 ? '+' : ''}${formatCompactIDR(metrics.netCashFlow)}`
                }
                tone={metrics.netCashFlow >= 0 ? 'electric' : 'negative'}
                caption={metrics.netCashFlow >= 0 ? 'Status: Surplus' : 'Status: Defisit'}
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
                icon={<TrendingUp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
              />

              <StatTile
                label={budgetSummary.count > 0 ? 'Sisa Anggaran' : 'Anggaran Aktif'}
                value={
                  budgetSummary.count > 0
                    ? hideBalance
                      ? 'Rp ••••••'
                      : formatIDR(budgetSummary.remaining)
                    : '0 pos'
                }
                mobileValue={
                  budgetSummary.count > 0
                    ? hideBalance
                      ? 'Rp ••••••'
                      : formatCompactIDR(budgetSummary.remaining)
                    : '0 pos'
                }
                tone={
                  budgetSummary.count > 0
                    ? budgetSummary.remaining < 0
                      ? 'negative'
                      : 'positive'
                    : 'default'
                }
                caption={
                  budgetSummary.count > 0
                    ? `${budgetSummary.count} pos · ${budgetSummary.remaining < 0 ? 'Melebihi' : 'Aman'}`
                    : 'Atur batas belanja'
                }
                icon={<PieChartIcon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
                onClick={() => onNavigate('budgets')}
              />
            </>
          )}
        </div>
      </section>

      {/* 2. JATAH HARIAN */}
      <section aria-label="Jatah harian">
        <DailyAllowanceCard
          settings={dailySettings}
          smartBudgetSettings={smartBudgetSettings}
          transactions={allowanceTransactions}
          onOpenSetup={() => setAllowanceSetupOpen(true)}
          onOpenQuickAdd={onOpenQuickAdd}
          hideAmounts={hideBalance}
          simpleMode={simpleMode}
        />
      </section>

      {/* 3. HAL YANG PERLU TINDAKAN (hidden when empty in Mode Sederhana) */}
      <section aria-label="Hal yang perlu tindakan">
        {!(simpleMode && actionItems.length === 0) && (
          <Card>
            <SectionHeader
              title="Hal yang Perlu Tindakan"
              subtitle="Jadwal jatuh tempo dan peringatan anggaran"
              action={
                <StatusLabel
                  tone={actionItems.length > 0 ? 'amber' : 'mint'}
                  icon={
                    actionItems.length > 0 ? (
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    ) : (
                      <CheckCircle2
                        className="h-3.5 w-3.5 shrink-0"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    )
                  }
                  label={actionItems.length > 0 ? `${actionItems.length} Perlu Tinjauan` : 'Aman'}
                />
              }
              className="mb-4"
            />

            {actionItems.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-3)]/45 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="h-9 w-9 rounded-[12px] bg-[var(--fh-mint-soft)] text-[var(--fh-mint)] flex items-center justify-center shrink-0">
                    <CheckCircle2 className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--fh-text)]">
                      Semua kondisi keuangan terkendali
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)]">
                      Tidak ada tagihan jatuh tempo atau anggaran yang melebihi batas.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('budgets')}
                >
                  Lihat Rencana
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-[var(--fh-border)] sm:divide-y-0 sm:space-y-3">
                {actionItems.map((item) => {
                  const Icon = item.icon;
                  const iconToneClass =
                    item.tone === 'coral'
                      ? 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)]'
                      : item.tone === 'amber'
                        ? 'bg-[var(--fh-amber-soft)] text-[var(--fh-amber)]'
                        : 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]';
                  return (
                    <div
                      key={item.key}
                      className="py-3.5 first:pt-0 last:pb-0 sm:rounded-[12px] sm:border sm:border-[var(--fh-border)] sm:bg-[var(--fh-surface-3)]/35 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`h-10 w-10 rounded-[12px] flex items-center justify-center shrink-0 ${iconToneClass}`}
                        >
                          <Icon className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-[var(--fh-text)]">
                              {item.title}
                            </p>
                            <Chip tone={item.tone}>{item.badge}</Chip>
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)] leading-relaxed">
                            {item.detail}
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => onNavigate(item.targetPage)}
                        className="w-full sm:w-auto"
                      >
                        {item.ctaLabel}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        )}
      </section>

      {/* 4. AKUN */}
      <section aria-label="Daftar dan distribusi akun">
        <Card>
          <SectionHeader
            title="Akun Keuangan"
            subtitle="Komposisi saldo di seluruh rekening, kas, dan dompet digital"
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('accounts')}
              >
                Kelola Akun
              </Button>
            }
            className="mb-4"
          />

          {activeAccounts.length === 0 ? (
            <EmptyState
              illustration={<WalletEmptySvg />}
              title="Belum ada akun aktif"
              description="Buat akun bank, kas tunai, atau e-wallet untuk melihat komposisi saldo."
              action={
                <Button
                  type="button"
                  variant="teal"
                  size="sm"
                  onClick={() => onNavigate('accounts')}
                >
                  Tambah Akun
                </Button>
              }
            />
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 divide-y divide-[var(--fh-border)] md:divide-y-0 md:gap-4">
                {activeAccounts.slice(0, simpleMode ? 3 : 6).map((acc, idx) => {
                  const bal = Number(acc.currentBalance || 0);
                  const share =
                    totalBalance > 0
                      ? Math.max(0, Math.min(100, Math.round((bal / totalBalance) * 100)))
                      : 0;
                  return (
                    <div
                      key={acc.id}
                      className="py-3.5 first:pt-0 last:pb-0 md:rounded-[12px] md:border md:border-[var(--fh-border)] md:bg-[var(--fh-surface-3)]/30 md:p-3.5"
                    >
                      <div
                        className={`flex items-start justify-between gap-3 text-xs ${
                          simpleMode ? '' : 'mb-2'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="text-sm font-semibold text-[var(--fh-text)] truncate block">
                            {acc.name}
                          </span>
                          <span className="text-xs text-[var(--fh-text-secondary)] block truncate">
                            {getAccountTypeLabel(acc.accountType)}
                            {acc.institution ? ` · ${acc.institution}` : ''}
                          </span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-sm tabular-nums-strict font-bold text-[var(--fh-text)] block">
                            {hideBalance ? 'Rp ••••••••' : formatIDR(bal)}
                          </span>
                          {!simpleMode && (
                            <span className="text-xs tabular-nums-strict text-[var(--fh-text-secondary)]">
                              Porsi {share}%
                            </span>
                          )}
                        </div>
                      </div>
                      {!simpleMode && (
                        <ProgressBar
                          progress={share}
                          size="sm"
                          label={`Porsi saldo ${acc.name} ${share}%`}
                          customColor={CHART_COLORS[idx % CHART_COLORS.length]}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              {simpleMode && activeAccounts.length > 3 && (
                <p className="mt-3 text-xs text-[var(--fh-text-secondary)] text-center">
                  Menampilkan 3 dari {activeAccounts.length} akun aktif · ketuk{' '}
                  <strong className="text-[var(--fh-text)]">Kelola Akun</strong> untuk melihat
                  semua.
                </p>
              )}
            </>
          )}
        </Card>
      </section>

      {/* 5. TRANSAKSI TERBARU */}
      <section aria-label="Transaksi terbaru">
        <Card>
          <SectionHeader
            title="Transaksi Terbaru"
            subtitle="Catatan aktivitas terbaru pada ruang kerja aktif"
            action={
              <div className="flex flex-wrap items-center gap-2">
                {!simpleMode && (
                  <SegmentedControl
                    ariaLabel="Filter aktivitas terbaru"
                    value={activityTab}
                    onChange={setActivityTab}
                    options={[
                      { value: 'all', label: 'Semua' },
                      { value: 'transfers', label: 'Transfer' },
                    ]}
                  />
                )}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('transactions')}
                >
                  Lihat Semua
                </Button>
              </div>
            }
            className="mb-4 flex-col sm:flex-row sm:items-center"
          />

          {(simpleMode || activityTab === 'all' ? transactions : recentTransfers).length === 0 ? (
            <EmptyState
              illustration={<ReceiptEmptySvg />}
              title={
                simpleMode || activityTab === 'all'
                  ? 'Belum ada transaksi'
                  : 'Belum ada transfer antar akun'
              }
              description={
                simpleMode || activityTab === 'all'
                  ? 'Semua transaksi yang Anda catat di ruang kerja ini akan muncul di sini.'
                  : 'Gunakan fitur transfer untuk memindahkan saldo antar rekening tanpa memengaruhi arus kas.'
              }
              action={
                simpleMode || activityTab === 'all' ? (
                  <Button type="button" variant="teal" size="sm" onClick={onOpenQuickAdd}>
                    <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    Catat Transaksi
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="divide-y divide-[var(--fh-border)]">
              {(simpleMode
                ? transactions.slice(0, 4)
                : activityTab === 'all'
                  ? transactions.slice(0, 6)
                  : recentTransfers
              ).map((tx) => {
                const isPositive =
                  tx.type === 'INCOME' ||
                  tx.type === 'RECEIVABLE_PAYMENT' ||
                  tx.type === 'REFUND' ||
                  (tx.type === 'ADJUSTMENT' && tx.adjustmentDirection !== 'DECREASE');
                const isTransfer = tx.type === 'TRANSFER';
                const fromAccount = accountNameMap.get(tx.accountId);
                const toAccount = tx.toAccountId ? accountNameMap.get(tx.toAccountId) : undefined;
                const directionLabel = isTransfer ? 'Transfer' : isPositive ? 'Masuk' : 'Keluar';
                const catKey = isTransfer
                  ? 'transfer'
                  : tx.categoryName || getTransactionTypeLabel(tx.type);

                return (
                  <div
                    key={tx.id}
                    className="py-3.5 min-h-[60px] flex items-center justify-between gap-3.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CategoryIconBadge
                        categoryKey={catKey}
                        tone={isTransfer ? 'blue' : isPositive ? 'mint' : undefined}
                        size="md"
                        icon={
                          isTransfer ? (
                            <ArrowLeftRight className="h-4 w-4" strokeWidth={2} />
                          ) : isPositive ? (
                            <ArrowDownLeft className="h-4 w-4" strokeWidth={2} />
                          ) : (
                            <ArrowUpRight className="h-4 w-4" strokeWidth={2} />
                          )
                        }
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--fh-text)] truncate">
                          {tx.description}
                        </p>
                        <p className="text-xs text-[var(--fh-text-secondary)] truncate">
                          {formatDateID(tx.transactionDate)} ·{' '}
                          {isTransfer && fromAccount && toAccount
                            ? `${fromAccount} → ${toAccount}`
                            : tx.categoryName || getTransactionTypeLabel(tx.type)}{' '}
                          · {getApprovalStatusLabel(tx.approvalStatus)}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`block text-sm tabular-nums-strict font-bold whitespace-nowrap ${
                          isTransfer
                            ? 'text-[var(--fh-text-secondary)]'
                            : isPositive
                              ? 'text-[var(--fh-mint)]'
                              : 'text-[var(--fh-coral)]'
                        }`}
                      >
                        {isTransfer ? '' : isPositive ? '+' : '-'}
                        {hideBalance ? 'Rp ••••••' : formatIDR(tx.amount)}
                      </span>
                      <span className="block text-xs text-[var(--fh-text-secondary)]">
                        {directionLabel}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </section>

      {/* 6. GRAFIK (Pemasukan vs Pengeluaran, Tren Arus Kas, Distribusi Pengeluaran) */}
      <section aria-label="Grafik analisis keuangan">
        {simpleMode ? (
          <Card
            padding="md"
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--fh-text)]">Mode Sederhana aktif</p>
              <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)]">
                Menampilkan info inti saja (Masuk/Keluar, Jatah Harian ringkas, 3 akun teratas, 4
                transaksi terbaru). Grafik, persentase, dan ringkasan lanjutan disembunyikan.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setSimpleMode(false)}
            >
              Tampilkan Grafik
            </Button>
          </Card>
        ) : (
          <Suspense fallback={<ChartSkeleton />}>
            <DashboardChartsPanel
              chartMode={chartMode}
              onChangeChartMode={setChartMode}
              cashFlowChartData={cashFlowChartData}
              expenseByCategory={expenseByCategory}
              chartColors={CHART_COLORS}
              onOpenQuickAdd={onOpenQuickAdd}
            />
          </Suspense>
        )}
      </section>

      {/* Ringkasan Rencana & Wawasan Pelengkap */}
      {!simpleMode && (
        <section
          aria-label="Ringkasan anggaran, target, dan wawasan"
          className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6"
        >
          <Card>
            <SectionHeader
              title="Progres Anggaran"
              action={
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('budgets')}
                >
                  Kelola
                </Button>
              }
              className="mb-4"
            />
            {budgetProgress.length === 0 ? (
              <p className="text-xs text-[var(--fh-text-secondary)] leading-relaxed">
                Belum ada pos anggaran aktif. Tetapkan batas anggaran kategori untuk memantau
                pengeluaran.
              </p>
            ) : (
              <div className="space-y-4">
                {budgetProgress.slice(0, 4).map((b) => {
                  const statusTone = b.over ? 'coral' : b.rawPct >= 80 ? 'amber' : 'mint';
                  return (
                    <div key={b.id}>
                      <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                        <span className="inline-flex items-center gap-2 font-semibold text-[var(--fh-text)] truncate">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: getCategoryChartColor(b.categoryName) }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{b.categoryName}</span>
                        </span>
                        <Chip tone={statusTone}>
                          <span className="tabular-nums-strict">{b.rawPct}%</span> ·{' '}
                          {b.over ? 'Melebihi' : b.rawPct >= 80 ? 'Waspada' : 'Aman'}
                        </Chip>
                      </div>
                      <ProgressBar
                        progress={b.pct}
                        autoTone
                        label={`Progres anggaran ${b.categoryName} ${b.rawPct}%`}
                      />
                      <p className="mt-1.5 text-xs tabular-nums-strict text-[var(--fh-text-secondary)]">
                        {hideBalance
                          ? 'Rp •••••• / Rp ••••••'
                          : `${formatCompactIDR(b.used)} / ${formatCompactIDR(b.allocatedAmount)}`}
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
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('goals')}
                >
                  Kelola
                </Button>
              }
              className="mb-4"
            />
            {goals.filter((g) => g.status !== 'ARCHIVED').length === 0 ? (
              <div className="space-y-3">
                <p className="text-xs text-[var(--fh-text-secondary)] leading-relaxed">
                  Belum ada target tabungan tercatat. Mulai buat Dana Darurat atau target impian
                  Anda.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('goals')}
                  className="w-full"
                >
                  <Target className="h-4 w-4 text-[var(--fh-mint)]" aria-hidden="true" />
                  Buka Target Tabungan
                </Button>
              </div>
            ) : (
              <div className="space-y-3.5">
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
                        <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                          <span className="font-semibold text-[var(--fh-text)] truncate">
                            {goal.name}
                          </span>
                          <span className="tabular-nums-strict font-semibold text-[var(--fh-mint)] shrink-0">
                            {pct}% tercapai
                          </span>
                        </div>
                        <ProgressBar
                          progress={pct}
                          tone={pct >= 100 ? 'mint' : 'electric'}
                          size="sm"
                          label={`Progres ${goal.name} ${pct}%`}
                        />
                        <p className="mt-1.5 text-xs tabular-nums-strict text-[var(--fh-text-secondary)]">
                          {hideBalance
                            ? 'Rp •••••• / Rp ••••••'
                            : `${formatCompactIDR(goal.currentAmount)} / ${formatCompactIDR(goal.targetAmount)}`}
                        </p>
                      </div>
                    );
                  })}
              </div>
            )}
          </Card>

          <Card>
            <SectionHeader
              title="Wawasan Keuangan Otomatis"
              subtitle="Ringkasan analitis berbasis data transaksi"
              action={
                <span className="h-9 w-9 rounded-[12px] bg-[var(--fh-amber-soft)] text-[var(--fh-amber)] flex items-center justify-center">
                  <Sparkles className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </span>
              }
              className="mb-4"
            />

            {insights.length === 0 ? (
              <EmptyState
                illustration={<SparkEmptySvg />}
                title="Belum cukup data untuk wawasan"
                description="Catat beberapa pemasukan dan pengeluaran agar sistem dapat menganalisis pola arus kas Anda."
              />
            ) : (
              <div className="divide-y divide-[var(--fh-border)]">
                {insights.map((item, idx) => (
                  <div key={idx} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[var(--fh-text)]">{item.title}</p>
                      <StatusLabel
                        tone={
                          item.tone === 'positive'
                            ? 'mint'
                            : item.tone === 'warning'
                              ? 'amber'
                              : 'neutral'
                        }
                        label={
                          item.tone === 'positive'
                            ? 'Positif'
                            : item.tone === 'warning'
                              ? 'Perhatian'
                              : 'Info'
                        }
                      />
                    </div>
                    <p className="mt-1 text-xs text-[var(--fh-text-secondary)] leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </section>
      )}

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
