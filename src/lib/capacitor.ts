import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Keyboard } from '@capacitor/keyboard';
import { Network } from '@capacitor/network';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import type { ThemeMode } from '../types/finance';
import {
  classifyNativeGoogleAuthError,
  getSuggestedWebServerUrl,
  validateApiBaseUrl,
} from '../utils/nativeHelpers';

export { validateApiBaseUrl, classifyNativeGoogleAuthError, getSuggestedWebServerUrl };

interface FinanceHubDevicePlugin {
  checkAudioPermission(): Promise<{
    state: 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale';
  }>;
  requestAudioPermission(): Promise<{
    state: 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale';
  }>;
  openAppSettings(): Promise<void>;
  syncSystemBars(options: { isDark: boolean }): Promise<void>;
  setPrivacyScreen(options: { enabled: boolean }): Promise<void>;
  checkBiometricSupport(): Promise<{
    available: boolean;
    status: string;
    reason?: string;
  }>;
  authenticateBiometric(options?: { title?: string; subtitle?: string }): Promise<{
    authenticated: boolean;
    cancelled?: boolean;
    error?: string;
  }>;
  checkSpeechSupport(): Promise<{ available: boolean }>;
  startSpeechRecognition(options?: { locale?: string }): Promise<{
    ok: boolean;
    transcript?: string;
    error?: string;
    permissionDenied?: boolean;
    unavailable?: boolean;
    cancelled?: boolean;
  }>;
  stopSpeechRecognition(): Promise<void>;
}

const FinanceHubDevice = registerPlugin<FinanceHubDevicePlugin>('FinanceHubDevice');

export function isNativeCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

const CUSTOM_API_BASE_KEY = 'financehub_ai_base_url';

