import { useMemo, useState, type FormEvent } from 'react';
import { Send, Sparkles, Wifi, WifiOff } from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { useOnlineStatus } from '../../hooks/useNetworkAndPWA';
import { getApiUrl, hasConfiguredApiBackend } from '../../lib/capacitor';
import { formatIDR, getTodayISO, getWorkspaceTypeLabel } from '../../utils/formatters';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  isError?: boolean;
}

const SAMPLE_QUESTIONS = [
  'Berapa total pengeluaran dan pemasukan bulan ini?',
  'Kategori apa yang paling banyak menghabiskan uang?',
  'Bagaimana kondisi arus kas ruang kerja ini dan saran penghematannya?',
  'Berapa sisa anggaran aktif yang tersedia saat ini?',
];

export function FinanceAIView() {
  const { activeWorkspace, accounts, transactions, budgets } = useWorkspace();
  const isOnline = useOnlineStatus();

  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);

  const workspaceSummary = useMemo(() => {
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
    if (!clean || !isOnline || loading) return;

    if (!hasConfiguredApiBackend()) {
      setMessages((prev) => [
        ...prev,
        { id: `u_${Date.now()}`, role: 'user', text: clean },
        {
          id: `a_${Date.now() + 1}`,
          role: 'assistant',
          text: 'Server backend AI (VITE_API_BASE_URL) belum dikonfigurasi pada build APK ini. Ringkasan keuangan lokal di atas tetap tersedia dan akurat.',
          isError: true,
        },
      ]);
      setQuestion('');
      return;
    }

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: clean,
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');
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
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: data.error || 'Gagal mendapatkan respons dari FINANCE AI.',
            isError: true,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: data.answer || 'Tidak ada jawaban.',
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: 'Koneksi ke server AI terputus. Periksa jaringan internet Anda.',
          isError: true,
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

        <div className="inline-flex items-center gap-2 text-xs font-semibold">
          {isOnline ? (
            <span className="inline-flex items-center gap-1.5 text-[#16A36A]">
              <Wifi className="h-4 w-4" />
              Online · Gemini AI Siap
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
              <WifiOff className="h-4 w-4" />
              Offline · Ringkasan Lokal
            </span>
          )}
        </div>
      </div>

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

      {!isOnline ? (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-6">
          <div className="flex items-start gap-3">
            <WifiOff className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                Asisten AI Membutuhkan Koneksi Internet
              </h2>
              <p className="mt-1 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                Saat ini perangkat Anda sedang offline. Ringkasan angka di atas tetap dihitung secara lokal dari cache Firestore, dan Anda tetap bisa mencatat transaksi, mengelola akun, dan menyusun anggaran. Fitur tanya-jawab FINANCE AI akan aktif kembali otomatis begitu perangkat online.
              </p>
            </div>
          </div>
        </div>
      ) : (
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
      )}
    </div>
  );
}
