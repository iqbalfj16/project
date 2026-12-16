import type { FormEvent } from 'react';
import { Tag } from 'lucide-react';
import type { AppPage, Category, SmartBudgetJar, SmartBudgetSettings } from '../../types/finance';
import { buildSmartBudgetPlan, suggestCategoryJar } from '../../utils/budgetTools';
import { formatCompactIDR } from '../../utils/formatters';
import { Button, FH_INPUT_CLASS, ModalShell } from '../ui/DesignSystem';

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
  expenseCategories: Category[];
  jarDraftMap: Record<string, SmartBudgetJar>;
  onChangeCategoryJar: (categoryId: string, jar: SmartBudgetJar) => void;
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
  expenseCategories,
  jarDraftMap,
  onChangeCategoryJar,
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
  saving,
  onSubmit,
  onOpenWizard,
}: BudgetJarEditorModalProps) {
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Atur Isi & Alokasi Toples"
      subtitle="Kelompokkan kategori ke dalam 3 toples serta sesuaikan gaji & rasio pembagian"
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
                onClick={() => onChangeTab(tab.id)}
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
                Gaji / Bulan (Rp)
              </label>
              <input
                id="jar-editor-salary"
                type="number"
                inputMode="numeric"
                min={0}
                value={jarDraftSalary}
                onChange={(e) => onChangeSalary(e.target.value)}
                className={`${FH_INPUT_CLASS} text-xs font-mono tabular-nums-strict`}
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

        {/* Categories inside selected jar + quick move */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--fh-text)]">
              Kategori dalam Toples {jarTabs.find((t) => t.id === jarEditorTab)?.label}
            </span>
            <span className="text-xs text-[var(--fh-text-muted)]">
              Ketuk tombol toples untuk memindah
            </span>
          </div>

          {expenseCategories.length === 0 ? (
            <p className="text-xs text-[var(--fh-text-muted)] py-4 text-center">
              Belum ada kategori pengeluaran aktif. Tambahkan kategori terlebih dahulu.
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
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
                  const estimatedLimit =
                    jarDraftPlanPreview.allEnabledLimits.find((l) => l.categoryId === cat.id)
                      ?.allocatedAmount ?? 0;

                  return (
                    <div
                      key={cat.id}
                      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-[16px] border px-3 py-2.5 ${
                        inActiveTab
                          ? 'border-[var(--fh-accent)]/40 bg-[var(--fh-accent-soft)]'
                          : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] opacity-85'
                      }`}
                    >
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
                          <p className="text-xs font-semibold text-[var(--fh-text)] truncate">
                            {cat.name}
                          </p>
                          <p className="text-xs font-mono text-[var(--fh-text-secondary)] truncate tabular-nums-strict">
                            {currentJar === 'NON_SPENDING'
                              ? 'Pos Non-Belanja / Tabungan'
                              : `Saran batas: ${formatCompactIDR(estimatedLimit)}/bln`}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 shrink-0">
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
                      </div>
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
              className="h-5 w-5 rounded accent-[var(--fh-accent)] shrink-0"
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
            className="min-h-[48px] px-2 rounded-[12px] text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
          >
            Buka Panduan 5 Langkah →
          </button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="md" onClick={onClose}>
              Batal
            </Button>
            <Button type="submit" size="md" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Isi Toples'}
            </Button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
