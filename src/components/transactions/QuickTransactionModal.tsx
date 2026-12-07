import { useEffect, useState, type FormEvent } from 'react';
import { Sparkles, WifiOff, X } from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { useOnlineStatus } from '../../hooks/useNetworkAndPWA';
import { getApiUrl, hasConfiguredApiBackend } from '../../lib/capacitor';
import type { Transaction, TransactionType } from '../../types/finance';
import { formatIDR, getTodayISO } from '../../utils/formatters';
import { useToast } from '../ToastProvider';

interface QuickTransactionModalProps {
  open: boolean;
  onClose: () => void;
  onNeedAccount: () => void;
  editingTransaction?: Transaction | null;
  initialType?: TransactionType;
  initialAccountId?: string;
}

export function QuickTransactionModal({
  open,
  onClose,
  onNeedAccount,
  editingTransaction = null,
  initialType,
  initialAccountId,
}: QuickTransactionModalProps) {
  const { accounts, categories, addTransaction, editTransaction } = useWorkspace();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const activeAccounts = accounts.filter((a) => a.status === 'ACTIVE');
  const [nlInput, setNlInput] = useState('');
  const [parsingAI, setParsingAI] = useState(false);
  const [type, setType] = useState<TransactionType>('EXPENSE');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [transactionDate, setTransactionDate] = useState(getTodayISO());
  const [description, setDescription] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Transfer Bank');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingTransaction) {
      setType(editingTransaction.type);
      setAccountId(editingTransaction.accountId);
      setToAccountId(editingTransaction.toAccountId ?? '');
      setCategoryId(editingTransaction.categoryId ?? '');
      setAmount(String(editingTransaction.amount));
      setTransactionDate(editingTransaction.transactionDate);
      setDescription(editingTransaction.description);
      setPaymentMethod(editingTransaction.paymentMethod || 'Transfer Bank');
      setReferenceNumber(editingTransaction.referenceNumber || '');
      setNlInput('');
    } else {
      setType(initialType ?? 'EXPENSE');
      setAccountId(initialAccountId ?? activeAccounts[0]?.id ?? '');
      setToAccountId('');
      setCategoryId('');
      setAmount('');
      setTransactionDate(getTodayISO());
      setDescription('');
      setPaymentMethod('Transfer Bank');
      setReferenceNumber('');
      setNlInput('');
    }
  }, [open, editingTransaction, initialType, initialAccountId]);

  if (!open) return null;

  const selectedAccountId = accountId || activeAccounts[0]?.id || '';
  const filteredCategories = categories.filter((c) => {
    if (!c.isActive && c.id !== categoryId) return false;
    if (type === 'INCOME' || type === 'RECEIVABLE_PAYMENT') return c.type === 'INCOME';
    if (type === 'EXPENSE' || type === 'DEBT_PAYMENT') return c.type === 'EXPENSE';
    return true;
  });

  const runLocalParser = (raw: string) => {
    const lower = raw.toLowerCase();

    if (lower.includes('transfer') || lower.includes('pindah saldo')) {
      setType('TRANSFER');
    } else if (
      lower.includes('pemasukan') ||
      lower.includes('gaji') ||
      lower.includes('terima') ||
      lower.includes('penjualan') ||
      lower.includes('pendapatan')
    ) {
      setType('INCOME');
    } else {
      setType('EXPENSE');
    }

    const jtMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:jt|juta)/);
    const rbMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|k)/);
    const numMatch = raw.match(/(?:rp\.?\s*)?(\d{1,3}(?:\.\d{3})+|\d{4,})/i);

    if (jtMatch) {
      const val = parseFloat(jtMatch[1].replace(',', '.')) * 1_000_000;
      setAmount(String(Math.round(val)));
    } else if (rbMatch) {
      const val = parseFloat(rbMatch[1].replace(',', '.')) * 1_000;
      setAmount(String(Math.round(val)));
    } else if (numMatch) {
      setAmount(numMatch[1].replace(/\./g, ''));
    }

    const today = new Date();
    if (lower.includes('kemarin')) {
      today.setDate(today.getDate() - 1);
      const y = today.getFullYear();
      const m = String(today.getMonth() + 1).padStart(2, '0');
      const d = String(today.getDate()).padStart(2, '0');
      setTransactionDate(`${y}-${m}-${d}`);
    } else {
      setTransactionDate(getTodayISO());
    }

    const matchedAcc = activeAccounts.find(
      (acc) =>
        lower.includes(acc.name.toLowerCase()) ||
        (acc.institution && lower.includes(acc.institution.toLowerCase()))
    );
    if (matchedAcc) setAccountId(matchedAcc.id);

    const matchedCat = categories.find((cat) =>
      cat.name
        .toLowerCase()
        .split(/[\s&]+/)
        .some((kw) => kw.length > 2 && lower.includes(kw))
    );
    if (matchedCat) setCategoryId(matchedCat.id);

    setDescription(raw.slice(0, 240));
  };

  const handleParseNaturalLanguage = async () => {
    const raw = nlInput.trim();
    if (!raw) return;

    if (isOnline && hasConfiguredApiBackend()) {
      setParsingAI(true);
      try {
        const res = await fetch(getApiUrl('/api/ai/parse-transaction'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: raw,
            accountNames: activeAccounts.map((a) => a.name),
            categoryNames: categories.filter((c) => c.isActive).map((c) => c.name),
            todayISO: getTodayISO(),
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            parsed?: {
              type?: TransactionType;
              amount?: number;
              description?: string;
              accountName?: string;
              categoryName?: string;
              transactionDate?: string;
            };
          };
          if (data.parsed) {
            if (data.parsed.type && ['EXPENSE', 'INCOME', 'TRANSFER'].includes(data.parsed.type)) {
              setType(data.parsed.type);
            }
            if (data.parsed.amount && data.parsed.amount > 0) {
              setAmount(String(Math.round(data.parsed.amount)));
            }
            if (data.parsed.description) {
              setDescription(data.parsed.description.slice(0, 240));
            }
            if (data.parsed.transactionDate && /^\d{4}-\d{2}-\d{2}$/.test(data.parsed.transactionDate)) {
              setTransactionDate(data.parsed.transactionDate);
            }
            if (data.parsed.accountName) {
              const accMatch = activeAccounts.find((a) =>
                a.name.toLowerCase().includes(data.parsed!.accountName!.toLowerCase())
              );
              if (accMatch) setAccountId(accMatch.id);
            }
            if (data.parsed.categoryName) {
              const catMatch = categories.find((c) =>
                c.name.toLowerCase().includes(data.parsed!.categoryName!.toLowerCase())
              );
              if (catMatch) setCategoryId(catMatch.id);
            }
            showToast('Kalimat transaksi dikenali oleh Gemini AI. Periksa sebelum menyimpan.', 'info');
            setParsingAI(false);
            return;
          }
        }
      } catch {
        // Fallback smoothly to local parser
      } finally {
        setParsingAI(false);
      }
    }

    runLocalParser(raw);
    showToast(
      isOnline
        ? 'Kalimat dikenali oleh parser lokal. Silakan periksa sebelum menyimpan.'
        : 'Mode offline: kalimat dikenali secara lokal tanpa internet.',
      'info'
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedAccountId) {
      showToast('Tambahkan akun keuangan terlebih dahulu.', 'error');
      return;
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      showToast('Nominal transaksi harus lebih dari Rp0.', 'error');
      return;
    }

    const catObj = categories.find((c) => c.id === categoryId);

    setSubmitting(true);
    try {
      if (editingTransaction) {
        await editTransaction(editingTransaction, {
          type,
          adjustmentDirection: editingTransaction.adjustmentDirection,
          accountId: selectedAccountId,
          toAccountId: type === 'TRANSFER' ? toAccountId : undefined,
          categoryId: type !== 'TRANSFER' ? categoryId || undefined : undefined,
          categoryName: type !== 'TRANSFER' ? catObj?.name : undefined,
          description,
          amount: numericAmount,
          transactionDate,
          paymentMethod,
          referenceNumber: referenceNumber.trim() || undefined,
        });
        showToast(
          isOnline
            ? 'Perubahan transaksi dan saldo akun berhasil disimpan.'
            : 'Perubahan disimpan offline dan akan disinkronkan saat online.',
          'success'
        );
      } else {
        const res = await addTransaction({
          type,
          accountId: selectedAccountId,
          toAccountId: type === 'TRANSFER' ? toAccountId : undefined,
          categoryId: type !== 'TRANSFER' ? categoryId || undefined : undefined,
          categoryName: type !== 'TRANSFER' ? catObj?.name : undefined,
          description,
          amount: numericAmount,
          transactionDate,
          paymentMethod,
          referenceNumber: referenceNumber.trim() || undefined,
        });

        showToast(
          !isOnline
            ? `Transaksi ${formatIDR(numericAmount)} disimpan ke antrean offline dan saldo lokal diperbarui.`
            : res.approvalStatus === 'APPROVED'
            ? `Transaksi ${formatIDR(numericAmount)} tersimpan dan saldo akun diperbarui.`
            : `Pengajuan transaksi ${formatIDR(numericAmount)} dikirim untuk persetujuan.`,
          'success'
        );
      }
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {editingTransaction ? 'Edit Transaksi' : 'Catat Transaksi Baru'}
            </h2>
            {!isOnline && (
              <p className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                <WifiOff className="h-3 w-3" />
                Mode Offline · Data disimpan lokal &amp; sinkron otomatis saat online
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {activeAccounts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Belum Ada Akun Keuangan Aktif
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Anda perlu membuat minimal satu akun (misalnya BCA, Tunai, atau GoPay) sebelum mencatat transaksi.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onNeedAccount();
              }}
              className="mt-4 min-h-[42px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 text-xs font-semibold text-white cursor-pointer"
            >
              Buat Akun Pertama
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {!editingTransaction && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Entri Cepat Bahasa Alami {isOnline ? '(Gemini AI + Lokal)' : '(Parser Lokal Offline)'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={nlInput}
                    onChange={(e) => setNlInput(e.target.value)}
                    placeholder='Contoh: "Pengeluaran makan siang Rp75.000 dari BCA hari ini"'
                    className="flex-1 min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#14213D] dark:focus:ring-[#16A36A]"
                  />
                  <button
                    type="button"
                    disabled={parsingAI}
                    onClick={() => void handleParseNaturalLanguage()}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#14213D] dark:bg-[#16A36A] px-3 text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {parsingAI ? 'Analisis...' : 'Kenali'}
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    ['EXPENSE', 'Pengeluaran'],
                    ['INCOME', 'Pemasukan'],
                    ['TRANSFER', 'Transfer'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setType(val)}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      type === val
                        ? 'bg-white dark:bg-slate-900 text-[#14213D] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {type === 'TRANSFER' ? 'Akun Sumber' : 'Akun'}
                  </label>
                  <select
                    value={selectedAccountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({formatIDR(acc.currentBalance)})
                      </option>
                    ))}
                  </select>
                </div>

                {type === 'TRANSFER' ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Akun Tujuan
                    </label>
                    <select
                      required
                      value={toAccountId}
                      onChange={(e) => setToAccountId(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                    >
                      <option value="">Pilih akun tujuan</option>
                      {activeAccounts
                        .filter((a) => a.id !== selectedAccountId)
                        .map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name} ({formatIDR(acc.currentBalance)})
                          </option>
                        ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Kategori
                    </label>
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                    >
                      <option value="">Tanpa Kategori</option>
                      {filteredCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nominal (IDR)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="1"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="75000"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono tabular-nums-strict text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tanggal Transaksi
                  </label>
                  <input
                    type="date"
                    required
                    value={transactionDate}
                    onChange={(e) => setTransactionDate(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Deskripsi Transaksi
                </label>
                <input
                  type="text"
                  required
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Contoh: Pembelian makan siang tim atau Pembayaran tagihan"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Metode Pembayaran
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="Transfer Bank">Transfer Bank</option>
                    <option value="QRIS">QRIS</option>
                    <option value="Kartu Debit">Kartu Debit</option>
                    <option value="Tunai">Tunai</option>
                    <option value="E-Wallet">E-Wallet</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nomor Referensi (Opsional)
                  </label>
                  <input
                    type="text"
                    maxLength={64}
                    value={referenceNumber}
                    onChange={(e) => setReferenceNumber(e.target.value)}
                    placeholder="INV-2026-001"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingTransaction
                    ? 'Simpan Perubahan'
                    : 'Simpan Transaksi'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
