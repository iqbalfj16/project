import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let displayMsg = error.message;
    try {
      const parsed = JSON.parse(error.message) as { error?: string; path?: string; operationType?: string };
      if (parsed && parsed.error) {
        displayMsg = `Operasi database (${parsed.operationType ?? 'akses'}) pada ${parsed.path ?? 'dokumen'} gagal: ${parsed.error}`;
      }
    } catch {
      // keep raw message
    }
    return { hasError: true, message: displayMsg };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('ErrorBoundary menangkap kesalahan:', error, errorInfo);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--fh-bg)] p-6">
          <div className="w-full max-w-lg rounded-[24px] fh-surface-card p-8 text-center shadow-2xl">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--fh-coral-soft)] text-[var(--fh-coral)]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="font-display text-xl font-bold text-[var(--fh-text)]">
              Terjadi Gangguan Aplikasi
            </h1>
            <p className="mt-2 text-sm text-[var(--fh-text-muted)] leading-relaxed">
              {this.state.message || 'Sistem mengalami kesalahan tak terduga saat memuat data keuangan.'}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-6 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-[14px] bg-[#2563EB] dark:bg-[#3B82F6] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 transition-opacity cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
