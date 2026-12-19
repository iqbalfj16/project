import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  PauseCircle,
  Pencil,
  Play,
  PlayCircle,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { RecurringFrequency, RecurringTransaction } from '../../types/finance';
import {
  formatIDR,
  getTodayISO,
  getTransactionTypeLabel,
  parseRupiahInput,
  roundIDR,
} from '../../utils/formatters';
import { getRecurringFrequencyLabel, isRecurringDue } from '../../utils/recurringUtils';
import { useToast } from '../ToastProvider';
import {
  Button,
  CategoryIconBadge,
  ConfirmDialog,
  CurrencyInput,
  EmptyState,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
  StatusLabel,
  SurfaceCard,
} from '../ui/DesignSystem';

function RecurringEmptySvg() {
  return (
    <svg
      width="88"
      height="72"
      viewBox="0 0 88 72"
      fill="none"
      aria-hidden="true"
      className="mx-auto"
    >
      <circle cx="44" cy="36" r="24" fill="var(--fh-teal-soft)" />
      <path
        d="M32 30H55M55 30L49 24M55 30L49 36"
        stroke="var(--fh-teal)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M56 42H33M33 42L39 36M33 42L39 48"
        stroke="var(--fh-mint)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const FREQUENCIES: { value: RecurringFrequency; label: string }[] = [
  { value: 'DAILY', label: 'Harian' },
  { value: 'WEEKLY', label: 'Mingguan' },
  { value: 'MONTHLY', label: 'Bulanan' },
  { value: 'YEARLY', label: 'Tahunan' },
];

export function RecurringTransactionsPanel() {
  const {
    accounts,
    categories,
    recurringTransactions,
    canManageFinance,
    addRecurringTransaction,
    editRecurringTransaction,
    removeRecurringTransaction,
    executeRecurringTransaction,
  } = useWorkspace();
  const { showToast } = useToast();
  const todayISO = getTodayISO();

  const activeAccounts = useMemo(() => accounts.filter((a) => a.status === 'ACTIVE'), [accounts]);

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<'EXPENSE' | 'INCOME' | 'TRANSFER'>('EXPENSE');
  const [amountInput, setAmountInput] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [frequency, setFrequency] = useState<RecurringFrequency>('MONTHLY');
  const [startDate, setStartDate] = useState(todayISO);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [runningAllDue, setRunningAllDue] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RecurringTransaction | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [editingItem, setEditingItem] = useState<RecurringTransaction | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editType, setEditType] = useState<'EXPENSE' | 'INCOME' | 'TRANSFER'>('EXPENSE');
  const [editAmount, setEditAmount] = useState('');
  const [editAccountId, setEditAccountId] = useState('');
  const [editToAccountId, setEditToAccountId] = useState('');
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editFrequency, setEditFrequency] = useState<RecurringFrequency>('MONTHLY');
  const [editNextRunDate, setEditNextRunDate] = useState(todayISO);
  const [editNote, setEditNote] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const accountMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of accounts) m.set(a.id, a.name);
    return m;
  }, [accounts]);

  const sortedItems = useMemo(() => {
    return [...recurringTransactions].sort((a, b) => {
      const aDue = isRecurringDue(a, todayISO) ? 0 : 1;
      const bDue = isRecurringDue(b, todayISO) ? 0 : 1;
      if (aDue !== bDue) return aDue - bDue;
      return a.nextRunDate.localeCompare(b.nextRunDate);
    });
  }, [recurringTransactions, todayISO]);

  const dueItems = useMemo(
    () => sortedItems.filter((item) => isRecurringDue(item, todayISO)),
    [sortedItems, todayISO]
  );

  const filteredCategories = useMemo(
    () =>
      categories.filter(
        (c) => c.isActive && (type === 'INCOME' ? c.type === 'INCOME' : c.type === 'EXPENSE')
      ),
    [categories, type]
  );

  const editFilteredCategories = useMemo(
    () =>
      categories.filter(
        (c) => c.isActive && (editType === 'INCOME' ? c.type === 'INCOME' : c.type === 'EXPENSE')
      ),
    [categories, editType]
  );

  const openCreateModal = () => {
    setTitle('');
    setType('EXPENSE');
    setAmountInput('');
    setAccountId(activeAccounts[0]?.id ?? '');
    setToAccountId(activeAccounts[1]?.id ?? '');
    setCategoryId('');
    setFrequency('MONTHLY');
    setStartDate(todayISO);
    setNote('');
    setCreateOpen(true);
  };

  const openEditModal = (item: RecurringTransaction) => {
    setEditingItem(item);
    setEditTitle(item.title);
    setEditType(item.type);
    setEditAmount(String(roundIDR(item.amount)));
    setEditAccountId(item.accountId);
    setEditToAccountId(
      item.toAccountId || activeAccounts.find((a) => a.id !== item.accountId)?.id || ''
    );
    setEditCategoryId(item.categoryId ?? '');
    setEditFrequency(item.frequency);
    setEditNextRunDate(item.nextRunDate);
    setEditNote(item.note ?? '');
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingItem || editSaving) return;
    const numericAmount = parseRupiahInput(editAmount);
    if (!editTitle.trim()) {
      showToast('Nama jadwal berulang wajib diisi.', 'error');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      showToast('Masukkan nominal transaksi berulang yang valid.', 'error');
      return;
    }
    if (editType === 'TRANSFER' && (!editToAccountId || editToAccountId === editAccountId)) {
      showToast('Pilih akun tujuan transfer yang berbeda dari akun sumber.', 'error');
      return;
    }
    const chosenCat = categories.find((c) => c.id === editCategoryId);
    setEditSaving(true);
    try {
      await editRecurringTransaction(editingItem, {
        title: editTitle.trim(),
        type: editType,
        amount: numericAmount,
        accountId: editAccountId,
        toAccountId: editType === 'TRANSFER' ? editToAccountId : undefined,
        categoryId: editType !== 'TRANSFER' ? chosenCat?.id : undefined,
        categoryName: editType !== 'TRANSFER' ? chosenCat?.name : undefined,
        frequency: editFrequency,
        nextRunDate: editNextRunDate,
        note: editNote.trim(),
      });
      showToast(`Jadwal "${editTitle.trim()}" berhasil diperbarui.`, 'success');
      setEditingItem(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui jadwal.', 'error');
    } finally {
      setEditSaving(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const numericAmount = parseRupiahInput(amountInput);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      showToast('Masukkan nominal transaksi berulang yang valid.', 'error');
      return;
    }
    const chosenCat = categories.find((c) => c.id === categoryId);
    setSaving(true);
    try {
      await addRecurringTransaction({
        title: title.trim(),
        type,
        amount: numericAmount,
        accountId: accountId || activeAccounts[0]?.id || '',
        toAccountId: type === 'TRANSFER' ? toAccountId : undefined,
        categoryId: type !== 'TRANSFER' ? chosenCat?.id : undefined,
        categoryName: type !== 'TRANSFER' ? chosenCat?.name : undefined,
        frequency,
        startDate,
        note: note.trim() || undefined,
      });
      showToast('Jadwal transaksi berulang berhasil ditambahkan.', 'success');
      setCreateOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat jadwal berulang.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExecuteSingle = async (item: RecurringTransaction) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      const res = await executeRecurringTransaction(item, todayISO);
      showToast(
        `"${item.title}" tercatat untuk ${res.executedDate}. Jadwal berikutnya: ${res.nextRunDate}.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengeksekusi jadwal.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleExecuteAllDue = async () => {
    if (runningAllDue || dueItems.length === 0) return;
    setRunningAllDue(true);
    let successCount = 0;
    try {
      for (const item of dueItems) {
        await executeRecurringTransaction(item, todayISO);
        successCount += 1;
      }
      showToast(`${successCount} jadwal jatuh tempo berhasil dicatat.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error
          ? `${successCount} tercatat. Gagal sisanya: ${err.message}`
          : 'Sebagian jadwal gagal dicatat.',
        'error'
      );
    } finally {
      setRunningAllDue(false);
    }
  };

  const handleTogglePause = async (item: RecurringTransaction) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      const nextStatus = item.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
      await editRecurringTransaction(item, { status: nextStatus });
      showToast(
        nextStatus === 'PAUSED'
          ? `Jadwal "${item.title}" dijeda.`
          : `Jadwal "${item.title}" diaktifkan kembali.`,
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status jadwal.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <SurfaceCard
        padding="md"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Repeat className="h-4 w-4 text-[var(--fh-teal)]" aria-hidden="true" />
            <h2 className="font-display text-sm sm:text-base font-bold text-[var(--fh-text)]">
              Jadwal Transaksi Berulang &amp; Tagihan Tetap
            </h2>
          </div>
          <p className="text-xs text-[var(--fh-text-secondary)] mt-1 leading-relaxed">
            Catat sewa kos, gaji bulanan, cicilan, atau langganan dengan 1 ketukan dan perbarui
            jadwal jatuh tempo secara otomatis tanpa duplikasi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManageFinance && dueItems.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={runningAllDue}
              onClick={() => void handleExecuteAllDue()}
            >
              <CheckCircle2 className="h-4 w-4 text-[var(--fh-mint)]" aria-hidden="true" />
              {runningAllDue ? 'Memproses...' : `Catat Semua Jatuh Tempo (${dueItems.length})`}
            </Button>
          )}
          {canManageFinance && (
            <Button
              type="button"
              variant="teal"
              size="md"
              onClick={openCreateModal}
              disabled={activeAccounts.length === 0}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Buat Jadwal
            </Button>
          )}
        </div>
      </SurfaceCard>

      {sortedItems.length === 0 ? (
        <SurfaceCard padding="lg">
          <EmptyState
            illustration={<RecurringEmptySvg />}
            title="Belum Ada Jadwal Transaksi Berulang"
            description="Tambahkan tagihan rutin, gaji, atau transfer tabungan bulanan agar tidak terlewat setiap siklus."
            action={
              canManageFinance && activeAccounts.length > 0 ? (
                <Button type="button" variant="teal" size="md" onClick={openCreateModal}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Tambah Jadwal Pertama
                </Button>
              ) : undefined
            }
          />
        </SurfaceCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {sortedItems.map((item) => {
            const due = isRecurringDue(item, todayISO);
            const accName = accountMap.get(item.accountId) ?? item.accountId;
            const toAccName = item.toAccountId
              ? (accountMap.get(item.toAccountId) ?? item.toAccountId)
              : null;
            const isPaused = item.status === 'PAUSED';
            const isIncome = item.type === 'INCOME';
            const isTransfer = item.type === 'TRANSFER';

            return (
              <SurfaceCard
                key={item.id}
                padding="md"
                className={`space-y-3 ${isPaused ? 'opacity-75' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <CategoryIconBadge
                      size="md"
                      categoryKey={!isTransfer ? (item.categoryName ?? '') : ''}
                      tone={isIncome ? 'mint' : isTransfer ? 'teal' : 'rose'}
                      icon={
                        isIncome ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : isTransfer ? (
                          <ArrowLeftRight className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )
                      }
                    />
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-bold text-[var(--fh-text)] break-words">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[var(--fh-text-secondary)] mt-0.5 break-words">
                        {getTransactionTypeLabel(item.type)} ·{' '}
                        {getRecurringFrequencyLabel(item.frequency)} ·{' '}
                        {toAccName ? `${accName} → ${toAccName}` : accName}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono text-sm font-bold tabular-nums-strict ${
                        isIncome
                          ? 'text-[var(--fh-mint)]'
                          : isTransfer
                            ? 'text-[var(--fh-teal)]'
                            : 'text-[var(--fh-coral)]'
                      }`}
                    >
                      {isIncome ? '+' : !isTransfer ? '-' : ''}
                      {formatIDR(item.amount)}
                    </p>
                    <p className="text-xs text-[var(--fh-text-muted)]">
                      {isIncome ? 'Masuk' : isTransfer ? 'Transfer' : 'Keluar'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--fh-border)] text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-[var(--fh-text-secondary)]">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock
                        className="h-4 w-4 text-[var(--fh-text-muted)] shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        Berikutnya:{' '}
                        <strong className="font-mono tabular-nums-strict">
                          {item.nextRunDate}
                        </strong>
                      </span>
                    </span>
                    {due && <StatusLabel tone="amber" label="Jatuh tempo" />}
                    {isPaused && <StatusLabel tone="neutral" label="Dijeda" />}
                  </div>

                  {item.lastExecutedDate && (
                    <span className="text-xs text-[var(--fh-text-muted)] font-mono tabular-nums-strict">
                      Terakhir: {item.lastExecutedDate}
                    </span>
                  )}
                </div>

                {canManageFinance && (
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant={due ? 'teal' : 'secondary'}
                      size="md"
                      disabled={isPaused || busyId === item.id}
                      onClick={() => void handleExecuteSingle(item)}
                    >
                      <Play className="h-4 w-4" aria-hidden="true" />
                      {busyId === item.id ? 'Mencatat...' : 'Catat Sekarang'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="md"
                      disabled={busyId === item.id}
                      onClick={() => void handleTogglePause(item)}
                      aria-label={
                        isPaused
                          ? `Aktifkan kembali jadwal ${item.title}`
                          : `Jeda sementara jadwal ${item.title}`
                      }
                    >
                      {isPaused ? (
                        <PlayCircle className="h-4 w-4 text-[var(--fh-mint)]" aria-hidden="true" />
                      ) : (
                        <PauseCircle
                          className="h-4 w-4 text-[var(--fh-amber)]"
                          aria-hidden="true"
                        />
                      )}
                      {isPaused ? 'Aktifkan' : 'Jeda'}
                    </Button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => openEditModal(item)}
                      aria-label={`Edit jadwal ${item.title}`}
                      title="Edit jadwal & nominal"
                      className="fh-press min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-[12px] border border-[var(--fh-border)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => setDeleteTarget(item)}
                      aria-label={`Hapus jadwal ${item.title}`}
                      className="fh-press min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-[12px] text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </SurfaceCard>
            );
          })}
        </div>
      )}

      <ModalShell
        open={createOpen}
        onClose={() => !saving && setCreateOpen(false)}
        title="Buat Jadwal Transaksi Berulang"
        subtitle="Atur transaksi rutin seperti tagihan listrik, sewa kos, gaji, atau setoran tabungan"
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          <div>
            <label
              htmlFor="rec-title"
              className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
            >
              Nama Jadwal / Tagihan
            </label>
            <input
              id="rec-title"
              type="text"
              required
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Bayar Wi-Fi Rumah / Gaji Bulanan"
              className={FH_INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="rec-type"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                Jenis Transaksi
              </label>
              <select
                id="rec-type"
                value={type}
                onChange={(e) => {
                  const nextType = e.target.value as 'EXPENSE' | 'INCOME' | 'TRANSFER';
                  setType(nextType);
                  setCategoryId('');
                }}
                className={FH_SELECT_CLASS}
              >
                <option value="EXPENSE">Pengeluaran</option>
                <option value="INCOME">Pemasukan</option>
                <option value="TRANSFER" disabled={activeAccounts.length < 2}>
                  Transfer Antar Akun
                </option>
              </select>
            </div>
            <div>
              <label
                htmlFor="rec-amount"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                Nominal (IDR)
              </label>
              <CurrencyInput
                id="rec-amount"
                required
                value={amountInput}
                onValueChange={setAmountInput}
                placeholder="Rp 350.000"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="rec-account"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                {type === 'TRANSFER' ? 'Akun Sumber' : 'Akun Keuangan'}
              </label>
              <select
                id="rec-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className={FH_SELECT_CLASS}
                required
              >
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>

            {type === 'TRANSFER' ? (
              <div>
                <label
                  htmlFor="rec-to-account"
                  className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
                >
                  Akun Tujuan
                </label>
                <select
                  id="rec-to-account"
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  className={FH_SELECT_CLASS}
                  required
                >
                  {activeAccounts
                    .filter((a) => a.id !== accountId)
                    .map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="rec-category"
                  className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
                >
                  Kategori (Opsional)
                </label>
                <select
                  id="rec-category"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className={FH_SELECT_CLASS}
                >
                  <option value="">Tanpa kategori</option>
                  {filteredCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="rec-frequency"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                Frekuensi Siklus
              </label>
              <select
                id="rec-frequency"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                className={FH_SELECT_CLASS}
              >
                {FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="rec-start-date"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                Tanggal Mulai / Jatuh Tempo Pertama
              </label>
              <input
                id="rec-start-date"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={`${FH_INPUT_CLASS} font-mono text-xs tabular-nums-strict`}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="rec-note"
              className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
            >
              Catatan (Opsional)
            </label>
            <input
              id="rec-note"
              type="text"
              maxLength={240}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Mis. Nomor pelanggan atau keterangan tambahan"
              className={FH_INPUT_CLASS}
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={saving}
              onClick={() => setCreateOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" variant="teal" size="md" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
            </Button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(editingItem)}
        onClose={() => !editSaving && setEditingItem(null)}
        title="Edit Jadwal Transaksi Berulang"
        subtitle="Ubah nama tagihan, nominal, akun, kategori, atau jadwal jatuh tempo berikutnya"
      >
        <form onSubmit={handleEditSubmit} className="space-y-3.5">
          <div>
            <label
              htmlFor="edit-rec-title"
              className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
            >
              Nama Jadwal / Tagihan
            </label>
            <input
              id="edit-rec-title"
              type="text"
              required
              maxLength={80}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className={FH_INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-rec-type"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                Jenis Transaksi
              </label>
              <select
                id="edit-rec-type"
                value={editType}
                onChange={(e) => {
                  const nextType = e.target.value as 'EXPENSE' | 'INCOME' | 'TRANSFER';
                  setEditType(nextType);
                  setEditCategoryId('');
                  if (
                    nextType === 'TRANSFER' &&
                    (!editToAccountId || editToAccountId === editAccountId)
                  ) {
                    setEditToAccountId(
                      activeAccounts.find((a) => a.id !== editAccountId)?.id ?? ''
                    );
                  }
                }}
                className={FH_SELECT_CLASS}
              >
                <option value="EXPENSE">Pengeluaran</option>
                <option value="INCOME">Pemasukan</option>
                <option value="TRANSFER" disabled={activeAccounts.length < 2}>
                  Transfer Antar Akun
                </option>
              </select>
            </div>
            <div>
              <label
                htmlFor="edit-rec-amount"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                Nominal (IDR)
              </label>
              <CurrencyInput
                id="edit-rec-amount"
                required
                value={editAmount}
                onValueChange={setEditAmount}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-rec-account"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                {editType === 'TRANSFER' ? 'Akun Sumber' : 'Akun Keuangan'}
              </label>
              <select
                id="edit-rec-account"
                value={editAccountId}
                onChange={(e) => setEditAccountId(e.target.value)}
                className={FH_SELECT_CLASS}
                required
              >
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>

            {editType === 'TRANSFER' ? (
              <div>
                <label
                  htmlFor="edit-rec-to-account"
                  className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
                >
                  Akun Tujuan
                </label>
                <select
                  id="edit-rec-to-account"
                  value={editToAccountId}
                  onChange={(e) => setEditToAccountId(e.target.value)}
                  className={FH_SELECT_CLASS}
                  required
                >
                  {activeAccounts
                    .filter((a) => a.id !== editAccountId)
                    .map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="edit-rec-category"
                  className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
                >
                  Kategori (Opsional)
                </label>
                <select
                  id="edit-rec-category"
                  value={editCategoryId}
                  onChange={(e) => setEditCategoryId(e.target.value)}
                  className={FH_SELECT_CLASS}
                >
                  <option value="">Tanpa kategori</option>
                  {editFilteredCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-rec-frequency"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                Frekuensi Siklus
              </label>
              <select
                id="edit-rec-frequency"
                value={editFrequency}
                onChange={(e) => setEditFrequency(e.target.value as RecurringFrequency)}
                className={FH_SELECT_CLASS}
              >
                {FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="edit-rec-next-date"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                Jadwal Jatuh Tempo Berikutnya
              </label>
              <input
                id="edit-rec-next-date"
                type="date"
                required
                value={editNextRunDate}
                onChange={(e) => setEditNextRunDate(e.target.value)}
                className={`${FH_INPUT_CLASS} font-mono text-xs tabular-nums-strict`}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-rec-note"
              className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
            >
              Catatan (Opsional)
            </label>
            <input
              id="edit-rec-note"
              type="text"
              maxLength={240}
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
              placeholder="Mis. Nomor pelanggan atau keterangan tambahan"
              className={FH_INPUT_CLASS}
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={editSaving}
              onClick={() => setEditingItem(null)}
            >
              Batal
            </Button>
            <Button type="submit" variant="teal" size="md" disabled={editSaving}>
              {editSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </Button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Jadwal Transaksi Berulang"
        description={`Jadwal "${deleteTarget?.title ?? ''}" akan dihapus. Transaksi yang sudah tercatat di buku kas tetap aman.`}
        confirmLabel="Hapus Jadwal"
        cancelLabel="Batal"
        variant="danger"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await removeRecurringTransaction(deleteTarget);
            showToast('Jadwal transaksi berulang dihapus.', 'success');
            setDeleteTarget(null);
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Gagal menghapus jadwal.', 'error');
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}
