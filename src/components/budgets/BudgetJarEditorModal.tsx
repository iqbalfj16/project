import { useMemo, useState, type FormEvent } from 'react';
import { EyeOff, Pencil, Plus, RotateCcw, Tag, Trash2 } from 'lucide-react';
import type { AppPage, Category, SmartBudgetJar, SmartBudgetSettings } from '../../types/finance';
import { buildSmartBudgetPlan, suggestCategoryJar } from '../../utils/budgetTools';
import { formatCompactIDR } from '../../utils/formatters';
import {
  Button,
  CurrencyInput,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
} from '../ui/DesignSystem';

export interface JarTabConfig {
  id: SmartBudgetJar;
  label: string;
  shortDesc: string;
  accentText: string;
  activeBorder: string;
}

interface BudgetJarEditorModalProps {
  open: boolean;
  onClose: () => void;
  jarTabs: readonly JarTabConfig[];
  jarEditorTab: SmartBudgetJar;
  onChangeTab: (tab: SmartBudgetJar) => void;
  allCategories: Category[];
  expenseCategories: Category[];
  jarDraftMap: Record<string, SmartBudgetJar>;
  onChangeCategoryJar: (categoryId: string, jar: SmartBudgetJar) => void;
  jarDraftOverrides: Record<string, number>;
  onChangeCategoryOverride: (categoryId: string, amount: number | undefined) => void;
  jarDraftDisabledIds: string[];
  onToggleCategoryEnabled: (categoryId: string) => void;
  jarDraftPlanPreview: ReturnType<typeof buildSmartBudgetPlan>;
  jarDraftSalary: string;
  onChangeSalary: (value: string) => void;
  jarDraftNeedsPct: number;
  jarDraftWantsPct: number;
  jarDraftSavingsPct: number;
  onChangeRatio: (field: 'NEEDS' | 'WANTS' | 'SAVINGS', rawVal: string) => void;
  smartBudgetSettings: SmartBudgetSettings | null;
  onNavigate?: (page: AppPage) => void;
  canManageFinance: boolean;
  jarSyncMonthlyBudgets: boolean;
  onChangeSyncMonthlyBudgets: (sync: boolean) => void;
  onAddCategoryToJar: (payload: {
    name: string;
    jar: SmartBudgetJar;
    initialAmount?: number;
    existingCategory?: Category;
  }) => Promise<void>;
  onRenameCategoryInJar: (cat: Category, nextName: string) => Promise<void>;
  onDeactivateCategoryInJar: (cat: Category) => Promise<void>;
  onDeleteCategoryPermanent: (cat: Category) => void;
  saving: boolean;
  onSubmit: (e: FormEvent) => void;
  onOpenWizard: () => void;
}

