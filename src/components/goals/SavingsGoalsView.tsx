import { useCallback, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  ArchiveRestore,
  Banknote,
  Building2,
  Calendar,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Heart,
  HelpCircle,
  Home,
  Pencil,
  PieChart,
  Plane,
  Plus,
  Repeat,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type {
  AppPage,
  GoalDeposit,
  GoalIconKey,
  GoalStatus,
  GoalStorageMode,
  SavingsGoal,
} from '../../types/finance';
import { calculateSavingsGoalStats } from '../../utils/budgetTools';
import { formatCompactIDR, formatDateID, formatIDR, getTodayISO } from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import {
  Button,
  ConfettiBurst,
  ConfirmDialog,
  CurrencyInput,
  EmptyState,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
  PageHeader,
  ProgressBar,
  ProgressRing,
  SegmentedControl,
  StatTile,
  StatusLabel,
  SurfaceCard,
} from '../ui/DesignSystem';

function GoalEmptySvg() {
  return (
    <svg
      width="88"
      height="72"
      viewBox="0 0 88 72"
      fill="none"
      aria-hidden="true"
      className="mx-auto"
    >
      <circle cx="44" cy="36" r="26" fill="var(--fh-teal-soft)" />
      <circle
        cx="44"
        cy="36"
        r="17"
        fill="none"
        stroke="var(--fh-teal)"
        strokeWidth="2.5"
        strokeOpacity="0.55"
      />
      <circle cx="44" cy="36" r="8" fill="var(--fh-teal)" fillOpacity="0.85" />
      <path
        d="M52 28L66 14M66 14H58M66 14V22"
        stroke="var(--fh-mint)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type GoalFilterTab = 'ACTIVE' | 'COMPLETED' | 'ARCHIVED' | 'ALL';

const FILTER_OPTIONS: { value: GoalFilterTab; label: string }[] = [
  { value: 'ACTIVE', label: 'Aktif' },
  { value: 'COMPLETED', label: 'Tercapai' },
  { value: 'ARCHIVED', label: 'Diarsipkan' },
  { value: 'ALL', label: 'Semua' },
];

const ICON_OPTIONS: { key: GoalIconKey; label: string; Icon: typeof ShieldCheck }[] = [
  { key: 'SHIELD', label: 'Dana Darurat', Icon: ShieldCheck },
  { key: 'PLANE', label: 'Liburan', Icon: Plane },
  { key: 'HOME', label: 'Rumah', Icon: Home },
  { key: 'CAR', label: 'Kendaraan', Icon: Car },
  { key: 'HEART', label: 'Keluarga', Icon: Heart },
  { key: 'GRADUATION', label: 'Pendidikan', Icon: GraduationCap },
  { key: 'WALLET', label: 'Tabungan', Icon: Wallet },
  { key: 'STAR', label: 'Impian', Icon: Star },
];

const COLOR_SWATCHES = ['#047857', '#1D4ED8', '#B45309', '#4F46E5', '#BE123C', '#0F766E'];

function renderGoalIcon(iconKey: GoalIconKey, className = 'h-5 w-5') {
  const found = ICON_OPTIONS.find((item) => item.key === iconKey);
  const IconComp = found?.Icon ?? ShieldCheck;
  return <IconComp className={className} strokeWidth={1.85} />;
}

interface SavingsGoalsViewProps {
  onNavigateAccounts?: () => void;
  onNavigate?: (page: AppPage) => void;
}

export function SavingsGoalsView({ onNavigateAccounts, onNavigate }: SavingsGoalsViewProps) {
  const {
    goals,
    accounts,
    canManageFinance,
    addGoal,
    editGoal,
    removeGoal,
    fetchGoalDeposits,
    addGoalDeposit,
    removeGoalDeposit,
  } = useWorkspace();
  const { showToast } = useToast();

  const todayISO = getTodayISO();
  const [filterTab, setFilterTab] = useState<GoalFilterTab>('ACTIVE');
  const [showHowItWorks, setShowHowItWorks] = useState(false);

  // Expanded deposit timelines
  const [expandedGoalIds, setExpandedGoalIds] = useState<Record<string, boolean>>({});
  const [depositsByGoal, setDepositsByGoal] = useState<Record<string, GoalDeposit[]>>({});
  const [loadingDeposits, setLoadingDeposits] = useState<Record<string, boolean>>({});

  // Goal Create / Edit Modal
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [formName, setFormName] = useState('');
  const [formIconKey, setFormIconKey] = useState<GoalIconKey>('SHIELD');
  const [formColor, setFormColor] = useState('#047857');
  const [formTargetAmount, setFormTargetAmount] = useState('');
  const [formCurrentAmount, setFormCurrentAmount] = useState('');
  const [formMonthlyPlan, setFormMonthlyPlan] = useState('');
  const [formTargetDate, setFormTargetDate] = useState('');
  const [formStorageMode, setFormStorageMode] = useState<GoalStorageMode>('EXTERNAL');
  const [formLinkedAccountId, setFormLinkedAccountId] = useState('');
  const [formNote, setFormNote] = useState('');

  // Deposit Modal
  const [depositGoal, setDepositGoal] = useState<SavingsGoal | null>(null);
  const [depAmount, setDepAmount] = useState('');
  const [depDate, setDepDate] = useState(() => getTodayISO());
  const [depSourceAccountId, setDepSourceAccountId] = useState('');
  const [depNote, setDepNote] = useState('');

  // Confirm Dialogs
  const [deleteGoalTarget, setDeleteGoalTarget] = useState<SavingsGoal | null>(null);
  const [deleteDepositTarget, setDeleteDepositTarget] = useState<{
    goal: SavingsGoal;
    deposit: GoalDeposit;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [celebrateGoalId, setCelebrateGoalId] = useState<string | null>(null);

  const activeAccounts = useMemo(() => accounts.filter((a) => a.status === 'ACTIVE'), [accounts]);

  const filteredGoals = useMemo(() => {
    if (filterTab === 'ALL') return goals;
    return goals.filter((g) => g.status === filterTab);
  }, [goals, filterTab]);

  const summary = useMemo(() => {
    const nonArchived = goals.filter((g) => g.status !== 'ARCHIVED');
    const totalSaved = nonArchived.reduce((s, g) => s + Number(g.currentAmount || 0), 0);
    const totalTarget = nonArchived.reduce((s, g) => s + Number(g.targetAmount || 0), 0);
    const activeCount = goals.filter((g) => g.status === 'ACTIVE').length;
    const completedCount = goals.filter((g) => g.status === 'COMPLETED').length;
    const overallPct =
      totalTarget > 0 ? Math.min(100, Math.round((totalSaved / totalTarget) * 100)) : 0;
    return { totalSaved, totalTarget, activeCount, completedCount, overallPct };
  }, [goals]);

  const loadDeposits = useCallback(
    async (goalId: string) => {
      setLoadingDeposits((prev) => ({ ...prev, [goalId]: true }));
      try {
        const rows = await fetchGoalDeposits(goalId);
        setDepositsByGoal((prev) => ({ ...prev, [goalId]: rows }));
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat riwayat setoran.', 'error');
      } finally {
        setLoadingDeposits((prev) => ({ ...prev, [goalId]: false }));
      }
    },
    [fetchGoalDeposits, showToast]
  );

  const handleToggleDeposits = (goalId: string) => {
    const nextOpen = !expandedGoalIds[goalId];
    setExpandedGoalIds((prev) => ({ ...prev, [goalId]: nextOpen }));
    if (nextOpen && !depositsByGoal[goalId]) {
      void loadDeposits(goalId);
    }
  };

  const openCreateModal = () => {
    setEditingGoal(null);
    setFormName('');
    setFormIconKey('SHIELD');
    setFormColor('#047857');
    setFormTargetAmount('10000000');
    setFormCurrentAmount('0');
    setFormMonthlyPlan('1000000');
    setFormTargetDate('');
    setFormStorageMode(activeAccounts.length > 0 ? 'WALLET' : 'EXTERNAL');
    setFormLinkedAccountId(activeAccounts[0]?.id ?? '');
    setFormNote('');
    setGoalModalOpen(true);
  };

  const openEditModal = (goal: SavingsGoal) => {
    setEditingGoal(goal);
    setFormName(goal.name);
    setFormIconKey(goal.iconKey);
    setFormColor(goal.color || '#047857');
    setFormTargetAmount(String(goal.targetAmount));
    setFormCurrentAmount(String(goal.currentAmount));
    setFormMonthlyPlan(String(goal.monthlyPlanAmount || 0));
    setFormTargetDate(goal.targetDate || '');
    setFormStorageMode(goal.storageMode);
    setFormLinkedAccountId(goal.linkedAccountId || activeAccounts[0]?.id || '');
    setFormNote(goal.note || '');
    setGoalModalOpen(true);
  };

  const handleSaveGoal = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const targetAmt = Number(formTargetAmount) || 0;
    const initialAmt = Number(formCurrentAmount) || 0;
    const monthlyPlanAmt = Number(formMonthlyPlan) || 0;

    if (targetAmt <= 0) {
      showToast('Nominal target harus lebih dari Rp 0.', 'error');
      return;
    }
    if (formStorageMode === 'WALLET' && !formLinkedAccountId) {
      showToast('Pilih akun/dompet tujuan atau pilih mode Di luar App.', 'error');
      return;
    }

    const linkedAcc = activeAccounts.find((a) => a.id === formLinkedAccountId);
    setSubmitting(true);
    try {
      if (editingGoal) {
        await editGoal(editingGoal, {
          name: formName,
          iconKey: formIconKey,
          color: formColor,
          targetAmount: targetAmt,
          currentAmount: initialAmt,
          monthlyPlanAmount: monthlyPlanAmt,
          storageMode: formStorageMode,
          linkedAccountId: formStorageMode === 'WALLET' ? formLinkedAccountId : '',
          linkedAccountName: formStorageMode === 'WALLET' ? (linkedAcc?.name ?? '') : '',
          targetDate: formTargetDate,
          note: formNote,
        });
        showToast(`Target "${formName}" berhasil diperbarui.`, 'success');
      } else {
        await addGoal({
          name: formName,
          iconKey: formIconKey,
          color: formColor,
          targetAmount: targetAmt,
          currentAmount: initialAmt,
          monthlyPlanAmount: monthlyPlanAmt,
          storageMode: formStorageMode,
          linkedAccountId: formStorageMode === 'WALLET' ? formLinkedAccountId : undefined,
          linkedAccountName: formStorageMode === 'WALLET' ? linkedAcc?.name : undefined,
          targetDate: formTargetDate || undefined,
          note: formNote || undefined,
        });
        showToast(`Target tabungan "${formName}" berhasil dibuat.`, 'success');
      }
      setGoalModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan target.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openDepositModal = (goal: SavingsGoal) => {
    setDepositGoal(goal);
    setDepAmount('');
    setDepDate(getTodayISO());
    setDepSourceAccountId('');
    setDepNote('');
  };

  const handleSaveDeposit = async (e: FormEvent) => {
    e.preventDefault();
    if (!depositGoal || submitting) return;
    const amount = Number(depAmount) || 0;
    if (amount <= 0) {
      showToast('Nominal setoran harus lebih dari Rp 0.', 'error');
      return;
    }
    const sourceAcc = activeAccounts.find((a) => a.id === depSourceAccountId);

    setSubmitting(true);
    try {
      await addGoalDeposit(depositGoal, {
        amount,
        depositDate: depDate,
        sourceAccountId: depSourceAccountId || undefined,
        sourceAccountName: sourceAcc?.name,
        note: depNote || undefined,
      });
      showToast(
        depSourceAccountId
          ? `Setoran ${formatIDR(amount)} dicatat & ditransfer ke ${depositGoal.linkedAccountName}.`
          : `Setoran ${formatIDR(amount)} ditambahkan ke "${depositGoal.name}".`,
        'success'
      );
      const goalId = depositGoal.id;
      const reachedTarget =
        depositGoal.currentAmount < depositGoal.targetAmount &&
        depositGoal.currentAmount + amount >= depositGoal.targetAmount;
      if (reachedTarget) {
        setCelebrateGoalId(goalId);
      }
      setDepositGoal(null);
      if (expandedGoalIds[goalId] || depositsByGoal[goalId]) {
        void loadDeposits(goalId);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mencatat setoran.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleArchiveGoal = async (goal: SavingsGoal) => {
    if (submitting) return;
    const nextStatus: GoalStatus =
      goal.status === 'ARCHIVED'
        ? goal.currentAmount >= goal.targetAmount
          ? 'COMPLETED'
          : 'ACTIVE'
        : 'ARCHIVED';
    setSubmitting(true);
    try {
      await editGoal(goal, { status: nextStatus });
      showToast(
        nextStatus === 'ARCHIVED'
          ? `Target "${goal.name}" diarsipkan.`
          : `Target "${goal.name}" diaktifkan kembali.`,
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui status target.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteGoal = async () => {
    if (!deleteGoalTarget || submitting) return;
    setSubmitting(true);
    try {
      await removeGoal(deleteGoalTarget);
      showToast(`Target "${deleteGoalTarget.name}" telah dihapus.`, 'success');
      setDeleteGoalTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus target.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteDeposit = async () => {
    if (!deleteDepositTarget || submitting) return;
    const { goal, deposit } = deleteDepositTarget;
    setSubmitting(true);
    try {
      await removeGoalDeposit(goal, deposit);
      showToast('Setoran berhasil dibatalkan.', 'success');
      setDeleteDepositTarget(null);
      void loadDeposits(goal.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membatalkan setoran.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const modalEtaPreview = useMemo(() => {
    const targetAmt = Number(formTargetAmount) || 0;
    const currentAmt = editingGoal ? editingGoal.currentAmount : Number(formCurrentAmount) || 0;
    const monthlyPlan = Number(formMonthlyPlan) || 0;
    if (targetAmt <= 0 || monthlyPlan <= 0) return null;
    return calculateSavingsGoalStats({
      targetAmount: targetAmt,
      currentAmount: currentAmt,
      monthlyPlanAmount: monthlyPlan,
      todayISO,
    });
  }, [formTargetAmount, formCurrentAmount, formMonthlyPlan, editingGoal, todayISO]);

  const depositModalStats = useMemo(() => {
    if (!depositGoal) return null;
    return calculateSavingsGoalStats({
      targetAmount: depositGoal.targetAmount,
      currentAmount: depositGoal.currentAmount,
      monthlyPlanAmount: depositGoal.monthlyPlanAmount,
      todayISO,
    });
  }, [depositGoal, todayISO]);

  return (
    <div className="space-y-6 sm:space-y-7">
      <PageHeader
        title="Target Tabungan"
        subtitle="Pantau progres tabungan keluarga & pribadi dengan lokasi dana yang transparan"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setShowHowItWorks((v) => !v)}
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              Cara Kerja
            </Button>
            {canManageFinance && (
              <Button type="button" variant="teal" size="md" onClick={openCreateModal}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Tambah Target
              </Button>
            )}
          </div>
        }
      />

      {/* Rencana Section Switcher */}
      {onNavigate && (
        <nav
          aria-label="Navigasi bagian Rencana"
          className="flex items-center gap-1.5 rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-2)] p-1.5 overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            onClick={() => onNavigate('budgets')}
            className="fh-press min-h-[48px] px-3.5 rounded-[12px] inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer"
          >
            <PieChart className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Anggaran &amp; Smart Budget</span>
          </button>
          <button
            type="button"
            aria-current="page"
            className="min-h-[48px] px-3.5 rounded-[12px] inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 bg-[var(--fh-teal)] text-white dark:text-[#0A1020] cursor-default"
          >
            <Target className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Target Tabungan</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('bills')}
            className="fh-press min-h-[48px] px-3.5 rounded-[12px] inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer"
          >
            <Repeat className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Transaksi Berulang</span>
          </button>
        </nav>
      )}

      {/* Collapsible Cara Kerja Guide */}
      {showHowItWorks && (
        <SurfaceCard className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
                Bagaimana Target Tabungan Bekerja?
              </h2>
              <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)]">
                Pilih lokasi penyimpanan dana agar pencatatan target tetap jujur terhadap total aset
                Anda:
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHowItWorks(false)}
              className="min-h-[48px] px-3 rounded-[12px] text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
            >
              Tutup
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-1">
              <p className="font-bold text-[var(--fh-text)] flex items-center gap-1.5">
                <Wallet className="h-4 w-4 text-[var(--fh-accent)]" aria-hidden="true" />
                Dompet di Finance Hub
              </p>
              <p className="text-[var(--fh-text-secondary)] leading-relaxed">
                Dana disimpan di salah satu rekening/e-wallet yang terdaftar di aplikasi. Saat
                menyetor dari akun lain, sistem dapat otomatis mencatat Transfer internal agar saldo
                kedua akun tetap akurat.
              </p>
            </div>
            <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-1">
              <p className="font-bold text-[var(--fh-text)] flex items-center gap-1.5">
                <Building2 className="h-4 w-4 text-[var(--fh-amber)]" aria-hidden="true" />
                Di luar App / Rekening Terpisah
              </p>
              <p className="text-[var(--fh-text-secondary)] leading-relaxed">
                Dana berada di rekening terpisah, deposito, emas, atau reksadana di luar Finance
                Hub. Setoran hanya memperbarui progres target tanpa mengubah saldo dompet aktif.
              </p>
            </div>
          </div>
        </SurfaceCard>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile
          label="Total Terkumpul"
          value={formatIDR(summary.totalSaved)}
          tone="positive"
          caption="Target aktif & tercapai"
          icon={<Sparkles className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatTile
          label="Total Target"
          value={formatIDR(summary.totalTarget)}
          tone="electric"
          caption="Akumulasi rencana dana"
          icon={<Target className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatTile
          label="Target Aktif"
          value={`${summary.activeCount} target`}
          tone="default"
          caption={`${summary.completedCount} sudah tercapai`}
          icon={<CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />}
        />
        <StatTile
          label="Progres Keseluruhan"
          value={`${summary.overallPct}%`}
          tone={summary.overallPct >= 80 ? 'positive' : 'warning'}
          caption="Rata-rata pencapaian"
          icon={<Wallet className="h-4 w-4" strokeWidth={1.75} />}
        />
      </div>

      {/* Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Filter status target tabungan"
          options={FILTER_OPTIONS}
          value={filterTab}
          onChange={setFilterTab}
        />
        <p className="text-xs text-[var(--fh-text-secondary)]">
          Menampilkan{' '}
          <strong className="text-[var(--fh-text)] tabular-nums-strict">
            {filteredGoals.length}
          </strong>{' '}
          target
        </p>
      </div>

      {/* Goal Cards Grid */}
      {filteredGoals.length === 0 ? (
        <SurfaceCard>
          <EmptyState
            illustration={<GoalEmptySvg />}
            title={
              filterTab === 'ACTIVE'
                ? 'Belum ada target tabungan aktif'
                : 'Tidak ada target pada kategori ini'
            }
            description="Buat target Dana Darurat, Liburan, Rumah, atau rencana tabungan pribadi agar setiap setoran terpantau jelas."
            action={
              canManageFinance && filterTab === 'ACTIVE' ? (
                <Button type="button" variant="teal" size="md" onClick={openCreateModal}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Buat Target Pertama
                </Button>
              ) : undefined
            }
          />
        </SurfaceCard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredGoals.map((goal) => {
            const stats = calculateSavingsGoalStats({
              targetAmount: goal.targetAmount,
              currentAmount: goal.currentAmount,
              monthlyPlanAmount: goal.monthlyPlanAmount,
              todayISO,
            });
            const ringTone =
              goal.status === 'ARCHIVED'
                ? 'neutral'
                : stats.isCompleted
                  ? 'mint'
                  : stats.rawPct >= 60
                    ? 'teal'
                    : 'amber';
            const isExpanded = Boolean(expandedGoalIds[goal.id]);
            const deposits = depositsByGoal[goal.id] ?? [];
            const isLoadingDep = Boolean(loadingDeposits[goal.id]);

            return (
              <SurfaceCard key={goal.id} className="relative overflow-hidden space-y-4">
                <ConfettiBurst
                  active={celebrateGoalId === goal.id}
                  onComplete={() => setCelebrateGoalId(null)}
                />
                {/* Header & Quick Actions */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      style={{
                        backgroundColor: `${goal.color || '#047857'}1F`,
                        color: goal.color || '#047857',
                        borderColor: `${goal.color || '#047857'}40`,
                      }}
                      className="h-12 w-12 rounded-full border flex items-center justify-center shrink-0"
                    >
                      {renderGoalIcon(goal.iconKey, 'h-5 w-5')}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold text-[var(--fh-text)] break-words">
                          {goal.name}
                        </h3>
                        <StatusLabel
                          tone={
                            goal.status === 'COMPLETED' || stats.isCompleted
                              ? 'mint'
                              : goal.status === 'ARCHIVED'
                                ? 'neutral'
                                : 'electric'
                          }
                          label={
                            goal.status === 'ARCHIVED'
                              ? 'Diarsipkan'
                              : stats.isCompleted
                                ? 'Tercapai'
                                : 'Aktif'
                          }
                        />
                      </div>
                      {goal.note && (
                        <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)] break-words">
                          {goal.note}
                        </p>
                      )}
                    </div>
                  </div>

                  {canManageFinance && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(goal)}
                        aria-label={`Edit target ${goal.name}`}
                        className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleToggleArchiveGoal(goal)}
                        aria-label={
                          goal.status === 'ARCHIVED'
                            ? `Aktifkan target ${goal.name}`
                            : `Arsipkan target ${goal.name}`
                        }
                        className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-amber)] hover:bg-[var(--fh-amber-soft)] cursor-pointer"
                      >
                        {goal.status === 'ARCHIVED' ? (
                          <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Archive className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteGoalTarget(goal)}
                        aria-label={`Hapus target ${goal.name}`}
                        className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Storage Location Strip */}
                <div className="rounded-[12px] border border-dashed border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3.5 py-2.5">
                  <p className="text-xs font-semibold text-[var(--fh-text-muted)] mb-1">
                    Lokasi simpan dana
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--fh-text)]">
                      {goal.storageMode === 'WALLET' ? (
                        <>
                          <Wallet className="h-4 w-4 text-[var(--fh-accent)]" aria-hidden="true" />
                          <span>Dompet di App · {goal.linkedAccountName || 'Akun Terhubung'}</span>
                        </>
                      ) : (
                        <>
                          <Building2
                            className="h-4 w-4 text-[var(--fh-amber)]"
                            aria-hidden="true"
                          />
                          <span>Di luar App / Rekening Terpisah</span>
                        </>
                      )}
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        goal.storageMode === 'WALLET'
                          ? 'text-[var(--fh-accent)]'
                          : 'text-[var(--fh-mint)]'
                      }`}
                    >
                      {goal.storageMode === 'WALLET'
                        ? 'Saldo akun terhubung'
                        : 'Pencatatan terpisah'}
                    </span>
                  </div>
                </div>

                {/* Main Progress Ring & Figures */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex justify-center sm:justify-start">
                    <ProgressRing
                      progress={stats.pct}
                      size={98}
                      strokeWidth={8}
                      tone={ringTone}
                      ariaLabel={`Progres ${goal.name} ${stats.rawPct}%`}
                    >
                      <span style={{ color: goal.color || '#047857' }} aria-hidden="true">
                        {renderGoalIcon(goal.iconKey, 'h-4 w-4')}
                      </span>
                      <span className="mt-0.5 font-mono text-sm font-bold tabular-nums-strict text-[var(--fh-text)]">
                        {stats.rawPct}%
                      </span>
                    </ProgressRing>
                  </div>

                  <div className="flex-1 min-w-0 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--fh-text-secondary)]">Terkumpul</span>
                      <span className="font-mono font-bold text-sm text-[var(--fh-mint)] tabular-nums-strict">
                        {formatIDR(stats.currentAmount)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--fh-text-secondary)]">Target</span>
                      <span className="font-mono font-semibold text-[var(--fh-text)] tabular-nums-strict">
                        {formatIDR(stats.targetAmount)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--fh-border)]">
                      <span className="text-[var(--fh-text-secondary)]">Kurang</span>
                      <span className="font-mono font-semibold text-[var(--fh-text)] tabular-nums-strict">
                        {stats.remainingAmount === 0 ? 'Lunas!' : formatIDR(stats.remainingAmount)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Rounded linear progress bar */}
                <ProgressBar
                  progress={stats.pct}
                  tone={stats.isCompleted ? 'mint' : stats.rawPct >= 60 ? 'teal' : 'amber'}
                  size="md"
                  label={`Progres ${goal.name}`}
                />

                {/* ETA / Plan Strip */}
                <div className="rounded-[12px] bg-[var(--fh-surface-1)] border border-[var(--fh-border)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fh-text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar
                      className="h-4 w-4 text-[var(--fh-accent)] shrink-0"
                      aria-hidden="true"
                    />
                    {stats.isCompleted ? (
                      <span className="font-semibold text-[var(--fh-mint)]">
                        Target tabungan telah tercapai!
                      </span>
                    ) : stats.estimatedCompletionLabel ? (
                      <span>
                        Estimasi tercapai:{' '}
                        <strong className="text-[var(--fh-text)]">
                          {stats.estimatedCompletionLabel}
                        </strong>{' '}
                        ({stats.estimatedMonthsLeft} bln lagi)
                      </span>
                    ) : (
                      <span>
                        Atur rencana setoran bulanan untuk melihat estimasi tanggal tercapai.
                      </span>
                    )}
                  </span>
                  {goal.monthlyPlanAmount > 0 && (
                    <span className="font-mono font-semibold tabular-nums-strict text-[var(--fh-text)]">
                      Rencana {formatCompactIDR(goal.monthlyPlanAmount)}/bln
                    </span>
                  )}
                </div>

                {/* Primary CTA */}
                {canManageFinance && goal.status !== 'ARCHIVED' && (
                  <Button
                    type="button"
                    variant="teal"
                    size="md"
                    className="w-full"
                    onClick={() => openDepositModal(goal)}
                  >
                    <Banknote className="h-4 w-4" aria-hidden="true" />
                    Tambah Setoran
                  </Button>
                )}

                {/* Collapsible Lintasan Tabungan */}
                <div className="pt-2 border-t border-[var(--fh-border)]">
                  <button
                    type="button"
                    onClick={() => handleToggleDeposits(goal.id)}
                    aria-expanded={isExpanded}
                    className="w-full min-h-[48px] flex items-center justify-between text-xs font-semibold text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] cursor-pointer rounded-[12px]"
                  >
                    <span>Lintasan Tabungan ({goal.depositCount || deposits.length})</span>
                    {isExpanded ? (
                      <ChevronUp
                        className="h-4 w-4 text-[var(--fh-text-muted)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronDown
                        className="h-4 w-4 text-[var(--fh-text-muted)]"
                        aria-hidden="true"
                      />
                    )}
                  </button>

                  {isExpanded && (
                    <div className="mt-2 space-y-2">
                      {isLoadingDep ? (
                        <div className="space-y-2 py-1" aria-label="Memuat riwayat setoran">
                          <div className="fh-skeleton h-11 w-full rounded-[12px]" />
                          <div className="fh-skeleton h-11 w-full rounded-[12px]" />
                        </div>
                      ) : deposits.length === 0 ? (
                        <p className="text-xs text-[var(--fh-text-secondary)] py-2">
                          Belum ada catatan setoran untuk target ini.
                        </p>
                      ) : (
                        <div className="divide-y divide-[var(--fh-border)] rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-3">
                          {deposits.map((dep) => (
                            <div
                              key={dep.id}
                              className="py-2.5 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-[var(--fh-text)] break-words">
                                  {dep.note || 'Setoran tabungan'}
                                </p>
                                <p className="text-xs text-[var(--fh-text-secondary)]">
                                  {formatDateID(dep.depositDate)}
                                  {dep.sourceAccountName ? ` · dari ${dep.sourceAccountName}` : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="font-mono font-bold text-[var(--fh-mint)] tabular-nums-strict">
                                  +{formatIDR(dep.amount)}
                                </span>
                                {canManageFinance && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteDepositTarget({ goal, deposit: dep })}
                                    aria-label={`Hapus setoran ${formatIDR(dep.amount)}`}
                                    className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-secondary)] hover:text-[var(--fh-coral)] hover:bg-[var(--fh-coral-soft)] cursor-pointer"
                                  >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      )}

      {/* Create / Edit Goal Modal */}
      <ModalShell
        open={goalModalOpen}
        onClose={() => setGoalModalOpen(false)}
        title={editingGoal ? `Edit Target · ${editingGoal.name}` : 'Tambah Target Tabungan'}
        subtitle="Tentukan tujuan, nominal target, dan tempat dana disimpan"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveGoal} className="space-y-4">
          <div>
            <label
              htmlFor="goal-form-name"
              className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
            >
              Nama Target
            </label>
            <input
              id="goal-form-name"
              type="text"
              required
              maxLength={80}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="Contoh: Dana Darurat / Liburan Jepang"
              className={FH_INPUT_CLASS}
            />
          </div>

          {/* Icon & Color pickers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <p className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5">
                Ikon Target
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {ICON_OPTIONS.map((opt) => {
                  const IconComp = opt.Icon;
                  const active = formIconKey === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setFormIconKey(opt.key)}
                      aria-label={opt.label}
                      title={opt.label}
                      className={`min-h-[48px] rounded-[12px] border flex items-center justify-center cursor-pointer transition-colors ${
                        active
                          ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]'
                          : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                      }`}
                    >
                      <IconComp className="h-4 w-4" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5">
                Warna Aksen
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {COLOR_SWATCHES.map((swatch) => {
                  const active = formColor === swatch;
                  return (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => setFormColor(swatch)}
                      aria-label={`Pilih warna ${swatch}`}
                      style={{ backgroundColor: swatch }}
                      className={`min-h-[48px] min-w-[48px] rounded-[12px] cursor-pointer transition-transform ${
                        active
                          ? 'ring-2 ring-[var(--fh-accent)] ring-offset-2'
                          : 'opacity-85 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="goal-form-target"
                  className="block text-xs font-semibold text-[var(--fh-text-secondary)]"
                >
                  Target Dana (IDR)
                </label>
                {Number(formTargetAmount) > 0 && (
                  <span className="text-xs font-mono font-semibold text-[var(--fh-mint)] tabular-nums-strict">
                    {formatCompactIDR(Number(formTargetAmount))}
                  </span>
                )}
              </div>
              <CurrencyInput
                id="goal-form-target"
                required
                value={formTargetAmount}
                onValueChange={setFormTargetAmount}
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[5_000_000, 10_000_000, 25_000_000, 50_000_000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setFormTargetAmount(String(preset))}
                    className="min-h-[48px] rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-3 text-xs font-mono font-semibold text-[var(--fh-text-secondary)] hover:border-[var(--fh-border-strong)] cursor-pointer tabular-nums-strict"
                  >
                    {formatCompactIDR(preset)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="goal-form-current"
                  className="block text-xs font-semibold text-[var(--fh-text-secondary)]"
                >
                  {editingGoal ? 'Terkumpul Saat Ini (IDR)' : 'Saldo Awal Terkumpul (IDR)'}
                </label>
                {Number(formCurrentAmount) > 0 && (
                  <span className="text-xs font-mono font-semibold text-[var(--fh-accent)] tabular-nums-strict">
                    {formatCompactIDR(Number(formCurrentAmount))}
                  </span>
                )}
              </div>
              <CurrencyInput
                id="goal-form-current"
                emptyWhenZero={false}
                value={formCurrentAmount}
                onValueChange={setFormCurrentAmount}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="goal-form-monthly"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
              >
                Rencana Setoran Bulanan (Opsional)
              </label>
              <CurrencyInput
                id="goal-form-monthly"
                value={formMonthlyPlan}
                onValueChange={setFormMonthlyPlan}
                placeholder="Rp 1.000.000"
              />
            </div>

            <div>
              <label
                htmlFor="goal-form-date"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
              >
                Batas Tanggal Target (Opsional)
              </label>
              <input
                id="goal-form-date"
                type="date"
                value={formTargetDate}
                onChange={(e) => setFormTargetDate(e.target.value)}
                className={FH_INPUT_CLASS}
              />
            </div>
          </div>

          {modalEtaPreview?.estimatedCompletionLabel && (
            <div className="rounded-[12px] border border-emerald-500/25 bg-[var(--fh-mint-soft)] px-3.5 py-2.5 text-xs text-[var(--fh-mint)]">
              Perkiraan tercapai: <strong>{modalEtaPreview.estimatedCompletionLabel}</strong> (
              {modalEtaPreview.estimatedMonthsLeft} bulan lagi)
            </div>
          )}

          {/* Storage Mode Selector */}
          <div className="space-y-2.5">
            <p className="block text-xs font-semibold text-[var(--fh-text-secondary)]">
              Uangnya disimpan di mana?
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setFormStorageMode('WALLET')}
                className={`min-h-[48px] rounded-[16px] border p-3.5 text-left transition-all cursor-pointer ${
                  formStorageMode === 'WALLET'
                    ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]'
                }`}
              >
                <p className="text-xs font-bold text-[var(--fh-text)] flex items-center gap-1.5">
                  <Wallet className="h-4 w-4 text-[var(--fh-accent)]" aria-hidden="true" />
                  Dompet di Finance Hub
                </p>
                <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)]">
                  Hubungkan ke rekening/e-wallet di aplikasi
                </p>
              </button>

              <button
                type="button"
                onClick={() => setFormStorageMode('EXTERNAL')}
                className={`min-h-[48px] rounded-[16px] border p-3.5 text-left transition-all cursor-pointer ${
                  formStorageMode === 'EXTERNAL'
                    ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]'
                }`}
              >
                <p className="text-xs font-bold text-[var(--fh-text)] flex items-center gap-1.5">
                  <Building2 className="h-4 w-4 text-[var(--fh-amber)]" aria-hidden="true" />
                  Di luar App / Rekening Terpisah
                </p>
                <p className="mt-0.5 text-xs text-[var(--fh-text-secondary)]">
                  Rekening terpisah, emas, deposito, atau reksadana
                </p>
              </button>
            </div>

            {formStorageMode === 'WALLET' && (
              <div>
                {activeAccounts.length === 0 ? (
                  <div className="rounded-[12px] border border-amber-500/30 bg-[var(--fh-amber-soft)] px-3.5 py-2.5 text-xs text-[var(--fh-amber)] flex items-center justify-between gap-2">
                    <span>Belum ada akun aktif di ruang kerja ini.</span>
                    {onNavigateAccounts && (
                      <button
                        type="button"
                        onClick={() => {
                          setGoalModalOpen(false);
                          onNavigateAccounts();
                        }}
                        className="min-h-[48px] px-2 font-bold underline cursor-pointer shrink-0"
                      >
                        Buat Akun
                      </button>
                    )}
                  </div>
                ) : (
                  <select
                    required
                    aria-label="Pilih rekening penyimpan"
                    value={formLinkedAccountId}
                    onChange={(e) => setFormLinkedAccountId(e.target.value)}
                    className={FH_SELECT_CLASS}
                  >
                    <option value="">Pilih dompet/rekening penyimpan</option>
                    {activeAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({formatIDR(acc.currentBalance)})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="goal-form-note"
              className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
            >
              Catatan (Opsional)
            </label>
            <input
              id="goal-form-note"
              type="text"
              maxLength={240}
              value={formNote}
              onChange={(e) => setFormNote(e.target.value)}
              placeholder="Contoh: Minimal 6x pengeluaran bulanan"
              className={FH_INPUT_CLASS}
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setGoalModalOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" variant="teal" size="md" disabled={submitting}>
              {submitting ? 'Menyimpan...' : editingGoal ? 'Simpan Perubahan' : 'Buat Target'}
            </Button>
          </div>
        </form>
      </ModalShell>

      {/* Add Deposit Modal */}
      <ModalShell
        open={Boolean(depositGoal)}
        onClose={() => setDepositGoal(null)}
        title="Tambah Setoran"
        maxWidth="sm"
      >
        {depositGoal && depositModalStats && (
          <form onSubmit={handleSaveDeposit} className="space-y-4">
            <div className="rounded-[16px] border border-emerald-500/25 bg-[var(--fh-mint-soft)] px-4 py-3 flex items-center gap-3">
              <div
                style={{
                  backgroundColor: `${depositGoal.color || '#047857'}25`,
                  color: depositGoal.color || '#047857',
                }}
                className="h-12 w-12 rounded-full flex items-center justify-center shrink-0"
              >
                {renderGoalIcon(depositGoal.iconKey, 'h-5 w-5')}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--fh-text-secondary)]">Setor ke</p>
                <p className="text-sm font-bold text-[var(--fh-text)] truncate">
                  {depositGoal.name}
                </p>
                <p className="text-xs font-mono font-semibold tabular-nums-strict text-[var(--fh-mint)]">
                  {formatIDR(depositGoal.currentAmount)} / {formatIDR(depositGoal.targetAmount)}
                </p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="dep-amount"
                  className="block text-xs font-semibold text-[var(--fh-text-secondary)]"
                >
                  Jumlah Setoran (IDR)
                </label>
                {Number(depAmount) > 0 && (
                  <span className="text-xs font-mono font-semibold text-[var(--fh-mint)] tabular-nums-strict">
                    {formatCompactIDR(Number(depAmount))}
                  </span>
                )}
              </div>
              <CurrencyInput
                id="dep-amount"
                required
                value={depAmount}
                onValueChange={setDepAmount}
                placeholder="Rp 500.000"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[100_000, 500_000, 1_000_000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDepAmount(String(preset))}
                    className="min-h-[48px] rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-3 text-xs font-mono font-semibold text-[var(--fh-text-secondary)] hover:border-[var(--fh-border-strong)] cursor-pointer tabular-nums-strict"
                  >
                    +{formatCompactIDR(preset)}
                  </button>
                ))}
                {depositModalStats.remainingAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => setDepAmount(String(depositModalStats.remainingAmount))}
                    className="min-h-[48px] rounded-[12px] border border-emerald-500/35 bg-[var(--fh-mint-soft)] px-3 text-xs font-semibold text-[var(--fh-mint)] cursor-pointer"
                  >
                    Lunasi Sisa
                  </button>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="dep-date"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
              >
                Tanggal Setoran
              </label>
              <input
                id="dep-date"
                type="date"
                required
                value={depDate}
                onChange={(e) => setDepDate(e.target.value)}
                className={FH_INPUT_CLASS}
              />
            </div>

            {depositGoal.storageMode === 'WALLET' && depositGoal.linkedAccountId && (
              <div>
                <label
                  htmlFor="dep-source-account"
                  className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
                >
                  Ambil dana dari akun (Opsional)
                </label>
                <select
                  id="dep-source-account"
                  value={depSourceAccountId}
                  onChange={(e) => setDepSourceAccountId(e.target.value)}
                  className={FH_SELECT_CLASS}
                >
                  <option value="">Catat progres saja (tanpa mutasi transfer)</option>
                  {activeAccounts
                    .filter((a) => a.id !== depositGoal.linkedAccountId)
                    .map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        Transfer dari {acc.name} ({formatCompactIDR(acc.currentBalance)})
                      </option>
                    ))}
                </select>
                {depSourceAccountId && (
                  <p className="mt-1 text-xs text-[var(--fh-accent)]">
                    Otomatis membuat transaksi Transfer ke {depositGoal.linkedAccountName}.
                  </p>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="dep-note"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1.5"
              >
                Catatan (Opsional)
              </label>
              <input
                id="dep-note"
                type="text"
                maxLength={240}
                value={depNote}
                onChange={(e) => setDepNote(e.target.value)}
                placeholder="Contoh: Tabungan bulanan / bonus"
                className={FH_INPUT_CLASS}
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setDepositGoal(null)}
              >
                Batal
              </Button>
              <Button type="submit" variant="teal" size="md" disabled={submitting}>
                {submitting ? 'Menyimpan...' : 'Simpan Setoran'}
              </Button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Delete Goal Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteGoalTarget)}
        title="Hapus Target Tabungan?"
        description={
          deleteGoalTarget
            ? `Target "${deleteGoalTarget.name}" beserta seluruh riwayat setorannya akan dihapus permanen. Saldo rekening/dompet utama Anda di Finance Hub tidak berubah.`
            : ''
        }
        confirmLabel="Ya, Hapus Target"
        cancelLabel="Batal"
        variant="danger"
        loading={submitting}
        onCancel={() => setDeleteGoalTarget(null)}
        onConfirm={handleConfirmDeleteGoal}
      />

      {/* Delete Deposit Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteDepositTarget)}
        title="Batalkan Setoran Ini?"
        description={
          deleteDepositTarget
            ? `Setoran sebesar ${formatIDR(deleteDepositTarget.deposit.amount)} akan dihapus dari target "${deleteDepositTarget.goal.name}"${
                deleteDepositTarget.deposit.transactionId
                  ? ' dan mutasi transfer antar akun terkait akan dibalik.'
                  : '.'
              }`
            : ''
        }
        confirmLabel="Ya, Batalkan"
        cancelLabel="Tutup"
        variant="danger"
        loading={submitting}
        onCancel={() => setDeleteDepositTarget(null)}
        onConfirm={handleConfirmDeleteDeposit}
      />
    </div>
  );
}