export function getCustomApiBaseUrl(): string {
  try {
    const saved = localStorage.getItem(CUSTOM_API_BASE_KEY) ?? '';
    return saved.trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function saveCustomApiBaseUrl(url: string): {
  ok: boolean;
  normalized: string;
  error?: string;
} {
  const check = validateApiBaseUrl(url, isNativeCapacitor());
  if (!check.valid) {
    return { ok: false, normalized: '', error: check.error };
  }
  try {
    if (check.normalized) {
      localStorage.setItem(CUSTOM_API_BASE_KEY, check.normalized);
    } else {
      localStorage.removeItem(CUSTOM_API_BASE_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
  return { ok: true, normalized: check.normalized };
}

export function setCustomApiBaseUrl(url: string): void {
  const result = saveCustomApiBaseUrl(url);
  if (!result.ok && result.error) {
    throw new Error(result.error);
  }
}

export function getApiBaseUrl(): string {
  const custom = getCustomApiBaseUrl();
  if (custom) return custom;
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
  return raw.trim().replace(/\/+$/, '');
}

export function hasConfiguredApiBackend(): boolean {
  if (!isNativeCapacitor()) return true;
  const base = getApiBaseUrl();
  if (!base) return false;
  return validateApiBaseUrl(base, true).valid;
}

export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export async function syncStatusBarTheme(theme: ThemeMode): Promise<void> {
  if (!isNativeCapacitor()) return;
  const isDark = theme === 'dark';
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({
      color: isDark ? '#060B17' : '#FFFFFF',
    });
    await StatusBar.setStyle({
      style: isDark ? Style.Dark : Style.Light,
    });
  } catch {
    // Ignore if StatusBar plugin is unavailable
  }

  if (Capacitor.getPlatform() === 'android') {
    try {
      await FinanceHubDevice.syncSystemBars({ isDark });
    } catch {
      // Ignore if custom plugin unavailable
    }
  }
}

export async function hideNativeSplashScreen(): Promise<void> {
  if (!isNativeCapacitor()) return;
  try {
    await SplashScreen.hide({ fadeOutDuration: 220 });
  } catch {
    // Ignore if SplashScreen already hidden
  }
}

export function registerNativeKeyboardListeners(): () => void {
  if (!isNativeCapacitor()) return () => {};
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  if (!root) return () => {};

  const showListener = Keyboard.addListener('keyboardWillShow', (info) => {
    root.classList.add('fh-keyboard-open');
    root.style.setProperty('--fh-keyboard-height', `${Math.max(0, info.keyboardHeight)}px`);
  });
  const hideListener = Keyboard.addListener('keyboardWillHide', () => {
    root.classList.remove('fh-keyboard-open');
    root.style.setProperty('--fh-keyboard-height', '0px');
  });

  return () => {
    root.classList.remove('fh-keyboard-open');
    root.style.setProperty('--fh-keyboard-height', '0px');
    void showListener.then((h) => h.remove());
    void hideListener.then((h) => h.remove());
  };
}

export function registerAppResumeListener(onResume: () => void): () => void {
  if (!isNativeCapacitor()) return () => {};
  const handlePromise = CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) {
      onResume();
    }
  });
  return () => {
    void handlePromise.then((h) => h.remove());
  };
}

export function registerNetworkStatusListener(onChange: (connected: boolean) => void): () => void {
  if (!isNativeCapacitor()) return () => {};
  void Network.getStatus()
    .then((status) => onChange(Boolean(status.connected)))
    .catch(() => {});

  const listenerPromise = Network.addListener('networkStatusChange', (status) => {
    onChange(Boolean(status.connected));
  });

  return () => {
    void listenerPromise.then((handle) => handle.remove());
  };
}

export async function nativeGoogleSignIn(): Promise<string> {
  try {
    const res = await FirebaseAuthentication.signInWithGoogle({
      skipNativeAuth: true,
      useCredentialManager: true,
    });
    const idToken = res.credential?.idToken;
    if (idToken) return idToken;
    throw new Error('Token autentikasi Google tidak diterima.');
  } catch (primaryErr) {
    const info = classifyNativeGoogleAuthError(primaryErr);
    if (info.cancelled) {
      throw new Error(info.message, { cause: primaryErr });
    }
    if (info.shouldFallbackLegacy) {
      try {
        const legacyRes = await FirebaseAuthentication.signInWithGoogle({
          skipNativeAuth: true,
          useCredentialManager: false,
        });
        const idToken = legacyRes.credential?.idToken;
        if (idToken) return idToken;
      } catch (legacyErr) {
        const legacyInfo = classifyNativeGoogleAuthError(legacyErr);
        throw new Error(legacyInfo.message, { cause: legacyErr });
      }
    }
    throw new Error(info.message, { cause: primaryErr });
  }
}

export async function nativeGoogleSignOut(): Promise<void> {
  if (!isNativeCapacitor()) return;
  try {
    await FirebaseAuthentication.signOut();
  } catch {
    // Ignore native sign-out failure; Web SDK signOut will still clear app session
  }
}

export async function ensureAndroidAudioPermission(): Promise<
  'granted' | 'denied' | 'unsupported'
> {
  if (!isNativeCapacitor() || Capacitor.getPlatform() !== 'android') {
    return 'unsupported';
  }
  try {
    const current = await FinanceHubDevice.checkAudioPermission();
    if (current.state === 'granted') {
      return 'granted';
    }
    const requested = await FinanceHubDevice.requestAudioPermission();
    return requested.state === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export interface NativeSpeechResult {
  ok: boolean;
  transcript?: string;
  error?: string;
  permissionDenied?: boolean;
  unavailable?: boolean;
  cancelled?: boolean;
}

export async function checkNativeSpeechSupport(): Promise<boolean> {
  if (!isNativeCapacitor() || Capacitor.getPlatform() !== 'android') {
    return false;
  }
  try {
    const res = await FinanceHubDevice.checkSpeechSupport();
    return Boolean(res.available);
  } catch {
    return false;
  }
}

export async function startNativeSpeechRecognition(locale = 'id-ID'): Promise<NativeSpeechResult> {
  if (!isNativeCapacitor() || Capacitor.getPlatform() !== 'android') {
    return {
      ok: false,
      unavailable: true,
      error: 'Dikte native hanya tersedia pada perangkat Android.',
    };
  }
  try {
    return await FinanceHubDevice.startSpeechRecognition({ locale });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal memulai dikte suara perangkat.',
    };
  }
}

export async function stopNativeSpeechRecognition(): Promise<void> {
  if (!isNativeCapacitor() || Capacitor.getPlatform() !== 'android') return;
  try {
    await FinanceHubDevice.stopSpeechRecognition();
  } catch {
    // Ignore stop error if recognizer already idle
  }
}

export interface NativeCapturedReceipt {
  base64: string;
  mimeType: string;
  previewDataUrl: string;
}

export async function captureNativeReceiptPhoto(
  mode: 'camera' | 'gallery'
): Promise<NativeCapturedReceipt | null> {
  if (!isNativeCapacitor()) return null;

  if (mode === 'camera') {
    const current = await Camera.checkPermissions();
    if (current.camera !== 'granted') {
      const requested = await Camera.requestPermissions({ permissions: ['camera'] });
      if (requested.camera !== 'granted') {
        throw new Error(
          'Izin kamera ditolak. Aktifkan izin kamera di Pengaturan Aplikasi atau pilih gambar dari galeri.'
        );
      }
    }
  }

  try {
    const photo = await Camera.getPhoto({
      quality: 84,
      width: 1400,
      allowEditing: false,
      correctOrientation: true,
      resultType: CameraResultType.Base64,
      source: mode === 'camera' ? CameraSource.Camera : CameraSource.Photos,
    });

    if (!photo.base64String) {
      throw new Error('Gambar struk gagal diambil dari kamera.');
    }
    const formatLower = (photo.format || 'jpeg').toLowerCase();
    const mimeType =
      formatLower === 'png' ? 'image/png' : formatLower === 'webp' ? 'image/webp' : 'image/jpeg';

    return {
      base64: photo.base64String,
      mimeType,
      previewDataUrl: `data:${mimeType};base64,${photo.base64String}`,
    };
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
    if (msg.includes('cancel') || msg.includes('user cancelled')) {
      return null;
    }
    if (msg.includes('permission') || msg.includes('denied')) {
      throw new Error(
        mode === 'camera'
          ? 'Izin kamera ditolak. Buka Pengaturan Aplikasi untuk mengaktifkan izin kamera.'
          : 'Izin akses foto ditolak. Buka Pengaturan Aplikasi untuk memilih gambar struk.',
        { cause: err }
      );
    }
    throw err instanceof Error ? err : new Error('Gagal mengambil foto struk.', { cause: err });
  }
}

export async function openNativeAppSettings(): Promise<void> {
  if (!isNativeCapacitor() || Capacitor.getPlatform() !== 'android') return;
  try {
    await FinanceHubDevice.openAppSettings();
  } catch {
    // Ignore if unavailable
  }
}

export function registerAndroidBackButton(onBack: () => boolean): () => void {
  if (!isNativeCapacitor() || Capacitor.getPlatform() !== 'android') {
    return () => {};
  }

  let removed = false;
  const listenerPromise = CapApp.addListener('backButton', ({ canGoBack }) => {
    const handled = onBack();
    if (handled) return;
    if (canGoBack) {
      window.history.back();
    } else {
      void CapApp.exitApp();
    }
  });

  return () => {
    if (removed) return;
    removed = true;
    void listenerPromise.then((handle) => handle.remove());
  };
}

export async function captureNativeAvatarPhoto(
  mode: 'camera' | 'gallery' = 'gallery'
): Promise<string | null> {
  if (!isNativeCapacitor()) return null;
  if (mode === 'camera') {
    const current = await Camera.checkPermissions();
    if (current.camera !== 'granted') {
      const requested = await Camera.requestPermissions({ permissions: ['camera'] });
      if (requested.camera !== 'granted') {
        throw new Error('Izin kamera ditolak. Aktifkan izin kamera atau pilih foto dari galeri.');
      }
    }
  }
  try {
    const photo = await Camera.getPhoto({
      quality: 85,
      width: 512,
      allowEditing: true,
      correctOrientation: true,
      resultType: CameraResultType.DataUrl,
      source: mode === 'camera' ? CameraSource.Camera : CameraSource.Photos,
    });
    return photo.dataUrl ?? null;
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
    if (msg.includes('cancel') || msg.includes('user cancelled')) {
      return null;
    }
    throw err instanceof Error ? err : new Error('Gagal memilih foto profil.', { cause: err });
  }
}

export async function setNativePrivacyScreen(enabled: boolean): Promise<void> {
  if (!isNativeCapacitor() || Capacitor.getPlatform() !== 'android') return;
  try {
    await FinanceHubDevice.setPrivacyScreen({ enabled });
  } catch {
    // Ignore if unavailable
  }
}

export interface BiometricSupportStatus {
  available: boolean;
  mode: 'native' | 'webauthn' | 'unavailable';
  reason?: string;
}

function uint8ToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUint8(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function checkBiometricSupport(): Promise<BiometricSupportStatus> {
  if (isNativeCapacitor() && Capacitor.getPlatform() === 'android') {
    try {
      const res = await FinanceHubDevice.checkBiometricSupport();
      return {
        available: Boolean(res.available),
        mode: res.available ? 'native' : 'unavailable',
        reason: res.reason,
      };
    } catch {
      return {
        available: false,
        mode: 'unavailable',
        reason: 'Sensor biometrik tidak tersedia pada perangkat ini.',
      };
    }
  }

  if (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof PublicKeyCredential !== 'undefined' &&
    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
  ) {
    try {
      const ok = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      return {
        available: ok,
        mode: ok ? 'webauthn' : 'unavailable',
        reason: ok ? undefined : 'Perangkat ini tidak memiliki sensor sidik jari/biometrik aktif.',
      };
    } catch {
      return { available: false, mode: 'unavailable' };
    }
  }

  return {
    available: false,
    mode: 'unavailable',
    reason:
      'Sensor sidik jari hanya tersedia di perangkat Android atau browser HTTPS yang mendukung biometrik.',
  };
}

export async function enrollWebBiometricPasskey(uid: string, displayName: string): Promise<string> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.credentials?.create ||
    !window.crypto?.getRandomValues
  ) {
    throw new Error('Browser tidak mendukung aktivasi sidik jari.');
  }
  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);
  const userIdBytes = new TextEncoder().encode(uid.slice(0, 64));

  const created = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: 'FINANCE HUB' },
      user: {
        id: userIdBytes,
        name: displayName || uid,
        displayName: displayName || 'Pengguna FINANCE HUB',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;

  if (!created) {
    throw new Error('Pendaftaran sidik jari dibatalkan.');
  }
  return uint8ToBase64Url(new Uint8Array(created.rawId));
}

