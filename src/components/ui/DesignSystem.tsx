import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import {
  formatCompactIDR,
  formatIDR,
  formatRupiahInput,
  parseRupiahInput,
} from '../../utils/formatters';

export const FH_DESIGN_TOKENS = {
  brand: {
    name: 'FINANCE HUB',
    subtitle: 'Manajemen Keuangan',
    monogram: 'FH',
  },
  surfaces: {
    dark: {
      canvas: '#0A1020',
      level1: '#0D1528',
      level2: '#111A2E',
      level3: '#18233C',
    },
    light: {
      canvas: '#F6F8FB',
      level1: '#FFFFFF',
      level2: '#FFFFFF',
      level3: '#EEF2F8',
    },
  },
  colors: {
    primary: { dark: '#60A5FA', light: '#1D4ED8' },
    teal: { dark: '#2DD4BF', light: '#0F766E' },
    champagne: { dark: '#FBBF24', light: '#B45309' },
    mint: { dark: '#34D399', light: '#047857' },
    coral: { dark: '#FB7185', light: '#BE123C' },
    amber: { dark: '#FBBF24', light: '#B45309' },
  },
  categoryPalette: [
    { key: 'blue', light: '#1D4ED8', dark: '#93C5FD' },
    { key: 'teal', light: '#0F766E', dark: '#5EEAD4' },
    { key: 'mint', light: '#047857', dark: '#6EE7B7' },
    { key: 'amber', light: '#B45309', dark: '#FCD34D' },
    { key: 'orange', light: '#C2410C', dark: '#FDBA74' },
    { key: 'rose', light: '#BE123C', dark: '#FDA4AF' },
    { key: 'violet', light: '#6D28D9', dark: '#C4B5FD' },
    { key: 'slate', light: '#334155', dark: '#CBD5E1' },
  ] as const,
  spacing: {
    baseUnitPx: 4,
    scale: [4, 8, 12, 16, 20, 24, 32, 40, 48] as const,
  },
  radius: {
    xs: '8px',
    sm: '12px',
    md: '12px',
    lg: '16px',
    xl: '20px',
    card: '16px',
    heroCard: '20px',
    button: '12px',
    modal: '20px',
    sheet: '20px',
  },
  shadows: {
    glow: 'var(--fh-glow)',
    card: 'var(--fh-shadow-card)',
    modal: 'var(--fh-shadow-modal)',
  },
  borders: {
    hairline: 'var(--fh-border)',
    strong: 'var(--fh-border-strong)',
  },
  typography: {
    display: 'Plus Jakarta Sans',
    body: 'Plus Jakarta Sans',
    mono: 'Plus Jakarta Sans',
    tabularClass: 'tabular-nums-strict',
    scale: {
      balance: '32px',
      title: '20px',
      body: '16px',
      caption: '12px',
    },
  },
} as const;

export const FH_CHART_THEME = {
  palette: [
    '#1D4ED8',
    '#0F766E',
    '#047857',
    '#B45309',
    '#C2410C',
    '#BE123C',
    '#6D28D9',
    '#64748B',
  ] as const,
  income: '#34D399',
  expense: '#FB7185',
  trend: '#2DD4BF',
  gold: '#FBBF24',
  amber: '#FBBF24',
  gridStroke: '#A7B4C8',
  gridOpacity: 0.16,
  tickColor: '#A7B4C8',
  tooltipStyle: {
    backgroundColor: 'var(--fh-surface)',
    borderRadius: '16px',
    border: '1px solid var(--fh-border-strong)',
    color: 'var(--fh-text)',
    fontSize: '12px',
    boxShadow: 'var(--fh-shadow-modal)',
  },
} as const;

export const FH_INPUT_CLASS =
  'w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3.5 text-sm text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)] focus:border-[var(--fh-accent)]';

export const FH_SELECT_CLASS =
  'w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] px-3 text-sm text-[var(--fh-text)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--fh-ring-focus)] focus:border-[var(--fh-accent)]';

