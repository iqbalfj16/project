import { useEffect, useState } from 'react';
import { Download, RefreshCw, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../../hooks/useNetworkAndPWA';
import {
  checkAndroidApkUpdate,
  openExternalUrl,
  type ApkUpdateInfo,
} from '../../lib/capacitor';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
      >
        <Download className="h-3.5 w-3.5 text-[#16A36A]" />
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
          className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#16A36A]" />
          Pasang di iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Pasang FINANCE HUB di iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                1. Ketuk ikon <strong>Bagikan (Share)</strong> di bilah Safari.<br />
                2. Gulir ke bawah lalu pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full min-h-[40px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] text-xs font-semibold text-white cursor-pointer"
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
      className="mb-4 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-4 py-2.5 flex items-center gap-3 text-xs text-amber-900 dark:text-amber-200"
    >
      <WifiOff className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
      <p className="leading-snug">
        <strong>Mode Offline Aktif.</strong> Anda tetap dapat melihat data tersimpan serta mencatat, mengedit, dan menghapus transaksi. Perubahan akan disinkronkan otomatis saat perangkat kembali online.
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
      className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-950 dark:text-emerald-100"
    >
      <div className="flex items-start sm:items-center gap-2.5">
        <RefreshCw className="h-4 w-4 text-[#16A36A] shrink-0 mt-0.5 sm:mt-0" />
        <p className="leading-snug">
          <strong>Pembaruan Aplikasi Tersedia ({updateInfo.versionName}).</strong> Unduh APK terbaru untuk memperbarui fitur tanpa menghapus data.
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => void openExternalUrl(updateInfo.downloadUrl)}
          className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#16A36A] px-3 text-[11px] font-semibold text-white cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          Unduh Update
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Tutup pemberitahuan update"
          className="p-1.5 rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
