import { useEffect, useState } from 'react';
import { Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../../hooks/useNetworkAndPWA';
import { checkAndroidApkUpdate, openExternalUrl, type ApkUpdateInfo } from '../../lib/capacitor';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-3)]/70 px-3 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer"
      >
        <Download className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
        Pasang Aplikasi (PWA)
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-3)]/70 px-3 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] transition-colors cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[var(--fh-accent)]" />
          Pasang di iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-[22px] fh-surface-card fh-surface-modal p-6">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-display text-base font-bold text-[var(--fh-text)]">
                  Pasang FINANCE HUB di iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1.5 rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-[var(--fh-text-muted)] leading-relaxed">
                1. Ketuk ikon <strong>Bagikan (Share)</strong> di bilah Safari.
                <br />
                2. Gulir ke bawah lalu pilih{' '}
                <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full min-h-[42px] rounded-[14px] bg-[var(--fh-accent)] text-xs font-semibold text-white cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="mb-4 rounded-[16px] border border-amber-500/25 bg-[var(--fh-amber-soft)] px-4 py-2.5 flex items-center gap-3 text-xs text-[var(--fh-amber)]"
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      <p className="leading-snug">
        <strong>Mode Offline Aktif.</strong> Anda tetap dapat melihat data tersimpan serta mencatat,
        mengedit, dan menghapus transaksi. Perubahan akan disinkronkan otomatis saat perangkat
        kembali online.
      </p>
    </div>
  );
}

export function AppUpdateBanner() {
  const isOnline = useOnlineStatus();
  const [updateInfo, setUpdateInfo] = useState<ApkUpdateInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!isOnline) return;
    let active = true;
    void checkAndroidApkUpdate().then((info) => {
      if (active && info) {
        setUpdateInfo(info);
      }
    });
    return () => {
      active = false;
    };
  }, [isOnline]);

  if (!updateInfo || dismissed) return null;

  return (
    <div
      role="status"
      className="mb-4 rounded-[16px] border border-emerald-500/25 bg-[var(--fh-mint-soft)] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--fh-text)]"
    >
      <div className="flex items-start sm:items-center gap-2.5">
        <RefreshCw className="h-4 w-4 text-[var(--fh-mint)] shrink-0 mt-0.5 sm:mt-0" />
        <p className="leading-snug">
          <strong>Pembaruan Aplikasi Tersedia ({updateInfo.versionName}).</strong> Unduh APK terbaru
          untuk memperbarui fitur tanpa menghapus data.
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => void openExternalUrl(updateInfo.downloadUrl)}
          className="min-h-[36px] inline-flex items-center gap-1.5 rounded-[12px] bg-[var(--fh-mint)] px-3 text-[11px] font-semibold text-slate-950 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          Unduh Update
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Tutup pemberitahuan update"
          className="p-1.5 rounded-[10px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