export interface CurrencyInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'onChange' | 'inputMode'
> {
  value: string | number;
  onValueChange: (nextRawNumericString: string, nextNumericValue: number) => void;
  allowNegative?: boolean;
  emptyWhenZero?: boolean;
  rightAlign?: boolean;
  compactSize?: boolean;
}

/**
 * Standardized Indonesian Rupiah numeric input ("Rp 1.500.000").
 * Maintains smooth cursor placement while typing and outputs canonical integer strings.
 */
export function CurrencyInput({
  value,
  onValueChange,
  allowNegative = false,
  emptyWhenZero = true,
  rightAlign = false,
  compactSize = false,
  placeholder = 'Rp 0',
  className = '',
  onKeyDown,
  ...rest
}: CurrencyInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingDigitIndexRef = useRef<number | null>(null);
  const [hasPendingMinus, setHasPendingMinus] = useState(false);

  const formattedDisplay =
    hasPendingMinus && String(value ?? '').trim() === '-'
      ? '-Rp '
      : formatRupiahInput(value, { allowNegative, emptyWhenZero });

  useLayoutEffect(() => {
    const el = inputRef.current;
    const digitIdx = pendingDigitIndexRef.current;
    if (!el || digitIdx === null) return;
    pendingDigitIndexRef.current = null;

    if (document.activeElement !== el) return;
    let digitsSeen = 0;
    let targetPos = formattedDisplay.length;
    for (let i = 0; i < formattedDisplay.length; i++) {
      if (digitsSeen >= digitIdx) {
        targetPos = i;
        break;
      }
      if (/\d/.test(formattedDisplay[i])) {
        digitsSeen += 1;
        if (digitsSeen === digitIdx) {
          targetPos = i + 1;
          break;
        }
      }
    }
    const minPos = formattedDisplay.startsWith('-Rp ')
      ? 4
      : formattedDisplay.startsWith('Rp ')
        ? 3
        : 0;
    el.setSelectionRange(Math.max(minPos, targetPos), Math.max(minPos, targetPos));
  }, [formattedDisplay]);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const selEnd = e.target.selectionStart ?? raw.length;
    const digitsBeforeCursor = raw.slice(0, selEnd).replace(/[^0-9]/g, '').length;

    const trimmed = raw.trim();
    if (allowNegative && (trimmed === '-' || trimmed === '-Rp' || trimmed === '-Rp ')) {
      setHasPendingMinus(true);
      onValueChange('-', 0);
      return;
    }

    setHasPendingMinus(false);

    const hasDigits = /\d/.test(raw);
    if (!hasDigits) {
      pendingDigitIndexRef.current = 0;
      onValueChange('', 0);
      return;
    }

    const parsed = parseRupiahInput(raw, allowNegative);
    if (parsed === 0 && emptyWhenZero) {
      // Distinguish explicit "0" typing vs clearing all digits
      const zeroCount = raw.replace(/[^0-9]/g, '');
      if (zeroCount === '0') {
        pendingDigitIndexRef.current = 1;
        onValueChange('0', 0);
        return;
      }
      pendingDigitIndexRef.current = 0;
      onValueChange('', 0);
      return;
    }

    pendingDigitIndexRef.current = digitsBeforeCursor;
    onValueChange(String(parsed), parsed);
  };

  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={formattedDisplay}
      onChange={handleChange}
      onKeyDown={(e) => {
        if (
          allowNegative &&
          e.key === '-' &&
          (formattedDisplay === '' || formattedDisplay === 'Rp 0')
        ) {
          e.preventDefault();
          setHasPendingMinus(true);
          onValueChange('-', 0);
          return;
        }
        onKeyDown?.(e);
      }}
      placeholder={placeholder}
      className={`${FH_INPUT_CLASS} font-mono tabular-nums-strict ${
        rightAlign ? 'text-right' : 'text-left'
      } ${compactSize ? 'text-xs px-3' : ''} ${className}`}
    />
  );
}