export async function authenticateWithBiometric(options?: {
  title?: string;
  subtitle?: string;
  webauthnCredentialId?: string;
}): Promise<{ ok: boolean; cancelled?: boolean; error?: string }> {
  if (isNativeCapacitor() && Capacitor.getPlatform() === 'android') {
    try {
      const res = await FinanceHubDevice.authenticateBiometric({
        title: options?.title ?? 'Buka Kunci FINANCE HUB',
        subtitle: options?.subtitle ?? 'Tempelkan sidik jari Anda untuk membuka aplikasi',
      });
      return {
        ok: Boolean(res.authenticated),
        cancelled: Boolean(res.cancelled),
        error: res.error,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Verifikasi sidik jari gagal.',
      };
    }
  }

  if (
    typeof navigator !== 'undefined' &&
    navigator.credentials?.get &&
    options?.webauthnCredentialId &&
    window.crypto?.getRandomValues
  ) {
    try {
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);
      const credIdBytes = base64UrlToUint8(options.webauthnCredentialId);
      const credIdBuffer = credIdBytes.buffer.slice(
        credIdBytes.byteOffset,
        credIdBytes.byteOffset + credIdBytes.byteLength
      ) as ArrayBuffer;
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [{ type: 'public-key', id: credIdBuffer }],
          userVerification: 'required',
          timeout: 60_000,
        },
      });
      return { ok: Boolean(assertion) };
    } catch (err) {
      const name = (err as { name?: string })?.name ?? '';
      return {
        ok: false,
        cancelled: name === 'AbortError' || name === 'NotAllowedError',
        error:
          name === 'NotAllowedError'
            ? 'Verifikasi sidik jari dibatalkan.'
            : 'Verifikasi sidik jari gagal. Gunakan PIN 6 digit Anda.',
      };
    }
  }

  return {
    ok: false,
    error: 'Sidik jari tidak tersedia. Silakan masukkan PIN 6 digit.',
  };
}

