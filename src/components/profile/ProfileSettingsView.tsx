import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from 'firebase/auth';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  EyeOff,
  KeyRound,
  Lock,
  Server,
  Shield,
  ShieldAlert,
  Trash2,
  Upload,
  User as UserIcon,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { useOnlineStatus } from '../../hooks/useNetworkAndPWA';
import { checkApiHealth } from '../../lib/apiClient';
import {
  exportTextDocumentFile,
  getApiBaseUrl,
  getCustomApiBaseUrl,
  hasConfiguredApiBackend,
  isNativeCapacitor,
  nativeGoogleSignIn,
  saveCustomApiBaseUrl,
  setNativePrivacyScreen,
} from '../../lib/capacitor';
import {
  deleteUserAccountAndPersonalData,
  ReauthenticationRequiredError,
} from '../../services/accountDeletionService';
import {
  buildEncryptedWorkspaceBackup,
  previewEncryptedBackup,
  restoreBackupIntoWorkspace,
  type RestoreBackupReport,
} from '../../services/backupService';
import { updateUserProfileData } from '../../services/workspaceService';
import type { ThemeMode } from '../../types/finance';
import {
  disableAppLock,
  enableAppLockPin,
  isValidPinFormat,
  loadAppLockConfig,
  saveAppLockConfig,
  verifyPin,
  type AppLockConfig,
} from '../../utils/appLock';
import type { BackupDataPayload } from '../../utils/encryptedBackup';
import { getTodayISO } from '../../utils/formatters';
import { useToast } from '../ToastProvider';
import {
  Button,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
  PageHeader,
  SegmentedControl,
  SurfaceCard,
} from '../ui/DesignSystem';

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'light', label: 'Mode Terang' },
  { value: 'dark', label: 'Mode Gelap' },
];

interface ProfileSettingsViewProps {
  onAppLockConfigChanged?: () => void;
  onOpenOnboarding?: () => void;
}