export type SemanticTone = 'neutral' | 'electric' | 'teal' | 'mint' | 'coral' | 'amber' | 'gold';

export type CategoryTone =
  'blue' | 'teal' | 'mint' | 'amber' | 'orange' | 'rose' | 'violet' | 'slate';

const CATEGORY_TONE_ORDER: readonly CategoryTone[] = [
  'blue',
  'teal',
  'mint',
  'amber',
  'orange',
  'rose',
  'violet',
  'slate',
];

const CATEGORY_TONE_STYLE: Record<CategoryTone, CSSProperties> = {
  blue: { backgroundColor: 'var(--fh-cat-blue-bg)', color: 'var(--fh-cat-blue-fg)' },
  teal: { backgroundColor: 'var(--fh-cat-teal-bg)', color: 'var(--fh-cat-teal-fg)' },
  mint: { backgroundColor: 'var(--fh-cat-mint-bg)', color: 'var(--fh-cat-mint-fg)' },
  amber: { backgroundColor: 'var(--fh-cat-amber-bg)', color: 'var(--fh-cat-amber-fg)' },
  orange: { backgroundColor: 'var(--fh-cat-orange-bg)', color: 'var(--fh-cat-orange-fg)' },
  rose: { backgroundColor: 'var(--fh-cat-rose-bg)', color: 'var(--fh-cat-rose-fg)' },
  violet: { backgroundColor: 'var(--fh-cat-violet-bg)', color: 'var(--fh-cat-violet-fg)' },
  slate: { backgroundColor: 'var(--fh-cat-slate-bg)', color: 'var(--fh-cat-slate-fg)' },
};

/**
 * Picks a deterministic soft palette tone from a category name or ID
 * so lists, charts, and budgets stay visually consistent.
 */
export function resolveCategoryTone(key: string): CategoryTone {
  const normalized = key.trim().toLowerCase();
  if (!normalized) return 'slate';
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return CATEGORY_TONE_ORDER[hash % CATEGORY_TONE_ORDER.length];
}

export function getCategoryChartColor(key: string): string {
  const tone = resolveCategoryTone(key);
  const idx = CATEGORY_TONE_ORDER.indexOf(tone);
  return FH_CHART_THEME.palette[idx >= 0 ? idx : 0];
}

