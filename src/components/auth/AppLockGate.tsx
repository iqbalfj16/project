import { useCallback, useEffect, useRef, useState } from 'react';
import { Delete, Fingerprint, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { authenticateWithBiometric, checkBiometricSupport } from '../../lib/capacitor';
import { loadAppLockConfig, verifyAndTrackAppLockAttempt } from '../../utils/appLock';

interface AppLockGateProps {
  uid: string;
  userDisplayName: string;
  onUnlocked: () => void;
  onSignOut: () => Promise<void>;
}

const KEYPAD_KEYS = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'BIOMETRIC',
  '0',
  'BACK',
] as const;

export function AppLockGate({ uid, userDisplayName, onUnlocked, onSignOut }: AppLockGateProps) {
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);

  const cfg = loadAppLockConfig(uid);
  const biometricEnabled = cfg.biometricEnabled;
  const autoTriggeredRef = useRef(false);

  const triggerBiometricUnlock = useCallback(async () => {
    if (verifying || biometricBusy) return;
    const latestCfg = loadAppLockConfig(uid);
    if (!latestCfg.biometricEnabled) return;
    if (latestCfg.lockedUntilMs > Date.now()) {
      const remainingSec = Math.max(1, Math.ceil((latestCfg.lockedUntilMs - Date.now()) / 1000));
      setErrorMsg(`Terlalu banyak percobaan gagal. Coba lagi dalam ${remainingSec} detik.`);
      return;
    }

    setBiometricBusy(true);
    setErrorMsg(null);
    try {
      const res = await authenticateWithBiometric({
        title: 'Buka Kunci FINANCE HUB',
        subtitle: `Verifikasi sidik jari untuk membuka sesi ${userDisplayName}`,
        webauthnCredentialId: latestCfg.webauthnCredentialId,
      });
      if (res.ok) {
        setPin('');
        setErrorMsg(null);
        onUnlocked();
      } else if (res.error && !res.cancelled) {
        setErrorMsg(res.error);
      }
    } finally {
      setBiometricBusy(false);
    }
  }, [uid, userDisplayName, verifying, biometricBusy, onUnlocked]);

  useEffect(() => {
    if (!biometricEnabled) {
      setBiometricAvailable(false);
      return;
    }
    let cancelled = false;
    void checkBiometricSupport().then((status) => {
      if (cancelled) return;
      const canUse =
        status.available && (status.mode === 'native' || Boolean(cfg.webauthnCredentialId));
      setBiometricAvailable(canUse);
      if (canUse && !autoTriggeredRef.current && cfg.lockedUntilMs <= Date.now()) {
        autoTriggeredRef.current = true;
        void triggerBiometricUnlock();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [biometricEnabled, cfg.webauthnCredentialId, cfg.lockedUntilMs, triggerBiometricUnlock]);

  useEffect(() => {
    if (pin.length !== 6 || verifying) return;
    let cancelled = false;
    setVerifying(true);
    void verifyAndTrackAppLockAttempt(uid, pin)
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setPin('');
          setErrorMsg(null);
          onUnlocked();
        } else {
          setErrorMsg(res.error ?? 'PIN salah.');
          setPin('');
        }
      })
      .finally(() => {
        if (!cancelled) setVerifying(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pin, uid, verifying, onUnlocked]);

  const handleDigit = (digit: string) => {
    if (verifying || biometricBusy || pin.length >= 6) return;
    setErrorMsg(null);
    setPin((prev) => prev + digit);
  };

  const handleBackspace = () => {
    if (verifying || biometricBusy) return;
    setPin((prev) => prev.slice(0, -1));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Kunci Keamanan Aplikasi"
      className="fixed inset-0 z-[100] bg-[var(--fh-bg)] flex flex-col items-center justify-center p-6 select-none"
    >
      <div className="w-full max-w-xs space-y-6 text-center">
        <div className="space-y-2">
          <div className="h-14 w-14 rounded-[18px] bg-[var(--fh-accent-soft)] text-[var(--fh-accent)] mx-auto flex items-center justify-center border border-blue-500/25">
            {verifying || biometricBusy ? (
              <ShieldCheck className="h-6 w-6 animate-pulse" aria-hidden="true" />
            ) : (
              <Lock className="h-6 w-6" aria-hidden="true" />
            )}
          </div>
          <h1 className="font-display text-lg font-bold text-[var(--fh-text)]">
            FINANCE HUB Terkunci
          </h1>
          <p className="text-xs text-[var(--fh-text-muted)]">
            {biometricAvailable
              ? `Masukkan PIN 6 digit atau gunakan sidik jari untuk membuka sesi ${userDisplayName}`
              : `Masukkan PIN 6 digit untuk membuka sesi ${userDisplayName}`}
          </p>
        </div>

        {/* 6 PIN dots */}
        <div
          className="flex items-center justify-center gap-3.5 py-2"
          aria-label={`${pin.length} dari 6 digit terisi`}
        >
          {Array.from({ length: 6 }).map((_, idx) => {
            const filled = idx < pin.length;
            return (
              <span
                key={idx}
                className={`h-3.5 w-3.5 rounded-full transition-all duration-150 ${
                  filled
                    ? 'bg-[var(--fh-accent)] scale-110'
                    : 'border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)]'
                }`}
              />
            );
          })}
        </div>

        {errorMsg && (
          <p className="text-xs font-medium text-[var(--fh-coral)] min-h-[18px]">{errorMsg}</p>
        )}

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-3 pt-1">
          {KEYPAD_KEYS.map((key) => {
            if (key === 'BIOMETRIC') {
              if (!biometricAvailable) {
                return <div key="BIOMETRIC_EMPTY" />;
              }
              return (
                <button
                  key="BIOMETRIC"
                  type="button"
                  disabled={biometricBusy || verifying}
                  onClick={() => void triggerBiometricUnlock()}
                  aria-label="Buka kunci dengan sidik jari"
                  title="Buka dengan Sidik Jari"
                  className="min-h-[56px] rounded-[16px] border border-[#1D4ED8]/30 dark:border-[#60A5FA]/35 bg-[var(--fh-accent-soft)] flex items-center justify-center text-[var(--fh-accent)] hover:bg-[var(--fh-accent)] hover:text-white active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                >
                  <Fingerprint className="h-6 w-6" aria-hidden="true" />
                </button>
              );
            }
            if (key === 'BACK') {
              return (
                <button
                  key="BACK"
                  type="button"
                  onClick={handleBackspace}
                  aria-label="Hapus satu digit"
                  className="min-h-[56px] rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] flex items-center justify-center text-[var(--fh-text-secondary)] hover:bg-[var(--fh-surface-3)] active:scale-95 transition-all cursor-pointer"
                >
                  <Delete className="h-5 w-5" aria-hidden="true" />
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleDigit(key)}
                className="min-h-[56px] rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface)] font-mono text-lg font-bold text-[var(--fh-text)] hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-3)] active:scale-95 transition-all cursor-pointer tabular-nums-strict"
              >
                {key}
              </button>
            );
          })}
        </div>

        {biometricAvailable && (
          <button
            type="button"
            disabled={biometricBusy || verifying}
            onClick={() => void triggerBiometricUnlock()}
            className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-xs font-semibold text-[var(--fh-accent)] inline-flex items-center justify-center gap-2 hover:border-[var(--fh-accent)] transition-colors cursor-pointer disabled:opacity-50"
          >
            <Fingerprint className="h-4 w-4" aria-hidden="true" />
            {biometricBusy ? 'Memindai Sidik Jari...' : 'Gunakan Sidik Jari'}
          </button>
        )}

        <div className="pt-1">
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="min-h-[48px] px-4 rounded-[12px] inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Keluar dari Akun
          </button>
        </div>
      </div>
    </div>
  );
}
