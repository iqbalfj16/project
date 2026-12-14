import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Gauge,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { AppPage } from '../../types/finance';
import { hasCompletedOnboarding, markOnboardingCompleted } from '../../utils/onboardingState';
import { Button, ModalShell } from '../ui/DesignSystem';

export { hasCompletedOnboarding, markOnboardingCompleted };

interface OnboardingModalProps {
  open: boolean;
  uid: string;
  onClose: () => void;
  onNavigate: (page: AppPage) => void;
}

export function OnboardingModal({
  open,
  uid,
  onClose,
  onNavigate,
}: OnboardingModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const finish = (targetPage?: AppPage) => {
    markOnboardingCompleted(uid);
    setStep(1);
    onClose();
    if (targetPage) {
      onNavigate(targetPage);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={() => finish()}
      title="Selamat Datang di FINANCE HUB"
      subtitle={`Panduan Cepat · Layar ${step} dari 3`}
      maxWidth="lg"
    >
      <div className="space-y-5">
        {/* Progress Bar */}
        <div className="grid grid-cols-3 gap-2">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`h-1.5 rounded-full transition-colors ${
                idx <= step ? 'bg-[var(--fh-accent)]' : 'bg-[var(--fh-surface-3)]'
              }`}
            />
          ))}
        </div>

        {step === 1 && (
          <div className="space-y-3 py-1">
            <div className="h-12 w-12 rounded-[16px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] flex items-center justify-center">
              <Layers className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <h3 className="font-display text-lg font-bold text-[var(--fh-text)]">
              Kelola Keuangan Pribadi, Keluarga &amp; Bisnis dalam Satu Tempat
            </h3>
            <p className="text-xs sm:text-sm text-[var(--fh-text-muted)] leading-relaxed">
              Pisahkan rekening pribadi, anggaran keluarga, dan kas usaha menggunakan Ruang Kerja terisolasi lengkap dengan alur persetujuan dan jejak audit yang tidak dapat diubah.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs text-[var(--fh-text-secondary)]">
              <div className="rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3">
                <p className="font-semibold text-[var(--fh-text)]">Akun &amp; Rekonsiliasi</p>
                <p className="text-[var(--fh-text-muted)] mt-0.5">
                  Pantau saldo Bank, Tunai, E-Wallet, dan penyesuaian saldo secara akurat.
                </p>
              </div>
              <div className="rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3">
                <p className="font-semibold text-[var(--fh-text)]">Laporan &amp; Ekspor</p>
                <p className="text-[var(--fh-text-muted)] mt-0.5">
                  Unduh laporan CSV maupun ringkasan siap cetak/PDF kapan pun dibutuhkan.
                </p>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3 py-1">
            <div className="h-12 w-12 rounded-[16px] bg-[var(--fh-mint-soft)] text-[var(--fh-mint)] flex items-center justify-center">
              <Gauge className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <h3 className="font-display text-lg font-bold text-[var(--fh-text)]">
              Jaga Arus Kas dengan Jatah Harian, Smart Budget &amp; Jadwal Rutin
            </h3>
            <p className="text-xs sm:text-sm text-[var(--fh-text-muted)] leading-relaxed">
              Hitung batas belanja harian otomatis dari pendapatan bersih Anda, bagi alokasi kebutuhan/keinginan/tabungan, dan jadwalkan tagihan rutin agar tidak terlewat.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => finish('budgets')}
              >
                Buka Smart Budget &amp; Anggaran
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => finish('goals')}
              >
                Lihat Target Tabungan
              </Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3 py-1">
            <div className="h-12 w-12 rounded-[16px] bg-[var(--fh-amber-soft)] text-[var(--fh-amber)] flex items-center justify-center">
              <Sparkles className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <h3 className="font-display text-lg font-bold text-[var(--fh-text)]">
              Catat Transaksi Cepat &amp; Perlindungan Privasi PIN
            </h3>
            <p className="text-xs sm:text-sm text-[var(--fh-text-muted)] leading-relaxed">
              Ketik kalimat bebas, rekam Voice Note, atau foto struk belanja lewat tombol Tulis. Lindungi akses aplikasi dengan PIN 6 digit, Layar Privasi Android, dan cadangan JSON terenkripsi AES-256.
            </p>
            <div className="rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-[var(--fh-mint)] shrink-0" />
                <div className="text-xs">
                  <p className="font-semibold text-[var(--fh-text)]">Keamanan PIN &amp; Backup</p>
                  <p className="text-[var(--fh-text-muted)]">
                    Dapat diaktifkan kapan saja melalui menu Profil &amp; Keamanan.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => finish('profile')}
              >
                Buka Profil
              </Button>
            </div>
          </div>
        )}

        {/* Footer Controls */}
        <div className="pt-2 border-t border-[var(--fh-border)] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => finish()}
            className="text-xs font-medium text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] px-2 py-2 cursor-pointer"
          >
            Lewati Panduan
          </button>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}
              >
                <ArrowLeft className="h-4 w-4" />
                Kembali
              </Button>
            )}
            {step < 3 ? (
              <Button
                type="button"
                size="sm"
                onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}
              >
                Lanjut
                <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={() => finish()}>
                <Check className="h-4 w-4" />
                Mulai Gunakan
              </Button>
            )}
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
