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
        className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-3)]/70 px-3.5 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer fh-press"
      >
        <Download className="h-4 w-4 text-[var(--fh-teal)]" />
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
          className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-3)]/70 px-3.5 text-xs font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer fh-press"
        >
          <Download className="h-4 w-4 text-[var(--fh-teal)]" />
          Pasang di iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 fh-backdrop-enter">
            <div className="w-full max-w-sm rounded-[20px] fh-surface-card fh-surface-modal p-6 fh-sheet-enter">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="font-display text-base font-bold text-[var(--fh-text)]">
                  Pasang FINANCE HUB di iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Tutup panduan instalasi iOS"
                  className="min-h-[48px] min-w-[48px] -mr-2 inline-flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer fh-press"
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
                className="mt-4 w-full min-h-[48px] rounded-[12px] bg-[var(--fh-teal)] hover:bg-[var(--fh-teal-hover)] text-sm font-semibold text-white dark:text-[#0A1020] cursor-pointer fh-press"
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
          className="min-h-[48px] inline-flex items-center gap-1.5 rounded-[12px] bg-[var(--fh-mint)] px-4 text-xs font-semibold text-white dark:text-slate-950 cursor-pointer fh-press"
        >
          <Download className="h-4 w-4" />
          Unduh Update
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Tutup pemberitahuan update"
          className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer fh-press"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
