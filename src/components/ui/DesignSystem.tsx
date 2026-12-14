import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';

export const FH_INPUT_CLASS =
  'w-full min-h-[44px] rounded-[14px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3.5 text-sm text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)] focus:border-[var(--fh-accent)]';

export const FH_SELECT_CLASS =
  'w-full min-h-[44px] rounded-[14px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3 text-sm text-[var(--fh-text)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)] focus:border-[var(--fh-accent)]';

export type SemanticTone = 'neutral' | 'electric' | 'mint' | 'coral' | 'amber' | 'gold';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return reduced;
}

interface CountUpValueProps {
  value: number;
  formatter: (val: number) => string;
  durationMs?: number;
  className?: string;
}

/**
 * Animates numeric changes gently via requestAnimationFrame while
 * honoring `prefers-reduced-motion: reduce` and enforcing tabular alignment.
 */
export function CountUpValue({
  value,
  formatter,
  durationMs = 420,
  className = '',
}: CountUpValueProps) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [displayValue, setDisplayValue] = useState(value);
  const prevValueRef = useRef(value);

  useEffect(() => {
    const startVal = prevValueRef.current;
    prevValueRef.current = value;

    if (prefersReducedMotion || startVal === value || typeof window === 'undefined') {
      setDisplayValue(value);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Ease out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(startVal + (value - startVal) * eased);
      setDisplayValue(next);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setDisplayValue(value);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, durationMs, prefersReducedMotion]);

  return <span className={`tabular-nums-strict ${className}`}>{formatter(displayValue)}</span>;
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  className = '',
}: PageHeaderProps) {
  return (
    <div
      className={`flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 ${className}`}
    >
      <div className="min-w-0">
        <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--fh-text)] break-words">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-0.5 text-xs text-[var(--fh-text-muted)] leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </div>
  );
}

export type CardVariant = 'default' | 'hero' | 'elevated' | 'subtle' | 'gold';

interface CardProps {
  children: ReactNode;
  variant?: CardVariant;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
  className?: string;
}

const PADDING_MAP = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-5 sm:p-6',
} as const;

const CARD_VARIANT_CLASS: Record<CardVariant, string> = {
  default: 'fh-surface-card rounded-[22px]',
  hero: 'fh-surface-hero rounded-[24px] text-white',
  elevated:
    'bg-[var(--fh-surface-3)] border border-[var(--fh-border-strong)] shadow-[var(--fh-glow)] rounded-[22px]',
  subtle:
    'bg-[var(--fh-surface-1)] border border-[var(--fh-border)] rounded-[20px]',
  gold: 'fh-surface-gold rounded-[22px]',
};

/**
 * Private-banking elevated container with hairline translucent border,
 * subtle 2–3% surface gradient, and soft top inner highlight.
 */
export function Card({
  children,
  variant = 'default',
  padding = 'md',
  interactive = false,
  className = '',
}: CardProps) {
  return (
    <div
      className={`min-w-0 transition-[border-color,transform,background-color] duration-200 ${
        CARD_VARIANT_CLASS[variant]
      } ${
        interactive
          ? 'hover:border-[var(--fh-border-strong)] cursor-pointer'
          : ''
      } ${PADDING_MAP[padding]} ${className}`}
    >
      {children}
    </div>
  );
}

interface SurfaceCardProps {
  children: ReactNode;
  className?: string;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
  variant?: CardVariant;
}