export async function exportCsvFile(
  filename: string,
  csvContent: string
): Promise<'shared' | 'downloaded'> {
  if (isNativeCapacitor()) {
    const result = await Filesystem.writeFile({
      path: filename,
      data: csvContent,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: filename,
      text: 'Laporan transaksi FINANCE HUB',
      url: result.uri,
      dialogTitle: 'Simpan atau Bagikan CSV',
    });
    return 'shared';
  }

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  return 'downloaded';
}

export async function exportTextDocumentFile(
  filename: string,
  content: string,
  mimeType: string,
  shareTitle: string
): Promise<'shared' | 'downloaded'> {
  if (isNativeCapacitor()) {
    const result = await Filesystem.writeFile({
      path: filename,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: filename,
      text: shareTitle,
      url: result.uri,
      dialogTitle: shareTitle,
    });
    return 'shared';
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  return 'downloaded';
}

export async function shareInviteText(params: {
  title: string;
  text: string;
  url?: string;
}): Promise<'shared' | 'copied'> {
  const { title, text, url } = params;
  if (isNativeCapacitor()) {
    await Share.share({
      title,
      text,
      url,
      dialogTitle: title,
    });
    return 'shared';
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        throw err;
      }
    }
  }

  const combined = url ? `${text}\n${url}` : text;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(combined);
    return 'copied';
  }

  throw new Error('Peramban tidak mendukung berbagi otomatis. Silakan salin kode secara manual.');
}

