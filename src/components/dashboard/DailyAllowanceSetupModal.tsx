import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ShieldCheck,
  Sliders,
  Sparkles,
  Tag,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { saveDailyAllowanceSettings } from '../../services/budgetSettingsService';
import type { DailyAllowanceSettings, SmartBudgetSettings, Transaction } from '../../types/finance';
import {
  calculateDailyAllowance,
  createDefaultDailyAllowanceSettings,
  getDaysInMonth,
} from '../../utils/budgetTools';
import { formatCompactIDR, formatIDR, getTodayISO, roundIDR } from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import { Button, Chip, ConfirmDialog, FH_INPUT_CLASS, ModalShell } from '../ui/DesignSystem';

interface DailyAllowanceSetupModalProps {
  open: boolean;
  onClose: () => void;
  initialSettings: DailyAllowanceSettings | null;
  smartBudgetSettings: SmartBudgetSettings | null;
  detectedMonthlyIncome: number;
  transactions: Transaction[];
}

type SetupStep = 1 | 2 | 3;

const STEP_LABELS: readonly { step: SetupStep; label: string }[] = [
  { step: 1, label: 'Arus Kas' },
  { step: 2, label: 'Batas & Aturan' },
  { step: 3, label: 'Kategori & Pratinjau' },
];

const WARN_THRESHOLDS = [70, 75, 80, 85, 90] as const;

