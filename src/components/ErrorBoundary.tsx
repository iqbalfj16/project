import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RefreshCw, RotateCcw } from 'lucide-react';
import { logAppError, redactSensitiveText } from '../services/errorReporting';

interface Props {
  children: ReactNode;
  variant?: 'global' | 'page';
  pageName?: string;
  onNavigateHome?: () => void;
  onRetry?: () => void;
}

interface State {
  hasError: boolean;
  message: string;
  eventId: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
    eventId: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let displayMsg = error.message;
    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        path?: string;
        operationType?: string;
      };
      if (parsed && parsed.error) {
        displayMsg = `Operasi database (${parsed.operationType ?? 'akses'}) pada ${parsed.path ?? 'dokumen'} gagal: ${parsed.error}`;
      }
    } catch {
      // Keep raw message if not JSON
    }
    return {
      hasError: true,
      message: redactSensitiveText(displayMsg),
      eventId: '',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    const scope = this.props.pageName
      ? `ErrorBoundary:${this.props.pageName}`
      : 'ErrorBoundary:Global';
    const evt = logAppError(scope, error, {
      variant: this.props.variant ?? 'global',
      hasComponentStack: Boolean(errorInfo.componentStack),
    });
    this.setState({ eventId: evt.eventId });
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, message: '', eventId: '' });
    this.props.onRetry?.();
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      const isPage = this.props.variant === 'page';

      return (
        <div
          role="alert"
          className={
            isPage
              ? 'min-h-[380px] flex items-center justify-center p-4 sm:p-6'
              : 'min-h-screen flex items-center justify-center bg-[var(--fh-bg)] p-6'
          }
        >
          <div className="w-full max-w-lg rounded-[20px] fh-surface-card fh-surface-modal p-6 sm:p-8 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--fh-coral-soft)] text-[var(--fh-coral)]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="font-display text-xl font-bold text-[var(--fh-text)]">
              {isPage ? 'Gagal Memuat Halaman Ini' : 'Terjadi Gangguan Aplikasi'}
            </h1>
            <p className="mt-2 text-sm text-[var(--fh-text-muted)] leading-relaxed">
              {this.state.message ||
                'Sistem mengalami kesalahan tak terduga saat memproses tampilan keuangan Anda.'}
            </p>
            {this.state.eventId ? (
              <p className="mt-2 text-xs font-mono text-[var(--fh-text-muted)]">
                Kode Referensi: {this.state.eventId.slice(0, 12)}
              </p>
            ) : null}

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={this.handleRetry}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-[12px] bg-[var(--fh-teal)] hover:bg-[var(--fh-teal-hover)] px-4 py-3 text-sm font-semibold text-white dark:text-[#0A1020] cursor-pointer fh-press"
              >
                <RotateCcw className="h-4 w-4" />
                Coba Lagi
              </button>

              {isPage && this.props.onNavigateHome ? (
                <button
                  type="button"
                  onClick={() => {
                    this.handleRetry();
                    this.props.onNavigateHome?.();
                  }}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] px-4 py-3 text-sm font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer fh-press"
                >
                  <Home className="h-4 w-4" />
                  Kembali ke Beranda
                </button>
              ) : (
                <button
                  type="button"
                  onClick={this.handleReload}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] px-4 py-3 text-sm font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer fh-press"
                >
                  <RefreshCw className="h-4 w-4" />
                  Muat Ulang Halaman
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
