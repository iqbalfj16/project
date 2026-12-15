import type { FormEvent } from 'react';
import type { AppPage, Category, SmartBudgetJar, SmartBudgetSettings } from '../../types/finance';
import { buildSmartBudgetPlan, suggestCategoryJar } from '../../utils/budgetTools';
import { resolveCategoryEmoji } from '../../utils/categoryVisuals';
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
        <div className="grid grid-cols-3 gap-2">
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
                className={`rounded-[14px] border px-3 py-2.5 text-left transition-all cursor-pointer min-w-0 ${
                  isSelected
                    ? tab.activeBorder
                    : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]/70 hover:border-[var(--fh-border-strong)]'
                }`}
              >
                <p
                  className={`text-xs font-bold truncate ${isSelected ? tab.accentText : 'text-[var(--fh-text)]'}`}
                >
                  {tab.label}
                </p>
                <p className="mt-0.5 font-mono text-[11px] font-semibold text-[var(--fh-text-secondary)] truncate">
                  {formatCompactIDR(poolAmt)}
                </p>
                <p className="text-[10px] text-[var(--fh-text-muted)] truncate">{count} kategori</p>
              </button>
            );
          })}
        </div>

        {/* Quick Salary & Ratio Controls */}
        <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/70 p-3.5 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--fh-text-muted)] mb-1">
                Gaji / Bulan (Rp)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={jarDraftSalary}
                onChange={(e) => onChangeSalary(e.target.value)}
                className={`${FH_INPUT_CLASS} h-10 text-xs font-mono`}
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#3B82F6] mb-1">
                % Kebutuhan
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={jarDraftNeedsPct}
                onChange={(e) => onChangeRatio('NEEDS', e.target.value)}
                className={`${FH_INPUT_CLASS} h-10 text-xs font-mono`}
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-indigo-400 mb-1">
                % Keinginan
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={jarDraftWantsPct}
                onChange={(e) => onChangeRatio('WANTS', e.target.value)}
                className={`${FH_INPUT_CLASS} h-10 text-xs font-mono`}
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--fh-mint)] mb-1">
                % Tabungan
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={jarDraftSavingsPct}
                onChange={(e) => onChangeRatio('SAVINGS', e.target.value)}
                className={`${FH_INPUT_CLASS} h-10 text-xs font-mono`}
              />
            </div>
          </div>

          {jarEditorTab === 'NON_SPENDING' && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--fh-border)] text-xs">
              <div className="min-w-0">
                <span className="text-[var(--fh-text-muted)]">Target Tabungan Smart Budget: </span>
                <strong className="text-[var(--fh-text)]">
                  {smartBudgetSettings?.targetName || 'Dana Darurat'}
                </strong>
                {smartBudgetSettings && smartBudgetSettings.targetGoalAmount > 0 && (
                  <span className="font-mono text-[var(--fh-mint)]">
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
                  className="text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
                >
                  Kelola Target Tabungan →
                </button>
              )}
            </div>
          )}
        </div>

        {/* Categories inside selected jar + quick move */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--fh-text)]">
              Kategori dalam Toples {jarTabs.find((t) => t.id === jarEditorTab)?.label} &amp; Pindah
              Kategori
            </span>
            <span className="text-[11px] text-[var(--fh-text-muted)]">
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
                      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-[14px] border px-3 py-2.5 ${
                        inActiveTab
                          ? 'border-blue-500/35 bg-[var(--fh-accent-soft)]/35'
                          : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]/50 opacity-85'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          style={{
                            backgroundColor: `${cat.color || '#3B82F6'}20`,
                            borderColor: `${cat.color || '#3B82F6'}45`,
                          }}
                          className="h-9 w-9 rounded-[11px] border flex items-center justify-center text-base shrink-0"
                        >
                          {resolveCategoryEmoji(cat)}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--fh-text)] truncate">
                            {cat.name}
                          </p>
                          <p className="text-[10px] font-mono text-[var(--fh-text-muted)] truncate">
                            {currentJar === 'NON_SPENDING'
                              ? 'Pos Non-Belanja / Tabungan'
                              : `Saran batas: ${formatCompactIDR(estimatedLimit)}/bln`}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1 shrink-0">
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
                            className={`min-h-[32px] px-2.5 rounded-[9px] text-[10px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                              currentJar === opt.id
                                ? opt.id === 'NEEDS'
                                  ? 'bg-[#3B82F6] text-white border-transparent'
                                  : opt.id === 'WANTS'
                                    ? 'bg-indigo-500 text-white border-transparent'
                                    : 'bg-emerald-600 text-white border-transparent'
                                : 'bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] border-[var(--fh-border)] hover:border-[var(--fh-border-strong)]'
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
          <label className="flex items-start gap-2.5 rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)]/60 px-3 py-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={jarSyncMonthlyBudgets}
              onChange={(e) => onChangeSyncMonthlyBudgets(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-[var(--fh-accent)]"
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
            className="text-xs font-semibold text-[var(--fh-accent)] hover:underline cursor-pointer"
          >
            Buka Panduan 5 Langkah →
          </button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Batal
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Isi Toples'}
            </Button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
