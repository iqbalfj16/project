import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  variant: ToastVariant;
  message: string;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message: string, variant: ToastVariant = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, variant, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed top-[calc(env(safe-area-inset-top,0px)+1rem)] right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto fh-glass-panel flex items-start gap-3 rounded-[16px] border px-4 py-3 text-sm text-[var(--fh-text)] shadow-xl transition-all ${
              t.variant === 'success'
                ? 'border-emerald-500/35'
                : t.variant === 'error'
                  ? 'border-rose-500/40'
                  : t.variant === 'warning'
                    ? 'border-amber-500/40'
                    : 'border-blue-500/35'
            }`}
          >
            {t.variant === 'success' && (
              <CheckCircle2
                className="h-5 w-5 text-[var(--fh-mint)] shrink-0 mt-0.5"
                strokeWidth={1.75}
              />
            )}
            {t.variant === 'error' && (
              <AlertCircle
                className="h-5 w-5 text-[var(--fh-coral)] shrink-0 mt-0.5"
                strokeWidth={1.75}
              />
            )}
            {t.variant === 'warning' && (
              <AlertTriangle
                className="h-5 w-5 text-[var(--fh-amber)] shrink-0 mt-0.5"
                strokeWidth={1.75}
              />
            )}
            {t.variant === 'info' && (
              <Info
                className="h-5 w-5 text-[var(--fh-accent)] shrink-0 mt-0.5"
                strokeWidth={1.75}
              />
            )}
            <p className="flex-1 leading-snug text-xs sm:text-sm font-medium">{t.message}</p>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Tutup notifikasi"
              className="min-h-[36px] min-w-[36px] -my-1 -mr-1.5 flex items-center justify-center rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast harus digunakan di dalam ToastProvider');
  return ctx;
}
