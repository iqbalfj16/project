import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  RefreshCw,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../ToastProvider';

type AuthMode = 'login' | 'register' | 'forgot';

export function AuthScreen() {
  const {
    firebaseUser,
    authError,
    clearAuthError,
    loginWithGoogle,
    loginWithEmail,
    registerWithEmail,
    sendResetPassword,
    resendVerificationEmail,
    refreshAuthUser,
    logout,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const brandHeader = (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2.5">
        <div className="h-9 w-9 rounded-[10px] bg-[#14213D] dark:bg-[var(--fh-surface-3)] border border-[#14213D]/10 dark:border-[var(--fh-border-strong)] flex items-center justify-center font-display text-sm font-bold tracking-tight text-white">
          FH
        </div>
        <div className="leading-tight">
          <span className="font-display text-base font-bold tracking-tight text-[var(--fh-text)] block">
            FINANCE HUB
          </span>
          <span className="text-xs text-[var(--fh-text-muted)] block">Catatan Keuangan</span>
        </div>
      </div>

      <button
        type="button"
        onClick={toggleTheme}
        aria-label={theme === 'dark' ? 'Gunakan mode terang' : 'Gunakan mode gelap'}
        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[10px] border border-[var(--fh-border)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] hover:border-[var(--fh-border-strong)] cursor-pointer fh-press"
      >
        {theme === 'dark' ? (
          <Sun className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Moon className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );

  // Verification gate if user registered via email/password and hasn't verified yet
  if (firebaseUser && !firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen bg-[var(--fh-bg)] flex flex-col justify-between px-4 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+1.5rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]">
        <div className="w-full max-w-[420px] mx-auto">{brandHeader}</div>

        <main className="w-full max-w-[420px] mx-auto my-8">
          <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-6 sm:p-7">
            <div className="h-12 w-12 rounded-[12px] bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] flex items-center justify-center mb-4">
              <Mail className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="font-display text-xl font-bold text-[var(--fh-text)]">
              Verifikasi Email Anda
            </h1>
            <p className="mt-2 text-sm text-[var(--fh-text-secondary)] leading-relaxed">
              Tautan verifikasi telah dikirim ke{' '}
              <span className="font-semibold text-[var(--fh-text)]">{firebaseUser.email}</span>.
              Buka email tersebut, klik tautannya, lalu periksa status di bawah ini.
            </p>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    const verified = await refreshAuthUser();
                    if (verified) {
                      showToast(
                        'Email berhasil diverifikasi! Memuat ruang kerja Anda...',
                        'success'
                      );
                    } else {
                      showToast(
                        'Email belum terverifikasi. Klik tautan di inbox/spam Anda lalu coba lagi.',
                        'info'
                      );
                    }
                  } catch (err) {
                    showToast(
                      err instanceof Error ? err.message : 'Gagal memeriksa status verifikasi.',
                      'error'
                    );
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-[12px] bg-[var(--fh-teal)] hover:bg-[var(--fh-teal-hover)] px-4 text-sm font-semibold text-white dark:text-[#0A1020] disabled:opacity-50 cursor-pointer fh-press"
              >
                <RefreshCw
                  className={`h-4 w-4 ${submitting ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Saya Sudah Verifikasi
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    await resendVerificationEmail();
                    showToast('Email verifikasi baru telah dikirim.', 'success');
                  } catch (err) {
                    showToast(
                      err instanceof Error ? err.message : 'Gagal mengirim ulang email.',
                      'error'
                    );
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] px-4 text-sm font-medium text-[var(--fh-text)] hover:bg-[var(--fh-surface-1)] cursor-pointer fh-press"
              >
                Kirim Ulang Email
              </button>
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full min-h-[44px] rounded-[12px] text-sm font-medium text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer fh-press"
              >
                Keluar &amp; Gunakan Akun Lain
              </button>
            </div>
          </div>
        </main>

        <footer className="w-full max-w-[420px] mx-auto text-center text-xs text-[var(--fh-text-muted)]">
          FINANCE HUB · Keuangan Rupiah (IDR)
        </footer>
      </div>
    );
  }

  const handleModeChange = (next: AuthMode) => {
    clearAuthError();
    setResetSent(false);
    setMode(next);
  };

  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch {
      // handled in AuthContext state
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearAuthError();

    if (mode === 'register') {
      if (!name.trim()) {
        showToast('Nama lengkap wajib diisi.', 'error');
        return;
      }
      if (password.length < 6) {
        showToast('Kata sandi minimal 6 karakter.', 'error');
        return;
      }
      if (password !== confirmPassword) {
        showToast('Konfirmasi kata sandi tidak cocok.', 'error');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await loginWithEmail(email, password);
      } else if (mode === 'register') {
        await registerWithEmail(name, email, password);
        showToast('Akun berhasil dibuat. Periksa kotak masuk email untuk verifikasi.', 'success');
      } else {
        await sendResetPassword(email);
        setResetSent(true);
        showToast('Tautan atur ulang kata sandi telah dikirim ke email Anda.', 'success');
      }
    } catch {
      // error displayed via authError
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--fh-bg)] flex flex-col justify-between px-4 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+1.5rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]">
      {/* Top Bar */}
      <header className="w-full max-w-[420px] mx-auto">{brandHeader}</header>

      {/* Main Auth Card */}
      <main className="w-full max-w-[420px] mx-auto my-8">
        <div className="mb-5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--fh-text)]">
            {mode === 'login'
              ? 'Selamat datang kembali'
              : mode === 'register'
                ? 'Buat akun baru'
                : 'Atur ulang kata sandi'}
          </h1>
          <p className="mt-1 text-sm text-[var(--fh-text-secondary)]">
            {mode === 'login'
              ? 'Catat dan pantau keuangan Anda dengan rapi.'
              : mode === 'register'
                ? 'Dompet dan kategori harian sudah disiapkan otomatis.'
                : 'Masukkan email terdaftar untuk menerima tautan pemulihan.'}
          </p>
        </div>

        <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-5 sm:p-7">
          {mode !== 'forgot' ? (
            <div
              role="tablist"
              aria-label="Pilih masuk atau daftar"
              className="grid grid-cols-2 gap-1 p-1 rounded-[12px] bg-[var(--fh-surface-1)] border border-[var(--fh-border)] mb-5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => handleModeChange('login')}
                className={`min-h-[44px] rounded-[9px] text-sm font-semibold cursor-pointer fh-press ${
                  mode === 'login'
                    ? 'bg-[var(--fh-surface)] text-[var(--fh-text)] border border-[var(--fh-border)]'
                    : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => handleModeChange('register')}
                className={`min-h-[44px] rounded-[9px] text-sm font-semibold cursor-pointer fh-press ${
                  mode === 'register'
                    ? 'bg-[var(--fh-surface)] text-[var(--fh-text)] border border-[var(--fh-border)]'
                    : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
                }`}
              >
                Daftar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => handleModeChange('login')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] mb-5 min-h-[36px] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Kembali ke Masuk
            </button>
          )}

          {authError && (
            <div className="mb-4 rounded-[12px] border border-rose-500/25 bg-[var(--fh-coral-soft)] px-3.5 py-3 text-xs text-[var(--fh-coral)] leading-relaxed">
              {authError}
            </div>
          )}

          {resetSent && mode === 'forgot' && (
            <div className="mb-4 rounded-[12px] border border-emerald-500/25 bg-[var(--fh-mint-soft)] px-3.5 py-3 text-xs text-[var(--fh-mint)] leading-relaxed">
              Tautan pengaturan ulang kata sandi telah dikirim. Periksa kotak masuk atau folder spam
              email Anda.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
                >
                  Nama Lengkap
                </label>
                <div className="relative">
                  <UserIcon
                    className="h-4 w-4 text-[var(--fh-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-name"
                    type="text"
                    required
                    autoComplete="name"
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-bg)] pl-10 pr-3.5 text-base text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-teal)]/30 focus:border-[var(--fh-teal)]"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
              >
                Email
              </label>
              <div className="relative">
                <Mail
                  className="h-4 w-4 text-[var(--fh-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-bg)] pl-10 pr-3.5 text-base text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-teal)]/30 focus:border-[var(--fh-teal)]"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="auth-password"
                    className="text-xs font-medium text-[var(--fh-text-secondary)]"
                  >
                    Kata Sandi
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => handleModeChange('forgot')}
                      className="text-xs font-medium text-[var(--fh-teal)] hover:underline cursor-pointer"
                    >
                      Lupa kata sandi?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock
                    className="h-4 w-4 text-[var(--fh-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-bg)] pl-10 pr-12 text-base text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-teal)]/30 focus:border-[var(--fh-teal)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute right-0 top-1/2 -translate-y-1/2 min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer fh-press"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5"
                >
                  Konfirmasi Kata Sandi
                </label>
                <div className="relative">
                  <Lock
                    className="h-4 w-4 text-[var(--fh-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi kata sandi"
                    className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-bg)] pl-10 pr-3.5 text-base text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-teal)]/30 focus:border-[var(--fh-teal)]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] inline-flex items-center justify-center rounded-[12px] bg-[#14213D] hover:bg-[#1E2F54] dark:bg-[var(--fh-teal)] dark:hover:bg-[var(--fh-teal-hover)] px-4 text-sm font-semibold text-white dark:text-[#0A1020] disabled:opacity-50 cursor-pointer fh-press"
            >
              {submitting
                ? 'Memproses...'
                : mode === 'login'
                  ? 'Masuk'
                  : mode === 'register'
                    ? 'Buat Akun'
                    : 'Kirim Tautan Pemulihan'}
            </button>
          </form>

          {mode !== 'forgot' && (
            <>
              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-[var(--fh-border)]" />
                <span className="text-xs text-[var(--fh-text-muted)]">atau</span>
                <div className="h-px flex-1 bg-[var(--fh-border)]" />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignIn}
                className="w-full min-h-[48px] flex items-center justify-center gap-2.5 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] px-4 text-sm font-medium text-[var(--fh-text)] hover:bg-[var(--fh-surface-1)] disabled:opacity-50 cursor-pointer fh-press"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>{mode === 'login' ? 'Masuk dengan Google' : 'Daftar dengan Google'}</span>
              </button>
            </>
          )}
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="w-full max-w-[420px] mx-auto text-center text-xs text-[var(--fh-text-muted)]">
        FINANCE HUB · Keuangan Rupiah (IDR)
      </footer>
    </div>
  );
}
