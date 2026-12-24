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
  Camera as CameraIcon,
  CheckCircle2,
  Download,
  EyeOff,
  Fingerprint,
  ImagePlus,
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
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { useOnlineStatus } from '../../hooks/useNetworkAndPWA';
import { checkApiHealth } from '../../lib/apiClient';
import {
  authenticateWithBiometric,
  captureNativeAvatarPhoto,
  checkBiometricSupport,
  enrollWebBiometricPasskey,
  exportTextDocumentFile,
  getApiBaseUrl,
  getCustomApiBaseUrl,
  getSuggestedWebServerUrl,
  hasConfiguredApiBackend,
  isNativeCapacitor,
  nativeGoogleSignIn,
  saveCustomApiBaseUrl,
  setNativePrivacyScreen,
  type BiometricSupportStatus,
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
import { useSimpleMode } from '../../utils/simpleMode';
import {
  clearLocalProfileAvatar,
  compressAvatarSourceToDataUrl,
  loadLocalProfileAvatar,
  saveLocalProfileAvatar,
  useResolvedProfilePhoto,
} from '../../utils/profileAvatar';
import { useToast } from '../ToastProvider';
import {
  Button,
  FH_INPUT_CLASS,
  FH_SELECT_CLASS,
  ModalShell,
  PageHeader,
  SegmentedControl,
  StatusLabel,
  SurfaceCard,
} from '../ui/DesignSystem';

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'light', label: 'Mode Terang' },
  { value: 'dark', label: 'Mode Gelap' },
];

export type ProfileSectionFilter = 'ALL' | 'PROFIL' | 'KEAMANAN' | 'BACKUP';

const PROFILE_SECTION_OPTIONS: { value: ProfileSectionFilter; label: string }[] = [
  { value: 'ALL', label: 'Semua' },
  { value: 'PROFIL', label: 'Profil & Tema' },
  { value: 'KEAMANAN', label: 'Keamanan & PIN' },
  { value: 'BACKUP', label: 'Backup & Server' },
];

interface ProfileSettingsViewProps {
  initialSection?: ProfileSectionFilter;
  onAppLockConfigChanged?: () => void;
  onOpenOnboarding?: () => void;
}