interface CategoryIconBadgeProps {
  icon: ReactNode;
  categoryKey?: string;
  tone?: CategoryTone;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const BADGE_SIZE_MAP = {
  sm: 'h-9 w-9',
  md: 'h-10 w-10',
  lg: 'h-12 w-12',
} as const;

export function CategoryIconBadge({
  icon,
  categoryKey = '',
  tone,
  size = 'md',
  className = '',
}: CategoryIconBadgeProps) {
  const resolved = tone ?? resolveCategoryTone(categoryKey);
  return (
    <span
      style={CATEGORY_TONE_STYLE[resolved]}
      className={`${BADGE_SIZE_MAP[size]} rounded-full inline-flex items-center justify-center shrink-0 transition-transform duration-150 ${className}`}
      aria-hidden="true"
    >
      {icon}
    </span>
  );
}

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

interface MoneyTextProps {
  amount: number;
  compact?: boolean;
  showSign?: boolean;
  tone?: 'default' | 'positive' | 'negative' | 'muted' | 'gold';
  className?: string;
}

export function MoneyText({
  amount,
  compact = false,
  showSign = false,
  tone = 'default',
  className = '',
}: MoneyTextProps) {
  const formatted = compact ? formatCompactIDR(amount) : formatIDR(amount);
  const display = showSign && amount > 0 ? `+${formatted}` : formatted;

  const toneClass =
    tone === 'positive'
      ? 'text-[var(--fh-mint)]'
      : tone === 'negative'
        ? 'text-[var(--fh-coral)]'
        : tone === 'gold'
          ? 'text-[var(--fh-gold)]'
          : tone === 'muted'
            ? 'text-[var(--fh-text-muted)]'
            : 'text-[var(--fh-text)]';

  return (
    <span className={`font-mono tabular-nums-strict whitespace-nowrap ${toneClass} ${className}`}>
      {display}
    </span>
  );
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, actions, className = '' }: PageHeaderProps) {
  return (
    <div
      className={`flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 ${className}`}
    >
      <div className="min-w-0">
        <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-balance text-[var(--fh-text)] break-words">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-0.5 text-xs text-[var(--fh-text-muted)] leading-relaxed">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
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
  md: 'p-4 sm:p-5',
  lg: 'p-4 sm:p-6',
} as const;

const CARD_VARIANT_CLASS: Record<CardVariant, string> = {
  default: 'fh-surface-card rounded-[16px]',
  hero: 'fh-surface-hero rounded-[20px] text-white',
  elevated:
    'bg-[var(--fh-surface-3)] border border-[var(--fh-border-strong)] shadow-[var(--fh-glow)] rounded-[16px]',
  subtle: 'bg-[var(--fh-surface-1)] border border-[var(--fh-border)] rounded-[16px]',
  gold: 'fh-surface-gold rounded-[16px]',
};

/**
 * Private-banking architectural container with hairline translucent border
 * and quiet top inner specular highlight.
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
      className={`min-w-0 transition-[border-color,background-color] duration-200 ${
        CARD_VARIANT_CLASS[variant]
      } ${
        interactive ? 'hover:border-[var(--fh-border-strong)] cursor-pointer' : ''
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
    <Card variant={variant} padding={padding} interactive={interactive} className={className}>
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

export function SectionHeader({ title, subtitle, action, className = '' }: SectionHeaderProps) {
  return (
    <div className={`flex items-start justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <h2 className="font-display text-sm sm:text-[15px] font-bold tracking-tight text-[var(--fh-text)]">
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-xs text-[var(--fh-text-muted)]">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

interface ChartCardProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function ChartCard({ title, subtitle, action, children, className = '' }: ChartCardProps) {
  return (
    <Card className={className}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        action={action}
        className="mb-4 flex-col sm:flex-row sm:items-center"
      />
      {children}
    </Card>
  );
}

interface StatTileProps {
  label: string;
  value: string;
  mobileValue?: string;
  caption?: string;
  icon?: ReactNode;
  tone?: 'default' | 'positive' | 'negative' | 'warning' | 'electric' | 'teal' | 'gold';
  deltaText?: string;
  deltaTone?: 'positive' | 'negative' | 'neutral';
  onClick?: () => void;
}

export function StatTile({
  label,
  value,
  mobileValue,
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
            : tone === 'teal'
              ? 'text-[var(--fh-teal)]'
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
          : tone === 'teal'
            ? 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)]'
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
            className={`h-8 w-8 rounded-[10px] flex items-center justify-center shrink-0 ${iconBgClass}`}
          >
            {icon}
          </span>
        )}
      </div>
      <p
        className={`mt-2.5 font-display text-[15px] sm:text-lg lg:text-xl font-bold tabular-nums-strict tracking-tight leading-snug break-words ${valueToneClass}`}
      >
        {mobileValue ? (
          <>
            <span className="sm:hidden">{mobileValue}</span>
            <span className="hidden sm:inline">{value}</span>
          </>
        ) : (
          value
        )}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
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
        className="w-full min-w-0 min-h-[108px] text-left fh-surface-card rounded-[16px] p-4 sm:p-5 hover:border-[var(--fh-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] transition-colors duration-150 cursor-pointer"
      >
        {content}
      </button>
    );
  }

  return <div className="min-w-0 fh-surface-card rounded-[16px] p-4 sm:p-5">{content}</div>;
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

const INTERACTIVE_CHIP_TONE_CLASS: Record<SemanticTone, string> = {
  neutral: 'bg-[var(--fh-surface-3)] text-[var(--fh-text-secondary)] border-[var(--fh-border)]',
  electric: 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] border-blue-500/25',
  teal: 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] border-teal-500/25',
  mint: 'bg-[var(--fh-mint-soft)] text-[var(--fh-mint)] border-emerald-500/25',
  coral: 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)] border-rose-500/25',
  amber: 'bg-[var(--fh-amber-soft)] text-[var(--fh-amber)] border-amber-500/25',
  gold: 'bg-[var(--fh-gold-soft)] text-[var(--fh-gold)] border-amber-400/30',
};

const STATIC_LABEL_TONE_CLASS: Record<SemanticTone, string> = {
  neutral: 'bg-[var(--fh-surface-3)]/85 text-[var(--fh-text-secondary)]',
  electric: 'bg-[var(--fh-accent-soft)] text-[var(--fh-accent)]',
  teal: 'bg-[var(--fh-teal-soft)] text-[var(--fh-teal)]',
  mint: 'bg-[var(--fh-mint-soft)] text-[var(--fh-mint)]',
  coral: 'bg-[var(--fh-coral-soft)] text-[var(--fh-coral)]',
  amber: 'bg-[var(--fh-amber-soft)] text-[var(--fh-amber)]',
  gold: 'bg-[var(--fh-gold-soft)] text-[var(--fh-gold)]',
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
  if (onClick) {
    const interactiveClass = `inline-flex items-center justify-center gap-1.5 rounded-[12px] border font-semibold whitespace-nowrap transition-colors duration-150 min-h-[48px] px-3.5 text-xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] ${
      selected
        ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020] border-transparent'
        : `${INTERACTIVE_CHIP_TONE_CLASS[tone]} hover:border-[var(--fh-border-strong)]`
    } ${className}`;

    return (
      <button type="button" onClick={onClick} className={interactiveClass}>
        {icon}
        {children}
      </button>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[8px] font-semibold whitespace-nowrap ${
        size === 'md' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-xs'
      } ${
        selected
          ? 'bg-[#1D4ED8] text-white dark:bg-[#60A5FA] dark:text-[#0A1020]'
          : STATIC_LABEL_TONE_CLASS[tone]
      } ${className}`}
    >
      {icon}
      {children}
    </span>
  );
}

interface StatusLabelProps {
  label: string;
  tone?: SemanticTone;
  icon?: ReactNode;
  className?: string;
}

const STATUS_DOT_COLOR: Record<SemanticTone, string> = {
  neutral: 'bg-[var(--fh-text-muted)]',
  electric: 'bg-[var(--fh-accent)]',
  teal: 'bg-[var(--fh-teal)]',
  mint: 'bg-[var(--fh-mint)]',
  coral: 'bg-[var(--fh-coral)]',
  amber: 'bg-[var(--fh-amber)]',
  gold: 'bg-[var(--fh-gold)]',
};

const STATUS_TEXT_COLOR: Record<SemanticTone, string> = {
  neutral: 'text-[var(--fh-text-secondary)]',
  electric: 'text-[var(--fh-accent)]',
  teal: 'text-[var(--fh-teal)]',
  mint: 'text-[var(--fh-mint)]',
  coral: 'text-[var(--fh-coral)]',
  amber: 'text-[var(--fh-amber)]',
  gold: 'text-[var(--fh-gold)]',
};

/**
 * Quiet, zero-pill status indicator pairing explicit icon/marker + text label.
 */
export function StatusLabel({ label, tone = 'neutral', icon, className = '' }: StatusLabelProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${STATUS_TEXT_COLOR[tone]} ${className}`}
    >
      {icon ?? (
        <span
          className={`h-1.5 w-1.5 rounded-full shrink-0 ${STATUS_DOT_COLOR[tone]}`}
          aria-hidden="true"
        />
      )}
      <span>{label}</span>
    </span>
  );
}

interface ProgressBarProps {
  progress: number;
  tone?: SemanticTone;
  autoTone?: boolean;
  customColor?: string;
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
}

const PROGRESS_TONE_COLOR: Record<SemanticTone, string> = {
  neutral: 'bg-slate-400',
  electric: 'bg-[var(--fh-accent)]',
  teal: 'bg-[var(--fh-teal)]',
  mint: 'bg-[var(--fh-mint)]',
  coral: 'bg-[var(--fh-coral)]',
  amber: 'bg-[var(--fh-amber)]',
  gold: 'bg-[var(--fh-gold)]',
};

export function ProgressBar({
  progress,
  tone = 'electric',
  autoTone = false,
  customColor,
  size = 'md',
  label,
  className = '',
}: ProgressBarProps) {
  const safeValue = Number.isFinite(progress) ? progress : 0;
  const clamped = Math.max(0, Math.min(100, safeValue));
  const resolvedTone: SemanticTone = autoTone
    ? safeValue >= 95
      ? 'coral'
      : safeValue >= 75
        ? 'amber'
        : 'mint'
    : tone;

  const heightClass = size === 'sm' ? 'h-1.5' : size === 'lg' ? 'h-3' : 'h-2';

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`w-full rounded-full bg-slate-200/80 dark:bg-slate-800/90 overflow-hidden ${heightClass} ${className}`}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-250 ease-out ${
          customColor ? '' : PROGRESS_TONE_COLOR[resolvedTone]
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
  teal: 'var(--fh-teal)',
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
  illustration?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  illustration,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center rounded-[20px] border border-dashed border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)]/70 px-6 py-8 ${className}`}
    >
      {illustration ? (
        <div className="mb-3" aria-hidden="true">
          {illustration}
        </div>
      ) : (
        icon && (
          <div className="h-12 w-12 rounded-full bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] flex items-center justify-center mb-3">
            {icon}
          </div>
        )
      )}
      <p className="text-base font-semibold text-[var(--fh-text)]">{title}</p>
      <p className="mt-1.5 text-sm text-[var(--fh-text-muted)] max-w-sm leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const CONFETTI_PIECES = [
  { x: -64, y: -56, r: 220, color: '#34D399' },
  { x: -42, y: -82, r: -180, color: '#2DD4BF' },
  { x: -18, y: -70, r: 160, color: '#FBBF24' },
  { x: 10, y: -88, r: -240, color: '#60A5FA' },
  { x: 38, y: -76, r: 200, color: '#FB7185' },
  { x: 64, y: -54, r: -160, color: '#34D399' },
  { x: -52, y: -28, r: 140, color: '#FBBF24' },
  { x: 52, y: -26, r: -190, color: '#2DD4BF' },
  { x: -24, y: -42, r: 260, color: '#FB7185' },
  { x: 26, y: -46, r: -210, color: '#60A5FA' },
] as const;

