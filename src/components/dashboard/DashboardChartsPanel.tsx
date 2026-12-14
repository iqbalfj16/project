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
import { formatCompactIDR, formatIDR } from '../../utils/formatters';
import { Button, Card, EmptyState, SectionHeader, SegmentedControl } from '../ui/DesignSystem';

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
  chartColors: readonly string[];
  onOpenQuickAdd: () => void;
}

export function DashboardChartsPanel({
  chartMode,
  onChangeChartMode,
  cashFlowChartData,
  expenseByCategory,
  chartColors,
  onOpenQuickAdd,
}: DashboardChartsPanelProps) {
  return (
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
              onChange={onChangeChartMode}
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
                      <Cell key={idx} fill={chartColors[idx % chartColors.length]} />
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
                      style={{ backgroundColor: chartColors[idx % chartColors.length] }}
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
  );
}
