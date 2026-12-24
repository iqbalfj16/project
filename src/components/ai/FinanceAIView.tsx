import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Send, Settings2, Sparkles, Wifi, WifiOff } from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { useOnlineStatus } from '../../hooks/useNetworkAndPWA';
import { ApiRequestError, authenticatedApiPost } from '../../lib/apiClient';
import {
  getApiBaseUrl,
  getSuggestedWebServerUrl,
  hasConfiguredApiBackend,
  isNativeCapacitor,
  saveCustomApiBaseUrl,
} from '../../lib/capacitor';
import type { FinancialAccount, Transaction } from '../../types/finance';
import {
  computeBudgetProgress,
  computeCategoryBreakdown,
  computePeriodSummary,
  computeTotalLiquidBalance,
} from '../../utils/financialCalculations';
import {
  formatCompactIDR,
  formatDateID,
  formatIDR,
  getTodayISO,
  getWorkspaceTypeLabel,
} from '../../utils/formatters';
import { Button, FH_INPUT_CLASS, PageHeader, StatusLabel, SurfaceCard } from '../ui/DesignSystem';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  isError?: boolean;
}

interface WorkspaceAISummary {
  workspaceName: string;
  workspaceType: string;
  month: string;
  totalBalance: number;
  monthIncome: number;
  monthExpense: number;
  netCashFlow: number;
  accounts: {
    name: string;
    type: FinancialAccount['accountType'];
    balance: number;
  }[];
  topExpenseCategories: { name: string; total: number }[];
  budgets: {
    category: string;
    allocated: number;
    used: number;
    remaining: number;
  }[];
  pendingApprovalsCount: number;
}

const SAMPLE_QUESTIONS = [
  'Berapa total pengeluaran dan pemasukan bulan ini?',
  'Kategori apa yang paling banyak menghabiskan uang?',
  'Bagaimana kondisi arus kas ruang kerja ini dan saran penghematannya?',
  'Berapa sisa anggaran aktif yang tersedia saat ini?',
];

function getAccountTypeLabel(type: FinancialAccount['accountType']): string {
  switch (type) {
    case 'BANK':
      return 'Rekening Bank';
    case 'CASH':
      return 'Tunai';
    case 'EWALLET':
      return 'E-Wallet';
    case 'INVESTMENT':
      return 'Investasi';
    default:
      return 'Lainnya';
  }
}

