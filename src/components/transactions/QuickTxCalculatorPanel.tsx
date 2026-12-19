import { Delete } from 'lucide-react';
import { formatIDR } from '../../utils/formatters';
import type { KeypadToken } from '../../utils/transactionEntry';

interface QuickTxCalculatorPanelProps {
  amountExpr: string;
  evaluatedAmount: number;
  hasMathOp: boolean;
  showPickCategoryShortcut: boolean;
  onKeypadTap: (token: KeypadToken) => void;
  onEvaluateExpression: () => void;
  onOpenCategoryPicker: () => void;
}

const KEYPAD_BUTTONS = [
  { label: '1', ariaLabel: '1', token: '1', kind: 'num' },
  { label: '2', ariaLabel: '2', token: '2', kind: 'num' },
  { label: '3', ariaLabel: '3', token: '3', kind: 'num' },
  { label: 'DEL', ariaLabel: 'Hapus satu digit', token: 'BACKSPACE', kind: 'op' },
  { label: '4', ariaLabel: '4', token: '4', kind: 'num' },
  { label: '5', ariaLabel: '5', token: '5', kind: 'num' },
  { label: '6', ariaLabel: '6', token: '6', kind: 'num' },
  { label: '+', ariaLabel: 'Tambah', token: '+', kind: 'op' },
  { label: '7', ariaLabel: '7', token: '7', kind: 'num' },
  { label: '8', ariaLabel: '8', token: '8', kind: 'num' },
  { label: '9', ariaLabel: '9', token: '9', kind: 'num' },
  { label: '-', ariaLabel: 'Kurang', token: '-', kind: 'op' },
  { label: '000', ariaLabel: 'Tiga nol', token: '000', kind: 'num' },
  { label: '0', ariaLabel: '0', token: '0', kind: 'num' },
  { label: '×', ariaLabel: 'Kali', token: '×', kind: 'op' },
  { label: '÷', ariaLabel: 'Bagi', token: '÷', kind: 'op' },
] as const;

export function QuickTxCalculatorPanel({
  amountExpr,
  evaluatedAmount,
  hasMathOp,
  showPickCategoryShortcut,
  onKeypadTap,
  onEvaluateExpression,
  onOpenCategoryPicker,
}: QuickTxCalculatorPanelProps) {
  return (
    <div className="space-y-2.5">
      {amountExpr && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onKeypadTap('CLEAR')}
              className="fh-press min-h-[48px] px-3.5 rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-xs font-semibold text-[var(--fh-text-secondary)] hover:text-[var(--fh-coral)] cursor-pointer"
            >
              Reset Rp 0
            </button>
            {showPickCategoryShortcut && (
              <button
                type="button"
                onClick={onOpenCategoryPicker}
                className="fh-press min-h-[48px] px-3.5 rounded-[12px] border border-teal-500/35 bg-[var(--fh-teal-soft)] text-xs font-semibold text-[var(--fh-teal)] cursor-pointer"
              >
                Semua Kategori
              </button>
            )}
          </div>
          {hasMathOp && (
            <button
              type="button"
              onClick={onEvaluateExpression}
              className="fh-press min-h-[48px] px-3.5 rounded-[12px] bg-[#0F766E] text-white dark:bg-[#2DD4BF] dark:text-[#0A1020] text-xs tabular-nums-strict font-bold cursor-pointer"
            >
              = {formatIDR(evaluatedAmount)}
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-4 gap-2">
        {KEYPAD_BUTTONS.map((btn) => (
          <button
            key={btn.label}
            type="button"
            onClick={() => onKeypadTap(btn.token)}
            aria-label={btn.ariaLabel}
            className={`fh-press min-h-[48px] sm:min-h-[52px] rounded-[12px] border flex items-center justify-center font-display text-base sm:text-lg font-bold tabular-nums-strict cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] ${
              btn.kind === 'op'
                ? 'bg-[var(--fh-teal-soft)]/70 border-teal-500/25 text-[var(--fh-teal)] hover:bg-[var(--fh-teal-soft)]'
                : 'bg-[var(--fh-surface-3)]/75 border-[var(--fh-border)] text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)]'
            }`}
          >
            {btn.label === 'DEL' ? (
              <Delete className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
            ) : (
              btn.label
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
