import { useMemo, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  PauseCircle,
  Play,
  PlayCircle,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { RecurringFrequency, RecurringTransaction } from '../../types/finance';
import { formatIDR, getTodayISO, getTransactionTypeLabel } from '../../utils/formatters';
import { getRecurringFrequencyLabel, isRecurringDue } from '../../utils/recurringUtils';
import { useToast } from '../ToastProvider';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
  SurfaceCard,
} from '../ui/DesignSystem';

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

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const numericAmount = Number(amountInput);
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
            <Repeat className="h-4 w-4 text-[var(--fh-accent)]" />
            <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
              Jadwal Transaksi Berulang &amp; Tagihan Tetap
            </h2>
          </div>
          <p className="text-xs text-[var(--fh-text-muted)] mt-1 leading-relaxed">
            Catat sewa kos, gaji bulanan, cicilan, atau langganan dengan 1 ketukan dan perbarui
            jadwal jatuh tempo secara otomatis tanpa duplikasi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManageFinance && dueItems.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={runningAllDue}
              onClick={() => void handleExecuteAllDue()}
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--fh-mint)]" />
              {runningAllDue ? 'Memproses...' : `Catat Semua Jatuh Tempo (${dueItems.length})`}
            </Button>
          )}
          {canManageFinance && (
            <Button
              type="button"
              size="sm"
              onClick={openCreateModal}
              disabled={activeAccounts.length === 0}
            >
              <Plus className="h-4 w-4" />
              Buat Jadwal
            </Button>
          )}
        </div>
      </SurfaceCard>

      {sortedItems.length === 0 ? (
        <SurfaceCard padding="lg">
          <EmptyState
            title="Belum Ada Jadwal Transaksi Berulang"
            description="Tambahkan tagihan rutin, gaji, atau transfer tabungan bulanan agar tidak terlewat setiap siklus."
            action={
              canManageFinance && activeAccounts.length > 0 ? (
                <Button type="button" size="sm" onClick={openCreateModal}>
                  <Plus className="h-4 w-4" />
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

            return (
              <SurfaceCard
                key={item.id}
                padding="md"
                className={`space-y-3 ${isPaused ? 'opacity-70' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-bold text-[var(--fh-text)] truncate">
                      {item.title}
                    </h3>
                    <p className="text-xs text-[var(--fh-text-muted)] mt-0.5 truncate">
                      {getTransactionTypeLabel(item.type)} ·{' '}
                      {getRecurringFrequencyLabel(item.frequency)} ·{' '}
                      {toAccName ? `${accName} → ${toAccName}` : accName}
                    </p>
                  </div>
                  <span
                    className={`font-mono text-sm font-bold tabular-nums-strict shrink-0 ${
                      item.type === 'INCOME'
                        ? 'text-[var(--fh-mint)]'
                        : item.type === 'TRANSFER'
                          ? 'text-[var(--fh-accent)]'
                          : 'text-[var(--fh-coral)]'
                    }`}
                  >
                    {item.type === 'INCOME' ? '+' : item.type === 'EXPENSE' ? '-' : ''}
                    {formatIDR(item.amount)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--fh-border)] text-xs">
                  <div className="flex items-center gap-1.5 text-[var(--fh-text-secondary)]">
                    <CalendarClock className="h-3.5 w-3.5 text-[var(--fh-text-muted)]" />
                    <span>
                      Berikutnya: <strong className="font-mono">{item.nextRunDate}</strong>
                    </span>
                    {due && (
                      <span className="text-[var(--fh-amber)] font-semibold">· Jatuh tempo</span>
                    )}
                    {isPaused && <span className="text-[var(--fh-text-muted)]">· Dijeda</span>}
                  </div>

                  {item.lastExecutedDate && (
                    <span className="text-[11px] text-[var(--fh-text-muted)] font-mono">
                      Terakhir: {item.lastExecutedDate}
                    </span>
                  )}
                </div>

                {canManageFinance && (
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant={due ? 'primary' : 'secondary'}
                      size="sm"
                      disabled={isPaused || busyId === item.id}
                      onClick={() => void handleExecuteSingle(item)}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {busyId === item.id ? 'Mencatat...' : 'Catat Sekarang'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busyId === item.id}
                      onClick={() => void handleTogglePause(item)}
                      title={isPaused ? 'Aktifkan kembali' : 'Jeda sementara'}
                    >
                      {isPaused ? (
                        <PlayCircle className="h-4 w-4 text-[var(--fh-mint)]" />
                      ) : (
                        <PauseCircle className="h-4 w-4 text-[var(--fh-amber)]" />
                      )}
                      {isPaused ? 'Aktifkan' : 'Jeda'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busyId === item.id}
                      onClick={() => setDeleteTarget(item)}
                      aria-label={`Hapus jadwal ${item.title}`}
                      className="text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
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
            <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
              Nama Jadwal / Tagihan
            </label>
            <input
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
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                Jenis Transaksi
              </label>
              <select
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
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                Nominal (IDR)
              </label>
              <input
                type="number"
                required
                min={1}
                step="1"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="350000"
                className={`${FH_INPUT_CLASS} font-mono`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                {type === 'TRANSFER' ? 'Akun Sumber' : 'Akun Keuangan'}
              </label>
              <select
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
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                  Akun Tujuan
                </label>
                <select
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
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                  Kategori (Opsional)
                </label>
                <select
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
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                Frekuensi Siklus
              </label>
              <select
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
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                Tanggal Mulai / Jatuh Tempo Pertama
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={`${FH_INPUT_CLASS} font-mono text-xs`}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
              Catatan (Opsional)
            </label>
            <input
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
              disabled={saving}
              onClick={() => setCreateOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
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
