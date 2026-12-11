import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Lock, Server, User as UserIcon } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import {
  getApiBaseUrl,
  getApiUrl,
  getCustomApiBaseUrl,
  isNativeCapacitor,
  setCustomApiBaseUrl,
} from '../../lib/capacitor';
import { updateUserProfileData } from '../../services/workspaceService';
import type { ThemeMode } from '../../types/finance';
import { useToast } from '../ToastProvider';
import {
  Button,
  FH_INPUT_CLASS,
  PageHeader,
  SegmentedControl,
  SurfaceCard,
} from '../ui/DesignSystem';

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'light', label: 'Mode Terang' },
  { value: 'dark', label: 'Mode Gelap' },
];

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
  const [aiServerInput, setAiServerInput] = useState(() => getCustomApiBaseUrl() || getApiBaseUrl());
  const [testingAiServer, setTestingAiServer] = useState(false);
  const [aiServerStatus, setAiServerStatus] = useState<string | null>(null);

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

  return (
    <div className="space-y-5 sm:space-y-6 max-w-3xl">
      <PageHeader
        title="Profil & Pengaturan"
        subtitle="Kelola identitas akun, preferensi tampilan, dan keamanan sesi Anda"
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

      {/* Theme Preferences */}
      <SurfaceCard padding="lg" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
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
            Akun Anda masuk menggunakan penyedia Google OAuth. Pengaturan kata sandi dikelola melalui keamanan Akun Google Anda.
          </p>
        )}
      </SurfaceCard>
      {/* AI Server URL Configuration (APK / Custom Backend) */}
      <SurfaceCard padding="lg" className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[var(--fh-accent)]" />
              <h2 className="font-display text-sm font-bold text-[var(--fh-text)]">
                Koneksi Server AI (Voice Note &amp; Baca Struk)
              </h2>
            </div>
            <p className="text-xs text-[var(--fh-text-muted)] mt-1 leading-relaxed">
              {isNativeCapacitor()
                ? 'Masukkan URL backend Finance Hub (mis. https://domain-anda.app) agar Voice Note, Baca Struk, dan Finance AI aktif di Android APK.'
                : 'Pada mode web, aplikasi otomatis terhubung ke server bawaan. Anda dapat menguji status layanan atau mengarahkan ke URL server khusus.'}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={aiServerInput}
            onChange={(e) => setAiServerInput(e.target.value)}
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
                setCustomApiBaseUrl(aiServerInput);
                setTestingAiServer(true);
                setAiServerStatus(null);
                try {
                  const res = await fetch(getApiUrl('/api/health'));
                  const data = (await res.json()) as { status?: string; aiConfigured?: boolean };
                  if (res.ok && data.status === 'ok') {
                    const statusMsg = data.aiConfigured
                      ? 'Terhubung! Voice Note, Baca Struk & Finance AI siap digunakan.'
                      : 'Server aktif, namun kunci Gemini AI server belum dikonfigurasi.';
                    setAiServerStatus(statusMsg);
                    showToast(statusMsg, data.aiConfigured ? 'success' : 'info');
                  } else {
                    throw new Error('Server tidak merespons status sehat.');
                  }
                } catch (err) {
                  const msg =
                    err instanceof Error ? err.message : 'Gagal menghubungi server AI.';
                  setAiServerStatus(msg);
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

        {aiServerStatus && (
          <div className="flex items-center gap-2 text-xs text-[var(--fh-mint)]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{aiServerStatus}</span>
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
