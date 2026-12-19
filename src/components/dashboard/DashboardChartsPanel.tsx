import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCompactIDR, formatIDR } from '../../utils/formatters';
import {
  Button,
  ChartCard,
  EmptyState,
  FH_CHART_THEME,
  getCategoryChartColor,
  SegmentedControl,
} from '../ui/DesignSystem';

export type CashFlowChartMode = 'comparison' | 'trend';

export interface CashFlowChartPoint {
  label: string;
  pemasukan: number;
  pengeluaran: number;
  bersih: number;
  kumulatif: number;
}

export interface ExpenseCategorySlice {
  name: string;
  value: number;
  sharePct: number;
}

interface DashboardChartsPanelProps {
  chartMode: CashFlowChartMode;
  onChangeChartMode: (mode: CashFlowChartMode) => void;
  cashFlowChartData: CashFlowChartPoint[];
  expenseByCategory: ExpenseCategorySlice[];
  chartColors?: readonly string[];
  onOpenQuickAdd: () => void;
}

function ChartEmptySvg() {
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" fill="none" className="text-[var(--fh-teal)]">
      <circle cx="32" cy="32" r="28" fill="currentColor" fillOpacity="0.1" />
      <rect x="18" y="34" width="6" height="12" rx="3" fill="currentColor" fillOpacity="0.45" />
      <rect x="29" y="24" width="6" height="22" rx="3" fill="currentColor" fillOpacity="0.7" />
      <rect x="40" y="18" width="6" height="28" rx="3" fill="currentColor" />
    </svg>
  );
}