export function SurfaceCard({
  children,
  className = '',
  padding = 'md',
  interactive = false,
  variant = 'default',
}: SurfaceCardProps) {
  return (
    <Card
      variant={variant}
      padding={padding}
      interactive={interactive}
      className={className}
    >
      {children}
    </Card>
  );
}

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  subtitle,
  action,
  className = '',
}: SectionHeaderProps) {
  return (
    <div className={`flex items-start justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <h2 className="font-display text-sm sm:text-[15px] font-bold tracking-tight text-[var(--fh-text)]">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-0.5 text-xs text-[var(--fh-text-muted)]">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

interface StatTileProps {
  label: string;
  value: string;
  caption?: string;
  icon?: ReactNode;
  tone?: 'default' | 'positive' | 'negative' | 'warning' | 'electric' | 'gold';
  deltaText?: string;
  deltaTone?: 'positive' | 'negative' | 'neutral';
  onClick?: () => void;
}

export function StatTile({
  label,
  value,
  caption,
  icon,
  tone = 'default',
  deltaText,
  deltaTone = 'neutral',
  onClick,
}: StatTileProps) {
  const valueToneClass =
    tone === 'positive'
      ? 'text-[var(--fh-mint)]'
      : tone === 'negative'
      ? 'text-[var(--fh-coral)]'
      : tone === 'warning'
      ? 'text-[var(--fh-amber)]'
      : tone === 'electric'
      ? 'text-[var(--fh-accent)]'
      : tone === 'gold'
      ? 'text-[var(--fh-gold)]'
      : 'text-[var(--fh-text)]';

  const iconBgClass =
    tone === 'positive'
      ? 'bg-[var(--fh-mint-soft)] text-[var(--fh-mint)]'
      : tone === 'negative'
      ? 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)]'
      : tone === 'warning'
      ? 'bg-[var(--fh-amber-soft)] text-[var(--fh-amber)]'
      : tone === 'gold'
      ? 'bg-[var(--fh-gold-soft)] text-[var(--fh-gold)]'
      : 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]';

  const deltaToneClass =
    deltaTone === 'positive'
      ? 'text-[var(--fh-mint)]'
      : deltaTone === 'negative'
      ? 'text-[var(--fh-coral)]'
      : 'text-[var(--fh-text-muted)]';

  const content = (
    <>
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--fh-text-muted)]">
        <span className="truncate">{label}</span>
        {icon && (
          <span
            className={`h-8 w-8 rounded-[11px] flex items-center justify-center shrink-0 ${iconBgClass}`}
          >
            {icon}
          </span>
        )}
      </div>
      <p
        className={`mt-2.5 font-display text-[15px] sm:text-lg lg:text-xl font-bold tabular-nums-strict tracking-tight leading-snug break-words ${valueToneClass}`}
      >
        {value}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px]">
        {caption ? (
          <span className="text-[var(--fh-text-muted)] truncate">{caption}</span>
        ) : (
          <span />
        )}
        {deltaText && (
          <span className={`font-semibold whitespace-nowrap shrink-0 ${deltaToneClass}`}>
            {deltaText}
          </span>
        )}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full min-w-0 min-h-[108px] text-left fh-surface-card rounded-[20px] p-4 sm:p-5 hover:border-[var(--fh-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] transition-all duration-150 cursor-pointer"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="min-w-0 fh-surface-card rounded-[20px] p-4 sm:p-5">{content}</div>
  );
}

interface ChipProps {
  children: ReactNode;
  tone?: SemanticTone;
  selected?: boolean;
  size?: 'sm' | 'md';
  icon?: ReactNode;
  onClick?: () => void;
  className?: string;
}

const CHIP_TONE_CLASS: Record<SemanticTone, string> = {
  neutral:
    'bg-[var(--fh-surface-3)] text-[var(--fh-text-secondary)] border-[var(--fh-border)]',
  electric:
    'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] border-blue-500/25',
  mint: 'bg-[var(--fh-mint-soft)] text-[var(--fh-mint)] border-emerald-500/25',
  coral: 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)] border-rose-500/25',
  amber: 'bg-[var(--fh-amber-soft)] text-[var(--fh-amber)] border-amber-500/25',
  gold: 'bg-[var(--fh-gold-soft)] text-[var(--fh-gold)] border-amber-400/30',
};

export function Chip({
  children,
  tone = 'neutral',
  selected = false,
  size = 'sm',
  icon,
  onClick,
  className = '',
}: ChipProps) {
  const baseClass = `inline-flex items-center justify-center gap-1.5 rounded-full border font-semibold whitespace-nowrap transition-colors duration-150 ${
    size === 'md' ? 'min-h-[44px] px-4 text-xs' : 'min-h-[30px] px-2.5 text-[11px]'
  } ${
    selected
      ? 'bg-[var(--fh-accent)] text-white border-transparent'
      : CHIP_TONE_CLASS[tone]
  } ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${baseClass} min-h-[44px] px-3.5 cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)]`}
      >
        {icon}
        {children}
      </button>
    );
  }

  return (
    <span className={baseClass}>
      {icon}
      {children}
    </span>
  );
}

interface ProgressBarProps {
  progress: number;
  tone?: SemanticTone;
  customColor?: string;
  size?: 'sm' | 'md';
  label?: string;
  className?: string;
}

const PROGRESS_TONE_COLOR: Record<SemanticTone, string> = {
  neutral: 'bg-slate-400',
  electric: 'bg-[var(--fh-accent)]',
  mint: 'bg-[var(--fh-mint)]',
  coral: 'bg-[var(--fh-coral)]',
  amber: 'bg-[var(--fh-amber)]',
  gold: 'bg-[var(--fh-gold)]',
};

export function ProgressBar({
  progress,
  tone = 'electric',
  customColor,
  size = 'md',
  label,
  className = '',
}: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : 0));

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`w-full rounded-full bg-slate-200/80 dark:bg-slate-800/90 overflow-hidden ${
        size === 'sm' ? 'h-1.5' : 'h-2'
      } ${className}`}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-300 ease-out ${
          customColor ? '' : PROGRESS_TONE_COLOR[tone]
        }`}
        style={{
          width: `${clamped}%`,
          ...(customColor ? { backgroundColor: customColor } : undefined),
        }}
      />
    </div>
  );
}

interface ProgressRingProps {
  progress: number;
  size?: number;
  strokeWidth?: number;
  tone?: SemanticTone;
  ariaLabel?: string;
  children?: ReactNode;
  className?: string;
}

