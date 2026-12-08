import { useMemo, useState, type FormEvent } from 'react';
import { Send, Settings2, Sparkles, Wifi, WifiOff } from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { useOnlineStatus } from '../../hooks/useNetworkAndPWA';
import {
  getApiBaseUrl,
  getApiUrl,
  hasConfiguredApiBackend,
  setCustomApiBaseUrl,
} from '../../lib/capacitor';
import type { FinancialAccount, Transaction } from '../../types/finance';
import { formatIDR, getTodayISO, getWorkspaceTypeLabel } from '../../utils/formatters';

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
    q.includes('pending') || q.includes('persetujuan') || q.includes('setujui') || q.includes('approve');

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
          `- ${tx.description || tx.categoryName || 'Pemasukan'} (${tx.transactionDate}): ${formatIDR(tx.amount)}`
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
      lines.push(`- Pemasukan: ${formatIDR(summary.monthIncome)} (${monthIncomeTxs.length} transaksi)`);
      lines.push(`- Pengeluaran: ${formatIDR(summary.monthExpense)} (${monthExpenseTxs.length} transaksi)`);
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
      summary.monthIncome > 0
        ? Math.round((summary.netCashFlow / summary.monthIncome) * 100)
        : 0;

    lines.push(`Analisis Arus Kas ${summary.workspaceName} (${summary.month}):`);
    lines.push(`- Status: ${statusText}`);
    lines.push(`- Pemasukan: ${formatIDR(summary.monthIncome)}`);
    lines.push(`- Pengeluaran: ${formatIDR(summary.monthExpense)}`);
    lines.push(`- Arus Kas Bersih: ${formatIDR(summary.netCashFlow)}${summary.monthIncome > 0 ? ` (Rasio simpanan ${savingsRate}%)` : ''}`);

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

    const overBudgets = summary.budgets.filter((b) => b.allocated > 0 && b.used >= b.allocated * 0.8);
    if (overBudgets.length > 0) {
      lines.push(
        `2. Anggaran kategori ${overBudgets.map((b) => b.category).join(', ')} sudah mencapai >=80% alokasi — batasi belanja non-prioritas hingga akhir bulan.`
      );
    } else if (summary.budgets.length === 0) {
      lines.push('2. Tetapkan anggaran bulanan pada kategori utama agar pengeluaran lebih terkendali.');
    } else {
      lines.push('2. Pertahankan disiplin pengeluaran karena seluruh anggaran masih berada di batas aman.');
    }

    if (summary.pendingApprovalsCount > 0) {
      lines.push(
        `3. Terdapat ${summary.pendingApprovalsCount} transaksi menunggu persetujuan yang akan memengaruhi saldo setelah disetujui.`
      );
    }
    return lines.join('\n');
  }

  if (asksPending) {
    return `Saat ini terdapat ${summary.pendingApprovalsCount} transaksi berstatus menunggu persetujuan di ruang kerja ${summary.workspaceName}. Saldo Aktif tercatat ${formatIDR(summary.totalBalance)}.`;
  }

  lines.push(`Ringkasan Analisis Lokal — ${summary.workspaceName} (${summary.month}):`);
  lines.push(`- Saldo Aktif (Uang Total): ${formatIDR(summary.totalBalance)} di ${summary.accounts.length} akun aktif`);
  lines.push(`- Pemasukan Bulan Ini: ${formatIDR(summary.monthIncome)}`);
  lines.push(`- Pengeluaran Bulan Ini: ${formatIDR(summary.monthExpense)}`);
  lines.push(`- Arus Kas Bersih: ${formatIDR(summary.netCashFlow)}`);
  if (summary.topExpenseCategories[0]) {
    lines.push(
      `- Pos Pengeluaran Terbesar: ${summary.topExpenseCategories[0].name} (${formatIDR(summary.topExpenseCategories[0].total)})`
    );
  }
  if (summary.pendingApprovalsCount > 0) {
    lines.push(`- Transaksi Pending Persetujuan: ${summary.pendingApprovalsCount}`);
  }
  lines.push('');
  lines.push(
    'Anda dapat menanyakan rincian pemasukan, pengeluaran per kategori, arti saldo/uang total, status anggaran, atau saran arus kas.'
  );
  return lines.join('\n');
}

