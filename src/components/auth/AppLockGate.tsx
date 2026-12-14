import { useEffect, useState } from 'react';
import { Delete, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { verifyAndTrackAppLockAttempt } from '../../utils/appLock';

interface AppLockGateProps {
  uid: string;
  userDisplayName: string;
  onUnlocked: () => void;
  onSignOut: () => Promise<void>;
}

const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'BACK'] as const;

export function AppLockGate({
  uid,
  userDisplayName,
  onUnlocked,
  onSignOut,
}: AppLockGateProps) {
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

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
    if (verifying || pin.length >= 6) return;
    setErrorMsg(null);
    setPin((prev) => prev + digit);
  };

  const handleBackspace = () => {
    if (verifying) return;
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
            {verifying ? (
              <ShieldCheck className="h-6 w-6 animate-pulse" />
            ) : (
              <Lock className="h-6 w-6" />
            )}
          </div>
          <h1 className="font-display text-lg font-bold text-[var(--fh-text)]">
            FINANCE HUB Terkunci
          </h1>
          <p className="text-xs text-[var(--fh-text-muted)]">
            Masukkan PIN 6 digit untuk membuka sesi {userDisplayName}
          </p>
        </div>

        {/* 6 PIN dots */}
        <div className="flex items-center justify-center gap-3.5 py-2" aria-label={`${pin.length} dari 6 digit terisi`}>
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
          <p className="text-xs font-medium text-[var(--fh-coral)] min-h-[18px]">
            {errorMsg}
          </p>
        )}

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-3 pt-1">
          {KEYPAD_KEYS.map((key, idx) => {
            if (key === '') {
              return <div key={`empty_${idx}`} />;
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
                  <Delete className="h-5 w-5" />
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleDigit(key)}
                className="min-h-[56px] rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface)] font-mono text-lg font-bold text-[var(--fh-text)] hover:border-[var(--fh-border-strong)] hover:bg-[var(--fh-surface-3)] active:scale-95 transition-all cursor-pointer"
              >
                {key}
              </button>
            );
          })}
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fh-text-muted)] hover:text-[var(--fh-coral)] transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar dari Akun
          </button>
        </div>
      </div>
    </div>
  );
}
