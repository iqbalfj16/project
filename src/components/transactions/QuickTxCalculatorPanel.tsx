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
  { label: '1', token: '1', kind: 'num' },
  { label: '2', token: '2', kind: 'num' },
  { label: '3', token: '3', kind: 'num' },
  { label: 'DEL', token: 'BACKSPACE', kind: 'op' },
  { label: '4', token: '4', kind: 'num' },
  { label: '5', token: '5', kind: 'num' },
  { label: '6', token: '6', kind: 'num' },
  { label: '+', token: '+', kind: 'op' },
  { label: '7', token: '7', kind: 'num' },
  { label: '8', token: '8', kind: 'num' },
  { label: '9', token: '9', kind: 'num' },
  { label: '-', token: '-', kind: 'op' },
  { label: '000', token: '000', kind: 'num' },
  { label: '0', token: '0', kind: 'num' },
  { label: '×', token: '×', kind: 'op' },
  { label: '÷', token: '÷', kind: 'op' },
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
    <div className="space-y-2">
      {amountExpr && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onKeypadTap('CLEAR')}
              className="px-2.5 py-1 rounded-[10px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[11px] font-semibold text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] cursor-pointer"
            >
              Reset Rp0
            </button>
            {showPickCategoryShortcut && (
              <button
                type="button"
                onClick={onOpenCategoryPicker}
                className="px-2.5 py-1 rounded-[10px] border border-blue-500/30 bg-[var(--fh-accent-soft)] text-[11px] font-semibold text-[var(--fh-accent)] cursor-pointer"
              >
                Pilih Kategori →
              </button>
            )}
          </div>
          {hasMathOp && (
            <button
              type="button"
              onClick={onEvaluateExpression}
              className="px-3 py-1 rounded-[10px] bg-[var(--fh-accent)] text-white text-xs font-mono font-bold cursor-pointer"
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
            aria-label={btn.label === 'DEL' ? 'Hapus satu digit' : btn.label}
            className={`min-h-[48px] sm:min-h-[52px] rounded-[14px] border flex items-center justify-center font-display text-base sm:text-lg font-bold transition-all active:scale-[0.97] cursor-pointer ${
              btn.kind === 'op'
                ? 'bg-[var(--fh-surface-1)] border-[var(--fh-border-strong)] text-[var(--fh-accent)] hover:bg-[var(--fh-accent-soft)]'
                : 'bg-[var(--fh-surface-3)]/70 border-[var(--fh-border)] text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)]'
            }`}
          >
            {btn.label === 'DEL' ? (
              <Delete className="h-5 w-5" strokeWidth={1.85} />
            ) : (
              btn.label
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