export function ProfileSettingsView({
  initialSection = 'ALL',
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
  const [simpleMode, setSimpleMode] = useSimpleMode();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const uid = firebaseUser?.uid ?? '';
  const resolvedAvatarUrl = useResolvedProfilePhoto(uid, userProfile?.photoURL);
  const [hasCustomFileAvatar, setHasCustomFileAvatar] = useState<boolean>(() =>
    Boolean(loadLocalProfileAvatar(uid))
  );
  const [updatingAvatar, setUpdatingAvatar] = useState(false);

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

  // App Lock PIN, Biometric & Privacy Screen state
  const [appLock, setAppLock] = useState<AppLockConfig>(() => loadAppLockConfig(uid));
  const [biometricSupport, setBiometricSupport] = useState<BiometricSupportStatus>({
    available: false,
    mode: 'unavailable',
  });
  const [togglingBiometric, setTogglingBiometric] = useState(false);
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

  const [sectionFilter, setSectionFilter] = useState<ProfileSectionFilter>(initialSection);
  const [prevInitialSection, setPrevInitialSection] = useState(initialSection);
  if (initialSection !== prevInitialSection) {
    setPrevInitialSection(initialSection);
    setSectionFilter(initialSection);
  }

  const [prevUid, setPrevUid] = useState(uid);
  if (uid !== prevUid) {
    setPrevUid(uid);
    if (uid) {
      setAppLock(loadAppLockConfig(uid));
      setHasCustomFileAvatar(Boolean(loadLocalProfileAvatar(uid)));
    }
  }

  useEffect(() => {
    let cancelled = false;
    void checkBiometricSupport().then((support) => {
      if (!cancelled) {
        setBiometricSupport(support);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const [prevProfileSync, setPrevProfileSync] = useState({
    displayName: userProfile?.displayName,
    photoURL: userProfile?.photoURL,
  });
  if (
    userProfile?.displayName !== prevProfileSync.displayName ||
    userProfile?.photoURL !== prevProfileSync.photoURL
  ) {
    setPrevProfileSync({
      displayName: userProfile?.displayName,
      photoURL: userProfile?.photoURL,
    });
    if (userProfile?.displayName) {
      setDisplayName(userProfile.displayName);
    }
    if (userProfile?.photoURL !== undefined) {
      setPhotoURL(userProfile.photoURL || '');
    }
  }

  const [prevPhoneSync, setPrevPhoneSync] = useState(userPrivateInfo?.phone);
  if (userPrivateInfo?.phone !== prevPhoneSync) {
    setPrevPhoneSync(userPrivateInfo?.phone);
    if (userPrivateInfo?.phone !== undefined) {
      setPhone(userPrivateInfo.phone || '');
    }
  }

  const hasPasswordProvider = Boolean(
    firebaseUser?.providerData.some((p) => p.providerId === 'password')
  );

  const handleSelectProfileImageFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !uid) return;
    setUpdatingAvatar(true);
    try {
      const compressed = await compressAvatarSourceToDataUrl(file);
      saveLocalProfileAvatar(uid, compressed);
      setHasCustomFileAvatar(true);
      showToast('Foto profil dari file berhasil diperbarui.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memproses foto profil.', 'error');
    } finally {
      setUpdatingAvatar(false);
    }
  };

  const handlePickNativeAvatar = async (mode: 'camera' | 'gallery') => {
    if (!uid || updatingAvatar) return;
    setUpdatingAvatar(true);
    try {
      const dataUrl = await captureNativeAvatarPhoto(mode);
      if (!dataUrl) return;
      const compressed = await compressAvatarSourceToDataUrl(dataUrl);
      saveLocalProfileAvatar(uid, compressed);
      setHasCustomFileAvatar(true);
      showToast('Foto profil berhasil diperbarui.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memilih foto profil.', 'error');
    } finally {
      setUpdatingAvatar(false);
    }
  };

  const handleClearProfilePhoto = async () => {
    if (!uid || updatingAvatar) return;
    setUpdatingAvatar(true);
    try {
      clearLocalProfileAvatar(uid);
      setHasCustomFileAvatar(false);
      setPhotoURL('');
      if (userProfile?.photoURL) {
        await updateProfileInfo({ photoURL: '' });
      }
      showToast('Foto profil dihapus.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus foto profil.', 'error');
    } finally {
      setUpdatingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    setSavingProfile(true);
    try {
      await updateProfileInfo({
        displayName,
        phone,
        photoURL: photoURL.trim(),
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
        ? 'Layar Privasi diaktifkan (tangkapan layar tetap diizinkan).'
        : 'Layar Privasi dinonaktifkan.',
      'info'
    );
  };

  const handleToggleBiometric = async () => {
    if (!uid || togglingBiometric) return;
    if (!appLock.enabled) {
      showToast('Aktifkan PIN 6 digit terlebih dahulu sebagai cadangan kunci sidik jari.', 'info');
      return;
    }

    if (appLock.biometricEnabled) {
      const next: AppLockConfig = { ...appLock, biometricEnabled: false };
      saveAppLockConfig(uid, next);
      setAppLock(next);
      onAppLockConfigChanged?.();
      showToast('Buka kunci dengan sidik jari dinonaktifkan.', 'info');
      return;
    }

    const support = await checkBiometricSupport();
    setBiometricSupport(support);
    if (!support.available) {
      showToast(
        support.reason ?? 'Perangkat ini belum mendukung atau belum mendaftarkan sidik jari.',
        'error'
      );
      return;
    }

    setTogglingBiometric(true);
    try {
      if (support.mode === 'native') {
        const res = await authenticateWithBiometric({
          title: 'Aktifkan Sidik Jari FINANCE HUB',
          subtitle: 'Tempelkan sidik jari Anda untuk mengaktifkan kunci biometrik',
        });
        if (!res.ok) {
          showToast(res.error ?? 'Verifikasi sidik jari dibatalkan.', 'error');
          return;
        }
        const next: AppLockConfig = { ...appLock, biometricEnabled: true };
        saveAppLockConfig(uid, next);
        setAppLock(next);
        onAppLockConfigChanged?.();
        showToast('Buka kunci dengan sidik jari diaktifkan.', 'success');
      } else {
        const credentialId = await enrollWebBiometricPasskey(
          uid,
          displayName || userProfile?.displayName || firebaseUser?.email || 'Pengguna'
        );
        const next: AppLockConfig = {
          ...appLock,
          biometricEnabled: true,
          webauthnCredentialId: credentialId,
        };
        saveAppLockConfig(uid, next);
        setAppLock(next);
        onAppLockConfigChanged?.();
        showToast('Buka kunci dengan sidik jari / biometrik browser diaktifkan.', 'success');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengaktifkan verifikasi sidik jari.',
        'error'
      );
    } finally {
      setTogglingBiometric(false);
    }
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
        approvalThreshold: activeWorkspace?.approvalThreshold,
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
        `Pemulihan selesai: +${report.transactionsAdded} transaksi${report.transactionsPending > 0 ? ` (${report.transactionsPending} menunggu konfirmasi)` : ''}, +${report.accountsAdded} akun baru.`,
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

  const showProfilSection = sectionFilter === 'ALL' || sectionFilter === 'PROFIL';
  const showKeamananSection = sectionFilter === 'ALL' || sectionFilter === 'KEAMANAN';
  const showBackupSection = sectionFilter === 'ALL' || sectionFilter === 'BACKUP';

  return (
    <div className="space-y-5 sm:space-y-6 max-w-3xl">
      <PageHeader
        title="Profil, Keamanan & Backup"
        subtitle="Kelola identitas akun, PIN aplikasi, cadangan terenkripsi, dan koneksi server AI"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Pilih bagian profil, keamanan, atau backup"
          options={PROFILE_SECTION_OPTIONS}
          value={sectionFilter}
          onChange={setSectionFilter}
        />
      </div>

      {/* Profile Form */}
      {showProfilSection && (
        <SurfaceCard padding="lg">
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--fh-border)]">
              <div className="flex items-center gap-3.5 min-w-0">
                {resolvedAvatarUrl ? (
                  <img
                    src={resolvedAvatarUrl}
                    alt={displayName || 'Foto profil'}
                    referrerPolicy="no-referrer"
                    className="h-16 w-16 rounded-full object-cover border border-[var(--fh-border-strong)] shrink-0"
                  />
                ) : (
                  <div className="h-16 w-16 rounded-full bg-[var(--fh-teal-soft)] flex items-center justify-center text-[var(--fh-teal)] shrink-0 border border-[var(--fh-border)]">
                    <UserIcon className="h-7 w-7" aria-hidden="true" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-[var(--fh-text)] truncate">
                    {userProfile?.displayName || firebaseUser?.displayName || 'Pengguna'}
                  </p>
                  <p className="text-xs text-[var(--fh-text-muted)] truncate">
                    {userPrivateInfo?.email || firebaseUser?.email || '-'}
                  </p>
                  <p className="text-xs text-[var(--fh-text-secondary)] mt-0.5">
                    {hasCustomFileAvatar
                      ? 'Menggunakan foto pilihan dari perangkat'
                      : photoURL.trim()
                        ? 'Menggunakan URL foto profil'
                        : 'Belum ada foto khusus'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label
                  htmlFor="profile-avatar-file"
                  className={`inline-flex items-center justify-center gap-2 min-h-[48px] px-3.5 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface-1)] text-xs font-semibold text-[var(--fh-text)] hover:border-[var(--fh-teal)] transition-colors cursor-pointer fh-press ${
                    updatingAvatar ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <ImagePlus className="h-4 w-4 text-[var(--fh-teal)]" aria-hidden="true" />
                  <span>{updatingAvatar ? 'Memproses...' : 'Pilih Foto dari File'}</span>
                  <input
                    id="profile-avatar-file"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(e) => void handleSelectProfileImageFile(e)}
                    className="hidden"
                  />
                </label>

                {isNativeCapacitor() && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    disabled={updatingAvatar}
                    onClick={() => void handlePickNativeAvatar('camera')}
                    aria-label="Ambil foto profil dengan kamera"
                  >
                    <CameraIcon className="h-4 w-4" aria-hidden="true" />
                    <span>Kamera</span>
                  </Button>
                )}

                {(hasCustomFileAvatar || photoURL.trim()) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    disabled={updatingAvatar}
                    onClick={() => void handleClearProfilePhoto()}
                    aria-label="Hapus foto profil"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    <span>Hapus Foto</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="profile-display-name"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                >
                  Nama Tampilan
                </label>
                <input
                  id="profile-display-name"
                  type="text"
                  required
                  maxLength={100}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className={FH_INPUT_CLASS}
                />
              </div>
              <div>
                <label
                  htmlFor="profile-phone"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                >
                  Nomor Telepon (Terisolasi)
                </label>
                <input
                  id="profile-phone"
                  type="tel"
                  maxLength={30}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+62 812..."
                  className={FH_INPUT_CLASS}
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="profile-photo-url"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                >
                  Atau Tautan URL Foto Profil (Opsional)
                </label>
                <input
                  id="profile-photo-url"
                  type="text"
                  inputMode="url"
                  maxLength={500}
                  value={photoURL}
                  onChange={(e) => setPhotoURL(e.target.value)}
                  placeholder="https://contoh.com/foto-profil.jpg"
                  className={FH_INPUT_CLASS}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="teal" size="md" disabled={savingProfile}>
                {savingProfile ? 'Menyimpan...' : 'Simpan Profil'}
              </Button>
            </div>
          </form>
        </SurfaceCard>
      )}

      {/* Theme Preferences & Guide */}
      {showProfilSection && (
        <SurfaceCard padding="lg" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
                Tema Tampilan Antarmuka
              </h2>
              <p className="text-xs text-[var(--fh-text-muted)] mt-0.5">
                Pilih mode gelap atau mode terang yang nyaman untuk mata Anda
              </p>
            </div>
            <SegmentedControl
              ariaLabel="Pilih tema antarmuka"
              options={THEME_OPTIONS}
              value={theme}
              onChange={(next) => void handleThemeChange(next)}
            />
          </div>
          <div className="pt-3 border-t border-[var(--fh-border)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h3 className="font-display text-sm font-bold text-[var(--fh-text)]">
                Mode Sederhana (Pemula)
              </h3>
              <p className="text-xs text-[var(--fh-text-muted)] mt-0.5 leading-relaxed">
                Tampilkan info inti Beranda saja: Saldo, Pemasukan/Pengeluaran tanpa persentase
                rumit, Jatah Harian ringkas, maksimal 3 akun &amp; 4 transaksi terbaru, serta
                sembunyikan grafik dan kartu lanjutan.
              </p>
            </div>
            <SegmentedControl<'full' | 'simple'>
              ariaLabel="Pilih mode tampilan Beranda"
              options={[
                { value: 'full', label: 'Lengkap' },
                { value: 'simple', label: 'Sederhana' },
              ]}
              value={simpleMode ? 'simple' : 'full'}
              onChange={(next) => {
                const isSimple = next === 'simple';
                setSimpleMode(isSimple);
                showToast(
                  isSimple
                    ? 'Mode Sederhana aktif. Beranda kini lebih ringkas dan ringan.'
                    : 'Mode Lengkap aktif. Grafik dan ringkasan lanjutan ditampilkan kembali.',
                  'success'
                );
              }}
            />
          </div>
          {onOpenOnboarding && (
            <div className="pt-3 border-t border-[var(--fh-border)] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--fh-text-muted)]">
                Ingin meninjau ulang cara kerja Jatah Harian, Smart Budget, dan Catat Cepat?
              </div>
              <Button type="button" variant="secondary" size="md" onClick={onOpenOnboarding}>
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                Buka Panduan 3 Langkah
              </Button>
            </div>
          )}
        </SurfaceCard>
      )}

      {/* App Lock PIN, Fingerprint & Privacy Screen */}
      {showKeamananSection && (
        <SurfaceCard padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[var(--fh-teal)]" aria-hidden="true" />
                <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
                  Kunci PIN Aplikasi, Sidik Jari &amp; Layar Privasi
                </h2>
              </div>
              <p className="text-xs text-[var(--fh-text-muted)] mt-0.5 leading-relaxed">
                Lindungi sesi aplikasi dengan PIN 6 digit (PBKDF2-SHA256), opsional sidik jari
                (fingerprint), serta layar privasi saat aplikasi berpindah ke latar belakang.
              </p>
            </div>
            <StatusLabel
              label={appLock.enabled ? 'PIN Aktif' : 'PIN Nonaktif'}
              tone={appLock.enabled ? 'mint' : 'neutral'}
            />
          </div>

          <form onSubmit={handleSavePin} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {appLock.enabled && (
              <div>
                <label
                  htmlFor="profile-pin-current"
                  className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                >
                  PIN Saat Ini (6 Digit)
                </label>
                <input
                  id="profile-pin-current"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinCurrentInput}
                  onChange={(e) =>
                    setPinCurrentInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  placeholder="••••••"
                  className={`${FH_INPUT_CLASS} font-mono tracking-widest`}
                />
              </div>
            )}
            <div>
              <label
                htmlFor="profile-pin-new"
                className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
              >
                {appLock.enabled ? 'PIN Baru (6 Digit)' : 'Buat PIN 6 Digit'}
              </label>
              <input
                id="profile-pin-new"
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
              <label
                htmlFor="profile-pin-confirm"
                className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
              >
                Ulangi PIN Baru
              </label>
              <input
                id="profile-pin-confirm"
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
                  size="md"
                  disabled={savingPin}
                  onClick={() => void handleDisablePin()}
                >
                  Nonaktifkan PIN
                </Button>
              )}
              <Button type="submit" variant="teal" size="md" disabled={savingPin}>
                <Shield className="h-4 w-4" aria-hidden="true" />
                {appLock.enabled ? 'Ubah PIN' : 'Aktifkan PIN 6 Digit'}
              </Button>
            </div>
          </form>

          <div className="pt-3 border-t border-[var(--fh-border)] grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={togglingBiometric}
              onClick={() => void handleToggleBiometric()}
              aria-pressed={appLock.biometricEnabled}
              className={`min-h-[48px] rounded-[16px] border p-3.5 text-left transition-colors cursor-pointer disabled:opacity-60 fh-press ${
                appLock.biometricEnabled
                  ? 'border-[var(--fh-teal)] bg-[var(--fh-teal-soft)]'
                  : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-[var(--fh-text)]">
                <span className="inline-flex items-center gap-1.5">
                  <Fingerprint className="h-4 w-4 text-[var(--fh-teal)]" aria-hidden="true" />
                  Buka Kunci dengan Sidik Jari
                </span>
                <StatusLabel
                  label={
                    appLock.biometricEnabled ? 'Aktif' : !appLock.enabled ? 'Perlu PIN' : 'Mati'
                  }
                  tone={appLock.biometricEnabled ? 'mint' : !appLock.enabled ? 'amber' : 'neutral'}
                />
              </div>
              <p className="text-xs text-[var(--fh-text-muted)] mt-1 leading-relaxed">
                {!appLock.enabled
                  ? 'Aktifkan PIN 6 digit di atas terlebih dahulu, lalu tambahkan sidik jari (fingerprint).'
                  : biometricSupport.available
                    ? 'Gunakan sensor sidik jari perangkat untuk membuka aplikasi dengan cepat (PIN tetap jadi cadangan).'
                    : biometricSupport.reason ||
                      'Sensor sidik jari belum terdeteksi di perangkat/peramban ini.'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => void handleTogglePrivacyScreen()}
              aria-pressed={appLock.privacyScreenEnabled}
              className={`min-h-[48px] rounded-[16px] border p-3.5 text-left transition-colors cursor-pointer fh-press ${
                appLock.privacyScreenEnabled
                  ? 'border-[var(--fh-teal)] bg-[var(--fh-teal-soft)]'
                  : 'border-[var(--fh-border)] bg-[var(--fh-surface-1)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-[var(--fh-text)]">
                <span className="inline-flex items-center gap-1.5">
                  <EyeOff className="h-4 w-4 text-[var(--fh-teal)]" aria-hidden="true" />
                  Layar Privasi (Tetap Bisa Screenshot)
                </span>
                <StatusLabel
                  label={appLock.privacyScreenEnabled ? 'Aktif' : 'Mati'}
                  tone={appLock.privacyScreenEnabled ? 'mint' : 'neutral'}
                />
              </div>
              <p className="text-xs text-[var(--fh-text-muted)] mt-1 leading-relaxed">
                Sembunyikan tampilan saldo saat aplikasi pindah ke latar belakang tanpa memblokir
                screenshot.
              </p>
            </button>

            <div className="sm:col-span-2">
              <label
                htmlFor="profile-autolock-seconds"
                className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
              >
                Kunci Otomatis Setelah Latar Belakang
              </label>
              <select
                id="profile-autolock-seconds"
                value={String(appLock.autoLockSeconds)}
                onChange={(e) => handleAutoLockTimeoutChange(Number(e.target.value))}
                className={FH_SELECT_CLASS}
              >
                <option value="0">Segera (0 detik)</option>
                <option value="60">Setelah 1 menit</option>
                <option value="300">Setelah 5 menit</option>
              </select>
            </div>
          </div>
        </SurfaceCard>
      )}

      {/* Password Change */}
      {showKeamananSection && (
        <SurfaceCard padding="lg">
          <div className="flex items-center gap-2 mb-3">
            <Lock className="h-4 w-4 text-[var(--fh-teal)]" aria-hidden="true" />
            <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
              Keamanan &amp; Kata Sandi
            </h2>
          </div>

          {hasPasswordProvider ? (
            <form onSubmit={handleChangePassword} className="space-y-4 mt-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="profile-current-password"
                    className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                  >
                    Kata Sandi Saat Ini
                  </label>
                  <input
                    id="profile-current-password"
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className={FH_INPUT_CLASS}
                  />
                </div>
                <div>
                  <label
                    htmlFor="profile-new-password"
                    className="block text-xs font-medium text-[var(--fh-text-secondary)] mb-1"
                  >
                    Kata Sandi Baru
                  </label>
                  <input
                    id="profile-new-password"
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
                <Button type="submit" variant="teal" size="md" disabled={savingPassword}>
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
      )}

      {/* Encrypted Backup & Restore */}
      {showBackupSection && (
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
          <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-4 space-y-2.5">
            <label
              htmlFor="backup-export-passphrase"
              className="block text-xs font-semibold text-[var(--fh-text)]"
            >
              1. Buat Cadangan Ruang Kerja ({activeWorkspace?.name ?? 'Aktif'})
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="backup-export-passphrase"
                type="password"
                aria-label="Passphrase enkripsi cadangan"
                value={exportPassphrase}
                onChange={(e) => setExportPassphrase(e.target.value)}
                placeholder="Passphrase rahasia (min. 8 karakter)"
                className={`${FH_INPUT_CLASS} flex-1`}
              />
              <Button
                type="button"
                size="md"
                disabled={exportingBackup || !activeWorkspace}
                onClick={() => void handleExportEncryptedBackup()}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {exportingBackup ? 'Mengenkripsi...' : 'Unduh Cadangan'}
              </Button>
            </div>
          </div>

          {/* Import / Restore Box */}
          <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface-1)] p-4 space-y-3">
            <p className="text-xs font-semibold text-[var(--fh-text)]">
              2. Pulihkan dari Berkas Cadangan (.fhbackup.json)
            </p>
            <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
              <label
                htmlFor="backup-import-file"
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-[12px] border border-[var(--fh-border-strong)] bg-[var(--fh-surface)] text-xs font-semibold text-[var(--fh-text)] hover:border-[var(--fh-teal)] cursor-pointer shrink-0 fh-press"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                {importFileName ? importFileName : 'Pilih Berkas Backup'}
                <input
                  id="backup-import-file"
                  type="file"
                  accept=".json,.fhbackup.json,application/json"
                  onChange={(e) => void handleSelectBackupFile(e)}
                  className="hidden"
                />
              </label>
              <input
                id="backup-import-passphrase"
                type="password"
                aria-label="Passphrase dekripsi cadangan"
                value={importPassphrase}
                onChange={(e) => setImportPassphrase(e.target.value)}
                placeholder="Masukkan passphrase dekripsi"
                className={`${FH_INPUT_CLASS} flex-1`}
              />
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={!importRawJson || decryptingBackup}
                onClick={() => void handlePreviewImportBackup()}
              >
                {decryptingBackup ? 'Membuka...' : 'Pratinjau'}
              </Button>
            </div>

            {importPreview && (
              <div className="rounded-[16px] border border-emerald-500/30 bg-[var(--fh-mint-soft)]/50 p-3.5 space-y-2.5 text-xs">
                <p className="font-semibold text-[var(--fh-text)]">
                  Siap Dipulihkan dari &ldquo;{importPreview.sourceWorkspace.name}&rdquo; (Ekspor:{' '}
                  {importPreview.exportedAt.slice(0, 10)})
                </p>
                <p className="text-[var(--fh-text-secondary)]">
                  {importPreview.accounts.length} akun · {importPreview.categories.length} kategori
                  · {importPreview.budgets.length} anggaran · {importPreview.goals.length} target ·{' '}
                  {importPreview.recurringTransactions?.length ?? 0} jadwal rutin ·{' '}
                  {importPreview.transactions.length} transaksi
                </p>
                <label
                  htmlFor="backup-restore-settings-flag"
                  className="min-h-[48px] flex items-center gap-2.5 text-[var(--fh-text)] cursor-pointer"
                >
                  <input
                    id="backup-restore-settings-flag"
                    type="checkbox"
                    checked={restoreSettingsFlag}
                    onChange={(e) => setRestoreSettingsFlag(e.target.checked)}
                    className="h-5 w-5 rounded accent-[var(--fh-teal)]"
                  />
                  <span>Pulihkan juga pengaturan Jatah Harian &amp; Smart Budget</span>
                </label>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="teal"
                    size="md"
                    disabled={restoringBackup || !canManageFinance}
                    onClick={() => void handleRestoreImportBackup()}
                  >
                    {restoringBackup ? 'Memulihkan...' : 'Pulihkan Secara Aditif'}
                  </Button>
                </div>
              </div>
            )}

            {restoreReport && (
              <div className="rounded-[16px] border border-[var(--fh-border)] bg-[var(--fh-surface)] p-3.5 text-xs text-[var(--fh-mint)]">
                Pemulihan selesai: +{restoreReport.accountsAdded} akun, +
                {restoreReport.categoriesAdded} kategori, +{restoreReport.budgetsAdded} anggaran, +
                {restoreReport.goalsAdded} target, +{restoreReport.recurringAdded} jadwal rutin, +
                {restoreReport.transactionsAdded} transaksi
                {restoreReport.transactionsPending > 0
                  ? ` (${restoreReport.transactionsPending} menunggu konfirmasi)`
                  : ''}{' '}
                ({restoreReport.transactionsSkipped} duplikat dilewati).
              </div>
            )}
          </div>
        </SurfaceCard>
      )}

      {/* AI Server URL Configuration (APK / Custom Backend) */}
      {showBackupSection && (
        <SurfaceCard padding="lg" className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-[var(--fh-teal)]" aria-hidden="true" />
                <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
                  Koneksi Server AI (Voice Note &amp; Baca Struk)
                </h2>
              </div>
              <p className="text-xs text-[var(--fh-text-muted)] mt-1 leading-relaxed">
                {isNativeCapacitor()
                  ? 'Masukkan URL backend HTTPS Finance Hub (format: https://domain-anda.run.app) agar Voice Note, Baca Struk, dan Finance AI aktif di Android APK.'
                  : 'Pada mode web, aplikasi otomatis terhubung ke server bawaan. Format URL khusus: https://domain-anda.run.app (boleh ketik domain tanpa https://).'}
              </p>
            </div>
            <StatusLabel
              tone={!isOnline ? 'amber' : hasConfiguredApiBackend() ? 'mint' : 'neutral'}
              icon={
                isOnline ? (
                  <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                )
              }
              label={
                !isOnline
                  ? 'Offline'
                  : hasConfiguredApiBackend()
                    ? 'Siap Terhubung'
                    : 'Belum Diatur'
              }
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="profile-ai-server-url"
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-label="URL server backend AI"
              value={aiServerInput}
              onChange={(e) => {
                setAiServerInput(e.target.value);
                setAiServerError(null);
              }}
              placeholder="https://financehub-api.run.app"
              className={`${FH_INPUT_CLASS} font-mono text-xs flex-1`}
            />
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="secondary"
                size="md"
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

          <div className="flex flex-wrap items-center gap-2">
            {!isNativeCapacitor() && getSuggestedWebServerUrl() && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  const suggested = getSuggestedWebServerUrl();
                  setAiServerInput(suggested);
                  setAiServerError(null);
                }}
              >
                Isi URL Aplikasi Ini
              </Button>
            )}
            {aiServerInput.trim() && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  saveCustomApiBaseUrl('');
                  setAiServerInput('');
                  setAiServerError(null);
                  setAiServerStatus(
                    isNativeCapacitor()
                      ? 'URL khusus dikosongkan.'
                      : 'Koneksi dikembalikan ke server bawaan aplikasi.'
                  );
                }}
              >
                Pakai Server Bawaan
              </Button>
            )}
            <span className="text-xs text-[var(--fh-text-muted)]">
              Contoh format: <span className="font-mono">https://financehub-api.run.app</span>
            </span>
          </div>

          {aiServerError && (
            <div className="flex items-center gap-2 text-xs text-[var(--fh-coral)]">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{aiServerError}</span>
            </div>
          )}

          {aiServerStatus && (
            <div className="flex items-center gap-2 text-xs text-[var(--fh-mint)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{aiServerStatus}</span>
            </div>
          )}
        </SurfaceCard>
      )}

      {/* Danger Zone — Google Play Account Deletion */}
      {(showProfilSection || showKeamananSection) && (
        <SurfaceCard padding="lg" className="border-rose-500/30 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-[var(--fh-coral)]">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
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
              size="md"
              onClick={() => {
                setDeleteConfirmText('');
                setNeedsReauth(false);
                setReauthPassword('');
                setDeleteModalOpen(true);
              }}
              className="shrink-0"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Hapus Akun Saya
            </Button>
          </div>
        </SurfaceCard>
      )}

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
          <div className="rounded-[16px] border border-rose-500/30 bg-[var(--fh-coral-soft)] p-3.5 text-[var(--fh-coral)] leading-relaxed">
            <strong>Peringatan:</strong> Pastikan Anda telah mengunduh cadangan laporan jika masih
            diperlukan. Setelah akun dihapus, Anda tidak dapat masuk kembali dengan akun ini.
          </div>

          {!needsReauth ? (
            <>
              <div>
                <label
                  htmlFor="profile-delete-confirm"
                  className="block font-medium text-[var(--fh-text-secondary)] mb-1"
                >
                  Ketik <span className="font-mono font-bold">HAPUS AKUN</span> untuk melanjutkan
                </label>
                <input
                  id="profile-delete-confirm"
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="HAPUS AKUN"
                  className={FH_INPUT_CLASS}
                />
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  disabled={deletingAccount}
                  onClick={() => setDeleteModalOpen(false)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="md"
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
                  <label
                    htmlFor="profile-reauth-password"
                    className="block font-medium text-[var(--fh-text-secondary)] mb-1"
                  >
                    Masukkan Kata Sandi Akun
                  </label>
                  <input
                    id="profile-reauth-password"
                    type="password"
                    value={reauthPassword}
                    onChange={(e) => setReauthPassword(e.target.value)}
                    placeholder="Kata sandi Anda"
                    className={FH_INPUT_CLASS}
                  />
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  disabled={deletingAccount}
                  onClick={() => setDeleteModalOpen(false)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="md"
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