interface ConfettiBurstProps {
  active: boolean;
  onComplete?: () => void;
  className?: string;
}

/**
 * Lightweight CSS-only celebration burst (transform + opacity, <=1.5s).
 * Automatically suppressed when prefers-reduced-motion is enabled.
 */
export function ConfettiBurst({ active, onComplete, className = '' }: ConfettiBurstProps) {
  const prefersReducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (!active || prefersReducedMotion) return;
    const timer = window.setTimeout(() => {
      onComplete?.();
    }, 1350);
    return () => window.clearTimeout(timer);
  }, [active, prefersReducedMotion, onComplete]);

  if (!active || prefersReducedMotion) return null;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
    >
      {CONFETTI_PIECES.map((piece, idx) => (
        <span
          key={idx}
          className="fh-confetti-piece"
          style={
            {
              backgroundColor: piece.color,
              '--fh-cx': `${piece.x}px`,
              '--fh-cy': `${piece.y}px`,
              '--fh-cr': `${piece.r}deg`,
              animationDelay: `${(idx % 4) * 45}ms`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

type ButtonVariant = 'primary' | 'teal' | 'emerald' | 'secondary' | 'ghost' | 'danger' | 'gold';
type ButtonSize = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[#1D4ED8] text-white hover:bg-[#1E40AF] dark:bg-[#60A5FA] dark:text-[#0A1020] dark:hover:bg-[#93C5FD] border border-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]',
  teal: 'bg-[#0F766E] text-white hover:bg-[#115E59] dark:bg-[#2DD4BF] dark:text-[#0A1020] dark:hover:bg-[#5EEAD4] border border-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]',
  emerald:
    'bg-[#047857] text-white hover:bg-[#065F46] dark:bg-[#34D399] dark:text-[#0A1020] dark:hover:bg-[#6EE7B7] border border-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]',
  gold: 'bg-[var(--fh-gold-soft)] text-[var(--fh-gold)] border border-amber-500/35 hover:bg-amber-500/20',
  secondary:
    'bg-[var(--fh-surface-3)] text-[var(--fh-text)] border border-[var(--fh-border-strong)] hover:border-[var(--fh-accent)]',
  ghost:
    'bg-transparent text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-3)] hover:text-[var(--fh-text)] border border-transparent',
  danger:
    'bg-[#BE123C] text-white hover:bg-[#9F1239] dark:bg-[#FB7185] dark:text-[#0A1020] dark:hover:bg-[#FDA4AF] border border-transparent',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-[48px] px-3.5 text-xs',
  md: 'min-h-[48px] px-4 text-sm',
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
      className={`fh-press inline-flex items-center justify-center gap-2 rounded-[12px] font-semibold whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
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
      } items-center gap-1 p-1 rounded-[12px] bg-[var(--fh-surface-1)] border border-[var(--fh-border)] overflow-x-auto no-scrollbar ${className}`}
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
            } min-h-[48px] px-3 rounded-[10px] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] cursor-pointer ${
              active
                ? 'bg-[var(--fh-surface-3)] text-[var(--fh-text)] border border-[var(--fh-border-strong)]'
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
      className={`fh-backdrop-enter fixed inset-0 z-50 bg-slate-950/60 flex ${
        sheetOnMobile ? 'items-end sm:items-center p-0 sm:p-4' : 'items-center p-4'
      } justify-center`}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 cursor-default"
      />
      <div
        className={`relative z-10 fh-sheet-enter w-full ${MODAL_WIDTH_MAP[maxWidth]} ${
          sheetOnMobile
            ? 'rounded-t-[20px] sm:rounded-[20px] pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] sm:pb-6'
            : 'rounded-[20px]'
        } fh-surface-card fh-surface-modal p-5 sm:p-6 max-h-[90vh] overflow-y-auto`}
      >
        {sheetOnMobile && (
          <div className="sm:hidden w-10 h-1.5 bg-slate-400/40 dark:bg-slate-600 rounded-full mx-auto mb-3.5" />
        )}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h3 className="font-display text-base sm:text-lg font-bold text-[var(--fh-text)] break-words">
              {title}
            </h3>
            {subtitle && <p className="mt-0.5 text-xs text-[var(--fh-text-muted)]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela"
            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fh-ring-focus)] cursor-pointer"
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
      className="fh-backdrop-enter fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => {
          if (!loading) onCancel();
        }}
        className="fixed inset-0 cursor-default"
      />
      <div className="relative z-10 fh-sheet-enter w-full max-w-sm rounded-[20px] fh-surface-card fh-surface-modal p-6">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-base font-bold text-[var(--fh-text)]">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Tutup dialog"
            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
        <p className="mt-2 text-sm text-[var(--fh-text-muted)] leading-relaxed">{description}</p>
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