export interface ApkUpdateInfo {
  versionName: string;
  versionCode: number;
  downloadUrl: string;
  releasePageUrl: string;
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isNativeCapacitor()) {
    await Browser.open({ url });
    return;
  }
  window.location.assign(url);
}

export async function checkAndroidApkUpdate(): Promise<ApkUpdateInfo | null> {
  if (!isNativeCapacitor() || Capacitor.getPlatform() !== 'android') {
    return null;
  }
  const repo = ((import.meta.env.VITE_GITHUB_REPO as string | undefined) ?? '').trim();
  if (!repo) return null;

  try {
    const info = await CapApp.getInfo();
    const currentCode = Number.parseInt(info.build, 10);
    if (!Number.isFinite(currentCode)) return null;

    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      assets?: { name?: string; browser_download_url?: string }[];
    };
    const tag = data.tag_name ?? '';
    const match = tag.match(/(\d+)$/);
    if (!match) return null;

    const remoteRun = Number.parseInt(match[1], 10);
    const remoteCode = 100 + remoteRun;
    if (!Number.isFinite(remoteCode) || remoteCode <= currentCode) {
      return null;
    }

    const apkAsset = data.assets?.find((a) => a.name?.endsWith('.apk') && a.browser_download_url);
    return {
      versionName: tag.replace(/^apk-/, ''),
      versionCode: remoteCode,
      downloadUrl: apkAsset?.browser_download_url ?? data.html_url ?? '',
      releasePageUrl: data.html_url ?? '',
    };
  } catch {
    return null;
  }
}