export function BudgetJarEditorModal({
  open,
  onClose,
  jarTabs,
  jarEditorTab,
  onChangeTab,
  allCategories,
  expenseCategories,
  jarDraftMap,
  onChangeCategoryJar,
  jarDraftOverrides,
  onChangeCategoryOverride,
  jarDraftDisabledIds,
  onToggleCategoryEnabled,
  jarDraftPlanPreview,
  jarDraftSalary,
  onChangeSalary,
  jarDraftNeedsPct,
  jarDraftWantsPct,
  jarDraftSavingsPct,
  onChangeRatio,
  smartBudgetSettings,
  onNavigate,
  canManageFinance,
  jarSyncMonthlyBudgets,
  onChangeSyncMonthlyBudgets,
  onAddCategoryToJar,
  onRenameCategoryInJar,
  onDeactivateCategoryInJar,
  onDeleteCategoryPermanent,
  saving,
  onSubmit,
  onOpenWizard,
}: BudgetJarEditorModalProps) {
  const [addPanelOpen, setAddPanelOpen] = useState(false);
  const [addTargetJar, setAddTargetJar] = useState<SmartBudgetJar>(jarEditorTab);
  const [newCatName, setNewCatName] = useState('');
  const [newCatAmount, setNewCatAmount] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatNameDraft, setEditCatNameDraft] = useState('');
  const [mutatingCat, setMutatingCat] = useState(false);

  const pickableCategories = useMemo(
    () => allCategories.filter((c) => !c.isActive || c.type === 'INCOME'),
    [allCategories]
  );

  const allocationByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of [
      ...jarDraftPlanPreview.needsAllocations,
      ...jarDraftPlanPreview.wantsAllocations,
    ]) {
      map.set(item.categoryId, item.allocatedAmount);
    }
    return map;
  }, [jarDraftPlanPreview.needsAllocations, jarDraftPlanPreview.wantsAllocations]);

  const handleOpenAddPanel = () => {
    setAddTargetJar(jarEditorTab);
    setAddPanelOpen((v) => !v);
  };

  const handleCreateNewCat = async () => {
    if (!newCatName.trim() || mutatingCat) return;
    setMutatingCat(true);
    try {
      const parsedAmt = Number(newCatAmount) || 0;
      await onAddCategoryToJar({
        name: newCatName.trim(),
        jar: addTargetJar,
        initialAmount: parsedAmt > 0 ? parsedAmt : undefined,
      });
      setNewCatName('');
      setNewCatAmount('');
    } finally {
      setMutatingCat(false);
    }
  };

  const handlePickExisting = async (cat: Category) => {
    if (mutatingCat) return;
    setMutatingCat(true);
    try {
      await onAddCategoryToJar({
        name: cat.name,
        jar: addTargetJar,
        existingCategory: cat,
      });
    } finally {
      setMutatingCat(false);
    }
  };

  const handleSaveRename = async (cat: Category) => {
    const clean = editCatNameDraft.trim();
    if (!clean || clean === cat.name || mutatingCat) return;
    setMutatingCat(true);
    try {
      await onRenameCategoryInJar(cat, clean);
    } finally {
      setMutatingCat(false);
    }
  };

  const handleDeactivate = async (cat: Category) => {
    if (mutatingCat) return;
    setMutatingCat(true);
    try {
      await onDeactivateCategoryInJar(cat);
      setEditingCatId(null);
    } finally {
      setMutatingCat(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Atur Isi & Alokasi Toples"
      subtitle="Tambah, ubah nama/nominal, atau hapus kategori tiap toples & sinkron ke Kategori Keuangan"
      maxWidth="lg"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {/* Jar Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {jarTabs.map((tab) => {
            const isSelected = jarEditorTab === tab.id;
            const count = expenseCategories.filter(
              (c) => (jarDraftMap[c.id] ?? suggestCategoryJar(c.name)) === tab.id
            ).length;
            const poolAmt =
              tab.id === 'NEEDS'
                ? jarDraftPlanPreview.needsAmount
                : tab.id === 'WANTS'
                  ? jarDraftPlanPreview.wantsAmount
                  : jarDraftPlanPreview.savingsAmount;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  onChangeTab(tab.id);
                  setAddTargetJar(tab.id);
                }}
                className={`min-h-[48px] rounded-[12px] border px-3 py-2.5 text-left transition-all cursor-pointer min-w-0 ${
                  isSelected
                    ? tab.activeBorder
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] hover:border-[var(--fh-border-strong)]'
                }`}
              >
                <p
                  className={`text-xs font-bold truncate ${isSelected ? tab.accentText : 'text-[var(--fh-text)]'}`}
                >
                  {tab.label}
                </p>
                <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums-strict text-[var(--fh-text-secondary)] truncate">
                  {formatCompactIDR(poolAmt)}
                </p>
                <p className="text-xs text-[var(--fh-text-muted)] truncate">{count} kategori</p>
              </button>
            );
          })}
        </div>

        {/* Quick Salary & Ratio Controls */}
        <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="col-span-2 sm:col-span-1">
              <label
                htmlFor="jar-editor-salary"
                className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
              >
                Gaji / Bulan (IDR)
              </label>
              <CurrencyInput
                id="jar-editor-salary"
                value={jarDraftSalary}
                emptyWhenZero={false}
                compactSize
                onValueChange={(rawStr) => onChangeSalary(rawStr)}
              />
            </div>
            <div>
              <label
                htmlFor="jar-editor-needs"
                className="block text-xs font-semibold text-[#1D4ED8] dark:text-[#60A5FA] mb-1"
              >
                % Kebutuhan
              </label>
              <input
                id="jar-editor-needs"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={jarDraftNeedsPct}
                onChange={(e) => onChangeRatio('NEEDS', e.target.value)}
                className={`${FH_INPUT_CLASS} text-xs font-mono tabular-nums-strict`}
              />
            </div>
            <div>
              <label
                htmlFor="jar-editor-wants"
                className="block text-xs font-semibold text-[var(--fh-amber)] mb-1"
              >
                % Keinginan
              </label>
              <input
                id="jar-editor-wants"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={jarDraftWantsPct}
                onChange={(e) => onChangeRatio('WANTS', e.target.value)}
                className={`${FH_INPUT_CLASS} text-xs font-mono tabular-nums-strict`}
              />
            </div>
            <div>
              <label
                htmlFor="jar-editor-savings"
                className="block text-xs font-semibold text-[var(--fh-mint)] mb-1"
              >
                % Tabungan
              </label>
              <input
                id="jar-editor-savings"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={jarDraftSavingsPct}
                onChange={(e) => onChangeRatio('SAVINGS', e.target.value)}
                className={`${FH_INPUT_CLASS} text-xs font-mono tabular-nums-strict`}
              />
            </div>
          </div>

          {jarEditorTab === 'NON_SPENDING' && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--fh-border)] text-xs">
              <div className="min-w-0">
                <span className="text-[var(--fh-text-secondary)]">
                  Target Tabungan Smart Budget:{' '}
                </span>
                <strong className="text-[var(--fh-text)]">
                  {smartBudgetSettings?.targetName || 'Dana Darurat'}
                </strong>
                {smartBudgetSettings && smartBudgetSettings.targetGoalAmount > 0 && (
                  <span className="font-mono text-[var(--fh-mint)] tabular-nums-strict">
                    {' '}
                    ({formatCompactIDR(smartBudgetSettings.targetGoalAmount)})
                  </span>
                )}
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate('goals');
                  }}
                  className="min-h-[48px] px-2 rounded-[12px] text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
                >
                  Kelola Target Tabungan →
                </button>
              )}
            </div>
          )}
        </div>

        {/* Categories inside selected jar + quick add/move/edit/delete */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-semibold text-[var(--fh-text)]">
                Isi Toples {jarTabs.find((t) => t.id === jarEditorTab)?.label}
              </span>
              <p className="text-xs text-[var(--fh-text-muted)]">
                Ketuk tombol ubah untuk ganti nama, batas nominal (Rp), pindah toples, atau hapus
              </p>
            </div>
            {canManageFinance && (
              <Button
                type="button"
                size="sm"
                variant={addPanelOpen ? 'primary' : 'secondary'}
                onClick={handleOpenAddPanel}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Tambah / Ambil Kategori
              </Button>
            )}
          </div>

          {addPanelOpen && canManageFinance && (
            <div className="rounded-[16px] border border-[var(--fh-accent)]/40 bg-[var(--fh-surface-1)] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[var(--fh-text)]">
                  Ambil dari Kategori Keuangan atau Buat Baru
                </p>
                <select
                  aria-label="Toples tujuan kategori"
                  value={addTargetJar}
                  onChange={(e) => setAddTargetJar(e.target.value as SmartBudgetJar)}
                  className={`${FH_SELECT_CLASS} w-44 text-xs`}
                >
                  <option value="NEEDS">Toples: Kebutuhan</option>
                  <option value="WANTS">Toples: Keinginan</option>
                  <option value="NON_SPENDING">Toples: Tabungan</option>
                </select>
              </div>

              {pickableCategories.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {pickableCategories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      disabled={mutatingCat}
                      onClick={() => void handlePickExisting(cat)}
                      className="min-h-[48px] inline-flex items-center gap-1.5 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-2)] px-3 text-xs font-semibold text-[var(--fh-text)] hover:border-[var(--fh-accent)] cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5 text-[var(--fh-mint)]" aria-hidden="true" />
                      <span>{cat.name}</span>
                      <span className="text-xs text-[var(--fh-text-muted)]">
                        ({!cat.isActive ? 'Nonaktif' : 'Pemasukan'})
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-[var(--fh-border)]">
                <div className="sm:col-span-5">
                  <input
                    type="text"
                    maxLength={60}
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    aria-label="Nama kategori baru untuk toples"
                    placeholder="Nama kategori baru"
                    className={`${FH_INPUT_CLASS} text-xs`}
                  />
                </div>
                <div className="sm:col-span-4">
                  <CurrencyInput
                    value={newCatAmount}
                    onValueChange={(rawStr) => setNewCatAmount(rawStr)}
                    disabled={addTargetJar === 'NON_SPENDING'}
                    compactSize
                    placeholder="Batas Rp (opsional)"
                    aria-label="Batas nominal kategori baru"
                  />
                </div>
                <div className="sm:col-span-3">
                  <Button
                    type="button"
                    size="md"
                    variant="emerald"
                    disabled={mutatingCat || !newCatName.trim()}
                    onClick={() => void handleCreateNewCat()}
                    className="w-full"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Tambah
                  </Button>
                </div>
              </div>
            </div>
          )}

          {expenseCategories.length === 0 ? (
            <p className="text-xs text-[var(--fh-text-muted)] py-4 text-center">
              Belum ada kategori pengeluaran aktif. Tambahkan kategori terlebih dahulu.
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {[...expenseCategories]
                .sort((a, b) => {
                  const aInTab =
                    (jarDraftMap[a.id] ?? suggestCategoryJar(a.name)) === jarEditorTab ? 0 : 1;
                  const bInTab =
                    (jarDraftMap[b.id] ?? suggestCategoryJar(b.name)) === jarEditorTab ? 0 : 1;
                  return aInTab - bInTab || a.name.localeCompare(b.name);
                })
                .map((cat) => {
                  const currentJar = jarDraftMap[cat.id] ?? suggestCategoryJar(cat.name);
                  const inActiveTab = currentJar === jarEditorTab;
                  const isDisabled = jarDraftDisabledIds.includes(cat.id);
                  const isEditingThis = editingCatId === cat.id;
                  const estimatedLimit = allocationByCategory.get(cat.id) ?? 0;
                  const effectiveAmount =
                    jarDraftOverrides[cat.id] !== undefined
                      ? jarDraftOverrides[cat.id]
                      : estimatedLimit;

                  return (
                    <div
                      key={cat.id}
                      className={`rounded-[16px] border px-3 py-2.5 space-y-2.5 ${
                        inActiveTab
                          ? 'border-[var(--fh-accent)]/40 bg-[var(--fh-accent-soft)]'
                          : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] opacity-85'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            style={{
                              backgroundColor: `${cat.color || '#1D4ED8'}20`,
                              borderColor: `${cat.color || '#1D4ED8'}45`,
                              color: cat.color || '#1D4ED8',
                            }}
                            className="h-10 w-10 rounded-[12px] border flex items-center justify-center shrink-0"
                            aria-hidden="true"
                          >
                            <Tag className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-semibold truncate ${
                                isDisabled
                                  ? 'text-[var(--fh-text-muted)] line-through'
                                  : 'text-[var(--fh-text)]'
                              }`}
                            >
                              {cat.name}
                            </p>
                            <p className="text-xs font-mono text-[var(--fh-text-secondary)] truncate tabular-nums-strict">
                              {currentJar === 'NON_SPENDING'
                                ? 'Pos Non-Belanja / Tabungan'
                                : isDisabled
                                  ? 'Dikeluarkan dari hitungan'
                                  : `${
                                      jarDraftOverrides[cat.id] !== undefined
                                        ? 'Batas khusus'
                                        : 'Saran batas'
                                    }: ${formatCompactIDR(estimatedLimit)}/bln`}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {(
                            [
                              { id: 'NEEDS', label: 'Kebutuhan' },
                              { id: 'WANTS', label: 'Keinginan' },
                              { id: 'NON_SPENDING', label: 'Tabungan' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => onChangeCategoryJar(cat.id, opt.id)}
                              aria-label={`Pindahkan ${cat.name} ke toples ${opt.label}`}
                              className={`min-h-[48px] px-2.5 rounded-[12px] text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                                currentJar === opt.id
                                  ? opt.id === 'NEEDS'
                                    ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020] border-transparent'
                                    : opt.id === 'WANTS'
                                      ? 'bg-[#B45309] text-white dark:bg-[#FBBF24] dark:text-[#0A1020] border-transparent'
                                      : 'bg-[#047857] text-white dark:bg-[#34D399] dark:text-[#0A1020] border-transparent'
                                  : 'bg-[var(--fh-surface-2)] text-[var(--fh-text-secondary)] border-[var(--fh-border)] hover:border-[var(--fh-border-strong)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingThis) {
                                setEditingCatId(null);
                              } else {
                                setEditingCatId(cat.id);
                                setEditCatNameDraft(cat.name);
                              }
                            }}
                            aria-label={`Ubah atau hapus ${cat.name}`}
                            title="Ubah nama, batas nominal, atau hapus"
                            className={`min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border cursor-pointer ${
                              isEditingThis
                                ? 'bg-[var(--fh-surface-3)] border-[var(--fh-accent)] text-[var(--fh-accent)]'
                                : 'bg-[var(--fh-surface-2)] border-[var(--fh-border)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)]'
                            }`}
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {isEditingThis && (
                        <div className="rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-2)] p-3 space-y-2.5">
                          {canManageFinance && (
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="text"
                                maxLength={60}
                                value={editCatNameDraft}
                                onChange={(e) => setEditCatNameDraft(e.target.value)}
                                aria-label={`Ubah nama kategori ${cat.name}`}
                                className={`${FH_INPUT_CLASS} flex-1 text-xs`}
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={
                                  mutatingCat ||
                                  !editCatNameDraft.trim() ||
                                  editCatNameDraft.trim() === cat.name
                                }
                                onClick={() => void handleSaveRename(cat)}
                              >
                                Simpan Nama
                              </Button>
                            </div>
                          )}

                          {currentJar !== 'NON_SPENDING' && (
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                              <div className="flex-1">
                                <label
                                  htmlFor={`jar-modal-limit-${cat.id}`}
                                  className="block text-xs font-semibold text-[var(--fh-text-secondary)] mb-1"
                                >
                                  Batas Nominal / Bulan (IDR)
                                </label>
                                <CurrencyInput
                                  id={`jar-modal-limit-${cat.id}`}
                                  value={effectiveAmount}
                                  disabled={isDisabled}
                                  emptyWhenZero={false}
                                  compactSize
                                  onValueChange={(_, numVal) =>
                                    onChangeCategoryOverride(cat.id, numVal)
                                  }
                                />
                              </div>
                              {jarDraftOverrides[cat.id] !== undefined && (
                                <button
                                  type="button"
                                  onClick={() => onChangeCategoryOverride(cat.id, undefined)}
                                  className="min-h-[48px] px-3 sm:mt-5 inline-flex items-center gap-1 rounded-[12px] border border-[var(--fh-border-strong)] text-xs font-semibold text-[var(--fh-accent)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                  Reset Otomatis
                                </button>
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--fh-border)]">
                            <button
                              type="button"
                              onClick={() => onToggleCategoryEnabled(cat.id)}
                              className="min-h-[48px] inline-flex items-center gap-1.5 px-3 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] text-xs font-semibold text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] cursor-pointer"
                            >
                              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                              {isDisabled ? 'Ikutkan Lagi' : 'Keluarkan dari Hitungan'}
                            </button>
                            {canManageFinance && (
                              <>
                                <button
                                  type="button"
                                  disabled={mutatingCat}
                                  onClick={() => void handleDeactivate(cat)}
                                  className="min-h-[48px] inline-flex items-center gap-1.5 px-3 rounded-[12px] border border-[var(--fh-amber)]/35 bg-[var(--fh-amber-soft)] text-xs font-semibold text-[var(--fh-amber)] cursor-pointer disabled:opacity-50"
                                >
                                  Nonaktifkan
                                </button>
                                <button
                                  type="button"
                                  disabled={mutatingCat}
                                  onClick={() => onDeleteCategoryPermanent(cat)}
                                  className="min-h-[48px] inline-flex items-center gap-1.5 px-3 rounded-[12px] border border-[var(--fh-coral)]/35 bg-[var(--fh-coral-soft)] text-xs font-semibold text-[var(--fh-coral)] cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Hapus Permanen
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          )}
        </div>

        {canManageFinance && (
          <label className="min-h-[48px] flex items-center gap-3 rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] px-3.5 py-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={jarSyncMonthlyBudgets}
              onChange={(e) => onChangeSyncMonthlyBudgets(e.target.checked)}
              className="h-5 w-5 rounded accent-[var(--fh-teal)] shrink-0"
            />
            <span className="text-[var(--fh-text-secondary)] leading-relaxed">
              Sekaligus perbarui batas{' '}
              <strong className="text-[var(--fh-text)]">Kantong Anggaran Bulanan</strong> sesuai
              pembagian toples terbaru.
            </span>
          </label>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--fh-border)]">
          <button
            type="button"
            onClick={onOpenWizard}
            className="fh-press min-h-[48px] px-2 rounded-[12px] text-xs font-semibold text-[var(--fh-teal)] hover:underline cursor-pointer"
          >
            Buka Panduan 5 Langkah →
          </button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="md" onClick={onClose}>
              Batal
            </Button>
            <Button type="submit" variant="teal" size="md" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Isi Toples'}
            </Button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