export function FinanceAIView() {
  const { activeWorkspace, accounts, transactions, budgets } = useWorkspace();
  const isOnline = useOnlineStatus();

  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());
  const [backendVersion, setBackendVersion] = useState(0);

  const backendReady = useMemo(() => {
    void backendVersion;
    return hasConfiguredApiBackend();
  }, [backendVersion]);

  const workspaceSummary = useMemo<WorkspaceAISummary>(() => {
    const currentMonth = getTodayISO().slice(0, 7);
    const activeAccounts = accounts.filter((a) => a.status === 'ACTIVE');
    const totalBalance = activeAccounts.reduce((s, a) => s + Number(a.currentBalance || 0), 0);

    const monthApproved = transactions.filter(
      (t) => t.approvalStatus === 'APPROVED' && t.transactionDate.startsWith(currentMonth)
    );

    let monthIncome = 0;
    let monthExpense = 0;
    const catTotals = new Map<string, number>();

    for (const tx of monthApproved) {
      if (tx.type === 'INCOME' || tx.type === 'RECEIVABLE_PAYMENT') {
        monthIncome += Number(tx.amount || 0);
      } else if (tx.type === 'EXPENSE' || tx.type === 'DEBT_PAYMENT') {
        monthExpense += Number(tx.amount || 0);
        const cat = tx.categoryName || 'Tanpa Kategori';
        catTotals.set(cat, (catTotals.get(cat) ?? 0) + Number(tx.amount || 0));
      }
    }

    const topCategories = Array.from(catTotals.entries())
      .map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);

    const activeBudgets = budgets
      .filter((b) => b.status === 'ACTIVE')
      .map((b) => {
        const used = monthApproved
          .filter((t) => t.type === 'EXPENSE' && t.categoryId === b.categoryId)
          .reduce((s, t) => s + Number(t.amount || 0), 0);
        return {
          category: b.categoryName,
          allocated: b.allocatedAmount,
          used,
          remaining: b.allocatedAmount - used,
        };
      });

    return {
      workspaceName: activeWorkspace?.name ?? 'Ruang Kerja',
      workspaceType: activeWorkspace ? getWorkspaceTypeLabel(activeWorkspace.type) : 'Pribadi',
      month: currentMonth,
      totalBalance,
      monthIncome,
      monthExpense,
      netCashFlow: monthIncome - monthExpense,
      accounts: activeAccounts.map((a) => ({
        name: a.name,
        type: a.accountType,
        balance: a.currentBalance,
      })),
      topExpenseCategories: topCategories,
      budgets: activeBudgets,
      pendingApprovalsCount: transactions.filter((t) => t.approvalStatus === 'PENDING').length,
    };
  }, [activeWorkspace, accounts, transactions, budgets]);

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

    if (!isOnline || !backendReady) {
      const localAnswer = answerFinanceQuestionLocally(clean, workspaceSummary, transactions);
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
      const res = await fetch(getApiUrl('/api/ai/insight'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: clean,
          summary: workspaceSummary,
        }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        const fallback = answerFinanceQuestionLocally(clean, workspaceSummary, transactions);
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
    } catch {
      const fallback = answerFinanceQuestionLocally(clean, workspaceSummary, transactions);
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now() + 1}`,
          role: 'assistant',
          text: fallback,
        },
      ]);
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
    setCustomApiBaseUrl(serverUrlInput);
    setBackendVersion((v) => v + 1);
    setShowServerConfig(false);
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            FINANCE AI
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Asisten analisis keuangan cerdas untuk ruang kerja {workspaceSummary.workspaceName}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold">
            {isOnline && backendReady ? (
              <span className="inline-flex items-center gap-1.5 text-[#16A36A]">
                <Wifi className="h-4 w-4" />
                Online · Gemini AI Siap
              </span>
            ) : isOnline ? (
              <span className="inline-flex items-center gap-1.5 text-[#16A36A]">
                <Sparkles className="h-4 w-4" />
                Online · Analisis Lokal Cerdas
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                <WifiOff className="h-4 w-4" />
                Offline · Analisis Lokal Cerdas
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowServerConfig((v) => !v)}
            title="Atur URL Server AI"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Server AI
          </button>
        </div>
      </div>

      {showServerConfig && (
        <form
          onSubmit={handleSaveServerUrl}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
        >
          <div>
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              URL Server Gemini AI (Opsional)
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Kosongkan untuk memakai analisis lokal cerdas offline/online, atau isi URL backend Express Anda agar terhubung ke Gemini AI.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={serverUrlInput}
              onChange={(e) => setServerUrlInput(e.target.value)}
              placeholder="https://server-anda.run.app"
              className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#14213D] dark:focus:ring-[#16A36A]"
            />
            <button
              type="submit"
              className="min-h-[40px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 text-xs font-semibold text-white cursor-pointer"
            >
              Simpan
            </button>
          </div>
        </form>
      )}

      {/* Live Local Summary Card (Always available offline & online) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Saldo Aktif</p>
          <p className="mt-1 text-sm font-bold font-mono tabular-nums-strict text-slate-900 dark:text-white">
            {formatIDR(workspaceSummary.totalBalance)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Pemasukan Bulan Ini</p>
          <p className="mt-1 text-sm font-bold font-mono tabular-nums-strict text-[#16A36A]">
            {formatIDR(workspaceSummary.monthIncome)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Pengeluaran Bulan Ini</p>
          <p className="mt-1 text-sm font-bold font-mono tabular-nums-strict text-red-600 dark:text-red-400">
            {formatIDR(workspaceSummary.monthExpense)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Arus Kas Bersih</p>
          <p className="mt-1 text-sm font-bold font-mono tabular-nums-strict text-slate-900 dark:text-white">
            {formatIDR(workspaceSummary.netCashFlow)}
          </p>
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        {messages.length === 0 ? (
          <div className="space-y-4 py-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Sparkles className="h-4 w-4 text-[#16A36A]" />
              <span>Ajukan Pertanyaan Analisis Keuangan</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {SAMPLE_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void askAI(q)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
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
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#14213D] text-white dark:bg-[#16A36A]'
                      : m.isError
                      ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))}
            {loading && (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                FINANCE AI sedang menganalisis data ruang kerja Anda...
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Tanyakan arus kas, pengeluaran terbesar, atau sisa anggaran..."
            className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#14213D] dark:focus:ring-[#16A36A]"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            <Send className="h-4 w-4" />
            Kirim
          </button>
        </form>
      </div>
    </div>
  );
}