const RING_TONE_STROKE: Record<SemanticTone, string> = {
  neutral: 'var(--fh-text-muted)',
  electric: 'var(--fh-accent)',
  mint: 'var(--fh-mint)',
  coral: 'var(--fh-coral)',
  amber: 'var(--fh-amber)',
  gold: 'var(--fh-gold)',
};

export function ProgressRing({
  progress,
  size = 112,
  strokeWidth = 9,
  tone = 'electric',
  ariaLabel,
  children,
  className = '',
}: ProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : 0));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      style={{ width: size, height: size }}
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-slate-200/75 dark:text-slate-800/90"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={RING_TONE_STROKE[tone]}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{
            transition: 'stroke-dashoffset 480ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
      </svg>
      {children && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
          {children}
        </div>
      )}
    </div>
  );
}

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center rounded-[18px] border border-dashed border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)]/50 px-5 py-8 ${className}`}
    >
      {icon && (
        <div className="h-11 w-11 rounded-[14px] bg-[var(--fh-surface-3)] text-[var(--fh-text-muted)] flex items-center justify-center mb-3">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-[var(--fh-text)]">{title}</p>
      <p className="mt-1 text-xs text-[var(--fh-text-muted)] max-w-sm leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

type ButtonVariant = 'primary' | 'emerald' | 'secondary' | 'ghost' | 'danger' | 'gold';
type ButtonSize = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[#2563EB] dark:bg-[#3B82F6] text-white hover:bg-[#1D4ED8] dark:hover:bg-[#2563EB] border border-blue-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]',
  emerald:
    'bg-[#059669] dark:bg-[#10B981] text-white hover:opacity-95 border border-emerald-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]',
  gold:
    'bg-[var(--fh-gold-soft)] text-[var(--fh-gold)] border border-amber-400/35 hover:bg-amber-400/20',
  secondary:
    'bg-[var(--fh-surface-3)]/80 text-[var(--fh-text)] border border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-3)]',
  ghost:
    'bg-transparent text-[var(--fh-text-muted)] hover:bg-[var(--fh-surface-3)] hover:text-[var(--fh-text)] border border-transparent',
  danger:
    'bg-[#E11D48] dark:bg-[#F43F5E] text-white hover:opacity-95 border border-rose-400/20',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-[40px] px-3.5 text-xs',
  md: 'min-h-[44px] px-4 text-xs sm:text-sm',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-[14px] font-semibold whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: NoInfer<T>) => void;
  ariaLabel?: string;
  className?: string;
  fullWidth?: boolean;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
  fullWidth = false,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${
        fullWidth ? 'flex w-full' : 'inline-flex max-w-full'
      } items-center gap-1 p-1 rounded-[14px] bg-[var(--fh-surface-1)] border border-[var(--fh-border)] overflow-x-auto no-scrollbar ${className}`}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={`${
              fullWidth ? 'flex-1' : ''
            } min-h-[38px] px-3 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] cursor-pointer ${
              active
                ? 'bg-[var(--fh-surface-3)] text-[var(--fh-text)] border border-[var(--fh-border-strong)] shadow-xs'
                : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] border border-transparent'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl';
  sheetOnMobile?: boolean;
  children: ReactNode;
}

const MODAL_WIDTH_MAP = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-xl',
} as const;

export function ModalShell({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'md',
  sheetOnMobile = true,
  children,
}: ModalShellProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex ${
        sheetOnMobile ? 'items-end sm:items-center p-0 sm:p-4' : 'items-center p-4'
      } justify-center`}
    >
      <div
        className={`w-full ${MODAL_WIDTH_MAP[maxWidth]} ${
          sheetOnMobile
            ? 'rounded-t-[24px] sm:rounded-[24px] pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] sm:pb-6'
            : 'rounded-[24px]'
        } fh-surface-card p-5 sm:p-6 max-h-[90vh] overflow-y-auto shadow-2xl`}
      >
        {sheetOnMobile && (
          <div className="sm:hidden w-10 h-1.5 bg-slate-400/40 dark:bg-slate-600 rounded-full mx-auto mb-3.5" />
        )}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h3 className="font-display text-base sm:text-lg font-bold text-[var(--fh-text)] break-words">
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[var(--fh-text-muted)]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[14px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] cursor-pointer"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Sheet = ModalShell;
export const Modal = ModalShell;

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Konfirmasi',
  cancelLabel = 'Batal',
  variant = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel();
      }}
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm rounded-[22px] fh-surface-card p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-base font-bold text-[var(--fh-text)]">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Tutup dialog"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
        <p className="mt-2 text-sm text-[var(--fh-text-muted)] leading-relaxed">
          {description}
        </p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <Button type="button" variant="secondary" size="sm" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant === 'danger' ? 'danger' : 'primary'}
            size="sm"
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? 'Memproses...' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