function answerFinanceQuestionLocally(
  rawQuestion: string,
  summary: WorkspaceAISummary,
  transactions: Transaction[]
): string {
  const q = rawQuestion.toLowerCase();
  const monthApproved = transactions.filter(
    (t) => t.approvalStatus === 'APPROVED' && t.transactionDate.startsWith(summary.month)
  );
  const monthIncomeTxs = monthApproved.filter(
    (t) => t.type === 'INCOME' || t.type === 'RECEIVABLE_PAYMENT'
  );
  const monthExpenseTxs = monthApproved.filter(
    (t) => t.type === 'EXPENSE' || t.type === 'DEBT_PAYMENT'
  );

  const asksDefinitionOrTotalMoney =
    q.includes('apa yang dimaksud') ||
    q.includes('maksud dari') ||
    q.includes('arti ') ||
    q.includes('uang total') ||
    q.includes('total uang') ||
    q.includes('saldo') ||
    q.includes('aset') ||
    q.includes('rekening') ||
    q.includes('dompet') ||
    q.includes('akun');

  const asksIncome =
    q.includes('pemasukan') ||
    q.includes('pendapatan') ||
    q.includes('omzet') ||
    q.includes('gaji') ||
    q.includes('masuk');

  const asksExpense =
    q.includes('pengeluaran') ||
    q.includes('belanja') ||
    q.includes('keluar') ||
    q.includes('kategori') ||
    q.includes('boros') ||
    q.includes('terbesar');

  const asksCashFlowOrAdvice =
    q.includes('arus kas') ||
    q.includes('cash flow') ||
    q.includes('cashflow') ||
    q.includes('saran') ||
    q.includes('hemat') ||
    q.includes('kondisi') ||
    q.includes('surplus') ||
    q.includes('defisit');

  const asksBudget =
    q.includes('anggaran') || q.includes('budget') || q.includes('batas') || q.includes('sisa');

  const asksPending =
    q.includes('pending') ||
    q.includes('persetujuan') ||
    q.includes('setujui') ||
    q.includes('approve');

  const lines: string[] = [];

  if (asksDefinitionOrTotalMoney && !asksIncome && !asksExpense) {
    lines.push(
      `Uang Total (Saldo Aktif) di ${summary.workspaceName} adalah total akumulasi saldo terkini dari seluruh akun berstatus Aktif yang ada di ruang kerja ini (tidak termasuk akun yang diarsipkan).`
    );
    lines.push('');
    lines.push(`Total Saldo Aktif saat ini: ${formatIDR(summary.totalBalance)}`);
    if (summary.accounts.length > 0) {
      lines.push('');
      lines.push('Rincian saldo per akun aktif:');
      for (const acc of summary.accounts) {
        lines.push(`- ${acc.name} (${getAccountTypeLabel(acc.type)}): ${formatIDR(acc.balance)}`);
      }
    } else {
      lines.push('Belum ada akun aktif di ruang kerja ini.');
    }
    lines.push('');
    lines.push(
      `Sebagai pembanding, Arus Kas Bersih bulan ${summary.month} adalah ${formatIDR(summary.netCashFlow)} (Pemasukan ${formatIDR(summary.monthIncome)} dikurangi Pengeluaran ${formatIDR(summary.monthExpense)}).`
    );
    return lines.join('\n');
  }

  if (asksIncome && !asksExpense && !asksCashFlowOrAdvice) {
    lines.push(`Ringkasan Pemasukan Bulan ${summary.month} (${summary.workspaceName}):`);
    lines.push(`- Total Pemasukan Disetujui: ${formatIDR(summary.monthIncome)}`);
    lines.push(`- Jumlah Transaksi Pemasukan: ${monthIncomeTxs.length} transaksi`);
    if (monthIncomeTxs.length > 0) {
      const topIncomes = [...monthIncomeTxs]
        .sort((a, b) => Number(b.amount) - Number(a.amount))
        .slice(0, 3);
      lines.push('');
      lines.push('Pemasukan terbesar bulan ini:');
      for (const tx of topIncomes) {
        lines.push(
          `- ${tx.description || tx.categoryName || 'Pemasukan'} (${formatDateID(tx.transactionDate)}): ${formatIDR(tx.amount)}`
        );
      }
    }
    lines.push('');
    lines.push(
      `Setelah dikurangi pengeluaran bulan ini (${formatIDR(summary.monthExpense)}), Arus Kas Bersih tercatat ${formatIDR(summary.netCashFlow)}.`
    );
    return lines.join('\n');
  }

  if (asksExpense || (asksIncome && asksExpense)) {
    if (asksIncome) {
      lines.push(`Ringkasan Pemasukan & Pengeluaran Bulan ${summary.month}:`);
      lines.push(
        `- Pemasukan: ${formatIDR(summary.monthIncome)} (${monthIncomeTxs.length} transaksi)`
      );
      lines.push(
        `- Pengeluaran: ${formatIDR(summary.monthExpense)} (${monthExpenseTxs.length} transaksi)`
      );
      lines.push(`- Arus Kas Bersih: ${formatIDR(summary.netCashFlow)}`);
    } else {
      lines.push(
        `Total Pengeluaran Disetujui bulan ${summary.month}: ${formatIDR(summary.monthExpense)} (${monthExpenseTxs.length} transaksi).`
      );
    }

    if (summary.topExpenseCategories.length > 0) {
      lines.push('');
      lines.push('Kategori pengeluaran terbesar bulan ini:');
      for (const cat of summary.topExpenseCategories) {
        const pct =
          summary.monthExpense > 0 ? Math.round((cat.total / summary.monthExpense) * 100) : 0;
        lines.push(`- ${cat.name}: ${formatIDR(cat.total)} (${pct}%)`);
      }
    } else {
      lines.push('');
      lines.push('Belum ada pengeluaran berstatus disetujui pada bulan ini.');
    }
    return lines.join('\n');
  }

  if (asksBudget) {
    if (summary.budgets.length === 0) {
      return `Belum ada anggaran aktif yang diatur pada ruang kerja ${summary.workspaceName}. Anda dapat membuat batas anggaran per kategori di menu Anggaran.`;
    }
    lines.push(`Status Anggaran Aktif (${summary.month}):`);
    for (const b of summary.budgets) {
      const pct = b.allocated > 0 ? Math.round((b.used / b.allocated) * 100) : 0;
      const statusNote =
        b.remaining < 0
          ? `Melebihi batas ${formatIDR(Math.abs(b.remaining))}`
          : `Sisa ${formatIDR(b.remaining)}`;
      lines.push(
        `- ${b.category}: Terpakai ${formatIDR(b.used)} dari ${formatIDR(b.allocated)} (${pct}%) · ${statusNote}`
      );
    }
    return lines.join('\n');
  }

  if (asksCashFlowOrAdvice) {
    const statusText =
      summary.netCashFlow > 0
        ? 'Surplus (Pemasukan lebih besar daripada Pengeluaran)'
        : summary.netCashFlow < 0
          ? 'Defisit (Pengeluaran melebihi Pemasukan)'
          : 'Seimbang';
    const savingsRate =
      summary.monthIncome > 0 ? Math.round((summary.netCashFlow / summary.monthIncome) * 100) : 0;

    lines.push(`Analisis Arus Kas ${summary.workspaceName} (${summary.month}):`);
    lines.push(`- Status: ${statusText}`);
    lines.push(`- Pemasukan: ${formatIDR(summary.monthIncome)}`);
    lines.push(`- Pengeluaran: ${formatIDR(summary.monthExpense)}`);
    lines.push(
      `- Arus Kas Bersih: ${formatIDR(summary.netCashFlow)}${summary.monthIncome > 0 ? ` (Rasio simpanan ${savingsRate}%)` : ''}`
    );

    lines.push('');
    lines.push('Saran praktis:');
    if (summary.topExpenseCategories.length > 0) {
      const top = summary.topExpenseCategories[0];
      const topPct =
        summary.monthExpense > 0 ? Math.round((top.total / summary.monthExpense) * 100) : 0;
      lines.push(
        `1. Fokus pantau kategori "${top.name}" yang menyerap ${topPct}% (${formatIDR(top.total)}) dari total pengeluaran bulan ini.`
      );
    } else {
      lines.push('1. Catat setiap pengeluaran secara rutin agar pola pos terbesar cepat terlihat.');
    }

    const overBudgets = summary.budgets.filter(
      (b) => b.allocated > 0 && b.used >= b.allocated * 0.8
    );
    if (overBudgets.length > 0) {
      lines.push(
        `2. Anggaran kategori ${overBudgets.map((b) => b.category).join(', ')} sudah mencapai >=80% alokasi — batasi belanja non-prioritas hingga akhir bulan.`
      );
    } else if (summary.budgets.length === 0) {
      lines.push(
        '2. Tetapkan anggaran bulanan pada kategori utama agar pengeluaran lebih terkendali.'
      );
    } else {
      lines.push(
        '2. Pertahankan disiplin pengeluaran karena seluruh anggaran masih berada di batas aman.'
      );
    }

    if (summary.pendingApprovalsCount > 0) {
      lines.push(
        `3. Terdapat ${summary.pendingApprovalsCount} transaksi menunggu konfirmasi yang akan memengaruhi saldo setelah terverifikasi.`
      );
    }
    return lines.join('\n');
  }

  if (asksPending) {
    return `Saat ini terdapat ${summary.pendingApprovalsCount} transaksi berstatus menunggu konfirmasi di ruang kerja ${summary.workspaceName}. Saldo Aktif tercatat ${formatIDR(summary.totalBalance)}.`;
  }

  lines.push(`Ringkasan Analisis Lokal — ${summary.workspaceName} (${summary.month}):`);
  lines.push(
    `- Saldo Aktif (Uang Total): ${formatIDR(summary.totalBalance)} di ${summary.accounts.length} akun aktif`
  );
  lines.push(`- Pemasukan Bulan Ini: ${formatIDR(summary.monthIncome)}`);
  lines.push(`- Pengeluaran Bulan Ini: ${formatIDR(summary.monthExpense)}`);
  lines.push(`- Arus Kas Bersih: ${formatIDR(summary.netCashFlow)}`);
  if (summary.topExpenseCategories[0]) {
    lines.push(
      `- Pos Pengeluaran Terbesar: ${summary.topExpenseCategories[0].name} (${formatIDR(summary.topExpenseCategories[0].total)})`
    );
  }
  if (summary.pendingApprovalsCount > 0) {
    lines.push(`- Transaksi Menunggu Konfirmasi: ${summary.pendingApprovalsCount}`);
  }
  lines.push('');
  lines.push(
    'Anda dapat menanyakan rincian pemasukan, pengeluaran per kategori, arti saldo/uang total, status anggaran, atau saran arus kas.'
  );
  return lines.join('\n');
}