export function DailyAllowanceSetupModal({
  open,
  onClose,
  initialSettings,
  smartBudgetSettings,
  detectedMonthlyIncome,
  transactions,
}: DailyAllowanceSetupModalProps) {
  const { firebaseUser } = useAuth();
  const { activeWorkspaceId, categories } = useWorkspace();
  const { showToast } = useToast();

  const uid = firebaseUser?.uid ?? '';
  const todayISO = getTodayISO();
  const daysInMonth = useMemo(() => {
    const [y, m] = todayISO.split('-').map(Number);
    return getDaysInMonth(y || 2026, m || 12);
  }, [todayISO]);

  const activeExpenseCategories = useMemo(
    () => categories.filter((c) => c.isActive && c.type === 'EXPENSE'),
    [categories]
  );

  const [step, setStep] = useState<SetupStep>(1);
  const [monthlyIncomeInput, setMonthlyIncomeInput] = useState('0');
  const [fixedExpensesInput, setFixedExpensesInput] = useState('0');
  const [savingsTargetInput, setSavingsTargetInput] = useState('0');
  const [dailyLimitOverrideInput, setDailyLimitOverrideInput] = useState('0');
  const [carryOverEnabled, setCarryOverEnabled] = useState(false);
  const [warnThresholdPct, setWarnThresholdPct] = useState(80);
  const [isEnabled, setIsEnabled] = useState(true);
  const [excludedCategoryIds, setExcludedCategoryIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmDisableOpen, setConfirmDisableOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(1);

    if (initialSettings) {
      setMonthlyIncomeInput(String(initialSettings.monthlyIncome || 0));
      setFixedExpensesInput(String(initialSettings.fixedExpenses || 0));
      setSavingsTargetInput(String(initialSettings.savingsTarget || 0));
      setDailyLimitOverrideInput(String(initialSettings.dailyLimitOverride || 0));
      setCarryOverEnabled(Boolean(initialSettings.carryOverEnabled));
      setWarnThresholdPct(initialSettings.warnThresholdPct || 80);
      setIsEnabled(initialSettings.isEnabled);
      setExcludedCategoryIds(initialSettings.excludedCategoryIds ?? []);
      return;
    }

    const base = createDefaultDailyAllowanceSettings(uid || 'guest');
    if (smartBudgetSettings && smartBudgetSettings.monthlyNetSalary > 0) {
      const sal = smartBudgetSettings.monthlyNetSalary;
      const needs = Math.round((sal * smartBudgetSettings.needsPct) / 100);
      const savings = Math.round((sal * smartBudgetSettings.savingsPct) / 100);
      setMonthlyIncomeInput(String(sal));
      setFixedExpensesInput(String(needs));
      setSavingsTargetInput(String(savings));
    } else if (detectedMonthlyIncome > 0) {
      setMonthlyIncomeInput(String(detectedMonthlyIncome));
      setFixedExpensesInput(String(Math.round(detectedMonthlyIncome * 0.4)));
      setSavingsTargetInput(String(Math.round(detectedMonthlyIncome * 0.2)));
    } else {
      setMonthlyIncomeInput('5000000');
      setFixedExpensesInput('2000000');
      setSavingsTargetInput('1000000');
    }
    setDailyLimitOverrideInput(String(base.dailyLimitOverride || 0));
    setCarryOverEnabled(base.carryOverEnabled);
    setWarnThresholdPct(base.warnThresholdPct);
    setIsEnabled(true);
    setExcludedCategoryIds([]);
  }, [open, initialSettings, smartBudgetSettings, detectedMonthlyIncome, uid]);

  const draftSettings: DailyAllowanceSettings = useMemo(
    () => ({
      uid: uid || 'guest',
      monthlyIncome: Math.max(0, roundIDR(Number(monthlyIncomeInput) || 0)),
      fixedExpenses: Math.max(0, roundIDR(Number(fixedExpensesInput) || 0)),
      savingsTarget: Math.max(0, roundIDR(Number(savingsTargetInput) || 0)),
      dailyLimitOverride: Math.max(0, roundIDR(Number(dailyLimitOverrideInput) || 0)),
      carryOverEnabled,
      warnThresholdPct,
      isEnabled,
      excludedCategoryIds,
      ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
    }),
    [
      uid,
      monthlyIncomeInput,
      fixedExpensesInput,
      savingsTargetInput,
      dailyLimitOverrideInput,
      carryOverEnabled,
      warnThresholdPct,
      isEnabled,
      excludedCategoryIds,
      activeWorkspaceId,
    ]
  );

  const previewResult = useMemo(
    () => calculateDailyAllowance(draftSettings, transactions, todayISO),
    [draftSettings, transactions, todayISO]
  );

  const autoBaseDaily = useMemo(
    () => Math.floor(previewResult.monthlyDiscretionaryPool / Math.max(1, daysInMonth)),
    [previewResult.monthlyDiscretionaryPool, daysInMonth]
  );

  const handleApplySmartBudget = () => {
    if (!smartBudgetSettings) return;
    const sal = smartBudgetSettings.monthlyNetSalary;
    const needs = Math.round((sal * smartBudgetSettings.needsPct) / 100);
    const savings = Math.round((sal * smartBudgetSettings.savingsPct) / 100);
    setMonthlyIncomeInput(String(sal));
    setFixedExpensesInput(String(needs));
    setSavingsTargetInput(String(savings));
    showToast('Angka dasar diisi dari rencana Smart Budget.', 'info');
  };

  const handleToggleExcludedCategory = (catId: string) => {
    setExcludedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const executeSave = async () => {
    if (!firebaseUser || saving) return;
    setSaving(true);
    try {
      await saveDailyAllowanceSettings(
        firebaseUser.uid,
        {
          monthlyIncome: draftSettings.monthlyIncome,
          fixedExpenses: draftSettings.fixedExpenses,
          savingsTarget: draftSettings.savingsTarget,
          dailyLimitOverride: draftSettings.dailyLimitOverride ?? 0,
          carryOverEnabled: draftSettings.carryOverEnabled,
          warnThresholdPct: draftSettings.warnThresholdPct,
          isEnabled: draftSettings.isEnabled,
          excludedCategoryIds: draftSettings.excludedCategoryIds,
          ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
        },
        { knownExists: Boolean(initialSettings) }
      );
      showToast(
        draftSettings.isEnabled
          ? 'Pengaturan Jatah Harian berhasil disimpan dan diaktifkan.'
          : 'Jatah Harian berhasil disimpan (nonaktif).',
        'success'
      );
      onClose();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Jatah Harian.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (!firebaseUser || saving) return;
    if (
      isEnabled &&
      draftSettings.dailyLimitOverride === 0 &&
      previewResult.monthlyDiscretionaryPool <= 0
    ) {
      showToast(
        'Dana leluasa bulanan Rp 0. Naikkan pemasukan, kurangi pos tetap/tabungan, atau isi batas harian manual.',
        'error'
      );
      setStep(1);
      return;
    }

    if (!isEnabled && initialSettings?.isEnabled) {
      setConfirmDisableOpen(true);
      return;
    }

    await executeSave();
  };

  return (
    <>
      <ModalShell
        open={open}
        onClose={onClose}
        title="Atur Jatah Harian"
        subtitle={`Langkah ${step} dari 3 · ${STEP_LABELS[step - 1].label}`}
        maxWidth="lg"
      >
        <div className="space-y-5">
          {/* 3-step indicator */}
          <div className="flex items-center justify-between gap-2">
            {STEP_LABELS.map((item, idx) => {
              const active = item.step === step;
              const done = item.step < step;
              return (
                <div key={item.step} className="flex items-center flex-1 last:flex-none">
                  <button
                    type="button"
                    onClick={() => setStep(item.step)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer shrink-0 ${
                      active
                        ? 'bg-[var(--fh-accent)] text-white'
                        : done
                          ? 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                          : 'bg-[var(--fh-surface-3)] text-[var(--fh-text-muted)]'
                    }`}
                  >
                    <span className="h-4 w-4 rounded-full bg-black/15 flex items-center justify-center text-[10px] font-bold">
                      {done ? <Check className="h-2.5 w-2.5" /> : item.step}
                    </span>
                    <span className="hidden sm:inline">{item.label}</span>
                  </button>
                  {idx < STEP_LABELS.length - 1 && (
                    <div
                      className={`h-[2px] flex-1 mx-2 rounded-full ${
                        done ? 'bg-[var(--fh-accent)]' : 'bg-[var(--fh-border-strong)]'
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* STEP 1: ARUS KAS */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <span className="h-10 w-10 rounded-[12px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] flex items-center justify-center shrink-0">
                  <Wallet className="h-5 w-5" />
                </span>
                <div>
                  <h4 className="font-display text-base font-bold text-[var(--fh-text)]">
                    Tentukan dana leluasa per bulan
                  </h4>
                  <p className="text-xs text-[var(--fh-text-muted)]">
                    Jatah harian dihitung dari sisa pemasukan setelah dikurangi kewajiban tetap dan
                    target tabungan.
                  </p>
                </div>
              </div>

              {smartBudgetSettings && smartBudgetSettings.monthlyNetSalary > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-blue-500/25 bg-[var(--fh-accent-soft)] px-3.5 py-2.5 text-xs">
                  <span className="text-[var(--fh-text-secondary)]">
                    Tersedia rencana Smart Budget ({smartBudgetSettings.needsPct}/
                    {smartBudgetSettings.wantsPct}/{smartBudgetSettings.savingsPct})
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleApplySmartBudget}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Gunakan dari Smart Budget
                  </Button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[var(--fh-text-secondary)]">
                      Pemasukan Bulanan (Rp)
                    </label>
                    {detectedMonthlyIncome > 0 && (
                      <button
                        type="button"
                        onClick={() => setMonthlyIncomeInput(String(detectedMonthlyIncome))}
                        className="text-[11px] font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
                      >
                        Bulan ini
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={monthlyIncomeInput}
                    onChange={(e) => setMonthlyIncomeInput(e.target.value)}
                    className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                    Biaya Tetap & Cicilan (Rp)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={fixedExpensesInput}
                    onChange={(e) => setFixedExpensesInput(e.target.value)}
                    className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                    Target Tabungan (Rp)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={savingsTargetInput}
                    onChange={(e) => setSavingsTargetInput(e.target.value)}
                    className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict`}
                  />
                </div>
              </div>

              <div className="rounded-[16px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-[var(--fh-text-muted)]">
                    Dana Leluasa ({daysInMonth} hari bulan ini)
                  </p>
                  <p className="font-mono text-base font-bold text-[var(--fh-text)] tabular-nums-strict">
                    {formatIDR(previewResult.monthlyDiscretionaryPool)}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-xs text-[var(--fh-text-muted)]">Estimasi Jatah Dasar</p>
                  <p className="font-display text-lg font-bold text-[var(--fh-mint)] tabular-nums-strict">
                    {formatIDR(autoBaseDaily)} / hari
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: BATAS & ATURAN */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <span className="h-10 w-10 rounded-[12px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] flex items-center justify-center shrink-0">
                  <Sliders className="h-5 w-5" />
                </span>
                <div>
                  <h4 className="font-display text-base font-bold text-[var(--fh-text)]">
                    Atur batas harian dan aturan main
                  </h4>
                  <p className="text-xs text-[var(--fh-text-muted)]">
                    Sesuaikan batas manual, sistem carry-over, dan ambang peringatan dini.
                  </p>
                </div>
              </div>

              <div className="rounded-[16px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[var(--fh-text)]">
                    Batas Harian Manual (Opsional · IDR)
                  </label>
                  {Number(dailyLimitOverrideInput) > 0 && (
                    <button
                      type="button"
                      onClick={() => setDailyLimitOverrideInput('0')}
                      className="text-[11px] font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
                    >
                      Reset ke Otomatis
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={dailyLimitOverrideInput}
                  onChange={(e) => setDailyLimitOverrideInput(e.target.value)}
                  placeholder="0"
                  className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict`}
                />
                <p className="text-[11px] text-[var(--fh-text-muted)]">
                  Biarkan 0 untuk mengikuti perhitungan otomatis ({formatIDR(autoBaseDaily)}/hari).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setIsEnabled((v) => !v)}
                  className={`rounded-[16px] border p-4 text-left transition-all cursor-pointer ${
                    isEnabled
                      ? 'border-[var(--fh-mint)]/50 bg-[var(--fh-mint-soft)]'
                      : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--fh-text)]">
                      Aktifkan Jatah Harian
                    </span>
                    <Chip tone={isEnabled ? 'mint' : 'neutral'}>
                      {isEnabled ? 'Aktif' : 'Nonaktif'}
                    </Chip>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--fh-text-muted)] leading-relaxed">
                    Tampilkan ring pemantauan harian dan ritme 14 hari langsung di Beranda.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setCarryOverEnabled((v) => !v)}
                  className={`rounded-[16px] border p-4 text-left transition-all cursor-pointer ${
                    carryOverEnabled
                      ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                      : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--fh-text)]">
                      Carry-over Harian
                    </span>
                    <Chip tone={carryOverEnabled ? 'electric' : 'neutral'}>
                      {carryOverEnabled ? 'Nyala' : 'Mati'}
                    </Chip>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--fh-text-muted)] leading-relaxed">
                    Sisa atau kelebihan belanja kemarin otomatis terbawa ke jatah hari berikutnya
                    bulan ini.
                  </p>
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--fh-text-secondary)]">
                  Ambang Peringatan ({warnThresholdPct}% dari batas)
                </p>
                <div className="flex flex-wrap gap-2">
                  {WARN_THRESHOLDS.map((pct) => (
                    <Chip
                      key={pct}
                      size="md"
                      tone="amber"
                      selected={warnThresholdPct === pct}
                      onClick={() => setWarnThresholdPct(pct)}
                    >
                      {pct}%
                    </Chip>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: KATEGORI DIKECUALIKAN & PRATINJAU */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <span className="h-10 w-10 rounded-[12px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] flex items-center justify-center shrink-0">
                  <Tag className="h-5 w-5" />
                </span>
                <div>
                  <h4 className="font-display text-base font-bold text-[var(--fh-text)]">
                    Kategori dikecualikan & pratinjau hari ini
                  </h4>
                  <p className="text-xs text-[var(--fh-text-muted)]">
                    Pilih kategori tagihan besar (seperti Sewa/Kos atau Listrik) agar tidak langsung
                    menghabiskan jatah harian.
                  </p>
                </div>
              </div>

              {activeExpenseCategories.length === 0 ? (
                <div className="rounded-[14px] border border-dashed border-[var(--fh-border-strong)] p-4 text-xs text-[var(--fh-text-muted)]">
                  Belum ada kategori pengeluaran aktif di workspace ini. Anda tetap dapat menyimpan
                  Jatah Harian sekarang.
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto p-1">
                  {activeExpenseCategories.map((cat) => {
                    const excluded = excludedCategoryIds.includes(cat.id);
                    return (
                      <Chip
                        key={cat.id}
                        size="md"
                        tone={excluded ? 'amber' : 'neutral'}
                        selected={excluded}
                        onClick={() => handleToggleExcludedCategory(cat.id)}
                      >
                        {cat.name}
                      </Chip>
                    );
                  })}
                </div>
              )}

              {/* Live preview card */}
              <div className="rounded-[18px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--fh-text)]">
                    <ShieldCheck className="h-4 w-4 text-[var(--fh-mint)]" />
                    Pratinjau Jatah Hari Ini
                  </span>
                  <Chip
                    tone={
                      previewResult.status === 'OVER'
                        ? 'coral'
                        : previewResult.status === 'WARNING'
                          ? 'amber'
                          : 'mint'
                    }
                  >
                    {previewResult.status === 'OVER'
                      ? 'Melebihi Batas'
                      : previewResult.status === 'WARNING'
                        ? 'Mendekati Batas'
                        : 'Aman'}
                  </Chip>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                  <div>
                    <p className="text-[11px] text-[var(--fh-text-muted)]">Batas Efektif</p>
                    <p className="font-mono font-bold text-[var(--fh-text)] tabular-nums-strict">
                      {formatCompactIDR(previewResult.effectiveDailyLimit)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[var(--fh-text-muted)]">Terpakai Hari Ini</p>
                    <p className="font-mono font-bold text-[var(--fh-coral)] tabular-nums-strict">
                      {formatCompactIDR(previewResult.spentToday)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-[var(--fh-text-muted)]">Sisa Jatah</p>
                    <p
                      className={`font-mono font-bold tabular-nums-strict ${
                        previewResult.remainingToday < 0
                          ? 'text-[var(--fh-coral)]'
                          : 'text-[var(--fh-mint)]'
                      }`}
                    >
                      {previewResult.remainingToday < 0 ? '-' : ''}
                      {formatCompactIDR(Math.abs(previewResult.remainingToday))}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="pt-2 border-t border-[var(--fh-border)] flex items-center gap-2.5">
            {step > 1 && (
              <Button
                type="button"
                variant="secondary"
                disabled={saving}
                onClick={() => setStep((s) => (s - 1) as SetupStep)}
                aria-label="Langkah sebelumnya"
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>
            )}
            {step < 3 ? (
              <Button
                type="button"
                variant="primary"
                className="flex-1"
                onClick={() => setStep((s) => (s + 1) as SetupStep)}
              >
                {step === 1 ? 'Lanjut ke Batas & Aturan' : 'Lanjut ke Kategori & Pratinjau'}
                <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                className="flex-1"
                disabled={saving}
                onClick={() => void handleSave()}
              >
                <ShieldCheck className="h-4 w-4" />
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan Jatah Harian'}
              </Button>
            )}
          </div>
        </div>
      </ModalShell>

      <ConfirmDialog
        open={confirmDisableOpen}
        title="Nonaktifkan Jatah Harian?"
        description="Pemantauan batas belanja harian akan disembunyikan dari Beranda dan peringatan harian tidak lagi aktif. Konfigurasi Anda tetap tersimpan."
        confirmLabel="Ya, Nonaktifkan"
        cancelLabel="Batal"
        variant="danger"
        loading={saving}
        onCancel={() => setConfirmDisableOpen(false)}
        onConfirm={async () => {
          setConfirmDisableOpen(false);
          await executeSave();
        }}
      />
    </>
  );
}