export function ProfileSettingsView({
  onAppLockConfigChanged,
  onOpenOnboarding,
}: ProfileSettingsViewProps) {
  const { firebaseUser, userProfile, userPrivateInfo, updateProfileInfo, changePassword } =
    useAuth();
  const {
    activeWorkspace,
    activeWorkspaceId,
    accounts,
    categories,
    budgets,
    goals,
    recurringTransactions,
    transactions,
    memberRole,
    canManageFinance,
  } = useWorkspace();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const uid = firebaseUser?.uid ?? '';

  const [displayName, setDisplayName] = useState(
    userProfile?.displayName || firebaseUser?.displayName || ''
  );
  const [phone, setPhone] = useState(userPrivateInfo?.phone || '');
  const [photoURL, setPhotoURL] = useState(userProfile?.photoURL || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [aiServerInput, setAiServerInput] = useState(
    () => getCustomApiBaseUrl() || getApiBaseUrl()
  );
  const [testingAiServer, setTestingAiServer] = useState(false);
  const [aiServerStatus, setAiServerStatus] = useState<string | null>(null);
  const [aiServerError, setAiServerError] = useState<string | null>(null);

  // App Lock PIN & Privacy Screen state
  const [appLock, setAppLock] = useState<AppLockConfig>(() => loadAppLockConfig(uid));
  const [pinCurrentInput, setPinCurrentInput] = useState('');
  const [pinNewInput, setPinNewInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Encrypted Backup & Restore state
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [exportingBackup, setExportingBackup] = useState(false);
  const [importRawJson, setImportRawJson] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importPassphrase, setImportPassphrase] = useState('');
  const [importPreview, setImportPreview] = useState<BackupDataPayload | null>(null);
  const [restoreSettingsFlag, setRestoreSettingsFlag] = useState(true);
  const [decryptingBackup, setDecryptingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreReport, setRestoreReport] = useState<RestoreBackupReport | null>(null);

  // Permanent Account Deletion Modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (uid) {
      setAppLock(loadAppLockConfig(uid));
    }
  }, [uid]);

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
    if (savingProfile) return;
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

  const handleThemeChange = async (next: ThemeMode) => {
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
    if (savingPassword) return;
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

  const handleSavePin = async (e: FormEvent) => {
    e.preventDefault();
    if (!uid || savingPin) return;
    if (!isValidPinFormat(pinNewInput)) {
      showToast('PIN baru harus terdiri dari 6 digit angka.', 'error');
      return;
    }
    if (pinNewInput !== pinConfirmInput) {
      showToast('Konfirmasi PIN tidak cocok.', 'error');
      return;
    }
    setSavingPin(true);
    try {
      if (appLock.enabled) {
        const currentOk = await verifyPin(pinCurrentInput, appLock.pinHash, appLock.pinSalt);
        if (!currentOk) {
          showToast('PIN lama tidak sesuai.', 'error');
          return;
        }
      }
      const next = await enableAppLockPin(uid, pinNewInput, {
        autoLockSeconds: appLock.autoLockSeconds,
        privacyScreenEnabled: appLock.privacyScreenEnabled,
      });
      setAppLock(next);
      setPinCurrentInput('');
      setPinNewInput('');
      setPinConfirmInput('');
      onAppLockConfigChanged?.();
      showToast(
        appLock.enabled ? 'PIN Keamanan berhasil diperbarui.' : 'Kunci PIN Aplikasi diaktifkan.',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan PIN.', 'error');
    } finally {
      setSavingPin(false);
    }
  };

  const handleDisablePin = async () => {
    if (!uid || !appLock.enabled) return;
    if (!isValidPinFormat(pinCurrentInput)) {
      showToast('Masukkan PIN saat ini (6 digit) untuk menonaktifkan kunci.', 'error');
      return;
    }
    setSavingPin(true);
    try {
      const ok = await verifyPin(pinCurrentInput, appLock.pinHash, appLock.pinSalt);
      if (!ok) {
        showToast('PIN saat ini salah.', 'error');
        return;
      }
      const next = disableAppLock(uid);
      setAppLock(next);
      setPinCurrentInput('');
      onAppLockConfigChanged?.();
      showToast('Kunci PIN Aplikasi dinonaktifkan.', 'info');
    } finally {
      setSavingPin(false);
    }
  };

  const handleAutoLockTimeoutChange = (seconds: number) => {
    if (!uid) return;
    const next: AppLockConfig = { ...appLock, autoLockSeconds: seconds };
    saveAppLockConfig(uid, next);
    setAppLock(next);
    onAppLockConfigChanged?.();
    showToast('Pengaturan jeda kunci otomatis disimpan.', 'success');
  };

  const handleTogglePrivacyScreen = async () => {
    if (!uid) return;
    const nextEnabled = !appLock.privacyScreenEnabled;
    const next: AppLockConfig = { ...appLock, privacyScreenEnabled: nextEnabled };
    saveAppLockConfig(uid, next);
    setAppLock(next);
    await setNativePrivacyScreen(nextEnabled);
    onAppLockConfigChanged?.();
    showToast(
      nextEnabled
        ? 'Layar Privasi Android (anti-screenshot) diaktifkan.'
        : 'Layar Privasi Android dinonaktifkan.',
      'info'
    );
  };

  const handleExportEncryptedBackup = async () => {
    if (!firebaseUser || !activeWorkspace || exportingBackup) return;
    if (exportPassphrase.length < 8) {
      showToast('Gunakan passphrase enkripsi minimal 8 karakter.', 'error');
      return;
    }
    setExportingBackup(true);
    try {
      const { jsonText, summary } = await buildEncryptedWorkspaceBackup({
        uid: firebaseUser.uid,
        workspace: activeWorkspace,
        accounts,
        categories,
        budgets,
        goals,
        recurringTransactions,
        passphrase: exportPassphrase,
      });
      const safeName = activeWorkspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const filename = `financehub-backup-${safeName}-${getTodayISO()}.fhbackup.json`;
      await exportTextDocumentFile(
        filename,
        jsonText,
        'application/json',
        `Cadangan Terenkripsi ${activeWorkspace.name}`
      );
      setExportPassphrase('');
      showToast(
        `Cadangan terenkripsi selesai (${summary.transactions} transaksi, ${summary.accounts} akun).`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat cadangan terenkripsi.',
        'error'
      );
    } finally {
      setExportingBackup(false);
    }
  };

  const handleSelectBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportPreview(null);
    setRestoreReport(null);
    try {
      const text = await file.text();
      setImportRawJson(text);
      setImportFileName(file.name);
      showToast(`Berkas "${file.name}" dimuat. Masukkan passphrase untuk membuka.`, 'info');
    } catch {
      showToast('Gagal membaca berkas cadangan.', 'error');
    }
  };

  const handlePreviewImportBackup = async () => {
    if (!importRawJson || decryptingBackup) return;
    setDecryptingBackup(true);
    setRestoreReport(null);
    try {
      const payload = await previewEncryptedBackup(importRawJson, importPassphrase);
      setImportPreview(payload);
      showToast('Cadangan berhasil didekripsi dan diverifikasi.', 'success');
    } catch (err) {
      setImportPreview(null);
      showToast(
        err instanceof Error ? err.message : 'Gagal membuka cadangan terenkripsi.',
        'error'
      );
    } finally {
      setDecryptingBackup(false);
    }
  };

  const handleRestoreImportBackup = async () => {
    if (!firebaseUser || !activeWorkspaceId || !importPreview || restoringBackup) return;
    if (!canManageFinance) {
      showToast('Anda tidak memiliki izin menulis data ke ruang kerja ini.', 'error');
      return;
    }
    setRestoringBackup(true);
    try {
      const report = await restoreBackupIntoWorkspace({
        payload: importPreview,
        workspaceId: activeWorkspaceId,
        user: firebaseUser,
        userName: displayName || firebaseUser.email || 'Pengguna',
        role: memberRole,
        existingAccounts: accounts,
        existingCategories: categories,
        existingBudgets: budgets,
        existingGoals: goals,
        existingRecurring: recurringTransactions,
        existingTransactions: transactions,
        restoreBudgetSettings: restoreSettingsFlag,
      });
      setRestoreReport(report);
      showToast(
        `Pemulihan selesai: +${report.transactionsAdded} transaksi, +${report.accountsAdded} akun baru.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memulihkan cadangan.', 'error');
    } finally {
      setRestoringBackup(false);
    }
  };

  const executePermanentAccountDeletion = async () => {
    if (!firebaseUser || deletingAccount) return;
    setDeletingAccount(true);
    try {
      await deleteUserAccountAndPersonalData(firebaseUser);
      showToast('Akun dan seluruh data personal Anda telah dihapus permanen.', 'info');
    } catch (err) {
      if (err instanceof ReauthenticationRequiredError) {
        setNeedsReauth(true);
        showToast(err.message, 'info');
      } else {
        showToast(
          err instanceof Error ? err.message : 'Gagal menghapus akun secara permanen.',
          'error'
        );
      }
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleReauthenticateAndDelete = async () => {
    if (!firebaseUser || deletingAccount) return;
    setDeletingAccount(true);
    try {
      if (hasPasswordProvider && firebaseUser.email) {
        if (!reauthPassword) {
          showToast('Masukkan kata sandi akun Anda untuk verifikasi.', 'error');
          setDeletingAccount(false);
          return;
        }
        const cred = EmailAuthProvider.credential(firebaseUser.email, reauthPassword);
        await reauthenticateWithCredential(firebaseUser, cred);
      } else if (isNativeCapacitor()) {
        const idToken = await nativeGoogleSignIn();
        const cred = GoogleAuthProvider.credential(idToken);
        await reauthenticateWithCredential(firebaseUser, cred);
      } else {
        await reauthenticateWithPopup(firebaseUser, new GoogleAuthProvider());
      }
      setNeedsReauth(false);
      await deleteUserAccountAndPersonalData(firebaseUser);
      showToast('Akun dan data personal Anda telah dihapus permanen.', 'info');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Verifikasi ulang gagal. Silakan coba lagi.',
        'error'
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 max-w-3xl">
      <PageHeader
        title="Profil & Keamanan"
        subtitle="Kelola identitas akun, PIN aplikasi, cadangan terenkripsi, dan pengaturan sesi Anda"
      />

      {/* Profile Form */}
      <SurfaceCard padding="lg">
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="flex items-center gap-3 pb-4 border-b border-[var(--fh-border)]">
            {userProfile?.photoURL ? (
              <img
                src={userProfile.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-full object-cover border border-[var(--fh-border-strong)] shrink-0"
              />
            ) : (
              <div className="h-12 w-12 rounded-full bg-[var(--fh-accent-soft)] flex items-center justify-center text-[var(--fh-accent)] shrink-0">
                <UserIcon className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-[var(--fh-text)] truncate">
                {userProfile?.displayName || firebaseUser?.displayName || 'Pengguna'}
              </p>
              <p className="text-xs text-[var(--fh-text-muted)] truncate">
                {userPrivateInfo?.email || firebaseUser?.email || '-'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                Nama Tampilan
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className={FH_INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                Nomor Telepon (Terisolasi)
              </label>
              <input
                type="tel"
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+62 812..."
                className={FH_INPUT_CLASS}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                URL Foto Profil (Opsional)
              </label>
              <input
                type="url"
                maxLength={500}
                value={photoURL}
                onChange={(e) => setPhotoURL(e.target.value)}
                placeholder="https://..."
                className={FH_INPUT_CLASS}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={savingProfile}>
              {savingProfile ? 'Menyimpan...' : 'Simpan Profil'}
            </Button>
          </div>
        </form>
      </SurfaceCard>

      {/* Theme Preferences & Guide */}
      <SurfaceCard padding="lg" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
              Tema Tampilan Antarmuka
            </h2>
            <p className="text-xs text-[var(--fh-text-muted)] mt-0.5">
              Pilih mode gelap Private Banking atau mode terang yang nyaman untuk mata Anda
            </p>
          </div>
          <SegmentedControl
            ariaLabel="Pilih tema antarmuka"
            options={THEME_OPTIONS}
            value={theme}
            onChange={(next) => void handleThemeChange(next)}
          />
        </div>
        {onOpenOnboarding && (
          <div className="pt-3 border-t border-[var(--fh-border)] flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[var(--fh-text-muted)]">
              Ingin meninjau ulang cara kerja Jatah Harian, Smart Budget, dan Catat Cepat?
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={onOpenOnboarding}>
              <BookOpen className="h-4 w-4" />
              Buka Panduan 3 Langkah
            </Button>
          </div>
        )}
      </SurfaceCard>

      {/* App Lock PIN & Android Privacy Screen */}
      <SurfaceCard padding="lg" className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[var(--fh-accent)]" />
              <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
                Kunci PIN Aplikasi &amp; Layar Privasi
              </h2>
            </div>
            <p className="text-xs text-[var(--fh-text-muted)] mt-0.5">
              Lindungi sesi aplikasi dengan PIN 6 digit (PBKDF2-SHA256) dan cegah tangkapan layar
              pada perangkat Android.
            </p>
          </div>
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-[10px] border shrink-0 ${
              appLock.enabled
                ? 'border-emerald-500/30 bg-[var(--fh-mint-soft)] text-[var(--fh-mint)]'
                : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-muted)]'
            }`}
          >
            {appLock.enabled ? 'PIN Aktif' : 'PIN Nonaktif'}
          </span>
        </div>

        <form onSubmit={handleSavePin} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {appLock.enabled && (
            <div>
              <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                PIN Saat Ini (6 Digit)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pinCurrentInput}
                onChange={(e) => setPinCurrentInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
                className={`${FH_INPUT_CLASS} font-mono tracking-widest`}
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
              {appLock.enabled ? 'PIN Baru (6 Digit)' : 'Buat PIN 6 Digit'}
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinNewInput}
              onChange={(e) => setPinNewInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className={`${FH_INPUT_CLASS} font-mono tracking-widest`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
              Ulangi PIN Baru
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinConfirmInput}
              onChange={(e) => setPinConfirmInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className={`${FH_INPUT_CLASS} font-mono tracking-widest`}
            />
          </div>
          <div className="sm:col-span-3 flex flex-wrap items-center justify-end gap-2">
            {appLock.enabled && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={savingPin}
                onClick={() => void handleDisablePin()}
              >
                Nonaktifkan PIN
              </Button>
            )}
            <Button type="submit" size="sm" disabled={savingPin}>
              <Shield className="h-4 w-4" />
              {appLock.enabled ? 'Ubah PIN' : 'Aktifkan PIN 6 Digit'}
            </Button>
          </div>
        </form>

        <div className="pt-3 border-t border-[var(--fh-border)] grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
              Kunci Otomatis Setelah Latar Belakang
            </label>
            <select
              value={String(appLock.autoLockSeconds)}
              onChange={(e) => handleAutoLockTimeoutChange(Number(e.target.value))}
              className={FH_SELECT_CLASS}
            >
              <option value="0">Segera (0 detik)</option>
              <option value="60">Setelah 1 menit</option>
              <option value="300">Setelah 5 menit</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => void handleTogglePrivacyScreen()}
            className={`rounded-[14px] border p-3 text-left transition-colors cursor-pointer ${
              appLock.privacyScreenEnabled
                ? 'border-[var(--fh-accent)] bg-[var(--fh-accent-soft)]'
                : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-[var(--fh-text)]">
              <span className="inline-flex items-center gap-1.5">
                <EyeOff className="h-4 w-4 text-[var(--fh-accent)]" />
                Layar Privasi Android (FLAG_SECURE)
              </span>
              <span className="text-[11px] font-semibold">
                {appLock.privacyScreenEnabled ? 'Aktif' : 'Mati'}
              </span>
            </div>
            <p className="text-[11px] text-[var(--fh-text-muted)] mt-0.5">
              Blokir screenshot &amp; buramkan pratinjau app switcher pada Android.
            </p>
          </button>
        </div>
      </SurfaceCard>

      {/* Password Change */}
      <SurfaceCard padding="lg">
        <div className="flex items-center gap-2 mb-3">
          <Lock className="h-4 w-4 text-[var(--fh-accent)]" />
          <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
            Keamanan &amp; Kata Sandi
          </h2>
        </div>

        {hasPasswordProvider ? (
          <form onSubmit={handleChangePassword} className="space-y-4 mt-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                  Kata Sandi Saat Ini
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={FH_INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1">
                  Kata Sandi Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={FH_INPUT_CLASS}
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={savingPassword}>
                {savingPassword ? 'Memperbarui...' : 'Perbarui Kata Sandi'}
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-[var(--fh-text-muted)] leading-relaxed">
            Akun Anda masuk menggunakan penyedia Google OAuth. Pengaturan kata sandi dikelola
            melalui keamanan Akun Google Anda.
          </p>
        )}
      </SurfaceCard>

      {/* Encrypted Backup & Restore */}
      <SurfaceCard padding="lg" className="space-y-4">
        <div>
          <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
            Cadangan Terenkripsi (JSON AES-256) &amp; Pemulihan
          </h2>
          <p className="text-xs text-[var(--fh-text-muted)] mt-0.5">
            Ekspor seluruh data ruang kerja terenkripsi AES-256-GCM dengan verifikasi integritas
            SHA-256, atau pulihkan secara aditif tanpa menimpa data yang ada.
          </p>
        </div>

        {/* Export Box */}
        <div className="rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-2.5">
          <p className="text-xs font-semibold text-[var(--fh-text)]">
            1. Buat Cadangan Ruang Kerja ({activeWorkspace?.name ?? 'Aktif'})
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              value={exportPassphrase}
              onChange={(e) => setExportPassphrase(e.target.value)}
              placeholder="Passphrase rahasia (min. 8 karakter)"
              className={`${FH_INPUT_CLASS} flex-1`}
            />
            <Button
              type="button"
              size="sm"
              disabled={exportingBackup || !activeWorkspace}
              onClick={() => void handleExportEncryptedBackup()}
            >
              <Download className="h-4 w-4" />
              {exportingBackup ? 'Mengenkripsi...' : 'Unduh Cadangan'}
            </Button>
          </div>
        </div>

        {/* Import / Restore Box */}
        <div className="rounded-[14px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-3.5 space-y-3">
          <p className="text-xs font-semibold text-[var(--fh-text)]">
            2. Pulihkan dari Berkas Cadangan (.fhbackup.json)
          </p>
          <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
            <label className="inline-flex items-center justify-center gap-2 min-h-[42px] px-3.5 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] text-xs font-semibold text-[var(--fh-text)] hover:border-[var(--fh-accent)] cursor-pointer shrink-0">
              <Upload className="h-4 w-4" />
              {importFileName ? importFileName : 'Pilih Berkas Backup'}
              <input
                type="file"
                accept=".json,.fhbackup.json,application/json"
                onChange={(e) => void handleSelectBackupFile(e)}
                className="hidden"
              />
            </label>
            <input
              type="password"
              value={importPassphrase}
              onChange={(e) => setImportPassphrase(e.target.value)}
              placeholder="Masukkan passphrase dekripsi"
              className={`${FH_INPUT_CLASS} flex-1`}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!importRawJson || decryptingBackup}
              onClick={() => void handlePreviewImportBackup()}
            >
              {decryptingBackup ? 'Membuka...' : 'Pratinjau'}
            </Button>
          </div>

          {importPreview && (
            <div className="rounded-[12px] border border-emerald-500/30 bg-[var(--fh-mint-soft)]/50 p-3 space-y-2.5 text-xs">
              <p className="font-semibold text-[var(--fh-text)]">
                Siap Dipulihkan dari &ldquo;{importPreview.sourceWorkspace.name}&rdquo; (Ekspor:{' '}
                {importPreview.exportedAt.slice(0, 10)})
              </p>
              <p className="text-[var(--fh-text-secondary)]">
                {importPreview.accounts.length} akun · {importPreview.categories.length} kategori ·{' '}
                {importPreview.budgets.length} anggaran · {importPreview.goals.length} target ·{' '}
                {importPreview.recurringTransactions?.length ?? 0} jadwal rutin ·{' '}
                {importPreview.transactions.length} transaksi
              </p>
              <label className="flex items-center gap-2 text-[var(--fh-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={restoreSettingsFlag}
                  onChange={(e) => setRestoreSettingsFlag(e.target.checked)}
                  className="h-4 w-4 rounded accent-[var(--fh-accent)]"
                />
                <span>Pulihkan juga pengaturan Jatah Harian &amp; Smart Budget</span>
              </label>
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={restoringBackup || !canManageFinance}
                  onClick={() => void handleRestoreImportBackup()}
                >
                  {restoringBackup ? 'Memulihkan...' : 'Pulihkan Secara Aditif'}
                </Button>
              </div>
            </div>
          )}

          {restoreReport && (
            <div className="rounded-[12px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-3 text-xs text-[var(--fh-mint)]">
              Pemulihan selesai: +{restoreReport.accountsAdded} akun, +
              {restoreReport.categoriesAdded} kategori, +{restoreReport.budgetsAdded} anggaran, +
              {restoreReport.goalsAdded} target, +{restoreReport.recurringAdded} jadwal rutin, +
              {restoreReport.transactionsAdded} transaksi ({restoreReport.transactionsSkipped}{' '}
              duplikat dilewati).
            </div>
          )}
        </div>
      </SurfaceCard>

      {/* AI Server URL Configuration (APK / Custom Backend) */}
      <SurfaceCard padding="lg" className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[var(--fh-accent)]" />
              <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
                Koneksi Server AI (Voice Note &amp; Baca Struk)
              </h2>
            </div>
            <p className="text-xs text-[var(--fh-text-muted)] mt-1 leading-relaxed">
              {isNativeCapacitor()
                ? 'Masukkan URL backend HTTPS Finance Hub (mis. https://domain-anda.app) agar Voice Note, Baca Struk, dan Finance AI aktif di Android APK.'
                : 'Pada mode web, aplikasi otomatis terhubung ke server bawaan. Anda dapat menguji status layanan atau mengarahkan ke URL server khusus.'}
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              !isOnline
                ? 'border-amber-500/35 bg-[var(--fh-amber-soft)] text-[var(--fh-amber)]'
                : hasConfiguredApiBackend()
                  ? 'border-emerald-500/35 bg-[var(--fh-mint-soft)] text-[var(--fh-mint)]'
                  : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)] text-[var(--fh-text-muted)]'
            }`}
          >
            {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {!isOnline ? 'Offline' : hasConfiguredApiBackend() ? 'Siap Terhubung' : 'Belum Diatur'}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={aiServerInput}
            onChange={(e) => {
              setAiServerInput(e.target.value);
              setAiServerError(null);
            }}
            placeholder="https://financehub.contoh.app"
            className={`${FH_INPUT_CLASS} font-mono text-xs flex-1`}
          />
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={testingAiServer}
              onClick={async () => {
                setAiServerStatus(null);
                setAiServerError(null);
                const saved = saveCustomApiBaseUrl(aiServerInput);
                if (!saved.ok) {
                  const errMsg = saved.error || 'URL Server AI tidak valid.';
                  setAiServerError(errMsg);
                  showToast(errMsg, 'error');
                  return;
                }
                setAiServerInput(saved.normalized);
                if (isNativeCapacitor() && !saved.normalized) {
                  const clearedMsg =
                    'URL Server AI khusus dihapus. Fitur AI memerlukan URL HTTPS pada APK Android.';
                  setAiServerStatus(clearedMsg);
                  showToast(clearedMsg, 'info');
                  return;
                }
                if (!isOnline) {
                  const offMsg =
                    'Perangkat sedang offline. URL tersimpan dan akan diuji saat online.';
                  setAiServerError(offMsg);
                  showToast(offMsg, 'info');
                  return;
                }
                setTestingAiServer(true);
                try {
                  const data = await checkApiHealth();
                  const aiReady = Boolean(data.aiConfigured);
                  const statusMsg = aiReady
                    ? 'Terhubung! Voice Note, Baca Struk & Finance AI siap digunakan.'
                    : 'Server aktif, namun kunci Gemini AI server belum dikonfigurasi.';
                  setAiServerStatus(statusMsg);
                  showToast(statusMsg, aiReady ? 'success' : 'info');
                } catch (err) {
                  const msg = err instanceof Error ? err.message : 'Gagal menghubungi server AI.';
                  setAiServerError(msg);
                  showToast(msg, 'error');
                } finally {
                  setTestingAiServer(false);
                }
              }}
            >
              {testingAiServer ? 'Menguji...' : 'Simpan & Uji Koneksi'}
            </Button>
          </div>
        </div>

        {aiServerError && (
          <div className="flex items-center gap-2 text-xs text-[var(--fh-coral)]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{aiServerError}</span>
          </div>
        )}

        {aiServerStatus && (
          <div className="flex items-center gap-2 text-xs text-[var(--fh-mint)]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{aiServerStatus}</span>
          </div>
        )}
      </SurfaceCard>

      {/* Danger Zone — Google Play Account Deletion */}
      <SurfaceCard padding="lg" className="border-rose-500/30 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[var(--fh-coral)]">
              <ShieldAlert className="h-4 w-4" />
              <h2 className="font-display text-sm font-bold">
                Hapus Akun &amp; Data Personal Permanen
              </h2>
            </div>
            <p className="text-xs text-[var(--fh-text-muted)] mt-1 leading-relaxed">
              Menghapus profil pengguna, preferensi Jatah Harian/Smart Budget pribadi, kunci PIN
              lokal, dan akun Firebase Authentication secara permanen. Tindakan ini tidak dapat
              dibatalkan.
            </p>
          </div>
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={() => {
              setDeleteConfirmText('');
              setNeedsReauth(false);
              setReauthPassword('');
              setDeleteModalOpen(true);
            }}
            className="shrink-0"
          >
            <Trash2 className="h-4 w-4" />
            Hapus Akun Saya
          </Button>
        </div>
      </SurfaceCard>

      <ModalShell
        open={deleteModalOpen}
        onClose={() => {
          if (!deletingAccount) setDeleteModalOpen(false);
        }}
        title="Konfirmasi Hapus Akun Permanen"
        subtitle="Seluruh data profil dan akses autentikasi akun ini akan dihapus"
        maxWidth="md"
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-[14px] border border-rose-500/30 bg-[var(--fh-coral-soft)] p-3 text-[var(--fh-coral)] leading-relaxed">
            <strong>Peringatan:</strong> Pastikan Anda telah mengunduh cadangan laporan jika masih
            diperlukan. Setelah akun dihapus, Anda tidak dapat masuk kembali dengan akun ini.
          </div>

          {!needsReauth ? (
            <>
              <div>
                <label className="block font-medium text-[var(--fh-text-secondary)] mb-1">
                  Ketik <span className="font-mono font-bold">HAPUS AKUN</span> untuk melanjutkan
                </label>
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="HAPUS AKUN"
                  className={FH_INPUT_CLASS}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={deletingAccount}
                  onClick={() => setDeleteModalOpen(false)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={deletingAccount || deleteConfirmText.trim() !== 'HAPUS AKUN'}
                  onClick={() => void executePermanentAccountDeletion()}
                >
                  {deletingAccount ? 'Menghapus...' : 'Hapus Permanen Sekarang'}
                </Button>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-[var(--fh-text-secondary)] leading-relaxed">
                Sesi login Anda sudah berlangsung lebih dari 4 menit. Lakukan verifikasi ulang
                singkat untuk menyelesaikan penghapusan akun.
              </p>
              {hasPasswordProvider && (
                <div>
                  <label className="block font-medium text-[var(--fh-text-secondary)] mb-1">
                    Masukkan Kata Sandi Akun
                  </label>
                  <input
                    type="password"
                    value={reauthPassword}
                    onChange={(e) => setReauthPassword(e.target.value)}
                    placeholder="Kata sandi Anda"
                    className={FH_INPUT_CLASS}
                  />
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={deletingAccount}
                  onClick={() => setDeleteModalOpen(false)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={deletingAccount}
                  onClick={() => void handleReauthenticateAndDelete()}
                >
                  {deletingAccount
                    ? 'Memproses...'
                    : hasPasswordProvider
                      ? 'Verifikasi & Hapus Akun'
                      : 'Masuk Ulang Google & Hapus'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </ModalShell>
    </div>
  );
}