export function FinanceAIView() {
  const {
    activeWorkspaceId,
    activeWorkspace,
    accounts,
    transactions,
    pendingTransactions,
    budgets,
    txMutationVersion,
    fetchPeriodTransactions,
  } = useWorkspace();
  const isOnline = useOnlineStatus();

  const [monthPeriodTxs, setMonthPeriodTxs] = useState<Transaction[] | null>(null);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());
  const [serverUrlError, setServerUrlError] = useState<string | null>(null);
  const [backendVersion, setBackendVersion] = useState(0);

  useEffect(() => {
    if (!activeWorkspaceId) {
      setMonthPeriodTxs(null);
      return;
    }
    let cancelled = false;
    const today = getTodayISO();
    const monthStart = `${today.slice(0, 7)}-01`;
    const monthEnd = `${today.slice(0, 7)}-31`;

    void fetchPeriodTransactions(monthStart, monthEnd)
      .then((list) => {
        if (!cancelled) setMonthPeriodTxs(list);
      })
      .catch(() => {
        if (!cancelled) setMonthPeriodTxs(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeWorkspaceId, txMutationVersion, fetchPeriodTransactions]);

  const backendReady = useMemo(() => {
    void backendVersion;
    return hasConfiguredApiBackend();
  }, [backendVersion]);

  const activeSourceTxs = monthPeriodTxs ?? transactions;

  const workspaceSummary = useMemo<WorkspaceAISummary>(() => {
    const today = getTodayISO();
    const currentMonth = today.slice(0, 7);
    const activeAccounts = accounts.filter((a) => a.status === 'ACTIVE');
    const totalBalance = computeTotalLiquidBalance(accounts);

    const monthApproved = activeSourceTxs.filter(
      (t) => t.approvalStatus === 'APPROVED' && t.transactionDate.startsWith(currentMonth)
    );
    const periodSummary = computePeriodSummary(monthApproved);
    const topCategories = computeCategoryBreakdown(monthApproved, 6).map((c) => ({
      name: c.name,
      total: c.value,
    }));

    const activeBudgets = computeBudgetProgress(
      budgets.filter((b) => b.period === 'MONTHLY'),
      monthApproved,
      today
    ).map((b) => ({
      category: b.categoryName,
      allocated: b.allocatedAmount,
      used: b.used,
      remaining: b.remaining,
    }));

    return {
      workspaceName: activeWorkspace?.name ?? 'Ruang Kerja',
      workspaceType: activeWorkspace ? getWorkspaceTypeLabel(activeWorkspace.type) : 'Pribadi',
      month: currentMonth,
      totalBalance,
      monthIncome: periodSummary.income,
      monthExpense: periodSummary.netExpense,
      netCashFlow: periodSummary.netCashFlow,
      accounts: activeAccounts.map((a) => ({
        name: a.name,
        type: a.accountType,
        balance: a.currentBalance,
      })),
      topExpenseCategories: topCategories,
      budgets: activeBudgets,
      pendingApprovalsCount: pendingTransactions.length,
    };
  }, [activeWorkspace, accounts, activeSourceTxs, pendingTransactions, budgets]);

  const askAI = async (textToAsk: string) => {
    const clean = textToAsk.trim();
    if (!clean || loading) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: clean,
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');

    if (!isOnline || !backendReady || !activeWorkspaceId) {
      const localAnswer = answerFinanceQuestionLocally(clean, workspaceSummary, activeSourceTxs);
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now() + 1}`,
          role: 'assistant',
          text: localAnswer,
        },
      ]);
      return;
    }

    setLoading(true);
    try {
      const data = await authenticatedApiPost<{ answer?: string }>('/api/ai/insight', {
        workspaceId: activeWorkspaceId,
        question: clean,
        summary: workspaceSummary,
      });
      if (!data.answer) {
        const fallback = answerFinanceQuestionLocally(clean, workspaceSummary, activeSourceTxs);
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now() + 1}`,
            role: 'assistant',
            text: fallback,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now() + 1}`,
            role: 'assistant',
            text: data.answer || 'Tidak ada jawaban.',
          },
        ]);
      }
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        (err.status === 429 || err.status === 401 || err.status === 403)
      ) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now() + 1}`,
            role: 'assistant',
            text: err.message,
            isError: true,
          },
        ]);
      } else {
        const fallback = answerFinanceQuestionLocally(clean, workspaceSummary, activeSourceTxs);
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now() + 1}`,
            role: 'assistant',
            text: fallback,
          },
        ]);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askAI(question);
  };

  const handleSaveServerUrl = (e: FormEvent) => {
    e.preventDefault();
    const res = saveCustomApiBaseUrl(serverUrlInput);
    if (!res.ok) {
      setServerUrlError(res.error || 'URL server tidak valid.');
      return;
    }
    setServerUrlError(null);
    setServerUrlInput(res.normalized);
    setBackendVersion((v) => v + 1);
    setShowServerConfig(false);
  };

  return (
    <div className="space-y-5 sm:space-y-6 max-w-4xl">
      <PageHeader
        title="FINANCE AI"
        subtitle={`Asisten analisis keuangan cerdas untuk ruang kerja ${workspaceSummary.workspaceName}`}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {isOnline && backendReady ? (
              <StatusLabel tone="mint" label="Online · Gemini AI Siap" />
            ) : isOnline ? (
              <StatusLabel tone="teal" label="Online · Analisis Lokal Cerdas" />
            ) : (
              <StatusLabel tone="amber" label="Offline · Analisis Lokal Cerdas" />
            )}

            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setShowServerConfig((v) => !v)}
              title="Atur URL Server AI"
              aria-expanded={showServerConfig}
            >
              <Settings2 className="h-4 w-4" aria-hidden="true" />
              Server AI
            </Button>
          </div>
        }
      />

      {showServerConfig && (
        <SurfaceCard padding="md">
          <form onSubmit={handleSaveServerUrl} className="space-y-3">
            <div>
              <label
                htmlFor="ai-server-url"
                className="text-xs font-semibold text-[var(--fh-text)] flex items-center gap-2"
              >
                {isOnline ? (
                  <Wifi className="h-4 w-4 text-[var(--fh-mint)]" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-4 w-4 text-[var(--fh-amber)]" aria-hidden="true" />
                )}
                <span>
                  URL Server Gemini AI (
                  {isNativeCapacitor() ? 'Wajib HTTPS di Android' : 'Opsional'})
                </span>
              </label>
              <p className="text-xs text-[var(--fh-text-secondary)] mt-1 leading-relaxed">
                Format: <span className="font-mono font-semibold">https://domain-anda.run.app</span>{' '}
                (boleh ketik nama domain tanpa <span className="font-mono">https://</span>, otomatis
                dilengkapi). Kosongkan di mode web untuk memakai server bawaan.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="ai-server-url"
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={serverUrlInput}
                onChange={(e) => {
                  setServerUrlInput(e.target.value);
                  setServerUrlError(null);
                }}
                placeholder="https://financehub-api.run.app"
                className={`${FH_INPUT_CLASS} flex-1 min-w-0 font-mono text-xs`}
              />
              <Button type="submit" size="md">
                Simpan
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!isNativeCapacitor() && getSuggestedWebServerUrl() && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const suggested = getSuggestedWebServerUrl();
                    setServerUrlInput(suggested);
                    setServerUrlError(null);
                  }}
                >
                  Isi URL Aplikasi Ini
                </Button>
              )}
              {serverUrlInput.trim() && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    saveCustomApiBaseUrl('');
                    setServerUrlInput('');
                    setServerUrlError(null);
                    setBackendVersion((v) => v + 1);
                  }}
                >
                  Gunakan Server Bawaan
                </Button>
              )}
            </div>
            {serverUrlError && <p className="text-xs text-[var(--fh-coral)]">{serverUrlError}</p>}
          </form>
        </SurfaceCard>
      )}

      {/* Live Local Summary Card (Always available offline & online) */}
      <SurfaceCard className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="min-w-0">
          <p className="text-xs text-[var(--fh-text-secondary)]">Saldo Aktif</p>
          <p className="mt-1 font-display text-sm font-bold font-mono tabular-nums-strict text-[var(--fh-text)]">
            <span className="sm:hidden">{formatCompactIDR(workspaceSummary.totalBalance)}</span>
            <span className="hidden sm:inline">{formatIDR(workspaceSummary.totalBalance)}</span>
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-xs text-[var(--fh-text-secondary)]">Pemasukan Bulan Ini</p>
          <p className="mt-1 font-display text-sm font-bold font-mono tabular-nums-strict text-[var(--fh-mint)]">
            <span className="sm:hidden">+{formatCompactIDR(workspaceSummary.monthIncome)}</span>
            <span className="hidden sm:inline">+{formatIDR(workspaceSummary.monthIncome)}</span>
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-xs text-[var(--fh-text-secondary)]">Pengeluaran Bulan Ini</p>
          <p className="mt-1 font-display text-sm font-bold font-mono tabular-nums-strict text-[var(--fh-coral)]">
            <span className="sm:hidden">-{formatCompactIDR(workspaceSummary.monthExpense)}</span>
            <span className="hidden sm:inline">-{formatIDR(workspaceSummary.monthExpense)}</span>
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-xs text-[var(--fh-text-secondary)]">Arus Kas Bersih</p>
          <p className="mt-1 font-display text-sm font-bold font-mono tabular-nums-strict text-[var(--fh-text)]">
            <span className="sm:hidden">
              {workspaceSummary.netCashFlow >= 0 ? '+' : ''}
              {formatCompactIDR(workspaceSummary.netCashFlow)}
            </span>
            <span className="hidden sm:inline">
              {workspaceSummary.netCashFlow >= 0 ? '+' : ''}
              {formatIDR(workspaceSummary.netCashFlow)}
            </span>
          </p>
        </div>
      </SurfaceCard>

      <SurfaceCard className="space-y-4">
        {messages.length === 0 ? (
          <div className="space-y-4 py-2">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-[var(--fh-text)]">
              <Sparkles className="h-4 w-4 text-[var(--fh-teal)] shrink-0" aria-hidden="true" />
              <span>Ajukan Pertanyaan Analisis Keuangan</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {SAMPLE_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void askAI(q)}
                  className="fh-press min-h-[48px] text-left rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/70 p-3.5 text-xs font-medium text-[var(--fh-text-secondary)] hover:bg-[var(--fh-teal-soft)]/45 hover:text-[var(--fh-text)] hover:border-[var(--fh-teal)]/40 transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[85%] rounded-[16px] px-4 py-3 text-sm whitespace-pre-wrap break-words leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[var(--fh-teal)] text-white dark:text-[#0A1020] font-medium'
                      : m.isError
                        ? 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)] border border-rose-500/25'
                        : 'bg-[var(--fh-surface-3)] text-[var(--fh-text)] border border-[var(--fh-border)]'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))}
            {loading && (
              <div className="space-y-2 py-1" aria-label="FINANCE AI sedang menganalisis">
                <div className="fh-skeleton h-4 w-3/5 rounded-[8px]" />
                <div className="fh-skeleton h-4 w-2/5 rounded-[8px]" />
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 pt-3 border-t border-[var(--fh-border)]"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            aria-label="Pertanyaan untuk Finance AI"
            placeholder="Tanyakan arus kas atau anggaran..."
            className={`${FH_INPUT_CLASS} flex-1 min-w-0`}
          />
          <Button
            type="submit"
            variant="teal"
            size="md"
            disabled={loading || !question.trim()}
            aria-label="Kirim pertanyaan"
            className="px-3.5 sm:px-4"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Kirim</span>
          </Button>
        </form>
      </SurfaceCard>
    </div>
  );
}
