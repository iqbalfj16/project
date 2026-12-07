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
      <div className="min-h-screen flex items-center justify-center bg-[#F5F7FA] dark:bg-[#0B1120] p-6">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8">
          <div className="flex items-center justify-between mb-6">
            <span className="text-lg font-bold tracking-tight text-[#14213D] dark:text-white">
              FINANCE HUB
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ubah tema"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
          <div className="h-12 w-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-[#16A36A] flex items-center justify-center mb-4">
            <Mail className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Verifikasi Alamat Email Anda
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Demi keamanan data keuangan Anda, tautan verifikasi telah dikirim ke{' '}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {firebaseUser.email}
            </span>
            . Klik tautan pada email tersebut lalu tekan tombol periksa status di bawah ini.
          </p>

          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={async () => {
                setSubmitting(true);
                try {
                  await refreshAuthUser();
                  showToast('Status verifikasi diperiksa.', 'info');
                } finally {
                  setSubmitting(false);
                }
              }}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 py-2.5 text-sm font-medium text-white hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer"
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
                  showToast(err instanceof Error ? err.message : 'Gagal mengirim ulang email.', 'error');
                } finally {
                  setSubmitting(false);
                }
              }}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Kirim Ulang Email Verifikasi
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full min-h-[44px] text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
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
    <div className="min-h-screen bg-[#F5F7FA] dark:bg-[#0B1120] flex flex-col lg:flex-row">
      {/* Left Brand Showcase */}
      <div className="lg:w-[46%] bg-[#14213D] text-white p-8 lg:p-14 flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-[#16A36A] flex items-center justify-center font-bold text-white text-base">
              FH
            </div>
            <span className="text-lg font-bold tracking-tight whitespace-nowrap">
              FINANCE HUB
            </span>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Ubah tema tampilan"
            className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-white/15 text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="my-10 lg:my-0 max-w-md">
          <p className="text-xs font-medium tracking-wide text-emerald-400 mb-3">
            Platform Keuangan Terintegrasi
          </p>
          <h1 className="text-3xl lg:text-4xl font-bold leading-tight text-balance">
            Kendali penuh atas keuangan pribadi, keluarga, dan bisnis Anda.
          </h1>
          <p className="mt-4 text-sm lg:text-base text-slate-300 leading-relaxed">
            Kelola arus kas, alokasi anggaran, persetujuan pengeluaran berjenjang, dan pencatatan akun dalam ruang kerja yang terisolasi dan aman.
          </p>

          <div className="mt-8 space-y-4 border-t border-white/10 pt-6 text-sm text-slate-200">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-[#16A36A] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Isolasi Ruang Kerja &amp; RBAC</p>
                <p className="text-xs text-slate-300 mt-0.5">
                  Pemisahan ketat antara data pribadi, keluarga, dan entitas bisnis dengan peran Pemilik, Keuangan, Penyetuju, dan Anggota.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#16A36A] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">Akuntansi Rupiah &amp; Audit Trail</p>
                <p className="text-xs text-slate-300 mt-0.5">
                  Pembaruan saldo atomik tanpa penghitungan ganda transfer, lengkap dengan riwayat audit yang tidak dapat diubah.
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
          className="hidden lg:flex absolute top-6 right-6 min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8">
          {/* Segmented Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mb-6">
            <button
              type="button"
              onClick={() => handleModeChange('login')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-900 text-[#14213D] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('register')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white dark:bg-slate-900 text-[#14213D] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Daftar
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('forgot')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'forgot'
                  ? 'bg-white dark:bg-slate-900 text-[#14213D] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Lupa Sandi
            </button>
          </div>

          <div className="mb-6">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {mode === 'login'
                ? 'Masuk ke Akun Anda'
                : mode === 'register'
                ? 'Buat Akun Baru'
                : 'Atur Ulang Kata Sandi'}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {mode === 'login'
                ? 'Akses dasbor keuangan pribadi, keluarga, dan bisnis.'
                : mode === 'register'
                ? 'Mulai kelola arus kas dan anggaran Anda secara terstruktur.'
                : 'Masukkan email terdaftar untuk menerima tautan pemulihan.'}
            </p>
          </div>

          {authError && (
            <div className="mb-5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300 leading-relaxed">
              {authError}
            </div>
          )}

          {resetSent && mode === 'forgot' && (
            <div className="mb-5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
              Tautan pengaturan ulang kata sandi telah dikirim ke email Anda. Periksa kotak masuk atau folder spam.
            </div>
          )}

          {/* Primary Google Sign-In */}
          {mode !== 'forgot' && (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignIn}
                className="w-full min-h-[44px] flex items-center justify-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition-colors disabled:opacity-50 cursor-pointer"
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
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs text-slate-400">atau menggunakan email</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nama Lengkap
                </label>
                <div className="relative">
                  <UserIcon className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#14213D] dark:focus:ring-[#16A36A]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Alamat Email
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@perusahaan.co.id"
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#14213D] dark:focus:ring-[#16A36A]"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-11 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#14213D] dark:focus:ring-[#16A36A]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Konfirmasi Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi kata sandi"
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#14213D] dark:focus:ring-[#16A36A]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 transition-opacity disabled:opacity-50 cursor-pointer"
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
