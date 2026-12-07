import { useEffect, useState, type FormEvent } from 'react';
import { Lock, Moon, Sun, User as UserIcon } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { updateUserProfileData } from '../../services/workspaceService';
import { useToast } from '../ToastProvider';

export function ProfileSettingsView() {
  const {
    firebaseUser,
    userProfile,
    userPrivateInfo,
    updateProfileInfo,
    changePassword,
  } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();

  const [displayName, setDisplayName] = useState(
    userProfile?.displayName || firebaseUser?.displayName || ''
  );
  const [phone, setPhone] = useState(userPrivateInfo?.phone || '');
  const [photoURL, setPhotoURL] = useState(userProfile?.photoURL || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    if (userProfile?.displayName) {
      setDisplayName(userProfile.displayName);
    }
    if (userProfile?.photoURL !== undefined) {
      setPhotoURL(userProfile.photoURL || '');
    }
  }, [userProfile?.displayName, userProfile?.photoURL]);

  useEffect(() => {
    if (userPrivateInfo?.phone !== undefined) {
      setPhone(userPrivateInfo.phone || '');
    }
  }, [userPrivateInfo?.phone]);

  const hasPasswordProvider = Boolean(
    firebaseUser?.providerData.some((p) => p.providerId === 'password')
  );

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateProfileInfo({
        displayName,
        phone,
        photoURL: photoURL.trim() || undefined,
      });
      showToast('Profil pengguna berhasil diperbarui.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui profil.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleThemeChange = async (next: 'light' | 'dark') => {
    setTheme(next);
    if (firebaseUser) {
      try {
        await updateUserProfileData(firebaseUser.uid, { theme: next });
      } catch {
        // local preference already saved
      }
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      showToast('Kata sandi baru minimal 6 karakter.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      showToast('Kata sandi berhasil diperbarui.', 'success');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah kata sandi.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          Profil &amp; Pengaturan
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Kelola identitas akun, preferensi tampilan, dan keamanan sesi Anda
        </p>
      </div>

      {/* Profile Form */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
      >
        <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          {userProfile?.photoURL ? (
            <img
              src={userProfile.photoURL}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="h-12 w-12 rounded-full object-cover border border-slate-200 dark:border-slate-700"
            />
          ) : (
            <div className="h-12 w-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
              <UserIcon className="h-5 w-5" />
            </div>
          )}
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {userProfile?.displayName || firebaseUser?.displayName || 'Pengguna'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {userPrivateInfo?.email || firebaseUser?.email || '-'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Nama Tampilan
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Nomor Telepon (Terisolasi)
            </label>
            <input
              type="tel"
              maxLength={30}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+62 812..."
              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              URL Foto Profil (Opsional)
            </label>
            <input
              type="url"
              maxLength={500}
              value={photoURL}
              onChange={(e) => setPhotoURL(e.target.value)}
              placeholder="https://..."
              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="min-h-[42px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {savingProfile ? 'Menyimpan...' : 'Simpan Profil'}
          </button>
        </div>
      </form>

      {/* Theme Preferences */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Tema Tampilan Antarmuka
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Pilih mode terang atau mode gelap yang nyaman untuk mata Anda
          </p>
        </div>
        <div className="flex items-center gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 self-start">
          <button
            type="button"
            onClick={() => void handleThemeChange('light')}
            className={`min-h-[38px] inline-flex items-center gap-2 px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
              theme === 'light'
                ? 'bg-white text-[#14213D] shadow-sm'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Sun className="h-3.5 w-3.5" />
            Mode Terang
          </button>
          <button
            type="button"
            onClick={() => void handleThemeChange('dark')}
            className={`min-h-[38px] inline-flex items-center gap-2 px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
              theme === 'dark'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Moon className="h-3.5 w-3.5" />
            Mode Gelap
          </button>
        </div>
      </div>

      {/* Password Change */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6">
        <div className="flex items-center gap-2 mb-3">
          <Lock className="h-4 w-4 text-[#14213D] dark:text-[#16A36A]" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Keamanan &amp; Kata Sandi
          </h2>
        </div>

        {hasPasswordProvider ? (
          <form onSubmit={handleChangePassword} className="space-y-4 mt-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Kata Sandi Saat Ini
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Kata Sandi Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPassword}
                className="min-h-[40px] rounded-xl bg-[#14213D] dark:bg-[#16A36A] px-4 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                {savingPassword ? 'Memperbarui...' : 'Perbarui Kata Sandi'}
              </button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Akun Anda masuk menggunakan penyedia Google OAuth. Pengaturan kata sandi dikelola melalui keamanan Akun Google Anda.
          </p>
        )}
      </div>
    </div>
  );
}
