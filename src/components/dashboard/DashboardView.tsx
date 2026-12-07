import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  Plus,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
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
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { AppPage, DateFilterPreset } from '../../types/finance';
import {
  formatCompactIDR,
  formatDateID,
  formatIDR,
  getApprovalStatusLabel,
  getTodayISO,
  getTransactionTypeLabel,
  getWorkspaceTypeLabel,
} from '../../utils/formatters';

interface DashboardViewProps {
  onNavigate: (page: AppPage) => void;
  onOpenQuickAdd: () => void;
}

const CHART_COLORS = ['#14213D', '#16A36A', '#2563EB', '#EA580C', '#7C3AED', '#64748B'];

export function DashboardView({ onNavigate, onOpenQuickAdd }: DashboardViewProps) {
  const {
    activeWorkspace,
    accounts,
    transactions,
    budgets,
    loadingWorkspaceData,
  } = useWorkspace();

  const [datePreset, setDatePreset] = useState<DateFilterPreset>('MONTH');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [customEnd, setCustomEnd] = useState(getTodayISO());

  const dateRange = useMemo(() => {
    const now = new Date();
    const toISO = (dt: Date) => {
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const d = String(dt.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    };

    const end = toISO(now);
    if (datePreset === 'TODAY') {
      return { start: end, end };
    }
    if (datePreset === 'WEEK') {
      const startDt = new Date(now);
      const day = startDt.getDay();
      const diff = day === 0 ? 6 : day - 1;
      startDt.setDate(startDt.getDate() - diff);
      return { start: toISO(startDt), end };
    }
    if (datePreset === 'MONTH') {
      return {
        start: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`,
        end,
      };
    }
    if (datePreset === 'YEAR') {
      return { start: `${now.getFullYear()}-01-01`, end };
    }
    return { start: customStart, end: customEnd };
  }, [datePreset, customStart, customEnd]);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => a.status === 'ACTIVE'),
    [accounts]
  );

  const totalBalance = useMemo(
    () => activeAccounts.reduce((sum, a) => sum + Number(a.currentBalance || 0), 0),
    [activeAccounts]
  );

  const filteredTransactions = useMemo(
    () =>
      transactions.filter(
        (tx) =>
          tx.transactionDate >= dateRange.start && tx.transactionDate <= dateRange.end
      ),
    [transactions, dateRange]
  );

  const approvedInRange = useMemo(
    () => filteredTransactions.filter((tx) => tx.approvalStatus === 'APPROVED'),
    [filteredTransactions]
  );

  const metrics = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of approvedInRange) {
      if (tx.type === 'INCOME' || tx.type === 'RECEIVABLE_PAYMENT') {
        income += Number(tx.amount || 0);
      } else if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
        expense += Number(tx.amount || 0);
      }
      // TRANSFER is intentionally excluded from income/expense totals
    }
    return {
      income,
      expense,
      netCashFlow: income - expense,
    };
  }, [approvedInRange]);

  const pendingApprovals = useMemo(
    () => transactions.filter((tx) => tx.approvalStatus === 'PENDING'),
    [transactions]
  );

  const cashFlowChartData = useMemo(() => {
    const map = new Map<string, { label: string; pemasukan: number; pengeluaran: number }>();
    const sorted = [...approvedInRange].sort((a, b) =>
      a.transactionDate.localeCompare(b.transactionDate)
    );
    for (const tx of sorted) {
      if (tx.type === 'TRANSFER') continue;
      const key = datePreset === 'YEAR' ? tx.transactionDate.slice(0, 7) : tx.transactionDate;
      const existing = map.get(key) ?? {
        label: datePreset === 'YEAR' ? key : formatDateID(key).replace(/\s\d{4}$/, ''),
        pemasukan: 0,
        pengeluaran: 0,
      };
      if (tx.type === 'INCOME' || tx.type === 'RECEIVABLE_PAYMENT') {
        existing.pemasukan += Number(tx.amount || 0);
      } else if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
        existing.pengeluaran += Number(tx.amount || 0);
      }
      map.set(key, existing);
    }
    return Array.from(map.values()).slice(-10);
  }, [approvedInRange, datePreset]);

  const expenseByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of approvedInRange) {
      if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
        const cat = tx.categoryName || 'Tanpa Kategori';
        map.set(cat, (map.get(cat) ?? 0) + Number(tx.amount || 0));
      }
    }
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [approvedInRange]);

  const budgetProgress = useMemo(() => {
    const currentMonth = getTodayISO().slice(0, 7);
    const currentYear = getTodayISO().slice(0, 4);
    return budgets
      .filter((b) => b.status === 'ACTIVE')
      .map((b) => {
        const used = transactions
          .filter(
            (tx) =>
              tx.approvalStatus === 'APPROVED' &&
              tx.type === 'EXPENSE' &&
              tx.categoryId === b.categoryId &&
              (b.period === 'MONTHLY'
                ? tx.transactionDate.startsWith(currentMonth)
                : tx.transactionDate.startsWith(currentYear))
          )
          .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
        const pct = b.allocatedAmount > 0 ? Math.min(100, Math.round((used / b.allocatedAmount) * 100)) : 0;
        const over = b.allocatedAmount > 0 && used > b.allocatedAmount;
        return { ...b, used, pct, over };
      });
  }, [budgets, transactions]);

  if (loadingWorkspaceData && !activeWorkspace) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-10 w-64 rounded-xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Date Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {activeWorkspace?.name ?? 'Ringkasan Keuangan'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Ruang Kerja {activeWorkspace ? getWorkspaceTypeLabel(activeWorkspace.type) : 'Pribadi'} ·
            Periode {formatDateID(dateRange.start)} – {formatDateID(dateRange.end)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 overflow-x-auto">
            {(
              [
                ['TODAY', 'Hari Ini'],
                ['WEEK', 'Minggu Ini'],
                ['MONTH', 'Bulan Ini'],
                ['YEAR', 'Tahun Ini'],
                ['CUSTOM', 'Kustom'],
              ] as const
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                onClick={() => setDatePreset(preset)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  datePreset === preset
                    ? 'bg-white dark:bg-slate-900 text-[#14213D] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {datePreset === 'CUSTOM' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          )}
        </div>
      </div>

      {/* Onboarding Banner if no accounts yet */}
      {activeAccounts.length === 0 && (
        <div className="rounded-2xl bg-[#14213D] text-white p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold">Mulai Siapkan Akun Keuangan Pertama Anda</h2>
            <p className="mt-1 text-xs text-slate-300 max-w-xl leading-relaxed">
              Tambahkan rekening bank, kas tunai, atau dompet digital pada ruang kerja ini agar saldo dan transaksi dapat dihitung secara akurat.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('accounts')}
            className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#16A36A] px-4 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Tambah Akun Keuangan
          </button>
        </div>
      )}

      {/* KPI Summary Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Saldo Aktif</span>
            <Wallet className="h-4 w-4 text-[#14213D] dark:text-slate-300" />
          </div>
          <p className="mt-2.5 text-xl font-bold font-mono tabular-nums-strict text-slate-900 dark:text-white">
            {formatIDR(totalBalance)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {activeAccounts.length} akun aktif tercatat
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Pemasukan</span>
            <ArrowDownLeft className="h-4 w-4 text-[#16A36A]" />
          </div>
          <p className="mt-2.5 text-xl font-bold font-mono tabular-nums-strict text-[#16A36A]">
            {formatIDR(metrics.income)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Transaksi disetujui pada periode ini
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Pengeluaran</span>
            <ArrowUpRight className="h-4 w-4 text-red-600 dark:text-red-400" />
          </div>
          <p className="mt-2.5 text-xl font-bold font-mono tabular-nums-strict text-red-600 dark:text-red-400">
            {formatIDR(metrics.expense)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Tidak termasuk transfer antar akun
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Arus Kas Bersih</span>
            <TrendingUp className="h-4 w-4 text-[#14213D] dark:text-slate-300" />
          </div>
          <p
            className={`mt-2.5 text-xl font-bold font-mono tabular-nums-strict ${
              metrics.netCashFlow >= 0
                ? 'text-slate-900 dark:text-white'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {metrics.netCashFlow >= 0 ? '+' : ''}
            {formatIDR(metrics.netCashFlow)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {pendingApprovals.length} transaksi menunggu persetujuan
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Income vs Expense Chart */}
        <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Pemasukan vs Pengeluaran
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Perbandingan arus kas dari transaksi yang telah disetujui
              </p>
            </div>
          </div>

          {cashFlowChartData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Belum ada data arus kas pada periode ini
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Catat pemasukan atau pengeluaran untuk melihat grafik perbandingan.
              </p>
              <button
                type="button"
                onClick={onOpenQuickAdd}
                className="mt-4 min-h-[38px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 text-xs font-semibold text-white cursor-pointer"
              >
                Catat Transaksi Pertama
              </button>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cashFlowChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis
                    tickFormatter={(v) => formatCompactIDR(Number(v))}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    width={72}
                  />
                  <Tooltip
                    formatter={(value) => formatIDR(Number(value ?? 0))}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="pemasukan" name="Pemasukan" fill="#16A36A" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="pengeluaran" name="Pengeluaran" fill="#14213D" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Expense Distribution Chart */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Distribusi Pengeluaran
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Berdasarkan kategori aktif
          </p>

          {expenseByCategory.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Belum ada pengeluaran tercatat pada periode ini.
              </p>
            </div>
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
                      innerRadius={44}
                      outerRadius={70}
                      paddingAngle={2}
                    >
                      {expenseByCategory.map((_, idx) => (
                        <Cell
                          key={idx}
                          fill={CHART_COLORS[idx % CHART_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => formatIDR(Number(val ?? 0))} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2">
                {expenseByCategory.map((item, idx) => (
                  <div key={item.name} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      <span className="truncate text-slate-700 dark:text-slate-300">{item.name}</span>
                    </div>
                    <span className="font-mono tabular-nums-strict font-semibold text-slate-900 dark:text-slate-100">
                      {formatCompactIDR(item.value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Split: Recent Transactions & Budget / Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Transactions */}
        <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Transaksi Terbaru
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="text-xs font-semibold text-[#16A36A] hover:underline cursor-pointer"
            >
              Lihat Semua
            </button>
          </div>

          {transactions.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada transaksi pada ruang kerja ini.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {transactions.slice(0, 6).map((tx) => {
                const isPositive =
                  tx.type === 'INCOME' || tx.type === 'RECEIVABLE_PAYMENT';
                const isTransfer = tx.type === 'TRANSFER';
                return (
                  <div
                    key={tx.id}
                    className="py-3 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {tx.description}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {formatDateID(tx.transactionDate)} ·{' '}
                        {tx.categoryName || getTransactionTypeLabel(tx.type)} ·{' '}
                        {getApprovalStatusLabel(tx.approvalStatus)}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-mono tabular-nums-strict font-semibold whitespace-nowrap ${
                        isTransfer
                          ? 'text-slate-600 dark:text-slate-300'
                          : isPositive
                          ? 'text-[#16A36A]'
                          : 'text-red-600 dark:text-red-400'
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
        </div>

        {/* Budget & Pending Approvals */}
        <div className="space-y-6">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Progres Anggaran
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('budgets')}
                className="text-xs font-semibold text-[#16A36A] hover:underline cursor-pointer"
              >
                Kelola
              </button>
            </div>
            {budgetProgress.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Belum ada pos anggaran aktif. Tetapkan batas anggaran kategori untuk memantau pengeluaran.
              </p>
            ) : (
              <div className="space-y-4">
                {budgetProgress.slice(0, 4).map((b) => (
                  <div key={b.id}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {b.categoryName}
                      </span>
                      <span className="font-mono tabular-nums-strict text-slate-600 dark:text-slate-400">
                        {b.pct}%
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          b.over
                            ? 'bg-red-600'
                            : b.pct >= 80
                            ? 'bg-amber-500'
                            : 'bg-[#16A36A]'
                        }`}
                        style={{ width: `${b.pct}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] font-mono tabular-nums-strict text-slate-500 dark:text-slate-400">
                      {formatCompactIDR(b.used)} / {formatCompactIDR(b.allocatedAmount)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Menunggu Persetujuan
              </h2>
              <Clock className="h-4 w-4 text-amber-500" />
            </div>
            {pendingApprovals.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tidak ada pengajuan transaksi yang tertunda.
              </p>
            ) : (
              <div className="space-y-2.5">
                {pendingApprovals.slice(0, 3).map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {tx.description}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        Oleh {tx.createdByName}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums-strict font-semibold text-amber-600 dark:text-amber-400">
                      {formatCompactIDR(tx.amount)}
                    </span>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => onNavigate('approvals')}
                  className="w-full min-h-[38px] mt-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Buka Pusat Persetujuan ({pendingApprovals.length})
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
