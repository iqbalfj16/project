import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  RefreshCw,
  ShieldCheck,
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

  // Verification gate if user registered via email/password and hasn't verified yet
  if (firebaseUser && !firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--fh-bg)] p-6">
        <div className="w-full max-w-md rounded-[20px] fh-surface-card fh-surface-modal p-6 sm:p-8">
          <div className="flex items-center justify-between mb-6">
            <span className="font-display text-lg font-bold tracking-tight text-[var(--fh-text)]">
              FINANCE HUB
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ubah tema"
              className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-3)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] cursor-pointer fh-press"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
          <div className="h-14 w-14 rounded-full bg-[var(--fh-teal-soft)] text-[var(--fh-teal)] flex items-center justify-center mb-4">
            <Mail className="h-6 w-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-[var(--fh-text)]">
            Verifikasi Alamat Email Anda
          </h1>
          <p className="mt-2 text-sm text-[var(--fh-text-muted)] leading-relaxed">
            Demi keamanan data keuangan Anda, tautan verifikasi telah dikirim ke{' '}
            <span className="font-semibold text-[var(--fh-text)]">{firebaseUser.email}</span>. Klik
            tautan pada email tersebut lalu tekan tombol periksa status di bawah ini.
          </p>

          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                setSubmitting(true);
                try {
                  const verified = await refreshAuthUser();
                  if (verified) {
                    showToast('Email berhasil diverifikasi! Memuat ruang kerja Anda...', 'success');
                  } else {
                    showToast(
                      'Email belum terdeteksi terverifikasi. Klik tautan di inbox/spam Anda lalu tekan tombol ini lagi.',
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
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-[12px] bg-[var(--fh-teal)] hover:bg-[var(--fh-teal-hover)] px-4 py-3 text-sm font-semibold text-white dark:text-[#0A1020] disabled:opacity-50 cursor-pointer fh-press"
            >
              <RefreshCw className={`h-4 w-4 ${submitting ? 'animate-spin' : ''}`} />
              Saya Sudah Verifikasi Email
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
              className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-3)]/70 px-4 py-3 text-sm font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] cursor-pointer fh-press"
            >
              Kirim Ulang Email Verifikasi
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full min-h-[48px] rounded-[12px] text-sm font-medium text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer fh-press"
            >
              Keluar &amp; Gunakan Akun Lain
            </button>
          </div>
        </div>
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
    <div className="min-h-screen bg-[var(--fh-bg)] flex flex-col lg:flex-row">
      {/* Left Brand Showcase (Private Banking Midnight Navy) */}
      <div className="lg:w-[46%] fh-surface-hero text-white p-8 pt-[calc(env(safe-area-inset-top,0px)+2rem)] lg:p-14 flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-[12px] bg-[#101A31] border border-[#E5C158]/45 flex items-center justify-center font-display font-bold text-[#E5C158] text-sm">
              FH
            </div>
            <div>
              <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap block">
                FINANCE HUB
              </span>
              <span className="text-xs font-medium tracking-wider uppercase text-slate-300 block">
                Manajemen Keuangan
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Ubah tema tampilan"
            className="lg:hidden min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] border border-white/15 text-slate-200 hover:bg-white/10 cursor-pointer fh-press"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="my-10 lg:my-0 max-w-md">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#5EEAD4] mb-3">
            Dompet Digital &amp; Catatan Keuangan
          </p>
          <h1 className="font-display text-3xl lg:text-4xl font-bold leading-tight text-balance">
            Kendali penuh atas keuangan pribadi, keluarga, dan bisnis Anda.
          </h1>
          <p className="mt-4 text-sm lg:text-base text-slate-300 leading-relaxed">
            Kelola arus kas, alokasi anggaran Smart Budget, jatah harian otomatis, persetujuan
            berjenjang, dan pencatatan akun dalam ruang kerja yang terisolasi dan aman.
          </p>

          <div className="mt-8 space-y-4 border-t border-white/10 pt-6 text-sm text-slate-200">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-[#34D399] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Isolasi Ruang Kerja &amp; RBAC</p>
                <p className="text-xs text-slate-300 mt-0.5">
                  Pemisahan ketat antara data pribadi, keluarga, dan entitas bisnis dengan peran
                  Pemilik, Keuangan, Penyetuju, dan Anggota.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#2DD4BF] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Akuntansi Rupiah &amp; Audit Trail</p>
                <p className="text-xs text-slate-300 mt-0.5">
                  Pembaruan saldo atomik tanpa penghitungan ganda transfer, lengkap dengan riwayat
                  audit yang tidak dapat diubah.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="text-xs text-slate-400">
          FINANCE HUB · Manajemen Keuangan Indonesia (IDR)
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="flex-1 flex flex-col justify-center items-center p-6 sm:p-10 lg:p-14 relative">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Ubah tema tampilan"
          className="hidden lg:flex absolute top-6 right-6 min-h-[48px] min-w-[48px] items-center justify-center rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] text-[var(--fh-text-secondary)] hover:text-[var(--fh-text)] cursor-pointer fh-press"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <div className="w-full max-w-md rounded-[20px] fh-surface-card fh-surface-modal p-6 sm:p-8">
          {/* Segmented Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1.5 rounded-[12px] bg-[var(--fh-surface-1)] border border-[var(--fh-border)] mb-6">
            <button
              type="button"
              onClick={() => handleModeChange('login')}
              className={`min-h-[48px] rounded-[12px] text-xs font-semibold cursor-pointer fh-press ${
                mode === 'login'
                  ? 'bg-[var(--fh-surface-3)] text-[var(--fh-teal)] border border-[var(--fh-teal)]/35 shadow-xs'
                  : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('register')}
              className={`min-h-[48px] rounded-[12px] text-xs font-semibold cursor-pointer fh-press ${
                mode === 'register'
                  ? 'bg-[var(--fh-surface-3)] text-[var(--fh-teal)] border border-[var(--fh-teal)]/35 shadow-xs'
                  : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
              }`}
            >
              Daftar
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('forgot')}
              className={`min-h-[48px] rounded-[12px] text-xs font-semibold cursor-pointer fh-press ${
                mode === 'forgot'
                  ? 'bg-[var(--fh-surface-3)] text-[var(--fh-teal)] border border-[var(--fh-teal)]/35 shadow-xs'
                  : 'text-[var(--fh-text-muted)] hover:text-[var(--fh-text)]'
              }`}
            >
              Lupa Sandi
            </button>
          </div>

          <div className="mb-6">
            <h2 className="font-display text-xl font-bold text-[var(--fh-text)]">
              {mode === 'login'
                ? 'Masuk ke Akun Anda'
                : mode === 'register'
                  ? 'Buat Akun Baru'
                  : 'Atur Ulang Kata Sandi'}
            </h2>
            <p className="mt-1 text-sm text-[var(--fh-text-muted)]">
              {mode === 'login'
                ? 'Akses dasbor keuangan pribadi, keluarga, dan bisnis.'
                : mode === 'register'
                  ? 'Mulai kelola arus kas dan anggaran Anda secara terstruktur.'
                  : 'Masukkan email terdaftar untuk menerima tautan pemulihan.'}
            </p>
          </div>

          {authError && (
            <div className="mb-5 rounded-[12px] border border-rose-500/25 bg-[var(--fh-coral-soft)] px-4 py-3 text-xs text-[var(--fh-coral)] leading-relaxed">
              {authError}
            </div>
          )}

          {resetSent && mode === 'forgot' && (
            <div className="mb-5 rounded-[12px] border border-emerald-500/25 bg-[var(--fh-mint-soft)] px-4 py-3 text-xs text-[var(--fh-mint)] leading-relaxed">
              Tautan pengaturan ulang kata sandi telah dikirim ke email Anda. Periksa kotak masuk
              atau folder spam.
            </div>
          )}

          {/* Primary Google Sign-In */}
          {mode !== 'forgot' && (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignIn}
                className="w-full min-h-[48px] flex items-center justify-center gap-3 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-3)]/80 px-4 py-3 text-sm font-semibold text-[var(--fh-text)] hover:bg-[var(--fh-surface-3)] disabled:opacity-50 cursor-pointer fh-press"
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

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-[var(--fh-border)]" />
                <span className="text-xs text-[var(--fh-text-muted)]">atau menggunakan email</span>
                <div className="h-px flex-1 bg-[var(--fh-border)]" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5">
                  Nama Lengkap
                </label>
                <div className="relative">
                  <UserIcon className="h-4 w-4 text-[var(--fh-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] pl-10 pr-3.5 text-base text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-teal)]/35 focus:border-[var(--fh-teal)]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5">
                Alamat Email
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-[var(--fh-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@perusahaan.co.id"
                  className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] pl-10 pr-3.5 text-base text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-teal)]/35 focus:border-[var(--fh-teal)]"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div>
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5">
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-[var(--fh-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] pl-10 pr-12 text-base text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-teal)]/35 focus:border-[var(--fh-teal)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    className="absolute right-0 top-1/2 -translate-y-1/2 min-h-[48px] min-w-[48px] flex items-center justify-center rounded-[12px] text-[var(--fh-text-muted)] hover:text-[var(--fh-text)] cursor-pointer fh-press"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1.5">
                  Konfirmasi Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-[var(--fh-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi kata sandi"
                    className="w-full min-h-[48px] rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] pl-10 pr-3.5 text-base text-[var(--fh-text)] placeholder:text-[var(--fh-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--fh-teal)]/35 focus:border-[var(--fh-teal)]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-[12px] bg-[var(--fh-teal)] hover:bg-[var(--fh-teal-hover)] px-4 py-3 text-sm font-semibold text-white dark:text-[#0A1020] disabled:opacity-50 cursor-pointer fh-press"
            >
              <span>
                {submitting
                  ? 'Memproses...'
                  : mode === 'login'
                    ? 'Masuk'
                    : mode === 'register'
                      ? 'Buat Akun'
                      : 'Kirim Tautan Pemulihan'}
              </span>
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