function formatTinyValue(val: unknown): string {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num >= 10_000_000 ? 0 : 1)}Jt`;
  if (num >= 1_000) return `${Math.round(num / 1_000)}Rb`;
  return String(Math.round(num));
}

export function DashboardChartsPanel({
  chartMode,
  onChangeChartMode,
  cashFlowChartData,
  expenseByCategory,
  onOpenQuickAdd,
}: DashboardChartsPanelProps) {
  const totalIncome = cashFlowChartData.reduce((s, p) => s + p.pemasukan, 0);
  const totalExpense = cashFlowChartData.reduce((s, p) => s + p.pengeluaran, 0);
  const netFlow = totalIncome - totalExpense;
  const totalCategoryExpense = expenseByCategory.reduce((s, item) => s + item.value, 0);
  const topCategory = expenseByCategory[0];
  const showDirectBarLabels = cashFlowChartData.length <= 7;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
      {/* Income vs Expense / Cash Flow Trend */}
      <ChartCard
        title={chartMode === 'comparison' ? 'Pemasukan vs Pengeluaran' : 'Tren Arus Kas Bersih'}
        subtitle={
          chartMode === 'comparison'
            ? 'Perbandingan nominal disetujui (non-transfer)'
            : 'Akumulasi arus kas bersih pada periode terpilih'
        }
        action={
          <SegmentedControl
            ariaLabel="Mode grafik arus kas"
            value={chartMode}
            onChange={onChangeChartMode}
            options={[
              { value: 'comparison', label: 'Perbandingan' },
              { value: 'trend', label: 'Tren Arus Kas' },
            ]}
          />
        }
        className="lg:col-span-2"
      >
        {cashFlowChartData.length === 0 ? (
          <EmptyState
            illustration={<ChartEmptySvg />}
            title="Belum ada data arus kas pada periode ini"
            description="Catat pemasukan atau pengeluaran yang disetujui untuk menampilkan grafik analisis."
            action={
              <Button type="button" variant="teal" size="sm" onClick={onOpenQuickAdd}>
                Catat Transaksi Pertama
              </Button>
            }
            className="h-64"
          />
        ) : (
          <div className="space-y-3">
            {chartMode === 'comparison' && (
              <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--fh-text-secondary)]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span
                    className="h-2.5 w-2.5 rounded-[4px] bg-[#047857] dark:bg-[#34D399]"
                    aria-hidden="true"
                  />
                  <span>+ Pemasukan</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span
                    className="h-2.5 w-2.5 rounded-[4px] bg-[#BE123C] dark:bg-[#FB7185]"
                    aria-hidden="true"
                  />
                  <span>− Pengeluaran</span>
                </span>
              </div>
            )}
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'comparison' ? (
                  <BarChart
                    data={cashFlowChartData}
                    margin={{ top: showDirectBarLabels ? 20 : 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={FH_CHART_THEME.gridStroke}
                      strokeOpacity={FH_CHART_THEME.gridOpacity}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: FH_CHART_THEME.tickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => formatCompactIDR(Number(v))}
                      tick={{ fontSize: 12, fill: FH_CHART_THEME.tickColor }}
                      axisLine={false}
                      tickLine={false}
                      width={78}
                    />
                    <Tooltip
                      formatter={(value) => formatIDR(Number(value ?? 0))}
                      contentStyle={FH_CHART_THEME.tooltipStyle}
                    />
                    <Bar
                      dataKey="pemasukan"
                      name="Pemasukan"
                      fill={FH_CHART_THEME.income}
                      radius={[8, 8, 0, 0]}
                    >
                      {showDirectBarLabels && (
                        <LabelList
                          dataKey="pemasukan"
                          position="top"
                          formatter={formatTinyValue}
                          style={{ fontSize: 12, fill: '#047857', fontWeight: 600 }}
                        />
                      )}
                    </Bar>
                    <Bar
                      dataKey="pengeluaran"
                      name="Pengeluaran"
                      fill={FH_CHART_THEME.expense}
                      radius={[8, 8, 0, 0]}
                    >
                      {showDirectBarLabels && (
                        <LabelList
                          dataKey="pengeluaran"
                          position="top"
                          formatter={formatTinyValue}
                          style={{ fontSize: 12, fill: '#BE123C', fontWeight: 600 }}
                        />
                      )}
                    </Bar>
                  </BarChart>
                ) : (
                  <AreaChart
                    data={cashFlowChartData}
                    margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="fhCashFlowGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={FH_CHART_THEME.trend} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={FH_CHART_THEME.trend} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={FH_CHART_THEME.gridStroke}
                      strokeOpacity={FH_CHART_THEME.gridOpacity}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: FH_CHART_THEME.tickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => formatCompactIDR(Number(v))}
                      tick={{ fontSize: 12, fill: FH_CHART_THEME.tickColor }}
                      axisLine={false}
                      tickLine={false}
                      width={78}
                    />
                    <Tooltip
                      formatter={(value) => formatIDR(Number(value ?? 0))}
                      contentStyle={FH_CHART_THEME.tooltipStyle}
                    />
                    <Area
                      type="monotone"
                      dataKey="kumulatif"
                      name="Arus Kas Kumulatif"
                      stroke={FH_CHART_THEME.trend}
                      strokeWidth={2.5}
                      fill="url(#fhCashFlowGrad)"
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
            <p className="rounded-[12px] bg-[var(--fh-surface-3)]/55 px-3.5 py-2.5 text-xs text-[var(--fh-text-secondary)] leading-relaxed">
              {netFlow >= 0
                ? `Ringkasan: Pemasukan lebih besar dari pengeluaran sebesar +${formatIDR(netFlow)}.`
                : `Ringkasan: Pengeluaran melebihi pemasukan sebesar ${formatIDR(netFlow)}.`}
            </p>
          </div>
        )}
      </ChartCard>

      {/* Expense Distribution Chart */}
      <ChartCard title="Distribusi Pengeluaran" subtitle="Proporsi kategori teratas periode ini">
        {expenseByCategory.length === 0 ? (
          <EmptyState
            illustration={<ChartEmptySvg />}
            title="Belum ada pengeluaran"
            description="Pengeluaran yang disetujui akan dikelompokkan otomatis per kategori."
            className="h-64"
          />
        ) : (
          <div className="space-y-4">
            <div className="relative h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={expenseByCategory}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={74}
                    paddingAngle={2.5}
                    stroke="none"
                  >
                    {expenseByCategory.map((item) => (
                      <Cell key={item.name} fill={getCategoryChartColor(item.name)} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val) => formatIDR(Number(val ?? 0))}
                    contentStyle={FH_CHART_THEME.tooltipStyle}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                <span className="text-xs text-[var(--fh-text-muted)] leading-tight">Total</span>
                <span className="text-xs font-bold text-[var(--fh-text)] tabular-nums-strict leading-tight mt-0.5">
                  {formatCompactIDR(totalCategoryExpense)}
                </span>
              </div>
            </div>
            <div className="space-y-2.5">
              {expenseByCategory.map((item) => (
                <div key={item.name} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: getCategoryChartColor(item.name) }}
                    />
                    <span className="truncate text-[var(--fh-text-secondary)]">{item.name}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs tabular-nums-strict text-[var(--fh-text-muted)]">
                      {item.sharePct}%
                    </span>
                    <span className="tabular-nums-strict font-semibold text-[var(--fh-text)]">
                      {formatCompactIDR(item.value)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            {topCategory && (
              <p className="rounded-[12px] bg-[var(--fh-surface-3)]/55 px-3.5 py-2.5 text-xs text-[var(--fh-text-secondary)] leading-relaxed">
                Ringkasan: Paling besar dipakai untuk{' '}
                <strong className="text-[var(--fh-text)]">{topCategory.name}</strong> (
                {topCategory.sharePct}%).
              </p>
            )}
          </div>
        )}
      </ChartCard>
    </div>
  );
}
